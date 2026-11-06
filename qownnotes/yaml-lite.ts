/**
 * Lightweight, zero-dependency YAML 1.2 subset parser and serializer for QOwnNotes frontmatter.
 * Supports nested objects, block sequences (`- item`), flow sequences (`[a, b, c]`),
 * flow mappings (`{ a: 1, b: 2 }`), quoted strings, booleans, numbers, and null.
 */

function stripInlineComment(raw: string): string {
  let inQuote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuote) {
      if (ch === '\\' && inQuote === '"' && i + 1 < raw.length) {
        i++;
        continue;
      }
      if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      continue;
    }
    if (ch === '#' && (i === 0 || raw[i - 1] === ' ' || raw[i - 1] === '\t')) {
      return raw.slice(0, i).trimEnd();
    }
  }
  return raw.trimEnd();
}

function splitFlowItems(inner: string): string[] {
  const items: string[] = [];
  let current = '';
  let inQuote: '"' | "'" | null = null;
  let depth = 0;

  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (inQuote) {
      current += ch;
      if (ch === '\\' && inQuote === '"' && i + 1 < inner.length) {
        i++;
        current += inner[i];
        continue;
      }
      if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      current += ch;
      continue;
    }
    if (ch === '[' || ch === '{') {
      depth++;
      current += ch;
      continue;
    }
    if (ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1);
      current += ch;
      continue;
    }
    if (ch === ',' && depth === 0) {
      items.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }

  if (current.trim().length > 0) {
    items.push(current.trim());
  }
  return items;
}

function parseScalarOrFlow(rawVal: string): any {
  const trimmed = stripInlineComment(rawVal).trim();
  if (trimmed === '' || trimmed === 'null' || trimmed === '~') {
    return null;
  }
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;

  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    const quote = trimmed[0];
    const inner = trimmed.slice(1, -1);
    if (quote === "'") {
      return inner.replace(/''/g, "'");
    }
    return inner
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');
  }

  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const inner = trimmed.slice(1, -1).trim();
    if (!inner) return [];
    return splitFlowItems(inner).map((item) => parseScalarOrFlow(item));
  }

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    const inner = trimmed.slice(1, -1).trim();
    if (!inner) return {};
    const obj: Record<string, any> = {};
    for (const pair of splitFlowItems(inner)) {
      const colonIdx = findKeyColonIndex(pair);
      if (colonIdx !== -1) {
        const k = String(parseScalarOrFlow(pair.slice(0, colonIdx).trim()));
        const v = parseScalarOrFlow(pair.slice(colonIdx + 1).trim());
        obj[k] = v;
      }
    }
    return obj;
  }

  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isNaN(num)) {
      return num;
    }
  }

  return trimmed;
}

function findKeyColonIndex(lineContent: string): number {
  let inQuote: '"' | "'" | null = null;
  for (let i = 0; i < lineContent.length; i++) {
    const ch = lineContent[i];
    if (inQuote) {
      if (ch === '\\' && inQuote === '"' && i + 1 < lineContent.length) {
        i++;
        continue;
      }
      if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      continue;
    }
    if (
      ch === ':' &&
      (i + 1 === lineContent.length || lineContent[i + 1] === ' ' || lineContent[i + 1] === '\t')
    ) {
      return i;
    }
  }
  return -1;
}

interface ParsedLine {
  indent: number;
  content: string;
}

