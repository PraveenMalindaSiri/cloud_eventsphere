/** Canonical API instants only; never substitute the current time. */
export function eventTime(
  value: unknown,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
  )
    return undefined;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== value)
    return undefined;
  return (
    new Intl.DateTimeFormat('en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone,
    }).format(date) + ` (${timeZone})`
  );
}
