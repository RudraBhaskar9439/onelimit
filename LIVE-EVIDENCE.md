# Live OneLimit evidence

The records below were checked against canonical public testnet receipts. The fill verification matches the allowance transfer, the v4 PoolManager swap, and the owner payout in the same callback transaction.

[Product site](https://rudrabhaskar9439.github.io/onelimit/) · [Live dashboard](https://rudrabhaskar9439.github.io/onelimit/app/?mode=live) · [Raw evidence](public/live-evidence.json) · [Review index](review.json) · [Recheck the receipts](README.md#verify-the-published-receipts)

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
| Lasna requested source callback | Reactive Lasna | [0xc0e9a9d6de614ce876f99ade2edf0c89888ed9c0797d6d5c1f0a239e4b9382b4](https://lasna.reactscan.net/tx/0xc0e9a9d6de614ce876f99ade2edf0c89888ed9c0797d6d5c1f0a239e4b9382b4) |
| Source decided | Base Sepolia | [0xe7163246406b67c529df048b38130d4e4d713caf554423bd43f6c85403750ef8](https://sepolia.basescan.org/tx/0xe7163246406b67c529df048b38130d4e4d713caf554423bd43f6c85403750ef8) |
| Lasna routed source decision | Reactive Lasna | [0xa9dcaaf5b6da76f966283ca4c1dd0e517e94de114d9237d767751b50730fc916](https://lasna.reactscan.net/tx/0xa9dcaaf5b6da76f966283ca4c1dd0e517e94de114d9237d767751b50730fc916) |
| Credit resolved | Unichain Sepolia | [0x999281efa82f08c77f3f419696627924b892ae0d03dddff5533da60d1d6f0942](https://sepolia.uniscan.xyz/tx/0x999281efa82f08c77f3f419696627924b892ae0d03dddff5533da60d1d6f0942) |
| Lasna marked transfer complete | Reactive Lasna | [0x99a8156b826d238ed6c9c218469ee174758692b0fb4a965771683b58f03e8c8f](https://lasna.reactscan.net/tx/0x99a8156b826d238ed6c9c218469ee174758692b0fb4a965771683b58f03e8c8f) |

### judging-02 · source-denied

Transport **omni**. Quote window **30 seconds**. Canonical decision path verified **yes**.

**4 seconds** between the Unichain request and destination callback block timestamps.

Observer timing unavailable. Timing reconstructed from canonical block timestamps after the original observer lost its RPC block response.

Base spent 300 first and denied the release. Unichain held its original 200 and the 400 order stayed unfilled.

Budget ID `0x5faee800972ef8d8d3fdea6ff91c1e1f65f9e57f135959e01af3b14e43cbb598`.

| Phase | Chain | Transaction |
| --- | --- | --- |
| Base trade filled | Base Sepolia | [0x6daa23aa477e7fd9c91b53d41d4d62ce66fb16a3fe89c534ed8986fe1b526a1b](https://sepolia.basescan.org/tx/0x6daa23aa477e7fd9c91b53d41d4d62ce66fb16a3fe89c534ed8986fe1b526a1b) |
| Order requested | Unichain Sepolia | [0x3842f35b11ae32a81a178da9164c590d6e5db40780a43bd626ca392bb7526f45](https://sepolia.uniscan.xyz/tx/0x3842f35b11ae32a81a178da9164c590d6e5db40780a43bd626ca392bb7526f45) |
| Lasna requested source callback | Reactive Lasna | [0x3aafa40882395ae06fd0e0d4cdcea7fce495817edee23dab80ae4c07a17d0600](https://lasna.reactscan.net/tx/0x3aafa40882395ae06fd0e0d4cdcea7fce495817edee23dab80ae4c07a17d0600) |
| Source decided | Base Sepolia | [0xa70c8c214f582c3918202a1cacbebe673aa78183a03559c624e046fece3b34f7](https://sepolia.basescan.org/tx/0xa70c8c214f582c3918202a1cacbebe673aa78183a03559c624e046fece3b34f7) |
| Lasna routed source decision | Reactive Lasna | [0x974174af522f7e6211a39c2c43c1c2400de589923a631803d156a6f54c9df18e](https://lasna.reactscan.net/tx/0x974174af522f7e6211a39c2c43c1c2400de589923a631803d156a6f54c9df18e) |
| Credit resolved | Unichain Sepolia | [0x3879ed430b2e893b31f67cd5b5e1aa6affeef227700d42f6ab6efdc3c7bb2367](https://sepolia.uniscan.xyz/tx/0x3879ed430b2e893b31f67cd5b5e1aa6affeef227700d42f6ab6efdc3c7bb2367) |
| Lasna marked transfer complete | Reactive Lasna | [0x7896c4b3c3d04e0e1a7034555ba67f3abfe76ec113393d68a94f2b01c7b940bc](https://lasna.reactscan.net/tx/0x7896c4b3c3d04e0e1a7034555ba67f3abfe76ec113393d68a94f2b01c7b940bc) |

### judging-03 · filled

Transport **omni**. Quote window **30 seconds**. Canonical decision path verified **yes**.

**3 seconds** between the Unichain request and destination callback block timestamps.

**5957 ms** elapsed between the observer seeing the request and fill receipts. The observer measurement includes RPC delay.

Budget ID `0xe4245c135fca3186cc9a9a07d742874bc4c097e2c15627cad636ecc0aea3eb74`.

| Phase | Chain | Transaction |
| --- | --- | --- |
| Order requested | Unichain Sepolia | [0x12dc7a5884c339995acdd8ca7bdb223d64d8336d26f0ae85ea430bbc18edff3f](https://sepolia.uniscan.xyz/tx/0x12dc7a5884c339995acdd8ca7bdb223d64d8336d26f0ae85ea430bbc18edff3f) |
| Lasna requested source callback | Reactive Lasna | [0x0355729635455441b6a2d498fb457e7fb19e97fdb1ef5440249ca2112175e823](https://lasna.reactscan.net/tx/0x0355729635455441b6a2d498fb457e7fb19e97fdb1ef5440249ca2112175e823) |
| Source decided | Base Sepolia | [0xb4003c24c29c55cab7d7c84f332a6fe58e290a5b058337a7e3d5141c5d5369d6](https://sepolia.basescan.org/tx/0xb4003c24c29c55cab7d7c84f332a6fe58e290a5b058337a7e3d5141c5d5369d6) |
| Lasna routed source decision | Reactive Lasna | [0xb702dd043196949578ae672617a79579c501b5d38b6e2b4638879df342d585fe](https://lasna.reactscan.net/tx/0xb702dd043196949578ae672617a79579c501b5d38b6e2b4638879df342d585fe) |
| Credit resolved | Unichain Sepolia | [0xb6b998b8cece5204a9562ffb0d2d96a03a07a4508dbad732f9aa043842172293](https://sepolia.uniscan.xyz/tx/0xb6b998b8cece5204a9562ffb0d2d96a03a07a4508dbad732f9aa043842172293) |
| Lasna marked transfer complete | Reactive Lasna | [0x8fb0add1b52559aa517c7b7d9ad09f4a3c4e993228f39678bfee716b77b57a7b](https://lasna.reactscan.net/tx/0x8fb0add1b52559aa517c7b7d9ad09f4a3c4e993228f39678bfee716b77b57a7b) |

### control-01 · filled

Transport **keeper**. Quote window **30 seconds**. Canonical decision path verified **yes**.

**15 seconds** between the Unichain request and destination callback block timestamps.

**14312 ms** elapsed between the observer seeing the request and fill receipts. The observer measurement includes RPC delay.

Budget ID `0xd2c929cb158ac7a62f45f59eeaf107adae8181c97c3a3d45edbb7d3548ba4fb7`.

| Phase | Chain | Transaction |
| --- | --- | --- |
| Order requested | Unichain Sepolia | [0x942acc66972ae42bf76dd3aa7f47f29076b709d94c9af6b18bf10a670859be65](https://sepolia.uniscan.xyz/tx/0x942acc66972ae42bf76dd3aa7f47f29076b709d94c9af6b18bf10a670859be65) |
| Source decided | Base Sepolia | [0x9e09174065b2ee05cbdd59db0b6923538cb5b2fa42d372f5af4ebfe3d7d55050](https://sepolia.basescan.org/tx/0x9e09174065b2ee05cbdd59db0b6923538cb5b2fa42d372f5af4ebfe3d7d55050) |
| Credit resolved | Unichain Sepolia | [0x78d86f39edbabc7a9fdc3bfbddbe34f061e877dab37c19945e7be64fc8a8d1ff](https://sepolia.uniscan.xyz/tx/0x78d86f39edbabc7a9fdc3bfbddbe34f061e877dab37c19945e7be64fc8a8d1ff) |

### control-01 · fixed-cap-denied

Transport **fixed**. Quote window **30 seconds**. Canonical decision path verified **no**.

The fixed-allocation control verified the expected rejection via a read-only transaction simulation. The control has no cross-chain callback.

Budget ID `0x10452de2b6a808020ef85ca6018d19e90e27eea6f5e5151dc4574bdba70ea3c0`.

## Paired 30-second controls

| Transport | Attempts | Fills | Block-time fill | Observer time |
| --- | ---: | ---: | ---: | ---: |
| omni | 1 | 1 | 3 s | 5957 ms |
| keeper | 1 | 1 | 15 s | 14312 ms |
| fixed | 1 | 0 | — | — |

Each row is a single attempt with a fresh budget and the same quote window. The event-driven keeper submits the two callbacks through a designated test proxy. The fixed split cannot supply the missing 200 dUSDC. These samples demonstrate the mechanics and do not establish a performance ranking.

## Measurement method

The chain-time measurement subtracts the Unichain origin-request block timestamp from the fill block timestamp. The observer measures elapsed time between receipt observations using a monotonic clock while polling every 350 ms between batches of RPC calls. Both measurements end at the destination callback. The Lasna acknowledgement is recorded separately as the transfer closure. Failed attempts remain in the report. A small number of trials provides evidence of execution and individual latency, with limited support for general performance comparisons.
