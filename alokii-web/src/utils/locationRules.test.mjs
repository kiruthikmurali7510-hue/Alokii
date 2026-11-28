// Run with:  node locationRules.test.mjs
// Guards the landmark rule so it cannot be changed or lost silently during migration.
import assert from 'node:assert/strict';
import { landmarkPolicy, LANDMARK_REQUIRED_FROM_M, TOO_VAGUE_M } from './locationRules.js';

assert.equal(LANDMARK_REQUIRED_FROM_M, 50, 'rule: 50 m is the compulsory threshold');
assert.equal(TOO_VAGUE_M, 200, 'rule: worse than 200 m counts as no location');

assert.equal(landmarkPolicy(0), 'optional');
assert.equal(landmarkPolicy(8), 'optional');
assert.equal(landmarkPolicy(49.9), 'optional');   // below 50 m -> optional
assert.equal(landmarkPolicy(50), 'required');     // 50 m exactly -> compulsory
assert.equal(landmarkPolicy(80), 'required');
assert.equal(landmarkPolicy(150), 'required');
assert.equal(landmarkPolicy(200), 'required');
assert.equal(landmarkPolicy(201), 'required');    // too vague -> compulsory
assert.equal(landmarkPolicy(null), 'required');   // no coordinates
assert.equal(landmarkPolicy(undefined), 'required');
assert.equal(landmarkPolicy(NaN), 'required');
console.log('landmark rule: all checks passed');
