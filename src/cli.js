// Checks every tracked keyword in every project. Run it from cron for daily rank history.
// Safe to run while the app is open; refresh the page to see the new ranks.
import { fileURLToPath } from 'node:url';
import * as sources from './sources.js';
import { createEngine } from './engine.js';
import { createStore } from './store.js';
import { runChecks } from './checks.js';

const store = createStore(process.env.RANKPILOT_DATA || fileURLToPath(new URL('../data', import.meta.url)));
const engine = createEngine(sources); let failed = 0;
for (const p of store.projects()) {
  const terms = p.keywords.filter((k) => k.tracked).map((k) => k.term);
  if (!terms.length) continue;
  console.log(`\n${p.name} (${p.platform}, ${p.country})`);
  try {
    const r = await runChecks(store, engine, p.id, (x) => { if (x.type === 'warning') console.log(`  ${x.message}`); });
    for (const x of r) { if (x.error) failed++; console.log(`  ${(x.error ? 'error' : x.rank ? '#' + x.rank : `>${x.checked}`).padEnd(7)} ${x.term}${x.error ? '  ' + x.error : ''}`); }
  } catch (e) { failed++; console.log(`  ${e.message}`); }
}
process.exitCode = failed ? 1 : 0;
