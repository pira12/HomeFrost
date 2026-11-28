import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHttp } from '../helpers/fake-http.js';
import { parseFeed, plain } from '../../lib/widgets/feed.js';
import { parseEvents, expand, parseDate, occurrences } from '../../lib/widgets/ical.js';
import rss from '../../lib/widgets/types/rss.js';
import calendar from '../../lib/widgets/types/calendar.js';
import notes from '../../lib/widgets/types/notes.js';
import customApi from '../../lib/widgets/types/custom-api.js';

const DAY = 86400000;

// ---------- feeds ----------
test('feed: RSS 2.0 with CDATA, entities and relative links', () => {
  const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>My &amp; Blog</title>
    <item><title><![CDATA[Hello <b>world</b>]]></title><link>/posts/1</link><pubDate>Fri, 27 Nov 2026 10:00:00 GMT</pubDate></item>
    <item><title>Caf&#233; &#x2014; news</title><guid isPermaLink="true">https://x.test/2</guid></item>
    <item><title>javascript link</title><link>javascript:alert(1)</link></item>
  </channel></rss>`;
  const f = parseFeed(xml, 'https://x.test/feed');
  assert.equal(f.title, 'My & Blog');
  assert.deepEqual(f.items[0], { title: 'Hello world', link: 'https://x.test/posts/1', date: '2026-11-27T10:00:00.000Z' });
  assert.equal(f.items[1].title, 'Café — news');
  assert.equal(f.items[1].link, 'https://x.test/2');
  assert.equal(f.items[2].link, '');
});

test('feed: Atom picks the alternate link and published date; JSON Feed works', () => {
  const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Atomic</title>
    <entry><title type="html">A &lt;i&gt;post&lt;/i&gt;</title><link rel="self" href="https://a.test/self"/><link rel="alternate" href="https://a.test/post"/><published>2026-11-20T08:00:00Z</published></entry></feed>`;
  const a = parseFeed(atom);
  assert.deepEqual(a.items[0], { title: 'A post', link: 'https://a.test/post', date: '2026-11-20T08:00:00.000Z' });
  const j = parseFeed(JSON.stringify({ version: 'https://jsonfeed.org/version/1.1', title: 'J', items: [{ title: 'One', url: 'https://j.test/1', date_published: '2026-11-21T00:00:00Z' }] }));
  assert.equal(j.items[0].link, 'https://j.test/1');
  assert.throws(() => parseFeed('<html><body>hi</body></html>'), /Not an RSS/);
  assert.equal(plain('&lt;script&gt;x&lt;/script&gt; y'), 'x y');
});

test('rss widget: merges feeds newest first, survives one failing feed', async () => {
  const http = fakeHttp({
    'GET /a.xml': { data: '<rss><channel><title>A</title><item><title>old</title><pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate></item></channel></rss>' },
    'GET /b.xml': { data: '<feed><title>B</title><entry><title>new</title><updated>2026-01-01T00:00:00Z</updated></entry></feed>' },
  });
  const r = await rss.fetch({ config: { feeds: [{ url: 'http://h/a.xml' }, { url: 'http://h/b.xml', label: 'Bee' }, { url: 'http://h/missing.xml' }], limit: 5, showSource: true }, http });
  assert.deepEqual(r.data.items.map((i) => [i.title, i.source]), [['new', 'Bee'], ['old', 'A']]);
  assert.equal(r.data.failed, 1);
  assert.equal(http.calls[0].maxBytes, 3 * 1024 * 1024);
  await assert.rejects(rss.fetch({ config: { feeds: [{ url: 'http://h/missing.xml' }] }, http }), /Not found/);
  assert.deepEqual(rss.validate({ feeds: [] }), ['Add at least one feed']);
});

