// The daily page: Scripture, recap, reflection prompt, and the group's discussion, all on one screen.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ago, api, chapterUrl, clampDay, clock, DAYS, episode, episodeOf, failed, isRecapDay, loadBook, longDate, missed, progress, reading, refName, setRead, setRecap, store, toast, todayNumber, useStore, version, type Comment, type DayData, type Kind, type Ref } from './lib';
import { Art, Avatar, Button, Icon, Link, Out, Ring, TickRow } from './ui';

export function DayPage({ day }: { day: number }) {
  const s = useStore(), [data, setData] = useState<DayData | null>(null), [error, setError] = useState('');
  const load = useCallback(async () => { if (store.offline) return; try { setData(await api('GET', `/day/${day}`)); setError(''); } catch (e) { setError((e as Error).message); } }, [day]);
  useEffect(() => {
    load();
    // New comments, hearts and check marks from friends arrive while the page is open.
    const tick = () => { if (document.visibilityState === 'visible') load(); }, t = setInterval(tick, 8000);
    addEventListener('titw:day', load); document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); removeEventListener('titw:day', load); document.removeEventListener('visibilitychange', tick); };
  }, [load]);
  // Opened from the community feed or a notification: go straight to that comment.
  const loaded = !!data;
  useEffect(() => { if (loaded && location.hash.startsWith('#comment-')) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' }); }, [loaded]);

  const now = todayNumber(), isToday = day === clampDay(now), n = episodeOf(day), recap = isRecapDay(day), [label, refs, minutes] = reading(day), open = isToday && s.me ? missed() : [], pct = progress().all;
  return <article className="day">
    <header className="brand"><Art n="header" /><p>Together in the Word</p></header>
    <div className="dayhead">
      <Nav to={day - 1} n="left" label="Previous day" />
      <div><p>{longDate(day)}</p><h1>Day {day} <small>of {DAYS}</small></h1></div>
      <Nav to={day + 1} n="right" label="Next day" />
    </div>
    {!isToday && <p className="center"><Link to="/" className="pill">Return to today</Link></p>}
    {isToday && now < 1 && <p className="note">We begin on {longDate(1)}. Look around now, or read ahead.</p>}
    {isToday && s.news && Date.now() - s.news.at < 3 * 864e5 && <Link to="/community" className="note note--rose"><b>From your group</b><br />{s.news.body.length > 160 ? s.news.body.slice(0, 160) + '…' : s.news.body}</Link>}
    {s.me && <Link to="/progress" className="mini"><Ring value={+pct}>{pct}%</Ring><span>of the Bible read{open.length > 0 && <small>{open.length === 1 ? '1 earlier day is' : `${open.length} earlier days are`} still open, whenever you like</small>}</span><Icon n="right" size={18} /></Link>}

    <section className={'card reading' + (s.read.has(day) ? ' is-done' : '')}>
      <p className="over">{recap ? 'Today we finish' : 'Today we start'} {episode(n).passage}</p>
      <h2>{label}</h2>
      <p className="aside">About {minutes} {minutes === 1 ? 'minute' : 'minutes'}</p>
      <Scripture refs={refs} />
      {s.me && <TickRow on={s.read.has(day)} set={v => setRead(day, v)} label={`${label} read`}>{s.read.has(day) ? 'Read. Well done.' : 'I’ve read this'}</TickRow>}
    </section>
    {recap ? <Recap n={n} /> : <p className="soon"><Icon n="play" size={18} /><span>The Bible Recap for {episode(n).passage} comes tomorrow, once we have read it all. <Link to={`/day/${day + 1}`}>See tomorrow</Link></span></p>}

    {s.me && <section className="talk" id="discussion"><h2>Talk it over</h2>
      <div className="prompt"><p>Where did you see God’s character in today’s reading?</p>{recap && <p>What stood out to you from today’s Bible Recap?</p>}</div>
      {data ? <><Who who={data.who} /><Discussion day={day} comments={data.comments} reload={load} /></> : error ? <p className="note">{error} <button type="button" className="linkish" onClick={load}>Try again</button></p> : <div className="center"><span className="spinner" /></div>}
      {data && error && <p className="note" role="status">{error}</p>}
    </section>}
  </article>;
}
const Nav = ({ to, n, label }: { to: number; n: string; label: string }) => to < 1 || to > DAYS ? <span className="iconbtn iconbtn--off" /> : <Link to={`/day/${to}`} className="iconbtn" aria-label={label}><Icon n={n} /></Link>;
export function Celebrate() {
  const s = useStore(), left = missed().length;
  return <article className="day celebrate"><header className="brand"><Art n="header" /><p>Together in the Word</p></header><h1>We read the whole Bible together</h1>
    <p>{s.me && left ? `${DAYS} days, Genesis to Revelation. You have ${left} ${left === 1 ? 'day' : 'days'} left to catch up on, and there is no rush.` : `${DAYS} days, Genesis to Revelation. Every reading and every conversation is still here.`}</p>
    <p><Link to={left && s.me ? '/progress' : '/community'} className="btn btn--main">{left && s.me ? 'Finish my readings' : 'Celebrate with the group'}</Link></p><p><Link to={`/day/${DAYS}`} className="pill">Open the last day</Link></p></article>;
}

/* ---------- Scripture ---------- */
const SIZES = ['1.06rem', '1.2rem', '1.36rem', '1.56rem'];
function Scripture({ refs }: { refs: Ref[] }) {
  const [open, setOpen] = useState(false);
  return <>
    <div className="row row--wrap"><button type="button" className="btn btn--main" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Read here'}</button></div>
    {open && <Text refs={refs} />}
    <div className="yv"><span>In YouVersion ({version()}):</span> {refs.map((r, i) => <Out key={i} href={chapterUrl(r)}>{refName(r)}</Out>)}</div>
  </>;
}
function Text({ refs }: { refs: Ref[] }) {
  const [text, setText] = useState<any[] | null>(null), [bad, setBad] = useState(false), [size, setSize] = useState(+(localStorage.getItem('titw-size') ?? 1));
  const load = () => { setBad(false); Promise.all(refs.map(async r => (await loadBook(r[0]))[r[1]])).then(setText, () => setBad(true)); };
  useEffect(load, []);
  const resize = (n: number) => { setSize(n); localStorage.setItem('titw-size', String(n)); };
  if (bad) return <p>The text did not load. <button type="button" className="linkish" onClick={load}>Try again</button>, or use the YouVersion links below.</p>;
  if (!text) return <div className="center"><span className="spinner" /></div>;
  return <div className="scripture" style={{ fontSize: SIZES[size] || SIZES[1] }}>
    <div className="sizes"><button type="button" aria-label="Smaller text" disabled={size <= 0} onClick={() => resize(size - 1)}>A</button><button type="button" aria-label="Larger text" disabled={size >= 3} onClick={() => resize(size + 1)}>A</button></div>
    {refs.map((r, i) => <section key={i}><h3>{refName(r)}</h3>{chapter(text[i], r)}</section>)}
    <p className="credit">World English Bible, public domain</p>
  </div>;
}
function chapter(blocks: any[], [, , from = 1, to = 999]: Ref) {
  let v = 0;
  return blocks.map((b, i) => {
    if (b[0] === 'h') return from === 1 ? <p className="sub" key={i}>{b[1]}</p> : null;
    const parts = b.slice(1).map(([n, t]: [number, string]) => { if (n) v = n; return [n, t, v]; }).filter((x: any) => x[2] >= from && x[2] <= to);
    if (!parts.length) return null;
    return b[0] === 'q' ? <div className="poem" key={i}>{parts.map(([n, t]: any, j: number) => <p key={j}>{n > 0 && <sup>{n}</sup>}{t}</p>)}</div>
      : <p key={i}>{parts.map(([n, t]: any, j: number) => <span key={j}>{n > 0 && <sup>{n}</sup>}{t} </span>)}</p>;
  });
}

/* ---------- The Bible Recap ---------- */
function Recap({ n }: { n: number }) {
  const s = useStore(), e = episode(n), [play, setPlay] = useState(false), done = s.recaps.has(n);
  const find = `https://www.youtube.com/@TheBibleRecap/search?query=${encodeURIComponent(`Day ${String(n).padStart(3, '0')} 2027`)}`;
  return <section className={'card recap' + (done ? ' is-done' : '')}>
    {e.video && <div className="video">{play
      ? <iframe src={`https://www.youtube-nocookie.com/embed/${e.video}?autoplay=1&rel=0&playsinline=1`} title={e.title || `The Bible Recap, episode ${n}`} allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
      : <button type="button" onClick={() => setPlay(true)} aria-label={`Play The Bible Recap, episode ${n}`}><img src={`https://i.ytimg.com/vi/${e.video}/hqdefault.jpg`} alt="" loading="lazy" /><span className="playbtn"><Icon n="play" size={26} /></span></button>}</div>}
    <p className="over">The Bible Recap, episode {n}</p>
    <h2>{e.passage}</h2>
    {!e.video && <p className="aside">The 2027 video shows up here by itself after it is released. Until then, listen to the episode or look for it on YouTube.</p>}
    {e.source === 'earlier' && <p className="aside">This is an earlier season’s video. The reading is the same.</p>}
    <ul className="links">
      <li><Out href={e.video ? `https://www.youtube.com/watch?v=${e.video}` : find}><Icon n={e.video ? 'play' : 'out'} size={18} />{e.video ? 'Watch on YouTube' : 'Find it on YouTube'}</Out></li>
      {e.podcast && <li><Out href={e.podcast}><Icon n="audio" size={18} />Listen to the podcast{e.seconds ? <small>{clock(e.seconds)}</small> : null}</Out></li>}
    </ul>
    {s.me && <TickRow on={done} set={v => setRecap(n, v)} label={`Recap episode ${n} finished`}>{done ? 'Recap finished' : 'I’ve watched or listened'}</TickRow>}
  </section>;
}

/* ---------- discussion ---------- */
function Who({ who }: { who: DayData['who'] }) {
  const done = who.filter(w => w.done); if (!done.length) return null;
  return <p className="who"><span>{done.slice(0, 6).map(w => <Avatar key={w.id} p={w} size={32} />)}</span>{done.map(w => w.id === store.me?.id ? 'You' : w.name.split(' ')[0]).slice(0, 3).join(', ')}{done.length > 3 && ` and ${done.length - 3} more`} finished this day</p>;
}
export const KINDS: Record<Kind, string> = { thought: 'Thought', question: 'Question', prayer: 'Prayer request' };
function Discussion({ day, comments, reload }: { day: number; comments: Comment[]; reload: () => Promise<void> }) {
  const tops = comments.filter(c => !c.parentId), [kind, setKind] = useState<Kind>('thought');
  return <>
    {tops.length ? <ul className="thread">{tops.map(c => <li key={c.id}><Item day={day} c={c} reload={reload} replies={comments.filter(r => r.parentId === c.id)} /></li>)}</ul>
      : <p className="aside">Be the first to share something from this reading.</p>}
    <div className="post"><fieldset className="chips"><legend className="sr">What are you sharing?</legend>{(Object.keys(KINDS) as Kind[]).map(k => <label key={k}><input type="radio" name="kind" className="sr" checked={kind === k} onChange={() => setKind(k)} /><span>{KINDS[k]}</span></label>)}</fieldset>
      <Composer id={`c-${day}`} label={kind === 'prayer' ? 'How can we pray for you?' : kind === 'question' ? 'What would you like to ask?' : 'Share with the group'} button="Post" send={async body => { await api('POST', `/day/${day}/comments`, { body, kind }); setKind('thought'); await reload(); }} />
      <p className="aside">Everyone in the group can see what you post.</p></div>
  </>;
}
function Composer({ id, label, button, send, start = '', cancel }: { id: string; label: string; button: string; send: (b: string) => Promise<unknown>; start?: string; cancel?: () => void }) {
  const key = 'titw-draft-' + id, [text, setText] = useState(() => start || sessionStorage.getItem(key) || ''), box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (cancel) box.current?.focus(); }, []);
  const put = (t: string) => { setText(t); if (!start) sessionStorage.setItem(key, t); };
  return <div className="composer"><label htmlFor={id} className={cancel ? 'sr' : ''}>{label}</label>
    <textarea ref={box} id={id} rows={cancel ? 2 : 3} maxLength={4000} value={text} onChange={e => put(e.currentTarget.value)} />
    <div className="row">{cancel && <Button kind="text" act={cancel}>Cancel</Button>}<Button disabled={!text.trim()} act={async () => { await send(text); setText(''); sessionStorage.removeItem(key); }}>{button}</Button></div></div>;
}
function Item({ day, c, replies = [], reload }: { day: number; c: Comment; replies?: Comment[]; reload: () => Promise<void> }) {
  const [mode, setMode] = useState<'' | 'reply' | 'edit' | 'delete'>(''), me = store.me!, mine = c.userId === me.id, top = !c.parentId;
  const heart = async () => { try { await api('PUT', `/comments/${c.id}/heart`, { on: !c.hearts!.mine }); await reload(); } catch (e) { failed(e); } };
  const tree = top && (replies.length > 0 || mode === 'reply') && <div className="replies">
    {replies.map(r => <Item key={r.id} day={day} c={r} reload={reload} />)}
    {mode === 'reply' && <Composer id={`r-${c.id}`} label={`Reply to ${c.name}`} button="Reply" cancel={() => setMode('')} send={async body => { await api('POST', `/day/${day}/comments`, { body, parentId: c.id }); setMode(''); await reload(); }} />}
  </div>;
  if (c.deleted) return <div className="comment comment--gone"><p>This comment was deleted.</p>{tree}</div>;
  const h = c.hearts!;
  return <div className="comment" id={'comment-' + c.id}>
    <Avatar p={{ id: c.userId!, name: c.name!, color: c.color!, photo: c.photo! }} size={top ? 40 : 32} />
    <div className="comment__main">
      <p className="comment__by"><strong>{mine ? 'You' : c.name}</strong> <time dateTime={new Date(c.at).toISOString()}>{ago(c.at)}{c.edited ? ', edited' : ''}</time></p>
      {c.kind !== 'thought' && top && <p className="kind">{KINDS[c.kind!]}</p>}
      {mode === 'edit' ? <Composer id={`e-${c.id}`} label="Edit your comment" button="Save changes" start={c.body} cancel={() => setMode('')} send={async body => { await api('PATCH', `/comments/${c.id}`, { body }); setMode(''); await reload(); }} /> : <p className="comment__body">{c.body}</p>}
      <div className="comment__bar">
        <button type="button" className={'act heart' + (h.mine ? ' is-on' : '')} aria-pressed={h.mine} aria-label={h.names.length ? `Heart, from ${h.names.join(', ')}` : 'Heart'} title={h.names.join(', ')} onClick={heart}><Icon n="heart" size={20} />{h.names.length > 0 && h.names.length}</button>
        {top && <button type="button" className="act" onClick={() => setMode(mode === 'reply' ? '' : 'reply')}>Reply</button>}
        {mine && <button type="button" className="act" onClick={() => setMode('edit')}>Edit</button>}
        {(mine || me.role === 'admin') && <button type="button" className="act" onClick={() => setMode('delete')}>Delete</button>}
      </div>
      {mode === 'delete' && <div className="row confirm"><span>Delete this for everyone?</span><Button kind="text" act={() => setMode('')}>Keep it</Button><Button kind="danger" act={async () => { await api('DELETE', `/comments/${c.id}`); toast('Comment deleted'); await reload(); }}>Delete</Button></div>}
    </div>
    {tree}
  </div>;
}
