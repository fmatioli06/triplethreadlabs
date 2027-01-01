// Data loading, API calls, dates and shared state.
import { useEffect, useState } from 'react';

export type Ref = [book: string, chapter: number, from?: number, to?: number];
export type PlanDay = [label: string, refs: Ref[], minutes: number];
export interface Person { id: string; name: string; color: number; photo: number | null }
export interface Me extends Person { email: string; role: 'admin' | 'member'; version: string; share: boolean; remindAt: string | null; notifyReplies: boolean; notifyNews: boolean }
export type Kind = 'thought' | 'question' | 'prayer';
export interface Comment { id: string; parentId: string | null; userId?: string; name?: string; color?: number; photo?: number | null; kind?: Kind; body?: string; at: number; edited?: boolean; deleted?: boolean; hearts?: { mine: boolean; names: string[] } }
export interface DayData { who: (Person & { done: boolean })[]; comments: Comment[] }
export interface EpisodeLinks { video: string | null; title: string | null; source: 'earlier' | 'auto' | 'admin' | null; podcast: string | null; seconds: number | null; season: number | null }

export const DAYS = 730, EPISODES = 365;
export let books: Record<string, string> = {};
export let verses: Record<string, number[]> = {};
export let words: Record<string, number[]> = {};
let base: PlanDay[] = [], eps: [passage: string, podcast: string, seconds: number, season: number][] = [];
export const ready = () => base.length === DAYS;
export async function loadPlan() { const r = await fetch('/data/plan.json'); if (!r.ok) throw new Error(); const p = await r.json(); books = p.books; verses = p.verses; words = p.words; base = p.days; eps = p.episodes; }
export const reading = (day: number): PlanDay => store.fixes[day] || base[day - 1];
export const original = (day: number): PlanDay => base[day - 1];
export const episodeOf = (day: number) => Math.ceil(day / 2);
export const isRecapDay = (day: number) => day % 2 === 0;
export function episode(n: number) { const [passage, podcast, seconds, season] = eps[n - 1]; return { n, passage, ...{ video: null, title: null, source: null, podcast, seconds, season } as EpisodeLinks, ...store.episodes[n] }; }

/* ---------- API ---------- */
export class ApiError extends Error { constructor(message: string, public status: number, public data: any) { super(message); } }
export async function api<T = any>(method: string, path: string, body?: object): Promise<T> {
  let r: Response;
  try { r = await fetch('/api' + path, { method, credentials: 'same-origin', ...(method !== 'GET' && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }) }); }
  catch { throw new ApiError('No connection. Check your internet and try again.', 0, {}); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && store.me) { store.me = null; notify(); } throw new ApiError(data.error || 'Something went wrong. Try again.', r.status, data); }
  return data;
}
// The password is stretched here and never leaves the device.
export async function passwordKey(password: string, email: string) {
  const enc = new TextEncoder(), k = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('titw:' + email.trim().toLowerCase()), iterations: 600000 }, k, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/* ---------- shared state ---------- */
