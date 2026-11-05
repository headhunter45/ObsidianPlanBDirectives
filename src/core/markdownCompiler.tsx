import React from 'react';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkDirective from 'remark-directive';
import yaml from 'yaml';
import {
  ConditionSpec,
  DirectiveContext,
  DirectiveKind,
  DirectiveRegistry,
  DocumentState,
  StateUpdaterFn,
} from './types';
import { evaluateCondition, evaluateDynamicExpression } from './conditionEngine';
import { extractStateFromFrontmatter } from './stateParser';
import { logCompilerNotice } from './logger';

export interface CompiledMarkdownResult {
  element: React.ReactNode;
  frontmatter: Record<string, any>;
  extractedState: DocumentState;
  error?: string | null;
}

const processor = unified()
  .use(remarkParse)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkGfm)
  .use(remarkDirective);

/**
 * Compiles Markdown/MDX source with YAML frontmatter and directives into React elements.
 */
export function compileMarkdownWithDirectives(
  source: string,
  liveState: DocumentState | null,
  registry: DirectiveRegistry,
  updateState: (updater: StateUpdaterFn) => void,
  rootKey = 'state'
): CompiledMarkdownResult {
  let frontmatter: Record<string, any> = {};

  try {
    const mdast = processor.runSync(processor.parse(source));

    const yamlNode = (mdast as any).children?.find((node: any) => node.type === 'yaml');
    if (yamlNode && yamlNode.value) {
      try {
        frontmatter = yaml.parse(yamlNode.value) || {};
      } catch (err: any) {
        logCompilerNotice('YAML Frontmatter Parse Warning', err?.message || String(err));
      }
    }

    const extractedState = extractStateFromFrontmatter(frontmatter, rootKey);
    const activeState = liveState || extractedState;

    const evalCond = (expr: ConditionSpec) => evaluateCondition(expr, activeState);
    const evalExpr = (expr: string) => evaluateDynamicExpression(expr, activeState);

    function renderNode(node: any, key: React.Key): React.ReactNode {
      if (!node) return null;

      switch (node.type) {
        case 'root':
          return (
            <div key={key} className="space-y-3 leading-relaxed text-slate-200">
              {node.children?.map((child: any, idx: number) => renderNode(child, idx))}
            </div>
          );

        case 'yaml':
          return null;

        case 'heading': {
          const depth = Math.min(6, Math.max(1, node.depth || 1)) as 1 | 2 | 3 | 4 | 5 | 6;
          const Tag = (`h${depth}`) as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
          const classNames: Record<number, string> = {
            1: 'text-2xl font-bold text-slate-100 border-b border-slate-800 pb-2 mt-4 mb-2 tracking-tight flex items-center gap-2',
            2: 'text-xl font-semibold text-slate-100 mt-4 mb-2 tracking-tight',
            3: 'text-lg font-semibold text-indigo-300 mt-3 mb-1',
            4: 'text-base font-medium text-slate-200 mt-2 mb-1',
            5: 'text-sm font-medium text-slate-300 mt-2 mb-1',
            6: 'text-xs font-medium uppercase tracking-wider text-slate-400 mt-2 mb-1',
          };
          return (
            <Tag key={key} className={classNames[depth] || classNames[1]}>
              {node.children?.map((child: any, idx: number) => renderNode(child, idx))}
            </Tag>
          );
        }

        case 'paragraph':
          return (
            <p key={key} className="my-2 leading-relaxed text-slate-300 text-sm">
              {node.children?.map((child: any, idx: number) => renderNode(child, idx))}
            </p>
          );

        case 'text':
          return node.value;

        case 'emphasis':
          return (
            <em key={key} className="italic text-slate-200">
              {node.children?.map((c: any, i: number) => renderNode(c, i))}
            </em>
          );

        case 'strong':
          return (
            <strong key={key} className="font-semibold text-slate-100">
              {node.children?.map((c: any, i: number) => renderNode(c, i))}
            </strong>
          );

        case 'delete':
          return (
            <del key={key} className="line-through text-slate-500">
              {node.children?.map((c: any, i: number) => renderNode(c, i))}
            </del>
          );

        case 'inlineCode':
          return (
            <code
              key={key}
              className="bg-slate-800/80 text-amber-300 px-1.5 py-0.5 rounded text-xs font-mono border border-slate-700/60"
            >
              {node.value}
            </code>
          );

        case 'code':
          return (
            <div
              key={key}
              className="my-3 rounded-lg overflow-hidden border border-slate-800 bg-slate-950 shadow-inner"
            >
              {node.lang && (
                <div className="px-3 py-1 bg-slate-900/80 border-b border-slate-800 text-[11px] font-mono text-slate-400">
                  {node.lang}
                </div>
              )}
              <pre className="p-3 text-xs font-mono text-emerald-300 overflow-x-auto">
                <code>{node.value}</code>
              </pre>
            </div>
          );

        case 'blockquote':
          return (
            <blockquote
              key={key}
              className="border-l-4 border-indigo-500/70 bg-indigo-950/20 px-4 py-2 italic text-slate-300 my-3 rounded-r-md text-sm"
            >
              {node.children?.map((child: any, idx: number) => renderNode(child, idx))}
            </blockquote>
          );

        case 'list': {
          const Tag = node.ordered ? 'ol' : 'ul';
          const listClass = node.ordered
            ? 'list-decimal list-inside space-y-1 my-2 text-sm text-slate-300'
            : 'list-disc list-inside space-y-1 my-2 text-sm text-slate-300';
          return (
            <Tag key={key} className={listClass}>
              {node.children?.map((child: any, idx: number) => renderNode(child, idx))}
            </Tag>
          );
        }

        case 'listItem': {
          if (typeof node.checked === 'boolean') {
            return (
              <li key={key} className="flex items-start gap-2 list-none text-sm text-slate-300">
                <input
                  type="checkbox"
                  checked={node.checked}
                  readOnly
                  className="mt-1 rounded bg-slate-800 border-slate-700 text-indigo-600 focus:ring-0"
                />
                <div>{node.children?.map((c: any, i: number) => renderNode(c, i))}</div>
              </li>
            );
          }
          return (
            <li key={key} className="text-sm text-slate-300">
              {node.children?.map((child: any, idx: number) => renderNode(child, idx))}
            </li>
          );
        }

        case 'table':
          return (
            <div key={key} className="my-3 overflow-x-auto rounded-lg border border-slate-800">
              <table className="w-full text-left text-xs border-collapse">
                {node.children?.map((child: any, idx: number) => renderNode(child, idx))}
              </table>
            </div>
          );

        case 'tableRow':
          return (
            <tr key={key} className="border-b border-slate-800 last:border-0 hover:bg-slate-900/40">
              {node.children?.map((child: any, idx: number) => renderNode(child, idx))}
            </tr>
          );

        case 'tableCell': {
          const isHeader = (node as any).isHeader;
          return isHeader ? (
            <th
              key={key}
              className="p-2 font-semibold bg-slate-900 text-slate-200 border-r border-slate-800 last:border-0"
            >
              {node.children?.map((child: any, idx: number) => renderNode(child, idx))}
            </th>
          ) : (
            <td key={key} className="p-2 text-slate-300 border-r border-slate-800 last:border-0">
              {node.children?.map((child: any, idx: number) => renderNode(child, idx))}
            </td>
          );
        }

        case 'thematicBreak':
          return <hr key={key} className="border-slate-800 my-4" />;

        case 'link':
          return (
            <a
              key={key}
              href={node.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-indigo-400 hover:text-indigo-300 underline underline-offset-2"
            >
              {node.children?.map((child: any, idx: number) => renderNode(child, idx))}
            </a>
          );

        case 'image':
          return (
            <img
              key={key}
              src={node.url}
              alt={node.alt || ''}
              className="rounded-lg max-w-full my-2 border border-slate-800 shadow"
            />
          );

        case 'textDirective':
        case 'leafDirective':
        case 'containerDirective': {
          const kind: DirectiveKind =
            node.type === 'textDirective'
              ? 'text'
              : node.type === 'leafDirective'
              ? 'leaf'
              : 'container';

          const name = node.name || '';
          const attrs = node.attributes || {};

          let label: string | undefined;
          if (kind !== 'container' && node.children && node.children.length > 0) {
            label = node.children
              .filter((c: any) => c.type === 'text')
              .map((c: any) => c.value)
              .join('');
          }

          const renderedChildren = node.children?.map((child: any, idx: number) =>
            renderNode(child, idx)
          );

          const context: DirectiveContext = {
            node,
            kind,
            name,
            label,
            attrs,
            state: activeState,
            frontmatter,
            children: renderedChildren,
            rawChildren: node.children,
            evaluateCondition: evalCond,
            evaluateExpression: evalExpr,
            updateState,
          };

          const handler = registry[name];
          if (typeof handler === 'function') {
            try {
              const result = handler(context);
              return <React.Fragment key={key}>{result}</React.Fragment>;
            } catch (err: any) {
              logCompilerNotice(`Directive Error :${name}`, err?.message || 'Execution error');
              return (
                <span
                  key={key}
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-rose-300 bg-rose-950/80 border border-rose-700/60 px-2 py-0.5 rounded"
                >
                  [Error in :{name}: {err?.message || 'Execution error'}]
                </span>
              );
            }
          }

          return (
            <span
              key={key}
              className="inline-flex items-center gap-1 text-xs font-mono text-slate-400 bg-slate-900 border border-slate-700/60 px-2 py-0.5 rounded"
              title={`Unregistered directive: ${name}`}
            >
              <span className="text-amber-400 font-bold">
                {kind === 'container' ? ':::' : kind === 'leaf' ? '::' : ':'}
              </span>
              {name}
              {label ? `[${label}]` : ''}
              {Object.keys(attrs).length > 0 ? `{${JSON.stringify(attrs)}}` : ''}
            </span>
          );
        }

        default:
          if (node.children) {
            return (
              <React.Fragment key={key}>
                {node.children.map((child: any, idx: number) => renderNode(child, idx))}
              </React.Fragment>
            );
          }
          return null;
      }
    }

    const rendered = renderNode(mdast, 'root');

    return {
      element: rendered,
      frontmatter,
      extractedState,
      error: null,
    };
  } catch (err: any) {
    const errorMsg = err?.message || String(err);
    logCompilerNotice('Markdown Compilation Error', errorMsg);
    return {
      element: null,
      frontmatter: {},
      extractedState: extractStateFromFrontmatter({}, rootKey),
      error: errorMsg,
    };
  }
}

