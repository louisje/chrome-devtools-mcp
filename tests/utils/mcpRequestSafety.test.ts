// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

import assert from 'node:assert/strict';
import {Buffer} from 'node:buffer';
import {describe, it} from 'node:test';
import sinon from 'sinon';

import type {CallToolResult} from '../../src/third_party/index.js';
import {
  MCP_REQUEST_TIMEOUT_MS,
  MCP_RESPONSE_MAX_BYTES,
  withMcpRequestSafety,
} from '../../src/utils/mcpRequestSafety.js';
import {TaskRunner} from '../../src/utils/TaskRunner.js';

function textResult(text: string): CallToolResult {
  return {content: [{type: 'text', text}]};
}

function run(execute: (signal: AbortSignal) => Promise<CallToolResult>) {
  return withMcpRequestSafety(
    'test_tool',
    new AbortController().signal,
    execute,
  );
}

function assertNotice(result: CallToolResult, message: RegExp): void {
  assert.equal(result.isError, undefined);
  assert.equal(result.structuredContent, undefined);
  assert.equal(result.content?.length, 1);
  const block = result.content?.[0];
  assert.ok(block?.type === 'text');
  assert.match(block.text, message);
}

describe('MCP request safety', () => {
  it('uses the fixed safety limits', () => {
    assert.equal(MCP_REQUEST_TIMEOUT_MS, 50_000);
    assert.equal(MCP_RESPONSE_MAX_BYTES, 51_200);
  });

  it('preserves a successful result and clears the deadline', async () => {
    const clock = sinon.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    const original = {...textResult('ok'), structuredContent: {answer: 42}};
    assert.equal(await run(async () => original), original);
    assert.equal(clock.countTimers(), 0);
  });

  it('preserves ordinary tool errors and thrown failures', async () => {
    const result = {...textResult('ordinary error'), isError: true};
    assert.equal(await run(async () => result), result);
    const error = new Error('browser failure');
    await assert.rejects(
      run(async () => {
        throw error;
      }),
      reason => reason === error,
    );
  });

  it('passes the exact byte boundary and replaces one byte over', async () => {
    const overhead = Buffer.byteLength(JSON.stringify(textResult('')));
    const exact = textResult('x'.repeat(MCP_RESPONSE_MAX_BYTES - overhead));
    assert.equal(
      Buffer.byteLength(JSON.stringify(exact)),
      MCP_RESPONSE_MAX_BYTES,
    );
    assert.equal(await run(async () => exact), exact);
    const oversized = textResult(
      'x'.repeat(MCP_RESPONSE_MAX_BYTES - overhead + 1),
    );
    assertNotice(await run(async () => oversized), /50 KiB.*51201 bytes/);
  });

  it('counts UTF-8 characters and JSON escaping', async () => {
    for (const text of [
      '界'.repeat(17_100),
      '😀'.repeat(12_800),
      '\n'.repeat(26_000),
    ]) {
      const original = textResult(text);
      assert.ok(text.length < MCP_RESPONSE_MAX_BYTES);
      assert.ok(
        Buffer.byteLength(JSON.stringify(original)) > MCP_RESPONSE_MAX_BYTES,
      );
      assertNotice(await run(async () => original), /50 KiB/);
    }
  });

  it('counts all content blocks, images, structured content and metadata', async () => {
    const results: CallToolResult[] = [
      {
        content: [
          {type: 'text', text: 'a'.repeat(30_000)},
          {type: 'text', text: 'b'.repeat(30_000)},
        ],
      },
      {
        content: [
          {
            type: 'image',
            mimeType: 'image/png',
            data: Buffer.alloc(40_000).toString('base64'),
          },
        ],
      },
      {...textResult('small'), structuredContent: {value: 'x'.repeat(52_000)}},
      {...textResult('small'), _meta: {value: 'x'.repeat(52_000)}},
      {...textResult('x'.repeat(52_000)), isError: true},
    ];
    for (const result of results) {
      const replacement = await run(async () => result);
      assertNotice(replacement, /50 KiB/);
      assert.ok(Buffer.byteLength(JSON.stringify(replacement)) < 1024);
      assert.equal(replacement._meta, undefined);
    }
  });

  for (const rejects of [false, true]) {
    it(`ends at 50 seconds, requests cancellation and observes late ${rejects ? 'failure' : 'success'}`, async () => {
      const clock = sinon.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout', 'performance'],
      });
      const work = Promise.withResolvers<CallToolResult>();
      const started = Promise.withResolvers<AbortSignal>();
      const pending = run(signal => {
        started.resolve(signal);
        return work.promise;
      });
      const signal = await started.promise;
      const completed = sinon.spy();
      void pending.then(completed);
      await clock.tickAsync(MCP_REQUEST_TIMEOUT_MS - 1);
      sinon.assert.notCalled(completed);
      assert.equal(signal.aborted, false);
      await clock.tickAsync(1);
      assertNotice(await pending, /50-second safety limit/);
      assert.equal(signal.aborted, true);
      sinon.assert.calledOnceWithExactly(completed, await pending);
      assert.equal(clock.countTimers(), 0);
      if (rejects) {
        work.reject(new Error('late failure'));
      } else {
        work.resolve(textResult('late success'));
      }
      await clock.tickAsync(0);
      sinon.assert.calledOnceWithExactly(completed, await pending);
      assert.equal(
        (await run(async () => textResult('next request'))).isError,
        undefined,
      );
    });
  }

  it('cancels a queued operation without starting it', async () => {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
    const queue = new TaskRunner().createQueue();
    const holder = await queue.scheduleTask();
    const started = sinon.spy();
    const pending = run(async signal => {
      using guard = await queue.scheduleTask(signal);
      started();
      return textResult('unexpected');
    });
    await clock.tickAsync(MCP_REQUEST_TIMEOUT_MS);
    assertNotice(await pending, /50-second safety limit/);
    holder[Symbol.dispose]();
    using probe = await queue.scheduleTask();
    sinon.assert.notCalled(started);
  });

  it('does not release a queue held by unfinished work', async () => {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
    const queue = new TaskRunner().createQueue();
    const started = Promise.withResolvers<void>();
    const late = Promise.withResolvers<void>();
    const pending = run(async signal => {
      using guard = await queue.scheduleTask(signal);
      started.resolve();
      await late.promise;
      return textResult('late');
    });
    await started.promise;
    await clock.tickAsync(MCP_REQUEST_TIMEOUT_MS);
    assertNotice(await pending, /50-second safety limit/);
    const acquired = sinon.spy();
    const probe = queue.scheduleTask().then(guard => {
      acquired();
      return guard;
    });
    await clock.tickAsync(0);
    sinon.assert.notCalled(acquired);
    late.resolve();
    using guard = await probe;
    sinon.assert.calledOnceWithExactly(acquired);
  });

  it('checks elapsed time even if the event loop delays the timer', async () => {
    const now = sinon.stub(performance, 'now').returns(0);
    const result = await run(async () => {
      now.returns(MCP_REQUEST_TIMEOUT_MS + 1);
      return textResult('late synchronous work');
    });
    assertNotice(result, /50-second safety limit/);
  });

  it('preserves client cancellation and clears the watchdog', async () => {
    const clock = sinon.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    const controller = new AbortController();
    const started = Promise.withResolvers<AbortSignal>();
    const pending = withMcpRequestSafety(
      'test_tool',
      controller.signal,
      signal => {
        started.resolve(signal);
        return new Promise(() => {});
      },
    );
    const signal = await started.promise;
    const reason = new Error('client cancelled');
    const rejection = assert.rejects(pending, error => error === reason);
    controller.abort(reason);
    await rejection;
    assert.equal(signal.reason, reason);
    assert.equal(clock.countTimers(), 0);
  });

  it('does not start work for an already cancelled client', async () => {
    const controller = new AbortController();
    const reason = new Error('cancelled before dispatch');
    controller.abort(reason);
    const execute = sinon.stub().resolves(textResult('unexpected'));
    await assert.rejects(
      withMcpRequestSafety('test_tool', controller.signal, execute),
      error => error === reason,
    );
    sinon.assert.notCalled(execute);
  });
});
