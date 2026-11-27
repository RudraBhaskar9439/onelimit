import { readFile } from 'node:fs/promises';
import { createClients } from './networks.mjs';
import { captureEvidence } from './evidence.mjs';

async function main() {
  const [path] = process.argv.slice(2);
  if (!path) throw new Error('Usage: npm run verify:evidence -- <live evidence JSON>');
  const data = JSON.parse(await readFile(path, 'utf8'));
  if (data.schemaVersion !== 1 || !data.trials?.length) throw new Error('Expected recorded live trials');
  const clients = createClients({ useEnv: true });
  let checked = 0;
  let completed = 0;
  for (const trial of data.trials) {
    const manifest = JSON.parse(await readFile(trial.deployment, 'utf8'));
    if (manifest.budgetId !== trial.budgetId && trial.status !== 'error') throw new Error('Wrong deployment for trial');
    const { verified } = await captureEvidence(clients, manifest, { ...trial, timeline: trial.timeline ?? [] });
    checked += verified.receiptCount;
    if (verified.finalized) completed++;
  }
  console.log(`Verified ${checked} live receipts and ${completed} complete decision paths.`);
}

main().catch((error) => { console.error(error.shortMessage ?? error.message); process.exitCode = 1; });
