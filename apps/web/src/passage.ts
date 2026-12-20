import type { Draft } from '../../server/contracts.js';
import type { EditSelection } from '../../../packages/tasks/src/section-contracts.js';

export interface Passage {
  runId: string;
  text: string;
  quote: string;
  selection: EditSelection;
}

export function normalized(text: string) {
  return text.replace(/\r\n?/g, '\n');
}

// Textareas expose LF-only UTF-16 offsets. Keep each original CRLF intact.
function originalOffset(text: string, offset: number) {
  for (const match of text.matchAll(/\r\n/g)) {
    if (match.index >= offset) break;
    offset++;
  }
  return offset;
}

export function capture(draft: Draft, from: number, to: number): Passage | undefined {
  const { source, text, digest, runId } = draft;
  if (!source || !digest || from >= to || from < 0 || to > normalized(text).length) return;
  const prefix = text.slice(0, originalOffset(text, from));
  const quote = text.slice(prefix.length, originalOffset(text, to));
  if (/[\ud800-\udfff]/u.test(quote)) return;
  const start = Array.from(prefix).length;
  return { text, quote, runId, selection: {
    entityId: source.entityId, revisionId: source.revisionId, draftDigest: digest,
    start, end: start + Array.from(quote).length,
  } };
}

export function revise(text: string, value: string) {
  if (!text.includes('\r')) return value;
  const old = normalized(text);
  let start = 0, end = 0;
  const limit = Math.min(old.length, value.length);
  while (start < limit && old[start] === value[start]) start++;
  while (end < limit - start && old.at(-1 - end) === value.at(-1 - end)) end++;
  const inserted = value.slice(start, value.length - end);
  return text.slice(0, originalOffset(text, start)) +
    inserted.replaceAll('\n', text.includes('\r\n') ? '\r\n' : '\n') +
    text.slice(originalOffset(text, old.length - end));
}

export function linesOf(text: string) {
  let fence = '';
  return normalized(text).split('\n').map((line, index) => {
    const marker = /^ {0,3}(~{3,}|`{3,})/.exec(line)?.[1];
    const code = !!(fence || marker);
    if (!fence) fence = marker ?? '';
    else if (marker?.startsWith(fence) && line.trim() === marker) fence = '';
    const level = code ? 0 : /^ {0,3}(#{1,6})[ \t]+/.exec(line)?.[1]?.length ?? 0;
    return { line, index, code, level, title: level ? line.trimStart().slice(level).trim() : '' };
  });
}
