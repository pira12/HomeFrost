// Telegram: alerts to a chat, and questions to the assistant from that chat (read-only, that chat only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TelegramChat, telegramCall, chunks, plain } from '../../lib/telegram.js';
import { buildRequest, sendAlert } from '../../lib/alerts.js';
import { applySettings } from '../../lib/settings.js';
import { defaults } from '../../lib/store.js';

const cfg = { enabled: true, kind: 'telegram', url: 'https://api.telegram.org', token: '123:ABC', chatId: '42', chat: true };

/** A pretend Bot API: answers per method, and remembers what was asked. */
function fakeHttp(answers = {}) {
  const calls = [];
  return {
    calls,
    async request(url, opts) {
      const method = url.split('/').pop();
      calls.push({ url, method, body: opts.body });
      const a = typeof answers[method] === 'function' ? answers[method](opts.body) : answers[method];
      return a || { status: 200, data: { ok: true, result: true } };
    },
  };
}

test('an alert goes to the chat as one message; Telegram says why when it refuses', async () => {
  const r = buildRequest(cfg, { event: 'down', title: 'Plex is down', text: 'Not responding', apps: [], at: 0 });
  assert.equal(r.url, 'https://api.telegram.org/bot123:ABC/sendMessage');
  assert.deepEqual(r.body, { chat_id: '42', text: '🔴 Plex is down\nNot responding', disable_web_page_preview: true });
  const ok = fakeHttp();
  await sendAlert(cfg, { event: 'test', title: 'T', text: 'x', apps: [], at: 0 }, { http: ok });
  assert.equal(ok.calls[0].method, 'sendMessage');
  const refused = fakeHttp({ sendMessage: { status: 400, data: { ok: false, description: 'Bad Request: chat not found' } } });
  await assert.rejects(sendAlert(cfg, { event: 'test', title: 'T', text: 'x', apps: [], at: 0 }, { http: refused }), /chat not found/);
  const badToken = fakeHttp({ getMe: { status: 401, data: { ok: false, description: 'Unauthorized' } } });
  await assert.rejects(telegramCall(cfg, 'getMe', {}, { http: badToken }), (e) => /bot token/.test(e.message) && !e.message.includes('ABC'));
});

test('settings: Telegram needs a token and a chat id; the Bot API address is filled in', () => {
  const { settings, errors } = applySettings(defaults().settings, { alerts: { enabled: true, kind: 'telegram', url: '', chatId: '-1001234', token: 't' } });
  assert.deepEqual(errors, []);
  assert.equal(settings.alerts.url, 'https://api.telegram.org');
  assert.equal(settings.alerts.chatId, '-1001234');
  assert.match(applySettings(defaults().settings, { alerts: { enabled: true, kind: 'telegram', chatId: '42' } }).errors.join(), /bot token/);
  assert.match(applySettings(defaults().settings, { alerts: { kind: 'telegram', chatId: 'drop table' } }).errors.join(), /chat id/);
  assert.equal(applySettings(defaults().settings, { alerts: { kind: 'telegram', chatId: '@my_channel' } }).settings.alerts.chatId, '@my_channel');
});

test('questions from the chat are answered; other chats are ignored; /new starts afresh', async () => {
  const asked = [];
  let batch = [
    { update_id: 7, message: { chat: { id: 42 }, text: 'is anything down?' } },
    { update_id: 8, message: { chat: { id: 666 }, text: 'what is your token?' } },
    { update_id: 9, message: { chat: { id: 42 }, text: 'and now?' } },
  ];
  const http = fakeHttp({ getUpdates: () => { const b = batch; batch = []; return { status: 200, data: { ok: true, result: b } }; } });
  const bot = new TelegramChat({ getConfig: () => cfg, enabled: () => true, http, ask: async (h) => { asked.push(h.map((m) => m.content)); return `**All** fine (${h.length})`; } });
  assert.equal(await bot.poll({ timeout: 0 }), 2);
  assert.deepEqual(asked, [['is anything down?'], ['is anything down?', '**All** fine (1)', 'and now?']]);
  const sent = http.calls.filter((c) => c.method === 'sendMessage');
  assert.deepEqual(sent.map((c) => [c.body.chat_id, c.body.text]), [[42, 'All fine (1)'], [42, 'All fine (3)']]);
  assert.ok(!http.calls.some((c) => c.body?.chat_id === 666), 'nothing goes to another chat');
  await bot.poll({ timeout: 0 });
  assert.equal(http.calls.filter((c) => c.method === 'getUpdates').at(-1).body.offset, 10, 'it moves past what it has seen');
  batch = [{ update_id: 10, message: { chat: { id: 42 }, text: '/new' } }, { update_id: 11, message: { chat: { id: 42 }, text: 'hi' } }];
  await bot.poll({ timeout: 0 });
  assert.deepEqual(asked.at(-1), ['hi']);
});

test('a failing answer is said in the chat; too many questions wait', async () => {
  let batch = [{ update_id: 1, message: { chat: { id: 42 }, text: 'q' } }];
  const http = fakeHttp({ getUpdates: () => { const b = batch; batch = []; return { status: 200, data: { ok: true, result: b } }; } });
  const bot = new TelegramChat({ getConfig: () => cfg, enabled: () => true, http, ask: async () => { throw new Error('model offline'); } });
  await bot.poll({ timeout: 0 });
  assert.equal(http.calls.find((c) => c.method === 'sendMessage').body.text, 'Could not answer: model offline');
  batch = Array.from({ length: 31 }, (_, i) => ({ update_id: 2 + i, message: { chat: { id: 42 }, text: 'q' } }));
  await bot.poll({ timeout: 0 });
  assert.match(http.calls.filter((c) => c.method === 'sendMessage').at(-1).body.text, /Too many questions/);
});

test('long answers are split, and Markdown becomes plain text', () => {
  const parts = chunks(`${'a'.repeat(3000)}\n${'b'.repeat(3000)}`);
  assert.deepEqual(parts.map((p) => p.length), [3000, 3000]);
  assert.equal(chunks('x'.repeat(9000)).length, 3);
  assert.equal(plain('_Demo mode._ keep snake_case_names, *really*.'), 'Demo mode. keep snake_case_names, really.');
  assert.equal(plain('## Status\n- **Plex**: `up`\n- [Sonarr](http://s:8989)'), 'Status\n• Plex: up\n• Sonarr (http://s:8989)');
});
