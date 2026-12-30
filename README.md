# Portfolio site

Astro site for Hanna Kessler — software projects and optional on-site demos. Hosted on Cloudflare Pages.

## Local

```powershell
npm install
npm run dev
```

Open http://localhost:4321

## Add a project

1. Copy a file in `src/content/projects/`
2. Fill in `githubUrl`, `liveUrl`, and/or `demoUrl`
3. Put screenshots in `public/images/projects/`

### Tech art pieces

Files with `kind: techart` appear on `/games`, and the first three (lowest `order`) on the home page. Projects in Development comes from `src/content/games/`: one box per file, linking to every piece whose `game` is that file's name, plus the write-up and dev log of its `project`. A box with a `demo` links only to that: copy a Unity web build in with `npm run demo:add -- "<build folder>" <game>`, and it plays at `/games/<game>/demo`. Run it again after each new build. The Shipped Games row comes from `src/content/shipped/`; text below the second `---` in each file is the write-up in its dropdown, under a heading and tags from `studio` and `tags`. Game Jams works the same way from `src/content/jams/`, newest `date` first, with the title as the heading `linkText` for the link, and `screenshot` for an image beside the write-up; `listed: false` takes a game off the page.

1. Copy a file in `src/content/projects/` and set `kind: techart` and `listed: false`
2. Put media in `public/images/projects/`, then set `image` and `video` at the top of the file
3. Set `listed: true` and push to publish it

While `listed` is `false`, a piece only shows in `npm run dev`. Cloudflare rejects any single file over 25 MB, so compress videos first.

On-site demos can live at a route such as `/projects/<name>` and be linked with `demoUrl`.

Site-wide name, email, and profile links live in `src/site.ts`.

## Cloudflare

This is a static Astro site. Cloudflare Workers serves `dist/` as assets (see `wrangler.jsonc`). The Worker name must stay `hannakesslerportfolio` to match the connected GitHub build.

Live URL: `https://hannakesslerportfolio.hanna-kessler10-portfolio.workers.dev`

| Setting | Value |
|---|---|
| Framework | Astro |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node version | `22` (see `.nvmrc`) |

| Variable | Example |
|---|---|
| `PUBLIC_SITE_URL` | `https://hannakesslerportfolio.hanna-kessler10-portfolio.workers.dev` |
| `PUBLIC_SECRET_NOTES_API` | `https://api.example.com/v1` |

Leave `PUBLIC_SECRET_NOTES_API` unset until the Secret notes API is on a public HTTPS URL. The demo will show an error until then; the rest of the site still works.

`/status` probes that same API (`/v1/status`, falling back to `/v1/config`) and shows reachability, the upload kill switch, and demo quota.

Local API proxy (`/v1` → `127.0.0.1:8787`) only applies to `npm run dev`.

## Dice Poker server

`/projects/dice-poker` is a two-player game. Static pages are still served straight from `dist/`; only `/api/*` runs the Worker (`src/worker.ts`), which sends each passcode to its own Durable Object room (`src/demos/dice-poker/room.ts`). The binding and migration are in `wrangler.jsonc`, and run on the Workers free plan.

`npm run dev` has no game server. To play locally, build and run the Worker:

```powershell
npm run build
npx wrangler dev
```

Then open http://localhost:8787/projects/dice-poker in two tabs or browsers.
