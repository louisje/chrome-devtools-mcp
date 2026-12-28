// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

import assert from 'node:assert';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {describe, it} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';

describe('Bun response factory initialization', () => {
  it('loads McpResponse before its SlimMcpResponse subclass', context => {
    const testPath = fileURLToPath(import.meta.url);
    const generated = testPath.includes(
      path.join('out', 'Default', 'gen', 'for_agents', 'tests'),
    );
    const loaderPath = generated
      ? path.resolve(path.dirname(testPath), '../../src/ToolHandler.js')
      : path.resolve(
          path.dirname(testPath),
          '../out/Default/gen/src/ToolHandler.js',
        );
    const loaderUrl = pathToFileURL(loaderPath).href;
    const script = [
      `import {loadResponseFactory} from ${JSON.stringify(loaderUrl)};`,
      'const createResponse = await loadResponseFactory();',
      'const full = createResponse(false, {});',
      'const slim = createResponse(true, {});',
      "if (full.constructor.name !== 'McpResponse' || slim.constructor.name !== 'SlimMcpResponse') process.exit(1);",
    ].join('\n');
    const executable = process.env.BUN_BINARY ?? 'bun';
    const result = spawnSync(executable, ['--eval', script], {
      encoding: 'utf8',
      timeout: 15_000,
    });
    if (result.error?.code === 'ENOENT') {
      context.skip('Bun runtime is not installed');
      return;
    }
    assert.ifError(result.error);
    assert.strictEqual(result.status, 0, result.stderr || result.stdout);
  });
});
