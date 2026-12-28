import React from 'react';
import { StateEffect, Range } from '@codemirror/state';
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { editorLivePreviewField } from 'obsidian';
import {
  analyzeContainerDirectives,
  compileInlineDirectiveSlice,
  evaluateCondition,
  parseContainerFenceLine,
  parseFrontmatterFromMarkdown,
  resolveAnnotationAttrs,
  resolveBackgroundParam,
  resolveBorderAttrs,
  resolveCommonStyleAttrs,
  resolveStyleParam,
  DocumentState,
  StateUpdaterFn,
  UpdateStateFn,
  DirectiveRegistry,
} from '../src/core';

/**
 * What the live preview needs from the app it runs in. The Obsidian plugin
 * class provides these, and so does the NextWiki adapter.
 */
export interface LivePreviewHost {
  directiveRegistry: DirectiveRegistry;
  getActiveStates(): { defaultState: DocumentState; liveState: DocumentState };
  getActiveFrontmatter(): Record<string, any>;
  getCurrentFilePath(): string;
  /** Saves the state a directive's updater returns and applies its changes to the live state. */
  applyStateUpdate(
    filePath: string,
    updater: StateUpdaterFn,
    changedVariables?: string[]
  ): Promise<void>;
}

export const liveStateRefreshEffect = StateEffect.define<number>();

const CONDITION_BASE_KEYS = [
  'flag',
  'var',
  'value',
  'expr',
  'cond',
  'item',
  'character',
  'scene',
];

function commonStyleToCssString(styleObj: React.CSSProperties): string {
  const parts: string[] = [];
  if (styleObj.color) parts.push(`color: ${styleObj.color};`);
  if (styleObj.backgroundColor) parts.push(`background-color: ${styleObj.backgroundColor};`);
  if (styleObj.background) parts.push(`background: ${styleObj.background};`);
  if (styleObj.border) parts.push(`border: ${styleObj.border};`);
  if (styleObj.borderRadius) parts.push(`border-radius: ${styleObj.borderRadius};`);
  if (styleObj.padding) parts.push(`padding: ${styleObj.padding};`);
  if (styleObj.margin) parts.push(`margin: ${styleObj.margin};`);
  return parts.join(' ');
}

/**
 * Synchronously converts a ReactNode into real DOM nodes inside `parent` so CodeMirror 6
 * `WidgetType.toDOM()` measures dimensions immediately on the same frame without async flicker.
 */
function appendReactNodeToDOM(
  node: React.ReactNode,
  parent: HTMLElement | DocumentFragment
): void {
  if (node === null || node === undefined || typeof node === 'boolean') {
    return;
  }

  if (typeof node === 'string' || typeof node === 'number') {
    parent.appendChild(document.createTextNode(String(node)));
    return;
  }

  if (Array.isArray(node)) {
    for (const child of node) {
      appendReactNodeToDOM(child, parent);
    }
    return;
  }

  if (React.isValidElement(node)) {
    const elem = node as React.ReactElement<any>;

    if (elem.type === React.Fragment) {
      appendReactNodeToDOM(elem.props?.children, parent);
      return;
    }

    if (typeof elem.type === 'function') {
      try {
        const rendered = (elem.type as any)(elem.props || {});
        appendReactNodeToDOM(rendered, parent);
      } catch {
        // A component that throws renders nothing in Live Preview.
      }
      return;
    }

    if (typeof elem.type === 'string') {
      const domEl = document.createElement(elem.type);
      const props = elem.props || {};

      for (const [k, v] of Object.entries(props)) {
        if (k === 'children' || k === 'key' || k === 'ref' || v === undefined || v === null) {
          continue;
        }
        if (k === 'className') {
          domEl.className = String(v);
        } else if (k === 'style' && typeof v === 'object') {
          Object.assign(domEl.style, v);
        } else if (k === 'onClick' && typeof v === 'function') {
          domEl.addEventListener('click', (evt) => {
            evt.stopPropagation();
            (v as any)(evt);
          });
        } else if (k === 'disabled') {
          if (v) domEl.setAttribute('disabled', 'disabled');
        } else if (typeof v === 'string' || typeof v === 'number') {
          domEl.setAttribute(k, String(v));
        }
      }

      appendReactNodeToDOM(props.children, domEl);
      parent.appendChild(domEl);
    }
  }
}

function isSelectionOverlapping(
  view: EditorView,
  from: number,
  to: number
): boolean {
  for (const range of view.state.selection.ranges) {
    if (range.from <= to && range.to >= from) {
      return true;
    }
  }
  return false;
}

function formatAttributeSummary(attrs: Record<string, string>): string {
  const entries = Object.entries(attrs);
  if (entries.length === 0) return '';
  return entries.map(([k, v]) => (v === '' ? k : `${k}="${v}"`)).join(' ');
}

function checkUndeclaredStateRefs(
  attrs: Record<string, string>,
  state: DocumentState
): string | null {
  if ('expr' in attrs && typeof attrs.expr === 'string') {
    return null;
  }
  const varKey = attrs.flag || attrs.var;
  if (varKey && !(varKey in (state.variables || {}))) {
    return `undeclared var: ${varKey}`;
  }
  const arrKey = attrs.isInArray || attrs.isIn || attrs.isNotIn;
  if (arrKey && !(arrKey in (state.arrays || {}))) {
    return `undeclared array: ${arrKey}`;
  }
  return null;
}

