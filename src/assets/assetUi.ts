/**
 * Plan B asset review interface, drawn with plain DOM so both adapters share
 * it: the field editor (inside an Obsidian Modal or a NextWiki dialog), the
 * action bar on attempt pages, and the click target on Bases card labels.
 */
import {
  AttemptStatus,
  PlanBAssetOp,
  PlanBEditableField,
} from '../core/assetActions';

export interface FieldEditorOptions {
  field: PlanBEditableField;
  assetId: string;
  attemptId: string;
  initialValue: string;
  /** Draws markdown into the preview element. */
  renderPreview(el: HTMLElement, markdown: string): void;
  /** Saves the text, then runs the follow-up action if one was chosen. */
  onSave(value: string, followUpOp?: 'approve' | 'review' | 'reject'): Promise<void>;
  onCancel(): void;
}

/** Fills a dialog's content element with the notes or description editor. */
export function buildFieldEditor(contentEl: HTMLElement, options: FieldEditorOptions): void {
  contentEl.innerHTML = '';
  const isNotes = options.field === 'notes';
  let textarea: HTMLTextAreaElement;
  let previewEl: HTMLElement;
  let writeTabBtn: HTMLButtonElement;
  let previewTabBtn: HTMLButtonElement;

  const save = (followUpOp?: 'approve' | 'review' | 'reject') => {
    const normalized = textarea.value.replace(/\r\n?/g, '\n').trimEnd();
    void options.onSave(normalized, followUpOp);
  };

  const switchTab = (tab: 'write' | 'preview') => {
    if (tab === 'write') {
      writeTabBtn.classList.add('planb-modal-tab--active');
      previewTabBtn.classList.remove('planb-modal-tab--active');
      textarea.style.display = '';
      previewEl.style.display = 'none';
      textarea.focus();
      return;
    }
    writeTabBtn.classList.remove('planb-modal-tab--active');
    previewTabBtn.classList.add('planb-modal-tab--active');
    textarea.style.display = 'none';
    previewEl.style.display = '';
    previewEl.innerHTML = '';
    const md = textarea.value.trim();
    if (!md) {
      const empty = document.createElement('em');
      empty.className = 'planb-modal-empty';
      empty.textContent = '(Nothing to preview)';
      previewEl.appendChild(empty);
    } else {
      options.renderPreview(previewEl, md);
    }
  };

  // Title & subtitle
  const header = document.createElement('div');
  header.className = 'planb-modal-header';
  const title = document.createElement('h3');
  title.className = 'planb-modal-title';
  title.textContent = isNotes ? '📝 Edit Notes' : '📝 Edit Description';
  header.appendChild(title);
  const sub = document.createElement('div');
  sub.className = 'planb-modal-subtitle';
  sub.textContent = `${options.assetId}  •  ${options.attemptId}`;
  header.appendChild(sub);
  contentEl.appendChild(header);

  // Write / Preview tab bar
  const tabBar = document.createElement('div');
  tabBar.className = 'planb-modal-tabs';
  writeTabBtn = document.createElement('button');
  writeTabBtn.type = 'button';
  writeTabBtn.className = 'planb-modal-tab planb-modal-tab--active';
  writeTabBtn.textContent = 'Write (Markdown)';
  writeTabBtn.addEventListener('click', () => switchTab('write'));
  previewTabBtn = document.createElement('button');
  previewTabBtn.type = 'button';
  previewTabBtn.className = 'planb-modal-tab';
  previewTabBtn.textContent = 'Preview';
  previewTabBtn.addEventListener('click', () => switchTab('preview'));
  const hint = document.createElement('span');
  hint.className = 'planb-modal-hint';
  hint.textContent = 'First line shows on card • Full Markdown shows on attempt doc';
  tabBar.appendChild(writeTabBtn);
  tabBar.appendChild(previewTabBtn);
  tabBar.appendChild(hint);
  contentEl.appendChild(tabBar);

  // Multiline Markdown textarea
  textarea = document.createElement('textarea');
  textarea.className = 'planb-modal-textarea';
  textarea.rows = 9;
  textarea.placeholder = isNotes
    ? 'Enter review notes (Markdown & multiple lines supported)...\nFirst line will display as a summary on the card.'
    : 'Enter description (Markdown & multiple lines supported)...\nFirst line will display as a summary on the card.';
  textarea.value = options.initialValue;
  textarea.addEventListener('keydown', (evt) => {
    if ((evt.metaKey || evt.ctrlKey) && evt.key === 'Enter') {
      evt.preventDefault();
      save();
    }
  });
  contentEl.appendChild(textarea);

  // Preview pane (hidden initially)
  previewEl = document.createElement('div');
  previewEl.className = 'planb-modal-preview markdown-rendered';
  previewEl.style.display = 'none';
  contentEl.appendChild(previewEl);

  // Footer action buttons
  const footer = document.createElement('div');
  footer.className = 'planb-modal-footer';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'planb-asset-btn planb-asset-btn--unreview';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', () => options.onCancel());
  footer.appendChild(cancelBtn);

  const rightGroup = document.createElement('div');
  rightGroup.className = 'planb-modal-footer-right';
  const addButton = (label: string, variant: string, followUp?: 'approve' | 'review' | 'reject') => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `planb-asset-btn planb-asset-btn--${variant}`;
    btn.textContent = label;
    btn.addEventListener('click', () => save(followUp));
    rightGroup.appendChild(btn);
  };
  if (isNotes) {
    addButton('Save & 🚫 Reject', 'reject', 'reject');
    addButton('Save & 👀 Reviewed', 'review', 'review');
    addButton('Save & ✅ Approve', 'approve', 'approve');
  }
  addButton('Save (⌘↵)', 'restore');
  footer.appendChild(rightGroup);
  contentEl.appendChild(footer);

  // Focus textarea with cursor at end
  setTimeout(() => {
    textarea.focus();
    const len = textarea.value.length;
    textarea.setSelectionRange(len, len);
  }, 20);
}

