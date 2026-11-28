// data: { download, upload (bit/s), ping (ms), at, server, healthy }
import { stats } from './kit.js';

const mbit = (b) => (b == null ? '–' : `${b >= 1e9 ? (b / 1e9).toFixed(2) : Math.round(b / 1e6)}`);
const unit = (b) => (b != null && b >= 1e9 ? 'Gbit/s' : 'Mbit/s');

export function render(body, d, { size }) {
  const items = [
    { label: 'Download', value: mbit(d.download), unit: unit(d.download) },
    { label: 'Upload', value: mbit(d.upload), unit: unit(d.upload) },
  ];
  if (size !== 'small') items.push({ label: 'Ping', value: d.ping == null ? '–' : Math.round(d.ping), unit: 'ms' });
  body.append(stats(items));
}
