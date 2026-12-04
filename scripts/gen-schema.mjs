// Generates schemas/truespec.config.schema.json from the Zod schema (single source of truth).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { configSchema } from '@truespec/core';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'schemas', 'truespec.config.schema.json');
const schema = z.toJSONSchema(configSchema, { io: 'input', unrepresentable: 'any' });
schema.title = 'TrueSpec configuration';
fs.writeFileSync(out, JSON.stringify(schema, null, 2) + '\n');
console.log(`Wrote ${path.relative(process.cwd(), out)}`);
