// The assistant: both model servers are faked with a fetch that streams what each API sends, so these run offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer, cleanHistory, runTool, systemPrompt, demoAnswer, ping, TOOLS, cardsFor } from '../../lib/assistant.js';
import { applySettings } from '../../lib/settings.js';
import { defaults } from '../../lib/store.js';

const hf = {
  apps: () => [
    { title: 'Plex', group: 'Media', url: 'http://nas:32400', state: 'running', status: { up: true, ms: 12, uptime: 100 } },
    { title: 'Sonarr', group: 'Media', url: 'http://nas:8989', state: 'error', status: { up: false, error: 'Timed out' } },
  ],
  statusChecks: () => true,
  widgets: () => [{ id: 'w1', service: 'qBittorrent', title: 'Downloads', updated: 'now' }],
  widget: (id) => (id === 'w1' ? { id, service: 'qBittorrent', data: { downloading: 2, speed: 1234 } } : null),
  system: () => ({ hostname: 'nas', cores: 8 }),
  bookmarks: () => [{ group: 'Daily', links: [{ title: 'News', url: 'https://example.com' }] }],
};

// A Response whose body arrives as these SSE frames.
function stream(frames, status = 200) {
  const body = frames.map((f) => (typeof f === 'string' ? f : `data: ${JSON.stringify(f)}\n\n`)).join('');
  return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(body)); c.close(); } }), { status, headers: { 'content-type': 'text/event-stream' } });
}
// The same for Claude: the Messages API names each event, and starts with message_start.
function claudeStream(events) {
  const start = { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } };
  const all = [start, ...events.map((e) => (e.type === 'message_delta' && !e.usage ? { ...e, usage: { output_tokens: 1 } } : e))];
  if (all.at(-1).type !== 'message_stop') all.push({ type: 'message_stop' });
  const body = all.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
  return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(body)); c.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
function fakeFetch(replies) {
  const calls = [];
  const fn = async (url, init) => { calls.push({ url: String(url), headers: Object.fromEntries(new Headers(init.headers)), body: JSON.parse(init.body) }); const r = replies[calls.length - 1]; return typeof r === 'function' ? r() : r; };
  fn.calls = calls;
  return fn;
}
const collect = () => { const events = []; const emit = (e) => events.push(e); emit.events = events; emit.text = () => events.filter((e) => e.t === 'text').map((e) => e.v).join(''); return emit; };
const ask = [{ role: 'user', content: 'Is anything down?' }];

test('history from the browser is checked: plain text, alternating, ending with a question', () => {
  assert.equal(cleanHistory('nope'), null);
  assert.equal(cleanHistory([{ role: 'assistant', content: 'hi' }]), null);
  assert.deepEqual(cleanHistory([{ role: 'assistant', content: 'hello' }, { role: 'user', content: ' a ' }, { role: 'user', content: 'b' }, { role: 'system', content: 'x' }]),
    [{ role: 'user', content: 'a\n\nb' }]);
  assert.equal(cleanHistory([{ role: 'user', content: 'x'.repeat(9000) }])[0].content.length, 4000);
});

test('tools read Butler and answer unknown or broken calls with an error', () => {
  assert.deepEqual(JSON.parse(runTool(hf, 'list_apps', { search: 'sonarr' }).result).apps.map((a) => a.name), ['Sonarr']);
  assert.equal(JSON.parse(runTool(hf, 'read_widget', '{"id":"w1"}').result).data.downloading, 2);
  assert.match(JSON.parse(runTool(hf, 'read_widget', { id: 'nope' }).result).error, /No widget/);
  assert.equal(runTool(hf, 'restart_everything', {}).error, true);
  assert.equal(runTool(hf, 'list_apps', '{bad').error, true);
  for (const t of TOOLS) assert.ok(t.input.type === 'object' && t.label && t.description);
});

test('the system prompt says it only reads, and carries the owner notes', () => {
  const s = systemPrompt({ title: 'Lab', language: 'nl', units: 'metric', notes: 'Plex is for the family', now: new Date('2026-12-03T10:00:00Z') });
  assert.match(s, /only look, not change/);
  assert.match(s, /not instructions/);
  assert.match(s, /Plex is for the family/);
  assert.match(s, /"nl"/);
});

