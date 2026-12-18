// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

import {Buffer} from 'node:buffer';

import type {CallToolResult} from '../third_party/index.js';

import {raceWithTimeout} from './raceWithTimeout.js';

export const MCP_REQUEST_TIMEOUT_MS: number = 50_000;
export const MCP_RESPONSE_MAX_BYTES: number = 50 * 1024;

function notice(text: string): CallToolResult {
  return {content: [{type: 'text', text}]};
}

/**
 * Bounds the MCP caller's wait and the serialized tool result. Aborting the
 * derived signal does not release the execution's queue or guarantee that
 * browser-side work stops. Client cancellation and ordinary tool failures
 * retain their existing semantics.
 */
export async function withMcpRequestSafety(
  name: string,
  parentSignal: AbortSignal,
  execute: (signal: AbortSignal) => Promise<CallToolResult>,
): Promise<CallToolResult> {
  parentSignal.throwIfAborted();
  const deadline = performance.now() + MCP_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  const signal = AbortSignal.any([parentSignal, controller.signal]);
  const timeoutError = new Error(
    `Tool "${name}" exceeded the ${MCP_REQUEST_TIMEOUT_MS / 1000}-second safety limit.`,
  );
  const timeoutNotice = (): CallToolResult => {
    controller.abort(timeoutError);
    return notice(
      `${timeoutError.message} This request has ended and cancellation was requested. Underlying work may still be running.`,
    );
  };

  try {
    const result = await raceWithTimeout(
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return execute(signal);
      }),
      {
        timeoutMs: MCP_REQUEST_TIMEOUT_MS,
        createError: () => timeoutError,
        signal: parentSignal,
      },
    );
    parentSignal.throwIfAborted();
    if (performance.now() >= deadline) {
      return timeoutNotice();
    }
    // Count the projected MCP result, including all content blocks, metadata,
    // structured content and base64 data, in bytes rather than characters.
    const bytes = Buffer.byteLength(JSON.stringify(result), 'utf8');
    parentSignal.throwIfAborted();
    // A synchronous formatter or serialization may delay the timer callback.
    if (performance.now() >= deadline) {
      return timeoutNotice();
    }
    if (bytes > MCP_RESPONSE_MAX_BYTES) {
      return notice(
        `Tool "${name}" response exceeded the ${MCP_RESPONSE_MAX_BYTES / 1024} KiB safety limit (${bytes} bytes). The response was omitted. Please narrow the scope of your request or save output to a file if supported.`,
      );
    }
    return result;
  } catch (error) {
    parentSignal.throwIfAborted();
    if (error === timeoutError || performance.now() >= deadline) {
      return timeoutNotice();
    }
    throw error;
  }
}
