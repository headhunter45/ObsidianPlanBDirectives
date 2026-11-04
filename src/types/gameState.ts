export interface GameStateData {
  flags: Record<string, boolean>;
  numbers: Record<string, number>;
  strings: Record<string, string>;
  inventory: string[];
  metCharacters: string[];
  currentScene: string;
}

export type LogicalExpression =
  | { type: 'flag'; id: string }
  | { type: 'hasItem'; itemId: string }
  | { type: 'hasMet'; characterId: string }
  | { type: 'isCurrentScene'; sceneId: string }
  | { type: 'and'; expressions: LogicalExpression[] }
  | { type: 'or'; expressions: LogicalExpression[] }
  | { type: 'not'; expression: LogicalExpression }
  | { type: 'compareNumbers'; left: NumericExpression; op: '==' | '!=' | '>' | '<' | '>=' | '<='; right: NumericExpression }
  | { type: 'compareStrings'; left: StringExpression; op: '==' | '!='; right: StringExpression }
  | { type: 'literal'; value: boolean };

export type NumericExpression =
  | { type: 'literal'; value: number }
  | { type: 'variable'; id: string }
  | { type: 'binary'; left: NumericExpression; op: '+' | '-' | '*' | '/' | '%'; right: NumericExpression };

export type StringExpression =
  | { type: 'literal'; value: string }
  | { type: 'variable'; id: string }
  | { type: 'concat'; expressions: StringExpression[] };

