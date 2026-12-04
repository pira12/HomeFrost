# Configuration

Everything in Butler is configured from the admin page at `/admin`, or right on the dashboard for the layout. There is no config file to edit. Settings are stored in `DATA_DIR` (`/data` in the container).

- [The admin page](#the-admin-page)
- [Discovery](#discovery)
- [Fine-tuning discovered apps](#fine-tuning-discovered-apps)
- [Status checks](#status-checks)
- [Pages](#pages)
- [Bookmarks](#bookmarks)
- [Editing the layout on the dashboard](#editing-the-layout-on-the-dashboard)
- [Search](#search)
- [Icons](#icons)
- [Appearance](#appearance)
- [Installing as an app](#installing-as-an-app)
- [Backup and restore](#backup-and-restore)
- [Assistant](#assistant)
- [Using the dashboard](#using-the-dashboard)

## The admin page

Open the gear button on the dashboard, or go to `/admin` directly. The page has six tabs:

| Tab | What you do there |
|---|---|
| **Apps** | See every discovered app and your own links. Rename, regroup, change the URL, icon or status check, hide, or add a new link. Under **Groups**, rename or merge groups and show them as folders. Show only apps that are **not responding** (and hide them all at once) or only **hidden** ones. **Scan now** runs discovery immediately. |
| **Widgets** | Add, edit, reorder and remove widgets. See [Widgets](widgets.md). |
| **Bookmarks** | Add and edit bookmark groups. |
| **Look** | Theme: quick themes, light/dark, wallpaper (your own colours or photo), animation, accent, glass and fonts. Custom CSS. |
| **Dashboard** | Title, language, units, layout (groups side by side, widget column, page width, group order), pages and the navbar, search engine. |
| **Connections** | Docker, TrueNAS, Traefik, Nginx Proxy Manager and Kubernetes; the address discovered apps link to. |
| **Status & alerts** | Status checks and uptime, and alerts when an app goes down. |
| **Security** | Require sign-in for the dashboard, password, [single sign-on](sign-in.md), backup and restore, sign out everywhere. |

Each tab starts with a line saying what it's for. A card with a switch in its heading (TrueNAS, Traefik, single sign-on, alerts…) shows only its heading while it is off. When you change something in a card, it says **Not saved yet** next to its Save button until you save; saving another card keeps those changes, and leaving the page asks first. The open tab is part of the address (`/admin#look`), so a reload or a bookmark lands on it.

![The Apps tab of the admin page](images/admin-apps.webp)

## Discovery

Butler runs its discovery providers every 15 seconds (reverse proxies and Kubernetes every minute).

### Docker and Podman

Every container with a **published port** becomes a tile. Butler:

- merges containers of the same **compose stack** into one tile,
- skips databases and other containers without a published port,
- marks containers as running, stopped or unhealthy,
- picks a name and icon from the container, compose-service and image names.

The included compose file connects it through [docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy), which only allows listing containers (`DOCKER_HOST=tcp://socket-proxy:2375`; see [Installation](installation.md#docker-access)). Without `DOCKER_HOST` it uses `/var/run/docker.sock`. An endpoint entered under **Connections → Docker** overrides both.

**Podman** has a Docker-compatible API: mount its socket (for example `/run/podman/podman.sock`, or `$XDG_RUNTIME_DIR/podman/podman.sock` for rootless Podman) into the container and enter that path as the endpoint.

### TrueNAS SCALE (optional)

With an API key, Butler also asks TrueNAS for its apps and adds official names, icons, versions and **Update** badges. Create a key in TrueNAS (top-right user menu → **API Keys**) and paste it under **Connections → TrueNAS** together with the TrueNAS address.

The key is always sent over `wss://`, because TrueNAS revokes keys used over plain HTTP. If your TrueNAS uses its self-signed certificate, turn off certificate verification for that connection.

### Traefik, Nginx Proxy Manager and Kubernetes (optional)

If you publish apps through a reverse proxy, Butler can read its configuration:

| Source | What it reads | What it needs |
|---|---|---|
| **Traefik** | Every HTTP router's `Host(…)` rule (and `PathPrefix`) | The API URL, e.g. `http://traefik:8080` with `api.insecure=true`, or a router to `api@internal`. Basic-auth credentials if you protect it. Optionally a list of entrypoints to include. |
| **Nginx Proxy Manager** | Every enabled proxy host | The URL (port 81) and the email and password of a user with at least view access to proxy hosts. |
| **Kubernetes** | Every Ingress host | Nothing when Butler runs in the cluster: its service account is used. It needs `list` on `ingresses` in the `networking.k8s.io` API group. From outside, an API URL and a token. |

When a proxied site belongs to a container Butler already found, the container's tile **keeps its live state but links to the proxy address**, so you get `https://jellyfin.example.com` instead of `http://192.168.1.5:8096`, and its status check goes through that address too. Butler works out which container a site belongs to, surest first:

1. **The address the proxy forwards to**: a Traefik service's servers, or a Nginx Proxy Manager host's forward host and port. A container's network IP, its name or its compose service name, with the port inside the container, all count (`http://172.18.0.5:8096`, `jellyfin:8096`).
2. **A published port**: `http://192.168.1.202:30013` is the container that publishes port 30013, as long as only one does. Ports 80, 443, 8080 and 8443 are too common to go on alone.
3. **The name**: the router, service or host name against the container's name, compose service or image.

So a TrueNAS app called `ix-jellyfin` still gets `https://tv.example.com`. Sites that match no container get their own tile. A container with a `butler.url` label keeps that URL.

Adding a widget for a service Butler found fills in its **URL** (the container's own address, not the proxy's, so a sign-in page in front of the proxy doesn't get in the way) and puts its badge on that app. Check it and press **Test**.

For Kubernetes, annotations fine-tune each Ingress. Both `butler.io/` and Homepage's `gethomepage.dev/` prefixes work (and `homefrost.io/`, from before the rename):

```yaml
metadata:
  annotations:
    butler.io/name: Grafana
    butler.io/group: Monitoring
    butler.io/icon: grafana
    butler.io/description: Dashboards
    butler.io/hide: "false"
```

A minimal RBAC setup for in-cluster discovery:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata: { name: butler }
rules:
  - apiGroups: ["networking.k8s.io"]
    resources: ["ingresses"]
    verbs: ["list"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata: { name: butler }
roleRef: { apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: butler }
subjects:
  - { kind: ServiceAccount, name: butler, namespace: butler }
```

### App links and the host name

Discovered Docker apps link to `http://{host}:<port>`. `{host}` is replaced with the address you opened the dashboard on, so links work from both your LAN and a VPN. To force a fixed host name, set it under **Connections → Links to your apps**.

## Fine-tuning discovered apps

Most changes are easiest in the admin page: click the pencil next to an app. Fields you leave empty fall back to what was detected, and **Reset to detected** undoes all your changes for that app.

If you prefer to keep this with your containers, Butler reads labels too, both its own and [Homepage](https://gethomepage.dev)'s:

| Label | Example |
|---|---|
| `butler.name` / `homepage.name` | `Media Server` |
| `butler.url` / `homepage.href` | `https://jellyfin.example.com` |
| `butler.icon` / `homepage.icon` | `jellyfin` or an image URL |
| `butler.group` / `homepage.group` | `Media` |
| `butler.description` / `homepage.description` | `Movies & TV` |
| `butler.hide` | `true` |

Labels from before the rename (`homefrost.*`, and `glassboard.*` before that) still work.

For example, in a compose file:

```yaml
services:
  jellyfin:
    image: jellyfin/jellyfin
    ports:
      - "8096:8096"
    labels:
      butler.name: Jellyfin
      butler.group: Media
      butler.description: Movies & TV
      butler.url: https://jellyfin.example.com
```

Only `http(s)` URLs are accepted, from labels as from anywhere else.

## Status checks

Status checks are **off** until you turn on **Status & alerts → Status checks**. Then Butler asks each app's address once a minute, while someone has the dashboard open:

- Any HTTP answer below 500 counts as **up**, so a login page answering 401 is up. The tile's tooltip shows the response time.
- No answer, a refused connection, a timeout or a 5xx error counts as **down**: the tile gets a red dot, and its tooltip says why (for example "Down: Host not found"). The subtitle stays as it is.
- Links you add yourself and apps found through a proxy are checked at their URL. Docker apps are checked only when **Address for discovered apps** is set, because the server can't know which address your browser uses for `{host}`; they always show their container state anyway.
- In an app's settings you can turn the check off or give it a separate **check URL**, for example a `/health` endpoint, or a LAN address when the link itself is a public one the server can't reach.

Checks send no credentials and don't verify certificates: they only ask "does it answer?".

### Uptime

Butler remembers how each address answered, per hour, for a week. A tile's tooltip shows its uptime over the last 24 hours when it was less than 100%, and **Admin → Apps** shows a bar for each checked app: one segment per hour, green when every check was answered, yellow from 95%, red below that, grey for hours nobody had the dashboard open (or alerts off). The history is kept in `status-history.json` in the data folder, so it survives updates. It isn't part of backups.

## Alerts

**Status & alerts → Alerts** sends you a message when an app goes down, and when it's back up. It works with:

| Send to | URL | Token |
|---|---|---|
| **ntfy** | Your server and topic, e.g. `https://ntfy.sh/my-homelab`. On the public ntfy.sh, pick a topic nobody can guess. | Only for a protected topic (`tk_…`). |
| **Gotify** | Your Gotify server, e.g. `http://192.168.1.2:8070`. | Gotify → Apps → create an application, copy its token. |
| **Discord** | A channel webhook: channel settings → Integrations → Webhooks. | — |
| **Telegram** | The Bot API address, `https://api.telegram.org` (or your own Bot API server), plus the **chat id**: your user id (message @userinfobot to see it), a group's id (starts with `-100`, add the bot to the group first) or a `@channelname`. Send your bot a message first, or it can't write to you. | The bot token: message @BotFather, send `/newbot`. |
| **Webhook (JSON)** | Any URL. Butler POSTs `{ event, title, text, apps, at }` where `event` is `down`, `up`, `rule`, `rule-ok` or `test`. Works with Home Assistant webhooks, n8n, Node-RED and others. | Optional, sent as `Authorization: Bearer …`. |

**Send a test** sends a message with what the form holds, before you save it.

How it decides:

- An app is **down** when its dot is red: a stopped or unhealthy container, or a link (or proxy app) whose status check fails. A running container whose check fails keeps its green dot and doesn't alert, because Butler often can't reach a container's address from inside its own container. Turn on status checks for links to be alerted about them.
- It must stay down for the **wait** you pick (3 minutes by default), so a restart or an update doesn't wake anyone.
- Apps that are already down when alerts are turned on, or when Butler starts, are where things stand rather than news: they don't alert until they have been up again.
- When more than five apps go down at once, for example when a host reboots, you get one message listing them.
- While alerts are on, status checks keep running even when nobody has the dashboard open.

If a message can't be sent, the Alerts card shows why. The token is stored like other secrets: write-only, and left out of backups unless you include secrets.

### Ask Butler from Telegram

With alerts going to Telegram, **Answer questions in this chat** lets you ask the [assistant](#assistant) from that chat: "is anything down?", "what's downloading?", "how full is the NAS?". It needs the assistant set up under Dashboard → Assistant.

- It answers that one chat only, and ignores every other chat that finds your bot.
- It only looks things up. Pausing, adding widgets and rules need an approval in the dashboard, so they aren't offered there.
- It remembers the last few messages for half an hour; `/new` starts afresh, `/help` says what it can do. Up to 30 questions per 10 minutes.
- Butler asks Telegram for new messages (long polling), so nothing needs to reach Butler from the internet. A bot can have only one program asking for its messages: give Butler a bot of its own.

### Rules

Rules send a message through the same channel when something *in a widget* crosses a line: "tell me when the Sonarr queue is over 10 for 15 minutes", "when Pi-hole stops blocking", "when the NAS is more than 90 % full". Ask the [assistant](#assistant) for one, or type `/rule` and what to watch in the chat. It finds the value in the widget's data and shows you the exact rule (which widget, which value, the line, for how long, and the value now) to approve. Nothing is saved until you do.

- A rule fires once when it has held for its time, and once more when it is back to normal (if **Also tell me when it's back up** is on).
- A widget that a rule watches keeps refreshing even when nobody has the dashboard open.
- A rule that already holds when Butler starts is where things stand, not news: it fires only after it has been back to normal once.
- **Status & alerts → Rules** lists every rule with its value now, and whether it is firing. Turn one off or remove it there, or ask the assistant to remove it. Rules are in backups, and go when their widget goes.

## Pages

Pages keep the dashboard tidy: a *Home* page with your everyday widgets, a *Media* page with Plex and the *arr apps, a *Network* page, and so on. With two or more pages, a navbar appears.

**The navbar** sits where you choose, under **Dashboard → Pages → Navbar**:

| Position | Looks like |
|---|---|
| **Bottom** (default) | A floating dock at the bottom of the screen, icon above label, like a phone's tab bar. |
| **Side** | A rail on the left with icons and labels. On narrow screens it becomes the bottom dock. |
| **Top** | Tabs under the search bar. |

![The side navbar](images/page-network.webp)

**Setting pages up.** Either way works, and you can mix them:

- **In the admin page** (**Dashboard → Pages**): add pages, give each a name and an icon (24 to choose from; a fitting one is picked from the name), and tick the app groups that belong on it. **Make a page per group** sets up a *Home* page plus one page per app group in one click, which is a good starting point to trim down.
- **On the dashboard**, in edit mode: press **+ Add** in the navbar to add a page, **drop a widget or bookmark group on a page** in the navbar to move it there, and use the **page menu next to a group's name** to move a whole app group.

Rules worth knowing:

- Groups you don't put on any page appear on the first page, so new apps never disappear.
- Widgets and bookmark groups can also pick their page in their own settings.
- Each page has its own address, such as `/#media`, so you can bookmark it. An installed app opens on the page chosen under **Installed app opens on**.
- **Alt+1** to **Alt+9** jump to a page; on a phone, swipe left or right.
- Searching always looks across all pages.

![Pages in the admin page](images/admin-pages.webp)

## Bookmarks

Bookmarks are compact lists of plain links, shown below your apps: documentation, your router, sites you open every day. Add a group under **Admin → Bookmarks**, give it a name and add links (name, URL and optionally an icon). Bookmarks are found by the search bar too.

## Editing the layout on the dashboard

When you're signed in as admin, the dashboard shows an extra **Edit layout** button next to the gear. In edit mode:

- **drag** widgets, app tiles and bookmark groups to reorder them, and **whole groups by the ⠿ handle** before their name,
- drop an app into **another group** to move it there,
- drop a widget or bookmark group **on a page in the navbar** to move it to that page, pick a page in the **menu next to a group's name** to move a whole group, and add pages with **+ Add**,
- focus an item with Tab and move it with the **arrow keys** (Home/End jump to the start or end),
- **drag the handle on a group's right edge** to make it any number of columns wide (on phones every group is full width),
- add a group with **+ Add group**, or remove one with **Remove** next to its name,
- **click a group's name** to rename it (also for apps discovered into it later; use another group's name to merge them), and press **Make folder** to show the group as one folder tile: it turns into an open folder (a tinted box with a folder mark) straight away, and becomes a folder tile when you press Done,
- press **Hide** on a tile to take an app off the dashboard right away (for example one that's down for now). It stays in **Admin → Apps**, under **Hidden**, where you can show it again.

In edit mode a tap or click on a tile never opens the app, so you can grab tiles without launching them.

**Done** saves the new order of apps, groups, widgets and bookmarks, group widths and folders; **Cancel** throws them away. Renaming, adding and removing a group and hiding an app are saved right away. Changes to discovered apps are stored as overrides, like edits in the admin page.

![Editing the layout](images/edit-mode.webp)

### Groups and folders

Butler sorts discovered apps into groups by what they do (Media, Network, Monitoring…). You decide the rest:

- **Add a group** with **+ Add group** at the end of the groups in edit mode, or under **Admin → Apps → Groups**. A new group stays, even while it's empty, so you can drag apps into it.
- **Remove a group** with **Remove** next to its name. Its apps move to **Apps**, and so do apps discovered for it later.
- **Move an app** to another group by dragging its tile there in edit mode, or by changing **Group** when you edit it.
- **Rename a group** by clicking its name in edit mode, or under **Admin → Apps → Groups**. The new name sticks for apps discovered into the group later. Rename it to the name of another group to merge the two.
- **One grid for everything**: the page is divided into columns exactly one app tile wide. Tiles, widgets (small = 1 column, medium = 2, large = the whole row), folders and bookmark groups all snap to them, and fill empty space next to each other.
- **Side by side**: a group is as many columns wide as it has apps, so small groups share a row and the page stays short. Turn this off under **Dashboard → General → Put small groups side by side** to give every group its own row.
- **Resize a group** by dragging the handle on its right edge in edit mode; it snaps to whole columns, and a width you set always wins. Double-click the handle to go back to the automatic width. The arrow keys on the focused handle work too.
- **Move a group** by dragging the ⠿ handle before its name in edit mode, or focus the handle and use the arrow keys (Home/End for the start or end). The order is saved on Done, and is the same as **Group order** under Admin → Dashboard → General.
- **Show a group as a folder**, like on an iPhone: one tile with the icons of its apps (up to four large, more as a 3×3 grid), which opens on click. The folder sits in its group's place, so you put it where you want by moving the group. It shows how many of its apps are down, and search still finds the apps inside it.

## Search

Typing filters apps and bookmarks as you go. When nothing matches, `Enter` searches the web with the engine chosen under **Dashboard → Search**: DuckDuckGo, Google, Bing, Brave Search, Startpage, Kagi, or any engine with a URL like `https://searx.example.com/search?q=%s` (SearXNG, Whoogle…). Typing an address such as `router.lan` or `192.168.1.1:8080` opens it. Set the engine to **Off** to search only your apps.

**Suggestions** (off by default) show search suggestions under the search bar. Butler's server fetches them, so the engine sees Butler's address rather than your browser, but it does see what you type.

## Icons

Butler has a built-in icon library for ~2000 well-known self-hosted apps, from [dashboard-icons](https://dashboardicons.com).

Icons are matched automatically from the container, compose-service and image names, including common variants (`pihole` → `pi-hole`, `immich-server` → `immich`, `homeassistant` → `home-assistant`) and the library's own aliases. To pick one yourself, enter an icon name from dashboardicons.com (e.g. `jellyfin` or `jellyfin.png`) or any image URL. If the library has no icon for an app, Butler uses the **icon of the app's own website** (the one your browser shows in its tab, e.g. for `https://www.miruro.to/`). Only if that fails too, a coloured letter tile is shown.

The server downloads the library index once a week and each icon the first time it is shown, and keeps them in `/data/icons`. Your browser only talks to Butler, so no third party learns which apps you run, and icons you've already seen keep working when the internet is down.

## Language

**Dashboard → General → Language** shows the dashboard and its widgets in English, Dutch (Nederlands) or German (Deutsch). **Automatic** uses the first of your browser's languages that Butler has, and English otherwise. Dates, times and numbers follow the chosen language. The admin page, and messages that come from the server (such as a widget's error), stay in English. Want another language? See [Translations](development.md#translations); it's one file.

## Appearance

Everything about the look is under **Look → Theme**. Every change shows on the admin page straight away, so you can try things out; **Save theme** puts it on the dashboard, and **Reset to default** brings back the original look.

![The theme editor](images/admin-appearance.webp)

| Setting | What it does |
|---|---|
| **Quick themes** | Twelve ready-made looks (Aurora, Ocean, Sunset, Forest, Rose, Midnight, Dawn, Graphite, Frost, Neon, Paper, Mono). One click sets the wallpaper, accent colour and mode; tweak anything afterwards. |
| **Mode** | *Automatic* follows your device's light or dark setting; *Light* and *Dark* force one. |
| **Clock font and weight** | Like a phone's lock screen: pick the big clock's font (System, Rounded, Neutral, Geometric, Grotesk, Condensed, Serif, Elegant, Mono) and drag its weight from Thin to Black. The preview shows the real time. |
| **Text font** | The same choice for everything else: tiles, widgets, the admin page. |
| **Time format** | *Automatic* follows your language; *12-hour* shows AM/PM (drawn smaller next to the big clock); *24-hour* shows 13:45. Applies to the clock, the calendar, upcoming episodes and the clock widget (unless that widget has its own format). **Show seconds** adds seconds to the big clock. |
| **Wallpaper** | Eight built-in gradients, **Your colours** (pick a background and four glow colours, or press **Shuffle** for a random palette that goes together), or **Image**. |
| **Your own** | Drop a file on the panel or choose one: a photo (JPEG, PNG, WebP or AVIF), an **animated GIF or WebP**, or a **video loop** (MP4 or WebM). Photos and GIFs can be 25 MB (big photos are made smaller in your browser first; GIF and WebP are never re-encoded, so they keep moving), videos 100 MB. A video plays muted and looping behind the dashboard, pauses while the tab is hidden, and stays on its first frame if your device is set to reduce motion. You see the file's name and size, a progress bar you can cancel, then **Done** with a preview, or what went wrong (with **Try again** when it was the connection). iPhone videos are QuickTime (.mov): export them as MP4 first. Uploads are stored in `/data/wallpapers` and served by Butler. You can also enter the address of an image instead. |
| **Wallpaper blur / brightness** | Soften or darken a busy photo so tiles stay readable. |
| **Animation** | What moves over the wallpaper, in its own colours: **Still**, **Drifting glow** (the coloured light drifts slowly), **Aurora** (curtains of light), **Starfield** (twinkling stars and the odd shooting star), **Waves** or **Floating lights**. Animations run at most 30 frames a second, pause while the tab is hidden, and stay still if your device is set to reduce motion. The quick themes **Night sky**, **Northern lights**, **Lagoon** and **Lanterns** each come with one. |
| **Accent colour** | Eight suggestions or any colour you like: buttons, the active page, focus rings, today in the calendar. |
| **Glass** | **Style**: *Frosted* (light tint, the default) or *Smoked* (dark tinted panels with more contrast, used while the page is dark; in light mode the glass stays light). **Tint** makes cards clearer or more opaque, **Blur** sets how much the background blurs behind them, **Corner roundness** goes from crisp to pill-shaped. |

For example, an uploaded photo of a mountain meadow in dark mode, with smoked glass, a blue accent, the background at 90% brightness and the glass tint at 90%:

![An uploaded photo as the wallpaper](images/wallpaper-photo.webp)

The same dashboard with frosted glass (left) and smoked glass (right):

![Frosted and smoked glass](images/glass-styles.webp)

The theme is applied before the page draws, so the dashboard never flashes the default look first. All fonts except System are bundled with Butler (open-source, SIL Open Font License) and served by your server: nothing is loaded from Google Fonts or any other site, and a page only downloads the fonts it uses.

![Choosing the clock font, weight and time format](images/admin-fonts.webp)

Under **Dashboard → General** you'll find the dashboard title, **Open apps in a new tab**, **Show server info**, **Show widgets**, **Units** for the weather widget, where **widgets** go (above the apps, or in a column left or right of them on wide screens), the **page width** (Narrow, Standard, Wide or the full screen width), and the **group order** (one group per line; others follow alphabetically).

**Show server info** fills the status pill at the top right with ring gauges for the CPU, memory and storage use of the machine Butler runs on (storage is the disk holding `/data`; memory counts the ZFS cache as free). Apps that are down and how many apps are up appear in the same pill whenever status checks or containers say so, even with server info off. The pill also picks up the widgets on your dashboard: a Plex, Jellyfin, Emby or Tautulli widget adds what's playing, a download client widget adds the download speed, a weather widget the temperature and a calendar widget the next event. Hover or tap any of them for the details.

### Custom CSS

For anything the theme editor doesn't cover, **Look → Custom CSS** is loaded after Butler's own styles on the dashboard and the admin page (up to 20,000 characters). The design uses CSS variables you can override, for example:

```css
:root { --radius-l: 14px; }                  /* tiles only */
.tile .sub { display: none; }               /* hide the second line on tiles */
.clock { font-weight: 400; }
```

Useful variables: `--accent`, `--text`, `--text-2`, `--glass`, `--blur`, `--radius-xl`/`-l`/`-m`, `--ok`, `--warn`, `--bad`.

## Installing as an app

Butler is a Progressive Web App. In Chrome or Edge use **Install app** in the address bar; in Safari on iPhone or iPad use **Share → Add to Home Screen**. It then opens in its own window without browser controls, on the page chosen under **Dashboard → Pages → Installed app opens on**.

## Backup and restore

Under **Security → Backup**, **Download backup** saves all settings, apps, overrides, widgets, bookmarks and notes as one JSON file. The admin password is never included.

- API keys, tokens and passwords are left out unless you turn on **Include API keys and passwords**. Keep such a file somewhere safe.
- **Restore…** replaces everything with the backup's contents. Secrets that the backup doesn't contain are kept from the current server where they still apply, so restoring a backup without secrets on the same server loses nothing.
- Widgets whose type no longer exists are skipped, and the restore reports what it skipped.
- An uploaded wallpaper (photo, GIF or video) is a file on the server, not part of the backup: copy `/data/wallpapers` along if you move servers, or upload it again.

The file is also a convenient way to move Butler to another server.

## Assistant

Butler is also your assistant: a chat on the dashboard that answers questions about your homelab: "is anything down?", "what's downloading?", "how full is the NAS?", "when is the next episode of Severance?". Open it with the bow-tie button at the top right, or press `Ctrl+K` / `⌘K`, type a question and pick **Ask "…"**.

**How it addresses you.** Pick a form of address on the setup screen or under **Dashboard → General**: *sir*, *madam*, *my lord*, *my lady*, *master*, your own words, or no title. Butler uses it in the greeting under the clock ("Good evening, sir"), when the chat opens, and now and then in its answers, in the dashboard's language.

It mostly **looks**. It reads what Butler already knows: your apps and whether they answer (with [status checks](#status-checks) on), the latest data of every widget, the server's own numbers and your bookmarks. It never sees keys or passwords: widget data is the same cleaned-up output the dashboard shows. Each answer shows what it looked at ("Checked the apps", "Read a widget"). When it reads a widget or checks the apps, the answer also shows that **widget's live card** or the apps that are down, and they keep updating while the chat is open. Under each answer: copy, ask again (for the last one) and how long it took, and a few questions to ask next. On a wide screen the chat opens as a large panel in the middle of the dashboard; on a phone it takes the whole screen.

<p align="center">
  <img src="images/assistant-chat.webp" alt="Butler answering what is playing, with Emby's live card and follow-up questions" width="68%">
  <img src="images/assistant-mobile.webp" alt="Butler on a phone, with a card of the apps that are down" width="24%">
</p>

**Changes need your approval.** When you're signed in as the admin, it can also do a few things for you:

| Ask | What happens |
| --- | --- |
| "Pause the ad blocker for 10 minutes" | Pauses **Pi-hole** or **AdGuard Home**, for that long or until you say "resume". |
| "Pause my downloads" / "Resume the torrents" | Pauses or resumes everything in **qBittorrent**, **Transmission**, **Deluge**, **SABnzbd** or **NZBGet** (the Usenet ones can also pause for a set time). |
| "Add a weather card for Amsterdam" | Adds a widget card, with its settings, to the page you name. |
| "Tell me when the Sonarr queue is over 10" | Sets up a [rule](#rules): a message through your alert channel when it happens. |

Nothing changes until you approve it. The chat shows a card with exactly what will happen, written by Butler (not by the model), with a button that says what it does (**Pause**, **Resume**, **Add**, **Set up**, **Remove**) and **Not now**; the change runs only after you press it, and the card then says whether it worked. Not now, pressing Stop, closing the chat or not answering within three minutes leaves everything as it was. Visitors who aren't signed in never get these tools, so the assistant can only look for them.

It can't restart or delete anything, and it never enters keys or passwords: for a widget that needs an API key it tells you to add it under **Admin → Widgets**. Actions use the widget's own address and login, so a service needs a widget on the dashboard before the assistant can pause it.

**In the chat:**

- Type **`/`** for commands: `/status`, `/downloads`, `/playing`, `/new` (a new chat) and `/help`. Signed in, `/pause pi-hole 10`, `/resume downloads` and `/rule the queue is over 10` ask for those changes (you still approve them), and `/rules` lists your rules.
- Type **`@`** and a few letters to name an app or a widget exactly, as the dashboard calls it: "is @Sonarr stuck?".
- With **other models** set (below), a menu at the top switches between them; each device remembers its choice.
- The **microphone** button dictates a question, and it is asked when you stop talking. It uses the browser's speech recognition, which works over https (or on `localhost`); note that Chrome and Edge send the audio to their maker's servers to turn it into text, while Safari can do it on the device. The **speaker** button reads answers aloud with the device's own voices.

Set it up under **Admin → Dashboard → Assistant**. (Running from a checkout rather than Docker? Run `npm ci` once to install the Anthropic SDK that the Claude connection uses.)

| Setting | |
|---|---|
| Model server | **OpenAI-compatible**: Ollama, llama.cpp, LM Studio, vLLM, LocalAI, OpenRouter or OpenAI. **Anthropic**: Claude. |
| Model | For Ollama, a model that supports tool calling, such as `qwen3:8b` or `llama3.1:8b`. For Anthropic, empty means Claude Opus 5.5 (`claude-opus-5-5`); `claude-sonnet-5-5` and `claude-haiku-5-5` are faster and cheaper. |
| Other models | Optional, separated by commas: more models on the same server to switch to in the chat, such as a small fast one and a big one. The model above is the default. |
| Address | The OpenAI-compatible API, ending in `/v1`: `http://ollama:11434/v1`, `http://192.168.1.5:1234/v1` (LM Studio), `https://openrouter.ai/api/v1`, `https://api.openai.com/v1`. Empty for Anthropic. |
| API key | Only when the server asks for one. It stays on the server, and is only ever sent to the server it was entered for: changing the model server or address removes it. |
| Who may use it | **Only when signed in** (the default), or **everyone who can see the dashboard**. Without sign-in each address gets 20 questions per 10 minutes. |
| Notes | Things it should know about your setup, sent with every question. |

**Test** sends a one-word question to the model with what the form holds, saved or not.

Privacy: with a local model (Ollama, LM Studio) nothing leaves your network. With a hosted one, your question and what the assistant looks up (app names and addresses, widget data) go to that provider.

The conversation is kept for the browser tab only: a reload keeps it, closing the tab forgets it, and **New chat** starts over. In demo mode (`npm run demo`) a scripted stand-in answers, so you can try the chat without a model.

## Wall display

Open `/wall` on a wall tablet or a spare monitor for a page made to be read from across the room: a big clock and the date, the dashboard's ring gauges (apps that are down first, in red, then what's playing and downloading, apps up, CPU, memory, storage, the weather and what's next on the calendar), and the widgets of the pages you pick, sized to fill the screen.

![The wall display: a big clock, the ring gauges and the Home page's widgets on a photo wallpaper](images/wall.webp)

Set it up under **Dashboard → Wall display**:

- **Pages to show**: the widgets on each ticked page show on the wall, and the pages take turns. None ticked shows the first page. `/wall?page=<page id>` keeps one page on a screen, so two screens can show two different pages.
- **Show**: when each page is on the wall. **Always**, or only **at certain hours** (a morning page with the weather and the calendar), **while something plays** (Plex, Jellyfin, Emby or Tautulli; paused doesn't count), **while something downloads**, **while an app is down**, or **while a widget value…** crosses a line: pick the widget, the value (`badge`, or a path in its data such as `data.queued`, the same paths [rules](#rules) use), a comparison and what to compare with. A page that doesn't hold drops out of the turns until it does. **Jump to it** turns to the page as soon as it starts to hold (a Now Playing page when a film starts), unless someone is touching the screen. When none of the ticked pages hold, the wall shows the first one that always shows, or else the first page.
- **Each page stays**: how long, in seconds. A page with more widgets than fit is shrunk a little, and whatever still doesn't fit becomes extra screens that take turns too.
- **Controls**: buttons on the cards of services that can be paused: ad blocking in Pi-hole and AdGuard Home, downloads in qBittorrent, Transmission, Deluge, SABnzbd and NZBGet. **Off** (the default), **when signed in**, or **for everyone who sees the wall**, for a tablet in the hall that only people you trust can reach. A tap asks first, on the wall itself: for how long (5 or 30 minutes, an hour, or until resumed), or just "are you sure". The server log notes each one.
- **Night**: from and until when it dims, and how dark (0 never dims).

Like the dashboard, the wall hears about changes at once (an app going down, a widget's new numbers) rather than on its next refresh. On the wall nothing navigates away: links in widgets don't open, and tapping a gauge shows its details. A touch holds the current page for two minutes and brightens a dimmed screen for one; swipe sideways (or use the arrow keys) to turn the page, or tap the dots at the bottom. The pointer hides after a few seconds, and the × in the corner (shown when you move the mouse, or `Esc`) goes back to the dashboard. The wall asks the browser to keep the screen on; browsers only allow that over https or on localhost, so over plain http set the tablet's own screen timeout instead.

With **Require sign-in** on, sign in once on the tablet; it comes back to the wall afterwards. For a kiosk: Fully Kiosk Browser on Android, **Add to Home Screen** plus Guided Access on an iPad, or `chromium --kiosk https://butler.example.com/wall` on a Linux box.

## Importing from another dashboard

Under **Security → Import from another dashboard**, pick **Homepage**, **Dashy**, **Heimdall** or **Homarr** and choose its config file: Homepage's `services.yaml` (and optionally `bookmarks.yaml`), Dashy's `conf.yml`, Heimdall's JSON export or a Homarr board's JSON. Butler shows what it found before anything changes:

- Every link with an http(s) address becomes an app, in a group of the same name. Icons that name a [dashboard-icons](https://dashboardicons.com) icon (`plex.png`, `hl-plex`) or an image address come along; icon-font names don't, and those apps get their icon the usual way.
- Homepage's bookmarks become bookmark groups.
- Widgets don't come across, and neither do their keys: the summary lists the services that had one, so you can add the matching Butler widget. A password or key inside an address is taken out of it.
- Addresses already on your dashboard are skipped, so importing twice adds nothing twice.

## Using the dashboard

- Press `/`, or just start typing, to search. `Enter` opens the first match, `Esc` clears the search. `Ctrl+K` / `⌘K` opens the command palette: jump to any app, bookmark or page, or do something (edit the layout, open the wall display, change the look, sign out) without the mouse. Signed in, it also **searches inside your services**: type two letters or more and it asks the Jellyfin, Emby, Plex, Sonarr, Radarr, Lidarr, Paperless-ngx and Audiobookshelf widgets on your dashboard too, and shows what they found under the apps (a movie, a series, a document, a book) with its poster or cover, each opening in that service. Visitors who aren't signed in only search the dashboard itself, since a service can show more than its widget does.
- Grey tiles are stopped, a red dot means an app needs attention or isn't responding, and an **Update** badge means TrueNAS has a newer version.
- Widgets can show a number badge on any app tile, for example Sonarr's queue size on the Sonarr tile.
