/**
 * Document state for pages in the wiki: the default state read from a page's
 * frontmatter, and the live state that directives change while the page is
 * open. Live state stays in the browser; only editors on the working copy can
 * save it back to frontmatter.
 */
import {
  DEFAULT_DOCUMENT_STATE,
  DocumentState,
  StateUpdaterFn,
  cloneDocumentState,
  extractStateFromFrontmatter,
  mergeSavedChangesIntoLive,
} from '../src/core';
import type { PageInfo } from './nextwiki';

export const FRONTMATTER_ROOT_KEY = 'state';

const liveStates = new Map<string, DocumentState>();
const listeners = new Map<string, Set<() => void>>();

export function pageKey(page: Pick<PageInfo, 'wikiId' | 'path' | 'mode'>): string {
  return `${page.wikiId}:${page.mode}:${page.path}`;
}

export function defaultStateOf(frontmatter: Record<string, unknown>): DocumentState {
  if (!frontmatter || Object.keys(frontmatter).length === 0) {
    return JSON.parse(JSON.stringify(DEFAULT_DOCUMENT_STATE));
  }
  return extractStateFromFrontmatter(frontmatter as Record<string, any>, FRONTMATTER_ROOT_KEY);
}

/** The page's default and live state, starting the live state from the default, as in Obsidian. */
export function statesOf(
  page: Pick<PageInfo, 'wikiId' | 'path' | 'mode'>,
  frontmatter: Record<string, unknown>
): { defaultState: DocumentState; liveState: DocumentState } {
  const defaultState = defaultStateOf(frontmatter);
  const key = pageKey(page);
  const existing = liveStates.get(key);
  if (
    !existing ||
    (Object.keys(existing.variables).length === 0 && Object.keys(defaultState.variables).length > 0)
  ) {
    const initial = JSON.parse(JSON.stringify(defaultState));
    liveStates.set(key, initial);
    return { defaultState, liveState: initial };
  }
  return { defaultState, liveState: existing };
}

export function setLiveState(page: Pick<PageInfo, 'wikiId' | 'path' | 'mode'>, state: DocumentState): void {
  const key = pageKey(page);
  liveStates.set(key, state);
  notify(key);
}

export function resetLiveState(page: Pick<PageInfo, 'wikiId' | 'path' | 'mode'>, frontmatter: Record<string, unknown>): void {
  setLiveState(page, JSON.parse(JSON.stringify(defaultStateOf(frontmatter))));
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
  changedVariables: string[] = []
): DocumentState {
  const { defaultState, liveState } = statesOf(page, frontmatter);
  const nextDefault = updater(cloneDocumentState(defaultState), cloneDocumentState(liveState));
  setLiveState(page, mergeSavedChangesIntoLive(defaultState, nextDefault, liveState, changedVariables));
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