interface ScannedInlineDirective {
  tokenStart: number;
  tokenEnd: number;
  colons: number;
  dirName: string;
  rawDirective: string;
  hasBracket: boolean;
  bracketOpen: number;
  bracketClose: number;
  hasBrace: boolean;
  rawAttrs: string;
  unclosed: boolean;
}

/**
 * Balanced-bracket and balanced-brace scanner for inline (`:name[...]`) and leaf (`::name[...]`)
 * directives on a single line, supporting apostrophes (e.g. `children's`), nested `:color[...]`,
 * and `[[wikilinks]]` inside `[...]`.
 */
function scanInlineDirectivesOnLine(
  lineText: string,
  isInsideCode: (idx: number) => boolean,
  startOffset = 0,
  endOffset = lineText.length
): ScannedInlineDirective[] {
  const results: ScannedInlineDirective[] = [];
  const slice = lineText.slice(startOffset, endOffset);
  const headRegex = /(^|[^a-zA-Z0-9/:])(:{1,2})([a-zA-Z][a-zA-Z0-9_-]*)/g;
  let match: RegExpExecArray | null;

  while ((match = headRegex.exec(slice)) !== null) {
    const prefixLen = match[1].length;
    const tokenStart = startOffset + match.index + prefixLen;
    if (isInsideCode(tokenStart)) {
      continue;
    }

    const colons = match[2].length;
    const dirName = match[3];
    let pos = tokenStart + colons + dirName.length;

    let hasBracket = false;
    let bracketOpen = -1;
    let bracketClose = -1;
    let hasBrace = false;
    let rawAttrs = '';

    // 1. Optional balanced `[...]` (prose content: do NOT treat apostrophes `'` as string quotes)
    if (pos < endOffset && lineText[pos] === '[') {
      bracketOpen = pos;
      let depth = 0;
      let i = pos;
      while (i < endOffset) {
        const ch = lineText[i];
        if (ch === '\\' && i + 1 < endOffset) {
          i += 2;
          continue;
        }
        if (ch === '[') {
          depth++;
        } else if (ch === ']') {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
        i++;
      }

      if (depth !== 0) {
        // Unclosed `[` on this line
        results.push({
          tokenStart,
          tokenEnd: endOffset,
          colons,
          dirName,
          rawDirective: lineText.slice(tokenStart, endOffset),
          hasBracket: false,
          bracketOpen: -1,
          bracketClose: -1,
          hasBrace: false,
          rawAttrs: '',
          unclosed: true,
        });
        break;
      }

      hasBracket = true;
      bracketClose = i;
      pos = i;
    }

    // 2. Optional balanced `{...}` (attribute block: respect `"..."` and `'...'` quotes)
    if (pos < endOffset && lineText[pos] === '{') {
      const braceStart = pos;
      let i = pos + 1;
      let inQuote: '"' | "'" | null = null;
      let closedBrace = false;
      while (i < endOffset) {
        const ch = lineText[i];
        if (ch === '\\' && i + 1 < endOffset) {
          i += 2;
          continue;
        }
        if (inQuote) {
          if (ch === inQuote) inQuote = null;
          i++;
          continue;
        }
        if (ch === '"' || ch === "'") {
          inQuote = ch;
          i++;
          continue;
        }
        if (ch === '}') {
          i++;
          closedBrace = true;
          break;
        }
        i++;
      }

      if (!closedBrace) {
        results.push({
          tokenStart,
          tokenEnd: endOffset,
          colons,
          dirName,
          rawDirective: lineText.slice(tokenStart, endOffset),
          hasBracket,
          bracketOpen,
          bracketClose,
          hasBrace: false,
          rawAttrs: '',
          unclosed: true,
        });
        break;
      }

      hasBrace = true;
      rawAttrs = lineText.slice(braceStart, i);
      pos = i;
    }

    const tokenEnd = pos;
    results.push({
      tokenStart,
      tokenEnd,
      colons,
      dirName,
      rawDirective: lineText.slice(tokenStart, tokenEnd),
      hasBracket,
      bracketOpen,
      bracketClose,
      hasBrace,
      rawAttrs,
      unclosed: false,
    });

    headRegex.lastIndex = tokenEnd - startOffset;
  }

  return results;
}

class ContainerHeaderWidget extends WidgetType {
  constructor(
    private readonly colons: number,
    private readonly name: string,
    private readonly summary: string,
    private readonly statusLabel: string | null,
    private readonly statusKind: 'true' | 'false' | 'warn' | 'error' | null,
    private readonly colorSwatch: string | null,
    private readonly warningNote: string | null,
    private readonly targetPos: number
  ) {
    super();
  }

  eq(other: ContainerHeaderWidget): boolean {
    return (
      this.colons === other.colons &&
      this.name === other.name &&
      this.summary === other.summary &&
      this.statusLabel === other.statusLabel &&
      this.statusKind === other.statusKind &&
      this.colorSwatch === other.colorSwatch &&
      this.warningNote === other.warningNote &&
      this.targetPos === other.targetPos
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const pill = document.createElement('span');
    let pillClass = 'cd-lp-header-pill';
    if (this.statusKind === 'true') pillClass += ' cd-lp-header-pill--true';
    else if (this.statusKind === 'false') pillClass += ' cd-lp-header-pill--false';
    else if (this.statusKind === 'warn' || this.statusKind === 'error') {
      pillClass += ' cd-lp-header-pill--warn';
    }
    pill.className = pillClass;
    pill.title = 'Click to edit container directive';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'cd-lp-header-name';
    nameSpan.textContent = `${':'.repeat(this.colons)}${this.name}`;
    pill.appendChild(nameSpan);

    if (this.colorSwatch) {
      const swatch = document.createElement('span');
      swatch.className = 'cd-lp-color-swatch';
      swatch.style.backgroundColor = this.colorSwatch;
      pill.appendChild(swatch);
    }

    if (this.summary) {
      const sumSpan = document.createElement('span');
      sumSpan.className = 'cd-lp-header-summary';
      sumSpan.textContent = this.summary;
      pill.appendChild(sumSpan);
    }

    if (this.statusLabel && this.statusKind) {
      const statusSpan = document.createElement('span');
      statusSpan.className = `cd-lp-status-tag cd-lp-status-tag--${this.statusKind}`;
      statusSpan.textContent = this.statusLabel;
      pill.appendChild(statusSpan);
    }

    if (this.warningNote) {
      const warnSpan = document.createElement('span');
      warnSpan.className = 'cd-lp-status-tag cd-lp-status-tag--warn';
      warnSpan.textContent = this.warningNote;
      pill.appendChild(warnSpan);
    }

    pill.addEventListener('mousedown', (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      view.dispatch({
        selection: { anchor: this.targetPos },
        scrollIntoView: true,
      });
      view.focus();
    });

    return pill;
  }
}

class ContainerFooterWidget extends WidgetType {
  constructor(
    private readonly colons: number,
    private readonly name: string,
    private readonly targetPos: number
  ) {
    super();
  }

  eq(other: ContainerFooterWidget): boolean {
    return (
      this.colons === other.colons &&
      this.name === other.name &&
      this.targetPos === other.targetPos
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const pill = document.createElement('span');
    pill.className = 'cd-lp-footer-pill';
    pill.textContent = `${':'.repeat(this.colons)} /${this.name}`;
    pill.title = 'Click to edit closing ::: fence';
    pill.addEventListener('mousedown', (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      view.dispatch({
        selection: { anchor: this.targetPos },
        scrollIntoView: true,
      });
      view.focus();
    });
    return pill;
  }
}

class EndOfLineBadgeWidget extends WidgetType {
  constructor(
    private readonly label: string,
    private readonly kind: 'true' | 'false' | 'warn' | 'error'
  ) {
    super();
  }

  eq(other: EndOfLineBadgeWidget): boolean {
    return this.label === other.label && this.kind === other.kind;
  }

  toDOM(): HTMLElement {
    const badge = document.createElement('span');
    badge.className = `cd-lp-eol-badge cd-lp-status-tag--${this.kind}`;
    badge.textContent = this.label;
    return badge;
  }
}

class TodoPrefixWidget extends WidgetType {
  constructor(private readonly targetPos: number) {
    super();
  }

  eq(other: TodoPrefixWidget): boolean {
    return this.targetPos === other.targetPos;
  }

  toDOM(view: EditorView): HTMLElement {
    const badge = document.createElement('span');
    badge.className = 'cd-todo-badge';
    badge.textContent = 'TODO';
    badge.title = 'Click to edit :todo directive';
    badge.addEventListener('mousedown', (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      view.dispatch({ selection: { anchor: this.targetPos } });
      view.focus();
    });
    return badge;
  }
}

class AnnotationMessageChipWidget extends WidgetType {
  constructor(
    private readonly message: string,
    private readonly isTodo: boolean,
    private readonly targetPos: number
  ) {
    super();
  }

  eq(other: AnnotationMessageChipWidget): boolean {
    return (
      this.message === other.message &&
      this.isTodo === other.isTodo &&
      this.targetPos === other.targetPos
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const chip = document.createElement('span');
    chip.className = this.isTodo ? 'cd-comment-chip cd-todo-chip' : 'cd-comment-chip';
    chip.textContent = this.message;
    chip.title = this.message;
    chip.addEventListener('mousedown', (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      view.dispatch({ selection: { anchor: this.targetPos } });
      view.focus();
    });
    return chip;
  }
}

class InlineDirectiveWidget extends WidgetType {
  constructor(
    private readonly rawSlice: string,
    private readonly stateSignature: string,
    private readonly element: React.ReactNode,
    private readonly targetPos: number
  ) {
    super();
  }

  eq(other: InlineDirectiveWidget): boolean {
    return (
      this.rawSlice === other.rawSlice &&
      this.stateSignature === other.stateSignature &&
      this.targetPos === other.targetPos
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('span');
    wrapper.className = 'cd-lp-inline-widget';
    appendReactNodeToDOM(this.element, wrapper);

    wrapper.addEventListener('mousedown', (evt) => {
      // Allow interactive buttons inside directives (such as :choice) to handle their own click
      const target = evt.target as HTMLElement | null;
      if (target && target.closest('button, a, input, select')) {
        return;
      }
      evt.preventDefault();
      evt.stopPropagation();
      view.dispatch({
        selection: { anchor: this.targetPos },
      });
      view.focus();
    });

    return wrapper;
  }
}

interface EvaluatedContainer {
  startLine: number;
  endLine: number;
  colons: number;
  name: string;
  validSyntax: boolean;
  isActive: boolean;
  isCursorOnOpen: boolean;
  isCursorOnClose: boolean;
  isCursorInside: boolean;
  summary: string;
  statusLabel: string | null;
  statusKind: 'true' | 'false' | 'warn' | 'error' | null;
  warningNote: string | null;
  colorSwatch: string | null;
  lineStyle: string | null;
}

export function createLivePreviewExtension(plugin: LivePreviewHost) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = this.buildDecorations(view);
      }

      update(update: ViewUpdate): void {
        const stateRefreshed = update.transactions.some((tr) =>
          tr.effects.some((e) => e.is(liveStateRefreshEffect))
        );
        if (
          update.docChanged ||
          update.selectionSet ||
          update.viewportChanged ||
          stateRefreshed
        ) {
          this.decorations = this.buildDecorations(update.view);
        }
      }

      private buildDecorations(view: EditorView): DecorationSet {
        // Respect Obsidian's Source Mode vs Live Preview toggle
        const isLivePreview = view.state.field(editorLivePreviewField, false);
        if (isLivePreview === false) {
          return Decoration.none;
        }

        const doc = view.state.doc;
        const fullText = doc.toString();
        const { liveState } = plugin.getActiveStates();
        const parsedFm = parseFrontmatterFromMarkdown(fullText);
        const frontmatter =
          Object.keys(parsedFm).length > 0 ? parsedFm : plugin.getActiveFrontmatter();
        const stateSignature = JSON.stringify({ liveState, frontmatter });

        const handleUpdateState: UpdateStateFn = (updater, changedVariables) => {
          const targetPath = plugin.getCurrentFilePath();
          if (targetPath) {
            void plugin.applyStateUpdate(targetPath, updater, changedVariables);
          }
        };

        const analysis = analyzeContainerDirectives(fullText);
        const ranges: Range<Decoration>[] = [];
        const fenceLines = new Set<number>();

        // 1. Decorate unclosed opening fences (`:::if{...}` without matching `:::`)
        for (const lineIdx of analysis.unclosedOpenLines) {
          fenceLines.add(lineIdx);
          const line = doc.line(lineIdx + 1);
          ranges.push(
            Decoration.line({ class: 'cd-lp-line-error' }).range(line.from)
          );
          ranges.push(
            Decoration.widget({
              widget: new EndOfLineBadgeWidget('Unclosed ::: container', 'error'),
              side: 1,
            }).range(line.to)
          );
        }

        // 2. Decorate orphan closing fences (`:::` without matching opening fence)
        for (const lineIdx of analysis.orphanCloseLines) {
          fenceLines.add(lineIdx);
          const line = doc.line(lineIdx + 1);
          ranges.push(
            Decoration.line({ class: 'cd-lp-line-error' }).range(line.from)
          );
          ranges.push(
            Decoration.widget({
              widget: new EndOfLineBadgeWidget('Unmatched closing :::', 'error'),
              side: 1,
            }).range(line.to)
          );
        }

        // 3. Evaluate all matched containers
        const evaluatedContainers: EvaluatedContainer[] = [];
        for (const c of analysis.matchedContainers) {
          fenceLines.add(c.startLine);
          fenceLines.add(c.endLine);

          const openLine = doc.line(c.startLine + 1);
          const closeLine = doc.line(c.endLine + 1);
          const isCursorOnOpen = isSelectionOverlapping(view, openLine.from, openLine.to);
          const isCursorOnClose = isSelectionOverlapping(view, closeLine.from, closeLine.to);
          const isCursorInside = isSelectionOverlapping(view, openLine.from, closeLine.to);

          const parsed = parseContainerFenceLine(c.name, c.rawAttributes);
          if (!parsed.validSyntax) {
            evaluatedContainers.push({
              startLine: c.startLine,
              endLine: c.endLine,
              colons: c.colons,
              name: c.name,
              validSyntax: false,
              isActive: true,
              isCursorOnOpen,
              isCursorOnClose,
              isCursorInside,
              summary: c.rawAttributes.trim(),
              statusLabel: 'Invalid attributes',
              statusKind: 'error',
              warningNote: null,
              colorSwatch: null,
              lineStyle: null,
            });
            continue;
          }

          const attrs = parsed.attributes;
          const summary = formatAttributeSummary(attrs);
          let isActive = true;
          let statusLabel: string | null = null;
          let statusKind: 'true' | 'false' | 'warn' | 'error' | null = null;
          let warningNote: string | null = null;
          let colorSwatch: string | null = null;
          let lineStyle: string | null = null;

          if (c.name === 'if' || c.name === 'unless') {
            const hasConditionBase = CONDITION_BASE_KEYS.some((k) => attrs[k] !== undefined);
            if (!hasConditionBase) {
              isActive = true;
              statusLabel = 'Missing condition base';
              statusKind = 'warn';
            } else {
              const condVal = evaluateCondition(attrs as any, liveState);
              isActive = c.name === 'unless' ? !condVal : condVal;
              statusLabel = isActive ? 'TRUE' : isCursorInside ? 'FALSE (editing)' : 'FALSE (hidden)';
              statusKind = isActive ? 'true' : 'false';
              warningNote = checkUndeclaredStateRefs(attrs, liveState);
            }
            const common = resolveCommonStyleAttrs(attrs);
            if (isActive && Object.keys(common).length > 0) {
              lineStyle = commonStyleToCssString(common);
            }
          } else if (c.name === 'color' || c.name === 'textcolor') {
            const resolved = resolveStyleParam(c.name, attrs);
            const common = resolveCommonStyleAttrs(attrs);
            if (resolved.value) {
              common.color = resolved.value;
              colorSwatch = resolved.value;
              lineStyle = commonStyleToCssString(common);
            } else {
              statusLabel = 'Invalid color';
              statusKind = 'warn';
            }
          } else if (c.name === 'background') {
            const resolved = resolveBackgroundParam(c.name, attrs);
            const common = resolveCommonStyleAttrs(attrs);
            if (resolved.property && resolved.value) {
              colorSwatch = resolved.value;
              if (resolved.property === 'backgroundColor') {
                common.backgroundColor = resolved.value;
              } else {
                common.background = resolved.value;
              }
              if (!common.borderRadius) common.borderRadius = '3px';
              lineStyle = commonStyleToCssString(common);
            } else {
              statusLabel = 'Invalid background';
              statusKind = 'warn';
            }
          } else if (c.name === 'border') {
            const { css } = resolveBorderAttrs(attrs);
            const common = resolveCommonStyleAttrs(attrs);
            if (css) common.border = css;
            if (Object.keys(common).length > 0) {
              lineStyle = commonStyleToCssString(common);
            } else {
              statusLabel = 'Invalid border';
              statusKind = 'warn';
            }
          } else if (c.name === 'comment' || c.name === 'todo') {
            const { message } = resolveAnnotationAttrs(attrs);
            const common = resolveCommonStyleAttrs(attrs, {
              allowColorAndBackground: false,
            });
            if (Object.keys(common).length > 0) {
              lineStyle = commonStyleToCssString(common);
            }
            if (message) {
              statusLabel = message;
              statusKind = 'warn';
            }
          } else if (c.name === 'callout') {
            const type = attrs.type || 'info';
            const calloutLabel = attrs.label ?? attrs.title;
            const palette: Record<string, { border: string; bg: string }> = {
              info: { border: '#38bdf8', bg: 'rgba(12, 74, 110, 0.22)' },
              warning: { border: '#f59e0b', bg: 'rgba(120, 53, 15, 0.22)' },
              danger: { border: '#f43f5e', bg: 'rgba(136, 19, 55, 0.22)' },
              success: { border: '#10b981', bg: 'rgba(6, 78, 59, 0.22)' },
            };
            const theme = palette[type] || palette.info;
            const common = resolveCommonStyleAttrs(attrs);
            colorSwatch = theme.border;
            lineStyle = `border-left: 4px solid ${theme.border}; background-color: ${theme.bg}; padding-left: 10px; ${commonStyleToCssString(common)}`.trim();
            if (calloutLabel) {
              statusLabel = calloutLabel;
              statusKind = 'true';
            }
          } else if (c.name === 'dialogue' || c.name === 'choice') {
            const common = resolveCommonStyleAttrs(attrs);
            if (Object.keys(common).length > 0) {
              lineStyle = commonStyleToCssString(common);
            }
          } else if (!(c.name in plugin.directiveRegistry)) {
            statusLabel = 'Unknown directive';
            statusKind = 'warn';
          }

          evaluatedContainers.push({
            startLine: c.startLine,
            endLine: c.endLine,
            colons: c.colons,
            name: c.name,
            validSyntax: true,
            isActive,
            isCursorOnOpen,
            isCursorOnClose,
            isCursorInside,
            summary,
            statusLabel,
            statusKind,
            warningNote,
            colorSwatch,
            lineStyle,
          });
        }

        // Helper: check if a line is hidden by any enclosing collapsed container
        const isLineHiddenByContainer = (
          lineIdx: number,
          excludeContainer?: EvaluatedContainer
        ): boolean => {
          for (const ec of evaluatedContainers) {
            if (ec === excludeContainer) continue;
            if (lineIdx > ec.startLine && lineIdx <= ec.endLine) {
              if (!ec.isActive && !ec.isCursorInside) {
                return true;
              }
            }
          }
          return false;
        };

        // 4. Emit header/footer decorations for matched containers
        for (const ec of evaluatedContainers) {
          // If an outer parent container is collapsed, hide this nested container's fences too
          if (isLineHiddenByContainer(ec.startLine, ec)) {
            const openLine = doc.line(ec.startLine + 1);
            const closeLine = doc.line(ec.endLine + 1);
            ranges.push(Decoration.line({ class: 'cd-lp-line-hidden' }).range(openLine.from));
            ranges.push(Decoration.line({ class: 'cd-lp-line-hidden' }).range(closeLine.from));
            continue;
          }

          const openLine = doc.line(ec.startLine + 1);
          const closeLine = doc.line(ec.endLine + 1);

          if (!ec.validSyntax) {
            ranges.push(Decoration.line({ class: 'cd-lp-line-error' }).range(openLine.from));
            ranges.push(
              Decoration.widget({
                widget: new EndOfLineBadgeWidget('Invalid directive attributes', 'error'),
                side: 1,
              }).range(openLine.to)
            );
          } else if (ec.isCursorOnOpen) {
            if (ec.statusLabel && ec.statusKind) {
              const badgeText = ec.warningNote
                ? `${ec.statusLabel} (${ec.warningNote})`
                : ec.statusLabel;
              ranges.push(
                Decoration.widget({
                  widget: new EndOfLineBadgeWidget(badgeText, ec.statusKind),
                  side: 1,
                }).range(openLine.to)
              );
            }
          } else if (openLine.to > openLine.from) {
            ranges.push(
              Decoration.replace({
                widget: new ContainerHeaderWidget(
                  ec.colons,
                  ec.name,
                  ec.summary,
                  ec.statusLabel,
                  ec.statusKind,
                  ec.colorSwatch,
                  ec.warningNote,
                  openLine.to
                ),
              }).range(openLine.from, openLine.to)
            );
          }

          // Closing fence line
          if (!ec.isActive && !ec.isCursorInside) {
            ranges.push(Decoration.line({ class: 'cd-lp-line-hidden' }).range(closeLine.from));
          } else if (!ec.isCursorOnClose && closeLine.to > closeLine.from) {
            ranges.push(
              Decoration.replace({
                widget: new ContainerFooterWidget(ec.colons, ec.name, closeLine.to),
              }).range(closeLine.from, closeLine.to)
            );
          }
        }

        // 5. Walk lines to apply inner container line styles and inline/leaf directive widgets
        const lines = fullText.split(/\r?\n/);
        let inYamlFrontmatter = false;
        let inCodeFence = false;

        for (let i = 0; i < lines.length; i++) {
          const lineText = lines[i];

          if (i === 0 && /^---\s*$/.test(lineText)) {
            inYamlFrontmatter = true;
            continue;
          }
          if (inYamlFrontmatter) {
            if (/^(?:---|\.\.\.)\s*$/.test(lineText)) {
              inYamlFrontmatter = false;
            }
            continue;
          }

          if (/^\s*(?:```|~~~)/.test(lineText)) {
            inCodeFence = !inCodeFence;
            continue;
          }
          if (inCodeFence) {
            continue;
          }

          if (fenceLines.has(i)) {
            continue;
          }

          const cmLine = doc.line(i + 1);

          // Check enclosing matched containers for this content line
          const enclosing = evaluatedContainers.filter(
            (ec) => i > ec.startLine && i < ec.endLine
          );

          const isCollapsed = enclosing.some((ec) => !ec.isActive && !ec.isCursorInside);
          if (isCollapsed) {
            ranges.push(Decoration.line({ class: 'cd-lp-line-hidden' }).range(cmLine.from));
            continue;
          }

          if (enclosing.length > 0) {
            const isInactiveEditing = enclosing.some((ec) => !ec.isActive && ec.isCursorInside);
            const classes: string[] = [];
            if (isInactiveEditing) {
              classes.push('cd-lp-line-inactive-editing');
            } else {
              classes.push('cd-lp-line-active');
            }

            const styles = enclosing
              .map((ec) => ec.lineStyle)
              .filter((s): s is string => Boolean(s));

            ranges.push(
              Decoration.line({
                class: classes.join(' '),
                attributes: styles.length > 0 ? { style: styles.join(' ') } : undefined,
              }).range(cmLine.from)
            );
          }

          // 6. Scan visible content line for inline (`:name[...]`) and leaf (`::name[...]`) directives
          if (!lineText.includes(':')) {
            continue;
          }

          this.decorateInlineDirectivesOnLine(
            view,
            cmLine.from,
            lineText,
            liveState,
            frontmatter,
            stateSignature,
            handleUpdateState,
            ranges
          );
        }

        return Decoration.set(ranges, true);
      }

      private decorateInlineDirectivesOnLine(
        view: EditorView,
        lineFrom: number,
        lineText: string,
        liveState: DocumentState,
        frontmatter: Record<string, any>,
        stateSignature: string,
        handleUpdateState: UpdateStateFn,
        ranges: Range<Decoration>[],
        startOffset = 0,
        endOffset = lineText.length
      ): void {
        // Mask out inline code spans (`...`) so directives inside backticks are ignored
        const codeRanges: Array<[number, number]> = [];
        const codeRegex = /`+[^`]*`+/g;
        let codeMatch: RegExpExecArray | null;
        while ((codeMatch = codeRegex.exec(lineText)) !== null) {
          codeRanges.push([codeMatch.index, codeMatch.index + codeMatch[0].length]);
        }

        const isInsideCode = (idx: number): boolean =>
          codeRanges.some(([s, e]) => idx >= s && idx < e);

        const scanned = scanInlineDirectivesOnLine(
          lineText,
          isInsideCode,
          startOffset,
          endOffset
        );

        for (const item of scanned) {
          const absFrom = lineFrom + item.tokenStart;
          const absTo = lineFrom + item.tokenEnd;

          if (item.unclosed) {
            if (!isSelectionOverlapping(view, absFrom, absTo)) {
              ranges.push(
                Decoration.mark({
                  class: 'cd-lp-invalid-syntax',
                  attributes: { title: 'Unclosed inline directive bracket or brace' },
                }).range(absFrom, absTo)
              );
            }
            continue;
          }

          // Require either `[...]` / `{...}` or a known directive name in the registry
          if (
            !item.hasBracket &&
            !item.hasBrace &&
            !(item.dirName in plugin.directiveRegistry)
          ) {
            continue;
          }

          const isCursorOverlapping = isSelectionOverlapping(view, absFrom, absTo);

          // 1. Inline / leaf `:if` and `:unless`
          if (item.dirName === 'if' || item.dirName === 'unless') {
            const parsed = parseContainerFenceLine(item.dirName, item.rawAttrs);
            if (!parsed.validSyntax) {
              if (!isCursorOverlapping) {
                ranges.push(
                  Decoration.mark({
                    class: 'cd-lp-invalid-syntax',
                    attributes: { title: 'Invalid directive attributes' },
                  }).range(absFrom, absTo)
                );
              }
              continue;
            }

            const attrs = parsed.attributes;
            const summary = formatAttributeSummary(attrs);
            const hasConditionBase = CONDITION_BASE_KEYS.some((k) => attrs[k] !== undefined);
            const warningNote = hasConditionBase
              ? checkUndeclaredStateRefs(attrs, liveState)
              : null;

            let isActive = false;
            let statusLabel = 'FALSE';
            let statusKind: 'true' | 'false' | 'warn' = 'false';

            if (!hasConditionBase) {
              isActive = false;
              statusLabel = 'Missing condition base';
              statusKind = 'warn';
            } else {
              const condVal = evaluateCondition(attrs as any, liveState);
              isActive = item.dirName === 'unless' ? !condVal : condVal;
              statusLabel = isActive ? 'TRUE' : 'FALSE';
              statusKind = isActive ? 'true' : 'false';
            }

            // When condition is FALSE (or missing condition):
            // - If cursor is outside, render clickable inline condition pill (`:if ... FALSE`)
            // - If cursor is inside, reveal raw syntax + status badge after `}`
            if (!isActive) {
              if (isCursorOverlapping) {
                const badgeText = warningNote
                  ? `${statusLabel} (${warningNote})`
                  : statusLabel;
                ranges.push(
                  Decoration.widget({
                    widget: new EndOfLineBadgeWidget(badgeText, statusKind),
                    side: 1,
                  }).range(absTo)
                );
              } else {
                ranges.push(
                  Decoration.replace({
                    widget: new ContainerHeaderWidget(
                      item.colons,
                      item.dirName,
                      summary,
                      statusLabel,
                      statusKind,
                      null,
                      warningNote,
                      absFrom
                    ),
                  }).range(absFrom, absTo)
                );
              }
              continue;
            }

            // When condition is TRUE and item has `[...]`:
            // Keep the inner text `[bracketOpen + 1, bracketClose - 1]` as native, selectable
            // CodeMirror text (so mouse selection and cursor navigation never jump), and hide only
            // the `:if[` prefix and `]{...}` suffix when the cursor is not touching them!
            if (item.hasBracket && item.bracketOpen >= 0 && item.bracketClose > item.bracketOpen) {
              const prefixFrom = absFrom;
              const prefixTo = lineFrom + item.bracketOpen + 1;
              const suffixFrom = lineFrom + item.bracketClose - 1;
              const suffixTo = absTo;

              const isTouchingSyntax =
                isSelectionOverlapping(view, prefixFrom, prefixTo) ||
                isSelectionOverlapping(view, suffixFrom, suffixTo);

              if (isTouchingSyntax) {
                const badgeText = warningNote
                  ? `${statusLabel} (${warningNote})`
                  : statusLabel;
                ranges.push(
                  Decoration.widget({
                    widget: new EndOfLineBadgeWidget(badgeText, statusKind),
                    side: 1,
                  }).range(absTo)
                );
              } else {
                ranges.push(Decoration.replace({}).range(prefixFrom, prefixTo));
                ranges.push(Decoration.replace({}).range(suffixFrom, suffixTo));
              }

              // Recursively decorate any nested inline directives inside `[...]`
              if (item.bracketClose - 1 > item.bracketOpen + 1) {
                const innerFrom = lineFrom + item.bracketOpen + 1;
                const innerTo = lineFrom + item.bracketClose - 1;
                const common = resolveCommonStyleAttrs(attrs);
                const condStyleStr = commonStyleToCssString(common);
                if (condStyleStr) {
                  ranges.push(
                    Decoration.mark({
                      attributes: { style: condStyleStr },
                    }).range(innerFrom, innerTo)
                  );
                }

                this.decorateInlineDirectivesOnLine(
                  view,
                  lineFrom,
                  lineText,
                  liveState,
                  frontmatter,
                  stateSignature,
                  handleUpdateState,
                  ranges,
                  item.bracketOpen + 1,
                  item.bracketClose - 1
                );
              }
              continue;
            }
          }

          // 2. Inline styling directives (`:color[...]`, `:background[...]`, `:border[...]`)
          // Keep inner text as native selectable CodeMirror text with `Decoration.mark({ style })`
          if (
            (item.dirName === 'color' ||
              item.dirName === 'textcolor' ||
              item.dirName === 'background' ||
              item.dirName === 'border') &&
            item.hasBracket &&
            item.bracketOpen >= 0 &&
            item.bracketClose > item.bracketOpen
          ) {
            const parsed = parseContainerFenceLine(item.dirName, item.rawAttrs);
            if (!parsed.validSyntax) {
              if (!isCursorOverlapping) {
                ranges.push(
                  Decoration.mark({
                    class: 'cd-lp-invalid-syntax',
                    attributes: { title: 'Invalid directive attributes' },
                  }).range(absFrom, absTo)
                );
              }
              continue;
            }

            let styleStr = '';
            const common = resolveCommonStyleAttrs(parsed.attributes);

            if (item.dirName === 'border') {
              const { css } = resolveBorderAttrs(parsed.attributes);
              if (css) common.border = css;
              if (Object.keys(common).length === 0) {
                if (!isCursorOverlapping) {
                  ranges.push(
                    Decoration.mark({
                      class: 'cd-lp-invalid-syntax',
                      attributes: { title: 'Invalid border attributes' },
                    }).range(absFrom, absTo)
                  );
                }
                continue;
              }
              styleStr = commonStyleToCssString(common);
            } else if (item.dirName === 'background') {
              const resolved = resolveBackgroundParam(item.dirName, parsed.attributes);
              if (!resolved.property || !resolved.value) {
                if (!isCursorOverlapping) {
                  ranges.push(
                    Decoration.mark({
                      class: 'cd-lp-invalid-syntax',
                      attributes: { title: 'Invalid background value' },
                    }).range(absFrom, absTo)
                  );
                }
                continue;
              }
              if (resolved.property === 'backgroundColor') {
                common.backgroundColor = resolved.value;
              } else {
                common.background = resolved.value;
              }
              if (!common.padding) common.padding = '1px 4px';
              if (!common.borderRadius) common.borderRadius = '3px';
              styleStr = commonStyleToCssString(common);
            } else {
              const resolved = resolveStyleParam(item.dirName, parsed.attributes);
              if (!resolved.value) {
                if (!isCursorOverlapping) {
                  ranges.push(
                    Decoration.mark({
                      class: 'cd-lp-invalid-syntax',
                      attributes: { title: 'Invalid style value' },
                    }).range(absFrom, absTo)
                  );
                }
                continue;
              }
              common.color = resolved.value;
              styleStr = commonStyleToCssString(common);
            }

            const prefixFrom = absFrom;
            const prefixTo = lineFrom + item.bracketOpen + 1;
            const innerFrom = prefixTo;
            const innerTo = lineFrom + item.bracketClose - 1;
            const suffixFrom = innerTo;
            const suffixTo = absTo;

            const isTouchingSyntax =
              isSelectionOverlapping(view, prefixFrom, prefixTo) ||
              isSelectionOverlapping(view, suffixFrom, suffixTo);

            if (!isTouchingSyntax) {
              ranges.push(Decoration.replace({}).range(prefixFrom, prefixTo));
              ranges.push(Decoration.replace({}).range(suffixFrom, suffixTo));
            }
            if (innerTo > innerFrom) {
              ranges.push(
                Decoration.mark({
                  attributes: { style: styleStr },
                }).range(innerFrom, innerTo)
              );
              this.decorateInlineDirectivesOnLine(
                view,
                lineFrom,
                lineText,
                liveState,
                frontmatter,
                stateSignature,
                handleUpdateState,
                ranges,
                item.bracketOpen + 1,
                item.bracketClose - 1
              );
            }
            continue;
          }

          // 3. Inline annotation directives (`:comment[...]{...}`, `:todo[...]{...}`)
          // Keep inner text as native selectable CodeMirror text with `.cd-comment-span` / `.cd-todo-span`
          // and append the inline message chip widget right after the span when `message` is provided.
          if (
            (item.dirName === 'comment' || item.dirName === 'todo') &&
            item.hasBracket &&
            item.bracketOpen >= 0 &&
            item.bracketClose > item.bracketOpen
          ) {
            const parsed = parseContainerFenceLine(item.dirName, item.rawAttrs);
            if (!parsed.validSyntax) {
              if (!isCursorOverlapping) {
                ranges.push(
                  Decoration.mark({
                    class: 'cd-lp-invalid-syntax',
                    attributes: { title: 'Invalid directive attributes' },
                  }).range(absFrom, absTo)
                );
              }
              continue;
            }

            const { message } = resolveAnnotationAttrs(parsed.attributes);
            const isTodo = item.dirName === 'todo';
            const common = resolveCommonStyleAttrs(parsed.attributes, {
              allowColorAndBackground: false,
            });
            const styleStr = commonStyleToCssString(common);

            const prefixFrom = absFrom;
            const prefixTo = lineFrom + item.bracketOpen + 1;
            const innerFrom = prefixTo;
            const innerTo = lineFrom + item.bracketClose - 1;
            const suffixFrom = innerTo;
            const suffixTo = absTo;

            const isTouchingSyntax =
              isSelectionOverlapping(view, prefixFrom, prefixTo) ||
              isSelectionOverlapping(view, suffixFrom, suffixTo);

            if (!isTouchingSyntax) {
              if (isTodo) {
                ranges.push(
                  Decoration.replace({
                    widget: new TodoPrefixWidget(prefixFrom),
                  }).range(prefixFrom, prefixTo)
                );
              } else {
                ranges.push(Decoration.replace({}).range(prefixFrom, prefixTo));
              }

              if (message) {
                ranges.push(
                  Decoration.replace({
                    widget: new AnnotationMessageChipWidget(message, isTodo, suffixFrom),
                  }).range(suffixFrom, suffixTo)
                );
              } else {
                ranges.push(Decoration.replace({}).range(suffixFrom, suffixTo));
              }
            }

            if (innerTo > innerFrom) {
              const markAttrs: Record<string, string> = {};
              if (styleStr) markAttrs.style = styleStr;
              if (message) markAttrs.title = message;

              ranges.push(
                Decoration.mark({
                  class: isTodo ? 'cd-todo-span' : 'cd-comment-span',
                  attributes: Object.keys(markAttrs).length > 0 ? markAttrs : undefined,
                }).range(innerFrom, innerTo)
              );

              this.decorateInlineDirectivesOnLine(
                view,
                lineFrom,
                lineText,
                liveState,
                frontmatter,
                stateSignature,
                handleUpdateState,
                ranges,
                item.bracketOpen + 1,
                item.bracketClose - 1
              );
            }
            continue;
          }

          // 4. Value/widget directives (`:var[...]`, `:flag[...]`, `:badge[...]`, `::choice[...]`, etc.)
          if (isCursorOverlapping) {
            continue;
          }

          const compiled = compileInlineDirectiveSlice(
            item.rawDirective,
            liveState,
            plugin.directiveRegistry,
            handleUpdateState,
            frontmatter
          );

          if (!compiled.validSyntax) {
            ranges.push(
              Decoration.mark({
                class: 'cd-lp-invalid-syntax',
                attributes: { title: 'Invalid directive attributes' },
              }).range(absFrom, absTo)
            );
            continue;
          }

          ranges.push(
            Decoration.replace({
              widget: new InlineDirectiveWidget(
                item.rawDirective,
                stateSignature,
                compiled.element,
                absFrom
              ),
            }).range(absFrom, absTo)
          );
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );
}

