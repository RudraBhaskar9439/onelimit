import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CAP, DECIMALS, INITIAL, demoSteps, inTransit, localProof, scenarioNames, totalAllowance, totalSpent } from './model.js';
import './styles.css';

const chains = { base: 'Base', unichain: 'Unichain', lasna: 'Reactive' };
function amount(value, maximumFractionDigits = 2) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits }).format(Number(value) / Number(DECIMALS));
}

function Icon({ type, size = 18 }) {
  const paths = {
    graph: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    track: <><path d="M3 12h4l3-7 4 14 3-7h4" /></>,
    arrow: <><path d="M5 12h14m-5-5 5 5-5 5" /></>,
    external: <><path d="M13 5h6v6m0-6-9 9m7-1v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h5" /></>,
    shield: <><path d="M12 22s7-3 7-10V5l-7-3-7 3v7c0 7 7 10 7 10Z" /><path d="m9 12 2 2 4-4" /></>,
    reset: <><path d="M3 12a9 9 0 1 1 2 6m-2-6V6m0 6h6" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    wallet: <><path d="M20 7H6a2 2 0 0 1 0-4h11m3 4v14H6a2 2 0 0 1-2-2V5m16 7h-5a2 2 0 0 0 0 4h5" /><path d="M15.5 14h.1" /></>,
  };
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[type]}</svg>;
}

function ChainMark({ side, small = false }) {
  return <span className={`chain-mark ${side} ${small ? 'small' : ''}`} aria-hidden="true">
    {side === 'base' ? <i /> : side === 'unichain' ? <span>✱</span> : <span>ϟ</span>}
  </span>;
}

function CapCard({ budget, cap }) {
  if (!budget) return <section className="card cap-card"><p className="empty">Waiting for vault balances</p></section>;
  const available = totalAllowance(budget);
  const spent = totalSpent(budget);
  const moving = inTransit(budget, cap);
  const segments = [
    ['base', budget.base.available],
    ['unichain', budget.unichain.available],
    ['moving', moving],
    ['spent', spent],
  ];
  return <section className="card cap-card" aria-label="Shared cap">
    <div className="cap-header">
      <div><div className="section-label">Shared spending cap</div><div className="cap-amount">${amount(cap)} <span>USDC</span></div></div>
      <span className="cap-shield"><Icon type="shield" size={23} /></span>
    </div>
    <div className="allocation" aria-label="Budget breakdown">
      {segments.filter(([, value]) => value > 0n).map(([name, value]) => (
        <div key={name} className={name} style={{ width: `${Math.min(100, Number(value * 10_000n / cap) / 100)}%` }} />
      ))}
    </div>
    <div className="cap-metrics">
      <div><span>Available</span><strong>${amount(available)}</strong></div>
      <div><span>In transit</span><strong>{moving < 0n ? 'Syncing' : `$${amount(moving)}`}</strong></div>
      <div><span>Spent</span><strong>${amount(spent)}</strong></div>
    </div>
  </section>;
}

function VaultCard({ side, data, contract }) {
  return <section className="card vault-card">
    <div className="vault-title">
      <ChainMark side={side} />
      <div><h3>{chains[side]}</h3><p>Trading vault</p></div>
      {contract && <a className="vault-link" title={`Open ${chains[side]} vault`} href={`${contract.explorer}/address/${contract.vault}`} target="_blank" rel="noreferrer"><Icon type="external" size={15} /></a>}
    </div>
    <div className="vault-amount">{data ? `$${amount(data.available)}` : '—'}</div>
    <div className="vault-caption">Spendable allowance</div>
    <div className="vault-bottom"><span>Spent <strong>{data ? `$${amount(data.spent)}` : '—'}</strong></span>
      {data?.balance !== undefined && <span>Vault balance <strong>${amount(data.balance)}</strong></span>}
    </div>
  </section>;
}

