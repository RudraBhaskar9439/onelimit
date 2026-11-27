export const DECIMALS = 1_000_000n;
export const INITIAL = {
  base: { available: 300n * DECIMALS, spent: 0n },
  unichain: { available: 200n * DECIMALS, spent: 0n },
};
export const CAP = 500n * DECIMALS;

export function totalAllowance(budget) {
  return budget.base.available + budget.unichain.available;
}

export function totalSpent(budget) {
  return budget.base.spent + budget.unichain.spent;
}

export function inTransit(budget, cap = CAP) {
  return cap - totalAllowance(budget) - totalSpent(budget);
}

export const scenarioNames = {
  unichain: 'Allowance moves first',
  base: 'Base trade fills first',
};

export function localProof(data) {
  const routes = { 84532: 'base', 1301: 'unichain', 5318007: 'lasna' };
  if (data.schemaVersion !== 1 || data.transport !== 'anvil-omni' || BigInt(data.budget) !== CAP || data.trials.length !== 2
      || !['base-wins', 'unichain-wins'].every((label) => data.trials.some((trial) => trial.label === label))) {
    throw new Error('The local proof file has an unexpected format.');
  }
  return Object.fromEntries(data.trials.map((trial) => {
    const winner = trial.label === 'unichain-wins' ? 'unichain' : 'base';
    if (!trial.verified.finalized || trial.verified.receiptCount !== trial.timeline.length
        || trial.status !== (winner === 'unichain' ? 'filled' : 'source-denied')) {
      throw new Error('The local proof file is incomplete.');
    }
    const budget = Object.fromEntries(Object.entries(trial.budget).map(([chain, { available, spent }]) => (
      [chain, { available: BigInt(available), spent: BigInt(spent) }]
    )));
    if (inTransit(budget) !== 0n) throw new Error('The recorded spending cap does not reconcile.');
    const events = trial.timeline.map((point) => ({
      id: point.hash,
      chain: routes[point.chain],
      title: point.phase === 'Credit applied' ? winner === 'unichain' ? 'Allowance credited and order filled' : 'Destination recorded the denial' : point.phase,
      detail: `Block ${point.block}`,
      hash: point.hash,
      status: point.phase.includes('filled') || point.phase === 'Credit applied' && winner === 'unichain'
        ? 'good' : point.phase === 'Credit applied' ? 'stop' : 'neutral',
    }));
    return [winner, { budget, events, trial }];
  }));
}

export function demoSteps(winner) {
  const requested = { chain: 'unichain', title: 'Unichain requested 200 USDC', detail: 'The 400 USDC order needs more allowance.', status: 'neutral' };
  if (winner === 'base') {
    const base = { available: 0n, spent: 300n * DECIMALS };
    return [
      { budget: INITIAL, event: requested },
      { budget: { ...INITIAL, base }, event: { chain: 'base', title: 'Base swapped 300 USDC', detail: 'The Base order used its remaining allowance.', status: 'good' } },
      { budget: { ...INITIAL, base }, event: { chain: 'lasna', title: 'Reactive received the Base decision', detail: 'Base had 0 USDC left to release.', status: 'neutral' } },
      { budget: { ...INITIAL, base }, event: { chain: 'unichain', title: 'Unichain order stayed unfilled', detail: 'Its allowance stayed at 200 USDC.', status: 'stop' } },
    ];
  }
  const base = { available: 100n * DECIMALS, spent: 0n };
  return [
    { budget: INITIAL, event: requested },
    { budget: { ...INITIAL, base }, event: { chain: 'base', title: 'Base released 200 USDC of allowance', detail: 'Base can spend 100 USDC while the allowance is in transit.', status: 'neutral' } },
    { budget: { ...INITIAL, base }, event: { chain: 'lasna', title: 'Reactive routed the confirmed release', detail: 'Lasna requests the destination callback.', status: 'neutral' } },
    { budget: { base, unichain: { available: 0n, spent: 400n * DECIMALS } }, event: { chain: 'unichain', title: 'Unichain credited the allowance and swapped', detail: 'The callback filled the 400 USDC order.', status: 'good' } },
    { budget: { base, unichain: { available: 0n, spent: 400n * DECIMALS } }, event: { chain: 'base', title: 'Competing 300 USDC Base order denied', detail: '100 USDC remains under the shared cap.', status: 'stop' } },
  ];
}
