import test from 'node:test';
import assert from 'node:assert/strict';
import { CAP, DECIMALS, demoSteps, inTransit, localProof, totalAllowance, totalSpent } from './model.js';
import { readFileSync } from 'node:fs';
import { summarize } from '../scripts/benchmark.mjs';
import { parseOrder, validateDeployment } from './chain.js';

test('preview preserves 500 USDC throughout both race outcomes', () => {
  for (const winner of ['base', 'unichain']) {
    const steps = demoSteps(winner);
    for (const { budget } of steps) {
      assert.ok(inTransit(budget) >= 0n);
      assert.equal(totalAllowance(budget) + totalSpent(budget) + inTransit(budget), CAP);
    }
    const last = steps.at(-1).budget;
    assert.equal(last[winner].spent, (winner === 'base' ? 300n : 400n) * DECIMALS);
    assert.equal(last[winner === 'base' ? 'unichain' : 'base'].spent, 0n);
  }
});

test('benchmark retains failed attempts while computing percentiles over completed swaps', () => {
  const base = { transport: 'omni', quoteSeconds: 6 };
  const [summary] = summarize([
    { ...base, status: 'filled', originToFillSeconds: 4, observedMs: 4050 },
    { ...base, status: 'filled', originToFillSeconds: 2, observedMs: 1900 },
    { ...base, status: 'fill-deferred' },
    { ...base, status: 'callback-unresolved' },
  ]);
  assert.equal(summary.attempts, 4);
  assert.equal(summary.fillRate, 0.5);
  assert.equal(summary.p50ChainSeconds, 2);
  assert.equal(summary.p95ObserverMs, 4050);
});

test('live order input validates the session cap and token precision', () => {
  assert.equal(parseOrder('400', '0.185', '30', CAP).input, 400_000_000n);
  assert.throws(() => parseOrder('500.000001', '0.185', '30', CAP), /within the cap/);
  assert.throws(() => parseOrder('400', '0.185', '121', CAP), /120 seconds/);
  assert.throws(() => parseOrder('1.0000001', '0.185', '30', CAP), /decimal token/);
  assert.throws(() => validateDeployment({ schemaVersion: 1, transport: 'anvil-omni' }), /live Omni/);
});

test('checked-in local receipt report renders both conserved race outcomes', () => {
  const input = JSON.parse(readFileSync(new URL('../public/local-proof.json', import.meta.url)));
  const proof = localProof(input);
  assert.equal(proof.unichain.budget.unichain.spent, 400n * DECIMALS);
  assert.equal(proof.base.budget.base.spent, 300n * DECIMALS);
  assert.equal(proof.unichain.events.length, proof.unichain.trial.verified.receiptCount);
  input.trials[0].budget.base.available = '101000000';
  assert.throws(() => localProof(input), /does not reconcile/);
});
