import { posix } from 'node:path';
import { statuses } from './import-contracts.js';
import type { ImportDocument, ImportReview, ImportReport, Marker, Position, Link, LinkStatus } from './import-contracts.js';
import type { SourceFile } from '../../domain/src/model.js';
import { isProjectPath } from '../../domain/src/path.js';
import { fileFailure, hash } from '../../project-fs/src/files.js';

export const isImportDocumentPath = (path: string) => isProjectPath(path) && /\.(?:md|txt)$/i.test(path);
const literal = (text: string) => text.replaceAll('[[ref:', '&#91;&#91;ref:').replaceAll('<', '&lt;');
export const importedBody = (path: string, text: string) => '가져온 원문: ' + path + '\n\n' + literal(text.replace(/\r\n?/g, '\n'));

// Advance through each kind of marker in source order, including on very long lines.
function positions(line: number, text: string) {
  let start = 0, length = 0;
  return (offset: number): Position => {
    if (offset < start) { start = 0; length = 0; }
    length += literal(text.slice(start, offset)).length;
    start = offset;
    return { line, column: offset + 1, bodyLine: line + 2, bodyColumn: length + 1 };
  };
}

function scanLine(index: number, original: string, markers: Marker[], links: Link[]) {
  const locate = positions(index + 1, original);
  const line = original.replace(/\x60+[^\x60]*\x60+/g, span => ' '.repeat(span.length));
  const anchors = /<a\s+(?:id|name)=["']([^"']+)["']\s*><\/a>/gi;
  const heading = /^ {0,3}#{1,6}[ \t]+/.exec(original);
  if (heading) {
    const name = original.slice(heading[0].length).replace(anchors, '').trim();
    if (name) markers.push({ kind: 'heading', name, duplicate: false, ...locate(heading[0].length) });
  }
  for (const match of line.matchAll(anchors)) {
    if (match[1]) markers.push({ kind: 'anchor', name: match[1], duplicate: false, ...locate(match.index) });
  }
  for (const match of line.matchAll(/(?<!\\)!?\[[^[\]]*\]\(([^()]*)\)/g)) {
    const raw = match[1]?.trim() ?? '';
    const href = /^<([^>]+)>/.exec(raw)?.[1] ?? raw.replace(/\s["'][^"']*["']$/, '').trimEnd();
    links.push({ href, status: 'invalid', ...locate(match.index) });
  }
}

function scan(text: string) {
  const markers: Marker[] = [], links: Link[] = [];
  let fence = '';
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  for (const [index, original] of lines.entries()) {
    const delimiter = /^ {0,3}(\x60{3,}|~{3,})/.exec(original)?.[1];
    if (fence) {
      if (delimiter?.startsWith(fence) && original.trim() === delimiter) fence = '';
      continue;
    }
    if (delimiter) { fence = delimiter; continue; }
    scanLine(index, original, markers, links);
    if (markers.length + links.length > 20000) throw fileFailure('SOURCE_SIZE_LIMIT', 'Too many document locations', 'project.yaml');
  }
  return { markers, links };
}

function addMarker(group: Marker[], marker: Marker) {
  // A heading and its own explicit ID identify the same section.
  const previous = group.at(-1);
  if (marker.kind === 'anchor' && previous?.kind === 'heading' && previous.line === marker.line) group.pop();
  group.push(marker);
}

function markerIndex(markers: Marker[]) {
  const index = new Map<string, Marker[]>();
  for (const marker of markers) {
    const names = new Set([marker.name.normalize('NFC')]);
    if (marker.kind === 'heading') names.add(marker.name.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '').trim().replace(/\s+/g, '-'));
    for (const name of names) {
      if (!name) continue;
      const group = index.get(name) ?? [];
      addMarker(group, marker);
      index.set(name, group);
    }
  }
  for (const group of index.values()) if (group.length > 1) for (const marker of group) marker.duplicate = true;
  return index;
}

