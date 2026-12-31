// The daily page: readings, videos, private reflection, group discussion.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { api, ago, books, chapterUrl, clampDay, DAYS, failed, firstOpenDay, loadBook, longDate, plan, refName, secondLabel, setRead, stats, store, toast, todayNumber, useStore, version, videos, youVersionDay, type ApiError, type Comment, type DayData, type Ref, type VideoRow } from './lib';
import { Avatar, Branch, Button, Icon, Link, Out } from './ui';

export function DayPage({ day }: { day: number }) {
  const s = useStore(), [data, setData] = useState<DayData | null>(null), [error, setError] = useState('');
  const load = useCallback(async () => { try { setData(await api('GET', `/day/${day}`)); setError(''); } catch (e) { setError((e as Error).message); } }, [day]);
  useEffect(() => {
    load();
    // New comments, reactions and check marks from friends arrive while the page is open.
    const tick = () => { if (document.visibilityState === 'visible') load(); };
    const t = setInterval(tick, 8000);
    addEventListener('titw:day', load); document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); removeEventListener('titw:day', load); document.removeEventListener('visibilitychange', tick); };
  }, [load]);

  const now = todayNumber(), isToday = day === clampDay(now), v = s.progress[day] || 0, [ot, nt, o, n] = plan[day - 1];
  const vids = videos.days[day] || [], intro = vids.filter(x => x[1] === 'overview'), more = vids.filter(x => x[1] !== 'overview');
  const open = isToday ? firstOpenDay() : 0;
  return <article class="day">
    {isToday && <Hero />}
    <header class="dayhead">
      <Nav to={day - 1} n="left" label="Previous day" />
      <div><h1>Day {day}</h1><p>{longDate(day)}</p></div>
      <Nav to={day + 1} n="right" label="Next day" />
    </header>
    {!isToday && <p class="center"><Link to="/" class="pill">Back to today, day {clampDay(now)}</Link></p>}
    {isToday && now < 1 && <p class="note">We begin on {longDate(1)}. You can look around now, and even read ahead.</p>}
    {isToday && now > DAYS && <p class="note">The two years are complete. Every day is still here to return to.</p>}
    {open > 0 && open < day && <p class="note">Day {open} is still open. Pick it up whenever you like. <Link to={`/day/${open}`}>Go to day {open}</Link></p>}

    {intro.length > 0 && <section class="videos"><h2>{intro.length > 1 ? 'Before you begin these books' : `Before you begin ${introName(intro[0])}`}</h2>{intro.map(x => <Video key={x[0]} v={x} small />)}</section>}
    <section class="readings" aria-label="Readings">
      <Reading day={day} part="ot" label="Old Testament" title={ot} refs={o} done={!!(v & 1)} />
      <Reading day={day} part="nt" label={secondLabel(day)} title={nt} refs={n} done={!!(v & 2)} />
      <p class="aside">{v === 3 ? `${isToday ? 'Today’s' : 'This day’s'} readings are done.` : v ? 'One reading done, one to go.' : 'Check off each reading as you finish it.'} <Out href={youVersionDay(day)}>Open this day in YouVersion</Out></p>
    </section>
    {more.length > 0 && <section class="videos"><h2>Go deeper</h2>{more.map(x => <Video key={x[0]} v={x} />)}</section>}
    {data ? <>
      <Note key={'n' + day} day={day} first={data.note} />
      <Who who={data.who} />
      <Discussion day={day} comments={data.comments} reload={load} />
    </> : error ? <p class="note">{error} <button type="button" class="linkish" onClick={load}>Try again</button></p> : <div class="center"><span class="spinner" /></div>}
    {data && error && <p class="note" role="status">{error}</p>}
  </article>;
}
const introName = (v: VideoRow) => (v[3] === 1 ? books[v[2]].replace(/^Psalm$/, 'Psalms') : `${books[v[2]]} ${v[3]}`);
const Nav = ({ to, n, label }: { to: number; n: string; label: string }) => to < 1 || to > DAYS ? <span class="iconbtn iconbtn--off" /> : <Link to={`/day/${to}`} class="iconbtn" aria-label={label}><Icon n={n} /></Link>;
function Hero() {
  const s = useStore(), st = stats();
  return <div class="hero"><p class="hero__group">{s.group.name}</p><Branch progress={s.progress} /><p class="hero__stat">{st.parts ? `You have read ${st.percent}% of the plan` : 'Your branch fills in as you read'}</p></div>;
}

