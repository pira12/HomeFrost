// Actual Budget, through actual-http-api (https://github.com/jhonderson/actual-http-api).
// Actual itself has no HTTP API: run actual-http-api next to it and point this widget there.
// Amounts are integers in cents, as Actual stores them.
import { WidgetError, joinUrl } from '../http.js';
import { text, num } from '../sanitize.js';

const month = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

export default {
  id: 'actual',
  name: 'Actual Budget',
  category: 'Other',
  icon: 'actual-budget',
  description: 'Account balances and this month\'s budget from Actual Budget (via actual-http-api).',
  fields: [
    { key: 'url', label: 'actual-http-api URL', type: 'url', required: true, placeholder: 'http://192.168.1.2:5007', help: 'Actual has no HTTP API of its own: run the community actual-http-api container next to it.' },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true, help: 'The API_KEY you set for actual-http-api.' },
    { key: 'syncId', label: 'Sync ID', type: 'text', required: true, help: 'Actual → Settings → Show advanced settings → Sync ID.' },
    { key: 'budgetPassword', label: 'Budget encryption password', type: 'secret', help: 'Only if the budget file is end-to-end encrypted.' },
    { key: 'currency', label: 'Currency', type: 'text', default: 'EUR', placeholder: 'EUR', help: 'Three-letter code, e.g. EUR, USD, GBP.' },
  ],
  validate(c) { return /^[A-Za-z]{3}$/.test(String(c.currency || 'EUR')) ? [] : ['Currency must be a three-letter code like EUR']; },
  views: { accounts: 'Accounts', month: 'This month' },
  sizes: ['small', 'medium', 'large'],
  interval: 300,
  minInterval: 60,
  async fetch({ view, config, secrets, http }) {
    const headers = { 'x-api-key': secrets.apiKey };
    if (secrets.budgetPassword) headers['budget-encryption-password'] = secrets.budgetPassword;
    const base = `v1/budgets/${encodeURIComponent(config.syncId)}`;
    const get = async (p) => (await http.get(joinUrl(config.url, `${base}/${p}`), { headers, timeout: 20000 })).data?.data;
    const currency = String(config.currency || 'EUR').toUpperCase();
    if (view === 'month') {
      const m = await get(`months/${month()}`);
      if (!m || typeof m !== 'object') throw new WidgetError('Actual returned unexpected data');
      return { data: {
        currency, month: month(), income: num(m.totalIncome), spent: num(m.totalSpent), budgeted: num(m.totalBudgeted),
        toBudget: num(m.toBudget), balance: num(m.totalBalance),
      } };
    }
    const accounts = await get('accounts');
    if (!Array.isArray(accounts)) throw new WidgetError('Actual returned unexpected data');
    const open = accounts.filter((a) => a && !a.closed).slice(0, 30);
    const balances = await Promise.all(open.map((a) => get(`accounts/${encodeURIComponent(a.id)}/balance`).then(num, () => null)));
    const list = open.map((a, i) => ({ name: text(a.name, 80), offBudget: a.offbudget === true, balance: balances[i] }));
    const total = list.filter((a) => !a.offBudget && a.balance != null).reduce((s, a) => s + a.balance, 0);
    return { data: { currency, accounts: list, total } };
  },
  demo(view) {
    if (view === 'month') return { currency: 'EUR', month: month(), income: 412000, spent: -268450, budgeted: 301000, toBudget: 11000, balance: 143550 };
    return { currency: 'EUR', total: 1254320, accounts: [
      { name: 'Checking', offBudget: false, balance: 284310 }, { name: 'Savings', offBudget: false, balance: 950000 },
      { name: 'Credit card', offBudget: false, balance: -21990 }, { name: 'Pension', offBudget: true, balance: 4210000 },
    ] };
  },
};
