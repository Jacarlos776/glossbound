import { useState } from 'react';

import { CONSENT_VERSION, PRIVACY_POLICY_URL } from '../../lib/consent';
import { consentItem } from '../../lib/settings';

/** Shown before anything else until the reader agrees. Keep in step with PRIVACY.md. */
export default function ConsentView(props: { onAgree: () => void }) {
  const [error, setError] = useState<string | null>(null);

  const agree = async () => {
    try {
      await consentItem.setValue(CONSENT_VERSION);
      props.onAgree();
    } catch (err) {
      setError(`Could not save your choice: ${(err as Error).message}`);
    }
  };

  return (
    <div>
      <div className="top">
        <h1>Glossbound</h1>
      </div>
      <div className="sec consent">
        <h2>Before you start</h2>
        <p>
          To translate a chapter, Glossbound sends these to the translation service you choose in
          Settings:
        </p>
        <ul>
          <li>the chapter&rsquo;s text and title</li>
          <li>the novel&rsquo;s title</li>
          <li>glossary terms found in the chapter</li>
          <li>your API key for that service</li>
        </ul>
        <p>
          Chapters are sent only when you click <b>Translate chapter</b>. Your key is also sent to
          that service when you load models or save Settings.
        </p>
        <p>
          The service handles what it receives under its own privacy policy. Some keep the text or
          use it to improve their models, especially on free plans.
        </p>
        <p>
          Your key, glossaries, saved translations and a list of chapters you translated stay in
          this browser. Glossbound&rsquo;s developer receives nothing.{' '}
          <a className="link" href={PRIVACY_POLICY_URL} target="_blank" rel="noreferrer">
            Full privacy policy
          </a>
        </p>
        <button className="btn primary" onClick={() => void agree()}>
          I agree
        </button>
        <div className="gap" />
        <button className="btn ghost" onClick={() => window.close()}>
          Not now
        </button>
        {error && <div className="error">{error}</div>}
      </div>
    </div>
  );
}