function Activity({ events, preview, proof, running, problem }) {
  return <section className="card activity" id="activity" aria-label="Activity">
    <div className="section-header"><div><h2>Activity</h2><p>{preview ? 'Order and allowance history for this simulation.' : proof ? 'Receipts verified before the local chains were reset.' : 'Recent order and callback receipts.'}</p></div><Icon type="track" /></div>
    {problem && <p role="status" className="inline-message">{problem}</p>}
    {events.length === 0
      ? <div className="empty-state"><span><Icon type="track" size={22} /></span><p>{running ? 'Waiting for the first event…' : 'No activity yet'}</p></div>
      : <ol className="timeline">
        {events.map((event, i) => <li key={event.id ?? i} className={event.status}>
          <ChainMark small side={event.chain} />
          <div><strong>{event.title}</strong><p>{event.detail}</p></div>
          {event.link && <a href={event.link} target="_blank" rel="noreferrer" aria-label="Open transaction"><Icon type="external" size={17} /></a>}
          {event.hash && <code className="receipt-hash" title={event.hash}>{event.hash.slice(0, 10)}…{event.hash.slice(-6)}</code>}
        </li>)}
      </ol>}
  </section>;
}

function ProofControls({ winner, changeWinner, report, problem }) {
  const trial = report?.trial;
  return <section className="controls card">
    <h2>Recorded race</h2>
    <p className="controls-intro">These transactions ran on three local Anvil chains with Uniswap v4 and simulated Reactive delivery.</p>
    {problem && <p className="inline-message" role="status">{problem}</p>}
    <fieldset>
      <legend>Recorded outcome</legend>
      {Object.entries(scenarioNames).map(([id, label]) => (
        <label key={id} className={winner === id ? 'selected' : ''}>
          <input type="radio" name="proof-winner" checked={winner === id} onChange={() => changeWinner(id)} />
          {label}
        </label>
      ))}
    </fieldset>
    {trial && <div className="proof-result">
      <strong>{trial.status === 'filled' ? '400 USDC Unichain swap filled' : '300 USDC Base swap filled'}</strong>
      <span>{trial.verified.receiptCount} verified receipts · 500 USDC cap held</span>
    </div>}
  </section>;
}

function PreviewControls({ winner, changeWinner, running, run }) {
  return <section className="controls card">
    <h2>Race simulator</h2>
    <p className="controls-intro">Two trades compete for one budget. Choose which action lands first.</p>
    <div className="order-preview">
      <div><ChainMark side="unichain" small /><span>Unichain quote</span><strong>$400</strong></div>
      <div><ChainMark side="base" small /><span>Base order</span><strong>$300</strong></div>
    </div>
    <fieldset>
      <legend>Order of events</legend>
      {Object.entries(scenarioNames).map(([id, label]) => (
        <label key={id} className={winner === id ? 'selected' : ''}>
          <input type="radio" name="winner" value={id} checked={winner === id} onChange={() => changeWinner(id)} disabled={running} />
          {label}
        </label>
      ))}
    </fieldset>
    <button className="primary" onClick={run} disabled={running}>{running ? 'Running…' : 'Run race'}<Icon type="arrow" /></button>
  </section>;
}

