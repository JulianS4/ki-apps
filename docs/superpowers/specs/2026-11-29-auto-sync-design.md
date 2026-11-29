# Paket 3 – plans in Life OS, Notion and Google Kalender automatic (short design)

**Why:** changes made in Notion, in Google Kalender or by Claude reach the app by themselves; "Life OS aktualisieren" by hand is no longer needed for Notion's databases.

**Decided with the user**
- Training and nutrition plan live in Life OS (way A). Claude changes them through the API; the app's own editors stay. The Notion pages of the plans become an archive.
- Notion databases (Konten & Vermögen, Vermögensverlauf, Transactions, Bereiche, Business Log, Säulen-Check-in) stay the source of what they hold and are fetched automatically.
- Google Kalender comes in read-only through the calendar's secret iCal address.

**Approach**
- *Plans:* when signed in and after the first pull, a device stores the start plans (`train.plan`, `food.dishes`, `food.supps`, `food.shop`) if the server has none, so the server and Claude see them. New rights `training:schreiben`, `ernaehrung:schreiben`; REST `POST /v1/training/plan`, `POST /v1/ernaehrung/plan`; MCP tools `lifeos_trainingsplan_setzen`, `lifeos_ernaehrungsplan_setzen`. The server validates; exercises and dishes keep their ids when the name matches (training history stays linked), new ones get an id from the name.
- *Notion:* route `POST /sync` (right `sync`) in the same function. It finds the six data sources by title through the Notion API (token in the Supabase secret `NOTION_TOKEN`, no ids in the code), flattens the rows into the snapshot shape the import generator already reads, and stores it in `cx.inbox.notion`. The app, after a sync, turns a newer snapshot into a Life-OS-Import with the existing `fromNotion` (moved to a browser-safe module) and applies only its Notion part with the existing `planImport`/`applyImport`; `cx.inbox.done` notes which snapshot was applied, so other devices skip it.
- *Google Kalender:* the same `/sync` fetches the iCal address in the secret `GCAL_ICS_URL`, expands events (single, all-day, weekly/daily/monthly/yearly repeats with COUNT/UNTIL/INTERVAL/BYDAY, EXDATE) from 7 days back to 60 days ahead and stores them in `cx.gcal`. Kalender & Routinen shows them per day; the overview agenda and `/v1/heute` list today's.
- *Schedule:* `pg_cron` + `pg_net` call `/sync` every 15 minutes with an API key that only has the right `sync` (SQL in `003_sync.sql`, key entered there by the user).

**Non-goals:** writing back to Notion or Google; Notion text pages (the Obsidian vault mirrors them); Fitbit (Paket 5).

**Anti-goals:** a broken or half fetch wiping app data (a failed source leaves the last snapshot in place); Notion ids or personal data in the public repo.

**Left to the builder:** exact look of calendar events, wording.
