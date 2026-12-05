import {
  createPublicClient, createWalletClient, custom, defineChain, getAddress, http, isAddress, keccak256, parseAbi, parseUnits,
  stringToHex, zeroAddress,
} from 'viem';
import { readLogWindow } from './log-window.js';

const vaultAbi = parseAbi([
  'function available() view returns (uint256)',
  'function spent() view returns (uint256)',
  'function submitAndExecute(bytes32 orderId, uint128 amountIn, uint128 minimumOut, uint64 deadline) returns (uint256)',
  'function submitAndRequest(bytes32 orderId, uint128 amountIn, uint128 minimumOut, uint64 deadline) returns (bytes32)',
  'event BudgetRequested(bytes32 indexed transferId, (bytes32 budgetId,uint256 sourceChain,uint256 destinationChain,address sourceVault,address destinationVault,bytes32 orderId,uint128 amount,uint64 deadline,uint64 nonce) move)',
  'event BudgetDecided(bytes32 indexed transferId, uint8 outcome)',
  'event BudgetApplied(bytes32 indexed transferId, uint8 outcome)',
  'event OrderFilled(bytes32 indexed orderId, uint256 amountIn, uint256 amountOut, uint256 remaining)',
  'event FillDeferred(bytes32 indexed orderId, bytes4 reason)',
  'error InsufficientAllowance()',
  'error PendingTransfer()',
  'error ExpiredOrder()',
  'error Unauthorized()',
]);
const reaction = parseAbi(['event Routed(bytes32 indexed transferId, uint8 stage, uint8 outcome)'])[0];
const tokenAbi = parseAbi(['function balanceOf(address account) view returns (uint256)']);
const names = { base: 'Base Sepolia', unichain: 'Unichain Sepolia', lasna: 'Reactive Lasna' };

const MAX_UINT128 = (1n << 128n) - 1n;
const chainIds = { base: 84532, unichain: 1301, lasna: 5318007 };
const originSides = ['base', 'unichain'];

function validAddress(value) {
  return typeof value === 'string' && isAddress(value) && getAddress(value) !== zeroAddress;
}

function secureURL(value, label) {
  const url = typeof value === 'string' && URL.canParse(value) ? new URL(value) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.hash) {
    throw new Error(`Expected a public HTTPS ${label} URL.`);
  }
  return url;
}

export function validateDeployment(data) {
  if (data?.schemaVersion !== 1 || data.transport !== 'omni' || !validAddress(data.agent)
      || typeof data.cap !== 'string' || !/^[1-9][0-9]{0,38}$/.test(data.cap) || BigInt(data.cap) > MAX_UINT128) {
    throw new Error('Expected a live Omni demo deployment manifest.');
  }
  const validated = {};
  for (const [side, expected] of Object.entries(chainIds)) {
    const config = side === 'lasna' ? data.coordinator : data.chains?.[side];
    const address = side === 'lasna' ? config?.address : config?.vault;
    if (config?.id !== expected || !validAddress(address)
        || typeof config.fromBlock !== 'string' || !/^[0-9]{1,20}$/.test(config.fromBlock)
        || (side !== 'lasna' && !validAddress(config.usd))) {
      throw new Error(`Invalid ${names[side]} deployment.`);
    }
    const rpc = secureURL(config.rpc, `${names[side]} RPC`);
    const explorer = secureURL(config.explorer, `${names[side]} explorer`);
    if (explorer.search) throw new Error(`Expected an explorer base URL for ${names[side]}.`);
    validated[side] = { ...config, rpc: rpc.href, explorer: explorer.href.replace(/\/+$/, '') };
  }
  return {
    ...data,
    chains: { base: validated.base, unichain: validated.unichain },
    coordinator: validated.lasna,
  };
}

