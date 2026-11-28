import React from 'react';
import { baseURL, routes, sourceURL } from './site.jsx';

export const sources = {
  base: 'https://faucet.eth.sh/base-sepolia',
  unichain: 'https://developers.uniswap.org/docs/unichain/tools/faucets',
  lasna: 'https://dev.reactive.network/reactive-mainnet#reactive-faucet',
};

export const sections = [
  {
    id: 'overview', group: 'Start here', title: 'Overview',
    summary: 'OneLimit coordinates a single cumulative USDC budget across two independent trading vaults.',
    keywords: 'agents wallet owner prefunded tokens networks',
    body: () => <>
      <p>The agent places demo USDC → demo WETH orders on Base Sepolia and Unichain Sepolia. A vault can execute locally or request a shortfall from its peer. A coordinator on Reactive Lasna subscribes to vault events and routes authenticated callbacks.</p>
      <div className="doc-callout"><strong>Allowance and assets</strong><p>Allowance is permission to spend. The owner prefunds each vault independently. Swap proceeds go to the owner on the chain where the swap fills.</p></div>
    </>,
  },
  {
    id: 'quickstart', group: 'Start here', title: 'Quickstart',
    summary: 'Run the race in your browser or reproduce it on local chains.',
    keywords: 'install npm foundry forge anvil development run no wallet',
    commands: 'npm ci\nnpm run dev\n# In another terminal, reproduce the recorded receipts\nnpm run demo:local -- --controls --web-proof',
    body: () => <>
      <ol><li>Open the <a href={routes.app}>Trading dashboard</a>, choose the first action, and run the race. Repeat with the other ordering.</li><li>Switch to <a href={routes.app + '?mode=proof'}>Local proof</a> to inspect the same outcomes from verified Anvil receipts. Both modes work without a wallet.</li><li>For a local checkout, install Node.js 24 or newer and <a href="https://getfoundry.sh/">Foundry</a>, then run the commands below.</li></ol>
    </>,
  },
  {
    id: 'architecture', group: 'Protocol', title: 'Architecture',
    summary: 'Reactive Lasna coordinates a debit on one chain and a credit on the other.',
    keywords: 'callback architecture custody authorized authenticated release quota invariant subscribe proxies',
    body: () => <>
      <ol className="doc-flow">
        <li><strong>Request.</strong> The destination vault emits <code>BudgetRequested</code> for the missing allowance.</li>
        <li><strong>Release.</strong> Reactive calls the source vault. The vault debits its available allowance if the request is still valid and affordable, then emits <code>BudgetDecided</code>.</li>
        <li><strong>Credit and settle.</strong> Reactive observes the decision and calls the destination. An approval credits the shortfall once. The vault attempts the pending v4 swap with its original deadline and minimum output.</li>
        <li><strong>Acknowledge.</strong> The coordinator consumes <code>BudgetApplied</code> before it accepts another transfer for this budget.</li>
      </ol>
      <div className="doc-callout"><strong>The cap invariant</strong><p>Available allowance on both vaults + spent input on both vaults + allowance in transit = the original cap.</p></div>
    </>,
  },
  {
    id: 'contracts', group: 'Protocol', title: 'Contract reference',
    summary: 'The vault owns the spending rules and custody. Reactive owns the cross-chain routing.',
    keywords: 'solidity ABI API submit order execute request quota approve deadlines amounts decimals uniswap v4 callback vault',
    body: () => <>
      <div className="doc-table"><table>
        <thead><tr><th scope="col">Contract</th><th scope="col">Responsibility</th></tr></thead>
        <tbody>
          <tr><td><code>TradingVault</code></td><td>Deposits, fixed swap route, agent orders, allowance, and authenticated quota callbacks.</td></tr>
          <tr><td><code>OneLimitCoordinator</code></td><td>Event subscriptions, transfer state, release and credit callbacks, and acknowledgement.</td></tr>
          <tr><td><code>UniswapV4Swap</code></td><td>Exact-input swap through PoolManager unlock and token settlement.</td></tr>
        </tbody>
      </table></div>
      <h3>Agent calls</h3>
      <ul>
        <li><code>submitAndExecute(orderId, amountIn, minimumOut, deadline)</code> places and fills an order with available local allowance.</li>
        <li><code>submitAndRequest(orderId, amountIn, minimumOut, deadline)</code> places an order and requests its positive shortfall.</li>
        <li><code>submitOrder</code>, <code>executeOrder</code>, and <code>requestQuota</code> expose those steps individually.</li>
      </ul>
      <p>Use a unique <code>bytes32</code> order ID, a six-decimal base-unit input amount and an 18-decimal base-unit output minimum. Set the deadline in Unix seconds using the origin chain’s latest block time. The dashboard accepts a quote window of 1–120 seconds.</p>
      <p><a href={sourceURL + '/tree/main/src'}>Browse the Solidity sources</a></p>
    </>,
  },
  {
    id: 'testnet', group: 'Operate', title: 'Testnet deployment',
    summary: 'Deploy both vaults and the Reactive coordinator, then publish a browser-readable deployment manifest.',
    keywords: 'preflight escrow gas funded signer faucet lreact wallet chains RPC network IDs manifest deploy',
    commands: 'npm run deploy:testnet -- --preflight\nnpm run deploy:testnet -- --broadcast demo-01 omni\ncp deployments/omni-demo-01.json public/deployment.json\nnpm run build',
    body: () => <>
      <p>Use a dedicated test wallet. Set <code>ONELIMIT_DEPLOYER_ADDRESS</code> to include balances in preflight. For broadcast, set <code>ONELIMIT_PRIVATE_KEY_FILE</code> to a protected local key file and review <a href={sourceURL + '/blob/main/.env.example'}>the environment variables</a>.</p>
      <div className="doc-table"><table>
        <thead><tr><th scope="col">Network</th><th scope="col">Chain ID</th><th scope="col">Gas token</th></tr></thead>
        <tbody><tr><td>Base Sepolia</td><td>84532</td><td><a href={sources.base}>ETH faucet</a></td></tr><tr><td>Unichain Sepolia</td><td>1301</td><td><a href={sources.unichain}>ETH faucets</a></td></tr><tr><td>Reactive Lasna</td><td>5318007</td><td><a href={sources.lasna}>lREACT faucet</a></td></tr></tbody>
      </table></div>
      <p>Before serving the manifest publicly, verify that it contains public RPC URLs. In <a href={routes.app + '?mode=live'}>Live testnet</a>, anyone can read the vaults and recent events. Submit requires the configured agent wallet and gas on the selected origin chain.</p>
    </>,
  },
  {
    id: 'verification', group: 'Operate', title: 'Testing and evidence',
    summary: 'Reproduce either race outcome, verify receipts, and measure the live callback path.',
    keywords: 'coverage test fork fuzz invariant benchmark percentile latency receipts evidence testnet p50 p95',
    commands: 'npm run test:coverage -- --offline\nnpm run test:web\nnpm run test:browser\nnpm run demo:local -- --controls',
    body: () => <>
      <ul>
        <li><strong>Contract suite.</strong> Foundry checks authorization, replay, expiry, minimum output, allowance conservation, and real PoolManager bytecode.</li>
        <li><strong>Local receipts.</strong> Anvil runs both orderings, plus fixed-allocation and keeper controls. Omni delivery is simulated. <a href={baseURL + 'local-proof.json'} download>Download the local receipt report</a>.</li>
        <li><strong>Live benchmark.</strong> Use a fresh budget per trial. Compare Omni, keeper, and fixed allocation with the same quote windows. Report all attempts and separate block-time measurements from observer latency.</li>
      </ul>
      <p><a href={sourceURL + '#live-evidence-and-benchmark'}>Read the live evidence commands and trial matrix</a></p>
    </>,
  },
  {
    id: 'recovery', group: 'Operate', title: 'Recovery and limits',
    summary: 'Diagnose pending transfers, expired quotes, and connectivity problems.',
    keywords: 'replay timeout error stuck failed retry denial reorg security trust production scope keys',
    body: () => <>
      <ul>
        <li><strong>Delayed delivery.</strong> The vault can re-emit a stored request, decision, or acknowledgement using <code>announceRequest</code>, <code>announceDecision</code>, or <code>announceApplied</code>. Reactive throttles repeated release or credit callbacks to a three-second cooldown per stage.</li>
        <li><strong>Expired quote or minimum-output failure.</strong> An authorized credit still applies. If no swap occurs, submit a fresh order against the credited allowance.</li>
        <li><strong>RPC or wallet error.</strong> Check that the manifest contains reachable browser-compatible HTTPS endpoints. Verify the wallet account and selected testnet. Inspect any submitted transaction before trying again.</li>
        <li><strong>Origin reorganization.</strong> The testnet path treats the observed origin event as canonical. A reverted source debit after a destination credit can leave the chains inconsistent. A production version needs a release-proof policy for real funds.</li>
      </ul>
      <p>Each demo deployment uses one agent, one swap route per chain, and one in-flight allowance request across both vaults.</p>
      <p><a href="https://dev.reactive.network/callback-contracts">Reactive callback authentication</a></p>
    </>,
  },
];
