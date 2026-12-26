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

export interface ContainerDirectiveRange {
  startLine: number;
  endLine: number;
  colons: number;
  name: string;
  rawAttributes: string;
}

export interface ContainerAnalysisResult {
  matchedContainers: ContainerDirectiveRange[];
  topLevelContainers: ContainerDirectiveRange[];
  unclosedOpenLines: Set<number>;
  orphanCloseLines: Set<number>;
}

const processor = unified()
  .use(remarkParse)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkGfm)
  .use(remarkDirective);

const plainMarkdownProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm);

/**
 * Extracts and parses the root YAML frontmatter object from a full Markdown string.
 */
export function parseFrontmatterFromMarkdown(source: string): Record<string, any> {
  const normalized = String(source || '').replace(/\r\n?|\u2028|\u2029/g, '\n');
  const match = normalized.match(
    /^(?:\uFEFF)?---\s*\n([\s\S]*?)\n(?:---|\.\.\.)\s*(?:\n|$)/
  );
  if (!match) return {};
  try {
    const parsed = yaml.parse(match[1]);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Renders a plain/Markdown string (such as a YAML frontmatter property value) into
 * inline-safe React elements without evaluating directives (preventing recursion).
 * Preserves single newlines inside paragraphs as `<br />`.
 */
export function renderMarkdownFragment(markdown: string): React.ReactNode {
  const normalized = String(markdown || '').replace(/\r\n?/g, '\n');
  if (!normalized) return '';

  // Fast path: plain single-line text without common markdown syntax
  if (!/[\n*_`~[\]\\<>]/.test(normalized)) {
    return normalized;
  }

  // Convert single newlines within paragraphs into Markdown hard line breaks (`  \n`)
  const withBreaks = normalized.replace(/([^\n])\n(?!\n)/g, '$1  \n');

  try {
    const mdast = plainMarkdownProcessor.runSync(plainMarkdownProcessor.parse(withBreaks)) as any;

    const renderInlineNode = (node: any, key: React.Key): React.ReactNode => {
      if (!node) return null;
      switch (node.type) {
        case 'text':
          return node.value;
        case 'break':
          return <br key={key} />;
        case 'strong':
          return (
            <strong key={key}>
              {node.children?.map((c: any, i: number) => renderInlineNode(c, i))}
            </strong>
          );
        case 'emphasis':
          return (
            <em key={key}>
              {node.children?.map((c: any, i: number) => renderInlineNode(c, i))}
            </em>
          );
        case 'delete':
          return (
            <del key={key}>
              {node.children?.map((c: any, i: number) => renderInlineNode(c, i))}
            </del>
          );
        case 'inlineCode':
          return <code key={key}>{node.value}</code>;
        case 'link':
          return (
            <a
              key={key}
              href={node.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-indigo-400 hover:text-indigo-300 underline underline-offset-2"
            >
              {node.children?.map((c: any, i: number) => renderInlineNode(c, i))}
            </a>
          );
        case 'paragraph':
          return (
            <React.Fragment key={key}>
              {node.children?.map((c: any, i: number) => renderInlineNode(c, i))}
            </React.Fragment>
          );
        case 'list': {
          const ListTag = node.ordered ? 'ol' : 'ul';
          return (
            <ListTag key={key} style={{ margin: '0.25em 0', paddingLeft: '1.4em' }}>
              {node.children?.map((c: any, i: number) => renderInlineNode(c, i))}
            </ListTag>
          );
        }
        case 'listItem':
          return (
            <li key={key}>
              {node.children?.map((c: any, i: number) => renderInlineNode(c, i))}
            </li>
          );
        case 'blockquote':
          return (
            <blockquote key={key} style={{ margin: '0.25em 0', paddingLeft: '0.75em', borderLeft: '3px solid var(--background-modifier-border, #334155)' }}>
              {node.children?.map((c: any, i: number) => renderInlineNode(c, i))}
            </blockquote>
          );
        case 'heading': {
          const depth = Math.min(6, Math.max(1, node.depth || 3)) as 1 | 2 | 3 | 4 | 5 | 6;
          const H = `h${depth}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
          return (
            <H key={key}>
              {node.children?.map((c: any, i: number) => renderInlineNode(c, i))}
            </H>
          );
        }
        default:
          if (node.children) {
            return (
              <React.Fragment key={key}>
                {node.children.map((c: any, i: number) => renderInlineNode(c, i))}
              </React.Fragment>
            );
          }
          return node.value ?? null;
      }
    };

    const blocks: any[] = mdast?.children || [];
    if (blocks.length === 0) return normalized;
    if (blocks.length === 1 && blocks[0]?.type === 'paragraph') {
      return (
        <>
          {blocks[0].children?.map((c: any, i: number) => renderInlineNode(c, i))}
        </>
      );
    }

    const out: React.ReactNode[] = [];
    blocks.forEach((blk, idx) => {
      if (idx > 0) {
        out.push(<br key={`sep-a-${idx}`} />, <br key={`sep-b-${idx}`} />);
      }
      out.push(renderInlineNode(blk, `blk-${idx}`));
    });
    return <>{out}</>;
  } catch {
    return normalized;
  }
}

