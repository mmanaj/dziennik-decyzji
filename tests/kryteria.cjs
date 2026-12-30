// Sprawdza kryteria P z wymagań w przeglądarce. Uruchom: node tests/kryteria.cjs
// Potrzebny jest Playwright, a do kryterium 10.1 także axe-core (ścieżka w AXE albo zwykła instalacja).
// Z PRZEGLADARKA=webkit test działa w silniku Safari, jeśli jest zainstalowany.
const { chromium, webkit } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
let axePath = process.env.AXE;
try { axePath ??= require.resolve('axe-core/axe.min.js'); } catch { /* 10.1 będzie pominięte */ }
const shots = process.env.ZRZUTY;

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
const server = http.createServer((req, res) => {
  let file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (file.endsWith('/')) file += 'index.html';
  fs.readFile(file, (error, body) => {
    res.writeHead(error ? 404 : 200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  });
});

const KEY = 'dziennik-decyzji:dane';
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const NOW = new Date(2027, 0, 31, 10, 0); // 31 stycznia, żeby sprawdzić koniec miesiąca
const day = n => iso(new Date(2027, 0, 31 + n));
const at = n => new Date(2027, 0, 31 + n, 9, 0).toISOString();
let number = 0;
const decision = o => ({ id: `d${++number}`, what: `Decyzja ${number}`, why: 'Powód', rejected: '', savedAt: at(-5), returnOn: day(9), outdated: false, reviews: [], ...o });
const journal = (decisions, o = {}) => ({ format: 'dziennik-decyzji', version: 1, lastCopyAt: null, dirty: true, decisions, ...o });
const copyFile = (o = {}) => ({ format: 'dziennik-decyzji', version: 1, exportedAt: at(-2), decisions: [decision()], ...o });

let base, browser, passed = 0;
const failed = [];
const check = (ok, name) => { if (ok) passed++; else { failed.push(name); console.log('  NIE  ' + name); } };
const same = (a, b, name) => check(JSON.stringify(a) === JSON.stringify(b), `${name}: jest ${JSON.stringify(a)}, miało być ${JSON.stringify(b)}`);

async function open({ data = null, installed = true, share, width = 390, height = 844, before, options } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, locale: 'pl-PL', timezoneId: process.env.TZ, bypassCSP: true, acceptDownloads: true, ...options });
  await context.clock.install({ time: NOW });
  await context.addInitScript(({ installed, share }) => {
    Object.defineProperty(navigator, 'standalone', { value: installed, configurable: true });
    window.persistCalls = 0;
    Object.defineProperty(navigator.storage, 'persist', { value: async () => { window.persistCalls++; return false; } });
    window.shareMode = share;
    Object.defineProperty(navigator, 'canShare', { value: () => !!share, configurable: true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ files }) => {
      if (window.shareMode === 'cancel') throw new DOMException('x', 'AbortError');
      if (window.shareMode === 'error') throw new DOMException('x', 'NotAllowedError');
      window.shared = { name: files[0].name, type: files[0].type, body: await files[0].text() };
    } });
  }, { installed, share });
  if (before) await context.addInitScript(before);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', e => failed.push('błąd strony: ' + e.message) && console.log('  BŁĄD STRONY', e.message));
  page.requests = [];
  page.on('request', r => page.requests.push(r));
  await page.goto(base + 'version.txt');
  if (data) await page.evaluate(([k, d]) => localStorage.setItem(k, typeof d === 'string' ? d : JSON.stringify(d)), [KEY, data]);
  await page.goto(base);
  await page.waitForSelector('h1');
  page.act = (name, n = 0) => page.locator(`[data-action="${name}"]`).nth(n).click();
  page.data = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY);
  page.text = () => page.locator('body').innerText();
  page.has = async text => (await page.text()).replace(/\s+/g, ' ').includes(text);
  page.settle = () => page.clock.runFor(100);
  page.focus = () => page.evaluate(() => { const e = document.activeElement; return e.dataset?.action || e.id || e.tagName; });
  page.breakWrites = on => page.evaluate(on => {
    Storage.prototype.original ??= Storage.prototype.setItem;
    Storage.prototype.setItem = on ? () => { throw new DOMException('x', 'QuotaExceededError'); } : Storage.prototype.original;
  }, on);
  return page;
}
const done = page => page.context().close();
async function add(page, what = 'Co', why = 'Dlaczego') {
  await page.act('add');
  await page.fill('#what', what);
  await page.fill('#why', why);
}
const chip = (page, key) => page.locator(`input[value="${key}"]`).check({ force: true });

