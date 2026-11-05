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
  onClose?: () => void;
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
    <aside className="cd-inspector">
      {/* Top Header Bar */}
      <div className="cd-inspector-header">
        <div className="cd-inspector-title-group">
          <Sliders size={15} color="#fbbf24" />
          <span className="cd-inspector-title">State Inspector</span>
          {isDirty ? (
            <span className="cd-status-pill cd-status-pill--dirty">Live Modified</span>
          ) : (
            <span className="cd-status-pill cd-status-pill--synced">Synced</span>
          )}
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            title="Close State Inspector"
            className="cd-btn--icon"
          >
            <X size={15} />
          </button>
        )}
      </div>

      {/* Save / Reset Action Bar */}
      <div className="cd-inspector-toolbar">
        <button
          type="button"
          onClick={onSaveToDefault}
          disabled={!isDirty}
          title="Persist current live values back into document YAML frontmatter"
          className="cd-btn cd-btn--primary cd-btn--flex1"
        >
          <Save size={14} />
          <span>Save to Frontmatter</span>
        </button>

        <button
          type="button"
          onClick={onResetToDefault}
          disabled={!isDirty}
          title="Discard temporary live edits and restore YAML default state"
          className="cd-btn"
        >
          <RotateCcw size={14} />
          <span>Reset</span>
        </button>
      </div>

      {/* Single Scroll Flat Content Area (No Tabs) */}
      <div className="cd-inspector-body">
        {/* SECTION 1: VARIABLES */}
        <section className="cd-section">
          <div className="cd-section-header">
            <h3 className="cd-section-title">Variables ({variableEntries.length})</h3>
            <span className="cd-section-subtitle">state.variables</span>
          </div>

          {variableEntries.length === 0 && (
            <p className="cd-empty-text">No variables defined in state.</p>
          )}

          <div className="cd-list">
            {variableEntries.map(([key, val]) => {
              // 1. Enum variable ({ value, options })
              if (isEnumVariable(val)) {
                const isOptionValid = val.options.some((opt) => String(opt) === String(val.value));
                const customDraft = enumCustomInputs[key] ?? '';

                return (
                  <div key={key} className="cd-card">
                    <div className="cd-row-between">
                      <div className="cd-row-inline">
                        <span className="cd-var-name" title={key}>
                          {key}
                        </span>
                        <span className="cd-type-badge cd-type-badge--enum">enum</span>
                        {!isOptionValid && (
                          <span
                            className="cd-type-badge cd-type-badge--invalid"
                            title="Current value is not in options array (isNotValid)"
                          >
                            <AlertTriangle size={11} /> invalid
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteVariable(key)}
                        className="cd-btn--icon cd-btn--danger"
                        title={`Delete ${key}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>

                    <div className="cd-row-inline">
                      <select
                        value={String(val.value ?? '')}
                        onChange={(e) =>
                          handleUpdateVariable(key, {
                            ...val,
                            value: parseScalarInput(e.target.value),
                          })
                        }
                        className="cd-select"
                      >
                        {!isOptionValid && (
                          <option value={String(val.value ?? '')}>
                            {String(val.value ?? '(empty)')} (unlisted value)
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
                    <div className="cd-row-inline">
                      <input
                        type="text"
                        value={customDraft}
                        onChange={(e) =>
                          setEnumCustomInputs((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        placeholder="Test value or +option..."
                        className="cd-input"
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
                        className="cd-btn cd-btn--sm"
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
                        className="cd-btn cd-btn--sm"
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
                  <div key={key} className="cd-card cd-card--row">
                    <div className="cd-row-inline">
                      <span className="cd-var-name" title={key}>
                        {key}
                      </span>
                      <span className="cd-type-badge cd-type-badge--flag">flag</span>
                    </div>

                    <div className="cd-row-inline">
                      <button
                        type="button"
                        onClick={() => handleUpdateVariable(key, !val)}
                        className={`cd-flag-toggle ${val ? 'cd-flag-toggle--on' : ''}`}
                      >
                        {val ? 'TRUE' : 'FALSE'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteVariable(key)}
                        className="cd-btn--icon cd-btn--danger"
                        title={`Delete ${key}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              }

              // 3. Numeric variable
              if (typeof val === 'number') {
                return (
                  <div key={key} className="cd-card cd-card--row">
                    <div className="cd-row-inline">
                      <span className="cd-var-name" title={key}>
                        {key}
                      </span>
                      <span className="cd-type-badge cd-type-badge--number">number</span>
                    </div>

                    <div className="cd-row-inline">
                      <button
                        type="button"
                        onClick={() => handleUpdateVariable(key, val - 1)}
                        className="cd-btn cd-btn--sm"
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
                        className="cd-input cd-input--number"
                      />
                      <button
                        type="button"
                        onClick={() => handleUpdateVariable(key, val + 1)}
                        className="cd-btn cd-btn--sm"
                      >
                        +
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteVariable(key)}
                        className="cd-btn--icon cd-btn--danger"
                        title={`Delete ${key}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              }

              // 4. String or fallback variable (textbox)
              return (
                <div key={key} className="cd-card">
                  <div className="cd-row-between">
                    <div className="cd-row-inline">
                      <span className="cd-var-name" title={key}>
                        {key}
                      </span>
                      <span className="cd-type-badge cd-type-badge--string">string</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteVariable(key)}
                      className="cd-btn--icon cd-btn--danger"
                      title={`Delete ${key}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={String(val ?? '')}
                    onChange={(e) => handleUpdateVariable(key, e.target.value)}
                    className="cd-input"
                  />
                </div>
              );
            })}
          </div>

          {/* Add Variable Form */}
          <form onSubmit={handleAddVariable} className="cd-add-form">
            <div className="cd-add-form-title">+ Add Variable</div>
            <div className="cd-row-inline">
              <input
                type="text"
                value={newVarName}
                onChange={(e) => setNewVarName(e.target.value)}
                placeholder="Variable name (e.g. f_met_judge)"
                className="cd-input"
              />
              <select
                value={newVarType}
                onChange={(e) => setNewVarType(e.target.value as any)}
                className="cd-select cd-select--auto"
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
                className="cd-input"
              />
            )}

            <div className="cd-row-inline">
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
                className="cd-input"
              />
              <button type="submit" className="cd-btn cd-btn--primary">
                <Plus size={14} /> Add
              </button>
            </div>
          </form>
        </section>

        {/* SECTION 2: ARRAYS */}
        <section className="cd-section">
          <div className="cd-section-header">
            <h3 className="cd-section-title">Arrays ({arrayEntries.length})</h3>
            <span className="cd-section-subtitle">state.arrays</span>
          </div>

          {arrayEntries.length === 0 && (
            <p className="cd-empty-text">No arrays defined in state.</p>
          )}

          <div className="cd-list">
            {arrayEntries.map(([arrayKey, items]) => (
              <div key={arrayKey} className="cd-card">
                <div className="cd-row-between">
                  <div className="cd-row-inline">
                    <span className="cd-var-name">{arrayKey}</span>
                    <span className="cd-count-badge">{items.length}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteArray(arrayKey)}
                    className="cd-btn--icon cd-btn--danger"
                    title={`Delete array ${arrayKey}`}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                {/* Array items as chips */}
                <div className="cd-chip-list">
                  {items.map((item, idx) => (
                    <span key={idx} className="cd-chip">
                      <span>{String(item)}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveArrayItem(arrayKey, idx)}
                        className="cd-chip-remove"
                        title="Remove item"
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                  {items.length === 0 && <span className="cd-empty-text">Empty list</span>}
                </div>

                {/* Add item to this array */}
                <div className="cd-row-inline">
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
                    className="cd-input"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddArrayItem(arrayKey)}
                    className="cd-btn cd-btn--sm"
                  >
                    + Add
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Add New Array Form */}
          <form onSubmit={handleAddArray} className="cd-add-form">
            <div className="cd-row-inline">
              <input
                type="text"
                value={newArrayName}
                onChange={(e) => setNewArrayName(e.target.value)}
                placeholder="New array name (e.g. inventory)"
                className="cd-input"
              />
              <button type="submit" className="cd-btn cd-btn--primary">
                <Plus size={14} /> Array
              </button>
            </div>
          </form>
        </section>

        {/* SECTION 3: DATA TREE (state.data) */}
        <section className="cd-section">
          <div className="cd-section-header">
            <h3 className="cd-section-title">
              <Database size={13} /> Data Tree
            </h3>
            <span className="cd-section-subtitle">state.data</span>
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
            className="cd-textarea"
          />
          {dataJsonError && (
            <p className="cd-type-badge cd-type-badge--invalid">{dataJsonError}</p>
          )}
          {dataJsonDraft !== null && (
            <div className="cd-row-inline">
              <button
                type="button"
                onClick={() => {
                  setDataJsonDraft(null);
                  setDataJsonError(null);
                }}
                className="cd-btn cd-btn--sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplyDataJson}
                className="cd-btn cd-btn--primary cd-btn--sm"
              >
                <Check size={12} /> Apply Data JSON
              </button>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
};