/**
 * Normalizes directive attribute blocks `{...}` so that:
 * 1. Commas separating attributes (e.g. `{var="x", is="y"}`) are replaced with spaces,
 *    while preserving commas inside quoted string values.
 * 2. Unquoted attribute values (e.g. `{var="x" isLessThan=3}`) are wrapped in quotes
 *    so `remark-directive` parses them without failing.
 */
export function normalizeDirectiveAttributeBlock(attrContent: string): string {
  let out = '';
  let inQuote: '"' | "'" | null = null;
  let i = 0;

  while (i < attrContent.length) {
    const ch = attrContent[i];

    if (inQuote) {
      out += ch;
      if (ch === '\\' && i + 1 < attrContent.length) {
        i++;
        out += attrContent[i];
      } else if (ch === inQuote) {
        inQuote = null;
      }
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inQuote = ch;
      out += ch;
      i++;
      continue;
    }

    // Replace comma separators outside of quotes with a space
    if (ch === ',') {
      out += ' ';
      i++;
      continue;
    }

    // Check for unquoted attribute value after '='
    if (ch === '=') {
      out += '=';
      i++;
      while (i < attrContent.length && (attrContent[i] === ' ' || attrContent[i] === '\t')) {
        i++;
      }
      if (i < attrContent.length && attrContent[i] !== '"' && attrContent[i] !== "'") {
        let val = '';
        while (
          i < attrContent.length &&
          attrContent[i] !== ' ' &&
          attrContent[i] !== '\t' &&
          attrContent[i] !== ','
        ) {
          val += attrContent[i];
          i++;
        }
        out += `"${val}"`;
        continue;
      }
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

/**
 * Analyzes container directives (`:::` / `::::`) across a Markdown string using
 * explicit colon-count matching:
 * - An inner container must have strictly fewer colons than its enclosing container
 *   (e.g. `:::` inside `::::`).
 * - An opening fence followed by another opening fence with `>=` colons before a matching
 *   closing fence is unclosed and ignored.
 * - An opening fence that reaches a closing fence of `>` colons or EOF without a matching
 *   closing fence of the exact colon count is unclosed and ignored.
 */
export function analyzeContainerDirectives(fullText: string): ContainerAnalysisResult {
  const lines = fullText.split(/\r?\n/);
  const matchedContainers: ContainerDirectiveRange[] = [];
  const unclosedOpenLines = new Set<number>();
  const orphanCloseLines = new Set<number>();

  let inYamlFrontmatter = false;
  let inCodeFence = false;

  const openStack: Array<{
    lineIndex: number;
    colons: number;
    name: string;
    rawAttributes: string;
  }> = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (i === 0 && /^---\s*$/.test(line)) {
      inYamlFrontmatter = true;
      continue;
    }
    if (inYamlFrontmatter) {
      if (/^(?:---|\.\.\.)\s*$/.test(line)) {
        inYamlFrontmatter = false;
      }
      continue;
    }

    if (/^\s*(?:```|~~~)/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) {
      continue;
    }

    const openMatch = line.match(/^\s*(:{3,})([a-zA-Z0-9_-]+)(.*)$/);
    if (openMatch) {
      const colons = openMatch[1].length;
      const name = openMatch[2];
      const rawAttributes = openMatch[3] || '';

      // Any open container on the stack with `<= colons` cannot contain this new directive
      // and is therefore unclosed.
      while (openStack.length > 0 && openStack[openStack.length - 1].colons <= colons) {
        const unclosed = openStack.pop()!;
        unclosedOpenLines.add(unclosed.lineIndex);
      }

      openStack.push({
        lineIndex: i,
        colons,
        name,
        rawAttributes,
      });
      continue;
    }

    const closeMatch = line.match(/^\s*(:{3,})\s*$/);
    if (closeMatch) {
      const closeColons = closeMatch[1].length;

      // Check if there is a matching open fence with `colons === closeColons` on the stack
      let matchIdx = -1;
      for (let s = openStack.length - 1; s >= 0; s--) {
        if (openStack[s].colons === closeColons) {
          matchIdx = s;
          break;
        }
        if (openStack[s].colons > closeColons) {
          // Cannot cross an outer container with more colons
          break;
        }
      }

      if (matchIdx === -1) {
        orphanCloseLines.add(i);
        continue;
      }

      // Any inner open containers above `matchIdx` were never closed before this outer close
      while (openStack.length - 1 > matchIdx) {
        const unclosedInner = openStack.pop()!;
        unclosedOpenLines.add(unclosedInner.lineIndex);
      }

      const matchedOpen = openStack.pop()!;
      matchedContainers.push({
        startLine: matchedOpen.lineIndex,
        endLine: i,
        colons: matchedOpen.colons,
        name: matchedOpen.name,
        rawAttributes: matchedOpen.rawAttributes,
      });
    }
  }

  // Any remaining open containers at EOF are unclosed
  while (openStack.length > 0) {
    const unclosed = openStack.pop()!;
    unclosedOpenLines.add(unclosed.lineIndex);
  }

  matchedContainers.sort((a, b) => a.startLine - b.startLine);

  // Filter top-level matched containers (those not enclosed inside another matched container)
  const topLevelContainers: ContainerDirectiveRange[] = [];
  for (const container of matchedContainers) {
    const lastTop = topLevelContainers[topLevelContainers.length - 1];
    if (!lastTop || container.startLine > lastTop.endLine) {
      topLevelContainers.push(container);
    }
  }

  return {
    matchedContainers,
    topLevelContainers,
    unclosedOpenLines,
    orphanCloseLines,
  };
}

/**
 * Normalizes directive syntax across a markdown string (outside fenced code blocks):
 * 1. Normalizes comma-separated attributes and unquoted values inside `{...}`.
 * 2. Escapes unclosed opening `:::` fences and orphan closing `:::` fences so
 *    `remark-directive` leaves them as literal text rather than consuming subsequent blocks.
 */
export function normalizeDirectiveSyntax(source: string): string {
  const analysis = analyzeContainerDirectives(source);
  const lines = source.split(/\r?\n/);
  let inYamlFrontmatter = false;
  let inCodeFence = false;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];

    if (i === 0 && /^---\s*$/.test(line)) {
      inYamlFrontmatter = true;
      continue;
    }
    if (inYamlFrontmatter) {
      if (/^(?:---|\.\.\.)\s*$/.test(line)) {
        inYamlFrontmatter = false;
      }
      continue;
    }

    if (/^\s*(?:```|~~~)/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) {
      continue;
    }

    if (analysis.unclosedOpenLines.has(i) || analysis.orphanCloseLines.has(i)) {
      lines[i] = line.replace(/^(\s*):/, '$1\\:');
      continue;
    }

    // Normalize `{...}` attribute blocks on this line
    line = line.replace(
      /(:+[a-zA-Z0-9_-]+(?:\[[^\]]*\])?)\{([^}]*)\}/g,
      (_full, prefix: string, attrsInner: string) => {
        return `${prefix}{${normalizeDirectiveAttributeBlock(attrsInner)}}`;
      }
    );
    lines[i] = line;
  }

  return lines.join('\n');
}

