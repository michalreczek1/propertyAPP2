# Przegląd pozostałych skutków wdrożeń — 11 grudnia 2026

## Zakres

Sprawdzono zmiany historii wpłat, rozliczeń i umów, finansowe podsumowania i eksporty, dokumenty, archiwizację oraz uprawnienia. Produkcyjne bazy i indywidualne rekordy pozostały na serwerze. Kontrola rzeczywistego API używa krótkiej sesji wyłącznie w procesie serwerowym i wypisuje tylko anonimowe wyniki.

## Potwierdzone i naprawione błędy

1. Zapis samej notatki po zaksięgowaniu wpłaty mógł usunąć automatyczną opłatę za spóźnienie. Obliczenie opłaty korzystało z nieaktualnego zapisanego statusu, a nie rzeczywiście zaksięgowanej kwoty.
2. Dopisanie wcześniejszej wpłaty zmieniało datę najnowszej wpłaty na należności. Wspólna funkcja księgowania zachowuje datę każdej operacji w niezmiennym rejestrze, a na należności pokazuje najpóźniejszą pozostałą znaną datę.
3. Cofnięcie dopasowania bankowego zapisywało ujemną korektę z dzisiejszą datą i zastępowało datę późniejszej ręcznej wpłaty. Korekta anulowania przypisania odnosi się teraz do daty oryginalnego wpływu; nie udaje nowej wypłaty w innym miesiącu i zachowuje pozostałe wpłaty.
4. Ponowny import XLSX mógł zdublować należność już przypisaną do umowy po zmianie indeksów bazy. Identyczny wpis jest zachowywany bez zmiany historii, a odmienne wartości wymagają ręcznej decyzji. Import pozostaje transakcyjny.

Każdy przypadek najpierw odtworzono na danych syntetycznych (testy kończyły się błędem), a następnie sprawdzono po naprawie. Nie przepisywano dotychczasowych produkcyjnych wpisów historii wpłat.

## Wyniki kontroli produkcji przed wdrożeniem

- 115 uwierzytelnionych odczytów API i 4 kontrole odmowy anonimowego dostępu.
- 84 miesięczne raporty: zgodność przychodów według portfela, nieruchomości i lokali.
- 9 eksportów: PDF, CSV należności i CSV wpływów dla trzech okresów; prawidłowe formaty odpowiedzi.
- Pobrano kontrolnie wszystkie 9 dokumentów, bez zapisywania ich poza serwerem.
- Zero zmienionych faktów finansowych względem kopii sprzed wdrożeń, zero niezgodności rejestru wpłat z saldami, zero grup zduplikowanych należności.
- Rejestr produkcji zawiera wyłącznie wpisy przejęte przy migracji (`legacy`), bez dopasowań bankowych. Wykryte przypadki nie wystąpiły w obecnych danych produkcyjnych.
- Dane finansowe i przypisania nie zmieniły się podczas odczytów. Integralność SQLite `ok`, zero naruszeń kluczy obcych.

Kontrolę izolacji kont i zapisów wykonano na odizolowanych danych w pełnym zestawie autoryzacji; na produkcji nie tworzono kont testowych ani wpłat.

## Testy

Pełny `npm run test:ci` wykonano sekwencyjnie: smoke 117/117, Playwright 58/58 oraz regresje autoryzacji/onboardingu, modelu najmu, bezpieczeństwa seedowania, finansów, niezmiennej historii wpłat, wersji raportów, rozwoju funkcji, kontynuacji najmu i importu XLSX. Przejrzano zrzuty widoków z testów.

Naprawiono też wyścig blokad w testowym sprzątaniu SQLite: transakcja od początku pobiera blokadę zapisu. Nie zmienia to produkcyjnych danych ani logiki aplikacji.

## Potwierdzenie po wdrożeniu

Wersję aplikacji `ba5e196` wdrożono na produkcję z odtwarzalną kopią i snapshotem. Powtórzone kontrole dały takie same wyniki: 115 uwierzytelnionych odczytów, 84 raporty, 9 eksportów, 9 pobrań dokumentów i 4 odmowy dostępu anonimowego. Dodatkowe 20 żądań rzeczywistego API potwierdziło 7/7 bieżących przypisań, zachowanie historycznych powiązań nieaktywnych najemców, zgodność 2 zamkniętych raportów i brak duplikatów bieżącego miesiąca. Kontrola danych finansowych, umów i integralności pozostała prawidłowa.

Scenariusze zapisów i cofania operacji przetestowano na danych syntetycznych. Na produkcji nie tworzono testowych wpłat, dopasowań, należności ani dokumentów. W sprawdzonym zakresie nie stwierdzono kolejnych regresji; nie jest to gwarancja braku błędów w każdej możliwej kombinacji danych i działań.
