/*
 * Copyright Fastly, Inc.
 * Licensed under the MIT license. See LICENSE file for details.
 */

import assert from 'node:assert/strict';
import child_process from 'node:child_process';
import { describe, test } from 'node:test';

import { stopProcessGroup } from '../../build/cli/cli/commands/run-dev-watch.js';

// Starts a shell in its own process group. With ignoreTerm, it ignores
// SIGTERM. Resolves to the child process when the shell is ready: it prints
// "ready" after it sets the trap.
async function startGroup({ ignoreTerm }) {
  const script = `${ignoreTerm ? 'trap "" TERM; ' : ''}echo ready; while :; do sleep 1; done`;
  const child = child_process.spawn('sh', [ '-c', script ], { detached: true, stdio: [ 'ignore', 'pipe', 'ignore' ] });
  await new Promise((resolve, reject) => {
    let output = '';
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output.includes('ready')) {
        resolve();
      }
    });
    child.once('error', reject);
    child.once('exit', () => reject(new Error('The shell stopped before it was ready.')));
  });
  return child;
}

const isGroupRunning = (pgid) => {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('stopProcessGroup()', { skip: process.platform === 'win32' }, () => {
  test('a group that ignores SIGTERM gets a SIGKILL', async () => {
    const child = await startGroup({ ignoreTerm: true });
    assert.equal(await stopProcessGroup(child.pid, 300), true);
    assert.equal(isGroupRunning(child.pid), false);
  });

  test('a group that stops on SIGTERM does not get a SIGKILL', async () => {
    const child = await startGroup({ ignoreTerm: false });
    assert.equal(await stopProcessGroup(child.pid, 5000), false);
    assert.equal(isGroupRunning(child.pid), false);
  });

  test('a group that has stopped is not changed', async () => {
    const child = await startGroup({ ignoreTerm: false });
    const exited = new Promise(resolve => child.once('exit', resolve));
    process.kill(-child.pid, 'SIGKILL');
    await exited;
    assert.equal(await stopProcessGroup(child.pid, 300), false);
  });
});
