// Camera QR reader for the admin side. Reads every frame with jsQR (works in every browser),
// and reports each ticket code once; the same code is ignored for a few seconds.
import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { normCode } from './redeem';
import { L } from './i18n';

export function Scanner({ onCode, big = false }: { onCode: (code: string) => void; big?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  const track = useRef<MediaStreamTrack | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null); // null: this camera has no light
  const last = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const cb = useRef(onCode);
  cb.current = onCode;

  useEffect(() => {
    let stream: MediaStream | undefined, raf = 0, stopped = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setErr(L('Este navegador no deja usar la cámara aquí. Abre la web con https o en localhost.', 'This browser does not allow the camera here. Open the site over https or on localhost.')); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      } catch (e) {
        setErr((e as Error).name === 'NotAllowedError' ? L('No hay permiso para la cámara. Actívalo en el navegador y vuelve a abrirla.', 'No permission for the camera. Allow it in the browser and open it again.') : L('No se encontró ninguna cámara.', 'No camera found.'));
        return;
      }
      if (stopped) { stream.getTracks().forEach(t => t.stop()); return; }
      const v = video.current!;
      v.srcObject = stream;
      // dark venues: phones that have a flash let the camera turn it on
      const tr = stream.getVideoTracks()[0];
      track.current = tr ?? null;
      const caps = (tr?.getCapabilities?.() ?? {}) as { torch?: boolean };
      if (caps.torch) setTorch(false);
      await v.play().catch(() => undefined);
      const tick = () => {
        if (stopped) return;
        if (v.readyState >= 2 && v.videoWidth) {
          const scale = Math.min(1, 640 / v.videoWidth);
          canvas.width = Math.round(v.videoWidth * scale);
          canvas.height = Math.round(v.videoHeight * scale);
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
          if (hit?.data) {
            const code = normCode(hit.data);
            const now = Date.now();
            if (code !== last.current.code || now - last.current.at > 3500) {
              last.current = { code, at: now };
              cb.current(code);
            } else last.current.at = now;
          }
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    })();
    return () => { stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach(t => t.stop()); };
  }, []);

  return (
    <div className={`scan${big ? ' big' : ''}`}>
      <video ref={video} playsInline muted aria-label={L('Cámara', 'Camera')} />
      {torch !== null && <button type="button" className={`scan-torch${torch ? ' on' : ''}`} aria-pressed={torch} aria-label={L('Linterna', 'Torch')}
        onClick={() => { const n = !torch; track.current?.applyConstraints({ advanced: [{ torch: n } as MediaTrackConstraintSet] }).then(() => setTorch(n)).catch(() => setTorch(null)); }}>
        <span className="led" />{L('Luz', 'Light')}</button>}
      <i className="c tl" /><i className="c tr" /><i className="c bl" /><i className="c br" /><i className="sweep" />
      {err && <div className="scan-err" role="alert">{err}</div>}
    </div>
  );
}
