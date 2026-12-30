import { T } from './texts.js?v=aa0070feb0';
import { icon } from './icons.js?v=aa0070feb0';
import { addDays, addMonths, dayOf, isDay, longDate, shortDate, today } from './dates.js?v=aa0070feb0';
import * as store from './store.js?v=aa0070feb0';
import { canShareCopy, exportCopy, parseCopy } from './backup.js?v=aa0070feb0';
import { keepAboveKeyboard } from './keyboard.js?v=aa0070feb0';
import { updateIfNewer } from './update.js?v=aa0070feb0';

const app = document.getElementById('app');
const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

// ---------- stan ----------
let journal = null;       // null oznacza, że danych nie udało się odczytać
let screen = 'list';      // install | list | form | details | uphold | backup
let decisionId = null;
let form = null;          // { what, why, rejected, term, date }
let initialForm = '';
let errors = {};
let shownDay = today();
let listScroll = 0;
let pendingCopy = null;   // kopia czekająca na potwierdzenie
let viaShare = false;
let exporting = false;
let lastSave = null;      // miejsce i czas dotknięcia, które zapisało

const DEFAULT_TERM = { form: 'w2', uphold: 'm3' };
const blankForm = term => ({ what: '', why: '', rejected: '', term, date: '' });
const current = () => journal?.decisions.find(d => d.id === decisionId);
const isDue = d => !d.outdated && d.returnOn !== null && d.returnOn <= today();

function load() {
  try { journal = store.readJournal(); } catch { journal = null; }
}

