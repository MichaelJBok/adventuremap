// Fitness mode: figures for my runs and rides, worked out from the tracks on the map, and a private weight log.
// Nothing is estimated: a track without a date, or without a usable moving time, is left out of the figures that need it.
const FITNESS_VIEW_KEY = "adventuremap.fitnessView"; // the chosen tab, period and measure, on this device
const WEIGHTS_KEY = "adventuremap.weights"; // { owner, list, pending }, see the weight log below
const SPORTS = {
  Runs: { one: "run", many: "runs", pace: "Average pace", unit: "min/km", topSpeed: 24, bands: [5, 10, 21.1] },
  Rides: { one: "ride", many: "rides", pace: "Average speed", unit: "km/h", topSpeed: 60, bands: [20, 50, 100] },
}; // topSpeed, in km/h: a whole outing averaging more than this has a wrong moving time
const WEIGHT_COLOR = "#37474F"; // a grey, to stand apart from whatever colours the runs and rides have
const DAY = 86400000;
const SINCE = "2020"; // the first year of the longer view

let fitView = { tab: "Activity", period: "month", measure: "distance", range: "365", since: false, averages: true, weight: true, ...readJson(FITNESS_VIEW_KEY, {}) };
if (["Runs", "Rides"].includes(fitView.tab)) fitView.tab = "Activity"; // remembered from when each had a tab
let fitYear = null; // the year shown by week or month; null for the current one
let fitTableOpen = false;

// --- Dates, as "2026-12-28" text; day numbers count in UTC so summer time can't shift them ---
const dayNumber = (date) => Date.parse(`${date}T00:00:00Z`) / DAY;
const dateOf = (day) => new Date(day * DAY).toISOString().slice(0, 10);
const today = () => { const d = new Date(); return dateOf(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY); };
const mondayOf = (date) => { const n = dayNumber(date); return dateOf(n - (n + 3) % 7); }; // day 0 was a Thursday
const niceDate = (date, options = { day: "numeric", month: "short", year: "numeric" }) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });
const validDate = (date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && !isNaN(dayNumber(date)) && dateOf(dayNumber(date)) === date;

const PERIODS = {
  week: { name: "Week", key: mondayOf, next: (k) => dateOf(dayNumber(k) + 7), label: (k) => `Week from ${niceDate(k)}` },
  month: { name: "Month", key: (d) => d.slice(0, 7), next: (k) => dateOf(dayNumber(`${k}-01`) + 31).slice(0, 7),
    label: (k) => niceDate(`${k}-01`, { month: "long", year: "numeric" }) },
  year: { name: "Year", key: (d) => d.slice(0, 4), next: (k) => String(Number(k) + 1), label: (k) => k },
};

// The weeks (Monday to Sunday) or months of a year, or every year. A week belongs to the year its Thursday is in, so
// each week is whole and counted once.
function periodsOf(period, year, firstYear) {
  const { next } = PERIODS[period];
  let key = { week: mondayOf(`${year}-01-04`), month: `${year}-01`, year: String(firstYear) }[period];
  const end = { week: mondayOf(`${Number(year) + 1}-01-04`), month: `${Number(year) + 1}-01`, year: String(Number(year) + 1) }[period];
  const keys = [];
  for (; key < end; key = next(key)) keys.push(key);
  return keys;
}

// --- Figures ---
const kmh = (t) => t.distance / t.movingTime * 3.6;
const hasTime = (t) => t.movingTime > 0 && t.distance > 0;
const isTrimmed = (t) => !!t.originalPolylines; // trimming changes the distance but not the recorded time
const tooFast = (t) => hasTime(t) && !isTrimmed(t) && kmh(t) > SPORTS[t.kind.name].topSpeed;
const isTimed = (t) => hasTime(t) && !isTrimmed(t) && !tooFast(t);

const ofSport = (sport) => tracks.filter((t) => !t.plan && t.kind.name === sport);
const isDated = (t) => validDate(trackDate(t));

function addUp(list) {
  const sum = { n: list.length, metres: 0, timed: 0, timedMetres: 0, seconds: 0 };
  for (const t of list) {
    sum.metres += t.distance || 0;
    if (!isTimed(t)) continue;
    sum.timed++;
    sum.timedMetres += t.distance;
    sum.seconds += t.movingTime;
  }
  return sum;
}

function groupBy(list, period) {
  const groups = new Map();
  for (const t of list) {
    const key = PERIODS[period].key(trackDate(t));
    if (groups.has(key)) groups.get(key).push(t); else groups.set(key, [t]);
  }
  return groups;
}

const number = (n, digits = 0) => n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const kmText = (m) => `${number(m / 1000, m && m < 999500 ? 1 : 0)} km`;
const countText = (n, sport) => `${number(n)} ${n === 1 ? SPORTS[sport].one : SPORTS[sport].many}`;
const minSec = (seconds) => { const s = Math.round(seconds); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
function timeText(seconds) {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${number(Math.floor(minutes / 60))} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
}
// Seconds per km for runs, km/h for rides; the total distance over the total time, so long outings weigh more.
const rateOf = (sum, sport) => !sum.seconds ? null
  : sport === "Rides" ? sum.timedMetres / sum.seconds * 3.6 : sum.seconds / (sum.timedMetres / 1000);
const rateText = (rate, sport) => rate === null ? "–" : sport === "Rides" ? `${rate.toFixed(1)} km/h` : `${minSec(rate)} min/km`;

const MEASURES = {
  distance: { name: () => "Distance", value: (s) => s.metres / 1000, text: (v) => kmText(v * 1000), unit: () => "km", steps: null },
  count: { name: () => "Outings", value: (s) => s.n, text: (v, sport) => v % 1 ? `${number(v, 1)} ${SPORTS[sport].many}` : countText(v, sport), unit: () => "outings", steps: null, whole: true },
  time: { name: () => "Moving time", value: (s) => s.seconds / 3600, text: (v) => timeText(v * 3600), unit: () => "hours", steps: null },
  rate: { name: () => "Pace and speed", value: rateOf, text: rateText, unit: (sport) => SPORTS[sport].unit },
};

// --- Entering and leaving ---
$("fitnessBtn").onclick = () => setFitnessMode(!fitnessMode);

function setFitnessMode(on, fromHistory = false) {
  if (on === fitnessMode) return;
  closeStylePanel();
  setPlacing(false);
  fitnessMode = on;
  writeJson(FITNESS_MODE_KEY, on);
  showFitness();
  // As with the other modes, the back gesture leaves it.
  if (on && !fromHistory) history.pushState({ trail: trailMode, fitness: true }, "");
  if (!on && !fromHistory && history.state?.fitness) history.back();
}

function showFitness() {
  $("app").classList.toggle("fitness-mode", fitnessMode);
  $("fitness").hidden = !fitnessMode;
  const button = $("fitnessBtn");
  button.classList.toggle("active", fitnessMode);
  button.setAttribute("aria-pressed", String(fitnessMode));
  button.title = fitnessMode ? "Leave fitness mode" : "Fitness mode";
  if (!fitnessMode) return;
  if (!$("fitBody")) {
    $("fitness").innerHTML = `<div class="fit-head"><button type="button" id="fitBack">← Map</button><h1>Fitness</h1>
      <div class="seg" role="group" aria-label="Show">${[["Activity", "Runs and rides"], ["Weight", "Weight"], ["Training", "Training"]].map(([t, name]) => `<button type="button" data-tab="${t}">${name}</button>`).join("")}</div></div>
      <div id="fitBody"></div>`;
    $("fitBack").onclick = () => setFitnessMode(false);
    $("fitness").querySelectorAll("[data-tab]").forEach((b) => { b.onclick = () => { setFitView({ tab: b.dataset.tab }); $("fitness").scrollTop = 0; }; });
  }
  showFitTab();
}

function setFitView(change) {
  fitView = { ...fitView, ...change };
  writeJson(FITNESS_VIEW_KEY, fitView);
  if (change.tab) showFitTab(); else renderFitness();
}

function showFitTab() {
  $("fitness").querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === fitView.tab)));
  if (fitView.tab === "Weight") buildWeights(); else { $("fitBody").innerHTML = ""; renderFitness(); }
}

