# Klient webowy MT_SW / MT_SW web client

Licencja / License: GPL-3.0 ([tekst / text](../LICENSES/GPL-3.0.txt)).

## 🇵🇱 Polski

Folder `static/` to zbudowany klient [meshtastic/web](https://github.com/meshtastic/web)
(monorepo, `apps/web`) z commita `c78abda` (25.12.2026), dostosowany do MT_SW.
Zmiany w źródłach są w pliku `mtsw-web-client.patch`:

- ścieżka bazowa `/meshtastic/web/` (Vite `base`) oraz router na adresach z `#`,
  bo Home Assistant serwuje klienta jako pliki statyczne,
- logo, ekran błędu, grafiki urządzeń i tłumaczenia wczytywane spod ścieżki bazowej,
- kolorystyka MT_SW (złoto #F5C839, granat #2C2D3C) w zmiennych `--mt-*` w `src/index.css`,
- logo i ikony MT_SW w `public/`, nazwa „MT_SW” w tłumaczeniach, pełne
  polskie tłumaczenie (`public/i18n/locales/pl-PL/`); tłumaczenia (`public/i18n/locales/`) nie są w pliku patcha — po aktualizacji wyjściowego klienta trzeba w nich ponownie podmienić „Meshtastic” na „MT_SW” w sześciu miejscach (`common`: `app.title`, `app.fullTitle`; `connections`: `page.title`; `ui`: `app.title`, `app.logo`, początek `footer.text`) i dotłumaczyć nowe klucze w `pl-PL`.

Mapa: w komponencie mapy styl `mapStyle` jest wpisany w kodzie (standardowa mapa OpenStreetMap,
kafle `tile.openstreetmap.org`, bez klucza), a kafle są pobierane z `referrerPolicy: "origin"`
(`transformRequest`) — tak samo jak w mapie panelu. Zmiana jest w `apps/web/src/components/Map/MeshMap.tsx` (jest w pliku `mtsw-web-client.patch`).

Budowanie: `pnpm install`, zbudowanie `packages/sdk-kmp` (Gradle, JDK), potem w `apps/web`
`vite build`; zawartość `apps/web/dist/` kopiuje się do `static/`.

Po każdej przebudowie uruchom `python3 scripts/web_device_images.py`: wstawia nasze obrazki urządzeń (te same co w panelu, licencje w `static/devices/LICENSE.md`) zamiast obrazków wyjściowego klienta.

Integracja wysyła pliki klienta z nagłówkami COOP/COEP (izolacja cross-origin),
bo klient trzyma bazę w SQLite na OPFS. Bez izolacji działa dalej, tylko bez
trwałej bazy.

W widocznych tekstach wszystkich języków „Meshtastic” jest zastąpione przez „MT_SW” (poza znakiem towarowym i adresami stron). Stopka nie pokazuje hostingu Vercel, a „Zgłoś problem” prowadzi do repozytorium integracji.

## 🇬🇧 English

`static/` is a build of [meshtastic/web](https://github.com/meshtastic/web)
(monorepo, `apps/web`) at commit `c78abda` (2026-12-25), adapted for MT_SW.
Source changes are in `mtsw-web-client.patch`:

- base path `/meshtastic/web/` (Vite `base`) and a hash-based router, because
  Home Assistant serves the client as static files,
- logo, error screen, device images and translations loaded from the base path,
- MT_SW colours (gold #F5C839, navy #2C2D3C) in the `--mt-*` variables in `src/index.css`,
- MT_SW logo and icons in `public/`, "MT_SW" in the translations, and a full
  Polish translation (`public/i18n/locales/pl-PL/`); translations (`public/i18n/locales/`) are not in the patch — after updating the upstream client, "Meshtastic" has to be replaced with "MT_SW" again in six places (`common`: `app.title`, `app.fullTitle`; `connections`: `page.title`; `ui`: `app.title`, `app.logo`, start of `footer.text`) and new `pl-PL` keys translated.

Map: in the map component the `mapStyle` is inlined (standard OpenStreetMap map, tiles from
`tile.openstreetmap.org`, no key) and tiles are fetched with `referrerPolicy: "origin"`
(`transformRequest`) — same as the panel map. The change is in `apps/web/src/components/Map/MeshMap.tsx` (it is in `mtsw-web-client.patch`).

Build: `pnpm install`, build `packages/sdk-kmp` (Gradle, JDK), then `vite build` in
`apps/web`; copy `apps/web/dist/` into `static/`.

After every rebuild run `python3 scripts/web_device_images.py`: it puts our device pictures (the same as in the panel, licences in `static/devices/LICENSE.md`) in place of the upstream ones.

The integration serves the client files with COOP/COEP headers (cross-origin
isolation) because the client keeps its database in SQLite on OPFS. Without
isolation it still works, just without a persistent database.

In visible texts of all languages “Meshtastic” is replaced with “MT_SW” (except the trademark notice and web addresses). The footer no longer credits Vercel hosting, and “Report a problem” opens the integration repository.

## Przy przebudowie / When rebuilding

`static/icon.svg` (kopia `logo.svg`) i `static/logo_black.svg` nie są w patchu — trzeba je dodać ręcznie; panel pokazuje `icon.svg`. / `icon.svg` (copy of `logo.svg`) and `logo_black.svg` are not in the patch; add them by hand, the panel uses `icon.svg`.
