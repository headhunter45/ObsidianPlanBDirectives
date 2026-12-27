import React from 'react';

export type ScalarValue = boolean | number | string;

export interface EnumVariable {
  value: ScalarValue;
  options: ScalarValue[];
}

export type VariableValue = ScalarValue | EnumVariable;

export interface DocumentState {
  data: Record<string, any>;
  variables: Record<string, VariableValue>;
  arrays: Record<string, ScalarValue[]>;
}

export type StateType = DocumentState;

export type DirectiveKind = 'text' | 'leaf' | 'container';

export type ConditionSpec = Record<string, any> | string;

export type StateUpdaterFn = (
  defaultState: DocumentState,
  liveState: DocumentState
) => DocumentState;

/**
 * Saves the state returned by `updater`, and applies whatever it changed to the live state.
 * List a variable in `changedVariables` to apply it to the live state even when its saved
 * value ends up the same as before.
 */
export type UpdateStateFn = (updater: StateUpdaterFn, changedVariables?: string[]) => void;

export interface DirectiveContext {
  kind: DirectiveKind;
  node?: any;
  name: string;
  label?: string;
  attrs: Record<string, string>;
  state: DocumentState;
  frontmatter: Record<string, any>;
  children?: React.ReactNode;
  rawChildren?: any[];
  evaluateCondition: (expr: ConditionSpec) => boolean;
  evaluateExpression: (expr: string) => any;
  renderMarkdown?: (markdown: string) => React.ReactNode;
  updateState: UpdateStateFn;
}

export type DirectiveHandler = (context: DirectiveContext) => React.ReactNode;

export type DirectiveRegistry = Record<string, DirectiveHandler>;

export interface CompilerLogEntry {
  timestamp: number;
  category: string;
  message: string;
  details?: any;
}

