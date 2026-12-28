"""Prepare the train stations and bus stops shown in Skåneleden mode, from OpenStreetMap.

Usage:  python3 scripts/stops_for_app.py [saved-overpass-answer.json]
Asks the public Overpass service for stops in and just around Skåne (nothing personal is sent) and writes
skane-stops.json, which is published with the app so the map needs no extra service. Run it again now and then
to pick up changed stops. The two sides of a road, and all the bays of a bus station, become one stop.
"""
import collections
import json
import pathlib
import re
import sys
import urllib.parse
import urllib.request

from import_tracks import ROOT, metres

OUT = ROOT / "skane-stops.json"
SERVICE = "https://overpass-api.de/api/interpreter"
BOX = "55.30,12.40,56.60,14.75"  # the whole of Skåneleden, whose ends reach Blekinge and Halland; Denmark is left out below
QUERY = f"""[out:json][timeout:170][bbox:{BOX}];
area["ISO3166-1"="SE"][admin_level=2]->.sweden;
(
  nwr["railway"~"^(station|halt)$"](area.sweden);
  nwr["highway"="bus_stop"](area.sweden);
  nwr["amenity"="bus_station"](area.sweden);
  nwr["highway"="platform"]["public_transport"="platform"](area.sweden);
);
out center tags;"""
SAME_STOP_M = 400   # stops sharing a name this close together are one stop
COVERED_M = 150     # an unnamed stop this close to another is just its platform


def fetch():
    request = urllib.request.Request(SERVICE, urllib.parse.urlencode({"data": QUERY}).encode(),
                                     {"User-Agent": "static-map-data-prep/1.0"})
    with urllib.request.urlopen(request, timeout=200) as answer:
        return json.load(answer)


def merge(points):
    """Groups of points where each lies within SAME_STOP_M of another; returns the middle of each group."""
    middles = []
    while points:
        group = [points.pop()]
        for p in group:
            close = [q for q in points if metres(p, q) <= SAME_STOP_M]
            points = [q for q in points if q not in close]
            group += close
        middles.append(tuple(sum(p[i] for p in group) / len(group) for i in (0, 1)))
    return middles


def main():
    data = json.loads(pathlib.Path(sys.argv[1]).read_text()) if len(sys.argv) > 1 else fetch()
    stations, buses, unnamed = collections.defaultdict(list), collections.defaultdict(list), []
    for e in data["elements"]:
        tags, at = e.get("tags", {}), e.get("center", e)
        point = (at["lon"], at["lat"])
        name = tags.get("name", "").strip()
        if tags.get("railway") in ("station", "halt"):
            # Heritage lines run only on some summer days. Unnamed ones are the building or area of a named station.
            heritage = tags.get("usage") == "tourism" or "Skånska Järnvägar" in tags.get("operator", "")
            if name and not heritage and tags.get("station") not in ("subway", "light_rail"):
                stations[name].append(point)
        elif tags.get("bus") == "no" or tags.get("tram") == "yes" and tags.get("bus") != "yes":
            continue
        elif len(re.sub(r"[^A-Za-zÅÄÖåäö]", "", name)) > 2:
            buses[name].append(point)
        else:
            unnamed.append(point)  # platforms are often named only by their letter
    rail = sorted((n, *p) for n, ps in stations.items() for p in merge(ps))
    bus = sorted((n, *p) for n, ps in buses.items() for p in merge(ps))
    every_named = [p for ps in buses.values() for p in ps]
    cells = collections.defaultdict(list)
    cell = lambda p: (int(p[0] / 0.01), int(p[1] / 0.01))  # over 600 m each way
    lonely = []
    for p in every_named:
        cells[cell(p)].append(p)
    for p in unnamed:
        x, y = cell(p)
        if all(metres(p, q) > COVERED_M for i in (-1, 0, 1) for j in (-1, 0, 1) for q in cells[x + i, y + j]):
            lonely.append(p)
            cells[x, y].append(p)
    bus += [("", *p) for p in sorted(lonely)]
    row = lambda s: [s[0], round(s[1], 5), round(s[2], 5)]
    OUT.write_text(json.dumps({
        "source": "© OpenStreetMap contributors, available under the Open Database License (openstreetmap.org/copyright)",
        "date": data["osm3s"]["timestamp_osm_base"][:10],
        "stations": [row(s) for s in rail], "busStops": [row(s) for s in bus],
    }, ensure_ascii=False, separators=(",", ":")).replace("],[", "],\n[") + "\n", encoding="utf-8")
    print(f"{len(rail)} stations, {len(bus)} bus stops ({len(lonely)} unnamed), {OUT.stat().st_size // 1024} KB -> {OUT}")


if __name__ == "__main__":
    main()