function LiveControls({ manifest, clients, budget, refresh, load, loading, problem, api }) {
  const [account, setAccount] = useState(null);
  const [side, setSide] = useState('unichain');
  const [input, setInput] = useState('400');
  const [minimum, setMinimum] = useState('0.185');
  const [duration, setDuration] = useState('30');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [receipt, setReceipt] = useState(null);

  async function submit(event) {
    event.preventDefault();
    setMessage(null);
    setReceipt(null);
    setBusy(true);
    try {
      const signer = account ?? await api.connectAgent(manifest.agent);
      if (!account) {
        setAccount(signer);
        return;
      }
      const parsed = api.parseOrder(input, minimum, duration, BigInt(manifest.cap));
      const hashLink = await api.submitLive(clients[side], signer, { ...parsed, available: budget[side].available });
      setReceipt(hashLink);
      refresh();
    } catch (error) {
      setMessage(error.shortMessage ?? error.message);
    } finally {
      setBusy(false);
    }
  }

  if (!manifest) return <section className="controls card">
    <h2>Live testnet</h2><p className="controls-intro">Connect a deployment and submit an order from the configured agent wallet.</p>
    {problem && <p className="inline-message" role="status">{problem}</p>}
    <button className="primary" onClick={load} disabled={loading}>{loading ? 'Checking…' : 'Load deployment'}<Icon type="arrow" /></button>
  </section>;

  function selectSide(value) {
    setSide(value);
    setInput(value === 'base' ? '300' : '400');
    setMinimum(value === 'base' ? '0.14' : '0.185');
  }

  return <form className="controls card" onSubmit={submit}>
    <h2>Submit order</h2><p className="controls-intro">Swap demo USDC for demo WETH. A shortfall requests more allowance.</p>
    <label className="form-field">Chain<select value={side} onChange={(event) => selectSide(event.target.value)}><option value="base">Base Sepolia</option><option value="unichain">Unichain Sepolia</option></select></label>
    <div className="form-grid">
      <label className="form-field">Amount in<input value={input} onChange={(event) => setInput(event.target.value)} inputMode="decimal" required /></label>
      <label className="form-field">Minimum out<input value={minimum} onChange={(event) => setMinimum(event.target.value)} inputMode="decimal" required /></label>
    </div>
    <label className="form-field">Quote window in seconds<input value={duration} onChange={(event) => setDuration(event.target.value)} inputMode="numeric" required /></label>
    <button className="primary" disabled={busy || !budget}>{busy ? 'Waiting for confirmation…' : account ? 'Submit order' : 'Connect agent wallet'}<Icon type={account ? 'arrow' : 'wallet'} /></button>
    {message && <p className="inline-message error" role="alert">{message}</p>}
    {receipt && <a className="receipt" href={receipt} target="_blank" rel="noreferrer">View submitted transaction <Icon type="external" size={15} /></a>}
  </form>;
}

