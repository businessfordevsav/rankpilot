/** True when robots.txt blocks the whole site for this crawler, by its own group or the "*" group. */
export function blocksEverything (txt, agent = 'googlebot') {
  const groups = []; let g = null; let inAgents = false;
  for (const raw of String(txt || '').split('\n')) {
    const m = raw.replace(/#.*/, '').match(/^\s*(user-agent|disallow|allow)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const k = m[1].toLowerCase();
    if (k === 'user-agent') {
      if (!inAgents) { g = { agents: [], rules: [] }; groups.push(g); }
      g.agents.push(m[2].toLowerCase()); inAgents = true;
    } else { inAgents = false; g?.rules.push([k, m[2]]); }
  }
  const own = groups.filter((x) => x.agents.includes(agent.toLowerCase()));
  const rules = (own.length ? own : groups.filter((x) => x.agents.includes('*'))).flatMap((x) => x.rules);
  return rules.some(([k, v]) => k === 'disallow' && (v === '/' || v === '/*')) && !rules.some(([k, v]) => k === 'allow' && (v === '/' || v === '/*'));
}
