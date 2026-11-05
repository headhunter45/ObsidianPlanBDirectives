import React from 'react';
import { DirectiveContext } from './types';
import { logCompilerNotice } from './logger';

const HEX_COLOR_REGEX = /^#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const PHRASING_NODE_TYPES = new Set([
  'text',
  'emphasis',
  'strong',
  'delete',
  'inlineCode',
  'link',
  'image',
  'break',
  'textDirective',
]);

const BORDER_STYLE_KEYWORD_REGEX =
  /\b(solid|dashed|dotted|double|groove|ridge|inset|outset|none|hidden)\b/i;

/**
 * Escapes a CSS property value string by stripping characters that could break
 * out of a CSS declaration or HTML style attribute.
 */
export function escapeCssValue(raw: string): string {
  return String(raw)
    .replace(/[;{}<>\\]/g, '')
    .trim();
}

/**
 * Validates a hex color string (#RGB, #RGBA, #RRGGBB, #RRGGBBAA, with or without leading #).
 * Returns normalized '#...' string if valid, or null if invalid.
 */
export function validateHexColor(rawHex: string): string | null {
  const trimmed = String(rawHex).trim();
  if (!HEX_COLOR_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
}

/**
 * Resolves the color or CSS value from directive attributes (hex, name, css, color, border).
 * Logs a repeatable warning if hex is invalid and returns undefined.
 */
export function resolveStyleParam(
  directiveName: string,
  attrs: Record<string, string>
): { value?: string; fromHex?: boolean } {
  if (!attrs) return {};

  if (attrs.hex !== undefined) {
    const normalized = validateHexColor(attrs.hex);
    if (!normalized) {
      logCompilerNotice(
        'Style Warning',
        `Directive :${directiveName} received invalid hex value "${attrs.hex}". Expected 3, 4, 6, or 8 hex digits. Style was omitted.`
      );
      return {};
    }
    return { value: normalized, fromHex: true };
  }

  const rawCss = attrs.css ?? attrs.color ?? attrs.name ?? attrs.border;
  if (rawCss !== undefined) {
    const escaped = escapeCssValue(rawCss);
    if (!escaped) {
      logCompilerNotice(
        'Style Warning',
        `Directive :${directiveName} received an empty style value after escaping.`
      );
      return {};
    }
    return { value: escaped, fromHex: false };
  }

  return {};
}

function areAllNodesPhrasing(nodes: any[] | undefined): boolean {
  if (!nodes || nodes.length === 0) return true;
  return nodes.every((node) => {
    if (!node || typeof node !== 'object') return true;
    if (!PHRASING_NODE_TYPES.has(node.type)) return false;
    if (Array.isArray(node.children)) {
      return areAllNodesPhrasing(node.children);
    }
    return true;
  });
}

/**
 * Determines whether a directive node should render as 'span', 'p', or 'div'.
 * - text directives always become 'span'
 * - container (or leaf) directives become 'p' if their children are valid phrasing content
 *   for a paragraph (either direct phrasing nodes or a single paragraph of phrasing nodes)
 * - otherwise 'div'
 */
export function resolveStyledTag(ctx: DirectiveContext): {
  tag: 'span' | 'p' | 'div';
  unwrapSingleParagraph: boolean;
} {
  if (ctx.kind === 'text') {
    return { tag: 'span', unwrapSingleParagraph: false };
  }

  const rawChildren = ctx.rawChildren ?? ctx.node?.children ?? [];

  if (rawChildren.length === 0) {
    return { tag: 'p', unwrapSingleParagraph: false };
  }

  if (areAllNodesPhrasing(rawChildren)) {
    return { tag: 'p', unwrapSingleParagraph: false };
  }

  if (
    rawChildren.length === 1 &&
    rawChildren[0]?.type === 'paragraph' &&
    areAllNodesPhrasing(rawChildren[0].children)
  ) {
    return { tag: 'p', unwrapSingleParagraph: true };
  }

  return { tag: 'div', unwrapSingleParagraph: false };
}

/**
 * Resolves tag with `span > p > div` preference for annotation directives (`:comment`, `:todo`).
 */
export function resolveSpanPreferredTag(ctx: DirectiveContext): {
  tag: 'span' | 'p' | 'div';
  unwrapSingleParagraph: boolean;
} {
  if (ctx.kind === 'text' || ctx.kind === 'leaf') {
    return { tag: 'span', unwrapSingleParagraph: false };
  }

  const rawChildren = ctx.rawChildren ?? ctx.node?.children ?? [];
  if (rawChildren.length === 0 || areAllNodesPhrasing(rawChildren)) {
    return { tag: 'span', unwrapSingleParagraph: false };
  }

  if (
    rawChildren.length === 1 &&
    rawChildren[0]?.type === 'paragraph' &&
    areAllNodesPhrasing(rawChildren[0].children)
  ) {
    return { tag: 'p', unwrapSingleParagraph: true };
  }

  return { tag: 'div', unwrapSingleParagraph: false };
}

export function extractRenderableChildren(
  ctx: DirectiveContext,
  unwrapSingleParagraph: boolean
): React.ReactNode {
  const content = ctx.children ?? ctx.label;
  if (!unwrapSingleParagraph) {
    return content;
  }

  if (Array.isArray(ctx.children) && ctx.children.length === 1) {
    const first = ctx.children[0];
    if (React.isValidElement(first)) {
      const props = (first as React.ReactElement<any>).props;
      if (props && props.children !== undefined) {
        return props.children;
      }
    }
  }

  return content;
}

export function renderColorDirective(ctx: DirectiveContext): React.ReactNode {
  const { value } = resolveStyleParam(ctx.name || 'color', ctx.attrs);
  const { tag: Tag, unwrapSingleParagraph } = resolveStyledTag(ctx);
  const content = extractRenderableChildren(ctx, unwrapSingleParagraph);
  const style: React.CSSProperties | undefined = value ? { color: value } : undefined;

  return (
    <Tag dir={Tag === 'p' ? 'auto' : undefined} style={style}>
      {content}
    </Tag>
  );
}

export function renderBgColorDirective(ctx: DirectiveContext): React.ReactNode {
  const { value } = resolveStyleParam(ctx.name || 'bgColor', ctx.attrs);
  const { tag: Tag, unwrapSingleParagraph } = resolveStyledTag(ctx);
  const content = extractRenderableChildren(ctx, unwrapSingleParagraph);
  const style: React.CSSProperties | undefined = value
    ? {
        backgroundColor: value,
        padding: Tag === 'span' ? '0.1rem 0.35rem' : '0.5rem 0.75rem',
        borderRadius: '0.25rem',
      }
    : undefined;

  return (
    <Tag dir={Tag === 'p' ? 'auto' : undefined} style={style}>
      {content}
    </Tag>
  );
}

export function renderBorderDirective(ctx: DirectiveContext): React.ReactNode {
  const { value } = resolveStyleParam(ctx.name || 'border', ctx.attrs);
  const { tag: Tag, unwrapSingleParagraph } = resolveStyledTag(ctx);
  const content = extractRenderableChildren(ctx, unwrapSingleParagraph);

  let borderValue: string | undefined;
  if (value) {
    borderValue = BORDER_STYLE_KEYWORD_REGEX.test(value) ? value : `1px solid ${value}`;
  }

  const style: React.CSSProperties | undefined = borderValue
    ? {
        border: borderValue,
        padding: Tag === 'span' ? '0.1rem 0.35rem' : '0.5rem 0.75rem',
        borderRadius: '0.25rem',
      }
    : undefined;

  return (
    <Tag dir={Tag === 'p' ? 'auto' : undefined} style={style}>
      {content}
    </Tag>
  );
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

export function renderCommentDirective(ctx: DirectiveContext): React.ReactNode {
  const { color, bgColor, message } = resolveAnnotationAttrs(ctx.attrs);
  const { tag: Tag, unwrapSingleParagraph } = resolveSpanPreferredTag(ctx);
  const content = extractRenderableChildren(ctx, unwrapSingleParagraph);

  const style: React.CSSProperties = {};
  if (color) style.color = color;
  if (bgColor) style.backgroundColor = bgColor;

  return (
    <Tag
      dir={Tag === 'p' ? 'auto' : undefined}
      className="cd-comment-span"
      style={Object.keys(style).length > 0 ? style : undefined}
      title={message}
    >
      {content}
      {message && (
        <span className="cd-comment-chip" title={message}>
          {message}
        </span>
      )}
    </Tag>
  );
}

export function renderTodoDirective(ctx: DirectiveContext): React.ReactNode {
  const { color, bgColor, message } = resolveAnnotationAttrs(ctx.attrs);
  const { tag: Tag, unwrapSingleParagraph } = resolveSpanPreferredTag(ctx);
  const content = extractRenderableChildren(ctx, unwrapSingleParagraph);

  const style: React.CSSProperties = {};
  if (color) style.color = color;
  if (bgColor) style.backgroundColor = bgColor;

  return (
    <Tag
      dir={Tag === 'p' ? 'auto' : undefined}
      className="cd-todo-span"
      style={Object.keys(style).length > 0 ? style : undefined}
      title={message}
    >
      <span className="cd-todo-badge">TODO</span>
      {content}
      {message && (
        <span className="cd-comment-chip cd-todo-chip" title={message}>
          {message}
        </span>
      )}
    </Tag>
  );
}
