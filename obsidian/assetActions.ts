import {
  App,
  Component,
  MarkdownPostProcessorContext,
  MarkdownRenderChild,
  MarkdownRenderer,
  Modal,
  Notice,
  Plugin,
  TFile,
} from 'obsidian';

import {
  AssetNoteStore,
  PlanBAssetActionParams,
  PlanBEditableField,
  attemptStatus,
  fieldEditRequest,
  runAssetAction,
} from '../src/core/assetActions';
import {
  buildFieldEditor,
  detectEditableFieldFromBasesLabel,
  renderAttemptHeaderDom,
} from '../src/assets/assetUi';

export type {
  PlanBAssetOp,
  PlanBEditableField,
  PlanBAssetActionParams,
} from '../src/core/assetActions';

/** The vault as the shared asset rules see it. */
function vaultStore(app: App): AssetNoteStore {
  return {
    notes: () =>
      app.vault.getMarkdownFiles().map((file) => ({
        path: file.path,
        frontmatter: app.metadataCache.getFileCache(file)?.frontmatter || {},
      })),
    setProperties: async (path, patch) => {
      const file = app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile) {
        await app.fileManager.processFrontMatter(file, (fm) => {
          Object.assign(fm, patch);
        });
      }
    },
    notify: (message) => {
      new Notice(message);
    },
  };
}

class PlanBFieldEditorModal extends Modal {
  constructor(
    private readonly plugin: Plugin,
    private readonly attemptFile: TFile,
    private readonly assetId: string,
    private readonly attemptId: string,
    private readonly field: PlanBEditableField
  ) {
    super(plugin.app);
  }

  /** Owns what the preview renders, for as long as the modal is open. */
  private readonly renderComponent = new Component();

  onOpen(): void {
    this.renderComponent.load();
    this.modalEl.classList.add('planb-field-modal');
    const fm = this.app.metadataCache.getFileCache(this.attemptFile)?.frontmatter || {};
    buildFieldEditor(this.contentEl, {
      field: this.field,
      assetId: this.assetId,
      attemptId: this.attemptId,
      initialValue: String(fm[this.field] ?? ''),
      renderPreview: (el, markdown) => {
        void MarkdownRenderer.render(this.app, markdown, el, this.attemptFile.path, this.renderComponent);
      },
      onSave: async (value, followUpOp) => {
        await this.app.fileManager.processFrontMatter(this.attemptFile, (fm) => {
          fm[this.field] = value;
        });
        if (followUpOp) {
          await executePlanBAssetAction(this.plugin, {
            op: followUpOp,
            asset: this.assetId,
            attempt: this.attemptId,
          });
        } else {
          const label = this.field === 'notes' ? 'Notes' : 'Description';
          new Notice(`📝 Saved ${label} for "${this.attemptId}"`);
        }
        this.close();
      },
      onCancel: () => this.close(),
    });
  }

  onClose(): void {
    this.renderComponent.unload();
    this.contentEl.replaceChildren();
  }
}

export function openFieldEditorModal(
  plugin: Plugin,
  assetId: string,
  attemptId: string,
  field: PlanBEditableField
): boolean {
  const request = fieldEditRequest(vaultStore(plugin.app), assetId, attemptId, field);
  const attemptFile = request ? plugin.app.vault.getAbstractFileByPath(request.attempt.path) : null;
  if (!(attemptFile instanceof TFile)) {
    return false;
  }
  new PlanBFieldEditorModal(plugin, attemptFile, assetId, attemptId, field).open();
  return true;
}

export async function executePlanBAssetAction(
  plugin: Plugin,
  params: PlanBAssetActionParams
): Promise<boolean> {
  const result = await runAssetAction(vaultStore(plugin.app), params);
  if (typeof result === 'boolean') {
    return result;
  }
  return openFieldEditorModal(plugin, result.assetId, result.attemptId, result.field);
}