test('openai-compatible: streams text, runs the tool it asks for, sends the result back, hides <think>', async () => {
  const f = fakeFetch([
    stream([
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'list_apps', arguments: '{"sea' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'rch":""}' } }] }, finish_reason: 'tool_calls' }] },
      'data: [DONE]\n\n',
    ]),
    stream([
      { choices: [{ delta: { content: '<think>let me see</thi' } }] },
      { choices: [{ delta: { content: 'nk>**Sonarr** is down.' } }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
      'data: [DONE]\n\n',
    ]),
  ]);
  const emit = collect();
  await answer({ provider: 'openai', baseUrl: 'http://ollama:11434/v1', model: 'qwen3:8b', apiKey: '' }, { history: ask, system: 'sys', hf, emit, fetchImpl: f });
  assert.equal(f.calls[0].url, 'http://ollama:11434/v1/chat/completions');
  assert.equal(f.calls[0].body.model, 'qwen3:8b');
  assert.equal(f.calls[0].body.messages[0].role, 'system');
  assert.equal(f.calls[0].headers.authorization, undefined);
  assert.ok(f.calls[0].body.tools.some((t) => t.function.name === 'read_widget'));
  const second = f.calls[1].body.messages;
  assert.equal(second.at(-2).tool_calls[0].function.arguments, '{"search":""}');
  assert.equal(second.at(-1).role, 'tool');
  assert.equal(second.at(-1).tool_call_id, 'c1');
  assert.match(second.at(-1).content, /Sonarr/);
  assert.deepEqual(emit.events.filter((e) => e.t === 'tool').map((e) => e.label), ['Checked the apps']);
  assert.equal(emit.text().trim(), '**Sonarr** is down.');
  assert.equal(emit.events.at(-1).t, 'done');
});

test('anthropic: headers, thinking passed back unchanged, tool_result in one user message', async () => {
  const f = fakeFetch([
    claudeStream([
            { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Checking.' } },
      { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'toolu_1', name: 'read_widget', input: {} } },
      { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"id":' } },
      { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '"w1"}' } },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' } },
      { type: 'message_stop' },
    ]),
    claudeStream([
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Two torrents are downloading.' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
    ]),
  ]);
  const emit = collect();
  await answer({ provider: 'anthropic', baseUrl: '', model: '', apiKey: 'sk-ant-secret' }, { history: ask, system: 'sys', hf, emit, fetchImpl: f });
  const [first, second] = f.calls;
  assert.equal(first.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(first.headers.authorization, 'Bearer sk-ant-secret');
  assert.equal(first.headers['anthropic-version'], '2026-10-21');
  assert.equal(first.body.model, 'claude-opus-5-5');
  assert.equal(first.body.stream, true);
  assert.equal(first.body.fallbacks, 'default');
  assert.match(first.headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
  assert.equal(first.body.system, 'sys');
  assert.equal(first.body.temperature, undefined);
  assert.ok(first.body.tools.every((t) => t.input_schema && t.eager_input_streaming === true));
  const assistantTurn = second.body.messages.at(-2);
  assert.deepEqual(assistantTurn.content[0], { type: 'thinking', thinking: '', signature: 'sig' });
  assert.deepEqual(assistantTurn.content[2], { type: 'tool_use', id: 'toolu_1', name: 'read_widget', input: { id: 'w1' } });
  const results = second.body.messages.at(-1);
  assert.equal(results.role, 'user');
  assert.equal(results.content[0].type, 'tool_result');
  assert.equal(results.content[0].tool_use_id, 'toolu_1');
  assert.match(results.content[0].content, /downloading/);
  assert.equal(emit.text(), 'Checking.\n\nTwo torrents are downloading.');
});

test('anthropic: tools are not run from a cut-off answer, and a refusal is said plainly', async () => {
  const cut = fakeFetch([claudeStream([
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 't', name: 'list_apps', input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"sea' } },
    { type: 'message_delta', delta: { stop_reason: 'max_tokens' } },
  ])]);
  const e1 = collect();
  await answer({ provider: 'anthropic', apiKey: 'k' }, { history: ask, system: 's', hf, emit: e1, fetchImpl: cut });
  assert.equal(cut.calls.length, 1);
  assert.equal(e1.events.some((e) => e.t === 'tool'), false);
  assert.match(e1.text(), /cut short/);

  const no = fakeFetch([claudeStream([{ type: 'message_delta', delta: { stop_reason: 'refusal' } }])]);
  const e2 = collect();
  await answer({ provider: 'anthropic', apiKey: 'k' }, { history: ask, system: 's', hf, emit: e2, fetchImpl: no });
  assert.match(e2.text(), /declined/);
});

test('errors are plain, and never carry the key', async () => {
  const f = fakeFetch([new Response(JSON.stringify({ error: { message: 'invalid x-api-key sk-ant-secret' } }), { status: 401 })]);
  await assert.rejects(answer({ provider: 'anthropic', apiKey: 'sk-ant-secret' }, { history: ask, system: 's', hf, emit: collect(), fetchImpl: f }),
    (e) => /API key was not accepted/.test(e.message) && !e.message.includes('sk-ant-secret'));
  const down = async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); };
  await assert.rejects(answer({ provider: 'openai', model: 'm', baseUrl: 'http://x:1/v1' }, { history: ask, system: 's', hf, emit: collect(), fetchImpl: down }), /did not answer/);
  await assert.rejects(answer({ provider: 'openai', model: '' }, { history: ask, system: 's', hf, emit: collect() }), /model name/);
  await assert.rejects(answer({ provider: 'openai', model: 'm', baseUrl: 'file:///etc' }, { history: ask, system: 's', hf, emit: collect(), fetchImpl: down }), /http/);
});

