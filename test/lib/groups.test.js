import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renameGroup, groupName } from '../../lib/groups.js';

const state = () => ({
  settings: { groupNames: {}, groupOrder: ['Media', 'Tools'], groupFolders: ['Media'], pages: [{ id: 'home', groups: ['Tools'] }, { id: 'tv', groups: ['Media'] }] },
  overrides: { 'docker:a': { group: 'media' }, 'docker:b': { title: 'B' } },
  apps: [{ id: 'manual:1', group: 'Media' }, { id: 'manual:2', group: '' }],
});

test('renaming carries the new name everywhere', () => {
  const s = state();
  assert.deepEqual(renameGroup(s, 'Media', 'Movies & TV'), { name: 'Movies & TV' });
  assert.equal(groupName(s.settings.groupNames, 'Media'), 'Movies & TV'); // future apps found in "Media"
  assert.equal(s.overrides['docker:a'].group, 'Movies & TV');
  assert.equal(s.overrides['docker:b'].group, undefined);
  assert.equal(s.apps[0].group, 'Movies & TV');
  assert.deepEqual(s.settings.groupOrder, ['Movies & TV', 'Tools']);
  assert.deepEqual(s.settings.groupFolders, ['Movies & TV']);
  assert.deepEqual(s.settings.pages[1].groups, ['Movies & TV']);
});

test('renaming twice, and back to the original name', () => {
  const s = state();
  renameGroup(s, 'Media', 'Movies');
  renameGroup(s, 'Movies', 'Film');
  assert.equal(groupName(s.settings.groupNames, 'Media'), 'Film');
  renameGroup(s, 'Film', 'Media');
  assert.equal(groupName(s.settings.groupNames, 'Media'), 'Media');
  assert.equal(Object.keys(s.settings.groupNames).includes('media'), false);
});

test('renaming to an existing group merges them, on the target page', () => {
  const s = state();
  renameGroup(s, 'Media', 'tools');
  assert.deepEqual(s.settings.groupOrder, ['tools']);
  assert.deepEqual(s.settings.pages[0].groups, ['Tools']);
  assert.deepEqual(s.settings.pages[1].groups, []);
});

test('the default group of your own links can be renamed', () => {
  const s = state();
  renameGroup(s, 'Links', 'Bookmarks');
  assert.equal(s.apps[1].group, 'Bookmarks');
  assert.equal(groupName(s.settings.groupNames, 'Links'), 'Bookmarks');
});

test('needs a name', () => {
  assert.ok(renameGroup(state(), 'Media', '  ').error);
  assert.ok(renameGroup(state(), '', 'X').error);
});

test('a group keeps its width when renamed', () => {
  const s = state();
  s.settings.groupSizes = { media: 3 };
  renameGroup(s, 'Media', 'Movies');
  assert.deepEqual(s.settings.groupSizes, { movies: 3 });
});
