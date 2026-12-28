// Copyright (c) 2026 Ajinkya Naik. All rights reserved. See LICENSE.
import { useState } from 'react';
import { useInstall } from './install.js';

const ShareIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" className="share-ico">
    <path fill="currentColor" d="M12 2l4 4-1.4 1.4L13 5.8V15h-2V5.8L9.4 7.4 8 6l4-4zM5 10h3v2H6v8h12v-8h-2v-2h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1z" />
  </svg>
);

// Small map button. Shown only where installing is possible and the app isn't installed already.
export default function InstallButton() {
  const { mode, install } = useInstall();
  const [iosHelp, setIosHelp] = useState(false);
  if (!mode) return null;
  return (
    <>
      <button type="button" className="map-btn install-fab" title="Install the app" aria-label="Install the app"
        onClick={() => (mode === 'prompt' ? install() : setIosHelp(true))}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M11 3h2v9.2l3.3-3.3 1.4 1.4L12 16 6.3 10.3l1.4-1.4L11 12.2V3zM5 18h14v2H5v-2z" /></svg>
        <span className="fb-label">Install app</span>
      </button>
      {iosHelp && (
        <div className="welcome-backdrop" onClick={e => { if (e.target === e.currentTarget) setIosHelp(false); }}>
          <div className="welcome" role="dialog" aria-modal="true" aria-labelledby="ios-title">
            <div className="welcome-head"><h2 id="ios-title">Add to your Home Screen</h2></div>
            <div className="welcome-body">
              <p>Open PMPML Transit like an app, full screen and with its own icon:</p>
              <ol className="ios-steps">
                <li>Tap the <b>Share</b> button <ShareIcon /> in Safari’s toolbar (at the bottom, or top right on iPad).</li>
                <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
                <li>Tap <b>Add</b>.</li>
              </ol>
              <p className="welcome-small">It’s free, takes no storage to speak of, and updates by itself.</p>
            </div>
            <button type="button" className="welcome-ok" onClick={() => setIosHelp(false)} autoFocus>Got it</button>
          </div>
        </div>
      )}
    </>
  );
}