// Called whenever the tracks change, and after a choice on the page.
function renderFitness() {
  if (!fitnessMode || !$("fitBody")) return;
  if (fitView.tab === "Weight") { renderWeights(); return; }
  const page = $("fitness"), scroll = page.scrollTop, focused = document.activeElement?.dataset?.f;
  if (fitView.tab === "Training") renderTraining(); else renderStats();
  page.scrollTop = scroll;
  if (focused) page.querySelector(`[data-f="${focused}"]`)?.focus({ preventScroll: true });
}

const segmented = (name, options, chosen) => `<div class="seg" role="group" aria-label="${name}">${options.map(([value, text]) =>
  `<button type="button" data-f="${name}-${value}" data-${name}="${value}" aria-pressed="${value === chosen}">${text}</button>`).join("")}</div>`;

// --- Runs and rides ---
const BOTH = Object.keys(SPORTS);
const swatch = (color) => `<i class="swatch" style="background:${esc(color)}"></i>`;

function renderStats() {
  const now = today(), thisYear = now.slice(0, 4);
  const sports = BOTH.map((sport) => {
    const all = ofSport(sport), dated = all.filter(isDated);
    return { sport, all, dated, dates: dated.map(trackDate).sort() };
  });
  if (!sports.some((s) => s.all.length)) {
    $("fitBody").innerHTML = `<p role="status">${cloud
      ? (knownTrackIds.size ? "No runs or rides among your tracks yet." : "Loading your tracks…")
      : "Sign in on the map's side menu to see your runs and rides."}</p>`;
    return;
  }
  const { period, measure } = fitView;
  const paired = measure !== "rate"; // pace and speed get a line chart each, as they run opposite ways
  const dates = sports.flatMap((s) => s.dates).sort();
  const firstYear = dates[0]?.slice(0, 4) ?? thisYear;
  const lastYear = dates.at(-1) > now ? dates.at(-1).slice(0, 4) : thisYear;
  const year = period === "year" || !fitYear ? thisYear : fitYear < firstYear ? firstYear : fitYear;
  const since = fitView.since && period !== "week"; // that many weeks wouldn't fit
  const from = firstYear > SINCE ? firstYear : SINCE;
  const keys = period === "year" ? periodsOf(period, lastYear, since ? from : firstYear)
    : since ? periodsOf("year", lastYear, from).flatMap((y) => periodsOf(period, y)) : periodsOf(period, year);
  const charted = sports.map(({ sport, dated, dates }) => {
    const groups = groupBy(dated, period);
    return { sport, groups, byMonth: groupBy(dated, "month"), first: dates[0], rows: keys.map((key) => ({ key, sum: addUp(groups.get(key) ?? []) })),
      shown: addUp(keys.flatMap((k) => groups.get(k) ?? [])) };
  });
  const m = MEASURES[measure];

  $("fitBody").innerHTML = `<div class="tiles both">${summaryTiles(sports, now)}</div>
    <div class="fit-tools">
      ${segmented("period", Object.entries(PERIODS).map(([k, p]) => [k, p.name]), period)}
      ${period === "week" ? "" : segmented("since", [["no", period === "year" ? "All years" : "One year"], ["yes", `Since ${SINCE}`]], since ? "yes" : "no")}
      ${period === "year" || since ? "" : `<span class="step"><button type="button" data-f="back" data-step="-1" aria-label="Previous year"${year <= firstYear ? " disabled" : ""}>‹</button>
        <span>${year}</span><button type="button" data-f="forward" data-step="1" aria-label="Next year"${year >= lastYear ? " disabled" : ""}>›</button></span>`}
      <select data-f="measure" id="fitMeasure" aria-label="Figure to show">${Object.entries(MEASURES).map(([k, x]) =>
        `<option value="${k}"${k === measure ? " selected" : ""}>${x.name()}</option>`).join("")}</select>
    </div>
    <div class="card">
      <div><b>Runs and rides: ${m.name().toLowerCase()} by ${period}, ${since ? `since ${SINCE}` : period === "year" ? "all years" : year}</b></div>
      ${charted.map(shownNote).join("")}
      <div class="chart" id="fitChart"></div>
      <div class="switches">${paired && period !== "year" ? `<label class="avg-switch"><input type="checkbox" id="fitAverages" data-f="averages"${fitView.averages ? " checked" : ""}> Show averages</label>` : ""}
        ${paired && weightLog().length ? `<label class="avg-switch"><input type="checkbox" id="fitWeight" data-f="weight"${fitView.weight ? " checked" : ""}> Show weight</label>` : ""}</div>
      ${period === "week" ? `<div class="fit-note">Whole weeks, Monday to Sunday, so the first and last can include days from the neighbouring year.</div>` : ""}
    </div>
    <details id="fitTable"${fitTableOpen ? " open" : ""}><summary>Show as a table</summary>${tableHtml(charted, keys)}</details>
    <h2>Personal bests</h2><div class="halves">${sports.map((s) => `<section><h3>${swatch(sportColor(s.sport))}${s.sport}</h3>
      <ul class="bests">${bestsHtml(s) || `<li><span>No ${SPORTS[s.sport].many} yet</span></li>`}</ul></section>`).join("")}</div>
    <h2>What this is based on</h2><ul class="fit-basis">${basisHtml(sports)}</ul>`;

  drawPeriodChart(charted, now, year);
  const body = $("fitBody");
  body.querySelectorAll("[data-period]").forEach((b) => { b.onclick = () => setFitView({ period: b.dataset.period }); });
  body.querySelectorAll("[data-step]").forEach((b) => { b.onclick = () => { fitYear = String(Number(year) + Number(b.dataset.step)); renderFitness(); }; });
  body.querySelectorAll("[data-since]").forEach((b) => { b.onclick = () => setFitView({ since: b.dataset.since === "yes" }); });
  if ($("fitAverages")) $("fitAverages").onchange = () => setFitView({ averages: $("fitAverages").checked });
  if ($("fitWeight")) $("fitWeight").onchange = () => setFitView({ weight: $("fitWeight").checked });
  $("fitMeasure").onchange = () => setFitView({ measure: $("fitMeasure").value });
  $("fitTable").ontoggle = () => { fitTableOpen = $("fitTable").open; };
  body.querySelectorAll("[data-undated]").forEach((b) => { b.onclick = openUndated; });
  body.querySelectorAll("[data-track]").forEach((b) => { b.onclick = () => {
    const t = tracks.find((x) => x.id === b.dataset.track);
    if (!t) return;
    setFitnessMode(false);
    showTrack(t, fitTrack(t));
  }; });
}