// 5.6: 7 dni od ostatniej kopii, a bez żadnej kopii od pierwszego zapisu.
function needsCopy() {
  if (!journal.decisions.length || !journal.dirty) return false;
  const since = journal.lastCopyAt ?? journal.decisions.map(d => d.savedAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  return dayOf(since) <= addDays(-7);
}

const nothingToCopy = () => !(journal.decisions.length + journal.unreadable.length);

// ---------- fragmenty widoku ----------
const escape = text => String(text).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const button = (action, label, kind = '', image = '') =>
  `<button type="button" class="btn ${kind}" data-action="${action}">${image && icon(image)}${label}</button>`;
const link = (action, label, kind = '', image = '') =>
  `<button type="button" class="lnk ${kind}" data-action="${action}">${image && icon(image)}${label}</button>`;
const plural = new Intl.PluralRules('pl');
const count = n => `${n} ${{ one: 'decyzję', few: 'decyzje' }[plural.select(n)] ?? 'decyzji'}`;
// Na ekranie krótka data, dla czytnika ekranu pełna.
const listDate = day => `<span aria-hidden="true">${shortDate(day)}</span><span class="vh">${longDate(day)}</span>`;

const backBar = (title, action = '<span class="spacer"></span>') =>
  `<header class="top">${link('back', T.back, '', 'back')}<h1 tabindex="-1">${title}</h1>${action}</header>`;
const saveBar = title =>
  `<header class="top">${link('cancel', T.cancel)}<h1 tabindex="-1">${title}</h1>${button('save', T.save, 'primary small')}</header>`;
const endSave = () => button('save', T.save, 'primary');
// Puste miejsca na komunikaty są w stronie od początku, żeby czytnik ogłosił ich wypełnienie.
const slot = (id, role) => `<div id="${id}" class="slot" role="${role}"></div>`;
const note = (image, body, kind = '') => `<div class="note ${kind}">${icon(image)}<div>${body}</div></div>`;
const failure = (title, text, action, label = T.retry) =>
  note('warn', `<strong>${title}</strong><p>${text}</p>${link(action, label, 'under')}`, 'error');

function listItem(d) {
  let image = '', term;
  if (d.outdated) [image, term] = ['off', T.sDead];
  else if (d.returnOn === null) term = T.never;
  else if (!isDue(d)) term = T.back2(listDate(d.returnOn));
  else [image, term] = ['due', d.returnOn === today() ? T.dueToday : T.past(listDate(d.returnOn))];
  return `<li><button type="button" class="item" data-action="open" data-id="${escape(d.id)}"><b>${escape(d.what)}</b>
    <span class="meta"><span class="tag">${image && icon(image)}<span>${term}</span></span><span>Zapisano ${listDate(dayOf(d.savedAt))}</span></span></button></li>`;
}

function termDay() {
  switch (form.term) {
    case 'w2': return addDays(14);
    case 'm1': return addMonths(1);
    case 'm3': return addMonths(3);
    case 'own': return isDay(form.date) ? form.date : null;
    case 'keep': return current().returnOn;
    default: return null;
  }
}
function termSummary() {
  if (errors.date) return '';
  const day = termDay();
  if (!day) return form.term === 'own' ? '' : T.hintNo;
  if (form.term === 'keep' && day <= today()) return day === today() ? T.dueToday : T.past(longDate(day));
  return T.hint(longDate(day));
}
const fieldError = name =>
  errors[name] ? `<p class="field-error" id="${name}-error">${icon('warn')}<span>${errors[name]}</span></p>` : '';
const dateField = () => form.term !== 'own' ? '' : `<div class="date"><label for="date">${T.date}</label>
  <p class="help" id="date-help">${T.hDate}</p>
  <input type="date" id="date" required min="${addDays(1)}" max="9999-12-31" value="${form.date}" ${errors.date ? 'aria-invalid="true"' : ''}
    aria-describedby="${errors.date ? 'date-error ' : ''}date-help">${fieldError('date')}</div>`;

function termPicker(legend) {
  const options = ['w2', 'm1', 'm3', 'own', 'never'];
  if (screen === 'form' && current()?.returnOn) options.unshift('keep');
  return `<fieldset><legend>${legend}</legend><div class="chips">${options.map(key =>
    `<label><input type="radio" name="term" value="${key}" ${form.term === key ? 'checked' : ''}>${icon('tick')}${T[key]}</label>`).join('')}</div>
    <div id="date-slot">${dateField()}</div><p class="result" id="term-summary">${termSummary()}</p></fieldset>`;
}

function textField(name, label, help, optional = false) {
  const described = [errors[name] && `${name}-error`, !decisionId && `${name}-help`].filter(Boolean).join(' ');
  return `<div><label for="${name}">${label}${optional ? ` <span class="optional">${T.optional}</span>` : ''}</label>
    ${decisionId ? '' : `<p class="help" id="${name}-help">${help}</p>`}
    <textarea id="${name}" rows="1" ${optional ? '' : 'required'} ${errors[name] ? 'aria-invalid="true"' : ''}
      ${described && `aria-describedby="${described}"`}></textarea>${fieldError(name)}</div>`;
}

// ---------- ekrany ----------
const views = {
  install({ fromBackup }) {
    const heading = fromBackup ? 'h2' : 'h1';
    const steps = [T.i1, T.i2, T.i3, T.i4].map((text, i) => `<li><div>${text}${i ? '' : `<div class="pictures">
      <span role="img" aria-label="Ikona menu: trzy kropki">${icon('dots')}</span>
      <span role="img" aria-label="Ikona udostępniania: kwadrat ze strzałką w górę">${icon('share')}</span></div>`}</div></li>`).join('');
    return `<div class="scr">${fromBackup ? backBar(T.iT) : ''}<div class="yellow stack ${fromBackup ? '' : 'first'}">
      <${heading} class="large" ${fromBackup ? '' : 'tabindex="-1"'}>${T.iH}</${heading}><p>${T.iP}</p><p><strong>${T.iW}</strong></p>
      ${fromBackup && !installed ? `<p><strong>${T.iS}</strong></p>` : ''}</div>
      <div class="pad">${fromBackup && !installed && journal?.decisions.length ? note('info', `<p>${T.iHave}</p>`) : ''}
      <ol class="steps">${steps}</ol>
      ${fromBackup ? '' : `<div class="stack section"><p>${T.iS}</p>${button('continue', T.iGo)}</div>`}</div></div>`;
  },

  list() {
    if (!journal) {
      return `<div class="scr"><header class="top home"><h1 tabindex="-1">${T.app}</h1></header><div class="pad unread">
        <div role="alert" class="stack">${icon('warn')}<h2 class="large">${T.readH}</h2><p>${T.readP}</p><p><strong>${T.readW}</strong></p></div>
        ${button('reread', T.retry, 'primary')}</div></div>`;
    }
    const remind = needsCopy();
    const due = journal.decisions.filter(isDue).sort((a, b) => a.returnOn < b.returnOn ? -1 : a.returnOn > b.returnOn ? 1 : 0);
    const rest = journal.decisions.filter(d => !isDue(d)).reverse().sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt));
    const dueSection = due.length
      ? `<section class="due"><h2 aria-label="${T.due}, ${due.length}">${T.due} (${due.length})</h2><p class="about">${T.dueP}</p><ul>${due.map(listItem).join('')}</ul></section>`
      : `<section class="nothing-due"><h2>${T.due}</h2><p>${T.noDue}</p></section>`;
    const reminder = remind ? `<div class="reminder">${note('info', `<strong>${journal.lastCopyAt ? T.remOH : T.remH}</strong>
      <p>${journal.lastCopyAt ? T.remOP(longDate(dayOf(journal.lastCopyAt))) : T.remP}</p>${link('backup', T.remBtn, 'under')}`)}</div>` : '';
    const damaged = journal.unreadable.length
      ? `<div class="reminder">${note('warn', `<strong>${T.partH(journal.unreadable.length)}</strong><p>${T.partP}</p>`)}</div>` : '';
    const content = journal.decisions.length
      ? dueSection + damaged + reminder + (rest.length ? `<section class="rest"><h2>${T.rest}</h2><ul>${rest.map(listItem).join('')}</ul></section>` : '')
      : `${damaged}<div class="yellow stack"><h2 class="large">${T.emptyH}</h2><p>${T.emptyP}</p></div><div class="pad">${button('backup', T.emptyImp)}</div>`;
    return `<div class="scr"><header class="top home"><h1 tabindex="-1">${T.app}</h1>
      <button type="button" class="lnk" data-action="backup" ${remind ? `aria-label="${T.copyWarn}"` : ''}>${remind ? icon('warn') : ''}${T.copy}</button></header>${content}</div>
      <div class="bottom">${slot('message', 'status')}${button('add', T.add, 'primary', 'plus')}</div>`;
  },

  form: () => `<div class="scr">${saveBar(decisionId ? T.editT : T.newT)}<div class="pad">${slot('problem', 'alert')}${slot('draft', 'status')}
    ${textField('what', T.co, T.hCo)}${textField('why', T.dl, T.hDl)}${termPicker(T.when)}${textField('rejected', T.od, T.hOd, true)}${endSave()}</div></div>`,

  uphold: () => `<div class="scr">${saveBar(T.keepT)}<div class="pad">${slot('problem', 'alert')}
    <p class="subject">${escape(current().what)}</p>${termPicker(T.keepQ)}${endSave()}</div></div>`,

  details() {
    const d = current(), due = isDue(d);
    const [image, status] = d.outdated ? ['off', T.sDead] : due ? ['due', T.sDue] : ['ok', T.sOn];
    const term = d.returnOn === null ? T.never
      : d.returnOn === today() ? T.term(T.today) : due ? T.past(longDate(d.returnOn)) : T.term(longDate(d.returnOn));
    const history = d.reviews.length ? `<ul class="history">${[...d.reviews].reverse().map(r =>
      `<li>${longDate(r.on)}: <strong>${r.result === 'upheld' ? T.rOk : T.rDead}</strong><br>
      <span class="optional">${r.returnOn ? T.was(longDate(r.returnOn)) : T.wasNo}</span></li>`).join('')}</ul>` : `<p>${T.noHist}</p>`;
    return `<div class="scr details">${backBar(T.dT, d.outdated ? undefined : link('edit', T.edit))}<div class="pad">${slot('problem', 'alert')}
      <div class="stack"><p class="tag status">${icon(image)}${status}</p>
      <div><h2>${T.lCo}</h2><p class="what ${d.what.length > 140 ? 'long' : ''}">${escape(d.what)}</p></div></div>
      <div><h2>${T.lDl}</h2><p class="text">${escape(d.why)}</p></div>
      ${d.rejected.trim() ? `<div><h2>${T.lOd}</h2><p class="text">${escape(d.rejected)}</p></div>` : ''}
      <div><p>${T.saved(longDate(dayOf(d.savedAt)))}</p>${d.outdated ? '' : `<p>${term}</p>`}</div>
      ${d.outdated ? note('info', `<p>${T.deadInfo}</p>`) : ''}
      <div><h2>${T.hist}</h2>${history}</div>
      <div class="stack">${!due && !d.outdated ? button('uphold', T.ok) + button('outdate', T.dead) : ''}<div>${link('delete', T.del, 'under danger-text')}</div></div>
      </div></div>${due ? `<div class="question" role="group" aria-labelledby="question"><strong id="question">${T.ask}</strong>
      <div>${button('uphold', T.ok, 'primary')}${button('outdate', T.deadS)}</div></div>` : ''}`;
  },

  backup() {
    const empty = nothingToCopy();
    return `<div class="scr">${backBar(T.bT)}<div class="pad">
      <div class="stack"><div><p><strong>${journal.lastCopyAt ? T.bLast(longDate(dayOf(journal.lastCopyAt))) : T.bNone}</strong></p>
      ${journal.lastCopyAt && journal.dirty ? `<p>${T.bNewer}</p>` : ''}</div><p>${T.bWhere}</p></div>
      <div class="stack section"><h2>${T.bExp}</h2><p>${viaShare ? `${T.bHow} ` : ''}${T.bHow2}</p>${slot('export-problem', 'alert')}${slot('export-done', 'status')}
      <button type="button" class="btn primary" data-action="export" ${empty || exporting ? 'aria-disabled="true"' : ''} ${empty ? 'aria-describedby="no-export"' : ''}>${exporting ? T.bBusy : T.bExp}</button>
      ${empty ? `<p id="no-export">${T.bNoDec}</p>` : ''}<p class="help">${T.bPlain}</p></div>
      <div class="stack section"><h2>${T.bImpH}</h2><p>${T.bImpP}</p>${slot('import-problem', 'alert')}${button('import', T.bImp)}
      <input type="file" id="file" hidden></div>
      <div class="section">${link('install', T.bInst, 'under')}</div></div></div>`;
  }
};