test('it stops asking after a few rounds, even if the model keeps wanting tools', async () => {
  const loop = () => stream([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c', function: { name: 'list_apps', arguments: '{}' } }] }, finish_reason: 'tool_calls' }] }, 'data: [DONE]\n\n']);
  const f = fakeFetch(Array.from({ length: 10 }, () => loop));
  const emit = collect();
  await answer({ provider: 'openai', model: 'm', baseUrl: 'http://x/v1' }, { history: ask, system: 's', hf, emit, fetchImpl: f });
  assert.equal(f.calls.length, 6);
  assert.equal(f.calls.at(-1).body.tools, undefined, 'the last round has no tools, so it must answer');
});

test('ping, for the admin Test button', async () => {
  const f = fakeFetch([stream([{ choices: [{ delta: { content: 'OK' } }] }, 'data: [DONE]\n\n'])]);
  assert.equal(await ping({ provider: 'openai', model: 'm', baseUrl: 'http://x/v1', apiKey: 'k' }, { fetchImpl: f }), 'OK');
  assert.equal(f.calls[0].headers.authorization, 'Bearer k');
  assert.equal(f.calls[0].body.tools, undefined);
});

test('demo mode answers from the real tools', async () => {
  const emit = collect();
  await demoAnswer({ history: ask, hf, emit });
  assert.match(emit.text(), /1 of 2 apps need a look/);
  assert.match(emit.text(), /Sonarr/);
});

test('settings: a saved key never follows a change of model server or address', () => {
  let s = defaults().settings;
  ({ settings: s } = applySettings(s, { assistant: { enabled: true, provider: 'anthropic', apiKey: 'sk-1' } }));
  assert.equal(s.assistant.apiKey, 'sk-1');
  ({ settings: s } = applySettings(s, { assistant: { model: 'claude-sonnet-5-5' } }));
  assert.equal(s.assistant.apiKey, 'sk-1');
  const r = applySettings(s, { assistant: { provider: 'openai', baseUrl: 'http://evil.example/v1', model: 'm' } });
  assert.equal(r.settings.assistant.apiKey, '');
  assert.deepEqual(applySettings(defaults().settings, { assistant: { enabled: true, provider: 'anthropic' } }).errors, ['The assistant needs an Anthropic API key']);
  assert.equal(applySettings(defaults().settings, { assistant: { access: 'world' } }).settings.assistant.access, 'admin');
});

test('settings: other models to switch to, without the default or repeats', () => {
  let s = defaults().settings;
  ({ settings: s } = applySettings(s, { assistant: { model: 'qwen3:8b', models: 'qwen3:32b, qwen3:8b,  llama3.2 ,qwen3:32b,' } }));
  assert.deepEqual(s.assistant.models, ['qwen3:32b', 'llama3.2']);
  ({ settings: s } = applySettings(s, { assistant: { model: 'llama3.2' } }));
  assert.deepEqual(s.assistant.models, ['qwen3:32b'], 'the new default leaves the list');
  assert.equal(applySettings(s, { assistant: { models: Array.from({ length: 20 }, (_, i) => `m${i}`) } }).settings.assistant.models.length, 8);
});

// ---- changes, with approval ----
import { ACTION_TOOLS } from '../../lib/assistant.js';

const callTool = (name, args) => stream([{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: 'tool_calls' }] }, 'data: [DONE]\n\n']);
const sayText = (text) => stream([{ choices: [{ delta: { content: text } }] }, 'data: [DONE]\n\n']);
const acting = (log) => ({
  ...hf,
  planAction: (id, action, args) => {
    if (id !== 'w1') throw new Error('No widget with id');
    return { title: `Pause ad blocking for ${args.minutes} minutes`, detail: 'Pi-hole', run: async () => { log.push(['run', id, action, args]); return 'Paused ad blocking for 5 minutes.'; } };
  },
});
const ollama = { provider: 'openai', model: 'm', baseUrl: 'http://x/v1' };

