import { useEffect, useRef, useState } from 'react';
import { createCamera } from '../lib/camera';
import type { TicketIdentity } from '../lib/ticketQr';
export function TicketScanner({
  disabled,
  onScan,
}: {
  disabled: boolean;
  onScan(value: TicketIdentity): void;
}) {
  const video = useRef<HTMLVideoElement>(null),
    camera = useRef<ReturnType<typeof createCamera<MediaStream>> | null>(null);
  const eligible = useRef(!disabled),
    callback = useRef(onScan);
  const [message, setMessage] = useState(
      'Camera off. Manual entry is always available.',
    ),
    [active, setActive] = useState(false);
  useEffect(() => {
    eligible.current = !disabled;
    callback.current = onScan;
    if (disabled) {
      camera.current?.stop();
    }
  }, [disabled, onScan]);
  useEffect(() => {
    const canvas = document.createElement('canvas');
    const controller = createCamera({
      acquire: async () => {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
          throw new Error();
        return navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' } },
        });
      },
      attach: async (stream) => {
        const v = video.current;
        if (!v) throw new Error();
        v.srcObject = stream;
        await v.play();
      },
      detach: () => {
        const v = video.current;
        if (v) {
          v.pause();
          v.srcObject = null;
        }
        setActive(false);
      },
      decode: async () => {
        const v = video.current;
        if (!v || v.readyState < 2 || !v.videoWidth) return;
        const ratio = Math.min(1, 640 / v.videoWidth, 480 / v.videoHeight);
        canvas.width = Math.round(v.videoWidth * ratio);
        canvas.height = Math.round(v.videoHeight * ratio);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error();
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        const { default: jsQR } = await import('jsqr');
        return jsQR(
          ctx.getImageData(0, 0, canvas.width, canvas.height).data,
          canvas.width,
          canvas.height,
        )?.data;
      },
      schedule: (fn) => window.setTimeout(fn, 200),
      cancel: (id) => window.clearTimeout(id as number),
      eligible: () => eligible.current && !document.hidden,
      status: setMessage,
      scanned: (value) => {
        callback.current(value);
        video.current
          ?.closest('section')
          ?.querySelector<HTMLInputElement>('input')
          ?.focus();
      },
    });
    camera.current = controller;
    const hide = () => {
      if (document.hidden) {
        controller.stop();
        setMessage(
          'Camera stopped while page was hidden. Start again when ready.',
        );
      }
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      controller.dispose();
      camera.current = null;
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);
  return (
    <div className="scanner">
      <div className="action-row">
        <button
          type="button"
          className="secondary"
          disabled={disabled || active}
          onClick={() => {
            setActive(true);
            void camera.current?.start().finally(() => {
              if (!video.current?.srcObject) setActive(false);
            });
          }}
        >
          Scan ticket
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            camera.current?.stop();
            setActive(false);
            setMessage('Camera stopped. Not admitted.');
          }}
        >
          Stop / Cancel camera
        </button>
      </div>
      <p role="status">{message}</p>
      <video
        ref={video}
        muted
        playsInline
        aria-label="Live ticket camera preview"
        hidden={!active}
      />
      <p className="field-help">
        Video only, decoded on this device. No recording or upload. A scan fills
        identifiers; select Validate new entry to request admission.
      </p>
    </div>
  );
}
