import { BlockNotFoundError, TransactionReceiptNotFoundError, decodeEventLog, encodeFunctionData, getAddress, parseEther } from 'viem';
import { setTimeout as sleep } from 'node:timers/promises';
import { artifact, confirmed, orderId } from './contracts.mjs';
import { cap, networks, sides } from './networks.mjs';
import { performance } from 'node:perf_hooks';

export function eventFrom(receipt, abi, name, address) {
  for (const log of receipt.logs) {
    if (address && log.address.toLowerCase() !== address.toLowerCase()) continue;
    try {
      const event = decodeEventLog({ abi, data: log.data, topics: log.topics, eventName: name });
      if (event.eventName === name) return { ...event, log };
    } catch { /* Look for the matching event in the remaining logs. */ }
  }
}

export async function chainPoint(client, receipt, phase, started) {
  const elapsedMs = Math.round(performance.now() - started);
  let block;
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      if (attempt > 0) receipt = await client.public.getTransactionReceipt({ hash: receipt.transactionHash });
      if (receipt.status !== 'success') throw new Error(`The canonical transaction reverted: ${receipt.transactionHash}`);
      block = await client.public.getBlock({ blockNumber: receipt.blockNumber });
      if (block.hash === receipt.blockHash) break;
    } catch (error) {
      if (!(error instanceof BlockNotFoundError || error instanceof TransactionReceiptNotFoundError)) throw error;
    }
    if (attempt === 7) throw new Error(`Unable to confirm the canonical block for ${receipt.transactionHash}`);
    await sleep(400);
  }
  return {
    phase,
    chain: client.public.chain.id,
    hash: receipt.transactionHash,
    block: receipt.blockNumber.toString(),
    blockHash: receipt.blockHash,
    timestamp: Number(block.timestamp),
    elapsedMs,
    gasUsed: receipt.gasUsed.toString(),
    gasCostWei: (receipt.gasUsed * receipt.effectiveGasPrice + BigInt(receipt.l1Fee ?? 0n)).toString(),
  };
}

export async function getBudget(clients, manifest) {
  const { abi } = await artifact('TradingVault');
  return Object.fromEntries(await Promise.all(sides.map(async (side) => {
    const client = clients[side].public;
    const vault = manifest.chains[side].vault;
    const [available, spent] = await Promise.all(['available', 'spent'].map((functionName) => client.readContract({
      address: vault, abi, functionName,
    })));
    return [side, { available, spent }];
  })));
}

export function assertBudget(budget, inTransit = 0n) {
  const observed = Object.values(budget).reduce((total, side) => total + side.available + side.spent, inTransit);
  if (observed !== cap) throw new Error(`Budget conservation failed. Expected ${cap}, observed ${observed}.`);
}

export async function sendOrder(clients, manifest, side, label, amount, minimum, deadline, request) {
  const { abi } = await artifact('TradingVault');
  const id = orderId(label);
  const hash = await clients[side].wallet.writeContract({
    address: manifest.chains[side].vault,
    abi,
    functionName: request ? 'submitAndRequest' : 'submitAndExecute',
    args: [id, amount, minimum, deadline],
  });
  const receipt = await confirmed(clients[side], hash);
  return { id, receipt };
}

export async function simulateOptedInTransport({ clients, manifest, side, entry, started }) {
  const { abi: systemAbi } = await artifact('DemoOmni');
  const { abi: proxyAbi } = await artifact('DemoCallbackProxy');
  const log = entry.log;
  const observeHash = await clients.lasna.wallet.writeContract({
    address: manifest.coordinator.system, abi: systemAbi, functionName: 'observe',
    args: [manifest.coordinator.address, {
      chainId: BigInt(networks[side].id),
      contractAddress: log.address,
      topic0: BigInt(log.topics[0]), topic1: BigInt(log.topics[1]),
      topic2: 0n, topic3: 0n, data: log.data,
      blockNumber: log.blockNumber, opCode: BigInt(log.topics.length),
      blockHash: BigInt(log.blockHash), txHash: BigInt(log.transactionHash), logIndex: BigInt(log.logIndex),
    }],
  });
  const observation = await confirmed(clients.lasna, observeHash);
  const queued = eventFrom(observation, systemAbi, 'CallbackQueued', manifest.coordinator.system);
  const observedPoint = await chainPoint(clients.lasna, observation, 'Lasna reaction (simulated delivery)', started);
  if (!queued) return { observation, points: [observedPoint] };
  const destination = sides.find((key) => BigInt(networks[key].id) === queued.args.chain);
  if (!destination) throw new Error(`Unexpected callback chain ${queued.args.chain}`);
  const configured = manifest.chains[destination];
  if (getAddress(queued.args.recipient) !== getAddress(configured.vault)) throw new Error('Unexpected callback recipient');
  const deliveryHash = await clients[destination].wallet.writeContract({
    address: configured.proxy, abi: proxyAbi, functionName: 'deliver', gas: queued.args.gasLimit + 100_000n,
    args: [queued.args.recipient, queued.args.sender, queued.args.payload],
  });
  const delivery = await confirmed(clients[destination], deliveryHash);
  return {
    observation, destination, delivery,
    points: [observedPoint, await chainPoint(clients[destination], delivery, entry.eventName === 'BudgetRequested' ? 'Source decided' : 'Credit applied', started)],
  };
}

export async function deliverKeeper(clients, manifest, side, method, args) {
  const { abi: vaultAbi } = await artifact('TradingVault');
  const { abi: proxyAbi } = await artifact('DemoCallbackProxy');
  const config = manifest.chains[side];
  const payload = encodeFunctionData({ abi: vaultAbi, functionName: method, args: [manifest.owner, ...args] });
  const tx = await clients[side].wallet.writeContract({
    address: config.proxy, abi: proxyAbi, functionName: 'deliver', gas: 750_000n,
    args: [config.vault, manifest.owner, payload],
  });
  return confirmed(clients[side], tx);
}

export const unichainMinimum = parseEther('0.185');
export const baseMinimum = parseEther('0.14');
