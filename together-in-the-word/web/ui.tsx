// Small shared pieces.
import type { ComponentChildren, InputHTMLAttributes } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { go, failed, type Person } from './lib';

const PATHS: Record<string, string> = {
  today: 'M12 20c0-6 0-9 0-12M12 12c-1-4-4-6-8-6 0 4 3 7 8 6zM12 9c1-3 4-5 8-5 0 4-3 6-8 5zM5 20h14',
  plan: 'M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4',
  group: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.4-3.600 2.900-6 6.500-6s6.100 2.400 6.500 6M16 11a3 3 0 0 0 .5-5.900M18 14.300c2 .7 3.200 2.600 3.500 5.700',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20.500c.6-4 3.400-6.500 7.500-6.500s6.900 2.500 7.500 6.500',
  half: 'M6 12h12', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7', check: 'M5 12.500l4.500 4.500L19 7.500', close: 'M6 6l12 12M18 6L6 18',
  play: 'M8 5.500v13l11-6.500z', out: 'M10 5H5v14h14v-5M14 4h6v6M20 4l-9 9', lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3', smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.500 14c1.800 2.500 5.200 2.500 7 0M9 9.500v.5M15 9.500v.5'
};
export const Icon = ({ n, size = 22 }: { n: string; size?: number }) => <svg class="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[n]} /></svg>;

export function Link({ to, children, ...rest }: { to: string; children: ComponentChildren; class?: string; 'aria-label'?: string; 'aria-current'?: 'page' }) {
  return <a href={to} {...rest} onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go(to); }}>{children}</a>;
}
export const Out = ({ href, children, class: c }: { href: string; children: ComponentChildren; class?: string }) => <a href={href} target="_blank" rel="noopener" class={c}>{children}</a>;

export const Avatar = ({ p, size = 36, done }: { p: Person; size?: number; done?: boolean }) =>
  <span class={`avatar tone${p.color}${done === false ? ' avatar--open' : ''}`} style={{ width: size + 'px', height: size + 'px', fontSize: size * .42 + 'px' }}>
    {p.photo ? <img src={`/api/photo/${p.id}?v=${p.photo}`} alt="" /> : p.name.trim().split(/\s+/).slice(0, 2).map(w => [...w][0]).join('').toUpperCase()}
    {done && <i class="avatar__done"><Icon n="check" size={11} /></i>}
  </span>;

// Runs an async action, shows a spinner, reports errors.
export function Button({ act, children, kind = 'main', ...rest }: { act: () => unknown; children: ComponentChildren; kind?: 'main' | 'soft' | 'text' | 'danger'; disabled?: boolean; class?: string; id?: string; type?: 'button' | 'submit' }) {
  const [busy, set] = useState(false), alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  return <button type="button" {...rest} class={`btn btn--${kind} ${rest.class || ''}`} disabled={busy || rest.disabled} aria-busy={busy}
    onClick={async e => { e.preventDefault(); set(true); try { await act(); } catch (x) { failed(x); } if (alive.current) set(false); }}>{busy ? <span class="spinner" aria-label="Working" /> : children}</button>;
}
export function Field({ label, hint, id, ...rest }: { label: string; hint?: string; id: string } & InputHTMLAttributes<HTMLInputElement>) {
  return <div class="field"><label for={id}>{label}</label><input id={id} {...rest} aria-describedby={hint ? id + '-hint' : undefined} />{hint && <small id={id + '-hint'}>{hint}</small>}</div>;
}
export function Sheet({ title, close, children }: { title: string; close: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} class="sheet" aria-label={title} onClose={close} onClick={e => { if (e.target === ref.current) ref.current?.close(); }}>
    <div class="sheet__in"><header><h2>{title}</h2><button type="button" class="iconbtn" aria-label="Close" onClick={() => ref.current?.close()}><Icon n="close" /></button></header>{children}</div>
  </dialog>;
}
export const copyText = async (text: string) => { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } };

/* The branch: 24 leaves, one per month of the plan. Each fills as that month's readings are done. */
const LEAVES = Array.from({ length: 24 }, (_, i) => {
  const t = (i + 1) / 25, x = 14 + t * 312, y = 58 - Math.sin(t * Math.PI * .9) * 22 - t * 8, up = i % 2 === 0;
  return { x, y, a: up ? -58 + t * 16 : 62 - t * 22, s: 1.06 - Math.abs(t - .45) * .55 };
});
export function Branch({ progress }: { progress: Record<number, number> }) {
  const full = Array(24).fill(0), size = Array(24).fill(0);
  for (let d = 1; d <= 730; d++) { const m = Math.min(23, Math.floor((d - 1) / (730 / 24))), v = progress[d] || 0; size[m] += 2; full[m] += (v & 1) + (v >> 1); }
  return <svg class="branch" viewBox="0 0 340 84" aria-hidden="true">
    <path class="branch__stem" d={'M4 62' + LEAVES.map(l => ` L${l.x.toFixed(1)} ${l.y.toFixed(1)}`).join('') + ' L332 44'} />
    {LEAVES.map((l, i) => { const f = full[i] / size[i]; return <g key={i} transform={`translate(${l.x.toFixed(1)} ${l.y.toFixed(1)}) rotate(${l.a.toFixed(0)}) scale(${l.s.toFixed(2)})`}>
      <path class="branch__leaf" d="M0 0C6-8 18-9 27 0 18 9 6 8 0 0z" /><path class="branch__fill" style={{ opacity: f ? .25 + f * .75 : 0 }} d="M0 0C6-8 18-9 27 0 18 9 6 8 0 0z" /><path class="branch__vein" d="M0 0H20" /></g>; })}
  </svg>;
}
export const Sprig = () => <svg class="sprig" viewBox="0 0 120 40" aria-hidden="true"><path d="M8 30C40 30 80 26 112 10M34 29c-3-9-10-13-18-13 1 9 8 14 18 13zM58 27c-2-10-8-15-16-17 0 10 6 17 16 17zM82 22c0-9-5-15-12-18-2 9 3 17 12 18zM52 28c5 7 13 9 21 6-4-7-13-10-21-6zM78 23c6 5 14 5 21 0-6-5-14-6-21 0z" /></svg>;
