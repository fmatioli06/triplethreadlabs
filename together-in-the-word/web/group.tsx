// Group page: members, recent discussion, and admin controls.
import { useEffect, useState } from 'preact/hooks';
import { ago, api, clampDay, DAYS, fmt, longDate, percent, refresh, store, toast, todayNumber, type DayData, type Person } from './lib';
import { Avatar, Button, copyText, Field, Link, Sheet } from './ui';

interface Member extends Person { role: string; removed: boolean; email?: string; parts: number; days: number }
interface Invite { id: string; email: string | null; left: number; expiresAt: number }
interface GroupData { members: Member[]; recent: (Person & { id: string; day: number; userId: string; body: string; reply: boolean; at: number })[]; invites?: Invite[] }

export function GroupPage() {
  const [data, setData] = useState<GroupData | null>(null), [who, setWho] = useState<DayData['who']>([]), [sheet, setSheet] = useState<any>(null), [error, setError] = useState('');
  const today = clampDay(todayNumber()), boss = store.me!.role === 'admin';
  const load = async () => { try { const [g, d] = await Promise.all([api<GroupData>('GET', '/group'), api<DayData>('GET', `/day/${today}`)]); setData(g); setWho(d.who); setError(''); } catch (e) { setError((e as Error).message); } };
  useEffect(() => { load(); const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 20000); return () => clearInterval(t); }, []);
  if (!data) return <div class="center"><h1>{store.group.name}</h1>{error ? <p>{error} <button type="button" class="linkish" onClick={load}>Try again</button></p> : <span class="spinner" />}</div>;
  const active = data.members.filter(m => !m.removed), gone = data.members.filter(m => m.removed), read = new Set(who.filter(w => w.ot && w.nt).map(w => w.id));
  return <div class="group"><h1>{store.group.name}</h1><p class="lead">{fmtStart()}</p>
    <section><div class="head"><h2>Who’s here</h2>{boss && <Button kind="soft" act={() => setSheet('invite')}>Invite a friend</Button>}</div>
      <ul class="members card">{active.map(m => <li key={m.id}><Avatar p={m} size={46} done={read.has(m.id)} />
        <div><strong>{m.name}{m.id === store.me!.id ? ' (you)' : ''}</strong><span>{m.days} {m.days === 1 ? 'day' : 'days'} finished, {percent(m.parts)}% of the plan</span><span>{read.has(m.id) ? 'Finished today’s reading' : 'Today’s reading is open'}</span></div>
        {boss && <button type="button" class="act" aria-label={`Manage ${m.name}`} onClick={() => setSheet(m)}>Manage</button>}</li>)}</ul></section>
    <section><h2>Recent discussion</h2>
      {data.recent.length ? <ul class="recent card">{data.recent.map(c => <li key={c.id}><Link to={`/day/${c.day}`}><Avatar p={{ ...c, id: c.userId }} size={36} /><span><b>{c.userId === store.me!.id ? 'You' : c.name}</b> {c.reply ? 'replied on' : 'on'} day {c.day}, {ago(c.at)}<q>{c.body}</q></span></Link></li>)}</ul>
        : <p class="aside">Comments from every reading day show up here.</p>}
      <p><Link to={`/day/${today}`} class="pill">Go to today’s discussion</Link></p></section>
    {boss && <Admin data={data} gone={gone} reload={load} manage={setSheet} />}
    {sheet === 'invite' && <InviteSheet close={() => { setSheet(null); load(); }} />}
    {sheet && sheet !== 'invite' && <MemberSheet m={sheet} close={() => { setSheet(null); load(); }} />}
  </div>;
}
const fmtStart = () => (todayNumber() < 1 ? 'We begin on ' : 'Reading together since ') + fmt(new Date(store.group.startDate + 'T00:00:00Z'), { month: 'long', day: 'numeric', year: 'numeric' });

