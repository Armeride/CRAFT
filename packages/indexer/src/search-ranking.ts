import type { RevisionRecord } from '../../domain/src/model.js';

export const normalize = (text: string) => text.normalize('NFC').toLowerCase();

// Shared by author evidence and literal search. The caller supplies a normalized
// query and checks visibility. Scores below 100 never establish required evidence.
type Match = { reason: 'title' | 'alias' | 'heading' | 'text'; score: number };
export function lexicalMatch(record: RevisionRecord, term: string, indexed = false): Match | undefined {
  const title = normalize(record.meta.title);
  if (title === term) return { reason: 'title', score: 90 };
  const aliases = record.meta.aliases?.map(normalize);
  if (aliases?.includes(term)) return { reason: 'alias', score: 90 };
  if (title.includes(term)) return { reason: 'title', score: 75 };
  if (aliases?.some(alias => alias.includes(term))) return { reason: 'alias', score: 75 };
  // The FTS candidate already matched. Avoid normalizing every full body again
  // when only a small number of results will be validated and returned.
  if (record.body.includes('#')) {
    for (const heading of record.body.matchAll(/^ {0,3}#{1,6}[ \t][^\r\n]*/gm)) {
      if (normalize(heading[0]).includes(term)) return { reason: 'heading', score: 60 };
    }
  }
  if (!indexed && !normalize(record.body).includes(term)) return undefined;
  return { reason: 'text', score: 40 };
}

// Preserve SQLite's rank and deterministic revision key order within each tier.
export function rankTextRows(rows: { key: string }[], term: string, visible: (key: string) => RevisionRecord | undefined) {
  return rows.map(row => {
    const record = visible(row.key);
    return { row, score: record ? lexicalMatch(record, term, true)?.score ?? 40 : 40 };
  }).sort((a, b) => b.score - a.score).map(item => item.row);
}
