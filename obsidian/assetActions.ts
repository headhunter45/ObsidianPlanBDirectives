import {
  App,
  MarkdownPostProcessorContext,
  MarkdownRenderer,
  Modal,
  Notice,
  Plugin,
  TFile,
} from 'obsidian';

export type PlanBAssetOp =
  | 'approve'
  | 'unapprove'
  | 'review'
  | 'unreview'
  | 'reject'
  | 'restore'
  | 'edit-notes'
  | 'edit-description';

export type PlanBEditableField = 'notes' | 'description';

export interface PlanBAssetActionParams {
  op?: string;
  asset?: string;
  attempt?: string;
}

function findAssetItemFile(app: App, assetId: string): TFile | null {
  for (const file of app.vault.getMarkdownFiles()) {
    const fm = app.metadataCache.getFileCache(file)?.frontmatter;
    if (fm && fm.document_type === 'asset/item' && String(fm.asset_id ?? '') === assetId) {
      return file;
    }
  }
  return null;
}

function findAssetAttemptFile(app: App, assetId: string, attemptId: string): TFile | null {
  for (const file of app.vault.getMarkdownFiles()) {
    const fm = app.metadataCache.getFileCache(file)?.frontmatter;
    if (
      fm &&
      fm.document_type === 'asset/attempt' &&
      String(fm.asset_id ?? '') === assetId &&
      String(fm.attempt_id ?? '') === attemptId
    ) {
      return file;
    }
  }
  return null;
}

class PlanBFieldEditorModal extends Modal {
  private textarea!: HTMLTextAreaElement;
  private previewEl!: HTMLElement;
  private activeTab: 'write' | 'preview' = 'write';
  private writeTabBtn!: HTMLButtonElement;
  private previewTabBtn!: HTMLButtonElement;

  constructor(
    private readonly plugin: Plugin,
    private readonly attemptFile: TFile,
    private readonly assetId: string,
    private readonly attemptId: string,
    private readonly field: PlanBEditableField
  ) {
    super(plugin.app);
  }

  onOpen(): void {
    const { contentEl, modalEl } = this;
    modalEl.classList.add('planb-field-modal');
    contentEl.innerHTML = '';

    const isNotes = this.field === 'notes';
    const labelText = isNotes ? '📝 Edit Notes' : '📝 Edit Description';
    const fm = this.app.metadataCache.getFileCache(this.attemptFile)?.frontmatter || {};
    const initialVal = String(fm[this.field] ?? '');

    // Title & subtitle
    const header = document.createElement('div');
    header.className = 'planb-modal-header';

    const title = document.createElement('h3');
    title.className = 'planb-modal-title';
    title.textContent = labelText;
    header.appendChild(title);

    const sub = document.createElement('div');
    sub.className = 'planb-modal-subtitle';
    sub.textContent = `${this.assetId}  •  ${this.attemptId}`;
    header.appendChild(sub);
    contentEl.appendChild(header);

    // Write / Preview tab bar
    const tabBar = document.createElement('div');
    tabBar.className = 'planb-modal-tabs';

    this.writeTabBtn = document.createElement('button');
    this.writeTabBtn.type = 'button';
    this.writeTabBtn.className = 'planb-modal-tab planb-modal-tab--active';
    this.writeTabBtn.textContent = 'Write (Markdown)';
    this.writeTabBtn.addEventListener('click', () => this.switchTab('write'));

    this.previewTabBtn = document.createElement('button');
    this.previewTabBtn.type = 'button';
    this.previewTabBtn.className = 'planb-modal-tab';
    this.previewTabBtn.textContent = 'Preview';
    this.previewTabBtn.addEventListener('click', () => this.switchTab('preview'));

    const hint = document.createElement('span');
    hint.className = 'planb-modal-hint';
    hint.textContent = 'First line shows on card • Full Markdown shows on attempt doc';

    tabBar.appendChild(this.writeTabBtn);
    tabBar.appendChild(this.previewTabBtn);
    tabBar.appendChild(hint);
    contentEl.appendChild(tabBar);

    // Multiline Markdown textarea
    this.textarea = document.createElement('textarea');
    this.textarea.className = 'planb-modal-textarea';
    this.textarea.rows = 9;
    this.textarea.placeholder = isNotes
      ? 'Enter review notes (Markdown & multiple lines supported)...\nFirst line will display as a summary on the card.'
      : 'Enter description (Markdown & multiple lines supported)...\nFirst line will display as a summary on the card.';
    this.textarea.value = initialVal;
    this.textarea.addEventListener('keydown', (evt) => {
      if ((evt.metaKey || evt.ctrlKey) && evt.key === 'Enter') {
        evt.preventDefault();
        void this.saveField();
      }
    });
    contentEl.appendChild(this.textarea);

    // Preview pane (hidden initially)
    this.previewEl = document.createElement('div');
    this.previewEl.className = 'planb-modal-preview markdown-rendered';
    this.previewEl.style.display = 'none';
    contentEl.appendChild(this.previewEl);

    // Footer action buttons
    const footer = document.createElement('div');
    footer.className = 'planb-modal-footer';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'planb-asset-btn planb-asset-btn--unreview';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => this.close());
    footer.appendChild(cancelBtn);

