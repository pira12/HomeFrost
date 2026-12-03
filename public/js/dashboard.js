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
import './dashboard/edit.js';
import './dashboard/palette.js';
import './dashboard/assistant.js';

translatePage();
tick();
setInterval(tick, 1000);

function loadAll() { resetRetries(); load(); loadWidgets(); }
loadAll();
setInterval(loadAll, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadAll(); });
