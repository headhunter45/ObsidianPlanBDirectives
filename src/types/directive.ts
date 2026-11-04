import React from 'react';
import { GameStateData } from './gameState';

export type DirectiveKind = 'text' | 'leaf' | 'container';

export interface DirectiveContext {
  node?: any;
  kind: DirectiveKind;
  name: string;
  label?: string; // e.g. :badge[Label]{...}
  attrs: Record<string, string>;
  state: GameStateData;
  frontmatter: Record<string, any>;
  children?: React.ReactNode;
  rawChildren?: any[];
  evaluateCondition: (expr: string) => boolean;
  evaluateExpression: (expr: string) => any;
  updateState: (updater: (prevState: GameStateData) => GameStateData) => void;
}

export type DirectiveHandler = (context: DirectiveContext) => React.ReactNode;

export type DirectiveRegistry = Record<string, DirectiveHandler>;

