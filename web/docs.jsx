import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Icon, SiteFooter, SiteHeader, routes } from './site.jsx';
import { sections } from './docs-content.jsx';

function CodeBlock({ code }) {
  const [status, setStatus] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setStatus('Copied');
    } catch {
      setStatus('Select the commands to copy them.');
    }
  }
  return <div className="code-block">
    <div><span>Terminal</span><button type="button" onClick={copy}><Icon name={status === 'Copied' ? 'check' : 'copy'} size={15} /> Copy commands</button></div>
    <pre><code>{code}</code></pre>
    <span className="copy-status" role="status">{status}</span>
  </div>;
}

const groups = Array.from(new Set(sections.map(({ group }) => group)));

function Docs() {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(window.location.hash.slice(1));
  const terms = query.trim().toLowerCase().split(/\s+/);
  const matched = sections.filter(({ title, summary, keywords }) => {
    const text = `${title} ${summary} ${keywords}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });

  useEffect(() => {
    const sync = () => setActive(window.location.hash.slice(1));
    window.addEventListener('hashchange', sync);
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  return <>
    <SiteHeader current="docs" />
    <main className="site-wrap docs-layout" id="content" tabIndex={-1}>
      <aside className="docs-sidebar">
        <label className="docs-search"><Icon name="search" size={17} /><input type="search" placeholder="Find a topic" aria-label="Find a docs topic" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <nav aria-label="Documentation topics">
          {groups.map((group) => {
            const items = matched.filter((item) => item.group === group);
            return items.length ? <section key={group}><h2>{group}</h2>
              {items.map(({ id, title }) => <a key={id} href={`#${id}`} aria-current={active === id ? 'location' : undefined} onClick={() => setQuery('')}>{title}</a>)}
            </section> : null;
          })}
          {matched.length === 0 && <p className="no-topics" role="status">No matching topics.</p>}
        </nav>
      </aside>
      <div className="docs-content">
        <header className="docs-intro">
          <p className="site-kicker"><span /> Developer guide</p>
          <h1>Documentation.</h1>
          <p>Run the demo, integrate the vaults, and verify the cross-chain execution.</p>
          <a href={routes.app} className="site-button">Open the dashboard <Icon name="arrow" /></a>
        </header>
        {sections.map(({ id, title, summary, body: Body, commands }) => <article className="doc-section" key={id} id={id}>
          <h2>{title}<a href={`#${id}`} aria-label={`Link to ${title}`}>#</a></h2>
          <p className="doc-summary">{summary}</p>
          <Body />
          {commands && <CodeBlock code={commands} />}
        </article>)}
      </div>
    </main>
    <SiteFooter />
  </>;
}

createRoot(document.getElementById('root')).render(<Docs />);
