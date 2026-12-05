import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { ContractFunctionRevertedError, parseAbiItem } from 'viem';
import { accountFromFile } from './deploy-testnet.mjs';
import { artifact, orderId, writeJSON } from './contracts.mjs';
import { cap, createClients, unit } from './networks.mjs';
import { readLogWindow } from '../web/log-window.js';
import {
  assertBudget, baseMinimum, chainPoint, deliverKeeper, eventFrom, getBudget, sendOrder, unichainMinimum,
} from './receipts.mjs';

const decisionEvent = parseAbiItem('event BudgetDecided(bytes32 indexed transferId, uint8 outcome)');
const creditEvent = parseAbiItem('event BudgetApplied(bytes32 indexed transferId, uint8 outcome)');
const reactedEvent = parseAbiItem('event Routed(bytes32 indexed transferId, uint8 stage, uint8 outcome)');

export function summarize(trials) {
  const rows = new Map();
  for (const trial of trials) {
    const key = `${trial.transport}/${trial.quoteSeconds}`;
    if (!rows.has(key)) rows.set(key, { transport: trial.transport, quoteSeconds: trial.quoteSeconds, trials: [] });
    rows.get(key).trials.push(trial);
  }
  return [...rows.values()].map(({ transport, quoteSeconds, trials: group }) => {
    const fills = group.filter((trial) => trial.status === 'filled');
    const seconds = fills.map((trial) => trial.originToFillSeconds).sort((a, b) => a - b);
    const wallMs = fills.map((trial) => trial.observedMs).filter(Number.isFinite).sort((a, b) => a - b);
    const pct = (values, p) => values.length ? values[Math.ceil(values.length * p) - 1] : null;
    return {
      transport, quoteSeconds, attempts: group.length, fills: fills.length,
      fillRate: fills.length / group.length,
      p50ChainSeconds: pct(seconds, 0.5), p95ChainSeconds: pct(seconds, 0.95),
      p50ObserverMs: pct(wallMs, 0.5), p95ObserverMs: pct(wallMs, 0.95),
      outcomes: Object.fromEntries([...new Set(group.map((trial) => trial.status))].map((status) => [
        status, group.filter((trial) => trial.status === status).length,
      ])),
    };
  });
}

async function collectLogs(client, address, event, transferId, fromBlock) {
  const toBlock = await client.public.getBlockNumber();
  return readLogWindow(client.public, { address, event, args: { transferId } }, fromBlock, toBlock);
}

async function followOmni(clients, manifest, transferId, startBlocks, started, points) {
  const seen = new Set();
  const stages = new Set();
  let applied;
  // The order can expire before Reactive finishes returning the budget decision.
  const stopAt = performance.now() + 30_000;
  for (;;) {
    const streams = [
      ['base', manifest.chains.base.vault, decisionEvent, 'Source decided'],
      ['lasna', manifest.coordinator.address, reactedEvent, 'Lasna reacted'],
      ['unichain', manifest.chains.unichain.vault, creditEvent, 'Credit resolved'],
    ];
    const batches = await Promise.allSettled(streams.map(([side, address, event]) => (
      collectLogs(clients[side], address, event, transferId, startBlocks[side])
    )));
    for (const [index, batch] of batches.entries()) {
      if (batch.status === 'rejected') continue;
      const logs = batch.value;
      const [side, , , phase] = streams[index];
      for (const log of logs) {
        if (side === 'lasna') stages.add(log.args.stage);
        if (seen.has(log.transactionHash)) continue;
        seen.add(log.transactionHash);
        const receipt = await clients[side].public.getTransactionReceipt({ hash: log.transactionHash });
        points.push(await chainPoint(clients[side], receipt, phase, started));
        if (side === 'unichain') applied = receipt;
      }
    }
    if ((applied && stages.has(1) && stages.has(2)) || performance.now() >= stopAt) return applied;
    await sleep(350);
  }
}

