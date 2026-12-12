# Daily Charts (Nuvio addon)

Two catalogs ranked daily from TMDB trending, plus an unranked Coming Soon row:

- **Top Movies Today**: out digitally or on disc in the US (or digital release within 3 days).
- **Top Shows Today**: already airing, or premiering within 7 days. Japanese, Chinese and Korean animation (anime, donghua) excluded.
- **Coming Soon**: movies and shows mixed, the 20 soonest from tomorrow to 30 days out (nothing out or airing today). Movies: first US digital release. Shows: English-language premieres, new seasons and returns after a 14+ day break (not weekly episodes; no kids, talk, reality, news or soaps). Only real releases count, not popularity: shows on a major streamer or US/UK/Canadian network, movies with a US theatrical run (popularity 3+), a streamer as producer, or already on a US service (`MAJOR_OUTLETS` in `lib/tmdb.js`). Declared as a `movie` catalog, but each item carries its own type (Nuvio reads it per item). Tunables: `comingSoon` in `DEFAULTS`; `mode: 'popular'` switches back to most-popular-20 with a floor.

Ranked cards get a glossy rank number; every card gets a status pill (see **Status labels** below). Landscape cards also show the top US subscription service carrying the title (bottom right), when there is one. Each catalog item carries:

| Field | What it is |
| --- | --- |
| `poster` | Portrait card, art per **Portrait art** setting |
| `landscapePoster` | Landscape card (Nuvio reads this and draws nothing over it), art per **Landscape art** |
| `background` | Clean TMDB backdrop, no overlays |
| `logo` | TMDB clearlogo |

No database or cron: catalogs are edge-cached for an hour and rebuild themselves.

Streaming availability data is provided by [JustWatch](https://www.justwatch.com), via TMDB.

Dates follow the Africa/Lagos calendar (`TIMEZONE` in `lib/tmdb.js`). Episodes airing within a day of today are re-dated from their exact [TVmaze](https://www.tvmaze.com) airstamp, so a Sunday 9pm ET episode reads "Airing Today" on Monday in Lagos.

## Status labels

First match wins. Windows live in `DEFAULTS` in `lib/config.js`.

**Movies**

| Label | When |
| --- | --- |
| Now on Blu-ray | Physical release in the last 7 days |
| Just Added | Digital release, days 0 to 3 |
| Now Streaming | Digital release, days 4 to 7 |
| Streaming *date* | Digital release within the next 3 days |

**Shows**

| Label | When |
| --- | --- |
| Premieres *date* | New series, up to 7 days out |
| New Season *date* | Season 2+, up to 7 days out |
| Complete Season | Binge drop (finale out on premiere day), for 7 days |
| Series / Season Premiere | Premiere day only |
| Airing Today | An episode airs today (finales show as Season / Series Finale) |
| New Series / New Season | Days 1 to 7 after a weekly premiere |
| Season Finale *date* | Finale airs within 7 days |
| Season / Series Finale | Finale aired in the last 7 days |
| New Episode | Episode aired 1 to 2 days ago |
| Airing *date* | Next episode within 7 days |
| Returns *date* | Same, after a gap of over 14 days |

**Coming Soon**

| Label | When |
| --- | --- |
| Streaming *date* | Movie's first US digital release, 1 to 30 days out |
| Premieres / New Season / Returns *date* | Show, 1 to 30 days out |

*date* reads "Tomorrow", then the weekday up to 5 days out ("Friday"), then "Oct 4".

After changing label logic, run `npm test` (`scripts/labels.test.js`, no network needed).

## Deploy

1. Import this repo into Vercel.
2. Environment variables:
   - `TMDB_API_KEY` (required)
   - `MDBLIST_API_KEY` (optional, fills `{mdblist_key}` in provider URLs)
3. Deploy. Install `https://<project>.vercel.app/manifest.json` in Nuvio.
   For wide cards with Nuvio's Landscape posters toggle left off, install `/landscape/manifest.json` instead. Same name, its own id, so it sits alongside a portrait install and changes nothing for other installs. The settings page builds either link (Portrait / Landscape toggle, not saved).

## Settings page: `/backstage-<key>`

| Setting | Options |
| --- | --- |
| Portrait art | Default TMDB, Alternate TMDB (textless + clearlogo), BetterPosters, Custom URL |
| Landscape art | Default TMDB (logo in image), Alternate TMDB (textless + clearlogo), Custom URL |
| Catalogs | Rename any row, set its order, and set its card orientation: Follow install (the install link decides), Portrait, or Landscape (forced on every install). Names and order are read at install: reinstall if a change doesn't show. Orientation applies on the next catalog refresh |

Alternate TMDB art rotates: each title steps through up to 4 visually distinct textless images, one per day, with change-over times staggered per title so a row changes a card or two at a time. Near-duplicate uploads are screened out, so a title with only one good image stays put. Tune with `artRotationHours` (0 = off) and `artRotationPool` in the settings file. Each change-over re-renders that card once, roughly 0.3 to 0.5s of CPU.

Custom URL placeholders: `{imdbId}` / `{id}`, `{tmdb_id}`, `{type}` (movie/tv), `{tmdb_key}`, `{mdblist_key}`, `{backdrop_path}`. Keys are filled server-side only.

Saving clears the cached catalogs and manifests (through Vercel's runtime cache API, no token), and rebuilt rows always read the saved settings fresh. Clients still hold their own copy: pull to refresh, or force-stop Nuvio.

The rank number and status tag fonts are set separately (Inter by default; also Geist, Roboto, DM Sans, Poppins, Manrope). To add one, put a static Bold TTF in `assets/fonts` and a line in `lib/fonts.js`.

One-time setup:

1. Vercel → Storage → create a **Blob** store (private) and connect it to the project (adds `BLOB_READ_WRITE_TOKEN`). No personal access token is needed.
2. Add `BACKSTAGE_KEY` (any string: the page lives at `/backstage-<that string>`).
3. Redeploy.

Set `BACKSTAGE_KEY` in Vercel to choose `<key>`; without it the page is disabled. Other tunables (region, catalog size, label windows; see `DEFAULTS` in `lib/config.js`) can be set in the settings file directly: `settings/topTwentyConfig.json` in the Blob store (keys the page doesn't show are kept on save).

## Layout

```
api/catalog.js   catalog JSON, picks art per setting
api/poster.js    renders a card (provider or TMDB image + overlays)
api/config.js    settings page
api/meta.js      fallback meta (lib/meta.js); list this addon after your main meta addon
lib/tmdb.js      trending, eligibility, status labels, art paths
lib/badge.js     rank badge, pill, vignette, clearlogo compositing
lib/art.js       alternate-art pools (near-duplicates screened out) and daily rotation
lib/config.js    defaults + settings file (Vercel Blob)
lib/fonts.js     selectable card fonts (assets/fonts)
lib/cardtag.js   card URL cache tag (v)
```

This product uses the TMDB API but is not endorsed or certified by TMDB.
