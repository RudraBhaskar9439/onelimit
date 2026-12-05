import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { formatEther, getAddress, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { createClients, networks, sides } from './networks.mjs';
import { deploySuite, stepRunner, writeJSON } from './contracts.mjs';

async function preflight(clients, owner, agent, transport) {
  const keys = transport === 'omni' ? [...sides, 'lasna'] : sides;
  const checks = await Promise.all(keys.map(async (key) => {
    const client = clients[key].public;
    const network = networks[key];
    const chainId = await client.getChainId();
    if (chainId !== network.id) throw new Error(`${network.name} RPC reports chain ID ${chainId}`);
    const addresses = [network.manager, transport === 'omni' ? network.proxy : undefined].filter(Boolean);
    for (const address of addresses) {
      const code = await client.getCode({ address });
      if (!code || code === '0x') throw new Error(`Missing code at ${address} on ${network.name}`);
    }

    const minimum = key === 'lasna'
      ? parseEther(process.env.ONELIMIT_LASNA_RESERVE ?? '0.2') + parseEther('0.05')
      : transport === 'omni'
        ? parseEther(process.env.ONELIMIT_CALLBACK_RESERVE ?? '0.005') + parseEther('0.003')
        : parseEther('0.003');
    const balance = owner ? await client.getBalance({ address: owner }) : null;
    const agentBalance = agent && agent !== owner && key !== 'lasna' ? await client.getBalance({ address: agent }) : null;
    return {
      chain: network.name, chainId, contractCode: 'present',
      ownerBalance: balance === null ? 'address not supplied' : `${formatEther(balance)} ${network.symbol}`,
      agentBalance: agentBalance === null ? 'same signer or not applicable' : formatEther(agentBalance),
      estimatedMinimum: `${formatEther(minimum)} ${network.symbol}`,
      ready: balance !== null && balance >= minimum && (agentBalance === null || agentBalance > 0n),
    };
  }));
  console.table(checks);
  return checks.every((check) => check.ready);
}

export async function accountFromFile(path) {
  if (!path) throw new Error('Set ONELIMIT_PRIVATE_KEY_FILE to a private local file for a dedicated test wallet.');
  const raw = (await readFile(path, 'utf8')).trim();
  if (!/^(?:0x)?[\da-f]{64}$/i.test(raw)) throw new Error('The test wallet file must contain a 32-byte hex key.');
  return privateKeyToAccount(raw.startsWith('0x') ? raw : `0x${raw}`);
}

async function main() {
  const [mode = '--preflight', session = 'demo-01', transport = 'omni'] = process.argv.slice(2);
  if (!['--preflight', '--broadcast'].includes(mode) || !['omni', 'keeper', 'fixed'].includes(transport)) {
    throw new Error('Usage: deploy-testnet.mjs [--preflight|--broadcast] [session] [omni|keeper|fixed]');
  }
  if (!/^[a-z0-9][a-z0-9-]{0,38}$/.test(session)) throw new Error('Use a lowercase session name with letters, digits, or hyphens.');
  const account = mode === '--broadcast' ? await accountFromFile(process.env.ONELIMIT_PRIVATE_KEY_FILE) : undefined;
  const owner = account?.address ?? (process.env.ONELIMIT_DEPLOYER_ADDRESS && getAddress(process.env.ONELIMIT_DEPLOYER_ADDRESS));
  const agent = process.env.ONELIMIT_AGENT_ADDRESS ? getAddress(process.env.ONELIMIT_AGENT_ADDRESS) : owner;
  const clients = createClients({ account, useEnv: true });
  const ready = await preflight(clients, owner, agent, transport);
  if (mode !== '--broadcast') return;
  if (!ready) throw new Error('Fund the configured test wallet on the networks marked unready before broadcasting.');
  execFileSync('forge', ['build', '--offline'], { stdio: 'inherit' });
  const deploymentName = `${transport}-${session}`;
  const journalPath = `deployments/${deploymentName}.journal.local.json`;
  let saved;
  try {
    saved = JSON.parse(await readFile(journalPath, 'utf8')).config;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const legacy = saved && saved.callbackGas === undefined;
  const callbackGas = BigInt(process.env.ONELIMIT_CALLBACK_GAS ?? saved?.callbackGas ?? (legacy ? '650000' : '1000000'));
  if (callbackGas < 100_000n || callbackGas > 2_000_000n || legacy && callbackGas !== 650_000n) {
    throw new Error('Use 100000–2000000 units of callback gas and preserve the gas limit of a resumed deployment.');
  }
  const step = await stepRunner(journalPath, {
    owner, agent, session, transport,
    ...(!legacy && { callbackGas: callbackGas.toString() }),
    lasnaReserve: process.env.ONELIMIT_LASNA_RESERVE ?? '0.2',
    callbackReserve: process.env.ONELIMIT_CALLBACK_RESERVE ?? '0.005',
  });
  const manifest = await deploySuite({ clients, owner, agent, session, transport, step, callbackGas });
  const path = `deployments/${deploymentName}.json`;
  await writeJSON(path, manifest);
  console.log(`Deployment complete. Manifest: ${path}`);
}

if (import.meta.main) {
  main().catch((error) => { console.error(error.shortMessage ?? error.message); process.exitCode = 1; });
}
