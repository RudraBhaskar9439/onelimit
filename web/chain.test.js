import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeFunctionData, getAddress, parseAbi, toHex } from 'viem';
import { chainClients, connectAgent, loadDeployment, readActivity, readBalances, submitLive, validateDeployment } from './chain.js';

const address = (n) => toHex(n, { size: 20 });
const agent = address(103);
const txHash = toHex(14, { size: 32 });
const order = { id: toHex(19, { size: 32 }), input: 400_000_000n, minimum: 185_000_000_000_000_000n, duration: 30n };
const actions = parseAbi([
  'function submitAndRequest(bytes32,uint128,uint128,uint64) returns (bytes32)',
  'function submitAndExecute(bytes32,uint128,uint128,uint64) returns (uint256)',
]);

function manifest() {
  const endpoint = (name, id, n) => ({
    id, vault: address(n), address: address(n), usd: address(n + 1), fromBlock: '100',
    rpc: `https://${name}.example.test/rpc`, explorer: `https://${name}.example.test/`,
  });
  return {
    schemaVersion: 1, transport: 'omni', agent, cap: '500000000',
    chains: { base: endpoint('base', 84532, 1), unichain: endpoint('uni', 1301, 3) },
    coordinator: endpoint('lasna', 5318007, 5),
  };
}

test('deployment loader accepts a canonical three-chain manifest and identifies fallback pages', async () => {
  const data = manifest();
  const result = await loadDeployment(async (path, options) => {
    assert.equal(path, '/deployment.json');
    assert.equal(options.cache, 'no-store');
    return Response.json(data);
  });
  assert.equal(result.chains.base.explorer, 'https://base.example.test');
  assert.deepEqual(Object.keys(chainClients(result)), ['base', 'unichain', 'lasna']);
  await assert.rejects(loadDeployment(async () => new Response('<html>')), /Add the live deployment manifest/);
  await assert.rejects(loadDeployment(async () => new Response(null, { status: 404 })), /Add the live deployment manifest/);
  await assert.rejects(loadDeployment(async () => new Response(null, { status: 503 })), /HTTP 503/);
});

test('manifest validation blocks unusable chain, address, cap, and URL values', () => {
  for (const [mutate, expected] of [
    [(data) => { data.chains.base.id = 1; }, /Invalid Base Sepolia/],
    [(data) => { data.chains.unichain.vault = address(0); }, /Invalid Unichain Sepolia/],
    [(data) => { data.coordinator.fromBlock = '-1'; }, /Invalid Reactive Lasna/],
    [(data) => { data.chains.base.rpc = 'http://base.example.test'; }, /public HTTPS/],
    [(data) => { data.chains.base.rpc = 'https://account:password@base.example.test'; }, /public HTTPS/],
    [(data) => { data.chains.base.explorer = 'https://base.example.test/?query=1'; }, /explorer base URL/],
    [(data) => { data.cap = 500e6; }, /live Omni/],
    [(data) => { data.cap = (1n << 128n).toString(); }, /live Omni/],
  ]) {
    const data = manifest();
    mutate(data);
    assert.throws(() => validateDeployment(data), expected);
  }
});

test('live balance snapshot pins all reads on each chain to the same block', async () => {
  const clients = chainClients(validateDeployment(manifest()));
  const seen = [];
  for (const [side, blockNumber] of [['base', 174n], ['unichain', 208n]]) {
    clients[side].public = {
      getBlockNumber: async () => blockNumber,
      readContract: async (options) => {
        seen.push([side, options.functionName]);
        assert.equal(options.blockNumber, blockNumber);
        assert.equal(options.address, options.functionName === 'balanceOf' ? clients[side].config.usd : clients[side].config.vault);
        return { available: 200n, spent: 100n, balanceOf: 900n }[options.functionName];
      },
    };
  }
  const balance = await readBalances(clients);
  assert.equal(seen.length, 6);
  assert.deepEqual(balance.base, { available: 200n, spent: 100n, balance: 900n, blockNumber: 174n });
  assert.equal(balance.unichain.blockNumber, 208n);
});

test('activity scans from the recent window and sorts canonical events with unique chain-scoped keys', async () => {
  const clients = chainClients(validateDeployment(manifest()));
  const log = (eventName, blockNumber, logIndex, args) => ({ eventName, blockNumber, logIndex, args, transactionHash: txHash });
  const transferId = toHex(87, { size: 32 });
  for (const [side, logs] of [
    ['base', [log('BudgetDecided', 1598n, 1, { transferId, outcome: 2 })]],
    ['lasna', [log('Routed', 1599n, 1, { transferId, outcome: 2 })]],
    ['unichain', [log('BudgetApplied', 1598n, 1, { transferId, outcome: 2 }), log('OrderFilled', 1599n, 0, { orderId: order.id })]],
  ]) {
    clients[side].public = {
      chain: clients[side].chain,
      getBlockNumber: async () => 1600n,
      getLogs: async ({ fromBlock, toBlock, address: contract, events }) => {
        if (side === 'base') {
          assert.ok(fromBlock >= 400n && toBlock <= 1600n && toBlock - fromBlock < 200n);
        } else {
          assert.equal(fromBlock, 400n);
          assert.equal(toBlock, 1600n);
        }
        assert.equal(contract, clients[side].config.vault);
        assert.equal(events.some(({ name }) => name === 'Routed'), side === 'lasna');
        return logs.filter(({ blockNumber }) => blockNumber >= fromBlock && blockNumber <= toBlock);
      },
      getBlock: async () => ({ timestamp: 333n }),
    };
  }
  const events = await readActivity(clients);
  assert.equal(new Set(events.map(({ id }) => id)).size, 4);
  assert.deepEqual(events.map(({ chain, status }) => [chain, status]), [
    ['base', 'stop'], ['lasna', 'stop'], ['unichain', 'stop'], ['unichain', 'good'],
  ]);
  assert.equal(events[0].link, 'https://base.example.test/tx/' + txHash);
});