export interface AttemptHeaderOptions {
  status: AttemptStatus;
  /** Whether the note already shows description and notes with :property[...]. */
  hasManualFields: boolean;
  /** Runs an action from the bar; the adapter redraws the header afterwards. */
  onAction(op: PlanBAssetOp): void;
  onEditField(field: PlanBEditableField): void;
  /** Draws markdown into an element. */
  renderMarkdown(el: HTMLElement, markdown: string): void;
}

/** Draws the status pill, action buttons and the description and notes fields. */
export function renderAttemptHeaderDom(container: HTMLElement, options: AttemptHeaderOptions): void {
  const { approvedId, isApproved, isRejected, isReviewed, attempt } = options.status;
  container.innerHTML = '';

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
      options.onAction(op);
    });
    return btn;
  };

  bar.appendChild(isApproved ? makeBtn('❌ Unapprove', 'unapprove', 'unapprove') : makeBtn('✅ Approve', 'approve', 'approve'));
  if (!isRejected) {
    bar.appendChild(isReviewed ? makeBtn('↩️ Unreviewed', 'unreview', 'unreview') : makeBtn('👀 Reviewed', 'review', 'review'));
  }
  bar.appendChild(isRejected ? makeBtn('↩️ Restore', 'restore', 'restore') : makeBtn('🚫 Reject', 'reject', 'reject'));
  if (options.hasManualFields) {
    bar.appendChild(makeBtn('📝 Description', 'unreview', 'edit-description'));
    bar.appendChild(makeBtn('📝 Notes', 'unreview', 'edit-notes'));
  }
  container.appendChild(bar);

  // 2. Full Markdown Description & Review Notes blocks (skipped if note already uses :property[description] / :property[notes])
  if (options.hasManualFields) {
    return;
  }

  const fieldsWrap = document.createElement('div');
  fieldsWrap.className = 'planb-asset-fields';
  const addMarkdownField = (field: PlanBEditableField, headingLabel: string, emptyPlaceholder: string) => {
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
      options.onEditField(field);
    });
    section.appendChild(headerBtn);

    const bodyEl = document.createElement('div');
    bodyEl.className = 'planb-asset-field-body markdown-rendered';
    const rawText = String(attempt?.frontmatter[field] ?? '').trim();
    if (!rawText) {
      const em = document.createElement('span');
      em.className = 'planb-asset-field-empty';
      em.textContent = emptyPlaceholder;
      bodyEl.appendChild(em);
    } else {
      options.renderMarkdown(bodyEl, rawText);
    }
    section.appendChild(bodyEl);
    fieldsWrap.appendChild(section);
  };
  addMarkdownField('description', '📝 Description', 'No description yet.');
  addMarkdownField('notes', '📝 Notes', 'No review notes yet.');
  container.appendChild(fieldsWrap);
}

/**
 * Finds the "📝 Description" or "📝 Notes" label a click landed on in a Bases
 * card, with the asset and attempt from the card's planb-asset action link.
 */
export function detectEditableFieldFromBasesLabel(target: EventTarget | null): {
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
  if (dataProp.includes('notes_preview') || (labelText.includes('📝') && labelText.includes('note'))) {
    field = 'notes';
  } else if (dataProp.includes('description_preview') || (labelText.includes('📝') && labelText.includes('description'))) {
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
