/**
 * Formats any Date or ISO timestamp strictly as "YYYY-MM-DD hh:mm AM/PM"
 * in the Asia/Colombo (+05:30) timezone.
 *
 * Example: "2026-10-31 09:36 AM", "2026-10-28 12:00 PM".
 */
export function formatColomboDateTime(input?: string | Date | null): string {
  if (!input) return '-';
  const d = input instanceof Date ? input : new Date(input);
  if (isNaN(d.getTime())) return '-';

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(d);

  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value || '';

  const yyyy = getPart('year');
  const mm = getPart('month');
  const dd = getPart('day');
  const hh = getPart('hour').padStart(2, '0');
  const min = getPart('minute').padStart(2, '0');
  const dayPeriod = getPart('dayPeriod').toUpperCase() || 'AM';

  return `${yyyy}-${mm}-${dd} ${hh}:${min} ${dayPeriod}`;
}

/**
 * Formats any Date or ISO timestamp strictly as "YYYY-MM-DD" in Asia/Colombo (+05:30).
 */
export function formatColomboYMD(input?: string | Date | null): string {
  if (!input) return '-';
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  const d = input instanceof Date ? input : new Date(input);
  if (isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}
