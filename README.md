# Job Board Scraper

Rozszerzenie Chrome (Manifest V3), które zbiera oferty pracy z polskich portali i eksportuje je do **jednego pliku JSON** pogrupowanego po firmach.

![Workflow](docs/screenshots/workflow.png)

## Obsługiwane platformy

| Platforma | Lista ofert | Pojedyncza oferta |
|-----------|-------------|-------------------|
| **JustJoin.IT** | `justjoin.it/job-offers/...` | `justjoin.it/job-offer/...` |
| **RocketJobs** | `rocketjobs.pl/oferty-pracy/...` | `rocketjobs.pl/oferta-pracy/...` |
| **OLX Praca** | `olx.pl/praca/...` | `olx.pl/oferta/praca/...` |

> Ustawiasz filtry **na stronie portalu** (miasto, typ umowy, wynagrodzenie itd.). Wtyczka scrapuje wszystkie oferty **widoczne na aktualnej stronie listy**.

---

## Jak to działa

```
Strona z filtrami
       │
       ▼
Content script ──► parsuje listę ofert (RSC / OLX state / DOM)
       │
       ▼
Service worker ──► pobiera szczegóły z API każdej oferty
       │
       ▼
Eksport JSON ──► jeden plik, oferty pogrupowane po firmach
```

1. **Lista** — content script odczytuje oferty z aktualnej strony (Next.js RSC na JustJoin/RocketJobs, stan strony lub karty DOM na OLX).
2. **Szczegóły** — service worker pobiera pełne dane z API portali (z lekkim rate-limitingiem).
3. **Eksport** — wynik trafia do jednego pliku `.json` z metadanymi i sekcją `companies[]`.

---

## Instalacja (Chrome)

### Wymagania

- Google Chrome lub Chromium (Manifest V3)
- Tryb deweloperski rozszerzeń

### Kroki

1. **Sklonuj repozytorium** (lub pobierz ZIP z GitHuba):

   ```bash
   git clone https://github.com/TWOJ-USERNAME/job-data-scraper.git
   cd job-data-scraper
   ```

2. Otwórz w Chrome: [`chrome://extensions`](chrome://extensions)

3. Włącz **Tryb deweloperski** (prawy górny róg).

4. Kliknij **Załaduj rozpakowane** → wybierz folder `job-data-scraper`.

5. Ikona wtyczki pojawi się na pasku rozszerzeń.

---

## Użycie

### Scrapowanie listy ofert

1. Wejdź na listę ofert na jednym z obsługiwanych portali.
2. Ustaw filtry na stronie (miasto, umowa, wynagrodzenie…).
3. Kliknij ikonę wtyczki.

![Popup — lista ofert](docs/screenshots/popup-list.png)

4. Naciśnij **„Zescrapuj wszystkie (N)”**.
5. Poczekaj na zakończenie — wtyczka pobierze szczegóły każdej oferty.
6. Otworzy się karta pobierania → kliknij **„Pobierz JSON”**.

![Strona pobierania](docs/screenshots/download-page.png)

### Zapisywanie pojedynczej oferty

Na stronie szczegółów oferty:

- użyj przycisku **„Zapisz tę ofertę”** w popupie wtyczki, albo
- kliknij pływający przycisk **„💾 Zapisz ofertę”** w prawym dolnym rogu strony.

### Ustawienia (opcjonalne)

Kliknij ⚙️ w popupie lub wejdź w ustawienia rozszerzenia:

- **Zapis plików** — podfolder w Pobranych, pytanie przy zapisie lub własny folder na dysku
- **Profil umiejętności** — lista technologii do porównania z wymaganiami oferty (pole `match` w JSON)
- **Auto-zapis** — automatyczne zapisanie przy otwarciu strony oferty

---

## Format eksportu

Jeden plik JSON na sesję scrapowania:

```json
{
  "meta": {
    "exportedAt": "2026-06-15T12:00:00.000Z",
    "source": "rocketjobs.pl",
    "label": "rocketjobs-wroclaw-rodzaj-pracy-praktyka-staz",
    "totalOffers": 7,
    "totalCompanies": 3
  },
  "companies": [
    {
      "name": "Flying Bisons",
      "website": "https://flyingbisons.com",
      "size": null,
      "offerCount": 1,
      "offers": [
        {
          "title": "UX/UI Design Intern",
          "url": "https://rocketjobs.pl/oferta-pracy/...",
          "salary": "4000–6000 PLN/mies.",
          "description": "...",
          "requiredSkills": ["Figma", "UI"],
          "match": { "percent": 75, "has": ["Figma"], "missing": ["UI"] }
        }
      ]
    }
  ]
}
```

![Przykład eksportu JSON](docs/screenshots/json-export.png)

Nazwa pliku: `{platforma}-{miasto}-{filtry}-{data}.json`, np. `olx-wroclaw-all-2026-06-15.json`.

---

## Struktura projektu

```
job-data-scraper/
├── manifest.json              # Konfiguracja rozszerzenia MV3
├── background/
│   └── service-worker.js      # Orkiestracja scrapingu i eksportu
├── content/
│   ├── list-scraper.js        # Parsowanie list ofert
│   └── detail-scraper.js      # Zapis pojedynczej oferty
├── popup/                     # UI wtyczki (popup)
├── options/                   # Strona ustawień
├── download/                  # Strona ręcznego pobierania JSON
├── lib/
│   ├── site-config.js         # Konfiguracja platform (JJ / RocketJobs / OLX)
│   ├── parse-rsc.js           # Parser JustJoin / RocketJobs (RSC)
│   ├── parse-olx.js           # Parser OLX
│   ├── parse-offer.js         # Merge danych RSC + API
│   ├── parse-offer-olx.js     # Merge danych OLX + API
│   ├── format-export.js       # Grupowanie po firmach → JSON
│   ├── download-utils.js      # Logika zapisu plików
│   └── skill-match.js         # Dopasowanie umiejętności
├── icons/                     # Ikony rozszerzenia
└── docs/screenshots/          # Zrzuty ekranu do README
```

---

## Ograniczenia

- Scrapowana jest **tylko aktualna strona** listy (brak auto-paginacji).
- Na OLX API może nie zwrócić wszystkich pól dla niektórych ogłoszeń — wtedy używane są dane z listy.
- Pobieranie pliku wymaga kliknięcia **„Pobierz JSON”** na dedykowanej karcie (najpewniejsza metoda w Chrome MV3).
- Korzystaj zgodnie z regulaminem portali, z których zbierasz dane.

---

## Rozwój

```bash
# Po zmianach w kodzie — odśwież rozszerzenie:
# chrome://extensions → przycisk „Odśwież” przy Job Board Scraper
```

Główne pliki do edycji przy dodawaniu nowej platformy:

1. `lib/site-config.js` — host, ścieżki, API
2. Nowy parser w `lib/` (lub rozszerzenie `parse-rsc.js` / `parse-olx.js`)
3. `manifest.json` — `host_permissions` i `content_scripts.matches`

---

## Licencja

[MIT](LICENSE) — możesz używać, modyfikować i udostępniać projekt.

---

## Autor

Stworzone przez [zielvik](https://github.com/TWOJ-USERNAME).

Jeśli projekt Ci pomógł, zostaw ⭐ na GitHubie!