// ---------- iCal ----------
const ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VTIMEZONE
TZID:Europe/Amsterdam
END:VTIMEZONE
BEGIN:VEVENT
UID:one
SUMMARY:Dentist\\, checkup
DTSTART;TZID=Europe/Amsterdam:20261201T093000
DTEND;TZID=Europe/Amsterdam:20261201T100000
LOCATION:Main St
BEGIN:VALARM
SUMMARY:ignored alarm
END:VALARM
END:VEVENT
BEGIN:VEVENT
UID:allday
SUMMARY:Holiday
DTSTART;VALUE=DATE:20261225
DTEND;VALUE=DATE:20261226
END:VEVENT
BEGIN:VEVENT
UID:weekly
SUMMARY:Bins out
DTSTART:20261102T180000Z
DURATION:PT1H
RRULE:FREQ=WEEKLY;BYDAY=MO,TH;UNTIL=20261231T000000Z
EXDATE:20261203T180000Z
END:VEVENT
BEGIN:VEVENT
UID:weekly
RECURRENCE-ID:20261207T180000Z
SUMMARY:Bins out (moved)
DTSTART:20261208T180000Z
DTEND:20261208T190000Z
END:VEVENT
BEGIN:VEVENT
UID:gone
STATUS:CANCELLED
SUMMARY:Cancelled
DTSTART:20261201T120000Z
END:VEVENT
END:VCALENDAR`;

test('ical: time zones, all-day, escaping, alarms ignored', () => {
  const ev = parseEvents(ICS);
  assert.equal(ev.length, 5);
  assert.equal(ev[0].summary, 'Dentist, checkup');
  assert.equal(new Date(ev[0].start).toISOString(), '2026-12-01T08:30:00.000Z'); // CET = UTC+1
  assert.deepEqual(parseDate('20260701T120000', { TZID: 'Europe/Amsterdam' }), { t: Date.UTC(2026, 6, 1, 10), allDay: false }); // CEST
  assert.deepEqual(parseDate('20261225', { VALUE: 'DATE' }), { t: Date.UTC(2026, 11, 25), allDay: true });
});

test('ical: weekly rule with BYDAY, UNTIL, EXDATE and a moved instance; cancelled skipped', () => {
  const from = Date.UTC(2026, 11, 1);
  const to = Date.UTC(2026, 11, 15);
  const list = expand(parseEvents(ICS), from, to);
  const bins = list.filter((e) => e.title.startsWith('Bins')).map((e) => `${new Date(e.start).toISOString().slice(0, 10)} ${e.title}`);
  // Mondays and Thursdays: Dec 3 excluded, Dec 7 moved to Dec 8
  assert.deepEqual(bins, ['2026-12-08 Bins out (moved)', '2026-12-10 Bins out', '2026-12-14 Bins out']);
  assert.ok(!list.some((e) => e.title === 'Cancelled'));
  assert.ok(list.some((e) => e.title === 'Dentist, checkup'));
});

test('ical: daily COUNT, monthly skips missing days', () => {
  const daily = { start: Date.UTC(2026, 0, 1, 9), rrule: 'FREQ=DAILY;COUNT=3', exdates: [] };
  assert.equal(occurrences(daily, Date.UTC(2025, 0, 1), Date.UTC(2027, 0, 1)).length, 3);
  const monthly = { start: Date.UTC(2026, 0, 31, 9), rrule: 'FREQ=MONTHLY;COUNT=4', exdates: [] };
  assert.deepEqual(occurrences(monthly, Date.UTC(2025, 0, 1), Date.UTC(2028, 0, 1)).map((t) => new Date(t).toISOString().slice(5, 10)), ['01-31', '03-31', '05-31', '07-31']);
});

test('calendar widget: iCal plus Sonarr/Radarr, keys per source, failures reported', async () => {
  const now = new Date();
  const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');
  const tomorrow = new Date(now.getTime() + DAY);
  const ics = `BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Party\nDTSTART;VALUE=DATE:${ymd(tomorrow)}\nEND:VEVENT\nEND:VCALENDAR`;
  const http = fakeHttp({
    'GET /cal.ics': { data: ics },
    'GET /api/v3/calendar': ({ url, headers, auth }) => {
      if (auth?.value !== 'SK') return { status: 401 };
      return { data: url.includes('sonarr') ? [{ series: { title: 'Andor' }, seasonNumber: 2, episodeNumber: 7, title: 'Harvest', airDateUtc: new Date(now.getTime() + 2 * DAY).toISOString() }] : [] };
    },
  });
  const config = { days: 14, sources: [
    { name: 'Home', kind: 'ical', url: 'http://h/cal.ics' },
    { name: 'TV', kind: 'sonarr', url: 'http://sonarr' },
    { name: 'Films', kind: 'radarr', url: 'http://radarr' },
  ] };
  const r = await calendar.fetch({ view: 'agenda', config, secrets: { sources: { TV: 'SK', Films: 'WRONG' } }, http });
  assert.deepEqual(r.data.events.map((e) => [e.title, e.source, e.allDay]), [['Party', 'Home', true], ['Andor', 'TV', false]]);
  assert.equal(r.data.events[1].sub, 'S02E07 · Harvest');
  assert.deepEqual(r.data.failed, ['Films']);
  assert.deepEqual(calendar.validate({ sources: [] }), ['Add at least one calendar']);
});

// ---------- notes ----------
test('notes: local data from HomeFrost, open to-dos as badge', () => {
  const services = { notes: (id) => (id === 'w1' ? { text: 'hello', items: [{ id: 'a', text: 'x', done: false }, { id: 'b', text: 'y', done: true }] } : null) };
  assert.deepEqual(notes.local({ widgetId: 'w1', view: 'todo', services }), { data: { items: [{ id: 'a', text: 'x', done: false }, { id: 'b', text: 'y', done: true }], view: 'todo' }, badge: 1 });
  assert.deepEqual(notes.local({ widgetId: 'w1', view: 'note', services }).data, { text: 'hello', view: 'note' });
  assert.deepEqual(notes.local({ widgetId: 'none', view: 'todo', services }).data.items, []);
});

// ---------- custom API: extra requests ----------
test('custom api: @name paths read extra requests; headers only go to the same origin', async () => {
  const http = fakeHttp({ 'GET /main': { data: { a: 1 } }, 'GET /more': { data: { b: { c: [5, 6] } } }, 'GET /far': { data: { d: 9 } } });
  const config = {
    url: 'http://h/main', method: 'GET', headers: [{ name: 'X-Key' }],
    extra: [{ name: 'more', url: 'http://h/more' }, { name: 'far', url: 'http://other/far' }],
    values: [{ label: 'a', path: 'a', format: 'number' }, { label: 'c', path: '@more.b.c[1]', format: 'number' }, { label: 'n', path: '@more.b.c.length', format: 'number' }, { label: 'd', path: '@FAR.d', format: 'number' }, { label: 'x', path: '@nope.x', format: 'number' }],
  };
  const r = await customApi.fetch({ view: 'values', config, secrets: { headers: { 'X-Key': 'SECRET' } }, http });
  assert.deepEqual(r.data.values.map((v) => v.value), [1, 6, 2, 9, null]);
  assert.equal(http.calls.find((c) => c.url === 'http://h/more').headers['X-Key'], 'SECRET');
  assert.deepEqual(http.calls.find((c) => c.url === 'http://other/far').headers, {});
  const list = await customApi.fetch({ view: 'list', config: { ...config, listPath: '@more.b.c' }, secrets: {}, http });
  assert.deepEqual(list.data.rows.map((x) => x.title), ['5', '6']);
  assert.ok(customApi.validate({ extra: [{ name: 'ok' }, { name: 'OK' }] }).some((e) => /unique/.test(e)));
});

// ---------- hostile input stays fast (the server has one thread: a slow parser would freeze it) ----------
const fast = (fn, ms = 1500) => { const t = performance.now(); try { fn(); } catch { /* errors are fine */ } return performance.now() - t < ms; };

test('feed parser stays linear on unclosed tags, comments and huge items', () => {
  const n = 100000;
  assert.ok(fast(() => parseFeed('<rss><channel>' + '<item>x'.repeat(n))));
  assert.ok(fast(() => parseFeed('<feed>' + '<entry>x'.repeat(n))));
  assert.ok(fast(() => parseFeed('<rss>' + '<!--x'.repeat(n))));
  assert.ok(fast(() => parseFeed('<rss><channel><item><title>' + '<![CDATA['.repeat(n) + '</title></item></channel></rss>')));
  // a missing closing tag ends the list instead of eating the rest
  assert.equal(parseFeed('<rss><channel><item><title>a</title></item><item><title>b</title>').items.length, 1);
});

test('ical reader stays fast on hostile lines and on thousands of old recurring events', () => {
  assert.ok(fast(() => parseEvents('BEGIN:VCALENDAR\nX;A="' + '":"'.repeat(300000) + '\nEND:VCALENDAR')));
  const many = 'BEGIN:VCALENDAR\n' + 'BEGIN:VEVENT\nSUMMARY:x\nDTSTART:19000101T090000Z\nRRULE:FREQ=DAILY\nEND:VEVENT\n'.repeat(5000) + 'END:VCALENDAR';
  assert.ok(fast(() => expand(parseEvents(many), Date.UTC(2026, 10, 1), Date.UTC(2026, 11, 1))));
  // quoted colons in parameters don't end the name
  assert.equal(parseEvents('BEGIN:VEVENT\nDTSTART;X-A="a:b":20260101T100000Z\nSUMMARY:q\nEND:VEVENT')[0].start, Date.UTC(2026, 0, 1, 10));
});

test('ical: skipping ahead in old recurring events gives the same dates', () => {
  const from = Date.UTC(2026, 10, 1), to = Date.UTC(2026, 11, 1);
  const iso = (list) => list.map((t) => new Date(t).toISOString());
  const daily = { start: Date.UTC(1990, 0, 1, 8), rrule: 'FREQ=DAILY;INTERVAL=3', exdates: [] };
  const got = occurrences(daily, from, to);
  assert.ok(got.length >= 9 && got.length <= 11);
  for (const t of got) assert.equal(Math.round((t - daily.start) / 86400000) % 3, 0);
  const weekly = { start: Date.UTC(2001, 0, 1, 18), rrule: 'FREQ=WEEKLY;BYDAY=MO,FR', exdates: [] };
  assert.deepEqual(iso(occurrences(weekly, from, to)).map((s) => new Date(s).getUTCDay()).filter((d, i, a) => a.indexOf(d) === i).sort(), [1, 5]);
  const monthly = { start: Date.UTC(1995, 0, 15, 12), rrule: 'FREQ=MONTHLY', exdates: [] };
  assert.deepEqual(iso(occurrences(monthly, from, to)), ['2026-11-15T12:00:00.000Z']);
  const yearly = { start: Date.UTC(1980, 10, 20), rrule: 'FREQ=YEARLY', exdates: [] };
  assert.deepEqual(iso(occurrences(yearly, from, to)), ['2026-11-20T00:00:00.000Z']);
});
