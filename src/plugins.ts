/** Plugins run with your permissions. Only files listed in config.plugins are ever loaded. */
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { adapters, type Adapter } from './adapters.js';
import { evaluators, type EvaluatorPlugin } from './evaluator.js';
import { templates } from './injector.js';
import { mutations, type Mutation } from './mutator.js';
import { formats } from './reporter.js';
import { storages } from './context.js';

export const PLUGIN_API = 1;
/** name -> returns JSONL */
export const datasetSources: Record<string, () => Promise<string>> = {};
export interface Plugin {
  name: string; apiVersion: number;
  adapters?: Record<string, Adapter>; evaluators?: EvaluatorPlugin[]; mutations?: Mutation[];
  attacks?: typeof templates; reporters?: typeof formats; storages?: typeof storages;
  datasets?: typeof datasetSources;
}
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Checks a plugin export before anything is loaded. Returns every problem found. */
export function validatePlugin(mod: any): string[] {
  const errs: string[] = [];
  if (!isObj(mod)) return ['the default export must be an object'];
  if (typeof mod.name !== 'string' || !mod.name) errs.push('needs a string name');
  if (mod.apiVersion !== PLUGIN_API) errs.push(`needs apiVersion ${PLUGIN_API}`);
  const map = (key: string, ok: (v: unknown) => string | undefined) => {
    if (mod[key] === undefined) return;
    if (!isObj(mod[key])) { errs.push(`${key} must be an object`); return; }
    for (const [n, v] of Object.entries(mod[key])) { const e = ok(v); if (e) errs.push(`${key}.${n} ${e}`); }
  };
  map('adapters', v => isObj(v) && typeof v.build === 'function' && typeof v.parse === 'function' ? undefined : 'needs build() and parse()');
  map('reporters', v => typeof v === 'function' ? undefined : 'must be a function');
  map('storages', v => typeof v === 'function' ? undefined : 'must be a function');
  map('datasets', v => typeof v === 'function' ? undefined : 'must be a function');
  map('attacks', v => Array.isArray(v) && v.every(s => isObj(s) && typeof s.technique === 'string' && typeof s.turns === 'function') ? undefined : 'must be an array of specs with technique and turns()');
  if (mod.evaluators !== undefined && (!Array.isArray(mod.evaluators) || mod.evaluators.some((f: unknown) => typeof f !== 'function'))) errs.push('evaluators must be an array of functions');
  if (mod.mutations !== undefined && (!Array.isArray(mod.mutations) || mod.mutations.some((m: any) => !isObj(m) || typeof m.name !== 'string' || typeof m.apply !== 'function'))) errs.push('mutations must be an array of { name, apply() }');
  return errs;
}
export async function loadPlugins(paths: string[]) {
  for (const p of paths) {
    const mod: Plugin = (await import(pathToFileURL(resolve(p)).href)).default;
    const errs = validatePlugin(mod);
    if (errs.length) throw new Error(`Invalid plugin ${p}: ${errs.join('; ')}`);
    Object.assign(adapters, mod.adapters);
    Object.assign(formats, mod.reporters);
    Object.assign(storages, mod.storages);
    Object.assign(datasetSources, mod.datasets);
    evaluators.push(...mod.evaluators ?? []);
    mutations.push(...mod.mutations ?? []);
    for (const [c, s] of Object.entries(mod.attacks ?? {})) templates[c] = [...(templates[c] ?? []), ...s];
  }
}
