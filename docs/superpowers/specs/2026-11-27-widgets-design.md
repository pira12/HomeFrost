# Widgets — design

Date: 2026-11-27 · Status: draft for approval

## Intent

Glassboard is a general-purpose, self-hosted homelab start page that anyone can install and customise from the admin page, with no YAML. It already finds apps automatically (Docker, TrueNAS). Widgets add live information at a glance: what's playing, what's downloading, what's coming up, whether the server and network are healthy.

Widgets must be **universal**. Any user picks widgets from a catalog, connects them to their own services, and arranges them. The set of supported services should cover what most homelabs run, and a user must be able to hook up a service we don't support without writing code.

This is the first of several projects (next: backgrounds, app customisation, more discovery sources, backup/import). It should not paint those into a corner, but it doesn't build them.

## Goals

- A **widget catalog** in the admin page: search or browse by category, add, configure, test, reorder, resize, remove.
- **One purpose-built widget per service**, designed around what that app actually does (Jellyfin shows who's watching with posters and progress; qBittorrent shows speeds and per-torrent progress; AdGuard shows blocked % with top blocked domains). Each widget can offer a few views and sizes.
- About **20 supported services at launch** (list below). Each one can be added several times, e.g. two AdGuard instances.
- A **Custom API widget** for services we don't support: URL, optional auth, and values picked out of the JSON response.
- Built-in widgets that need no service: **Clock**, **Weather** (Open-Meteo, no key), **System** (this host, or TrueNAS when connected).
- **Tile badges**: a small live value on an app tile (e.g. "3" pending requests on Seerr), reusing widget results.
- Works on phones, in light and dark mode, and in the existing glass look.

## Non-goals (this project)

- History, graphs over time, alerts or notifications.
- Third-party plugins or user-supplied code of any kind.
- Multiple dashboards/pages, user accounts.
- Drag-and-drop arranging (comes with the app-customisation project). Up/down reordering is enough now.
- Backgrounds, dock, folders, tile styles, Traefik/Dokploy discovery, import/export.

## Anti-goals (failure even if it "works")

- An API key or password reaches the browser, logs, or the public `/api/widgets` response.
- A slow or dead service makes the dashboard slow, hang or error. Each widget fails on its own and shows a calm error state.
- Anything from a service response is rendered as HTML, or used as a link/image URL without going through the server.
- Glassboard becomes a general request proxy that a dashboard visitor can point at arbitrary URLs.
- npm dependencies get added. The project stays zero-dependency (Node 22.4+ built-ins only).

## Constraints from the existing project

- Plain Node HTTP server (`server.js`), plain HTML/CSS/JS modules in `public/`, no build step, no framework.
- CSP: `script-src 'self'`, `connect-src 'self'`. The browser only talks to Glassboard, so all service calls happen on the server.
- State is one JSON file (`lib/store.js`, mode 600). Secrets follow the TrueNAS API key pattern: write-only in the admin UI (`apiKeySet: true`), never returned.
- Dashboard polls `/api/dashboard` every 15 s; `requireLogin` gates it.
- All text is rendered with `textContent`; URLs are validated as http(s).
- Many homelab services use self-signed certificates: TLS verification must be a per-widget choice and must never be changed process-wide. `lib/ws.js` shows the pattern (per-request `rejectUnauthorized`).

## Approaches considered

- **A. One purpose-built widget per service — chosen.** Each service gets its own server module and its own renderer, designed around that app's features. Best result per app and room to grow each widget over time. Trade-off: every service is real code on both sides, so coverage grows more slowly; mitigated by a shared toolkit (below) and by building services in parallel.
- **B. Generic layouts + service definitions.** Fast to extend and consistent, but every app is squeezed into the same few shapes. Initially picked, then dropped by the user in favour of A because apps differ too much.
- **C. Plugins in `/data`.** Runs third-party code inside the dashboard and breaks the security model. Rejected.

## Design

### Concepts

- **Widget type** — one per service or built-in (`jellyfin`, `sonarr`, `adguard`, `clock`, `custom-api`…). Lives in its own folder with two halves:
  - `lib/widgets/types/<id>.js` (server): metadata, config fields, views, sizes, and `fetch(ctx)` returning whatever data shape that widget needs, plus an optional `badge` value.
  - `public/js/widgets/<id>.js` (client): `render(container, data, { size, view })` that builds that widget's own UI.
- **Shared toolkit** so widgets look like one family without being forced into one shape:
  - Server: the `http` helper, secret handling, image tokens, output sanitising helpers (`text(s, max)`, `num(n)`, `list(arr, max)`).
  - Client: `public/js/widgets/kit.js` with building blocks — stat (big number + label), meter/progress bar, row (icon/poster, title, subtitle, right text), sparkline-free mini bars, status dot, empty and error states, formatters (bytes, speed, duration, relative time) — and `public/css/widgets.css` for shared widget styles. Widgets compose these and add their own bits.
- **Widget instance** — what the user added: type + view + settings + secrets + size + order + title.

### Widget type shape (guide, builder may refine)

```js
// lib/widgets/types/sonarr.js
export default {
  id: 'sonarr', name: 'Sonarr', category: 'Media', icon: 'sonarr',
  description: 'Upcoming episodes, download queue and missing episodes.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.10:8989' },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true, help: 'Settings → General' },
  ],
  views: { upcoming: 'Coming up', queue: 'Queue', overview: 'Overview' },
  sizes: ['small', 'medium', 'large'],
  options: [{ key: 'days', label: 'Days ahead', type: 'number', default: 7 }],
  badge: 'Items in queue',
  interval: 60,
  async fetch({ view, config, secrets, options, http, image, sanitize }) { /* -> { data, badge } */ },
};
```

`http` is the provided helper; `image(url, headers)` registers a service image and returns an opaque token (see Images). Types never use `fetch`, `https` or the filesystem directly. The client renderer only receives `data`, never config or secrets.

### Server

- `lib/widgets/http.js` — request helper on `node:http`/`node:https`: GET/POST JSON, per-call `rejectUnauthorized`, auth helpers (header, bearer, basic, query param, cookie-login for qBittorrent/Pi-hole-style session APIs), 8 s timeout, 2 MB response cap, redirects limited and http(s)-only. Error messages are generic and never include response bodies, URLs with credentials, or secrets.
- `lib/widgets/registry.js` — loads all types from `lib/widgets/types/*.js` at start, validates their metadata, exposes the catalog (without functions) for the admin UI.
- `lib/widgets/engine.js` — runs widget instances:
  - Polls each instance on its interval (type default, user may raise; minimum 10 s, default 30 s; clock/weather handled separately, weather every 15 min).
  - Only polls while someone has viewed the dashboard in the last few minutes (no need to hammer services for an empty room); first view triggers an immediate fetch.
  - One in-flight request per instance; results cached as `{ data, badge, error, updatedAt }`. Errors keep the last good data for a while and mark it stale.
  - Applies a generic safety pass to every type's output (strings capped, numbers finite, arrays capped at ~50, nesting depth capped, total JSON size capped, only plain data) so a buggy type can't break the page. Each type is also expected to return only the fields its renderer uses.
- `lib/widgets/types/custom-api.js` — the Custom API widget: URL, method (GET/POST with optional JSON body), optional headers (values stored as secrets), and up to 6 fields each { label, path, format }. `path` is a simple safe dot/bracket path (`data.items[0].count`, `items.length`), evaluated without `eval`. Shows values as stats, or as a list when the path points at an array plus per-row title/subtitle paths.
- State: `state.widgets = [{ id, type, view, title, size, order, interval, verifyTls, config: {...}, secrets: {...}, badgeApp?: appId }]`. Secrets are saved like the TrueNAS key and never leave the server.
- Routes:
  - `GET /api/widgets` — same gate as `/api/dashboard` (`requireLogin`). Returns ordered instances `{ id, type, view, title, size, icon, data, error, stale, updatedAt }`. No config, no secrets. (Could be folded into `/api/dashboard`; builder's call.)
  - `GET /api/widget-image/:token` — streams an image registered by a widget type (posters, avatars). Tokens are random, map to a URL+headers server-side, expire after ~1 h, image types only, size-capped. This is the only way a service image reaches the browser.
  - Admin (session required, same-origin JSON, existing patterns): `GET /api/admin/widgets/catalog`, `GET/POST /api/admin/widgets`, `PUT/DELETE /api/admin/widgets/:id`, `POST /api/admin/widgets/test` (run one fetch with the unsaved form, return data or a readable error — e.g. "401 from Sonarr: check the API key"), `POST /api/admin/widgets/reorder`.
- Weather: Open-Meteo forecast API + its geocoding API to turn a typed city into lat/lon in the admin form. Units: metric/imperial setting.
- System widget: this host via `os` (CPU load, RAM, uptime), plus disk usage of `/data`'s filesystem via `fs.statfs`; when TrueNAS is connected, pool usage/health and temperatures from the existing TrueNAS client.

### Dashboard

- Widgets appear in a **widget area between the search bar and the app groups**, in the user's order. Sizes: `small` (1 grid column), `medium` (2 columns), `large` (full width on desktop). Phones: one column, small widgets two per row.
- Same glass card style as tiles. The dashboard loads each type's renderer module on demand (`import('/js/widgets/<id>.js')`). Each widget shows its icon + title, its own content, and a quiet stale/error state ("Can't reach Sonarr" + last updated time) instead of failing the page.
- Respects `prefers-reduced-motion`; numbers update without layout jumps.
- Tile badge: if a widget is linked to an app (`badgeApp`), its `badge` value is shown as a small pill on that tile.
- Admin setting "Show widgets" on/off (Appearance), so the board can stay minimal.

### Admin

- New **Widgets** tab:
  - List of added widgets (icon, title, service, status dot, size, up/down, edit, delete).
  - "Add widget" opens the catalog: search box, categories, built-ins first, Custom API at the end.
  - Editor form generated from the type's `fields`, `views`, `sizes` and `options`. Secret fields are write-only ("saved — enter a new value to replace"). "Test" button shows a live preview using the real widget renderer, or the error. Fields for size, title, refresh interval, verify-TLS, and "show as badge on app…".
- Same visual language and patterns as the existing Apps tab and editor.

### Launch services (≈20)

Media: Jellyfin, Plex, Emby (now playing, library stats) · Sonarr, Radarr, Lidarr (coming up, queue) · Seerr / Overseerr / Jellyseerr (requests; one widget, API-compatible) · Prowlarr (indexer health)
Downloads: qBittorrent, Transmission, Deluge, SABnzbd, NZBGet
Network: AdGuard Home, Pi-hole (v6 API), Gluetun (VPN status + public IP), Traefik (routers/services/errors), Tailscale is out (needs the cloud API)
Home & monitoring: Home Assistant (chosen entities), Uptime Kuma (status page), Proxmox (node usage), Scrutiny (disk health)
Files & photos: Immich (photos/videos/storage), Nextcloud (serverinfo)
Built-in: Clock, Weather, System, Custom API

Each widget is designed around its app — the builder decides per service what's worth showing in each view and size, using the service's public API docs. Each service ships with tests against **recorded fixture responses** (no live services needed), based on each service's public API docs.

## Security

- Secrets: write-only, stored server-side (file mode 600), never in any API response, never in logs or error messages.
- Only admins configure widget URLs. Visitors can't make the server call anything; the image endpoint only serves tokens the server created.
- Per-widget TLS verification, default **on**, with a clear "self-signed certificate? turn this off" hint on TLS errors.
- Timeouts, response caps, row caps, and string caps everywhere; every widget's output is checked before reaching the browser.
- Dashboard renders all widget content with `textContent`; links in widget data (if any) must be http(s) and are validated server-side.
- CSP unchanged (`img-src` already allows self).

## Testing

- `node --test` (built in, no deps). Unit tests for http helper limits, safe path evaluation, engine scheduling/caching/error isolation, output safety pass, secret redaction, image tokens.
- Each widget type: fixture-based tests for every view, including an error/401 fixture.
- A demo mode extension (`DEMO=1`) with fake data for every widget type and view, so the UI can be checked without services.

## Left to the builder

- What each widget shows per view and size, within the shared toolkit and design system.
- Exact JSON shapes beyond the above, CSS details within the existing design system.
- Whether `/api/widgets` is separate or folded into `/api/dashboard`.
- Poll back-off details.
