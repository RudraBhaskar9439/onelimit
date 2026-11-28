import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Icon, NetworkMark, SiteFooter, SiteHeader, baseURL, routes } from './site.jsx';
import { CAP, DECIMALS, demoSteps, scenarioNames, totalSpent } from './model.js';

const workflow = [
  { icon: 'shield', title: 'Set one spending cap', text: 'Allocate a single USDC budget across two prefunded trading vaults. Each vault enforces its own share on-chain.' },
  { icon: 'route', title: 'Move unused allowance', text: 'Reactive observes a shortfall and asks the other vault to release allowance. Only a confirmed release can unlock credit.' },
  { icon: 'bolt', title: 'Fill in the callback', text: 'The destination credits allowance and tries the pending Uniswap v4 swap in the same transaction, subject to its quote.' },
];

const faq = [
  ['What moves between the chains?', 'Only spending allowance. The owner supplies demo USDC to both vaults before trading. Swap output goes to the owner on the chain where the trade fills.'],
  ['What if both orders try to spend the same budget?', 'The order that lands first determines the outcome. Once Base releases 200 USDC of allowance, its own 300 USDC trade cannot pass the local cap check. If it spends first, its vault denies the release.'],
  ['What if the quote expires before the callback?', 'The destination still applies approved allowance. It skips the expired swap so the agent can use the allowance for a later order.'],
  ['Can I try it without a wallet?', 'Yes. The simulator and recorded local receipts both work without a wallet. Live order submission requires the configured testnet agent wallet.'],
];

function NetworkStrip() {
  return <div className="network-strip"><div className="site-wrap network-inner">
    <span>Cross-chain execution</span>
    <div><NetworkMark network="base" />Base</div>
    <div><NetworkMark network="unichain" />Unichain</div>
    <div><NetworkMark network="reactive" />Reactive Network</div>
  </div></div>;
}

function RaceExample() {
  const [winner, setWinner] = useState('unichain');
  const budget = demoSteps(winner).at(-1).budget;
  const spent = totalSpent(budget) / DECIMALS;
  return <section className="race-section" id="race">
    <div className="site-wrap race-inner">
      <div>
        <p className="site-kicker"><span /> The 500 USDC race</p>
        <h2>Two orders.<br />One hard cap.</h2>
        <p>A 400 USDC Unichain order and a 300 USDC Base order compete for a 500 USDC budget. Try each ordering to see where the cap is enforced.</p>
        <a className="site-link" href={routes.app + '?mode=proof'}>Inspect the recorded receipts <Icon name="arrow" /></a>
      </div>
      <div className="race-panel">
        <div className="race-options" role="group" aria-label="Choose a race outcome">
          {Object.entries(scenarioNames).map(([key, name]) => <button key={key} aria-pressed={winner === key} onClick={() => setWinner(key)}>{name}</button>)}
        </div>
        <div className="race-result" aria-live="polite">
          <div className="race-row"><span><NetworkMark network="base" /> Base order</span><strong className={winner === 'base' ? 'filled' : ''}>{winner === 'base' ? '300 USDC filled' : 'Denied · 100 available'}</strong></div>
          <div className="race-row"><span><NetworkMark network="unichain" /> Unichain order</span><strong className={winner === 'unichain' ? 'filled' : ''}>{winner === 'unichain' ? '400 USDC filled' : 'Unfilled · 200 available'}</strong></div>
          <div className="race-meter-label"><span>Spent across both chains</span><strong>{spent.toString()} / {(CAP / DECIMALS).toString()} USDC</strong></div>
          <div className="race-meter" aria-hidden="true"><i style={{ width: `${Number(spent) / Number(CAP / DECIMALS) * 100}%` }} /></div>
        </div>
      </div>
    </div>
  </section>;
}

function Home() {
  return <>
    <SiteHeader current="home" />
    <main id="content" tabIndex={-1}>
      <section className="hero"><div className="site-wrap hero-inner">
        <div className="hero-copy">
          <p className="site-kicker"><span /> Cross-chain spending policy</p>
          <h1>One budget.<br /><em>Two chains.</em></h1>
          <p className="hero-intro">Give your trading agent a single spending cap across Base and Unichain. Reactive Network moves unused allowance so a waiting trade can fill on time.</p>
          <div className="hero-actions">
            <a className="site-button" href={routes.app}>Run the demo <Icon name="arrow" /></a>
            <a className="site-button secondary" href={routes.docs}><Icon name="book" /> Read the docs</a>
          </div>
        </div>
        <div className="hero-visual" aria-hidden="true">
          <div className="visual-grid" />
          <div className="hero-art"><img src={baseURL + 'routing.jpg'} alt="" width="1240" height="930" fetchPriority="high" /></div>
          <div className="visual-tags">
            <span><NetworkMark network="base" /> Base</span>
            <span><NetworkMark network="reactive" /> Reactive</span>
            <span><NetworkMark network="unichain" /> Unichain</span>
          </div>
        </div>
      </div></section>
      <NetworkStrip />
      <section className="site-wrap workflow" id="how-it-works">
        <div className="section-lead">
          <p className="site-kicker"><span /> How it works</p>
          <h2>From budget to fill.</h2>
          <p>Reactive connects independent vaults so an agent can use the same budget where the trade is happening.</p>
        </div>
        <div className="workflow-grid">
          {workflow.map(({ icon, title, text }) => <article key={title}>
            <div className="workflow-mark"><Icon name={icon} size={23} /></div>
            <h3>{title}</h3><p>{text}</p>
          </article>)}
        </div>
      </section>
      <RaceExample />
      <section className="site-wrap faq" aria-labelledby="faq-title">
        <div><p className="site-kicker"><span /> FAQ</p><h2 id="faq-title">Good to know.</h2></div>
        <div className="faq-list">{faq.map(([question, answer]) => <details key={question}><summary>{question}<Icon name="plus" /></summary><p>{answer}</p></details>)}</div>
      </section>
    </main>
    <SiteFooter />
  </>;
}

createRoot(document.getElementById('root')).render(<Home />);
