/**
 * Document state for pages in the wiki: the default state read from a page's
 * frontmatter, and the live state that directives change while the page is
 * open. Live state stays in the browser; only editors on the working copy can
 * save it back to frontmatter.
 */
import {
  DocumentState,
  StateUpdaterFn,
  cloneDocumentState,
  extractStateFromFrontmatter,
  mergeSavedChangesIntoLive,
} from '../src/core';
import type { PageInfo } from './nextwiki';

export const FRONTMATTER_ROOT_KEY = 'state';

/**
 * Live state per page, with the saved state it was last brought up to date
 * with. When the page's saved state changes (an edit to the frontmatter, a
 * save, a reload), only what changed is applied to the live state, so live
 * edits to other variables are kept, as in Obsidian.
 */
const liveStates = new Map<string, { live: DocumentState; base: DocumentState }>();
const listeners = new Map<string, Set<() => void>>();

/** Whether a page's frontmatter holds a state object, as the inspector reads it. */
export function hasState(frontmatter: Record<string, unknown>): boolean {
  const value = frontmatter[FRONTMATTER_ROOT_KEY];
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function pageKey(page: Pick<PageInfo, 'wikiId' | 'path' | 'mode'>): string {
  return `${page.wikiId}:${page.mode}:${page.path}`;
}

/** The saved state in a page's frontmatter; empty when the page has none. */
export function defaultStateOf(frontmatter: Record<string, unknown>): DocumentState {
  return extractStateFromFrontmatter((frontmatter || {}) as Record<string, any>, FRONTMATTER_ROOT_KEY);
}

/** The page's saved and live state. */
export function statesOf(
  page: Pick<PageInfo, 'wikiId' | 'path' | 'mode'>,
  frontmatter: Record<string, unknown>
): { defaultState: DocumentState; liveState: DocumentState } {
  const defaultState = defaultStateOf(frontmatter);
  const key = pageKey(page);
  const entry = liveStates.get(key);
  if (!entry) {
    const live = cloneDocumentState(defaultState);
    liveStates.set(key, { live, base: cloneDocumentState(defaultState) });
    return { defaultState, liveState: live };
  }
  if (JSON.stringify(entry.base) !== JSON.stringify(defaultState)) {
    entry.live = mergeSavedChangesIntoLive(entry.base, defaultState, entry.live);
    entry.base = cloneDocumentState(defaultState);
  }
  return { defaultState, liveState: entry.live };
}

export function setLiveState(page: Pick<PageInfo, 'wikiId' | 'path' | 'mode'>, state: DocumentState, base?: DocumentState): void {
  const key = pageKey(page);
  const entry = liveStates.get(key);
  liveStates.set(key, {
    live: state,
    base: base ? cloneDocumentState(base) : entry?.base ?? cloneDocumentState(state),
  });
  notify(key);
}

export function resetLiveState(page: Pick<PageInfo, 'wikiId' | 'path' | 'mode'>, frontmatter: Record<string, unknown>): void {
  const saved = defaultStateOf(frontmatter);
  setLiveState(page, cloneDocumentState(saved), saved);
}

/**
 * Runs a directive's state update as the Obsidian adapter does: the updater
 * returns the new saved state, and what it changed is applied to the live
 * state at once. Returns the new saved state for the caller to write.
 */
export function applyStateUpdate(
  page: Pick<PageInfo, 'wikiId' | 'path' | 'mode'>,
  frontmatter: Record<string, unknown>,
  updater: StateUpdaterFn,
  changedVariables: string[] = [],
  willSave = false
): DocumentState {
  const { defaultState, liveState } = statesOf(page, frontmatter);
  const nextDefault = updater(cloneDocumentState(defaultState), cloneDocumentState(liveState));
  // When the caller saves it, the new saved state becomes the base, so it
  // isn't applied a second time when the page comes back with it. When it
  // isn't saved (readers), the page's own saved state stays the base.
  setLiveState(
    page,
    mergeSavedChangesIntoLive(defaultState, nextDefault, liveState, changedVariables),
    willSave ? nextDefault : defaultState
  );
  return nextDefault;
}

/** The frontmatter value the Obsidian adapter writes under the root key. */
export function stateToFrontmatter(state: DocumentState): Record<string, unknown> {
  return {
    data: state.data || {},
    variables: {
      ...(state.variables || {}),
      arrays: state.arrays || {},
    },
  };
}

export function subscribe(page: Pick<PageInfo, 'wikiId' | 'path' | 'mode'>, listener: () => void): () => void {
  const key = pageKey(page);
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
  };
}

export function notify(key: string): void {
  for (const listener of Array.from(listeners.get(key) ?? [])) {
    try {
      listener();
    } catch (err) {
      console.error('Plan B Extensions: render failed', err);
    }
  }
}

export function notifyAll(): void {
  for (const key of Array.from(listeners.keys())) {
    notify(key);
  }
}