export async function runTrial({ clients, agentClients, manifest, quoteSeconds, index, race }) {
  const { abi } = await artifact('TradingVault');
  const budget = await getBudget(clients, manifest);
  if (budget.base.available !== 300n * unit || budget.unichain.available !== 200n * unit
      || budget.base.spent !== 0n || budget.unichain.spent !== 0n) {
    throw new Error(`Use a fresh 300/200 deployment for trial ${index}`);
  }
  const startBlocks = Object.fromEntries(await Promise.all(
    Object.entries(clients).filter(([side]) => side !== 'lasna' || manifest.transport === 'omni').map(async ([side, client]) => (
      [side, await client.public.getBlockNumber()]
    )),
  ));
  const orderLabel = `${manifest.session}-bench-${index}`;
  const started = performance.now();
  const points = [];
  const base = { transport: manifest.transport, quoteSeconds, trial: index, budgetId: manifest.budgetId };
  if (race === 'base') {
    const baseDeadline = (await clients.base.public.getBlock()).timestamp + 60n;
    const baseTrade = await sendOrder(agentClients, manifest, 'base', `${orderLabel}-base`, 300n * unit, baseMinimum, baseDeadline, false);
    if (!eventFrom(baseTrade.receipt, abi, 'OrderFilled', manifest.chains.base.vault)) throw new Error('Missing Base fill');
    points.push(await chainPoint(clients.base, baseTrade.receipt, 'Base trade filled', started));
  }
  const deadline = (await clients.unichain.public.getBlock()).timestamp + BigInt(quoteSeconds);

  if (manifest.transport === 'fixed') {
    try {
      await clients.unichain.public.simulateContract({
        address: manifest.chains.unichain.vault, abi, functionName: 'submitAndExecute',
        args: [orderId(orderLabel), 400n * unit, unichainMinimum, deadline], account: manifest.agent,
      });
    } catch (error) {
      if (error.walk?.((cause) => cause instanceof ContractFunctionRevertedError)?.data?.errorName === 'InsufficientAllowance') {
        return { ...base, status: 'fixed-cap-denied', timeline: points, simulatedRejection: true };
      }
      throw error;
    }
    throw new Error('The fixed allocation accepted a 400 USDC trade');
  }

  const { id, receipt } = await sendOrder(
    agentClients, manifest, 'unichain', orderLabel, 400n * unit, unichainMinimum, deadline, true,
  );
  const request = eventFrom(receipt, abi, 'BudgetRequested', manifest.chains.unichain.vault);
  if (!request) throw new Error('The opening transaction did not emit a budget request');
  const startPoint = await chainPoint(clients.unichain, receipt, 'Order requested', started);
  points.push(startPoint);
  let applied;

  if (manifest.transport === 'keeper') {
    const source = await deliverKeeper(clients, manifest, 'base', 'releaseQuota', [request.args.move]);
    points.push(await chainPoint(clients.base, source, 'Source decided', started));
    const decision = eventFrom(source, abi, 'BudgetDecided', manifest.chains.base.vault);
    if (!decision || decision.args.transferId !== request.args.transferId) throw new Error('Invalid source decision');
    applied = await deliverKeeper(clients, manifest, 'unichain', 'applyQuota', [decision.args.transferId, decision.args.outcome]);
    points.push(await chainPoint(clients.unichain, applied, 'Credit resolved', started));
  } else {
    applied = await followOmni(clients, manifest, request.args.transferId, startBlocks, started, points);
  }

  const result = { ...base, race, orderId: id, transferId: request.args.transferId, timeline: points };
  if (!applied) return { ...result, status: 'callback-unresolved' };
  const fill = eventFrom(applied, abi, 'OrderFilled', manifest.chains.unichain.vault);
  const appliedEvent = eventFrom(applied, abi, 'BudgetApplied', manifest.chains.unichain.vault);
  if (!appliedEvent || appliedEvent.args.transferId !== request.args.transferId) throw new Error('Invalid applied receipt');
  const finalBudget = await getBudget(clients, manifest);
  assertBudget(finalBudget);
  result.finalBudget = finalBudget;
  if (!fill) {
    const deferred = eventFrom(applied, abi, 'FillDeferred', manifest.chains.unichain.vault);
    return {
      ...result, status: appliedEvent.args.outcome === 2 ? 'source-denied' : 'fill-deferred',
      reason: deferred?.args.reason,
    };
  }
  if (fill.args.orderId !== id) throw new Error('Applied allowance filled another order');
  const terminal = points.find((point) => point.hash === applied.transactionHash);
  if (race === 'unichain') {
    try {
      const baseDeadline = (await clients.base.public.getBlock()).timestamp + 60n;
      await clients.base.public.simulateContract({
        address: manifest.chains.base.vault, abi, functionName: 'submitAndExecute', account: manifest.agent,
        args: [orderId(`${orderLabel}-base`), 300n * unit, baseMinimum, baseDeadline],
      });
    } catch (error) {
      if (error.walk?.((cause) => cause instanceof ContractFunctionRevertedError)?.data?.errorName !== 'InsufficientAllowance') throw error;
      result.baseRival = { status: 'allowance-denied', simulated: true };
    }
    if (!result.baseRival) throw new Error('The Base rival should have failed');
  }
  return {
    ...result, status: 'filled', originToFillSeconds: terminal.timestamp - startPoint.timestamp,
    observedMs: Math.max(0, terminal.elapsedMs - startPoint.elapsedMs), amountOut: fill.args.amountOut,
  };
}

