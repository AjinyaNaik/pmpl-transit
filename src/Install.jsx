// Copyright (c) 2026 Ajinkya Naik. All rights reserved. See LICENSE.
import { useState } from 'react';
import { useInstall, hideInstall } from './install.js';
import { BusIcon } from './ui.jsx';

const ShareIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" className="share-ico">
    <path fill="currentColor" d="M12 2l4 4-1.4 1.4L13 5.8V15h-2V5.8L9.4 7.4 8 6l4-4zM5 10h3v2H6v8h12v-8h-2v-2h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V11a1 1 0 0 1 1-1z" />
  </svg>
);

// Banner at the top of the screen on phones, offering to install the app. Shown only where installing
// is possible and the app isn't installed (never on laptops/desktops, nor in Instagram-type browsers).
export default function InstallBanner() {
  const { mode, install } = useInstall();
  const [iosHelp, setIosHelp] = useState(false);
  if (!mode && !iosHelp) return null;
  const closeHelp = () => { setIosHelp(false); hideInstall(30); };
  return (
    <>
      {mode && (
        <div className="inapp-banner install-banner" role="status">
          <span className="install-ico" aria-hidden="true"><BusIcon size={18} /></span>
          <div className="inapp-text">
            <b>Get the PMPML Transit app</b>
            <div className="install-note">Free · opens full screen from your home screen · works offline</div>
          </div>
          <div className="inapp-actions">
            <button type="button" className="inapp-btn primary install-btn"
              onClick={() => (mode === 'prompt' ? install() : setIosHelp(true))}>Install</button>
            <button type="button" className="inapp-close" onClick={() => hideInstall(7)} aria-label="Not now">×</button>
          </div>
        </div>
      )}
      {iosHelp && (
        <div className="welcome-backdrop" onClick={e => { if (e.target === e.currentTarget) closeHelp(); }}>
          <div className="welcome" role="dialog" aria-modal="true" aria-labelledby="ios-title">
            <div className="welcome-head"><h2 id="ios-title">Add to your Home Screen</h2></div>
            <div className="welcome-body">
              <p>Open PMPML Transit like an app, full screen and with its own icon:</p>
              <ol className="ios-steps">
                <li>Tap the <b>Share</b> button <ShareIcon /> in Safari’s toolbar (at the bottom, or top right on iPad).</li>
                <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
                <li>Tap <b>Add</b>.</li>
              </ol>
              <p className="welcome-small">It’s free, takes almost no storage, and updates by itself.</p>
            </div>
            <button type="button" className="welcome-ok" onClick={closeHelp} autoFocus>Got it</button>
          </div>
        </div>
      )}
    </>
  );
}
