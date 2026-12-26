import { describe, expect, it } from 'vitest';

import { CONSENT_VERSION, hasConsent, requireConsent } from './consent';

describe('consent', () => {
  it('lets a run start once the current notice is accepted', () => {
    expect(hasConsent(CONSENT_VERSION)).toBe(true);
    expect(() => requireConsent(CONSENT_VERSION)).not.toThrow();
  });

  it('blocks a run when the notice was never accepted, or only an older one', () => {
    expect(hasConsent(0)).toBe(false);
    expect(() => requireConsent(CONSENT_VERSION - 1)).toThrow('privacy notice');
  });
});
