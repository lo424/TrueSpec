import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { exampleDir, repoRoot } from '../helpers.js';

// Exercises the exact transport Kiro uses: a child process speaking MCP over stdio.
describe('kiroproof mcp (stdio process)', () => {
  it('starts, lists tools and answers a read-only tool call', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.join(repoRoot, 'packages', 'cli', 'dist', 'index.js'), 'mcp', '--project', exampleDir, '--no-registry'],
      env: { ...process.env } as Record<string, string>,
      stderr: 'pipe',
    });
    const client = new Client({ name: 'kiroproof-test', version: '1.0.0' });
    await client.connect(transport);
    try {
      expect(client.getServerVersion()?.name).toBe('kiroproof');
      expect(client.getInstructions()).toMatch(/run_verification/);
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(8);
      const r = (await client.callTool({ name: 'list_requirements', arguments: {} })) as { content: { text: string }[]; isError?: boolean };
      expect(r.isError).toBeFalsy();
      expect(r.content[0]!.text).toContain('REQ-006');
      const res = await client.listResources();
      expect(res.resources[0]!.uri).toMatch(/^kiroproof:\/\/projects\/[0-9a-f]{12}\/latest-report$/);
    } finally {
      await client.close();
    }
  });
});
