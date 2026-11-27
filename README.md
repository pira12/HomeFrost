# Glassboard

A self-hosted start page for your homelab with a liquid-glass look. It **finds your apps by itself** and lets you manage everything from a **password-protected admin page**: no YAML.

- **Auto-discovery via Docker**: works on any Docker host (TrueNAS, Unraid, Synology, a Raspberry Pi…). Containers with a published port show up as tiles; compose stacks are merged into one tile; databases and other port-less containers are skipped.
- **TrueNAS integration (optional)**: adds official app names, icons, versions and "Update" badges from the TrueNAS API.
- **Admin page**: add your own links (router, printer, websites), rename/regroup/hide discovered apps, choose a wallpaper, set group order.
- **Live status**: running, stopped and unhealthy apps are marked; the board refreshes every 15 seconds.
- **Widgets**: clock, weather, system stats, a Custom API widget and 23 services (Plex, Sonarr, Pi-hole, Proxmox, qBittorrent…), see [Widgets](#widgets).
- Search with `/` or just start typing; `Enter` opens the first match.
- Automatic light/dark mode, works on phones.
- Zero npm dependencies: one small Node.js server.

## Install (any Docker host)

```sh
git clone <this folder> glassboard && cd glassboard
docker compose up -d --build
docker logs glassboard        # shows your one-time setup code
```

Open `http://<server>:7575/admin`, enter the setup code from the log and choose an admin password.

## Install on TrueNAS SCALE (24.10 or newer)

1. Copy this folder to a dataset, for example `/mnt/tank/apps/glassboard`.
2. In TrueNAS: **Apps → Discover Apps → ⋮ → Install via YAML**, name it `glassboard`, and paste:

   ```yaml
   services:
     glassboard:
       build: /mnt/tank/apps/glassboard
       image: glassboard:latest
       restart: unless-stopped
       ports:
         - "7575:7575"
       volumes:
         - /mnt/tank/apps/glassboard/data:/data
         - /var/run/docker.sock:/var/run/docker.sock:ro
       security_opt:
         - no-new-privileges:true
   ```

3. Open the app's logs in TrueNAS to find the setup code, then go to `http://<truenas-ip>:7575/admin`.
4. Optional, for nicer names and icons: in TrueNAS create an API key (top-right user menu → **API Keys**). Paste it in Glassboard under **Admin → Discovery → TrueNAS**, with your TrueNAS IP as the address.

Docker discovery alone already finds your TrueNAS apps. The API key just adds TrueNAS's own metadata.

## Fine-tuning discovered apps

Most things are easiest in the admin page. If you prefer, containers can also carry labels. Glassboard reads its own labels and Homepage's:

| Label | Example |
|---|---|
| `glassboard.name` / `homepage.name` | `Media Server` |
| `glassboard.url` / `homepage.href` | `https://jellyfin.example.com` |
| `glassboard.icon` / `homepage.icon` | `jellyfin` or an image URL |
| `glassboard.group` / `homepage.group` | `Media` |
| `glassboard.description` / `homepage.description` | `Movies & TV` |
| `glassboard.hide` | `true` |

## Widgets

Widgets are small live panels on the dashboard: a clock, the weather, your server's CPU and disks, what Plex is streaming, your Pi-hole numbers, and so on. There are 27 types: four built-in (Clock, Weather, System, Custom API) and 23 for popular self-hosted services.

**Add one:** Admin → **Widgets** → **Add widget** → pick a type → fill in the fields → **Test** → **Save**. Test makes a real request and shows what the widget would display, so you can fix a wrong URL or key before saving.

Each widget has:

- **Size**: small, medium or large (some types only offer some sizes).
- **View**: most types offer more than one (for example Plex: Now playing, Library, Recently added).
- **Refresh every**: 10 to 3600 seconds. Every type has a sensible default.
- **Badge**: some types expose one number (active streams, queue size, failing disks…). You can show it as a badge on any app tile.
- **Verify certificate**: see Security below.

Under **Admin → Appearance** you can hide all widgets with **Show widgets** and choose **Units** (metric or imperial) for the weather.

Weather uses [Open-Meteo](https://open-meteo.com) (no key needed). "Find city" looks the place up there; Glassboard's server makes those requests, not your browser.

### Widget types

Where to find the credential is also shown as help text under each field in the admin page. "URL" is always the address of the service as reachable from the Glassboard container (for example `http://192.168.1.5:8989`).

| Type | Views | Needs |
|---|---|---|
| **Built-in** | | |
| Clock | Digital, Analog | Nothing (optional timezone) |
| Weather | Now, 5-day forecast | Latitude/longitude (use "Find city") |
| System | Overview, Storage | Nothing: reads the host Glassboard runs on |
| Custom API | Values, List | Any JSON URL, see below |
| **Media** | | |
| Plex | Now playing, Library, Recently added | Plex token: Plex Web → any item → ⋯ → Get Info → View XML; copy `X-Plex-Token` from the URL |
| Jellyfin | Now playing, Library, Recently added | API key: Dashboard → API Keys |
| Emby | Now playing, Library, Recently added | API key: Settings → Advanced → API Keys |
| Sonarr | Upcoming, Queue, Overview | API key: Settings → General → Security |
| Radarr | Upcoming, Queue, Overview | API key: Settings → General → Security |
| Lidarr | Upcoming, Queue, Overview | API key: Settings → General → Security |
| Prowlarr | Indexers | API key: Settings → General → Security |
| Seerr (also Overseerr, Jellyseerr) | Requests, Stats | API key: Settings → General. Posters need "Enable Image Caching" on in Seerr |
| **Downloads** | | |
| qBittorrent | Active downloads, Overview | Web UI username and password (Options → Web UI), unless auth is bypassed |
| Transmission | Active downloads, Overview | RPC username/password only if RPC authentication is on |
| Deluge | Active downloads, Overview | Web UI password (default `deluge`) |
| SABnzbd | Active downloads, Overview | API key: Config → General → Security |
| NZBGet | Active downloads, Overview | Settings → Security: ControlUsername / ControlPassword |
| **Network** | | |
| Pi-hole | Overview, Top blocked domains | Pi-hole v6 or newer. Web interface password or app password; empty if none is set |
| AdGuard Home | Overview, Top blocked domains | Username and password, empty if no login |
| Traefik | Overview, Routers | Nothing, but the API must be enabled; username/password only if behind basic auth |
| Gluetun | Status | Control server URL (port 8000). Only if you use auth: an API key (allow `GET /v1/vpn/status` and `GET /v1/publicip/ip`) or basic auth |
| **Home & Monitoring** | | |
| Home Assistant | Entities, Overview | Long-lived access token: your profile → Security. Entity IDs: Settings → Devices & services → Entities |
| Proxmox VE | Nodes, Guests | API token ID (`user@realm!name`) and secret: Datacenter → Permissions → API Tokens. A read-only role (PVEAuditor) is enough |
| Scrutiny | Disks | Nothing |
| Uptime Kuma | Monitors, Summary | Nothing, but you need a published status page: enter its slug (`/status/<slug>`) |
| **Files & Photos** | | |
| Immich | Library | API key from an admin account with the `server.statistics` permission: Account settings → API Keys |
| Nextcloud | Overview, System | Monitoring token: Administration settings → System → Server info → Authentication token (or an admin username plus app password) |

### Custom API widget

Point it at any URL that returns JSON and pick the values to show.

- **Values view**: add rows with a label, a **JSON path** and a format (number, percent (0–100), fraction (0–1, shown as %), bytes, duration or text).
- **List view**: give a **List path** (an array; leave empty if the response itself is an array) and the paths for each row's title and subtitle.
- **Paths** use dots and brackets: `stats.cpu`, `items[0].name`, `data["my key"].value`. Add `.length` to count an array or string: `queue.length`.
- **Request headers** (for API keys and tokens) are write-only: once saved, the value is never shown again, and renaming a header means entering its value again.
- The widget never follows a redirect to a different origin, so a key can't be passed on to another site.

## Widget security

- Every request is made **by the Glassboard server**. Your browser never contacts your services and never sees a URL's credentials.
- Keys, tokens, passwords and header values are stored in `/data` (file mode 600), are write-only in the admin page and are never sent to the browser.
- **Verify certificate** is on by default for each widget. Turn it off only for a service with a self-signed certificate (Proxmox usually has one); it affects only that widget.
- Posters and other images are fetched by the server and handed to the browser through short-lived, random tokens, so the real image URL and its credentials stay hidden.
- Widgets can't render HTML: services only return data, and everything is displayed as text.

## Icons

Glassboard has a built-in icon library for ~2000 well-known self-hosted apps, from [dashboard-icons](https://dashboardicons.com). Icons are matched automatically from the container, compose-service and image names, including common variants (`pihole` → `pi-hole`, `immich-server` → `immich`, `homeassistant` → `home-assistant`) and the library's own aliases. To pick one yourself, enter an icon name from dashboardicons.com (e.g. `jellyfin` or `jellyfin.png`) or any image URL. If no icon is found, a coloured letter tile is shown.

The server downloads the library index once a week and each icon the first time it's shown, and keeps them in `/data/icons`. Your browser only talks to Glassboard, so no third party learns which apps you run, and icons you've already seen keep working when the internet is down.

## Security

- **First run** requires a one-time setup code that's only printed in the container log, so nobody else on your network can claim the admin account. Alternatively, set `ADMIN_PASSWORD` (10+ characters) for the first start.
- Passwords are hashed with **scrypt**. Sessions use random tokens in `HttpOnly`, `SameSite=Strict` cookies, which are also `Secure` when served over HTTPS.
- Login attempts are **rate-limited per IP** (per /64 for IPv6): after 5 attempts, an increasing lockout of up to 15 minutes. Attempts are counted before the password is checked, so parallel requests can't slip past the limit.
- All changes must be same-origin JSON requests, which blocks cross-site request forgery. A strict Content-Security-Policy, `X-Frame-Options: DENY` and `nosniff` are always sent.
- Only `http(s)` links are accepted, so `javascript:` URLs can't be stored. This also applies to links and icons that come from container labels or TrueNAS. All text is rendered as text, never as HTML.
- The TrueNAS API key is stored on the server (`/data`, file mode 600) and is **never sent to the browser**. It's always sent over `wss://`, because TrueNAS revokes keys used over plain HTTP. The certificate is verified by default; if your TrueNAS uses its self-signed certificate, turn verification off in Admin → Discovery (this affects only that connection).
- The container starts as root only to join the Docker socket's group, then runs as the unprivileged `node` user.
- By default, the dashboard itself is readable without signing in, while the admin page always needs your password. To lock the dashboard too, turn on **Security → Require sign-in to view the dashboard**.

**Forgot the password?** Start the container once with `RESET_ADMIN=1`. A new setup code appears in the log; remove the variable afterwards.

**Stricter Docker access:** a mounted Docker socket gives full control of Docker even when mounted `:ro`. If that worries you, run [docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy) with only `CONTAINERS=1` and set the endpoint in **Admin → Discovery → Docker** to `tcp://socket-proxy:2375`.

**Exposing it to the internet:** put it behind a reverse proxy with HTTPS, set `TRUST_PROXY=1`, and turn on "Require sign-in". With `TRUST_PROXY=1`, Glassboard uses the last `X-Forwarded-For` entry (the address your proxy saw) for rate limiting, so only set it when Glassboard is reachable through the proxy alone.

## Settings via environment

| Variable | Default | |
|---|---|---|
| `PORT` | `7575` | Listen port |
| `DATA_DIR` | `/data` | Where settings are stored |
| `ADMIN_PASSWORD` | – | Sets the admin password on first start |
| `RESET_ADMIN` | – | `1` clears the admin password on start |
| `TRUST_PROXY` | – | `1` trusts `X-Forwarded-For/Proto` from your reverse proxy |
| `DEMO` | – | `1` shows sample apps (for trying it out) |

## Try it without Docker

```sh
npm run demo     # http://localhost:7575 with sample apps (Node 22.4+)
```

## Project layout

```
server.js               HTTP server, API, auth
lib/discovery.js        runs providers every 15 s
lib/providers/docker.js Docker discovery
lib/providers/truenas.js TrueNAS JSON-RPC client
lib/icons.js            icon library (dashboard-icons index + local cache)
lib/ws.js               small WebSocket client (per-connection TLS settings)
lib/widgets/            widgets, server side
  http.js               the one HTTP client widgets use (timeouts, size caps, redirects, TLS)
  engine.js             polls widgets, caches results, keeps secrets server side
  registry.js           loads and checks the types
  validate.js           checks widget settings from the admin page
  routes.js             widget API routes
  sanitize.js           cleans service data before it reaches the browser
  images.js             image proxy with short-lived tokens
  jsonpath.js           the small path reader for Custom API
  types/                one file per widget type (add a file to add a type)
public/                 dashboard + admin (plain HTML/CSS/JS)
public/css/glass.css    the glass design system: colours, blur, wallpapers
public/js/widgets/      widgets, browser side
  kit.js                small helpers for building widget views
  host.js, loader.js    widget cards, view switching, lazy loading
  format.js             number, size and time formatting
  <type>.js             the renderer for each type
test/                   tests, run with `npm test` (Node's built-in runner)
```
