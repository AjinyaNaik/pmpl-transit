// Copyright (c) 2026 Ajinkya Naik. All rights reserved. See LICENSE.
// Service worker: lets Pune Transit install as an app and open without a connection.
// Only this site's own files are cached. The live bus feed, map tiles, search and walking routes
// always go to the network, so bus positions are never stale.
const SHELL = 'shell-v1';   // index.html, icons, manifest
const ASSETS = 'assets-v1'; // /assets/* (hashed by Vite, never change once built)
const DATA = 'data-v1';     // /data/* (stops and routes)
const MAX_ASSETS = 60;

const SHELL_FILES = ['/', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png', '/icons/apple-touch-icon.png'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL);
    await shell.addAll(SHELL_FILES);
    // Also cache the scripts and styles the current page loads, so the very next start works offline.
    const html = await (await shell.match('/')).text();
    const urls = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(m => m[1]);
    await (await caches.open(ASSETS)).addAll(urls);
    // The stop and route network (about 650 KB), so trips can be planned offline. Single-route files
    // are cached as they are opened.
    await (await caches.open(DATA)).addAll(['/data/network.json', '/data/routes.json']);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = [SHELL, ASSETS, DATA];
    for (const name of await caches.keys()) if (!keep.includes(name)) await caches.delete(name);
    await self.clients.claim();
  })());
});

async function trim(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

// Page loads: network first, so a new deploy shows up straight away; the cached page when offline.
async function page(request) {
  const shell = await caches.open(SHELL);
  try {
    const res = await fetch(request);
    if (res.ok) shell.put('/', res.clone());
    return res;
  } catch {
    return (await shell.match('/')) || Response.error();
  }
}

// Hashed build files: cache first.
async function asset(request) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) { await cache.put(request, res.clone()); trim(cache, MAX_ASSETS); }
  return res;
}

// Stops, routes, icons: answer from the cache at once, refresh it in the background.
async function staleWhileRevalidate(request, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(request);
  const fresh = fetch(request).then(res => { if (res.ok) cache.put(request, res.clone()); return res; });
  if (hit) { fresh.catch(() => {}); return hit; }
  return fresh;
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // feed, tiles, geocoding, walking, analytics
  if (url.pathname.startsWith('/_vercel/') || url.pathname.startsWith('/api/')) return;
  // Only the app's own page is kept for offline; other pages (e.g. /stats.html) must not replace it.
  if (request.mode === 'navigate' && url.pathname !== '/' && url.pathname !== '/index.html') return;
  if (request.mode === 'navigate') event.respondWith(page(request));
  else if (url.pathname.startsWith('/assets/')) event.respondWith(asset(request));
  else if (url.pathname.startsWith('/data/')) event.respondWith(staleWhileRevalidate(request, DATA));
  else if (SHELL_FILES.includes(url.pathname) || url.pathname.startsWith('/icons/')) event.respondWith(staleWhileRevalidate(request, SHELL));
});
