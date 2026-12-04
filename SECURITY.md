# Security

HomeFrost sits next to the keys of your homelab: a Docker socket and the API keys of your services. Security is treated as a feature, not an afterthought.

## Reporting a vulnerability

**Please do not open a public issue for security problems.**

Report it privately through GitHub: go to the repository's **Security** tab → **Report a vulnerability**. Include the version or commit you tested, the steps to reproduce, and what an attacker could achieve.

You can expect an acknowledgement within a week. Once a fix is released you'll be credited in the changelog, unless you prefer not to be.

## Supported versions

Only the latest version on the `main` branch receives security fixes.

## How HomeFrost protects you

### Admin account

- **First run** requires a one-time setup code that's only printed in the container log, so nobody else on your network can claim the admin account. Alternatively, set `ADMIN_PASSWORD` (10+ characters) for the first start.
- Passwords are hashed with **scrypt**. Sessions use random tokens in `HttpOnly`, `SameSite=Strict` cookies, which are also `Secure` when served over HTTPS.
- Login attempts are **rate-limited per IP** (per /64 for IPv6): after 5 attempts, an increasing lockout of up to 15 minutes. Attempts are counted before the password is checked, so parallel requests can't slip past the limit.
- **Sign out everywhere** (Admin → Security) ends all sessions.
- **Single sign-on** uses the OpenID Connect authorization code flow with PKCE, `state` and `nonce`. Each sign-in is tied to the browser that started it by a short-lived cookie, so a sign-in link can't be finished elsewhere, and starting sign-ins is rate-limited. The ID token's signature is checked against the provider's published keys, along with its issuer, audience and expiry. Only listed users or groups get in, if you list any. Failed sign-ins count towards the login rate limit. See [Sign-in](docs/sign-in.md).
- **Reverse-proxy header sign-in** only works with `TRUST_PROXY=1` and only for users you list. Run it only when HomeFrost is reachable through the proxy alone.

### Web security

- All changes must be same-origin JSON requests, which blocks cross-site request forgery.
- A strict Content-Security-Policy, `X-Frame-Options: DENY` and `nosniff` are always sent.
- Only `http(s)` links are accepted, so `javascript:` URLs can't be stored. This also applies to links and icons that come from container labels or TrueNAS.
- All text is rendered as text, never as HTML. This includes feed titles, calendar events and notes.
- **Wallpaper uploads** are admin-only and accepted only when their first bytes show a JPEG, PNG, WebP, GIF or AVIF image or an MP4 or WebM video (an SVG or HTML file renamed to .png, or a QuickTime file, is refused). Images can be 25 MB and videos 100 MB; the limit is checked while the file streams to disk, and a refused or interrupted upload leaves nothing behind. The file is sent as the request body with a header of HomeFrost's own (`X-HomeFrost-Upload`), which a page on another site can't add without a CORS preflight that HomeFrost never answers; every other change still has to be same-origin JSON. Uploads are stored under a hash of their contents and served with a sandboxing Content-Security-Policy and `nosniff`. Pages may play media only from HomeFrost itself (`media-src 'self' blob:`).
- **Custom CSS** can only be set by the admin, is served from HomeFrost's own origin, and may not contain `<style>` tags or `@import`.
- By default the dashboard is readable without signing in, while the admin page always needs your password. To lock the dashboard too, turn on **Security → Require sign-in to view the dashboard**.

### Credentials

- The TrueNAS API key and all widget keys, tokens, passwords and header values are stored in `/data` (file mode 600), are **write-only** in the admin page, and are **never sent to the browser**.
- The TrueNAS key is always sent over `wss://`, because TrueNAS revokes keys used over plain HTTP. Its certificate is verified by default.
- Widget requests are made by the server. The browser never contacts your services and never sees their URLs' credentials. Images are proxied through short-lived random tokens.
- Widgets never follow a redirect to another origin with credentials attached, and session and auth headers are stripped from redirects.
- **Verify certificate** is on by default for each widget and only affects that widget when turned off.
- The Custom API widget sends its request headers only to extra requests on the same origin as its main URL.
- Discovery from Traefik, Nginx Proxy Manager and Kubernetes keeps their passwords and tokens on the server, write-only like every other secret.
- **Backups** never contain the admin password, and contain API keys and passwords only when you ask for them.

