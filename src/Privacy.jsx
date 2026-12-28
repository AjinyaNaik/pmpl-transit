// One-time privacy notice for the anonymous search stats (src/track.js): a small card at the bottom,
// shown after the welcome guide is closed. Doesn't block the map. Seen-state is per browser.
const SEEN_KEY = 'pt-privacy-seen';
export const privacySeen = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return true; } };

export default function PrivacyNotice({ onClose }) {
  const close = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* private mode */ } onClose(); };
  return (
    <div className="privacy-card" role="dialog" aria-labelledby="privacy-title" aria-live="polite">
      <div className="privacy-head">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 1 3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 10.99h7c-.53 4.12-3.28 7.79-7 8.94V12H5V6.3l7-3.11v8.8z" /></svg>
        <h2 id="privacy-title">Privacy</h2>
      </div>
      <p>
        To improve the app, trip searches are counted anonymously: a random ID kept on this phone, the bus stops
        and times of the trip. No name, phone number, address or exact location is collected.
      </p>
      <div className="privacy-actions">
        <button type="button" className="privacy-ok" onClick={close} autoFocus>OK</button>
      </div>
    </div>
  );
}