    const rightGroup = document.createElement('div');
    rightGroup.className = 'planb-modal-footer-right';

    if (isNotes) {
      const saveRejectBtn = document.createElement('button');
      saveRejectBtn.type = 'button';
      saveRejectBtn.className = 'planb-asset-btn planb-asset-btn--reject';
      saveRejectBtn.textContent = 'Save & 🚫 Reject';
      saveRejectBtn.addEventListener('click', () => void this.saveField('reject'));
      rightGroup.appendChild(saveRejectBtn);

      const saveReviewBtn = document.createElement('button');
      saveReviewBtn.type = 'button';
      saveReviewBtn.className = 'planb-asset-btn planb-asset-btn--review';
      saveReviewBtn.textContent = 'Save & 👀 Reviewed';
      saveReviewBtn.addEventListener('click', () => void this.saveField('review'));
      rightGroup.appendChild(saveReviewBtn);

      const saveApproveBtn = document.createElement('button');
      saveApproveBtn.type = 'button';
      saveApproveBtn.className = 'planb-asset-btn planb-asset-btn--approve';
      saveApproveBtn.textContent = 'Save & ✅ Approve';
      saveApproveBtn.addEventListener('click', () => void this.saveField('approve'));
      rightGroup.appendChild(saveApproveBtn);
    }

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'planb-asset-btn planb-asset-btn--restore';
    saveBtn.textContent = 'Save (⌘↵)';
    saveBtn.addEventListener('click', () => void this.saveField());
    rightGroup.appendChild(saveBtn);

    footer.appendChild(rightGroup);
    contentEl.appendChild(footer);

