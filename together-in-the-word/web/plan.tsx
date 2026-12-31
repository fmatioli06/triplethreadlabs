// The whole 730 days: month calendar, list, catch-up.
import { useState } from 'preact/hooks';
import { api, books, clampDay, dateOf, DAYS, firstOpenDay, fmt, go, plan, setRead, stats, store, toast, todayNumber, useStore } from './lib';
import { Branch, Button, Icon, Link, Sheet } from './ui';

const monthOf = (day: number) => { const d = dateOf(day); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
export function PlanPage() {
  const s = useStore(), now = todayNumber(), today = clampDay(now), st = stats();
  const [month, setMonth] = useState(() => monthOf(today)), [catchUp, setCatchUp] = useState(false);
  const first = monthOf(1), last = monthOf(DAYS), y = Math.floor(month / 12), m = month % 12;
  const start = Math.round((Date.UTC(y, m, 1) - +dateOf(1)) / 864e5) + 1, length = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), blank = new Date(Date.UTC(y, m, 1)).getUTCDay();
  const list = Array.from({ length }, (_, i) => start + i), open = firstOpenDay();
  const starts: [number, string][] = []; plan.forEach((d, i) => [d[2], d[3]].forEach(refs => refs.forEach(r => { if (r[1] === 1 && (r[2] || 1) === 1) starts.push([i + 1, `${books[r[0]]}, day ${i + 1}`]); })));
  const state = (d: number) => { const v = s.progress[d] || 0; return v === 3 ? 'done' : v ? 'part' : d < now ? 'open' : 'next'; };
  const words = { done: 'finished', part: 'one reading done', open: 'still open', next: 'coming up' };
  return <div class="plan"><h1>Reading plan</h1>
    <Branch progress={s.progress} />
    <dl class="stats"><div><dt>of the plan</dt><dd>{st.percent}%</dd></div><div><dt>of {DAYS} days</dt><dd>{st.days}</dd></div><div><dt>of {(DAYS * 2).toLocaleString()} readings</dt><dd>{st.parts}</dd></div></dl>
    <div class="row row--wrap">
      {open > 0 && open < now && <Button act={() => go(`/day/${open}`)}>Pick up at day {open}</Button>}
      {month !== monthOf(today) && <Button kind="soft" act={() => setMonth(monthOf(today))}>Jump to today</Button>}
      {now > 1 && <Button kind="soft" act={() => setCatchUp(true)}>Mark past days as read</Button>}
    </div>
    <section class="cal card">
      <header><button type="button" class="iconbtn" aria-label="Previous month" disabled={month <= first} onClick={() => setMonth(month - 1)}><Icon n="left" /></button>
        <label class="calpick"><select aria-label="Month" value={month} onChange={e => setMonth(+e.currentTarget.value)}>{Array.from({ length: last - first + 1 }, (_, i) => first + i).map(k => <option value={k} key={k}>{fmt(new Date(Date.UTC(Math.floor(k / 12), k % 12, 1)), { month: 'long', year: 'numeric' })}</option>)}</select></label>
        <button type="button" class="iconbtn" aria-label="Next month" disabled={month >= last} onClick={() => setMonth(month + 1)}><Icon n="right" /></button></header>
      <div class="grid" aria-hidden="true">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <b key={i}>{d}</b>)}</div>
      <div class="grid">{Array.from({ length: blank }, (_, i) => <i key={'b' + i} />)}{list.map((d, i) => d < 1 || d > DAYS ? <i key={d} class="outside">{i + 1}</i>
        : <Link key={d} to={`/day/${d}`} class={`cell cell--${state(d)}${d === now ? ' cell--today' : ''}`} aria-label={`${fmt(dateOf(d), { month: 'long', day: 'numeric' })}, day ${d}, ${words[state(d)]}${d === now ? ', today' : ''}`}>{i + 1}{state(d) === 'done' && <Icon n="check" size={12} />}</Link>)}</div>
      <ul class="key"><li><i class="cell cell--done"><Icon n="check" size={10} /></i>Finished</li><li><i class="cell cell--part" />One done</li><li><i class="cell cell--open" />Open</li><li><i class="cell cell--next" />Ahead</li></ul>
    </section>
    <div class="field"><label for="jump">Go to the start of a book</label><select id="jump" value="" onChange={e => go(`/day/${e.currentTarget.value}`)}><option value="" disabled>Choose a book</option><optgroup label="Year 1">{starts.filter(x => x[0] <= 365).map(x => <option value={x[0]} key={x.join()}>{x[1]}</option>)}</optgroup><optgroup label="Year 2">{starts.filter(x => x[0] > 365).map(x => <option value={x[0]} key={x.join()}>{x[1]}</option>)}</optgroup></select></div>
    <h2>{fmt(new Date(Date.UTC(y, m, 1)), { month: 'long' })} readings</h2>
    <ul class="daylist">{list.filter(d => d >= 1 && d <= DAYS).map(d => { const v = s.progress[d] || 0; return <li key={d} class={d === now ? 'is-today' : ''}>
      <Link to={`/day/${d}`}><b>{fmt(dateOf(d), { weekday: 'short', day: 'numeric' })}</b><span>{plan[d - 1][0]}<br />{plan[d - 1][1]}</span></Link>
      <label class="tick tick--small"><input type="checkbox" checked={v === 3} aria-label={`Day ${d}, both readings`} onChange={e => setRead(d, { ot: e.currentTarget.checked, nt: e.currentTarget.checked })} /><span><Icon n={v === 1 || v === 2 ? 'half' : 'check'} size={16} /></span></label></li>; })}</ul>
    {catchUp && <CatchUp max={Math.min(now, DAYS)} close={() => setCatchUp(false)} />}
  </div>;
}
function CatchUp({ max, close }: { max: number; close: () => void }) {
  const [day, setDay] = useState(Math.max(1, max - 1)), ok = day >= 1 && day <= max;
  return <Sheet title="Mark past days as read" close={close}>
    <p>Already read ahead or on paper? This checks off every reading from day 1 through the day you choose. Nothing you have already checked will change.</p>
    <div class="field"><label for="through">Through day</label><input id="through" type="number" inputMode="numeric" min={1} max={max} value={day} onInput={e => setDay(+e.currentTarget.value)} /><small>{ok ? `${fmt(dateOf(day), { month: 'long', day: 'numeric', year: 'numeric' })}: ${plan[day - 1][0]} and ${plan[day - 1][1]}` : `Choose a day from 1 to ${max}.`}</small></div>
    <Button disabled={!ok} act={async () => { store.progress = (await api('POST', '/progress/through', { day })).progress; toast(`Days 1 to ${day} are marked as read`); close(); }}>Mark days 1 to {ok ? day : '...'} as read</Button>
  </Sheet>;
}
