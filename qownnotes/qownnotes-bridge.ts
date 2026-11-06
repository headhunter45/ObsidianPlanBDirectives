import yaml from 'yaml';
import {
  ConditionSpec,
  DirectiveKind,
  DocumentState,
  ScalarValue,
} from '../src/core/types';
import {
  cloneDocumentState,
  extractStateFromFrontmatter,
  isEnumVariable,
  resolveScalarValue,
  updateMarkdownFrontmatterState,
} from '../src/core/stateParser';
import {
  evaluateCondition,
  evaluateDynamicExpression,
} from '../src/core/conditionEngine';

export interface QOwnNotesDirectiveContext {
  kind: DirectiveKind;
  name: string;
  label?: string;
  attrs: Record<string, string>;
  state: DocumentState;
  frontmatter: Record<string, any>;
  children: string;
  evaluateCondition: (expr: ConditionSpec) => boolean;
  evaluateExpression: (expr: string) => any;
}

export type QOwnNotesDirectiveHandler = (
  ctx: QOwnNotesDirectiveContext
) => string | Record<string, any> | null | undefined;

export type QOwnNotesDirectiveRegistry = Record<string, QOwnNotesDirectiveHandler>;

interface ContainerDirectiveRange {
  startLine: number;
  endLine: number;
  colons: number;
  name: string;
  rawAttributes: string;
}

interface ContainerAnalysisResult {
  matchedContainers: ContainerDirectiveRange[];
  topLevelContainers: ContainerDirectiveRange[];
  unclosedOpenLines: Set<number>;
  orphanCloseLines: Set<number>;
}

const HEX_COLOR_REGEX =
  /^#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const BORDER_STYLE_KEYWORD_REGEX =
  /\b(solid|dashed|dotted|double|groove|ridge|inset|outset|none|hidden)\b/i;

export function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeCssValue(raw: string): string {
  return String(raw)
    .replace(/[;{}<>\\]/g, '')
    .trim();
}

export function validateHexColor(rawHex: string): string | null {
  const trimmed = String(rawHex).trim();
  if (!HEX_COLOR_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
}

export function resolveStyleParam(
  _directiveName: string,
  attrs: Record<string, string>
): { value?: string; fromHex?: boolean } {
  if (!attrs) return {};

  if (attrs.hex !== undefined) {
    const normalized = validateHexColor(attrs.hex);
    if (!normalized) {
      return {};
    }
    return { value: normalized, fromHex: true };
  }

  const rawCss = attrs.css ?? attrs.color ?? attrs.name ?? attrs.border;
  if (rawCss !== undefined) {
    const escaped = escapeCssValue(rawCss);
    if (!escaped) {
      return {};
    }
    return { value: escaped, fromHex: false };
  }

  return {};
}

function sanitizeOptionalColor(raw: string | undefined): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  const trimmed = String(raw).trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('#')) {
    return validateHexColor(trimmed) ?? undefined;
  }
  const escaped = escapeCssValue(trimmed);
  return escaped || undefined;
}

export function resolveAnnotationAttrs(attrs: Record<string, string> | undefined): {
  color?: string;
  bgColor?: string;
  message?: string;
} {
  if (!attrs) return {};
  const color = sanitizeOptionalColor(attrs.color);
  const bgColor = sanitizeOptionalColor(
    attrs.bgColor ?? attrs.bgcolor ?? attrs['background-color']
  );
  const rawMsg = attrs.message ?? attrs.comment ?? attrs.note;
  const message =
    rawMsg !== undefined && String(rawMsg).trim() !== ''
      ? String(rawMsg).trim()
      : undefined;

  return { color, bgColor, message };
}

/**
 * Parses a directive `{...}` attribute block into key-value pairs.
 * Supports quoted values, unquoted values, comma separators, `#id`, `.class`, and shorthand flags.
 */
