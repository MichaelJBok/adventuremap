# Adventure Map

A personal map of places visited, geocache finds and dive sites. Click anything named on the map to
add it to your places, or drop a pin for spots the map doesn't name.

Your places are stored in your browser's local storage, and in a private Firestore collection once you
sign in. They are never included in this repository. Use **Export JSON** for a backup: one file with your places, tracks (route sets included), deleted tracks, weight log and display settings, which **Import file** restores. It holds private data, so keep it somewhere safe.

- `index.html`, `app.js`: the app (MapLibre, OpenFreeMap vector tiles, OpenStreetMap data)
- `sync.js`: Google sign-in and Firestore sync, sharing Svampkartan's Firebase project
- Mushroom finds are a read-only layer, read from Svampkartan's `users/{uid}/spots` while signed in
- Mushroom mode (the mushroom button in the side menu) shows Svampkartan full screen inside this app, so one installed app does both.
  Svampkartan shows the same mode buttons at the top of its own side menu there (`modeButtons`), to switch back or on to another mode
- Skåneleden mode (the signpost button in the side menu) turns the same map into a planning view for trail runs by public transport: the
  Skåneleden route set, my runs that are at least partly on it, and train stations and bus stops. Each can be
  switched on or off in the side menu. The mode keeps those switches and its own base map choices, on that device only; leaving it brings back the map, position, ticked layers and styles as they were
  - A run counts when it follows the trail for at least 300 m in one go, staying within 30 m of it (strays of up to 60 m are
    forgiven), so just crossing the trail doesn't count. Only tracks of type Run are included, not hikes, walks or rides.
    The rule is in `trail.js`
  - Stations show at every useful zoom. Bus stops within 1 km of the trail show from zoom 10, the others from zoom 13. Click a
    stop for its name and its straight-line distance to the trail
  - Signed out, or without the route set, it shows the stops and says what's missing
- **Tracks without a date** in the side menu (`undated.js`) lists every such track. Picking one shows it on the map; saving a date adds it
  to the totals and takes it off the list. It says when other tracks are already there from that day
- Fitness mode (the chart button in the side menu, `fitness.js`) opens a page over the map with figures for runs and rides,
  a weight log and a training calendar. The map waits unchanged underneath; the back button returns to it
  - Runs and rides share one page, told apart by their map colours: distance, number of outings, moving time and average pace (speed
    for rides) by week, month or year, as a chart and a table, with this week, month and year compared to earlier, and personal bests
  - The bar charts show runs and rides side by side, each on its own axis (runs left, rides right), so compare bar heights within a
    sport, not between them. Pace and speed have a line chart each
  - The Month and Year views can show everything since 2020 (`SINCE`) instead of one year or all years. One year by month has a pale
    bar behind each month with that calendar month's average since 2020; by week, it's the average week in that month. Only finished
    months and weeks count. The average per month over the whole span is given under every chart, and as dashed lines since 2020
  - With weights in the log, the bar charts also show them as a line along the top: the average of the entries in each week, month or year
  - Figures come only from the tracks in the app that have that sport's type. Route sets, deleted tracks and "Other tracks" aren't
    counted, and indoor sessions aren't stored here at all, so totals can be lower than in Suunto or Strava
  - Undated tracks are left out of all totals. Tracks without a moving time, trimmed ones, and ones whose time can't be right
    (averaging over 24 km/h for a run, 60 km/h for a ride) count toward distance and outings but not time or pace. The page says how many
  - Averages are total distance over total moving time. The fastest ones are for whole outings, not the best stretch within one
  - Weights are in kg, each saved with the date and time it was added (or another time chosen). Signed in, they're stored in `users/{uid}/weights`; signed out, only in the browser, and sent up at
    the next sign-in (if both have an entry for the same time, the one saved last stays). Signing out clears them from the page's storage, like
    places. Importing a backup only adds entries that aren't there
  - Training (`training.js`) is a 15-week calendar up to a trail race, in the style of Hal Higdon's plans: three runs, a heavy and a light
    lifting day, spinning and a rest day each week. The race and the distances are set at the top of the file. Runs on the map tick
    themselves; the rest is ticked by hand. A finished day is shaded in its colour. Runs show their distance and average pace. Ticks and the chosen order of the days are in `users/{uid}/settings/training`, and in the backup
- `scripts/stops_for_app.py`: makes `skane-stops.json`, the stations and bus stops in and around Skåne, from OpenStreetMap
  (through the Overpass service). The file is published with the app; run the script again now and then to refresh it
- `scripts/import_kmz.py`: converts a Google My Maps KMZ export to `private/adventure-places.json`, loaded with **Import JSON**
- `scripts/import_tracks.py`: collects tracks from a Google Fusion Tables Takeout and a Strava export into `private/`, with `private/track-review.html` for reviewing them on a map (template: `scripts/track_review.html`)
- `scripts/early_tracks_for_app.py`: turns `private/early-tracks.json` (or the review page's kept tracks) into `private/early-app-tracks.json` for import, leaving out Strava copies, fragments and drives
- `scripts/mytracks_for_app.py`: reads Google My Tracks KML/KMZ files (its Drive folder) and writes the recordings not already among the early or Strava tracks to `private/mytracks-app-tracks.json`, with a list in `private/mytracks-missing.txt`
- `scripts/fit_tracks_for_app.py`: reads a Google Takeout of Fit and writes the workouts started in the Fit app (and My Tracks recordings after its Drive folder) that aren't among the other tracks to `private/fit-app-tracks.json`, with a list in `private/fit-missing.txt`; Fit's own walk and ride detection is left out unless `--auto KM` is given
- `scripts/loose_tracks_for_app.py`: searches any folder of GPX, KML and KMZ files (old downloads, converted copies, My Maps exports) and writes the recordings not among the other tracks to `private/NAME-app-tracks.json` (`--name`, default `loose`)
- `scripts/review_app_tracks.py`: makes a review page for any of these import files (template: `scripts/app_track_review.html`) to keep, remove, rename, date and classify each track, then download the kept ones for import
- `scripts/strava_tracks_for_app.py`: turns a Strava account export into `private/strava-tracks.json`; import it while signed in to save the tracks to `users/{uid}/tracks`. Tracks show as lines or as a heatmap
- `scripts/suunto_tracks_for_app.py`: reads a Suunto data export (Account settings → Export data) and writes the workouts missing from `private/strava-tracks.json` to `private/suunto-tracks.json`, with a list in `private/suunto-missing.txt`; import it the same way
- `scripts/route_set_for_app.py`: turns trail GPX files (for example Skåneleden's) into a planning route set in `private/`; it shows as a dashed layer, unticked at first and left out of the heatmap
- **Import file** also reads a Geocaching "My Finds" download (zip or GPX), adding new finds with my log as notes, and filling in missing dates and notes on caches already here
- `trackfiles.js`, `sw.js`: workout files (FIT or GPX) exported from a watch app can be imported, dropped on the map, or shared to the installed app on Android, which the service worker receives

To run it locally, serve this folder over HTTP, for example `python3 -m http.server`.

Map data: [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, via [OpenFreeMap](https://openfreemap.org/). `skane-stops.json` is also OpenStreetMap data, under the [Open Database License](https://opendatacommons.org/licenses/odbl/).