const titles = {
  install: () => T.iT, list: () => '', form: () => decisionId ? T.editT : T.newT,
  uphold: () => T.keepT, details: () => T.dT, backup: () => T.bT
};

// ---------- przechodzenie między ekranami ----------
function render(options = {}) {
  shownDay = today();
  document.title = [titles[screen](), T.app].filter(Boolean).join(' – ');
  app.innerHTML = `<div class="screen">${views[screen](options)}</div>`;
  if (screen !== 'form') return;
  // Przez value, bo HTML gubi pierwszy pusty wiersz pola.
  for (const name of ['what', 'why', 'rejected']) {
    document.getElementById(name).value = form[name];
    grow(document.getElementById(name));
  }
}

function go(next, options = {}) {
  if (screen === 'list') listScroll = app.querySelector('.scr')?.scrollTop ?? 0;
  screen = next;
  errors = {};
  load();
  // Danych nie da się odczytać albo decyzji już nie ma: lista pokaże właściwy stan.
  if ((!journal && next !== 'list') || (['details', 'uphold'].includes(next) && !current())) screen = 'list';
  if (screen === 'list') decisionId = null;
  render(options);
  if (screen === 'form') document.getElementById('what').focus();
  else app.querySelector('h1').focus({ preventScroll: true });
  if (options.message) say('message', `<div class="note dark"><div>${options.message}</div>
    <button type="button" class="lnk close" data-action="close-message" aria-label="${T.close}">${icon('x')}</button></div>`);
  else if (screen === 'list') app.querySelector('.scr').scrollTop = listScroll;
  syncHistory();
}

