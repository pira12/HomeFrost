import { stats, rows, empty, fmt } from './kit.js';

export function render(body, data, { size, view }) {
  if (view === 'stats') {
    const all = [
      { label: 'Pending', value: fmt.number(data.pending), state: data.pending > 0 ? 'warn' : 'ok' },
      { label: 'Approved', value: fmt.number(data.approved) },
      { label: 'Available', value: fmt.number(data.available), state: 'ok' },
      { label: 'Processing', value: fmt.number(data.processing) },
      { label: 'Movies', value: fmt.number(data.movie) },
      { label: 'Series', value: fmt.number(data.tv) },
    ];
    const n = size === 'small' ? 2 : size === 'medium' ? 4 : 6;
    return body.append(stats(all.slice(0, n)));
  }
  const items = data.items || [];
  if (size === 'small') {
    return body.append(stats([
      { label: 'Pending', value: fmt.number(data.counts?.pending), state: data.counts?.pending > 0 ? 'warn' : 'ok' },
      { label: 'Approved', value: fmt.number(data.counts?.approved) },
    ]));
  }
  if (!items.length) return body.append(empty('No pending requests'));
  body.append(rows(items.map((i) => ({
    image: i.image, imageShape: 'poster', title: i.title, subtitle: i.subtitle, state: i.state,
    right: i.status === 'pending' ? 'Pending' : i.status === 'approved' ? 'Approved' : 'Declined',
  })), { max: size === 'large' ? 8 : 4 }));
}
