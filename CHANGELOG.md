# Changelog

All notable changes to Butler (formerly HomeFrost) are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org).

## [Unreleased]

## [1.3.1] - 2026-12-04

### Fixed

- **Jellyfin** widgets and search said "Access denied (HTTP 401)" on newer Jellyfin servers, which turn off the old `X-Emby-Token` header. Butler now sends the API key as `Authorization: MediaBrowser Token="…"`, which every supported Jellyfin version accepts. Emby is unchanged.
- **qBittorrent 5.2 and later**: signing in said "Access denied: check the username and password" even with the right password, because qBittorrent now answers a good sign-in with an empty 204 instead of "Ok.".

## [1.3.0] - 2026-12-04

### Added

- **A new widget fills in its URL** from the app Butler found for that service (the container's own address, also behind a reverse proxy) and puts its badge on that app.

### Changed

- **Reverse proxy sites find their container by address**, not only by name: the address Traefik or Nginx Proxy Manager forwards to (a container's IP, name or compose service with its port), then a published port, then the name. TrueNAS apps such as `ix-jellyfin` now get their `https://` address from Traefik even when the router is called something else, and their status check follows.

## [1.2.0] - 2026-12-04

### Added

- **Assistant**: a chat on the dashboard (the bow-tie button, or `Ctrl+K` and a question) that answers questions about your homelab, such as "is anything down?" or "what's downloading?". It looks at your apps and their status checks, the widgets' latest data, the server and your bookmarks, and says what it looked at. It never sees keys or passwords. When you're signed in as the admin it can also **pause and resume** Pi-hole, AdGuard Home, qBittorrent, Transmission, Deluge, SABnzbd and NZBGet (for a set time or until resumed), **add widget cards** and set up **rules** ("tell me when the Sonarr queue is over 10 for 15 minutes": a message through your alert channel when a widget's value crosses a line, and when it's back; listed under Status & alerts → Rules), but only after you approve a card that says exactly what will happen; declining, stopping or not answering changes nothing. Set it up under Dashboard → Assistant with any OpenAI-compatible server (Ollama, LM Studio, OpenRouter, OpenAI) or Anthropic; a key is only sent to the server it was entered for. Off by default; signed-in use only unless you allow everyone, with a rate limit. In the chat, `/` brings up commands (`/status`, `/downloads`, `/pause pi-hole 10`, …), `@` names an app or widget exactly, a menu switches between the models you list, a microphone button dictates a question and a speaker button reads answers aloud. Answers show the steps it took, the **live card** of a widget it read (or the apps that are down), a timer while it thinks, copy and ask-again buttons, how long it worked and suggested follow-up questions; an approval is one row with the change and a **Pause** / **Set up** / … button. On a wide screen the chat is a large panel over a blurred dashboard. Inspired by Valet's assistant.
- **Wall display** at `/wall`, for a wall tablet or a spare monitor: a big clock, the dashboard's ring gauges (down apps first) and live updates, and the widgets of the pages you pick under Dashboard → Wall display, taking turns. Pages with more widgets than fit become extra screens. Links don't navigate away, the screen is kept on (over https), it dims at night, the pointer hides, and a touch holds the page. `/wall?page=<id>` keeps one page on a screen. A page can show **only at certain hours, while something plays or downloads, while an app is down, or while a widget's value crosses a line**, and can **jump in** as soon as it does. **Controls** on the wall (off by default, signed in, or everyone) pause and resume ad blocking and downloads, asking first for how long.
- **Command palette**: `Ctrl+K` / `⌘K` on the dashboard jumps to any app, bookmark or page, or does something: edit the layout, open the wall display, add a widget, change the look, sign in or out, or search the web. Signed in, it also **searches inside your services**: the libraries of Jellyfin, Emby and Plex, the series, movies and artists in Sonarr, Radarr and Lidarr, documents in Paperless-ngx and books in Audiobookshelf, each with its poster or cover and opening in that service.
- **Live updates**: an open dashboard hears straight away when an app goes down or comes back, a widget has new data, or something changes in the admin page, and the CPU, memory and storage rings move every few seconds; no reloading. It uses one Server-Sent Events connection (`/api/live`, with the same sign-in rule as the dashboard), and falls back to checking every 15 seconds if that connection drops. Behind a reverse proxy, make sure it doesn't buffer responses (nginx: `proxy_buffering off`, or Butler's `X-Accel-Buffering: no` header does it).
- **How things are doing, at a glance**: the pill at the top right is now a row of ring gauges. An app that is down shows as its own icon in a red ring (click it to open the app), then a ring for how many apps are up, and the server's CPU, memory and storage use, turning yellow from 70 % and red from 90 %. Hover it for the host name, uptime and load. On a phone it gets its own row. It also shows, from the widgets on your dashboard, **what's playing** (Plex, Jellyfin, Emby, Tautulli), **what's downloading** and how fast (qBittorrent, Transmission, Deluge, SABnzbd, NZBGet), the **weather** and your **next calendar event**; hover or tap one for the details (each stream with its progress, each download with its speed and time left, today and tomorrow's forecast, the next few events).
- **Import from another dashboard**: Security → Import reads a Homepage, Dashy, Heimdall or Homarr config and adds its links as apps in the same groups (and Homepage's bookmarks as bookmark groups), with a preview first. Keys and passwords are left behind, and the summary says which services had a widget to set up again.
- New widgets: **Healthchecks**, **Syncthing**, **changedetection.io**, **Miniflux**, **Hacker News** and **GitHub releases**.
- **116 more services** from a widget catalog adapted from [Valet](https://github.com/askvalet/valet) (MIT; see NOTICE): Grafana, Prometheus, Netdata, Zabbix, Tailscale, Headscale, OPNsense, pfSense, UniFi, MikroTik, Authentik, CrowdSec, Gitea, GitLab, Vaultwarden, Bazarr, Tdarr, Ombi, Kopia, Duplicati, Unraid, Synology DiskStation and many more. Each card shows that service's key numbers; sign-in by API key, username and password (the session is kept), or none. `scripts/import-valet-catalog.js` regenerates the catalog from a Valet checkout. Their cards draw shares as ring gauges and states as coloured labels, give each number a line chart of the last six hours, and Proxmox Backup Server, Kopia and Duplicati have a **Backups** view listing every job, with failed and overdue ones first.

### Changed

- **HomeFrost is now Butler**, with a black-and-white bow-tie icon, and the assistant speaks like a good butler: courteous, calm and brief. It asks on the setup screen **how to address you** (sir, madam, my lord, my lady, master, your own words, or no title; changeable under Dashboard → General) and uses it in the greeting under the clock, in the chat ("Good evening, sir. How may I help?") and now and then in answers. The status rings now sit at the top right, above the buttons, and on a photo wallpaper the greeting sits on a frosted chip. Existing installs keep working: `data/homefrost.json` moves to `data/butler.json` on the first start, HomeFrost backups restore, and `homefrost.*` labels, `homefrost.io/` annotations and `HOMEFROST_*` variables are still read. The image is `ghcr.io/viperean/butler`; releases go out under the old `ghcr.io/viperean/homefrost` name too, for now.
- **One npm dependency**: the assistant talks to Claude through the official Anthropic SDK (`@anthropic-ai/sdk`, pinned), which retries busy or briefly unavailable servers by itself. It is the only package Butler uses, is loaded only when the assistant is set to Anthropic, and `npm run check` still fails on any other. Running from a checkout, run `npm ci` once to use Claude; the Docker image includes it. Everything else, demo mode included, works without installing anything.
- `Ctrl+K` / `⌘K` opens the command palette instead of focusing the search bar; `/` still focuses the search.

### Fixed

- Switching from a photo wallpaper to a gradient theme no longer leaves the photo behind on dashboards that are already open; it showed until the page was reloaded.

## [1.1.0] - 2026-12-02

### Added

- **Upload your own moving wallpaper**: an animated GIF or WebP, or an MP4/WebM video loop (played muted and looping, paused while the tab is hidden, still with reduced motion), next to photos. Up to 25 MB for images and 100 MB for videos, streamed to disk and served with range requests.
- **Friendlier uploads**: drop a file on the panel or choose one; you see its name and size, a progress bar with a Cancel button, *Checking…*, then *Done* with a preview, or what went wrong (with *Try again* when it was the connection). Problems with the file are explained before anything is sent, with a hint for iPhone (.mov) videos. GIF and WebP are no longer re-encoded, so they keep moving.
- **Built-in animations**: Look → Theme → Animation puts aurora curtains, a starfield, waves or floating lights over any wallpaper, in its colours (Still and Drifting glow are still there). Four new quick themes use them. Light on the device: small canvases, 30 frames a second at most, paused while the tab is hidden, still with reduced motion.
- **Clearer settings**: the tabs are now Apps, Widgets, Bookmarks, Look, Dashboard, Connections, Status & alerts and Security, each with a line saying what it's for. Cards that are switched off show only their heading. Unsaved changes are marked on their card, saving one card no longer wipes what you typed in another, and leaving the page with unsaved changes asks first. The open tab is kept in the address.
- **Move whole groups** in edit mode by the ⠿ handle before their name, or with the arrow keys; saved on Done.
- **Dashboard in Dutch and German**: Appearance → Language (Automatic follows the browser). The dashboard and every widget are translated; dates and numbers follow the language. The admin page stays English. Adding a language is one file; see the development guide.
- **Alerts**: a message to ntfy, Gotify, Discord, Telegram or any webhook when an app goes down and when it's back (Admin → Status & alerts → Alerts), with a grace period, one summary when many apps go down at once, and a **Send a test** button. While alerts are on, status checks keep running without anyone looking at the dashboard. With Telegram, you can also **ask the assistant from the chat** (read-only, that chat only).
- **Uptime history**: a week of status checks per app, kept across restarts. Tile tooltips show the 24-hour uptime, and Admin → Apps shows a bar per app, one segment per hour.
- **Browser tests** (Playwright, in `e2e/`) for search, folders, pages, edit mode, groups, status checks, alerts and signing in; CI runs them on every pull request.
- **Ready-made images**: `ghcr.io/viperean/homefrost`, for amd64 and arm64. Installing is now one `compose.yaml` and `docker compose up -d`, and TrueNAS no longer needs a build step. Tags: `:latest` (newest release), `:1.1` and `:1.1.0` to stay on a version, `:edge` for the main branch.
- **Status checks**: every tile, including your own links, is checked once a minute; down apps are marked and the tooltip shows the response time. Per-app opt-out and separate check URL.
- **Web search** from the search bar (DuckDuckGo, Google, Bing, Brave, Startpage, Kagi or a custom URL such as SearXNG), opening typed addresses, and optional suggestions fetched by the server.
- **Pages with a navbar** at the bottom (a floating dock), the side (a rail) or the top. Each page has an icon. Pages can be set up in one click from the app groups, or on the dashboard in edit mode: add a page from the navbar, drop widgets and bookmark groups on a page, move app groups with a menu. Alt+1…9 and swiping switch pages.
- **Bookmarks**: compact link lists below the apps, included in search.
- **Edit layout on the dashboard**: drag (or move with the keyboard) widgets, tiles and bookmark groups; drop a tile in another group to move it.
- **Single sign-on** with OpenID Connect, and sign-in through an authenticating reverse proxy's user header.
- **Backup and restore** of all settings in one file, with or without secrets.
- **Discovery from Traefik, Nginx Proxy Manager and Kubernetes Ingresses**; matching containers take the proxy's address. Podman sockets work as a Docker endpoint.
- **Installable as an app** (web app manifest and icons), with a choice of start page.
- **Theme editor**: twelve quick themes, light/dark/automatic mode, eight gradient wallpapers, your own five-colour gradient (with a Shuffle button), uploaded wallpaper photos with blur and brightness, still or moving glow, accent colours, and frosted or smoked (dark) glass with adjustable tint, blur and corner roundness. Changes preview live; the theme is pre-rendered so pages never flash the default look.
- **Clock and text fonts**: nine lock-screen-style fonts (eight bundled, open-source) for the clock and for text, a clock weight slider, a 12-hour (AM/PM) or 24-hour clock everywhere times appear, and optional seconds.
- **Custom CSS**.
- New widgets: **Calendar** (iCal plus Sonarr/Radarr/Lidarr), **RSS feeds**, **Notes / to-do** (edited on the dashboard), **Beszel**, **Actual Budget** (via actual-http-api), **Ollama**, **Open WebUI**, **Glances**, **Tautulli**, **Speedtest Tracker**, **Paperless-ngx**, **Audiobookshelf**, **Frigate** and **Portainer**.
- Custom API widget: **extra requests**, reached with `@name.` paths.
- **Small groups side by side**: groups with a few apps take only the width they need and share a row (Dashboard → General can turn it off). In edit mode, drag a group's right edge to set its width yourself, or double-click it to go back to automatic.
- **Website icons**: apps the icon library doesn't know get the icon of their own website.
- **Widgets beside the apps**: show widgets in a column left or right of the apps on wide screens (Dashboard → General → Widgets).
- **Page width** setting (Narrow, Standard, Wide, Full screen width) under Admin → Dashboard → General.
- **Groups you control**: add your own groups (kept even while empty), remove groups (their apps move to Apps), rename a group (also for apps discovered into it later), merge two groups, and show any group as an **iOS-style folder** that opens on click. From edit mode on the dashboard or Admin → Apps → Groups.
- **Hiding apps made easy**: a **Hide** button on every tile in edit mode, and in Admin → Apps a filter for apps that are not responding (with **Hide all**) or hidden. Useful for apps that are down for now, or sites a proxy still lists after they're gone.

### Changed

- **Folders**: **Make folder** in edit mode shows the group as an open folder straight away, and is saved on Done like every other layout change (Cancel undoes it). Each folder now sits in its own group's place instead of all folders gathering in one row, and folders with up to four apps show their icons large in a 2×2 grid.
- **Phones**: apps sit two to a row as compact tiles again, instead of one large card per row.
- `public/js/dashboard.js` is split into modules under `public/js/dashboard/`, one per part of the dashboard.
- **One clean grid**: the page has columns exactly one app tile wide, and app tiles, widgets, folders and bookmark groups all snap to them, so everything lines up. They fill empty space next to each other instead of each starting a new row, and cards in a row are equally tall. Folders got a heading like other groups.
- **System widget**: real CPU use instead of the load average, memory without the ZFS cache (shown apart, like TrueNAS does), your TrueNAS pools with their usable space instead of HomeFrost's data folder, and the TrueNAS name instead of the container's ID.
- Status checks are off until you turn them on (Admin → Connections → Links to your apps). A down app keeps its subtitle and shows its state with a red dot and the tooltip.
- **Install from the published image**: `compose.yaml` uses `ghcr.io/viperean/homefrost:latest` instead of building. To build your own, replace `image:` with `build: .` (see the installation guide).
- **Safer Docker access by default**: the included compose file no longer gives HomeFrost the Docker socket. A socket proxy that only allows listing containers sits in between, on a private network. HomeFrost reads its endpoint from the new `DOCKER_HOST` variable.
- The Docker base image is pinned to an exact Node.js and Alpine version, and Dependabot proposes updates for it and for the CI actions every week.
- `npm run check` fails if an npm dependency is added, or if code imports anything other than Node's built-ins and HomeFrost's own files.

### Fixed

- Dragging widgets and bookmark groups with the mouse in edit mode did nothing (the keyboard still worked).
- Web search: after a folder had been opened, Enter opened an app from that folder instead of searching the web, and search suggestions stopped appearing.
- A folder's "down" count now matches the dots on its tiles: a running container whose status check can't reach it no longer counts as down.
- Dragging in a single column (or a full-width widget) now uses the top and bottom half of each item to decide where it lands.
- In edit mode, pressing or holding a tile no longer opens the app.
- Dragging in edit mode: the dragged item no longer slides in from the top-left corner; it starts right under the pointer.
- The dashboard no longer visibly refreshes every 15 seconds. New status checks and uptime are updated in place, and cards only animate in on first load.
- The image failed to start (`EACCES … /app/server.js`) when built from a folder whose files only their owner can read, as on many NAS datasets.
- TrueNAS install guide: build the image first; the YAML installer can't build one.
- The Units select in Appearance was too narrow for its text.

### Added (documentation)

- Open-source project documentation: guides for installation, configuration, widgets and development, screenshots, contributing guidelines, a security policy, issue templates and a CI workflow.

## [1.0.0]

First release.

### Added

- Auto-discovery of apps from Docker, with compose stacks merged into one tile.
- Optional TrueNAS SCALE integration for official names, icons, versions and update badges.
- Password-protected admin page for apps, links, widgets, discovery, appearance and security.
- 27 widget types: Clock, Weather, System, Custom API, and 23 self-hosted services.
- Built-in icon library of ~2000 apps from dashboard-icons, cached locally.
- Liquid-glass design with four wallpapers or a custom image, light and dark mode, and a mobile layout.
- One-time setup code, scrypt password hashing, login rate limiting and write-only secrets.

[Unreleased]: https://github.com/viperean/Butler/compare/v1.3.1...HEAD
[1.3.1]: https://github.com/viperean/Butler/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/viperean/Butler/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/viperean/Butler/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/viperean/HomeFrost/releases/tag/v1.1.0
