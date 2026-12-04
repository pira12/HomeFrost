// The dashboard's status pill (top right): the ring gauges of ../live-status.js, from the dashboard's own state.
import { renderLiveStatus } from '../live-status.js';
import { $, st } from './state.js';

export function renderLive() { renderLiveStatus($('sys'), { data: st.data, widgets: st.widgetList }); }

/** New CPU/RAM/storage numbers from the live connection: moves the rings without reloading the dashboard. */
export function setSystemStats(v) {
  if (!st.data?.system || !v || typeof v !== 'object') return;
  st.data.system.live = { cpu: v.cpu ?? null, memory: v.memory ?? null, storage: v.storage ?? null };
  renderLive();
}
