# Powiązania należności z umowami

## Podgląd na serwerze

W katalogu aplikacji ustaw `DB_FILE` na właściwy plik SQLite. Uruchom `node scripts/link-historical-charges.js`. Domyślnie narzędzie otwiera bazę tylko do odczytu. Zwraca liczebności, skrót planu i sumę kontrolną chronionych danych. Wdrożenie i migracja schematu nie uruchamiają naprawy.

Wpis może zostać powiązany, jeśli ma zgodnego właściciela, lokal, najemcę i dokładnie jedną umowę obejmującą pełny miesiąc. Czynsz i media muszą odpowiadać warunkom z uwzględnieniem podpisanych aneksów. Data końca dokumentu sama nie kończy najmu.

Skrypt pomija zamknięte należności i miesiące z zapisaną wersją raportu, także gdy kwoty są zgodne. Pozycje bez jednoznacznej umowy, ze zmianą kwot w trakcie miesiąca, z niepełnym okresem lub inną kwotą wymagają osobnej weryfikacji. Nie należy dopisywać umów na podstawie samych wpłat.

## Zapis i kontrola

1. Wykonaj spójną kopię online i sprawdź jej integralność. Przetestuj operację na roboczej kopii na serwerze.
2. Porównaj liczebności oraz skrót planu z podglądem na właściwej bazie.
3. Uruchom `node scripts/link-historical-charges.js --apply SKRÓT_PLANU` z właściwym `DB_FILE`. Skrypt ponownie wyznacza plan w transakcji i odrzuca zmienioną listę powiązań. Aktualizuje wyłącznie puste pola `payments.contract_id` oraz dodaje wpisy do dziennika audytu.
4. Powtórz podgląd. Liczba pozostałych jednoznacznych dopasowań powinna wynosić zero. Porównaj sumy kontrolne, historię wpłat, wersje raportów i liczbę zapisów w dzienniku. Ewentualną korektę wykonuj wyłącznie na wskazanych rekordach, zachowując późniejsze operacje.
