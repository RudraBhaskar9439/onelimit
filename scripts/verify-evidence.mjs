import { readFile } from 'node:fs/promises';
import { artifact } from './contracts.mjs';
import { createClients } from './networks.mjs';
import { eventFrom } from './receipts.mjs';

async function main() {
  const [path] = process.argv.slice(2);
  if (!path) throw new Error('Usage: npm run verify:evidence -- <live evidence JSON>');
  const data = JSON.parse(await readFile(path, 'utf8'));
  if (data.schemaVersion !== 1 || !data.trials?.length) throw new Error('Expected recorded live trials');
  const clients = createClients({ useEnv: true });
  const { abi } = await artifact('TradingVault');
  const { abi: coordinatorAbi } = await artifact('OneLimitCoordinator');
  let checked = 0;
  for (const trial of data.trials) {
    const manifest = JSON.parse(await readFile(trial.deployment, 'utf8'));
    if (manifest.budgetId !== trial.budgetId && trial.status !== 'error') throw new Error('Wrong deployment for trial');
    const matches = { request: false, decision: false, credit: false, fill: false, reaction: false };
    for (const point of trial.timeline ?? []) {
      const [side, route] = Object.entries(clients).find(([, network]) => network.public.chain.id === point.chain) ?? [];
      if (!route) throw new Error(`Unexpected chain ${point.chain}`);
      const receipt = await route.public.getTransactionReceipt({ hash: point.hash });
      const block = await route.public.getBlock({ blockNumber: receipt.blockNumber });
      if (receipt.status !== 'success' || block.hash !== receipt.blockHash || receipt.blockHash !== point.blockHash
          || String(receipt.blockNumber) !== point.block || Number(block.timestamp) !== point.timestamp) {
        throw new Error(`Receipt no longer matches the recorded canonical block for ${point.hash}`);
      }
      const vault = manifest.chains[side]?.vault;
      const usesTransfer = (name) => vault && eventFrom(receipt, abi, name, vault)?.args.transferId === trial.transferId;
      if (trial.transferId && side === 'unichain') {
        matches.request ||= Boolean(usesTransfer('BudgetRequested'));
        matches.credit ||= Boolean(usesTransfer('BudgetApplied'));
        matches.fill ||= eventFrom(receipt, abi, 'OrderFilled', vault)?.args.orderId === trial.orderId;
      } else if (trial.transferId && side === 'base') {
        matches.decision ||= Boolean(usesTransfer('BudgetDecided'));
      } else if (trial.transferId && side === 'lasna' && manifest.coordinator) {
        matches.reaction ||= eventFrom(receipt, coordinatorAbi, 'Routed', manifest.coordinator.address)?.args.transferId === trial.transferId;
      }
      checked++;
    }
    if (['filled', 'source-denied', 'fill-deferred'].includes(trial.status)
        && (!matches.request || !matches.decision || !matches.credit || (manifest.transport === 'omni' && !matches.reaction)
            || (trial.status === 'filled' && !matches.fill))) {
      throw new Error(`Trial ${trial.trial} has incomplete or unmatched evidence`);
    }
  }
  console.log(`Verified ${checked} live receipts against canonical blocks.`);
}

main().catch((error) => { console.error(error.shortMessage ?? error.message); process.exitCode = 1; });
