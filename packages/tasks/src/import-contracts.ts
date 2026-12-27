export interface Position { line: number; column: number; bodyLine: number; bodyColumn: number }
export interface Marker extends Position { kind: 'heading' | 'anchor'; name: string; duplicate: boolean }
interface Destination { path: string; entityId: string; revisionId: string }
export const statuses = ['resolved', 'ambiguous', 'missingAnchor', 'missingFile', 'unselected', 'external', 'outside', 'invalid'] as const;
export type LinkStatus = typeof statuses[number];
export interface Link extends Position {
  href: string;
  status: LinkStatus;
  target?: Destination & Position;
}
export interface ImportDocument extends Destination {
  sourceDigest: string;
  bodyDigest: string;
  markers: Marker[];
  links: Link[];
}
export interface ImportReview { id: string; token: string }
export interface ImportReport {
  commit: string;
  review: ImportReview;
  documents: ImportDocument[];
  workingChanges: string[];
  excluded: { path: string; reason: 'missingFile' | 'unsupported' | 'duplicate' }[];
}
