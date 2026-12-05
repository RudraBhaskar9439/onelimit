# OneLimit · Demo and submission checklist

**Track** · Every Second Counts
**Pitch** · OneLimit gives a trading agent one budget across Base and Unichain. Reactive moves unused allowance in time to fill a quote while each chain enforces its share of the cap.

[Watch the 40-second local rehearsal](media/OneLimit-Local-Rehearsal.mp4). It uses the two recorded Anvil races and labels the simulated Reactive delivery. In the app, choose **Local proof** to inspect the verified receipt summary for both outcomes.

## Review package

- [Public product site](https://rudrabhaskar9439.github.io/onelimit/) and [recorded local races](https://rudrabhaskar9439.github.io/onelimit/app/?mode=proof)
- [Machine-readable review index](review.json) and [verified live evidence](LIVE-EVIDENCE.md)
- [Editable Excalidraw scene](media/OneLimit-Architecture.excalidraw) and [architecture preview](media/OneLimit-Architecture.png)
- [YouTube walkthrough · 4:00](https://youtu.be/Z9fnmxb-xcQ) and [2:54 judging cut](https://rudrabhaskar9439.github.io/onelimit/media/OneLimit-Judging-Cut.mp4)

Both cuts show the real OneLimit browser interface. They run each simulator race, inspect the recorded local receipts, load the public testnet dashboard, and open the verified Unichain fill report. The Excalidraw panels explain the design after the demo. The continuous voiceover was generated locally using a recording from the project creator.

## Evidence checklist

- [x] Run preflight with a funded testnet wallet on all three networks.
- [x] Deploy fresh Omni sessions and verify both live race orderings.
- [x] Verify that the successful live receipts match the deployment, budget, transfer, and order IDs.
- [x] Run paired Omni, keeper, and fixed-allocation trials at the same quote window. Keep the deferred attempt in the report.
- [x] Put the deployment manifest and evidence links on the public website.

## Video chapters

| Section | Four-minute walkthrough | Judging cut |
| --- | --- | --- |
| Product and dashboard | 0:00 | 0:00 |
| Allowance release wins the simulated race | 0:18 | 0:14 |
| Base trade wins the simulated race | 0:50 | 0:37 |
| Recorded local receipts | 1:22 | 0:57 |
| Live testnet dashboard | 1:51 | 1:15 |
| Verified on-chain swap and latency | 2:22 | 1:39 |
| Excalidraw architecture, callbacks, and cap | 2:46 | 1:58 |

## Submission fields

**Project description** · Trading agents interacting with several chains need a spending policy that survives simultaneous orders. OneLimit divides one USDC cap between prefunded trading vaults. When a venue needs more, Reactive debits unused allowance from the other vault before granting it. A destination callback can use the credited allowance to settle the pending Uniswap v4 swap. A single transfer ID ties the request, release, reaction, credit, and fill together.

**Reactive integration** · The Lasna coordinator subscribes to both vaults. It checks the origin chain and contract and waits for the recorded source decision before requesting credit. Both vaults authenticate callbacks and apply each transfer once.

- **Public source** · https://github.com/RudraBhaskar9439/onelimit
- **Live dashboard** · https://rudrabhaskar9439.github.io/onelimit/app/?mode=live
- **YouTube walkthrough · 4:00** · https://youtu.be/Z9fnmxb-xcQ
- **Judging cut · 2:54** · https://rudrabhaskar9439.github.io/onelimit/media/OneLimit-Judging-Cut.mp4
- **Contracts and event-to-callback evidence** · https://github.com/RudraBhaskar9439/onelimit/blob/main/LIVE-EVIDENCE.md
- **Measured live fill** · 3 seconds by Unichain block timestamps and 5.957 seconds between RPC receipt observations.