/* ---------- Scripture ---------- */
function Reading({ day, part, label, title, refs, done }: { day: number; part: 'ot' | 'nt'; label: string; title: string; refs: Ref[]; done: boolean }) {
  const [open, setOpen] = useState(false), id = `read-${part}`;
  return <div class={'reading' + (done ? ' reading--done' : '')}>
    <div class="reading__top">
      <label class="tick"><input type="checkbox" checked={done} aria-label={`${title} read`} onChange={e => setRead(day, { [part]: e.currentTarget.checked })} /><span><Icon n="check" size={20} /></span></label>
      <button type="button" class="reading__open" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span><small>{label}</small><strong>{title}</strong></span><span class="reading__cue">{open ? 'Close' : 'Read'}<Icon n="down" size={18} /></span>
      </button>
    </div>
    {open && <div id={id} class="reading__body">
      <Scripture refs={refs} />
      <div class="reading__end">
        {!done && <Button act={async () => { await setRead(day, { [part]: true }); setOpen(false); }}>Mark as read</Button>}
        <p>Prefer another translation? {refs.map((r, i) => <>{i > 0 && ', '}<Out href={chapterUrl(r)}>{refName(r)} in {version()}</Out></>)}</p>
      </div>
    </div>}
  </div>;
}
const SIZES = ['1.06rem', '1.2rem', '1.36rem', '1.56rem'];
function Scripture({ refs }: { refs: Ref[] }) {
  const [text, setText] = useState<any[] | null>(null), [bad, setBad] = useState(false), [size, setSize] = useState(+(localStorage.getItem('titw-size') ?? 1));
  const load = () => { setBad(false); Promise.all(refs.map(async r => (await loadBook(r[0]))[r[1]])).then(setText, () => setBad(true)); };
  useEffect(load, []);
  const resize = (n: number) => { setSize(n); localStorage.setItem('titw-size', String(n)); };
  if (bad) return <p>The text did not load. <button type="button" class="linkish" onClick={load}>Try again</button>, or read it on YouVersion below.</p>;
  if (!text) return <div class="center"><span class="spinner" /></div>;
  return <div class="scripture" style={{ fontSize: SIZES[size] || SIZES[1] }}>
    <div class="sizes"><button type="button" aria-label="Smaller text" disabled={size <= 0} onClick={() => resize(size - 1)}>A</button><button type="button" aria-label="Larger text" disabled={size >= 3} onClick={() => resize(size + 1)}>A</button></div>
    {refs.map((r, i) => <section key={i}><h3>{refName(r)}</h3>{chapter(text[i], r)}</section>)}
    <p class="credit">World English Bible, public domain</p>
  </div>;
}
function chapter(blocks: any[], [, , from = 1, to = 999]: Ref) {
  let v = 0;
  return blocks.map((b, i) => {
    if (b[0] === 'h') return from === 1 ? <p class="sub" key={i}>{b[1]}</p> : null;
    const parts = b.slice(1).map(([n, t]: [number, string]) => { if (n) v = n; return [n, t, v]; }).filter((x: any) => x[2] >= from && x[2] <= to);
    if (!parts.length) return null;
    return b[0] === 'q'
      ? <div class="poem" key={i}>{parts.map(([n, t]: any, j: number) => <p key={j}>{n > 0 && <sup>{n}</sup>}{t}</p>)}</div>
      : <p key={i}>{parts.map(([n, t]: any, j: number) => <span key={j}>{n > 0 && <sup>{n}</sup>}{t} </span>)}</p>;
  });
}

