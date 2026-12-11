# Incydent przypisań najemców — 11 grudnia 2026

## Przyczyna i zakres

Synchronizacja dodana w `6ed2789` uznawała aktywną umowę z minioną datą końca dokumentu za zakończony najem. Przy odczytach API usuwała `tenants.current_unit_id`, a następnie zmieniała obłożenie lokali. Wcześniejsza weryfikacja produkcji nie obejmowała sprawdzenia tych relacji na rzeczywistych danych.

Porównanie kopii wykonano na Proxmox, bez pobierania produkcyjnych baz lub indywidualnych danych:

- Kopia sprzed pierwszego audytu: 7 aktywnych najemców przypisanych, 7 zajętych lokali.
- Kopia sprzed wdrożenia poprawki kolorów: nadal 7 i 7.
- Stan incydentu: 7 aktywnych najemców, tylko 2 przypisanych i 2 zajęte lokale.
- 516 należności: brak dodanych/usuniętych pozycji i brak zmian kwot, dat wpłat oraz powiązań względem kopii sprzed audytów.
- 509 wpisów historii wpłat: sumy zgadzają się z saldami wszystkich należności.
- 2 zamknięte raporty: zapisane finansowe dane odpowiadają bieżącym faktom.

Już przed audytami 15 pozycji miało zapisany status `paid` mimo kwoty niższej niż należność. Nie jest to dowód dodatkowej wpłaty ani podstawy do umorzenia różnicy. Naprawa przypisań nie dopisuje pieniędzy, nie umarza sald i nie usuwa tej historii.

## Reguła potwierdzona przez użytkownika

Najem trwa do jawnego zakończenia przez zarządzającego. Upływ daty końca dokumentu przy trwającym najmie oznacza w tej aplikacji kontynuację na czas nieokreślony. Daty dokumentu pozostają niezmienione w historii. Reguła jest zapisana także w `AGENTS.md` i README.

Naprawa obejmuje obłożenie, naliczanie po nominalnej dacie końca, etykiety umów oraz odczyty najemców przez asystenta. Nieaktywnego najemcy nie wolno reaktywować w synchronizacji. Umowa przyszła nie zajmuje lokalu przed rozpoczęciem. Jawne zakończenie pozostaje wiążące, także wobec wcześniejszych podpisanych aneksów.

## Odtwarzanie danych

`scripts/recover-tenancy-assignments.js` domyślnie wykonuje tylko podgląd na serwerze. Wymaga jawnych ścieżek do bieżącej bazy i kopii. Zapis wymaga `--apply --expected-count N` i poprzedza go spójna kopia.

Naprawa przywraca wyłącznie utracone, jednoznaczne przypisania najemców do tych samych lokali, bez zmiany ich statusu. Obejmuje 5 aktywnych najemców oraz 9 historycznych powiązań nieaktywnych najemców. Powiązania historyczne nie zwiększają obłożenia. Sprawdza konflikty, zmiany zarządzającego w audycie, powiązania i stan umowy. Zapis odbywa się w jednej transakcji z audytem i kontrolą niezmienności tabel umów, finansów, raportów i ustawień. Całej produkcyjnej bazy nie zastępuje się starszą kopią.

## Weryfikacja

- Pełny `npm run test:ci`, kolejno, jeden worker Playwright.
- Końcowy smoke: 117/117; Playwright: 55/55.
- Osobny test kontynuacji i atomowego, idempotentnego odtwarzania przypisań.
- Regresje obejmują częściową wpłatę, zamknięcie miesiąca bez dopisywania pieniędzy, ciągłość naliczania, jawne zakończenie i powtarzane odczyty.
- Screeny danych syntetycznych: `test-results/tenancy-continuation-*`.
- Po wdrożeniu wymagane sprawdzenie rzeczywistego API produkcji: przypisania zgodne z kopią, 7 zajętych lokali, 5 kontynuowanych bezterminowo umów, brak duplikatów bieżącego miesiąca i zgodność całej historii finansowej oraz raportów.

Końcowa kontrola rzeczywistego API wykryła dodatkowo 9 utraconych powiązań dawnych najemców. Narzędzie odtwarzania rozszerzono i przetestowano również dla nieaktywnych osób: zachowuje ich status i nie oznacza lokalu jako zajętego. Weryfikacja obejmuje porównanie wszystkich historycznych powiązań z kopią, nie tylko bieżących siedmiu najemców.

## Wynik końcowej kontroli produkcji

Po odtworzeniu 5 bieżących i 9 historycznych powiązań oraz wdrożeniu `b2f7253` wykonano 20 uwierzytelnionych żądań rzeczywistego produkcyjnego API. Klucz sesji, token i rekordy pozostały na serwerze. Wynik:

- 7 aktywnych najemców przypisanych do dokładnie tych samych pokoi co przed wdrożeniami; obłożenie 7/7.
- 5 umów po nominalnej dacie końca kontynuowanych bezterminowo.
- Wszystkie powiązania nieaktywnych najemców zgodne z kopią; ich status nie został zmieniony.
- 7 istniejących należności bieżącego miesiąca, zero duplikatów; 7 pozycji w podglądzie następnego miesiąca (bez ich zapisywania).
- Pełna niezmienność sprawdzanych tabel umów, finansów, raportów i ustawień podczas odtwarzania i kontroli.
- 2 zamknięte raporty nadal zgodne z finansami. Kontrola integralności `ok`, zero naruszeń kluczy obcych.

Nie wyzerowano rzeczywistych sald, nie zatwierdzono automatycznie pozostałych miesięcy i nie dopisano wpłat. Historyczne rozbieżności opisane powyżej nie zostały zamienione w fikcyjne wpływy.
