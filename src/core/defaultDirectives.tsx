import React from 'react';
import { DirectiveContext, DirectiveRegistry } from './types';
import { isEnumVariable, resolveScalarValue } from './stateParser';
import {
  resolveStyledTag,
  extractRenderableChildren,
  renderColorDirective,
  renderBgColorDirective,
  renderBorderDirective,
  renderCommentDirective,
  renderTodoDirective,
} from './stylingDirectives';

export function createDefaultDirectives(): DirectiveRegistry {
  return {
    if: (ctx: DirectiveContext) => {
      const show = ctx.evaluateCondition(ctx.attrs);
      if (!show) return null;

      const isInline =
        (ctx.node && (ctx.node.type === 'textDirective' || ctx.node.type === 'leafDirective')) ||
        ctx.kind === 'text' ||
        ctx.kind === 'leaf';
      if (isInline) {
        return <span>{ctx.children || ctx.label || null}</span>;
      }

      const { tag: Tag, unwrapSingleParagraph } = resolveStyledTag(ctx);
      const content = extractRenderableChildren(ctx, unwrapSingleParagraph);
      return <Tag dir={Tag === 'p' ? 'auto' : undefined}>{content}</Tag>;
    },

    unless: (ctx: DirectiveContext) => {
      const show = !ctx.evaluateCondition(ctx.attrs);
      if (!show) return null;

      const isInline =
        (ctx.node && (ctx.node.type === 'textDirective' || ctx.node.type === 'leafDirective')) ||
        ctx.kind === 'text' ||
        ctx.kind === 'leaf';
      if (isInline) {
        return <span>{ctx.children || ctx.label || null}</span>;
      }

      const { tag: Tag, unwrapSingleParagraph } = resolveStyledTag(ctx);
      const content = extractRenderableChildren(ctx, unwrapSingleParagraph);
      return <Tag dir={Tag === 'p' ? 'auto' : undefined}>{content}</Tag>;
    },

    color: renderColorDirective,
    bgColor: renderBgColorDirective,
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

      return (
        <span className="cd-var-pill">
          {String(val !== undefined && val !== null ? val : '')}
        </span>
      );
    },

    flag: (ctx: DirectiveContext) => {
      const key = ctx.label || ctx.attrs.name || ctx.attrs.flag || '';
      const raw = ctx.state.variables?.[key];
      const active = Boolean(resolveScalarValue(raw as any));

      return (
        <span className={`cd-flag-pill ${active ? 'cd-flag-pill--true' : 'cd-flag-pill--false'}`}>
          <span>{key}</span>
          <strong>{active ? 'TRUE' : 'FALSE'}</strong>
        </span>
      );
    },

    badge: (ctx: DirectiveContext) => {
      const variant = ctx.attrs.variant || ctx.attrs.color || 'info';
      const allowed = new Set(['success', 'danger', 'warning', 'info', 'purple']);
      const mod = allowed.has(variant) ? variant : 'info';

      return (
        <span className={`cd-badge cd-badge--${mod}`}>
          {ctx.label || ctx.attrs.text || ctx.children || 'Badge'}
        </span>
      );
    },

    callout: (ctx: DirectiveContext) => {
      const type = ctx.attrs.type || 'info';
      const allowed = new Set(['info', 'warning', 'danger', 'success']);
      const mod = allowed.has(type) ? type : 'info';

      if (!ctx.label) {
        const { tag: Tag, unwrapSingleParagraph } = resolveStyledTag(ctx);
        const content = extractRenderableChildren(ctx, unwrapSingleParagraph);
        return <Tag className={`cd-callout cd-callout--${mod}`}>{content}</Tag>;
      }

      return (
        <div className={`cd-callout cd-callout--${mod}`}>
          {ctx.label && <div className="cd-callout-title">{ctx.label}</div>}
          <div>{ctx.children}</div>
        </div>
      );
    },

    dialogue: (ctx: DirectiveContext) => {
      const speaker = ctx.attrs.speaker || ctx.label || 'Speaker';
      const mood = ctx.attrs.mood;

      return (
        <div className="cd-dialogue">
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

      const handleClick = () => {
        ctx.updateState((oldDefault, liveState) => {
          const next = JSON.parse(JSON.stringify(oldDefault));
          if (flagKey && next.variables && flagKey in next.variables) {
            const existing = next.variables[flagKey];
            if (isEnumVariable(existing)) {
              const idx = existing.options.indexOf(existing.value);
              const nextIdx = (idx + 1) % Math.max(1, existing.options.length);
              existing.value = existing.options[nextIdx];
            } else if (typeof existing === 'boolean') {
              next.variables[flagKey] = !existing;
            } else {
              next.variables[flagKey] = liveState.variables[flagKey];
            }
            return next;
          }
          return JSON.parse(JSON.stringify(liveState));
        });
      };

      return (
        <div className="cd-choice">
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
// Built-in directives (if, unless, color, bgColor, border, var, flag, badge, callout, dialogue, choice)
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
