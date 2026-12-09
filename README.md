# My Footprints

A hand-painted globe of the places I have lived in, eaten at, wandered through and fallen for — from London and beyond.

- **Content:** a Notion database. Only entries marked as public appear on the site.
- **Globe & street map:** [MapLibre GL JS](https://maplibre.org/) with free tiles from [OpenFreeMap](https://openfreemap.org/). Map data © OpenStreetMap contributors.
- **Site:** [Astro](https://astro.build/), hosted on Vercel. It rebuilds once a day to pick up new Notion entries.

## How it works

`scripts/fetch-notion.mjs` runs before every build. It reads the Notion database, saves resized copies of the photos into `public/photos/` (Notion's own photo links expire after about an hour), works out each place's country from its coordinates, and writes `src/data/places.json`. The pages are then built as static HTML.

`/api/rebuild` triggers a fresh build through a Vercel deploy hook. Vercel's daily cron calls it, and it can also be opened by hand with the right key.

## Updating content

1. Add a place in Notion, fill in the fields, upload photos and tick **公開** (public).
2. Wait for the daily rebuild, or open `/api/rebuild?key=<CRON_SECRET>`.
3. The site updates in about 1–3 minutes.

Tips:
- **Latitude / longitude:** right-click a spot in Google Maps; the first number is latitude, the second is longitude.
- **Type** drives the filter buttons (Sights, Restaurants, Cafés, Museums, Markets, Parks, Bars, Shows).
- **Photos:** the first one is the cover. Use JPG or PNG under 5 MB; HEIC files are skipped.
- **Page body:** whatever is written inside the Notion page becomes the full write-up on the place page.

Fixed text such as the site title and the About section lives in `src/data/site.json`.

## Environment variables (Vercel)

| Name | What it is |
| --- | --- |
| `NOTION_TOKEN` | API token of the Notion connection that can read the database |
| `CRON_SECRET` | A long random string; protects `/api/rebuild` |
| `DEPLOY_HOOK_URL` | Vercel → Settings → Git → Deploy Hooks |

Optional: `NOTION_DATABASE_ID` to point at a different database.

## Development

```bash
npm install
npm run dev     # without NOTION_TOKEN it uses scripts/sample-places.json
npm run build
```