test('wallet connect rejects missing or incorrect accounts', async () => {
  await assert.rejects(connectAgent(agent), /Ethereum wallet/);
  const provider = { request: async ({ method }) => {
    assert.equal(method, 'eth_requestAccounts');
    return [address(7)];
  } };
  await assert.rejects(connectAgent(agent, provider), /configured agent wallet/);
  provider.request = async () => [agent];
  assert.equal(await connectAgent(agent, provider), getAddress(agent));
});

function orderClient({ available, chainKnown = true, onChain = true, account = agent, receiptStatus = 'success', replacement }) {
  const client = chainClients(validateDeployment(manifest())).unichain;
  const methods = [];
  const writes = [];
  const broadcasts = [];
  const network = toHex(client.chain.id);
  const provider = { async request({ method, params }) {
    methods.push(method);
    switch (method) {
      case 'eth_accounts': return [account];
      case 'eth_chainId': return onChain ? network : toHex(84532);
      case 'wallet_switchEthereumChain':
        assert.deepEqual(params, [{ chainId: network }]);
        if (!chainKnown) throw Object.assign(new Error('unknown chain'), { code: 4902 });
        onChain = true;
        return null;
      case 'wallet_addEthereumChain':
        assert.equal(params[0].chainId, network);
        chainKnown = true;
        return null;
      case 'eth_sendTransaction':
        writes.push(params[0]);
        return txHash;
      default: throw new Error(`Unexpected wallet request ${method}`);
    }
  } };
  client.public = {
    getBlock: async () => ({ timestamp: 4450n, number: 173n }),
    readContract: async (options) => {
      assert.equal(options.functionName, 'available');
      assert.equal(options.blockNumber, 173n);
      return available;
    },
    simulateContract: async (request) => ({ request }),
    waitForTransactionReceipt: async ({ hash, onReplaced }) => {
      assert.equal(hash, txHash);
      assert.deepEqual(broadcasts, ['https://uni.example.test/tx/' + txHash]);
      if (replacement) onReplaced({ reason: replacement, transactionReceipt: { transactionHash: toHex(15, { size: 32 }) } });
      if (receiptStatus === 'timeout') throw new Error('timed out');
      return { status: receiptStatus };
    },
  };
  return { methods, writes, broadcasts, submit: () => submitLive(client, agent, order, { provider, onBroadcast: (link) => broadcasts.push(link) }) };
}

test('wallet switches to a missing chain and requests a shortfall using current allowance', async () => {
  const { methods, writes, submit } = orderClient({ available: 200_000_000n, chainKnown: false, onChain: false });
  assert.equal(await submit(), 'https://uni.example.test/tx/' + txHash);
  assert.equal(methods.filter((method) => method === 'wallet_switchEthereumChain').length, 2);
  assert.ok(methods.includes('wallet_addEthereumChain'));
  const { functionName, args } = decodeFunctionData({ abi: actions, data: writes[0].data });
  assert.equal(functionName, 'submitAndRequest');
  assert.deepEqual(args, [order.id, order.input, order.minimum, 4480n]);
});

test('wallet submits a direct fill when current allowance is sufficient', async () => {
  const { writes, submit } = orderClient({ available: order.input });
  await submit();
  assert.equal(decodeFunctionData({ abi: actions, data: writes[0].data }).functionName, 'submitAndExecute');
});

test('wallet account changes stop order submission before broadcast', async () => {
  const { writes, submit } = orderClient({ available: order.input, account: address(99) });
  await assert.rejects(submit(), /configured agent wallet/);
  assert.equal(writes.length, 0);
});

test('confirmation timeout or revert preserves the already-broadcast explorer link', async () => {
  for (const [receiptStatus, message] of [['timeout', /Confirmation is pending/], ['reverted', /reverted on-chain/]]) {
    const { writes, broadcasts, submit } = orderClient({ available: order.input, receiptStatus });
    await assert.rejects(submit(), message);
    assert.equal(writes.length, 1);
    assert.deepEqual(broadcasts, ['https://uni.example.test/tx/' + txHash]);
  }
});

test('repriced transactions update the explorer link and cancelled orders are distinct from fills', async () => {
  const repriced = orderClient({ available: order.input, replacement: 'repriced' });
  const original = 'https://uni.example.test/tx/' + txHash;
  const updated = 'https://uni.example.test/tx/' + toHex(15, { size: 32 });
  assert.equal(await repriced.submit(), updated);
  assert.deepEqual(repriced.broadcasts, [original, updated]);

  const cancelled = orderClient({ available: order.input, replacement: 'cancelled' });
  await assert.rejects(cancelled.submit(), /cancelled or replaced/);
  assert.deepEqual(cancelled.broadcasts, [original, updated]);
});