const tests = {
  async 'US1 zapis'() {
    let p = await open();
    await p.act('add');
    same(await p.focus(), 'what', '1.1 fokus w pierwszym polu');
    await p.fill('#what', 'Pasek <b>na górze</b> & "tak"'); await p.fill('#why', 'Bo klawiatura');
    await p.act('save'); await p.settle();
    let d = (await p.data()).decisions[0];
    same(d.returnOn, day(14), '1.2 termin za 2 tygodnie');
    same(iso(new Date(d.savedAt)), day(0), '1.2 data zapisu');
    check(await p.has('Zapisano 31 sty 2027'), '1.2 data na liście');
    check(await p.has('Zapisano. Od 14 lutego 2027 zobaczysz tę decyzję w „Do przeglądu”, gdy otworzysz aplikację.'), '2.7 komunikat po zapisie');
    check(await p.has('<b>na górze</b>'), '9.8 znaczniki jako tekst na liście');
    same(await p.evaluate(() => persistCalls), 1, '7.4 prośba o trwałe przechowywanie');
    await p.reload();
    check(await p.has('<b>na górze</b>'), '9.1 po ponownym otwarciu');
    await add(p); await p.act('save');
    same(await p.evaluate(() => persistCalls), 0, '7.4 tylko przy pierwszej');
    await done(p);

    p = await open();
    await p.act('add'); await p.fill('#why', '   '); await p.act('save', 1);
    same(await p.locator('.field-error').count(), 2, '1.3 dwa komunikaty');
    same(await p.focus(), 'what', '1.3 fokus na pierwszym błędnym');
    same(await p.inputValue('#why'), '   ', '1.3 tekst zostaje');
    same(await p.data(), null, '1.3 nic nie zapisano');
    await done(p);

    for (const [key, expected] of [['w2', day(14)], ['m1', '2027-02-28'], ['m3', '2027-04-30'], ['never', null]]) {
      p = await open(); await add(p); await chip(p, key); await p.act('save');
      same((await p.data()).decisions[0].returnOn, expected, '1.4 skrót ' + key);
      await done(p);
    }
    p = await open(); await add(p); await chip(p, 'own');
    for (const [value, text] of [['', 'Podaj datę powrotu albo'], [day(0), 'Wybierz jutro'], [day(-3), 'Wybierz jutro']]) {
      await p.fill('#date', value); await p.act('save');
      check(await p.has(text) && await p.data() === null, '1.5 data ' + (value || 'pusta'));
      same(await p.focus(), 'date', '1.5 fokus na dacie');
    }
    await p.fill('#date', day(1)); await p.act('save');
    same((await p.data()).decisions[0].returnOn, day(1), '1.5 jutro jest poprawne');
    await done(p);

    p = await open();
    const long = ('\n  Zażółć gęślą jaźń 🙂👩‍👩‍👧\n\n' + 'ąćęłńóśźż'.repeat(20)).repeat(30).slice(0, 5000) + '\n ';
    await p.act('add');
    for (const id of ['what', 'why', 'rejected']) await p.fill('#' + id, long);
    await p.act('save'); await p.reload(); await p.act('open'); await p.act('edit');
    for (const id of ['what', 'why', 'rejected']) check(await p.inputValue('#' + id) === long, '1.6 identyczny tekst ' + id);
    await done(p);

    for (const n of [0, 1]) {
      p = await open(); await add(p);
      await p.locator('[data-action="save"]').nth(n).dblclick();
      same((await p.data()).decisions.length, 1, '1.7 jedna decyzja');
      same(await p.title(), 'Dziennik decyzji', '1.7 drugie dotknięcie nic nie otwiera');
      await done(p);
    }

    p = await open(); await add(p, 'Szkic', ''); await chip(p, 'm1'); await p.reload(); await p.act('add'); await p.settle();
    same([await p.inputValue('#what'), await p.locator('input:checked').inputValue()], ['Szkic', 'm1'], '1.8 szkic i termin');
    check(await p.has('To przywrócony szkic.'), '1.8 informacja o szkicu');
    await p.act('cancel'); check(await p.has('Porzucić szkic?'), '1.9 pytanie');
    await p.act('dialog-no'); same(await p.inputValue('#what'), 'Szkic', '1.9 odmowa zostawia tekst');
    await p.act('cancel'); await p.act('dialog-yes'); await p.act('add');
    same(await p.inputValue('#what'), '', '1.9 szkic zniknął');
    await p.act('cancel'); same(await p.title(), 'Dziennik decyzji', '1.9 pusty bez pytania');
    await done(p);
  },

  async 'US2 lista'() {
    let p = await open();
    check(await p.has('Zapisz decyzję, póki pamiętasz powód') && await p.has('Dodaj decyzję') && await p.has('Wczytaj kopię'), '2.1 pusta lista');
    await done(p);
    p = await open({ data: journal([
      decision({ what: 'jutro', returnOn: day(1) }), decision({ what: 'dziś', returnOn: day(0) }), decision({ what: 'wczoraj', returnOn: day(-1) }),
      decision({ what: 'bez', returnOn: null, savedAt: at(-1) }), decision({ what: 'stara', returnOn: day(-9), outdated: true, savedAt: at(-30) })]) });
    same(await p.locator('.due .item b').allInnerTexts(), ['wczoraj', 'dziś'], '2.2, 2.3 do przeglądu od najstarszego terminu');
    same(await p.locator('.rest .item b').allInnerTexts(), ['bez', 'jutro', 'stara'], '2.2, 2.4 pozostałe od najnowszego zapisu');
    check(await p.has('Do przeglądu (2)'), '2.3 liczba');
    check(await p.has('Termin minął 30 sty 2027') && await p.has('Termin dziś') && await p.has('Powrót 1 lut 2027') && await p.has('Bez powrotu') && await p.has('Nieaktualna'), '2.5 terminy');
    await p.clock.setFixedTime(new Date(2027, 1, 1, 8, 0));
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    same(await p.locator('.due .item b').allInnerTexts(), ['wczoraj', 'dziś', 'jutro'], '2.6 zmiana dnia');
    await done(p);
    p = await open({ data: journal([decision()]) });
    check(await p.has('Dziś nic nie czeka na przegląd.') && await p.has('Pozostałe'), '2.4 nic do przeglądu');
    await done(p);
  },

  async 'US3 przegląd'() {
    const start = () => journal([decision({ returnOn: day(-3) })]);
    let p = await open({ data: start() });
    await p.act('open'); await p.act('back');
    same(await p.locator('.due .item').count(), 1, '3.5 wyjście bez wyboru');
    await p.act('open'); await p.act('uphold');
    same(await p.locator('input:checked').inputValue(), 'm3', '3.1 domyślnie 3 miesiące');
    await p.act('save', 1); await p.settle();
    let d = (await p.data()).decisions[0];
    same([d.returnOn, d.reviews], ['2027-04-30', [{ on: day(0), result: 'upheld', returnOn: day(-3) }]], '3.1 termin i historia');
    same(await p.locator('.due').count(), 0, '3.1 znika z do przeglądu');
    check(await p.has('Podtrzymano. Od 30 kwietnia 2027'), '3.1 komunikat');
    await p.act('open'); check(await p.has('31 stycznia 2027: podtrzymana') && await p.has('Termin był 28 stycznia 2027'), '3.1 historia na ekranie');
    await done(p);
    p = await open({ data: start() }); await p.act('open'); await p.act('uphold'); await chip(p, 'never'); await p.act('save'); await p.settle();
    same((await p.data()).decisions[0].returnOn, null, '3.2 bez powrotu'); check(await p.has('Decyzja nie wróci do przeglądu.'), '3.2 komunikat');
    await done(p);
    p = await open({ data: start() }); await p.act('open'); await p.act('outdate');
    check(await p.has('Oznaczyć jako nieaktualną?'), '3.7 pytanie');
    await p.act('dialog-no'); same((await p.data()).decisions[0].outdated, false, '3.7 odmowa');
    await p.act('outdate'); await p.act('dialog-yes');
    d = (await p.data()).decisions[0];
    same([d.outdated, d.reviews.length, d.reviews[0].result], [true, 1, 'outdated'], '3.7 zapis i historia');
    same(await p.locator('.rest .item').count(), 1, '3.7 w pozostałych');
    await p.act('open');
    same([await p.locator('[data-action="edit"]').count(), await p.locator('[data-action="uphold"]').count(), await p.locator('[data-action="outdate"]').count(), await p.locator('[data-action="delete"]').count()], [0, 0, 0, 1], '3.6 tylko usuwanie');
    await done(p);
  },

  async 'US4 szczegóły i edycja'() {
    const review = { on: day(-10), result: 'upheld', returnOn: null };
    let p = await open({ data: journal([decision({ what: 'Stara', returnOn: day(-3), reviews: [review] })]) });
    await p.act('open');
    check(await p.has('Do przeglądu') && await p.has('Data zapisu: 26 stycznia 2027') && await p.has('Termin minął 28 stycznia 2027') && await p.has('Przegląd bez terminu'), '4.1 pola');
    check(!await p.has('Co odrzucono'), '4.1 puste pole ukryte');
    await p.act('edit');
    check(await p.has('Termin minął 28 stycznia 2027'), '4.4 termin w edycji');
    await p.fill('#what', ' '); await p.act('save'); check(await p.has('Wpisz, co ustalono.'), '4.3 puste pole');
    await p.fill('#what', 'Nowa'); await p.act('save'); await p.settle();
    const d = (await p.data()).decisions[0];
    same([d.what, d.savedAt, d.reviews, d.returnOn], ['Nowa', at(-5), [review], day(-3)], '4.2, 4.4 zmienia się tylko treść');
    check(await p.has('Zapisano zmiany.'), '4.2 komunikat');
    await p.act('open'); await p.act('edit'); await p.act('cancel'); same(await p.title(), 'Decyzja – Dziennik decyzji', '4.5 bez zmian bez pytania');
    await p.act('edit'); await p.fill('#what', 'X'); await p.act('cancel'); check(await p.has('Porzucić zmiany?'), '4.5 pytanie');
    await p.act('dialog-no'); same(await p.inputValue('#what'), 'X', '4.5 odmowa');
    await p.act('cancel'); await p.act('dialog-yes'); check(await p.has('Nowa'), '4.5 jak przed edycją');
    same(await p.evaluate(() => localStorage.getItem('dziennik-decyzji:szkic')), null, 'edycja nie tworzy szkicu');
    await p.act('delete'); check(await p.has('Tego nie można cofnąć.'), '4.6 pytanie'); await p.act('dialog-no'); same((await p.data()).decisions.length, 1, '4.6 odmowa');
    await p.act('delete'); await p.act('dialog-yes'); await p.reload(); same((await p.data()).decisions.length, 0, '4.6 usunięta');
    await done(p);
    p = await open({ data: journal([decision({ returnOn: null })]) }); await p.act('open'); await p.act('edit');
    same([await p.locator('input:checked').inputValue(), await p.locator('input[value="keep"]').count()], ['never', 0], '4.8 bez terminu');
    await p.fill('#why', 'Inny'); await p.act('save'); same((await p.data()).decisions[0].returnOn, null, '4.8 zapis');
    await done(p);
  },

  async 'US5 kopia'() {
    const list = [decision(), decision({ outdated: true })];
    let p = await open({ data: journal(list), share: 'ok' }); await p.act('backup');
    check(await p.has('Decyzje są tylko na tym telefonie.') && await p.has('nie jest zaszyfrowany') && await p.has('Nie masz jeszcze kopii.') && await p.has('Zachowaj w Plikach'), '5.1 informacje');
    await p.act('export'); await p.settle();
    const shared = await p.evaluate(() => shared), body = JSON.parse(shared.body);
    same([shared.name, shared.type], [`dziennik-decyzji-${day(0)}.json`, 'application/json'], '5.2 nazwa');
    same([body.format, body.version, iso(new Date(body.exportedAt)), body.decisions], ['dziennik-decyzji', 1, day(0), list], '5.2 zawartość');
    check(await p.has('Zrobiono kopię.') && await p.has('Ostatnia kopia: 31 stycznia 2027'), '5.7 sukces');
    same((await p.data()).dirty, false, '5.7 bez zmian do kopii');
    await p.evaluate(() => { shareMode = 'cancel'; }); await p.act('export'); await p.settle();
    check(!await p.has('Zrobiono kopię.'), '5.4 stary sukces znika'); same(await p.focus(), 'export', '5.4 fokus');
    await done(p);
    for (const share of ['cancel', 'error']) {
      p = await open({ data: journal(list), share }); await p.act('backup'); await p.act('export'); await p.settle();
      same((await p.data()).lastCopyAt, null, `5.4, 5.8 data bez zmian (${share})`);
      same(await p.has('Nie zrobiono kopii'), share === 'error', `5.4, 5.8 komunikat (${share})`);
      await done(p);
    }
    p = await open({ data: journal(list), before: () => { const F = File; window.File = function (b, n, o) { if (b[0].length > 5) throw new Error('x'); return new F(b, n, o); }; } });
    await p.act('backup'); await p.act('export'); await p.settle();
    check(await p.has('Nie zrobiono kopii') && (await p.data()).lastCopyAt === null, '5.8 błąd tworzenia pliku'); await done(p);
    p = await open({ data: journal(list) }); await p.act('backup'); check(!await p.has('Zachowaj w Plikach'), 'F0-5 przy pobieraniu');
    const [download] = await Promise.all([p.waitForEvent('download'), p.act('export')]); await p.settle();
    same(download.suggestedFilename(), `dziennik-decyzji-${day(0)}.json`, '5.2 pobieranie');
    check(await p.has('Rozpoczęto pobieranie kopii.') && await p.has('Ostatnia kopia: 31 stycznia 2027'), 'F6-2 pobieranie'); await done(p);
    p = await open(); await p.act('backup');
    same(await p.locator('[data-action="export"]').getAttribute('aria-disabled'), 'true', '5.5 niedostępne'); check(await p.has('Nie ma jeszcze czego kopiować.'), '5.5 powód');
    await p.locator('[data-action="export"]').click({ force: true }); check(!await p.has('Zrobiono'), '5.5 bez skutku'); await done(p);
    for (const [data, expected, name] of [
      [journal([decision({ savedAt: at(-7) }), decision()]), true, 'bez kopii, 7 dni'], [journal([decision({ savedAt: at(-6) })]), false, 'bez kopii, 6 dni'],
      [journal([decision({ savedAt: at(-30) })], { lastCopyAt: at(-7) }), true, 'kopia sprzed 7 dni'], [journal([decision({ savedAt: at(-30) })], { lastCopyAt: at(-6) }), false, 'kopia sprzed 6 dni'],
      [journal([decision({ savedAt: at(-30) })], { lastCopyAt: at(-20), dirty: false }), false, 'bez nowszych zmian'], [journal([], { lastCopyAt: at(-20) }), false, 'pusty dziennik']]) {
      p = await open({ data }); same([await p.has('Przejdź do kopii danych'), await p.getByRole('button', { name: 'Kopia danych, są zmiany bez kopii' }).count() === 1], [expected, expected], '5.6 ' + name); await done(p);
    }
  },

  async 'US6 odtworzenie'() {
    const list = [decision({ what: 'a\n🙂', rejected: 'x', reviews: [{ on: day(-1), result: 'upheld', returnOn: null }] }), decision({ outdated: true, returnOn: null })];
    const pick = async (p, body, name = 'kopia.json') => {
      await p.setInputFiles('#file', { name, mimeType: 'application/json', buffer: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)) });
      await p.waitForTimeout(60);
    };
    let p = await open({ data: journal(list), share: 'ok' }); await p.act('backup'); await p.act('export'); await p.settle();
    const body = await p.evaluate(() => shared.body); await done(p);
    p = await open(); await p.act('backup'); await pick(p, body);
    check(await p.has('Kopia z 31 stycznia 2027 zawiera 2 decyzje.'), '6.2 podgląd');
    await p.act('dialog-no'); same(await p.data(), null, '6.2 anulowanie'); same(await p.focus(), 'import', '10.3 fokus po oknie');
    await pick(p, body); await p.act('dialog-yes'); await p.settle();
    const restored = await p.data(); same(restored.decisions, list, '6.1 identyczne'); same([iso(new Date(restored.lastCopyAt)), restored.dirty], [day(0), false], 'data kopii z pliku');
    check(await p.has('Wczytano 2 decyzje.'), '6.1 komunikat');
    await p.act('backup'); await p.act('import'); check(await p.has('Najpierw usuń wszystkie decyzje'), '6.8 blokada'); await done(p);
    const one = decision(), noWhy = decision(); delete noWhy.why;
    for (const [name, content, newer] of [['pusty', ''], ['uszkodzony', '{"format":'], ['null', 'null'], ['obcy', { a: 1 }], ['nowsza wersja', copyFile({ version: 2 }), true],
      ['powtórzony id', copyFile({ decisions: [one, one] })], ['bez pola', copyFile({ decisions: [noWhy] })], ['puste pole', copyFile({ decisions: [decision({ what: ' ' })] })],
      ['zła data', copyFile({ decisions: [decision({ returnOn: '2027-02-31' })] })], ['6.9 bez decyzji', copyFile({ decisions: [] })]]) {
      p = await open(); await p.act('backup'); await pick(p, content);
      check(await p.has(newer ? 'Tej kopii nie da się jeszcze wczytać' : 'Ten plik nie jest poprawną kopią') && await p.data() === null && await p.locator('dialog').count() === 0, '6.6 ' + name); await done(p);
    }
    p = await open(); await p.act('backup'); await pick(p, body); await p.breakWrites(true); await p.act('dialog-yes');
    check(await p.has('Nie wczytano kopii') && await p.data() === null, '6.7 przerwany zapis');
    await p.breakWrites(false); await p.act('import-again'); await p.act('dialog-yes'); same((await p.data()).decisions.length, 2, '6.7 ponowienie'); await done(p);
  },

  async 'US7 instalacja'() {
    let p = await open({ installed: false });
    check(await p.has('Dodaj dziennik do ekranu głównego') && await p.has('nie przejdą same do aplikacji') && await p.has('Safari może usunąć decyzje'), '7.1 instrukcja');
    await p.act('continue'); await p.reload(); check(await p.has('Zapisz decyzję, póki'), '7.3 nie wraca');
    await p.act('backup'); await p.act('install'); check(await p.has('Do ekranu głównego') && !await p.has('Kontynuuj w przeglądarce'), '7.3 z ekranu kopii');
    await p.act('back'); same(await p.title(), 'Kopia danych – Dziennik decyzji', '7.3 powrót'); await done(p);
    p = await open(); check(!await p.has('Dodaj dziennik do ekranu'), '7.2 z ikony bez instrukcji'); await done(p);
  },

  async 'US9 niezawodność'() {
    let p = await open({ data: journal([decision({ returnOn: day(-1) })]) }); const before = await p.data();
    await add(p, 'Nowa', 'Bo'); await p.breakWrites(true);
    for (const n of [0, 1]) { await p.act('save', n); check(await p.has('Nie zapisano decyzji') && await p.inputValue('#what') === 'Nowa', '9.2 błąd zapisu ' + n); same(await p.focus(), 'save', '9.2 fokus'); }
    check(await p.locator('#problem').evaluate(e => e.getBoundingClientRect().top >= 0 && e.getBoundingClientRect().top < 300), '9.2 komunikat w widoku');
    same(await p.data(), before, '9.2 dane bez zmian');
    await p.breakWrites(false); await p.act('save', 1); same((await p.data()).decisions.length, 2, '9.2 ponowienie'); await done(p);
    p = await open({ data: before }); await p.act('open'); await p.act('uphold'); await chip(p, 'm1'); await p.breakWrites(true); await p.act('save');
    check(await p.has('Nie zapisano przeglądu') && await p.locator('input:checked').inputValue() === 'm1', '9.2 podtrzymanie'); await p.act('cancel');
    await p.act('outdate'); await p.act('dialog-yes'); check(await p.has('Nie zmieniono statusu'), '9.2 nieaktualna'); same(await p.focus(), 'outdate', '9.2 fokus po oknie');
    await p.act('delete'); await p.act('dialog-yes'); check(await p.has('Nie usunięto decyzji'), '9.2 usuwanie'); same(await p.data(), before, '9.2 bez zmian');
    await p.breakWrites(false); await p.act('delete-now'); same((await p.data()).decisions.length, 0, '9.2 ponowienie usuwania'); await done(p);
    for (const [name, data] of [['uszkodzone', '{"x'], ['obce', '{"a":1}'], ['puste', '']]) {
      p = await open({ data: data || ' ' }); check(await p.has('Nie udało się odczytać decyzji') && !await p.has('Dodaj decyzję') && !await p.has('Kopia danych'), '9.4 ' + name);
      await p.act('reread'); same(await p.evaluate(k => localStorage.getItem(k), KEY), data || ' ', '9.4 nie nadpisuje');
      await p.evaluate(([k, d]) => localStorage.setItem(k, d), [KEY, JSON.stringify(before)]); await p.act('reread'); check(await p.has('Do przeglądu (1)'), '9.4 ponowienie'); await done(p);
    }
    p = await open({ share: 'ok' }); await add(p, 'TAJNE', 'TAJNE'); await p.act('save'); await p.waitForTimeout(450); /* osłona przed podwójnym dotknięciem */ await p.act('backup'); await p.act('export'); await p.waitForTimeout(100);
    check(p.requests.every(r => r.url().startsWith(base) && r.method() === 'GET' && !r.url().includes('TAJNE')), '9.6 ruch sieciowy');
    await done(p);
  },

  async 'poprawki po QA'() {
    // Data z rokiem powyżej 9999
    const year = '20270-03-15';
    const force = p => p.evaluate(v => { const e = document.getElementById('date'); e.max = ''; e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, year);
    let p = await open({ data: journal([decision({ what: 'Ważna', returnOn: day(-1) })]) }), before = await p.data();
    await add(p); await chip(p, 'own');
    await p.locator('#date').focus(); await p.keyboard.type('150320270'); await p.act('save');
    check((await p.data()).decisions.every(d => d.returnOn.length === 10), '1.5 rok z klawiatury ma najwyżej 4 cyfry');
    await done(p);
    for (const [name, steps] of [['nowa', async p => { await add(p); }], ['edycja', async p => { await p.act('open'); await p.act('edit'); }], ['podtrzymanie', async p => { await p.act('open'); await p.act('uphold'); }]]) {
      p = await open({ data: before }); await steps(p); await chip(p, 'own'); await force(p);
      same(await p.locator('#term-summary').innerText(), '', '1.5 bez podpowiedzi przy złym roku: ' + name);
      await p.act('save');
      check(await p.locator('#date-error').count() === 1, '1.5 rok 20270 zablokowany: ' + name); same(await p.focus(), 'date', '1.5 fokus na dacie: ' + name);
      same(await p.data(), before, '1.5 dane bez zmian: ' + name);
      await p.reload(); check(await p.has('Ważna'), '9.1 dziennik nadal czytelny: ' + name); await done(p);
    }
    p = await open(); await p.act('backup');
    await p.setInputFiles('#file', { name: 'k.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(copyFile({ decisions: [decision({ returnOn: year })] }))) }); await p.waitForTimeout(60);
    check(await p.has('Ten plik nie jest poprawną kopią') && await p.data() === null, '6.6 import z rokiem 20270'); await done(p);
    // Zegar poza zakresem: zapis nieczytelnych danych jest odrzucany przez sam magazyn
    p = await open({ data: before }); await p.clock.setFixedTime(new Date(12000, 0, 1)); await add(p); await chip(p, 'never'); await p.act('save');
    check(await p.has('Nie zapisano decyzji'), '9.2 magazyn odrzuca dane, których nie odczyta'); same(await p.data(), before, '9.2 dane bez zmian'); await done(p);

    // Uszkodzone wpisy
    const good = decision({ what: 'Dobra', returnOn: day(-1) }), other = decision({ what: 'Druga' });
    const broken = [decision({ what: 'Zepsuta', returnOn: year, extra: { a: 1 } }), null, 'tekst', { id: good.id, what: 'Powtórzone id' }, decision({ id: good.id, what: 'Poprawna z tym samym id' })];
    const kept = async (name, n = broken) => { const list = (await p.data()).decisions; same(n.filter(b => !list.some(d => JSON.stringify(d) === JSON.stringify(b))), [], '9.4 uszkodzone wpisy nietknięte: ' + name); };
    p = await open({ data: journal([broken[0], good, ...broken.slice(1), other]), share: 'ok' });
    same((await p.locator('.item b').allInnerTexts()).sort(), ['Dobra', 'Druga'], '9.4 widać resztę decyzji');
    check(await p.has('Nie udało się odczytać 5 decyzji'), '9.4 komunikat z liczbą');
    await p.act('backup'); await p.act('export'); await p.waitForTimeout(60); await p.settle();
    check(await p.has('Zrobiono kopię.'), '5.2 kopia mimo uszkodzonych wpisów'); await kept('kopia');
    const body = await p.evaluate(() => shared.body), file = JSON.parse(body);
    same([file.decisions.map(d => d.what), file.unreadable], [['Dobra', 'Druga'], broken], '5.2 kopia ma wszystko');
    same((await p.data()).dirty, false, '5.7 bez zmian do kopii'); await p.act('back');
    await add(p, 'Trzecia'); await p.act('save'); await kept('nowa');
    await p.waitForTimeout(450); await p.act('open'); await p.act('uphold'); await p.act('save'); await kept('podtrzymanie');
    await p.waitForTimeout(450); await p.locator('.item', { hasText: 'Druga' }).click(); await p.act('edit'); await p.fill('#why', 'x'); await p.act('save'); await kept('edycja');
    await p.waitForTimeout(450); await p.locator('.item', { hasText: 'Druga' }).click(); await p.act('outdate'); await p.act('dialog-yes'); await kept('nieaktualna');
    await p.locator('.item', { hasText: 'Druga' }).click(); await p.act('delete'); await p.act('dialog-yes'); await kept('usunięcie');
    same((await p.locator('.item b').allInnerTexts()).sort(), ['Dobra', 'Trzecia'], '9.4 zmiany działają'); await done(p);
    // Odtworzenie kopii, w której są też nieodczytane wpisy
    const pick = async () => { await p.setInputFiles('#file', { name: 'k.json', mimeType: 'application/json', buffer: Buffer.from(body) }); await p.waitForTimeout(60); await p.act('dialog-yes'); };
    p = await open(); await p.act('backup'); await pick(); await kept('odtworzenie');
    check(await p.has('Dobra') && await p.has('Nie udało się odczytać 5 decyzji'), '6.1 odtworzenie z nieodczytanymi'); await done(p);
    p = await open({ data: journal(broken.slice(0, 3)), share: 'ok' });
    check(await p.has('Nie udało się odczytać 3 decyzji') && await p.has('Dodaj decyzję'), '9.4 same uszkodzone wpisy');
    await p.act('backup'); await p.act('export'); await p.waitForTimeout(60); await p.settle(); check(await p.has('Zrobiono kopię.'), '5.2 kopia samych uszkodzonych');
    await pick(); await kept('odtworzenie do dziennika z uszkodzonymi'); same((await p.data()).decisions.length, 7, '6.1 bez powielania'); await done(p);
    // Uszkodzone pola wokół decyzji nie odcinają decyzji, a nieznany dokument nadal jest nietykalny
    p = await open({ data: journal([good], { lastCopyAt: '+012000-01-01T00:00:00.000Z', dirty: 'x' }) }); check(await p.has('Dobra'), '9.4 zła data kopii'); await done(p);
    for (const data of [journal([good], { version: 2 }), journal({ 0: good })]) {
      p = await open({ data }); check(await p.has('Nie udało się odczytać decyzji') && !await p.has('Dodaj decyzję'), '9.4 nieznany dokument'); same(await p.data(), data, '9.4 bez zmian'); await done(p);
    }

    // Fokus po błędzie zapisu, gdy wcześniej były błędy pól
    for (const n of [0, 1]) {
      p = await open(); await p.act('add'); await p.act('save'); await p.fill('#what', 'a'); await p.fill('#why', 'b'); await p.breakWrites(true); await p.act('save', n);
      check(await p.has('Nie zapisano decyzji') && await p.locator('.field-error').count() === 0, '9.2 komunikat po błędach pól');
      same(await p.evaluate(() => [...document.querySelectorAll('[data-action="save"]:not(#problem *)')].indexOf(document.activeElement)), n, '9.2 fokus na użytym „Zapisz”'); await done(p);
    }

    // „Zrób kopię” po powrocie w trakcie udostępniania
    p = await open({ data: journal([decision()]), share: 'ok' });
    await p.evaluate(() => { window.calls = 0; Object.defineProperty(navigator, 'share', { configurable: true, value: () => { calls++; return new Promise(r => { window.endShare = r; }); } }); });
    const button = p.locator('[data-action="export"]');
    await p.act('backup'); await p.act('export'); await p.act('back'); await p.act('backup');
    same([await button.innerText(), await button.getAttribute('aria-disabled')], ['Przygotowuję plik…', 'true'], '5.2 trwające udostępnianie widać po powrocie');
    await button.click({ force: true }); same(await p.evaluate(() => calls), 1, '5.2 jedno udostępnianie naraz');
    await p.act('import'); await p.evaluate(() => endShare()); await p.waitForTimeout(60); await p.settle();
    await p.act('dialog-no'); same(await p.focus(), 'import', '10.3 fokus po oknie zamkniętym po udostępnieniu');
    check(await p.has('Zrobiono kopię.'), '5.7 wynik po powrocie'); same([await button.innerText(), await button.getAttribute('aria-disabled')], ['Zrób kopię', null], '5.2 przycisk znów działa');
    await p.act('export'); same(await p.evaluate(() => calls), 2, '5.2 kolejna kopia'); await done(p);
  },

  async 'cofanie i aktualizacja'() {
    let p = await open({ data: journal([decision({ what: 'Pierwsza' })]) });
    const goBack = async () => { await p.evaluate(() => history.back()); await p.waitForTimeout(80); };
    await p.act('add'); await p.fill('#what', 'Szkic'); await goBack(); same(await p.title(), 'Dziennik decyzji', 'cofanie z nowej decyzji bez pytania');
    await p.act('add'); same(await p.inputValue('#what'), 'Szkic', 'szkic został po cofnięciu'); await goBack();
    await p.act('open'); await p.act('edit'); await p.fill('#what', 'Zmiana'); await goBack(); check(await p.has('Porzucić zmiany?'), 'cofanie z edycji pyta');
    await p.act('dialog-yes'); await goBack(); same(await p.title(), 'Dziennik decyzji', 'cofanie ze szczegółów');
    await p.act('backup'); await p.act('back'); await p.waitForTimeout(80); await p.act('open'); await goBack(); same(await p.title(), 'Dziennik decyzji', 'historia po „Wróć”'); await done(p);
    p = await open(); let loads = 0; p.on('load', () => loads++);
    await p.route('**/version.txt', r => r.fulfill({ body: 'nowsza\n' })); await p.reload(); await p.waitForTimeout(1500);
    same(loads, 2, 'nowsza wersja przeładowuje stronę raz'); await done(p);
  },

  // Udaje zachowanie iPhone'a: klawiatura zasłania 369 px, a widoczny obszar jest przesunięty.
  async 'klawiatura'() {
    const p = await open({ data: journal([decision()]), before: () => {
      const fake = { scale: 1, get height() { return document.activeElement?.tagName === 'TEXTAREA' ? 475 : innerHeight; }, get offsetTop() { return document.activeElement?.tagName === 'TEXTAREA' ? 200 : 0; } };
      Object.defineProperty(window, 'visualViewport', { value: fake });
    } });
    const inside = selector => p.locator(selector).evaluate(e => { const r = e.getBoundingClientRect(); return r.top >= 199 && r.bottom <= 676; });
    await p.act('add');
    for (const id of ['what', 'why', 'rejected']) {
      await p.locator('#' + id).evaluate(e => e.focus({ preventScroll: true })); await p.settle();
      await p.locator('#' + id).evaluate(e => e.scrollIntoView({ block: 'nearest' }));
      check(await inside('.top [data-action="save"]') && await inside('#' + id), 'górny „Zapisz” i pole nad klawiaturą: ' + id);
    }
    await p.locator('.scr').evaluate(e => { e.scrollTop = e.scrollHeight; });
    check(await inside('.pad [data-action="save"]'), 'dolny „Zapisz” przewija się nad klawiaturę');
    await p.evaluate(() => document.activeElement.blur()); await p.clock.runFor(1000);
    same(await p.locator('#app').evaluate(e => [e.className, e.getBoundingClientRect().height]), ['', 844], 'układ wraca po schowaniu klawiatury');
    await done(p);
  },

  async 'US10 dostępność'() {
    const long = 'Bardzodługiesłowobezspacji'.repeat(4);
    const list = [decision({ what: long, returnOn: day(-3), savedAt: at(-30), rejected: 'Coś', reviews: [{ on: day(-9), result: 'upheld', returnOn: day(-9) }] }), decision({ returnOn: null }), decision({ outdated: true }), decision({ returnOn: day(0) })];
    const full = journal(list), item = n => p => p.act('open', n);
    const states = {
      A1: [{ installed: false }], A1kopia: [{ installed: false, data: { ...full } }, async p => { await p.act('backup'); await p.act('install'); }],
      B1: [{}], B2: [{ data: journal([decision()]) }], B4: [{ data: full }], B4uszkodzone: [{ data: journal([null, ...list]) }], B1uszkodzone: [{ data: journal([null, 1]) }], B5: [{ data: 'x' }],
      B6: [{}, async p => { await add(p); await p.act('save'); await p.settle(); }],
      C1: [{}, p => p.act('add')], C3: [{}, async p => { await p.act('add'); await chip(p, 'own'); await p.act('save'); }],
      C5: [{}, async p => { await add(p); await p.reload(); await p.act('add'); await p.settle(); }], C6: [{}, async p => { await add(p); await p.act('cancel'); }],
      C7: [{}, async p => { await add(p); await p.breakWrites(true); await p.act('save'); }], C8: [{ data: full }, async p => { await item(0)(p); await p.act('edit'); }],
      D1: [{ data: journal([decision()]) }, item(0)], D2: [{ data: full }, item(0)], D3: [{ data: journal([decision({ outdated: true })]) }, item(0)],
      D4: [{ data: full }, async p => { await item(0)(p); await p.act('delete'); }], D5: [{ data: full }, async p => { await item(0)(p); await p.act('outdate'); }],
      D6: [{ data: full }, async p => { await item(0)(p); await p.breakWrites(true); await p.act('delete'); await p.act('dialog-yes'); }],
      E1: [{ data: full }, async p => { await item(0)(p); await p.act('uphold'); }],
      F2: [{ data: full, share: 'ok' }, async p => { await p.act('backup'); await p.act('export'); await p.settle(); }], F3: [{}, p => p.act('backup')],
      F5: [{ data: full }, async p => { await p.act('backup'); await p.act('import'); }],
      F7: [{}, async p => { await p.act('backup'); await p.setInputFiles('#file', { name: 'x', mimeType: 'text/plain', buffer: Buffer.from('x') }); await p.waitForTimeout(60); }],
      F9: [{ data: full, share: 'error' }, async p => { await p.act('backup'); await p.act('export'); await p.settle(); }]
    };
    for (const [name, [options, act]] of Object.entries(states)) {
      const p = await open(options);
      await p.emulateMedia({ reducedMotion: 'reduce' });
      if (act) await act(p);
      same(await p.evaluate(() => document.getAnimations().length), 0, '10.9 ruch ' + name);
      if (shots) await p.screenshot({ path: path.join(shots, name + '.png') });
      if (axePath) {
        await p.evaluate(fs.readFileSync(axePath, 'utf8'));
        const result = await p.evaluate(() => axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
        same(result.violations.map(v => `${v.id} ${v.nodes[0].html.slice(0, 80)}`), [], '10.1 axe ' + name);
      }
      const small = await p.evaluate(() => [...document.querySelectorAll('button, .chips label, textarea, input[type=date]')].filter(e => e.checkVisibility())
        .map(e => [e.dataset.action || e.id || e.innerText, e.getBoundingClientRect()]).filter(([, r]) => r.width < 44 || r.height < 44).map(([n, r]) => `${n} ${r.width}x${r.height}`));
      same(small, [], '10.7 pola dotyku ' + name);
      const wide = () => p.evaluate(() => [...document.querySelectorAll('html, .screen, .scr, dialog')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className || e.tagName));
      await p.setViewportSize({ width: 320, height: 640 }); same(await wide(), [], '10.6 szerokość 320 ' + name);
      await p.setViewportSize({ width: 390, height: 844 }); await p.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      same(await wide(), [], '10.6 tekst 200% ' + name);
      if (shots) await p.screenshot({ path: path.join(shots, name + '-200.png') });
      await done(p);
    }
    if (!axePath) console.log('  10.1 pominięte: brak axe-core');
    // 10.2 i 10.3: sama klawiatura
    let p = await open(); const key = async (...keys) => { for (const k of keys) await p.keyboard.press(k); };
    await p.locator('[data-action="add"]').focus(); await key('Enter'); await p.keyboard.type('Z klawiatury'); await key('Tab'); await p.keyboard.type('Bo tak');
    await key('Tab', 'ArrowRight'); same(await p.locator('input:checked').inputValue(), 'm1', '10.2 strzałki zmieniają termin');
    await key('Tab', 'Tab'); same(await p.focus(), 'save', '10.2 kolejność do dolnego „Zapisz”'); await key('Enter');
    same((await p.data()).decisions[0].returnOn, '2027-02-28', '10.2 zapis z klawiatury');
    await p.locator('[data-action="open"]').focus(); await key('Enter'); await p.locator('[data-action="delete"]').focus(); await key('Enter');
    same(await p.focus(), 'dialog-no', '10.3 fokus w oknie'); await key('Tab', 'Tab', 'Tab'); same(await p.focus(), 'dialog-yes', '10.3 fokus nie wychodzi');
    await key('Escape'); same([await p.focus(), await p.locator('dialog').count()], ['delete', 0], '10.3 powrót na przycisk'); await done(p);
  }
};

(async () => {
  await new Promise(resolve => server.listen(0, resolve));
  base = `http://localhost:${server.address().port}/`;
  browser = await (process.env.PRZEGLADARKA === 'webkit' ? webkit : chromium).launch();
  const only = process.argv[2];
  await Promise.all(Object.entries(tests).filter(([name]) => !only || name.includes(only)).map(async ([name, test]) => {
    try { await test(); console.log(name); } catch (error) { failed.push(name); console.log(`${name}: przerwane\n${error.stack.split('\n').slice(0, 9).join('\n')}`); }
  }));
  await browser.close();
  server.close();
  console.log(`\nSprawdzeń zaliczonych: ${passed}, niezaliczonych: ${failed.length}`);
  process.exit(failed.length ? 1 : 0);
})();
