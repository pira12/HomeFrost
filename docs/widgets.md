# Widgets

Widgets are small live panels on the dashboard: a clock, the weather, your server's CPU and disks, what Plex is streaming, your Pi-hole numbers, and so on. There are **163 types**: eight built-in (Clock, Weather, System, Calendar, RSS feeds, Hacker News, Notes, Custom API), 39 hand-made ones for popular self-hosted services, and 116 more from the [service catalog](#service-catalog).

![Widgets on the dashboard](images/hero.webp)

- [Adding a widget](#adding-a-widget)
- [Widget options](#widget-options)
- [Widget types](#widget-types)
- [Service catalog](#service-catalog)
- [Calendar widget](#calendar-widget)
- [Notes widget](#notes-widget)
- [Custom API widget](#custom-api-widget)
- [How widgets keep your credentials safe](#how-widgets-keep-your-credentials-safe)
- [Troubleshooting](#troubleshooting)
- [Missing a service?](#missing-a-service)

## Adding a widget

1. Go to **Admin → Widgets → Add widget**.
2. Pick a type. Search, or filter by category.

   ![The widget catalog](images/admin-catalog.webp)

3. Fill in the fields. Each field has help text explaining where to find the value in that service.
4. Press **Test**. HomeFrost makes a real request and shows what the widget would display, so you can fix a wrong URL or key before saving.

   ![Testing a Sonarr widget before saving](images/admin-widget-editor.webp)

5. **Save**. Use the up and down arrows in the widget list to change the order on the dashboard.

## Widget options

Each widget has:

| Option | |
|---|---|
| **Page** | Which [page](configuration.md#pages) the widget is on, when you have more than one. |
| **Size** | Small, medium or large. Some types only offer some sizes. Small widgets show the key numbers; medium and large add lists and details. |
| **View** | Most types offer more than one, for example Plex: *Now playing*, *Library*, *Recently added*. |
| **Refresh every** | 10 to 3600 seconds. Every type has a sensible default, and some have a minimum (weather: 15 minutes). |
| **Badge** | Some types expose one number (active streams, queue size, failing disks…). You can show it as a badge on any app tile. |
| **Verify certificate** | On by default. Turn it off only for a service with a self-signed certificate (Proxmox usually has one); it affects only that widget. |

Under **Admin → Dashboard → General** you can hide all widgets with **Show widgets** and choose **Units** (metric or imperial) for the weather.

When widgets are hidden and none of them feeds a badge, HomeFrost stops polling your services altogether.

## Widget types

"URL" is always the address of the service **as reachable from the HomeFrost container**, for example `http://192.168.1.5:8989`. Where to find each credential is also shown as help text under the field in the admin page.

### Built-in

| Type | Views | Needs |
|---|---|---|
| Clock | Digital, Analog | Nothing (optional timezone) |
| Weather | Now, 5-day forecast | Latitude/longitude (use **Find city**) |
| System | Overview, Storage | Nothing: reads the host HomeFrost runs on |
| Calendar | Agenda, Month | iCal (.ics) addresses, and/or Sonarr, Radarr and Lidarr URLs with their API keys, see [below](#calendar-widget) |
| RSS feeds | Latest | Up to 10 RSS, Atom or JSON Feed URLs |
| Hacker News | Stories | Nothing: the front page, the newest or the best stories, from the public Algolia API |
| Notes | To-do list, Note | Nothing: you write them on the dashboard, see [below](#notes-widget) |
| Custom API | Values, List | Any JSON URL, see [below](#custom-api-widget) |

Weather uses [Open-Meteo](https://open-meteo.com) (no key needed). **Find city** looks the place up there; HomeFrost's server makes those requests, not your browser.

### Media

| Type | Views | Needs |
|---|---|---|
| Plex | Now playing, Library, Recently added | Plex token: Plex Web → any item → ⋯ → Get Info → View XML; copy `X-Plex-Token` from the URL |
| Jellyfin | Now playing, Library, Recently added | API key: Dashboard → API Keys |
| Emby | Now playing, Library, Recently added | API key: Settings → Advanced → API Keys |
| Sonarr | Upcoming, Queue, Overview | API key: Settings → General → Security |
| Radarr | Upcoming, Queue, Overview | API key: Settings → General → Security |
| Lidarr | Upcoming, Queue, Overview | API key: Settings → General → Security |
| Prowlarr | Indexers | API key: Settings → General → Security |
| Seerr (also Overseerr, Jellyseerr) | Requests, Stats | API key: Settings → General. Posters need "Enable Image Caching" on in Seerr |
| Tautulli | Activity, Recently added | API key: Settings → Web Interface → API key |
| Audiobookshelf | Libraries, Listening now | API token: Settings → Users → your user → API token (an admin user to see who is listening) |

### Downloads

| Type | Views | Needs |
|---|---|---|
| qBittorrent | Active downloads, Overview | Web UI username and password (Options → Web UI), unless auth is bypassed |
| Transmission | Active downloads, Overview | RPC username/password only if RPC authentication is on |
| Deluge | Active downloads, Overview | Web UI password (default `deluge`) |
| SABnzbd | Active downloads, Overview | API key: Config → General → Security |
| NZBGet | Active downloads, Overview | Settings → Security: ControlUsername / ControlPassword |

### Network

| Type | Views | Needs |
|---|---|---|
| Pi-hole | Overview, Top blocked domains | Pi-hole v6 or newer. Web interface password or app password; empty if none is set |
| AdGuard Home | Overview, Top blocked domains | Username and password, empty if no login |
| Traefik | Overview, Routers | Nothing, but the API must be enabled; username/password only if behind basic auth |
| Gluetun | Status | Control server URL (port 8000). Only if you use auth: an API key (allow `GET /v1/vpn/status` and `GET /v1/publicip/ip`) or basic auth |
| Speedtest Tracker | Latest result | Nothing for older versions; for 1.x an API token: Settings → API Tokens |

### Home & Monitoring

| Type | Views | Needs |
|---|---|---|
| Home Assistant | Entities, Overview | Long-lived access token: your profile → Security. Entity IDs: Settings → Devices & services → Entities |
| Proxmox VE | Nodes, Guests | API token ID (`user@realm!name`) and secret: Datacenter → Permissions → API Tokens. A read-only role (PVEAuditor) is enough |
| Scrutiny | Disks | Nothing |
| Uptime Kuma | Monitors, Summary | Nothing, but you need a published status page: enter its slug (`/status/<slug>`) |
| Beszel | Systems, Details | Email and password of a Beszel user (a read-only user is enough) |
| Glances | Overview, Disks, Sensors | Nothing, unless Glances runs with `--password`. Pick API v4 (Glances 4) or v3 |
| Frigate | Cameras, Latest detections | Nothing on port 5000; on the authenticated port 8971 a Frigate username and password |
| Portainer | Overview, Environments | Access token: My account → Access tokens |
| Healthchecks | Checks, Summary | A project's API key (the read-only one is enough): Project → Settings → API Access. URL is https://healthchecks.io or your own |
| changedetection.io | Watches, Summary | API key: Settings → API |

### Files & Photos

| Type | Views | Needs |
|---|---|---|
| Immich | Library | API key from an admin account with the `server.statistics` permission: Account settings → API Keys |
| Nextcloud | Overview, System | Monitoring token: Administration settings → System → Server info → Authentication token (or an admin username plus app password) |
| Paperless-ngx | Overview, Recent documents | API token: your profile → My Profile → API Auth Token |
| Syncthing | Folders, Devices | API key: Actions → Settings → General → API Key |

### Other

| Type | Views | Needs |
|---|---|---|
| Actual Budget | Accounts, This month | Actual has no HTTP API of its own: run the community [actual-http-api](https://github.com/jhonderson/actual-http-api) next to it. Its URL and API key, the budget's Sync ID (Settings → Show advanced settings), and the encryption password if the budget is encrypted |
| Ollama | Running, Installed models | Nothing (a bearer token only if a proxy in front asks for one) |
| Open WebUI | Models | API key: Settings → Account → API keys (enable API keys in the Admin Panel first) |
| Miniflux | Unread articles, Summary | API key: Settings → API Keys |
| GitHub releases | Releases | Up to 15 repositories as owner/name. A token is optional: without one GitHub allows 60 requests an hour, so it checks at most every 15 minutes |

## Service catalog

Next to the hand-made widgets, HomeFrost has a catalog of **116 more services**, adapted from [Valet](https://github.com/askvalet/valet) (MIT licensed). Each one shows the handful of numbers that matter for that service (queue sizes, transfer rates, devices online, disk use, …) in one card: up to two numbers at the small size, four at medium and eight at large. They are in the same picker as the other widgets, under their category.

A share of a whole (disk, memory, CPU) is drawn as a ring gauge, a state (the WAN is *Up*, the array is *Started*) as a coloured label, and on medium and large cards each number gets a small line chart of how it moved over the last six hours. HomeFrost keeps that history in memory, so the charts start empty after a restart and fill in as the widget refreshes. **Proxmox Backup Server**, **Kopia** and **Duplicati** also have a **Backups** view: every backup job with when it last worked, failed jobs first, and jobs that missed their schedule (no success for twice their interval, or a day and a half) marked as overdue.

**Media** (25): Atsumeru, Bazarr, BookLore, BookOrbit, Calibre-Web, Channels DVR, Dispatcharr, FileFlows, HDHomeRun, Jellystat, Maintainerr, Medusa, Mylar3, Ombi, PhotoPrism, Readarr, Sportarr, Stash, Suwayomi, Tdarr, Tracearr, Tube Archivist, Unmanic, xTeVe, Your Spotify

**Downloads** (10): autobrr, Download Station, Flood, Jackett, pyLoad, qui, ruTorrent, slskd, Watchtower, What's Up Docker

**Network** (23): Authelia, authentik, Caddy, Cloudflare Tunnel, CrowdSec, Gatus, Headscale, MikroTik, MySpeed, NetAlertX, NetBird, NextDNS, Nginx Proxy Manager, OpenWrt, OPNsense, Pangolin, pfSense, SWAG, Tailscale, Technitium DNS, UniFi, UniFi Drive, wg-easy

**Home & Monitoring** (34): Arcane, Argo CD, Azure DevOps, Checkmk, DiskStation, Dockhand, Duplicati, ESPHome, evcc, File Browser, Gotify, Grafana, Homebridge, Komodo, Kopia, Kubernetes, Mailcow, Moonraker, Netdata, ntfy, OctoPrint, OpenDTU, OpenMediaVault, PeaNUT, Portainer (Kubernetes), Prometheus, Prometheus (Metric), Proxmox Backup Server, Pterodactyl, Pulse, Spoolman, Unraid, UptimeRobot, Zabbix

**Other** (24): BookStack, CoinMarketCap, DeveLanCacheUI, Firefly III, Forgejo, FreshRSS, Ghostfolio, Gitea, GitLab, Homebox, Linkwarden, LubeLogger, Mastodon, MinIO, n8n, Outline, Plant-it, SparkyFitness, Stirling-PDF, Syncthing Relay, Trilium, Vaultwarden, Vikunja, Wallos

What each one asks for follows from how the service signs in: an **API key** (sent the way that service expects it: a bearer token, a header or a URL parameter), a **username and password** (HomeFrost signs in once and keeps the session, signing in again when it runs out), or nothing. Where a service only sometimes has a login, the fields say *Only if sign-in is turned on*. Some have an extra setting or two, such as the UPS name for PeaNUT or the profile for NextDNS.

The labels on these cards are the service's own terms and stay in English when the dashboard is in Dutch or German. Where HomeFrost has a hand-made widget for a service (Plex, SABnzbd, Transmission, AdGuard Home, Portainer, Frigate, …), that one is used instead of the catalog's.

## Calendar widget

One widget shows several calendars on an **agenda** (the next days, grouped by day) or a **month** grid. Add up to 10 sources:

- **iCal (.ics)**: the secret address of a calendar. Nextcloud: open the calendar's ⋯ menu → *Copy subscription link*. Google Calendar: Settings → your calendar → *Secret address in iCal format*. Outlook: Settings → Calendar → Shared calendars → *Publish a calendar* → ICS. Proton, Fastmail, iCloud and most others offer the same.
- **Sonarr**, **Radarr**, **Lidarr**: the app's URL and API key. Episodes, film releases (cinema, digital, physical) and album releases appear next to your own events.

Each source gets its own colour. Recurring events (daily, weekly on chosen days, monthly, yearly; with exceptions and moved occurrences) and time zones are supported. If one source fails, the others still show, with a note saying which one couldn't be read. The badge is the number of events today.

## Notes widget

A **to-do list** or a free-text **note**, stored in HomeFrost itself. Everyone who can see the dashboard can read it; when you're signed in as admin you edit it right on the dashboard:

- To-do list: tick items off, add one with the field at the bottom, remove one with ×. The badge is the number of open to-dos.
- Note: type in the box; it saves when you click elsewhere.

Notes are included in [backups](configuration.md#backup-and-restore).

## Custom API widget

Point it at any URL that returns JSON and pick the values to show. It can send a `GET`, or a `POST` with a JSON body.

- **Values view**: add rows with a label, a **JSON path** and a format: number, percent (0–100), fraction (0–1, shown as %), bytes, duration or text.
- **List view**: give a **List path** (an array; leave empty if the response itself is an array) and the paths for each row's title and subtitle.
- **Paths** use dots and brackets: `stats.cpu`, `items[0].name`, `data["my key"].value`. Add `.length` to count an array or string: `queue.length`.
- **Request headers** (for API keys and tokens) are write-only: once saved, the value is never shown again, and renaming a header means entering its value again.
- **Extra requests** combine up to five more GET URLs in one widget. Give each a name and reach its response with `@name.` in front of a path: `@uptime.data.ratio`, or `@uptime` alone for the whole response. The request headers are only sent to extra URLs on the same address as the main URL.
- The widget never follows a redirect to a different origin, so a key can't be passed on to another site.

**Example.** Given this response from `http://192.168.1.10:9000/api/status`:

```json
{
  "stats": { "requests": 12840, "cpu": 0.23 },
  "jobs": [
    { "name": "Nightly backup", "state": "ok" },
    { "name": "Photo import", "state": "running" }
  ]
}
```

| View | Setting | Value |
|---|---|---|
| Values | Row 1 | Label `Requests`, path `stats.requests`, format *number* |
| Values | Row 2 | Label `CPU`, path `stats.cpu`, format *fraction* (shows `23%`) |
| Values | Row 3 | Label `Jobs`, path `jobs.length`, format *number* |
| List | List path | `jobs` |
| List | Row title path / Row subtitle path | `name` / `state` |

## How widgets keep your credentials safe

- Every request is made **by the HomeFrost server**. Your browser never contacts your services and never sees a URL's credentials.
- Keys, tokens, passwords and header values are stored in `/data` (file mode 600), are write-only in the admin page and are never sent to the browser.
- A username or password inside a URL field is rejected; use the separate fields so they are stored as secrets.
- Posters and other images are fetched by the server and handed to the browser through short-lived, random tokens, so the real image URL and its credentials stay hidden.
- Widgets can't render HTML: services only return data, and everything is displayed as text.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| *Could not connect* / timeout | The URL is reachable from your browser but not from the HomeFrost container. Use the server's LAN IP rather than `localhost`. |
| *Certificate* error | The service uses a self-signed certificate. Turn off **Verify certificate** for that widget. |
| *401* / *403* | Wrong key or password, or the key lacks a permission (see the **Needs** column above). |
| Redirect error | The service redirected to another origin, for example a login page or HTTPS on another host. Use the final URL directly. |
| Posters don't load in Seerr | Turn on "Enable Image Caching" in Seerr. |

## Missing a service?

Check the [service catalog](#service-catalog) first. Otherwise open a [widget request](https://github.com/viperean/HomeFrost/issues/new?template=widget_request.yml), or add it yourself: a widget type is one server-side file and one renderer. See [Adding a widget type](development.md#adding-a-widget-type).
