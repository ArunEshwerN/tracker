# Watch History Ultimatum

A cinematic, poster-led, **local-first** film and television tracker.
Everything lives in `data/` on your own machine. Nothing leaves it unless you
connect a service yourself.

```
start.bat        open WHU (installs dependencies on first run)
stop.bat         stop the local server
scripts/setup.bat  install desktop + Start Menu shortcuts and the whu:// link
```

You can also quit from the **power button in the app's top bar** — no terminal
required.

---

## What's in the box

| | |
|---|---|
| **Home** | A rotating marquee of what you're mid-way through, headline numbers, up-next episodes, watchlist, recent plays, a 30-day rhythm chart and a genre breakdown. |
| **Discover** | Curated shelves (trending, in cinemas, airing, top rated) plus a full **advanced title search** — genres in *and* out, year and rating ranges, vote floor, runtime, language, streaming service — and a one-click hand-off of the same query to IMDb's own Advanced Title Search. |
| **History** | Every play, grouped by day with runtime totals, searchable and sortable. |
| **Lists** | Drag-to-reorder lists with filters, bulk move/copy, notes and a TMDB-powered add dialog. |
| **Progress** | Where you are in every series, with completion rings and rewatch counts. |
| **Stats** | All-time screen time, a year-long activity heatmap, rating distribution, weekday shape and your most-watched titles. |
| **Wrapped** | Monthly and yearly reviews. |
| **Detail pages** | Full-bleed backdrop, TMDB title logo, cast, crew, where-to-watch, seasons and episodes, recommendations, notes and the whole watch history. |

### Interaction

- <kbd>Ctrl</kbd>+<kbd>K</kbd> or <kbd>/</kbd> — command palette (TMDB search + every action)
- <kbd>T</kbd> — flip the theme
- <kbd>G</kbd> <kbd>D</kbd> <kbd>H</kbd> <kbd>L</kbd> <kbd>P</kbd> <kbd>S</kbd> — jump to Home, Discover, History, Lists, Progress, Stats

### Artwork

Every poster, backdrop, still and logo is fetched from TMDB **at the largest
size TMDB publishes**, downloaded once, and served forever from
`data/tmdb-images/`. The **Change poster / Change background** buttons on any
detail page open a browser of every artwork TMDB holds for that title, in
every language, with resolutions shown — no URL pasting.

---

## Sync

| Service | How |
|---|---|
| **Trakt** | Real two-way sync over the official API. WHU pushes plays, ratings and your watchlist, and pulls anything you scrobbled elsewhere. |
| **Letterboxd** | Letterboxd has no public write API, so WHU keeps `data/exports/letterboxd-diary.csv` continuously up to date. Upload it at [letterboxd.com/import](https://letterboxd.com/import/) — it matches every film by TMDB id. |
| **IMDb** | Same story: `data/exports/imdb-ratings.csv` and `imdb-watchlist.csv` are regenerated on every change and every sync run. |

Export files refresh a few seconds after any change. Trakt syncs on an
interval you choose in **Settings → Sync**, and on demand.

### Connecting Trakt

Trakt requires every app to use its own credentials.

1. Create an app at [trakt.tv/oauth/applications/new](https://trakt.tv/oauth/applications/new)
   with redirect URI `urn:ietf:wg:oauth:2.0:oob`.
2. **Settings → Sync → API keys** — paste the client ID and secret.
3. **Connect** — WHU shows a code, you approve it on trakt.tv, done.

Credentials and tokens are stored in `data/trakt-auth.json` and are only ever
used by the local server.

---

## Layout

```
index.html            app shell
vite.config.js
server/               the local backend, mounted onto Vite's dev server
  index.js            plugin entry
  lib/http.js         request helpers
  routes/
    control.js        health + graceful shutdown (the Quit button)
    data.js           tracker-data.json read/write
    cache.js          persistent TMDB metadata cache
    images.js         artwork proxy with a permanent on-disk cache
    trakt.js          OAuth device flow + authenticated API proxy
    exports.js        generated Letterboxd / IMDb sync files
scripts/              Windows launcher, stop script, shortcut installer
src/
  main.js             routes + page lifecycle
  core/               router, store, theme, links, palette, utils
  services/           tmdb, trakt, sync, exports
  ui/                 shell, cards, hero, modal, toast, rating, artwork, motion
  pages/              one module per route
  styles/             tokens → base → motion → shell → components → cards → pages
data/                 your library (git-ignored)
  tracker-data.json   the snapshot of everything you've logged
  tmdb-metadata/      cached TMDB records
  tmdb-images/        cached artwork
  exports/            generated Letterboxd / IMDb files
  trakt-auth.json     Trakt credentials and tokens
```

### Theming

`src/styles/tokens.css` holds two token sets — **dark** (a projection room)
and **light** (a gallery). Every component reads tokens only, so a theme is a
token swap and nothing else. Detail pages additionally sample the dominant
colour out of the artwork and expose it as `--art`, which buttons, meters and
section rules pick up.

---

## Development

```bash
npm install
npm run dev      # http://127.0.0.1:4173
npm run build
```

Data comes from [TMDB](https://www.themoviedb.org/); this product uses the
TMDB API but is not endorsed or certified by TMDB.
