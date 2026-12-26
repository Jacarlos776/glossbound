/**
 * Raise this when Glossbound starts sending something the notice did not
 * mention: everyone is then asked again before anything else is sent.
 */
export const CONSENT_VERSION = 1;

/** The full policy the notice summarizes. */
export const PRIVACY_POLICY_URL = 'https://github.com/Jacarlos776/glossbound/blob/main/PRIVACY.md';

/** True when the reader agreed to the current notice (0 = never agreed). */
export function hasConsent(agreedVersion: number): boolean {
  return agreedVersion >= CONSENT_VERSION;
}

/** Stops a run before anything leaves the browser. */
export function requireConsent(agreedVersion: number): void {
  if (!hasConsent(agreedVersion)) {
    throw new Error('Open Glossbound and agree to the privacy notice first.');
  }
}
