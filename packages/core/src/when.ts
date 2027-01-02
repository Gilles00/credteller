// A moment as people read it, by the clock in Kampala wherever the phone is (docs/architecture/database.md).
const part = (options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kampala', ...options });
const TIME = part({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const FOR_A_FILE = part({
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
const PARTS = part({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

function dayOf(moment: Date): { day: string; year: string } {
  const found = Object.fromEntries(PARTS.formatToParts(moment).map(({ type, value }) => [type, value]));
  // Some browsers write Sept.
  const month = (found.month ?? '').slice(0, 3);
  return { day: `${found.weekday ?? ''} ${found.day ?? ''} ${month}`, year: found.year ?? '' };
}

/** "Mon 16 Nov 2026" */
export function day(moment: string): string {
  const then = dayOf(new Date(moment));
  return `${then.day} ${then.year}`;
}

/** "Today, 07:58", "Sat 19 Dec, 16:40", and with the year when it is another one: "Fri 19 Dec 2025, 16:40". */
export function dayAndTime(moment: string, now = new Date()): string {
  const when = new Date(moment);
  const [then, today] = [dayOf(when), dayOf(now)];
  const sameYear = then.year === today.year;
  const time = TIME.format(when);
  if (sameYear && then.day === today.day) return `Today, ${time}`;
  return `${then.day}${sameYear ? '' : ` ${then.year}`}, ${time}`;
}

/** "2026-12-19 16:40:05", which a spreadsheet can sort. By the clock in Kampala, as on the pages. */
export function forAFile(moment: string): string {
  const found = Object.fromEntries(FOR_A_FILE.formatToParts(new Date(moment)).map(({ type, value }) => [type, value]));
  const { year = '', month = '', day: date = '', hour = '', minute = '', second = '' } = found;
  return `${year}-${month}-${date} ${hour}:${minute}:${second}`;
}
