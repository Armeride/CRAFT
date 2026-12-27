import type { Range, Target } from './section-contracts.js';

export interface Passage extends Range, Target {
  digest: string;
}
export interface FollowUp extends Passage {
  id: string;
  checkpointId: string;
  text: string;
  state: 'open' | 'resolved';
}
export interface Handoff {
  digest: string | null;
  requests: (FollowUp & { evidence: 'current' | 'changed' | 'missing' })[];
  proposals: (Target & { proposalId: string; status: 'hold' | 'rework' | 'integrated' })[];
  omitted: number;
  unfinished: string[];
}
export type FollowUpCommand = {
  expectedDigest: string | null;
  checkpointId: string;
} & ({ action: 'add'; passage: Passage; text: string } | { action: 'resolve' | 'reopen'; id: string });

export interface SourceChoice extends Target { title: string; length: number }
export interface Preview { passage: Passage; excerpt: string }