function say(id, html) {
  setTimeout(() => {
    const place = document.getElementById(id);
    if (place) place.innerHTML = html;
  }, 50);
}

// Błąd stoi przy treści i przewija się w widok, a fokus zostaje na użytym przycisku.
function showProblem(id, html) {
  const place = document.getElementById(id);
  const inside = place.contains(document.activeElement);
  place.innerHTML = '';
  place.innerHTML = html;
  if (inside) place.querySelector('button')?.focus({ preventScroll: true });
  place.scrollIntoView({ block: 'nearest' });
}

// Systemowy gest cofania działa jak „Wróć”: poza listą trzymamy jeden dodatkowy wpis w historii.
let guarded = history.state?.guard === true, leaving = false;
function syncHistory() {
  const wanted = screen !== 'list' && !(screen === 'install' && !installOpenedFromBackup);
  if (wanted && !guarded) {
    history.pushState({ guard: true }, '');
    guarded = true;
  } else if (!wanted && guarded && !leaving) {
    leaving = true;
    history.back();
  }
}
addEventListener('popstate', () => {
  guarded = history.state?.guard === true;
  if (leaving) leaving = false;
  else if (!guarded) goBack();
  syncHistory();
});

let installOpenedFromBackup = false;
function goBack() {
  if (dialog) return closeDialog();
  if (screen === 'install' && installOpenedFromBackup) go('backup');
  else if (screen === 'uphold') go('details');
  else if (screen === 'form' && decisionId) leaveForm();
  else if (screen !== 'install' && screen !== 'list') go('list'); // szkic nowej decyzji zostaje
}

