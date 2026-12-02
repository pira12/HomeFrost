// data: { currency, accounts: [{ name, offBudget, balance }], total } or { currency, month, income, spent, budgeted, toBudget }
// Amounts are cents.
import { stats, rows, empty } from './kit.js';
import { locale, t } from '../i18n.js';

const money = (cents, currency, compact = false) => {
  if (cents == null) return '–';
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, ...(compact ? { notation: 'compact', maximumFractionDigits: 1 } : {}) }).format(cents / 100);
  } catch { return (cents / 100).toFixed(2); }
};

export function render(body, d, { size, view }) {
  const c = d.currency || 'EUR';
  if (view === 'month') {
    const items = [{ label: t('Spent'), value: money(Math.abs(d.spent ?? 0), c, size === 'small') }, { label: t('To budget'), value: money(d.toBudget, c, size === 'small'), state: d.toBudget < 0 ? 'error' : undefined }];
    if (size !== 'small') items.unshift({ label: t('Income'), value: money(d.income, c) });
    body.append(stats(items));
    return;
  }
  const list = Array.isArray(d.accounts) ? d.accounts : [];
  if (!list.length) { body.append(empty(t('No open accounts'))); return; }
  body.append(stats([{ label: t('On budget'), value: money(d.total, c, size === 'small') }]));
  if (size !== 'small') {
    body.append(rows(list.map((a) => ({ title: a.name, subtitle: a.offBudget ? t('Off budget') : '', right: money(a.balance, c), state: a.balance < 0 ? 'warn' : undefined })), { max: size === 'large' ? 12 : 5 }));
  }
}
