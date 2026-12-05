import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';

const root = process.cwd();
const require = createRequire(join(root, 'package.json'));
const { chromium, firefox } = require('playwright-core');
const { preview } = await import(new URL('file://' + join(root, 'node_modules/vite/dist/node/index.js')));
const out = resolve(process.argv[2]);
await mkdir(out, { recursive: true });
const browserType = process.env.ONELIMIT_CAPTURE_BROWSER === 'firefox' ? firefox : chromium;
const proxyURL = process.env.HTTPS_PROXY ?? process.env.https_proxy;
const proxy = process.env.ONELIMIT_CAPTURE_PROXY === '1' && proxyURL ? { server: proxyURL, bypass: 'localhost,127.0.0.1' } : undefined;
const server = await preview({ preview: {host:'127.0.0.1', port:0}, logLevel:'warn' });
const local = server.resolvedUrls.local[0];
const publicBase = 'https://rudrabhaskar9439.github.io/onelimit/';
const reportURL = 'https://github.com/RudraBhaskar9439/onelimit/blob/main/LIVE-EVIDENCE.md';
const viewport = {width:1440,height:810};
const metadata = {};

function uiDecoration() {
  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = `
      .demo-highlight{outline:3px solid #5866fa!important;outline-offset:4px!important}
      #demo-pointer{z-index:2147483647;position:fixed;width:27px;height:27px;margin-left:-13px;margin-top:-13px;box-sizing:border-box;border:2px solid white;border-radius:50%;background:#3545e2aa;box-shadow:0 2px 10px #152d9080;pointer-events:none;transition:left 240ms ease, top 240ms ease}
    `;
    document.documentElement.append(style);
    const marker = document.createElement('div');
    marker.id = 'demo-pointer';
    marker.style.cssText = 'display:none;left:70vw;top:15vh';
    document.documentElement.append(marker);
    document.addEventListener('mousemove', (event) => {
      marker.style.display='block';
      marker.style.left=event.clientX+'px';
      marker.style.top=event.clientY+'px';
    },{passive:true});
    document.addEventListener('mousedown',()=> {
      marker.animate([{transform:'scale(.68)'},{transform:'scale(1.18)'},{transform:'scale(1)'}],{duration:320});
    },{passive:true});
  },{once:true});
}

async function point(page, target, ms = 1800, click = false) {
  await target.scrollIntoViewIfNeeded({timeout:8000});
  const rect = await target.boundingBox();
  assert.ok(rect, 'A recorded control must be visible');
  await page.mouse.move(rect.x + rect.width/2, rect.y + rect.height/2, {steps:12});
  if(!click) await target.evaluate((el)=>el.classList.add('demo-highlight'));
  await sleep(ms);
  if(!click) await target.evaluate((el)=>el.classList.remove('demo-highlight'));
  else await target.click();
}
async function scroll(page, target) {
  await target.evaluate((el)=>el.scrollIntoView({block:'center',behavior:'smooth'}));
  await sleep(650);
}
const btn = (p,n)=>p.getByRole('button',{name:n,exact:true});
const heading = (p,n)=>p.getByRole('heading',{name:n,exact:true});
const scenario = (p,n)=>p.getByRole('radio',{name:n,exact:true});
const outcome = (p,n)=>p.getByText(n,{exact:true});
async function confirmCap(p, available, spent) {
  const value=await p.getByLabel('Shared cap').innerText();
  const lines=value.split('\n').map(x=>x.trim());
  assert.ok(lines.includes('$500 USDC'),value);
  assert.match(value,new RegExp('Available\\s+\\$'+available+'(?:\\s|$)'));
  assert.match(value,new RegExp('Spent\\s+\\$'+spent+'(?:\\s|$)'));
}