// ---------- okno potwierdzenia ----------
let dialog = null, dialogOpener = null;
function ask({ title, text, yes, no, danger, confirm }) {
  dialogOpener = document.activeElement;
  dialog = document.createElement('dialog');
  dialog.setAttribute('role', 'alertdialog');
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  dialog.setAttribute('aria-describedby', 'dialog-text');
  dialog.innerHTML = `<div class="dialog-body"><div><h2 id="dialog-title">${title}</h2><p id="dialog-text">${text}</p></div>
    <div class="stack">${yes ? button('dialog-yes', yes, danger ? 'danger' : 'primary') : ''}${button('dialog-no', no)}</div></div>`;
  dialog.addEventListener('cancel', event => { event.preventDefault(); closeDialog(); });
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const buttons = [...dialog.querySelectorAll('button')];
    const step = event.shiftKey ? buttons.length - 1 : 1;
    event.preventDefault();
    buttons[(buttons.indexOf(document.activeElement) + step) % buttons.length].focus();
  });
  dialog.addEventListener('click', event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action) closeDialog();
    if (action === 'dialog-yes') confirm();
  });
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector('[data-action="dialog-no"]').focus();
}
function closeDialog() {
  dialog.close();
  dialog.remove();
  dialog = null;
  if (dialogOpener?.isConnected) dialogOpener.focus({ preventScroll: true });
}

// ---------- formularz ----------
function openForm(id) {
  decisionId = id;
  load();
  const d = current(), draft = d ? null : store.readDraft();
  form = d ? { what: d.what, why: d.why, rejected: d.rejected, term: d.returnOn ? 'keep' : 'never', date: '' }
    : draft ?? blankForm(DEFAULT_TERM.form);
  initialForm = JSON.stringify(form);
  go('form');
  if (draft) say('draft', note('info', T.draft));
}

function leaveForm() {
  if (decisionId) {
    if (JSON.stringify(form) === initialForm) return go('details');
    return ask({ title: T.dropEdH, text: T.dropEdP, yes: T.dropEdY, no: T.stay, danger: true, confirm: () => go('details') });
  }
  const drop = () => { store.writeDraft(null); go('list'); };
  if (!(form.what + form.why + form.rejected).trim()) return drop();
  ask({ title: T.dropNewH, text: T.dropNewP, yes: T.dropNewY, no: T.stay, danger: true, confirm: drop });
}

function validate() {
  errors = {};
  if (screen === 'form') {
    if (!form.what.trim()) errors.what = T.eCo;
    if (!form.why.trim()) errors.why = T.eDl;
  }
  if (form.term === 'own') {
    if (!form.date) errors.date = T.eDate;
    else if (!isDay(form.date)) errors.date = T.eYear;
    else if (form.date <= today()) errors.date = T.ePast;
  }
  return !Object.keys(errors).length;
}

