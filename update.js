// Telefon i GitHub Pages pamiętają pliki do 10 minut. Adresy plików mają ?v=, a tu sprawdzamy,
// czy opublikowano nowszą wersję. Numer nadaje tools/stamp.cjs.
const VERSION = 'aa0070feb0';
const TRIED = 'dziennik-decyzji:proba-aktualizacji';

/** Przeładowuje stronę, gdy jest nowsza wersja. Bez internetu nic się nie dzieje. */
export async function updateIfNewer(canReload) {
  try {
    const answer = await fetch('version.txt', { cache: 'no-store' });
    if (!answer.ok) return;
    const latest = (await answer.text()).trim();
    if (!latest || latest === VERSION || sessionStorage.getItem(TRIED) === latest) return;
    await fetch('./', { cache: 'reload' }); // odświeża zapamiętaną stronę
    if (!canReload()) return;
    sessionStorage.setItem(TRIED, latest); // najwyżej jedna próba na wersję
    location.reload();
  } catch { /* brak sieci */ }
}
