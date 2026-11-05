import React, { useState } from 'react';
import { Eye, Tag, AlertTriangle, Layers, Copy, Check, Clock } from 'lucide-react';
import { CompiledMarkdownResult } from '../core/markdownCompiler';
import { ErrorBoundary } from './ErrorBoundary';

interface DocPreviewProps {
  compiled: CompiledMarkdownResult;
  isCompiling?: boolean;
}

export const DocPreview: React.FC<DocPreviewProps> = ({ compiled, isCompiling = false }) => {
  const [showFrontmatter, setShowFrontmatter] = useState(true);
  const [copied, setCopied] = useState(false);

  const hasFrontmatter = Object.keys(compiled.frontmatter).length > 0;

  const handleCopyText = () => {
    const previewEl = document.getElementById('mdx-preview-content');
    if (previewEl) {
      navigator.clipboard.writeText(previewEl.innerText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="flex flex-col h-full bg-slate-900/50 overflow-hidden select-text">
      {/* Preview Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-slate-900/80 border-b border-slate-800 text-xs select-none">
        <div className="flex items-center gap-2">
          <Eye className="w-3.5 h-3.5 text-emerald-400" />
          <span className="font-semibold text-slate-200">Live Dynamic HTML & Directives Preview</span>

          {/* Compilation Debounce Indicator */}
          {isCompiling ? (
            <span className="flex items-center gap-1 text-[10px] font-mono text-amber-400 bg-amber-950/50 border border-amber-800/50 px-2 py-0.5 rounded animate-pulse">
              <Clock className="w-3 h-3 animate-spin" /> Compiling in 1s...
            </span>
          ) : (
            <span className="flex items-center gap-1 text-[10px] font-mono text-emerald-400 bg-emerald-950/40 border border-emerald-800/40 px-1.5 py-0.5 rounded">
              Ready
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {hasFrontmatter && (
            <button
              onClick={() => setShowFrontmatter((prev) => !prev)}
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                showFrontmatter
                  ? 'bg-indigo-950 text-indigo-300 border border-indigo-700/60'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
              }`}
            >
              <Tag className="w-3 h-3" />
              Frontmatter ({Object.keys(compiled.frontmatter).length})
            </button>
          )}

          <button
            onClick={handleCopyText}
            className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
            title="Copy rendered text"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            {copied ? 'Copied' : 'Copy Text'}
          </button>
        </div>
      </div>

      {/* Preview Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        {/* Compilation Error Alert */}
        {compiled.error && (
          <div className="p-4 rounded-lg bg-rose-950/70 border border-rose-800 text-rose-200 text-xs flex items-start gap-3 shadow-lg">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-sm text-rose-100 mb-1">Markdown Compilation Notice</div>
              <div className="font-mono">{compiled.error}</div>
            </div>
          </div>
        )}

        {/* Frontmatter Metadata Banner */}
        {hasFrontmatter && showFrontmatter && (
          <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-3 shadow-md space-y-2 select-none">
            <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono border-b border-slate-800/80 pb-1.5">
              <span className="flex items-center gap-1.5 font-semibold text-indigo-400">
                <Layers className="w-3.5 h-3.5" /> YAML Frontmatter Metadata
              </span>
              <span>active context</span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs">
              {Object.entries(compiled.frontmatter).map(([key, val]) => (
                <div key={key} className="bg-slate-900/90 rounded px-2.5 py-1.5 border border-slate-800">
                  <div className="text-[10px] font-mono uppercase text-slate-400">{key}</div>
                  <div className="font-medium text-slate-200 truncate font-mono text-[11px]">
                    {typeof val === 'object' ? JSON.stringify(val) : String(val)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Rendered Document Elements wrapped in ErrorBoundary */}
        <div id="mdx-preview-content" className="max-w-3xl mx-auto py-2 space-y-3 leading-relaxed text-slate-200">
          <ErrorBoundary fallbackTitle="Document Render Exception">
            {compiled.element}
          </ErrorBoundary>
        </div>
      </div>
    </div>
  );
};