function save(event) {
  if (!validate()) {
    render();
    app.querySelector('[aria-invalid="true"]').focus();
    return;
  }
  const returnOn = termDay();
  const later = returnOn && longDate(returnOn);
  const content = { what: form.what, why: form.why, rejected: form.rejected, returnOn };
  let message;
  try {
    if (screen === 'uphold') {
      store.upholdDecision(decisionId, today(), returnOn);
      message = later ? T.mKeep(later) : T.mKeepNo;
    } else if (decisionId) {
      message = later && returnOn !== current().returnOn ? T.mEditD(later) : T.mEdit;
      store.editDecision(decisionId, content);
    } else {
      const first = !journal?.decisions.length;
      store.addDecision(content);
      store.writeDraft(null);
      if (first) askToPersist();
      message = later ? T.mSave(later) : T.mSaveNo;
    }
  } catch {
    const [title, text] = screen === 'uphold' ? [T.fKeep, T.fKeepP] : [decisionId ? T.failEd : T.failNew, T.failP];
    // Poprawione pola nie mogą dalej pokazywać starych błędów.
    if (app.querySelector('[aria-invalid="true"]')) {
      const used = [...app.querySelectorAll('[data-action="save"]')].indexOf(document.activeElement);
      render();
      app.querySelectorAll('[data-action="save"]')[used]?.focus({ preventScroll: true });
    }
    return showProblem('problem', failure(title, text, 'save'));
  }
  lastSave = { x: event.clientX, y: event.clientY, at: performance.now() };
  go('list', { message });
}

function askToPersist() {
  try { navigator.storage?.persist?.().catch(() => {}); } catch { /* odmowa niczego nie zmienia */ }
}

const fitsContent = CSS.supports('field-sizing', 'content');
function grow(field) {
  if (fitsContent) return;
  field.style.height = 'auto';
  field.style.height = `${field.scrollHeight + 2}px`;
}

app.addEventListener('input', event => {
  const field = event.target;
  if (field.name === 'term') {
    form.term = field.value;
    delete errors.date;
    document.getElementById('date-slot').innerHTML = dateField();
  } else if (field.id === 'date') {
    form.date = field.value;
    if (errors.date) {
      delete errors.date;
      field.removeAttribute('aria-invalid');
      field.setAttribute('aria-describedby', 'date-help');
      document.getElementById('date-error').remove();
    }
  } else if (field.tagName === 'TEXTAREA') {
    form[field.id] = field.value;
    grow(field);
  } else return;
  if (field.tagName !== 'TEXTAREA') document.getElementById('term-summary').textContent = termSummary();
  if (screen === 'form' && !decisionId) store.writeDraft((form.what + form.why + form.rejected).trim() ? form : null);
});

// ---------- przegląd i usuwanie ----------
function changeOrFail(change, title, action, message) {
  try { change(); } catch { return showProblem('problem', failure(title, T.fDP, action)); }
  go('list', { message });
}
const outdate = () => changeOrFail(() => store.outdateDecision(decisionId, today()), T.fDead, 'outdate-now', T.mDead);
const remove = () => changeOrFail(() => store.deleteDecision(decisionId), T.fDel, 'delete-now', T.mDel);

// ---------- kopia ----------
async function makeCopy() {
  if (exporting || nothingToCopy()) return;
  exporting = true;
  const trigger = app.querySelector('[data-action="export"]');
  document.getElementById('export-problem').innerHTML = '';
  document.getElementById('export-done').innerHTML = '';
  trigger.setAttribute('aria-disabled', 'true');
  trigger.textContent = T.bBusy;
  trigger.focus({ preventScroll: true });
  const at = new Date().toISOString();
  let result;
  try {
    const saved = store.readJournal();
    result = await exportCopy(saved, at, viaShare);
    // Plik już jest, więc nieudany zapis samej daty nie zmienia wyniku: przypomnienie po prostu zostanie.
    if (result !== 'cancelled') try { store.markCopied(at, saved.decisions); } catch { /* jak wyżej */ }
  } catch { result = 'failed'; }
  exporting = false;
  if (screen !== 'backup') return;
  load();
  if (!journal) return go('list');
  const scroll = app.querySelector('.scr').scrollTop;
  render();
  app.querySelector('.scr').scrollTop = scroll;
  // Okno otwarte w trakcie udostępniania odda fokus przyciskowi z nowo narysowanego ekranu.
  if (dialog) dialogOpener = app.querySelector(`[data-action="${dialogOpener.dataset.action}"]`);
  else app.querySelector('[data-action="export"]').focus({ preventScroll: true });
  if (result === 'failed') showProblem('export-problem', failure(T.expFH, T.expFP, 'export'));
  if (result === 'shared') say('export-done', note('ok', `<p>${T.okShare}</p>`));
  if (result === 'downloaded') say('export-done', note('ok', `<p>${T.okDown}</p>`));
}

