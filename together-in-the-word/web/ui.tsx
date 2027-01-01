// Small shared pieces.
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { failed, go, type Person } from './lib';

const PATHS: Record<string, string> = {
  today: 'M12 20c0-6 0-9 0-12M12 12c-1-4-4-6-8-6 0 4 3 7 8 6zM12 9c1-3 4-5 8-5 0 4-3 6-8 5zM5 20h14',
  plan: 'M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4',
  community: 'M4 5h16v11H11l-4 4v-4H4zM8 9h8M8 12h5',
  progress: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 3v9l6.500 6',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20.500c.6-4 3.400-6.500 7.500-6.500s6.900 2.500 7.500 6.500',
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7', check: 'M5 12.500l4.500 4.500L19 7.500', close: 'M6 6l12 12M18 6L6 18',
  play: 'M8 5.500v13l11-6.500z', out: 'M10 5H5v14h14v-5M14 4h6v6M20 4l-9 9', heart: 'M12 20C6 15.500 3.500 12.500 3.500 9A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 8.500 2c0 3.500-2.500 6.500-8.500 11z',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3', audio: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z'
};
export const Icon = ({ n, size = 22 }: { n: string; size?: number }) => <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[n]} /></svg>;
export const Art = ({ n, className = '' }: { n: 'header' | 'corner' | 'sprig'; className?: string }) => <img src={`/art/${n}.webp`} alt="" className={`art art--${n} ${className}`} />;

export function Link({ to, children, ...rest }: { to: string; children: ReactNode } & Omit<ComponentProps<'a'>, 'href' | 'onClick'>) {
  return <a href={to} {...rest} onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go(to); }}>{children}</a>;
}
export const Out = ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => <a href={href} target="_blank" rel="noopener" className={className}>{children}</a>;

export const Avatar = ({ p, size = 36, done }: { p: Person; size?: number; done?: boolean }) =>
  <span className={`avatar tone${p.color}`} style={{ width: size, height: size, fontSize: size * .42 }}>
    {p.photo ? <img src={`/api/photo/${p.id}?v=${p.photo}`} alt="" /> : p.name.trim().split(/\s+/).slice(0, 2).map(w => [...w][0]).join('').toUpperCase()}
    {done && <i className="avatar__done"><Icon n="check" size={11} /></i>}
  </span>;

// Runs an async action, shows a spinner, reports errors.
export function Button({ act, children, kind = 'main', className = '', disabled, ...rest }: { act: () => unknown; kind?: 'main' | 'soft' | 'text' | 'danger' } & Omit<ComponentProps<'button'>, 'onClick'>) {
  const [busy, set] = useState(false), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  return <button type="button" {...rest} className={`btn btn--${kind} ${className}`} disabled={busy || disabled} aria-busy={busy}
    onClick={async e => { e.preventDefault(); set(true); try { await act(); } catch (x) { failed(x); } if (alive.current) set(false); }}>{busy ? <span className="spinner" aria-label="Working" /> : children}</button>;
}
export function Field({ label, hint, id, ...rest }: { label: string; hint?: ReactNode; id: string } & ComponentProps<'input'>) {
  return <div className="field"><label htmlFor={id}>{label}</label><input id={id} {...rest} aria-describedby={hint ? id + '-hint' : undefined} />{hint && <small id={id + '-hint'}>{hint}</small>}</div>;
}
export const Tick = ({ on, set, label, small, off }: { on: boolean; set: (v: boolean) => void; label: string; small?: boolean; off?: boolean }) =>
  <label className={'tick' + (small ? ' tick--small' : '')}><input type="checkbox" checked={on} disabled={off} aria-label={label} onChange={e => set(e.currentTarget.checked)} /><span><Icon n="check" size={small ? 16 : 20} /></span></label>;
// The same check mark with words beside it. The whole row is the tap target.
export const TickRow = ({ on, set, label, children }: { on: boolean; set: (v: boolean) => void; label: string; children: ReactNode }) =>
  <label className="do"><div className="tick"><input type="checkbox" checked={on} aria-label={label} onChange={e => set(e.currentTarget.checked)} /><span><Icon n="check" size={20} /></span></div><b>{children}</b></label>;
export const Switch = ({ on, set, label, hint }: { on: boolean; set: (v: boolean) => unknown; label: string; hint?: string }) =>
  <label className="switch"><span><b>{label}</b>{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={on} onChange={async e => { try { await set(e.currentTarget.checked); } catch (x) { failed(x); } }} /><i /></label>;
export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current!.open) ref.current!.showModal(); }, []);
  return <dialog ref={ref} className="sheet" aria-label={title} onClose={close} onClick={e => { if (e.target === ref.current) ref.current?.close(); }}>
    <div className="sheet__in"><header><h2>{title}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={() => ref.current?.close()}><Icon n="close" /></button></header>{children}</div>
  </dialog>;
}
export const copyText = async (text: string) => { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } };
export const Bar = ({ value, label }: { value: number; label: string }) => <div className="bar" role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: value + '%' }} /></div>;
export const Ring = ({ value, children }: { value: number; children: ReactNode }) => <span className="ring"><svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19" />{value > 0 && <circle cx="22" cy="22" r="19" pathLength="100" strokeDasharray={`${Math.max(value, 1.5)} 100`} />}</svg><b>{children}</b></span>;
