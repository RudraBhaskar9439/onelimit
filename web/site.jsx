import React from 'react';
import './site.css';

export const baseURL = import.meta.env.BASE_URL;
export const routes = { home: baseURL, docs: baseURL + 'docs/', app: baseURL + 'app/' };
export const sourceURL = 'https://github.com/RudraBhaskar9439/onelimit';

export function Icon({ name, size = 18 }) {
  const paths = {
    arrow: 'M4 12h15m-6-6 6 6-6 6',
    external: 'M6 18 18 6M7 6h11v11',
    book: 'M12 6a9 9 0 0 0-9-2v14a9 9 0 0 1 9 2 9 9 0 0 1 9-2V4a9 9 0 0 0-9 2Zm0 0v14',
    shield: 'M12 22s7-3 7-10V5l-7-3-7 3v7c0 7 7 10 7 10Zm-3-10 2 2 4-4',
    route: 'M4 5h4l8 14h4M4 19h4L16 5h4',
    bolt: 'm13 2-9 12h7l-1 8 10-12h-7l1-8Z',
    search: 'M21 21l-5-5m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
    copy: 'M8 8h12v12H8zM16 4H4v12',
    check: 'm4 12 5 5L20 6',
    plus: 'M5 12h14m-7-7v14',
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

export function NetworkMark({ network }) {
  const symbols = { base: <i />, reactive: 'ϟ', unichain: '✱' };
  return <span className={`network-mark ${network}`} aria-hidden="true">{symbols[network]}</span>;
}

function Brand() {
  return <a className="site-brand" href={routes.home} aria-label="OneLimit home">
    <img src={baseURL + 'mark.svg'} alt="" width="35" height="35" />OneLimit
  </a>;
}

export function SiteHeader({ current }) {
  return <header className="site-top">
    <a href="#content" className="skip-link">Skip to content</a>
    <div className="site-wrap top-inner">
      <Brand />
      <nav aria-label="Main navigation">
        <a className="nav-how" href={routes.home + '#how-it-works'}>How it works</a>
        <a href={routes.docs} aria-current={current === 'docs' ? 'page' : undefined}>Docs</a>
        <a className="nav-source" href={sourceURL}>GitHub <Icon name="external" size={13} /></a>
      </nav>
      <a className="site-button top-action" href={routes.app} aria-current={current === 'app' ? 'page' : undefined}>Open app <Icon name="external" size={15} /></a>
    </div>
  </header>;
}

export function SiteFooter() {
  return <footer className="site-foot">
    <div className="site-wrap foot-inner">
      <Brand />
      <p>Made for the Reactive Omni Buildathon.</p>
      <nav aria-label="Footer">
        <a href={routes.docs}>Docs</a>
        <a href={routes.app + '?mode=proof'}>Local proof</a>
        <a href="https://dev.reactive.network/">Reactive Network <Icon name="external" size={13} /></a>
      </nav>
    </div>
  </footer>;
}