// The totals behind the chart, for one sport.
const shownNote = ({ sport, shown }) => `<div class="fit-note">${swatch(sportColor(sport))}${countText(shown.n, sport)} · ${kmText(shown.metres)}${shown.timed ? ` · ${timeText(shown.seconds)} moving · ${rateText(rateOf(shown, sport), sport)}` : ""}${shown.n && !shown.timed ? " · no usable moving time" : shown.timed < shown.n ? ` (time and ${sport === "Rides" ? "speed" : "pace"} from ${number(shown.timed)} of them)` : ""}</div>`;

function tableHtml(charted, keys) {
  const { period } = fitView;
  const cells = (sum, sport) => {
    if (!sum.n) return `<td></td><td></td><td></td><td></td>`;
    const some = sum.timed && sum.timed < sum.n ? "*" : "";
    return `<td>${kmText(sum.metres).replace(" km", "")}</td><td>${number(sum.n)}</td><td>${sum.timed ? minSec(sum.seconds / 60) + some : "–"}</td>
      <td>${rateText(rateOf(sum, sport), sport).replace(` ${SPORTS[sport].unit}`, "")}${some}</td>`;
  };
  const body = keys.map((key, i) => ({ key, sums: charted.map((c) => c.rows[i].sum) })).filter((r) => r.sums.some((sum) => sum.n)).reverse();
  return `<div class="table-scroll"><table class="fit-table"><thead>
      <tr><th></th>${charted.map((c) => `<th colspan="4" class="sport">${swatch(sportColor(c.sport))}${c.sport}</th>`).join("")}</tr>
      <tr><th>${PERIODS[period].name}</th>${charted.map((c) => `<th>km</th><th>Outings</th><th>Time, h:min</th><th>${SPORTS[c.sport].unit}</th>`).join("")}</tr></thead>
    <tbody>${body.map(({ key, sums }) => `<tr><td>${period === "week" ? niceDate(key) : PERIODS[period].label(key)}</td>${sums.map((sum, i) => cells(sum, charted[i].sport)).join("")}</tr>`).join("")}</tbody></table></div>
    ${body.some((r) => r.sums.some((sum) => sum.timed && sum.timed < sum.n)) ? `<p class="fit-note">* From only some of the outings; the others have no usable moving time.</p>` : ""}`;
}

// This week, month and year, each with runs and rides in their own colours.
function summaryTiles(sports, now) {
  const between = (list, from, to) => addUp(list.filter((t) => trackDate(t) >= from && trackDate(t) <= to));
  const week = mondayOf(now), month = now.slice(0, 7);
  const lastMonth = dateOf(dayNumber(`${month}-01`) - 1).slice(0, 7);
  const before = `${Number(now.slice(0, 4)) - 1}`;
  return [
    ["This week", [week, now], "Last week", [dateOf(dayNumber(week) - 7), dateOf(dayNumber(week) - 1)]],
    ["This month", [`${month}-01`, now], "Last month", [`${lastMonth}-01`, `${lastMonth}-31`]],
    ["This year", [`${now.slice(0, 4)}-01-01`, now], `By this date in ${before}`, [`${before}-01-01`, `${before}${now.slice(4)}`]],
  ].map(([name, span, earlier, earlierSpan]) => `<div class="card"><small>${name}</small><div class="sums">${sports.map(({ sport, dated }) => {
    const sum = between(dated, ...span);
    return `<div class="sum" style="--c:${esc(sportColor(sport))}"><strong>${kmText(sum.metres)}</strong>
      <small>${countText(sum.n, sport)}${sum.timed ? ` · ${rateText(rateOf(sum, sport), sport)}` : ""}</small>
      <small>${earlier} ${kmText(between(dated, ...earlierSpan).metres)}</small></div>`;
  }).join("")}</div></div>`).join("");
}

const trackLink = (t) => `<button type="button" class="link" data-track="${esc(t.id)}">${esc(t.name || "Untitled")}</button>, ${isDated(t) ? niceDate(trackDate(t)) : "date unknown"}`;

function bestsHtml({ sport, all, dated }) {
  const words = SPORTS[sport];
  const top = (list, score) => list.reduce((best, x) => best === null || score(x) > score(best) ? x : best, null);
  const row = (name, value, detail) => `<li><span>${name}</span><strong>${value}</strong><small>${detail}</small></li>`;
  const timed = all.filter(isTimed);
  const out = [];
  const longest = top(all, (t) => t.distance || 0);
  if (longest) out.push(row(`Longest ${words.one}`, kmText(longest.distance || 0), trackLink(longest)));
  const slowest = top(timed, (t) => t.movingTime);
  if (slowest) out.push(row("Longest moving time", timeText(slowest.movingTime), `${trackLink(slowest)} · ${kmText(slowest.distance)}`));
  for (const km of words.bands) {
    const best = top(timed.filter((t) => t.distance >= km * 1000), kmh);
    if (best) out.push(row(`Fastest ${sport === "Rides" ? "speed" : "pace"}, ${km} km or more`,
      rateText(rateOf(addUp([best]), sport), sport), `${trackLink(best)} · ${kmText(best.distance)}`));
  }
  for (const [period, p] of Object.entries(PERIODS)) {
    const best = top([...groupBy(dated, period)].map(([key, list]) => ({ key, ...addUp(list) })), (x) => x.metres);
    if (best) out.push(row(`Biggest ${period}`, kmText(best.metres), `${p.label(best.key)} · ${countText(best.n, sport)}`));
  }
  return out.join("");
}

