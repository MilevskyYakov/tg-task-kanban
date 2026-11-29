// Tiny YAML-subset reader: `key: value`, `key: [a, b]` and dash lists. Enough for Vault frontmatter.
export type FrontmatterValue = string | string[];
export interface ParsedMarkdown { data: Record<string, FrontmatterValue>; body: string }

const unquote = (value: string): string => {
  const text = value.trim();
  return text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) ? text.slice(1, -1) : text;
};

function splitInline(inner: string): string[] {
  const items: string[] = [];
  let current = ''; let quote = '';
  for (const char of inner) {
    if (quote) { if (char === quote) quote = ''; current += char; continue; }
    if (char === '"' || char === "'") { quote = char; current += char; continue; }
    if (char === ',') { items.push(current); current = ''; continue; }
    current += char;
  }
  items.push(current);
  return items.map(unquote).filter(Boolean);
}

export function parseMarkdown(source: string): ParsedMarkdown {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!text.startsWith('---\n')) return { data: {}, body: text };
  const end = text.indexOf('\n---', 4);
  if (end < 0) return { data: {}, body: text };
  const lineEnd = text.indexOf('\n', end + 1);
  const body = lineEnd < 0 ? '' : text.slice(lineEnd + 1);
  const data: Record<string, FrontmatterValue> = {};
  let listKey: string | null = null;
  for (const raw of text.slice(4, end).split('\n')) {
    const item = /^\s+-\s*(.*)$/.exec(raw) ?? (listKey ? /^-\s*(.*)$/.exec(raw) : null);
    if (item && listKey) {
      const current = data[listKey];
      const value = unquote(item[1]);
      if (value) data[listKey] = [...(Array.isArray(current) ? current : []), value];
      continue;
    }
    const pair = /^([^\s#:][^:]*?)\s*:\s*(.*)$/.exec(raw);
    if (!pair) continue;
    const [, key, rest] = pair;
    const value = rest.trim();
    if (value === '') { listKey = key; data[key] = []; continue; }
    listKey = null;
    data[key] = value.startsWith('[') && value.endsWith(']') ? splitInline(value.slice(1, -1)) : unquote(value);
  }
  return { data, body };
}

export function asList(value: FrontmatterValue | undefined): string[] {
  if (value === undefined) return [];
  return (Array.isArray(value) ? value : [value]).map((item) => item.trim()).filter(Boolean);
}

export const asText = (value: FrontmatterValue | undefined): string | null => {
  const text = Array.isArray(value) ? value[0] : value;
  return text?.trim() ? text.trim() : null;
};
