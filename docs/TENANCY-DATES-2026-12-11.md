# Daty najmu i audyt spójności z 11 grudnia 2026

## Zasady obsługi

- Pole `end_date` zachowuje datę dokumentu. Podpisane aneksy zmieniają wyliczany termin dokumentu. Upływ tego terminu pozostawia najem, przypisanie i naliczenia w mocy.
- Akcja „Zakończ najem” zapisuje `tenancy_end_date`. Data dzisiejsza lub miniona kończy najem od razu. Przy dacie przyszłej najemca zajmuje lokal do końca wskazanego dnia. Pierwsza synchronizacja po tym dniu wykonuje decyzję i odnotowuje ją w historii.
- Przy zmianie najemcy pusta data końca poprzedniego najmu oznacza dzień przed startem następnego. Przy starcie jutro poprzednik zajmuje lokal do końca dzisiejszego dnia. Daty obu najmów nie mogą na siebie zachodzić w tym formularzu.
- Przy przyszłej zmianie najemcy formularz nie wystawia należności. Po rozpoczęciu najmu użyj „Generuj należności”. Za niepełny miesiąc aplikacja liczy dni kalendarzowe z uwzględnieniem obu krańców okresu. Podgląd pokazuje kwoty już zapisane i sygnalizuje różnice. Wcześniejsze należności wymagają osobnej korekty, jeśli kwoty uległy zmianie.
- Obłożenie za bieżący miesiąc pokazuje przypisania na dziś. Inne miesiące pokazują stan umów na ostatni dzień miesiąca dla obecnego zasobu lokali. Brak dokumentacji historycznej ogranicza kompletność tego widoku.

## Audyt produkcji przed migracją

Kontrola tylko do odczytu. SQLite zgłosił poprawną integralność i brak błędów kluczy obcych. Wszystkie 7 aktywnych umów miało zgodne przypisania. Po uwzględnieniu podpisanych aneksów 5 najmów było kontynuowanych po terminie dokumentu.

Wszystkie 7 grudniowych należności miało czynsz i media zgodne z warunkami umów i aneksów. Żadna nie miała bezpośredniego identyfikatora umowy. Z 516 należności 446 nie miało tego identyfikatora, w tym 386 z importu Excel. Nie stwierdzono duplikatów dla tej samej osoby, lokalu i miesiąca ani rozbieżności kwot wpłat z historią wpisów.

Nie zmieniano powiązań historycznych. Zgodność osoby, lokalu i okresu sama nie przesądza o tym, który dokument był podstawą rozliczenia. W produkcji nie było zakończonych umów wymagających odtwarzania poprzedniej daty dokumentu. Na starszych bazach migracja zachowuje znaną datę zamkniętego rekordu jako granicę rozliczenia. Utracony wcześniej termin dokumentu można potwierdzić tylko na podstawie historii lub dokumentacji.