function basisHtml(sports) {
  const are = (n, one, many) => `${number(n)} ${n === 1 ? one : many}`;
  const others = tracks.filter((t) => !t.plan && t.kind === TRACK_KINDS.at(-1)).length;
  const own = ({ sport, all, dated, dates }) => {
    const words = SPORTS[sport], rate = sport === "Rides" ? "speed" : "pace";
    const undated = all.length - dated.length;
    const noTime = all.filter((t) => !hasTime(t)).length, trimmed = all.filter((t) => hasTime(t) && isTrimmed(t)).length;
    const wrong = all.filter(tooFast);
    return [
      dated.length && `${countText(dated.length, sport)} with a date, from ${niceDate(dates[0])} to ${niceDate(dates.at(-1))}.`,
      undated && `${are(undated, `${words.one} without a date is`, `${words.many} without a date are`)} left out of every total, and can only appear as a longest or fastest ${words.one}. <button type="button" class="link" data-undated>Add dates</button>`,
      noTime && `${are(noTime, `${words.one} has`, `${words.many} have`)} no moving time: counted in distance and outings, but not in time or ${rate}.`,
      trimmed && `${are(trimmed, `${words.one} was`, `${words.many} were`)} trimmed, which changes the distance but not the recorded time, so ${trimmed === 1 ? "it's" : "they're"} left out of time and ${rate} too.`,
      wrong.length && `Left out of time and ${rate} because the recorded time can't be right (averaging over ${words.topSpeed} km/h): ${wrong.slice(0, 5).map((t) => `${trackLink(t)} (${Math.round(kmh(t))} km/h)`).join("; ")}${wrong.length > 5 ? ` and ${wrong.length - 5} more` : ""}.`,
    ];
  };
  return [
    ...sports.flatMap(own),
    `Only outings with a route are kept here. Indoor sessions, and any workout never added, are missing, so totals can be lower than in Suunto or Strava.`,
    `Average pace and speed are total distance and total moving time combined. The fastest ones are averages over a whole outing, not the best stretch within one.`,
    others && `${are(others, "track", "tracks")} under “Other tracks” ${others === 1 ? "isn't" : "aren't"} counted. If one is a run or a ride, click it on the map and set its type with Edit.`,
  ].filter(Boolean).map((text) => `<li>${text}</li>`).join("");
}

// --- Charts ---
const sportColor = (sport) => kindColor(TRACK_KINDS.find((k) => k.name === sport));

// `charted` has the figures of each sport to draw, for the same periods: both for the bars, one for pace or speed.
function drawPeriodChart(charted, now, year) {
  const { period, measure } = fitView, p = PERIODS[period], m = MEASURES[measure];
  const current = p.key(now), { rows } = charted[0], n = rows.length;
  const title = (key) => p.label(key) + (key === current ? ", so far" : "");
  const ticks = rows.flatMap(({ key }, i) => {
    if (period === "month" && n > 12) return key.endsWith("-01") ? [{ x: (i + 0.5) / n, text: key.slice(0, 4), short: `’${key.slice(2, 4)}` }] : []; // under each January
    if (period === "year") return [{ x: (i + 0.5) / n, text: key, short: `’${key.slice(2)}` }];
    if (period === "month") { const text = niceDate(`${key}-01`, { month: "short" }); return [{ x: (i + 0.5) / n, text, short: text[0] }]; }
    // The month's name goes under the first week that starts in it.
    if (i && key.slice(0, 7) === rows[i - 1].key.slice(0, 7) || !i && key.slice(5, 7) === "12") return [];
    const text = niceDate(key, { month: "short" });
    return [{ x: (i + 0.5) / n, text, short: text[0] }];
  });
  const empty = `Nothing to show for ${period === "year" || n > 53 ? "these years" : "this year"}.`;
  if (measure === "rate") {
    $("fitChart").innerHTML = charted.map(({ sport }) => `<div class="axis-names"><span>${swatch(sportColor(sport))}${sport}: ${SPORTS[sport].pace.toLowerCase()}, ${m.unit(sport)}${sport === "Runs" ? " (faster is higher)" : ""}</span></div><div class="chart"></div>`).join("");
    const boxes = $("fitChart").querySelectorAll(".chart");
    charted.forEach(({ sport, rows }, s) => drawChart(boxes[s], { points: rows.map(({ key, sum }, i) => ({ x: (i + 0.5) / n, value: m.value(sum, sport), title: title(key) })), ticks,
      empty: empty.replace("Nothing", `No ${SPORTS[sport].many}`), color: sportColor(sport), text: (v) => m.text(v, sport), axis: sport === "Runs" ? minSec : axisNumber,
      seconds: sport === "Runs", name: `${SPORTS[sport].pace} by ${period}` }));
    return;
  }
  // Averages are per month in every view: only whole months since the sport's first outing, quiet ones included.
  const text = (v, sport) => m.whole ? number(v, v % 1 ? 1 : 0) : m.text(v, sport); // the sport's name is beside it already
  const monthly = ({ sport, first, byMonth }, months) => {
    const done = months.filter((k) => first && k < now.slice(0, 7) && k >= first.slice(0, 7));
    return done.length > 1 ? m.value(addUp(done.flatMap((k) => byMonth.get(k) ?? [])), sport) / done.length : null;
  };
  const monthsOf = (y) => periodsOf("month", y);
  const months = period === "month" ? rows.map((r) => r.key) : period === "week" ? monthsOf(year) : rows.flatMap((r) => monthsOf(r.key));
  // One line for the whole span in the longer monthly view. A year by month or week shows each calendar month's own average instead.
  const averages = charted.map((c) => monthly(c, months)), lines = fitView.averages && period === "month" && n > 12;
  const seasonal = fitView.averages && period !== "year" && !lines;
  const seasonOf = (key) => (period === "week" ? dateOf(dayNumber(key) + 3) : key).slice(5, 7); // a week's month is its Thursday's
  // What each calendar month (or a week in it) has come to on average since SINCE, from whole periods only.
  const usual = ({ sport, first, groups }) => {
    const seasons = new Map();
    for (const y of periodsOf("year", now.slice(0, 4), SINCE)) for (const key of periodsOf(period, y)) {
      if (!first || key >= current || key < p.key(first)) continue;
      const s = seasons.get(seasonOf(key)) ?? { n: 0, list: [] };
      s.n++;
      s.list.push(...(groups.get(key) ?? []));
      seasons.set(seasonOf(key), s);
    }
    const values = new Map([...seasons].map(([month, s]) => [month, m.value(addUp(s.list), sport) / s.n]));
    return rows.map((r) => values.get(seasonOf(r.key)) ?? 0);
  };
  const said = charted.flatMap(({ sport }, i) => averages[i] === null ? [] : [`${sport.toLowerCase()} ${text(averages[i], sport)}`]);
  const weighed = new Map(); // the entries of each period
  if (fitView.weight) for (const w of weightLog()) weighed.set(p.key(w.date), [...(weighed.get(p.key(w.date)) ?? []), w.kg]);
  const kilos = rows.map(({ key }) => { const list = weighed.get(key); return list ? list.reduce((sum, kg) => sum + kg, 0) / list.length : null; });
  const notes = [seasonal && `Pale bars: ${period === "week" ? "average week in that month" : "average for that month"} since ${SINCE}`, said.length && `${lines ? "Dashed lines: average" : "Average"} per full month${n > 12 && period === "month" || period === "year" ? "" : ` in ${year}`}, ${said.join(" · ")}`,
    kilos.some((kg) => kg !== null) ? `Weight: average of the entries in each ${period}` : weighed.size && "No weight entries in this period"];
  drawBars($("fitChart"), { weights: kilos.some((kg) => kg !== null) ? kilos : null, ticks, empty, whole: m.whole, name: `Runs and rides: ${m.name().toLowerCase()} by ${period}`,
    points: rows.map(({ key }, i) => ({ x: (i + 0.5) / n, title: title(key), future: key > current && charted.every((c) => !c.rows[i].sum.n) })),
    series: charted.map(({ sport, rows }, i) => ({ average: lines ? averages[i] : null, usual: seasonal ? usual(charted[i]) : null,
      aside: seasonal ? usual(charted[i]).map((v) => v ? `, average ${text(v, sport)}` : "") : period === "year" ? rows.map((r) => { const v = monthly(charted[i], monthsOf(r.key)); return v ? `, ${text(v, sport)} a month` : ""; }) : null, name: sport, color: sportColor(sport), unit: m.unit(sport), values: rows.map((r) => m.value(r.sum, sport)), text: (v) => text(v, sport) })),
    note: notes.filter(Boolean).join(". ") });
}

