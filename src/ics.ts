// An entry for the user's calendar as a file (iCalendar, RFC 5545). Made in the browser; nothing is sent anywhere.
import { dateFromDays } from './astro/time';

export interface Entry {
  /** The same thing saved twice stays one entry. */
  uid: string;
  /** Days since J2000. */
  from: number;
  to: number;
  title: string;
  text: string;
  url?: string;
  /** Reminder so many minutes before. */
  remind?: number;
}

const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z';
const plain = (s: string) => s.replace(/[\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');

/** Lines of at most 75 bytes; the next one begins with a space. Never through the middle of a letter. */
function fold(line: string): string {
  const out: string[] = [], size = (s: string) => new TextEncoder().encode(s).length;
  let now = '';
  for (const c of line) {
    if (size(now) + size(c) > 75) {
      out.push(now);
      now = ' ';
    }
    now += c;
  }
  return [...out, now].join('\r\n');
}

export function calendarFile(e: Entry, made = Date.now()): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//felsspat//solar-system//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${plain(e.uid)}@felsspat.github.io`, `DTSTAMP:${stamp(made)}`, `DTSTART:${stamp(dateFromDays(e.from))}`, `DTEND:${stamp(dateFromDays(e.to))}`,
    `SUMMARY:${plain(e.title)}`, `DESCRIPTION:${plain(e.text)}`, ...(e.url ? [`URL:${e.url}`] : []), 'TRANSP:TRANSPARENT',
    ...(e.remind ? ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${plain(e.title)}`, `TRIGGER:-PT${Math.round(e.remind)}M`, 'END:VALARM'] : []),
    'END:VEVENT', 'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}

/** Hands the entry to the browser as a file; phones and computers open it with their calendar. */
export function saveEntry(e: Entry) {
  const url = URL.createObjectURL(new Blob([calendarFile(e)], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${e.uid.replace(/[^\w-]+/g, '-')}.ics`;
  (document.querySelector('dialog[open]') ?? document.body).append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60e3);
}