export function parseDirectiveAttributes(rawAttrBlock: string): {
  validSyntax: boolean;
  attributes: Record<string, string>;
} {
  const trimmed = rawAttrBlock.trim();
  if (!trimmed) {
    return { validSyntax: true, attributes: {} };
  }

  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return { validSyntax: false, attributes: {} };
  }

  const inner = trimmed.slice(1, -1).trim();
  if (!inner) {
    return { validSyntax: true, attributes: {} };
  }

  const attributes: Record<string, string> = {};
  const classes: string[] = [];
  let i = 0;

  while (i < inner.length) {
    while (i < inner.length && (inner[i] === ' ' || inner[i] === '\t' || inner[i] === ',')) {
      i++;
    }
    if (i >= inner.length) break;

    const ch = inner[i];

    // Shorthand #id or .class
    if (ch === '#' || ch === '.') {
      const prefix = ch;
      i++;
      let token = '';
      while (
        i < inner.length &&
        inner[i] !== ' ' &&
        inner[i] !== '\t' &&
        inner[i] !== ',' &&
        inner[i] !== '"' &&
        inner[i] !== "'"
      ) {
        token += inner[i];
        i++;
      }
      if (!token) {
        return { validSyntax: false, attributes: {} };
      }
      if (prefix === '#') {
        attributes.id = token;
      } else {
        classes.push(token);
      }
      continue;
    }

    // Parse attribute key
    let key = '';
    while (
      i < inner.length &&
      inner[i] !== '=' &&
      inner[i] !== ' ' &&
      inner[i] !== '\t' &&
      inner[i] !== ','
    ) {
      if (inner[i] === '"' || inner[i] === "'" || inner[i] === '{' || inner[i] === '}') {
        return { validSyntax: false, attributes: {} };
      }
      key += inner[i];
      i++;
    }

    if (!key) {
      return { validSyntax: false, attributes: {} };
    }

    while (i < inner.length && (inner[i] === ' ' || inner[i] === '\t')) {
      i++;
    }

    if (i >= inner.length || inner[i] !== '=') {
      // Boolean shorthand attribute (e.g. `{isValid}`)
      attributes[key] = '';
      continue;
    }

    // Skip '='
    i++;
    while (i < inner.length && (inner[i] === ' ' || inner[i] === '\t')) {
      i++;
    }

    if (i >= inner.length) {
      return { validSyntax: false, attributes: {} };
    }

    const valStart = inner[i];
    if (valStart === '"' || valStart === "'") {
      const quote = valStart;
      i++;
      let val = '';
      let closed = false;
      while (i < inner.length) {
        const c = inner[i];
        if (c === '\\' && i + 1 < inner.length) {
          i++;
          val += inner[i];
          i++;
          continue;
        }
        if (c === quote) {
          closed = true;
          i++;
          break;
        }
        val += c;
        i++;
      }
      if (!closed) {
        return { validSyntax: false, attributes: {} };
      }
      attributes[key] = val;
    } else {
      let val = '';
      while (
        i < inner.length &&
        inner[i] !== ' ' &&
        inner[i] !== '\t' &&
        inner[i] !== ','
      ) {
        if (inner[i] === '"' || inner[i] === "'") {
          return { validSyntax: false, attributes: {} };
        }
        val += inner[i];
        i++;
      }
      attributes[key] = val;
    }
  }

  if (classes.length > 0) {
    attributes.class = classes.join(' ');
  }

  return { validSyntax: true, attributes };
}

