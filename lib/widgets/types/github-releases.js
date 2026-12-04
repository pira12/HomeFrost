// GitHub releases: the newest release of the projects you follow, newest first. A token is optional
// (without one GitHub allows 60 requests an hour, so this checks at most once every 15 minutes).
import { WidgetError } from '../http.js';

const MAX_REPOS = 15;
const REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const repoOf = (v) => String(v ?? '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$|\/+$/g, '');

export default {
  id: 'github-releases',
  name: 'GitHub releases',
  category: 'Other',
  icon: 'github',
  description: 'The latest release of the projects you follow on GitHub.',
  fields: [
    { key: 'repos', label: 'Repositories', type: 'list', addLabel: 'Add repository', help: 'Up to 15, as owner/name (for example jellyfin/jellyfin).', itemFields: [
      { key: 'repo', label: 'Repository', type: 'text', required: true, placeholder: 'owner/name' },
    ] },
    { key: 'prereleases', label: 'Include pre-releases', type: 'boolean', default: false },
    { key: 'token', label: 'GitHub token', type: 'secret', help: 'Optional. A fine-grained token with no permissions raises GitHub\'s limit from 60 to 5000 requests an hour.' },
  ],
  validate(config) {
    const list = Array.isArray(config.repos) ? config.repos : [];
    if (!list.length) return ['Add at least one repository'];
    if (list.length > MAX_REPOS) return [`You can add at most ${MAX_REPOS} repositories`];
    const bad = list.map((r) => repoOf(r?.repo)).filter((r) => !REPO.test(r));
    return bad.length ? [`Not a repository: ${bad[0] || '(empty)'}. Use owner/name`] : [];
  },
  views: { releases: 'Releases' },
  sizes: ['small', 'medium', 'large'],
  interval: 3600,
  minInterval: 900,
  async fetch({ config, secrets, http }) {
    const repos = (Array.isArray(config.repos) ? config.repos : []).map((r) => repoOf(r?.repo)).filter((r) => REPO.test(r)).slice(0, MAX_REPOS);
    const headers = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };
    const auth = secrets.token ? { type: 'bearer', token: secrets.token } : undefined;
    const results = await Promise.allSettled(repos.map(async (repo) => {
      const list = (await http.get(`https://api.github.com/repos/${repo}/releases?per_page=${config.prereleases ? 3 : 10}`, { headers, auth })).data;
      if (!Array.isArray(list)) throw new WidgetError('GitHub returned unexpected data');
      const r = list.find((x) => x && !x.draft && (config.prereleases || !x.prerelease));
      if (!r) return null;
      return {
        repo, name: repo.split('/')[1], tag: String(r.tag_name || r.name || '').slice(0, 60), prerelease: !!r.prerelease,
        date: String(r.published_at || r.created_at || ''), link: /^https:\/\/github\.com\//.test(String(r.html_url)) ? String(r.html_url) : `https://github.com/${repo}/releases`,
      };
    }));
    const ok = results.filter((r) => r.status === 'fulfilled');
    if (!ok.length && results.length) {
      const e = results[0].reason;
      if (e?.status === 403 || e?.status === 429) throw new WidgetError('GitHub\'s rate limit was reached. Add a token, or wait an hour', { status: e.status });
      throw e instanceof WidgetError ? e : new WidgetError('Could not reach GitHub');
    }
    const items = ok.map((r) => r.value).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
    return { data: { items, failed: results.length - ok.length } };
  },
  demo() {
    const ago = (d) => new Date(Date.now() - d * 86400e3).toISOString();
    return { failed: 0, items: [
      { repo: 'immich-app/immich', name: 'immich', tag: 'v2.3.0', prerelease: false, date: ago(1), link: 'https://github.com/immich-app/immich/releases' },
      { repo: 'jellyfin/jellyfin', name: 'jellyfin', tag: 'v10.11.2', prerelease: false, date: ago(4), link: 'https://github.com/jellyfin/jellyfin/releases' },
      { repo: 'home-assistant/core', name: 'core', tag: '2026.12.0', prerelease: false, date: ago(6), link: 'https://github.com/home-assistant/core/releases' },
      { repo: 'traefik/traefik', name: 'traefik', tag: 'v3.6.1', prerelease: false, date: ago(13), link: 'https://github.com/traefik/traefik/releases' },
    ] };
  },
};