let browser;
async function scene(name, url, length, ready, steps) {
  const raw = join(out, name+'-raw');
  await mkdir(raw,{recursive:true});
  const ctx = await browser.newContext({viewport, deviceScaleFactor:1, recordVideo:{dir:raw,size:viewport}});
  await ctx.addInitScript(uiDecoration);
  const start = performance.now();
  try {
    const p = await ctx.newPage();
    p.setDefaultTimeout(12000);
    const video = p.video();
    const faults = [];
    p.on('pageerror', e=>faults.push(e.message));
    const response=await p.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
    assert.ok(response.ok(), 'Navigation must succeed for '+name);
    await ready(p);
    const trimStart = (performance.now()-start)/1000;
    const timer = performance.now();
    await steps(p);
    const ms = Math.max(0, length*1000 - (performance.now()-timer));
    if (ms) await sleep(ms+450);
    assert.deepEqual(faults,[]);
    await ctx.close();
    await video.saveAs(join(out,name+'.webm'));
    metadata[name]={trimStart,seconds:length};
    await writeFile(join(out,'capture.json'),JSON.stringify(metadata,null,2)+'\n');
    console.log('Recorded '+name+' at '+length+' seconds');
  } catch(e){
    await ctx.close().catch(()=>{});
    throw e;
  }
}
async function fillOnce(p) {
  await btn(p,'Run race').click();
  await outcome(p,'Competing 300 USDC Base order denied').waitFor();
}
try {
  browser = await browserType.launch({headless:true,proxy});
  if(!process.env.ONELIMIT_CAPTURE_ONLY || process.env.ONELIMIT_CAPTURE_ONLY === 'local') {
    await scene('homepage', local, 20, p=>heading(p,'One budget. Two chains.').waitFor(), async p=>{
      await sleep(7000);
      await point(p,p.getByRole('link',{name:'Run the demo',exact:true}),3200,true);
      await heading(p,'Trading budget').waitFor();
      await confirmCap(p,500,0);
    });
    await scene('race-win',new URL('app/',local).href,34,p=>heading(p,'Race simulator').waitFor(),async p=>{
      await confirmCap(p,500,0);
      await point(p,p.getByLabel('Shared cap'),2700);
      await point(p,btn(p,'Run race'),4000,true);
      await outcome(p,'Competing 300 USDC Base order denied').waitFor();
      await confirmCap(p,100,400);
      await sleep(6500);
      await scroll(p,outcome(p,'Unichain credited the allowance and swapped'));
      await point(p,outcome(p,'Unichain credited the allowance and swapped'),2800);
    });
    await scene('race-denial',new URL('app/',local).href,30,p=>heading(p,'Race simulator').waitFor(),async p=>{
      await fillOnce(p);
      await confirmCap(p,100,400);
      await point(p,btn(p,'Reset'),3000,true);
      await confirmCap(p,500,0);
      await point(p,scenario(p,'Base trade fills first'),2800,true);
      await point(p,btn(p,'Run race'),2200,true);
      await outcome(p,'Unichain order stayed unfilled').waitFor();
      await confirmCap(p,200,300);
      await scroll(p,outcome(p,'Unichain order stayed unfilled'));
      await point(p,outcome(p,'Unichain order stayed unfilled'),2800);
    });
    await scene('recorded-proof',new URL('app/',local).href,28,p=>heading(p,'Trading budget').waitFor(),async p=>{
      await point(p,btn(p,'Local proof'),2800,true);
      await outcome(p,'400 USDC Unichain swap filled').waitFor();
      await confirmCap(p,100,400);
      await scroll(p,p.getByRole('heading',{name:'Activity'}));
      await point(p,p.getByRole('button',{name:/Copy transaction hash/}).first(),3000,true);
      await sleep(1800);
      await point(p,scenario(p,'Base trade fills first'),2300,true);
      await outcome(p,'300 USDC Base swap filled').waitFor();
      await confirmCap(p,200,300);
      await point(p,p.getByRole('link',{name:'Download receipt report'}),2000);
    });
  }
  if(!process.env.ONELIMIT_CAPTURE_ONLY || process.env.ONELIMIT_CAPTURE_ONLY === 'live') {
    await scene('live-dashboard',new URL('app/?mode=live',publicBase).href,28,async p=>{
      await p.getByLabel('Shared cap').waitFor({timeout:30000});
      await confirmCap(p,100,400);
    },async p=>{
      await point(p,p.getByLabel('Shared cap'),3500);
      await point(p,p.getByRole('link',{name:'Open Unichain vault'}),2600);
      const evidence=p.getByRole('link',{name:'View verified live runs'});
      await point(p,evidence,3500,true);
      await p.waitForURL('**/LIVE-EVIDENCE.md',{timeout:24000});
      await p.getByRole('heading',{name:'Live OneLimit evidence',exact:true}).waitFor({timeout:24000});
    });
    await scene('live-evidence',reportURL,24,p=>p.getByRole('heading',{name:'Live OneLimit evidence',exact:true}).waitFor({timeout:24000}), async p=>{
      const h=p.getByRole('heading',{name:/judging-03.*filled/});
      await scroll(p,h);
      await point(p,p.getByText('3 seconds',{exact:true}).first(),2800);
      const swap=p.getByRole('link',{name:'0xb6b998b8cece5204a9562ffb0d2d96a03a07a4508dbad732f9aa043842172293',exact:true});
      assert.match(await swap.getAttribute('href'),/sepolia\.uniscan\.xyz\/tx\/0xb6b998/);
      await scroll(p,swap);
      await point(p,swap,4800);
    });
  }
} finally {
  await browser?.close();
  await server.close();
}