export function parse(yamlText: string): any {
  const rawLines = String(yamlText || '')
    .replace(/\r\n?|\u2028|\u2029/g, '\n')
    .split('\n');
  const lines: ParsedLine[] = [];

  for (const raw of rawLines) {
    const withoutComment = stripInlineComment(raw);
    if (!withoutComment.trim()) continue;
    const match = withoutComment.match(/^([\s\u00A0]*)(.*)$/);
    if (!match) continue;
    lines.push({
      indent: match[1].replace(/\t/g, '  ').replace(/\u00A0/g, ' ').length,
      content: match[2].trim(),
    });
  }

  if (lines.length === 0) {
    return {};
  }

  let index = 0;

  function parseBlock(minIndent: number): any {
    if (index >= lines.length || lines[index].indent < minIndent) {
      return null;
    }

    const blockIndent = lines[index].indent;
    const isSequence =
      lines[index].content === '-' || lines[index].content.startsWith('- ');

    if (isSequence) {
      const arr: any[] = [];
      while (index < lines.length && lines[index].indent >= blockIndent) {
        if (lines[index].indent > blockIndent) {
          index++;
          continue;
        }
        const line = lines[index];
        if (line.content !== '-' && !line.content.startsWith('- ')) {
          break;
        }
        const afterDash = line.content.slice(1).trim();
        index++;

        if (!afterDash) {
          if (index < lines.length && lines[index].indent > blockIndent) {
            arr.push(parseBlock(lines[index].indent));
          } else {
            arr.push(null);
          }
        } else {
          const colonIdx = findKeyColonIndex(afterDash);
          if (colonIdx !== -1) {
            const key = String(parseScalarOrFlow(afterDash.slice(0, colonIdx).trim()));
            const valPart = afterDash.slice(colonIdx + 1).trim();
            const itemObj: Record<string, any> = {};
            if (valPart) {
              itemObj[key] = parseScalarOrFlow(valPart);
            } else if (index < lines.length && lines[index].indent > blockIndent) {
              itemObj[key] = parseBlock(lines[index].indent);
            } else {
              itemObj[key] = null;
            }
            while (index < lines.length && lines[index].indent > blockIndent) {
              const prevIdx = index;
              const extra = parseBlock(lines[index].indent);
              if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
                Object.assign(itemObj, extra);
              } else {
                if (index === prevIdx) index++;
                break;
              }
            }
            arr.push(itemObj);
          } else {
            arr.push(parseScalarOrFlow(afterDash));
          }
        }
      }
      return arr;
    }

    const obj: Record<string, any> = {};
    while (index < lines.length && lines[index].indent >= blockIndent) {
      if (lines[index].indent > blockIndent) {
        index++;
        continue;
      }
      const line = lines[index];
      if (line.content === '-' || line.content.startsWith('- ')) {
        break;
      }
      const colonIdx = findKeyColonIndex(line.content);
      if (colonIdx === -1) {
        index++;
        continue;
      }

      const rawKey = line.content.slice(0, colonIdx).trim();
      const key = String(parseScalarOrFlow(rawKey));
      const valPart = line.content.slice(colonIdx + 1).trim();
      index++;

      if (valPart) {
        obj[key] = parseScalarOrFlow(valPart);
      } else if (
        index < lines.length &&
        (lines[index].indent > blockIndent ||
          (lines[index].indent === blockIndent &&
            (lines[index].content === '-' || lines[index].content.startsWith('- '))))
      ) {
        obj[key] = parseBlock(lines[index].indent);
      } else {
        obj[key] = null;
      }
    }

    return obj;
  }

  return parseBlock(0);
}

function formatYamlKey(key: string): string {
  if (/^[a-zA-Z0-9_-]+$/.test(key)) {
    return key;
  }
  return JSON.stringify(key);
}

function formatYamlScalar(val: any): string {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  const str = String(val);
  if (
    str === '' ||
    str === 'true' ||
    str === 'false' ||
    str === 'null' ||
    /^-?\d+(\.\d+)?$/.test(str) ||
    /[:#[\]{},&*?|<>=!%@`'"]/.test(str) ||
    /^\s|\s$/.test(str)
  ) {
    return JSON.stringify(str);
  }
  return str;
}

export function stringify(value: any, options?: { indent?: number }): string {
  const indentStep = options?.indent ?? 2;

  function serializeNode(node: any, level: number): string {
    const pad = ' '.repeat(level * indentStep);

    if (node === null || node === undefined || typeof node !== 'object') {
      return `${pad}${formatYamlScalar(node)}`;
    }

    if (Array.isArray(node)) {
      if (node.length === 0) {
        return `${pad}[]`;
      }
      return node
        .map((item) => {
          if (item === null || item === undefined || typeof item !== 'object') {
            return `${pad}- ${formatYamlScalar(item)}`;
          }
          const nested = serializeNode(item, level + 1).trimStart();
          return `${pad}- ${nested}`;
        })
        .join('\n');
    }

    const entries = Object.entries(node);
    if (entries.length === 0) {
      return `${pad}{}`;
    }

    return entries
      .map(([k, v]) => {
        const formattedKey = formatYamlKey(k);
        if (v === null || v === undefined || typeof v !== 'object') {
          return `${pad}${formattedKey}: ${formatYamlScalar(v)}`;
        }
        if (Array.isArray(v) && v.length === 0) {
          return `${pad}${formattedKey}: []`;
        }
        if (!Array.isArray(v) && Object.keys(v).length === 0) {
          return `${pad}${formattedKey}: {}`;
        }
        return `${pad}${formattedKey}:\n${serializeNode(v, level + 1)}`;
      })
      .join('\n');
  }

  return serializeNode(value, 0) + '\n';
}

export default {
  parse,
  stringify,
};

