# Mennica — struktura frontendu

## Zasada
Każdy obszar interfejsu ma własny plik stylów i/lub skrypt. Zmiany w jednym komponencie powinny trafiać do jego modułu, a nie do wspólnego kodu strony.

## Pliki
- `index.html` — struktura dokumentu i znaczniki komponentów.
- `css/site.css` — globalny wygląd strony i komponenty poza radiem.
- `css/radio.css` — wyłącznie wygląd Mennica Radio.
- `css/chat.css` — wyłącznie wygląd czatu Public Chat (ładowany po `site.css`, przesłania stare reguły czatu).
- `js/site.js` — główna logika strony; zawiera współdzielone narzędzia oraz sekcje funkcjonalne (zakładki, newsy, kalkulatory, chat, efekty tła).
- `js/seasonal-popups.js` — sezonowe popupy postaci.
- `js/tbow-popup.js` — popup Twisted Bow.
- `js/clan-roster.js` — pobieranie i renderowanie listy członków/tickera.
- `js/radio.js` — odtwarzacz, domyślnie wyłączone lokalne słuchanie, kolejka, synchronizacja i heartbeat licznika słuchaczy.
- `../worker.js` — API i logika serwerowa; oddzielona od kodu przeglądarki.\n- `../migration_radio_listeners.sql` — tabela obecności słuchaczy Mennica Radio (wymaga zastosowania w D1).

## Konwencje zmian
1. Zmiana wyglądu komponentu trafia do jego arkusza CSS.
2. Zmiana zachowania komponentu trafia do jego pliku JS.
3. Nie dodajemy kolejnych globalnych listenerów ani stylów inline, jeśli można użyć modułu komponentu.
4. Selektory komponentów powinny być prefiksowane (np. `.mennica-radio-*`, `.chat-*`, `.news-*`), a zmienne lokalne trzymane w zakresie modułu.
5. API pozostaje w Workerze; frontend komunikuje się z nim przez jawne endpointy `/api/*`.
6. Każdy refaktor powinien zachować kontrakty DOM/API i być wykonywany małymi, weryfikowalnymi etapami.

## Ważne
Ten pierwszy etap jest refaktorem organizacyjnym: przenosi istniejące bloki CSS i JS do osobnych plików bez przepisywania ich logiki. Dzięki temu łatwiej lokalizować zmiany i ograniczać przypadkowe efekty uboczne. Głębszy podział dużego `js/site.js` na niezależne moduły wymaga osobnych etapów, bo część funkcji korzysta ze wspólnych helperów i stanu.
