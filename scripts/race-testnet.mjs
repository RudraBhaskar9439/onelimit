import { readFile } from 'node:fs/promises';
import { accountFromFile } from './deploy-testnet.mjs';
import { writeJSON } from './contracts.mjs';
import { createClients } from './networks.mjs';
import { runTrial } from './benchmark.mjs';

async function main() {
  const [path, winner, output = `results/race-${winner}.json`] = process.argv.slice(2);
  if (!path || !['base', 'unichain'].includes(winner)) {
    throw new Error('Usage: npm run race:testnet -- <Omni deployment manifest> <base|unichain> [evidence JSON]');
  }
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  if (manifest.transport !== 'omni') throw new Error('An Omni deployment manifest is required.');
  const account = await accountFromFile(process.env.ONELIMIT_PRIVATE_KEY_FILE);
  const agent = process.env.ONELIMIT_AGENT_KEY_FILE ? await accountFromFile(process.env.ONELIMIT_AGENT_KEY_FILE) : account;
  if (account.address.toLowerCase() !== manifest.owner.toLowerCase() || agent.address.toLowerCase() !== manifest.agent.toLowerCase()) {
    throw new Error('The testnet signers do not match this deployment.');
  }
  const clients = createClients({ account, useEnv: true });
  const agentClients = createClients({ account: agent, useEnv: true });
  await Promise.all(Object.values(clients).map(async (client) => {
    if (await client.public.getChainId() !== client.public.chain.id) throw new Error('Unexpected chain ID');
  }));
  const trial = await runTrial({ clients, agentClients, manifest, quoteSeconds: 30, index: 0, race: winner });
  await writeJSON(output, { schemaVersion: 1, trials: [{ ...trial, deployment: path }] });
  const expected = winner === 'base' ? 'source-denied' : 'filled';
  console.log(`Observed ${trial.status}. Receipts: ${output}`);
  if (trial.status !== expected) process.exitCode = 1;
}

main().catch((error) => { console.error(error.shortMessage ?? error.message); process.exitCode = 1; });
