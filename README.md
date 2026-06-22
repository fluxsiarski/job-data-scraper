# Job Board Scraper

Rozszerzenie Chrome (Manifest V3), które zbiera oferty pracy z polskich portali i eksportuje je do **jednego pliku JSON** pogrupowanego po firmach.

**Wersja:** 2.4.2

![Workflow](docs/screenshots/workflow.png)

## Obsługiwane platformy

| Platforma | Lista ofert | Pojedyncza oferta |
|-----------|-------------|-------------------|
| **JustJoin.IT** | `justjoin.it/job-offers/...` | `justjoin.it/job-offer/...` |
| **RocketJobs** | `rocketjobs.pl/oferty-pracy/...` | `rocketjobs.pl/oferta-pracy/...` |
| **OLX Praca** | `olx.pl/praca/...` | `olx.pl/oferta/praca/...` |
| **Pracuj.pl** | `pracuj.pl/praca/...` | `pracuj.pl/praca/...,oferta,{id}` |
| **Talent Days** | `talentdays.pl/oferty-pracy-i-stazy/...` | `talentdays.pl/praca-i-staz/...` |
| **Indeed** | `pl.indeed.com/jobs?...` | `pl.indeed.com/viewjob?jk=...` |

> Ustawiasz filtry **na stronie portalu** (miasto, typ umowy, wynagrodzenie itd.). Domyślnie wtyczka scrapuje oferty z **bieżącej strony listy**; na OLX, Pracuj.pl, Talent Days i Indeed możesz też zebrać **wszystkie strony** jednym kliknięciem.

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

1. **Lista** — content script odczytuje oferty (RSC + scroll na JustJoin/RocketJobs, `__PRERENDERED_STATE__` na OLX, `__NEXT_DATA__` na Pracuj.pl, API z cursorem na Talent Days, DOM/stan na Indeed).
2. **Szczegóły** — service worker pobiera pełne dane (REST API na OLX/JustJoin, HTML przez kartę na Pracuj/Talent Days/Indeed — z rate-limitingiem).
3. **Eksport** — wynik trafia do jednego pliku `.json` z metadanymi i sekcją `companies[]`; plik pobiera się automatycznie po zakończeniu zadania.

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

4. **Zescrapuj tę stronę (N)** — tylko widoczne oferty na bieżącej stronie listy (na JustJoin/RocketJobs wtyczka najpierw przewija listę do końca).
5. **Zescrapuj wszystkie strony** — dostępne na OLX, Pracuj.pl, Talent Days i Indeed (automatyczna paginacja / „pokaż więcej”).
6. Postęp w zakładce **Zadania** — możesz uruchomić scraping na wielu kartach naraz.
7. JSON zapisuje się automatycznie w Pobranych; po pobraniu wpis znika z listy (chyba że włączysz opcję w ustawieniach).
8. Przycisk **×** usuwa plik z listy bez pobierania.

### Zapisywanie pojedynczej oferty

Na stronie szczegółów oferty:

- użyj przycisku **„Zapisz tę ofertę”** w popupie wtyczki, albo
- kliknij pływający przycisk **„Zapisz ofertę”** w prawym dolnym rogu strony.

### Ustawienia (opcjonalne)

Wejdź w ustawienia rozszerzenia (link „Opcje” w popupie):

- **Zapis plików** — podfolder w Pobranych, pytanie przy zapisie lub własny folder na dysku
- **Profil umiejętności** — lista technologii do porównania z wymaganiami oferty (pole `match` w JSON)
- **Auto-zapis** — automatyczne zapisanie przy otwarciu strony oferty
- **Zostaw pliki na liście po pobraniu** — domyślnie wyłączone; po pobraniu wpis znika z zakładki Zadania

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
├── lib/
│   ├── site-config.js         # Konfiguracja platform
│   ├── collect-offers.js      # Paginacja list, merge, limity zbierania
│   ├── parse-rsc.js           # Parser JustJoin / RocketJobs (RSC + scroll)
│   ├── parse-olx.js           # Parser OLX (stan + DOM + paginacja)
│   ├── parse-pracuj.js        # Parser Pracuj.pl
│   ├── parse-talentdays.js    # Parser Talent Days (API + cursor)
│   ├── parse-indeed.js        # Parser Indeed
│   ├── parse-offer.js         # Merge danych RSC + API
│   ├── parse-offer-olx.js     # Merge danych OLX + API
│   ├── parse-offer-pracuj.js  # Merge danych Pracuj.pl
│   ├── parse-offer-talentdays.js
│   ├── parse-offer-indeed.js
│   ├── format-export.js       # Grupowanie po firmach → JSON
│   ├── download-utils.js      # Auto-pobieranie, lista eksportów
│   └── skill-match.js         # Dopasowanie umiejętności
├── icons/                     # Ikony rozszerzenia
└── docs/screenshots/          # Zrzuty ekranu do README
```

---

## Ograniczenia

- JustJoin / RocketJobs: pełna lista wymaga przewinięcia strony (infinite scroll); brak paginacji URL.
- Zbieranie wszystkich stron: max **500 ofert** i **50 stron** (OLX/Indeed) na jedno zadanie — limity w `lib/collect-offers.js`.
- Pracuj.pl / Talent Days / Indeed: wolniejsze pobieranie szczegółów (ochrona przed rate limitem); przy blokadzie wtyczka kontynuuje z danymi z listy.
- Na OLX API może nie zwrócić wszystkich pól — wtedy używane są dane z listy.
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

[Wiktor Zieliński](https://github.com/fluxsiarski)
