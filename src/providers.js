// The built-in data sources, and which one is used for each job.
const key = (id, label = 'API key') => ({ id, label, secret: true }); const DFS = [{ id: 'dfsLogin', label: 'API login' }, { id: 'dfsPassword', label: 'API password', secret: true }];
export const JOBS = {
  rank: { title: 'Google rankings', text: 'Used for website ranks, difficulty, competitors, markets and link opportunities. App stores need no source.', pick: 'one' },
  volume: { title: 'Search volume and CPC', text: 'Without one, demand is estimated from autocomplete.', pick: 'one' },
  ai: { title: 'AI assistants', text: 'Asks your questions and records who gets recommended. Choose as many as you like. You can also paste answers for free.', pick: 'many' },
  links: { title: 'Competitor backlinks', text: 'Used to compare who links to you and to competitors. Link checks and imports need no source.', pick: 'one' }
};
export const PROVIDERS = [
  { id: 'serper', job: 'rank', name: 'Serper', site: 'https://serper.dev', cost: 'Free searches at sign-up, then prepaid', fields: [key('serperKey')] },
  { id: 'serpapi', job: 'rank', name: 'SerpApi', site: 'https://serpapi.com', cost: 'Free monthly allowance, then a subscription', fields: [key('serpapiKey')] },
  { id: 'dataforseo', job: 'rank', name: 'DataForSEO', site: 'https://dataforseo.com', cost: 'Prepaid, charged per search', fields: DFS },
  { id: 'dataforseo', job: 'volume', name: 'DataForSEO', site: 'https://dataforseo.com', cost: 'Prepaid, one charge per research run', fields: DFS },
  { id: 'gemini', job: 'ai', name: 'Gemini', site: 'https://aistudio.google.com/apikey', cost: 'Needs a project with billing on', fields: [key('geminiKey'), { id: 'geminiModel', label: 'Model', fallback: 'gemini-flash-latest' }] },
  { id: 'openai', job: 'ai', name: 'ChatGPT models (OpenAI)', site: 'https://platform.openai.com/api-keys', cost: 'Paid per question', fields: [key('openaiKey'), { id: 'openaiModel', label: 'Model', fallback: 'gpt-6.3-astra' }] },
  { id: 'claude', job: 'ai', name: 'Claude', site: 'https://platform.claude.com', cost: 'Paid per question', fields: [key('claudeKey'), { id: 'claudeModel', label: 'Model', fallback: 'claude-haiku-5-5' }] },
  { id: 'perplexity', job: 'ai', name: 'Perplexity', site: 'https://www.perplexity.ai/account/api', cost: 'Paid per question', fields: [key('perplexityKey'), { id: 'perplexityModel', label: 'Model', fallback: 'sonar' }] },
  { id: 'dataforseo', job: 'links', name: 'DataForSEO', site: 'https://dataforseo.com', cost: 'Prepaid, charged per site', fields: DFS }
];
const ENV = { serperKey: 'SERPER_API_KEY', serpapiKey: 'SERPAPI_API_KEY', geminiKey: 'GEMINI_API_KEY', openaiKey: 'OPENAI_API_KEY', claudeKey: 'ANTHROPIC_API_KEY', perplexityKey: 'PERPLEXITY_API_KEY' };
export const FIELDS = [...new Set(PROVIDERS.flatMap((p) => p.fields.map((f) => f.id)))];
const TYPE_JOB = { results: 'rank', volume: 'volume', ai: 'ai' };

/** Turns saved settings into what the engine needs: every key, and the source to use for each job. */
export function resolve (st = {}) {
  const c = { custom: st.custom || [] };
  // AI keys found in the environment are not used by themselves, because they were probably set for something else.
  for (const f of PROVIDERS.flatMap((p) => p.fields)) c[f.id] = st[f.id] || (st[f.id] === undefined && ['serperKey', 'serpapiKey'].includes(f.id) && process.env[ENV[f.id]]) || f.fallback || '';
  const ready = (job) => [...PROVIDERS.filter((p) => p.job === job && p.fields.every((f) => c[f.id])).map((p) => ({ id: p.id, name: p.name })), ...c.custom.filter((s) => TYPE_JOB[s.type] === job).map((s) => ({ id: `custom:${s.id}`, name: s.name }))];
  const use = st.use || {}; const one = (job) => { const l = ready(job); return use[job] === 'none' ? null : l.find((x) => x.id === use[job]) || l[0] || null; };
  c.rank = one('rank'); c.volume = one('volume'); c.links = one('links'); c.ready = Object.fromEntries(Object.keys(JOBS).map((j) => [j, ready(j)]));
  c.engines = ready('ai').filter((x) => !(use.aiOff || []).includes(x.id));
  return c;
}
/** What the screens may see. Keys are never included. */
export function describe (st) {
  const c = resolve(st);
  return {
    jobs: Object.entries(JOBS).map(([id, j]) => ({ id, ...j, active: j.pick === 'many' ? c.engines.map((e) => e.id) : c[id]?.id || null, providers: PROVIDERS.filter((p) => p.job === id).map((p) => ({ id: p.id, name: p.name, site: p.site, cost: p.cost, ready: c.ready[id].some((x) => x.id === p.id), fields: p.fields.map((f) => ({ ...f, saved: !!(f.secret ? c[f.id] : st[f.id]), value: f.secret ? undefined : st[f.id] || f.fallback || '' })) })), custom: c.custom.filter((s) => TYPE_JOB[s.type] === id).map((s) => ({ id: `custom:${s.id}`, name: s.name })) })),
    custom: c.custom.map(({ key: k, ...s }) => ({ ...s, hasKey: !!k }))
  };
}
