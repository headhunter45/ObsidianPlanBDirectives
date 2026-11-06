import yaml from 'yaml';
import {
  ConditionSpec,
  DirectiveKind,
  DocumentState,
  ScalarValue,
} from '../src/core/types';

// Polyfills for older Qt QJSEngine environments
if (typeof String.prototype.trimEnd !== 'function') {
  String.prototype.trimEnd = function () {
    return this.replace(/\s+$/, '');
  };
}
if (typeof String.prototype.trimStart !== 'function') {
  String.prototype.trimStart = function () {
    return this.replace(/^\s+/, '');
  };
}
if (typeof Object.entries !== 'function') {
  Object.entries = function (obj: any): [string, any][] {
    if (obj === null || obj === undefined) return [];
    const out: [string, any][] = [];
    for (const k of Object.keys(obj)) {
      out.push([k, obj[k]]);
    }
    return out;
  };
}
if (typeof Object.values !== 'function') {
  Object.values = function (obj: any): any[] {
    if (obj === null || obj === undefined) return [];
    return Object.keys(obj).map((k) => obj[k]);
  };
}
if (typeof Object.getOwnPropertyDescriptors !== 'function') {
  Object.getOwnPropertyDescriptors = function (obj: any): any {
    if (obj === null || obj === undefined) return {};
    const out: Record<string, any> = {};
    for (const k of Object.getOwnPropertyNames(obj)) {
      const desc = Object.getOwnPropertyDescriptor(obj, k);
      if (desc !== undefined) out[k] = desc;
    }
    return out;
  };
}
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

export interface CommonStyleOptions {
  allowColorAndBackground?: boolean;
  allowBorderAndRadius?: boolean;
  allowPaddingAndMargin?: boolean;
}

export function resolveCommonStyleDeclarations(
  attrs: Record<string, string> | undefined,
  options: CommonStyleOptions = {}
): string[] {
  if (!attrs) return [];
  const {
    allowColorAndBackground = true,
    allowBorderAndRadius = true,
    allowPaddingAndMargin = true,
  } = options;

  const decls: string[] = [];

  if (allowColorAndBackground) {
    if (attrs.color !== undefined) {
      const val = escapeCssValue(attrs.color);
      if (val) decls.push(`color: ${val}`);
    }
    if (attrs.background !== undefined) {
      const val = escapeCssValue(attrs.background);
      if (val) decls.push(`background: ${val}`);
    }
  }

  if (allowBorderAndRadius) {
    if (attrs.border !== undefined) {
      const val = escapeCssValue(attrs.border);
      if (val) decls.push(`border: ${val}`);
    }
    if (attrs.radius !== undefined) {
      const val = escapeCssValue(attrs.radius);
      if (val) decls.push(`border-radius: ${val}`);
    }
  }

  if (allowPaddingAndMargin) {
    if (attrs.padding !== undefined) {
      const val = escapeCssValue(attrs.padding);
      if (val) decls.push(`padding: ${val}`);
    }
    if (attrs.margin !== undefined) {
      const val = escapeCssValue(attrs.margin);
      if (val) decls.push(`margin: ${val}`);
    }
  }

  return decls;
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

  const rawCss = attrs.css ?? attrs.color ?? attrs.name;
  if (rawCss !== undefined) {
    const escaped = escapeCssValue(rawCss);
    if (!escaped) {
      return {};
    }
    return { value: escaped, fromHex: false };
  }

  return {};
}

export function resolveBackgroundParam(
  _directiveName: string,
  attrs: Record<string, string> | undefined
): { property?: 'background-color' | 'background'; value?: string } {
  if (!attrs) return {};

  if (attrs.hex !== undefined) {
    const normalized = validateHexColor(attrs.hex);
    if (!normalized) {
      return {};
    }
    return { property: 'background-color', value: normalized };
  }

  if (attrs.name !== undefined) {
    const escaped = escapeCssValue(attrs.name);
    if (!escaped) {
      return {};
    }
    return { property: 'background-color', value: escaped };
  }

  const rawCss = attrs.css ?? attrs.background;
  if (rawCss !== undefined) {
    const escaped = escapeCssValue(rawCss);
    if (!escaped) {
      return {};
    }
    return { property: 'background', value: escaped };
  }

  return {};
}

