# Dziennik decyzji

Prosta aplikacja na iPhone'a do zapisywania decyzji projektowych: co ustalono, dlaczego i kiedy do tego wrócić. Nie ma serwera ani logowania. Decyzje zostają w pamięci przeglądarki na urządzeniu i nigdzie nie są wysyłane.

Repozytorium jest publiczne. Nie dodawaj tu plików kopii ani prawdziwych decyzji.

## Uruchomienie

Aplikacja nie wymaga budowania. Wystarczy dowolny serwer plików:

    python3 -m http.server 8000

## Pliki

- `app.js`: ekrany i akcje
- `store.js`: zapis i odczyt dziennika
- `backup.js`: plik kopii
- `keyboard.js`: górny pasek nad klawiaturą iPhone'a
- `update.js`: przejście na nową wersję mimo pamięci podręcznej
- `texts.js`: wszystkie teksty

## Przed każdym commitem

    node tools/stamp.cjs       # nadaje numer wersji, bez tego telefon może pokazać stare pliki
    node tests/kryteria.cjs    # kryteria akceptacji, wymaga Playwright (axe-core opcjonalnie)

## Dane w pamięci przeglądarki

- `dziennik-decyzji:dane`: `{ format, version, lastCopyAt, dirty, decisions }`
- `dziennik-decyzji:szkic`: niezapisana nowa decyzja
- `dziennik-decyzji:w-przegladarce`: pominięta instrukcja instalacji

Decyzja: `{ id, what, why, rejected, savedAt, returnOn, outdated, reviews: [{ on, result, returnOn }] }`.

Wpis z `decisions`, którego nie da się odczytać, zostaje na miejscu bez zmian, a w pliku kopii trafia do `unreadable`. Pozostałe decyzje działają normalnie.

Font Schibsted Grotesk jest na licencji SIL OFL 1.1 (`fonts/OFL.txt`).
