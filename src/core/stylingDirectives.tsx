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

export interface CommonStyleOptions {
  allowColorAndBackground?: boolean;
  allowBorderAndRadius?: boolean;
  allowPaddingAndMargin?: boolean;
}

/**
 * Resolves raw CSS layout and color attributes (`border`, `radius` -> `border-radius`,
 * `padding`, `margin`, `color`, `background`) according to the directive's allowed options.
 */
export function resolveCommonStyleAttrs(
  attrs: Record<string, string> | undefined,
  options: CommonStyleOptions = {}
): React.CSSProperties {
  if (!attrs) return {};
  const {
    allowColorAndBackground = true,
    allowBorderAndRadius = true,
    allowPaddingAndMargin = true,
  } = options;

  const style: React.CSSProperties = {};

  if (allowColorAndBackground) {
    if (attrs.color !== undefined) {
      const val = escapeCssValue(attrs.color);
      if (val) style.color = val;
    }
    if (attrs.background !== undefined) {
      const val = escapeCssValue(attrs.background);
      if (val) style.background = val;
    }
  }

  if (allowBorderAndRadius) {
    if (attrs.border !== undefined) {
      const val = escapeCssValue(attrs.border);
      if (val) style.border = val;
    }
    if (attrs.radius !== undefined) {
      const val = escapeCssValue(attrs.radius);
      if (val) style.borderRadius = val;
    }
  }

  if (allowPaddingAndMargin) {
    if (attrs.padding !== undefined) {
      const val = escapeCssValue(attrs.padding);
      if (val) style.padding = val;
    }
    if (attrs.margin !== undefined) {
      const val = escapeCssValue(attrs.margin);
      if (val) style.margin = val;
    }
  }

  return style;
}

/**
 * Resolves the color or CSS value from `:color` directive attributes (`hex`, `name`, `css`, `color`).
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

  const rawCss = attrs.css ?? attrs.color ?? attrs.name;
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

/**
 * Resolves `:background` directive attributes:
 * - `hex` and `name` map to `backgroundColor` (`background-color`)
 * - `css` and `background` map to `background` (`background`)
 */
export function resolveBackgroundParam(
  directiveName: string,
  attrs: Record<string, string> | undefined
): { property?: 'backgroundColor' | 'background'; value?: string } {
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
    return { property: 'backgroundColor', value: normalized };
  }

  if (attrs.name !== undefined) {
    const escaped = escapeCssValue(attrs.name);
    if (!escaped) {
      logCompilerNotice(
        'Style Warning',
        `Directive :${directiveName} received an empty name value after escaping.`
      );
      return {};
    }
    return { property: 'backgroundColor', value: escaped };
  }

  const rawCss = attrs.css ?? attrs.background;
  if (rawCss !== undefined) {
    const escaped = escapeCssValue(rawCss);
    if (!escaped) {
      logCompilerNotice(
        'Style Warning',
        `Directive :${directiveName} received an empty css value after escaping.`
      );
      return {};
    }
    return { property: 'background', value: escaped };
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
  const style: React.CSSProperties = {
    ...resolveCommonStyleAttrs(ctx.attrs),
  };
  if (value) {
    style.color = value;
  }

  return (
    <Tag
      dir={Tag === 'p' ? 'auto' : undefined}
      style={Object.keys(style).length > 0 ? style : undefined}
    >
      {content}
    </Tag>
  );
}

export function renderBackgroundDirective(ctx: DirectiveContext): React.ReactNode {
  const { property, value } = resolveBackgroundParam(ctx.name || 'background', ctx.attrs);
  const { tag: Tag, unwrapSingleParagraph } = resolveStyledTag(ctx);
  const content = extractRenderableChildren(ctx, unwrapSingleParagraph);

  const common = resolveCommonStyleAttrs(ctx.attrs);
  const style: React.CSSProperties = {};

  if (property && value) {
    style[property] = value;
    style.padding = Tag === 'span' ? '0.1rem 0.35rem' : '0.5rem 0.75rem';
    style.borderRadius = '0.25rem';
  }

  Object.assign(style, common);
  if (property === 'backgroundColor' && value) {
    style.backgroundColor = value;
  } else if (property === 'background' && value) {
    style.background = value;
  }

  return (
    <Tag
      dir={Tag === 'p' ? 'auto' : undefined}
      style={Object.keys(style).length > 0 ? style : undefined}
    >
      {content}
    </Tag>
  );
}

export const renderBgColorDirective = renderBackgroundDirective;

export function resolveBorderAttrs(attrs: Record<string, string> | undefined): {
  css?: string;
  radius?: string;
  padding?: string;
  margin?: string;
  color?: string;
  background?: string;
} {
  if (!attrs) return {};
  const rawCss =
    attrs.css !== undefined
      ? escapeCssValue(attrs.css)
      : attrs.border !== undefined
      ? escapeCssValue(attrs.border)
      : '';
  const rawRadius = attrs.radius !== undefined ? escapeCssValue(attrs.radius) : '';
  const rawPadding = attrs.padding !== undefined ? escapeCssValue(attrs.padding) : '';
  const rawMargin = attrs.margin !== undefined ? escapeCssValue(attrs.margin) : '';
  const rawColor = attrs.color !== undefined ? escapeCssValue(attrs.color) : '';
  const rawBackground = attrs.background !== undefined ? escapeCssValue(attrs.background) : '';

  return {
    css: rawCss || undefined,
    radius: rawRadius || undefined,
    padding: rawPadding || undefined,
    margin: rawMargin || undefined,
    color: rawColor || undefined,
    background: rawBackground || undefined,
  };
}

export function renderBorderDirective(ctx: DirectiveContext): React.ReactNode {
  const { css } = resolveBorderAttrs(ctx.attrs);
  const { tag: Tag, unwrapSingleParagraph } = resolveStyledTag(ctx);
  const content = extractRenderableChildren(ctx, unwrapSingleParagraph);

  const style: React.CSSProperties = {
    ...resolveCommonStyleAttrs(ctx.attrs),
  };
  if (css) style.border = css;

  return (
    <Tag
      dir={Tag === 'p' ? 'auto' : undefined}
      style={Object.keys(style).length > 0 ? style : undefined}
    >
      {content}
    </Tag>
  );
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

export function renderCommentDirective(ctx: DirectiveContext): React.ReactNode {
  const { message } = resolveAnnotationAttrs(ctx.attrs);
  const { tag: Tag, unwrapSingleParagraph } = resolveSpanPreferredTag(ctx);
  const content = extractRenderableChildren(ctx, unwrapSingleParagraph);

  // comment ignores color and background
  const style = resolveCommonStyleAttrs(ctx.attrs, {
    allowColorAndBackground: false,
  });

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
  const { message } = resolveAnnotationAttrs(ctx.attrs);
  const { tag: Tag, unwrapSingleParagraph } = resolveSpanPreferredTag(ctx);
  const content = extractRenderableChildren(ctx, unwrapSingleParagraph);

  // todo ignores color and background
  const style = resolveCommonStyleAttrs(ctx.attrs, {
    allowColorAndBackground: false,
  });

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
