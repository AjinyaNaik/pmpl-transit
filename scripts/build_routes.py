#!/usr/bin/env python3
"""Build route lookup + route shapes for the map from the community PMPML GTFS feed.

Source: https://github.com/croyla/pmpml-gtfs (pmpml_gtfs.zip uses the same route IDs
as the BLRTransit realtime feed). Standard library only.

Usage: python3 scripts/build_routes.py [path/to/pmpml_gtfs.zip]
Writes public/data/routes.json (route_id -> number/name) and
public/data/routes/<route_id>.json ({"path": [[lat, lon], ...], "stops": [[lat, lon, name], ...]}) and
public/data/network.json ({"stops": [[name, lat, lon], ...], "routes": {route_id: [stop index, ...]},
"times": {route_id: [scheduled minutes from the first stop, ...]}}) for the trip planner and bus ETAs.
Every trip of a route has the same stop pattern and the same stop-to-stop timings, so one trip is enough. Stop order in network.json matches the stops list in routes/<route_id>.json.
"""
import csv, io, json, sys, urllib.request, zipfile
from collections import defaultdict
from pathlib import Path

GTFS_URL = 'https://raw.githubusercontent.com/croyla/pmpml-gtfs/main/pmpml_gtfs.zip'
OUT = Path(__file__).resolve().parent.parent / 'public' / 'data'


def rows(z, name):
    with z.open(name) as f:
        yield from csv.DictReader(io.TextIOWrapper(f, encoding='utf-8-sig'))


def main():
    if len(sys.argv) > 1:
        data = Path(sys.argv[1]).read_bytes()
    else:
        print('Downloading', GTFS_URL)
        data = urllib.request.urlopen(GTFS_URL, timeout=120).read()
    z = zipfile.ZipFile(io.BytesIO(data))

    route_shape, route_trip = {}, {}
    for t in rows(z, 'trips.txt'):
        route_shape.setdefault(t['route_id'], t['shape_id'])
        route_trip.setdefault(t['route_id'], t['trip_id'])  # every trip of a route has the same stop pattern

    stops = {s['stop_id']: (round(float(s['stop_lat']), 5), round(float(s['stop_lon']), 5), s['stop_name'])
             for s in rows(z, 'stops.txt')}
    wanted = set(route_trip.values())
    trip_stops = defaultdict(list)
    for st in rows(z, 'stop_times.txt'):
        if st['trip_id'] in wanted:
            h, m, sec = map(int, st['arrival_time'].split(':'))
            trip_stops[st['trip_id']].append((int(st['stop_sequence']), st['stop_id'], h * 3600 + m * 60 + sec))

    points = defaultdict(list)
    for p in rows(z, 'shapes.txt'):
        points[p['shape_id']].append((int(p['shape_pt_sequence']),
                                      round(float(p['shape_pt_lat']), 5),
                                      round(float(p['shape_pt_lon']), 5)))

    routes_dir = OUT / 'routes'
    routes_dir.mkdir(parents=True, exist_ok=True)
    for old in routes_dir.glob('*.json'):
        old.unlink()

    routes = {}
    net_stops, net_index, net_routes, net_times = [], {}, {}, {}
    for r in rows(z, 'routes.txt'):
        rid = r['route_id']
        pts = sorted(points.get(route_shape.get(rid), []))
        timed = [(sid, t) for _, sid, t in sorted(trip_stops.get(route_trip.get(rid), [])) if sid in stops]
        stop_ids = [sid for sid, _ in timed]
        stop_list = [list(stops[sid]) for sid in stop_ids]
        for sid in stop_ids:
            if sid not in net_index:
                net_index[sid] = len(net_stops)
                lat, lon, name = stops[sid]
                net_stops.append([name, lat, lon])
        if stop_ids:
            net_routes[rid] = [net_index[sid] for sid in stop_ids]
            net_times[rid] = [round((t - timed[0][1]) / 60, 1) for _, t in timed]
        routes[rid] = {'n': r['route_short_name'], 'name': r['route_long_name'],
                       'shape': bool(pts), 'stops': len(stop_list)}
        if pts or stop_list:
            (routes_dir / f'{rid}.json').write_text(json.dumps(
                {'path': [[lat, lon] for _, lat, lon in pts], 'stops': stop_list},
                ensure_ascii=False, separators=(',', ':')))

    (OUT / 'network.json').write_text(json.dumps(
        {'stops': net_stops, 'routes': net_routes, 'times': net_times}, ensure_ascii=False, separators=(',', ':')))
    (OUT / 'routes.json').write_text(json.dumps(routes, ensure_ascii=False, separators=(',', ':')))
    print(f'Wrote {len(routes)} routes, {sum(r["shape"] for r in routes.values())} paths, '
          f'{sum(r["stops"] for r in routes.values())} route stops to {OUT}')


if __name__ == '__main__':
    main()