function renderAttemptHeader(
  plugin: Plugin,
  component: Component,
  container: HTMLElement,
  assetId: string,
  attemptId: string,
  hasManualFields = false
): void {
  const status = attemptStatus(vaultStore(plugin.app), assetId, attemptId);
  renderAttemptHeaderDom(container, {
    status,
    hasManualFields,
    onAction: (op) => {
      void executePlanBAssetAction(plugin, { op, asset: assetId, attempt: attemptId }).then(() => {
        window.setTimeout(() => renderAttemptHeader(plugin, component, container, assetId, attemptId), 120);
      });
    },
    onEditField: (field) => {
      openFieldEditorModal(plugin, assetId, attemptId, field);
    },
    renderMarkdown: (el, markdown) => {
      void MarkdownRenderer.render(plugin.app, markdown, el, status.attempt?.path || '', component);
    },
  });
}

export function registerPlanBAssetActions(plugin: Plugin): void {
  const activeHeaders = new Set<{
    el: HTMLElement;
    component: Component;
    assetId: string;
    attemptId: string;
    hasManualFields: boolean;
  }>();

  // 1. Register obsidian://planb-asset protocol handler (powers Bases card buttons & external triggers)
  plugin.registerObsidianProtocolHandler('planb-asset', (params) => {
    void executePlanBAssetAction(plugin, params);
  });

  // 2. Make "📝 Description" and "📝 Notes" labels on Bases cards clickable edit triggers
  plugin.registerDomEvent(
    document,
    'mousedown',
    (evt: MouseEvent) => {
      const hit = detectEditableFieldFromBasesLabel(evt.target);
      if (hit) {
        evt.preventDefault();
        evt.stopPropagation();
      }
    },
    true
  );

  plugin.registerDomEvent(
    document,
    'click',
    (evt: MouseEvent) => {
      const hit = detectEditableFieldFromBasesLabel(evt.target);
      if (hit) {
        evt.preventDefault();
        evt.stopPropagation();
        openFieldEditorModal(plugin, hit.assetId, hit.attemptId, hit.field);
        return;
      }

      // Allow selecting / double-clicking text, IDs, and filenames on Bases cards
      // without triggering card or link navigation when the user highlighted text.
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

  // Prevent browser link-dragging on Bases card text/ID/filename links so mouse-drag selects text cleanly
  plugin.registerDomEvent(
    document,
    'dragstart',
    (evt: DragEvent) => {
      if (evt.target instanceof Element) {
        const inCardText = evt.target.closest(
          '.bases-cards-item .bases-cards-line, .bases-cards-item .bases-cards-title'
        );
        if (inCardText) {
          evt.preventDefault();
        }
      }
    },
    true
  );

  // 3. Auto-inject toolbar + full Markdown Description & Notes on individual asset/attempt pages
  plugin.registerMarkdownPostProcessor((el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
    const fm = ctx.frontmatter;
    if (!fm || fm.document_type !== 'asset/attempt') {
      return;
    }

    const assetId = String(fm.asset_id ?? '').trim();
    const attemptId = String(fm.attempt_id ?? '').trim();
    if (!assetId || !attemptId) {
      return;
    }

    // Attach once right before the first H2 heading in the document
    const heading = el.querySelector('h2');
    const docRoot = el.closest('.markdown-preview-sizer') || el.parentElement;
    if (!heading || el.querySelector('.planb-asset-header-wrap') || docRoot?.querySelector('.planb-asset-header-wrap')) {
      return;
    }

    const fullDocText = ctx.getSectionInfo(el)?.text || '';
    const hasManualFields =
      fullDocText.includes(':property[notes]') || fullDocText.includes(':property[description]');

    const wrap = document.createElement('div');
    wrap.className = 'planb-asset-header-wrap';
    // The header's rendered Markdown lives as long as this section of the note.
    const component = new MarkdownRenderChild(wrap);
    ctx.addChild(component);
    renderAttemptHeader(plugin, component, wrap, assetId, attemptId, hasManualFields);
    heading.parentElement?.insertBefore(wrap, heading);
    activeHeaders.add({ el: wrap, component, assetId, attemptId, hasManualFields });
  });

  // Keep any open attempt headers in sync whenever metadata changes
  plugin.registerEvent(
    plugin.app.metadataCache.on('changed', () => {
      for (const entry of activeHeaders) {
        if (!entry.el.isConnected) {
          activeHeaders.delete(entry);
          continue;
        }
        renderAttemptHeader(plugin, entry.component, entry.el, entry.assetId, entry.attemptId, entry.hasManualFields);
      }
    })
  );
}
