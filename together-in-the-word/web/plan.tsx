// All 730 days: calendar, list, by book, and days still open.
import { useState } from 'react';
import { books, clampDay, dateOf, dayNumber, DAYS, episodeOf, fmt, go, isoOf, isRecapDay, missed, progress, reading, setRead, store, todayNumber, useStore } from './lib';
import { Icon, Link, Tick } from './ui';

const monthOf = (day: number) => { const d = dateOf(day); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
const monthName = (k: number, o: Intl.DateTimeFormatOptions = { month: 'long', year: 'numeric' }) => fmt(new Date(Date.UTC(Math.floor(k / 12), k % 12, 1)), o);
const VIEWS = [['month', 'Calendar'], ['list', 'List'], ['book', 'By book'], ['open', 'Still open']];
export function PlanPage() {
  useStore();
  const today = clampDay(todayNumber()), [view, setView] = useState('month'), [month, setMonth] = useState(() => monthOf(today)), [book, setBook] = useState('GEN');
  const views = store.me ? VIEWS : VIEWS.slice(0, 3), first = monthOf(1), last = monthOf(DAYS), inMonth = Array.from({ length: DAYS }, (_, i) => i + 1).filter(d => monthOf(d) === month), open = missed();
  return <div className="plan"><h1>Reading Plan</h1><p className="lead">The whole Bible in the order it happened, with The Bible Recap every other day.</p>
    <div className="seg" role="tablist">{views.map(([k, l]) => <button type="button" role="tab" key={k} aria-selected={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
    {(view === 'month' || view === 'list') && <>
      <header className="monthbar"><button type="button" className="iconbtn" aria-label="Previous month" disabled={month <= first} onClick={() => setMonth(month - 1)}><Icon n="left" /></button>
        <select aria-label="Month" value={month} onChange={e => setMonth(+e.currentTarget.value)}>{Array.from({ length: last - first + 1 }, (_, i) => first + i).map(k => <option value={k} key={k}>{monthName(k)}</option>)}</select>
        <button type="button" className="iconbtn" aria-label="Next month" disabled={month >= last} onClick={() => setMonth(month + 1)}><Icon n="right" /></button></header>
      {view === 'month' && <Month month={month} />}
      <div className="jump"><div className="field"><label htmlFor="date">Jump to a date</label><input id="date" type="date" min={isoOf(1)} max={isoOf(DAYS)} onChange={e => { const d = e.currentTarget.value ? dayNumber(e.currentTarget.value) : 0; if (d >= 1 && d <= DAYS) go(`/day/${d}`); }} /></div>{month !== monthOf(today) && <button type="button" className="btn btn--soft" onClick={() => setMonth(monthOf(today))}>Back to this month</button>}</div>
      <h2>{monthName(month, { month: 'long' })} readings</h2><List days={inMonth} /></>}
    {view === 'book' && <><div className="field"><label htmlFor="book">Book</label><select id="book" value={book} onChange={e => setBook(e.currentTarget.value)}>{Object.entries(books).map(([c, n]) => <option value={c} key={c}>{c === 'PSA' ? 'Psalms' : n}</option>)}</select></div><List days={progress().books[book].days} dates /></>}
    {view === 'open' && (open.length ? <><p className="aside">{open.length === 1 ? 'One earlier day is' : `${open.length} earlier days are`} waiting for you. Take them at your own pace.</p><List days={open} dates /></> : <p className="aside">You are all caught up.</p>)}
  </div>;
}
function Month({ month }: { month: number }) {
  const s = useStore(), now = todayNumber(), y = Math.floor(month / 12), m = month % 12, start = Math.round((Date.UTC(y, m, 1) - +dateOf(1)) / 864e5) + 1;
  const length = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), blank = new Date(Date.UTC(y, m, 1)).getUTCDay();
  return <section className="cal card">
    <div className="grid" aria-hidden="true">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <b key={i}>{d}</b>)}</div>
    <div className="grid">{Array.from({ length: blank }, (_, i) => <i key={'b' + i} />)}{Array.from({ length }, (_, i) => { const d = start + i; if (d < 1 || d > DAYS) return <i key={d} className="outside">{i + 1}</i>;
      const done = s.read.has(d), recap = isRecapDay(d), seen = recap && s.recaps.has(episodeOf(d)), state = done ? 'done' : d < now ? 'open' : 'next';
      return <Link key={d} to={`/day/${d}`} className={`cell cell--${state}${d === now ? ' cell--today' : ''}`} aria-label={`${fmt(dateOf(d), { month: 'long', day: 'numeric' })}, day ${d}, ${reading(d)[0]}, ${done ? 'read' : d < now ? 'still open' : 'not read yet'}${recap ? seen ? ', recap finished' : ', recap day' : ''}${d === now ? ', today' : ''}`}>{i + 1}{recap && <em className={seen ? 'is-on' : ''} />}</Link>; })}</div>
    <ul className="key"><li><i className="cell cell--done" />Read</li><li><i className="cell cell--open" />Still open</li><li><em />Recap day</li><li><em className="is-on" />Recap finished</li></ul>
  </section>;
}
const List = ({ days, dates }: { days: number[]; dates?: boolean }) => { const s = useStore(), now = todayNumber(); return <ul className="daylist">{days.map(d => <li key={d} className={d === now ? 'is-today' : ''}>
  <Link to={`/day/${d}`}><b>{fmt(dateOf(d), dates ? { month: 'short', day: 'numeric' } : { weekday: 'short', day: 'numeric' })}{dates && <small>{dateOf(d).getUTCFullYear()}</small>}</b><span>{reading(d)[0]}<small>Day {d}{isRecapDay(d) && `, with recap ${episodeOf(d)}`}</small></span></Link>
  {s.me && <Tick small on={s.read.has(d)} set={v => setRead(d, v)} label={`Day ${d} read`} />}</li>)}</ul>; };