/**
 * Scans a full Markdown document and returns 0-based [startLine, endLine] ranges
 * for all top-level matched multi-line `:::` container directives.
 * Used by the Obsidian Reading View post-processor so container directives
 * that span across blank lines, headings, or multiple paragraphs are compiled as a single unit.
 */
export function findTopLevelContainerRanges(fullText: string): ContainerDirectiveRange[] {
  return analyzeContainerDirectives(fullText).topLevelContainers;
}

/**
 * Compiles Markdown/MDX source with YAML frontmatter and directives into React elements.
 */
export function compileMarkdownWithDirectives(
  source: string,
  liveState: DocumentState | null,
  registry: DirectiveRegistry,
  updateState: (updater: StateUpdaterFn) => void,
  rootKey = 'state',
  frontmatterOverride?: Record<string, any>
): CompiledMarkdownResult {
  let frontmatter: Record<string, any> =
    frontmatterOverride && typeof frontmatterOverride === 'object'
      ? { ...frontmatterOverride }
      : {};

  try {
    const normalizedSource = normalizeDirectiveSyntax(source);
    const mdast = processor.runSync(processor.parse(normalizedSource));

    const yamlNode = (mdast as any).children?.find((node: any) => node.type === 'yaml');
    if (yamlNode && yamlNode.value) {
      try {
        const parsedFm = yaml.parse(yamlNode.value) || {};
        if (parsedFm && typeof parsedFm === 'object') {
          frontmatter = { ...frontmatter, ...parsedFm };
        }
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
            <React.Fragment key={key}>
              {node.children?.map((child: any, idx: number) => renderNode(child, idx))}
            </React.Fragment>
          );

        case 'yaml':
          return null;

        case 'heading': {
          const depth = Math.min(6, Math.max(1, node.depth || 1)) as 1 | 2 | 3 | 4 | 5 | 6;
          const Tag = (`h${depth}`) as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
          return (
            <Tag key={key} dir="auto">
              {node.children?.map((child: any, idx: number) => renderNode(child, idx))}
            </Tag>
          );
        }

        case 'paragraph':
          return (
            <p key={key} dir="auto">
              {node.children?.map((child: any, idx: number) => renderNode(child, idx))}
            </p>
          );

        case 'text':
          return node.value;

        case 'break':
          return <br key={key} />;

        case 'emphasis':
          return (
            <em key={key}>
              {node.children?.map((c: any, i: number) => renderNode(c, i))}
            </em>
          );

        case 'strong':
          return (
            <strong key={key}>
              {node.children?.map((c: any, i: number) => renderNode(c, i))}
            </strong>
          );

        case 'delete':
          return (
            <del key={key}>
              {node.children?.map((c: any, i: number) => renderNode(c, i))}
            </del>
          );

        case 'inlineCode':
          return <code key={key}>{node.value}</code>;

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
          let bodyNodes: any[] = node.children || [];

          if (kind === 'container' && bodyNodes.length > 0 && bodyNodes[0]?.data?.directiveLabel) {
            const labelNode = bodyNodes[0];
            label = (labelNode.children || [])
              .filter((c: any) => c.type === 'text')
              .map((c: any) => c.value)
              .join('');
            bodyNodes = bodyNodes.slice(1);
          } else if (kind !== 'container' && bodyNodes.length > 0) {
            label = bodyNodes
              .filter((c: any) => c.type === 'text')
              .map((c: any) => c.value)
              .join('');
          }

          const renderedChildren = bodyNodes.map((child: any, idx: number) =>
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
            rawChildren: bodyNodes,
            evaluateCondition: evalCond,
            evaluateExpression: evalExpr,
            renderMarkdown: renderMarkdownFragment,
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
                <span key={key} className="cd-directive-error">
                  [Error in :{name}: {err?.message || 'Execution error'}]
                </span>
              );
            }
          }

          return (
            <span
              key={key}
              className="cd-directive-unknown"
              title={`Unregistered directive: ${name}`}
            >
              <strong>
                {kind === 'container' ? ':::' : kind === 'leaf' ? '::' : ':'}
              </strong>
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

/**
 * Parses a container directive opening fence's attributes (`{...}`) and reports
 * whether the syntax was accepted by `remark-directive`.
 */
export function parseContainerFenceLine(
  name: string,
  rawAttributes: string
): { validSyntax: boolean; attributes: Record<string, string> } {
  let trimmed = rawAttributes.trim();
  if (!trimmed) {
    return { validSyntax: true, attributes: {} };
  }

  let bracketLabel: string | undefined;
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx === -1) {
      return { validSyntax: false, attributes: {} };
    }
    bracketLabel = trimmed.slice(1, closeIdx);
    trimmed = trimmed.slice(closeIdx + 1).trim();
    if (!trimmed) {
      return {
        validSyntax: true,
        attributes: bracketLabel ? { label: bracketLabel } : {},
      };
    }
  }

  // Must be `{...}` with balanced braces
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    return { validSyntax: false, attributes: {} };
  }

  const inner = trimmed.slice(1, -1);
  const normalizedAttrs = `{${normalizeDirectiveAttributeBlock(inner)}}`;
  const testDoc = `:::${name}${normalizedAttrs}\n:::`;

  try {
    const mdast = processor.runSync(processor.parse(testDoc)) as any;
    const first = mdast?.children?.[0];
    if (first && first.type === 'containerDirective' && first.name === name) {
      const parsedAttrs: Record<string, string> = { ...(first.attributes || {}) };
      if (bracketLabel && parsedAttrs.label === undefined) {
        parsedAttrs.label = bracketLabel;
      }
      return {
        validSyntax: true,
        attributes: parsedAttrs,
      };
    }
    return { validSyntax: false, attributes: {} };
  } catch {
    return { validSyntax: false, attributes: {} };
  }
}

