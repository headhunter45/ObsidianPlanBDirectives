import React from 'react';
import { DirectiveContext, DirectiveRegistry } from './types';
import { isEnumVariable, resolveScalarValue } from './stateParser';
import {
  renderColorDirective,
  renderBgColorDirective,
  renderBorderDirective,
} from './stylingDirectives';

export function createDefaultDirectives(): DirectiveRegistry {
  return {
    if: (ctx: DirectiveContext) => {
      const show = ctx.evaluateCondition(ctx.attrs);
      if (!show) return null;

      const isText = (ctx.node && ctx.node.type === 'textDirective') || ctx.kind === 'text';
      if (isText) {
        return ctx.children || ctx.label || null;
      }

      return (
        <div className="my-2 pl-3 border-l-2 border-indigo-500/50 bg-indigo-950/20 py-1.5 rounded-r-md transition-all duration-200">
          {ctx.children || ctx.label}
        </div>
      );
    },

    unless: (ctx: DirectiveContext) => {
      const show = !ctx.evaluateCondition(ctx.attrs);
      if (!show) return null;

      const isText = (ctx.node && ctx.node.type === 'textDirective') || ctx.kind === 'text';
      if (isText) {
        return ctx.children || ctx.label || null;
      }

      return (
        <div className="my-2 pl-3 border-l-2 border-amber-500/50 bg-amber-950/20 py-1.5 rounded-r-md">
          {ctx.children || ctx.label}
        </div>
      );
    },

    color: renderColorDirective,
    bgColor: renderBgColorDirective,
    border: renderBorderDirective,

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
        <span className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded font-mono font-medium text-xs bg-indigo-900/60 text-indigo-200 border border-indigo-700/50 shadow-sm">
          {String(val !== undefined && val !== null ? val : '')}
        </span>
      );
    },

    flag: (ctx: DirectiveContext) => {
      const key = ctx.label || ctx.attrs.name || ctx.attrs.flag || '';
      const raw = ctx.state.variables?.[key];
      const active = Boolean(resolveScalarValue(raw as any));

      return (
        <span
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded font-mono text-[11px] border ${
            active
              ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/60'
              : 'bg-slate-900 text-slate-400 border-slate-700/60'
          }`}
        >
          <span>{key}</span>
          <span className="font-bold">{active ? 'TRUE' : 'FALSE'}</span>
        </span>
      );
    },

    badge: (ctx: DirectiveContext) => {
      const variant = ctx.attrs.variant || ctx.attrs.color || 'info';
      const variants: Record<string, string> = {
        success: 'bg-emerald-950 text-emerald-300 border-emerald-700/60',
        danger: 'bg-rose-950 text-rose-300 border-rose-700/60',
        warning: 'bg-amber-950 text-amber-300 border-amber-700/60',
        info: 'bg-sky-950 text-sky-300 border-sky-700/60',
        purple: 'bg-purple-950 text-purple-300 border-purple-700/60',
      };
      const style = variants[variant] || variants.info;

      return (
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border ${style} mx-0.5`}
        >
          {ctx.label || ctx.attrs.text || ctx.children || 'Badge'}
        </span>
      );
    },

    callout: (ctx: DirectiveContext) => {
      const type = ctx.attrs.type || 'info';
      const styles: Record<string, string> = {
        info: 'border-sky-500/60 bg-sky-950/30 text-sky-200',
        warning: 'border-amber-500/60 bg-amber-950/30 text-amber-200',
        danger: 'border-rose-500/60 bg-rose-950/30 text-rose-200',
        success: 'border-emerald-500/60 bg-emerald-950/30 text-emerald-200',
      };
      const boxStyle = styles[type] || styles.info;

      return (
        <div className={`my-3 p-3 rounded-lg border-l-4 ${boxStyle}`}>
          {ctx.label && (
            <div className="font-semibold text-xs uppercase tracking-wider mb-1">{ctx.label}</div>
          )}
          <div className="text-sm">{ctx.children}</div>
        </div>
      );
    },

    dialogue: (ctx: DirectiveContext) => {
      const speaker = ctx.attrs.speaker || ctx.label || 'Speaker';
      const mood = ctx.attrs.mood;

      return (
        <div className="my-3 rounded-lg border border-slate-800 bg-slate-900/70 p-3 shadow-sm">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs font-bold uppercase tracking-wider text-indigo-300">
              {speaker}
            </span>
            {mood && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                {mood}
              </span>
            )}
          </div>
          <div className="text-sm text-slate-200">{ctx.children}</div>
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
        <div className="my-3 p-3 rounded-lg border border-indigo-800/50 bg-indigo-950/20 flex flex-col gap-2">
          <div className="text-xs text-slate-300">{ctx.children}</div>
          <div>
            <button
              type="button"
              onClick={handleClick}
              className="px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              {buttonLabel}
            </button>
          </div>
        </div>
      );
    },
  };
}

