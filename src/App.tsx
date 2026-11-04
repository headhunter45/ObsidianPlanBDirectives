import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  FileText,
  Plus,
  Trash2,
  Copy,
  Edit2,
  Sliders,
  Code2,
  Layers,
  Server,
  Sparkles,
  Save,
  CheckCircle,
  AlertCircle,
} from 'lucide-react';
import { DocumentItem } from './types/document';
import { GameStateData } from './types/gameState';
import { PRESET_DOCUMENTS } from './samples/presetDocs';
import { DEFAULT_GAME_STATE } from './engine/gameState';
import { DEFAULT_DIRECTIVES_SOURCE } from './engine/defaultDirectives';
import { compileDirectivesSource } from './engine/directiveEvaluator';
import { compileMarkdownWithDirectives } from './engine/markdownCompiler';
import { DocEditor } from './components/DocEditor';
import { DocPreview } from './components/DocPreview';
import { FloatingGameStateWindow } from './components/FloatingGameStateWindow';
import { DirectivesPanel } from './components/DirectivesPanel';

const STORAGE_KEY_DOCS = 'mdx_preview_documents_v1';
const STORAGE_KEY_ACTIVE_DOC_ID = 'mdx_preview_active_doc_id_v1';
const STORAGE_KEY_GAME_STATE = 'mdx_preview_gamestate_v1';
const STORAGE_KEY_DIRECTIVES = 'mdx_preview_directives_v1';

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

  // --- GameState State ---
  const [gameState, setGameState] = useState<GameStateData>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_GAME_STATE);
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.warn('Failed to load saved GameState from localStorage', e);
    }
    return DEFAULT_GAME_STATE;
  });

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

  // --- UI Panes State ---
  const [isGameStateOpen, setIsGameStateOpen] = useState(true);
  const [isDirectivesOpen, setIsDirectivesOpen] = useState(false);
  const [directivesHeight, setDirectivesHeight] = useState(240);
  const [splitRatio, setSplitRatio] = useState(0.48); // Left width percentage (0.0 to 1.0)
  const isDraggingSplit = useRef(false);

  // --- Server API Health State ---
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [apiPort, setApiPort] = useState<number | null>(null);

  // Check backend API connection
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

  // Save GameState to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_GAME_STATE, JSON.stringify(gameState));
    } catch (e) {
      console.error('Failed to save GameState to localStorage', e);
    }
  }, [gameState]);

  // Save Directives Source to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_DIRECTIVES, directivesSource);
    } catch (e) {
      console.error('Failed to save directives to localStorage', e);
    }
  }, [directivesSource]);

  // Active document object
  const activeDoc = useMemo(() => {
    return documents.find((d) => d.id === activeDocId) || documents[0] || PRESET_DOCUMENTS[0];
  }, [documents, activeDocId]);

  // --- Debounced Compilation States (1000ms delay after typing stops) ---
  const [compiledDocContent, setCompiledDocContent] = useState(activeDoc.content);
  const [isCompilingDoc, setIsCompilingDoc] = useState(false);
  const lastActiveDocId = useRef(activeDoc.id);

  // Debounce doc content recompilation
  useEffect(() => {
    // If user switched documents, compile immediately without delay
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
  const handleContentChange = (newContent: string) => {
    setDocuments((prev) =>
      prev.map((doc) =>
        doc.id === activeDoc.id
          ? { ...doc, content: newContent, updatedAt: Date.now() }
          : doc
      )
    );
  };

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
scene: "${gameState.currentScene}"
author: "Author"
---

# ${title.trim()}

Welcome to this dynamic document!

:::dialogue{speaker="Phoenix Wright" mood="confident"}
Here is a new dialogue block linked to GameState!
:::

Current scene: :var[currentScene]
Trial active: :flag[isTrialActive]

:::if{cond="flag('isTrialActive')"}
This block is visible because the trial flag is active!
:::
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

  // Save to API backend if connected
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

  // Compile MDX with Directives and current GameState from debounced content
  const compiledResult = useMemo(() => {
    try {
      return compileMarkdownWithDirectives(
        compiledDocContent,
        gameState,
        directiveRegistry,
        setGameState
      );
    } catch (err: any) {
      return {
        element: null,
        frontmatter: {},
        error: err?.message || String(err),
      };
    }
  }, [compiledDocContent, gameState, directiveRegistry]);

  // Handle horizontal split dragging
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
                MDX Preview
              </span>
              <span className="ml-1.5 text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-400 border border-indigo-800/60 font-semibold">
                POC
              </span>
            </div>
          </div>

          <div className="h-4 w-px bg-slate-800 mx-1" />

          {/* Document Selector & Actions */}
          <div className="flex items-center gap-1.5">
            <select
              value={activeDoc.id}
              onChange={(e) => setActiveDocId(e.target.value)}
              className="bg-slate-950 border border-slate-700 hover:border-slate-600 rounded px-2.5 py-1 text-xs font-medium text-slate-200 focus:outline-none focus:border-indigo-500 cursor-pointer max-w-[200px] truncate"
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
          {/* Backend API Indicator */}
          <div
            className={`hidden md:flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono border ${
              apiOnline === true
                ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/50'
                : apiOnline === false
                ? 'bg-slate-900 text-slate-400 border-slate-800'
                : 'bg-slate-900 text-slate-500 border-slate-800'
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
              <span className="w-2 h-2 rounded-full bg-rose-500" title="Syntax error in directives" />
            )}
          </button>

          {/* Toggle GameState Floating Inspector Button */}
          <button
            onClick={() => setIsGameStateOpen((prev) => !prev)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              isGameStateOpen
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-slate-800/80 text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>GameState Inspector</span>
          </button>
        </div>
      </header>

      {/* Main Split Content Area */}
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

      {/* Floating Draggable & Resizable GameState Inspector Window */}
      <FloatingGameStateWindow
        isOpen={isGameStateOpen}
        onClose={() => setIsGameStateOpen(false)}
        state={gameState}
        setState={setGameState}
      />
    </div>
  );
}

