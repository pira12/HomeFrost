# Development

HomeFrost is deliberately simple: one Node.js server with **a single npm dependency** (the official Anthropic SDK, used only by the assistant and loaded only when it talks to Claude), and a frontend of plain HTML, CSS and ES modules with no build step. If you can read JavaScript, you can work on it.

- [Getting started](#getting-started)
- [Project layout](#project-layout)
- [Architecture](#architecture)
- [Running the tests](#running-the-tests)
- [Adding a widget type](#adding-a-widget-type)
- [Code style](#code-style)

## Getting started

Requirements: **Node.js 22.4 or newer**. Docker is optional.

```sh
git clone https://github.com/viperean/HomeFrost.git && cd HomeFrost
npm run demo      # http://localhost:7575 with sample apps and widgets
npm test          # the full test suite
```

Demo mode (`DEMO=1`) uses sample apps instead of Docker, and every widget type that has a `demo()` function returns sample data instead of calling a real service. Its settings go to `./data-demo`, so you can freely try the admin page. To skip the setup code, start it with an admin password:

```sh
ADMIN_PASSWORD=change-me-please npm run demo
```

There is nothing to compile: edit a file under `public/` and reload the browser; restart the server after changing anything under `lib/` or `server.js`.

## Project layout

```
server.js                HTTP server, API routes, auth
lib/
  auth.js                password hashing (scrypt), sessions, login rate limiting
  oidc.js                single sign-on (OpenID Connect, PKCE, ID token checks)
  settings.js            checks settings from the admin page; what the dashboard and admin may see
  apps.js                checks apps, overrides and bookmark groups
  backup.js              backup and restore
  status.js              up/down checks for tiles
  search.js              web search suggestions, fetched by the server
  discovery.js           runs the providers every 15 s and merges the results
  providers/docker.js    Docker (and Podman) discovery
  providers/truenas.js   TrueNAS JSON-RPC client
  providers/proxies.js   Traefik, Nginx Proxy Manager and Kubernetes discovery
  icons.js               icon library (dashboard-icons index + local cache)
  store.js               settings on disk (DATA_DIR)
  ws.js                  small WebSocket client (per-connection TLS settings)
  demo.js                sample apps and bookmarks for DEMO=1
  assistant.js           the dashboard chat: OpenAI-compatible (fetch) and Anthropic (official SDK) clients, read-only tools
  widgets/               widgets, server side
    http.js              the one HTTP client widgets use (timeouts, size caps, redirects, TLS)
    engine.js            polls widgets, caches results, keeps secrets server side
    registry.js          loads and checks the widget types
    validate.js          checks widget settings from the admin page
    routes.js            widget API routes
    sanitize.js          cleans service data before it reaches the browser
    images.js            image proxy with short-lived tokens
    jsonpath.js          the small path reader for Custom API
    feed.js, ical.js     RSS/Atom/JSON Feed and iCalendar readers
    types/               one file per widget type (add a file to add a type)
    catalog/             the service catalog from Valet: many small declarative types per file
public/                  dashboard + admin page (plain HTML/CSS/JS)
  css/glass.css          the glass design system: colours, blur, wallpapers
  js/dashboard.js        dashboard entry point: starts polling
  js/dashboard/          the dashboard, one module per part
    view.js              loading and drawing the dashboard; what the page and search show
    pages.js             pages and the navbar
    tiles.js             app tiles, bookmark cards, live status
    layout.js            group widths and the resize handle
    groups.js            folders; adding, renaming, removing groups
    widgets.js           widgets and tile badges
    search.js            the search bar and web search
    edit.js              edit mode: drag and drop, saving the layout
    state.js             state the modules share
  js/sortable.js         drag and drop (pointer events + keyboard)
  js/admin*.js           admin page
  icons-app/             app icons for the web app manifest
  js/widgets/            widgets, browser side
    kit.js               small helpers for building widget views
    host.js, loader.js   widget cards, view switching, lazy loading
    format.js            number, size and time formatting
    <type>.js            the renderer for each type
e2e/                     browser tests (Playwright, its own package.json)
test/                    tests (Node's built-in runner), fixtures and fakes
  lib/                   server modules and end-to-end API tests
  types/                 one file per widget type
docs/                    documentation and screenshots
```

## Architecture

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as HomeFrost server
  participant E as Widget engine
  participant X as Service (e.g. Sonarr)
  B->>S: GET /api/dashboard (apps, settings)
  B->>S: GET /api/widgets
  S->>E: latest results
  E->>X: type.fetch() with config + secrets
  X-->>E: JSON
  E-->>S: sanitized data (no secrets)
  S-->>B: { type, view, size, data }
  B->>B: import /js/widgets/<type>.js, render(body, data)
```

- **Discovery** (`lib/discovery.js`) asks each provider for apps every 15 seconds. Overrides from the admin page are applied on top, so a rename survives a container restart.
- **Widgets** are split in two halves. The **server half** (`lib/widgets/types/<id>.js`) knows how to talk to a service and returns plain data. The **browser half** (`public/js/widgets/<id>.js`) turns that data into DOM. Secrets never cross from one to the other.
- **The assistant** (`lib/assistant.js`) streams a model's answer to `POST /api/assistant` as NDJSON. Its tools only read what the server already holds (apps, widget results, system, bookmarks); a new tool is one entry in `TOOLS`. Both model APIs are spoken with plain `fetch`, and `test/lib/assistant.test.js` fakes their streams.
- **The widget engine** (`lib/widgets/engine.js`) runs each widget on its own interval, caches the result, and stops polling when widgets are hidden and none feeds an app badge.
- **Everything is text.** Service data passes through `sanitize.js` on the server and is rendered with `textContent` in the browser; widgets can't inject HTML.

## Running the tests

```sh
npm run check                              # the Anthropic SDK is the only npm dependency, syntax of every file, then all tests: run this before pushing
npm test                                   # just the tests
node --test test/types/sonarr.test.js      # one file
```

Tests use Node's built-in `node:test` runner. Widget tests replay recorded responses from `test/fixtures/<type>/` through the fake HTTP client in `test/helpers/fake-http.js`, so they never touch the network.

### Browser tests

`e2e/` drives the dashboard and admin page in Chromium with [Playwright](https://playwright.dev): search, folders, pages, edit mode, signing in. It starts HomeFrost in demo mode with a fresh data folder on port 7599, and refuses every request that leaves HomeFrost, so it needs no network either. Playwright stays in `e2e/` with its own `package.json`: nothing there ends up in the image, and `npm run check` doesn't look at it.

```sh
cd e2e
npm ci && npx playwright install chromium   # once
npm test                                    # all browser tests
npx playwright test --headed -g folder      # watch one test run
```

CI runs them on every pull request. Changed something in `public/js/`? Add or extend a test there.

## Translations

The dashboard and widgets are translated; the admin page is English only. Text goes through `t()` from `public/js/i18n.js`, with the English text itself as the key:

```js
import { t, tn } from '../i18n.js';
empty(t('Nothing playing'));
t('Next: {title}', { title: item.title });   // placeholders in {braces}
tn(count, '{n} app', '{n} apps');           // singular/plural by the language's rules
```

Fixed text in HTML gets `data-i18n="…"` (or `data-i18n-placeholder`, `-title`, `-aria-label`). Each language is one file, `public/js/locales/<code>.js`, mapping English to the translation. Text without a translation shows in English.

`npm test` (`test/lib/i18n.test.js`) finds every `t('…')`, `tn(…)` and `data-i18n` in `public/`, and fails if a language file misses one, still has one nobody uses, or changes a `{placeholder}`. So when you add or change text, add it to each file in `public/js/locales/`; if you can't translate it, say so in the pull request.

**Adding a language:** copy `public/js/locales/nl.js` to `<code>.js` (an ISO 639-1 code), translate the values, and add the code and the language's own name to `public/js/languages.js`.

## Adding a widget type

A widget type is two files, plus a test and a fixture. As an example, here is a hypothetical service called *Example* that reports how many jobs are queued.

### 1. The server half: `lib/widgets/types/example.js`

The file name must match `id`. The registry checks the metadata at start-up and skips a broken type with a warning, so a mistake can never stop HomeFrost from starting.

```js
import { joinUrl, WidgetError } from '../http.js';

export default {
  id: 'example',
  name: 'Example',
  category: 'Other',            // Built-in, Media, Downloads, Network, Home & Monitoring, Files & Photos, Other
  icon: 'example',              // a dashboard-icons name
  description: 'Queued and running jobs.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://192.168.1.2:8080',
      help: 'Address of your Example instance.' },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true,
      help: 'Example → Settings → API.' },
  ],
  views: { overview: 'Overview' },
  sizes: ['small', 'medium'],
  badge: 'Queued jobs',          // optional: the number this type can show on an app tile
  interval: 30,                  // default refresh, seconds

  // Called by the engine. Use only the provided `http` client: it enforces timeouts,
  // size limits, TLS settings and the redirect rules.
  async fetch({ config, secrets, http }) {
    const res = await http.get(joinUrl(config.url, '/api/v1/jobs'), {
      auth: { type: 'header', name: 'X-Api-Key', value: secrets.apiKey },
    });
    const jobs = res.data;
    if (!Array.isArray(jobs)) throw new WidgetError('Example returned unexpected data');
    const queued = jobs.filter((j) => j.state === 'queued').length;
    const running = jobs.filter((j) => j.state === 'running').length;
    return { data: { queued, running }, badge: queued || null };
  },

  // Optional: sample data for DEMO=1.
  demo() {
    return { queued: 4, running: 1 };
  },
};
```

Field types: `url`, `text`, `secret`, `number`, `boolean`, `select`, `textarea` and `list`. Secret fields are write-only: they are stored server-side and passed to `fetch()` as `secrets`, never sent to the browser.

### 2. The browser half: `public/js/widgets/example.js`

Export a `render(body, data, { size, view })` function. Build the view with the helpers in `kit.js` (`stats`, `rows`, `meter`, `progress`, `ring`, `sparkline`, `chip`, `empty`…) so it matches the other widgets.

```js
import { stats } from './kit.js';

export function render(body, d) {
  body.append(stats([
    { label: 'Queued', value: d.queued, state: d.queued ? 'warn' : 'ok' },
    { label: 'Running', value: d.running },
  ]));
}
```

### Actions (optional)

A type can declare a few things its service can be asked to do. The assistant offers them to a signed-in admin, and each one runs only after the admin approves the card that describes it. `lib/widgets/actions.js` has the details and a helper for the common pause/resume pair:

```js
import { pauseResume } from '../actions.js';

export default {
  // …
  actions: pauseResume({
    what: 'downloads',                                   // "Pause downloads for 10 minutes"
    pause: (ctx, minutes) => api(ctx, 'pause', minutes),  // minutes is undefined for "until resumed"
    resume: (ctx) => api(ctx, 'resume'),
  }),
};
```

Each action is `{ label, params?, describe(args), run(ctx, args) }`. `ctx` is the same as in `fetch()` (with the widget's `http` client, `config` and `secrets`), so an action signs in the same way. `describe` turns the checked args into the sentence on the approval card, and `run` returns a short line saying what happened. Params are whole numbers with a `min` and `max`; HomeFrost checks them before anything is shown, and drops anything else the model sends. After an action the widget refreshes, so the card shows the new state. Test what each action sends (see `test/types/actions.test.js`).

### Search (optional)

A type whose service can search its own content (a media library, documents, books) can take part in the command palette's search. `lib/widgets/search.js` has the details:

```js
export default {
  // …
  search: {
    async run(ctx, term) {                      // the same ctx as fetch(); term is 2–100 characters
      const { data } = await ctx.http.get(joinUrl(ctx.config.url, '/api/search', { q: term }), { auth });
      return data.items.map((i) => ({
        title: i.name, subtitle: i.year, url: joinUrl(ctx.config.url, `item/${i.id}`),
        image: ctx.image(joinUrl(ctx.config.url, `item/${i.id}/poster`), { headers: { 'X-Api-Key': ctx.secrets.apiKey } }),   // optional
      }));
    },
    demo: [{ title: 'Dune', subtitle: 'Movie · 2021' }],   // shown in demo mode when they match
  },
};
```

HomeFrost asks every searchable service at once (once per server, even with several widgets on it), gives each five seconds, keeps the first six results and cleans them: plain text only, and `url` must be http or https. A poster from `ctx.image()` reaches the browser through HomeFrost, like the widgets' images, so the service's address and key stay on the server. A service that only lists everything (like the *arr apps) can use `libraryCache` and `filterLibrary` from the same file to keep the list for a few minutes and match it locally. Test what is asked and what comes back (see `test/types/search.test.js`).

### Local widget types

A type that shows HomeFrost's own data, like the notes widget, defines `local({ widgetId, view, config, services })` instead of `fetch()`. It runs on every read instead of on a timer and must be fast. Its renderer receives `{ id, canEdit }` in the third argument, so it can offer editing to a signed-in admin.

### 3. A test: `test/types/example.test.js`

Record a real response into `test/fixtures/example/`, scrubbed of anything personal, and test `fetch()` against it with the fake HTTP client. Look at `test/types/sonarr.test.js` or `test/types/network.test.js` for the pattern. Please cover at least the happy path, an unexpected response, and an auth failure.

### 4. Document it

Add a row to the table in [widgets.md](widgets.md#widget-types) with the views and where to find the credential.

### Checklist

- [ ] `id` matches the file name and only uses `a-z`, `0-9` and `-`.
- [ ] Every credential is a `secret` field, with help text saying where to find it.
- [ ] `fetch()` only uses the provided `http` client and returns plain data.
- [ ] Unexpected responses throw a `WidgetError` with a message a user can act on.
- [ ] A `demo()` function, so the type shows up in `npm run demo`.
- [ ] Tests pass: `npm test`.

### The service catalog

`lib/widgets/catalog/` holds 116 more types, adapted from [Valet](https://github.com/askvalet/valet) (MIT, see `NOTICE`). Each is a short declarative entry: the endpoints to call, how the service signs in, and which numbers to show, plus a sample response and what that sample must show:

```js
service({
  type: 'adguard', name: 'AdGuard Home', icon: 'shield', auth: 'basic',
  get: { stats: '/control/stats' },
  stats: d => [{ label: 'Queries', value: d.stats.num_dns_queries }, { label: 'Blocked', value: d.stats.num_blocked_filtering }],
  sample: { stats: { num_dns_queries: 1200, num_blocked_filtering: 300 } },
  expect: { Queries: '1,200', Blocked: '300' },
})
```

`_service.js` turns each entry into an ordinary widget type: the form fields come from `auth` and `options`, `fetch()` makes the calls (signing in and keeping the session where needed), the sample doubles as demo data, and one renderer, `public/js/widgets/catalog.js`, draws them all (types say so with `renderer: 'catalog'`). `test/types/catalog.test.js` runs every entry against its own sample and checks `expect`. A hand-made type with the same id always wins.

The entry files are generated; don't edit them by hand. To pull in a newer Valet:

```bash
git clone --depth 1 https://github.com/askvalet/valet /tmp/valet
node scripts/import-valet-catalog.js /tmp/valet
npm test
```

The renderer draws a stat with a `pct` as a ring gauge and a word with a `tone` ("Up") as a status chip. Every number also gets a recent history (`lib/widgets/trends.js`, in memory, six hours), which medium and large cards draw as a line chart. An entry with `backups` gets a Backups view as well.

When a catalog service deserves more (several views, posters, actions), write a hand-made type with the same id: it replaces the catalog entry.

## Code style

- No new dependencies: the Anthropic SDK is the only one, and only `lib/assistant.js` imports it (enforced by `npm run check`). If you need something, write the small version yourself or ask in an issue first. Import Node's built-ins with the `node:` prefix.
- The Docker base image is pinned to an exact Node.js version; Dependabot proposes updates as pull requests (`.github/dependabot.yml`).
- ES modules, modern Node.js APIs (`fetch`, `node:test`, `AbortSignal.timeout`…).
- Keep user-facing text short and plain. Error messages should say what to do next.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `feat(widgets): …`, `fix(admin): …`, `docs: …`.
