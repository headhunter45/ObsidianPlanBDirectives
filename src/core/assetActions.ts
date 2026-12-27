/**
 * Plan B asset review rules, shared by the Obsidian and NextWiki adapters.
 *
 * An asset has one `asset/item` note (with `approved_attempt_id`) and any
 * number of `asset/attempt` notes (with `status`). The rules here only read
 * and write frontmatter through an AssetNoteStore, so each app supplies its
 * own note lookup, frontmatter writer and notices.
 */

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

export interface AssetNote {
  path: string;
  frontmatter: Record<string, any>;
}

export interface AssetNoteStore {
  /** Every markdown note with its current frontmatter. */
  notes(): AssetNote[];
  /** Sets frontmatter keys on a note, leaving the rest alone. */
  setProperties(path: string, patch: Record<string, any>): Promise<void>;
  notify(message: string): void;
}

/** What an edit-notes or edit-description action asks the adapter to open. */
export interface AssetFieldEditRequest {
  field: PlanBEditableField;
  assetId: string;
  attemptId: string;
  attempt: AssetNote;
}

export function findAssetItem(store: AssetNoteStore, assetId: string): AssetNote | null {
  for (const note of store.notes()) {
    const fm = note.frontmatter;
    if (fm && fm.document_type === 'asset/item' && String(fm.asset_id ?? '') === assetId) {
      return note;
    }
  }
  return null;
}

export function findAssetAttempt(
  store: AssetNoteStore,
  assetId: string,
  attemptId: string
): AssetNote | null {
  for (const note of store.notes()) {
    const fm = note.frontmatter;
    if (
      fm &&
      fm.document_type === 'asset/attempt' &&
      String(fm.asset_id ?? '') === assetId &&
      String(fm.attempt_id ?? '') === attemptId
    ) {
      return note;
    }
  }
  return null;
}

/** Finds the attempt note for an edit, or tells the user it is missing. */
export function fieldEditRequest(
  store: AssetNoteStore,
  assetId: string,
  attemptId: string,
  field: PlanBEditableField
): AssetFieldEditRequest | null {
  const attempt = findAssetAttempt(store, assetId, attemptId);
  if (!attempt) {
    store.notify(`Plan B Asset Action: could not find attempt "${attemptId}" for "${assetId}".`);
    return null;
  }
  return { field, assetId, attemptId, attempt };
}

/**
 * Runs an asset action. Field edits return an AssetFieldEditRequest for the
 * adapter to open its editor; every other action returns whether it changed
 * anything.
 */
export async function runAssetAction(
  store: AssetNoteStore,
  params: PlanBAssetActionParams
): Promise<boolean | AssetFieldEditRequest> {
  const op = (params.op || '').trim().toLowerCase() as PlanBAssetOp;
  const assetId = (params.asset || '').trim();
  const attemptId = (params.attempt || '').trim();

  if (!assetId) {
    store.notify('Plan B Asset Action: missing asset ID.');
    return false;
  }

  if (op === 'edit-notes' || op === 'edit-description') {
    if (!attemptId) {
      store.notify('Plan B Asset Action: missing attempt ID.');
      return false;
    }
    return fieldEditRequest(store, assetId, attemptId, op === 'edit-notes' ? 'notes' : 'description') ?? false;
  }

  if (op === 'approve') {
    if (!attemptId) {
      store.notify('Plan B Asset Action: missing attempt ID to approve.');
      return false;
    }
    const item = findAssetItem(store, assetId);
    if (!item) {
      store.notify(`Plan B Asset Action: could not find asset/item note for "${assetId}".`);
      return false;
    }
    await store.setProperties(item.path, { approved_attempt_id: attemptId });

    // If the approved attempt was previously rejected, restore its status so it stays visible
    const attempt = findAssetAttempt(store, assetId, attemptId);
    if (attempt && attempt.frontmatter.status === 'rejected') {
      await store.setProperties(attempt.path, { status: 'unreviewed' });
    }
    store.notify(`✅ Approved "${attemptId}" for ${assetId}`);
    return true;
  }

  if (op === 'unapprove') {
    const item = findAssetItem(store, assetId);
    if (!item) {
      store.notify(`Plan B Asset Action: could not find asset/item note for "${assetId}".`);
      return false;
    }
    const cleared = !attemptId || String(item.frontmatter.approved_attempt_id ?? '') === attemptId;
    if (cleared) {
      await store.setProperties(item.path, { approved_attempt_id: '' });
      store.notify(`Cleared approval for ${assetId}`);
    } else {
      store.notify(`"${attemptId}" is not the currently approved attempt for ${assetId}`);
    }
    return cleared;
  }

  const statusOps: Partial<Record<PlanBAssetOp, { status: string; missing: string; done: string }>> = {
    reject: { status: 'rejected', missing: 'to reject', done: `🚫 Rejected "${attemptId}" (${assetId})` },
    review: { status: 'reviewed', missing: 'to mark reviewed', done: `👀 Marked "${attemptId}" as reviewed` },
    unreview: { status: 'unreviewed', missing: 'to mark unreviewed', done: `🆕 Marked "${attemptId}" as unreviewed` },
    restore: { status: 'unreviewed', missing: 'to restore', done: `↩️ Restored "${attemptId}" (${assetId})` },
  };
  const statusOp = statusOps[op];
  if (statusOp) {
    if (!attemptId) {
      store.notify(`Plan B Asset Action: missing attempt ID ${statusOp.missing}.`);
      return false;
    }
    const attempt = findAssetAttempt(store, assetId, attemptId);
    if (!attempt) {
      store.notify(`Plan B Asset Action: could not find attempt "${attemptId}" for "${assetId}".`);
      return false;
    }
    await store.setProperties(attempt.path, { status: statusOp.status });

    if (op === 'reject') {
      // Never leave a rejected attempt marked as the approved attempt on the parent asset/item
      const item = findAssetItem(store, assetId);
      if (item && String(item.frontmatter.approved_attempt_id ?? '') === attemptId) {
        await store.setProperties(item.path, { approved_attempt_id: '' });
      }
    }
    store.notify(statusOp.done);
    return true;
  }

  store.notify(`Plan B Asset Action: unknown op "${op}".`);
  return false;
}

export interface AttemptStatus {
  approvedId: string;
  isApproved: boolean;
  isRejected: boolean;
  isReviewed: boolean;
  item: AssetNote | null;
  attempt: AssetNote | null;
}

export function attemptStatus(store: AssetNoteStore, assetId: string, attemptId: string): AttemptStatus {
  const item = findAssetItem(store, assetId);
  const approvedId = String(item?.frontmatter.approved_attempt_id ?? '');
  const attempt = findAssetAttempt(store, assetId, attemptId);
  const rawStatus = String(attempt?.frontmatter.status ?? '').trim().toLowerCase();
  return {
    approvedId,
    isApproved: approvedId === attemptId,
    isRejected: rawStatus === 'rejected',
    isReviewed: rawStatus === 'reviewed',
    item,
    attempt,
  };
}
