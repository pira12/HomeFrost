# Widgets

Widgets are small live panels on the dashboard: a clock, the weather, your server's CPU and disks, what Plex is streaming, your Pi-hole numbers, and so on. There are **27 types**: four built-in (Clock, Weather, System, Custom API) and 23 for popular self-hosted services.

![Widgets on the dashboard](images/hero.webp)

- [Adding a widget](#adding-a-widget)
- [Widget options](#widget-options)
- [Widget types](#widget-types)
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
| **Size** | Small, medium or large. Some types only offer some sizes. Small widgets show the key numbers; medium and large add lists and details. |
| **View** | Most types offer more than one, for example Plex: *Now playing*, *Library*, *Recently added*. |
| **Refresh every** | 10 to 3600 seconds. Every type has a sensible default, and some have a minimum (weather: 15 minutes). |
| **Badge** | Some types expose one number (active streams, queue size, failing disks…). You can show it as a badge on any app tile. |
| **Verify certificate** | On by default. Turn it off only for a service with a self-signed certificate (Proxmox usually has one); it affects only that widget. |

Under **Admin → Appearance** you can hide all widgets with **Show widgets** and choose **Units** (metric or imperial) for the weather.

When widgets are hidden and none of them feeds a badge, HomeFrost stops polling your services altogether.

## Widget types

"URL" is always the address of the service **as reachable from the HomeFrost container**, for example `http://192.168.1.5:8989`. Where to find each credential is also shown as help text under the field in the admin page.

### Built-in

| Type | Views | Needs |
|---|---|---|
| Clock | Digital, Analog | Nothing (optional timezone) |
| Weather | Now, 5-day forecast | Latitude/longitude (use **Find city**) |
| System | Overview, Storage | Nothing: reads the host HomeFrost runs on |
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

### Home & Monitoring

| Type | Views | Needs |
|---|---|---|
| Home Assistant | Entities, Overview | Long-lived access token: your profile → Security. Entity IDs: Settings → Devices & services → Entities |
| Proxmox VE | Nodes, Guests | API token ID (`user@realm!name`) and secret: Datacenter → Permissions → API Tokens. A read-only role (PVEAuditor) is enough |
| Scrutiny | Disks | Nothing |
| Uptime Kuma | Monitors, Summary | Nothing, but you need a published status page: enter its slug (`/status/<slug>`) |

### Files & Photos

| Type | Views | Needs |
|---|---|---|
| Immich | Library | API key from an admin account with the `server.statistics` permission: Account settings → API Keys |
| Nextcloud | Overview, System | Monitoring token: Administration settings → System → Server info → Authentication token (or an admin username plus app password) |

## Custom API widget

Point it at any URL that returns JSON and pick the values to show. It can send a `GET`, or a `POST` with a JSON body.

- **Values view**: add rows with a label, a **JSON path** and a format: number, percent (0–100), fraction (0–1, shown as %), bytes, duration or text.
- **List view**: give a **List path** (an array; leave empty if the response itself is an array) and the paths for each row's title and subtitle.
- **Paths** use dots and brackets: `stats.cpu`, `items[0].name`, `data["my key"].value`. Add `.length` to count an array or string: `queue.length`.
- **Request headers** (for API keys and tokens) are write-only: once saved, the value is never shown again, and renaming a header means entering its value again.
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

Open a [widget request](https://github.com/pira12/HomeFrost/issues/new?template=widget_request.yml), or add it yourself: a widget type is one server-side file and one renderer. See [Adding a widget type](development.md#adding-a-widget-type).