    // Focus textarea with cursor at end
    setTimeout(() => {
      this.textarea.focus();
      const len = this.textarea.value.length;
      this.textarea.setSelectionRange(len, len);
    }, 20);
  }

  private switchTab(tab: 'write' | 'preview'): void {
    this.activeTab = tab;
    if (tab === 'write') {
      this.writeTabBtn.classList.add('planb-modal-tab--active');
      this.previewTabBtn.classList.remove('planb-modal-tab--active');
      this.textarea.style.display = '';
      this.previewEl.style.display = 'none';
      this.textarea.focus();
    } else {
      this.writeTabBtn.classList.remove('planb-modal-tab--active');
      this.previewTabBtn.classList.add('planb-modal-tab--active');
      this.textarea.style.display = 'none';
      this.previewEl.style.display = '';
      this.previewEl.innerHTML = '';
      const md = this.textarea.value.trim();
      if (!md) {
        const empty = document.createElement('em');
        empty.className = 'planb-modal-empty';
        empty.textContent = '(Nothing to preview)';
        this.previewEl.appendChild(empty);
      } else {
        void MarkdownRenderer.render(
          this.app,
          md,
          this.previewEl,
          this.attemptFile.path,
          this.plugin
        );
      }
    }
  }

  private async saveField(followUpOp?: 'approve' | 'review' | 'reject'): Promise<void> {
    const normalized = this.textarea.value.replace(/\r\n?/g, '\n').trimEnd();
    await this.app.fileManager.processFrontMatter(this.attemptFile, (fm) => {
      fm[this.field] = normalized;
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
  }

  onClose(): void {
    this.contentEl.innerHTML = '';
  }
}

export function openFieldEditorModal(
  plugin: Plugin,
  assetId: string,
  attemptId: string,
  field: PlanBEditableField
): boolean {
  const attemptFile = findAssetAttemptFile(plugin.app, assetId, attemptId);
  if (!attemptFile) {
    new Notice(`Plan B Asset Action: could not find attempt "${attemptId}" for "${assetId}".`);
    return false;
  }
  new PlanBFieldEditorModal(plugin, attemptFile, assetId, attemptId, field).open();
  return true;
}

export async function executePlanBAssetAction(
  plugin: Plugin,
  params: PlanBAssetActionParams
): Promise<boolean> {
  const app = plugin.app;
  const op = (params.op || '').trim().toLowerCase() as PlanBAssetOp;
  const assetId = (params.asset || '').trim();
  const attemptId = (params.attempt || '').trim();

  if (!assetId) {
    new Notice('Plan B Asset Action: missing asset ID.');
    return false;
  }

  if (op === 'edit-notes') {
    if (!attemptId) {
      new Notice('Plan B Asset Action: missing attempt ID.');
      return false;
    }
    return openFieldEditorModal(plugin, assetId, attemptId, 'notes');
  }

  if (op === 'edit-description') {
    if (!attemptId) {
      new Notice('Plan B Asset Action: missing attempt ID.');
      return false;
    }
    return openFieldEditorModal(plugin, assetId, attemptId, 'description');
  }

  if (op === 'approve') {
    if (!attemptId) {
      new Notice('Plan B Asset Action: missing attempt ID to approve.');
      return false;
    }
    const itemFile = findAssetItemFile(app, assetId);
    if (!itemFile) {
      new Notice(`Plan B Asset Action: could not find asset/item note for "${assetId}".`);
      return false;
    }

    await app.fileManager.processFrontMatter(itemFile, (fm) => {
      fm.approved_attempt_id = attemptId;
    });

    // If the approved attempt was previously rejected, restore its status so it stays visible
    const attemptFile = findAssetAttemptFile(app, assetId, attemptId);
    if (attemptFile) {
      const attemptFm = app.metadataCache.getFileCache(attemptFile)?.frontmatter;
      if (attemptFm && attemptFm.status === 'rejected') {
        await app.fileManager.processFrontMatter(attemptFile, (fm) => {
          fm.status = 'unreviewed';
        });
      }
    }

    new Notice(`✅ Approved "${attemptId}" for ${assetId}`);
    return true;
  }

  if (op === 'unapprove') {
    const itemFile = findAssetItemFile(app, assetId);
    if (!itemFile) {
      new Notice(`Plan B Asset Action: could not find asset/item note for "${assetId}".`);
      return false;
    }

    let cleared = false;
    await app.fileManager.processFrontMatter(itemFile, (fm) => {
      if (!attemptId || String(fm.approved_attempt_id ?? '') === attemptId) {
        fm.approved_attempt_id = '';
        cleared = true;
      }
    });

    if (cleared) {
      new Notice(`Cleared approval for ${assetId}`);
    } else {
      new Notice(`"${attemptId}" is not the currently approved attempt for ${assetId}`);
    }
    return cleared;
  }

  if (op === 'reject') {
    if (!attemptId) {
      new Notice('Plan B Asset Action: missing attempt ID to reject.');
      return false;
    }
    const attemptFile = findAssetAttemptFile(app, assetId, attemptId);
    if (!attemptFile) {
      new Notice(`Plan B Asset Action: could not find attempt "${attemptId}" for "${assetId}".`);
      return false;
    }

    await app.fileManager.processFrontMatter(attemptFile, (fm) => {
      fm.status = 'rejected';
    });

    // Never leave a rejected attempt marked as the approved attempt on the parent asset/item
    const itemFile = findAssetItemFile(app, assetId);
    if (itemFile) {
      const itemFm = app.metadataCache.getFileCache(itemFile)?.frontmatter;
      if (itemFm && String(itemFm.approved_attempt_id ?? '') === attemptId) {
        await app.fileManager.processFrontMatter(itemFile, (fm) => {
          if (String(fm.approved_attempt_id ?? '') === attemptId) {
            fm.approved_attempt_id = '';
          }
        });
      }
    }

    new Notice(`🚫 Rejected "${attemptId}" (${assetId})`);
    return true;
  }

  if (op === 'review') {
    if (!attemptId) {
      new Notice('Plan B Asset Action: missing attempt ID to mark reviewed.');
      return false;
    }
    const attemptFile = findAssetAttemptFile(app, assetId, attemptId);
    if (!attemptFile) {
      new Notice(`Plan B Asset Action: could not find attempt "${attemptId}" for "${assetId}".`);
      return false;
    }

    await app.fileManager.processFrontMatter(attemptFile, (fm) => {
      fm.status = 'reviewed';
    });

    new Notice(`👀 Marked "${attemptId}" as reviewed`);
    return true;
  }

  if (op === 'unreview') {
    if (!attemptId) {
      new Notice('Plan B Asset Action: missing attempt ID to mark unreviewed.');
      return false;
    }
    const attemptFile = findAssetAttemptFile(app, assetId, attemptId);
    if (!attemptFile) {
      new Notice(`Plan B Asset Action: could not find attempt "${attemptId}" for "${assetId}".`);
      return false;
    }

    await app.fileManager.processFrontMatter(attemptFile, (fm) => {
      fm.status = 'unreviewed';
    });

    new Notice(`🆕 Marked "${attemptId}" as unreviewed`);
    return true;
  }

  if (op === 'restore') {
    if (!attemptId) {
      new Notice('Plan B Asset Action: missing attempt ID to restore.');
      return false;
    }
    const attemptFile = findAssetAttemptFile(app, assetId, attemptId);
    if (!attemptFile) {
      new Notice(`Plan B Asset Action: could not find attempt "${attemptId}" for "${assetId}".`);
      return false;
    }

    await app.fileManager.processFrontMatter(attemptFile, (fm) => {
      fm.status = 'unreviewed';
    });

    new Notice(`↩️ Restored "${attemptId}" (${assetId})`);
    return true;
  }

  new Notice(`Plan B Asset Action: unknown op "${op}".`);
  return false;
}

function renderAttemptHeader(
  plugin: Plugin,
  container: HTMLElement,
  assetId: string,
  attemptId: string,
  hasManualFields = false
): void {
  const app = plugin.app;
  container.innerHTML = '';

  const itemFile = findAssetItemFile(app, assetId);
  const itemFm = itemFile ? app.metadataCache.getFileCache(itemFile)?.frontmatter : null;
  const approvedId = String(itemFm?.approved_attempt_id ?? '');
  const isApproved = approvedId === attemptId;

  const attemptFile = findAssetAttemptFile(app, assetId, attemptId);
  const attemptFm = attemptFile ? app.metadataCache.getFileCache(attemptFile)?.frontmatter : null;
  const rawStatus = String(attemptFm?.status ?? '').trim().toLowerCase();
  const isRejected = rawStatus === 'rejected';
  const isReviewed = rawStatus === 'reviewed';

  // 1. Action toolbar
  const bar = document.createElement('div');
  bar.className = 'planb-asset-actions-bar';

  const statusPill = document.createElement('span');
  statusPill.className = `planb-asset-status ${
    isApproved
      ? 'planb-asset-status--approved'
      : isRejected
      ? 'planb-asset-status--rejected'
      : isReviewed
      ? 'planb-asset-status--reviewed'
      : 'planb-asset-status--unreviewed'
  }`;
  statusPill.textContent = isApproved
    ? '✅ Approved'
    : isRejected
    ? '🚫 Rejected'
    : isReviewed
    ? approvedId
      ? `👀 Reviewed (Approved: ${approvedId})`
      : '👀 Reviewed'
    : approvedId
    ? `🆕 Unreviewed (Approved: ${approvedId})`
    : '🆕 Unreviewed';
  bar.appendChild(statusPill);

  const makeBtn = (label: string, variant: string, op: PlanBAssetOp) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `planb-asset-btn planb-asset-btn--${variant}`;
    btn.textContent = label;
    btn.addEventListener('click', (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      void executePlanBAssetAction(plugin, { op, asset: assetId, attempt: attemptId }).then(() => {
        setTimeout(() => renderAttemptHeader(plugin, container, assetId, attemptId), 120);
      });
    });
    return btn;
  };

  if (isApproved) {
    bar.appendChild(makeBtn('❌ Unapprove', 'unapprove', 'unapprove'));
  } else {
    bar.appendChild(makeBtn('✅ Approve', 'approve', 'approve'));
  }

  if (!isRejected) {
    if (isReviewed) {
      bar.appendChild(makeBtn('↩️ Unreviewed', 'unreview', 'unreview'));
    } else {
      bar.appendChild(makeBtn('👀 Reviewed', 'review', 'review'));
    }
  }

  if (isRejected) {
    bar.appendChild(makeBtn('↩️ Restore', 'restore', 'restore'));
  } else {
    bar.appendChild(makeBtn('🚫 Reject', 'reject', 'reject'));
  }

  if (hasManualFields) {
    bar.appendChild(makeBtn('📝 Description', 'unreview', 'edit-description'));
    bar.appendChild(makeBtn('📝 Notes', 'unreview', 'edit-notes'));
  }

  container.appendChild(bar);

  // 2. Full Markdown Description & Review Notes blocks (skipped if note already uses :property[description] / :property[notes])
  if (hasManualFields) {
    return;
  }

  const fieldsWrap = document.createElement('div');
  fieldsWrap.className = 'planb-asset-fields';

  const addMarkdownField = (
    field: PlanBEditableField,
    headingLabel: string,
    emptyPlaceholder: string
  ) => {
    const section = document.createElement('div');
    section.className = 'planb-asset-field-section';

    const headerBtn = document.createElement('button');
    headerBtn.type = 'button';
    headerBtn.className = 'planb-asset-field-header';
    headerBtn.textContent = headingLabel;
    headerBtn.title = `Click to edit ${headingLabel}`;
    headerBtn.addEventListener('click', (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      openFieldEditorModal(plugin, assetId, attemptId, field);
    });
    section.appendChild(headerBtn);

    const bodyEl = document.createElement('div');
    bodyEl.className = 'planb-asset-field-body markdown-rendered';
    const rawText = String(attemptFm?.[field] ?? '').trim();

    if (!rawText) {
      const em = document.createElement('span');
      em.className = 'planb-asset-field-empty';
      em.textContent = emptyPlaceholder;
      bodyEl.appendChild(em);
    } else {
      const sourcePath = attemptFile?.path || '';
      void MarkdownRenderer.render(app, rawText, bodyEl, sourcePath, plugin);
    }

    section.appendChild(bodyEl);
    fieldsWrap.appendChild(section);
  };

  addMarkdownField('description', '📝 Description', 'No description yet.');
  addMarkdownField('notes', '📝 Notes', 'No review notes yet.');

  container.appendChild(fieldsWrap);
}

