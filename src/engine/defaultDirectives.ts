export const DEFAULT_DIRECTIVES_SOURCE = `// Dynamic Directives Registry & Helpers
// Available in context:
//   - kind: 'text' | 'leaf' | 'container'
//   - attrs: Record<string, string>
//   - label: optional bracketed string, e.g. :badge[Label]{...}
//   - state: GameStateData (flags, numbers, strings, inventory, metCharacters, currentScene)
//   - children: rendered React children (for container directives)
//   - evaluateCondition(expr): boolean
//   - evaluateExpression(expr): any
//   - updateState(updater): function to mutate GameState

export default {
  // Conditional: :::if{cond="..."} container OR :if[content]{cond="..."} text
  if: ({ node, kind, attrs, children, label, evaluateCondition, state }) => {
    let show = false;
    if (attrs.cond) {
      show = evaluateCondition(attrs.cond);
    } else if (attrs.flag) {
      show = Boolean(state.flags[attrs.flag]);
    } else if (attrs.item) {
      show = state.inventory.includes(attrs.item);
    } else if (attrs.character) {
      show = state.metCharacters.includes(attrs.character);
    } else if (attrs.scene) {
      show = state.currentScene === attrs.scene;
    } else {
      show = true;
    }

    if (!show) return null;

    // When used inline as a text directive (e.g. :if[ red and]{cond="..."})
    const isText = (node && node.type === 'textDirective') || kind === 'text';
    if (isText) {
      return children || label || null;
    }

    return React.createElement(
      'div',
      {
        className: 'my-2 pl-3 border-l-2 border-indigo-500/50 bg-indigo-950/20 py-1.5 rounded-r-md transition-all duration-200'
      },
      children
    );
  },

  // Inverse Condition: :::unless{cond="..."} container OR :unless[content]{cond="..."} text
  unless: ({ node, kind, attrs, children, label, evaluateCondition, state }) => {
    let show = false;
    if (attrs.cond) {
      show = !evaluateCondition(attrs.cond);
    } else if (attrs.flag) {
      show = !Boolean(state.flags[attrs.flag]);
    } else if (attrs.item) {
      show = !state.inventory.includes(attrs.item);
    } else if (attrs.character) {
      show = !state.metCharacters.includes(attrs.character);
    } else if (attrs.scene) {
      show = state.currentScene !== attrs.scene;
    } else {
      show = false;
    }

    if (!show) return null;

    // When used inline as a text directive
    const isText = (node && node.type === 'textDirective') || kind === 'text';
    if (isText) {
      return children || label || null;
    }

    return React.createElement(
      'div',
      { className: 'my-2 pl-3 border-l-2 border-amber-500/50 bg-amber-950/20 py-1.5 rounded-r-md' },
      children
    );
  },

  // Dynamic Variable Text: :var[name] or :var{expr="numbers.turnCount + 1"}
  var: ({ label, attrs, evaluateExpression, state }) => {
    const target = label || attrs.name || attrs.id;
    let val = '';
    if (attrs.expr) {
      val = evaluateExpression(attrs.expr);
    } else if (target) {
      val = evaluateExpression(target);
    }
    return React.createElement(
      'span',
      {
        className: 'inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded font-mono font-medium text-xs bg-indigo-900/60 text-indigo-200 border border-indigo-700/50 shadow-sm'
      },
      String(val !== undefined ? val : '')
    );
  },
    
  // Inline Badge: :badge[Content]{variant="success"}
  badge: ({ label, attrs }) => {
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
      label || attrs.text || 'Badge'
    );
  }
};
`;
