/**
 * Append-only JSONL LLM audit handler for local / single-node deployments.
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { LlmAuditHandler, LlmCallAuditEntry } from '@the-lattice-way/core';

export interface LocalLlmAuditHandlerOptions {
  dataDir: string;
  /** Default: 'llm-calls.jsonl'. */
  filename?: string;
}

export class LocalLlmAuditHandler implements LlmAuditHandler {
  private readonly filePath: string;

  constructor(opts: LocalLlmAuditHandlerOptions) {
    this.filePath = path.join(opts.dataDir, opts.filename ?? 'llm-calls.jsonl');
  }

  async record(entry: LlmCallAuditEntry): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const line = JSON.stringify({
      ...entry,
      createdAt: entry.createdAt.toISOString(),
    });
    await fs.appendFile(this.filePath, line + '\n', 'utf8');
  }
}