const axisNumber = (v) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });

// Round steps for about four gridlines. `seconds` steps suit pace.
function axisStep(span, { seconds }) {
  const rough = span / 4 || 1;
  if (seconds) return [5, 10, 15, 30, 60, 120, 300, 600].find((s) => s >= rough) ?? 1200;
  const power = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 5, 10].find((s) => s * power >= rough * 0.999) * power;
}

// Two series as pairs of bars, each with its own axis from zero: the first on the left, the second on the right. Both axes
// have four steps, so they share the gridlines. `weights`, if given, is a line in a band of its own along the top.
const BAR_STEPS = 4;
function drawBars(box, { points, series, weights, ticks, whole, note, empty, name }) {
  if (!series.some((s) => s.values.some((v) => v > 0))) { box.innerHTML = `<p class="fit-note">${empty}</p>`; return; }
  const band = weights ? 84 : 0; // height kept for the weights
  const width = Math.max(260, box.clientWidth), height = (width < 500 ? 200 : 260) + band;
  const left = 40, right = 40, top = 8 + band, bottom = 22, plot = width - left - right, base = height - bottom;
  const X = (x) => left + x * plot;
  const steps = series.map(({ values, usual }) => {
    const rough = Math.max(...values, ...(usual ?? [])) / BAR_STEPS || 1, power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s * power >= rough * 0.999) * power;
    return whole ? Math.ceil(step - 1e-9) : step;
  });
  let svg = "";
  for (let i = 0; i <= BAR_STEPS; i++) {
    const y = Math.round(base - i / BAR_STEPS * (base - top)) + 0.5;
    svg += `<line x1="${left}" x2="${width - right}" y1="${y}" y2="${y}" stroke="var(--border)"/>`
      + steps.map((step, s) => `<text x="${s ? width - right + 6 : left - 6}" y="${y + 4}" text-anchor="${s ? "start" : "end"}">${axisNumber(Number((i * step).toFixed(6)))}</text>`).join("");
  }
  svg += tickText(ticks, X, plot, height);
  if (weights) svg += weightLine(weights.map((kg, i) => ({ x: X(points[i].x), kg })).filter((w) => w.kg !== null), left, width - right, 8, band - 14);
  // The averages, faint and drawn first so the bars cover them.
  series.forEach(({ average, color }, s) => {
    if (!average) return;
    const y = base - average / (steps[s] * BAR_STEPS) * (base - top);
    svg += `<line class="average" x1="${left}" x2="${width - right}" y1="${y}" y2="${y}" stroke="${esc(color)}" stroke-opacity="0.85" stroke-dasharray="4 4"/>`;
  });
  const slot = plot / points.length, gap = slot > 12 ? 2 : 0.5, room = Math.max(1, Math.min(24, (slot * (series[0].usual ? 0.9 : 0.8) - gap) / 2));
  const w = series[0].usual ? Math.max(1, room * 0.6) : room; // narrower in front of the pale bars, which fill the room
  const drawAll = (list, s, w, look) => list.forEach((value, i) => {
    if (!value) return;
    const x = X(points[i].x) + (s ? 1 : -1) * (gap + room) / 2 - w / 2, y = Math.min(base - value / (steps[s] * BAR_STEPS) * (base - top), base - 1), r = Math.min(4, w / 2, base - y);
    svg += `<path ${look(i)} d="M${x} ${base}V${y + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${base}z"/>`;
  });
  series.forEach(({ usual, color }, s) => { if (usual) drawAll(usual, s, room, () => `class="usual" fill="${esc(color)}" fill-opacity="0.25"`); });
  series.forEach(({ values, color }, s) => drawAll(values, s, w, (i) => `data-i="${i}" fill="${esc(color)}"`));
  box.innerHTML = `<div class="axis-names">${weights ? `<span class="whole">${swatch(WEIGHT_COLOR)}Weight, kg (line at the top)</span>` : ""}${series.map((s, i) => `<span>${swatch(s.color)}${s.name}, ${s.unit} (${i ? "right" : "left"} axis)</span>`).join("")}</div>
    <div class="plot">${chartSvg(width, height, svg, `${name}. ${points.length} periods, from ${points[0].title} to ${points.at(-1).title}.`)}
    <div class="chart-tip" role="status" hidden></div></div>${note ? `<div class="fit-note">${esc(note)}</div>` : ""}`;
  const plotBox = box.querySelector(".plot");
  readChart(plotBox, { points, width, left, right, beside: room + 8, skip: (p) => p.future && !series.some((s) => s.usual), show: (i, tip) => {
    plotBox.querySelectorAll("path[data-i]").forEach((b) => { b.style.opacity = i >= 0 && Number(b.dataset.i) !== i ? 0.45 : ""; });
    if (i >= 0) tip.innerHTML = series.map((s) => `<strong>${swatch(s.color)}${s.name}: ${s.values[i] ? esc(s.text(s.values[i])) : points[i].future ? "–" : "none"}${s.aside?.[i] ? `<span>${esc(s.aside[i])}</span>` : ""}</strong>`).join("")
      + (weights && weights[i] !== null ? `<strong>${swatch(WEIGHT_COLOR)}Weight: ${kgText(weights[i])}</strong>` : "") + esc(points[i].title);
  } });
}

// Weights between two heights, with about two gridlines. The line joins the periods that have entries, each marked by a dot.
function weightLine(known, left, right, top, bottom) {
  let low = Math.min(...known.map((w) => w.kg)), high = Math.max(...known.map((w) => w.kg));
  if (high - low < 1) { const mid = (low + high) / 2; low = mid - 0.5; high = mid + 0.5; } // so tiny changes don't look big
  const step = axisStep((high - low) * 2, {});
  low = Math.floor(low / step + 1e-9) * step;
  high = Math.ceil(high / step - 1e-9) * step;
  const Y = (kg) => bottom - (kg - low) / (high - low) * (bottom - top);
  let svg = "";
  for (let i = 0; low + i * step <= high + step / 1000; i++) {
    const y = Math.round(Y(low + i * step)) + 0.5;
    svg += `<line x1="${left}" x2="${right}" y1="${y}" y2="${y}" stroke="var(--border)"/><text x="${left - 6}" y="${y + 4}" text-anchor="end">${axisNumber(Number((low + i * step).toFixed(6)))}</text>`;
  }
  const r = known.length > 30 ? 2 : 4, edge = known.length > 30 ? 0 : 2;
  return `<g class="weights">${svg}<path d="M${known.map((w) => `${w.x.toFixed(1)} ${Y(w.kg).toFixed(1)}`).join("L")}" fill="none" stroke="${WEIGHT_COLOR}" stroke-width="2" stroke-linejoin="round"/>
    ${known.map((w) => `<circle cx="${w.x}" cy="${Y(w.kg)}" r="${r}" fill="${WEIGHT_COLOR}" stroke="#fff" stroke-width="${edge}"/>`).join("")}</g>`;
}

