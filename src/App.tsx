import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import yaml from 'yaml';
import {
  Plus,
  Trash2,
  Copy,
  Edit2,
  Sliders,
  Code2,
  Server,
  Sparkles,
  Save,
} from 'lucide-react';
import { DocumentItem } from './types/document';
import { PRESET_DOCUMENTS } from './samples/presetDocs';
import {
  DocumentState,
  StateUpdaterFn,
  DEFAULT_DOCUMENT_STATE,
  extractStateFromFrontmatter,
  updateMarkdownFrontmatterState,
  DEFAULT_DIRECTIVES_SOURCE,
  compileDirectivesSource,
  compileMarkdownWithDirectives,
} from './core';
import { DocEditor } from './components/DocEditor';
import { DocPreview } from './components/DocPreview';
import { StateInspectorDock } from './components/StateInspectorDock';
import { DirectivesPanel } from './components/DirectivesPanel';

const STORAGE_KEY_DOCS = 'mdx_preview_documents_v3';
const STORAGE_KEY_ACTIVE_DOC_ID = 'mdx_preview_active_doc_id_v3';
const STORAGE_KEY_DIRECTIVES = 'mdx_preview_directives_v3';

function parseDocFrontmatterState(markdown: string): DocumentState {
  try {
    const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (match) {
      const parsed = yaml.parse(match[1]) || {};
      return extractStateFromFrontmatter(parsed, 'state');
    }
  } catch {}
  return JSON.parse(JSON.stringify(DEFAULT_DOCUMENT_STATE));
}

