// Everything the group's admin can do.
import { useEffect, useState } from 'react';
import { api, books, dateOf, DAYS, dayNumber, episode, EPISODES, fmt, localToday, minutesFor, original, parsePassage, reading, refName, refresh, store, toast, useStore, verses, type Person, type Ref } from './lib';
import { Avatar, Button, copyText, Field, Icon, Link, Out, Sheet } from './ui';

interface Member extends Person { role: string; removed: boolean; email: string; joinedAt: number }
interface Data { members: Member[]; invites: { id: string; email: string | null; left: number; expiresAt: number }[]; autoVideos: { until: number; count: number } }
const v = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value.trim() || '';

export function AdminPage() {
  useStore();
  const [data, setData] = useState<Data | null>(null), [sheet, setSheet] = useState<'invite' | 'news' | Member | null>(null), [error, setError] = useState('');
  const load = async () => { try { setData(await api('GET', '/admin')); setError(''); } catch (e) { setError((e as Error).message); } };
  useEffect(() => { load(); }, []);
  const close = () => { setSheet(null); load(); }, here = data?.members.filter(m => !m.removed) || [], gone = data?.members.filter(m => m.removed) || [];
  return <div className="admin"><Link to="/profile" className="pill">Back to profile</Link><h1>Manage the group</h1>
    <div className="row row--wrap"><Button act={() => setSheet('invite')}>Invite a friend</Button><Button kind="soft" act={() => setSheet('news')}>Post an announcement</Button></div>
    {error && <p className="note">{error} <button type="button" className="linkish" onClick={load}>Try again</button></p>}
    {data && <><section><h2>Open invitations</h2>{data.invites.length ? <ul className="invites card">{data.invites.map(i => <li key={i.id}><span><b>{i.email || (i.left === 1 ? 'One friend' : `${i.left} friends`)}</b><br />Works until {new Date(i.expiresAt).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}</span><Button kind="text" act={async () => { await api('DELETE', `/admin/invites/${i.id}`); toast('Invitation cancelled'); await load(); }}>Cancel</Button></li>)}</ul> : <p className="aside">No invitations are waiting to be used.</p>}</section>
      <section><h2>Members</h2><ul className="members card">{here.map(m => <li key={m.id}><Avatar p={m} size={42} /><div><strong>{m.name}{m.id === store.me!.id ? ' (you)' : ''}</strong><span>{m.email}</span>{m.role === 'admin' && <span>Admin</span>}</div><button type="button" className="act" aria-label={`Manage ${m.name}`} onClick={() => setSheet(m)}>Manage</button></li>)}</ul>
        {gone.length > 0 && <><h3>Removed</h3><ul className="members card">{gone.map(m => <li key={m.id}><Avatar p={m} size={40} /><div><strong>{m.name}</strong><span>{m.email}</span></div><Button kind="text" act={async () => { await api('POST', `/admin/members/${m.id}`, { action: 'restore' }); toast(`${m.name} can sign in again`); await load(); }}>Let back in</Button></li>)}</ul></>}</section></>}
    <Settings /><Recaps auto={data?.autoVideos} /><Readings />
    <section><h2>Moderating comments</h2><p className="aside">You can delete any comment from the day it was posted on. Nobody, including you, can edit someone else’s words.</p></section>
    {sheet === 'invite' ? <InviteSheet close={close} /> : sheet === 'news' ? <NewsSheet close={close} /> : sheet && <MemberSheet m={sheet} close={close} />}
  </div>;
}
function Settings() {
  const [start, setStart] = useState(store.group.startDate), [name, setName] = useState(store.group.name), moved = start && start !== store.group.startDate;
  const n = moved ? dayNumber(localToday()) + dayNumber(store.group.startDate) - dayNumber(start) : 0;
  return <section><h2>Group settings</h2><div className="card pad"><Field id="gname" label="Group name" value={name} maxLength={60} onChange={e => setName(e.currentTarget.value)} />
    <Field id="gstart" label="First day of reading" type="date" value={start} onChange={e => setStart(e.currentTarget.value)} hint={moved ? `Today becomes ${n < 1 ? 'a day before we start' : n > DAYS ? 'after the last day' : `day ${n}, ${reading(n)[0]}`}. Comments and progress stay with their readings.` : 'Moving this shifts every date. Comments and progress stay with their readings.'} />
    <Button disabled={!start || (!moved && name.trim() === store.group.name)} act={async () => { await api('PATCH', '/admin/group', { name, startDate: start }); await refresh(); toast('Group settings saved'); }}>Save settings</Button></div></section>;
}
function Recaps({ auto }: { auto?: Data['autoVideos'] }) {
  const [n, setN] = useState(() => Math.min(EPISODES, Math.max(1, Math.ceil(dayNumber(localToday()) / 2)))), [video, setVideo] = useState<string | null>(null), [pod, setPod] = useState<string | null>(null), ok = n >= 1 && n <= EPISODES, e = ok ? episode(n) : null;
  const now = e?.video ? `https://www.youtube.com/watch?v=${e.video}` : '';
  return <section><h2>Recap links</h2><div className="card pad"><p>New 2027 videos and podcast episodes add themselves as The Bible Recap releases them. Use this if one is missing or wrong.{auto && auto.until > Date.now() ? ' Automatic updates are working.' : auto ? ' Automatic updates are starting up.' : ''}</p>
    <Field id="ep" label="Episode" type="number" inputMode="numeric" min={1} max={EPISODES} value={n || ''} onChange={x => { setN(+x.currentTarget.value); setVideo(null); setPod(null); }} hint={e ? `${e.passage}, shown on day ${n * 2}` : `Choose 1 to ${EPISODES}.`} />
    {e && <><Field id="evideo" label="YouTube link" type="url" value={video ?? now} placeholder="https://www.youtube.com/watch?v=..." onChange={x => setVideo(x.currentTarget.value)} hint={e.video ? <>{e.title || 'Saved'}. {e.source === 'auto' ? 'Added automatically.' : e.source === 'earlier' ? 'An earlier season, until the 2027 one is added.' : 'Added by an admin.'} <Out href={now}>Check it</Out></> : 'None yet.'} />
      <Field id="epod" label="Podcast link" type="url" value={pod ?? e.podcast ?? ''} onChange={x => setPod(x.currentTarget.value)} />
      <Button disabled={video === null && pod === null} act={async () => { const r = await api('PUT', `/admin/episodes/${n}`, { ...(video !== null && { video }), ...(pod !== null && { podcast: pod }) }); await refresh(); setVideo(null); setPod(null); toast(r.title ? `Saved: ${r.title}` : 'Recap links saved'); }}>Save links</Button></>}</div></section>;
}
// What a correction would leave out or repeat, so a typo cannot quietly drop a chapter.
function check(day: number, refs: Ref[]) {
  const seen: Record<string, number> = {}; for (let d = 1; d <= DAYS; d++) for (const [b, c, f = 1, t = verses[b][c - 1]] of d === day ? refs : reading(d)[1]) for (let x = f; x <= t; x++) { const k = `${b} ${c}:${x}`; seen[k] = (seen[k] || 0) + 1; }
  const miss = new Set<string>(), twice = new Set<string>(); for (const b of Object.keys(books)) verses[b].forEach((m, i) => { for (let x = 1; x <= m; x++) { const k = seen[`${b} ${i + 1}:${x}`]; if (k !== 1) (k ? twice : miss).add(refName([b, i + 1])); } });
  return { miss: [...miss], twice: [...twice] };
}
function Readings() {
  const [day, setDay] = useState(1), [text, setText] = useState<string | null>(null), ok = day >= 1 && day <= DAYS, cur = ok ? reading(day) : null, fixed = ok && !!store.fixes[day];
  let refs: Ref[] | null = null, problem = ''; if (text !== null) try { refs = parsePassage(text); } catch (e) { problem = (e as Error).message; }
  const c = refs && check(day, refs), save = async (body: object, done: string) => { await api('PUT', `/admin/days/${day}`, body); await refresh(); setText(null); toast(done); };
  return <section><h2>Correct a reading</h2><div className="card pad"><p>The plan was checked against The Bible Recap’s own schedule, so you should rarely need this.</p>
    <Field id="fday" label="Day" type="number" inputMode="numeric" min={1} max={DAYS} value={day || ''} onChange={e => { setDay(+e.currentTarget.value); setText(null); }} hint={ok ? fmt(dateOf(day), { month: 'long', day: 'numeric', year: 'numeric' }) : `Choose 1 to ${DAYS}.`} />
    {cur && <><Field id="fref" label="Passage" value={text ?? cur[0]} onChange={e => setText(e.currentTarget.value)} hint={problem || (fixed ? `Corrected. The original is ${original(day)[0]}.` : 'Like Genesis 4-5, Psalm 119:1-88')} />
      {c && (c.miss.length > 0 || c.twice.length > 0) && <p className="note note--rose">{c.miss.length > 0 && `With this change, nobody would read all of ${c.miss.slice(0, 4).join(', ')}. `}{c.twice.length > 0 && `We would read some of ${c.twice.slice(0, 4).join(', ')} twice. `}Correct the other day too.</p>}
      <div className="row row--wrap"><Button disabled={!refs} act={() => save({ refs, label: text!.trim().replace(/\s*-\s*/g, '–'), minutes: minutesFor(refs!) }, `Day ${day} is corrected`)}>Save reading</Button>{fixed && <Button kind="text" act={() => save({ reset: true }, 'The original reading is back')}>Put the original back</Button>}</div></>}</div></section>;
}
function LinkBox({ url, text }: { url: string; text: string }) {
  return <div className="linkbox"><input readOnly value={url} aria-label="Link" onFocus={e => e.currentTarget.select()} /><div className="row">
    <Button act={async () => { (await copyText(url)) ? toast('Link copied') : toast('Press and hold the link to copy it', true); }}>Copy link</Button>
    {'share' in navigator && <Button kind="soft" act={async () => { try { await navigator.share({ text, url }); } catch {} }}>Share</Button>}</div></div>;
}
export function InviteSheet({ close }: { close: () => void }) {
  const [url, setUrl] = useState(''), [who, setWho] = useState('many');
  return <Sheet title="Invite a friend" close={close}>{url ? <><p>Send this by text or WhatsApp. For safety it is shown only once, so copy it now.</p><LinkBox url={url} text={`Join ${store.group.name} on Together in the Word`} /></> : <>
    <fieldset className="choices"><legend>Who is it for?</legend>
      {[['many', 'Several friends', 'One link for up to 15 people, good for a group chat'], ['one', 'One friend', 'Works once'], ['email', 'One email address', 'Only that address can use it']].map(([k, l, h]) => <label key={k}><input type="radio" name="who" checked={who === k} onChange={() => setWho(k)} /><span><b>{l}</b><small>{h}</small></span></label>)}</fieldset>
    {who === 'email' && <Field id="iemail" label="Friend’s email" type="email" inputMode="email" />}
    <div className="field"><label htmlFor="idays">Works for</label><select id="idays" defaultValue="14"><option value="3">3 days</option><option value="14">2 weeks</option><option value="60">60 days</option></select></div>
    <Button act={async () => { if (who === 'email' && !v('iemail')) throw new Error('Add your friend’s email address.'); const r = await api('POST', '/admin/invites', { uses: who === 'many' ? 15 : 1, days: +v('idays'), email: who === 'email' ? v('iemail') : undefined }); setUrl(`${location.origin}/join#${r.token}`); }}>Create invitation link</Button></>}</Sheet>;
}
export function NewsSheet({ close }: { close: () => void }) {
  const [text, setText] = useState('');
  return <Sheet title="Post an announcement" close={close}><div className="field"><label htmlFor="news">Your announcement</label><textarea id="news" rows={4} maxLength={1000} value={text} onChange={e => setText(e.currentTarget.value)} /><small>Shows in Community and on Today for three days. Members with notifications on will get one.</small></div>
    <Button disabled={!text.trim()} act={async () => { await api('POST', '/admin/news', { body: text }); await refresh(); toast('Announcement posted'); close(); }}>Post it</Button></Sheet>;
}
function MemberSheet({ m, close }: { m: Member; close: () => void }) {
  const [url, setUrl] = useState(''), [sure, setSure] = useState(false), self = m.id === store.me!.id;
  const act = (action: string, done: string) => async () => { await api('POST', `/admin/members/${m.id}`, { action }); if (self) await refresh(); toast(done); close(); };
  return <Sheet title={m.name} close={close}><p>{m.email}</p>
    {url ? <><p>Send this to {m.name}. It lets them choose a new password, once, within 48 hours.</p><LinkBox url={url} text="Your new password link for Together in the Word" /></> : <div className="stack">
      <Button kind="soft" act={async () => { setUrl(`${location.origin}/reset#${(await api('POST', `/admin/members/${m.id}`, { action: 'reset' })).token}`); }}>Create a password reset link</Button>
      {m.role === 'admin' ? <Button kind="soft" act={act('demote', `${m.name} is now a member`)}>{self ? 'Step down as admin' : 'Remove admin controls'}</Button> : <Button kind="soft" act={act('promote', `${m.name} is now an admin`)}>Make an admin</Button>}
      {!self && (sure ? <div className="note"><p>{m.name} will be signed out right away. Their comments and progress are kept in case you let them back in.</p><Button kind="danger" act={act('remove', `${m.name} was removed`)}>Remove {m.name}</Button></div> : <Button kind="text" act={() => setSure(true)}>Remove from the group</Button>)}</div>}</Sheet>;
}
