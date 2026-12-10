import { EN_ERR, getLang, L } from './i18n';

// Talks to the server. Every write carries X-Bab: 1 (the server refuses writes without it).
export class ApiError extends Error {
  /** `data`: the whole answer, for what the message alone does not say (a wrong PIN's tries left). */
  constructor(public status: number, public code: string, message: string, public data: Record<string, unknown> = {}) {
    super(getLang() === 'en' ? (status === 403 && code === 'role' ? 'Your account cannot do that.' : EN_ERR[code] ?? message) : message);
  }
}

/** The workspace Abzu Studio's accounts are looking at (the server ignores it for everyone else). */
const WS_KEY = 'bab-ws';
export const getWs = () => { try { return localStorage.getItem(WS_KEY) ?? ''; } catch { return ''; } };
export const setWs = (id: string) => { try { localStorage.setItem(WS_KEY, id); } catch { /* no storage */ } };

/** A server that hangs counts as down after `wait` ms, so the door never stands waiting with a guest in front. */
export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; wait?: number } = {}): Promise<T> {
  let res: Response;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), opts.wait ?? 8000);
  try {
    res = await fetch(path, {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: { ...(path.startsWith('/api/admin/') && getWs() ? { 'X-Bab-Ws': getWs() } : {}), ...(opts.method && opts.method !== 'GET' ? { 'X-Bab': '1', 'Content-Type': 'application/json' } : {}) },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: stop.signal,
    });
  } catch {
    throw new ApiError(0, 'offline', L('Sin conexión. Se reintentará solo.', 'No connection. It will retry on its own.'));
  } finally { clearTimeout(timer); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || 'error', data.message || 'Algo falló. Vuelve a intentarlo.', data);
  return data as T;
}

const MES_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MES_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const mes = (i: number) => (getLang() === 'en' ? MES_EN : MES_ES)[i];
export const fDate = (d: string) => { if (!d) return '—'; const [y, m, dd] = d.split('-'); return `${+dd} ${mes(+m - 1)} ${y}`; };
export const fWhen = (iso: string) => { const d = new Date(iso); return `${d.getDate()} ${mes(d.getMonth())} · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const hhmm = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const pad4 = (n: number) => String(n).padStart(4, '0');

/** Polls `fn` every `ms` while the page is visible, and right away when it comes back. */
export function poll(fn: () => Promise<void>, ms: number): () => void {
  let stop = false, timer: ReturnType<typeof setTimeout> | undefined;
  const tick = async () => {
    clearTimeout(timer);
    if (stop) return;
    if (document.visibilityState === 'visible') { try { await fn(); } catch { /* shown by caller */ } }
    if (!stop) timer = setTimeout(tick, ms);
  };
  const onVis = () => { if (document.visibilityState === 'visible') tick(); };
  document.addEventListener('visibilitychange', onVis);
  tick();
  return () => { stop = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVis); };
}

/** The phone's own share sheet (WhatsApp, Messages, mail…); where there is none, the text is copied. */
export async function share(text: string): Promise<'shared' | 'copied' | 'no'> {
  if (navigator.share) {
    try { await navigator.share({ text }); return 'shared'; } catch (e) { if ((e as Error).name === 'AbortError') return 'no'; }
  }
  return (await copy(text)) ? 'copied' : 'no';
}

/** The night an instant belongs to: until 06:00 it is still the night before (a party at 23:00 runs past midnight). */
export const nightOf = (ms: number) => new Date(ms - 6 * 3600_000).toLocaleDateString('sv');
/** An event's start on this device's clock (the door and the guests are where the event is). */
export const evAt = (e: { date: string; time: string }) => Date.parse(`${e.date}T${e.time || '00:00'}`);

export async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