function resolveLink(source: string, link: Link, files: ReadonlyMap<string, SourceFile>,
  selected: Map<string, { document: ImportDocument; index: Map<string, Marker[]> }>): LinkStatus {
  const { href } = link;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return 'external';
  if (!href) return 'invalid';
  const hashAt = href.indexOf('#');
  const relative = decodeURIComponent((hashAt < 0 ? href : href.slice(0, hashAt)).split('?')[0] ?? '');
  const fragment = hashAt < 0 ? '' : decodeURIComponent(href.slice(hashAt + 1)).normalize('NFC');
  if (relative.startsWith('/') || relative.includes('\\')) return 'outside';
  const path = relative ? posix.join(posix.dirname(source), relative) : source;
  if (!isProjectPath(path)) return 'outside';
  if (!files.has(path)) return 'missingFile';
  const entry = selected.get(path);
  if (!entry) return 'unselected';
  const matches = entry.index.get(fragment) ?? [];
  if (fragment && !matches.length) return 'missingAnchor';
  if (matches.length > 1) return 'ambiguous';
  const { entityId, revisionId } = entry.document;
  const { line, column, bodyLine, bodyColumn } = matches[0] ?? { line: 1, column: 1, bodyLine: 3, bodyColumn: 1 };
  link.target = { path, entityId, revisionId, line, column, bodyLine, bodyColumn };
  return 'resolved';
}

function resolveLinks(document: ImportDocument, files: ReadonlyMap<string, SourceFile>, selected: Map<string, { document: ImportDocument; index: Map<string, Marker[]> }>) {
  for (const link of document.links) {
    try { link.status = resolveLink(document.path, link, files, selected); }
    catch (error) { if (!(error instanceof URIError)) throw error; }
  }
}

export function mapImport(files: ReadonlyMap<string, SourceFile>, paths: readonly string[], commit: string, review: ImportReview): ImportReport {
  const report: ImportReport = { commit, review, documents: [], workingChanges: [], excluded: [] };
  const selected = new Map<string, { document: ImportDocument; index: Map<string, Marker[]> }>();
  const seen = new Set<string>();
  for (const path of paths) {
    const file = files.get(path);
    if (seen.has(path)) { report.excluded.push({ path, reason: 'duplicate' }); continue; }
    seen.add(path);
    if (!file) { report.excluded.push({ path, reason: 'missingFile' }); continue; }
    if (!isImportDocumentPath(path) || file.text === undefined) { report.excluded.push({ path, reason: 'unsupported' }); continue; }
    const id = hash(review.token + ':' + path);
    const document = { path, entityId: 'ent_' + id.slice(0, 32), revisionId: 'rev_' + id.slice(32),
      sourceDigest: file.digest, bodyDigest: hash(importedBody(path, file.text)), ...scan(file.text) };
    selected.set(path, { document, index: markerIndex(document.markers) });
    report.documents.push(document);
  }
  for (const document of report.documents) resolveLinks(document, files, selected);
  return report;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const positive = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
function located(value: unknown): value is Record<string, unknown> {
  return record(value) && ['line', 'column', 'bodyLine', 'bodyColumn'].every(key => positive(value[key]));
}

function validMarker(value: unknown) {
  return located(value) && (value['kind'] === 'heading' || value['kind'] === 'anchor') &&
    typeof value['name'] === 'string' && typeof value['duplicate'] === 'boolean';
}

function validLink(value: unknown) {
  if (!located(value) || typeof value['href'] !== 'string' || !statuses.some(status => value['status'] === status)) return false;
  const target = value['target'];
  if (value['status'] !== 'resolved') return target === undefined;
  return located(target) && typeof target['path'] === 'string' && typeof target['entityId'] === 'string' &&
    typeof target['revisionId'] === 'string';
}

function validDocument(value: unknown): value is ImportDocument {
  return record(value) && ['path', 'entityId', 'revisionId', 'sourceDigest', 'bodyDigest'].every(key => typeof value[key] === 'string') &&
    Array.isArray(value['markers']) && value['markers'].every(validMarker) &&
    Array.isArray(value['links']) && value['links'].every(validLink);
}

// Older imports have provenance only. Never show locations from another revision.
export function importLocations(files: ReadonlyMap<string, SourceFile>, pin: { entity_id: string; revision_id: string },
  origin: { path: string; commit: string; digest: string }, bodyDigest: string) {
  const path = `entities/${pin.entity_id}/revisions/${pin.revision_id}/import-map.json`;
  const file = files.get(path);
  if (!file?.text) return;
  let saved: unknown;
  try { saved = JSON.parse(file.text); } catch { return; }
  if (!record(saved) || saved['version'] !== 1 || saved['commit'] !== origin.commit) return;
  const document = saved['document'];
  if (validDocument(document) && document.path === origin.path && document.sourceDigest === origin.digest &&
    document.bodyDigest === bodyDigest && document.entityId === pin.entity_id && document.revisionId === pin.revision_id) return document;
}