/* ---------- BibleProject videos ---------- */
const KINDS: Record<string, string> = { overview: 'Book overview', chapter: 'On this chapter', theme: 'Theme', word: 'Word study', literary: 'How to read it' };
function Video({ v: [id, kind, book, ch], small }: { v: VideoRow; small?: boolean }) {
  const [play, setPlay] = useState(false), where = `${books[book]} ${ch}`;
  if (kind.startsWith('link:')) return <div class="video video--link"><div class="video__text"><h3>{kind.slice(5)}</h3><p>Theme for {where}. Video by <Out href="https://bibleproject.com">BibleProject</Out></p><Out href={id} class="more">Watch on bibleproject.com <Icon n="out" size={16} /></Out></div></div>;
  const title = videos.titles[id];
  return <div class={'video' + (small && !play ? ' video--small' : '')}>
    <div class="video__frame">{play
      ? <iframe src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`} title={title} allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen referrerpolicy="strict-origin-when-cross-origin" />
      : <button type="button" onClick={() => setPlay(true)} aria-label={`Play ${title}`}><img src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" /><span class="playbtn"><Icon n="play" size={26} /></span></button>}</div>
    <div class="video__text"><h3>{title}</h3><p>{KINDS[kind]} for {where}. Video by <Out href="https://bibleproject.com">BibleProject</Out></p><Out href={`https://www.youtube.com/watch?v=${id}`} class="more">Watch on YouTube <Icon n="out" size={16} /></Out></div>
  </div>;
}

/* ---------- private reflection ---------- */
function Note({ day, first }: { day: number; first: DayData['note'] }) {
  const [text, setText] = useState(first.body), [status, setStatus] = useState(''), [clash, setClash] = useState<DayData['note'] | null>(null);
  const live = useRef({ text: first.body, saved: first.body, base: first.at, timer: 0, busy: false, clash: false }).current;
  // If this device has nothing unsaved, take the newer version written elsewhere.
  useEffect(() => { if (first.at > live.base && live.text === live.saved && !live.busy) { live.text = live.saved = first.body; live.base = first.at; setText(first.body); } }, [first.at]);
  const save = async () => {
    clearTimeout(live.timer);
    if (live.busy || live.clash || live.text === live.saved) return;
    live.busy = true; setStatus('Saving'); const body = live.text; let wait = 0;
    try { live.base = (await api('PUT', `/day/${day}/note`, { body, base: live.base })).at; live.saved = body; setStatus('Saved'); }
    catch (e) { const x = e as ApiError; if (x.status === 409) { live.clash = true; setClash(x.data.note); setStatus(''); } else { setStatus('Not saved yet. Trying again soon.'); wait = 6000; } }
    live.busy = false;
    if (live.text !== live.saved && !live.clash) live.timer = window.setTimeout(save, wait || 300);
  };
  useEffect(() => { const f = () => { if (document.visibilityState === 'hidden') save(); }; document.addEventListener('visibilitychange', f); return () => { document.removeEventListener('visibilitychange', f); save(); }; }, []);
  const settle = (mine: boolean) => { live.base = clash!.at; live.clash = false; if (mine) live.saved = clash!.body; else { live.text = live.saved = clash!.body; setText(clash!.body); setStatus('Saved'); } setClash(null); save(); };
  return <section class="notes">
    <h2><label for="note">My reflection</label></h2><p class="private"><Icon n="lock" size={16} /> Only you can see this</p>
    <textarea id="note" value={text} rows={5} maxLength={20000} placeholder="What stood out to you today? What did you learn about God?"
      onInput={e => { live.text = e.currentTarget.value; setText(live.text); setStatus(''); clearTimeout(live.timer); live.timer = window.setTimeout(save, 900); }} onBlur={save} />
    <p class="status" role="status">{status}</p>
    {clash && <div class="note"><p>You also wrote on another device:</p><blockquote>{clash.body || 'An empty note'}</blockquote><div class="row"><Button kind="soft" act={() => settle(true)}>Keep what is here</Button><Button kind="soft" act={() => settle(false)}>Use the other one</Button></div></div>}
  </section>;
}

/* ---------- who has read ---------- */
function Who({ who }: { who: DayData['who'] }) {
  const done = who.filter(w => w.ot && w.nt), some = who.filter(w => w.ot !== w.nt);
  return <section class="who"><h2>Reading together</h2>
    <ul>{who.map(w => <li key={w.id}><Avatar p={w} size={48} done={w.ot && w.nt} /><span>{w.id === store.me?.id ? 'You' : w.name.split(' ')[0]}</span></li>)}</ul>
    <p class="aside">{done.length === who.length && who.length > 1 ? 'Everyone has finished this day.' : `${done.length} of ${who.length} finished${some.length ? `, ${some.length} partway` : ''}.`}</p></section>;
}

/* ---------- discussion ---------- */
const EMOJI: [string, string][] = [['❤️', 'Love'], ['🙏', 'Praying'], ['🙌', 'Praise'], ['💡', 'Helpful']];
function Discussion({ day, comments, reload }: { day: number; comments: Comment[]; reload: () => Promise<void> }) {
  const tops = comments.filter(c => !c.parentId);
  return <section class="talk" id="discussion"><h2>Group discussion</h2>
    {tops.length ? <ul class="thread">{tops.map(c => <li key={c.id}><Item day={day} c={c} reload={reload} replies={comments.filter(r => r.parentId === c.id)} /></li>)}</ul>
      : <p class="aside">Nothing here yet. Share a thought or a question from today’s reading.</p>}
    <Composer id={`c-${day}`} label="Add to the discussion" button="Post" send={async body => { await api('POST', `/day/${day}/comments`, { body }); await reload(); }} />
  </section>;
}
function Composer({ id, label, button, send, start = '', cancel }: { id: string; label: string; button: string; send: (b: string) => Promise<unknown>; start?: string; cancel?: () => void }) {
  const key = 'titw-draft-' + id, [text, setText] = useState(() => start || sessionStorage.getItem(key) || ''), box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (cancel) box.current?.focus(); }, []);
  const put = (t: string) => { setText(t); if (!start) sessionStorage.setItem(key, t); };
  return <div class="composer"><label for={id} class={cancel ? 'sr' : ''}>{label}</label>
    <textarea ref={box} id={id} rows={cancel ? 2 : 3} maxLength={4000} value={text} onInput={e => put(e.currentTarget.value)} />
    <div class="row">{cancel && <Button kind="text" act={cancel}>Cancel</Button>}<Button disabled={!text.trim()} act={async () => { await send(text); setText(''); sessionStorage.removeItem(key); }}>{button}</Button></div></div>;
}
function Item({ day, c, replies = [], reload }: { day: number; c: Comment; replies?: Comment[]; reload: () => Promise<void> }) {
  const [mode, setMode] = useState<'' | 'reply' | 'edit' | 'delete'>(''), [pick, setPick] = useState(false), me = store.me!, mine = c.userId === me.id, top = !c.parentId;
  const react = async (emoji: string, on: boolean) => { setPick(false); try { await api('PUT', `/comments/${c.id}/reaction`, { emoji, on }); await reload(); } catch (e) { failed(e); } };
  const tree = top && (replies.length > 0 || mode === 'reply') && <div class="replies">
    {replies.map(r => <Item key={r.id} day={day} c={r} reload={reload} />)}
    {mode === 'reply' && <Composer id={`r-${c.id}`} label={`Reply to ${c.name}`} button="Reply" cancel={() => setMode('')} send={async body => { await api('POST', `/day/${day}/comments`, { body, parentId: c.id }); setMode(''); await reload(); }} />}
  </div>;
  if (c.deleted) return <div class="comment comment--gone"><p>This comment was deleted.</p>{tree}</div>;
  return <div class="comment" id={'comment-' + c.id}>
    <Avatar p={{ id: c.userId!, name: c.name!, color: c.color!, photo: c.photo! }} size={top ? 40 : 32} />
    <div class="comment__main">
      <p class="comment__by"><strong>{mine ? 'You' : c.name}</strong> <time dateTime={new Date(c.at).toISOString()}>{ago(c.at)}{c.edited ? ', edited' : ''}</time></p>
      {mode === 'edit' ? <Composer id={`e-${c.id}`} label="Edit your comment" button="Save changes" start={c.body} cancel={() => setMode('')} send={async body => { await api('PATCH', `/comments/${c.id}`, { body }); setMode(''); await reload(); }} /> : <p class="comment__body">{c.body}</p>}
      <div class="comment__bar">
        {EMOJI.filter(([e]) => c.reactions[e]).map(([e, l]) => { const r = c.reactions[e]; return <button type="button" key={e} class={'react' + (r.mine ? ' react--mine' : '')} aria-pressed={r.mine} aria-label={`${l}: ${r.names.join(', ')}`} title={r.names.join(', ')} onClick={() => react(e, !r.mine)}>{e} {r.n}</button>; })}
        <button type="button" class="act" aria-expanded={pick} aria-label="Add a reaction" onClick={() => setPick(!pick)}><Icon n="smile" size={20} /></button>
        {top && <button type="button" class="act" onClick={() => setMode(mode === 'reply' ? '' : 'reply')}>Reply</button>}
        {mine && <button type="button" class="act" onClick={() => setMode('edit')}>Edit</button>}
        {(mine || me.role === 'admin') && <button type="button" class="act" onClick={() => setMode('delete')}>Delete</button>}
      </div>
      {pick && <div class="picker">{EMOJI.map(([e, l]) => <button type="button" key={e} aria-label={l} onClick={() => react(e, !c.reactions[e]?.mine)}>{e}</button>)}</div>}
      {mode === 'delete' && <div class="row confirm"><span>Delete this for everyone?</span><Button kind="text" act={() => setMode('')}>Keep it</Button><Button kind="danger" act={async () => { await api('DELETE', `/comments/${c.id}`); toast('Comment deleted'); await reload(); }}>Delete</Button></div>}
    </div>
    {tree}
  </div>;
}
