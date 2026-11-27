# Glassboard

A self-hosted start page for your homelab with a liquid-glass look. It **finds your apps by itself** and lets you manage everything from a **password-protected admin page**: no YAML.

- **Auto-discovery via Docker**: works on any Docker host (TrueNAS, Unraid, Synology, a Raspberry Pi…). Containers with a published port show up as tiles; compose stacks are merged into one tile; databases and other port-less containers are skipped.
- **TrueNAS integration (optional)**: adds official app names, icons, versions and "Update" badges from the TrueNAS API.
- **Admin page**: add your own links (router, printer, websites), rename/regroup/hide discovered apps, choose a wallpaper, set group order.
- **Live status**: running, stopped and unhealthy apps are marked; the board refreshes every 15 seconds.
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
public/                 dashboard + admin (plain HTML/CSS/JS)
public/css/glass.css    the glass design system: colours, blur, wallpapers
```