interface Store { ready: boolean; offline: boolean; needsSetup: boolean; verify: string | null; me: Me | null; group: { name: string; startDate: string }; read: Set<number>; recaps: Set<number>; episodes: Record<number, EpisodeLinks>; fixes: Record<number, PlanDay>; news: { id: string; body: string; at: number } | null; pushKey: string | null; toast: { text: string; bad?: boolean } | null }
const empty = () => ({ me: null, read: new Set<number>(), recaps: new Set<number>(), news: null });
export const store: Store = { ready: false, offline: false, needsSetup: false, verify: null, group: { name: '', startDate: '2027-01-01' }, episodes: {}, fixes: {}, pushKey: null, toast: null, ...empty() };
const subs = new Set<() => void>();
export const notify = () => subs.forEach(f => f());
export function useStore() { const [, set] = useState(0); useEffect(() => { const f = () => set(n => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []); return store; }
let toastTimer = 0;
export function toast(text: string, bad = false) { store.toast = { text, bad }; notify(); clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { store.toast = null; notify(); }, bad ? 5000 : 2600); }
export const failed = (e: unknown) => toast(e instanceof Error ? e.message : 'Something went wrong. Try again.', true);

// For reading offline: the schedule only. Never names, comments or progress.
const SCHEDULE = 'titw-schedule';
export function take(s: any) {
  Object.assign(store, s, { read: new Set(s.read), recaps: new Set(s.recaps), verify: null, needsSetup: false, offline: false });
  try { localStorage.setItem(SCHEDULE, JSON.stringify({ startDate: store.group.startDate, fixes: store.fixes, episodes: store.episodes, version: store.me!.version })); } catch {}
}
export const schedule = () => { try { return JSON.parse(localStorage.getItem(SCHEDULE) || 'null'); } catch { return null; } };
export async function refresh() {
  try { take(await api('GET', '/state')); }
  catch (e) {
    const x = e as ApiError;
    if (x.status === 401) Object.assign(store, empty(), { verify: null, offline: false, needsSetup: !!x.data.needsSetup });
    else if (x.data?.verify) Object.assign(store, empty(), { verify: x.data.verify, offline: false });
    else if (!store.me) { store.offline = true; const s = schedule(); if (s) { store.group = { name: '', startDate: s.startDate }; store.fixes = s.fixes; store.episodes = s.episodes; } }
  }
  store.ready = true; notify();
}
export async function signOut() {
  try { const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription(); if (sub) { await api('POST', '/me/push/off', { endpoint: sub.endpoint }); await sub.unsubscribe(); } } catch {}
  await api('POST', '/logout'); sessionStorage.clear(); localStorage.removeItem(SCHEDULE); await refresh();
}
async function mark(key: 'read' | 'recaps', n: number, on: boolean, path: string) {
  const flip = (v: boolean) => { const s = new Set(store[key]); v ? s.add(n) : s.delete(n); store[key] = s; notify(); };
  flip(on);
  try { await api('PUT', path, { on }); window.dispatchEvent(new Event('titw:day')); } catch (e) { flip(!on); failed(e); }
}
export const setRead = (day: number, on: boolean) => mark('read', day, on, `/day/${day}/read`);
export const setRecap = (n: number, on: boolean) => mark('recaps', n, on, `/episode/${n}/done`);

/* ---------- progress, counted in verses so split chapters add up ---------- */
const NT = 'MAT';
export function progress() {
  const done: Record<string, number> = {}, codes = Object.keys(books), total: Record<string, number> = {}, days: Record<string, number[]> = {};
  for (const b of codes) { done[b] = 0; total[b] = 0; days[b] = []; }
  for (let d = 1; d <= DAYS; d++) for (const [b, c, f, t] of reading(d)[1]) { const n = f ? t! - f + 1 : verses[b][c - 1]; total[b] += n; if (store.read.has(d)) done[b] += n; if (days[b].at(-1) !== d) days[b].push(d); }
  const split = codes.indexOf(NT), sum = (o: Record<string, number>, l: string[]) => l.reduce((a, b) => a + o[b], 0), part = (l: string[]) => percent(sum(done, l), sum(total, l));
  return { all: part(codes), ot: part(codes.slice(0, split)), nt: part(codes.slice(split)), codes, split, books: Object.fromEntries(codes.map(b => [b, { done: done[b], total: total[b], days: days[b] }])) as Record<string, { done: number; total: number; days: number[] }> };
}
export function percent(a: number, b: number) { const p = b ? a / b * 100 : 0; return p === 0 || p === 100 ? String(p) : p < 10 ? Math.max(.1, p).toFixed(1) : String(Math.floor(p)); }
export function missed() { const out = []; for (let d = 1, end = Math.min(todayNumber() - 1, DAYS); d <= end; d++) if (!store.read.has(d)) out.push(d); return out; }
export function resumeDay() { const end = clampDay(todayNumber()); for (let d = 1; d <= end; d++) if (!store.read.has(d)) return d; for (let d = end + 1; d <= DAYS; d++) if (!store.read.has(d)) return d; return DAYS; }

/* ---------- dates: whole days only, in the reader's own time zone ---------- */
const utc = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
export function localToday() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
export const dayNumber = (iso: string) => Math.round((utc(iso) - utc(store.group.startDate)) / 864e5) + 1;
export const todayNumber = () => dayNumber(localToday()); // can be below 1 or above 730
export const dateOf = (day: number) => new Date(utc(store.group.startDate) + (day - 1) * 864e5);
export const isoOf = (day: number) => dateOf(day).toISOString().slice(0, 10);
export const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(undefined, { ...o, timeZone: 'UTC' });
export const longDate = (day: number) => fmt(dateOf(day), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
export const clampDay = (n: number) => Math.min(DAYS, Math.max(1, n));
export function ago(t: number) {
  const m = (Date.now() - t) / 6e4;
  if (m < 1) return 'just now'; if (m < 60) return `${Math.floor(m)} min ago`; if (m < 1440) return `${Math.floor(m / 60)} hr ago`;
  if (m < 10080) { const d = Math.floor(m / 1440); return d === 1 ? 'yesterday' : `${d} days ago`; }
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/* ---------- Scripture ---------- */
export const VERSIONS: Record<string, [number, string]> = { NIV: [111, 'New International'], ESV: [59, 'English Standard'], NLT: [116, 'New Living'], CSB: [1713, 'Christian Standard'], NKJV: [114, 'New King James'] };
export const version = () => store.me?.version || schedule()?.version || 'NIV';
export const chapterUrl = (r: Ref) => `https://www.bible.com/bible/${VERSIONS[version()][0]}/${r[0]}.${r[1]}${r[2] ? `.${r[2]}${r[3]! > r[2] ? '-' + r[3] : ''}` : ''}.${version()}`;
const single = (b: string) => verses[b].length === 1;
export const refName = (r: Ref) => `${books[r[0]]}${single(r[0]) ? '' : ' ' + r[1]}${r[2] ? `:${r[2]}${r[3]! > r[2] ? '–' + r[3] : ''}` : ''}`;
const texts: Record<string, Promise<any>> = {};
export const loadBook = (b: string) => (texts[b] ??= fetch(`/bible/${b}.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); }).catch(e => { delete texts[b]; throw e; }));
// "Genesis 4-5, Psalm 119:1-88" becomes references, for the admin's corrections.
export function parsePassage(text: string): Ref[] {
  const names: Record<string, string> = { psalms: 'PSA', 'song of songs': 'SNG', 'song of solomon': 'SNG' }; for (const [c, n] of Object.entries(books)) names[n.toLowerCase()] = c;
  const out: Ref[] = []; let cur = '';
  for (const part of text.split(/[,;]/).map(x => x.trim().replace(/\s*[-–—]\s*/g, '-').replace(/\s+/g, ' ')).filter(Boolean)) {
    const m = part.match(/^((?:[123] )?[a-z][a-z ]*?)(?: (\d[\d:-]*))?$/i), nums = m ? m[2] : part;
    if (m) { cur = names[m[1].toLowerCase()]; if (!cur) throw new Error(`"${m[1]}" is not a book name we know. Spell it out, like 1 Samuel.`); }
    if (!cur) throw new Error('Start with a book name, like Genesis 4-5.');
    const v = nums?.match(/^(\d+):(\d+)(?:-(\d+))?$/), c = nums?.match(/^(\d+)(?:-(\d+))?$/), all = verses[cur].length;
    if (v) { const ch = +v[1], a = +v[2], z = +(v[3] || v[2]); if (ch < 1 || ch > all || a < 1 || z < a || z > verses[cur][ch - 1]) throw new Error(`${part} is not in the Bible. Check the numbers.`); out.push([cur, ch, a, z]); }
    else if (c || (!nums && single(cur))) { const a = c ? +c[1] : 1, z = c ? +(c[2] || c[1]) : 1; if (a < 1 || z < a || z > all) throw new Error(`${part} is not in the Bible. Check the numbers.`); for (let i = a; i <= z; i++) out.push([cur, i]); }
    else throw new Error(`Could not read "${part}". Use a format like Genesis 4-5, Psalm 119:1-88.`);
  }
  if (!out.length) throw new Error('Type a passage, like Genesis 4-5.');
  return out;
}
export const minutesFor = (refs: Ref[]) => Math.max(1, Math.round(refs.reduce((a, [b, c, f, t]) => a + words[b][c - 1] * (f ? (t! - f + 1) / verses[b][c - 1] : 1), 0) / 200));

/* ---------- routing ---------- */
export function go(path: string, replace = false) { if (path !== location.pathname + location.hash) history[replace ? 'replaceState' : 'pushState'](null, '', path); window.dispatchEvent(new Event('titw:route')); if (!path.includes('#')) window.scrollTo(0, 0); }

/* ---------- notifications ---------- */
export const pushState = () => (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) ? 'unsupported' : Notification.permission === 'denied' ? 'blocked' : 'ok');
export const isIos = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const installed = () => matchMedia('(display-mode: standalone)').matches || !!(navigator as any).standalone;
export const thisDevice = async () => { try { return await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription() || null; } catch { return null; } };
export async function pushOn() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked for this app. Allow them in your phone’s settings, then try again.');
  const reg = await navigator.serviceWorker.ready, raw = atob(store.pushKey!.replace(/-/g, '+').replace(/_/g, '/'));
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, c => c.charCodeAt(0)) }), j = sub.toJSON();
  await api('POST', '/me/push', { endpoint: sub.endpoint, p256dh: j.keys!.p256dh, auth: j.keys!.auth });
}
export async function pushOff() { const sub = await thisDevice(); if (sub) { await api('POST', '/me/push/off', { endpoint: sub.endpoint }); await sub.unsubscribe(); } }
export async function savePrefs(change: Partial<Me> & { tz?: string }) { store.me = (await api('PATCH', '/me', change)).me; notify(); }
