import type { Target } from './section-contracts.js';

export interface OutputRequest { title: string; sources: Target[]; rule?: string }
export type SourceStatus = 'read' | 'unread' | 'unlinked' | 'changed';
export type Calculation = { state: 'none' | 'unverified' | 'match' | 'mismatch'; expected?: number; actual?: number };
export interface OutputRow {
  title: string;
  state: 'missing' | 'ambiguous' | 'present';
  candidates: { proposalId: string; pin: string }[];
  sources: (Target & { state: SourceStatus })[];
  rule?: string;
  calculation: Calculation;
}
export interface OutputReport { rows: OutputRow[]; unresolved: number; repair: 'available' | 'used' | 'none' }