async function main() {
  const [argument, input = 'results/benchmark.json'] = process.argv.slice(2);
  if (argument === '--summarize') {
    const file = JSON.parse(await readFile(input, 'utf8'));
    console.table(summarize(file.trials));
    return;
  }
  if (!argument) throw new Error('Usage: npm run bench -- <trial-matrix.json> [output.json]');
  const matrix = JSON.parse(await readFile(argument, 'utf8'));
  const account = await accountFromFile(process.env.ONELIMIT_PRIVATE_KEY_FILE);
  const agent = process.env.ONELIMIT_AGENT_KEY_FILE ? await accountFromFile(process.env.ONELIMIT_AGENT_KEY_FILE) : account;
  const clients = createClients({ account, useEnv: true });
  const agentClients = createClients({ account: agent, useEnv: true });
  await Promise.all(Object.values(clients).map(async (client) => {
    if (await client.public.getChainId() !== client.public.chain.id) throw new Error('Unexpected chain ID');
  }));
  const trials = [];
  for (const [index, config] of matrix.trials.entries()) {
    const manifest = JSON.parse(await readFile(config.deployment, 'utf8'));
    if (manifest.owner.toLowerCase() !== account.address.toLowerCase() || manifest.agent.toLowerCase() !== agent.address.toLowerCase()) {
      throw new Error('The benchmark uses the owner and agent from each deployment');
    }
    if (!['omni', 'keeper', 'fixed'].includes(manifest.transport)) throw new Error('Use a live testnet deployment manifest');
    if (!Number.isInteger(config.quoteSeconds) || config.quoteSeconds < 1 || config.quoteSeconds > 120) {
      throw new Error('Trial quote seconds must be an integer from 1 to 120');
    }
    let trial;
    try {
      trial = await runTrial({ clients, agentClients, manifest, quoteSeconds: config.quoteSeconds, index });
    } catch (error) {
      trial = { transport: manifest.transport, quoteSeconds: config.quoteSeconds, trial: index, status: 'error' };
      console.error(`Trial ${index}: ${error.shortMessage ?? error.name}`);
    }
    trials.push({ ...trial, deployment: config.deployment });
    await writeJSON(input, { schemaVersion: 1, trials, summary: summarize(trials) });
  }
  console.table(summarize(trials));
}

if (import.meta.main) {
  main().catch((error) => { console.error(error.shortMessage ?? error.message); process.exitCode = 1; });
}