function Admin({ data, gone, reload, manage }: { data: GroupData; gone: Member[]; reload: () => Promise<void>; manage: (m: Member) => void }) {
  const [start, setStart] = useState(store.group.startDate), [name, setName] = useState(store.group.name);
  const changed = start !== store.group.startDate || name.trim() !== store.group.name;
  const n = Math.round((Date.now() - new Date().getTimezoneOffset() * 6e4 - Date.parse(start)) / 864e5 - .5) + 1;
  return <section class="admin"><h2>Group settings</h2><div class="card pad">
    <Field id="gname" label="Group name" value={name} maxLength={60} onInput={e => setName(e.currentTarget.value)} />
    <Field id="gstart" label="First day of reading" type="date" value={start} onInput={e => setStart(e.currentTarget.value)} hint={start !== store.group.startDate && start ? `Today becomes ${n < 1 ? 'a day before the plan starts' : 'day ' + Math.min(n, DAYS)}. Comments, notes and progress stay with their readings.` : 'Moving this shifts every date. Comments, notes and progress stay with their readings.'} />
    <Button disabled={!changed || !start} act={async () => { await api('PATCH', '/admin/group', { name, startDate: start }); await refresh(); toast('Group settings saved'); }}>Save settings</Button></div>
    <h2>Open invitations</h2>
    {data.invites?.length ? <ul class="invites card">{data.invites.map(i => <li key={i.id}><span><b>{i.email || (i.left === 1 ? 'One friend' : `${i.left} friends`)}</b><br />Works until {new Date(i.expiresAt).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}</span><Button kind="text" act={async () => { await api('DELETE', `/admin/invites/${i.id}`); toast('Invitation cancelled'); await reload(); }}>Cancel</Button></li>)}</ul> : <p class="aside">No invitations are waiting to be used.</p>}
    {gone.length > 0 && <><h2>Removed members</h2><ul class="members card">{gone.map(m => <li key={m.id}><Avatar p={m} size={40} /><div><strong>{m.name}</strong><span>{m.email}</span></div><Button kind="text" act={async () => { await api('POST', `/admin/members/${m.id}`, { action: 'restore' }); toast(`${m.name} can sign in again`); await reload(); }}>Let back in</Button></li>)}</ul></>}
  </section>;
}
function LinkBox({ url, text }: { url: string; text: string }) {
  return <div class="linkbox"><input readOnly value={url} aria-label="Link" onFocus={e => e.currentTarget.select()} /><div class="row">
    <Button act={async () => { (await copyText(url)) ? toast('Link copied') : toast('Press and hold the link to copy it', true); }}>Copy link</Button>
    {'share' in navigator && <Button kind="soft" act={async () => { try { await navigator.share({ text, url }); } catch {} }}>Share</Button>}</div></div>;
}
function InviteSheet({ close }: { close: () => void }) {
  const [url, setUrl] = useState(''), [who, setWho] = useState('one');
  return <Sheet title="Invite a friend" close={close}>{url ? <><p>Send this link privately. For safety it is shown only once, so copy it now.</p><LinkBox url={url} text={`Join ${store.group.name} on Together in the Word`} /></> : <>
    <fieldset class="choices"><legend>Who is it for?</legend>
      {[['one', 'One friend', 'Works once'], ['email', 'One email address', 'Only that address can use it'], ['many', 'Several friends', 'One link for up to 15 people, good for a group chat']].map(([k, l, h]) => <label key={k}><input type="radio" name="who" checked={who === k} onChange={() => setWho(k)} /><span><b>{l}</b><small>{h}</small></span></label>)}</fieldset>
    {who === 'email' && <Field id="iemail" label="Friend’s email" type="email" inputMode="email" />}
    <div class="field"><label for="idays">Works for</label><select id="idays"><option value="3">3 days</option><option value="14" selected>2 weeks</option><option value="60">60 days</option></select></div>
    <Button act={async () => { const v = (id: string) => (document.getElementById(id) as HTMLInputElement)?.value; if (who === 'email' && !v('iemail')) throw new Error('Add your friend’s email address.'); const r = await api('POST', '/admin/invites', { uses: who === 'many' ? 15 : 1, days: +v('idays'), email: who === 'email' ? v('iemail') : undefined }); setUrl(`${location.origin}/join#${r.token}`); }}>Create invitation link</Button></>}</Sheet>;
}
function MemberSheet({ m, close }: { m: Member; close: () => void }) {
  const [url, setUrl] = useState(''), [sure, setSure] = useState(false), self = m.id === store.me!.id;
  const act = (action: string, done: string) => async () => { await api('POST', `/admin/members/${m.id}`, { action }); if (self) await refresh(); toast(done); close(); };
  return <Sheet title={m.name} close={close}><p>{m.email}</p>
    {url ? <><p>Send this to {m.name}. It lets them choose a new password, once, within 48 hours.</p><LinkBox url={url} text="Your new password link for Together in the Word" /></> : <div class="stack">
      <Button kind="soft" act={async () => { setUrl(`${location.origin}/reset#${(await api('POST', `/admin/members/${m.id}`, { action: 'reset' })).token}`); }}>Create a password reset link</Button>
      {m.role === 'admin' ? <Button kind="soft" act={act('demote', `${m.name} is now a member`)}>{self ? 'Step down as admin' : 'Remove admin controls'}</Button> : <Button kind="soft" act={act('promote', `${m.name} is now an admin`)}>Make an admin</Button>}
      {!self && (sure ? <div class="note"><p>{m.name} will be signed out right away. Their comments and progress are kept in case you let them back in.</p><Button kind="danger" act={act('remove', `${m.name} was removed`)}>Remove {m.name}</Button></div> : <Button kind="text" act={() => setSure(true)}>Remove from the group</Button>)}</div>}
    <p class="aside">Admins cannot see anyone’s private reflections.</p></Sheet>;
}
