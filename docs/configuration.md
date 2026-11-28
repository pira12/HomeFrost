# Configuration

Everything in HomeFrost is configured from the admin page at `/admin`. There is no config file to edit. Settings are stored in `DATA_DIR` (`/data` in the container).

- [The admin page](#the-admin-page)
- [Discovery](#discovery)
- [Fine-tuning discovered apps](#fine-tuning-discovered-apps)
- [Icons](#icons)
- [Appearance](#appearance)
- [Using the dashboard](#using-the-dashboard)

## The admin page

Open the gear button on the dashboard, or go to `/admin` directly. The page has five tabs:

| Tab | What you do there |
|---|---|
| **Apps** | See every discovered app and your own links. Rename, regroup, change the URL or icon, hide, or add a new link. **Scan now** runs discovery immediately. |
| **Widgets** | Add, edit, reorder and remove widgets. See [Widgets](widgets.md). |
| **Discovery** | Turn Docker and TrueNAS discovery on or off, set the Docker endpoint, enter a TrueNAS API key, and set the host name used in app links. |
| **Appearance** | Dashboard title, wallpaper, group order, units, and whether to show server info and widgets. |
| **Security** | Require sign-in for the dashboard, change the admin password, sign out everywhere. |

![The Apps tab of the admin page](images/admin-apps.webp)

## Discovery

HomeFrost runs its discovery providers every 15 seconds.

### Docker

Every container with a **published port** becomes a tile. HomeFrost:

- merges containers of the same **compose stack** into one tile,
- skips databases and other containers without a published port,
- marks containers as running, stopped or unhealthy,
- picks a name and icon from the container, compose-service and image names.

By default it uses `/var/run/docker.sock`. To use [docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy) instead, set the endpoint under **Discovery → Docker** to e.g. `tcp://socket-proxy:2375` (see [Installation](installation.md#stricter-docker-access)).

### TrueNAS SCALE (optional)

With an API key, HomeFrost also asks TrueNAS for its apps and adds official names, icons, versions and **Update** badges. Create a key in TrueNAS (top-right user menu → **API Keys**) and paste it under **Discovery → TrueNAS** together with the TrueNAS address.

The key is always sent over `wss://`, because TrueNAS revokes keys used over plain HTTP. If your TrueNAS uses its self-signed certificate, turn off certificate verification for that connection.

### App links and the host name

Discovered apps link to `http://{host}:<port>`. `{host}` is replaced with the address you opened the dashboard on, so links work from both your LAN and a VPN. To force a fixed host name, set it under **Discovery**.

## Fine-tuning discovered apps

Most changes are easiest in the admin page: click the pencil next to an app. Fields you leave empty fall back to what was detected, and **Reset to detected** undoes all your changes for that app.

If you prefer to keep this with your containers, HomeFrost reads labels too, both its own and [Homepage](https://gethomepage.dev)'s:

| Label | Example |
|---|---|
| `homefrost.name` / `homepage.name` | `Media Server` |
| `homefrost.url` / `homepage.href` | `https://jellyfin.example.com` |
| `homefrost.icon` / `homepage.icon` | `jellyfin` or an image URL |
| `homefrost.group` / `homepage.group` | `Media` |
| `homefrost.description` / `homepage.description` | `Movies & TV` |
| `homefrost.hide` | `true` |

For example, in a compose file:

```yaml
services:
  jellyfin:
    image: jellyfin/jellyfin
    ports:
      - "8096:8096"
    labels:
      homefrost.name: Jellyfin
      homefrost.group: Media
      homefrost.description: Movies & TV
      homefrost.url: https://jellyfin.example.com
```

Only `http(s)` URLs are accepted, from labels as from anywhere else.

## Icons

HomeFrost has a built-in icon library for ~2000 well-known self-hosted apps, from [dashboard-icons](https://dashboardicons.com).

Icons are matched automatically from the container, compose-service and image names, including common variants (`pihole` → `pi-hole`, `immich-server` → `immich`, `homeassistant` → `home-assistant`) and the library's own aliases. To pick one yourself, enter an icon name from dashboardicons.com (e.g. `jellyfin` or `jellyfin.png`) or any image URL. If no icon is found, a coloured letter tile is shown.

The server downloads the library index once a week and each icon the first time it is shown, and keeps them in `/data/icons`. Your browser only talks to HomeFrost, so no third party learns which apps you run, and icons you've already seen keep working when the internet is down.

## Appearance

![The Appearance tab](images/admin-appearance.webp)

- **Wallpaper**: Aurora, Ocean, Sunset, Graphite, or your own image URL.
- **Group order**: one group per line. Groups you don't list follow alphabetically.
- **Open apps in a new tab**, **Show server info** (the host, uptime, load and RAM pill), **Show widgets**.
- **Units**: metric or imperial, used by the weather widget.

Light and dark mode follow your operating system.

## Using the dashboard

- Press `/`, or just start typing, to search. `Enter` opens the first match, `Esc` clears the search.
- Grey tiles are stopped, a red dot means an app needs attention, and an **Update** badge means TrueNAS has a newer version.
- Widgets can show a number badge on any app tile, for example Sonarr's queue size on the Sonarr tile.
