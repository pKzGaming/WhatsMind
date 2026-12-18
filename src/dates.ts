export type CalendarDate = {
  day: number;
  month: number;
  year: number;
};

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function parseDayMonthYear(value: string): CalendarDate | null {
  const match = value.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!match) return null;
  return validDate(Number(match[3]), Number(match[2]), Number(match[1]));
}

export function parseIsoDate(value: string): CalendarDate | null {
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return validDate(Number(match[1]), Number(match[2]), Number(match[3]));
}

function validDate(year: number, month: number, day: number): CalendarDate | null {
  if (year < 1900 || year > 2100) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return { day, month, year };
}

export function formatDayMonthYear(date: CalendarDate): string {
  return `${pad(date.day)}.${pad(date.month)}.${date.year}`;
}

export function toIsoDate(date: CalendarDate): string {
  return `${date.year}-${pad(date.month)}-${pad(date.day)}`;
}

export function normalizeBirthDate(value: string): string {
  const parsed = parseDayMonthYear(value);
  return parsed ? formatDayMonthYear(parsed) : '';
}

export function ageFromBirthDate(value: string, now = new Date()): number | null {
  const parsed = parseDayMonthYear(value) ?? parseIsoDate(value);
  if (!parsed) return null;
  let age = now.getFullYear() - parsed.year;
  const month = now.getMonth() + 1;
  const day = now.getDate();
  if (month < parsed.month || (month === parsed.month && day < parsed.day)) age -= 1;
  if (age < 0 || age > 130) return null;
  return age;
}

export function findDateInText(text: string): { date: string; isoDate: string } | null {
  const german = text.match(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/);
  if (german) {
    const parsed = validDate(Number(german[3]), Number(german[2]), Number(german[1]));
    if (parsed) return { date: formatDayMonthYear(parsed), isoDate: toIsoDate(parsed) };
  }
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) {
    const parsed = validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    if (parsed) return { date: formatDayMonthYear(parsed), isoDate: toIsoDate(parsed) };
  }
  return null;
}

export function eventDates(date: string, isoDate: string, text: string): { date: string; isoDate: string } {
  const fromIso = parseIsoDate(isoDate);
  if (fromIso) return { date: formatDayMonthYear(fromIso), isoDate: toIsoDate(fromIso) };
  const fromDate = parseDayMonthYear(date);
  if (fromDate) return { date: formatDayMonthYear(fromDate), isoDate: toIsoDate(fromDate) };
  return findDateInText(text) ?? { date: '', isoDate: '' };
}

export function stripLeadingDate(text: string): string {
  const stripped = text.replace(/^(\d{1,2}\.\d{1,2}\.\d{4}|\d{4}-\d{2}-\d{2})\s*[:\-–]?\s*/, '').trim();
  return stripped || text.trim();
}
