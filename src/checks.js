// The regular check: ranks for tracked keywords, then changes to competitors' listings.
import { today } from './engine.js';
export async function runChecks (store, engine, id, emit = () => {}) {
  const p = store.get(id); const cfg = store.config();
  const r = await engine.checkRanks(p, cfg, p.keywords.filter((k) => k.tracked).map((k) => k.term), emit);
  store.addRanks(id, r);
  const seen = await engine.watch(p, cfg);
  store.addSnapshots(id, seen.pages, today());
  if (seen.failed.length) emit({ type: 'warning', message: `Could not check these competitors for changes: ${seen.failed.join(', ')}` });
  return r;
}
