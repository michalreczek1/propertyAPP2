# Lokalna kontrola kontrastu tekstu

Gałąź: `codex/text-contrast`. Punkt odniesienia: `6ed2789cf4b501984b3c72edf48b828ebf664edf`.
Zmiany służą ocenie lokalnej. Nie wdrożono ich na betę ani produkcję.

## Zakres

- `public/styles.css`: wspólne zmienne przeznaczone tylko dla tekstu; czytelniejsze nagłówki, podpisy, adresy, kody lokali i wybrane nieczytelne odcienie semantyczne. Oryginalne zmienne powierzchni i obramowań są zachowane.
- `public/app.js`: kolory podpisów inline, liter awatarów, etykiet wykresów i tekstu SVG obłożenia.
- `public/landing.css`: podpisy ekranów konta i tekst przycisków po najechaniu.
- `scripts/contrast-*.js`: izolowany lokalny podgląd, dane syntetyczne, pomiary i kontrole CSS.

Nie zmieniono treści, danych biznesowych, działania aplikacji, fontów, rozmiarów ani układu.

## Wyniki

Testy wykonano kolejno: smoke **117/117**, Playwright **53/53** (jeden worker). ESLint również przeszedł.
73 ujęcia głównych widoków i formularzy przy szerokościach 1440 i 390 px:
**4746 próbek**, przed poprawką **1964** niespełniające progu, po poprawce **0**.
To liczba obserwacji w ujęciach, nie unikalnych elementów całej aplikacji.
Porównanie geometrii: **0 zmian**. Kontrola CSSOM potwierdziła identyczność wszystkich deklaracji innych niż `color` i nowe zmienne przeznaczone dla tekstu.

| Tekst / komputer            |  Przed |     Po |
| --------------------------- | -----: | -----: |
| Termin                      | 1,58:1 | 6,13:1 |
| Wpłata                      | 1,58:1 | 6,11:1 |
| Media                       | 1,54:1 | 5,98:1 |
| Obłożenie – podpis KPI      | 2,70:1 | 6,37:1 |
| lokali – podpis pierścienia | 2,93:1 | 6,91:1 |
| Wolne – podpis              | 1,46:1 | 5,66:1 |

Próbnik porównuje zrzut zwykły ze zrzutem z przezroczystym tekstem. Kontrast liczy dla faktycznych pikseli tła pod glifami, z uwzględnieniem przezroczystości. Teksty Canvas i SVG są mierzone osobno. Dekoracyjne glify oraz nieaktywne kontrolki są wyłączone z oceny tekstu. Animacje wyłączono tylko w narzędziu pomiarowym.

Zrzuty powierzchni po ukryciu całego tekstu nie są bajtowo identyczne: w 19 ujęciach wystąpiły różnice od 1 do 147 pikseli (z 1,44 mln na komputerze). Nie stanowi to samodzielnego dowodu identyczności tła. Porównanie deklaracji tła/obramowań i geometrii pozostało identyczne; przejrzano również zrzuty wizualnie.

## Ograniczenie ekranów publicznych

Osobna kontrola prawdziwych szablonów logowania/rejestracji/resetowania wykazała pozostałe wyjątki na fioletowych przyciskach: około **4,27–4,37:1** w stanie zwykłym. Sam jednolity kolor tekstu nie rozwiązuje wszystkich tych przypadków na obecnym gradiencie: biel zawodzi na jaśniejszej części, czerń na ciemniejszej (np. 4,37:1 dla głównego CTA). Zachowano tła zgodnie z wymaganiem. Czarny tekst zastosowano jedynie w stanie hover, gdzie przechodzi pomiar na istniejącym jaśniejszym tle. Użytkownik wybrał zachowanie istniejących teł i opisanie wyjątków. Nie należy deklarować zgodności całej aplikacji bez zastrzeżeń.

## Odtworzenie

```powershell
node scripts/contrast-local-server.js
# W drugiej konsoli, po uruchomieniu serwera:
$env:PLAYWRIGHT_BROWSERS_PATH='C:\Users\micha\AppData\Local\ms-playwright'
node scripts/contrast-review.js before
node scripts/contrast-review.js after
node scripts/contrast-style-check.js
node scripts/contrast-public.js before
node scripts/contrast-public.js after
```

Wymagany zainstalowany Chromium Playwright (ścieżkę dopasować do komputera).
Podgląd przed: `http://127.0.0.1:8195`, po: `http://127.0.0.1:8196`.
Oba korzystają z tej samej odizolowanej, syntetycznej bazy w `data/contrast-review/runtime`.
Raporty i oryginalne zrzuty: `data/contrast-review/before` i `after` (ignorowane przez Git).
Przed kolejnym wdrożeniem wymagana akceptacja screenów przez użytkownika.
