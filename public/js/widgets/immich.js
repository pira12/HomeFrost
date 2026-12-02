// Immich renderer. data = { photos, videos, usage, usagePhotos, usageVideos, version, users: [{ name, photos, videos, usage, quota }] }.
import { stats, rows, meter, fmt } from './kit.js';
import { t } from '../i18n.js';

export function render(body, d, { size }) {
  if (size === 'small') {
    body.append(stats([{ label: t('Photos'), value: fmt.number(d.photos, { compact: true }), sub: t('{n} videos', { n: fmt.number(d.videos, { compact: true }) }) }]));
    return;
  }
  body.append(stats([
    { label: t('Photos'), value: fmt.number(d.photos) },
    { label: t('Videos'), value: fmt.number(d.videos) },
    { label: t('Storage'), value: fmt.bytes(d.usage) },
  ]));
  if (size === 'large') {
    body.append(meter({ label: t('Photos {photos} · videos {videos}', { photos: fmt.bytes(d.usagePhotos), videos: fmt.bytes(d.usageVideos) }), value: d.usage ? Math.round((d.usagePhotos / d.usage) * 100) : 0, max: 100, unit: '%' }));
    if (d.users.length) body.append(rows(d.users.map((u) => ({
      title: u.name, subtitle: t('{photos} photos · {videos} videos', { photos: fmt.number(u.photos), videos: fmt.number(u.videos) }),
      right: u.quota ? `${fmt.bytes(u.usage)} / ${fmt.bytes(u.quota)}` : fmt.bytes(u.usage),
      progress: u.quota ? u.usage / u.quota : undefined,
    })), { max: 5 }));
  }
}
