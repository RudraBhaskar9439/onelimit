import {
  createPublicClient, createWalletClient, custom, defineChain, getAddress, http, isAddress, keccak256, parseAbi, parseUnits,
  stringToHex,
} from 'viem';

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

function assertHTTPS(value) {
  if (new URL(value).protocol !== 'https:') throw new Error('Use HTTPS testnet RPCs and explorer links.');
}

export function validateDeployment(data) {
  if (data?.schemaVersion !== 1 || data.transport !== 'omni' || !isAddress(data.agent)
      || !/^[1-9][0-9]{0,38}$/.test(data.cap)) throw new Error('Expected a live Omni demo deployment manifest.');
  for (const [side, expected] of Object.entries({ base: 84532, unichain: 1301, lasna: 5318007 })) {
    const config = side === 'lasna' ? data.coordinator : data.chains?.[side];
    if (config?.id !== expected || !isAddress(config.vault ?? config.address) || !/^[0-9]+$/.test(config.fromBlock)
        || (side !== 'lasna' && !isAddress(config.usd))) throw new Error(`Invalid ${names[side]} deployment.`);
    assertHTTPS(config.rpc);
    assertHTTPS(config.explorer);
  }
  return data;
}

export async function loadDeployment() {
  const response = await fetch(`${import.meta.env.BASE_URL}deployment.json`, { cache: 'no-store' });
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) {
    throw new Error('Add the live deployment manifest to public/deployment.json to connect.');
  }
  return validateDeployment(await response.json());
}

export function chainClients(manifest) {
  const configs = { ...manifest.chains, lasna: manifest.coordinator };
  return Object.fromEntries(Object.entries(configs).map(([side, config]) => {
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
  return Object.fromEntries(await Promise.all(['base', 'unichain'].map(async (side) => {
    const { public: rpc, config } = clients[side];
    const blockNumber = await rpc.getBlockNumber();
    const [available, spent, balance] = await Promise.all([
      rpc.readContract({ address: config.vault, abi: vaultAbi, functionName: 'available', blockNumber }),
      rpc.readContract({ address: config.vault, abi: vaultAbi, functionName: 'spent', blockNumber }),
      rpc.readContract({ address: config.usd, abi: tokenAbi, functionName: 'balanceOf', args: [config.vault], blockNumber }),
    ]);
    return [side, { available, spent, balance }];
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
    const logs = await rpc.getLogs({
      address: config.vault ?? config.address,
      events: side === 'lasna' ? [reaction] : vaultAbi.filter((item) => item.type === 'event'),
      fromBlock: start > recent ? start : recent,
      toBlock,
    });
    const last = logs.slice(-8);
    const times = new Map();
    await Promise.all([...new Set(last.map((log) => log.blockNumber))].map(async (blockNumber) => {
      const block = await rpc.getBlock({ blockNumber });
      times.set(blockNumber, Number(block.timestamp));
    }));
    return last.map((log) => ({
      chain: side,
      id: `${log.transactionHash}/${log.logIndex}`,
      title: titles[log.eventName],
      timestamp: times.get(log.blockNumber),
      index: log.logIndex,
      detail: log.args.transferId ? `Transfer ${log.args.transferId.slice(0, 10)}…`
        : log.args.orderId ? `Order ${log.args.orderId.slice(0, 10)}…` : '',
      link: `${config.explorer}/tx/${log.transactionHash}`,
      status: log.eventName === 'OrderFilled' ? 'good' : log.args.outcome === 2 || log.eventName === 'FillDeferred' ? 'stop' : 'neutral',
    })).filter((event) => event.title);
  }));
  return batches.flat().sort((a, b) => a.timestamp - b.timestamp || a.index - b.index).slice(-14);
}

export async function connectAgent(expected) {
  if (!window.ethereum) throw new Error('Open OneLimit in a browser with an Ethereum wallet.');
  const [account] = await window.ethereum.request({ method: 'eth_requestAccounts' });
  if (!account || getAddress(account) !== getAddress(expected)) {
    throw new Error(`Switch to the configured agent wallet (${expected.slice(0, 8)}…).`);
  }
  return getAddress(account);
}

export function parseOrder(input, minimum, duration, cap) {
  if (!/^\d+(\.\d{1,6})?$/.test(input) || !/^\d+(\.\d{1,18})?$/.test(minimum) || !/^\d+$/.test(duration)) {
    throw new Error('Enter decimal token amounts and a whole number of seconds.');
  }
  const parsed = { input: parseUnits(input, 6), minimum: parseUnits(minimum, 18), duration: BigInt(duration) };
  if (parsed.input <= 0n || parsed.input > cap || parsed.minimum <= 0n
      || parsed.minimum >= (1n << 128n) || parsed.duration < 1n || parsed.duration > 120n) {
    throw new Error('Use a positive order within the cap, a positive minimum output, and 1–120 seconds.');
  }
  return { id: keccak256(stringToHex(crypto.randomUUID())), ...parsed };
}

export async function submitLive(client, account, { id, input, minimum, duration, available }) {
  const chainId = `0x${client.chain.id.toString(16)}`;
  const current = await window.ethereum.request({ method: 'eth_chainId' });
  if (Number(current) !== client.chain.id) {
    try {
      await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
    } catch (error) {
      if (error.code !== 4902) throw error;
      await window.ethereum.request({
        method: 'wallet_addEthereumChain',
        params: [{
          chainId, chainName: client.chain.name, nativeCurrency: client.chain.nativeCurrency,
          rpcUrls: [client.config.rpc], blockExplorerUrls: [client.config.explorer],
        }],
      });
    }
  }
  const { timestamp } = await client.public.getBlock();
  const { request } = await client.public.simulateContract({
    address: client.config.vault, abi: vaultAbi, account,
    functionName: input > available ? 'submitAndRequest' : 'submitAndExecute',
    args: [id, input, minimum, timestamp + duration],
  });
  const wallet = createWalletClient({ account, chain: client.chain, transport: custom(window.ethereum) });
  const hash = await wallet.writeContract(request);
  const receipt = await client.public.waitForTransactionReceipt({ hash, timeout: 45_000 });
  if (receipt.status !== 'success') throw new Error('The order reverted on-chain. Check the latest allowance and try again.');
  return `${client.config.explorer}/tx/${hash}`;
}
