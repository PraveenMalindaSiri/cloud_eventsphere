import { eventTime } from '../lib/eventTime';
export function OwnedEventDates({
  startsAt,
  createdAt,
}: {
  startsAt?: string;
  createdAt?: string;
}) {
  return (
    <>
      {(
        [
          ['Event starts', startsAt],
          ['Created', createdAt],
        ] as const
      ).map(([label, value]) => (
        <span
          key={label}
          title={value && eventTime(value) ? `Exact UTC: ${value}` : undefined}
        >
          {label}: {eventTime(value) ?? 'Time unavailable'}
        </span>
      ))}
    </>
  );
}