function detectEditableFieldFromBasesLabel(target: EventTarget | null): {
  field: PlanBEditableField;
  assetId: string;
  attemptId: string;
} | null {
  if (!(target instanceof Element)) {
    return null;
  }

  const labelEl = target.closest('.bases-cards-label');
  if (!labelEl) {
    return null;
  }

  const propEl = labelEl.closest('.bases-cards-property');
  const cardEl = labelEl.closest('.bases-cards-item');
  if (!cardEl) {
    return null;
  }

  const dataProp = (propEl?.getAttribute('data-property') || '').toLowerCase();
  const labelText = (labelEl.textContent || '').trim().toLowerCase();

  let field: PlanBEditableField | null = null;
  if (
    dataProp.includes('notes_preview') ||
    (labelText.includes('📝') && labelText.includes('note'))
  ) {
    field = 'notes';
  } else if (
    dataProp.includes('description_preview') ||
    (labelText.includes('📝') && labelText.includes('description'))
  ) {
    field = 'description';
  }

  if (!field) {
    return null;
  }

  // Extract asset & attempt from the card's existing obsidian://planb-asset action link
  const actionLink = cardEl.querySelector<HTMLAnchorElement>('a[href^="obsidian://planb-asset"]');
  if (!actionLink) {
    return null;
  }

  try {
    const href = actionLink.getAttribute('href') || '';
    const qIdx = href.indexOf('?');
    if (qIdx === -1) return null;
    const qs = new URLSearchParams(href.slice(qIdx + 1));
    const assetId = (qs.get('asset') || '').trim();
    const attemptId = (qs.get('attempt') || '').trim();
    if (!assetId || !attemptId) return null;
    return { field, assetId, attemptId };
  } catch {
    return null;
  }
}

export function registerPlanBAssetActions(plugin: Plugin): void {
  const activeHeaders = new Set<{
    el: HTMLElement;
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
    renderAttemptHeader(plugin, wrap, assetId, attemptId, hasManualFields);
    heading.parentElement?.insertBefore(wrap, heading);
    activeHeaders.add({ el: wrap, assetId, attemptId, hasManualFields });
  });

  // Keep any open attempt headers in sync whenever metadata changes
  plugin.registerEvent(
    plugin.app.metadataCache.on('changed', () => {
      for (const entry of activeHeaders) {
        if (!entry.el.isConnected) {
          activeHeaders.delete(entry);
          continue;
        }
        renderAttemptHeader(plugin, entry.el, entry.assetId, entry.attemptId, entry.hasManualFields);
      }
    })
  );
}
