// Switches the example app between the intentionally broken demo store and the reference store.
//   node scripts/demo.mjs break   → installs examples/student-dashboard/demo/store.buggy.js (INTENTIONAL BUGS)
//   node scripts/demo.mjs fix     → restores the reference implementation (use if you are not fixing it with Kiro)
//   node scripts/demo.mjs status
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples', 'student-dashboard');
const live = path.join(root, 'public', 'js', 'store.js');
const buggy = path.join(root, 'demo', 'store.buggy.js');
const reference = path.join(root, 'demo', 'store.reference.js');
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const cmd = process.argv[2];

const state = () => (read(live) === read(reference) ? 'reference (correct)' : read(live) === read(buggy) ? 'BROKEN demo' : 'modified (neither reference nor broken demo)');

if (cmd === 'break') {
  fs.copyFileSync(buggy, live);
  console.log('Installed the INTENTIONALLY BROKEN store into examples/student-dashboard/public/js/store.js');
  console.log('Expected KiroProof failures: TEST-003 (whitespace title), TEST-007 and TEST-008 (persistence).');
} else if (cmd === 'fix') {
  fs.copyFileSync(reference, live);
  console.log('Restored the reference store implementation.');
} else if (cmd === 'status') {
  console.log(`store.js is: ${state()}`);
} else {
  console.error('Usage: node scripts/demo.mjs <break|fix|status>');
  process.exit(2);
}
