// Run by hand or in CI on a real Mac: node test/mac-live.js
// Checks that a copy is noticed, and that nothing about it is asked for unless steps are on.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { sample } from '../src/device/sample.js';

const copy = (text) => assert.equal(spawnSync('pbcopy', { input: text }).status, 0);
const look = (steps) => {
  const seen = sample({ timeout: 60_000, steps });
  console.log(seen);
  assert.equal(seen.error, undefined);
  return seen;
};
assert.equal('copies' in look(false), false);
copy('one');
const before = look(true);
assert.equal(look(true).copies, before.copies, 'looking is not copying');
copy('a secret');
const after = look(true);
assert.ok(after.copies > before.copies);
assert.doesNotMatch(JSON.stringify(after), /a secret/);
console.log('A copy is noticed, and its text is not read.');
