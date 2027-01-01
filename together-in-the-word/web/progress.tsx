// A member's own progress. Private unless they choose to share it.
import { useState } from 'react';
import { api, books, clampDay, dateOf, DAYS, EPISODES, fmt, go, missed, notify, progress, reading, resumeDay, savePrefs, store, take, toast, todayNumber, useStore } from './lib';
import { Bar, Button, Field, Link, Sheet, Switch } from './ui';

// The branch: 24 leaves, one per month of the plan. Each fills as that month is read.
const LEAVES = Array.from({ length: 24 }, (_, i) => { const t = (i + 1) / 25, x = 14 + t * 312, y = 58 - Math.sin(t * Math.PI * .9) * 22 - t * 8, up = i % 2 === 0; return { x, y, a: up ? -58 + t * 16 : 62 - t * 22, s: 1.06 - Math.abs(t - .45) * .55 }; });
function Branch() {
  const full = Array(24).fill(0), size = Array(24).fill(0);
  for (let d = 1; d <= DAYS; d++) { const m = Math.min(23, Math.floor((d - 1) / (DAYS / 24))); size[m]++; if (store.read.has(d)) full[m]++; }
  return <svg className="branch" viewBox="0 0 340 84" aria-hidden="true"><path className="branch__stem" d={'M4 62' + LEAVES.map(l => ` L${l.x.toFixed(1)} ${l.y.toFixed(1)}`).join('') + ' L332 44'} />
    {LEAVES.map((l, i) => { const f = full[i] / size[i], c = i % 5 === 4 ? ' is-rose' : ''; return <g key={i} transform={`translate(${l.x.toFixed(1)} ${l.y.toFixed(1)}) rotate(${l.a.toFixed(0)}) scale(${l.s.toFixed(2)})`}><path className="branch__leaf" d="M0 0C6-8 18-9 27 0 18 9 6 8 0 0z" /><path className={'branch__fill' + c} style={{ opacity: f ? .3 + f * .7 : 0 }} d="M0 0C6-8 18-9 27 0 18 9 6 8 0 0z" /></g>; })}</svg>;
}
export function ProgressPage() {
  const s = useStore(), p = progress(), open = missed(), next = resumeDay(), [catchUp, setCatchUp] = useState(false), me = s.me!;
  const group = (title: string, codes: string[]) => <section><h2>{title}</h2><ul className="books">{codes.map(b => { const x = p.books[b], v = x.done / x.total * 100, to = x.days.find(d => !s.read.has(d)) || x.days[0]; return <li key={b}><Link to={`/day/${to}`} className={v === 100 ? 'is-done' : ''}><span>{b === 'PSA' ? 'Psalms' : books[b]}</span><Bar value={v} label={`${books[b]}, ${Math.round(v)}% read`} /></Link></li>; })}</ul></section>;
  return <div className="progress"><h1>Progress</h1><Branch />
    <p className="big"><b>{p.all}%</b> of the Bible</p>
    <dl className="stats"><div><dt>of {DAYS} days</dt><dd>{s.read.size}</dd></div><div><dt>of {EPISODES} recaps</dt><dd>{s.recaps.size}</dd></div></dl>
    {s.read.size < DAYS && <Button act={() => go(`/day/${next}`)}>{s.read.size ? 'Resume where I left off' : 'Start reading'}</Button>}
    <p className="aside center">Day {next}, {reading(next)[0]}</p>
    <div className="card pad two"><div><span>Old Testament</span><b>{p.ot}%</b><Bar value={+p.ot} label="Old Testament" /></div><div><span>New Testament</span><b>{p.nt}%</b><Bar value={+p.nt} label="New Testament" /></div></div>
    {open.length > 0 && <div className="note"><p>{open.length === 1 ? 'One earlier day is' : `${open.length} earlier days are`} still open. Nothing expires, so go at your own pace.</p><div className="row row--wrap"><Link to={`/day/${open[0]}`} className="btn btn--soft">Open day {open[0]}</Link><Button kind="text" act={() => setCatchUp(true)}>Mark several as read</Button></div></div>}
    <div className="card pad"><Switch on={me.share} label="Share my progress with the group" hint={me.share ? 'Friends see your day count, milestones, and when you finish a day.' : 'Right now only you can see your progress. Not even the admin can.'} set={async v => { await savePrefs({ share: v }); toast(v ? 'Your progress is shared with the group' : 'Your progress is private'); }} /></div>
    {group('Old Testament', p.codes.slice(0, p.split))}{group('New Testament', p.codes.slice(p.split))}
    {catchUp && <CatchUp max={clampDay(todayNumber())} close={() => setCatchUp(false)} />}
  </div>;
}
function CatchUp({ max, close }: { max: number; close: () => void }) {
  const [day, setDay] = useState(Math.max(1, max - 1)), [recaps, setRecaps] = useState(false), ok = day >= 1 && day <= max;
  return <Sheet title="Mark several days as read" close={close}><p>Read on paper or joined late? This checks off every day from 1 through the one you choose. It never unchecks anything.</p>
    <Field id="through" label="Through day" type="number" inputMode="numeric" min={1} max={max} value={day || ''} onChange={e => setDay(+e.currentTarget.value)} hint={ok ? `${fmt(dateOf(day), { month: 'long', day: 'numeric', year: 'numeric' })}, ${reading(day)[0]}` : `Choose a day from 1 to ${max}.`} />
    <Switch on={recaps} set={setRecaps} label="Mark the recaps too" />
    <Button disabled={!ok} act={async () => { take(await api('POST', '/progress/through', { day, recaps })); notify(); toast(`Days 1 to ${day} are marked as read`); close(); }}>Mark days 1 to {ok ? day : '...'} as read</Button></Sheet>;
}
