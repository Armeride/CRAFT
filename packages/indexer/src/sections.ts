// A derived, execution-local index. Locations always refer to the original UTF-8 text,
// including line endings. Normalization is only used to find matches.
interface Structure {
  headings: string[];
  anchor?: string;
  tableHeader?: string;
  yamlPath?: string[];
}

interface Row {
  line: number;
  start: number;
  end: number;
  text: string;
  structure: Structure;
}

interface Filter {
  terms?: string[];
  anchor?: string;
  range?: { start: number; end: number };
}

function separator(text: string) {
  const cells = text.trim().replace(/^\||\|$/g, "").split("|");
  return text.includes("|") && cells.every(cell => /^:?-+:?$/.test(cell.trim()));
}

class Outline {
  private headings: { level: number; title: string }[] = [];
  private anchor: string | undefined;
  private header: string | undefined;
  private fence: string | undefined;
  private yaml = false;
  private keys: { indent: number; name: string }[] = [];

  private yamlKeys(line: string) {
    if (!line.trim() || line.trimStart().startsWith("#")) return;
    const indent = line.length - line.trimStart().length;
    const content = line.trimStart();
    const list = content.startsWith("- ");
    const depth = list ? indent + 2 : indent;
    this.keys = this.keys.filter(key => key.indent < depth);
    const key = /^(?:"([^"]+)"|'([^']+)'|([^:#]+)):(?:\s|$)/.exec(list ? content.slice(2) : content);
    const name = key?.[1] ?? key?.[2] ?? key?.[3]?.trim();
    if (name) this.keys.push({ indent: depth, name });
  }

  private markdown(line: string, next: string) {
    const heading = /^(#{1,6})[ \t](.+)$/.exec(line);
    if (heading?.[1] && heading[2]) {
      const level = heading[1].length;
      this.headings = this.headings.filter(item => item.level < level);
      this.headings.push({ level, title: heading[2].trim() });
      this.anchor = undefined;
    }
    const anchor = /<a\s+id="([a-z][a-z0-9_-]*)"\s*>\s*<\/a>/.exec(line);
    if (anchor?.[1]) this.anchor = anchor[1];
    if (!line.includes("|")) this.header = undefined;
    else if (separator(next)) this.header = line;
  }

  visit(raw: string, next: string): Structure {
    const line = raw.trim();
    const marker = /^(?:\x60{3,}|~{3,})/.exec(line)?.[0];
    if (this.fence) {
      if (marker?.startsWith(this.fence) && marker === line) {
        this.fence = undefined;
        this.keys = [];
      } else if (this.yaml) this.yamlKeys(raw.trimEnd());
    } else if (marker) {
      this.fence = marker;
      this.yaml = /^ya?ml$/i.test(line.slice(marker.length).trim());
      this.header = undefined;
    } else this.markdown(line, next);
    return {
      headings: this.headings.map(item => item.title),
      ...(this.anchor ? { anchor: this.anchor } : {}),
      ...(this.header ? { tableHeader: this.header } : {}),
      ...(this.keys.length ? { yamlPath: this.keys.map(key => key.name) } : {}),
    };
  }
}

export function pointCount(text: string, end = text.length) {
  let count = 0, i = 0;
  while (i < end) {
    i += (text.codePointAt(i) ?? 0) > 0xffff ? 2 : 1;
    count++;
  }
  return count;
}

function* rows(text: string): Generator<Row> {
  const outline = new Outline();
  let offset = 0, line = 1;
  const lines = text.matchAll(/[^\n]*\n?/g);
  let current = lines.next();
  while (!current.done && current.value[0]) {
    const raw = current.value[0];
    current = lines.next();
    const next = current.done ? "" : current.value[0].trim();
    const structure = outline.visit(raw, next);
    const start = offset;
    offset += pointCount(raw);
    yield { line, start, end: offset, text: raw, structure };
    line++;
  }
}

const graphemes = new Intl.Segmenter("ko", { granularity: "grapheme" });

function sourceOffsets(text: string, start: number) {
  const offsets: number[] = [];
  let point = start;
  // Map UTF-16 search positions back to original code point offsets.
  for (const { segment } of graphemes.segment(text)) {
    const normalized = segment.normalize("NFC");
    if (normalized === segment) {
      for (const character of segment) {
        offsets.push(point);
        if (character.length === 2) offsets.push(point);
        point++;
      }
    } else {
      for (let i = 0; i < normalized.length; i++) offsets.push(point);
      point += pointCount(segment);
    }
  }
  return offsets;
}

function locate(text: string, terms: string[], start: number, length: number) {
  const normalized = text.normalize("NFC");
  const found = terms.filter(term => normalized.includes(term));
  if (!found.length) return [];
  const offsets = sourceOffsets(text, start);
  return found.flatMap(term => {
    const positions: number[] = [];
    for (let i = normalized.indexOf(term); i >= 0; i = normalized.indexOf(term, i + term.length)) {
      const position = offsets[i];
      if (position !== undefined && position < start + length) positions.push(position);
    }
    return positions.length ? [{ term, positions }] : [];
  });
}

function advance(text: string, from: number, count: number) {
  let i = from;
  for (let n = 0; n < count; n++) i += (text.codePointAt(i) ?? 0) > 0xffff ? 2 : 1;
  return i;
}

function* sections(row: Row, filter: Filter, terms: string[], resume: number, lookAhead: number) {
  const first = Math.max(row.start, filter.range?.start ?? 0, resume);
  const last = Math.min(row.end, filter.range?.end ?? row.end);
  if (first >= last || (filter.anchor && filter.anchor !== row.structure.anchor)) return;
  let offset = advance(row.text, 0, first - row.start);
  const size = terms.length ? 512 : 1536;
  for (let start = first; start < last; start += size) {
    // Look ahead for terms crossing a chunk boundary. Only the chunk containing
    // the first character reports the match.
    const boundary = Math.min(start + size, last);
    const next = advance(row.text, offset, boundary - start);
    const end = Math.min(boundary + lookAhead, last);
    const text = row.text.slice(offset, advance(row.text, next, end - boundary));
    offset = next;
    const matches = terms.length ? locate(text, terms, start, size) : [];
    if (!terms.length || matches.length) {
      yield { line: row.line, start, end, text, ...row.structure, ...(terms.length ? { matches } : {}) };
    }
  }
}

export class SectionIndex {
  private readonly cache = new Map<string, Row[]>();
  private cost = 0;

  private document(digest: string, text: string): Iterable<Row> {
    const cached = this.cache.get(digest);
    if (cached) return cached;
    // Stream unusually large documents instead of retaining unbounded row metadata.
    const limit = 2_000_000;
    let cost = text.length;
    for (let i = text.indexOf("\n"); i >= 0 && cost <= limit; i = text.indexOf("\n", i + 1)) cost += 160;
    if (cost > limit) return rows(text);
    if (this.cost + cost > limit) {
      this.cache.clear();
      this.cost = 0;
    }
    const indexed = Array.from(rows(text));
    this.cache.set(digest, indexed);
    this.cost += cost;
    return indexed;
  }

  *find(digest: string, text: string, filter: Filter, resume = 0) {
    const terms = [...new Set(filter.terms?.map(term => term.normalize("NFC")))];
    const lookAhead = Math.max(1, ...terms.map(term => pointCount(term.normalize("NFD")))) - 1;
    for (const row of this.document(digest, text)) {
      if (filter.range && row.start >= filter.range.end) break;
      if (row.end > resume) yield* sections(row, filter, terms, resume, lookAhead);
    }
  }
}
