# Live OneLimit evidence

The records below were checked against canonical public testnet receipts. The fill verification matches the allowance transfer, the v4 PoolManager swap, and the owner payout in the same callback transaction.

[Product site](https://rudrabhaskar9439.github.io/onelimit/) · [Live dashboard](https://rudrabhaskar9439.github.io/onelimit/app/?mode=live) · [Raw evidence](public/live-evidence.json)

## Primary contract addresses

| Network | Contract | Address |
| --- | --- | --- |
| Base Sepolia | TradingVault | [0x663fA9A4613F91a945Fe8d898590fEED407ea3bD](https://sepolia.basescan.org/address/0x663fA9A4613F91a945Fe8d898590fEED407ea3bD) |
| Unichain Sepolia | TradingVault | [0x0F12Da17eCdd12517b988c31a635210e03D89313](https://sepolia.uniscan.xyz/address/0x0F12Da17eCdd12517b988c31a635210e03D89313) |
| Reactive Lasna | OneLimitCoordinator | [0x5bCBAA0AA971443278b9D54d40fcD288fc70a979](https://lasna.reactscan.net/address/0x5bCBAA0AA971443278b9D54d40fcD288fc70a979) |

## Trials

### judging-01 · fill-deferred

Transport **omni**. Quote window **30 seconds**. Canonical decision path verified **yes**.

**4 seconds** between the Unichain request and destination callback block timestamps.

The callback credited the allowance and deferred settlement at the lower 650,000-unit callback gas limit. The subsequent fill attempt requested 1,000,000 units.

Observer timing unavailable. First observer RPC could not return the mined origin block by hash.

Budget ID `0x4c7619f352a8b84125819cf2e462f755eeaf6223ff307002228fdc7f57db9dc3`.

| Phase | Chain | Transaction |
| --- | --- | --- |
| Order requested | Unichain Sepolia | [0xbcfee1ce855c8647c37132c0e99f7cb12ac001d9f97acd3a1538de0a2e2da3be](https://sepolia.uniscan.xyz/tx/0xbcfee1ce855c8647c37132c0e99f7cb12ac001d9f97acd3a1538de0a2e2da3be) |
| Lasna reacted | Reactive Lasna | [0xc0e9a9d6de614ce876f99ade2edf0c89888ed9c0797d6d5c1f0a239e4b9382b4](https://lasna.reactscan.net/tx/0xc0e9a9d6de614ce876f99ade2edf0c89888ed9c0797d6d5c1f0a239e4b9382b4) |
| Lasna reacted | Reactive Lasna | [0xa9dcaaf5b6da76f966283ca4c1dd0e517e94de114d9237d767751b50730fc916](https://lasna.reactscan.net/tx/0xa9dcaaf5b6da76f966283ca4c1dd0e517e94de114d9237d767751b50730fc916) |
| Source decided | Base Sepolia | [0xe7163246406b67c529df048b38130d4e4d713caf554423bd43f6c85403750ef8](https://sepolia.basescan.org/tx/0xe7163246406b67c529df048b38130d4e4d713caf554423bd43f6c85403750ef8) |
| Lasna acknowledged | Reactive Lasna | [0x99a8156b826d238ed6c9c218469ee174758692b0fb4a965771683b58f03e8c8f](https://lasna.reactscan.net/tx/0x99a8156b826d238ed6c9c218469ee174758692b0fb4a965771683b58f03e8c8f) |
| Credit resolved | Unichain Sepolia | [0x999281efa82f08c77f3f419696627924b892ae0d03dddff5533da60d1d6f0942](https://sepolia.uniscan.xyz/tx/0x999281efa82f08c77f3f419696627924b892ae0d03dddff5533da60d1d6f0942) |

### judging-02 · source-denied

Transport **omni**. Quote window **30 seconds**. Canonical decision path verified **yes**.

**4 seconds** between the Unichain request and destination callback block timestamps.

Observer timing unavailable. Timing reconstructed from canonical block timestamps after the original observer lost its RPC block response.

Budget ID `0x5faee800972ef8d8d3fdea6ff91c1e1f65f9e57f135959e01af3b14e43cbb598`.

| Phase | Chain | Transaction |
| --- | --- | --- |
| Base trade filled | Base Sepolia | [0x6daa23aa477e7fd9c91b53d41d4d62ce66fb16a3fe89c534ed8986fe1b526a1b](https://sepolia.basescan.org/tx/0x6daa23aa477e7fd9c91b53d41d4d62ce66fb16a3fe89c534ed8986fe1b526a1b) |
| Order requested | Unichain Sepolia | [0x3842f35b11ae32a81a178da9164c590d6e5db40780a43bd626ca392bb7526f45](https://sepolia.uniscan.xyz/tx/0x3842f35b11ae32a81a178da9164c590d6e5db40780a43bd626ca392bb7526f45) |
| Lasna reacted | Reactive Lasna | [0x3aafa40882395ae06fd0e0d4cdcea7fce495817edee23dab80ae4c07a17d0600](https://lasna.reactscan.net/tx/0x3aafa40882395ae06fd0e0d4cdcea7fce495817edee23dab80ae4c07a17d0600) |
| Lasna reacted | Reactive Lasna | [0x974174af522f7e6211a39c2c43c1c2400de589923a631803d156a6f54c9df18e](https://lasna.reactscan.net/tx/0x974174af522f7e6211a39c2c43c1c2400de589923a631803d156a6f54c9df18e) |
| Source decided | Base Sepolia | [0xa70c8c214f582c3918202a1cacbebe673aa78183a03559c624e046fece3b34f7](https://sepolia.basescan.org/tx/0xa70c8c214f582c3918202a1cacbebe673aa78183a03559c624e046fece3b34f7) |
| Lasna acknowledged | Reactive Lasna | [0x7896c4b3c3d04e0e1a7034555ba67f3abfe76ec113393d68a94f2b01c7b940bc](https://lasna.reactscan.net/tx/0x7896c4b3c3d04e0e1a7034555ba67f3abfe76ec113393d68a94f2b01c7b940bc) |
| Credit resolved | Unichain Sepolia | [0x3879ed430b2e893b31f67cd5b5e1aa6affeef227700d42f6ab6efdc3c7bb2367](https://sepolia.uniscan.xyz/tx/0x3879ed430b2e893b31f67cd5b5e1aa6affeef227700d42f6ab6efdc3c7bb2367) |

### judging-03 · filled

Transport **omni**. Quote window **30 seconds**. Canonical decision path verified **yes**.

**3 seconds** between the Unichain request and destination callback block timestamps.

**5957 ms** elapsed between the observer seeing the request and fill receipts. The observer measurement includes RPC delay.

Budget ID `0xe4245c135fca3186cc9a9a07d742874bc4c097e2c15627cad636ecc0aea3eb74`.

| Phase | Chain | Transaction |
| --- | --- | --- |
| Order requested | Unichain Sepolia | [0x12dc7a5884c339995acdd8ca7bdb223d64d8336d26f0ae85ea430bbc18edff3f](https://sepolia.uniscan.xyz/tx/0x12dc7a5884c339995acdd8ca7bdb223d64d8336d26f0ae85ea430bbc18edff3f) |
| Source decided | Base Sepolia | [0xb4003c24c29c55cab7d7c84f332a6fe58e290a5b058337a7e3d5141c5d5369d6](https://sepolia.basescan.org/tx/0xb4003c24c29c55cab7d7c84f332a6fe58e290a5b058337a7e3d5141c5d5369d6) |
| Lasna reacted | Reactive Lasna | [0x0355729635455441b6a2d498fb457e7fb19e97fdb1ef5440249ca2112175e823](https://lasna.reactscan.net/tx/0x0355729635455441b6a2d498fb457e7fb19e97fdb1ef5440249ca2112175e823) |
| Lasna reacted | Reactive Lasna | [0xb702dd043196949578ae672617a79579c501b5d38b6e2b4638879df342d585fe](https://lasna.reactscan.net/tx/0xb702dd043196949578ae672617a79579c501b5d38b6e2b4638879df342d585fe) |
| Lasna reacted | Reactive Lasna | [0x8fb0add1b52559aa517c7b7d9ad09f4a3c4e993228f39678bfee716b77b57a7b](https://lasna.reactscan.net/tx/0x8fb0add1b52559aa517c7b7d9ad09f4a3c4e993228f39678bfee716b77b57a7b) |
| Credit resolved | Unichain Sepolia | [0xb6b998b8cece5204a9562ffb0d2d96a03a07a4508dbad732f9aa043842172293](https://sepolia.uniscan.xyz/tx/0xb6b998b8cece5204a9562ffb0d2d96a03a07a4508dbad732f9aa043842172293) |

## Measurement method

The chain-time measurement subtracts the Unichain origin-request block timestamp from the fill block timestamp. The observer measures elapsed time between receipt observations using a monotonic clock while polling every 350 ms between batches of RPC calls. Failed attempts remain in the report. A small number of trials provides evidence of execution and individual latency, with limited support for general performance comparisons.
