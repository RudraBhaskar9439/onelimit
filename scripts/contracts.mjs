import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  encodeAbiParameters, getAddress, keccak256, parseAbiParameters, parseEther, stringToHex, zeroAddress,
} from 'viem';
import { cap, networks, sides, unit } from './networks.mjs';

const artifacts = new Map();

export async function artifact(name, upstream = false) {
  const folder = upstream ? '../node_modules/@uniswap/v4-core/out' : '../out';
  const source = ['DemoOmni', 'DemoCallbackProxy'].includes(name) ? 'DemoTransport' : name;
  const key = `${folder}/${source}.sol/${name}.json`;
  if (!artifacts.has(key)) {
    const file = JSON.parse(await readFile(new URL(key, import.meta.url), 'utf8'));
    const object = file.bytecode.object;
    artifacts.set(key, { abi: file.abi, bytecode: object.startsWith('0x') ? object : `0x${object}` });
  }
  return artifacts.get(key);
}

export function sqrtPriceX96(usdFirst) {
  const ratio = 500_000_000n; // raw WETH per raw USD at 2,000 USD per WETH
  const square = usdFirst ? (ratio << 192n) : ((1n << 192n) / ratio);
  let x = 1n << BigInt(Math.ceil(square.toString(2).length / 2));
  for (;;) {
    const next = (x + square / x) >> 1n;
    if (next >= x) return x;
    x = next;
  }
}

export async function writeJSON(path, contents) {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(contents, (_, value) => typeof value === 'bigint' ? value.toString() : value, 2) + '\n');
  await rename(tmp, path);
}

export async function confirmed(client, hash) {
  const receipt = await client.public.waitForTransactionReceipt({ hash, timeout: 90_000 });
  if (receipt.status !== 'success') throw new Error(`Transaction reverted on ${client.public.chain.name}: ${hash}`);
  return receipt;
}

