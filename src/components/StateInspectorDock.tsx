import React, { useState } from 'react';
import {
  X,
  RotateCcw,
  Save,
  Plus,
  Trash2,
  Sliders,
  Check,
  AlertTriangle,
  Database,
} from 'lucide-react';
import { DocumentState, ScalarValue, VariableValue } from '../core/types';
import { isEnumVariable } from '../core/stateParser';

interface StateInspectorDockProps {
  isOpen: boolean;
  onClose: () => void;
  defaultState: DocumentState;
  liveState: DocumentState;
  onChangeLiveState: (nextState: DocumentState) => void;
  onSaveToDefault: () => void;
  onResetToDefault: () => void;
}

export const StateInspectorDock: React.FC<StateInspectorDockProps> = ({
  isOpen,
  onClose,
  defaultState,
  liveState,
  onChangeLiveState,
  onSaveToDefault,
  onResetToDefault,
}) => {
  const [newVarName, setNewVarName] = useState('');
  const [newVarType, setNewVarType] = useState<'boolean' | 'number' | 'string' | 'enum'>('boolean');
  const [newVarValue, setNewVarValue] = useState('');
  const [newVarOptions, setNewVarOptions] = useState('optionA, optionB');

  const [newArrayName, setNewArrayName] = useState('');
  const [arrayItemInputs, setArrayItemInputs] = useState<Record<string, string>>({});
  const [enumCustomInputs, setEnumCustomInputs] = useState<Record<string, string>>({});
  const [dataJsonDraft, setDataJsonDraft] = useState<string | null>(null);
  const [dataJsonError, setDataJsonError] = useState<string | null>(null);

  if (!isOpen) return null;

  const isDirty = JSON.stringify(defaultState) !== JSON.stringify(liveState);

  const handleUpdateVariable = (key: string, val: VariableValue) => {
    onChangeLiveState({
      ...liveState,
      variables: {
        ...liveState.variables,
        [key]: val,
      },
    });
  };

  const handleDeleteVariable = (key: string) => {
    const nextVars = { ...liveState.variables };
    delete nextVars[key];
    onChangeLiveState({
      ...liveState,
      variables: nextVars,
    });
  };

  const handleAddVariable = (e: React.FormEvent) => {
    e.preventDefault();
    const key = newVarName.trim();
    if (!key) return;

    let initialVal: VariableValue = newVarValue;
    if (newVarType === 'boolean') {
      initialVal = newVarValue.trim().toLowerCase() === 'true' || newVarValue === '1';
    } else if (newVarType === 'number') {
      const parsed = Number(newVarValue);
      initialVal = Number.isNaN(parsed) ? 0 : parsed;
    } else if (newVarType === 'enum') {
      const opts = newVarOptions
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const safeOpts = opts.length > 0 ? opts : ['default'];
      initialVal = {
        value: newVarValue.trim() || safeOpts[0],
        options: safeOpts,
      };
    } else {
      initialVal = newVarValue;
    }

    handleUpdateVariable(key, initialVal);
    setNewVarName('');
    setNewVarValue('');
  };

  const parseScalarInput = (raw: string): ScalarValue => {
    const trimmed = raw.trim();
    if (trimmed === 'true') return true;
    if (trimmed === 'false') return false;
    if (trimmed !== '' && !Number.isNaN(Number(trimmed))) {
      return Number(trimmed);
    }
    return raw;
  };

  const handleAddArrayItem = (arrayKey: string) => {
    const raw = arrayItemInputs[arrayKey] ?? '';
    if (!raw.trim()) return;
    const item = parseScalarInput(raw);
    const currentList = liveState.arrays[arrayKey] || [];
    onChangeLiveState({
      ...liveState,
      arrays: {
        ...liveState.arrays,
        [arrayKey]: [...currentList, item],
      },
    });
    setArrayItemInputs((prev) => ({ ...prev, [arrayKey]: '' }));
  };

  const handleRemoveArrayItem = (arrayKey: string, index: number) => {
    const currentList = liveState.arrays[arrayKey] || [];
    onChangeLiveState({
      ...liveState,
      arrays: {
        ...liveState.arrays,
        [arrayKey]: currentList.filter((_, idx) => idx !== index),
      },
    });
  };

  const handleDeleteArray = (arrayKey: string) => {
    const nextArrays = { ...liveState.arrays };
    delete nextArrays[arrayKey];
    onChangeLiveState({
      ...liveState,
      arrays: nextArrays,
    });
  };

  const handleAddArray = (e: React.FormEvent) => {
    e.preventDefault();
    const key = newArrayName.trim();
    if (!key) return;
    if (liveState.arrays[key]) {
      setNewArrayName('');
      return;
    }
    onChangeLiveState({
      ...liveState,
      arrays: {
        ...liveState.arrays,
        [key]: [],
      },
    });
    setNewArrayName('');
  };

  const handleApplyDataJson = () => {
    if (dataJsonDraft === null) return;
    try {
      const parsed = JSON.parse(dataJsonDraft);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        onChangeLiveState({
          ...liveState,
          data: parsed,
        });
        setDataJsonDraft(null);
        setDataJsonError(null);
      } else {
        setDataJsonError('state.data must be a JSON object.');
      }
    } catch (err: any) {
      setDataJsonError(err?.message || 'Invalid JSON');
    }
  };

  const variableEntries = Object.entries(liveState.variables || {});
  const arrayEntries = Object.entries(liveState.arrays || {});

  return (
    <aside className="w-96 h-full border-l border-slate-800 bg-slate-900/95 flex flex-col shrink-0 select-none z-10">
      {/* Top Header Bar */}
      <div className="px-3 py-2.5 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-amber-400" />
          <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
            State Inspector
          </span>
          {isDirty ? (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-700/60">
              Live Modified
            </span>
          ) : (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-800/50">
              Synced
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          title="Close State Inspector"
          className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Save / Reset Action Bar */}
      <div className="px-3 py-2 border-b border-slate-800 bg-slate-900 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onSaveToDefault}
          disabled={!isDirty}
          title="Persist current live values back into document YAML frontmatter"
          className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium transition-colors ${
            isDirty
              ? 'bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer shadow-sm'
              : 'bg-slate-800/60 text-slate-500 cursor-not-allowed'
          }`}
        >
          <Save className="w-3.5 h-3.5" />
          <span>Save to Frontmatter</span>
        </button>

        <button
          type="button"
          onClick={onResetToDefault}
          disabled={!isDirty}
          title="Discard temporary live edits and restore YAML default state"
          className={`flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium transition-colors ${
            isDirty
              ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer'
              : 'bg-slate-800/40 text-slate-600 cursor-not-allowed'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset</span>
        </button>
      </div>

      {/* Single Scroll Flat Content Area (No Tabs) */}
      <div className="flex-1 overflow-y-auto p-3 space-y-5">
        {/* SECTION 1: VARIABLES */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-1">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-indigo-300">
              Variables ({variableEntries.length})
            </h3>
            <span className="text-[10px] font-mono text-slate-400">state.variables</span>
          </div>

          {variableEntries.length === 0 && (
            <p className="text-xs text-slate-400 italic">No variables defined in state.</p>
          )}

          <div className="space-y-2">
            {variableEntries.map(([key, val]) => {
              // 1. Enum variable ({ value, options })
              if (isEnumVariable(val)) {
                const isOptionValid = val.options.some((opt) => String(opt) === String(val.value));
                const customDraft = enumCustomInputs[key] ?? '';

                return (
                  <div
                    key={key}
                    className="p-2 rounded border border-slate-800 bg-slate-950/70 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-xs text-slate-200 truncate" title={key}>
                          {key}
                        </span>
                        <span className="text-[10px] font-mono px-1 py-0.2 rounded bg-purple-950/80 text-purple-300 border border-purple-800/50">
                          enum
                        </span>
                        {!isOptionValid && (
                          <span
                            className="inline-flex items-center gap-0.5 text-[10px] font-mono px-1 rounded bg-rose-950 text-rose-300 border border-rose-800/60"
                            title="Current value is not in options array (isNotValid)"
                          >
                            <AlertTriangle className="w-2.5 h-2.5" /> invalid
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteVariable(key)}
                        className="text-slate-400 hover:text-rose-400 p-0.5"
                        title={`Delete ${key}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <select
                        value={String(val.value)}
                        onChange={(e) =>
                          handleUpdateVariable(key, {
                            ...val,
                            value: parseScalarInput(e.target.value),
                          })
                        }
                        className="flex-1 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                      >
                        {!isOptionValid && (
                          <option value={String(val.value)}>
                            {String(val.value)} (unlisted value)
                          </option>
                        )}
                        {val.options.map((opt, i) => (
                          <option key={i} value={String(opt)}>
                            {String(opt)}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Custom test value / option input for testing isValid / isNotValid */}
                    <div className="flex items-center gap-1 pt-0.5">
                      <input
                        type="text"
                        value={customDraft}
                        onChange={(e) =>
                          setEnumCustomInputs((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        placeholder="Test custom value or +option..."
                        className="flex-1 bg-slate-900/60 border border-slate-800 rounded px-2 py-0.5 text-[11px] font-mono text-slate-300 focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!customDraft.trim()) return;
                          handleUpdateVariable(key, {
                            ...val,
                            value: parseScalarInput(customDraft),
                          });
                          setEnumCustomInputs((prev) => ({ ...prev, [key]: '' }));
                        }}
                        title="Set enum value directly (useful to test invalid enum values)"
                        className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-slate-300"
                      >
                        Set Val
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!customDraft.trim()) return;
                          const parsed = parseScalarInput(customDraft);
                          const exists = val.options.some((o) => String(o) === String(parsed));
                          handleUpdateVariable(key, {
                            value: parsed,
                            options: exists ? val.options : [...val.options, parsed],
                          });
                          setEnumCustomInputs((prev) => ({ ...prev, [key]: '' }));
                        }}
                        title="Add value to allowed options list"
                        className="px-1.5 py-0.5 rounded bg-purple-950/80 hover:bg-purple-900 text-[10px] font-mono text-purple-200 border border-purple-800/50"
                      >
                        +Opt
                      </button>
                    </div>
                  </div>
                );
              }

              // 2. Boolean variable (flag)
              if (typeof val === 'boolean') {
                return (
                  <div
                    key={key}
                    className="p-2 rounded border border-slate-800 bg-slate-950/70 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono text-xs text-slate-200 truncate" title={key}>
                        {key}
                      </span>
                      <span className="text-[10px] font-mono px-1 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-800/50">
                        flag
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleUpdateVariable(key, !val)}
                        className={`px-2.5 py-0.5 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                          val
                            ? 'bg-emerald-600/30 text-emerald-200 border-emerald-500/60'
                            : 'bg-slate-900 text-slate-400 border-slate-700'
                        }`}
                      >
                        {val ? 'TRUE' : 'FALSE'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteVariable(key)}
                        className="text-slate-400 hover:text-rose-400 p-0.5"
                        title={`Delete ${key}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              }

              // 3. Numeric variable
              if (typeof val === 'number') {
                return (
                  <div
                    key={key}
                    className="p-2 rounded border border-slate-800 bg-slate-950/70 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono text-xs text-slate-200 truncate" title={key}>
                        {key}
                      </span>
                      <span className="text-[10px] font-mono px-1 rounded bg-sky-950/80 text-sky-300 border border-sky-800/50">
                        number
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleUpdateVariable(key, val - 1)}
                        className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-xs font-mono text-slate-200"
                      >
                        -
                      </button>
                      <input
                        type="number"
                        value={Number.isNaN(val) ? '' : val}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          handleUpdateVariable(key, Number.isNaN(parsed) ? 0 : parsed);
                        }}
                        className="w-16 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-xs font-mono text-center text-slate-100 focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => handleUpdateVariable(key, val + 1)}
                        className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-xs font-mono text-slate-200"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteVariable(key)}
                        className="text-slate-400 hover:text-rose-400 p-0.5"
                        title={`Delete ${key}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              }

              // 4. String or fallback variable (textbox)
              return (
                <div
                  key={key}
                  className="p-2 rounded border border-slate-800 bg-slate-950/70 space-y-1"
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono text-xs text-slate-200 truncate" title={key}>
                        {key}
                      </span>
                      <span className="text-[10px] font-mono px-1 rounded bg-amber-950/80 text-amber-300 border border-amber-800/50">
                        string
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteVariable(key)}
                      className="text-slate-400 hover:text-rose-400 p-0.5"
                      title={`Delete ${key}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={String(val ?? '')}
                    onChange={(e) => handleUpdateVariable(key, e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              );
            })}
          </div>

          {/* Add Variable Form */}
          <form
            onSubmit={handleAddVariable}
            className="p-2 rounded border border-dashed border-slate-700/80 bg-slate-950/40 space-y-2"
          >
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              + Add Variable
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newVarName}
                onChange={(e) => setNewVarName(e.target.value)}
                placeholder="Variable name (e.g. f_met_judge)"
                className="flex-1 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
              />
              <select
                value={newVarType}
                onChange={(e) => setNewVarType(e.target.value as any)}
                className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                <option value="boolean">flag</option>
                <option value="number">number</option>
                <option value="string">string</option>
                <option value="enum">enum</option>
              </select>
            </div>

            {newVarType === 'enum' && (
              <input
                type="text"
                value={newVarOptions}
                onChange={(e) => setNewVarOptions(e.target.value)}
                placeholder="Options (comma-separated: honest, cheap)"
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
              />
            )}

            <div className="flex gap-1.5">
              <input
                type="text"
                value={newVarValue}
                onChange={(e) => setNewVarValue(e.target.value)}
                placeholder={
                  newVarType === 'boolean'
                    ? 'Initial value (true / false)'
                    : newVarType === 'number'
                    ? 'Initial number (0)'
                    : 'Initial value'
                }
                className="flex-1 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          </form>
        </section>

        {/* SECTION 2: ARRAYS */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-800 pb-1">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-indigo-300">
              Arrays ({arrayEntries.length})
            </h3>
            <span className="text-[10px] font-mono text-slate-400">state.arrays</span>
          </div>

          {arrayEntries.length === 0 && (
            <p className="text-xs text-slate-400 italic">No arrays defined in state.</p>
          )}

          <div className="space-y-2.5">
            {arrayEntries.map(([arrayKey, items]) => (
              <div
                key={arrayKey}
                className="p-2 rounded border border-slate-800 bg-slate-950/70 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs font-semibold text-slate-200">
                      {arrayKey}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 rounded bg-slate-800 text-slate-300">
                      {items.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteArray(arrayKey)}
                    className="text-slate-400 hover:text-rose-400 p-0.5"
                    title={`Delete array ${arrayKey}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>

                {/* Array items as chips */}
                <div className="flex flex-wrap gap-1">
                  {items.map((item, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono bg-slate-800 text-slate-200 border border-slate-700"
                    >
                      <span>{String(item)}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveArrayItem(arrayKey, idx)}
                        className="text-slate-400 hover:text-rose-400"
                        title="Remove item"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                  {items.length === 0 && (
                    <span className="text-[11px] text-slate-400 italic">Empty list</span>
                  )}
                </div>

                {/* Add item to this array */}
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={arrayItemInputs[arrayKey] ?? ''}
                    onChange={(e) =>
                      setArrayItemInputs((prev) => ({ ...prev, [arrayKey]: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddArrayItem(arrayKey);
                      }
                    }}
                    placeholder={`Add item to ${arrayKey}...`}
                    className="flex-1 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddArrayItem(arrayKey)}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-mono"
                  >
                    + Add
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Add New Array Form */}
          <form
            onSubmit={handleAddArray}
            className="p-2 rounded border border-dashed border-slate-700/80 bg-slate-950/40 flex gap-1.5"
          >
            <input
              type="text"
              value={newArrayName}
              onChange={(e) => setNewArrayName(e.target.value)}
              placeholder="New array name (e.g. inventory)"
              className="flex-1 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Array
            </button>
          </form>
        </section>

        {/* SECTION 3: DATA TREE (state.data) */}
        <section className="space-y-2">
          <div className="flex items-center justify-between border-b border-slate-800 pb-1">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-1">
              <Database className="w-3 h-3" /> Data Tree
            </h3>
            <span className="text-[10px] font-mono text-slate-400">state.data</span>
          </div>

          <textarea
            rows={6}
            value={
              dataJsonDraft !== null
                ? dataJsonDraft
                : JSON.stringify(liveState.data || {}, null, 2)
            }
            onChange={(e) => {
              setDataJsonDraft(e.target.value);
              setDataJsonError(null);
            }}
            className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-[11px] font-mono text-slate-300 focus:outline-none focus:border-indigo-500"
          />
          {dataJsonError && <p className="text-[11px] text-rose-400 font-mono">{dataJsonError}</p>}
          {dataJsonDraft !== null && (
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setDataJsonDraft(null);
                  setDataJsonError(null);
                }}
                className="px-2 py-1 rounded bg-slate-800 text-slate-300 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyDataJson}
                className="px-2 py-1 rounded bg-indigo-600 text-white text-xs flex items-center gap-1"
              >
                <Check className="w-3 h-3" /> Apply Data JSON
              </button>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
};

