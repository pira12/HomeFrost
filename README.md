<div align="center">

<img src="public/favicon.svg" alt="Butler logo: a white bow tie on a black tile" width="96">

# Butler

**A butler for your homelab: a self-hosted start page with a liquid-glass look.**
Butler finds your apps on his own, keeps an eye on the services you run, answers when you ask, and is managed entirely from a password-protected admin page. No YAML.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js 22.4+](https://img.shields.io/badge/node-%E2%89%A522.4-339933?logo=node.js&logoColor=white)](package.json)
[![Docker](https://img.shields.io/badge/docker-ready-2496ED?logo=docker&logoColor=white)](compose.yaml)
[![One dependency](https://img.shields.io/badge/npm%20dependencies-1-brightgreen)](package.json)
[![Tests](https://github.com/viperean/HomeFrost/actions/workflows/ci.yml/badge.svg)](https://github.com/viperean/HomeFrost/actions/workflows/ci.yml)

<sub><i>Formerly HomeFrost: existing installs keep their settings (see <a href="docs/installation.md#coming-from-homefrost">Coming from HomeFrost</a>).</i></sub>

[Features](#what-butler-does) · [Screenshots](#screenshots) · [Quick start](#quick-start) · [Documentation](#documentation) · [Contributing](#contributing)

<img src="docs/images/hero.webp" alt="The Butler dashboard on a photo of a mountain meadow: a bold white clock with &quot;Good afternoon, sir&quot;, status rings at the top right, and weather, system, calendar, to-do and speed test widgets" width="100%">

</div>

## Good evening. How may I help?

Most homelab dashboards hand you a YAML file and wish you luck. Butler does the work himself:

- **He knows the house.** Point him at Docker and every container with a published port becomes a tile, with the right name and icon. Compose stacks become one tile; databases and other port-less containers stay out of the way.
- **He keeps watch.** Every app is checked once a minute. The rings at the top right tell you at a glance what is down, what is playing and how busy the server is, and he can send word to your phone when something breaks.
- **He answers, and asks first.** Ask "is anything down?" or "what's downloading?" and Butler answers from your apps and widgets. He can pause the ad blocker or your downloads too, but only after you say so.
- **He is discreet.** One Node.js process with a single npm dependency (the official Anthropic SDK, for the assistant). Your browser only ever talks to Butler; service credentials and icon lookups never leave the server.

During setup you tell Butler how to address you: *sir*, *madam*, *my lord*, *my lady*, *master*, a name of your own, or nothing at all. He greets you with it under the clock and uses it now and then in his answers.

<p align="center">
  <img src="docs/images/setup.webp" alt="The setup screen: a setup code, a new admin password, and a choice of how Butler should address you, with Sir selected" width="720">
</p>

## What Butler does

| | |
|---|---|
| 🎩 **At your service** | Ask Butler about your homelab in plain words and get an answer with the live cards he looked at. Works with a local model (Ollama, LM Studio) or OpenRouter, OpenAI or Claude, and in demo mode without any model at all. Signed in, he can also pause the ad blocker or your downloads and add cards, each only after you approve it. He never sees your keys. |
| 🔎 **Auto-discovery** | Docker (and Podman) on any host: TrueNAS, Unraid, Synology, a Raspberry Pi… Also finds sites published by **Traefik**, **Nginx Proxy Manager** and **Kubernetes** Ingresses, and gives matching containers their real `https://` address. Optional TrueNAS SCALE integration adds official names, icons, versions and **Update** badges. |
| 🧩 **163 live widgets** | Clock, weather, system stats, calendar (iCal + Sonarr/Radarr/Lidarr), RSS feeds, Hacker News, notes and to-dos, a Custom API widget, 39 hand-made service widgets including Plex, Jellyfin, Sonarr, qBittorrent, Pi-hole, Proxmox, Home Assistant, Immich, Beszel, Frigate, Healthchecks and Syncthing, and a catalog of 116 more, from Grafana, Tailscale, OPNsense and UniFi to Gitea, Vaultwarden, Tdarr and Bazarr. |
| 🟢 **Up/down checks and alerts** | Every tile, including links you add yourself, is checked once a minute and shows its response time and a week of uptime history. Containers also show running, stopped and unhealthy. Get a message on **ntfy, Gotify, Discord, Telegram or any webhook** when an app goes down, or when a widget value crosses a line you set. Widgets can put a badge (queue size, active streams…) on any tile. |
| 🗂️ **Pages with a navbar** | Split the dashboard into pages with icons, in a navbar at the bottom, the side or the top. Set them up in one click from your app groups, or drag widgets onto a page right on the dashboard. |
| ✋ **Drag and drop, bookmarks** | Rearrange widgets, apps and bookmarks by dragging them on the dashboard; add compact bookmark lists for everything that isn't an app. |
| ⌨️ **Search everything** | Press `/` or just start typing: apps and bookmarks filter as you type, `Enter` opens the first match, types an address to open it, or searches the web (DuckDuckGo, Google, Brave, Kagi, SearXNG…). `Ctrl+K` / `⌘K` opens a command palette to jump to any app, page or action, and searches inside your services (Jellyfin, Plex, Sonarr, Radarr, Paperless…). |
| 🖥️ **Wall display** | Open `/wall` on a wall tablet or a spare monitor: a big clock, which apps are down, and the widgets of the pages you pick, taking turns. It keeps the screen on, dims at night and hides the pointer. |
| 📥 **Bring your dashboard** | Import your links from **Homepage**, **Dashy**, **Heimdall** or **Homarr** in one go, with a preview first. Keys and passwords are left behind. |
| 🛠️ **Admin page, no YAML** | Add links, rename/regroup/hide apps, manage widgets with a live **Test** button, back up and restore everything in one file. |
| 🔐 **Sign-in your way** | Password, single sign-on with any OpenID Connect provider (Authentik, Authelia, Keycloak, Pocket ID…), or the user name your authenticating reverse proxy sends. |
| 🎨 **Make it yours** | Twelve one-click themes, light/dark/automatic mode, lock-screen-style clock fonts and weights, a 12- or 24-hour clock, eight gradient wallpapers, your own colours, or an uploaded photo, animated GIF or video loop (with blur and brightness), moving effects (aurora, starfield, waves, floating lights), any accent colour, frosted or smoked (dark) glass with adjustable tint, blur and roundness, all previewed live. Custom CSS for the rest. |
| 📱 **Everywhere** | A phone layout, installable as an app (PWA), and a dashboard in English, Dutch or German. |
| 🖼️ **~2000 app icons** | Matched automatically from [dashboard-icons](https://dashboardicons.com), cached locally and served by Butler itself. |
| 🔒 **Private by design** | One Node.js process and one npm package (the official Anthropic SDK, used only by the assistant). Your browser only talks to Butler: service credentials, icon lookups, feeds and search suggestions never leave the server. See [SECURITY.md](SECURITY.md). |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/dashboard-dark.webp" alt="The Home page in dark mode on the Aurora theme: weather, system, calendar, to-do list and speed test widgets above app groups and bookmarks"></td>
    <td width="50%"><img src="docs/images/dashboard-light.webp" alt="The Media page in light mode: Plex, Sonarr, qBittorrent and Radarr widgets above the media apps"></td>
  </tr>
  <tr>
    <td align="center"><b>Home page</b>: widgets, apps grouped by category, bookmarks</td>
    <td align="center"><b>Media page</b> in light mode, which follows your system setting</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/page-network.webp" alt="The Network page on the Ocean theme with Pi-hole, Beszel, Proxmox and RSS widgets, and the navbar on the side"></td>
    <td width="50%"><img src="docs/images/edit-mode.webp" alt="Edit mode: widgets and groups with drag handles, a page picker per group, and Cancel and Done buttons"></td>
  </tr>
  <tr>
    <td align="center"><b>Side navbar</b>: each page has its own widgets and groups</td>
    <td align="center"><b>Edit layout</b>: drag widgets into place, or onto another page</td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="docs/images/assistant-chat.webp" alt="Butler answering what is playing, with Emby's live card showing three streams and their progress, and follow-up questions below"></td>
    <td width="50%"><img src="docs/images/assistant-approval.webp" alt="Butler showing which apps are down, then asking whether to pause ad blocking for 10 minutes, with Not now and Pause buttons"></td>
  </tr>
  <tr>
    <td align="center"><b>Ask Butler</b>: answers with the live cards he looked at</td>
    <td align="center">Changes wait for your approval</td>
  </tr>
</table>

<table>
  <tr>
    <td width="33%"><img src="docs/images/theme-forest.webp" alt="The Forest theme"></td>
    <td width="33%"><img src="docs/images/theme-paper.webp" alt="The Paper theme in light mode"></td>
    <td width="33%"><img src="docs/images/theme-photo.webp" alt="An uploaded photo of a mountain meadow as the wallpaper, in dark mode with smoked glass and a blue accent"></td>
  </tr>
  <tr>
    <td align="center">Forest</td>
    <td align="center">Paper, in light mode</td>
    <td align="center">Your own photo, smoked glass</td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/wall.webp" alt="The wall display at /wall: a big white clock, the status rings, and the Home page's widgets on the meadow photo" width="100%">
  <br><i><b>Wall display</b>: <code>/wall</code> on a tablet or spare monitor</i>
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/admin-apps.webp" alt="Admin page: list of discovered apps"></td>
    <td width="50%"><img src="docs/images/admin-widget-editor.webp" alt="Admin page: adding a Sonarr widget with a live test preview"></td>
  </tr>
  <tr>
    <td align="center"><b>Admin → Apps</b>: everything discovery found, editable</td>
    <td align="center"><b>Add widget</b>: <i>Test</i> shows exactly what the widget will display</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/admin-appearance.webp" alt="Admin page: the theme editor with quick themes, wallpapers, accent colours and glass sliders"></td>
    <td width="50%"><img src="docs/images/admin-sso.webp" alt="Admin page: single sign-on settings"></td>
  </tr>
  <tr>
    <td align="center"><b>Theme editor</b>: quick themes, colours and glass, previewed live</td>
    <td align="center"><b>Single sign-on</b> with any OpenID Connect provider</td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/images/mobile.webp" alt="Butler on a phone in dark mode" width="300"></td>
    <td width="50%" align="center"><img src="docs/images/assistant-mobile.webp" alt="Butler's chat on a phone, showing which apps are up" width="300"></td>
  </tr>
  <tr>
    <td align="center"><i>On a phone, or installed as an app</i></td>
    <td align="center"><i>Ask Butler on the go</i></td>
  </tr>
</table>

## Quick start

You need a machine with Docker and Docker Compose.

```sh
mkdir butler && cd butler
curl -fsSLO https://raw.githubusercontent.com/viperean/HomeFrost/main/compose.yaml
docker compose up -d
docker logs butler        # prints your one-time setup code
```

The image is `ghcr.io/viperean/butler`, for amd64 and arm64 (Raspberry Pi included).

Open `http://<server>:7575/admin`, enter the setup code from the log and choose an admin password. Your containers appear on `http://<server>:7575` straight away.

**Just want a look?** With Node.js 22.4 or newer, run `npm run demo` and open <http://localhost:7575>. Demo mode shows sample apps and every widget type with sample data; no Docker needed.

See the [installation guide](docs/installation.md) for TrueNAS SCALE, reverse proxies and all environment variables.

## Documentation

| Guide | What's in it |
|---|---|
| [Installation](docs/installation.md) | Docker, TrueNAS SCALE, running without Docker, environment variables, reverse proxies, updating |
| [Configuration](docs/configuration.md) | The admin page, discovery, labels, pages, bookmarks, search, status checks, editing the layout, appearance, backups |
| [Widgets](docs/widgets.md) | All 163 widget types, where to find each API key, the Custom API, calendar, RSS and notes widgets |
| [Sign-in](docs/sign-in.md) | Single sign-on with OpenID Connect, and sign-in through an authenticating reverse proxy |
| [Security](SECURITY.md) | How Butler protects your dashboard and credentials, and how to report a vulnerability |
| [Development](docs/development.md) | Project layout, running the tests, writing a new widget type |

## How it works

```mermaid
flowchart LR
  subgraph host[Your server]
    docker[(Docker socket)]
    sp[Socket proxy<br>list containers only]
    truenas[TrueNAS API]
    services[Plex, Sonarr,<br>Pi-hole, …]
    hf[Butler<br>Node.js server]
    data[(/data<br>settings, icons)]
  end
  browser[Your browser]
  proxy[Traefik / NPM /<br>Kubernetes]
  docker --> sp
  sp -- containers --> hf
  truenas -. optional .-> hf
  proxy -. optional .-> hf
  hf -- widget requests --> services
  hf <--> data
  browser -- only talks to Butler --> hf
```

Butler polls its discovery providers (Docker, and optionally TrueNAS, Traefik, Nginx Proxy Manager and Kubernetes) every 15 seconds and merges the results with your overrides from the admin page. Widgets are fetched **by the server** on their own schedule; the browser receives only cleaned-up data, never a URL, key or password.

## Contributing

Contributions are welcome: bug reports, new widget types, documentation fixes and translations of help text alike. Start with [CONTRIBUTING.md](CONTRIBUTING.md); adding support for a new service is usually two small files plus a test, explained in the [development guide](docs/development.md#adding-a-widget-type).

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md) and report security issues privately as described in [SECURITY.md](SECURITY.md).

## Acknowledgements

- App icons from [dashboard-icons](https://github.com/homarr-labs/dashboard-icons) by homarr-labs.
- Weather data from [Open-Meteo](https://open-meteo.com).
- Fonts: Inter, Nunito, Outfit, Space Grotesk, Oswald, Fraunces, Playfair Display and JetBrains Mono, bundled from [Fontsource](https://fontsource.org) under the SIL Open Font License (see [`public/fonts/LICENSE.txt`](public/fonts/LICENSE.txt)).
- The service catalog (116 widget types) is adapted from [Valet](https://github.com/askvalet/valet), MIT licensed (see [`NOTICE`](NOTICE)).
- Container labels are compatible with [Homepage](https://gethomepage.dev)'s `homepage.*` labels, so an existing setup carries over.

## License

Butler is released under the [MIT License](LICENSE). The bundled fonts keep their own SIL Open Font License, and the parts adapted from other projects keep their notices in [`NOTICE`](NOTICE).
