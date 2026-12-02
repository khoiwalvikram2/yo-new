import { useEffect, useId, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { Icon, IconButton, StatusBadge, MarketChartLinks } from './components';
import './market-card.css';

function FavoriteButton({ market, favorite, onFavorite, className = '' }) {
  return <IconButton icon="star"
    label={`${favorite ? 'Remove' : 'Add'} ${market.name} ${favorite ? 'from' : 'to'} favorites`}
    aria-pressed={favorite}
    className={`m99-market-board-favorite ${className} ${favorite ? 'is-active' : ''}`}
    onClick={() => onFavorite(market.id)} />;
}

// Result columns a market kind never fills: Starline has no close session, Jackpot and Satta Matka only a jodi.
const UNUSED_COLUMNS = { STARLINE: ['close'], JACKPOT: ['open', 'close'], SATTA_MATKA: ['open', 'close'] };

const resultColumns = result => result.split(/\s+–\s+/);
const spokenColumn = value => /\d/.test(value) ? value.includes('*') ? `${value.replaceAll('*', '')} (partly declared)` : value : 'pending';

/** A result's digits; a pending one is the Matka `*`, muted. A digit declared while the page is open drops in once. */
function Digits({ value, before = '' }) {
  return <span className="mk-digits" aria-hidden="true">
    {[...value].map((digit, place) => <i key={place} className={digit === '*' ? 'is-pending' : undefined} data-fresh={digit !== '*' && before[place] === '*' || undefined}>{digit}</i>)}
  </span>;
}

/** A result time with its am/pm set small ("05:41 pm"). */
function BoardTime({ value }) {
  const [, clock, meridiem] = /^(.*?)\s*(am|pm)$/i.exec(value || '') || [];
  return <span className="mk-time">{clock ? <>{clock}<small> {meridiem}</small></> : value}</span>;
}

/**
 * The result as a scoreboard (owner 2026-12-02: the Matka card reimagined in the Apple look): one line read the way
 * players read it, open panna · jodi · close panna, with the jodi on an accent chip; then the day's two sessions on a
 * track, each end its result time, the session taking entries now pulsing, a declared one ticked, the track filled as
 * far as the day has gone. A digit declared while the page is open (the directory refetches every few seconds) drops
 * in once: the board remembers the result it last showed and marks only the cells that went from `*` to a digit.
 */
function ResultBoard({ market }) {
  const [open = '***', jodi = '**', close = '***'] = resultColumns(market.result);
  const shown = useRef(market.result);
  useEffect(() => { shown.current = market.result; });
  const [openBefore, jodiBefore, closeBefore] = resultColumns(shown.current);
  const unused = UNUSED_COLUMNS[market.kind] || [];
  const raw = market.rawResult || {}, closeOnly = ['JACKPOT', 'SATTA_MATKA'].includes(market.kind);
  const done = { open: !!raw.openResult, close: !!raw.closeResult || closeOnly && !!raw.jodi };
  const accepting = side => !!(market.sessions || []).find(session => session.side === side.toUpperCase() && session.enabled)?.accepting;
  const live = ['open', 'close'].find(side => !unused.includes(side) && !done[side] && accepting(side));
  const runs = ['open', 'close'].filter(side => !unused.includes(side));
  const progress = runs.length ? runs.filter(side => done[side]).length / runs.length : (raw.jodi ? 1 : 0);
  const spoken = [['open', open], ['jodi', jodi], ['close', close]].filter(([column]) => !unused.includes(column)).map(([column, value]) => `${column} ${spokenColumn(value)}`).join(', ');
  const panna = (side, label, value, before) => <span className={['mk-col', `mk-${side}`, done[side] && 'is-done', live === side && 'is-live', unused.includes(side) && 'is-off'].filter(Boolean).join(' ')}>
    {unused.includes(side) ? <span className="mk-off" aria-hidden="true" /> : <Digits value={value} before={before} />}
    <small aria-hidden="true">{label}</small>
  </span>;
  return <div className="dep-board mk-board">
    <p className="m99-sr-only">{`Result: ${spoken}`}</p>
    <div className="mk-score">
      {panna('open', 'Open', open, openBefore)}
      {/* Starline's centre is one digit (its open digit), the others' a jodi. */}
      <span className="dep-gate mk-col mk-jodi"><Digits value={jodi} before={jodiBefore} /><small aria-hidden="true">{market.kind === 'STARLINE' ? 'Digit' : 'Jodi'}</small></span>
      {panna('close', 'Close', close, closeBefore)}
    </div>
    <div className="mk-track" style={{ '--mk-progress': progress }}>
      {[['open', 'Open', market.open], ['close', 'Close', market.close]].map(([side, label, time]) => <span key={side}
        className={['mk-stop', `mk-stop-${side}`, done[side] && 'is-done', live === side && 'is-live', unused.includes(side) && time === '—' && 'is-off'].filter(Boolean).join(' ')}>
        <i className="mk-dot" aria-hidden="true" />
        <span className="m99-sr-only">{label}{live === side && ' (live)'} </span>
        <BoardTime value={time} />
      </span>)}
      <span className="mk-rail" aria-hidden="true"><i /></span>
    </div>
  </div>;
}

/** The card's rules, over the card: what its face leaves out (type, listing, result state, timezone, entry cutoffs). */
function MarketRules({ id, market, hasPublishedResult, sessions, onClose }) {
  const close = useRef(null);
  useEffect(() => { close.current?.focus(); }, []);
  return <section id={id} className="m99-market-board-rules" aria-label={`${market.name} rules`} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>
    <header><div><strong>{market.name}</strong><span>Market rules</span></div><button ref={close} type="button" aria-label={`Close ${market.name} rules`} onClick={onClose}><Icon name="close" size={16} /></button></header>
    <dl>
      <div><dt>Market type</dt><dd>{market.category}</dd></div>
      {market.tag && <div><dt>Listing</dt><dd>{market.tag}</dd></div>}
      <div><dt>Result</dt><dd>{hasPublishedResult ? 'Session result' : 'Awaiting result'}</dd></div>
      <div><dt>Timezone</dt><dd>{market.timezoneLabel}</dd></div>
    </dl>
    <table>
      <caption>Session schedule ({market.timezoneLabel})</caption>
      <thead><tr><th scope="col"><span className="m99-sr-only">Session</span></th><th scope="col">Result time</th><th scope="col">Entry cutoff</th></tr></thead>
      <tbody>{sessions.map(session => <tr key={session.name}><th scope="row">{session.name}</th><td>{session.result}</td><td>{session.cutoff}</td></tr>)}</tbody>
    </table>
  </section>;
}

// Also the home page's Matka strip card (MatkaStrip, owner 2026-11-02: "UI bhi waise hi").
export function DirectoryMarketCard({ market, index = 0, favorite, onFavorite, onMarket, onChart }) {
  const hasPublishedResult = /\d/.test(market.result);
  const raw = market.rawResult || {}, closeOnly = ['JACKPOT', 'SATTA_MATKA'].includes(market.kind);
  const sessions = [{ name: 'Open', result: market.open, cutoff: market.openBidLast, done: !!raw.openResult }, { name: 'Close', result: market.close, cutoff: market.closeBidLast, done: !!raw.closeResult || closeOnly && !!raw.jodi }];
  const rulesId = useId(), rulesButton = useRef(null), [rulesOpen, setRulesOpen] = useState(false);
  const closeRules = () => { setRulesOpen(false); rulesButton.current?.focus(); };
  // A session taking entries now makes the action "Play"; otherwise the card offers to view the market.
  const playable = (market.sessions || []).some(session => session.enabled && session.accepting);
  // --i staggers the cards' entrance; past the first rows they all arrive together.
  return <article data-market-item className="m99-market-board-card mk-card" data-status={market.status} style={{ '--i': Math.min(index, 12) }}>
    <div className="mk-head">
      <p className="mk-status"><i aria-hidden="true" />{market.status}</p>
      <FavoriteButton market={market} favorite={favorite} onFavorite={onFavorite} className="mk-icon" />
      <button ref={rulesButton} type="button" className="mk-icon m99-market-board-rules-button" aria-label={`${market.name} rules`} aria-expanded={rulesOpen} aria-controls={rulesOpen ? rulesId : undefined} onClick={() => setRulesOpen(open => !open)}><Info size={17} aria-hidden="true" /></button>
    </div>
    <h3 className="m99-market-board-name"><button type="button" onClick={() => onMarket(market)}>{market.name}</button></h3>
    <ResultBoard market={market} />
    <div className="mk-foot">
      {onChart && <div className="mk-charts" role="group" aria-label={`${market.name} charts`}>
        {!closeOnly && <button type="button" aria-label={`${market.name} Panel Chart`} onClick={() => onChart(market, 'panel')}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 4.5v15h15" /><path d="M9 16v-3.5" /><path d="M13 16V9" /><path d="M17 16v-5.5" /></svg><span>Panel</span></button>}
        {market.kind !== 'STARLINE' && <button type="button" aria-label={`${market.name} Jodi Chart`} onClick={() => onChart(market, 'jodi')}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4.5" y="4.5" width="15" height="15" rx="2" /><path d="M4.5 12h15" /><path d="M12 4.5v15" /></svg><span>Jodi</span></button>}
      </div>}
      <button type="button" className={`mk-action${playable ? ' is-play' : ''}`} aria-label={`View ${market.name} market`} onClick={() => onMarket(market)}><span aria-hidden="true">{playable ? 'Play' : 'View'}</span><Icon name="chevron" size={15} /></button>
    </div>
    {rulesOpen && <MarketRules id={rulesId} market={market} hasPublishedResult={hasPublishedResult} sessions={sessions} onClose={closeRules} />}
  </article>;
}

export function MarketBoard({ items, favorites, onFavorite, onMarket, onChart, mode = 'grid' }) {
  const cards = <div className={`m99-market-grid m99-market-board-grid ${mode === 'table' ? 'm99-mobile-market-grid' : ''}`}>{items.map((market, index) => <DirectoryMarketCard market={market} index={index} key={market.id} favorite={favorites.includes(market.id)} onFavorite={onFavorite} onMarket={onMarket} onChart={onChart} />)}</div>;
  return <>{mode === 'table' && <div className="m99-table-wrap m99-market-table-wrap m99-market-board-table-wrap"><table className="m99-table m99-market-table m99-market-board-table">
    <caption className="m99-sr-only">Markets, current session results and schedules in each market's local timezone</caption>
    <thead><tr><th scope="col">Market</th><th scope="col">Session result</th><th scope="col">Open session</th><th scope="col">Close session</th><th scope="col">Status</th><th scope="col">Charts</th><th scope="col"><span className="m99-sr-only">Actions</span></th></tr></thead>
    <tbody>{items.map(market => <tr data-market-item key={market.id}>
      <th scope="row"><div className="m99-market-board-table-name"><button type="button" onClick={() => onMarket(market)}>{market.name}</button><small>{market.category}<span aria-hidden="true"> · </span>{market.timezoneLabel}</small></div></th>
      <td><strong className="m99-market-board-table-result">{market.result}</strong></td>
      <td><div className="m99-market-board-table-session"><strong>Result: {market.open}</strong><small>Entry cutoff: {market.openBidLast}</small></div></td>
      <td><div className="m99-market-board-table-session"><strong>Result: {market.close}</strong><small>Entry cutoff: {market.closeBidLast}</small></div></td>
      <td><StatusBadge status={market.status} /></td><td><MarketChartLinks market={market} onChart={onChart} className="m99-market-board-table-charts" /></td>
      <td><div className="m99-market-board-table-actions"><FavoriteButton market={market} favorite={favorites.includes(market.id)} onFavorite={onFavorite} /><IconButton icon="chevron" label={`View ${market.name} market`} onClick={() => onMarket(market)} /></div></td>
    </tr>)}</tbody></table></div>}{cards}</>;
}

