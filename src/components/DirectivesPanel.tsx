import React, { useState, useRef } from 'react';
import CodeMirror, { EditorView } from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { oneDark } from '@codemirror/theme-one-dark';
import {
  ChevronUp,
  ChevronDown,
  Code2,
  CheckCircle,
  AlertCircle,
  RotateCcw,
  BookOpen,
  X,
  Search,
  Clock,
} from 'lucide-react';
import { DEFAULT_DIRECTIVES_SOURCE } from '../core/defaultDirectives';
import { SearchReplaceBar, searchHighlightExtension } from './SearchReplaceBar';

interface DirectivesPanelProps {
  sourceCode: string;
  onChange: (value: string) => void;
  error: string | null;
  isOpen: boolean;
  onToggle: () => void;
  height: number;
  setHeight: (height: number) => void;
  isCompiling?: boolean;
}

export const DirectivesPanel: React.FC<DirectivesPanelProps> = ({
  sourceCode,
  onChange,
  error,
  isOpen,
  onToggle,
  height,
  setHeight,
  isCompiling = false,
}) => {
  const isResizing = useRef(false);
  const startY = useRef(0);
  const startHeight = useRef(height);
  const [showDocsModal, setShowDocsModal] = useState(false);
  const [editorView, setEditorView] = useState<EditorView | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  const handleMouseDownResize = (e: React.MouseEvent) => {
    e.preventDefault();
    isResizing.current = true;
    startY.current = e.clientY;
    startHeight.current = height;

    const handleMouseMove = (ev: MouseEvent) => {
      if (!isResizing.current) return;
      const dy = startY.current - ev.clientY; // dragging up increases height
      const nextHeight = Math.max(120, Math.min(window.innerHeight - 150, startHeight.current + dy));
      setHeight(nextHeight);
    };

    const handleMouseUp = () => {
      isResizing.current = false;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const handleReset = () => {
    if (window.confirm('Reset directives code to factory defaults? Your custom directives will be replaced.')) {
      onChange(DEFAULT_DIRECTIVES_SOURCE);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
    const modifier = isMac ? e.metaKey : e.ctrlKey;

    if (modifier && (e.key === 'f' || e.key === 'F' || e.key === 'h' || e.key === 'H')) {
      e.preventDefault();
      setIsSearchOpen(true);
    }
  };

  return (
    <div
      onKeyDown={handleKeyDown}
      className="relative border-t border-slate-800 bg-slate-950 flex flex-col z-30 transition-all duration-75"
    >
      {/* Resizable Drag Bar */}
      {isOpen && (
        <div
          onMouseDown={handleMouseDownResize}
          className="h-2 w-full bg-slate-900 hover:bg-indigo-600/70 cursor-row-resize flex items-center justify-center transition-colors group"
          title="Drag up/down to resize directives panel"
        >
          <div className="w-12 h-1 bg-slate-700 rounded group-hover:bg-white" />
        </div>
      )}

      {/* Panel Header Toolbar */}
      <div className="flex items-center justify-between px-4 py-2 bg-slate-900/90 border-b border-slate-800 select-none">
        <div className="flex items-center gap-3">
          <button
            onClick={onToggle}
            className="flex items-center gap-2 text-xs font-semibold text-slate-200 hover:text-white transition-colors"
          >
            {isOpen ? <ChevronDown className="w-4 h-4 text-indigo-400" /> : <ChevronUp className="w-4 h-4 text-indigo-400" />}
            <Code2 className="w-4 h-4 text-indigo-400" />
            <span>Directives & Custom Components Code</span>
          </button>

          {/* Compilation status */}
          {isOpen && (
            <div className="flex items-center gap-1 text-[11px]">
              {isCompiling ? (
                <span className="flex items-center gap-1 text-amber-400 bg-amber-950/60 px-2 py-0.5 rounded border border-amber-800/50 animate-pulse font-mono">
                  <Clock className="w-3.5 h-3.5 animate-spin" /> Compiling in 1s...
                </span>
              ) : error ? (
                <span className="flex items-center gap-1 text-rose-400 bg-rose-950/60 px-2 py-0.5 rounded border border-rose-800/50">
                  <AlertCircle className="w-3.5 h-3.5" /> Syntax Error
                </span>
              ) : (
                <span className="flex items-center gap-1 text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-800/50">
                  <CheckCircle className="w-3.5 h-3.5" /> Directives Active
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isOpen && (
            <>
              <button
                onClick={() => setIsSearchOpen((prev) => !prev)}
                className={`flex items-center gap-1 px-2.5 py-1 text-xs rounded transition-colors ${
                  isSearchOpen
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700'
                }`}
                title="Find & Replace (Cmd+F / Cmd+H)"
              >
                <Search className="w-3.5 h-3.5" /> Find & Replace
              </button>
              <button
                onClick={() => setShowDocsModal(true)}
                className="flex items-center gap-1 px-2.5 py-1 text-xs text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded transition-colors"
              >
                <BookOpen className="w-3.5 h-3.5 text-indigo-400" /> API Guide
              </button>
              <button
                onClick={handleReset}
                title="Reset directives to factory defaults"
                className="flex items-center gap-1 px-2.5 py-1 text-xs text-slate-400 hover:text-slate-200 bg-slate-800/50 hover:bg-slate-800 rounded transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Defaults
              </button>
            </>
          )}

          <button
            onClick={onToggle}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title={isOpen ? 'Collapse panel' : 'Expand panel'}
          >
            {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Editor Body */}
      {isOpen && (
        <div style={{ height: `${height}px` }} className="flex flex-col relative overflow-hidden">
          {error && (
            <div className="px-4 py-1.5 bg-rose-950/80 border-b border-rose-800 text-rose-200 text-xs font-mono">
              <strong>Compile Error:</strong> {error}
            </div>
          )}

          {/* Search & Replace Bar */}
          <SearchReplaceBar
            view={editorView}
            isOpen={isSearchOpen}
            onClose={() => setIsSearchOpen(false)}
          />

          <div className="flex-1 overflow-auto">
            <CodeMirror
              value={sourceCode}
              height="100%"
              theme={oneDark}
              basicSetup={{
                searchKeymap: false,
              }}
              extensions={[javascript({ jsx: true, typescript: true }), searchHighlightExtension]}
              onCreateEditor={(view) => setEditorView(view)}
              onChange={(value) => onChange(value)}
              className="h-full text-xs"
            />
          </div>
        </div>
      )}

      {/* Directives API Cheat Sheet Modal */}
      {showDocsModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl max-w-2xl w-full p-5 max-h-[85vh] overflow-y-auto space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-indigo-400 font-bold text-base">
                <BookOpen className="w-5 h-5" /> Directives Authoring Guide
              </div>
              <button
                onClick={() => setShowDocsModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-xs text-slate-300 space-y-3 leading-relaxed">
              <p>
                Directives defined in this panel are parsed by <code>remark-directive</code> and mapped to React components in real time.
                Because this code is saved in <code>localStorage</code>, your directives remain active across all documents!
              </p>

              <h4 className="font-semibold text-slate-100 text-sm">Directive Context Properties:</h4>
              <ul className="list-disc list-inside space-y-1 bg-slate-950 p-3 rounded font-mono text-[11px] text-slate-300">
                <li><code>kind</code>: 'text' | 'leaf' | 'container'</li>
                <li><code>name</code>: directive name (e.g. 'if', 'color', 'var')</li>
                <li><code>label</code>: bracketed text (e.g. :color[some text]&#123;hex="#123456"&#125;)</li>
                <li><code>attrs</code>: record of attributes (e.g. {`{ var: "s_posture", isNot: "cheap" }`})</li>
                <li><code>state</code>: working copy of YAML state (<code>data</code>, <code>variables</code>, <code>arrays</code>)</li>
                <li><code>children</code>: pre-rendered React children</li>
                <li><code>evaluateCondition(expr)</code>: evaluates declarative condition attrs or expression string</li>
                <li><code>evaluateExpression(expr)</code>: evaluates JS expression string against state</li>
                <li><code>updateState((oldDefault, liveState) =&gt; newDefault)</code>: saves new default state to YAML frontmatter</li>
              </ul>

              <h4 className="font-semibold text-slate-100 text-sm">Example Custom Directive:</h4>
              <pre className="bg-slate-950 p-3 rounded text-[11px] font-mono text-emerald-300 overflow-x-auto">
{`// Export an object of directive functions:
export default {
  // Simple text badge: :tag[Beta]{color="blue"}
  tag: ({ label, attrs }) => {
    return React.createElement('span', {
      className: 'px-2 py-0.5 text-xs bg-blue-900 text-blue-200 rounded'
    }, label || 'Tag');
  },

  // Interactive container: :::secret{pwd="123"} ... :::
  secret: ({ attrs, children, state }) => {
    if (!state.flags.unlocked) return null;
    return React.createElement('div', { className: 'p-3 bg-amber-900/30' }, children);
  }
};`}
              </pre>
            </div>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setShowDocsModal(false)}
                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded text-xs font-semibold"
              >
                Close Guide
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
