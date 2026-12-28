// Who sent an event, without personal data, in a way the browser can't forge.
//
// Visitor ID: made by the server, signed with STATS_SECRET and kept in an HttpOnly cookie (page scripts
// can't read or change it). An edited or invented cookie fails the signature and is replaced.
// Clearing cookies still gives a new ID, as with any analytics.
//
// Network: a one-way code of the IP address that changes every day (HMAC with STATS_SECRET and the date),
// used only to cap how much one connection can send. The IP itself is never stored, and api/track.js
// erases these codes from rows older than a day.
import crypto from 'node:crypto';

const COOKIE = 'pt_uid';
const MAX_AGE = 60 * 60 * 24 * 365 * 2; // 2 years

function secret() {
  const s = process.env.STATS_SECRET;
  if (!s || s.length < 16) throw new Error('STATS_SECRET is not set (16+ characters)');
  return s;
}
const hmac = (data, len) => crypto.createHmac('sha256', secret()).update(data).digest('base64url').slice(0, len);

const readCookie = (req, name) => {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
};

// The visitor's signed ID from the cookie, or a new one (also set as the cookie on `res`).
export function visitorId(req, res, secure) {
  const raw = readCookie(req, COOKIE);
  const m = raw?.match(/^(u_[a-z0-9]{24})\.([A-Za-z0-9_-]{22})$/);
  if (m) {
    const want = Buffer.from(hmac(m[1], 22)), got = Buffer.from(m[2]);
    if (want.length === got.length && crypto.timingSafeEqual(want, got)) return m[1];
  }
  const id = 'u_' + crypto.randomBytes(18).toString('hex').slice(0, 24);
  res.setHeader('Set-Cookie',
    `${COOKIE}=${id}.${hmac(id, 22)}; Path=/api; Max-Age=${MAX_AGE}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`);
  return id;
}

// Daily-changing one-way code for the sender's network (IP address), or null if unknown.
export function networkCode(req) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
    || req.headers['x-real-ip'] || req.socket?.remoteAddress;
  if (!ip) return null;
  const day = new Date().toISOString().slice(0, 10);
  return hmac(`${day}|${ip}`, 16);
}