function chooseCopy() {
  load();
  if (!journal) return go('list');
  if (journal.decisions.length) return ask({ title: T.blkH, text: T.blkP, no: T.blkN });
  document.getElementById('file').click();
}

async function openCopy(input) {
  const file = input.files[0];
  input.value = ''; // żeby ten sam plik dało się wybrać ponownie
  if (!file) return;
  const { copy, problem } = await parseCopy(file);
  if (screen !== 'backup' || dialog) return;
  if (problem) {
    const [title, text] = problem === 'newer' ? [T.newH, T.newP] : [T.badH, T.badP];
    return showProblem('import-problem', failure(title, text, 'import', T.other));
  }
  document.getElementById('import-problem').innerHTML = '';
  app.querySelector('[data-action="import"]').focus({ preventScroll: true });
  pendingCopy = copy;
  previewCopy();
}
function previewCopy() {
  const { exportedAt, decisions } = pendingCopy;
  ask({
    title: T.pvH, text: T.pvP(longDate(dayOf(exportedAt)), count(decisions.length)), yes: T.pvY, no: T.pvN,
    confirm() {
      try { store.restoreCopy(pendingCopy); }
      catch { return showProblem('import-problem', failure(T.impFH, T.impFP, 'import-again')); }
      pendingCopy = null;
      askToPersist();
      go('list', { message: T.mImp(count(decisions.length)) });
    }
  });
}
app.addEventListener('change', event => { if (event.target.id === 'file') openCopy(event.target); });

// ---------- akcje ----------
const actions = {
  continue() { store.stayInBrowser(); go('list'); },
  back: goBack,
  add: () => openForm(null),
  open(target) { decisionId = target.dataset.id; go('details'); },
  edit: () => openForm(decisionId),
  uphold() { form = blankForm(DEFAULT_TERM.uphold); go('uphold'); },
  cancel: () => screen === 'uphold' ? go('details') : leaveForm(),
  save: (target, event) => save(event),
  outdate: () => ask({ title: T.deadH, text: T.deadP, yes: T.deadY, no: T.deadN, danger: true, confirm: outdate }),
  delete: () => ask({ title: T.delH, text: T.delP, yes: T.delY, no: T.delN, danger: true, confirm: remove }),
  'outdate-now': outdate,
  'delete-now': remove,
  reread: () => go('list'),
  backup() { viaShare = canShareCopy(); go('backup'); },
  install() { installOpenedFromBackup = true; go('install', { fromBackup: true }); },
  export: makeCopy,
  import: chooseCopy,
  'import-again': previewCopy,
  'close-message'() {
    document.getElementById('message').innerHTML = '';
    app.querySelector('[data-action="add"]').focus();
  }
};
app.addEventListener('click', event => {
  const target = event.target.closest('[data-action]');
  if (!target || dialog) return;
  // Drugie z dwóch szybkich dotknięć „Zapisz” trafiłoby już w listę, np. w „Kopia danych”.
  if (lastSave && event.detail && performance.now() - lastSave.at < 400 &&
    Math.hypot(event.clientX - lastSave.x, event.clientY - lastSave.y) < 30) return;
  lastSave = null;
  // Safari nie daje fokusu dotkniętym przyciskom, a na niego wraca fokus po zamknięciu okna.
  target.focus({ preventScroll: true });
  actions[target.dataset.action](target, event);
});

// ---------- start i powrót na ekran ----------
function refresh() {
  if (dialog || !['list', 'details'].includes(screen) || shownDay === today()) return;
  const scroll = app.querySelector('.scr').scrollTop;
  load();
  if (screen === 'details' && !current()) return go('list');
  render();
  app.querySelector('.scr').scrollTop = scroll;
}
const canReload = () => !dialog && !exporting && ['list', 'install'].includes(screen);
function onReturn() {
  if (document.visibilityState !== 'visible') return;
  refresh();
  if (canReload()) updateIfNewer(canReload);
}
document.addEventListener('visibilitychange', onReturn);
addEventListener('pageshow', event => { if (event.persisted) onReturn(); });
addEventListener('focus', refresh);
setInterval(refresh, 60000);

keepAboveKeyboard(app);
load();
if (!installed && journal && !journal.decisions.length && !store.staysInBrowser()) screen = 'install';
render();
syncHistory();
updateIfNewer(canReload);
