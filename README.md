# OneLimit

Give a trading agent a single USDC spending cap across Base and Unichain. When one vault needs more allowance, Reactive moves unused allowance from the other. The destination can execute the waiting Uniswap v4 swap in the credit callback.

## Run it locally

Install Node.js 24 or newer and Foundry.

```sh
npm ci
forge test --fuzz-runs 1024
npm run test:web
npm run demo:local -- --controls --web-proof
npm run dev
```

The site opens on the product page. Visit `/docs/` for the developer guide and `/app/` for the dashboard. The dashboard opens in simulation mode. Choose which action lands first and run the race. **Local proof** shows both recorded outcomes and their receipt hashes. The CLI deploys official Uniswap v4 PoolManager bytecode and demo tokens to three local Anvil chains with simulated Omni transport. It checks canonical receipts, matches request, debit and credit, and verifies the winning v4 swap and owner payout. With `--controls`, it also checks the fixed split and keeper against the same vault rules. The CLI saves full local receipts to `results/`. Use `--web-proof` to update the dashboard's recorded receipt summary.

For a production-shaped local preview, run `npm run build && npm run preview`. The three routes have independent HTML entry points and work on a static host. The browser reads public chain RPCs and signs through the configured agent wallet. The vaults and Reactive coordinator execute the protocol. The frontend never needs a deployment key.

## Architecture

