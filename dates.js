// Terminy to lokalne daty telefonu w postaci 'RRRR-MM-DD', więc można je porównywać jak tekst.
const pad = n => String(n).padStart(2, '0');
export const toDay = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const today = () => toDay(new Date());

const parse = day => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export function addDays(count, day = today()) {
  const date = parse(day);
  date.setDate(date.getDate() + count);
  return toDay(date);
}

// Gdy docelowy miesiąc nie ma danego dnia, wypada w jego ostatnim dniu.
export function addMonths(count, day = today()) {
  const date = parse(day);
  const last = new Date(date.getFullYear(), date.getMonth() + count + 1, 0);
  return toDay(new Date(last.getFullYear(), last.getMonth(), Math.min(date.getDate(), last.getDate())));
}

export const isDay = value =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && toDay(parse(value)) === value;

export const longDate = day => parse(day).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });
export const shortDate = day => parse(day).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' });

// Chwila zapisana w UTC, pokazywana jako lokalny dzień.
export const dayOf = instant => toDay(new Date(instant));