### Requests HomeFrost makes for you

- **Status checks** send a plain GET without credentials to each app's address and don't verify certificates, since they only ask whether something answers.
- **Search suggestions** are off by default. When on, HomeFrost's server sends what you type to the chosen search engine, so the engine sees HomeFrost's address, not yours, but it does see the text.
- **Feeds and calendars** are fetched by the server with the same size limits and timeouts as every other widget, and read by parsers built to stay fast on broken or hostile input, so a bad feed can't stall HomeFrost.
- Status checks go to any address an app tile has, including addresses from Docker labels. Only "up", the response time and a short error reach the dashboard.
- **Alerts** are off by default. When on, the server POSTs app names, groups, addresses and the reason they're down to the one URL the admin set (ntfy, Gotify, Discord or a webhook), with certificate checks on and without following redirects to another site. The token is write-only and left out of backups unless you include secrets. While alerts are on, status checks keep running without visitors.

### Visible without signing in

With **Require sign-in** on, everything is locked except what the sign-in page itself needs: `/custom.css` (your theme and custom CSS), the web app manifest (the dashboard title), fonts, icons and static files. Don't put anything secret in custom CSS.

### Container

- **HomeFrost doesn't get the Docker socket.** The included compose file runs [docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy) with only `CONTAINERS=1`, on a private network with no internet access, so HomeFrost can list containers and nothing else. Someone who took over HomeFrost still couldn't start, stop or create containers.
- The container runs as the unprivileged `node` user. If you mount the socket directly instead, it starts as root only to join the socket's group.
- The included compose file sets `no-new-privileges`.
- Icons are downloaded by the server and cached, so no third party learns which apps you run.
- **Website icons** (for apps the icon library doesn't know) are fetched by the server only from the address of an app on your dashboard, never from an address a visitor supplies. Only real images are kept (checked by their first bytes), and they are served with a sandboxing Content-Security-Policy. Certificates aren't verified for this, as for status checks: it only downloads a picture.

## Keeping up to date

HomeFrost has **one npm dependency**: the official Anthropic SDK (`@anthropic-ai/sdk`), which the assistant uses to talk to Claude. It is pinned to an exact version in `package-lock.json`, installed with `npm ci --ignore-scripts` (no install scripts run), loaded only when the assistant is set to Anthropic, and never sees anything but the assistant's own requests. `npm run check` (also run by CI) fails if any other package is added, or if any other file imports it. It and everything else is kept current by Dependabot:

- **The Anthropic SDK**: Dependabot opens a pull request for each new release, and CI runs the tests on it before it is merged.
- **The Docker base image** (Node.js on Alpine Linux) is pinned to an exact version. Dependabot opens a pull request every week a newer patch or minor release is out, and CI tests and builds it before it is merged. Major Node.js versions are upgraded deliberately, to an LTS release.
- **The socket proxy image** in `compose.yaml` is pinned to a version and updated the same way.
- **The GitHub Actions** used by CI are updated the same way.
- Bundled fonts are plain font files with no code; app icons are downloaded as images and served with a sandboxing Content-Security-Policy.

## Hardening tips

- **Docker socket:** keep the socket proxy from the included compose file. A socket mounted into HomeFrost directly gives full control of Docker, even when mounted `:ro`; see [Installation](docs/installation.md#docker-access).
- **Internet exposure:** put HomeFrost behind a reverse proxy with HTTPS, set `TRUST_PROXY=1`, and turn on "Require sign-in". Only set `TRUST_PROXY=1` when HomeFrost is reachable through the proxy alone.
- **Least privilege:** give widgets read-only credentials where the service supports it (for example the PVEAuditor role in Proxmox).