export async function loadDeployment(fetcher = fetch) {
  const base = import.meta.env?.BASE_URL ?? '/';
  const response = await fetcher(`${base}deployment.json`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (response.status === 404 || response.ok && !response.headers.get('content-type')?.includes('json')) {
    throw new Error('Add the live deployment manifest to public/deployment.json to connect.');
  }
  if (!response.ok) throw new Error(`Could not load the deployment (HTTP ${response.status}).`);
  return validateDeployment(await response.json());
}

export function chainClients(manifest) {
  const configs = { ...manifest.chains, lasna: manifest.coordinator };
  return Object.fromEntries(Object.keys(chainIds).map((side) => {
    const config = configs[side];
    const chain = defineChain({
      id: config.id, name: names[side],
      nativeCurrency: { name: side === 'lasna' ? 'lREACT' : 'ETH', symbol: side === 'lasna' ? 'lREACT' : 'ETH', decimals: 18 },
      rpcUrls: { default: { http: [config.rpc] } },
      blockExplorers: { default: { name: 'Explorer', url: config.explorer } },
    });
    return [side, { config, chain, public: createPublicClient({ chain, transport: http(config.rpc, { retryCount: 0, timeout: 6000 }) }) }];
  }));
}

export async function readBalances(clients) {
  return Object.fromEntries(await Promise.all(originSides.map(async (side) => {
    const { public: rpc, config } = clients[side];
    const blockNumber = await rpc.getBlockNumber();
    const [available, spent, balance] = await Promise.all([
      rpc.readContract({ address: config.vault, abi: vaultAbi, functionName: 'available', blockNumber }),
      rpc.readContract({ address: config.vault, abi: vaultAbi, functionName: 'spent', blockNumber }),
      rpc.readContract({ address: config.usd, abi: tokenAbi, functionName: 'balanceOf', args: [config.vault], blockNumber }),
    ]);
    return [side, { available, spent, balance, blockNumber }];
  })));
}

const titles = {
  BudgetRequested: 'Allowance requested',
  BudgetDecided: 'Source decision recorded',
  BudgetApplied: 'Destination decision applied',
  OrderFilled: 'Order filled',
  FillDeferred: 'Order deferred',
  Routed: 'Reactive processed the transfer',
};

export async function readActivity(clients) {
  const batches = await Promise.all(Object.entries(clients).map(async ([side, { public: rpc, config }]) => {
    const toBlock = await rpc.getBlockNumber();
    const start = BigInt(config.fromBlock);
    if (start > toBlock) return [];
    const recent = toBlock > 1200n ? toBlock - 1200n : 0n;
    const logs = await readLogWindow(rpc, {
      address: config.vault ?? config.address,
      events: side === 'lasna' ? [reaction] : vaultAbi.filter((item) => item.type === 'event'),
    }, start > recent ? start : recent, toBlock);
    const last = logs.slice(-8);
    const times = new Map();
    await Promise.all([...new Set(last.map((log) => log.blockNumber))].map(async (blockNumber) => {
      const block = await rpc.getBlock({ blockNumber });
      times.set(blockNumber, Number(block.timestamp));
    }));
    return last.map((log) => ({
      chain: side,
      id: `${side}/${log.transactionHash}/${log.logIndex}`,
      blockNumber: log.blockNumber,
      title: titles[log.eventName],
      timestamp: times.get(log.blockNumber),
      index: log.logIndex,
      detail: log.args.transferId ? `Transfer ${log.args.transferId.slice(0, 10)}…`
        : log.args.orderId ? `Order ${log.args.orderId.slice(0, 10)}…` : '',
      link: `${config.explorer}/tx/${log.transactionHash}`,
      status: log.eventName === 'OrderFilled' ? 'good' : log.args.outcome === 2 || log.eventName === 'FillDeferred' ? 'stop' : 'neutral',
    })).filter((event) => event.title);
  }));
  return batches.flat().sort((a, b) => {
    if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
    if (a.chain !== b.chain) return a.chain.localeCompare(b.chain);
    if (a.blockNumber !== b.blockNumber) return a.blockNumber < b.blockNumber ? -1 : 1;
    return a.index - b.index;
  }).slice(-14);
}

function injectedProvider(provider) {
  if (!provider?.request) throw new Error('Open OneLimit in a browser with an Ethereum wallet.');
  return provider;
}

async function requireAgent(expected, provider, method) {
  const [account] = await provider.request({ method });
  if (!validAddress(account) || getAddress(account) !== getAddress(expected)) {
    throw new Error(`Switch to the configured agent wallet (${expected.slice(0, 8)}…).`);
  }
  return getAddress(account);
}

export async function connectAgent(expected, provider = globalThis.window?.ethereum) {
  return requireAgent(expected, injectedProvider(provider), 'eth_requestAccounts');
}

export function parseOrder(input, minimum, duration, cap) {
  if ([input, minimum, duration].some((value) => typeof value !== 'string' || value.length > 78)
      || !/^\d+(\.\d{1,6})?$/.test(input) || !/^\d+(\.\d{1,18})?$/.test(minimum) || !/^\d+$/.test(duration)) {
    throw new Error('Enter decimal token amounts and a whole number of seconds.');
  }
  const parsed = { input: parseUnits(input, 6), minimum: parseUnits(minimum, 18), duration: BigInt(duration) };
  if (parsed.input <= 0n || parsed.input > cap || parsed.minimum <= 0n
      || parsed.minimum > MAX_UINT128 || parsed.duration < 1n || parsed.duration > 120n) {
    throw new Error('Use a positive order within the cap, a positive minimum output, and 1–120 seconds.');
  }
  return { id: keccak256(stringToHex(crypto.randomUUID())), ...parsed };
}

async function selectWalletChain(client, provider) {
  const chainId = `0x${client.chain.id.toString(16)}`;
  const onCorrectChain = async () => Number(await provider.request({ method: 'eth_chainId' })) === client.chain.id;
  if (await onCorrectChain()) return;
  const switchChain = () => provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
  try {
    await switchChain();
  } catch (error) {
    if (Number(error.code) !== 4902) throw error;
    await provider.request({
      method: 'wallet_addEthereumChain',
      params: [{
        chainId, chainName: client.chain.name, nativeCurrency: client.chain.nativeCurrency,
        rpcUrls: [client.config.rpc], blockExplorerUrls: [client.config.explorer],
      }],
    });
    if (!await onCorrectChain()) await switchChain();
  }
  if (!await onCorrectChain()) throw new Error(`Switch the wallet to ${client.chain.name} before submitting.`);
}

export async function submitLive(client, agent, { id, input, minimum, duration }, {
  provider = globalThis.window?.ethereum,
  onBroadcast = () => {},
} = {}) {
  provider = injectedProvider(provider);
  await selectWalletChain(client, provider);
  const account = await requireAgent(agent, provider, 'eth_accounts');
  const { timestamp, number } = await client.public.getBlock();
  const available = await client.public.readContract({
    address: client.config.vault, abi: vaultAbi, functionName: 'available', blockNumber: number,
  });
  const { request } = await client.public.simulateContract({
    address: client.config.vault, abi: vaultAbi, account,
    functionName: input > available ? 'submitAndRequest' : 'submitAndExecute',
    args: [id, input, minimum, timestamp + duration],
  });
  const wallet = createWalletClient({ account, chain: client.chain, transport: custom(provider) });
  const hash = await wallet.writeContract(request);
  let link = `${client.config.explorer}/tx/${hash}`;
  onBroadcast(link);
  let receipt;
  let replacement;
  try {
    receipt = await client.public.waitForTransactionReceipt({
      hash,
      timeout: 45_000,
      onReplaced: ({ reason, transactionReceipt }) => {
        replacement = reason;
        link = `${client.config.explorer}/tx/${transactionReceipt.transactionHash}`;
        onBroadcast(link);
      },
    });
  } catch {
    throw new Error('Confirmation is pending or unavailable. Check the submitted transaction before retrying.');
  }
  if (replacement && replacement !== 'repriced') {
    throw new Error('The wallet cancelled or replaced the order. Review the replacement transaction before retrying.');
  }
  if (receipt.status !== 'success') throw new Error('The order reverted on-chain. Check the latest allowance and try again.');
  return link;
}
