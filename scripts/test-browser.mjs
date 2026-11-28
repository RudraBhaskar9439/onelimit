import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const vite = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' });
let browser;
try {
  const local = vite.resolvedUrls?.local?.[0];
  if (!local) throw new Error('Cannot resolve the browser test URL');
  const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const installed = process.platform === 'darwin' && await access(macChrome).then(() => true, () => false);
  const executablePath = process.env.ONELIMIT_CHROMIUM || (installed ? macChrome : undefined);
  browser = await chromium.launch({ executablePath, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const assertNoOverflow = async () => assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false,
    `Horizontal overflow on ${page.url()}`,
  );

  await page.goto(local);
  await page.getByRole('heading', { name: 'One budget. Two chains.' }).waitFor();
  assert.ok(await page.locator('.hero-art img').evaluate((image) => image.complete && image.naturalWidth > 0));
  await page.getByRole('button', { name: 'Base trade fills first' }).click();
  assert.match(await page.getByText('300 / 500 USDC').innerText(), /300/);
  await page.getByRole('button', { name: 'Allowance moves first' }).click();
  assert.match(await page.getByText('400 / 500 USDC').innerText(), /400/);
  await page.getByText('What moves between the chains?', { exact: true }).click();
  await page.getByText('Only spending allowance.', { exact: false }).waitFor();
  await page.getByRole('link', { name: 'Read the docs' }).click();
  await page.getByRole('heading', { name: 'Documentation.' }).waitFor();
  await page.getByRole('searchbox', { name: 'Find a docs topic' }).fill('faucet');
  const topics = page.getByRole('navigation', { name: 'Documentation topics' });
  assert.equal(await topics.getByRole('link').count(), 1);
  await topics.getByRole('link', { name: 'Testnet deployment' }).click();
  assert.equal(new URL(page.url()).hash, '#testnet');
  await page.reload();
  await page.getByRole('heading', { name: 'Testnet deployment' }).waitFor();
  await page.getByRole('searchbox').fill('unmatched-topic');
  assert.ok(await page.getByText('No matching topics.').isVisible());
  await page.getByRole('link', { name: 'Open app', exact: true }).click();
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
  const report = page.getByRole('link', { name: 'Download receipt report' });
  assert.equal((await page.request.get(new URL(await report.getAttribute('href'), local).href)).status(), 200);
  await page.getByRole('radio', { name: 'Allowance moves first' }).check();
  await page.getByText('400 USDC Unichain swap filled').waitFor();
  await page.reload();
  await page.getByText('400 USDC Unichain swap filled').waitFor();
  await page.route('**/deployment.json', (route) => route.fulfill({ status: 404, body: '' }));
  await page.getByRole('button', { name: 'Live testnet' }).click();
  await page.getByText(/add the live deployment manifest/i).waitFor();
  await page.getByRole('button', { name: 'Load deployment' }).click();
  await page.getByText(/add the live deployment manifest/i).waitFor();
  await page.goBack();
  await page.getByText('400 USDC Unichain swap filled').waitFor();

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, heading] of [['', 'One budget. Two chains.'], ['docs/', 'Documentation.'], ['app/', 'Trading budget']]) {
      const response = await page.goto(new URL(path, local).href);
      assert.equal(response.status(), 200);
      await page.getByRole('heading', { name: heading }).waitFor();
      await assertNoOverflow();
    }
  }
  assert.deepEqual(errors, []);
  console.log('Browser checks passed: landing page, docs search and deep links, both race outcomes, proof receipts, live recovery, and responsive layouts.');
} finally {
  await browser?.close();
  await vite.close();
}
