# Mennica — zbiorczy audyt optymalizacji, 19.12.2026

**Zakres:** zlotych30/Miednica, optimization/request-reduction, commit bazowy dla tego raportu 08c07eb2d71d846581769965ecf42c5b0e4572b9. Dane izolowane; produkcja, main i kod RuneLite bez zmian. Nie są to dane rozliczeniowe Cloudflare.

## Zweryfikowany test natywnego D1

[GitHub Actions 50545316559](https://github.com/zlotych30/Miednica/actions/runs/50545316559), 5/5 PASS, w obu oknach 65 s zero błędów i potwierdzony powrót z awarii. Baseline: HTTP fallback, stary indeks obecności; wariant: WebSocket invalidations z okresową kontrolą HTTP, dokładny licznik i guarded expiry. Heartbeat w tych oknach nadal HTTP; pełny opt-in kolejnych flag porównywany w osobnych burstach. Bez rzeczywistego odtwarzacza, pluginu i pozostałych modułów strony.

| Użytkownicy | HTTP przed → po | Odczyty D1 przed → po | Zapisy D1 przed → po | Instrukcje SQL przed → po |
|---:|---:|---:|---:|---:|
| 1 | 32 → 9 | 426 → 116 | 8 → 5 | 272 → 77 |
| 10 | 320 → 90 | 6600 → 1151 | 80 → 41 | 2720 → 770 |
| 25 | 791 → 225 | 25872 → 2876 | 200 → 101 | 6701 → 1925 |
| 50 | 1574 → 500 | 83258 → 6252 | 400 → 252 | 13314 → 4200 |
| 100 | 3084 → 1000 | 286428 → 12502 | 800 → 502 | 25924 → 8400 |

Różne liczby cykli (scheduler, obciążenie i czas wykonania), dlatego nie przypisywać redukcji jednej fladze. Nie sumować procentów z odrębnych eksperymentów.

## Pojedyncze optymalizacje

- [50524536149](https://github.com/zlotych30/Miednica/actions/runs/50524536149): równoczesny publiczny odczyt radia 100 klientów: 1600→916 odczytanych wierszy D1; przy 1 kliencie 16→17. WS obecność 100→0 HTTP przy zachowaniu 100 wiadomości WS i 100 zapisów.
- [50530664741](https://github.com/zlotych30/Miednica/actions/runs/50530664741): stabilny heartbeat 8→7 odczytanych wierszy, 7→4 SQL, 1→1 zapis na użytkownika/odświeżenie. Rollback potwierdzony.
- [50545316559](https://github.com/zlotych30/Miednica/actions/runs/50545316559): dokładnie identyczny znacznik czasu 1→0 zapis; zwykła zmiana znacznika 1→1, 4 zbędne powiadomienia na jedno dedykowane połączenie radio→0. Nie jest to redukcja wszystkich heartbeatów ani wszystkich ramek.
- [50545316567](https://github.com/zlotych30/Miednica/actions/runs/50545316567): przeglądarka, desktop/mobile, 32/32 PASS. W oknie 65 s HTTP 503 z mockowanym WS, 39→11 żądań (radio 22→4, chat 6→1, admin 6→1, obecność 5→5). Nie ma aktywnego odtwarzacza ani sukcesu API. Telemetria osobno 60→20/60 s; współdzielenie w 1/2/5/10 kartach 20 żądań łącznie w symulacji. Nie dodawać tych wyników do powyższych bez wspólnego scenariusza.

## Inwentaryzacja modułów strony (źródła public/index.html i public/js)

| Obszar | Aktualna częstotliwość z kodu | Uwagi |
|---|---|---|
| Radio snapshot | 3 s fallback / 15 s przy WS | Exact D1; publiczne odczyty współdzielone tylko przy nakładaniu |
| Obecność | 15 s, wygasanie 45 s | Idle opt-in, WS opt-in, jawne przejścia HTTP |
| Telemetria RuneLite | próba co 1 s, opt-in adaptacyjnie co ~3 s | Jedna dzierżawa, hint WS; zależy od stanu odtwarzacza |
| Admin status | 10 s; opt-in 60 s zwykły użytkownik, 10 s uprzywilejowany | Nie cache'ować autoryzacji działań |
| Chat | 10 s fallback / 60 s przy WS | Alerty z WS; prywatny nick osobno |
| Boss tygodnia | 5 min + powrót do widoczności | Opcjonalne invalidacje, nie skracać bazowego okresu |
| Ogłoszenia nagłówka | 5 min + powrót do widoczności | Opcjonalne invalidacje |
| Discord events / tablica | 5 min gdy widoczna | Osobny endpoint od kalendarza; ręczne odświeżenie |
| Kalendarz Discord | 10 min gdy widoczny | Zachować niezależny format |
| WOM aktywność | 15 min | Zewnętrzny WOM, proxy jako fallback |
| WOM zmiany nicków | 15 min | Proxy, zewnętrzny WOM jako fallback |
| Roster/rangi | ładowanie strony | Fallback na statyczny JSON |
| Osiągnięcia/drop/CL | start, użytkownik, reset | Brak interwału sieciowego; zachować paginację |
| News | start i akcje użytkownika | Brak stałego interwału |
| GE/ceny | na żądanie kalkulatorów | Ruch zewnętrzny i/lub proxy, osobno mierzyć interakcje |
| Animacje/zegar/postęp | lokalne timery, nie wywołania HTTP | Nie liczyć każdej animacji jako zapytania |

Statyczna częstotliwość ≠ gwarantowana liczba żądań; widoczność, invalidacje, błędy, akcje użytkownika, opóźnienie i cache zmieniają wyniki.

## Kolejny test całej strony

`node scripts/build-staging.mjs request-reduction` tworzy wyłącznie izolowany profil testowy z aktualnymi flagami frontendowymi; nie dodaje konfiguracji produkcyjnej ani automatycznej migracji. Backendowe flagi nadal zależą od wcześniejszych migracji i weryfikacji. Dotychczasowe profile off/radio-chat bez zmian. Profil off pozostaje rollbackiem dla frontendu, backendowe flagi wyłącza się zgodnie z MODULES.md.

Rozszerzony test `tests/browser/request-audit.spec.mjs`: sukces lokalnych fixture API, radio wyłączone i aktywny słuchacz bez YouTube, HTTP fallback po zamknięciu WS, osobne metryki HTTP i WS, lista niezamodelowanych endpointów. Blokada sieci zewnętrznej. Wyniki w markerze FULL_PROFILE_REQUEST_AUDIT; nie traktować nieukończonego CI jako PASS. Pełne połączenie z prawdziwymi kontami, realnym YouTube, koszty oraz 15-minutowa sesja wszystkich modułów z interakcjami pozostają odrębnymi etapami.

## 20.12.2026 — wynik pierwszej próby pełnego profilu i długi test
- [50550630627](https://github.com/zlotych30/Miednica/actions/runs/50550630627): 32 PASS, 2 FAIL (desktop/mobile); w obu próbach pełnego profilu 1 odświeżenie WS w oknie 33 s zamiast oczekiwanych 2. Asercje idle i wcześniejszych scenariuszy przeszły, asercja HTTP fallback nie została osiągnięta. Nie rozstrzygnięto, czy wynika to z granicy interwału/współdzielenia, czy z innego zachowania.
- Poprawiona próba mierzy 65 s aktywnej obecności przed/po i 40 s fallback; zachowuje minimalną liczbę odświeżeń, modeluje dokładne 45 s wygaśnięcia, sprawdza przerwy między udanymi odświeżeniami, brak wygasłych snapshotów/odrzuconych WS i loguje każdą fazę przed asercją. Nie zmieniono logiki produkcyjnej ani czasu wygaśnięcia.
- `tests/browser/long-session.spec.mjs`: 16 minut czasu rzeczywistego, radio idle/aktywne przez 5 minut/idle, ręczne odświeżenie osiągnięć i tablicy Discord, automatyczne cykle 5/10/15 minut. Osobne zadania CI dla off/request-reduction × desktop/mobile, porównywalny scenariusz, surowe żądania i udane heartbeat'y oraz próby zewnętrzne zablokowane. Matrix ma wyłącznie izolowane fixture HTTP i mock WS; nie używa prawdziwego odtwarzacza, D1 produkcyjnego, pluginu ani Discorda i nie potwierdza kosztu Cloudflare. Nie łączyć 16-minutowych danych z natywnymi 65-sekundowymi pomiarami jako jednego eksperymentu. Marker LONG_SESSION_AUDIT; wyniki zapisane również przy niepowodzeniu.
