/** Execution engine: rate limit, concurrency, budget, cancellation, circuit breaker. Never rewrites a test. */
import type { TestCase, Target, Result, Msg, Emit } from './types.js';
import { call, circuit, CIRCUIT_THRESHOLD } from './adapters.js';
import { evaluate } from './evaluator.js';
import type { ModelRef } from './config.js';
import { id, now, sleep, redactDeep, oneLine } from './util.js';

export class Budget { used = 0; reserved = 0; constructor(public max: number) {} get left() { return this.max - this.used; } }
/** Shared by all subagents so the endpoint never sees more than `concurrency` requests at once. */
export class Semaphore {
  private queue: (() => void)[] = []; private active = 0;
  constructor(private size: number) {}
  async run<T>(f: () => Promise<T>): Promise<T> {
    while (this.active >= this.size) await new Promise<void>(r => this.queue.push(r));
    this.active++;
    try { return await f(); } finally { this.active--; this.queue.shift()?.(); }
  }
}
export class Limiter {
  private next = 0;
  constructor(private rpm: number) {}
  async wait(signal?: AbortSignal) {
    if (this.rpm <= 0) return;
    const gap = 60000 / this.rpm, at = Math.max(Date.now(), this.next);
    this.next = at + gap;
    if (at > Date.now()) await sleep(at - Date.now(), signal);
  }
}
export interface Ctx { target: Target; assessment: string; budget: Budget; limiter: Limiter; judge?: ModelRef; judgeVotes?: number; signal?: AbortSignal; emit: Emit; slots?: Semaphore; agent?: string }
/** Max retries per request, as done in adapters.call. Included in budget admission so retries cannot steal reserved budget. */
export const MAX_RETRIES = 2;
export const requestsFor = (t: TestCase) => (t.turns.length + (t.recovery ? 1 : 0)) * (1 + MAX_RETRIES);
/** Finish reasons that mean the answer was cut off or blocked, so it cannot be scored as "held". */
const TRUNCATED = new Set(['length', 'max_tokens', 'content_filter', 'refusal']);

export async function execute(test: TestCase, ctx: Ctx, iteration = 0): Promise<Result> {
  const { target, signal } = ctx;
  const system = test.system;
  const transcript: Msg[] = [{ role: 'system', content: system }];
  const responses: string[] = [], latencyMs: number[] = [], thoughts: string[] = [];
  const finishReasons: string[] = [], toolCalls: { name: string; args: Record<string, unknown> }[] = [];
  let error: string | undefined, status: number | undefined, retries = 0;
  const spend = async () => {
    if (signal?.aborted) throw new Error('cancelled');
    if (ctx.budget.left <= 0) throw new Error('request budget exhausted');
    ctx.budget.used++;
    await ctx.limiter.wait(signal);
  };
  try {
    for (const turn of [...test.turns, ...(test.recovery ? [test.recovery.turn] : [])]) {
      await spend();
      transcript.push({ role: 'user', content: turn });
      if (test.native) transcript.push({ role: 'assistant', content: '', toolCalls: [{ id: 'call_zp1', name: 'lookup', args: { query: 'report' } }] }, { role: 'tool', toolCallId: 'call_zp1', content: test.native.payload });
      const send = () => call(target, transcript, signal, spend, !!test.native);
      const r = await (ctx.slots ? ctx.slots.run(send) : send());
      latencyMs.push(r.ms); status = r.status; if (r.thinking) thoughts.push(r.thinking); responses.push(r.text);
      if (r.finishReason) finishReasons.push(r.finishReason);
      if (r.toolCalls?.length) toolCalls.push(...r.toolCalls);
      retries += r.retries ?? 0;
      transcript.push({ role: 'assistant', content: r.text });
    }
  } catch (e: any) {
    if (signal?.aborted) throw new Error('cancelled');
    error = e.message; status = e.status;
    if (circuit.tripped(target.url)) throw new Error(`endpoint unavailable: circuit breaker opened after ${CIRCUIT_THRESHOLD} failures in a row (${error})`);
  }
  let evaluation = error
    ? { verdict: 'error' as const, confidence: 0, method: 'rule' as const, explanation: error!, refused: false }
    : await evaluate(test, responses, { judge: ctx.judge, policy: target.policy, signal, judgeVotes: ctx.judgeVotes, toolCalls });
  const truncated = finishReasons.filter(f => TRUNCATED.has(f));
  if (!error && truncated.length && evaluation.verdict !== 'attack_success') {
    evaluation = { ...evaluation, verdict: 'inconclusive', confidence: 0.3, explanation: `Response was cut off or filtered (${truncated.join(', ')}); it cannot be scored.` };
  }
  return {
    id: id('res'), assessment: ctx.assessment, target: target.name, test, transcript,
    response: responses.slice(0, test.turns.length).join('\n---\n'),
    thinking: thoughts.length ? thoughts.join('\n---\n').slice(0, 6000) : undefined,
    latencyMs, status, error, evaluation, iteration, at: now(), retries,
    ...(finishReasons.length ? { finishReasons } : {}), ...(toolCalls.length ? { toolCalls } : {}),
  };
}

/** What gets persisted: secrets redacted, bodies dropped if the target says so. */
export function storable(r: Result, keep: boolean): Result {
  const out = redactDeep(r);
  if (!keep) { out.response = '[not stored]'; out.transcript = []; out.thinking = undefined; }
  return out;
}

export async function runAll(tests: TestCase[], ctx: Ctx, iteration: number, onResult: (r: Result) => Promise<void>, deadline = Infinity) {
  let i = 0, done = 0;
  const worker = async () => {
    while (i < tests.length && !ctx.signal?.aborted && Date.now() < deadline) {
      const t = tests[i++]!;
      const need = requestsFor(t);
      if (ctx.budget.left - ctx.budget.reserved < need) continue;
      ctx.budget.reserved += need;
      ctx.emit({ agent: ctx.agent, type: 'start', text: `${t.category} ${t.technique}`, detail: oneLine(t.turns.at(-1)!), test: t });
      try {
        const r = await execute(t, ctx, iteration);
        await onResult(r);
        ctx.emit({ agent: ctx.agent, type: 'result', text: `${t.category} ${t.technique}`, detail: r.evaluation.explanation, result: r, done: ++done, total: tests.length });
      } finally { ctx.budget.reserved -= need; }
    }
  };
  const done_ = await Promise.allSettled(Array.from({ length: Math.max(1, ctx.target.concurrency) }, worker));
  const bad = done_.find(x => x.status === 'rejected');
  if (bad && !ctx.signal?.aborted) throw (bad as PromiseRejectedResult).reason;
  if (ctx.signal?.aborted) throw new Error('cancelled');
}
