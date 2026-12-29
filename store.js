// Dziennik leży w localStorage jako jeden dokument. Zapis podmienia go w całości albo wcale,
// więc przerwany zapis nie zostawia połowy danych.
// Origin mmanaj.github.io jest wspólny dla wszystkich stron konta, stąd prefiks w kluczach.
import { isDay } from './dates.js?v=3e1a4e9cda';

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

/** Rzuca błąd, gdy danych nie da się odczytać. Nigdy nie zwraca wtedy pustego dziennika. */
export function readJournal() {
  const raw = localStorage.getItem(KEY);
  if (raw === null) return { format: FORMAT, version: VERSION, lastCopyAt: null, dirty: false, decisions: [] };
  const data = JSON.parse(raw);
  if (!data || data.format !== FORMAT || data.version !== VERSION || !areDecisions(data.decisions) ||
    !(data.lastCopyAt === null || isInstant(data.lastCopyAt)) || typeof data.dirty !== 'boolean') {
    throw new Error('Nieznana postać danych');
  }
  return data;
}

// Każda zmiana wychodzi od świeżo odczytanych danych, więc błąd odczytu blokuje też zapis.
function change(edit) {
  const journal = readJournal();
  edit(journal);
  localStorage.setItem(KEY, JSON.stringify(journal));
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

export const restoreCopy = ({ exportedAt, decisions }) => change(journal => {
  if (journal.decisions.length) throw new Error('Dziennik nie jest pusty');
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
