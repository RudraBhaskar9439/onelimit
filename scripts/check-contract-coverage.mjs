import { spawnSync } from 'node:child_process';

const result = spawnSync('forge', ['coverage', '--report', 'summary', '--exclude-tests', ...process.argv.slice(2)], {
  encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', RUST_LOG: 'error' }, maxBuffer: 8_000_000,
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error || result.status !== 0) {
  throw result.error ?? new Error('Foundry coverage run failed.');
}

const table = result.stdout.split('\n').filter((line) => line.startsWith('│') || line.startsWith('|'));
const total = table.find((line) => /^\s*[│|]\s*Total\s*[│|]/.test(line));
const sourceRows = table.filter((line) => /^\s*[│|]\s*src\//.test(line));
const totals = [...(total ?? '').matchAll(/\((\d+)\/(\d+)\)/g)].map(([, hit, found]) => [Number(hit), Number(found)]);
if (sourceRows.length === 0 || totals.length !== 4 || totals.some(([hit, found]) => found === 0 || hit !== found)) {
  throw new Error('Expected 100% line, statement, branch, and function coverage across the reported Solidity sources.');
}

console.log(`Coverage gate passed for ${sourceRows.length} Solidity source files.`);
