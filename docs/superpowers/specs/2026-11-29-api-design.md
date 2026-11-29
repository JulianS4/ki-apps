# Life OS API + Claude connection – Design (short)

**Why:** other tools – first of all Claude – read Life OS directly and can add entries, so "Life OS aktualisieren" is no longer needed in the direction app → Claude. Later packages (Notion, Google Kalender, Obsidian, Fitbit) write through the same server.

**Goals**
- Own API keys, made and revoked in Einstellungen; shown once, stored only as SHA-256 hash; rights per area (read) plus writing tasks and notes.
- One server function `lifeos` (Supabase Edge Function, one file to paste):
  - REST: `GET /v1`, `GET /v1/heute`, `GET /v1/<bereich>`, `GET /v1/suche?q=`, `POST /v1/aufgaben`, `POST /v1/notizen`.
  - MCP (Streamable HTTP, JSON responses) at `/mcp` for Claude: tools Überblick, Bereich lesen, Suche, Aufgabe anlegen, Notiz anlegen.
- Every call logged (key, path, status); more than 60 calls a minute per key → 429.
- Writes land in the `kv` table with compare-and-set like the app's own push, so devices pull them on their next sync and merge entry by entry.

**Non-goals:** OAuth; writing other areas than tasks and notes (comes with the integrations); webhooks.

**Anti-goals:** the service_role key ever leaving Supabase; plain keys stored anywhere; one key reaching another user's data.

**Approaches**
1. *One Edge Function reading `kv` with the service role (chosen):* the function knows the owner from the key and filters every query by that user id. Data stays where the sync already puts it; one file to deploy.
2. Separate views per area exposed through PostgREST with a custom key check – needs a JWT per tool, clumsy for Claude and Shortcuts.
3. A server outside Supabase – another account, another place for secrets.

**Decided**
- Key format `lo_` + 40 random base62 characters; prefix `lo_xxxx` kept visible to tell keys apart.
- Auth and rate limit in one SQL function `api_auth(hash)` (security definer, only for service_role): returns user id, key id, scopes, and whether the limit is hit; logs the call and stamps `last_used_at`.
- Server writes through `kv_api_put(uid, key, value, base)` (service_role only), same compare-and-set rule as `kv_push`; the function retries three times.
- MCP auth: `Authorization: Bearer lo_…` header, or the key as last path segment `/mcp/lo_…` for clients that only take a URL (claude.ai custom connector). The URL form is a secret link – use a key that may only read, revoke it if the link leaks.
- Areas and their keys are one table in the function; `*:lesen` reads everything.
- "heute" is computed in Europe/Berlin.
- The function must run with "Verify JWT" off (it checks its own keys).

**Left to the builder:** wording of tool descriptions, the exact summary fields.
