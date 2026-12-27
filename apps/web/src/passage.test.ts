import { describe, expect, it } from 'vitest';
import { capture, linesOf, revise } from './passage.js';

const draft = {
  text: '🌊\r\n가\r\n🌟\n다', digest: 'fixed', registrationId: 'reg', runId: 'run',
  source: { entityId: 'entity', revisionId: 'revision', baselineId: 'base', bodyDigest: 'body', sourceDigest: 'source' },
  goal: '', state: '', requests: [], requestsDigest: null,
};

describe('passage selection', () => {
  it('maps UTF-16 offsets and normalized line breaks back to original code points', () => {
    expect(capture(draft, 3, 7)).toMatchObject({
      quote: '가\r\n🌟',
      selection: { start: 3, end: 7, entityId: 'entity', revisionId: 'revision', draftDigest: 'fixed' },
    });
    expect(capture(draft, 0, 1)).toBeUndefined();
    expect(capture(draft, 1, 2)).toBeUndefined();
    expect(capture(draft, 3, 3)).toBeUndefined();
    expect(capture({ ...draft, source: null }, 2, 3)).toBeUndefined();
    expect(capture({ ...draft, digest: null }, 2, 3)).toBeUndefined();
  });
  it('preserves line endings outside manual edits', () => {
    expect(revise(draft.text, '🌊\n수정\n값\n🌟\n다')).toBe('🌊\r\n수정\r\n값\r\n🌟\n다');
    expect(revise(draft.text, '🌊\n가\n🌟\n')).toBe('🌊\r\n가\r\n🌟\n');
  });
  it('ignores fenced headings and distinguishes repeated titles by line number', () => {
    const lines = linesOf('# A\n~~~~js\n## B\n~~~\n### C\n~~~~\n###### A\n####### D');
    expect(lines.filter(line => line.level).map(line => line.index)).toEqual([0, 6]);
  });
});
