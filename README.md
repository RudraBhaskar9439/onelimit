# OneLimit

One USDC spending cap for a trading agent across Base and Unichain. Two prefunded vaults enforce their local share of the cap. A Reactive contract coordinates moves of unused allowance.

## Local development

Install Foundry and run `forge test` from the repository root. The project pins Solidity 0.8.30. With the compiler already installed, run `forge test --offline`.

- `forge test --match-contract TradingVaultTest` covers the exact spending boundary, agent and owner permissions, expiry, and rollback when a swap fails.
- `forge test --match-contract QuotaTransferTest` routes emitted Solidity logs through a mock Omni system and proxy. It covers both transaction orderings, callback authorization and replay, dropped callbacks, and expiry.
- `forge test --match-test testFuzzConservesCapWhenTradeAndReleaseCompete --fuzz-runs 1024` varies the size and order of competing spends and releases.

## How the budget moves

Each vault has a chain-specific allowance. Successful trades debit that amount and pay the configured owner in the output token. Each allowance request binds the budget, source and destination vaults, order, amount, deadline, and nonce. The coordinator requests a debit on the source and waits for its recorded decision before it sends a credit to the destination. The destination applies that decision once and acknowledges it.

For a 500 USDC budget split 300/200, a 400 USDC order needs 200 more on Unichain. If Base gives up 200 first, it has 100 left and the 300 USDC Base order fails. If the 300 USDC trade spends first, Base denies the request. Recovery can re-announce a recorded request, decision, or acknowledgement. Tokens stay in their vaults until a swap executes.

## Buildathon scope

Base Sepolia, Unichain Sepolia, and Reactive Lasna. The budget measures cumulative USDC input for one trading session. The paired vaults must be initialized with allowances that sum to the user's selected cap.

The current implementation verifies token balances with fixture tokens and a local swap adapter. The destination order is currently executed through a separate agent call after the credit arrives. Live callbacks, a real Uniswap v4 adapter, and the web demo are pending. A live deployment also needs to account for Reactive's origin-finality model. A source reorganization that undoes a release after destination credit can break the shared cap. [Origin finality](https://blog.reactive.network/intents-solvers-and-borrowed-certainty/) · [Omni subscriptions](https://dev.reactive.network/reactive-contracts)