function tickText(ticks, X, plot, height) {
  const room = plot / Math.max(1, ticks.length), roomy = room > 40;
  const every = !roomy && ticks.some((t) => t.short.length * 7 + 4 > room) ? 2 : 1; // every second label, the last one included
  return ticks.filter((t, i) => (ticks.length - 1 - i) % every === 0).map((t) =>
    `<text x="${X(t.x)}" y="${height - 5}" text-anchor="${t.anchor ?? "middle"}">${esc(roomy ? t.text : t.short)}</text>`).join("");
}

const chartSvg = (width, height, content, label) => `<svg viewBox="0 0 ${width} ${height}" height="${height}" tabindex="0" role="img"
    aria-label="${esc(`${label} Use the arrow keys to read each one.`)}">${content}</svg>`;

// One series, as a line. Points have x from 0 to 1, a value (null for none) and a title.
function drawChart(box, options) {
  const { points, ticks, color, text, axis, seconds, empty, name } = options;
  const known = points.filter((p) => p.value !== null);
  if (!known.length) { box.innerHTML = `<p class="fit-note">${empty}</p>`; return; }
  const width = Math.max(260, box.clientWidth), height = width < 500 ? 200 : 260;
  const left = 40, right = 10, top = 22, bottom = 22;
  const values = known.map((p) => p.value);
  let low = Math.min(...values), high = Math.max(...values);
  if (high === low) { const pad = seconds ? 15 : 1; low -= pad; high += pad; }
  const step = axisStep(high - low, options);
  low = Math.floor(low / step + 1e-9) * step;
  high = Math.ceil(high / step - 1e-9) * step;
  const X = (x) => left + x * (width - left - right);
  const Y = (v) => { const f = (v - low) / (high - low); return top + (seconds ? f : 1 - f) * (height - top - bottom); }; // a lower pace is faster, so it goes up
  let svg = "";
  for (let i = 0; low + i * step <= high + step / 1000; i++) {
    const v = low + i * step, y = Math.round(Y(v)) + 0.5;
    svg += `<line x1="${left}" x2="${width - right}" y1="${y}" y2="${y}" stroke="var(--border)"/><text x="${left - 6}" y="${y + 4}" text-anchor="end">${axis(Number(v.toFixed(6)))}</text>`;
  }
  svg += tickText(ticks, X, width - left - right, height);
  const best = known.reduce((a, b) => (seconds ? b.value < a.value : b.value > a.value) ? b : a);
  let d = "", pen = false;
  for (const p of points) {
    if (p.value === null) { pen = false; continue; }
    d += `${pen ? "L" : "M"}${X(p.x).toFixed(1)} ${Y(p.value).toFixed(1)}`;
    pen = true;
  }
  svg += `<path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  const alone = (i) => (points[i - 1]?.value ?? null) === null && (points[i + 1]?.value ?? null) === null; // no line would show it
  for (const [i, p] of points.entries()) if (p.value !== null && (known.length <= 60 || alone(i))) svg += `<circle cx="${X(p.x)}" cy="${Y(p.value)}" r="4" fill="${esc(color)}" stroke="#fff" stroke-width="2"/>`;
  const label = (x, y, words, anchor) => `<text x="${x}" y="${y}" text-anchor="${anchor}" style="fill:var(--fg);font-weight:600" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(words)}</text>`;
  if (options.markLast) { // its value is on the page already
    const end = known.at(-1);
    svg += `<circle cx="${X(end.x)}" cy="${Y(end.value)}" r="5" fill="${esc(color)}" stroke="#fff" stroke-width="2"/>`;
  } else {
    const lx = X(best.x), anchor = lx > width - 60 ? "end" : lx < left + 40 ? "start" : "middle";
    svg += label(anchor === "end" ? width - right : lx, Y(best.value) - 9, text(best.value), anchor);
  }
  svg += `<line class="cross" y1="${top}" y2="${height - bottom}" stroke="var(--muted)" visibility="hidden"/>`;
  box.innerHTML = `${chartSvg(width, height, svg, `${name}. ${known.length} points, from ${known[0].title} to ${known.at(-1).title}.`)}
    <div class="chart-tip" role="status" hidden></div>`;
  const cross = box.querySelector(".cross");
  readChart(box, { points, width, left, right, skip: (p) => p.value === null, show: (i, tip) => {
    cross.setAttribute("visibility", i < 0 ? "hidden" : "visible");
    if (i < 0) return;
    const p = points[i], x = X(p.x);
    cross.setAttribute("x1", x); cross.setAttribute("x2", x);
    const value = document.createElement("strong");
    value.textContent = text(p.value);
    tip.replaceChildren(value, p.title);
  } });
}

// Reading a chart by pointer, tap or arrow keys. `show(i, tip)` fills the tip for point i, or clears up for -1. `beside` puts the
// tip that far to the side of the point, so it doesn't hide the bars it describes.
function readChart(box, { points, width, left, right, beside, skip, show: fill }) {
  const el = box.querySelector("svg"), tip = box.querySelector(".chart-tip");
  let at = -1;
  const show = (i) => {
    at = i;
    tip.hidden = i < 0;
    fill(i, tip);
    if (i < 0) return;
    const x = left + points[i].x * (width - left - right);
    const wide = tip.offsetWidth, start = !beside ? x - wide / 2 : x > width / 2 ? x - beside - wide : x + beside;
    tip.style.left = `${Math.max(0, Math.min(width - wide, start))}px`;
  };
  el.onpointermove = el.onpointerdown = (e) => {
    const r = el.getBoundingClientRect(), x = ((e.clientX - r.left) * width / r.width - left) / (width - left - right);
    let i = -1;
    points.forEach((p, j) => { if (!skip(p) && (i < 0 || Math.abs(p.x - x) < Math.abs(points[i].x - x))) i = j; });
    show(i);
  };
  el.onpointerleave = (e) => { if (e.pointerType === "mouse") show(-1); }; // after a tap the figure stays
  el.onblur = () => show(-1);
  el.onkeydown = (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.key === "Escape") show(-1);
    if (!move) return;
    e.preventDefault();
    let i = at < 0 ? (move > 0 ? -1 : points.length) : at;
    do i += move; while (points[i] && skip(points[i]));
    if (points[i]) show(i);
  };
}

let fitWidth = 0;
new ResizeObserver(() => {
  const width = $("fitness").clientWidth;
  if (!fitnessMode || width === fitWidth) return;
  fitWidth = width;
  renderFitness();
}).observe($("fitness"));

// --- Weight log ---
// `list` is the copy of what the account holds, for `owner`. `pending` holds what the account hasn't confirmed yet:
// entries (or removals, marked deleted) made signed out, offline or just now. An entry's id
// is its date and time, or just the date where the time isn't known.
const readWeights = () => ({ owner: "", list: [], pending: [], ...readJson(WEIGHTS_KEY, {}) });
let weights = readWeights();
let sendWeights = null; // set while signed in
let weightsLoaded = false; // the account's own copy has arrived, so what's pending can be compared with it
let sendingWeights = false;
let weightError = "";
let weightEditing = null; // the entry being changed
let weightsShown = 30;

function weightLog() {
  const byId = new Map(weights.list.map((w) => [w.id, w]));
  for (const w of weights.pending) if (!(byId.get(w.id)?.savedAt > w.savedAt)) byId.set(w.id, w);
  return [...byId.values()].filter((w) => !w.deleted).sort((a, b) => a.id < b.id ? -1 : 1);
}

function keepWeights() {
  writeJson(WEIGHTS_KEY, weights);
  renderFitness(); // the other charts show the weights too
}

function changeWeights(changes) {
  const ids = new Set(changes.map((w) => w.id)), known = new Set(weights.list.map((w) => w.id));
  // An entry the account never had is just forgotten: a removal could delete one with that id from another device.
  weights.pending = [...weights.pending.filter((w) => !ids.has(w.id)), ...changes.filter((w) => !w.deleted || known.has(w.id))];
  keepWeights();
  flushWeights();
}

// Later than any copy already here, even one saved on a device whose clock runs ahead.
function saveTime(id) {
  const latest = Math.max(0, ...[...weights.list, ...weights.pending].filter((w) => w.id === id && w.savedAt).map((w) => Date.parse(w.savedAt) || 0));
  return new Date(Math.max(Date.now(), latest + 1)).toISOString();
}
const weightId = ({ date, time }) => time ? `${date}T${time}` : date;
const newWeight = (date, time, kg) => { const id = weightId({ date, time }); return { id, date, ...(time && { time }), kg, savedAt: saveTime(id) }; };
const noWeight = (id) => ({ id, deleted: true, savedAt: saveTime(id) });

// Sends what's pending. If the account has a later version of an entry, from another device, that one stays.
async function flushWeights() {
  if (!sendWeights || !weightsLoaded || sendingWeights || !weights.pending.length) return;
  const send = sendWeights, batch = weights.pending.slice(0, 400);
  const there = new Map(weights.list.map((w) => [w.id, w]));
  const wins = batch.filter((w) => !(there.get(w.id)?.savedAt > w.savedAt));
  sendingWeights = true;
  let ok = true;
  try {
    await send(wins.filter((w) => !w.deleted), wins.filter((w) => w.deleted).map((w) => w.id));
    if (send !== sendWeights) return; // signed out meanwhile
    weightError = "";
    weights.pending = weights.pending.filter((w) => !batch.includes(w));
    keepWeights();
  } catch (e) {
    ok = false;
    if (send === sendWeights) weightsFailed(e);
  } finally {
    if (send === sendWeights) sendingWeights = false;
  }
  if (ok) flushWeights();
}

// The next four are called by sync.js.
function weightsSignedIn(uid, send) {
  if (weights.owner && weights.owner !== uid) weights = { owner: "", list: [], pending: [] };
  weights.owner = uid;
  sendWeights = send;
  weightsLoaded = sendingWeights = false;
  weightError = "";
  keepWeights();
}

function weightsFromAccount(list, fromServer) {
  if (fromServer) weightsLoaded = true;
  else if (!weightsLoaded && !list.length) return; // nothing stored on this device yet: keep what's shown
  weights.list = list;
  keepWeights();
  flushWeights();
}

function weightsFailed(e) {
  weightError = e.code === "permission-denied" ? "The database refused access. Changes are only on this device." : `Sync problem: ${e.message}`;
  renderWeights();
}

function weightsSignedOut() {
  sendWeights = null;
  weightsLoaded = sendingWeights = false;
  weightError = "";
  if (weights.owner) weights = { owner: "", list: [], pending: [] }; // don't leave the account's entries behind
  keepWeights();
}

const weightsUnsent = () => weights.owner ? weights.pending.length : 0;

// Another tab of the app may change the log.
addEventListener("storage", (e) => { if (e.key === WEIGHTS_KEY) { weights = readWeights(); renderFitness(); } });

const validTime = (time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
const validKg = (kg) => typeof kg === "number" && kg >= 20 && kg <= 400;

// From a backup: only entries that aren't here are added, so nothing is overwritten.
function importWeights(list) {
  const valid = list.filter((w) => w && validDate(w.date) && validKg(w.kg)).map(({ date, time, kg, savedAt }) => {
    const when = { date, ...(validTime(time) && { time }) };
    return { id: weightId(when), ...when, kg, savedAt: isNaN(Date.parse(savedAt)) ? "" : String(savedAt) };
  });
  const here = new Set(weightLog().map((w) => w.id));
  const added = [...new Map(valid.filter((w) => !here.has(w.id)).map((w) => [w.id, w])).values()];
  if (added.length) changeWeights(added);
  return added.length ? `Added ${number(added.length)} weight ${added.length === 1 ? "entry" : "entries"}.` : "No new weight entries.";
}

const kgText = (kg) => `${kg.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 2 })} kg`;
const changeText = (d) => { const r = Math.round(d * 100) / 100; return r === 0 ? "No change" : `${r > 0 ? "+" : "−"}${kgText(Math.abs(r))}`; };

// The form is built once, so a sync arriving while typing leaves it alone; everything below it is redrawn.
function buildWeights() {
  $("fitBody").innerHTML = `<form id="weightForm" class="weight-form card">
      <div><label for="wKg">Weight (kg)</label><input id="wKg" inputmode="decimal" autocomplete="off" required></div>
      <div id="wWhenBox" hidden><label for="wWhen">Date and time</label><input id="wWhen" type="datetime-local"></div>
      <button type="submit" class="primary" id="wSave">Add</button>
      <button type="button" id="wCancel" hidden>Cancel</button>
      <div class="fit-note" id="wNow">Saved with the date and time now. <button type="button" class="link" id="wOther">Use another time</button></div>
    </form>
    <p class="fit-note" id="wMessage" role="status"></p>
    <div id="weightBody"></div>`;
  $("weightForm").onsubmit = submitWeight;
  $("wCancel").onclick = () => editWeight(null);
  $("wOther").onclick = () => { showWhen(clock()); $("wWhen").focus(); };
  editWeight(null);
  renderWeights();
}

// The time here, as "2026-12-28T07:15".
const clock = () => { const d = new Date(); return `${today()}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const whenText = (w) => niceDate(w.date) + (w.time ? `, ${w.time}` : "");

