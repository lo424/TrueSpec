import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Isolate KiroProof's per-user state (~/.kiroproof) so tests never touch the developer's real registry.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kiroproof-test-home-'));

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    env: { KIROPROOF_HOME: home },
  },
});
