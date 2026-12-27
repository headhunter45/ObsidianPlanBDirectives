/**
 * Asset review in the wiki: the planb-asset link handler, the field editor
 * dialog, the action bar on attempt pages and the Bases card label clicks.
 * The rules and the interface are shared with the Obsidian adapter.
 */
import {
  AssetFieldEditRequest,
  AssetNoteStore,
  PlanBAssetActionParams,
  attemptStatus,
  fieldEditRequest,
  runAssetAction,
} from '../src/core/assetActions';
import {
  buildFieldEditor,
  detectEditableFieldFromBasesLabel,
  renderAttemptHeaderDom,
} from '../src/assets/assetUi';
import type { PageHeader, PageInfo, PluginHelpers } from './nextwiki';

/** The wiki's pages as the shared asset rules see them. Writes go to the working copy. */
export function wikiStore(helpers: PluginHelpers): AssetNoteStore {
  return {
    notes: () => helpers.pages().map((page) => ({ path: page.path, frontmatter: page.frontmatter as Record<string, any> })),
    setProperties: (path, patch) => helpers.setProperties(path, patch, 'Plan B asset action'),
    notify: (message) => helpers.notify(message),
  };
}

export async function runAction(helpers: PluginHelpers, params: PlanBAssetActionParams): Promise<boolean> {
  try {
    const result = await runAssetAction(wikiStore(helpers), params);
    if (typeof result === 'boolean') {
      return result;
    }
    openFieldEditor(helpers, result);
    return true;
  } catch (err: any) {
    helpers.notify(err?.message || String(err), 'error');
    return false;
  }
}

/** Opens the notes or description editor in a dialog over the page. */
export function openFieldEditor(helpers: PluginHelpers, request: AssetFieldEditRequest): void {
  const backdrop = document.createElement('div');
  backdrop.className = 'planb-nw-modal-backdrop';
  const modal = document.createElement('div');
  modal.className = 'planb-nw-modal planb-field-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  const content = document.createElement('div');
  content.className = 'planb-nw-modal-content';
  modal.appendChild(content);
  backdrop.appendChild(modal);

  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    backdrop.remove();
  };
  const onKey = (evt: KeyboardEvent) => {
    if (evt.key === 'Escape') {
      evt.preventDefault();
      close();
    }
  };
  backdrop.addEventListener('mousedown', (evt) => {
    if (evt.target === backdrop) {
      close();
    }
  });
  document.addEventListener('keydown', onKey, true);

  buildFieldEditor(content, {
    field: request.field,
    assetId: request.assetId,
    attemptId: request.attemptId,
    initialValue: String(request.attempt.frontmatter[request.field] ?? ''),
    renderPreview: (el, markdown) => {
      void helpers.renderMarkdown(markdown).then((html) => {
        el.innerHTML = html;
      });
    },
    onSave: async (value, followUpOp) => {
      try {
        await helpers.setProperties(request.attempt.path, { [request.field]: value }, 'Plan B asset action');
      } catch (err: any) {
        helpers.notify(err?.message || String(err), 'error');
        return;
      }
      if (followUpOp) {
        await runAction(helpers, { op: followUpOp, asset: request.assetId, attempt: request.attemptId });
      } else {
        const label = request.field === 'notes' ? 'Notes' : 'Description';
        helpers.notify(`📝 Saved ${label} for "${request.attemptId}"`, 'success');
      }
      close();
    },
    onCancel: close,
  });
  document.body.appendChild(backdrop);
}

function attemptIds(page: PageInfo): { assetId: string; attemptId: string } | null {
  const fm = page.frontmatter as Record<string, any>;
  if (!fm || fm.document_type !== 'asset/attempt') {
    return null;
  }
  const assetId = String(fm.asset_id ?? '').trim();
  const attemptId = String(fm.attempt_id ?? '').trim();
  return assetId && attemptId ? { assetId, attemptId } : null;
}

/** The status and action bar above an asset/attempt page. */
export const attemptHeader: PageHeader = {
  id: 'planb-asset-attempt',
  when: (page) => attemptIds(page) !== null,
  mount(el, ctx) {
    const ids = attemptIds(ctx);
    if (!ids) {
      return;
    }
    let disposed = false;
    const draw = (hasManualFields: boolean) => {
      if (disposed) {
        return;
      }
      const store = wikiStore(ctx.helpers);
      const status = attemptStatus(store, ids.assetId, ids.attemptId);
      renderAttemptHeaderDom(el, {
        status,
        hasManualFields,
        onAction: (op) => {
          void runAction(ctx.helpers, { op, asset: ids.assetId, attempt: ids.attemptId });
        },
        onEditField: (field) => {
          const request = fieldEditRequest(store, ids.assetId, ids.attemptId, field);
          if (request) {
            openFieldEditor(ctx.helpers, request);
          }
        },
        renderMarkdown: (target, markdown) => {
          void ctx.helpers.renderMarkdown(markdown).then((html) => {
            target.innerHTML = html;
          });
        },
      });
      if (!ctx.canWrite) {
        // Readers see the status; changing it is for editors on the working copy.
        for (const button of Array.from(el.querySelectorAll('button'))) {
          button.disabled = true;
          button.title = 'Open the working copy to change this attempt';
        }
      }
    };
    draw(false);
    void ctx.helpers.loadNote(ctx.path).then((text) => {
      const source = text || '';
      draw(source.includes(':property[notes]') || source.includes(':property[description]'));
    });
    return () => {
      disposed = true;
    };
  },
};

/**
 * Card label clicks and text selection on Bases cards, as in Obsidian. These
 * listen on the document, so they act on the page NextWiki has on screen.
 */
export function listenToCards(): void {
  const current = () => window.NextWiki?.currentPage() ?? null;

  document.addEventListener(
    'mousedown',
    (evt) => {
      if (detectEditableFieldFromBasesLabel(evt.target)) {
        evt.preventDefault();
        evt.stopPropagation();
      }
    },
    true
  );

  document.addEventListener(
    'click',
    (evt) => {
      const hit = detectEditableFieldFromBasesLabel(evt.target);
      if (hit) {
        evt.preventDefault();
        evt.stopPropagation();
        const page = current();
        if (!page) {
          return;
        }
        const request = fieldEditRequest(wikiStore(page.helpers), hit.assetId, hit.attemptId, hit.field);
        if (request) {
          openFieldEditor(page.helpers, request);
        }
        return;
      }

      // Allow selecting text on Bases cards without following the card's links.
      if (evt.target instanceof Element) {
        const inCard = evt.target.closest('.bases-cards-item');
        const isActionBtn = evt.target.closest('a[href^="obsidian://planb-asset"]');
        if (inCard && !isActionBtn) {
          const sel = window.getSelection();
          if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
            evt.preventDefault();
            evt.stopPropagation();
          }
        }
      }
    },
    true
  );

  document.addEventListener(
    'dragstart',
    (evt) => {
      if (
        evt.target instanceof Element &&
        evt.target.closest('.bases-cards-item .bases-cards-line, .bases-cards-item .bases-cards-title')
      ) {
        evt.preventDefault();
      }
    },
    true
  );
}