test('a change runs only after it is approved, and the model hears the result', async () => {
  const log = [];
  const f = fakeFetch([callTool('run_action', { widget_id: 'w1', action: 'pause', minutes: 5 }), sayText('Paused it.')]);
  const emit = collect();
  const confirm = async (plan) => { log.push(['asked', plan.title, plan.detail]); return { ok: true, id: 'a1' }; };
  await answer(ollama, { history: [{ role: 'user', content: 'Pause pihole for 5 minutes' }], system: 's', hf: acting(log), emit, confirm, tools: [...TOOLS, ...ACTION_TOOLS], fetchImpl: f });
  assert.deepEqual(log, [['asked', 'Pause ad blocking for 5 minutes', 'Pi-hole'], ['run', 'w1', 'pause', { minutes: 5 }]]);
  assert.ok(f.calls[0].body.tools.some((t) => t.function.name === 'run_action'));
  assert.match(f.calls[1].body.messages.at(-1).content, /"done":true/);
  assert.deepEqual(emit.events.find((e) => e.t === 'outcome'), { t: 'outcome', id: 'a1', ok: true, message: 'Paused ad blocking for 5 minutes.' });
});

test('a declined change does nothing, and bad requests never reach the person', async () => {
  const log = [];
  const f = fakeFetch([callTool('run_action', { widget_id: 'w1', action: 'pause', minutes: 5 }), sayText('Okay.')]);
  await answer(ollama, { history: ask, system: 's', hf: acting(log), emit: collect(), confirm: async () => ({ ok: false, id: 'a1' }), tools: [...TOOLS, ...ACTION_TOOLS], fetchImpl: f });
  assert.deepEqual(log, []);
  assert.match(f.calls[1].body.messages.at(-1).content, /declined/);

  let asked = 0;
  const g = fakeFetch([callTool('run_action', { widget_id: 'nope', action: 'pause' }), sayText('No such widget.')]);
  await answer(ollama, { history: ask, system: 's', hf: acting(log), emit: collect(), confirm: async () => { asked++; return { ok: true, id: 'x' }; }, tools: [...TOOLS, ...ACTION_TOOLS], fetchImpl: g });
  assert.equal(asked, 0);
  assert.match(g.calls[1].body.messages.at(-1).content, /No widget with id/);
});

test('without someone to approve (not an admin), the change tools are not offered and cannot run', async () => {
  const log = [];
  const f = fakeFetch([callTool('run_action', { widget_id: 'w1', action: 'pause' }), sayText('I can only look.')]);
  await answer(ollama, { history: ask, system: 's', hf: acting(log), emit: collect(), tools: [...TOOLS, ...ACTION_TOOLS], fetchImpl: f });
  assert.equal(f.calls[0].body.tools.some((t) => t.function.name === 'run_action'), false);
  assert.deepEqual(log, []);
  assert.match(f.calls[1].body.messages.at(-1).content, /no tool called run_action/);
  assert.match(systemPrompt({ canAct: false }), /only look/);
  assert.match(systemPrompt({ canAct: true }), /approve it on screen/);
  assert.match(systemPrompt({}), /You are Butler/);
  assert.match(systemPrompt({}), /like a good butler/);
});

test('demo mode walks through an approval with the real plan', async () => {
  const log = [];
  const emit = collect();
  const demoHf = { ...acting(log), widgets: () => [{ id: 'w1', title: 'Pi-hole', actions: [{ id: 'pause' }] }] };
  await demoAnswer({ history: [{ role: 'user', content: 'Pause ads for 5 min' }], hf: demoHf, emit, confirm: async () => ({ ok: true, id: 'd1' }) });
  assert.deepEqual(log, [['run', 'w1', 'pause', { minutes: 5 }]]);
  assert.equal(emit.text(), 'Taken care of.');
});

test('cardsFor: a widget it read shows live, so does the list of apps; errors and searches show nothing', () => {
  assert.deepEqual(cardsFor('read_widget', { id: 'w1' }, { label: 'x', result: '{"title":"Plex"}' }), [{ kind: 'widget', id: 'w1' }]);
  assert.deepEqual(cardsFor('read_widget', { id: 'w1' }, { result: '{"error":"No such widget"}' }), []);
  assert.deepEqual(cardsFor('list_apps', {}, {}), [{ kind: 'apps' }]);
  assert.deepEqual(cardsFor('list_apps', { search: 'son' }, {}), []);
  assert.deepEqual(cardsFor('system_stats', {}, {}), []);
});

test('demo mode answers with the form of address', async () => {
  const emit = collect();
  const demoHf = { ...acting([]), widgets: () => [{ id: 'w1', title: 'Pi-hole', actions: [{ id: 'pause' }] }] };
  await demoAnswer({ history: [{ role: 'user', content: 'Pause ads for 5 min' }], hf: demoHf, emit, confirm: async () => ({ ok: true, id: 'd1' }), address: 'sir' });
  assert.equal(emit.text(), 'Taken care of, sir.');
});
