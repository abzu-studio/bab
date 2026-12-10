import { useCallback, useRef, useState } from 'react';

export function useToast() {
  const [t, setT] = useState<{ msg: string; bad?: boolean; on: boolean }>({ msg: '', on: false });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((msg: string, bad = false) => {
    setT({ msg, bad, on: true });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setT(x => ({ ...x, on: false })), bad ? 4200 : 2400);
  }, []);
  // a strip of black plate with a pilot: gold when it went well, raspberry when it did not
  const node = <div className={`toast${t.on ? ' on' : ''}${t.bad ? ' bad' : ''}`} role="status" aria-live="polite"><i className="led" /><span>{t.msg}</span></div>;
  return [node, show] as const;
}