// Shows the date and time to choose, or with nothing given hides it, for the time of saving.
function showWhen(value) {
  $("wWhenBox").hidden = $("wCancel").hidden = !value;
  $("wNow").hidden = !!value;
  $("wWhen").required = !!value;
  $("wWhen").value = $("wWhen").defaultValue = value ?? "";
}

function editWeight(entry) {
  weightEditing = entry;
  showWhen(entry && `${entry.date}T${entry.time ?? "12:00"}`);
  $("wKg").value = entry ? String(entry.kg) : "";
  $("wSave").textContent = entry ? "Save" : "Add";
  $("wMessage").textContent = "";
  if (entry) { $("weightForm").scrollIntoView({ block: "center" }); $("wKg").focus(); }
}

function submitWeight(e) {
  e.preventDefault();
  const kg = Math.round(Number($("wKg").value.trim().replace(",", ".")) * 100) / 100;
  if (!validKg(kg)) { $("wMessage").textContent = "Enter a weight in kg, such as 72.5."; $("wKg").focus(); return; }
  const chosen = $("wWhenBox").hidden ? clock() : $("wWhen").value.slice(0, 16);
  let [date, time] = chosen.split("T");
  if (!validDate(date) || !validTime(time) || chosen > clock()) { $("wMessage").textContent = "Choose a date and time up to now."; $("wWhen").focus(); return; }
  // An entry without a time doesn't gain one unless it was changed.
  if (weightEditing && $("wWhen").value === $("wWhen").defaultValue) ({ date, time } = weightEditing);
  const entry = newWeight(date, time, kg);
  const there = weightLog().find((w) => w.id === entry.id);
  if (there && entry.id !== weightEditing?.id && !confirm(`${whenText(there)} already has ${kgText(there.kg)}. Replace it with ${kgText(kg)}?`)) return;
  const moved = weightEditing && weightEditing.id !== entry.id ? [noWeight(weightEditing.id)] : [];
  changeWeights([...moved, entry]);
  editWeight(null);
  $("wMessage").textContent = `Saved ${kgText(kg)} for ${whenText(entry)}.`;
}