Open [the editable Excalidraw board](media/OneLimit-Architecture.excalidraw) in [Excalidraw](https://excalidraw.com/) or read the [three-panel preview](media/OneLimit-Architecture.png). The board covers custody and signing, the Reactive callback sequence, and race outcomes and recovery.

## What the race proves

The cap starts with 300 USDC on Base and 200 on Unichain. A 400 USDC Unichain order needs 200 more.

| First action | Base outcome | Unichain outcome |
|---|---|---|
| Base releases 200 of allowance | 100 remains. A 300 USDC order exceeds it. | The callback credits 200 and fills the 400 USDC order. |
| A 300 USDC Base order fills | 0 remains. The release request is denied. | 200 remains. The 400 USDC order stays unfilled. |

Allowance and token balances are separate. Each request binds its budget, vaults, order, amount, deadline, and nonce. Reactive requests a source debit, observes its decision, then credits the destination once. The destination acknowledges the decision. Credit survives an expired quote or failed minimum-output check. A replay cannot add credit or fill an order twice. Each vault can re-announce a request, source decision, or destination acknowledgement by transfer ID.

## Test coverage

- `forge test --match-contract TradingVaultTest` exercises access control, deadlines, exact spending, and reverted swaps.
- `forge test --match-contract QuotaTransferTest` exercises both race outcomes, retries, callback authentication, and cap conservation.
- `forge test --match-contract QuotaInvariantTest` checks token accounting and the global cap after randomized sequences of orders, trades, delayed or duplicate callbacks, expiry, and retries.
- `forge test --match-contract UniswapV4SwapTest` exercises the adapter against official PoolManager bytecode. With a Base or Unichain Sepolia fork it uses that testnet's deployed PoolManager.
- `npm run test:coverage` requires 100% of Foundry's measured lines, statements, branches, and functions across OneLimit's Solidity code. Foundry tests and vendored dependencies are outside this measurement.
- `npm run test:web` checks simulation, live manifest and RPC handling, order validation, wallet dispatch and confirmation, and benchmark summaries.
- `npm run test:browser` checks interactive flows. Use an installed Chrome, set `ONELIMIT_CHROMIUM`, or install Chromium with `npx playwright-core install chromium`.

```sh
forge test --fork-url https://sepolia.base.org --match-contract UniswapV4SwapTest --no-storage-caching
forge test --fork-url https://sepolia.unichain.org --match-contract UniswapV4SwapTest --no-storage-caching
```

## Verified live run

[Open the live dashboard](https://rudrabhaskar9439.github.io/onelimit/app/?mode=live) or [check the deployed addresses and receipt hashes](LIVE-EVIDENCE.md). The successful testnet callback credited allowance and swapped 400 dUSDC in the same transaction. The full loop took 3 seconds by Unichain block timestamps and 5.957 seconds between observer receipt reads.

## Submission checklist

- [x] Product landing page, developer docs, dashboard, simulator, and recorded local proofs.
- [x] Solidity coverage gate, local race and control-arm testing, and v4 fork tests.
- [x] Fund and deploy on Base Sepolia, Unichain Sepolia, and Lasna. Verify a live origin request, source release, Lasna reactions, and a swap in the destination callback.
- [x] Run live Omni, keeper, and fixed-allocation trials and publish the results with their sample sizes.
- [x] Publish the reviewer-facing website and captioned walkthrough with the live evidence.
- [x] Publish the open-source repository.
- [ ] Submit the contract addresses, callback hashes, and 2:54 video on DoraHacks.

## Live testnet deployment

The live path uses the official Reactive system and callback proxies on Lasna, Base Sepolia, and Unichain Sepolia. The adapter settles directly through PoolManager's unlock callback. Deployment seeds a dedicated demo-token pool per chain and journals transaction hashes to resume interrupted runs.

Preflight is read-only. Set `ONELIMIT_DEPLOYER_ADDRESS` for a balance check. Optional RPC and signer settings are listed in `.env.example`. Point `ONELIMIT_PRIVATE_KEY_FILE` at a permission-restricted local key file for a dedicated faucet-funded test wallet. The signer needs Base Sepolia ETH, Unichain Sepolia ETH, and Lasna lREACT. An optional `ONELIMIT_AGENT_ADDRESS` also needs gas on the two vault chains. Preflight reserve amounts are initial estimates. The live deployment requests 1,000,000 callback gas units by default so the network proxy can perform its accounting and leave sufficient gas for settlement.

```sh
npm run deploy:testnet -- --preflight
npm run deploy:testnet -- --broadcast demo-01 omni
mkdir -p public
cp deployments/omni-demo-01.json public/deployment.json
npm run dev
```

The live page reads vault balances and recent events. An injected Ethereum wallet must match the configured agent address to place a live order. An accepted callback can settle an order after the website closes.

[Base Sepolia faucet options](https://faucet.eth.sh/base-sepolia) · [Unichain Sepolia faucets](https://developers.uniswap.org/docs/unichain/tools/faucets) · [Lasna faucet instructions](https://dev.reactive.network/reactive-mainnet#reactive-faucet) · [Uniswap v4 deployments](https://developers.uniswap.org/docs/protocols/v4/deployments)

## Live evidence and benchmark

Use a fresh 300/200 budget for each trial. Run both controlled orderings, then collect a separate benchmark for Omni, the event-driven keeper, and the fixed allocation.

```sh
npm run race:testnet -- deployments/omni-demo-01.json unichain
npm run deploy:testnet -- --broadcast demo-02 omni
npm run race:testnet -- deployments/omni-demo-02.json base
npm run verify:evidence -- results/race-unichain.json
npm run verify:evidence -- results/race-base.json
```

For the transport benchmark, deploy fresh sessions with the final argument `omni`, `keeper`, or `fixed`. Set planned order windows and alternate transport order in a trial matrix based on [the example](deployments/trial-matrix.example.json).

```sh
npm run bench -- deployments/trial-matrix.json results/benchmark.json
npm run bench -- --summarize results/benchmark.json
npm run verify:evidence -- results/benchmark.json
```

Fill rate uses every attempt. The p50 and p95 use completed fills. Chain time and observer wall time are reported separately. Receipts include execution gas costs on their own chains. The fixed control verifies the expected rejection via simulation. The keeper control processes the request and source decision with the same vault and pool code through a designated test proxy. The local Anvil runs are separate from the live benchmark.

## Trust assumptions and current status

The two vaults start with allowances that sum to the selected cap. Each demo session has one agent, one fixed swap route per chain, and one in-flight allowance request on Lasna. The budget tracks cumulative USDC input.

Duplicate events can schedule a retry after a three-second cooldown on Lasna. The first release and the first destination callback can be scheduled immediately.

Live credit relies on the release event observed by Omni. If an origin reorganization rolls back that release after the destination credits it, the chains can diverge. The prototype uses faucet funds and demo assets. Production would require a release-proof policy appropriate for real funds.

Local and fork tests exercise swaps and allowance recovery. The live telemetry and explorer links are in [the evidence report](LIVE-EVIDENCE.md). See [the demo checklist](DEMO.md) for the judging package.

[Reactive’s origin-finality model](https://blog.reactive.network/intents-solvers-and-borrowed-certainty/) · [Reactive callback authentication](https://dev.reactive.network/callback-contracts) · [Buildathon track and judging rules](https://blog.reactive.network/reactive-omni-buildathon-thirty-days-to-find-out-what-one-second-buys/)
