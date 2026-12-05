import { encodeAbiParameters, getAddress, keccak256, parseAbiItem } from 'viem';
import { artifact } from './contracts.mjs';
import { eventFrom } from './receipts.mjs';

const swapAbi = [parseAbiItem('event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)')];
const tokenAbi = [parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 amount)')];

function sameAddress(a, b) {
  return a != null && b != null && getAddress(a) === getAddress(b);
}

export async function captureEvidence(clients, manifest, trial) {
  const { abi: vaultAbi } = await artifact('TradingVault');
  const { abi: coordinatorAbi } = await artifact('OneLimitCoordinator');
  const phases = new Map();
  const receipts = [];

  for (const point of trial.timeline) {
    const [side, client] = Object.entries(clients).find(([, network]) => network.public.chain.id === point.chain) ?? [];
    if (!client) throw new Error(`Unexpected chain ${point.chain}`);
    const [receipt, block] = await Promise.all([
      client.public.getTransactionReceipt({ hash: point.hash }),
      client.public.getBlock({ blockNumber: BigInt(point.block) }),
    ]);
    if (receipt.status !== 'success' || block.hash !== receipt.blockHash || receipt.blockHash !== point.blockHash
        || String(receipt.blockNumber) !== point.block || Number(block.timestamp) !== point.timestamp) {
      throw new Error(`Receipt differs from the recorded canonical block for ${point.hash}`);
    }
    receipts.push({ point, side, logs: receipt.logs });
    const vault = manifest.chains[side]?.vault;
    if (vault) {
      for (const [phase, name] of Object.entries({
        request: 'BudgetRequested', decision: 'BudgetDecided', credit: 'BudgetApplied', fill: 'OrderFilled',
      })) {
        const event = eventFrom(receipt, vaultAbi, name, vault);
        const id = phase === 'fill' ? event?.args.orderId : event?.args.transferId;
        if (id && id === (phase === 'fill' ? trial.orderId : trial.transferId)) {
          phases.set(phase, { receipt, event, point, side });
        }
      }
    } else if (side === 'lasna' && manifest.coordinator) {
      const event = eventFrom(receipt, coordinatorAbi, 'Routed', manifest.coordinator.address);
      if (point.reactiveStage !== undefined &&
          (event?.args.transferId !== trial.transferId || event?.args.stage !== point.reactiveStage)) {
        throw new Error(`Missing the recorded Reactive stage in ${point.hash}`);
      }
      if (event && event.args.transferId === trial.transferId && [1, 2, 3].includes(event.args.stage)) {
        phases.set(`react${event.args.stage}`, { receipt, event, point, side });
      }
    }
  }

  const verified = { receiptCount: receipts.length, finalized: false };
  if (!['filled', 'source-denied', 'fill-deferred'].includes(trial.status)) return { verified, receipts };
  const request = phases.get('request');
  const decision = phases.get('decision');
  const credit = phases.get('credit');
  if (!request || !decision || !credit) throw new Error('Missing request, source decision, or destination acknowledgement');

  const { move } = request.event.args;
  const moveAbi = vaultAbi.find((item) => item.type === 'event' && item.name === 'BudgetRequested').inputs[1];
  if (keccak256(encodeAbiParameters([moveAbi], [move])) !== trial.transferId || move.budgetId !== manifest.budgetId
      || move.orderId !== trial.orderId || move.sourceChain !== BigInt(decision.point.chain)
      || move.destinationChain !== BigInt(request.point.chain) || request.side !== credit.side
      || !sameAddress(move.sourceVault, manifest.chains[decision.side].vault)
      || !sameAddress(move.destinationVault, manifest.chains[credit.side].vault)) {
    throw new Error('Budget transfer does not match the configured route and order');
  }

  const outcome = decision.event.args.outcome;
  const expected = trial.status === 'source-denied' ? 2 : 1;
  if (outcome !== expected || credit.event.args.outcome !== expected) {
    throw new Error('Source and destination decisions do not match the recorded result');
  }
  if (['omni', 'anvil-omni'].includes(manifest.transport)) {
    const begin = phases.get('react1');
    const end = phases.get('react2');
    const acknowledgement = phases.get('react3');
    if (!begin || !end || begin.event.args.outcome !== 0 || end.event.args.outcome !== expected) {
      throw new Error('Missing Reactive trace for the request and source decision');
    }
    if (acknowledgement && acknowledgement.event.args.outcome !== expected) {
      throw new Error('Reactive acknowledgement has the wrong outcome');
    }
  }

  const fill = phases.get('fill');
  if (trial.status === 'filled') {
    if (!fill || fill.point.hash !== credit.point.hash) throw new Error('Waiting order did not fill inside the credit callback');
    if (trial.originToFillSeconds != null && trial.originToFillSeconds !== fill.point.timestamp - request.point.timestamp) {
      throw new Error('Reported latency does not match the canonical block timestamps');
    }
    if (trial.observedMs != null && trial.observedMs !== Math.max(0, fill.point.elapsedMs - request.point.elapsedMs)) {
      throw new Error('Reported observer latency does not match the recorded receipt observations');
    }
    const destination = manifest.chains[credit.side];
    const swap = eventFrom(fill.receipt, swapAbi, 'Swap', destination.manager);
    const out = fill.event.args.amountOut;
    // PoolManager can emit an intermediate Transfer for other tokens in this transaction.
    const payout = fill.receipt.logs.some((log) => {
      if (!sameAddress(log.address, destination.weth)) return false;
      const transfer = eventFrom({ logs: [log] }, tokenAbi, 'Transfer');
      return transfer && sameAddress(transfer.args.from, destination.manager) && sameAddress(transfer.args.to, manifest.owner)
        && transfer.args.amount === out;
    });
    if (!swap || !sameAddress(swap.args.sender, destination.adapter) || !payout
        || (trial.amountOut != null && BigInt(trial.amountOut) !== out)) {
      throw new Error('Missing matching Uniswap swap and owner payout in the fill receipt');
    }
    verified.poolSwap = { hash: fill.point.hash, amountIn: fill.event.args.amountIn, amountOut: out };
  } else if (fill) {
    throw new Error('An unfilled trial contains a matching fill');
  }

  verified.finalized = true;
  verified.request = request.point.hash;
  verified.release = decision.point.hash;
  verified.credit = credit.point.hash;
  verified.outcome = outcome;
  return { verified, receipts };
}