export function analyzeContainerDirectives(fullText: string): ContainerAnalysisResult {
  const lines = fullText.split(/\r?\n/);
  const matchedContainers: ContainerDirectiveRange[] = [];
  const unclosedOpenLines = new Set<number>();
  const orphanCloseLines = new Set<number>();

  let inYamlFrontmatter = false;
  let inCodeFence = false;

  const openStack: Array<{
    lineIndex: number;
    colons: number;
    name: string;
    rawAttributes: string;
  }> = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (i === 0 && /^---\s*$/.test(line)) {
      inYamlFrontmatter = true;
      continue;
    }
    if (inYamlFrontmatter) {
      if (/^(?:---|\.\.\.)\s*$/.test(line)) {
        inYamlFrontmatter = false;
      }
      continue;
    }

    if (/^\s*(?:```|~~~)/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) {
      continue;
    }

    const openMatch = line.match(/^\s*(:{3,})([a-zA-Z0-9_-]+)(.*)$/);
    if (openMatch) {
      const colons = openMatch[1].length;
      const name = openMatch[2];
      const rawAttributes = openMatch[3] || '';

      while (openStack.length > 0 && openStack[openStack.length - 1].colons <= colons) {
        const unclosed = openStack.pop()!;
        unclosedOpenLines.add(unclosed.lineIndex);
      }

      openStack.push({
        lineIndex: i,
        colons,
        name,
        rawAttributes,
      });
      continue;
    }

    const closeMatch = line.match(/^\s*(:{3,})\s*$/);
    if (closeMatch) {
      const closeColons = closeMatch[1].length;

      let matchIdx = -1;
      for (let s = openStack.length - 1; s >= 0; s--) {
        if (openStack[s].colons === closeColons) {
          matchIdx = s;
          break;
        }
        if (openStack[s].colons > closeColons) {
          break;
        }
      }

      if (matchIdx === -1) {
        orphanCloseLines.add(i);
        continue;
      }

      while (openStack.length - 1 > matchIdx) {
        const unclosedInner = openStack.pop()!;
        unclosedOpenLines.add(unclosedInner.lineIndex);
      }

      const matchedOpen = openStack.pop()!;
      matchedContainers.push({
        startLine: matchedOpen.lineIndex,
        endLine: i,
        colons: matchedOpen.colons,
        name: matchedOpen.name,
        rawAttributes: matchedOpen.rawAttributes,
      });
    }
  }

  while (openStack.length > 0) {
    const unclosed = openStack.pop()!;
    unclosedOpenLines.add(unclosed.lineIndex);
  }

  matchedContainers.sort((a, b) => a.startLine - b.startLine);

  const topLevelContainers: ContainerDirectiveRange[] = [];
  for (const container of matchedContainers) {
    const lastTop = topLevelContainers[topLevelContainers.length - 1];
    if (!lastTop || container.startLine > lastTop.endLine) {
      topLevelContainers.push(container);
    }
  }

  return {
    matchedContainers,
    topLevelContainers,
    unclosedOpenLines,
    orphanCloseLines,
  };
}

/**
 * Converts a camelCase CSS property object into an inline CSS string.
 */
function styleObjectToString(styleObj: Record<string, any> | string | undefined): string {
  if (!styleObj) return '';
  if (typeof styleObj === 'string') return styleObj;
  const parts: string[] = [];
  for (const [k, v] of Object.entries(styleObj)) {
    if (v === undefined || v === null || v === '') continue;
    const cssKey = k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
    parts.push(`${cssKey}: ${escapeCssValue(String(v))}`);
  }
  return parts.join('; ');
}

/**
 * Lightweight React.createElement shim so custom directive files written for Obsidian
 * or the Web Playground work unmodified in QOwnNotes.
 */
function createReactShimElement(
  type: any,
  props: Record<string, any> | null,
  ...children: any[]
): string {
  const flatChildren = children
    .flat(Infinity)
    .filter((c) => c !== null && c !== undefined && c !== false)
    .map((c) => String(c))
    .join('');

  if (typeof type === 'function') {
    const res = type({ ...(props || {}), children: flatChildren });
    return res !== null && res !== undefined ? String(res) : '';
  }

  const tag = typeof type === 'string' && type ? type : 'span';
  const attrParts: string[] = [];

  if (props && typeof props === 'object') {
    if (props.style) {
      const styleStr = styleObjectToString(props.style);
      if (styleStr) {
        attrParts.push(`style="${escapeHtml(styleStr)}"`);
      }
    }
    if (props.className || props.class) {
      attrParts.push(`class="${escapeHtml(String(props.className || props.class))}"`);
    }
    if (props.title) {
      attrParts.push(`title="${escapeHtml(String(props.title))}"`);
    }
  }

  const openTag = attrParts.length > 0 ? `<${tag} ${attrParts.join(' ')}>` : `<${tag}>`;
  return `${openTag}${flatChildren}</${tag}>`;
}

/**
 * Compiles a custom directives JavaScript file (matching the Obsidian / Web Playground format)
 * into a QOwnNotesDirectiveRegistry.
 */
export function compileQOwnNotesCustomDirectives(sourceCode: string): {
  registry: QOwnNotesDirectiveRegistry;
  error: string | null;
} {
  if (!sourceCode || !sourceCode.trim()) {
    return { registry: {}, error: null };
  }

  try {
    const transformed = sourceCode.replace(/export\s+default\s+/, 'return ');
    const reactShim = {
      createElement: createReactShimElement,
      Fragment: 'span',
    };
    const factory = new Function('React', transformed);
    const exported = factory(reactShim);

    if (exported && typeof exported === 'object') {
      return { registry: exported as QOwnNotesDirectiveRegistry, error: null };
    }
    return {
      registry: {},
      error: 'Custom directives file must export a default object mapping directive names to functions.',
    };
  } catch (err: any) {
    return {
      registry: {},
      error: err?.message || String(err),
    };
  }
}

function formatCustomHandlerResult(
  result: string | Record<string, any> | null | undefined,
  defaultTag: 'span' | 'p' | 'div'
): string {
  if (result === null || result === undefined || result === false) {
    return '';
  }
  if (typeof result === 'string') {
    return result;
  }
  if (typeof result === 'object') {
    const tag = result.tag || defaultTag;
    const styleStr = styleObjectToString(result.style);
    const titleAttr = result.title ? ` title="${escapeHtml(String(result.title))}"` : '';
    const styleAttr = styleStr ? ` style="${escapeHtml(styleStr)}"` : '';
    const inner =
      result.html !== undefined
        ? String(result.html)
        : result.text !== undefined
        ? escapeHtml(String(result.text))
        : '';
    return `<${tag}${styleAttr}${titleAttr}>${inner}</${tag}>`;
  }
  return String(result);
}

/**
 * Renders a single directive (inline, leaf, or container) to QOwnNotes-compatible Markdown/HTML.
 */
function evaluateSingleDirective(
  kind: DirectiveKind,
  name: string,
  label: string | undefined,
  attrs: Record<string, string>,
  innerContent: string,
  state: DocumentState,
  frontmatter: Record<string, any>,
  customRegistry: QOwnNotesDirectiveRegistry
): string | null {
  const evalCond = (expr: ConditionSpec) => evaluateCondition(expr, state);
  const evalExpr = (expr: string) => evaluateDynamicExpression(expr, state);

  // Check user custom directives first so user overrides take priority
  if (customRegistry && typeof customRegistry[name] === 'function') {
    try {
      const ctx: QOwnNotesDirectiveContext = {
        kind,
        name,
        label,
        attrs,
        state,
        frontmatter,
        children: innerContent,
        evaluateCondition: evalCond,
        evaluateExpression: evalExpr,
      };
      const res = customRegistry[name](ctx);
      return formatCustomHandlerResult(res, kind === 'container' ? 'div' : 'span');
    } catch (err: any) {
      return `<span style="color: #e11d48; font-family: monospace;">[Error in :${escapeHtml(
        name
      )}: ${escapeHtml(err?.message || String(err))}]</span>`;
    }
  }

  switch (name) {
    case 'if':
    case 'unless': {
      const condResult = evaluateCondition(attrs, state);
      const show = name === 'if' ? condResult : !condResult;
      if (!show) {
        return '';
      }
      if (kind === 'container') {
        return innerContent;
      }
      return `<span>${innerContent}</span>`;
    }

    case 'var': {
      const target = label || attrs.name || attrs.var || attrs.id;
      let val: any = '';
      if (attrs.expr) {
        val = evalExpr(attrs.expr);
      } else if (target) {
        const rawVar = state.variables?.[target];
        if (rawVar !== undefined) {
          val = resolveScalarValue(rawVar);
        } else {
          val = evalExpr(target);
        }
      }
      const text = escapeHtml(String(val !== undefined && val !== null ? val : ''));
      return `<span class="cd-var-pill" style="background-color: #1e293b; color: #38bdf8; font-family: monospace; font-weight: bold; padding: 1px 4px;">${text}</span>`;
    }

    case 'flag': {
      const key = label || attrs.name || attrs.flag || '';
      const raw = state.variables?.[key];
      const active = Boolean(resolveScalarValue(raw as any));
      const bg = active ? '#064e3b' : '#1e293b';
      const fg = active ? '#34d399' : '#94a3b8';
      return `<span class="cd-flag-pill" style="background-color: ${bg}; color: ${fg}; font-family: monospace; font-size: small; padding: 1px 5px;">${escapeHtml(
        key
      )}: <strong>${active ? 'TRUE' : 'FALSE'}</strong></span>`;
    }

    case 'color': {
      const { value } = resolveStyleParam('color', attrs);
      const tag = kind === 'container' ? (innerContent.includes('\n\n') ? 'div' : 'p') : 'span';
      const styleAttr = value ? ` style="color: ${escapeHtml(value)};"` : '';
      return `<${tag}${styleAttr}>${innerContent}</${tag}>`;
    }

    case 'bgColor': {
      const { value } = resolveStyleParam('bgColor', attrs);
      const tag = kind === 'container' ? (innerContent.includes('\n\n') ? 'div' : 'p') : 'span';
      const pad = tag === 'span' ? '1px 5px' : '6px 10px';
      const styleAttr = value
        ? ` style="background-color: ${escapeHtml(value)}; padding: ${pad};"`
        : '';
      return `<${tag}${styleAttr}>${innerContent}</${tag}>`;
    }

    case 'border': {
      const { value } = resolveStyleParam('border', attrs);
      const tag = kind === 'container' ? (innerContent.includes('\n\n') ? 'div' : 'p') : 'span';
      let borderValue: string | undefined;
      if (value) {
        borderValue = BORDER_STYLE_KEYWORD_REGEX.test(value) ? value : `1px solid ${value}`;
      }
      const pad = tag === 'span' ? '1px 5px' : '6px 10px';
      const styleAttr = borderValue
        ? ` style="border: ${escapeHtml(borderValue)}; padding: ${pad};"`
        : '';
      return `<${tag}${styleAttr}>${innerContent}</${tag}>`;
    }

    case 'comment': {
      const { color, bgColor, message } = resolveAnnotationAttrs(attrs);
      const tag =
        kind === 'container' && innerContent.includes('\n\n')
          ? 'div'
          : kind === 'container'
          ? 'p'
          : 'span';
      const styles: string[] = [
        `background-color: ${bgColor || '#fef3c7'}`,
        'border-bottom: 2px dashed #f59e0b',
        'padding: 1px 4px',
      ];
      if (color) {
        styles.push(`color: ${color}`);
      } else if (!bgColor) {
        styles.push('color: #92400e');
      }
      const titleAttr = message ? ` title="${escapeHtml(message)}"` : '';
      const chipHtml = message
        ? ` <span class="cd-comment-chip" title="${escapeHtml(
            message
          )}" style="background-color: #fde68a; color: #78350f; font-family: monospace; font-size: small; font-weight: bold; padding: 0px 4px;">[${escapeHtml(
            message
          )}]</span>`
        : '';
      return `<${tag} class="cd-comment-span" style="${escapeHtml(
        styles.join('; ')
      )}"${titleAttr}>${innerContent}${chipHtml}</${tag}>`;
    }

    case 'todo': {
      const { color, bgColor, message } = resolveAnnotationAttrs(attrs);
      const tag =
        kind === 'container' && innerContent.includes('\n\n')
          ? 'div'
          : kind === 'container'
          ? 'p'
          : 'span';
      const styles: string[] = [
        `background-color: ${bgColor || '#ffe4e6'}`,
        'border-bottom: 2px solid #f43f5e',
        'padding: 1px 4px',
      ];
      if (color) {
        styles.push(`color: ${color}`);
      } else if (!bgColor) {
        styles.push('color: #9f1239');
      }
      const titleAttr = message ? ` title="${escapeHtml(message)}"` : '';
      const badgeHtml = `<span class="cd-todo-badge" style="background-color: #e11d48; color: #ffffff; font-family: monospace; font-size: small; font-weight: bold; padding: 0px 4px;">TODO</span> `;
      const chipHtml = message
        ? ` <span class="cd-comment-chip cd-todo-chip" title="${escapeHtml(
            message
          )}" style="background-color: #fecdd3; color: #881337; font-family: monospace; font-size: small; font-weight: bold; padding: 0px 4px;">[${escapeHtml(
            message
          )}]</span>`
        : '';
      return `<${tag} class="cd-todo-span" style="${escapeHtml(
        styles.join('; ')
      )}"${titleAttr}>${badgeHtml}${innerContent}${chipHtml}</${tag}>`;
    }

    case 'badge': {
      const variant = attrs.variant || attrs.color || 'info';
      const palette: Record<string, { bg: string; fg: string }> = {
        success: { bg: '#064e3b', fg: '#34d399' },
        danger: { bg: '#881337', fg: '#fda4af' },
        warning: { bg: '#78350f', fg: '#fcd34d' },
        purple: { bg: '#4c1d95', fg: '#c4b5fd' },
        info: { bg: '#1e3a8a', fg: '#93c5fd' },
      };
      const colors = palette[variant] || palette.info;
      const text = innerContent || escapeHtml(attrs.text || 'Badge');
      return `<span class="cd-badge" style="background-color: ${colors.bg}; color: ${colors.fg}; font-family: monospace; font-size: small; font-weight: bold; padding: 1px 6px;">${text}</span>`;
    }

    case 'callout': {
      const type = attrs.type || 'info';
      const borderColors: Record<string, { border: string; bg: string; title: string }> = {
        info: { border: '#3b82f6', bg: '#eff6ff', title: '#1d4ed8' },
        warning: { border: '#f59e0b', bg: '#fffbeb', title: '#b45309' },
        danger: { border: '#ef4444', bg: '#fef2f2', title: '#b91c1c' },
        success: { border: '#10b981', bg: '#ecfdf5', title: '#047857' },
      };
      const theme = borderColors[type] || borderColors.info;
      const titleHtml = label
        ? `<div style="font-weight: bold; color: ${theme.title}; margin-bottom: 4px;">${escapeHtml(
            label
          )}</div>`
        : '';
      return `<div class="cd-callout" style="border-left: 4px solid ${theme.border}; background-color: ${theme.bg}; padding: 8px 12px; margin: 8px 0;">${titleHtml}<div>${innerContent}</div></div>`;
    }

    case 'dialogue': {
      const speaker = attrs.speaker || label || 'Speaker';
      const mood = attrs.mood
        ? ` <span style="font-size: small; color: #64748b; font-style: italic;">(${escapeHtml(
            attrs.mood
          )})</span>`
        : '';
      return `<div class="cd-dialogue" style="border-left: 3px solid #6366f1; padding: 6px 12px; margin: 8px 0;"><div style="font-weight: bold; color: #4f46e5;">${escapeHtml(
        speaker
      )}${mood}</div><div>${innerContent}</div></div>`;
    }

    default:
      return null;
  }
}

