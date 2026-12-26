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
  updateState: (updater: StateUpdaterFn) => void;
}

export type DirectiveHandler = (context: DirectiveContext) => React.ReactNode;

export type DirectiveRegistry = Record<string, DirectiveHandler>;

export interface CompilerLogEntry {
  timestamp: number;
  category: string;
  message: string;
  details?: any;
}

