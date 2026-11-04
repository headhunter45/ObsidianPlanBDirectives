import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Minus,
  Maximize2,
  RotateCcw,
  Plus,
  Trash2,
  Sliders,
  CheckCircle2,
  XCircle,
  HelpCircle,
  Sparkles,
  Package,
  Users,
  Hash,
  ToggleLeft,
  Type,
} from 'lucide-react';
import { GameStateData } from '../types/gameState';
import { DEFAULT_GAME_STATE, evaluateConditionString, evaluateDynamicExpression } from '../engine/gameState';

interface FloatingGameStateWindowProps {
  isOpen: boolean;
  onClose: () => void;
  state: GameStateData;
  setState: React.Dispatch<React.SetStateAction<GameStateData>>;
}

type TabType = 'flags' | 'numbers' | 'strings' | 'inventory' | 'characters' | 'evaluator';

export const FloatingGameStateWindow: React.FC<FloatingGameStateWindowProps> = ({
  isOpen,
  onClose,
  state,
  setState,
}) => {
  const [isMinimized, setIsMinimized] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>('flags');

  // Window position & size
  const [pos, setPos] = useState({ x: 720, y: 70 });
  const [size, setSize] = useState({ width: 440, height: 520 });

  // Dragging state
  const isDragging = useRef(false);
  const dragStart = useRef({ x: 0, y: 0 });

  // Resizing state
  const isResizing = useRef(false);
  const resizeStart = useRef({ x: 0, y: 0, width: 0, height: 0 });

  // Add field form states
  const [newFlagKey, setNewFlagKey] = useState('');
  const [newNumKey, setNewNumKey] = useState('');
  const [newNumVal, setNewNumVal] = useState(0);
  const [newStrKey, setNewStrKey] = useState('');
  const [newStrVal, setNewStrVal] = useState('');
  const [newItemName, setNewItemName] = useState('');
  const [newCharName, setNewCharName] = useState('');

  // Expression testing
  const [testExpr, setTestExpr] = useState("flag('isTrialActive') && num('penaltyCount') > 0");

  // Keep window in bounds on window resize
  useEffect(() => {
    const handleWindowResize = () => {
      setPos((prev) => ({
        x: Math.min(prev.x, window.innerWidth - 100),
        y: Math.min(prev.y, window.innerHeight - 80),
      }));
    };
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, []);

  // Drag handler
  const handleMouseDownHeader = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    isDragging.current = true;
    dragStart.current = {
      x: e.clientX - pos.x,
      y: e.clientY - pos.y,
    };

    const handleMouseMove = (ev: MouseEvent) => {
      if (!isDragging.current) return;
      const nextX = Math.max(10, Math.min(window.innerWidth - 150, ev.clientX - dragStart.current.x));
      const nextY = Math.max(10, Math.min(window.innerHeight - 80, ev.clientY - dragStart.current.y));
      setPos({ x: nextX, y: nextY });
    };

    const handleMouseUp = () => {
      isDragging.current = false;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Resize handler
  const handleMouseDownResize = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    isResizing.current = true;
    resizeStart.current = {
      x: e.clientX,
      y: e.clientY,
      width: size.width,
      height: size.height,
    };

    const handleMouseMove = (ev: MouseEvent) => {
      if (!isResizing.current) return;
      const dx = ev.clientX - resizeStart.current.x;
      const dy = ev.clientY - resizeStart.current.y;
      setSize({
        width: Math.max(340, Math.min(800, resizeStart.current.width + dx)),
        height: Math.max(260, Math.min(800, resizeStart.current.height + dy)),
      });
    };

    const handleMouseUp = () => {
      isResizing.current = false;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  if (!isOpen) return null;

  // Helpers to mutate state
  const toggleFlag = (key: string) => {
    setState((prev) => ({
      ...prev,
      flags: { ...prev.flags, [key]: !prev.flags[key] },
    }));
  };

  const removeFlag = (key: string) => {
    setState((prev) => {
      const next = { ...prev.flags };
      delete next[key];
      return { ...prev, flags: next };
    });
  };

  const addFlag = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFlagKey.trim()) return;
    setState((prev) => ({
      ...prev,
      flags: { ...prev.flags, [newFlagKey.trim()]: true },
    }));
    setNewFlagKey('');
  };

  const updateNumber = (key: string, val: number) => {
    setState((prev) => ({
      ...prev,
      numbers: { ...prev.numbers, [key]: val },
    }));
  };

  const removeNumber = (key: string) => {
    setState((prev) => {
      const next = { ...prev.numbers };
      delete next[key];
      return { ...prev, numbers: next };
    });
  };

  const addNumber = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNumKey.trim()) return;
    updateNumber(newNumKey.trim(), newNumVal);
    setNewNumKey('');
    setNewNumVal(0);
  };

  const updateString = (key: string, val: string) => {
    setState((prev) => ({
      ...prev,
      strings: { ...prev.strings, [key]: val },
      ...(key === 'currentScene' ? { currentScene: val } : {}),
    }));
  };

  const removeString = (key: string) => {
    setState((prev) => {
      const next = { ...prev.strings };
      delete next[key];
      return { ...prev, strings: next };
    });
  };

  const addString = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStrKey.trim()) return;
    updateString(newStrKey.trim(), newStrVal);
    setNewStrKey('');
    setNewStrVal('');
  };

  const toggleInventoryItem = (item: string) => {
    setState((prev) => ({
      ...prev,
      inventory: prev.inventory.includes(item)
        ? prev.inventory.filter((i) => i !== item)
        : [...prev.inventory, item],
    }));
  };

  const addInventoryItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemName.trim()) return;
    if (!state.inventory.includes(newItemName.trim())) {
      setState((prev) => ({
        ...prev,
        inventory: [...prev.inventory, newItemName.trim()],
      }));
    }
    setNewItemName('');
  };

  const toggleCharacter = (char: string) => {
    setState((prev) => ({
      ...prev,
      metCharacters: prev.metCharacters.includes(char)
        ? prev.metCharacters.filter((c) => c !== char)
        : [...prev.metCharacters, char],
    }));
  };

  const addCharacter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCharName.trim()) return;
    if (!state.metCharacters.includes(newCharName.trim())) {
      setState((prev) => ({
        ...prev,
        metCharacters: [...prev.metCharacters, newCharName.trim()],
      }));
    }
    setNewCharName('');
  };

  const resetToDefaults = () => {
    if (window.confirm('Reset GameState to default initial state?')) {
      setState(DEFAULT_GAME_STATE);
    }
  };

  const evalResult = testExpr.trim()
    ? evaluateDynamicExpression(testExpr, state)
    : '';

  return (
    <div
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: isMinimized ? '320px' : `${size.width}px`,
        height: isMinimized ? 'auto' : `${size.height}px`,
      }}
      className="fixed z-50 flex flex-col rounded-xl bg-slate-900/95 border border-slate-700 shadow-2xl backdrop-blur-md overflow-hidden text-slate-100 select-none animate-in fade-in zoom-in-95 duration-150"
    >
      {/* Window Header */}
      <div
        onMouseDown={handleMouseDownHeader}
        className="flex items-center justify-between px-3 py-2 bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950/80 border-b border-slate-800 cursor-move"
      >
        <div className="flex items-center gap-2">
          <div className="flex gap-1.5 items-center mr-1">
            <button
              onClick={onClose}
              title="Close window"
              className="w-3 h-3 rounded-full bg-rose-500/80 hover:bg-rose-400 flex items-center justify-center text-slate-950 text-[9px] font-bold group"
            >
              <X className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 transition-opacity" />
            </button>
            <button
              onClick={() => setIsMinimized((prev) => !prev)}
              title={isMinimized ? 'Expand' : 'Minimize'}
              className="w-3 h-3 rounded-full bg-amber-500/80 hover:bg-amber-400 flex items-center justify-center text-slate-950 text-[9px] font-bold group"
            >
              <Minus className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100 transition-opacity" />
            </button>
          </div>
          <Sliders className="w-4 h-4 text-indigo-400" />
          <span className="text-xs font-semibold tracking-wide text-slate-200">
            GameState Inspector
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={resetToDefaults}
            title="Reset GameState to defaults"
            className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 text-xs transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Minimized Content Preview */}
      {isMinimized && (
        <div className="p-3 bg-slate-900/90 text-xs text-slate-400 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-emerald-400 font-mono font-medium">
              {Object.keys(state.flags).length} flags
            </span>
            <span>•</span>
            <span className="text-indigo-400 font-mono font-medium">
              {Object.keys(state.numbers).length} nums
            </span>
            <span>•</span>
            <span className="text-amber-400 font-mono font-medium">
              {state.inventory.length} items
            </span>
          </div>
          <button
            onClick={() => setIsMinimized(false)}
            className="text-[11px] text-indigo-400 hover:underline flex items-center gap-1"
          >
            <Maximize2 className="w-3 h-3" /> Expand
          </button>
        </div>
      )}

      {/* Main Body */}
      {!isMinimized && (
        <>
          {/* Sub Navigation Tabs */}
          <div className="flex items-center gap-0.5 px-2 py-1.5 bg-slate-950/60 border-b border-slate-800 text-xs overflow-x-auto">
            <button
              onClick={() => setActiveTab('flags')}
              className={`px-2.5 py-1 rounded flex items-center gap-1.5 font-medium transition-colors ${
                activeTab === 'flags'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <ToggleLeft className="w-3.5 h-3.5" /> Flags ({Object.keys(state.flags).length})
            </button>
            <button
              onClick={() => setActiveTab('numbers')}
              className={`px-2.5 py-1 rounded flex items-center gap-1.5 font-medium transition-colors ${
                activeTab === 'numbers'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Hash className="w-3.5 h-3.5" /> Numbers ({Object.keys(state.numbers).length})
            </button>
            <button
              onClick={() => setActiveTab('strings')}
              className={`px-2.5 py-1 rounded flex items-center gap-1.5 font-medium transition-colors ${
                activeTab === 'strings'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Type className="w-3.5 h-3.5" /> Strings ({Object.keys(state.strings).length})
            </button>
            <button
              onClick={() => setActiveTab('inventory')}
              className={`px-2.5 py-1 rounded flex items-center gap-1.5 font-medium transition-colors ${
                activeTab === 'inventory'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Package className="w-3.5 h-3.5" /> Items ({state.inventory.length})
            </button>
            <button
              onClick={() => setActiveTab('characters')}
              className={`px-2.5 py-1 rounded flex items-center gap-1.5 font-medium transition-colors ${
                activeTab === 'characters'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Users className="w-3.5 h-3.5" /> Chars ({state.metCharacters.length})
            </button>
            <button
              onClick={() => setActiveTab('evaluator')}
              className={`px-2.5 py-1 rounded flex items-center gap-1.5 font-medium transition-colors ${
                activeTab === 'evaluator'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" /> Expr
            </button>
          </div>

          {/* Tab Content Panel */}
          <div className="flex-1 overflow-y-auto p-3 text-xs space-y-2">
            {/* Flags Tab */}
            {activeTab === 'flags' && (
              <div className="space-y-2">
                <form onSubmit={addFlag} className="flex gap-1.5 mb-2">
                  <input
                    type="text"
                    placeholder="New flag name..."
                    value={newFlagKey}
                    onChange={(e) => setNewFlagKey(e.target.value)}
                    className="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-200 text-xs focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded font-medium flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </form>

                <div className="space-y-1.5">
                  {Object.entries(state.flags).map(([key, value]) => (
                    <div
                      key={key}
                      className="flex items-center justify-between p-2 rounded bg-slate-800/60 border border-slate-700/50 hover:bg-slate-800/90 transition-colors"
                    >
                      <div className="flex items-center gap-2 truncate pr-2">
                        <button
                          onClick={() => toggleFlag(key)}
                          className={`w-7 h-4 rounded-full transition-colors relative flex items-center px-0.5 ${
                            value ? 'bg-emerald-600' : 'bg-slate-600'
                          }`}
                        >
                          <div
                            className={`w-3 h-3 rounded-full bg-white transition-transform ${
                              value ? 'translate-x-3' : 'translate-x-0'
                            }`}
                          />
                        </button>
                        <span className="font-mono text-slate-200 truncate">{key}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                            value
                              ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/60'
                              : 'bg-rose-950 text-rose-300 border border-rose-700/60'
                          }`}
                        >
                          {value ? 'TRUE' : 'FALSE'}
                        </span>
                        <button
                          onClick={() => removeFlag(key)}
                          className="text-slate-500 hover:text-rose-400 p-0.5"
                          title="Delete flag"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Numbers Tab */}
            {activeTab === 'numbers' && (
              <div className="space-y-2">
                <form onSubmit={addNumber} className="flex gap-1.5 mb-2">
                  <input
                    type="text"
                    placeholder="Variable name..."
                    value={newNumKey}
                    onChange={(e) => setNewNumKey(e.target.value)}
                    className="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-200 text-xs focus:outline-none focus:border-indigo-500"
                  />
                  <input
                    type="number"
                    value={newNumVal}
                    onChange={(e) => setNewNumVal(Number(e.target.value))}
                    className="w-16 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-200 text-xs focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded font-medium flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </form>

                <div className="space-y-1.5">
                  {Object.entries(state.numbers).map(([key, val]) => (
                    <div
                      key={key}
                      className="flex items-center justify-between p-2 rounded bg-slate-800/60 border border-slate-700/50"
                    >
                      <span className="font-mono text-slate-200 truncate pr-2">{key}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => updateNumber(key, val - 1)}
                          className="w-6 h-6 rounded bg-slate-700 hover:bg-slate-600 text-slate-200 font-bold flex items-center justify-center"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          value={val}
                          onChange={(e) => updateNumber(key, Number(e.target.value))}
                          className="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-center font-mono font-bold text-amber-300"
                        >
                        </input>
                        <button
                          onClick={() => updateNumber(key, val + 1)}
                          className="w-6 h-6 rounded bg-slate-700 hover:bg-slate-600 text-slate-200 font-bold flex items-center justify-center"
                        >
                          +
                        </button>
                        <button
                          onClick={() => removeNumber(key)}
                          className="text-slate-500 hover:text-rose-400 p-0.5 ml-1"
                          title="Delete variable"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Strings Tab */}
            {activeTab === 'strings' && (
              <div className="space-y-2">
                <form onSubmit={addString} className="flex gap-1.5 mb-2">
                  <input
                    type="text"
                    placeholder="String key..."
                    value={newStrKey}
                    onChange={(e) => setNewStrKey(e.target.value)}
                    className="w-32 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-200 text-xs focus:outline-none focus:border-indigo-500"
                  />
                  <input
                    type="text"
                    placeholder="Value..."
                    value={newStrVal}
                    onChange={(e) => setNewStrVal(e.target.value)}
                    className="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-200 text-xs focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded font-medium flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </button>
                </form>

                <div className="space-y-1.5">
                  {Object.entries(state.strings).map(([key, val]) => (
                    <div
                      key={key}
                      className="p-2 rounded bg-slate-800/60 border border-slate-700/50 space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs text-indigo-300 font-semibold">{key}</span>
                        {key !== 'currentScene' && (
                          <button
                            onClick={() => removeString(key)}
                            className="text-slate-500 hover:text-rose-400 p-0.5"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={val}
                        onChange={(e) => updateString(key, e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100 font-mono text-xs focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Inventory Tab */}
            {activeTab === 'inventory' && (
              <div className="space-y-2">
                <form onSubmit={addInventoryItem} className="flex gap-1.5 mb-2">
                  <input
                    type="text"
                    placeholder="New item ID or name..."
                    value={newItemName}
                    onChange={(e) => setNewItemName(e.target.value)}
                    className="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-200 text-xs focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded font-medium flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Item
                  </button>
                </form>

                <div className="flex flex-wrap gap-1.5">
                  {state.inventory.map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-950/40 border border-amber-500/50 text-amber-200 text-xs font-mono font-medium shadow-sm"
                    >
                      <span>🔍 {item}</span>
                      <button
                        onClick={() => toggleInventoryItem(item)}
                        className="text-amber-400 hover:text-rose-400 ml-1"
                        title="Remove from inventory"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Characters Tab */}
            {activeTab === 'characters' && (
              <div className="space-y-2">
                <form onSubmit={addCharacter} className="flex gap-1.5 mb-2">
                  <input
                    type="text"
                    placeholder="Character name/id..."
                    value={newCharName}
                    onChange={(e) => setNewCharName(e.target.value)}
                    className="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-200 text-xs focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded font-medium flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Char
                  </button>
                </form>

                <div className="flex flex-wrap gap-1.5">
                  {state.metCharacters.map((char) => (
                    <span
                      key={char}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-950/40 border border-indigo-500/50 text-indigo-200 text-xs font-mono font-medium shadow-sm"
                    >
                      <span>👤 {char}</span>
                      <button
                        onClick={() => toggleCharacter(char)}
                        className="text-indigo-400 hover:text-rose-400 ml-1"
                        title="Remove character"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Expression Evaluator Tab */}
            {activeTab === 'evaluator' && (
              <div className="space-y-3">
                <div className="text-[11px] text-slate-400 leading-normal">
                  Test logical conditions or expressions live against current state:
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                    Expression String:
                  </label>
                  <input
                    type="text"
                    value={testExpr}
                    onChange={(e) => setTestExpr(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-indigo-300 focus:outline-none focus:border-indigo-500"
                    placeholder="e.g. hasItem('AttorneyBadge') && num('penaltyCount') > 1"
                  />
                </div>

                <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                  <div className="text-[10px] uppercase font-mono text-slate-500">Live Evaluation Result:</div>
                  <div className="font-mono text-sm font-bold flex items-center gap-2">
                    {typeof evalResult === 'boolean' ? (
                      evalResult ? (
                        <span className="text-emerald-400 flex items-center gap-1">
                          <CheckCircle2 className="w-4 h-4" /> true
                        </span>
                      ) : (
                        <span className="text-rose-400 flex items-center gap-1">
                          <XCircle className="w-4 h-4" /> false
                        </span>
                      )
                    ) : (
                      <span className="text-amber-300">{String(evalResult)}</span>
                    )}
                  </div>
                </div>

                <div className="text-[11px] text-slate-400 bg-slate-800/40 p-2 rounded border border-slate-700/50 space-y-1">
                  <div className="font-semibold text-slate-300">Quick Expression Helpers:</div>
                  <div>• <code className="text-indigo-300">flag('isTrialActive')</code></div>
                  <div>• <code className="text-indigo-300">hasItem('AttorneyBadge')</code></div>
                  <div>• <code className="text-indigo-300">hasMet('Miles Edgeworth')</code></div>
                  <div>• <code className="text-indigo-300">num('penaltyCount') &gt;= 1</code></div>
                  <div>• <code className="text-indigo-300">currentScene === "Courtroom"</code></div>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Resize Handle */}
          <div
            onMouseDown={handleMouseDownResize}
            className="h-3 w-full bg-slate-950/80 border-t border-slate-800 cursor-nwse-resize flex items-center justify-end px-1.5"
          >
            <div className="w-2 h-2 border-r-2 border-b-2 border-slate-500" />
          </div>
        </>
      )}
    </div>
  );
};

