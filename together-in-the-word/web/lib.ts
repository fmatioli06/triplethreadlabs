// Data loading, API calls, dates and shared state.
import { useEffect, useState } from 'preact/hooks';

export type Ref = [book: string, chapter: number, from?: number, to?: number];
export type PlanDay = [ot: string, nt: string, o: Ref[], n: Ref[]];
export type VideoRow = [id: string, kind: string, book: string, chapter: number];
export interface Person { id: string; name: string; color: number; photo: number | null }
export interface Me extends Person { email: string; role: 'admin' | 'member' }
export interface Comment { id: string; parentId: string | null; userId?: string; name?: string; color?: number; photo?: number | null; body?: string; at: number; edited?: boolean; deleted?: boolean; reactions: Record<string, { n: number; mine: boolean; names: string[] }> }
export interface DayData { who: (Person & { ot: boolean; nt: boolean })[]; comments: Comment[] }

export const DAYS = 730;
export let books: Record<string, string> = {};
export let plan: PlanDay[] = [];
export let videos: { titles: Record<string, string>; days: Record<string, VideoRow[]> } = { titles: {}, days: {} };
export async function loadPlan() {
  const [p, v] = await Promise.all(['plan', 'videos'].map(f => fetch(`/data/${f}.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); })));
  books = p.books; plan = p.days; videos = v;
}

/* ---------- API ---------- */
export class ApiError extends Error { constructor(message: string, public status: number, public data: any) { super(message); } }
let saving = 0;
export const writing = () => saving > 0; // something is on its way to the server
export async function api<T = any>(method: string, path: string, body?: object): Promise<T> {
  let r: Response;
  if (method !== 'GET') saving++;
  try { r = await fetch('/api' + path, { method, credentials: 'same-origin', ...(method !== 'GET' && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }) }); }
  catch { throw new ApiError('No connection. Check your internet and try again.', 0, {}); }
  finally { if (method !== 'GET') saving--; }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && store.me) { store.me = null; notify(); }
    throw new ApiError(data.error || 'Something went wrong. Try again.', r.status, data);
  }
  return data;
}
// The password is stretched here and never leaves the device.
export async function passwordKey(password: string, email: string) {
  const enc = new TextEncoder(), base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('titw:' + email.trim().toLowerCase()), iterations: 600000 }, base, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/* ---------- shared state ---------- */
export const store: { ready: boolean; offline: boolean; needsSetup: boolean; verify: string | null; me: Me | null; group: { name: string; startDate: string }; progress: Record<number, number>; toast: { text: string; bad?: boolean } | null } =
  { ready: false, offline: false, needsSetup: false, verify: null, me: null, group: { name: '', startDate: '2027-01-01' }, progress: {}, toast: null };
const subs = new Set<() => void>();
export const notify = () => subs.forEach(f => f());
export function useStore() { const [, set] = useState(0); useEffect(() => { const f = () => set(n => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []); return store; }
let toastTimer = 0;
export function toast(text: string, bad = false) { store.toast = { text, bad }; notify(); clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { store.toast = null; notify(); }, bad ? 5000 : 2600); }
export const failed = (e: unknown) => toast(e instanceof Error ? e.message : 'Something went wrong. Try again.', true);

export async function refresh() {
  try { Object.assign(store, await api('GET', '/state'), { verify: null, needsSetup: false, offline: false }); }
  catch (e) {
    const x = e as ApiError;
    if (x.status === 401) Object.assign(store, { me: null, verify: null, offline: false, needsSetup: !!x.data.needsSetup });
    else if (x.data?.verify) Object.assign(store, { me: null, verify: x.data.verify, offline: false });
    else store.offline = !store.me;
  }
  store.ready = true; notify();
}
export async function setRead(day: number, change: { ot?: boolean; nt?: boolean }) {
  const before = store.progress[day] || 0;
  let v = before;
  if (change.ot !== undefined) v = change.ot ? v | 1 : v & 2;
  if (change.nt !== undefined) v = change.nt ? v | 2 : v & 1;
  store.progress = { ...store.progress, [day]: v }; notify();
  try { await api('PUT', `/day/${day}/progress`, change); window.dispatchEvent(new Event('titw:day')); }
  catch (e) { store.progress = { ...store.progress, [day]: before }; notify(); failed(e); }
}
export function stats() { let days = 0, parts = 0; for (const v of Object.values(store.progress)) { days += v === 3 ? 1 : 0; parts += (v & 1) + (v >> 1); } return { days, parts, percent: percent(parts) }; }
export function percent(parts: number) { const p = parts / (DAYS * 2) * 100; return p === 0 || p === 100 ? String(p) : p < 10 ? p.toFixed(1) : String(Math.floor(p)); }

/* ---------- dates: whole days only, in the reader's own time zone ---------- */
const utc = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
export function localToday() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
export const todayNumber = () => Math.round((utc(localToday()) - utc(store.group.startDate)) / 864e5) + 1; // can be below 1 or above 730
export const dateOf = (day: number) => new Date(utc(store.group.startDate) + (day - 1) * 864e5);
export const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(undefined, { ...o, timeZone: 'UTC' });
export const longDate = (day: number) => fmt(dateOf(day), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
export const clampDay = (n: number) => Math.min(DAYS, Math.max(1, n));
export function ago(t: number) {
  const m = (Date.now() - t) / 6e4;
  if (m < 1) return 'just now'; if (m < 60) return `${Math.floor(m)} min ago`; if (m < 1440) return `${Math.floor(m / 60)} hr ago`;
  if (m < 10080) { const d = Math.floor(m / 1440); return d === 1 ? 'yesterday' : `${d} days ago`; }
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
export function firstOpenDay() { const end = Math.min(todayNumber(), DAYS); for (let d = 1; d <= end; d++) if ((store.progress[d] || 0) < 3) return d; return 0; }

/* ---------- readings ---------- */
export const secondLabel = (day: number) => (plan[day - 1][3][0][0] === 'PSA' ? 'Psalms' : 'New Testament');
export const VERSIONS: Record<string, [number, string]> = { NIV: [111, 'New International'], ESV: [59, 'English Standard'], NLT: [116, 'New Living'], CSB: [1713, 'Christian Standard'], NKJV: [114, 'New King James'] };
export const version = () => { const v = localStorage.getItem('titw-version') || 'NIV'; return VERSIONS[v] ? v : 'NIV'; };
export const chapterUrl = (r: Ref) => `https://www.bible.com/bible/${VERSIONS[version()][0]}/${r[0]}.${r[1]}${r[2] ? `.${r[2]}-${r[3]}` : ''}.${version()}`;
export const refName = (r: Ref) => { const one = ['OBA', 'PHM', '2JN', '3JN', 'JUD'].includes(r[0]); return `${books[r[0]]}${one ? '' : ' ' + r[1]}${r[2] ? `:${r[2]}-${r[3]}` : ''}`; };
export const youVersionDay = (day: number) => (day <= 365 ? `https://www.bible.com/reading-plans/2284-two-year-bible-reading-plan-volume-1/day/${day}` : `https://www.bible.com/reading-plans/2282-two-year-bible-reading-plan-volume-2/day/${day - 365}`);
const cache: Record<string, Promise<any>> = {};
export const loadBook = (b: string) => (cache[b] ??= fetch(`/bible/${b}.json`).then(r => { if (!r.ok) throw new Error(); return r.json(); }).catch(e => { delete cache[b]; throw e; }));

/* ---------- routing ---------- */
export function go(path: string, replace = false) { if (path !== location.pathname) history[replace ? 'replaceState' : 'pushState'](null, '', path); window.dispatchEvent(new Event('titw:route')); window.scrollTo(0, 0); }
