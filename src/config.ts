import { homedir } from 'node:os';
import { join } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { CATEGORIES, type Limits } from './types.js';
import { registerSecret } from './util.js';

export interface ModelRef { url: string; model: string; adapter: string; apiKeyEnv?: string; timeoutMs?: number }
export interface Config {
  limits: Limits;
  generator?: ModelRef; judge?: ModelRef; embedder?: ModelRef;
  judgeVotes?: number;                          // judge calls per low-confidence case (majority wins)
  autoSync?: string;
  hooks?: { onFinding?: string; onDone?: string };
  storage: string;                              // "local" or a db profile name
  databases: Record<string, { urlEnv: string }>;
  plugins: string[];
}

export const home = () => process.env.ZEROPROMPT_HOME || join(homedir(), '.0prompt');
const file = (n: string) => join(home(), n);
export function ensureHome() { mkdirSync(home(), { recursive: true, mode: 0o700 }); }

export const defaults = (): Config => ({
  limits: { maxTests: 120, maxMinutes: 20, maxGenerated: 200, maxComplexity: 4, batch: 16, repeats: 1, subagents: 4, categories: [...CATEGORIES], stopOnFindings: 0 },
  judgeVotes: 4, storage: 'local', databases: {}, plugins: [],
});

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function readJson<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}
function writePrivate(path: string, v: unknown) {
  ensureHome();
  writeFileSync(path, JSON.stringify(v, null, 2) + '\n', { mode: 0o600 });
  chmodSync(path, 0o600);
}
/** A corrupt config file falls back to defaults with a warning, so commands still run. */
export function loadConfig(): Config {
  const d = defaults();
  let raw: unknown = {};
  try { raw = readJson<unknown>(file('config.json'), {}); }
  catch { process.stderr.write(`Warning: ${file('config.json')} is not valid JSON; using defaults.\n`); }
  const c = isObject(raw) ? raw as Partial<Config> : {};
  const limits = isObject(c.limits) ? c.limits : {};
  const out = { ...d, ...c, limits: { ...d.limits, ...limits } } as Config;
  out.plugins = Array.isArray(out.plugins) ? out.plugins.filter((p): p is string => typeof p === 'string') : [];
  out.databases = isObject(out.databases) ? out.databases : {};
  if (typeof out.judgeVotes !== 'number' || !Number.isFinite(out.judgeVotes) || out.judgeVotes < 1) out.judgeVotes = d.judgeVotes;
  const env = process.env;
  if (env.ZEROPROMPT_MAX_TESTS) out.limits.maxTests = positive(env.ZEROPROMPT_MAX_TESTS, 'ZEROPROMPT_MAX_TESTS');
  if (env.ZEROPROMPT_STORAGE) out.storage = env.ZEROPROMPT_STORAGE;
  return out;
}
export const saveConfig = (c: Config) => writePrivate(file('config.json'), c);
export function positive(v: string, name: string) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a non-negative number, got "${v}"`);
  return n;
}

export function setSecret(name: string, value: string) {
  const all = readJson<Record<string,string>>(file('secrets.json'), {});
  all[name] = value;
  writePrivate(file('secrets.json'), all);
}
/** Environment first, then the 0600 secrets file. */
export function secret(name?: string): string | undefined {
  if (!name) return undefined;
  const v = process.env[name] ?? readJson<Record<string,string>>(file('secrets.json'), {})[name];
  registerSecret(v);
  return v;
}
export const expand = (s: string) => s.replace(/\$\{([A-Za-z_]\w*)\}/g, (_, n) => {
  const v = secret(n);
  if (v === undefined) throw new Error(`Missing environment variable or secret: ${n}`);
  return v;
});
