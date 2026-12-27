import React from 'react';
import { DirectiveContext, DirectiveRegistry } from './types';
import { isEnumVariable, resolveScalarValue } from './stateParser';
import {
  resolveCommonStyleAttrs,
  resolveStyledTag,
  extractRenderableChildren,
  renderColorDirective,
  renderBackgroundDirective,
  renderBorderDirective,
  renderCommentDirective,
  renderTodoDirective,
} from './stylingDirectives';

function optionalStyle(style: React.CSSProperties): React.CSSProperties | undefined {
  return Object.keys(style).length > 0 ? style : undefined;
}

export function createDefaultDirectives(): DirectiveRegistry {
  return {
    if: (ctx: DirectiveContext) => {
      const show = ctx.evaluateCondition(ctx.attrs);
      if (!show) return null;

      const style = optionalStyle(resolveCommonStyleAttrs(ctx.attrs));
      const isInline =
        (ctx.node && (ctx.node.type === 'textDirective' || ctx.node.type === 'leafDirective')) ||
        ctx.kind === 'text' ||
        ctx.kind === 'leaf';
      if (isInline) {
        return <span style={style}>{ctx.children || ctx.label || null}</span>;
      }

      const { tag: Tag, unwrapSingleParagraph } = resolveStyledTag(ctx);
      const content = extractRenderableChildren(ctx, unwrapSingleParagraph);
      return (
        <Tag dir={Tag === 'p' ? 'auto' : undefined} style={style}>
          {content}
        </Tag>
      );
    },

    unless: (ctx: DirectiveContext) => {
      const show = !ctx.evaluateCondition(ctx.attrs);
      if (!show) return null;

      const style = optionalStyle(resolveCommonStyleAttrs(ctx.attrs));
      const isInline =
        (ctx.node && (ctx.node.type === 'textDirective' || ctx.node.type === 'leafDirective')) ||
        ctx.kind === 'text' ||
        ctx.kind === 'leaf';
      if (isInline) {
        return <span style={style}>{ctx.children || ctx.label || null}</span>;
      }

      const { tag: Tag, unwrapSingleParagraph } = resolveStyledTag(ctx);
      const content = extractRenderableChildren(ctx, unwrapSingleParagraph);
      return (
        <Tag dir={Tag === 'p' ? 'auto' : undefined} style={style}>
          {content}
        </Tag>
      );
    },

    color: renderColorDirective,
    background: renderBackgroundDirective,
    border: renderBorderDirective,
    comment: renderCommentDirective,
    todo: renderTodoDirective,

    var: (ctx: DirectiveContext) => {
      const target = ctx.label || ctx.attrs.name || ctx.attrs.var || ctx.attrs.id;
      let val: any = '';
      if (ctx.attrs.expr) {
        val = ctx.evaluateExpression(ctx.attrs.expr);
      } else if (target) {
        const rawVar = ctx.state.variables?.[target];
        if (rawVar !== undefined) {
          val = resolveScalarValue(rawVar);
        } else {
          val = ctx.evaluateExpression(target);
        }
      }

      const style = optionalStyle(resolveCommonStyleAttrs(ctx.attrs));
      return (
        <span className="cd-var-pill" style={style}>
          {String(val !== undefined && val !== null ? val : '')}
        </span>
      );
    },

    property: (ctx: DirectiveContext) => {
      const key = (
        ctx.label ||
        ctx.attrs.name ||
        ctx.attrs.key ||
        ctx.attrs.prop ||
        ctx.attrs.property ||
        ''
      ).trim();

      let resolved: unknown = undefined;
      const fm = ctx.frontmatter;
      if (key && fm && typeof fm === 'object') {
        if (Object.prototype.hasOwnProperty.call(fm, key) && key !== 'position') {
          resolved = fm[key];
        } else if (key.includes('.')) {
          let cur: any = fm;
          for (const part of key.split('.')) {
            if (
              cur !== null &&
              cur !== undefined &&
              typeof cur === 'object' &&
              Object.prototype.hasOwnProperty.call(cur, part) &&
              part !== 'position'
            ) {
              cur = cur[part];
            } else {
              cur = undefined;
              break;
            }
          }
          resolved = cur;
        }
      }

      const fallback = ctx.attrs.default ?? ctx.attrs.fallback ?? '';
      let text = '';
      if (resolved === undefined || resolved === null || resolved === '') {
        text = fallback;
      } else if (Array.isArray(resolved)) {
        const sep = ctx.attrs.sep ?? ', ';
        text = resolved
          .filter((item) => item !== undefined && item !== null && item !== '')
          .map((item) => String(item))
          .join(sep);
        if (!text) text = fallback;
      } else if (typeof resolved === 'object') {
        text = JSON.stringify(resolved);
      } else {
        text = String(resolved);
      }

      const style = optionalStyle(resolveCommonStyleAttrs(ctx.attrs));
      const isRaw = ctx.attrs.raw === 'true' || ctx.attrs.plain === 'true';
      const content =
        !isRaw && text && ctx.renderMarkdown ? ctx.renderMarkdown(text) : text;

      return (
        <span className="cd-property" style={style}>
          {content}
        </span>
      );
    },

    flag: (ctx: DirectiveContext) => {
      const key = ctx.label || ctx.attrs.name || ctx.attrs.flag || '';
      const raw = ctx.state.variables?.[key];
      const active = Boolean(resolveScalarValue(raw as any));
      const style = optionalStyle(resolveCommonStyleAttrs(ctx.attrs));

      return (
        <span
          className={`cd-flag-pill ${active ? 'cd-flag-pill--true' : 'cd-flag-pill--false'}`}
          style={style}
        >
          <span>{key}</span>
          <strong>{active ? 'TRUE' : 'FALSE'}</strong>
        </span>
      );
    },

    badge: (ctx: DirectiveContext) => {
      // badge ignores color, background, border, and radius
      const variant = ctx.attrs.variant || 'info';
      const allowed = new Set(['success', 'danger', 'warning', 'info', 'purple']);
      const mod = allowed.has(variant) ? variant : 'info';
      const style = optionalStyle(
        resolveCommonStyleAttrs(ctx.attrs, {
          allowColorAndBackground: false,
          allowBorderAndRadius: false,
        })
      );

      return (
        <span className={`cd-badge cd-badge--${mod}`} style={style}>
          {ctx.label || ctx.attrs.text || ctx.children || 'Badge'}
        </span>
      );
    },

    callout: (ctx: DirectiveContext) => {
      const type = ctx.attrs.type || 'info';
      const allowed = new Set(['info', 'warning', 'danger', 'success']);
      const mod = allowed.has(type) ? type : 'info';
      const style = optionalStyle(resolveCommonStyleAttrs(ctx.attrs));

      const hasChildNodes = Boolean(ctx.rawChildren && ctx.rawChildren.length > 0);
      const attrLabel = ctx.attrs.label ?? ctx.attrs.title;
      const attrBody = ctx.attrs.children ?? ctx.attrs.text;

      if (ctx.kind === 'container') {
        const title = attrLabel ?? ctx.label;
        if (!title) {
          const { tag: Tag, unwrapSingleParagraph } = resolveStyledTag(ctx);
          const content = hasChildNodes
            ? extractRenderableChildren(ctx, unwrapSingleParagraph)
            : attrBody;
          return (
            <Tag className={`cd-callout cd-callout--${mod}`} style={style}>
              {content}
            </Tag>
          );
        }

        const body = hasChildNodes ? ctx.children : attrBody;
        return (
          <div className={`cd-callout cd-callout--${mod}`} style={style}>
            <div className="cd-callout-title">{title}</div>
            {body !== undefined && body !== null && <div>{body}</div>}
          </div>
        );
      }

      // Inline (`:callout`) or leaf (`::callout`)
      let title: string | undefined;
      let body: React.ReactNode;

      if (attrLabel !== undefined) {
        title = attrLabel;
        body = hasChildNodes ? ctx.children : attrBody;
      } else if (attrBody !== undefined) {
        title = hasChildNodes ? ctx.label : undefined;
        body = attrBody;
      } else {
        title = undefined;
        body = hasChildNodes ? ctx.children : ctx.label;
      }

      if (ctx.kind === 'text') {
        return (
          <span className={`cd-callout cd-callout--${mod}`} style={style}>
            {title && <span className="cd-callout-title">{title}</span>}
            {body !== undefined && body !== null && <span>{body}</span>}
          </span>
        );
      }

      if (!title) {
        return (
          <p className={`cd-callout cd-callout--${mod}`} style={style}>
            {body}
          </p>
        );
      }

      return (
        <div className={`cd-callout cd-callout--${mod}`} style={style}>
          <div className="cd-callout-title">{title}</div>
          {body !== undefined && body !== null && <div>{body}</div>}
        </div>
      );
    },

    dialogue: (ctx: DirectiveContext) => {
      const speaker = ctx.attrs.speaker || ctx.label || 'Speaker';
      const mood = ctx.attrs.mood;
      const style = optionalStyle(resolveCommonStyleAttrs(ctx.attrs));

      return (
        <div className="cd-dialogue" style={style}>
          <div className="cd-dialogue-header">
            <span className="cd-dialogue-speaker">{speaker}</span>
            {mood && <span className="cd-dialogue-mood">{mood}</span>}
          </div>
          <div>{ctx.children}</div>
        </div>
      );
    },

    choice: (ctx: DirectiveContext) => {
      const flagKey = ctx.attrs.flag || ctx.attrs.var;
      const buttonLabel = ctx.attrs.label || ctx.label || 'Persist Live State to Default';
      const style = optionalStyle(resolveCommonStyleAttrs(ctx.attrs));

      const handleClick = () => {
        ctx.updateState((oldDefault, liveState) => {
          const next = JSON.parse(JSON.stringify(oldDefault));
          if (flagKey && next.variables && flagKey in next.variables) {
            // Start from the live value, since that is what the reader sees.
            const existing = next.variables[flagKey];
            const live = liveState.variables[flagKey] ?? existing;
            if (isEnumVariable(existing)) {
              const idx = existing.options.indexOf(resolveScalarValue(live)!);
              const nextIdx = (idx + 1) % Math.max(1, existing.options.length);
              existing.value = existing.options[nextIdx];
            } else if (typeof existing === 'boolean') {
              next.variables[flagKey] = !resolveScalarValue(live);
            } else {
              next.variables[flagKey] = live;
            }
            return next;
          }
          return JSON.parse(JSON.stringify(liveState));
        }, flagKey ? [flagKey] : []);
      };

      return (
        <div className="cd-choice" style={style}>
          <div>{ctx.children}</div>
          <div>
            <button type="button" onClick={handleClick} className="cd-btn cd-btn--primary">
              {buttonLabel}
            </button>
          </div>
        </div>
      );
    },
  };
}

