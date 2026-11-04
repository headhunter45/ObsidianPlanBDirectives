import React, { useState, useEffect, useRef, useCallback } from 'react';
import { EditorView, Decoration } from '@codemirror/view';
import { StateEffect, StateField, RangeSetBuilder, EditorSelection } from '@codemirror/state';
import {
  Search,
  Replace as ReplaceIcon,
  ChevronDown,
  ChevronUp,
  X,
  Regex as RegexIcon,
  CaseSensitive,
  WholeWord,
  Check,
} from 'lucide-react';

export interface SearchMatch {
  from: number;
  to: number;
  text: string;
}

export const setMatchesEffect = StateEffect.define<{
  matches: SearchMatch[];
  currentIdx: number;
}>();

const matchDeco = Decoration.mark({ class: 'cm-search-match' });
const activeMatchDeco = Decoration.mark({ class: 'cm-search-match-active' });

export const searchHighlightExtension = StateField.define({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setMatchesEffect)) {
        const { matches, currentIdx } = effect.value;
        if (!matches || matches.length === 0) return Decoration.none;
        const builder = new RangeSetBuilder<Decoration>();
        matches.forEach((m, idx) => {
          builder.add(m.from, m.to, idx === currentIdx ? activeMatchDeco : matchDeco);
        });
        return builder.finish();
      }
    }
    return decorations.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

interface SearchReplaceBarProps {
  view: EditorView | null;
  isOpen: boolean;
  onClose: () => void;
  showReplaceInitially?: boolean;
}

