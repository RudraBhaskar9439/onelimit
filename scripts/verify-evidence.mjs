import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { createClients } from './networks.mjs';
import { captureEvidence } from './evidence.mjs';

async function main() {
  const [path] = process.argv.slice(2);
  if (!path) throw new Error('Usage: npm run verify:evidence -- <live evidence JSON>');
  const data = JSON.parse(await readFile(path, 'utf8'));
  const trials = Array.isArray(data.trials) ? data.trials : [];
  const records = data.source === 'live-testnet' ? data.records : trials.map((trial) => ({ trial }));
  if (data.schemaVersion !== 1 || !Array.isArray(records) || records.length === 0) {
    throw new Error('Expected a published live evidence file or recorded live trials');
  }
  const clients = createClients({ useEnv: true });
  let checked = 0;
  let completed = 0;
  for (const { trial, manifest: embedded, verified: published } of records) {
    const manifest = embedded ?? JSON.parse(await readFile(trial.deployment, 'utf8'));
    if (manifest.budgetId !== trial.budgetId && trial.status !== 'error') throw new Error('Wrong deployment for trial');
    const { verified } = await captureEvidence(clients, manifest, { ...trial, timeline: trial.timeline ?? [] });
    if (published) {
      const canonical = JSON.parse(JSON.stringify(verified, (_, value) =>
        typeof value === 'bigint' ? value.toString() : value));
      if (!isDeepStrictEqual(published, canonical)) {
        throw new Error(`Published verification differs from receipts for ${manifest.session}`);
      }
    }
    checked += verified.receiptCount;
    if (verified.finalized) completed++;
  }
  console.log(`Verified ${checked} live receipts and ${completed} complete decision paths.`);
}

main().catch((error) => { console.error(error.shortMessage ?? error.message); process.exitCode = 1; });
