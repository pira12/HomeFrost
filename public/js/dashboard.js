// The dashboard. Each part lives in its own module under dashboard/:
//   state.js    state the modules share
//   view.js     loading and drawing the dashboard, the clock, what the current page and search show
//   pages.js    pages and the navbar
//   tiles.js    app tiles, bookmark cards, the server box, live status
//   layout.js   group widths and the resize handle
//   groups.js   folders; adding, removing and renaming groups
//   widgets.js  widgets and tile badges
//   search.js   the search bar
//   edit.js     edit mode: drag and drop, saving the layout
//   palette.js  the command palette (Ctrl+K / ⌘K)
//   assistant.js the assistant chat
import { translatePage } from './i18n.js';
import { load, tick } from './dashboard/view.js';
import { loadWidgets, resetRetries } from './dashboard/widgets.js';
import { setSystemStats } from './dashboard/live.js';
import './dashboard/edit.js';
import './dashboard/palette.js';
import './dashboard/assistant.js';

translatePage();
tick();
setInterval(tick, 1000);

function loadAll() { resetRetries(); load(); loadWidgets(); }
loadAll();

// Live updates: the server says when something changed (/api/live), so the page reacts at once. Polling stays as a
// safety net: every 15 s without the live connection, every minute with it.
let poll = 0;
function pollEvery(ms) { clearInterval(poll); poll = setInterval(loadAll, ms); }
pollEvery(15000);
if ('EventSource' in window) {
  const live = new EventSource('/api/live');
  let behind = false;   // events missed while the connection was down: catch up when it comes back
  live.addEventListener('open', () => { pollEvery(60000); if (behind) { behind = false; loadAll(); } });
  live.addEventListener('error', () => { behind = true; pollEvery(15000); });
  live.addEventListener('dashboard', () => load());
  live.addEventListener('widgets', () => loadWidgets());
  live.addEventListener('system', (e) => { try { setSystemStats(JSON.parse(e.data)); } catch { /* ignore a bad event */ } });
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadAll(); });