function App() {
  const [mode, setMode] = useState('preview');
  const [winner, setWinner] = useState('unichain');
  const [sandboxBudget, setSandboxBudget] = useState(INITIAL);
  const [sandboxEvents, setSandboxEvents] = useState([]);
  const [recording, setRecording] = useState(null);
  const [proofProblem, setProofProblem] = useState(null);
  const [running, setRunning] = useState(false);
  const [manifest, setManifest] = useState(null);
  const [clients, setClients] = useState(null);
  const [liveApi, setLiveApi] = useState(null);
  const [liveBudget, setLiveBudget] = useState(null);
  const [liveEvents, setLiveEvents] = useState([]);
  const [problem, setProblem] = useState(null);
  const [activityProblem, setActivityProblem] = useState(null);
  const [loading, setLoading] = useState(false);
  const [refreshIndex, setRefreshIndex] = useState(0);
  const [activeNav, setActiveNav] = useState('overview');
  const timer = useRef(null);
  const preview = mode === 'preview';
  const proof = mode === 'proof';
  const recorded = recording?.[winner];
  const budget = preview ? sandboxBudget : proof ? recorded?.budget : liveBudget;

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!clients || !liveApi || mode !== 'live') return undefined;
    let cancelled = false;
    let readTimer;
    async function refresh() {
      const [balances, activity] = await Promise.allSettled([liveApi.readBalances(clients), liveApi.readActivity(clients)]);
      if (cancelled) return;
      if (balances.status === 'fulfilled') setLiveBudget(balances.value);
      if (activity.status === 'fulfilled') setLiveEvents(activity.value);
      setActivityProblem(balances.status === 'rejected' || activity.status === 'rejected'
        ? 'Some RPC data is delayed. Retrying automatically.' : null);
      readTimer = setTimeout(refresh, 4000);
    }
    refresh();
    return () => { cancelled = true; clearTimeout(readTimer); };
  }, [clients, liveApi, mode, refreshIndex]);

  function reset() {
    clearTimeout(timer.current);
    setSandboxBudget(INITIAL);
    setSandboxEvents([]);
    setRunning(false);
  }

  function simulate() {
    reset();
    setRunning(true);
    const steps = demoSteps(winner);
    function advance(i) {
      setSandboxBudget(steps[i].budget);
      setSandboxEvents((events) => [...events, steps[i].event]);
      if (i === steps.length - 1) setRunning(false);
      else timer.current = setTimeout(() => advance(i + 1), 490);
    }
    timer.current = setTimeout(() => advance(0), 180);
  }

  async function load() {
    setProblem(null);
    setLoading(true);
    try {
      const api = await import('./chain.js');
      const data = await api.loadDeployment();
      setLiveApi(api);
      setManifest(data);
      setClients(api.chainClients(data));
    } catch (error) {
      setProblem(error.message);
    } finally {
      setLoading(false);
    }
  }

  function selectMode(value) {
    setMode(value);
    if (value === 'live' && !clients && !loading) load();
    if (value === 'proof' && !recording) {
      setProofProblem(null);
      fetch(`${import.meta.env.BASE_URL}local-proof.json`)
        .then((response) => {
          if (!response.ok) throw new Error('Generate local proof with npm run demo:local -- --web-proof.');
          return response.json();
        })
        .then(localProof)
        .then(setRecording)
        .catch((error) => setProofProblem(error.message));
    }
  }

  return <div className="layout">
    <aside className="sidebar">
      <a className="logo" href="#overview" onClick={() => setActiveNav('overview')}><span className="brand-mark"><i /><i /><i /></span>OneLimit</a>
      <nav aria-label="Dashboard">
        <a className={activeNav === 'overview' ? 'active' : ''} href="#overview" onClick={() => setActiveNav('overview')}><Icon type="graph" /> Overview</a>
        <a className={activeNav === 'activity' ? 'active' : ''} href="#activity" onClick={() => setActiveNav('activity')}><Icon type="track" /> Activity</a>
      </nav>
      <div className="sidebar-footer"><ChainMark side="lasna" small /><div>Reactive Network<small>Every Second Counts</small></div></div>
    </aside>
    <main id="overview">
      <header className="page-header">
        <div><h1>Trading budget</h1><p>One spending cap across Base and Unichain.</p></div>
        <div className="mode-picker" aria-label="Data source">
          <button aria-pressed={preview} onClick={() => selectMode('preview')}>Simulation</button>
          <button aria-pressed={proof} onClick={() => selectMode('proof')}>Local proof</button>
          <button aria-pressed={mode === 'live'} onClick={() => selectMode('live')}>Live testnet</button>
        </div>
      </header>
      <div className="environment">
        <div><span className={`status-dot ${preview || recorded && proof || clients ? '' : 'pending'}`} />{preview ? 'Local simulation' : proof ? recorded ? 'Verified on local Anvil' : 'Local receipt report' : clients ? 'Connected to testnet' : 'Deployment pending'}</div>
        {preview && <button className="reset" onClick={reset}><Icon type="reset" size={15} /> Reset</button>}
      </div>
      <div className="dashboard">
        <div className="overview-column">
          <CapCard budget={budget} cap={preview ? CAP : BigInt(manifest?.cap ?? CAP)} />
          <div className="vaults"><VaultCard side="base" data={budget?.base} contract={mode === 'live' && manifest?.chains.base} />
            <VaultCard side="unichain" data={budget?.unichain} contract={mode === 'live' && manifest?.chains.unichain} /></div>
        </div>
        {preview
          ? <PreviewControls winner={winner} changeWinner={setWinner} running={running} run={simulate} />
          : proof ? <ProofControls winner={winner} changeWinner={setWinner} report={recorded} problem={proofProblem} />
            : <LiveControls manifest={manifest} clients={clients} budget={budget} refresh={() => setRefreshIndex((n) => n + 1)} load={load} loading={loading} problem={problem} api={liveApi} />}
      </div>
      <Activity events={preview ? sandboxEvents : proof ? recorded?.events ?? [] : liveEvents} preview={preview} proof={proof} running={preview && running} problem={mode === 'live' && activityProblem} />
    </main>
  </div>;
}

createRoot(document.getElementById('root')).render(<App />);
