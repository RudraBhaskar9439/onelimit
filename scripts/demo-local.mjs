import { execFileSync, spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { createServer } from 'node:net';
import { mnemonicToAccount } from 'viem/accounts';
import { ContractFunctionRevertedError } from 'viem';
import { createClients, networks, unit } from './networks.mjs';
import { artifact, confirmed, deploySuite, writeJSON, orderId } from './contracts.mjs';
import { runTrial } from './benchmark.mjs';
import { captureEvidence } from './evidence.mjs';
import {
  assertBudget, baseMinimum, chainPoint, eventFrom, getBudget, sendOrder, simulateOptedInTransport, unichainMinimum,
} from './receipts.mjs';

const mnemonic = 'test test test test test test test test test test test junk';
const operator = mnemonicToAccount(mnemonic);
const trader = mnemonicToAccount(mnemonic, { addressIndex: 1 });
const processes = [];

async function availablePort() {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject).listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function startLocal() {
  const origins = {};
  for (const [side, network] of Object.entries(networks)) {
    const port = await availablePort();
    const child = spawn('anvil', ['--host', '127.0.0.1', '--port', String(port), '--chain-id', String(network.id), '--silent'], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    processes.push(child);
    origins[side] = `http://127.0.0.1:${port}`;
  }
  const clients = createClients({ account: operator, origins, pollingInterval: 80 });
  for (const client of Object.values(clients)) {
    let ready = false;
    for (let i = 0; i < 40; i++) {
      try {
        const result = await fetch(client.rpc, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
          signal: AbortSignal.timeout(400),
        });
        ready = Number(BigInt((await result.json()).result)) === client.public.chain.id;
      } catch { /* Anvil can take a moment to listen. */ }
      if (ready) break;
      await wait(100);
    }
    if (!ready) throw new Error(`Local Anvil failed to start for ${client.public.chain.name}`);
  }
  return { clients, traderClients: createClients({ account: trader, origins, pollingInterval: 80 }) };
}

async function runRace(clients, traderClients, manifest, baseWins) {
  const { abi } = await artifact('TradingVault');
  const started = performance.now();
  const deadline = (await clients.unichain.public.getBlock()).timestamp + 60n;
  const label = baseWins ? 'base-wins' : 'unichain-wins';
  const requested = await sendOrder(traderClients, manifest, 'unichain', `${label}-uni`, 400n * unit, unichainMinimum, deadline, true);
  const request = eventFrom(requested.receipt, abi, 'BudgetRequested', manifest.chains.unichain.vault);
  if (!request) throw new Error('Missing budget request');
  const points = [await chainPoint(clients.unichain, requested.receipt, 'Order requested', started)];

  if (baseWins) {
    const trade = await sendOrder(traderClients, manifest, 'base', `${label}-base`, 300n * unit, baseMinimum, deadline, false);
    points.push(await chainPoint(clients.base, trade.receipt, 'Base trade filled', started));
  }
  const release = await simulateOptedInTransport({ clients, manifest, side: 'unichain', entry: request, started });
  points.push(...release.points);
  const decision = eventFrom(release.delivery, abi, 'BudgetDecided', manifest.chains.base.vault);
  const released = decision?.args.outcome === 1;
  if (released === baseWins) throw new Error('Unexpected race outcome');
  assertBudget(await getBudget(clients, manifest), released ? request.args.move.amount : 0n);

  const credit = await simulateOptedInTransport({ clients, manifest, side: 'base', entry: decision, started });
  points.push(...credit.points);
  const applied = eventFrom(credit.delivery, abi, 'BudgetApplied', manifest.chains.unichain.vault);
  const fill = eventFrom(credit.delivery, abi, 'OrderFilled', manifest.chains.unichain.vault);
  if (!applied || Boolean(fill) === baseWins || (fill && fill.args.orderId !== requested.id)) {
    throw new Error('Unichain result mismatched the request');
  }
  const acknowledgement = await simulateOptedInTransport({ clients, manifest, side: 'unichain', entry: applied, started });
  points.push(...acknowledgement.points);

  const losingSide = baseWins ? 'unichain' : 'base';
  const losingId = baseWins ? requested.id : orderId(`${label}-base`);
  const functionName = baseWins ? 'executeOrder' : 'submitAndExecute';
  const args = baseWins ? [losingId] : [losingId, 300n * unit, baseMinimum, deadline];
  let rejected = false;
  try {
    await clients[losingSide].public.simulateContract({
      address: manifest.chains[losingSide].vault, abi, functionName, args, account: trader.address,
    });
  } catch (error) {
    if (error.walk?.((cause) => cause instanceof ContractFunctionRevertedError)?.data?.errorName !== 'InsufficientAllowance') throw error;
    rejected = true;
  }
  if (!rejected) throw new Error('Competing order should have been rejected by the shared cap');
  const budget = await getBudget(clients, manifest);
  assertBudget(budget);
  const trial = {
    label, transferId: request.args.transferId, orderId: requested.id, filled: Boolean(fill),
    status: baseWins ? 'source-denied' : 'filled', losingSide, rejected, budget, timeline: points,
    amountOut: fill?.args.amountOut ?? 0n,
  };
  const { verified, receipts } = await captureEvidence(clients, manifest, trial);
  return { ...trial, verified, receipts };
}

async function main() {
  execFileSync('forge', ['build', '--offline'], { stdio: 'inherit' });
  const { clients, traderClients } = await startLocal();
  const manifest = await deploySuite({
    clients, owner: operator.address, agent: trader.address, session: 'local-demo',
    transport: 'anvil-omni', local: true, step: async (_key, client, send) => confirmed(client, await send()),
  });
  const snapshots = {};
  for (const [key, client] of Object.entries(clients)) snapshots[key] = await client.public.request({ method: 'evm_snapshot' });
  const uniWins = await runRace(clients, traderClients, manifest, false);
  for (const [key, client] of Object.entries(clients)) {
    if (!await client.public.request({ method: 'evm_revert', params: [snapshots[key]] })) throw new Error('Anvil snapshot expired');
  }
  const baseWins = await runRace(clients, traderClients, manifest, true);
  await writeJSON('results/local-demo.json', {
    schemaVersion: 1, transport: 'anvil-omni', provenance: 'Three local Anvil chains, canonical Uniswap v4 PoolManager, simulated Reactive delivery',
    budget: manifest.cap, generatedAt: new Date().toISOString(),
    trials: [uniWins, baseWins],
  });
  if (process.argv.includes('--web-proof')) {
    await writeJSON('public/local-proof.json', {
      schemaVersion: 1, transport: 'anvil-omni', budget: manifest.cap,
      trials: [uniWins, baseWins].map(({ receipts, ...trial }) => trial),
    });
  }
  console.table([uniWins, baseWins].map((trial) => ({
    scenario: trial.label, baseSpent: trial.budget.base.spent / unit, unichainSpent: trial.budget.unichain.spent / unit,
    rejected: trial.losingSide, cap: '500 USDC',
  })));
  console.log('Local receipts written to results/local-demo.json');
  if (process.argv.includes('--controls')) {
    const keeper = await deploySuite({
      clients, owner: operator.address, agent: trader.address, session: 'local-controls',
      transport: 'keeper', local: true, step: async (_key, client, send) => confirmed(client, await send()),
    });
    const dataset = [];
    for (const [index, transport] of ['fixed', 'keeper'].entries()) {
      const control = { ...keeper, transport };
      const trial = await runTrial({ clients, agentClients: traderClients, manifest: control, quoteSeconds: 30, index });
      const { verified } = await captureEvidence(clients, control, trial);
      dataset.push({ ...trial, verified });
    }
    if (dataset[0].status !== 'fixed-cap-denied' || dataset[1].status !== 'filled') {
      throw new Error('Local controls returned unexpected outcomes');
    }
    await writeJSON('results/local-controls.json', { schemaVersion: 1, provenance: 'Local Anvil controls', trials: dataset });
    console.log('Local controls passed. The fixed split denied the trade and the keeper filled it.');
  }
}

main().catch((error) => { console.error(error.shortMessage ?? error.message); process.exitCode = 1; })
  .finally(() => processes.forEach((child) => child.kill()));
