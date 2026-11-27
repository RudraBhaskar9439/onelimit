import { defineChain, http, createPublicClient, createWalletClient } from 'viem';

export const networks = {
  base: {
    id: 84532, name: 'Base Sepolia', symbol: 'ETH',
    rpc: 'https://sepolia.base.org', env: 'BASE_RPC_URL',
    explorer: 'https://sepolia.basescan.org',
    manager: '0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408',
    proxy: '0x476F44b11F5C942c58f4c8E3d0300E5710743585',
  },
  unichain: {
    id: 1301, name: 'Unichain Sepolia', symbol: 'ETH',
    rpc: 'https://sepolia.unichain.org', env: 'UNICHAIN_RPC_URL',
    explorer: 'https://sepolia.uniscan.xyz',
    manager: '0x00b036b58a818b1bc34d502d3fe730db729e62ac',
    proxy: '0x775c9B990ADe401060B78D0e98684eEf8d2466C1',
  },
  lasna: {
    id: 5318007, name: 'Reactive Lasna', symbol: 'lREACT',
    rpc: 'https://lasna-rpc.rnk.dev/', env: 'LASNA_RPC_URL',
    explorer: 'https://lasna.reactscan.net',
    proxy: '0x8888888888888888888888888888888888888888',
  },
};

export const sides = ['base', 'unichain'];
export const unit = 1_000_000n;
export const cap = 500n * unit;

export function createClients({ account, origins = {}, useEnv = false, pollingInterval = 350 } = {}) {
  return Object.fromEntries(Object.entries(networks).map(([key, network]) => {
    const rpc = origins[key] ?? (useEnv ? process.env[network.env] : undefined) ?? network.rpc;
    const chain = defineChain({
      id: network.id,
      name: network.name,
      nativeCurrency: { name: network.symbol, symbol: network.symbol, decimals: 18 },
      rpcUrls: { default: { http: [rpc] } },
    });
    return [key, {
      rpc,
      public: createPublicClient({ chain, transport: http(rpc, { timeout: 12_000 }), pollingInterval, cacheTime: 0 }),
      wallet: account && createWalletClient({ account, chain, transport: http(rpc, { timeout: 12_000 }), pollingInterval }),
    }];
  }));
}
