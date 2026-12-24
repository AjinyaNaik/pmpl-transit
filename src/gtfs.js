// ---- Minimal protobuf reader for the GTFS-Realtime fields we need ----
class Reader {
  constructor(buf) {
    this.b = buf;
    this.p = 0;
    this.dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  varint() {
    let r = 0, mul = 1, byte;
    do { byte = this.b[this.p++]; r += (byte & 0x7f) * mul; mul *= 128; } while (byte & 0x80);
    return r;
  }
  bytes() { const n = this.varint(); const s = this.b.subarray(this.p, this.p + n); this.p += n; return s; }
  float() { const v = this.dv.getFloat32(this.p, true); this.p += 4; return v; }
  skip(wt) {
    if (wt === 0) this.varint();
    else if (wt === 1) this.p += 8;
    else if (wt === 2) { const n = this.varint(); this.p += n; } // read length first: `p += varint()` would use the stale p
    else if (wt === 5) this.p += 4;
    else throw new Error('Unsupported wire type ' + wt);
  }
}

const utf8 = new TextDecoder();

// Walks a message, calling handlers[fieldNo](reader) for known fields.
function walk(buf, handlers) {
  const r = new Reader(buf);
  while (r.p < r.b.length) {
    const tag = r.varint(), f = Math.floor(tag / 8), wt = tag & 7;
    // Only use a handler when the wire type is what GTFS-RT defines for it (0 varint, 2 bytes, 5 float).
    const h = handlers[f];
    if (h && wt === h.wt) h(r); else r.skip(wt);
  }
}

// Handler builders, tagged with the wire type they expect.
const tagged = (wt, fn) => Object.assign(fn, { wt });
const msg   = handlers => tagged(2, r => walk(r.bytes(), handlers)); // embedded message
const text  = set => tagged(2, r => set(utf8.decode(r.bytes())));    // string
const uint  = set => tagged(0, r => set(r.varint()));                // uint32/uint64
const float = set => tagged(5, r => set(r.float()));                 // float

export function decodeFeed(buf) {
  const feed = { timestamp: 0, vehicles: [] };
  walk(buf, {
    1: msg({ 3: uint(x => (feed.timestamp = x)) }),                   // header.timestamp
    2: tagged(2, r => {                                               // entity
      const v = { id: '', vid: '', routeId: '', tripId: '', label: '', plate: '',
                  lat: null, lon: null, bearing: null, speed: null, ts: 0 };
      walk(r.bytes(), {
        1: text(x => (v.id = x)),
        4: msg({                                                      // VehiclePosition
          1: msg({ 1: text(x => (v.tripId = x)), 5: text(x => (v.routeId = x)) }),
          2: msg({ 1: float(x => (v.lat = x)), 2: float(x => (v.lon = x)),
                   3: float(x => (v.bearing = x)), 5: float(x => (v.speed = x)) }),
          5: uint(x => (v.ts = x)),
          8: msg({ 1: text(x => (v.vid = x)), 2: text(x => (v.label = x)), 3: text(x => (v.plate = x)) }),
        }),
      });
      if (v.lat != null && v.lon != null) feed.vehicles.push(v);
    }),
  });
  return feed;
}
