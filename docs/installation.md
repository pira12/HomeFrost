# Installation

HomeFrost ships as a small Docker image you build yourself. It needs a volume for its settings and, for discovery, a way to list your containers: by default through a small socket proxy that allows nothing else.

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
git clone https://github.com/pira12/HomeFrost.git homefrost && cd homefrost
docker compose up -d --build
docker logs homefrost        # shows your one-time setup code
```

The included [`compose.yaml`](../compose.yaml) starts two containers:

- **homefrost** itself, which keeps its settings in `./data`.
- **socket-proxy** ([docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy)), the only container that sees the Docker socket. HomeFrost reaches it over a private network (`DOCKER_HOST=tcp://socket-proxy:2375`), and it answers only "list containers". So even if someone broke into HomeFrost, they couldn't start, stop or create containers. See [Docker access](#docker-access).

Open `http://<server>:7575/admin`, enter the setup code from the log and choose an admin password.

## TrueNAS SCALE (24.10 or newer)

TrueNAS's **Install via YAML** can't build an image, so you build it once in the shell and then point the app at it. Replace `tank/apps` below with your own pool and dataset (for example `/mnt/main/appData`).

1. Open **System → Shell** and build the image:

   ```sh
   sudo mkdir -p /mnt/tank/apps/homefrost/data
   cd /mnt/tank/apps/homefrost
   sudo git clone https://github.com/pira12/HomeFrost.git src
   cd src && sudo docker build -t homefrost:latest .
   ```

   This puts the code in `/mnt/tank/apps/homefrost/src`. If you downloaded or copied it yourself, it usually lands one folder deeper (for example `.../homefrost/HomeFrost` or `.../HomeFrost-main`). That works too: run `docker build` in whichever folder contains the `Dockerfile` (check with `ls Dockerfile`). Keep the `data` folder outside it, so updating the code never touches your settings.

   No `git` on your system? Replace the `git clone` line with `curl -L https://github.com/pira12/HomeFrost/archive/refs/heads/main.tar.gz | sudo tar xz && sudo mv HomeFrost-main src`.

2. In TrueNAS: **Apps → Discover Apps → ⋮ → Install via YAML**, name it `homefrost`, and paste:

   ```yaml
   services:
     socket-proxy:
       image: tecnativa/docker-socket-proxy:v0.5.0
       restart: unless-stopped
       environment:
         CONTAINERS: 1
       volumes:
         - /var/run/docker.sock:/var/run/docker.sock:ro
       networks:
         - docker-api
       security_opt:
         - no-new-privileges:true

     homefrost:
       image: homefrost:latest
       pull_policy: never
       restart: unless-stopped
       depends_on:
         - socket-proxy
       ports:
         - "7575:7575"
       environment:
         DOCKER_HOST: tcp://socket-proxy:2375
       volumes:
         - /mnt/tank/apps/homefrost/data:/data
       networks:
         - default
         - docker-api
       security_opt:
         - no-new-privileges:true

   networks:
     docker-api:
       internal: true
   ```

   `pull_policy: never` makes TrueNAS use the image you just built instead of looking for it online. The socket proxy is downloaded as usual.

   If the install fails with `pull access denied for homefrost`, the image from step 1 is missing (check with `sudo docker images | grep homefrost`). If it says `path ... not found` or `bind source path does not exist`, a path in the YAML doesn't match your pool.

3. Open the app's logs in TrueNAS to find the setup code, then go to `http://<truenas-ip>:7575/admin`.
4. Optional, for nicer names and icons: in TrueNAS create an API key (top-right user menu → **API Keys**). Paste it in HomeFrost under **Admin → Discovery → TrueNAS**, with your TrueNAS IP as the address.

Docker discovery alone already finds your TrueNAS apps. The API key only adds TrueNAS's own metadata: official names, icons, versions and **Update** badges.

**Updating:** run `cd /mnt/tank/apps/homefrost/src && sudo git pull && sudo docker build -t homefrost:latest .`, then **Apps → homefrost → Restart**. Your settings stay in the `data` folder.

## Without Docker

HomeFrost is a single Node.js process with no npm dependencies. You need Node.js **22.4 or newer**.

```sh
npm run demo     # http://localhost:7575 with sample apps and widgets
npm start        # the real thing; set DATA_DIR to somewhere writable
```

Without access to a Docker socket there is nothing to discover, but you can still add links and widgets from the admin page.

## First start and the setup code

On first start HomeFrost has no admin password. So that nobody else on your network can claim the admin account, it prints a **one-time setup code** to its log, and the admin page asks for that code before you choose a password.

If you prefer, set `ADMIN_PASSWORD` (10 or more characters) for the first start instead. The password is hashed and stored; you can remove the variable afterwards.

## Environment variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `7575` | Listen port |
| `DATA_DIR` | `/data` | Where settings, sessions and the icon cache are stored |
| `DOCKER_HOST` | `/var/run/docker.sock` | Docker endpoint for discovery, e.g. `tcp://socket-proxy:2375`. An endpoint set in **Admin → Discovery → Docker** takes precedence |
| `ADMIN_PASSWORD` | – | Sets the admin password on first start |
| `RESET_ADMIN` | – | `1` clears the admin password on start (see below) |
| `TRUST_PROXY` | – | `1` trusts `X-Forwarded-For`/`X-Forwarded-Proto` from your reverse proxy |
| `DEMO` | – | `1` shows sample apps and widgets, for trying it out |
| `HOMEFROST_NO_ICON_FETCH` | – | `1` never downloads icons (offline installs and tests) |

## Behind a reverse proxy

To reach HomeFrost from the internet:

1. Put it behind a reverse proxy with HTTPS (Traefik, Caddy, Nginx Proxy Manager…).
2. Set `TRUST_PROXY=1`.
3. Turn on **Admin → Security → Require sign-in to view the dashboard**.
4. Optionally, sign in with your identity provider instead of a password: see [Sign-in](sign-in.md).

With `TRUST_PROXY=1`, HomeFrost uses the last `X-Forwarded-For` entry (the address your proxy saw) for login rate limiting. Only set it when HomeFrost can be reached **through the proxy alone**; otherwise a client could pick its own address. Session cookies get the `Secure` flag when the request arrived over HTTPS.

## Docker access

HomeFrost only needs to **list** containers. Giving it the Docker socket itself would hand it full control of Docker, and with that of the whole host, even when the socket is mounted `:ro` (that only protects the file, not the API behind it). That's why the included compose file puts [docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy) in between, with only `CONTAINERS=1`: it allows reading the container list and refuses everything else, including every change.

The proxy sits on an `internal` network with no published ports, so only HomeFrost can reach it and it has no internet access.

**Simpler, less safe:** if you'd rather run one container, leave out `socket-proxy`, `DOCKER_HOST` and the networks, and mount the socket into HomeFrost directly:

```yaml
    volumes:
      - ./data:/data
      - /var/run/docker.sock:/var/run/docker.sock:ro
```

HomeFrost then joins the socket's group on start and keeps running as an unprivileged user, but anyone who took over HomeFrost could control Docker. Only do this if HomeFrost isn't reachable from the internet.

## Updating

```sh
cd homefrost
git pull
docker compose up -d --build
```

Your settings live in the `data` volume and are kept. Before a big upgrade, download a backup under **Admin → Security → Backup**.

## Forgot the password?

Start the container once with `RESET_ADMIN=1`. A new setup code appears in the log; remove the variable afterwards and set a new password in the admin page.
