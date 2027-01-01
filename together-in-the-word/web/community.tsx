// Community: announcements, recent discussion across every day, milestones, members.
import { useEffect, useState } from 'react';
import { ago, api, books, DAYS, episode, EPISODES, episodeOf, failed, percent, progress, reading, store, toast, todayNumber, useStore, type Kind, type Person } from './lib';
import { Art, Avatar, Button, Icon, Link } from './ui';
import { InviteSheet, NewsSheet } from './admin';
import { KINDS } from './day';

interface Feed extends Person { day: number; userId: string; kind: Kind; body: string; replyTo: string | null; at: number; hearts: number; mine: boolean; replies: number }
interface Data { members: (Person & { role: string; joinedAt: number; days?: number; recaps?: number; shared?: boolean })[]; comments: Feed[]; news: { id: string; body: string; name: string | null; at: number }[]; milestones: (Person & { key: string; at: number })[] }
const told = (key: string) => { const [k, v] = key.split(':'); return k === 'book' ? `finished ${v === 'PSA' ? 'Psalms' : books[v]}` : v === String(DAYS) ? 'read the whole Bible' : `has read ${v} days`; };

export function CommunityPage() {
  useStore();
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState(''), [sheet, setSheet] = useState(''), [only, setOnly] = useState<Kind | ''>(''), me = store.me!, boss = me.role === 'admin';
  const load = async () => { try { setData(await api('GET', '/community')); setError(''); } catch (e) { setError((e as Error).message); } };
  useEffect(() => { load(); const tick = () => { if (document.visibilityState === 'visible') load(); }, t = setInterval(tick, 10000); document.addEventListener('visibilitychange', tick); return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); }; }, []);
  if (!data) return <div className="center"><h1>Community</h1>{error ? <p>{error} <button type="button" className="linkish" onClick={load}>Try again</button></p> : <span className="spinner" />}</div>;
  const now = Math.min(todayNumber() - 1, DAYS), p = progress(), finished = p.codes.filter(b => p.books[b].days.at(-1)! <= now).sort((a, b) => p.books[b].days.at(-1)! - p.books[a].days.at(-1)!)[0];
  const list = data.comments.filter(c => !only || c.kind === only);
  return <div className="community"><h1>{store.group.name}</h1>
    {boss && <div className="row row--wrap"><Button act={() => setSheet('invite')}>Invite a friend</Button><Button kind="soft" act={() => setSheet('news')}>Post an announcement</Button></div>}
    {data.news.length > 0 && <section><h2>Announcements</h2><ul className="news">{data.news.slice(0, 3).map(n => <li key={n.id} className="note note--rose"><p>{n.body}</p><small>{n.name || 'Your group'}, {ago(n.at)}</small>{boss && <Button kind="text" act={async () => { await api('DELETE', `/admin/news/${n.id}`); toast('Announcement removed'); await load(); }}>Remove</Button>}</li>)}</ul></section>}
    <section><h2>Recent conversation</h2>
      {data.comments.length > 0 && <div className="chips">{([['', 'Everything'], ['question', 'Questions'], ['prayer', 'Prayer requests']] as [Kind | '', string][]).map(([k, l]) => <label key={k}><input type="radio" name="only" className="sr" checked={only === k} onChange={() => setOnly(k)} /><span>{l}</span></label>)}</div>}
      {list.length ? <ul className="feed">{list.map(c => <li key={c.id} className="card"><Link to={`/day/${c.day}#comment-${c.id}`}>
        <span className="feed__by"><Avatar p={{ ...c, id: c.userId }} size={38} /><span><b>{c.userId === me.id ? 'You' : c.name}</b> {c.replyTo ? `replied to ${c.replyTo}` : c.kind !== 'thought' ? `shared a ${KINDS[c.kind].toLowerCase()}` : ''}<small>{ago(c.at)}</small></span></span>
        <q>{c.body}</q><span className="feed__on">Day {c.day}, {reading(c.day)[0]}</span></Link>
        <div className="comment__bar"><button type="button" className={'act heart' + (c.mine ? ' is-on' : '')} aria-pressed={c.mine} aria-label={`Heart, ${c.hearts}`} onClick={async () => { try { await api('PUT', `/comments/${c.id}/heart`, { on: !c.mine }); await load(); } catch (e) { failed(e); } }}><Icon n="heart" size={20} />{c.hearts > 0 && c.hearts}</button>{!c.replyTo && <Link to={`/day/${c.day}#comment-${c.id}`} className="act">{c.replies ? `${c.replies} ${c.replies === 1 ? 'reply' : 'replies'}` : 'Reply'}</Link>}</div></li>)}</ul>
        : <div className="empty"><Art n="sprig" /><p>{only ? 'Nothing like that yet.' : 'Comments from every reading day show up here.'}</p><Link to="/" className="pill">Open today’s discussion</Link></div>}</section>
    {(finished || data.milestones.length > 0) && <section><h2>Milestones</h2><ul className="miles">
      {finished && <li><Art n="sprig" /><span>Our schedule has finished <b>{finished === 'PSA' ? 'Psalms' : books[finished]}</b></span></li>}
      {data.milestones.map(m => <li key={m.id + m.key}><Avatar p={m} size={38} /><span><b>{m.id === me.id ? 'You' : m.name}</b> {m.id === me.id ? told(m.key).replace('has read', 'have read') : told(m.key)}<small>{ago(m.at)}</small></span></li>)}</ul></section>}
    <section><h2>Our group</h2><ul className="members card">{data.members.map(m => <li key={m.id}><Avatar p={m} size={46} /><div><strong>{m.name}{m.id === me.id ? ' (you)' : ''}</strong>{m.role === 'admin' && <span>Group admin</span>}{m.days !== undefined && m.shared && <span>{m.days} {m.days === 1 ? 'day' : 'days'} read, {m.recaps} {m.recaps === 1 ? 'recap' : 'recaps'}</span>}</div></li>)}</ul>
      <p className="aside">Reading progress only shows for people who chose to share it. {me.share ? 'You are sharing yours.' : 'Yours is private.'} <Link to="/progress">Change that</Link></p></section>
    {sheet === 'invite' && <InviteSheet close={() => setSheet('')} />}{sheet === 'news' && <NewsSheet close={() => { setSheet(''); load(); }} />}
  </div>;
}
