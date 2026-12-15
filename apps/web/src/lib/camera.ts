import { decodeTicketQr, type TicketIdentity } from './ticketQr';
type Stream = { getTracks(): { stop(): void }[] };
/** Owns only media/decoding. It has no entry API or operation-key dependency. */
export function createCamera<S extends Stream>(io: {
  acquire(): Promise<S>;
  attach(stream: S): Promise<void>;
  detach(): void;
  decode(): Promise<string | undefined>;
  schedule(fn: () => void): unknown;
  cancel(id: unknown): void;
  eligible(): boolean;
  status(message: string): void;
  scanned(value: TicketIdentity): void;
}) {
  let epoch = 0,
    pending = false,
    disposed = false,
    stream: S | undefined,
    timer: unknown;
  function stop() {
    epoch++;
    if (timer !== undefined) io.cancel(timer);
    timer = undefined;
    stream?.getTracks().forEach((t) => t.stop());
    stream = undefined;
    io.detach();
  }
  async function start() {
    if (disposed || pending || stream || !io.eligible()) return;
    pending = true;
    const current = ++epoch;
    const alive = () => !disposed && epoch === current && io.eligible();
    io.status('Waiting for camera permission. Cancel remains available.');
    try {
      const acquired = await io.acquire();
      if (!alive()) {
        acquired.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = acquired;
      await io.attach(acquired);
      if (!alive()) {
        stop();
        return;
      }
      io.status('Camera active. Show one individual ticket QR.');
      const frame = async () => {
        if (!alive()) {
          stop();
          return;
        }
        try {
          const text = await io.decode();
          if (!alive()) return;
          if (text) {
            const value = decodeTicketQr(text);
            if (value) {
              stop();
              io.scanned(value);
              io.status('Scanned — not yet admitted');
              return;
            }
            io.status(
              'Not an EventSphere individual ticket QR. Manual entry remains available.',
            );
          }
          timer = io.schedule(() => void frame());
        } catch {
          if (alive()) {
            stop();
            io.status('Camera could not read frames. Use manual entry.');
          }
        }
      };
      timer = io.schedule(() => void frame());
    } catch {
      if (alive()) {
        stop();
        io.status('Camera unavailable or permission denied. Use manual entry.');
      }
    } finally {
      pending = false;
    }
  }
  return {
    start,
    stop,
    dispose() {
      disposed = true;
      stop();
    },
    get pending() {
      return pending;
    },
  };
}