const RANGES = [["91", "3 months"], ["365", "1 year"], ["all", "All"]];

function renderWeights() {
  if (!fitnessMode || fitView.tab !== "Weight" || !$("weightBody")) return;
  const log = weightLog();
  const waiting = weights.pending.length;
  const where = weightError || (sendWeights
    ? waiting ? "Saved on this device. Will sync when you're online." : weightsLoaded ? "Synced privately to your account." : "Loading from your account…"
    : "Saved only in this browser. Sign in on the map's side menu to sync it privately to your account.");
  const page = $("fitness"), scroll = page.scrollTop, focused = document.activeElement?.dataset?.f;
  if (!log.length) {
    $("weightBody").innerHTML = `<p>No entries yet. Add your weight above to start the chart.</p><p class="fit-note">${esc(where)}</p>`;
    return;
  }
  const last = log.at(-1);
  // Compared with the nearest entry at least that long before the latest one, whose date is shown.
  const earlier = [28, 365].map((days) => log.findLast((w) => dayNumber(w.date) <= dayNumber(last.date) - days));
  const compared = [...new Set(earlier.filter(Boolean))];
  const from = fitView.range === "all" ? log[0].date : dateOf(dayNumber(today()) - Number(fitView.range));
  const inRange = log.filter((w) => w.date >= from);
  const rows = log.map((w, i) => ({ ...w, change: i ? w.kg - log[i - 1].kg : null })).reverse();
  $("weightBody").innerHTML = `<div class="tiles">
      <div class="card"><small>Latest</small><strong>${kgText(last.kg)}</strong><small>${whenText(last)}</small></div>
      ${compared.map((w) => `<div class="card"><small>Since ${niceDate(w.date)}</small><strong>${changeText(last.kg - w.kg)}</strong><small>From ${kgText(w.kg)}</small></div>`).join("")}</div>
    <div class="fit-tools">${segmented("range", RANGES, fitView.range)}</div>
    <div class="card"><b>Weight</b> <span class="fit-note">kg</span><div class="chart" id="weightChart"></div></div>
    <p class="fit-note">${esc(where)}</p>
    <h2>Entries</h2>
    <table class="fit-table entries"><thead><tr><th>Date</th><th>kg</th><th>Change</th><th></th></tr></thead><tbody>${rows.slice(0, weightsShown).map((w) => `<tr>
      <td>${whenText(w)}</td><td>${kgText(w.kg).replace(" kg", "")}</td><td>${w.change === null ? "" : changeText(w.change).replace(" kg", "").replace("No change", "0")}</td>
      <td><button type="button" data-f="edit-${w.id}" data-edit="${w.id}" aria-label="Edit ${whenText(w)}">Edit</button>
      <button type="button" data-f="delete-${w.id}" data-delete="${w.id}" aria-label="Delete ${whenText(w)}">Delete</button></td></tr>`).join("")}</tbody></table>
    ${rows.length > weightsShown ? `<div class="row"><button type="button" id="weightsMore">Show all ${number(rows.length)}</button></div>` : ""}`;

  const start = dayNumber(inRange.length ? (fitView.range === "all" ? log[0].date : from) : from);
  const end = dayNumber(today()) + 1; // the end of today
  const mid = dateOf(Math.round((start + end) / 2));
  const tick = (date, x, anchor) => { const text = niceDate(date); return { x, anchor, text, short: text }; };
  drawChart($("weightChart"), { color: WEIGHT_COLOR, text: kgText, axis: axisNumber, name: "Weight",
    points: inRange.map((w) => ({ x: (Date.parse(`${w.date}T${w.time ?? "00:00"}Z`) / DAY - start) / (end - start), value: w.kg, title: whenText(w) })),
    ticks: [tick(dateOf(start), 0, "start"), ...(end - start > 1 ? [tick(mid, 0.5)] : []), tick(today(), 1, "end")],
    markLast: true, empty: "No entries in this period." });

  const body = $("weightBody");
  body.querySelectorAll("[data-range]").forEach((b) => { b.onclick = () => setFitView({ range: b.dataset.range }); });
  body.querySelectorAll("[data-edit]").forEach((b) => { b.onclick = () => editWeight(weightLog().find((w) => w.id === b.dataset.edit)); });
  body.querySelectorAll("[data-delete]").forEach((b) => { b.onclick = () => {
    const w = weightLog().find((x) => x.id === b.dataset.delete);
    if (!w || !confirm(`Delete ${kgText(w.kg)} from ${whenText(w)}?`)) return;
    if (weightEditing?.id === w.id) editWeight(null);
    changeWeights([noWeight(w.id)]);
    $("wMessage").textContent = `Deleted the entry for ${whenText(w)}.`;
  }; });
  if ($("weightsMore")) $("weightsMore").onclick = () => { weightsShown = Infinity; renderWeights(); };
  page.scrollTop = scroll;
  if (focused) page.querySelector(`[data-f="${focused}"]`)?.focus({ preventScroll: true });
}

writeJson(FITNESS_MODE_KEY, fitnessMode);
showFitness();
