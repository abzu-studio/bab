import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import '@fontsource/doto/700.css';
import '@fontsource/doto/900.css';
import './styles.css';
import { Person } from './Person';
import { SharedTicket, TakeTicket } from './Pass';
import { applyEd, Wordmark } from './brand';
import { Holo } from './Holo';
import { identityBackdrop } from './identities';
import { useTheme } from './theme';
import { useLang } from './i18n';

/** A part of the page that loads when it is needed. If it cannot (a release replaced it while this page
 *  was open), the page reloads once to get the new one. */
function load<T>(get: () => Promise<T>): Promise<T> {
  const KEY = 'bab-reload';
  const flag = (v?: string) => { try { if (v === undefined) sessionStorage.removeItem(KEY); else sessionStorage.setItem(KEY, v); return true; } catch { return false; } };
  return get().then(m => { flag(); return m; }, e => {
    let tried = true;
    try { tried = sessionStorage.getItem(KEY) === '1'; } catch { /* no storage: do not loop */ }
    if (!tried && flag('1')) { location.reload(); return new Promise<T>(() => undefined); }
    throw e;
  });
}
// the admin and the door's panel (with the camera reader) are only downloaded by those who open them
const Admin = lazy(() => load(() => import('./Admin')).then(m => ({ default: m.Admin })));
const mark = <div className="center"><Wordmark height={36} boot /></div>;

// /panel (or /dashboard) → the door's control panel · /admin → everything else · /t/<enlace> → one person's tickets
// /s/<enlace> → a shared ticket · /r/<enlace> → a ticket being passed on · anything else → just the mark
/** Behind everything: the workspace's page background, Bâb's own (Holo.tsx) or a client's when Abzu Studio gave it one. */
const BACKDROPS = new Map<string, ReturnType<typeof lazy>>();
function Backdrop() {
  const t = useTheme(), get = t ? identityBackdrop(t) : undefined;
  if (!t || !get) return <Holo page={t ?? 'tablero'} />;
  if (!BACKDROPS.has(t)) BACKDROPS.set(t, lazy(() => load(get)));
  const Own = BACKDROPS.get(t)!;
  return <Suspense fallback={null}><Own /></Suspense>;
}

function Root() {
  useLang(); // a language change re-renders the whole page
  const path = location.pathname.replace(/\/+$/, '');
  const t = path.match(/^\/t\/([\w-]{16,})$/);
  if (t) return <Person token={t[1]} />;
  // a ticket someone shared (/s/…) or is passing on (/r/…)
  const x = path.match(/^\/(s|r)\/([\w-]{16,})$/);
  if (x) return x[1] === 's' ? <SharedTicket token={x[2]} /> : <TakeTicket token={x[2]} />;
  if (path === '/admin') return <Suspense fallback={mark}><Admin mode="full" /></Suspense>;
  if (/^\/(panel|dashboard)$/.test(path)) return <Suspense fallback={mark}><Admin mode="door" /></Suspense>;
  return mark;
}

applyEd();
// the page opens even when the server is down (see src/sw.js); https or localhost only
if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => undefined));
createRoot(document.getElementById('root')!).render(<StrictMode><Backdrop /><Root /></StrictMode>);
