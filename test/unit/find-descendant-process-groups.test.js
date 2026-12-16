/*
 * Copyright Fastly, Inc.
 * Licensed under the MIT license. See LICENSE file for details.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { findDescendantProcessGroups } from '../e2e/helpers.js';

// pid ppid pgid
const PS = `
    1     0     1
  100     1   100
  200   100   100
  300   200   300
  400   300   300
  500   400   500
  600     1   600
  700   600   600
`;

describe('findDescendantProcessGroups', () => {
  test('returns the groups of the descendants, not the group of the process', () => {
    assert.deepEqual(findDescendantProcessGroups(PS, 100).sort(), [ 300, 500 ]);
  });

  test('does not return the groups of other processes', () => {
    assert.deepEqual(findDescendantProcessGroups(PS, 600), []);
  });

  test('returns an empty list for a process that is not in the output', () => {
    assert.deepEqual(findDescendantProcessGroups(PS, 999), []);
    assert.deepEqual(findDescendantProcessGroups('', 100), []);
  });
});
