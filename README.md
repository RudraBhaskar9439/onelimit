# OneLimit

**One USDC spending cap across Base and Unichain.**

OneLimit lets a trading agent use one budget across two prefunded vaults. When an order runs short on one chain, Reactive Network moves unused spending allowance from the other. The destination callback can credit the allowance and settle the waiting Uniswap v4 swap in the same transaction.

Built for the [Reactive Omni Buildathon](https://dorahacks.io/hackathon/reactive-omni-buildathon/detail) · **Every Second Counts**

**[Watch the judging demo · 2:54](https://rudrabhaskar9439.github.io/onelimit/media/OneLimit-Judging-Cut.mp4)** · [YouTube walkthrough · 4:00](https://youtu.be/Z9fnmxb-xcQ) · [Try the simulator](https://rudrabhaskar9439.github.io/onelimit/app/) · [Open the live testnet](https://rudrabhaskar9439.github.io/onelimit/app/?mode=live)

## Verified live run

On Unichain Sepolia, a Reactive callback credited the requested allowance and settled a **400 dUSDC Uniswap v4 swap**. The request and fill blocks were **3 seconds** apart. An RPC observer measured **5.957 seconds** between seeing the two receipts. [Open the fill transaction](https://sepolia.uniscan.xyz/tx/0xb6b998b8cece5204a9562ffb0d2d96a03a07a4508dbad732f9aa043842172293) · [Trace the request across all three networks](LIVE-EVIDENCE.md#judging-03--filled)

[![OneLimit live testnet dashboard showing a 500 dUSDC cap, 400 spent, and 100 available. Click to watch the walkthrough.](media/OneLimit-Demo-Preview.jpg)](https://youtu.be/Z9fnmxb-xcQ)

| Transport | Attempts | Fills | Request to fill by block time | Observer time |
| --- | ---: | ---: | ---: | ---: |
| Reactive Omni | 1 | 1 | 3 s | 5.957 s |
| Event-driven keeper | 1 | 1 | 15 s | 14.312 s |
| Fixed allowance | 1 | 0 | — | — |

Each comparison used a fresh budget and the same 30-second quote window. The fixed-allowance control checked the expected rejection by simulation. The [full evidence report](LIVE-EVIDENCE.md#trials) also includes a source denial and a credit that deferred settlement. With one paired attempt per transport, the numbers describe the observed runs.

## Review the submission

| Judging criterion | What to inspect | Evidence |
| --- | --- | --- |
| Execution | Trace the allowance request, source debit, destination fill, and final acknowledgement across three testnets. | [Contract addresses](LIVE-EVIDENCE.md#primary-contract-addresses) · [Successful run](LIVE-EVIDENCE.md#judging-03--filled) |
| Integration | Follow the Reactive subscriptions and the two callbacks. The source vault debits before the destination credits, and the destination can settle in the credit callback. | [Lasna coordinator](src/OneLimitCoordinator.sol) · [Trading vault](src/TradingVault.sol) |
| Usefulness | Run the same orders in both sequences. The demo shows how one cap behaves when an order needs allowance and another order competes for it. | [Race simulator](https://rudrabhaskar9439.github.io/onelimit/app/) · [Two outcomes](#what-the-race-proves) |
| Craft | Reproduce the two orderings and inspect the invariant, callback replay, and Uniswap v4 tests. | [Local verification](#test-coverage) · [Architecture board](media/OneLimit-Architecture.excalidraw) |

The [review index](review.json) maps these claims to source files, deployed addresses, ordered transaction hashes, and commands. [llms.txt](llms.txt) is a short entry point for automated reviewers. The four criteria come from the [organizer’s published rubric](https://blog.reactive.network/reactive-omni-buildathon-last-push-before-the-finish-line/).

### Verify the published receipts

With Node.js 24 or newer, Foundry, and access to the public testnet RPCs, run these commands from the repository root.

```sh
npm ci
forge build
npm run verify:evidence -- public/live-evidence.json
```

The verifier reads the canonical blocks and transaction logs. It checks the source debit decision, the Reactive routing stages, the matching destination credit, and the PoolManager swap and owner payout in the fill receipt. It checks block latency against the canonical timestamps and observer latency against the recorded receipt observations. Expected output for the published dataset is **22 live receipts and 4 complete decision paths**. The fixed-allowance control is a recorded read-only simulation. [Evidence file](public/live-evidence.json) · [Verifier source](scripts/verify-evidence.mjs)

Reactive MCP can inspect the Lasna coordinator’s subscriptions and trace its reactive transactions using the address and hashes in the review index. [Reactive MCP documentation](https://blog.reactive.network/reactive-mcp-live-diagnosis-for-reactive-contracts/)

## What the race proves

Giving both chains the full budget risks overspending. A fixed split can strand unused allowance on the other chain. The demo starts with a **500 dUSDC cap** split into **300 on Base** and **200 on Unichain**. A 400 dUSDC Unichain order therefore requests another 200.

| What happens first | Base | Unichain | Total spent |
| --- | --- | --- | ---: |
| Base releases 200 | Keeps 100 of allowance. Its competing 300 order is denied. | Receives 200 and fills the 400 order. | 400 dUSDC |
| Base fills its 300 order | Spends 300 and denies the release request. | Keeps its original 200. The 400 order stays unfilled. | 300 dUSDC |

The verified live evidence includes the Base-first denial. The competing Base order in the successful fill scenario was checked by simulation. Run both orderings in the [simulator](https://rudrabhaskar9439.github.io/onelimit/app/), then switch to [Local proof](https://rudrabhaskar9439.github.io/onelimit/app/?mode=proof) to inspect the recorded Anvil receipts. The simulator and receipt viewer work without a wallet.

## Architecture

The vault owner deposits assets on each chain. The agent signs the order, and the owner receives the swap output on the chain where it settles. The cross-chain message carries spending allowance.

1. **Request.** The destination vault emits `BudgetRequested` for the order’s shortfall.
2. **Release.** The coordinator on Reactive Lasna receives the event and calls the source vault. That vault debits available allowance before emitting `BudgetDecided`.
3. **Credit and settle.** Reactive routes the decision back. On approval, the destination credits the allowance once and attempts the pending swap under its original deadline and minimum output.
4. **Acknowledge.** The coordinator consumes `BudgetApplied` and marks the transfer complete.

**Cap invariant.** Available allowance across both vaults + allowance in transit + spent input across both vaults = the original cap.

| Component | Responsibility |
| --- | --- |
| [TradingVault](src/TradingVault.sol) | Custody, agent authorization, spending limits, and authenticated allowance callbacks |
| [OneLimitCoordinator](src/OneLimitCoordinator.sol) | Reactive event subscriptions, callback routing, and transfer state |
| [UniswapV4Swap](src/UniswapV4Swap.sol) | Exact-input settlement through PoolManager’s unlock callback |
| [Dashboard](web/dashboard.jsx) | Race simulation, receipt inspection, and live testnet reads and order submission |

[Architecture diagram](media/OneLimit-Architecture.png) · [Editable Excalidraw board](media/OneLimit-Architecture.excalidraw) · [Deployed contracts](LIVE-EVIDENCE.md#primary-contract-addresses) · [Developer guide](https://rudrabhaskar9439.github.io/onelimit/docs/)

## Run it locally

With Node.js 24 or newer, run the following from the repository root.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. Use `/app/` for the dashboard or `/docs/` for the developer guide. For a static production preview, run `npm run build && npm run preview`.

### Test coverage

Install [Foundry](https://getfoundry.sh/) for the contract tests and Anvil rehearsal.

```sh
npm test
npm run demo:local -- --controls
```

- **Solidity.** Foundry exercises authorization, duplicate callbacks, deadlines, minimum output, allowance conservation, and swaps against official Uniswap v4 PoolManager bytecode. The coverage gate requires 100% of measured Solidity lines, statements, branches, and functions.
- **Web.** The Node suite checks both simulations, deployment manifests, RPC handling, and wallet order flows. Run `npm run test:browser` for browser checks using installed Chrome or Playwright Chromium.
- **Local receipts.** The Anvil rehearsal runs both race orderings with simulated Reactive delivery and saves receipts to `results/`. Add `--web-proof` to refresh the dashboard’s Local proof data.

<details>
<summary>Run the Uniswap v4 fork tests</summary>

```sh
forge test --fork-url https://sepolia.base.org --match-contract UniswapV4SwapTest --no-storage-caching
forge test --fork-url https://sepolia.unichain.org --match-contract UniswapV4SwapTest --no-storage-caching
```

</details>

## Live evidence and benchmark

The [evidence report](LIVE-EVIDENCE.md) contains the published deployments, transaction trail, and measurement method. The [demo package](DEMO.md) includes the 2:54 judging cut.

<details>
<summary>Deploy a fresh testnet session and reproduce the race</summary>

Use a dedicated faucet-funded test wallet with Base Sepolia ETH, Unichain Sepolia ETH, and Lasna lREACT. Set `ONELIMIT_DEPLOYER_ADDRESS` for read-only balance checks and `ONELIMIT_PRIVATE_KEY_FILE` for broadcasts. See [.env.example](.env.example) and the [testnet deployment guide](https://rudrabhaskar9439.github.io/onelimit/docs/#testnet). The deployment requests 1,000,000 callback gas units by default.

```sh
npm run deploy:testnet -- --preflight
npm run deploy:testnet -- --broadcast demo-01 omni
npm run race:testnet -- deployments/omni-demo-01.json unichain
npm run deploy:testnet -- --broadcast demo-02 omni
npm run race:testnet -- deployments/omni-demo-02.json base
npm run verify:evidence -- results/race-unichain.json
npm run verify:evidence -- results/race-base.json
```

To open a fresh deployment in the dashboard, copy its manifest to `public/deployment.json` and start Vite.

</details>

<details>
<summary>Run the transport comparison</summary>

Deploy fresh sessions with `omni`, `keeper`, or `fixed` as the last deployment argument. Use the same quote windows and alternate transport order in a trial matrix based on the [example](deployments/trial-matrix.example.json).

```sh
npm run bench -- deployments/trial-matrix.json results/benchmark.json
npm run bench -- --summarize results/benchmark.json
npm run verify:evidence -- results/benchmark.json
```

</details>

## Testnet scope

Each demo deployment has one agent, one swap route per chain, and one in-flight allowance transfer. A credit can survive an expired quote or failed minimum-output check. The vault applies each transfer once and can re-announce a recorded request, decision, or acknowledgement for a retry.

The testnet vaults use demo tokens and treat the source event observed by Reactive as canonical. If the source chain rolls back a debit after the destination has credited it, the chains can diverge. A deployment for real funds would require a source-finality policy.

[MIT license](LICENSE)
