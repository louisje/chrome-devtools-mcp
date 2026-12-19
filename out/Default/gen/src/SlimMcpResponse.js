// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.
import { McpResponse } from './McpResponse.js';
export class SlimMcpResponse extends McpResponse {
    async handle(_context) {
        const error = this.error;
        const responseText = error
            ? [...this.responseLines, `Error: ${error.message}`].join('\n')
            : this.responseLines.join('\n');
        const text = {
            type: 'text',
            text: responseText,
        };
        return {
            content: [text],
            structuredContent: text,
        };
    }
}
//# sourceMappingURL=SlimMcpResponse.js.map