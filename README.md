# OneLimit

One USDC spending cap for a trading agent across Base and Unichain. Two prefunded vaults enforce their local share of the cap. Reactive Network will coordinate moves of unused allowance.

## Local development

Install Foundry and Solidity 0.8.30, then run `forge test`. The vault tests use fixture tokens and a swap adapter. They cover the exact spending boundary, agent and owner permissions, expiry, and rollback when a swap fails.

## Buildathon scope

Base Sepolia, Unichain Sepolia, and Reactive Lasna. The budget measures cumulative USDC input for one trading session. The demo will use one approved Uniswap v4 route per chain.