export const DEFAULT_DIRECTIVES_SOURCE = `// Custom Directives Registry & Helpers
// Available in context:
//   - kind: 'text' | 'leaf' | 'container'
//   - node: raw MDAST node
//   - attrs: Record<string, string>
//   - label: optional bracketed string, e.g. :color[some text]{hex="#123456"}
//   - state: working copy of YAML state ({ data, variables, arrays })
//   - children: rendered React children
//   - evaluateCondition(expr): boolean (accepts declarative attrs object or JS expression string)
//   - evaluateExpression(expr): any (evaluates JS expression against state)
//   - updateState((oldDefaultState, liveState) => newDefaultState): saves new default state

export default {
  // Conditional: :::if{flag="f_handoff_done"}, :::if{var="s_firm_name" is="..."},
  // ::if{var="s_posture" isNot="cheap"}, :::if{value="A Scene" isIn="metCharacters"}
  if: ({ node, kind, attrs, children, label, evaluateCondition }) => {
    const show = evaluateCondition(attrs);
    if (!show) return null;

    const isText = (node && node.type === 'textDirective') || kind === 'text';
    if (isText) {
      return children || label || null;
    }

    return React.createElement(
      'div',
      {
        className: 'my-2 pl-3 border-l-2 border-indigo-500/50 bg-indigo-950/20 py-1.5 rounded-r-md transition-all duration-200'
      },
      children || label
    );
  },

  // Inverse Condition: :::unless{...} or :unless[text]{...}
  unless: ({ node, kind, attrs, children, label, evaluateCondition }) => {
    const show = !evaluateCondition(attrs);
    if (!show) return null;

    const isText = (node && node.type === 'textDirective') || kind === 'text';
    if (isText) {
      return children || label || null;
    }

    return React.createElement(
      'div',
      { className: 'my-2 pl-3 border-l-2 border-amber-500/50 bg-amber-950/20 py-1.5 rounded-r-md' },
      children || label
    );
  },

  // Dynamic Variable Text: :var[s_firm_name] or :var{expr="n_times_talked_to_bubba + 1"}
  var: ({ label, attrs, evaluateExpression }) => {
    const target = label || attrs.name || attrs.var || attrs.id;
    const val = attrs.expr
      ? evaluateExpression(attrs.expr)
      : target
      ? evaluateExpression(target)
      : '';

    return React.createElement(
      'span',
      {
        className: 'inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded font-mono font-medium text-xs bg-indigo-900/60 text-indigo-200 border border-indigo-700/50 shadow-sm'
      },
      String(val !== undefined && val !== null ? val : '')
    );
  },

  // Inline Badge: :badge[Content]{variant="success"}
  badge: ({ label, attrs, children }) => {
    const variant = attrs.variant || attrs.color || 'info';
    const variants = {
      success: 'bg-emerald-950 text-emerald-300 border-emerald-700/60',
      danger: 'bg-rose-950 text-rose-300 border-rose-700/60',
      warning: 'bg-amber-950 text-amber-300 border-amber-700/60',
      info: 'bg-sky-950 text-sky-300 border-sky-700/60',
      purple: 'bg-purple-950 text-purple-300 border-purple-700/60',
    };
    const style = variants[variant] || variants.info;

    return React.createElement(
      'span',
      { className: \`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border \${style} mx-0.5\` },
      label || attrs.text || children || 'Badge'
    );
  }
};
`;

