import { describe, expect, it } from 'vitest';

import { miningNote } from './summary';

describe('miningNote', () => {
  it('explains a chapter that was already searched', () => {
    expect(miningNote(null)).toMatch(/already searched/);
  });

  it('says the check will retry when the reply was unusable', () => {
    expect(miningNote({ candidates: 30, kept: 0, complete: false })).toMatch(/run again/);
  });

  it('reports candidates that were all rejected', () => {
    expect(miningNote({ candidates: 30, kept: 0, complete: true })).toBe(
      'Checked 30 candidates; none were names or terms.',
    );
  });

  it('stays quiet when terms were added or the summary predates the field', () => {
    expect(miningNote({ candidates: 30, kept: 4, complete: true })).toBeNull();
    expect(miningNote(undefined)).toBeNull();
  });
});
