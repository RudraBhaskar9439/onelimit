import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const vite = await createServer({ configFile: false, server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
let browser;
try {
  await vite.listen();
  const local = vite.resolvedUrls?.local?.[0];
  if (!local) throw new Error('Cannot resolve the browser test URL');
  const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const installed = process.platform === 'darwin' && await access(macChrome).then(() => true, () => false);
  const executablePath = process.env.ONELIMIT_CHROMIUM || (installed ? macChrome : undefined);
  browser = await chromium.launch({ executablePath, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(local);
  await page.getByRole('heading', { name: 'Trading budget' }).waitFor();
  await page.getByRole('button', { name: 'Run race' }).click();
  await page.getByText('Competing 300 USDC Base order denied').waitFor();
  assert.match(await page.getByLabel('Shared cap').innerText(), /\$400/);
  await page.getByRole('button', { name: 'Reset' }).click();
  await page.getByText('No activity yet').waitFor();
  await page.getByRole('radio', { name: 'Base trade fills first' }).check();
  await page.getByRole('button', { name: 'Run race' }).click();
  await page.getByText('Unichain order stayed unfilled').waitFor();
  assert.match(await page.getByLabel('Shared cap').innerText(), /\$300/);
  await page.getByRole('button', { name: 'Local proof' }).click();
  await page.getByText('300 USDC Base swap filled').waitFor();
  await page.getByText('Destination recorded the denial').waitFor();
  await page.getByRole('radio', { name: 'Allowance moves first' }).check();
  await page.getByText('400 USDC Unichain swap filled').waitFor();
  await page.route('**/deployment.json', (route) => route.fulfill({ status: 404, body: '' }));
  await page.getByRole('button', { name: 'Live testnet' }).click();
  await page.getByText(/add the live deployment manifest/i).waitFor();
  await page.getByRole('button', { name: 'Simulation' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('heading', { name: 'Race simulator' }).waitFor();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflow, false);
  assert.deepEqual(errors, []);
  console.log('Browser checks passed: both race outcomes, reset, live deployment state, and mobile layout.');
} finally {
  await browser?.close();
  await vite.close();
}
