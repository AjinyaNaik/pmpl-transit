// Copyright (c) 2026 Ajinkya Naik. All rights reserved. See LICENSE.
// "Install as an app" support: the service worker, and the browser's install prompt.
import { useEffect, useState } from 'react';
import { inAppBrowser } from './InAppBanner.jsx';

const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
// iPadOS reports itself as a Mac, so also check for touch.
export const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
// Safari is the only iOS browser that can add a web app to the home screen... on iOS 16.4+ others can too,
// but they show the same Share > Add to Home Screen steps, so one set of instructions covers them.
export const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

// Chrome, Edge and Samsung Internet fire this once, often before React has rendered, so it is caught here.
let deferred = null;
const listeners = new Set();
const notify = () => listeners.forEach(f => f());
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; notify(); });
  window.addEventListener('appinstalled', () => { deferred = null; installed = true; notify(); });
}
let installed = false;

export function registerServiceWorker() {
  // Only in built copies: in the dev server it would cache files that change on every save.
  if (import.meta.env.MODE !== 'production' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

// What the install button should do: 'prompt' (the browser's own dialog), 'ios' (show the Share steps), or null.
export function useInstall() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick(n => n + 1); listeners.add(f); return () => listeners.delete(f); }, []);
  if (installed || inAppBrowser || standalone()) return { mode: null };
  if (deferred) return {
    mode: 'prompt',
    install: async () => {
      const e = deferred; deferred = null; notify();
      e.prompt();
      try { await e.userChoice; } catch { /* closed */ }
    },
  };
  if (isIOS) return { mode: 'ios' };
  return { mode: null };
}