export const SearchReplaceBar: React.FC<SearchReplaceBarProps> = ({
  view,
  isOpen,
  onClose,
  showReplaceInitially = true,
}) => {
  const [query, setQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [isRegex, setIsRegex] = useState(true);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [showReplace, setShowReplace] = useState(showReplaceInitially);

  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [currentIdx, setCurrentIdx] = useState(-1);
  const [regexError, setRegexError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const queryInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  // Focus find input on open
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        if (showReplaceInitially && replaceInputRef.current && query) {
          replaceInputRef.current.focus();
          replaceInputRef.current.select();
        } else if (queryInputRef.current) {
          queryInputRef.current.focus();
          queryInputRef.current.select();
        }
      }, 50);
    } else {
      // Clear decorations on close
      if (view) {
        view.dispatch({
          effects: setMatchesEffect.of({ matches: [], currentIdx: -1 }),
        });
      }
      setMatches([]);
      setCurrentIdx(-1);
    }
  }, [isOpen, view, showReplaceInitially]);

  // If user selected text in the editor before opening search, populate search query
  useEffect(() => {
    if (isOpen && view) {
      const selection = view.state.selection.main;
      if (!selection.empty && selection.to - selection.from < 100) {
        const text = view.state.sliceDoc(selection.from, selection.to);
        if (text && !text.includes('\n')) {
          setQuery(text);
        }
      }
    }
  }, [isOpen, view]);

  // Compute matches whenever query, options, or document changes
  const updateMatches = useCallback(() => {
    if (!view || !query) {
      setMatches([]);
      setCurrentIdx(-1);
      setRegexError(null);
      if (view) {
        view.dispatch({
          effects: setMatchesEffect.of({ matches: [], currentIdx: -1 }),
        });
      }
      return;
    }

    const docText = view.state.doc.toString();
    const newMatches: SearchMatch[] = [];
    let errorMsg: string | null = null;

    if (isRegex) {
      try {
        let pattern = query;
        if (wholeWord) {
          pattern = `\\b${pattern}\\b`;
        }
        const flags = `g${caseSensitive ? '' : 'i'}m`;
        const re = new RegExp(pattern, flags);
        let m: RegExpExecArray | null;

        while ((m = re.exec(docText)) !== null) {
          if (m[0].length === 0) {
            re.lastIndex++;
            continue;
          }
          newMatches.push({
            from: m.index,
            to: m.index + m[0].length,
            text: m[0],
          });
        }
      } catch (err: any) {
        errorMsg = err?.message || 'Invalid regular expression';
      }
    } else {
      let searchStr = query;
      let targetText = docText;
      if (!caseSensitive) {
        searchStr = searchStr.toLowerCase();
        targetText = targetText.toLowerCase();
      }

      let pos = 0;
      while (pos < targetText.length) {
        const idx = targetText.indexOf(searchStr, pos);
        if (idx === -1) break;

        let isMatch = true;
        if (wholeWord) {
          const charBefore = idx > 0 ? docText[idx - 1] : ' ';
          const charAfter = idx + searchStr.length < docText.length ? docText[idx + searchStr.length] : ' ';
          const isWordChar = (c: string) => /\w/.test(c);
          if (isWordChar(charBefore) || isWordChar(charAfter)) {
            isMatch = false;
          }
        }

        if (isMatch) {
          newMatches.push({
            from: idx,
            to: idx + searchStr.length,
            text: docText.slice(idx, idx + searchStr.length),
          });
        }
        pos = idx + Math.max(1, searchStr.length);
      }
    }

    setRegexError(errorMsg);
    setMatches(newMatches);

    // Determine current index based on editor cursor
    const cursorPos = view.state.selection.main.from;
    let nextIdx = 0;
    if (newMatches.length > 0) {
      const foundIdx = newMatches.findIndex((m) => m.from >= cursorPos);
      nextIdx = foundIdx !== -1 ? foundIdx : 0;
    } else {
      nextIdx = -1;
    }

    setCurrentIdx(nextIdx);

    view.dispatch({
      effects: setMatchesEffect.of({
        matches: newMatches,
        currentIdx: nextIdx,
      }),
    });
  }, [view, query, isRegex, caseSensitive, wholeWord]);

  // Run updateMatches on search parameters change
  useEffect(() => {
    updateMatches();
  }, [updateMatches]);

  // Navigate to specific match
  const goToMatch = useCallback(
    (index: number) => {
      if (!view || matches.length === 0) return;
      const targetIdx = (index + matches.length) % matches.length;
      const match = matches[targetIdx];
      setCurrentIdx(targetIdx);

      view.dispatch({
        selection: EditorSelection.range(match.from, match.to),
        effects: [
          setMatchesEffect.of({ matches, currentIdx: targetIdx }),
          EditorView.scrollIntoView(match.from, { y: 'center' }),
        ],
      });
    },
    [view, matches]
  );

  const handleNext = () => goToMatch(currentIdx + 1);
  const handlePrev = () => goToMatch(currentIdx - 1);

  // Perform single replace
  const handleReplace = () => {
    if (!view || matches.length === 0 || !query) return;

    // Pick target match: current active match, or first match
    const targetIdx = currentIdx >= 0 && currentIdx < matches.length ? currentIdx : 0;
    const target = matches[targetIdx];
    if (!target) return;

    let computedReplacement = replaceText;
    if (isRegex) {
      try {
        let pattern = query;
        if (wholeWord) pattern = `\\b${pattern}\\b`;
        const flags = caseSensitive ? '' : 'i';
        const re = new RegExp(pattern, flags);
        computedReplacement = target.text.replace(re, replaceText);
      } catch (err: any) {
        setRegexError(err?.message || 'Replacement failed');
        return;
      }
    }

    // Dispatch change
    view.dispatch({
      changes: { from: target.from, to: target.to, insert: computedReplacement },
      selection: EditorSelection.cursor(target.from + computedReplacement.length),
      userEvent: 'input.replace',
    });

    setStatusMessage('Replaced 1 occurrence');
    setTimeout(() => setStatusMessage(null), 2000);

    // Focus replace input again for fast sequential replacing
    replaceInputRef.current?.focus();
  };

  // Perform replace all
  const handleReplaceAll = () => {
    if (!view || matches.length === 0 || !query) return;

    let re: RegExp | null = null;
    if (isRegex) {
      try {
        let pattern = query;
        if (wholeWord) pattern = `\\b${pattern}\\b`;
        const flags = `g${caseSensitive ? '' : 'i'}m`;
        re = new RegExp(pattern, flags);
      } catch (err: any) {
        setRegexError(err?.message || 'Invalid regex');
        return;
      }
    }

    const changes = matches.map((m) => {
      let rep = replaceText;
      if (isRegex && re) {
        rep = m.text.replace(new RegExp(query, caseSensitive ? '' : 'i'), replaceText);
      }
      return {
        from: m.from,
        to: m.to,
        insert: rep,
      };
    });

    const count = changes.length;
    view.dispatch({
      changes,
      userEvent: 'input.replace.all',
    });

    setStatusMessage(`Replaced all ${count} occurrences`);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  // Keyboard navigation within inputs
  const handleKeyDownFind = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) {
        handlePrev();
      } else {
        handleNext();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      view?.focus();
    }
  };

  const handleKeyDownReplace = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.metaKey || e.ctrlKey || e.altKey) {
        handleReplaceAll();
      } else {
        handleReplace();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      view?.focus();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="bg-slate-900 border-b border-slate-700/80 p-2 shadow-xl text-xs select-none space-y-1.5 animate-in slide-in-from-top-2 duration-150 z-30">
      {/* Row 1: Find */}
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => setShowReplace((prev) => !prev)}
          className={`p-1 rounded text-slate-400 hover:text-white transition-colors ${
            showReplace ? 'text-indigo-400 bg-slate-800' : 'hover:bg-slate-800'
          }`}
          title={showReplace ? 'Hide Replace' : 'Show Replace (Cmd+H)'}
        >
          {showReplace ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>

        <div
          className={`flex-1 flex items-center bg-slate-950 border rounded px-2 py-1 transition-colors ${
            regexError ? 'border-rose-600 ring-1 ring-rose-600' : 'border-slate-700 focus-within:border-indigo-500'
          }`}
        >
          <Search className="w-3.5 h-3.5 text-slate-400 mr-1.5 shrink-0" />
          <input
            ref={queryInputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDownFind}
            placeholder="Find (regex, text)..."
            className="w-full bg-transparent border-0 text-slate-100 placeholder-slate-500 text-xs focus:outline-none font-mono"
          />

          {/* Matches Counter */}
          <div className="text-[11px] font-mono text-slate-400 whitespace-nowrap ml-1.5">
            {regexError ? (
              <span className="text-rose-400 font-sans">Regex error</span>
            ) : query ? (
              matches.length > 0 ? (
                `${currentIdx + 1} of ${matches.length}`
              ) : (
                <span className="text-amber-400">0 matches</span>
              )
            ) : null}
          </div>
        </div>

        {/* Options Toggles */}
        <div className="flex items-center gap-0.5 bg-slate-950 border border-slate-700 rounded p-0.5">
          <button
            onClick={() => setCaseSensitive((prev) => !prev)}
            className={`p-1 rounded text-xs font-semibold font-mono transition-colors ${
              caseSensitive ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
            }`}
            title="Match Case (Aa)"
          >
            <CaseSensitive className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setWholeWord((prev) => !prev)}
            className={`p-1 rounded text-xs font-semibold font-mono transition-colors ${
              wholeWord ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
            }`}
            title="Match Whole Word (\b)"
          >
            <WholeWord className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setIsRegex((prev) => !prev)}
            className={`p-1 rounded text-xs font-semibold font-mono transition-colors ${
              isRegex ? 'bg-indigo-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
            }`}
            title="Use Regular Expression (.*)"
          >
            <RegexIcon className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Previous / Next buttons */}
        <div className="flex items-center gap-0.5">
          <button
            onClick={handlePrev}
            disabled={matches.length === 0}
            className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-40 disabled:hover:bg-slate-800 transition-colors"
            title="Previous Match (Shift+Enter)"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleNext}
            disabled={matches.length === 0}
            className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-40 disabled:hover:bg-slate-800 transition-colors"
            title="Next Match (Enter)"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Close Button */}
        <button
          onClick={() => {
            onClose();
            view?.focus();
          }}
          className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition-colors ml-0.5"
          title="Close (Escape)"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Row 2: Replace (when expanded) */}
      {showReplace && (
        <div className="flex items-center gap-1.5 pl-6">
          <div className="flex-1 flex items-center bg-slate-950 border border-slate-700 focus-within:border-indigo-500 rounded px-2 py-1 transition-colors">
            <ReplaceIcon className="w-3.5 h-3.5 text-slate-400 mr-1.5 shrink-0" />
            <input
              ref={replaceInputRef}
              type="text"
              value={replaceText}
              onChange={(e) => setReplaceText(e.target.value)}
              onKeyDown={handleKeyDownReplace}
              placeholder="Replace with... (supports $1, $2, $& for regex)"
              className="w-full bg-transparent border-0 text-slate-100 placeholder-slate-500 text-xs focus:outline-none font-mono"
            />
          </div>

          <button
            onClick={handleReplace}
            disabled={matches.length === 0}
            className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded font-medium disabled:opacity-40 disabled:hover:bg-indigo-600 transition-colors shadow-sm whitespace-nowrap active:scale-95"
            title="Replace current match (Enter)"
          >
            Replace
          </button>

          <button
            onClick={handleReplaceAll}
            disabled={matches.length === 0}
            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded font-medium disabled:opacity-40 disabled:hover:bg-slate-800 transition-colors shadow-sm whitespace-nowrap active:scale-95"
            title="Replace all occurrences (Cmd+Alt+Enter)"
          >
            Replace All
          </button>

          {statusMessage && (
            <span className="text-[11px] text-emerald-400 font-medium flex items-center gap-1 ml-1 whitespace-nowrap">
              <Check className="w-3 h-3" /> {statusMessage}
            </span>
          )}
        </div>
      )}

      {regexError && (
        <div className="text-[11px] text-rose-400 font-mono pl-6">
          <strong>Regex Error:</strong> {regexError}
        </div>
      )}
    </div>
  );
};

