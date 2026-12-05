# OneLimit · Demo and submission checklist

**Track** · Every Second Counts
**Pitch** · OneLimit gives a trading agent one budget across Base and Unichain. Reactive moves unused allowance in time to fill a quote while each chain enforces its share of the cap.

[Watch the 40-second local rehearsal](media/OneLimit-Local-Rehearsal.mp4). It uses the two recorded Anvil races and labels the simulated Reactive delivery. In the app, choose **Local proof** to inspect the verified receipt summary for both outcomes.

## Review package

- [Public product site](https://rudrabhaskar9439.github.io/onelimit/) and [recorded local races](https://rudrabhaskar9439.github.io/onelimit/app/?mode=proof)
- [Editable Excalidraw scene](media/OneLimit-Architecture.excalidraw) and [architecture preview](media/OneLimit-Architecture.png)
- [Four-minute walkthrough](https://rudrabhaskar9439.github.io/onelimit/media/OneLimit-Full-Walkthrough.mp4) and [2:54 judging cut](https://rudrabhaskar9439.github.io/onelimit/media/OneLimit-Judging-Cut.mp4)

The cuts use temporary narration and label the local rehearsal separately from the live callback evidence. See [the live receipt report](LIVE-EVIDENCE.md) for the main deployment and measurements.

## Evidence checklist

- [x] Run preflight with a funded testnet wallet on all three networks.
- [x] Deploy fresh Omni sessions and verify both live race orderings.
- [x] Verify that the successful live receipts match the deployment, budget, transfer, and order IDs.
- [x] Run paired Omni, keeper, and fixed-allocation trials at the same quote window. Keep the deferred attempt in the report.
- [x] Put the deployment manifest and evidence links on the public website.

## Under-three-minute walkthrough

1. **0:00–0:25** · Show the 500 USDC cap, split 300 on Base and 200 on Unichain. Show why the fixed split blocks the 400 USDC Unichain quote.
2. **0:25–1:20** · Request more allowance on Unichain. Open the Base release receipt, the Lasna reaction, and the Unichain callback with the swap. Show the 100 remaining on Base and its simulated 300 USDC order rejection.
3. **1:20–1:50** · Show Base spending 300 first. Open the on-chain denial and show Unichain keeping its original 200.
4. **1:50–2:30** · Show actual quote fill rates and request-to-fill latency. Link the raw evidence and the commands to reproduce it.

## Submission fields

**Project description** · Trading agents interacting with several chains need a spending policy that survives simultaneous orders. OneLimit divides one USDC cap between prefunded trading vaults. When a venue needs more, Reactive debits unused allowance from the other vault before granting it. A destination callback can use the credited allowance to settle the pending Uniswap v4 swap. A single transfer ID ties the request, release, reaction, credit, and fill together.

**Reactive integration** · The Lasna coordinator subscribes to both vaults. It checks the origin chain and contract and waits for the recorded source decision before requesting credit. Both vaults authenticate callbacks and apply each transfer once.

- **Public source** · https://github.com/RudraBhaskar9439/onelimit
- **Live dashboard** · https://rudrabhaskar9439.github.io/onelimit/app/?mode=live
- **Demo video** · https://rudrabhaskar9439.github.io/onelimit/media/OneLimit-Judging-Cut.mp4
- **Contracts and event-to-callback evidence** · https://github.com/RudraBhaskar9439/onelimit/blob/main/LIVE-EVIDENCE.md
- **Measured live fill** · 3 seconds by Unichain block timestamps and 5.957 seconds between RPC receipt observations.
