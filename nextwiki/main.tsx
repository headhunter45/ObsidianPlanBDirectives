/**
 * Plan B Extensions for NextWiki.
 *
 * The NextWiki side of the plugin, beside the Obsidian adapter in obsidian/.
 * Both share src/core (the directive compiler, condition engine and state)
 * and the asset review rules, so pages behave the same in both apps.
 *
 * Install the build with: php occ nextwiki:plugin:install nextwiki/dist
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import {
  DocumentState,
  UpdateStateFn,
  compileMarkdownWithDirectives,
  parseFrontmatterFromMarkdown,
  updateMarkdownFrontmatterState,
} from '../src/core';
import { StateInspectorDock } from '../src/components/StateInspectorDock';
import {
  LivePreviewHost,
  createLivePreviewExtension,
  liveStateRefreshEffect,
} from '../obsidian/livePreviewExtension';
import { attemptHeader, listenToCards, runAction } from './assets';
import { knownDirectiveNames, registryFor } from './registry';
import {
  FRONTMATTER_ROOT_KEY,
  applyStateUpdate,
  hasState,
  resetLiveState,
  setLiveState,
  stateToFrontmatter,
  statesOf,
  subscribe,
} from './state';
import type { PageInfo, PluginHelpers, SectionRenderer, SidePanel } from './nextwiki';

const DIRECTIVE_NAME = /(?:^|[^a-zA-Z0-9/]):{1,}([a-zA-Z][a-zA-Z0-9_-]*)/g;

/** Whether a block uses one of the plugin's directives (so `:smile:` and admonitions stay with the wiki). */
function usesDirective(markdown: string): boolean {
  const names = knownDirectiveNames();
  for (const match of markdown.matchAll(DIRECTIVE_NAME)) {
    if (names.has(match[1])) {
      return true;
    }
  }
  return false;
}

/**
 * Saves new default state to the page's frontmatter. Only editors on the
 * working copy can; for readers a directive's change stays in the live
 * state in their browser, because nothing changes for readers before the
 * next publish.
 */
async function saveDefaultState(page: PageInfo, helpers: PluginHelpers, next: DocumentState): Promise<void> {
  if (!page.canWrite) {
    return;
  }
  try {
    await helpers.setProperties(page.path, { [FRONTMATTER_ROOT_KEY]: stateToFrontmatter(next) }, 'Saved document state');
  } catch (err: any) {
    helpers.notify(err?.message || String(err), 'error');
  }
}

const directiveSections: SectionRenderer = {
  id: 'plan-b-directives',
  claims: usesDirective,
  mount(el, ctx) {
    const root = createRoot(el);
    const render = () => {
      const { liveState } = statesOf(ctx, ctx.frontmatter);
      const handleUpdateState: UpdateStateFn = (updater, changedVariables) => {
        const next = applyStateUpdate(ctx, ctx.frontmatter, updater, changedVariables, ctx.canWrite);
        void saveDefaultState(ctx, ctx.helpers, next);
      };
      const compiled = compileMarkdownWithDirectives(
        ctx.source,
        liveState,
        registryFor(ctx.wikiId, ctx.helpers),
        handleUpdateState,
        FRONTMATTER_ROOT_KEY,
        ctx.frontmatter as Record<string, any>
      );
      root.render(compiled.element);
    };
    const stop = subscribe(ctx, render);
    render();
    return () => {
      stop();
      // React warns when a root unmounts during another render, so let the wiki finish first.
      setTimeout(() => root.unmount(), 0);
    };
  },
};

const stateInspector: SidePanel = {
  id: 'plan-b-state',
  title: 'Document state',
  // On every page, as in Obsidian, so an editor can add the first variable.
  // NextWiki opens its sidebar on this tab only for pages that have state.
  autoOpen: (page) => hasState(page.frontmatter),
  mount(el, ctx) {
    el.classList.add('custom-directives-inspector-container');
    const root = createRoot(el);
    const render = () => {
      const { defaultState, liveState } = statesOf(ctx, ctx.frontmatter);
      root.render(
        <StateInspectorDock
          isOpen={true}
          defaultState={defaultState}
          liveState={liveState}
          onChangeLiveState={(next) => setLiveState(ctx, next)}
          onSaveToDefault={() => {
            if (!ctx.canWrite) {
              ctx.helpers.notify('Only editors can save state to the page. Open the working copy if the page has unpublished changes.', 'info');
              return;
            }
            void saveDefaultState(ctx, ctx.helpers, liveState).then(() =>
              ctx.helpers.notify('Saved live state to the page properties.', 'success')
            );
          }}
          onResetToDefault={() => resetLiveState(ctx, ctx.frontmatter)}
        />
      );
    };
    const stop = subscribe(ctx, render);
    render();
    return () => {
      stop();
      setTimeout(() => root.unmount(), 0);
    };
  },
};

/**
 * Live preview decorations in NextWiki's editor, from the same code as the
 * Obsidian live preview. While editing, saving state changes the editor's
 * text, so it goes in with the next Save like any other edit.
 */
function editorExtension(info: PageInfo & { helpers: PluginHelpers }): Extension {
  let view: EditorView | null = null;
  const page = { wikiId: info.wikiId, path: info.path, mode: info.mode };

  const frontmatterOf = () => {
    const parsed = view ? parseFrontmatterFromMarkdown(view.state.doc.toString()) : {};
    return Object.keys(parsed).length > 0 ? parsed : (info.frontmatter as Record<string, any>);
  };

  const host: LivePreviewHost = {
    get directiveRegistry() {
      return registryFor(info.wikiId, info.helpers);
    },
    getActiveStates: () => statesOf(page, frontmatterOf()),
    getActiveFrontmatter: frontmatterOf,
    getCurrentFilePath: () => info.path,
    async applyStateUpdate(_path, updater, changedVariables) {
      const next = applyStateUpdate(page, frontmatterOf(), updater, changedVariables, view !== null);
      if (!view) {
        return;
      }
      const before = view.state.doc.toString();
      const after = updateMarkdownFrontmatterState(before, next, FRONTMATTER_ROOT_KEY);
      // Replace only the part that changed, so the cursor stays where it was.
      let start = 0;
      while (start < before.length && start < after.length && before[start] === after[start]) {
        start++;
      }
      let endBefore = before.length;
      let endAfter = after.length;
      while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
        endBefore--;
        endAfter--;
      }
      view.dispatch({
        changes: { from: start, to: endBefore, insert: after.slice(start, endAfter) },
        effects: liveStateRefreshEffect.of(Date.now()),
      });
    },
  };

  const viewTracker = ViewPlugin.define((v) => {
    view = v;
    const stop = subscribe(page, () => {
      v.dispatch({ effects: liveStateRefreshEffect.of(Date.now()) });
    });
    return {
      destroy() {
        stop();
        if (view === v) {
          view = null;
        }
      },
    };
  });

  return [viewTracker, createLivePreviewExtension(host)];
}

function start(): void {
  const api = window.NextWiki;
  if (!api) {
    return;
  }
  api.register({
    id: 'plan-b-extensions',
    sections: [directiveSections],
    editorExtensions: [editorExtension],
    panels: [stateInspector],
    pageHeaders: [attemptHeader],
    protocolHandlers: {
      'planb-asset': (params, helpers) => {
        void runAction(helpers, params);
      },
    },
  });
  listenToCards();
}

if (window.NextWiki) {
  start();
} else {
  window.addEventListener('nextwiki:ready', start, { once: true });
}

