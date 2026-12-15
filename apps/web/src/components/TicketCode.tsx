import QRCode from 'qrcode';
import {
  encodeTicketQr,
  ticketIdentity,
  type TicketIdentity,
} from '../lib/ticketQr';
export function TicketQr({
  value,
  sequence,
}: {
  value: TicketIdentity;
  sequence: number;
}) {
  if (!ticketIdentity(value))
    return <p>QR unavailable. Use the readable ticket reference.</p>;
  const { modules } = QRCode.create(encodeTicketQr(value), {
    errorCorrectionLevel: 'M',
  });
  const cells: string[] = [];
  for (let y = 0; y < modules.size; y++)
    for (let x = 0; x < modules.size; x++)
      if (modules.get(y, x)) cells.push(`M${x + 4},${y + 4}h1v1h-1z`);
  return (
    <svg
      className="ticket-qr"
      role="img"
      aria-label={`QR identifiers for place ${sequence}; staff validation required`}
      viewBox={`0 0 ${modules.size + 8} ${modules.size + 8}`}
      shapeRendering="crispEdges"
    >
      <rect width="100%" height="100%" fill="white" />
      <path d={cells.join('')} fill="black" />
    </svg>
  );
}
