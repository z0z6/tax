# Asystent PIT

Aplikacja na **Windows, Linux i Androida**, która z pasków wynagrodzeń, list płac i rachunków do umów zlecenia (zdjęcia, skany, PDF) liczy podatek za cały rok i odpowiada na pytania:

- **czy przekroczysz drugi próg podatkowy** (i w którym miesiącu),
- **czy na koniec roku dopłacisz do urzędu skarbowego, czy dostaniesz zwrot – i ile**,
- **skąd bierze się dopłata** (kilku płatników, zaliczki 12% na zleceniu, PIT-2 u kilku płatników, koszty ponad limit, PIT-0 ponad limit),
- **co zrobić jeszcze w tym roku**, żeby jej uniknąć (wniosek o zaliczki 32% z art. 41a, wycofanie PIT-2 itd. – z wyliczonym efektem).

Obsługiwane umowy: **umowa o pracę, część etatu, umowa zlecenia, umowa o dzieło** (także umowy do 200 zł z podatkiem ryczałtowym).

## Jak to działa

1. **Dodaj dokumenty** – zdjęcie, skan albo PDF (także kilka miesięcy w jednym pliku). Tekst odczytuje lokalny OCR (Tesseract, język polski) – dokumenty nie opuszczają urządzenia.
2. **Sprawdź kwoty** – parser rozpoznaje brutto, składki, zdrowotną, koszty, zaliczkę, netto, PPK, kwoty narastające, miesiąc wypłaty, płatnika i rodzaj umowy (układ „etykieta–kwota”, tabelaryczny i blokowy). Każda kwota jest porównywana z wyliczeniem według przepisów – od razu widać błędy odczytu albo nietypowe ustawienia płatnika.
3. **Wynik roczny** – rozliczenie jak w PIT-37 (indywidualnie, z małżonkiem, jako samotny rodzic), z ulgą na dzieci, odliczeniami i daniną solidarnościową. Brakujące miesiące są szacowane (z kwot „narastająco” z paska albo jak pierwszy miesiąc), a miesiące do grudnia – prognozowane (jak ostatni miesiąc / średnia / własna kwota, premie i 13. pensja).

Dodatkowo: **kalkulator wynagrodzeń** (netto, koszt pracodawcy, wynik roczny przy danej pensji), raport **.docx**, eksport **CSV**, kopia zapasowa danych.

## Aktualne progi z internetu

Parametry (skala, kwota zmniejszająca, limit 30-krotności, płaca minimalna, koszty, stawki składek, limit PIT-0, danina) są zapisane per rok ze statusem prawnym (`obowiązuje` / `w toku legislacyjnym` / `prognoza`). Aplikacja aktualizuje je na dwa sposoby:

- **plik projektu** – [`params/params.json`](params/params.json) pobierany z tego repozytorium (raz dziennie przy starcie lub na żądanie; zwykłe żądanie GET, nic nie jest wysyłane),
- **weryfikacja z Claude** – Claude wyszukuje w sieci aktualny stan przepisów (podatki.gov.pl, ZUS, Sejm, Dziennik Ustaw) i pokazuje różnice ze źródłami; zmiany wchodzą dopiero po akceptacji.

Stan wbudowany (19.11.2026):

| Rok | Skala | Status |
|---|---|---|
| 2025 | 12% do 120 000 zł, 32% powyżej | obowiązuje |
| 2026 | 12% do 120 000 zł, 32% powyżej; limit 30-krotności 282 600 zł; płaca min. 4 806 zł | obowiązuje |
| 2027 | 12% do 130 000 zł, 24% do 150 000 zł, 32% powyżej (ustawa uchwalona 5–6.11.2026, czeka na decyzję Prezydenta); płaca min. 4 950 zł | w toku |

Aby zaktualizować parametry dla wszystkich użytkowników, zmień `src/renderer/lib/params.js` i wygeneruj `params/params.json` (test `npm test` pilnuje ich zgodności).

## Prywatność

- OCR i wszystkie obliczenia działają lokalnie; okno aplikacji na komputerze nie ma dostępu do internetu.
- Do AI trafia tylko: pytanie o przepisy (bez danych osobowych) albo – opcjonalnie, przy „Popraw odczyt z AI” – tekst dokumentu po usunięciu imion i nazwisk (z odmianą), PESEL, NIP, numerów kont, adresów i nazw płatników.
- Strażnik prywatności sprawdza każde zapytanie i blokuje wysyłkę, gdy wykryje dane osobowe; dziennik wysyłek jest w zakładce **Prywatność**.
- Możliwy tryb w pełni lokalny (Ollama) lub bez AI.

## AI

- **Konto Claude** (domyślnie na komputerze) – oficjalny Claude Code CLI, instalacja i logowanie z poziomu aplikacji.
- **Klucz API** (platform.claude.com) – także na Androidzie.
- **Ollama** – model lokalny, bez internetu.

## Budowanie

```bash
npm install          # kopiuje Tesseract, pdf.js, docx, Capacitor i fonty do src/renderer/vendor
npm test             # testy obliczeń, parsera, parametrów i strażnika prywatności
npm start            # uruchomienie (Electron)
npm run dist:linux   # AppImage
npm run dist:win     # Windows portable .exe
```

GitHub Actions (`.github/workflows/build.yml`) buduje AppImage, portable .exe i APK (Android, Capacitor). Tag `v*` tworzy wydanie z plikami. Stały klucz podpisu APK: sekrety `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` (bez nich powstaje tylko testowy APK debug, a wydanie z tagu `v*` kończy się błędem). Klucz utworzysz poleceniem `keytool -genkeypair -v -keystore asystent-pit.jks -alias asystentpit -keyalg RSA -keysize 4096 -validity 10000`.

## Zastrzeżenie

Wyniki mają charakter szacunkowy i nie są poradą podatkową. Ostateczne kwoty wynikają z informacji PIT-11 od płatników i zeznania rocznego (termin: 30 kwietnia roku następnego).