export function App() {
  // --- Documents State ---
  const [documents, setDocuments] = useState<DocumentItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_DOCS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.warn('Failed to load saved documents from localStorage', e);
    }
    return PRESET_DOCUMENTS;
  });

  const [activeDocId, setActiveDocId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_ACTIVE_DOC_ID);
      if (saved) return saved;
    } catch {}
    return PRESET_DOCUMENTS[0].id;
  });

  // Active document object
  const activeDoc = useMemo(() => {
    return documents.find((d) => d.id === activeDocId) || documents[0] || PRESET_DOCUMENTS[0];
  }, [documents, activeDocId]);

  // Default state parsed from the active document's YAML frontmatter
  const defaultState = useMemo(() => {
    return parseDocFrontmatterState(activeDoc.content);
  }, [activeDoc.content]);

  // Working copy of state (liveState) per document ID for temporary GUI testing
  const [liveStateByDoc, setLiveStateByDoc] = useState<Record<string, DocumentState>>(() => ({
    [activeDoc.id]: parseDocFrontmatterState(activeDoc.content),
  }));
  const lastDefaultJsonByDoc = useRef<Record<string, string>>({
    [activeDoc.id]: JSON.stringify(defaultState),
  });

  // Sync liveState when switching documents or when the document's YAML frontmatter defaultState changes
  useEffect(() => {
    const currentDefaultJson = JSON.stringify(defaultState);
    const prevDefaultJson = lastDefaultJsonByDoc.current[activeDoc.id];

    setLiveStateByDoc((prev) => {
      if (!prev[activeDoc.id] || prevDefaultJson !== currentDefaultJson) {
        lastDefaultJsonByDoc.current[activeDoc.id] = currentDefaultJson;
        return {
          ...prev,
          [activeDoc.id]: JSON.parse(currentDefaultJson),
        };
      }
      return prev;
    });
  }, [activeDoc.id, defaultState]);

  const liveState: DocumentState = useMemo(() => {
    return liveStateByDoc[activeDoc.id] || defaultState;
  }, [liveStateByDoc, activeDoc.id, defaultState]);

  const setLiveState = useCallback(
    (nextState: DocumentState) => {
      setLiveStateByDoc((prev) => ({
        ...prev,
        [activeDoc.id]: nextState,
      }));
    },
    [activeDoc.id]
  );

  // --- Directives Source Code State ---
  const [directivesSource, setDirectivesSource] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_DIRECTIVES);
      if (saved && saved.trim()) return saved;
    } catch (e) {
      console.warn('Failed to load saved directives from localStorage', e);
    }
    return DEFAULT_DIRECTIVES_SOURCE;
  });

  // --- UI Panes State (State Inspector Dock hidden by default, non-draggable) ---
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);
  const [isDirectivesOpen, setIsDirectivesOpen] = useState(false);
  const [directivesHeight, setDirectivesHeight] = useState(240);
  const [splitRatio, setSplitRatio] = useState(0.48);
  const isDraggingSplit = useRef(false);

  // Keyboard shortcut Cmd/Ctrl + Shift + S to toggle State Inspector Dock
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isMod = e.metaKey || e.ctrlKey;
      if (isMod && e.shiftKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        setIsInspectorOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // --- Server API Health State ---
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [apiPort, setApiPort] = useState<number | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => {
        if (data.status === 'ok') {
          setApiOnline(true);
          if (data.port) setApiPort(data.port);
        }
      })
      .catch(() => setApiOnline(false));
  }, []);

  // Save documents to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_DOCS, JSON.stringify(documents));
    } catch (e) {
      console.error('Failed to save documents to localStorage', e);
    }
  }, [documents]);

  // Save active document ID
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_ACTIVE_DOC_ID, activeDocId);
    } catch {}
  }, [activeDocId]);

  // Save Directives Source to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_DIRECTIVES, directivesSource);
    } catch (e) {
      console.error('Failed to save directives to localStorage', e);
    }
  }, [directivesSource]);

  // --- Debounced Compilation States (1000ms delay after typing stops) ---
  const [compiledDocContent, setCompiledDocContent] = useState(activeDoc.content);
  const [isCompilingDoc, setIsCompilingDoc] = useState(false);
  const lastActiveDocId = useRef(activeDoc.id);

  useEffect(() => {
    if (lastActiveDocId.current !== activeDoc.id) {
      lastActiveDocId.current = activeDoc.id;
      setCompiledDocContent(activeDoc.content);
      setIsCompilingDoc(false);
      return;
    }

    if (compiledDocContent === activeDoc.content) {
      setIsCompilingDoc(false);
      return;
    }

    setIsCompilingDoc(true);
    const timer = setTimeout(() => {
      setCompiledDocContent(activeDoc.content);
      setIsCompilingDoc(false);
    }, 1000);

    return () => clearTimeout(timer);
  }, [activeDoc.content, activeDoc.id, compiledDocContent]);

  // Debounce directives source recompilation
  const [compiledDirectivesSource, setCompiledDirectivesSource] = useState(directivesSource);
  const [isCompilingDirectives, setIsCompilingDirectives] = useState(false);

  useEffect(() => {
    if (compiledDirectivesSource === directivesSource) {
      setIsCompilingDirectives(false);
      return;
    }

    setIsCompilingDirectives(true);
    const timer = setTimeout(() => {
      setCompiledDirectivesSource(directivesSource);
      setIsCompilingDirectives(false);
    }, 1000);

    return () => clearTimeout(timer);
  }, [directivesSource, compiledDirectivesSource]);

  // Compile directives registry safely from debounced source code
  const { registry: directiveRegistry, error: directiveCompileError } = useMemo(() => {
    try {
      return compileDirectivesSource(compiledDirectivesSource);
    } catch (err: any) {
      return {
        registry: {},
        error: err?.message || String(err),
      };
    }
  }, [compiledDirectivesSource]);

  // Update document content
  const handleContentChange = useCallback(
    (newContent: string) => {
      setDocuments((prev) =>
        prev.map((doc) =>
          doc.id === activeDoc.id ? { ...doc, content: newContent, updatedAt: Date.now() } : doc
        )
      );
    },
    [activeDoc.id]
  );

  // Directive context updateState((oldDefaultState, liveState) => newDefaultState)
  // Persists the returned state to the document's YAML frontmatter (defaultState) without overwriting liveState.
  const handleDirectiveUpdateState = useCallback(
    (updater: StateUpdaterFn) => {
      const nextDefault = updater(defaultState, liveState);
      const updatedMarkdown = updateMarkdownFrontmatterState(
        activeDoc.content,
        nextDefault,
        'state'
      );
      handleContentChange(updatedMarkdown);
      setCompiledDocContent(updatedMarkdown);
    },
    [defaultState, liveState, activeDoc.content, handleContentChange]
  );

  // GUI "Save to Frontmatter" button: writes liveState into YAML frontmatter defaultState
  const handleSaveLiveToDefault = useCallback(() => {
    const updatedMarkdown = updateMarkdownFrontmatterState(activeDoc.content, liveState, 'state');
    handleContentChange(updatedMarkdown);
    setCompiledDocContent(updatedMarkdown);
  }, [activeDoc.content, liveState, handleContentChange]);

  // GUI "Reset" button: restores liveState from YAML frontmatter defaultState
  const handleResetLiveToDefault = useCallback(() => {
    setLiveState(JSON.parse(JSON.stringify(defaultState)));
  }, [defaultState, setLiveState]);

  // Document Management Actions
  const handleCreateNewDoc = () => {
    const title = window.prompt('Enter new document title:', 'Untitled Document');
    if (!title || !title.trim()) return;

    const newId = `doc-${Date.now()}`;
    const newDoc: DocumentItem = {
      id: newId,
      title: title.trim(),
      updatedAt: Date.now(),
      content: `---
title: "${title.trim()}"
state:
  data:
    my_custom_object:
      a_string_value: "hello world"
  variables:
    f_handoff_done: true
    n_times_talked_to_bubba: 2
    s_firm_name: "The Big Legal Law Offices"
    s_posture:
      value: "honest"
      options:
        - "honest"
        - "cheap"
    arrays:
      metCharacters:
        - "Karina Svea"
      visitedScenes:
        - "Toby's Office"
---

# ${title.trim()}

Firm Name: :var[s_firm_name] | Posture: :var[s_posture]

:::if{flag="f_handoff_done"}
This block is visible because \`f_handoff_done\` is truthy.
:::

:color[Highlighted note in hex color]{hex="#38bdf8"}
`,
    };

    setDocuments((prev) => [newDoc, ...prev]);
    setActiveDocId(newId);
  };

  const handleDuplicateDoc = () => {
    const newId = `doc-${Date.now()}`;
    const copyDoc: DocumentItem = {
      ...activeDoc,
      id: newId,
      title: `${activeDoc.title} (Copy)`,
      updatedAt: Date.now(),
    };
    setDocuments((prev) => [copyDoc, ...prev]);
    setActiveDocId(newId);
  };

  const handleRenameDoc = () => {
    const newTitle = window.prompt('Rename document:', activeDoc.title);
    if (!newTitle || !newTitle.trim()) return;
    setDocuments((prev) =>
      prev.map((d) => (d.id === activeDoc.id ? { ...d, title: newTitle.trim() } : d))
    );
  };

  const handleDeleteDoc = () => {
    if (documents.length <= 1) {
      alert('Cannot delete the last document.');
      return;
    }
    if (window.confirm(`Delete document "${activeDoc.title}"?`)) {
      const remaining = documents.filter((d) => d.id !== activeDoc.id);
      setDocuments(remaining);
      setActiveDocId(remaining[0].id);
    }
  };

  const handleSaveToApi = async () => {
    try {
      const res = await fetch('/api/docs/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeDoc.id,
          title: activeDoc.title,
          content: activeDoc.content,
        }),
      });
      const data = await res.json();
      if (data.success) {
        alert(`Document saved to backend at server/saved_docs/${data.filename}`);
      } else {
        alert(`API Error: ${data.error}`);
      }
    } catch (e: any) {
      alert(`API save failed: ${e.message}`);
    }
  };

  // Compile Markdown with Directives and current liveState
  const compiledResult = useMemo(() => {
    return compileMarkdownWithDirectives(
      compiledDocContent,
      liveState,
      directiveRegistry,
      handleDirectiveUpdateState,
      'state'
    );
  }, [compiledDocContent, liveState, directiveRegistry, handleDirectiveUpdateState]);

  const handleSplitMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingSplit.current = true;

    const handleMouseMove = (ev: MouseEvent) => {
      if (!isDraggingSplit.current) return;
      const ratio = Math.max(0.2, Math.min(0.8, ev.clientX / window.innerWidth));
      setSplitRatio(ratio);
    };

    const handleMouseUp = () => {
      isDraggingSplit.current = false;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const isLiveDirty = JSON.stringify(defaultState) !== JSON.stringify(liveState);

  return (
    <div className="flex flex-col h-screen w-screen bg-slate-950 text-slate-100 overflow-hidden font-sans">
      {/* Top Navbar */}
      <header className="h-12 border-b border-slate-800 bg-slate-900/90 px-4 flex items-center justify-between select-none shrink-0 z-20">
        {/* Brand / Logo */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center shadow-md shadow-indigo-600/30">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div>
              <span className="font-bold text-sm tracking-wide bg-gradient-to-r from-indigo-300 via-indigo-100 to-amber-200 bg-clip-text text-transparent">
                MDX Directives
              </span>
              <span className="ml-1.5 text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-400 border border-indigo-800/60 font-semibold">
                Shared Core
              </span>
            </div>
          </div>

          <div className="h-4 w-px bg-slate-800 mx-1" />

          {/* Document Selector & Actions */}
          <div className="flex items-center gap-1.5">
            <select
              value={activeDoc.id}
              onChange={(e) => setActiveDocId(e.target.value)}
              className="bg-slate-950 border border-slate-700 hover:border-slate-600 rounded px-2.5 py-1 text-xs font-medium text-slate-200 focus:outline-none focus:border-indigo-500 cursor-pointer max-w-[220px] truncate"
            >
              {documents.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>

            <button
              onClick={handleCreateNewDoc}
              title="Create new document"
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleRenameDoc}
              title="Rename document"
              className="p-1.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 text-xs transition-colors"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleDuplicateDoc}
              title="Duplicate document"
              className="p-1.5 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 text-xs transition-colors"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleDeleteDoc}
              title="Delete document"
              className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 text-xs transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Center / Right Control Buttons */}
        <div className="flex items-center gap-2">
          <div
            className={`hidden md:flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono border ${
              apiOnline === true
                ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/50'
                : 'bg-slate-900 text-slate-400 border-slate-800'
            }`}
            title={
              apiOnline
                ? `Backend API connected on port ${apiPort || 3001}`
                : 'Backend API offline (Vite client only)'
            }
          >
            <Server className="w-3 h-3" />
            <span>{apiOnline ? `API ${apiPort || 3001}` : 'Local Only'}</span>
          </div>

          {apiOnline && (
            <button
              onClick={handleSaveToApi}
              title="Save current doc to backend disk"
              className="hidden lg:flex items-center gap-1 px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded transition-colors"
            >
              <Save className="w-3.5 h-3.5 text-indigo-400" /> Save to Disk
            </button>
          )}

          <div className="h-4 w-px bg-slate-800 mx-1" />

          {/* Toggle Directives Bottom Panel Button */}
          <button
            onClick={() => setIsDirectivesOpen((prev) => !prev)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              isDirectivesOpen
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-800/80 text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Directives Code</span>
            {directiveCompileError && (
              <span
                className="w-2 h-2 rounded-full bg-rose-500"
                title="Syntax error in directives"
              />
            )}
          </button>

          {/* Toggle Collapsible Right-Side State Inspector Dock */}
          <button
            onClick={() => setIsInspectorOpen((prev) => !prev)}
            title="Toggle State Inspector Dock (Cmd/Ctrl+Shift+S)"
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              isInspectorOpen
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-slate-800/80 text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>State Inspector</span>
            {isLiveDirty && (
              <span
                className="w-2 h-2 rounded-full bg-amber-300"
                title="Live state has unsaved modifications"
              />
            )}
          </button>
        </div>
      </header>

      {/* Main Split Content Area + Collapsible Right Dock */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Editor + Preview Split Area */}
        <div className="flex-1 flex overflow-hidden relative">
          {/* Left Side: Markdown / MDX Editor */}
          <div style={{ width: `${splitRatio * 100}%` }} className="h-full overflow-hidden">
            <DocEditor
              value={activeDoc.content}
              onChange={handleContentChange}
              title={activeDoc.title}
              isCompiling={isCompilingDoc}
            />
          </div>

          {/* Resizable Divider Handle */}
          <div
            onMouseDown={handleSplitMouseDown}
            className="w-1.5 bg-slate-900 hover:bg-indigo-500 cursor-col-resize flex items-center justify-center transition-colors z-10 shrink-0 group"
            title="Drag left/right to resize panes"
          >
            <div className="w-0.5 h-8 bg-slate-700 rounded group-hover:bg-white" />
          </div>

          {/* Right Side: Live Dynamic Preview */}
          <div style={{ width: `${(1 - splitRatio) * 100}%` }} className="h-full overflow-hidden">
            <DocPreview compiled={compiledResult} isCompiling={isCompilingDoc} />
          </div>
        </div>

        {/* Collapsible Right-Side State Inspector Dock (Hidden by default, non-draggable) */}
        <StateInspectorDock
          isOpen={isInspectorOpen}
          onClose={() => setIsInspectorOpen(false)}
          defaultState={defaultState}
          liveState={liveState}
          onChangeLiveState={setLiveState}
          onSaveToDefault={handleSaveLiveToDefault}
          onResetToDefault={handleResetLiveToDefault}
        />
      </div>

      {/* Bottom Panel: Directives & Custom Handlers Code Editor */}
      <DirectivesPanel
        sourceCode={directivesSource}
        onChange={setDirectivesSource}
        error={directiveCompileError}
        isOpen={isDirectivesOpen}
        onToggle={() => setIsDirectivesOpen((prev) => !prev)}
        height={directivesHeight}
        setHeight={setDirectivesHeight}
        isCompiling={isCompilingDirectives}
      />
    </div>
  );
}
