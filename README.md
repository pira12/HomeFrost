<div align="center">

# ❄️ HomeFrost

**A self-hosted start page for your homelab, with a liquid-glass look.**
It finds your apps by itself, shows live widgets for the services you run, and is managed entirely from a password-protected admin page: no YAML.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js 22.4+](https://img.shields.io/badge/node-%E2%89%A522.4-339933?logo=node.js&logoColor=white)](package.json)
[![Docker](https://img.shields.io/badge/docker-ready-2496ED?logo=docker&logoColor=white)](compose.yaml)
[![Zero dependencies](https://img.shields.io/badge/npm%20dependencies-0-brightgreen)](package.json)
[![Tests](https://github.com/pira12/HomeFrost/actions/workflows/ci.yml/badge.svg)](https://github.com/pira12/HomeFrost/actions/workflows/ci.yml)

[Features](#features) · [Screenshots](#screenshots) · [Quick start](#quick-start) · [Documentation](#documentation) · [Contributing](#contributing)

<img src="docs/images/hero.webp" alt="The HomeFrost dashboard with weather, system, qBittorrent and Pi-hole widgets on the aurora wallpaper" width="100%">

</div>

## Why HomeFrost?

Most homelab dashboards ask you to write and maintain a YAML file listing every app. HomeFrost takes the opposite approach:

- **It discovers your apps.** Point it at Docker and every container with a published port becomes a tile, with the right name and icon. Compose stacks are merged into one tile; databases and other port-less containers are skipped.
- **Everything else is a click away.** Rename, regroup or hide apps, add your own links, set up widgets and pick a wallpaper from the admin page.
- **It stays small and private.** One Node.js process with zero npm dependencies. Your browser only ever talks to HomeFrost; service credentials and icon lookups never leave the server.

## Features

| | |
|---|---|
| 🔎 **Auto-discovery** | Works on any Docker host: TrueNAS, Unraid, Synology, a Raspberry Pi… Optional TrueNAS SCALE integration adds official app names, icons, versions and **Update** badges. |
| 🧩 **27 live widgets** | Clock, weather, system stats, a Custom API widget, and 23 services including Plex, Jellyfin, Sonarr, Radarr, qBittorrent, Pi-hole, AdGuard Home, Proxmox, Home Assistant and Immich. |
| 🟢 **Live status** | Running, stopped and unhealthy apps are marked; the board refreshes every 15 seconds. Widgets can put a badge (queue size, active streams, failing disks…) on any app tile. |
| 🛠️ **Admin page** | Add links (router, printer, websites), rename/regroup/hide apps, manage widgets with a live **Test** button, choose wallpaper and group order. |
| 🎨 **Liquid-glass design** | Four built-in wallpapers or your own image, automatic light/dark mode, and a layout that works on phones. |
| ⌨️ **Keyboard-first search** | Press `/` or just start typing; `Enter` opens the first match. |
| 🖼️ **~2000 app icons** | Matched automatically from [dashboard-icons](https://dashboardicons.com), cached locally and served by HomeFrost itself. |
| 🔒 **Secure by default** | One-time setup code, scrypt password hashing, rate-limited login, strict CSP, write-only secrets. See [SECURITY.md](SECURITY.md). |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/dashboard-dark.webp" alt="Full dashboard in dark mode"></td>
    <td width="50%"><img src="docs/images/dashboard-light.webp" alt="Full dashboard in light mode"></td>
  </tr>
  <tr>
    <td align="center"><b>Dark mode</b>: widgets on top, discovered apps grouped below</td>
    <td align="center"><b>Light mode</b>: follows your system setting automatically</td>
  </tr>
</table>

<table>
  <tr>
    <td width="33%"><img src="docs/images/wallpaper-ocean.webp" alt="Ocean wallpaper"></td>
    <td width="33%"><img src="docs/images/wallpaper-sunset.webp" alt="Sunset wallpaper"></td>
    <td width="33%"><img src="docs/images/wallpaper-graphite.webp" alt="Graphite wallpaper"></td>
  </tr>
  <tr>
    <td align="center">Ocean</td>
    <td align="center">Sunset</td>
    <td align="center">Graphite</td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="docs/images/admin-apps.webp" alt="Admin page: list of discovered apps"></td>
    <td width="50%"><img src="docs/images/admin-widget-editor.webp" alt="Admin page: adding a Sonarr widget with a live test preview"></td>
  </tr>
  <tr>
    <td align="center"><b>Admin → Apps</b>: everything Docker found, editable</td>
    <td align="center"><b>Add widget</b>: <i>Test</i> shows exactly what the widget will display</td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/mobile.webp" alt="HomeFrost on a phone" width="300">
  <br><i>On a phone</i>
</p>

## Quick start

You need a machine with Docker and Docker Compose.

```sh
git clone https://github.com/pira12/HomeFrost.git homefrost && cd homefrost
docker compose up -d --build
docker logs homefrost        # prints your one-time setup code
```

Open `http://<server>:7575/admin`, enter the setup code from the log and choose an admin password. Your containers appear on `http://<server>:7575` straight away.

**Just want a look?** With Node.js 22.4 or newer, run `npm run demo` and open <http://localhost:7575>. Demo mode shows sample apps and every widget type with sample data; no Docker needed.

See the [installation guide](docs/installation.md) for TrueNAS SCALE, reverse proxies and all environment variables.

## Documentation

| Guide | What's in it |
|---|---|
| [Installation](docs/installation.md) | Docker, TrueNAS SCALE, running without Docker, environment variables, reverse proxies, updating |
| [Configuration](docs/configuration.md) | The admin page, discovery, container labels, icons, appearance |
| [Widgets](docs/widgets.md) | All 27 widget types, where to find each API key, the Custom API widget |
| [Security](SECURITY.md) | How HomeFrost protects your dashboard and credentials, and how to report a vulnerability |
| [Development](docs/development.md) | Project layout, running the tests, writing a new widget type |

## How it works

```mermaid
flowchart LR
  subgraph host[Your server]
    docker[(Docker socket)]
    truenas[TrueNAS API]
    services[Plex, Sonarr,<br>Pi-hole, …]
    hf[HomeFrost<br>Node.js server]
    data[(/data<br>settings, icons)]
  end
  browser[Your browser]
  docker -- containers --> hf
  truenas -. optional .-> hf
  hf -- widget requests --> services
  hf <--> data
  browser -- only talks to HomeFrost --> hf
```

HomeFrost polls its discovery providers (Docker, and optionally TrueNAS) every 15 seconds and merges the results with your overrides from the admin page. Widgets are fetched **by the server** on their own schedule; the browser receives only cleaned-up data, never a URL, key or password.

## Contributing

Contributions are welcome: bug reports, new widget types, documentation fixes and translations of help text alike. Start with [CONTRIBUTING.md](CONTRIBUTING.md); adding support for a new service is usually two small files plus a test, explained in the [development guide](docs/development.md#adding-a-widget-type).

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md) and report security issues privately as described in [SECURITY.md](SECURITY.md).

## Acknowledgements

- App icons from [dashboard-icons](https://github.com/homarr-labs/dashboard-icons) by homarr-labs.
- Weather data from [Open-Meteo](https://open-meteo.com).
- Container labels are compatible with [Homepage](https://gethomepage.dev)'s `homepage.*` labels, so an existing setup carries over.

## License

HomeFrost is released under the [MIT License](LICENSE).