export async function stepRunner(journalPath, config) {
  let journal;
  try {
    journal = JSON.parse(await readFile(journalPath, 'utf8'));
    if (JSON.stringify(journal.config) !== JSON.stringify(config)) {
      throw new Error('Deployment parameters differ from the saved journal. Use a new journal path.');
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    journal = { config, hashes: {} };
    await writeJSON(journalPath, journal);
  }
  return async function step(key, client, send) {
    let hash = journal.hashes[key];
    if (!hash) {
      hash = await send();
      journal.hashes[key] = hash;
      await writeJSON(journalPath, journal);
    }
    return confirmed(client, hash);
  };
}

export async function deploySuite({ clients, owner, agent, session, transport, step, local = false, callbackGas = 650_000n }) {
  const budgetId = keccak256(encodeAbiParameters(parseAbiParameters('string, address, string'), [
    'OneLimit', owner, `${transport}/${session}`,
  ]));
  const useOmni = transport === 'omni';
  const simulatedOmni = transport === 'anvil-omni';

  async function deployReceipt(key, network, name, args, upstream = false) {
    const contract = await artifact(name, upstream);
    const receipt = await step(key, clients[network], () => clients[network].wallet.deployContract({ ...contract, args }));
    if (!receipt.contractAddress) throw new Error(`Missing deployment address for ${key}`);
    return { address: getAddress(receipt.contractAddress), blockNumber: receipt.blockNumber };
  }

  async function deploy(...args) {
    return (await deployReceipt(...args)).address;
  }

  async function call(key, network, address, name, functionName, args = [], upstream = false) {
    const { abi } = await artifact(name, upstream);
    return step(key, clients[network], () => clients[network].wallet.writeContract({ address, abi, functionName, args }));
  }

  async function fund(key, network, to, value) {
    return step(key, clients[network], () => clients[network].wallet.sendTransaction({ to, value }));
  }

  let system;
  let coordinator = owner;
  if (useOmni || simulatedOmni) {
    system = simulatedOmni ? await deploy('demo-system', 'lasna', 'DemoOmni', []) : getAddress(networks.lasna.proxy);
    coordinator = await deploy('coordinator', 'lasna', 'OneLimitCoordinator', [
      system, budgetId, BigInt(networks.base.id), BigInt(networks.unichain.id), callbackGas,
    ]);
    if (useOmni) await fund('fund-coordinator', 'lasna', coordinator, parseEther(process.env.ONELIMIT_LASNA_RESERVE ?? '0.2'));
  }

  const chainData = {};
  for (const side of sides) {
    const chain = networks[side];
    const prefix = `${side}-`;
    const peer = side === 'base' ? 'unichain' : 'base';
    const initial = (side === 'base' ? 300n : 200n) * unit;
    const manager = local ? await deploy(prefix + 'manager', side, 'PoolManager', [owner], true) : getAddress(chain.manager);
    const proxy = useOmni ? getAddress(chain.proxy) : await deploy(prefix + 'proxy', side, 'DemoCallbackProxy', []);
    const usd = await deploy(prefix + 'usd', side, 'DemoToken', ['OneLimit Demo USDC', 'dUSDC', 6, 1_000_000n * unit]);
    const weth = await deploy(prefix + 'weth', side, 'DemoToken', ['OneLimit Demo WETH', 'dWETH', 18, parseEther('100')]);
    const { address: adapter, blockNumber: adapterBlock } = await deployReceipt(
      prefix + 'adapter', side, 'UniswapV4Swap', [manager, usd, weth, 3000, 60],
    );
    const { abi: adapterAbi } = await artifact('UniswapV4Swap');
    let pool;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        pool = await clients[side].public.readContract({
          abi: adapterAbi, address: adapter, functionName: 'poolKey', blockNumber: adapterBlock,
        });
        break;
      } catch (error) {
        if (attempt === 5) throw error;
        await sleep(400);
      }
    }
    const usdFirst = pool.currency0.toLowerCase() === usd.toLowerCase();
    await call(prefix + 'initialize', side, manager, 'PoolManager', 'initialize', [pool, sqrtPriceX96(usdFirst)], true);

    const liquidity = await deploy(prefix + 'seeder', side, 'PoolModifyLiquidityTest', [manager], true);
    await call(prefix + 'approve-usd', side, usd, 'DemoToken', 'approve', [liquidity, 50_000n * unit]);
    await call(prefix + 'approve-weth', side, weth, 'DemoToken', 'approve', [liquidity, parseEther('25')]);
    await call(prefix + 'seed', side, liquidity, 'PoolModifyLiquidityTest', 'modifyLiquidity', [
      pool, { tickLower: -887220, tickUpper: 887220, liquidityDelta: 1_000_000_000_000_000n, salt: `0x${'00'.repeat(32)}` }, '0x',
    ], true);
    await call(prefix + 'clear-usd-approval', side, usd, 'DemoToken', 'approve', [liquidity, 0n]);
    await call(prefix + 'clear-weth-approval', side, weth, 'DemoToken', 'approve', [liquidity, 0n]);

    const vault = await deploy(prefix + 'vault', side, 'TradingVault', [{
      owner, agent, input: usd, output: weth, adapter, initialAllowance: initial, budgetId,
      peerChain: BigInt(networks[peer].id), proxy, coordinator,
    }]);
    await call(prefix + 'approve-vault', side, usd, 'DemoToken', 'approve', [vault, cap]);
    const fundReceipt = await call(prefix + 'fund-vault', side, vault, 'TradingVault', 'deposit', [cap]);
    if (useOmni) await fund(prefix + 'callback-reserve', side, vault, parseEther(process.env.ONELIMIT_CALLBACK_RESERVE ?? '0.005'));
    chainData[side] = {
      id: chain.id, vault, manager, proxy, usd, weth, adapter,
      fromBlock: fundReceipt.blockNumber.toString(),
      initialAllowance: initial.toString(),
      rpc: local ? clients[side].rpc : chain.rpc,
      explorer: local ? null : chain.explorer,
    };
  }
  await call('link-base', 'base', chainData.base.vault, 'TradingVault', 'linkPeer', [chainData.unichain.vault]);
  await call('link-unichain', 'unichain', chainData.unichain.vault, 'TradingVault', 'linkPeer', [chainData.base.vault]);
  let activation;
  if (useOmni || simulatedOmni) {
    activation = await call('activate', 'lasna', coordinator, 'OneLimitCoordinator', 'activate', [
      chainData.base.vault, chainData.unichain.vault,
    ]);
  }

  return {
    schemaVersion: 1, session, transport, budgetId, cap: cap.toString(), owner, agent, chains: chainData,
    coordinator: activation ? {
      id: networks.lasna.id, address: coordinator, system, callbackGas: callbackGas.toString(), fromBlock: activation.blockNumber.toString(),
      rpc: local ? clients.lasna.rpc : networks.lasna.rpc,
      explorer: local ? null : networks.lasna.explorer,
    } : null,
  };
}

export function orderId(label) {
  return keccak256(stringToHex(label));
}
