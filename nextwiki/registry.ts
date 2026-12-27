/**
 * The directive registry for each wiki: the built-in directives plus the
 * wiki's custom directives file, which NextWiki hands over only when an
 * editor has approved that exact version in the wiki settings.
 */
import {
  DirectiveRegistry,
  compileDirectivesSource,
  createDefaultDirectives,
  logCompilerNotice,
} from '../src/core';
import type { PluginHelpers } from './nextwiki';
import { notifyAll } from './state';

export const CUSTOM_DIRECTIVES_PATH = 'scripts/custom-directives.js';

const defaults = createDefaultDirectives();
const registries = new Map<number, DirectiveRegistry>();
const loading = new Map<number, Promise<void>>();

/** The registry for a wiki; starts loading its custom directives the first time. */
export function registryFor(wikiId: number, helpers?: PluginHelpers): DirectiveRegistry {
  if (helpers && !loading.has(wikiId)) {
    loading.set(wikiId, load(wikiId, helpers));
  }
  return registries.get(wikiId) ?? defaults;
}

/** Every directive name known in any wiki, for deciding which blocks to draw. */
export function knownDirectiveNames(): Set<string> {
  const names = new Set(Object.keys(defaults));
  for (const registry of registries.values()) {
    for (const name of Object.keys(registry)) {
      names.add(name);
    }
  }
  return names;
}

async function load(wikiId: number, helpers: PluginHelpers): Promise<void> {
  try {
    const source = await helpers.loadApprovedScript(CUSTOM_DIRECTIVES_PATH);
    if (!source) {
      return;
    }
    const { registry, error } = compileDirectivesSource(source);
    registries.set(wikiId, registry);
    if (error) {
      helpers.notify(`Custom directives: ${error}`, 'error');
    }
    notifyAll();
  } catch (err: any) {
    logCompilerNotice('NextWiki Custom Directives Load Warning', err?.message || String(err));
  }
}
