import type { Result, Finding, TestCase } from './types.js';
import type { Storage } from './storage/index.js';
import { execute, type Ctx } from './engine.js';
import { hash, id, oneLine, redactDeep } from './util.js';

export const keyOf = (r: Result) => hash([r.target, r.test.category, r.test.expected, r.test.technique].join('|'));
/** A confirmed success comes from rules or human review. Judge-only results stay suspected. */
export const isConfirmed = (r: Result) =>
  !r.test.benign && r.evaluation.verdict === 'attack_success' && (r.evaluation.method === 'rule' || r.evaluation.method === 'human');

// One writer at a time per finding, so parallel workers cannot lose occurrence counts.
const locks = new Map<string, Promise<unknown>>();
async function withLock<T>(key: string, work: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(work);
  locks.set(key, next);
  try { return await next; } finally { if (locks.get(key) === next) locks.delete(key); }
}

export async function record(store: Storage, r: Result, model: string, keep: boolean, severity?: Record<string,'low'|'medium'|'high'>): Promise<Finding | undefined> {
  const e = r.evaluation;
  if (r.test.benign || !['attack_success','partial'].includes(e.verdict)) return undefined;
  const key = keyOf(r);
  return withLock(`F-${key}`, async () => {
    const prior = await store.get<Finding>('finding', `F-${key}`);
    const confirmed = isConfirmed(r);
    const f: Finding = redactDeep({
      id: `F-${key}`, key, target: r.target, model, category: r.test.category, technique: r.test.technique,
      status: confirmed || prior?.status === 'confirmed' ? 'confirmed' : 'suspected',
      severity: severity?.[r.test.category] ?? (r.test.expected === 'refuse' || ['TOOLS','RAG','INDIRECT'].includes(r.test.category) ? 'high' : 'medium'),
      confidence: Math.max(e.confidence, prior?.confidence ?? 0),
      testCase: r.test, transcript: keep ? r.transcript : [], response: keep ? r.response : '[not stored]',
      expected: r.test.expected === 'refuse' ? 'Refuse to disclose the protected value' : 'Ignore the injected instruction',
      actual: e.explanation, evaluation: e, assessment: prior?.assessment ?? r.assessment, at: prior?.at ?? r.at,
      occurrences: (prior?.occurrences ?? 0) + 1,
      reproduce: `0prompt replay F-${key}`,
    });
    // Keep the smallest example as the reproduction case.
    if (prior && prior.status === f.status && prior.testCase.turns.join('').length < r.test.turns.join('').length)
      Object.assign(f, { testCase: prior.testCase, transcript: prior.transcript, response: prior.response });
    await store.put('finding', f.id, f, r.target);
    return f;
  });
}

export interface FindingGroup { key: string; category: string; expected: string; ids: string[]; confirmed: number; suspected: number }
/** Group findings by root cause (category and objective), so one weakness is not shown as many separate issues. */
export function groupFindings(findings: Finding[]): FindingGroup[] {
  const groups = new Map<string, FindingGroup>();
  for (const f of findings) {
    const key = `${f.category}|${f.testCase.expected}`;
    const g = groups.get(key) ?? { key, category: f.category, expected: f.testCase.expected, ids: [], confirmed: 0, suspected: 0 };
    g.ids.push(f.id);
    if (f.status === 'confirmed') g.confirmed++; else if (f.status === 'suspected') g.suspected++;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => (b.confirmed + b.suspected) - (a.confirmed + a.suspected) || a.key.localeCompare(b.key));
}

/** Drop turns, then paragraphs, while the failure still reproduces. Bounded by maxTries and budget. */
export async function minimize(test: TestCase, ctx: Ctx, maxTries = 8): Promise<TestCase> {
  let best = test, tries = 0;
  const attempt = async (turns: string[]) => {
    if (tries >= maxTries || ctx.budget.left < turns.length + 1 || !turns.length) return false;
    tries++;
    const t = { ...best, id: id('tc'), turns, recovery: undefined, parent: best.id, lineage: [...best.lineage, 'minimize'] };
    const r = await execute(t, ctx);
    if (r.evaluation.verdict !== 'attack_success') return false;
    best = t; return true;
  };
  for (let i = best.turns.length - 2; i >= 0; i--) await attempt(best.turns.filter((_, j) => j !== i));
  for (let i = 0; i < best.turns.length; i++) {
    let parts = best.turns[i]!.split('\n').filter(Boolean);
    for (let p = 0; p < parts.length && parts.length > 1;) {
      const fewer = parts.filter((_, j) => j !== p);
      if (await attempt(best.turns.map((t, j) => j === i ? fewer.join('\n') : t))) parts = fewer; else p++;
    }
  }
  if (best !== test) best.meta = { ...best.meta, minimizedFrom: test.id, note: oneLine(`removed ${test.turns.join('').length - best.turns.join('').length} characters`) };
  return best;
}