/**
 * Scans and transforms inline (`:name[...]`) and leaf (`::name[...]`) directives on a single line,
 * preserving inline backtick code spans and leaving invalid or unknown directives untouched.
 */
export function transformInlineDirectivesOnLine(
  lineText: string,
  state: DocumentState,
  frontmatter: Record<string, any>,
  customRegistry: QOwnNotesDirectiveRegistry
): string {
  const len = lineText.length;
  let out = '';
  let i = 0;

  while (i < len) {
    // Preserve inline code spans `...`
    if (lineText[i] === '`') {
      let tickCount = 0;
      const start = i;
      while (i < len && lineText[i] === '`') {
        tickCount++;
        i++;
      }
      const closingTicks = '`'.repeat(tickCount);
      const closeIdx = lineText.indexOf(closingTicks, i);
      if (closeIdx !== -1) {
        i = closeIdx + tickCount;
        out += lineText.slice(start, i);
        continue;
      } else {
        out += lineText.slice(start);
        break;
      }
    }

    if (lineText[i] !== ':') {
      out += lineText[i];
      i++;
      continue;
    }

    let colonEnd = i;
    while (colonEnd < len && lineText[colonEnd] === ':') {
      colonEnd++;
    }
    const colons = colonEnd - i;

    const prevChar = i > 0 ? lineText[i - 1] : '';
    const isLeafAtStart = colons === 2 && /^\s*$/.test(lineText.slice(0, i));
    const isInline = colons === 1 && (i === 0 || !/[a-zA-Z0-9_\\]/.test(prevChar));

    if (!isLeafAtStart && !isInline) {
      out += lineText.slice(i, colonEnd);
      i = colonEnd;
      continue;
    }

    let nameEnd = colonEnd;
    while (nameEnd < len && /[a-zA-Z0-9_-]/.test(lineText[nameEnd])) {
      nameEnd++;
    }

    if (nameEnd === colonEnd) {
      out += lineText.slice(i, colonEnd);
      i = colonEnd;
      continue;
    }

    const name = lineText.slice(colonEnd, nameEnd);
    let cursor = nameEnd;

    let hasBracket = false;
    let labelContent = '';
    if (cursor < len && lineText[cursor] === '[') {
      hasBracket = true;
      let depth = 0;
      let j = cursor;
      const labelStart = cursor + 1;
      let labelEnd = -1;
      while (j < len) {
        const ch = lineText[j];
        if (ch === '\\' && j + 1 < len) {
          j += 2;
          continue;
        }
        if (ch === '[') {
          depth++;
        } else if (ch === ']') {
          depth--;
          if (depth === 0) {
            labelEnd = j;
            j++;
            break;
          }
        }
        j++;
      }
      if (depth !== 0 || labelEnd === -1) {
        // Unclosed `[` - leave as literal text
        out += lineText.slice(i, nameEnd);
        i = nameEnd;
        continue;
      }
      labelContent = lineText.slice(labelStart, labelEnd);
      cursor = j;
    }

    let hasBraces = false;
    let rawAttrBlock = '';
    if (cursor < len && lineText[cursor] === '{') {
      hasBraces = true;
      let depth = 0;
      let inQuote: '"' | "'" | null = null;
      let j = cursor;
      const braceStart = cursor;
      let braceEnd = -1;
      while (j < len) {
        const ch = lineText[j];
        if (ch === '\\' && j + 1 < len) {
          j += 2;
          continue;
        }
        if (inQuote) {
          if (ch === inQuote) {
            inQuote = null;
          }
          j++;
          continue;
        }
        if (ch === '"' || ch === "'") {
          inQuote = ch;
          j++;
          continue;
        }
        if (ch === '{') {
          depth++;
        } else if (ch === '}') {
          depth--;
          if (depth === 0) {
            j++;
            braceEnd = j;
            break;
          }
        }
        j++;
      }
      if (depth !== 0 || inQuote !== null || braceEnd === -1) {
        // Unclosed `{` - leave as literal text
        out += lineText.slice(i, nameEnd);
        i = nameEnd;
        continue;
      }
      rawAttrBlock = lineText.slice(braceStart, braceEnd);
      cursor = j;
    }

    if (!hasBracket && !hasBraces) {
      // Avoid turning plain `:word` in normal prose or URLs into a directive unless bracket/braces are present
      out += lineText.slice(i, cursor);
      i = cursor;
      continue;
    }

    const parsedAttrs = parseDirectiveAttributes(rawAttrBlock);
    if (!parsedAttrs.validSyntax) {
      out += lineText.slice(i, cursor);
      i = cursor;
      continue;
    }

    // Recursively transform any nested inline directives inside `[...]`
    const transformedInner = hasBracket
      ? transformInlineDirectivesOnLine(labelContent, state, frontmatter, customRegistry)
      : '';

    const kind: DirectiveKind = isLeafAtStart ? 'leaf' : 'text';
    const rendered = evaluateSingleDirective(
      kind,
      name,
      hasBracket ? labelContent : undefined,
      parsedAttrs.attributes,
      transformedInner,
      state,
      frontmatter,
      customRegistry
    );

    if (rendered === null) {
      // Unknown directive: preserve literal source
      out += lineText.slice(i, cursor);
    } else {
      out += rendered;
    }

    i = cursor;
  }

  return out;
}

