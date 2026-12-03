// One line on how the apps are doing, from their status checks and container states: "All 23 apps are up" or
// "Plex and Sonarr are down". Used under the dashboard's greeting and on the wall display.
import { t } from './i18n.js';

export const isDown = (a) => a.state === 'stopped' || a.state === 'error' || (!!a.status && !a.status.up);

export function statusSummary(apps) {
  if (!Array.isArray(apps)) return null;
  const known = apps.filter((a) => a.status || (a.state && a.state !== 'link'));
  if (!known.length) return null;
  const down = known.filter(isDown);
  if (!down.length) return { state: 'ok', down: [], text: known.length === 1 ? t('Your app is up') : t('All {n} apps are up', { n: known.length }) };
  const names = down.map((a) => a.title);
  const text = names.length === 1 ? t('{app} is down', { app: names[0] })
    : names.length === 2 ? t('{a} and {b} are down', { a: names[0], b: names[1] })
      : t('{n} apps are down', { n: names.length });
  return { state: 'error', down, text };
}