/**
 * Compiles a single inline (`:name[...]`) or leaf (`::name[...]`) directive slice
 * for CodeMirror 6 Live Preview widgets without wrapping inline directives in a `<p>` tag.
 */
export function compileInlineDirectiveSlice(
  rawSlice: string,
  liveState: DocumentState,
  registry: DirectiveRegistry,
  updateState: (updater: StateUpdaterFn) => void,
  frontmatterOverride?: Record<string, any>
): { validSyntax: boolean; element: React.ReactNode } {
  try {
    const normalized = rawSlice.replace(
      /(:+[a-zA-Z0-9_-]+(?:\[[^\]]*\])?)\{([^}]*)\}/g,
      (_full, prefix: string, attrsInner: string) => {
        return `${prefix}{${normalizeDirectiveAttributeBlock(attrsInner)}}`;
      }
    );

    const mdast = processor.runSync(processor.parse(normalized)) as any;
    const first = mdast?.children?.[0];
    if (!first) {
      return { validSyntax: false, element: null };
    }

    const isDirectLeaf = first.type === 'leafDirective';
    const isSingleTextDirectiveParagraph =
      first.type === 'paragraph' &&
      Array.isArray(first.children) &&
      first.children.length === 1 &&
      first.children[0]?.type === 'textDirective';

    if (!isDirectLeaf && !isSingleTextDirectiveParagraph) {
      return { validSyntax: false, element: null };
    }

    const compiled = compileMarkdownWithDirectives(
      normalized,
      liveState,
      registry,
      updateState,
      'state',
      frontmatterOverride
    );

    // Unwrap `<p dir="auto">...</p>` if the top-level fragment holds a single paragraph
    let element = compiled.element;
    if (React.isValidElement(element)) {
      const fragChildren = (element as React.ReactElement<any>).props?.children;
      if (Array.isArray(fragChildren) && fragChildren.length === 1) {
        const onlyChild = fragChildren[0];
        if (React.isValidElement(onlyChild) && onlyChild.type === 'p') {
          element = (onlyChild as React.ReactElement<any>).props?.children;
        }
      }
    }

    return { validSyntax: true, element };
  } catch {
    return { validSyntax: false, element: null };
  }
}