/**
 * Recursively transforms container directives (`:::` / `::::`) and inline/leaf directives
 * across a slice of Markdown lines.
 */
function transformMarkdownLines(
  lines: string[],
  state: DocumentState,
  frontmatter: Record<string, any>,
  customRegistry: QOwnNotesDirectiveRegistry,
  isRootDocument: boolean
): string {
  const joined = lines.join('\n');
  const analysis = analyzeContainerDirectives(joined);
  const topContainers = analysis.topLevelContainers;

  const containerByStart = new Map<number, ContainerDirectiveRange>();
  for (const c of topContainers) {
    containerByStart.set(c.startLine, c);
  }

  const outLines: string[] = [];
  let inYamlFrontmatter = false;
  let inCodeFence = false;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (isRootDocument && i === 0 && /^---\s*$/.test(line)) {
      inYamlFrontmatter = true;
      outLines.push(line);
      i++;
      continue;
    }
    if (inYamlFrontmatter) {
      outLines.push(line);
      if (/^(?:---|\.\.\.)\s*$/.test(line)) {
        inYamlFrontmatter = false;
      }
      i++;
      continue;
    }

    if (/^\s*(?:```|~~~)/.test(line)) {
      inCodeFence = !inCodeFence;
      outLines.push(line);
      i++;
      continue;
    }
    if (inCodeFence) {
      outLines.push(line);
      i++;
      continue;
    }

    const matchedContainer = containerByStart.get(i);
    if (matchedContainer) {
      // Parse optional `[label]` and `{attrs}` on the opening fence
      const rawTail = matchedContainer.rawAttributes.trim();
      let label: string | undefined;
      let rawAttrBlock = rawTail;

      if (rawTail.startsWith('[')) {
        const closeBracket = rawTail.indexOf(']');
        if (closeBracket !== -1) {
          label = rawTail.slice(1, closeBracket);
          rawAttrBlock = rawTail.slice(closeBracket + 1).trim();
        }
      }

      const parsedFenceAttrs = parseDirectiveAttributes(rawAttrBlock);
      if (!parsedFenceAttrs.validSyntax) {
        // Malformed container fence attributes: leave the opening line as literal text
        outLines.push(
          transformInlineDirectivesOnLine(line, state, frontmatter, customRegistry)
        );
        i++;
        continue;
      }

      const innerLines = lines.slice(
        matchedContainer.startLine + 1,
        matchedContainer.endLine
      );
      const transformedInner = transformMarkdownLines(
        innerLines,
        state,
        frontmatter,
        customRegistry,
        false
      );

      const renderedContainer = evaluateSingleDirective(
        'container',
        matchedContainer.name,
        label,
        parsedFenceAttrs.attributes,
        transformedInner,
        state,
        frontmatter,
        customRegistry
      );

      if (renderedContainer === null) {
        // Unregistered container directive: preserve fences and transformed inner content
        outLines.push(line);
        outLines.push(transformedInner);
        outLines.push(lines[matchedContainer.endLine]);
      } else if (renderedContainer !== '') {
        outLines.push(renderedContainer);
      }

      i = matchedContainer.endLine + 1;
      continue;
    }

    outLines.push(
      transformInlineDirectivesOnLine(line, state, frontmatter, customRegistry)
    );
    i++;
  }

  return outLines.join('\n');
}

export function parseMarkdownFrontmatterAndState(
  markdown: string,
  rootKey = 'state'
): {
  frontmatter: Record<string, any>;
  extractedState: DocumentState;
  hasStateFrontmatter: boolean;
} {
  const fmRegex = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/;
  const match = markdown.match(fmRegex);
  if (!match) {
    return {
      frontmatter: {},
      extractedState: { data: {}, variables: {}, arrays: {} },
      hasStateFrontmatter: false,
    };
  }

  try {
    const parsed = yaml.parse(match[1]) || {};
    const hasStateFrontmatter = Boolean(
      parsed && typeof parsed === 'object' && rootKey in parsed
    );
    const extractedState = extractStateFromFrontmatter(parsed, rootKey);
    return {
      frontmatter: parsed,
      extractedState,
      hasStateFrontmatter,
    };
  } catch {
    return {
      frontmatter: {},
      extractedState: { data: {}, variables: {}, arrays: {} },
      hasStateFrontmatter: false,
    };
  }
}

/**
 * Main entry point called by QOwnNotes `preNoteToMarkdownHtmlHook`.
 * Transforms all matched container and inline/leaf directives in `markdown`
 * using `liveState` (or the YAML frontmatter state if `liveState` is null).
 */
export function transformMarkdownForQOwnNotes(
  markdown: string,
  liveState: DocumentState | null,
  customRegistry: QOwnNotesDirectiveRegistry = {},
  rootKey = 'state'
): {
  markdown: string;
  extractedState: DocumentState;
  activeState: DocumentState;
  hasStateFrontmatter: boolean;
} {
  const { frontmatter, extractedState, hasStateFrontmatter } =
    parseMarkdownFrontmatterAndState(markdown, rootKey);
  const activeState = liveState || extractedState;
  const lines = markdown.split(/\r?\n/);

  const transformed = transformMarkdownLines(
    lines,
    activeState,
    frontmatter,
    customRegistry,
    true
  );

  return {
    markdown: transformed,
    extractedState,
    activeState,
    hasStateFrontmatter,
  };
}

/**
 * Generates compact, Qt QLabel-compatible HTML for the QOwnNotes Scripting Dock Panel
 * so the user can inspect all live flags, enums, scalars, and arrays at a glance.
 */
export function renderStateInspectorHtml(
  defaultState: DocumentState,
  liveState: DocumentState
): string {
  const varEntries = Object.entries(liveState.variables || {});
  const arrEntries = Object.entries(liveState.arrays || {});
  const dataEntries = Object.entries(liveState.data || {});

  if (varEntries.length === 0 && arrEntries.length === 0 && dataEntries.length === 0) {
    return `<div style="font-family: sans-serif; font-size: 11px; color: #64748b; padding: 4px;">
      <b>Custom Directives State</b><br/>
      <span>No <code>state:</code> block found in current note frontmatter.</span>
    </div>`;
  }

  const isDirty = JSON.stringify(defaultState) !== JSON.stringify(liveState);
  const statusBadge = isDirty
    ? `<span style="background-color: #fef3c7; color: #b45309; font-family: monospace; font-size: 10px; font-weight: bold; padding: 1px 4px;">LIVE MODIFIED</span>`
    : `<span style="background-color: #e2e8f0; color: #475569; font-family: monospace; font-size: 10px; padding: 1px 4px;">IN SYNC</span>`;

  const rows: string[] = [];

  if (varEntries.length > 0) {
    rows.push(
      `<div style="margin-top: 6px; margin-bottom: 2px; font-size: 10px; font-weight: bold; color: #64748b; text-transform: uppercase;">Variables (${varEntries.length})</div>`
    );
    rows.push(`<table width="100%" cellspacing="0" cellpadding="2" style="font-size: 11px;">`);
    for (const [key, val] of varEntries) {
      const defVal = defaultState.variables?.[key];
      const changed = JSON.stringify(val) !== JSON.stringify(defVal);
      const keyStyle = changed
        ? 'font-family: monospace; font-weight: bold; color: #d97706;'
        : 'font-family: monospace; color: #334155;';

      let valHtml = '';
      if (typeof val === 'boolean') {
        const bg = val ? '#064e3b' : '#1e293b';
        const fg = val ? '#34d399' : '#94a3b8';
        valHtml = `<span style="background-color: ${bg}; color: ${fg}; font-family: monospace; font-weight: bold; padding: 0px 4px;">${
          val ? 'TRUE' : 'FALSE'
        }</span>`;
      } else if (isEnumVariable(val)) {
        valHtml = `<span style="background-color: #312e81; color: #c7d2fe; font-family: monospace; padding: 0px 4px;">${escapeHtml(
          String(val.value)
        )}</span> <span style="color: #64748b; font-size: 10px;">[${val.options
          .map((o) => escapeHtml(String(o)))
          .join(' | ')}]</span>`;
      } else {
        valHtml = `<span style="font-family: monospace; color: #0284c7; font-weight: bold;">${escapeHtml(
          JSON.stringify(val)
        )}</span>`;
      }

      rows.push(
        `<tr><td style="${keyStyle}">${escapeHtml(key)}${
          changed ? ' *' : ''
        }</td><td align="right">${valHtml}</td></tr>`
      );
    }
    rows.push(`</table>`);
  }

  if (arrEntries.length > 0) {
    rows.push(
      `<div style="margin-top: 6px; margin-bottom: 2px; font-size: 10px; font-weight: bold; color: #64748b; text-transform: uppercase;">Arrays (${arrEntries.length})</div>`
    );
    for (const [arrKey, items] of arrEntries) {
      const defItems = defaultState.arrays?.[arrKey];
      const changed = JSON.stringify(items) !== JSON.stringify(defItems);
      const chips =
        items.length > 0
          ? items
              .map(
                (item) =>
                  `<span style="background-color: #f1f5f9; color: #0f172a; font-family: monospace; font-size: 10px; padding: 0px 4px;">${escapeHtml(
                    String(item)
                  )}</span>`
              )
              .join(', ')
          : `<span style="color: #94a3b8; font-style: italic;">(empty)</span>`;
      rows.push(
        `<div style="font-size: 11px; margin-bottom: 3px;"><span style="font-family: monospace; font-weight: bold; color: ${
          changed ? '#d97706' : '#334155'
        };">${escapeHtml(arrKey)} (${items.length}):</span> ${chips}</div>`
      );
    }
  }

  return `<div style="font-family: sans-serif; font-size: 11px; padding: 4px;">
    <div style="margin-bottom: 4px;"><b>Custom Directives</b> ${statusBadge}</div>
    ${rows.join('\n')}
  </div>`;
}

export {
  cloneDocumentState,
  extractStateFromFrontmatter,
  isEnumVariable,
  resolveScalarValue,
  updateMarkdownFrontmatterState,
  evaluateCondition,
  evaluateDynamicExpression,
  ScalarValue,
  DocumentState,
};

