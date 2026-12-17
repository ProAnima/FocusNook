// The person's clock as the client sent it (UserTurnRequest.localTime / utcOffset):
// the server has no other source of their time zone.

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const OFFSET = /^[+-](\d{2}):(\d{2})$/;

export type LocalClock = {
  readonly date: string;
  readonly time: string;
  readonly weekday: string;
  readonly utcOffset: string;
};

/** Null for a date that does not exist (2026-02-30) or a malformed value. */
export function localClock(localTime: string, utcOffset: string): LocalClock | null {
  const m = LOCAL.exec(localTime);
  const o = OFFSET.exec(utcOffset);
  if (!m || !o) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(Date.UTC(year, month - 1, day));
  if (at.getUTCFullYear() !== year || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day) return null;
  if (Number(m[4]) > 23 || Number(m[5]) > 59 || Number(o[1]) > 14 || Number(o[2]) > 59) return null;
  return { date: localTime.slice(0, 10), time: localTime.slice(11), weekday: WEEKDAYS[at.getUTCDay()]!, utcOffset };
}

/** A conversation title from the first words: one line, at most 60 characters. */
export function titleFrom(text: string): string {
  const line = text.replace(/\s+/gu, ' ').trim();
  return line.length <= 60 ? line : `${line.slice(0, 59)}…`;
}
