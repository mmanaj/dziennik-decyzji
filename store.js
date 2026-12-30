// Dziennik leży w localStorage jako jeden dokument. Zapis podmienia go w całości albo wcale,
// więc przerwany zapis nie zostawia połowy danych.
// Origin mmanaj.github.io jest wspólny dla wszystkich stron konta, stąd prefiks w kluczach.
import { isDay } from './dates.js?v=aa0070feb0';

const KEY = 'dziennik-decyzji:dane';
const DRAFT_KEY = 'dziennik-decyzji:szkic';
const BROWSER_KEY = 'dziennik-decyzji:w-przegladarce';

export const FORMAT = 'dziennik-decyzji';
export const VERSION = 1;

const isText = value => typeof value === 'string';
const isFilled = value => isText(value) && value.trim() !== '';
export const isInstant = value => isText(value) && /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value));
const isDayOrNone = value => value === null || isDay(value);

const isReview = r => !!r && isDay(r.on) && (r.result === 'upheld' || r.result === 'outdated') && isDayOrNone(r.returnOn);
const isDecision = d => !!d && isFilled(d.id) && isFilled(d.what) && isFilled(d.why) && isText(d.rejected) &&
  isInstant(d.savedAt) && isDayOrNone(d.returnOn) && typeof d.outdated === 'boolean' &&
  Array.isArray(d.reviews) && d.reviews.every(isReview);

export const areDecisions = list =>
  Array.isArray(list) && list.every(isDecision) && new Set(list.map(d => d.id)).size === list.length;

/**
 * Rzuca błąd, gdy nie da się odczytać całego dokumentu. Nigdy nie zwraca wtedy pustego dziennika.
 * Uszkodzone wpisy trafiają do `unreadable` w niezmienionej postaci, żeby nie odcinały pozostałych.
 */
export function readJournal() {
  const raw = localStorage.getItem(KEY);
  if (raw === null) return { format: FORMAT, version: VERSION, lastCopyAt: null, dirty: false, decisions: [], unreadable: [] };
  const data = JSON.parse(raw);
  if (!data || data.format !== FORMAT || data.version !== VERSION || !Array.isArray(data.decisions)) {
    throw new Error('Nieznana postać danych');
  }
  const decisions = [], unreadable = [], ids = new Set();
  for (const entry of data.decisions) {
    if (isDecision(entry) && !ids.has(entry.id)) { decisions.push(entry); ids.add(entry.id); }
    else unreadable.push(entry);
  }
  return {
    ...data, decisions, unreadable,
    // Zła data kopii nie może odciąć decyzji. Bez niej aplikacja najwyżej przypomni o kopii.
    lastCopyAt: isInstant(data.lastCopyAt) ? data.lastCopyAt : null,
    dirty: typeof data.dirty === 'boolean' ? data.dirty : true
  };
}

// Każda zmiana wychodzi od świeżo odczytanych danych, więc błąd odczytu blokuje też zapis.
// Zapisać można tylko to, co da się potem odczytać. Uszkodzone wpisy wracają na dysk bez zmian.
function change(edit) {
  const { unreadable, ...journal } = readJournal();
  edit(journal, unreadable);
  if (!areDecisions(journal.decisions) || !(journal.lastCopyAt === null || isInstant(journal.lastCopyAt))) {
    throw new Error('Tych danych nie dałoby się odczytać');
  }
  localStorage.setItem(KEY, JSON.stringify({ ...journal, decisions: [...journal.decisions, ...unreadable] }));
}

function changeDecision(id, edit) {
  change(journal => {
    const decision = journal.decisions.find(d => d.id === id);
    if (!decision || decision.outdated) throw new Error('Nie ma takiej decyzji');
    edit(decision);
    journal.dirty = true;
  });
}

const newId = () => crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const addDecision = ({ what, why, rejected, returnOn }) => change(journal => {
  journal.decisions.push({
    id: newId(), what, why, rejected, savedAt: new Date().toISOString(), returnOn, outdated: false, reviews: []
  });
  journal.dirty = true;
});

export const editDecision = (id, { what, why, rejected, returnOn }) =>
  changeDecision(id, decision => Object.assign(decision, { what, why, rejected, returnOn }));

export const upholdDecision = (id, on, returnOn) => changeDecision(id, decision => {
  decision.reviews.push({ on, result: 'upheld', returnOn: decision.returnOn });
  decision.returnOn = returnOn;
});

export const outdateDecision = (id, on) => changeDecision(id, decision => {
  decision.reviews.push({ on, result: 'outdated', returnOn: decision.returnOn });
  decision.outdated = true;
});

export const deleteDecision = id => change(journal => {
  journal.decisions = journal.decisions.filter(d => d.id !== id);
  journal.dirty = true;
});

export const markCopied = (at, copied) => change(journal => {
  journal.lastCopyAt = at;
  journal.dirty = JSON.stringify(journal.decisions) !== JSON.stringify(copied);
});

export const restoreCopy = ({ exportedAt, decisions, unreadable }) => change((journal, kept) => {
  if (journal.decisions.length) throw new Error('Dziennik nie jest pusty');
  const known = new Set(kept.map(entry => JSON.stringify(entry)));
  kept.push(...unreadable.filter(entry => !known.has(JSON.stringify(entry))));
  Object.assign(journal, { lastCopyAt: exportedAt, dirty: false, decisions });
});

// Szkic i wybór przeglądarki są pomocnicze: ich błąd nie może przerwać pracy.
export function readDraft() {
  try {
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY));
    return draft && ['what', 'why', 'rejected', 'term', 'date'].every(k => isText(draft[k])) ? draft : null;
  } catch { return null; }
}
export function writeDraft(draft) {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  } catch { /* tekst nadal jest na ekranie */ }
}
export function staysInBrowser() {
  try { return localStorage.getItem(BROWSER_KEY) !== null; } catch { return true; }
}
export function stayInBrowser() {
  try { localStorage.setItem(BROWSER_KEY, '1'); } catch { /* instrukcja pokaże się ponownie */ }
}
