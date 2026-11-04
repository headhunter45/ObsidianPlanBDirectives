import React, { useState, useRef, useEffect } from 'react';
import CodeMirror, { EditorView } from '@uiw/react-codemirror';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import { Edit3, Search, Replace, Clock } from 'lucide-react';
import { SearchReplaceBar, searchHighlightExtension } from './SearchReplaceBar';

interface DocEditorProps {
  value: string;
  onChange: (value: string) => void;
  title: string;
  isCompiling?: boolean;
}

export const DocEditor: React.FC<DocEditorProps> = ({
  value,
  onChange,
  title,
  isCompiling = false,
}) => {
  const [editorView, setEditorView] = useState<EditorView | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [showReplaceInitially, setShowReplaceInitially] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const lineCount = value.split('\n').length;
  const charCount = value.length;

  // Intercept Cmd+F / Ctrl+F and Cmd+H / Ctrl+H
  const handleKeyDown = (e: React.KeyboardEvent) => {
    const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
    const modifier = isMac ? e.metaKey : e.ctrlKey;

    if (modifier && (e.key === 'f' || e.key === 'F')) {
      e.preventDefault();
      setShowReplaceInitially(false);
      setIsSearchOpen(true);
    } else if (modifier && (e.key === 'h' || e.key === 'H')) {
      e.preventDefault();
      setShowReplaceInitially(true);
      setIsSearchOpen(true);
    }
  };

  return (
    <div
      ref={containerRef}
      onKeyDown={handleKeyDown}
      className="flex flex-col h-full bg-slate-950 border-r border-slate-800 overflow-hidden relative"
    >
      {/* Editor Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-slate-900/80 border-b border-slate-800 text-xs select-none">
        <div className="flex items-center gap-2">
          <Edit3 className="w-3.5 h-3.5 text-indigo-400" />
          <span className="font-semibold text-slate-200">Raw MDX & Directives Source</span>
        </div>

        <div className="flex items-center gap-2">
          {/* Find & Replace Toggle Button */}
          <button
            onClick={() => {
              setShowReplaceInitially(true);
              setIsSearchOpen((prev) => !prev);
            }}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
              isSearchOpen
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
            title="Find & Replace (Cmd+F / Cmd+H)"
          >
            <Search className="w-3 h-3" />
            <span>Find & Replace</span>
          </button>

          <div className="h-3 w-px bg-slate-800 mx-1" />

          {isCompiling ? (
            <span className="flex items-center gap-1 text-[10px] font-mono text-amber-400 bg-amber-950/50 border border-amber-800/50 px-2 py-0.5 rounded animate-pulse">
              <Clock className="w-3 h-3 animate-spin" /> Compiling in 1s...
            </span>
          ) : (
            <span className="text-[10px] font-mono text-slate-500">Synced</span>
          )}

          <div className="h-3 w-px bg-slate-800 mx-1" />

          <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono">
            <span>{lineCount} lines</span>
            <span>•</span>
            <span>{charCount} chars</span>
          </div>
        </div>
      </div>

      {/* Find & Replace Bar */}
      <SearchReplaceBar
        view={editorView}
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        showReplaceInitially={showReplaceInitially}
      />

      {/* CodeMirror Editor Area */}
      <div className="flex-1 overflow-auto">
        <CodeMirror
          value={value}
          height="100%"
          theme={oneDark}
          basicSetup={{
            searchKeymap: false, // Disable CodeMirror's built-in search popup in favor of our enhanced bar
          }}
          extensions={[markdown(), searchHighlightExtension]}
          onCreateEditor={(view) => setEditorView(view)}
          onChange={(val) => onChange(val)}
          className="h-full text-xs"
        />
      </div>
    </div>
  );
};