export const DEFAULT_DIRECTIVES_SOURCE = `// Custom Directives Registry & Helpers
// Built-in directives (if, unless, color, background, border, comment, todo, var, property, flag, badge, callout, dialogue, choice)
// are provided automatically by the shared core engine.
// Any directives exported below are merged on top of the built-in directives.
//
// Available in context:
//   - kind: 'text' | 'leaf' | 'container'
//   - node: raw MDAST node
//   - attrs: Record<string, string>
//   - label: optional bracketed string, e.g. :color[some text]{hex="#123456"}
//   - state: working copy of YAML state ({ data, variables, arrays })
//   - children: rendered React children
//   - rawChildren: raw MDAST child nodes
//   - evaluateCondition(expr): boolean (accepts declarative attrs object or JS expression string)
//   - evaluateExpression(expr): any (evaluates JS expression against state)
//   - updateState((oldDefaultState, liveState) => newDefaultState): saves new default state
//     and applies the changes to the live state

export default {
  // Example custom directive: :highlight[important text]{color="#fde047"}
  highlight: ({ label, children, attrs }) => {
    const color = attrs.color || 'rgba(250, 204, 21, 0.25)';
    return React.createElement(
      'span',
      {
        style: {
          backgroundColor: color,
          padding: '0.1rem 0.35rem',
          borderRadius: '0.25rem',
        },
      },
      children || label
    );
  },
};
`;