export function resolveAnnotationAttrs(attrs: Record<string, string> | undefined): {
  message?: string;
} {
  if (!attrs) return {};
  const rawMsg = attrs.message ?? attrs.comment ?? attrs.note;
  const message =
    rawMsg !== undefined && String(rawMsg).trim() !== ''
      ? String(rawMsg).trim()
      : undefined;

  return { message };
}

export function resolveBorderAttrs(attrs: Record<string, string> | undefined): {
  css?: string;
  radius?: string;
} {
  if (!attrs) return {};
  const rawCss =
    attrs.css !== undefined
      ? escapeCssValue(attrs.css)
      : attrs.border !== undefined
      ? escapeCssValue(attrs.border)
      : '';
  const rawRadius = attrs.radius !== undefined ? escapeCssValue(attrs.radius) : '';

  return {
    css: rawCss || undefined,
    radius: rawRadius || undefined,
  };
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

function flattenChildrenArray(items: any[], out: any[] = []): any[] {
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (Array.isArray(item)) {
      flattenChildrenArray(item, out);
    } else {
      out.push(item);
    }
  }
  return out;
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
  const flatChildren = flattenChildrenArray(children)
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
      const commonDecls = resolveCommonStyleDeclarations(attrs);
      if (kind === 'container') {
        if (commonDecls.length > 0) {
          const tag = innerContent.includes('\n\n') ? 'div' : 'p';
          return `<${tag} style="${escapeHtml(commonDecls.join('; '))};">${innerContent}</${tag}>`;
        }
        return innerContent;
      }
      const styleAttr =
        commonDecls.length > 0 ? ` style="${escapeHtml(commonDecls.join('; '))};"` : '';
      return `<span${styleAttr}>${innerContent}</span>`;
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
        } else if (frontmatter && target in frontmatter) {
          val = resolveScalarValue(frontmatter[target]);
        } else {
          val = evalExpr(target);
        }
      }
      const text = escapeHtml(String(val !== undefined && val !== null ? val : ''));
      const styles = resolveCommonStyleDeclarations(attrs);
      const styleAttr = styles.length > 0 ? ` style="${escapeHtml(styles.join('; '))};"` : '';
      return `<span class="cd-var-pill"${styleAttr}>${text}</span>`;
    }

    case 'flag': {
      const key = label || attrs.name || attrs.flag || '';
      const raw = state.variables?.[key];
      const active = Boolean(resolveScalarValue(raw as any));
      const bg = active ? '#064e3b' : '#1e293b';
      const fg = active ? '#34d399' : '#94a3b8';
      const styles = [
        `background-color: ${bg}`,
        `color: ${fg}`,
        'font-family: monospace',
        'font-size: small',
        'padding: 1px 5px',
        ...resolveCommonStyleDeclarations(attrs),
      ];
      return `<span class="cd-flag-pill" style="${escapeHtml(styles.join('; '))};">${escapeHtml(
        key
      )}: <strong>${active ? 'TRUE' : 'FALSE'}</strong></span>`;
    }

    case 'color': {
      const { value } = resolveStyleParam('color', attrs);
      const tag = kind === 'container' ? (innerContent.includes('\n\n') ? 'div' : 'p') : 'span';
      const styles = resolveCommonStyleDeclarations(attrs);
      if (value) {
        styles.push(`color: ${value}`);
      }
      const styleAttr = styles.length > 0 ? ` style="${escapeHtml(styles.join('; '))};"` : '';
      return `<${tag}${styleAttr}>${innerContent}</${tag}>`;
    }

    case 'background': {
      const { property, value } = resolveBackgroundParam('background', attrs);
      const tag = kind === 'container' ? (innerContent.includes('\n\n') ? 'div' : 'p') : 'span';
      const pad = tag === 'span' ? '1px 5px' : '6px 10px';
      const styles: string[] = [];
      if (property && value) {
        styles.push(`${property}: ${value}`);
        if (attrs.padding === undefined) styles.push(`padding: ${pad}`);
      }
      styles.push(...resolveCommonStyleDeclarations(attrs));
      if (property && value) {
        styles.push(`${property}: ${value}`);
      }
      const styleAttr = styles.length > 0 ? ` style="${escapeHtml(styles.join('; '))};"` : '';
      return `<${tag}${styleAttr}>${innerContent}</${tag}>`;
    }

    case 'border': {
      const { css } = resolveBorderAttrs(attrs);
      const tag = kind === 'container' ? (innerContent.includes('\n\n') ? 'div' : 'p') : 'span';
      const styles = resolveCommonStyleDeclarations(attrs);
      if (css) styles.push(`border: ${css}`);
      const styleAttr = styles.length > 0 ? ` style="${escapeHtml(styles.join('; '))};"` : '';
      return `<${tag}${styleAttr}>${innerContent}</${tag}>`;
    }

    case 'comment': {
      const { message } = resolveAnnotationAttrs(attrs);
      const userDecls = resolveCommonStyleDeclarations(attrs, { allowColorAndBackground: false });
      // comment ignores color and background
      const styles: string[] = [
        'background-color: #fef3c7',
        'color: #92400e',
        'border-bottom: 2px dashed #f59e0b',
        'padding: 1px 4px',
        ...userDecls,
      ];
      const titleAttr = message ? ` title="${escapeHtml(message)}"` : '';
      if (kind !== 'container') {
        const bodySpan = `<span class="cd-comment-span" style="${escapeHtml(
          styles.join('; ')
        )};"${titleAttr}>${innerContent}</span>`;
        if (!message) {
          return bodySpan;
        }
        const chipStyles: string[] = [
          'background-color: #fde68a',
          'color: #78350f',
          'border-bottom: 2px dashed #f59e0b',
          'font-family: monospace',
          'font-size: small',
          'font-weight: bold',
          'padding: 1px 4px',
        ];
        const chipSpan = `<span class="cd-comment-chip" title="${escapeHtml(
          message
        )}" style="${escapeHtml(chipStyles.join('; '))};">[${escapeHtml(message)}]</span>`;
        return `${bodySpan}${chipSpan}`;
      }
      const tag = innerContent.includes('\n\n') ? 'div' : 'p';
      const chipHtml = message
        ? ` <span class="cd-comment-chip" title="${escapeHtml(
            message
          )}" style="background-color: #fde68a; color: #78350f; font-family: monospace; font-size: small; font-weight: bold; padding: 0px 4px;">[${escapeHtml(
            message
          )}]</span>`
        : '';
      return `<${tag} class="cd-comment-span" style="${escapeHtml(
        styles.join('; ')
      )};"${titleAttr}>${innerContent}${chipHtml}</${tag}>`;
    }

    case 'todo': {
      const { message } = resolveAnnotationAttrs(attrs);
      const userDecls = resolveCommonStyleDeclarations(attrs, { allowColorAndBackground: false });
      // todo ignores color and background
      const styles: string[] = [
        'background-color: #ffe4e6',
        'color: #9f1239',
        'border-bottom: 2px solid #f43f5e',
        'padding: 1px 4px',
        ...userDecls,
      ];
      const titleAttr = message ? ` title="${escapeHtml(message)}"` : '';
      if (kind !== 'container') {
        const badgeStyles: string[] = [
          'background-color: #e11d48',
          'color: #ffffff',
          'border-bottom: 2px solid #f43f5e',
          'font-family: monospace',
          'font-size: small',
          'font-weight: bold',
          'padding: 1px 4px',
        ];
        const badgeSpan = `<span class="cd-todo-badge" style="${escapeHtml(
          badgeStyles.join('; ')
        )};"${titleAttr}>TODO</span>`;
        const bodySpan = `<span class="cd-todo-span" style="${escapeHtml(
          styles.join('; ')
        )};"${titleAttr}>${innerContent}</span>`;
        if (!message) {
          return `${badgeSpan}${bodySpan}`;
        }
        const chipStyles: string[] = [
          'background-color: #fecdd3',
          'color: #881337',
          'border-bottom: 2px solid #f43f5e',
          'font-family: monospace',
          'font-size: small',
          'font-weight: bold',
          'padding: 1px 4px',
        ];
        const chipSpan = `<span class="cd-comment-chip cd-todo-chip" title="${escapeHtml(
          message
        )}" style="${escapeHtml(chipStyles.join('; '))};">[${escapeHtml(message)}]</span>`;
        return `${badgeSpan}${bodySpan}${chipSpan}`;
      }
      const tag = innerContent.includes('\n\n') ? 'div' : 'p';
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
      )};"${titleAttr}>${badgeHtml}${innerContent}${chipHtml}</${tag}>`;
    }

    case 'badge': {
      // badge ignores color, background, border, and radius
      const variant = attrs.variant || 'info';
      const palette: Record<string, { bg: string; fg: string }> = {
        success: { bg: '#064e3b', fg: '#34d399' },
        danger: { bg: '#881337', fg: '#fda4af' },
        warning: { bg: '#78350f', fg: '#fcd34d' },
        purple: { bg: '#4c1d95', fg: '#c4b5fd' },
        info: { bg: '#1e3a8a', fg: '#93c5fd' },
      };
      const colors = palette[variant] || palette.info;
      const text = innerContent || escapeHtml(attrs.text || 'Badge');
      const styles = [
        `background-color: ${colors.bg}`,
        `color: ${colors.fg}`,
        'font-family: monospace',
        'font-size: small',
        'font-weight: bold',
        'padding: 1px 6px',
        ...resolveCommonStyleDeclarations(attrs, {
          allowColorAndBackground: false,
          allowBorderAndRadius: false,
        }),
      ];
      return `<span class="cd-badge" style="${escapeHtml(styles.join('; '))};">${text}</span>`;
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

      const attrLabel = attrs.label ?? attrs.title;
      const attrBody = attrs.children ?? attrs.text;

      let resolvedTitle: string | undefined;
      let resolvedBody: string;

      if (kind === 'container') {
        resolvedTitle = attrLabel ?? label;
        resolvedBody = innerContent ? innerContent : attrBody ? escapeHtml(attrBody) : '';
      } else if (attrLabel !== undefined) {
        resolvedTitle = attrLabel;
        resolvedBody = innerContent ? innerContent : attrBody ? escapeHtml(attrBody) : '';
      } else if (attrBody !== undefined) {
        resolvedTitle = label;
        resolvedBody = escapeHtml(attrBody);
      } else {
        resolvedTitle = undefined;
        resolvedBody = innerContent;
      }

      const commonDecls = resolveCommonStyleDeclarations(attrs);

      if (kind === 'text') {
        if (!resolvedTitle) {
          const spanStyles = [
            `border-left: 3px solid ${theme.border}`,
            `background-color: ${theme.bg}`,
            'padding: 1px 6px',
            ...commonDecls,
          ];
          return `<span class="cd-callout" style="${escapeHtml(
            spanStyles.join('; ')
          )};">${resolvedBody}</span>`;
        }
        const titleStyles = [
          `border-left: 3px solid ${theme.border}`,
          `background-color: ${theme.bg}`,
          'font-weight: bold',
          `color: ${theme.title}`,
          'padding: 1px 4px 1px 6px',
          ...resolveCommonStyleDeclarations(attrs, {
            allowColorAndBackground: false,
            allowPaddingAndMargin: false,
          }),
        ];
        if (attrs.background !== undefined) {
          const bgVal = escapeCssValue(attrs.background);
          if (bgVal) titleStyles.push(`background: ${bgVal}`);
        }
        const bodyStyles = [
          `background-color: ${theme.bg}`,
          'padding: 1px 6px 1px 2px',
          ...commonDecls,
        ];
        const titleSpan = `<span class="cd-callout-title" style="${escapeHtml(
          titleStyles.join('; ')
        )};">${escapeHtml(resolvedTitle)}:</span>`;
        const bodySpan = `<span class="cd-callout" style="${escapeHtml(
          bodyStyles.join('; ')
        )};">${resolvedBody}</span>`;
        return `${titleSpan}${bodySpan}`;
      }

      const titleHtml = resolvedTitle
        ? `<div style="font-weight: bold; color: ${theme.title}; margin-bottom: 4px;">${escapeHtml(
            resolvedTitle
          )}</div>`
        : '';
      const divStyles = [
        `border-left: 4px solid ${theme.border}`,
        `background-color: ${theme.bg}`,
        'padding: 8px 12px',
        'margin: 8px 0',
        ...commonDecls,
      ];
      return `<div class="cd-callout" style="${escapeHtml(
        divStyles.join('; ')
      )};">${titleHtml}<div>${resolvedBody}</div></div>`;
    }

    case 'dialogue': {
      const speaker = attrs.speaker || label || 'Speaker';
      const mood = attrs.mood
        ? ` <span style="font-size: small; color: #64748b; font-style: italic;">(${escapeHtml(
            attrs.mood
          )})</span>`
        : '';
      const styles = [
        'border-left: 3px solid #6366f1',
        'padding: 6px 12px',
        'margin: 8px 0',
        ...resolveCommonStyleDeclarations(attrs),
      ];
      return `<div class="cd-dialogue" style="${escapeHtml(
        styles.join('; ')
      )};"><div style="font-weight: bold; color: #4f46e5;">${escapeHtml(
        speaker
      )}${mood}</div><div>${innerContent}</div></div>`;
    }

    case 'choice': {
      const flagKey = attrs.flag || attrs.var || '';
      const buttonLabel = attrs.label || label || 'Persist Live State to Default';
      const styles = [
        'border: 1px solid #4f46e5',
        'background-color: #1e1b4b',
        'color: #e0e7ff',
        'padding: 8px 12px',
        'margin: 8px 0',
        ...resolveCommonStyleDeclarations(attrs),
      ];
      const targetHint = flagKey ? ` (${escapeHtml(flagKey)})` : '';
      return `<div class="cd-choice" style="${escapeHtml(styles.join('; '))};">${
        innerContent ? `<div>${innerContent}</div>` : ''
      }<div style="margin-top: 4px;"><span style="background-color: #4f46e5; color: #ffffff; font-family: monospace; font-size: small; font-weight: bold; padding: 2px 8px;">[${escapeHtml(
        buttonLabel
      )}${targetHint}]</span></div></div>`;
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

export function extractYamlFrontmatterBlock(markdown: string): string | null {
  const normalized = String(markdown || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?|\u2028|\u2029/g, '\n');
  const lines = normalized.split('\n');

  let openIdx = -1;
  const maxScan = Math.min(lines.length, 6);
  for (let i = 0; i < maxScan; i++) {
    const trimmed = lines[i].trim();
    if (trimmed === '---') {
      openIdx = i;
      break;
    }
    // Allow leading blank lines or a single QOwnNotes headline before ---
    if (trimmed !== '' && !trimmed.startsWith('#') && i > 0) {
      break;
    }
  }

  if (openIdx === -1) {
    return null;
  }

  for (let j = openIdx + 1; j < lines.length; j++) {
    const trimmed = lines[j].trim();
    if (trimmed === '---' || trimmed === '...') {
      return lines.slice(openIdx + 1, j).join('\n');
    }
  }

  return null;
}

export function hasYamlFrontmatter(markdown: string): boolean {
  return extractYamlFrontmatterBlock(markdown) !== null;
}

export function parseMarkdownFrontmatterAndState(
  markdown: string,
  rootKey = 'state'
): {
  frontmatter: Record<string, any>;
  extractedState: DocumentState;
  hasStateFrontmatter: boolean;
} {
  const yamlBlock = extractYamlFrontmatterBlock(markdown);
  if (yamlBlock === null) {
    return {
      frontmatter: {},
      extractedState: { data: {}, variables: {}, arrays: {} },
      hasStateFrontmatter: false,
    };
  }

  try {
    const parsed = yaml.parse(yamlBlock) || {};
    const extractedState = extractStateFromFrontmatter(parsed, rootKey);
    const hasStateData =
      Object.keys(extractedState.variables || {}).length > 0 ||
      Object.keys(extractedState.arrays || {}).length > 0 ||
      Object.keys(extractedState.data || {}).length > 0;
    const hasStateFrontmatter = Boolean(
      (parsed && typeof parsed === 'object' && (rootKey in parsed || 'state' in parsed)) ||
        hasStateData
    );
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
  rootKey = 'state',
  fallbackFrontmatter?: Record<string, any>
): {
  markdown: string;
  extractedState: DocumentState;
  activeState: DocumentState;
  hasStateFrontmatter: boolean;
} {
  const { frontmatter, extractedState, hasStateFrontmatter } =
    parseMarkdownFrontmatterAndState(markdown, rootKey);
  const activeState = liveState || extractedState;
  const activeFrontmatter =
    Object.keys(frontmatter).length > 0 ? frontmatter : fallbackFrontmatter || {};
  const normalized = String(markdown || '').replace(/\r\n?|\u2028|\u2029/g, '\n');
  const lines = normalized.split('\n');

  const transformed = transformMarkdownLines(
    lines,
    activeState,
    activeFrontmatter,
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

export function buildNoteFileUrl(fullNoteFilePath: string): string {
  const raw = String(fullNoteFilePath || '').trim();
  if (!raw) {
    return '';
  }
  const normalized = raw.replace(/\\/g, '/');
  const encodedPath = normalized
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  if (encodedPath.startsWith('/')) {
    return `file://${encodedPath}`;
  }
  return `file:///${encodedPath}`;
}

export function renderInteractiveStateInspector(
  defaultState: DocumentState,
  liveState: DocumentState,
  noteFileUrl = '',
  debugNoteInfo?: string
): {
  html: string;
  actions: string[];
} {
  const actions: string[] = [];
  const baseUrl = String(noteFileUrl || '').trim();

  function makeActionLink(actionCmd: string, innerHtml: string, titleText?: string): string {
    const idx = actions.length;
    actions.push(actionCmd);
    const href = baseUrl ? `${baseUrl}#__qon_act_${idx}__` : `#__qon_act_${idx}__`;
    const titleAttr = titleText ? ` title="${escapeHtml(titleText)}"` : '';
    return `<a href="${escapeHtml(href)}"${titleAttr} style="text-decoration: none;">${innerHtml}</a>`;
  }

  const varEntries = Object.entries(liveState.variables || {});
  const arrEntries = Object.entries(liveState.arrays || {});
  const dataEntries = Object.entries(liveState.data || {});

  if (varEntries.length === 0 && arrEntries.length === 0 && dataEntries.length === 0) {
    const debugHtml = debugNoteInfo
      ? `<br/><span style="font-family: monospace; font-size: 10px; color: #94a3b8;">${escapeHtml(
          debugNoteInfo
        )}</span>`
      : '';
    return {
      html: `<div style="font-family: sans-serif; font-size: 11px; color: #64748b; padding: 4px;">
      <b>Custom Directives State</b><br/>
      <span>No <code>state:</code> block found in current note frontmatter.</span>${debugHtml}
    </div>`,
      actions,
    };
  }

  const isDirty = JSON.stringify(defaultState) !== JSON.stringify(liveState);
  const statusBadge = isDirty
    ? `<span style="background-color: #fef3c7; color: #b45309; font-family: monospace; font-size: 10px; font-weight: bold; padding: 1px 4px;">LIVE MODIFIED</span>`
    : `<span style="background-color: #e2e8f0; color: #475569; font-family: monospace; font-size: 10px; padding: 1px 4px;">IN SYNC</span>`;

  const resetBtn = makeActionLink(
    'reset',
    `<span style="background-color: #f1f5f9; color: #334155; font-family: sans-serif; font-size: 10px; padding: 1px 5px; border: 1px solid #cbd5e1;">Reset</span>`,
    'Reset live state to YAML frontmatter defaults'
  );
  const saveBtn = makeActionLink(
    'save',
    `<span style="background-color: #e0f2fe; color: #0369a1; font-family: sans-serif; font-size: 10px; font-weight: bold; padding: 1px 5px; border: 1px solid #7dd3fc;">Save to YAML</span>`,
    'Write current live state to note YAML frontmatter'
  );

  const rows: string[] = [];

  if (varEntries.length > 0) {
    rows.push(
      `<div style="margin-top: 6px; margin-bottom: 2px; font-size: 10px; font-weight: bold; color: #64748b; text-transform: uppercase;">Variables (${varEntries.length}) - Click to toggle or edit</div>`
    );
    rows.push(`<table width="100%" cellspacing="0" cellpadding="2" style="font-size: 11px;">`);
    for (const [key, val] of varEntries) {
      const defVal = defaultState.variables?.[key];
      const changed = JSON.stringify(val) !== JSON.stringify(defVal);
      const keyStyle = changed
        ? 'font-family: monospace; font-weight: bold; color: #d97706;'
        : 'font-family: monospace; color: #334155;';
      const encodedKey = encodeURIComponent(key);

      let valHtml = '';
      let keyHtml = `${escapeHtml(key)}${changed ? ' *' : ''}`;

      if (typeof val === 'boolean') {
        const bg = val ? '#064e3b' : '#1e293b';
        const fg = val ? '#34d399' : '#94a3b8';
        const pillHtml = `<span style="background-color: ${bg}; color: ${fg}; font-family: monospace; font-weight: bold; padding: 1px 6px;">${
          val ? 'TRUE' : 'FALSE'
        }</span>`;
        valHtml = makeActionLink(
          `toggle:${encodedKey}`,
          pillHtml,
          `Click to toggle ${key}`
        );
        keyHtml = makeActionLink(
          `toggle:${encodedKey}`,
          `<span style="${keyStyle}">${escapeHtml(key)}${changed ? ' *' : ''}</span>`,
          `Click to toggle ${key}`
        );
      } else if (isEnumVariable(val)) {
        const optionLinks = val.options.map((opt) => {
          const optStr = String(opt);
          const isCurrent = String(val.value) === optStr;
          const encodedOpt = encodeURIComponent(optStr);
          if (isCurrent) {
            return makeActionLink(
              `enum:${encodedKey}:${encodedOpt}`,
              `<span style="background-color: #312e81; color: #c7d2fe; font-family: monospace; font-weight: bold; padding: 1px 5px;">${escapeHtml(
                optStr
              )}</span>`,
              `Current value: ${optStr}`
            );
          }
          return makeActionLink(
            `enum:${encodedKey}:${encodedOpt}`,
            `<span style="background-color: #f1f5f9; color: #475569; font-family: monospace; padding: 1px 5px;">${escapeHtml(
              optStr
            )}</span>`,
            `Set ${key} to ${optStr}`
          );
        });
        valHtml = optionLinks.join(' ');
      } else if (typeof val === 'number') {
        const decBtn = makeActionLink(
          `dec:${encodedKey}`,
          `<span style="background-color: #f1f5f9; color: #334155; font-family: monospace; font-weight: bold; padding: 0px 5px;">-</span>`,
          `Decrement ${key}`
        );
        const editNumBtn = makeActionLink(
          `edit:${encodedKey}`,
          `<span style="font-family: monospace; color: #0284c7; font-weight: bold; padding: 0px 4px;">${escapeHtml(
            String(val)
          )}</span>`,
          `Click to enter a value for ${key}`
        );
        const incBtn = makeActionLink(
          `inc:${encodedKey}`,
          `<span style="background-color: #f1f5f9; color: #334155; font-family: monospace; font-weight: bold; padding: 0px 5px;">+</span>`,
          `Increment ${key}`
        );
        valHtml = `${decBtn} ${editNumBtn} ${incBtn}`;
        keyHtml = makeActionLink(
          `edit:${encodedKey}`,
          `<span style="${keyStyle}">${escapeHtml(key)}${changed ? ' *' : ''}</span>`,
          `Click to edit ${key}`
        );
      } else {
        valHtml = makeActionLink(
          `edit:${encodedKey}`,
          `<span style="font-family: monospace; color: #0284c7; font-weight: bold;">${escapeHtml(
            JSON.stringify(val)
          )}</span>`,
          `Click to edit ${key}`
        );
        keyHtml = makeActionLink(
          `edit:${encodedKey}`,
          `<span style="${keyStyle}">${escapeHtml(key)}${changed ? ' *' : ''}</span>`,
          `Click to edit ${key}`
        );
      }

      rows.push(
        `<tr><td style="${keyStyle}">${keyHtml}</td><td align="right">${valHtml}</td></tr>`
      );
    }
    rows.push(`</table>`);
  }

  if (arrEntries.length > 0) {
    rows.push(
      `<div style="margin-top: 6px; margin-bottom: 2px; font-size: 10px; font-weight: bold; color: #64748b; text-transform: uppercase;">Arrays (${arrEntries.length}) - Click item to toggle or [+] to add</div>`
    );
    for (const [arrKey, items] of arrEntries) {
      const defItems = defaultState.arrays?.[arrKey] || [];
      const changed = JSON.stringify(items) !== JSON.stringify(defItems);
      const encodedArrKey = encodeURIComponent(arrKey);

      const activeChips = items.map((item, idx) =>
        makeActionLink(
          `arr_del:${encodedArrKey}:${idx}`,
          `<span style="background-color: #e2e8f0; color: #0f172a; font-family: monospace; font-size: 10px; padding: 1px 5px;">${escapeHtml(
            String(item)
          )} x</span>`,
          `Remove "${String(item)}" from ${arrKey}`
        )
      );

      const removedDefaultChips = defItems
        .filter((defItem) => !items.some((it) => String(it) === String(defItem)))
        .map((defItem) =>
          makeActionLink(
            `arr_push:${encodedArrKey}:${encodeURIComponent(String(defItem))}`,
            `<span style="background-color: #f8fafc; color: #94a3b8; font-family: monospace; font-size: 10px; padding: 1px 5px;">+ ${escapeHtml(
              String(defItem)
            )}</span>`,
            `Restore "${String(defItem)}" to ${arrKey}`
          )
        );

      const addChip = makeActionLink(
        `arr_add:${encodedArrKey}`,
        `<span style="background-color: #e0f2fe; color: #0284c7; font-family: monospace; font-size: 10px; font-weight: bold; padding: 1px 5px;">[+]</span>`,
        `Add item to ${arrKey}`
      );

      const allChips = [...activeChips, ...removedDefaultChips, addChip].join(' ');
      rows.push(
        `<div style="font-size: 11px; margin-bottom: 4px;"><span style="font-family: monospace; font-weight: bold; color: ${
          changed ? '#d97706' : '#334155'
        };">${escapeHtml(arrKey)} (${items.length}):</span> ${allChips}</div>`
      );
    }
  }

  const html = `<div style="font-family: sans-serif; font-size: 11px; padding: 4px;">
    <div style="margin-bottom: 4px;"><b>Custom Directives</b> ${statusBadge} ${resetBtn} ${saveBtn}</div>
    ${rows.join('\n')}
  </div>`;

  return { html, actions };
}

/**
 * Generates compact, Qt QLabel-compatible HTML for the QOwnNotes Scripting Dock Panel
 * so the user can inspect all live flags, enums, scalars, and arrays at a glance.
 */
export function renderStateInspectorHtml(
  defaultState: DocumentState,
  liveState: DocumentState,
  debugNoteInfo?: string,
  noteFileUrl = ''
): string {
  return renderInteractiveStateInspector(defaultState, liveState, noteFileUrl, debugNoteInfo).html;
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

