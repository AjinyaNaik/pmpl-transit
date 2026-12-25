import { useState } from 'react';

// Instagram, Facebook and Messenger open links in their own built-in browser, which usually can't give
// websites the rider's location. Detected from the user agent.
const UA = typeof navigator !== 'undefined' ? navigator.userAgent : '';
const APP = /Instagram/i.test(UA) ? 'Instagram'
  : /Messenger|FBAN\/Messenger|FB_IAB\/MESSENGER/i.test(UA) ? 'Messenger'
  : /FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(UA) ? 'Facebook'
  : null;
export const inAppBrowser = APP;
const ANDROID = /Android/i.test(UA);

const DISMISS_KEY = 'pmpml-inapp-dismissed';
const DISMISS_DAYS = 3;
const dismissedRecently = () => {
  try { return Date.now() - Number(localStorage.getItem(DISMISS_KEY) || 0) < DISMISS_DAYS * 864e5; } catch { return false; }
};

// Android: an intent link opens the same page in Chrome (falling back to the current page if Chrome
// isn't installed). iPhone has no such link, so the banner explains the ⋯ menu instead.
function chromeIntent() {
  const { host, pathname, search, href } = window.location;
  return `intent://${host}${pathname}${search}#Intent;scheme=https;package=com.android.chrome;`
    + `S.browser_fallback_url=${encodeURIComponent(href)};end`;
}

export default function InAppBanner() {
  const [hidden, setHidden] = useState(dismissedRecently);
  const [copied, setCopied] = useState(false);
  if (!APP || hidden) return null;

  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* private mode */ }
    setHidden(true);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); }
    catch { window.prompt('Copy this link and open it in your browser:', window.location.href); }
  };

  return (
    <div className="inapp-banner" role="status">
      <div className="inapp-text">
        <b>Location doesn't work in {APP}'s browser.</b>{' '}
        {ANDROID
          ? 'Open the app in Chrome to see buses near you.'
          : <>For buses near you, tap <b>⋯</b> at the top right and choose <b>Open in external browser</b> (Safari).</>}
      </div>
      <div className="inapp-actions">
        {ANDROID
          ? <a className="inapp-btn primary" href={chromeIntent()}>Open in Chrome</a>
          : <button type="button" className="inapp-btn" onClick={copy}>{copied ? 'Link copied' : 'Copy link'}</button>}
        <button type="button" className="inapp-close" onClick={dismiss} aria-label="Dismiss">×</button>
      </div>
    </div>
  );
}
