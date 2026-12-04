# Installation

Butler ships as a small Docker image, `ghcr.io/viperean/butler`, for amd64 and arm64 (Raspberry Pi, ARM NAS). It needs a volume for its settings and, for discovery, a way to list your containers: by default through a small socket proxy that allows nothing else.

- [Docker Compose (any Docker host)](#docker-compose-any-docker-host)
- [TrueNAS SCALE](#truenas-scale-2410-or-newer)
- [Without Docker](#without-docker)
- [First start and the setup code](#first-start-and-the-setup-code)
- [Environment variables](#environment-variables)
- [Behind a reverse proxy](#behind-a-reverse-proxy)
- [Docker access](#docker-access)
- [Updating](#updating)
- [Forgot the password?](#forgot-the-password)

## Docker Compose (any Docker host)

Works on TrueNAS, Unraid, Synology, a Raspberry Pi or any other machine running Docker.

```sh
mkdir butler && cd butler
curl -fsSLO https://raw.githubusercontent.com/viperean/HomeFrost/main/compose.yaml
docker compose up -d
docker logs butler        # shows your one-time setup code
```

The included [`compose.yaml`](../compose.yaml) starts two containers:

- **butler** itself, which keeps its settings in `./data`.
- **socket-proxy** ([docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy)), the only container that sees the Docker socket. Butler reaches it over a private network (`DOCKER_HOST=tcp://socket-proxy:2375`), and it answers only "list containers". So even if someone broke into Butler, they couldn't start, stop or create containers. See [Docker access](#docker-access).

Open `http://<server>:7575/admin`, enter the setup code from the log and choose an admin password.

## TrueNAS SCALE (24.10 or newer)

The examples use a pool called `tank`: replace it with your own pool name everywhere (for example `main`).

### 1. Create a dataset

**Datasets → select your pool → Add Dataset**. Name it `butler` and set **Dataset Preset** to **Generic**. The Apps and SMB presets use ACLs that can stop the container from writing its settings.

You now have `/mnt/tank/butler`. Make a `data` folder in it for your settings: **System → Shell**, then `sudo mkdir -p /mnt/tank/butler/data`.

### 2. Install the app

**Apps → Discover Apps → ⋮ → Install via YAML**, name it `butler`, and paste:

```yaml
services:
  socket-proxy:
    image: tecnativa/docker-socket-proxy:3.4
    restart: unless-stopped
    environment:
      CONTAINERS: 1
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
    networks:
      - docker-api
    security_opt:
      - no-new-privileges:true

  butler:
    image: ghcr.io/viperean/butler:latest
    restart: unless-stopped
    depends_on:
      - socket-proxy
    ports:
      - "7575:7575"
    environment:
      DOCKER_HOST: tcp://socket-proxy:2375
      ADMIN_PASSWORD: "pick-a-password-of-10+-characters"
    volumes:
      - /mnt/tank/butler/data:/data
    networks:
      - default
      - docker-api
    security_opt:
      - no-new-privileges:true

networks:
  docker-api:
    internal: true
```

- `ADMIN_PASSWORD` sets your admin password on the first start (10 characters or more). Leave the line out to use the one-time setup code from the app's logs instead. Once you've signed in, you can remove it.
- Port 7575 already taken? Change the first number, e.g. `"7576:7575"`.

### 3. Open it

Go to `http://<truenas-ip>:7575/admin` and sign in. Your TrueNAS apps show up on `http://<truenas-ip>:7575` within 15 seconds.

Optional, for nicer names and icons: in TrueNAS create an API key (top-right user menu → **API Keys**) and paste it under **Admin → Connections → TrueNAS**, with your TrueNAS IP as the address. Docker discovery alone already finds your apps; the key adds TrueNAS's official names, icons, versions and **Update** badges.

### If it doesn't start

| You see | Cause | Fix |
|---|---|---|
| `path ... not found`, `bind source path does not exist` | A path in the YAML doesn't match your pool | Fix the pool name in the `volumes` line |
| `port is already allocated` | Something else uses port 7575 | Change the first number of the port |
| Status keeps saying `Restarting` | The app crashes on start | `sudo docker logs --tail 20 ix-butler-butler-1` shows why; please [open an issue](https://github.com/viperean/HomeFrost/issues/new?template=bug_report.yml) with it |

Errors from installing are in `sudo tail -n 3 /var/log/app_lifecycle.log`.

### Updating

In **System → Shell**:

```sh
sudo docker pull ghcr.io/viperean/butler:latest
```

Then **Apps → butler → Restart**. Your settings stay in `data`.

## Without Docker

Butler is a single Node.js process with one npm dependency (the Anthropic SDK, which only the assistant's Claude connection uses). You need Node.js **22.4 or newer**.

```sh
npm ci           # once, and after each update; only needed for the assistant with Anthropic
npm run demo     # http://localhost:7575 with sample apps and widgets
npm start        # the real thing; set DATA_DIR to somewhere writable
```

Without access to a Docker socket there is nothing to discover, but you can still add links and widgets from the admin page.

### Building the image yourself

To run your own changes in Docker, clone the repository and replace `image:` in `compose.yaml` with `build: .`:

```sh
git clone https://github.com/viperean/HomeFrost.git butler && cd butler
docker compose up -d --build
```

## First start and the setup code

On first start Butler has no admin password. So that nobody else on your network can claim the admin account, it prints a **one-time setup code** to its log, and the admin page asks for that code before you choose a password. There you also pick **how Butler addresses you**: sir, madam, my lord, my lady, master, your own words ("Master James") or no title. Change it later under **Admin → Dashboard → General**.

If you prefer, set `ADMIN_PASSWORD` (10 or more characters) for the first start instead. The password is hashed and stored; you can remove the variable afterwards.

## Environment variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `7575` | Listen port |
| `DATA_DIR` | `/data` | Where settings, sessions and the icon cache are stored |
| `DOCKER_HOST` | `/var/run/docker.sock` | Docker endpoint for discovery, e.g. `tcp://socket-proxy:2375`. An endpoint set in **Admin → Connections → Docker** takes precedence |
| `ADMIN_PASSWORD` | – | Sets the admin password on first start |
| `RESET_ADMIN` | – | `1` clears the admin password on start (see below) |
| `TRUST_PROXY` | – | `1` trusts `X-Forwarded-For`/`X-Forwarded-Proto` from your reverse proxy |
| `DEMO` | – | `1` shows sample apps and widgets, for trying it out |
| `BUTLER_NO_ICON_FETCH` | – | `1` never downloads icons (offline installs and tests). The old name `HOMEFROST_NO_ICON_FETCH` works too |

## Behind a reverse proxy

To reach Butler from the internet:

1. Put it behind a reverse proxy with HTTPS (Traefik, Caddy, Nginx Proxy Manager…).
2. Set `TRUST_PROXY=1`.
3. Turn on **Admin → Security → Require sign-in to view the dashboard**.
4. Optionally, sign in with your identity provider instead of a password: see [Sign-in](sign-in.md).

With `TRUST_PROXY=1`, Butler uses the last `X-Forwarded-For` entry (the address your proxy saw) for login rate limiting. Only set it when Butler can be reached **through the proxy alone**; otherwise a client could pick its own address. Session cookies get the `Secure` flag when the request arrived over HTTPS.

**Live updates** use one long-lived connection per open dashboard (`GET /api/live`, Server-Sent Events). Traefik, Caddy and Nginx Proxy Manager pass it through as they are. With plain nginx, Butler's `X-Accel-Buffering: no` header already turns buffering off for it; if you set a short `proxy_read_timeout`, keep it above 30 seconds (Butler sends a keep-alive every 25). If the connection can't stay open, the dashboard simply checks for changes every 15 seconds.

## Docker access

Butler only needs to **list** containers. Giving it the Docker socket itself would hand it full control of Docker, and with that of the whole host, even when the socket is mounted `:ro` (that only protects the file, not the API behind it). That's why the included compose file puts [docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy) in between, with only `CONTAINERS=1`: it allows reading the container list and refuses everything else, including every change.

The proxy sits on an `internal` network with no published ports, so only Butler can reach it and it has no internet access.

**Simpler, less safe:** if you'd rather run one container, leave out `socket-proxy`, `DOCKER_HOST` and the networks, and mount the socket into Butler directly:

```yaml
    volumes:
      - ./data:/data
      - /var/run/docker.sock:/var/run/docker.sock:ro
```

Butler then joins the socket's group on start and keeps running as an unprivileged user, but anyone who took over Butler could control Docker. Only do this if Butler isn't reachable from the internet.

## Updating

```sh
cd butler
docker compose pull
docker compose up -d
```

`:latest` is the newest release. To stay on one version, use a tag such as `ghcr.io/viperean/butler:1.2` (updates within 1.2) or `:1.2.0` (exactly that). `:edge` follows the main branch and has what's not released yet.

Your settings live in the `data` volume and are kept. Before a big upgrade, download a backup under **Admin → Security → Backup**.

## Coming from HomeFrost

Butler was called HomeFrost before. Nothing needs to change for an install to keep working:

- **Settings carry over.** On its first start Butler moves `data/homefrost.json` to `data/butler.json`. Backups made with HomeFrost restore as they are.
- **The image** is now `ghcr.io/viperean/butler`. Releases are also published under the old name, `ghcr.io/viperean/homefrost`, for now, so switch the `image:` line in your compose file when it suits you.
- **The old names still work**: `homefrost.*` container labels, `homefrost.io/` Kubernetes annotations and the `HOMEFROST_NO_ICON_FETCH` and `HOMEFROST_WIDGET_TYPES_DIR` variables.

## Forgot the password?

Start the container once with `RESET_ADMIN=1`. A new setup code appears in the log; remove the variable afterwards and set a new password in the admin page.
