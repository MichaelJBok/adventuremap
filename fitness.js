// Fitness mode: figures for my runs and rides, worked out from the tracks on the map, and a private weight log.
// Nothing is estimated: a track without a date, or without a usable moving time, is left out of the figures that need it.
const FITNESS_VIEW_KEY = "adventuremap.fitnessView"; // the chosen tab, period and measure, on this device
const WEIGHTS_KEY = "adventuremap.weights"; // { owner, list, pending }, see the weight log below
const SPORTS = {
  Runs: { one: "run", many: "runs", pace: "Average pace", unit: "min/km", topSpeed: 24, bands: [5, 10, 21.1] },
  Rides: { one: "ride", many: "rides", pace: "Average speed", unit: "km/h", topSpeed: 60, bands: [20, 50, 100] },
}; // topSpeed, in km/h: a whole outing averaging more than this has a wrong moving time
const WEIGHT_COLOR = "#257DE0";
const DAY = 86400000;

let fitView = { tab: "Runs", period: "month", measure: "distance", range: "365", ...readJson(FITNESS_VIEW_KEY, {}) };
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
  count: { name: (sport) => sport, value: (s) => s.n, text: (v, sport) => v % 1 ? `${number(v, 1)} ${SPORTS[sport].many}` : countText(v, sport), unit: () => "outings", steps: null, whole: true },
  time: { name: () => "Moving time", value: (s) => s.seconds / 3600, text: (v) => timeText(v * 3600), unit: () => "hours", steps: null },
  rate: { name: (sport) => SPORTS[sport].pace, value: rateOf, text: rateText, unit: (sport) => SPORTS[sport].unit },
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
      <div class="seg" role="group" aria-label="Show">${["Runs", "Rides", "Weight"].map((t) => `<button type="button" data-tab="${t}">${t}</button>`).join("")}</div></div>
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
  renderStats(fitView.tab);
  page.scrollTop = scroll;
  if (focused) page.querySelector(`[data-f="${focused}"]`)?.focus({ preventScroll: true });
}

const segmented = (name, options, chosen) => `<div class="seg" role="group" aria-label="${name}">${options.map(([value, text]) =>
  `<button type="button" data-f="${name}-${value}" data-${name}="${value}" aria-pressed="${value === chosen}">${text}</button>`).join("")}</div>`;

// --- Runs and rides ---
function renderStats(sport) {
  const words = SPORTS[sport];
  const all = ofSport(sport), dated = all.filter(isDated);
  if (!all.length) {
    $("fitBody").innerHTML = `<p role="status">${cloud
      ? (knownTrackIds.size ? `No ${words.many} among your tracks yet.` : "Loading your tracks…")
      : `Sign in on the map's side menu to see your ${words.many}.`}</p>`;
    return;
  }
  const now = today(), thisYear = now.slice(0, 4);
  const dates = dated.map(trackDate).sort();
  const firstYear = dates[0]?.slice(0, 4) ?? thisYear;
  const lastYear = dates.at(-1) > now ? dates.at(-1).slice(0, 4) : thisYear;
  const { period, measure } = fitView;
  const year = period === "year" || !fitYear ? thisYear : fitYear < firstYear ? firstYear : fitYear;
  const groups = groupBy(dated, period);
  const keys = periodsOf(period, period === "year" ? lastYear : year, firstYear);
  const rows = keys.map((key) => ({ key, sum: addUp(groups.get(key) ?? []) }));
  const shown = addUp(keys.flatMap((k) => groups.get(k) ?? []));
  const m = MEASURES[measure];

  $("fitBody").innerHTML = `<div class="tiles">${summaryTiles(dated, sport, now)}</div>
    <div class="fit-tools">
      ${segmented("period", Object.entries(PERIODS).map(([k, p]) => [k, p.name]), period)}
      ${period === "year" ? "" : `<span class="step"><button type="button" data-f="back" data-step="-1" aria-label="Previous year"${year <= firstYear ? " disabled" : ""}>‹</button>
        <span>${year}</span><button type="button" data-f="forward" data-step="1" aria-label="Next year"${year >= lastYear ? " disabled" : ""}>›</button></span>`}
      <select data-f="measure" id="fitMeasure" aria-label="Figure to show">${Object.entries(MEASURES).map(([k, x]) =>
        `<option value="${k}"${k === measure ? " selected" : ""}>${x.name(sport)}</option>`).join("")}</select>
    </div>
    <div class="card">
      <div><b>${m.name(sport)} by ${period}, ${period === "year" ? "all years" : year}</b> <span class="fit-note">${m.unit(sport)}${measure === "rate" && sport === "Runs" ? ", faster is higher" : ""}</span></div>
      <div class="fit-note">${countText(shown.n, sport)} · ${kmText(shown.metres)}${shown.timed ? ` · ${timeText(shown.seconds)} moving · ${rateText(rateOf(shown, sport), sport)}` : ""}${shown.n && !shown.timed ? " · no usable moving time" : shown.timed < shown.n ? ` (time and ${sport === "Rides" ? "speed" : "pace"} from ${number(shown.timed)} of them)` : ""}</div>
      <div class="chart" id="fitChart"></div>
      ${period === "week" ? `<div class="fit-note">Whole weeks, Monday to Sunday, so the first and last can include days from the neighbouring year.</div>` : ""}
    </div>
    <details id="fitTable"${fitTableOpen ? " open" : ""}><summary>Show as a table</summary>
      <table class="fit-table"><thead><tr><th>${PERIODS[period].name}</th><th>km</th><th>${sport}</th><th>Time, h:min</th><th>${words.unit}</th></tr></thead>
      <tbody>${rows.filter((r) => r.sum.n).reverse().map(({ key, sum }) => `<tr><td>${period === "week" ? niceDate(key) : PERIODS[period].label(key)}</td><td>${kmText(sum.metres).replace(" km", "")}</td><td>${number(sum.n)}</td>
        <td>${sum.timed ? minSec(sum.seconds / 60) + (sum.timed < sum.n ? "*" : "") : "–"}</td><td>${rateText(rateOf(sum, sport), sport).replace(` ${words.unit}`, "")}${sum.timed && sum.timed < sum.n ? "*" : ""}</td></tr>`).join("")}</tbody></table>
      ${rows.some((r) => r.sum.timed && r.sum.timed < r.sum.n) ? `<p class="fit-note">* From only some of the ${words.many}; the others have no usable moving time.</p>` : ""}</details>
    <h2>Personal bests</h2><ul class="bests">${bestsHtml(all, dated, sport)}</ul>
    <h2>What this is based on</h2><ul class="fit-basis">${basisHtml(all, dated, dates, sport)}</ul>`;

  drawPeriodChart(rows, sport, now, dates[0]);
  const body = $("fitBody");
  body.querySelectorAll("[data-period]").forEach((b) => { b.onclick = () => setFitView({ period: b.dataset.period }); });
  body.querySelectorAll("[data-step]").forEach((b) => { b.onclick = () => { fitYear = String(Number(year) + Number(b.dataset.step)); renderFitness(); }; });
  $("fitMeasure").onchange = () => setFitView({ measure: $("fitMeasure").value });
  $("fitTable").ontoggle = () => { fitTableOpen = $("fitTable").open; };
  body.querySelectorAll("[data-track]").forEach((b) => { b.onclick = () => {
    const t = tracks.find((x) => x.id === b.dataset.track);
    if (!t) return;
    setFitnessMode(false);
    showTrack(t, fitTrack(t));
  }; });
}

function summaryTiles(dated, sport, now) {
  const between = (from, to) => addUp(dated.filter((t) => trackDate(t) >= from && trackDate(t) <= to));
  const week = mondayOf(now), month = now.slice(0, 7);
  const lastMonth = dateOf(dayNumber(`${month}-01`) - 1).slice(0, 7);
  const before = `${Number(now.slice(0, 4)) - 1}`;
  const tile = (name, sum, compare) => `<div class="card"><small>${name}</small><strong>${kmText(sum.metres)}</strong>
    <small>${countText(sum.n, sport)}${sum.timed ? ` · ${rateText(rateOf(sum, sport), sport)}` : ""}</small><small>${compare}</small></div>`;
  return tile("This week", between(week, now), `Last week ${kmText(between(dateOf(dayNumber(week) - 7), dateOf(dayNumber(week) - 1)).metres)}`)
    + tile("This month", between(`${month}-01`, now), `Last month ${kmText(between(`${lastMonth}-01`, `${lastMonth}-31`).metres)}`)
    + tile("This year", between(`${now.slice(0, 4)}-01-01`, now), `By this date in ${before} ${kmText(between(`${before}-01-01`, `${before}${now.slice(4)}`).metres)}`);
}

const trackLink = (t) => `<button type="button" class="link" data-track="${esc(t.id)}">${esc(t.name || "Untitled")}</button>, ${isDated(t) ? niceDate(trackDate(t)) : "date unknown"}`;

function bestsHtml(all, dated, sport) {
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
    if (best) out.push(row(`${sport === "Rides" ? "Fastest average speed" : "Fastest average pace"}, ${words.many} of ${km} km or more`,
      rateText(rateOf(addUp([best]), sport), sport), `${trackLink(best)} · ${kmText(best.distance)}`));
  }
  for (const [period, p] of Object.entries(PERIODS)) {
    const best = top([...groupBy(dated, period)].map(([key, list]) => ({ key, ...addUp(list) })), (x) => x.metres);
    if (best) out.push(row(`Biggest ${period}`, kmText(best.metres), `${p.label(best.key)} · ${countText(best.n, sport)}`));
  }
  return out.join("");
}

function basisHtml(all, dated, dates, sport) {
  const words = SPORTS[sport], rate = sport === "Rides" ? "speed" : "pace";
  const are = (n, one, many) => `${number(n)} ${n === 1 ? one : many}`;
  const undated = all.length - dated.length;
  const noTime = all.filter((t) => !hasTime(t)).length, trimmed = all.filter((t) => hasTime(t) && isTrimmed(t)).length;
  const wrong = all.filter(tooFast);
  const others = tracks.filter((t) => !t.plan && t.kind === TRACK_KINDS.at(-1)).length;
  return [
    dated.length && `${countText(dated.length, sport)} with a date, from ${niceDate(dates[0])} to ${niceDate(dates.at(-1))}.`,
    `Only outings with a route are kept here. Indoor sessions, and any workout never added, are missing, so totals can be lower than in Suunto or Strava.`,
    undated && `${are(undated, `${words.one} without a date is`, `${words.many} without a date are`)} left out of every total, and can only appear as a longest or fastest ${words.one}.`,
    noTime && `${are(noTime, `${words.one} has`, `${words.many} have`)} no moving time: counted in distance and outings, but not in time or ${rate}.`,
    trimmed && `${are(trimmed, `${words.one} was`, `${words.many} were`)} trimmed, which changes the distance but not the recorded time, so ${trimmed === 1 ? "it's" : "they're"} left out of time and ${rate} too.`,
    wrong.length && `Left out of time and ${rate} because the recorded time can't be right (averaging over ${words.topSpeed} km/h): ${wrong.slice(0, 5).map((t) => `${trackLink(t)} (${Math.round(kmh(t))} km/h)`).join("; ")}${wrong.length > 5 ? ` and ${wrong.length - 5} more` : ""}.`,
    `Average ${rate} is total distance and total moving time combined. The fastest ones are averages over a whole ${words.one}, not the best stretch within one.`,
    others && `${are(others, "track", "tracks")} under “Other tracks” ${others === 1 ? "isn't" : "aren't"} counted. If one is a ${words.one}, click it on the map and set its type with Edit.`,
  ].filter(Boolean).map((text) => `<li>${text}</li>`).join("");
}

// --- Charts ---
function drawPeriodChart(rows, sport, now, firstDate) {
  const { period, measure } = fitView, p = PERIODS[period], m = MEASURES[measure];
  const current = p.key(now), first = firstDate ? p.key(firstDate) : current;
  const isRate = measure === "rate", n = rows.length;
  const points = rows.map(({ key, sum }, i) => ({
    x: (i + 0.5) / n, value: key > current && !sum.n ? null : m.value(sum, sport), title: p.label(key) + (key === current ? ", so far" : ""),
  }));
  const ticks = rows.flatMap(({ key }, i) => {
    if (period === "year") return [{ x: (i + 0.5) / n, text: key, short: `’${key.slice(2)}` }];
    if (period === "month") { const text = niceDate(`${key}-01`, { month: "short" }); return [{ x: (i + 0.5) / n, text, short: text[0] }]; }
    // The month's name goes under the first week that starts in it.
    if (i && key.slice(0, 7) === rows[i - 1].key.slice(0, 7) || !i && key.slice(5, 7) === "12") return [];
    const text = niceDate(key, { month: "short" });
    return [{ x: (i + 0.5) / n, text, short: text[0] }];
  });
  // Only whole periods since the first outing, quiet ones included.
  const done = rows.filter((r) => r.key < current && r.key >= first);
  const average = !isRate && period !== "year" && done.length > 1 ? done.reduce((s, r) => s + m.value(r.sum, sport), 0) / done.length : null;
  drawChart($("fitChart"), { bars: !isRate, points, ticks, average, color: kindColor(TRACK_KINDS.find((k) => k.name === sport)),
    text: (v) => m.text(v, sport), axis: isRate && sport === "Runs" ? minSec : (v) => number(v, v % 1 ? 1 : 0),
    seconds: isRate && sport === "Runs", whole: m.whole, averageName: `Average per full ${period}`, empty: `Nothing to show for ${period === "year" ? "these years" : "this year"}.`,
    name: `${m.name(sport)} by ${period}` });
}

// Round steps for about four gridlines. `seconds` steps suit pace.
function axisStep(span, { seconds, whole }) {
  const rough = span / 4 || 1;
  if (seconds) return [5, 10, 15, 30, 60, 120, 300, 600].find((s) => s >= rough) ?? 1200;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].find((s) => s * power >= rough * 0.999) * power;
  return whole ? Math.max(1, step) : step;
}

// One series, as bars from zero or as a line. Points have x from 0 to 1, a value (null for none) and a title.
function drawChart(box, options) {
  const { bars, points, ticks, average, color, text, axis, seconds, empty, name } = options;
  const known = points.filter((p) => p.value !== null);
  if (!known.length || bars && !known.some((p) => p.value > 0)) { box.innerHTML = `<p class="fit-note">${empty}</p>`; return; }
  const width = Math.max(260, box.clientWidth), height = width < 500 ? 200 : 260;
  const left = 40, right = 10, top = 22, bottom = 22;
  const values = known.map((p) => p.value);
  let low = bars ? 0 : Math.min(...values), high = Math.max(...values, average ?? -Infinity);
  if (!bars && high === low) { const pad = seconds ? 15 : 1; low -= pad; high += pad; }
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
  const roomy = (width - left - right) / Math.max(1, ticks.length) > 40;
  for (const t of ticks) svg += `<text x="${X(t.x)}" y="${height - 5}" text-anchor="${t.anchor ?? "middle"}">${esc(roomy ? t.text : t.short)}</text>`;
  const best = known.reduce((a, b) => (seconds ? b.value < a.value : b.value > a.value) ? b : a);
  if (bars) {
    const slot = (width - left - right) / points.length, w = Math.max(2, Math.min(24, slot - 2)), base = Y(0);
    points.forEach((p, i) => {
      if (!p.value) return;
      const x = X(p.x) - w / 2, y = Math.min(Y(p.value), base - 1), r = Math.min(4, w / 2, base - y);
      svg += `<path data-i="${i}" fill="${esc(color)}" d="M${x} ${base}V${y + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${base}z"/>`;
    });
  } else {
    let d = "", pen = false;
    for (const p of points) {
      if (p.value === null) { pen = false; continue; }
      d += `${pen ? "L" : "M"}${X(p.x).toFixed(1)} ${Y(p.value).toFixed(1)}`;
      pen = true;
    }
    svg += `<path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (known.length <= 60) for (const p of known) svg += `<circle cx="${X(p.x)}" cy="${Y(p.value)}" r="4" fill="${esc(color)}" stroke="#fff" stroke-width="2"/>`;
  }
  const label = (x, y, words, anchor) => `<text x="${x}" y="${y}" text-anchor="${anchor}" style="fill:var(--fg);font-weight:600" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(words)}</text>`;
  if (options.markLast) { // its value is on the page already
    const end = known.at(-1);
    svg += `<circle cx="${X(end.x)}" cy="${Y(end.value)}" r="5" fill="${esc(color)}" stroke="#fff" stroke-width="2"/>`;
  } else {
    const lx = X(best.x), anchor = lx > width - 60 ? "end" : lx < left + 40 ? "start" : "middle";
    svg += label(anchor === "end" ? width - right : lx, Y(best.value) - 9, text(best.value), anchor);
  }
  if (average !== null && average !== undefined) {
    const y = Y(average);
    svg += `<line x1="${left}" x2="${width - right}" y1="${y}" y2="${y}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="6 4"/>`;
  }
  box.innerHTML = `<svg viewBox="0 0 ${width} ${height}" height="${height}" tabindex="0" role="img"
    aria-label="${esc(`${name}. ${known.length} points, from ${known[0].title} to ${known.at(-1).title}. Use the arrow keys to read each one.`)}">${svg}
    <line class="cross" y1="${top}" y2="${height - bottom}" stroke="var(--muted)" visibility="hidden"/></svg>
    <div class="chart-tip" role="status" hidden></div>
    ${average !== null && average !== undefined ? `<div class="fit-note">Dashed line: ${options.averageName.toLowerCase()}, ${esc(text(average))}</div>` : ""}`;

  const el = box.querySelector("svg"), tip = box.querySelector(".chart-tip"), cross = box.querySelector(".cross");
  let at = -1;
  const show = (i) => {
    at = i;
    box.querySelectorAll("path[data-i]").forEach((b) => { b.style.opacity = i >= 0 && Number(b.dataset.i) !== i ? 0.45 : ""; });
    tip.hidden = i < 0;
    cross.setAttribute("visibility", i < 0 || bars ? "hidden" : "visible");
    if (i < 0) return;
    const p = points[i], x = X(p.x);
    cross.setAttribute("x1", x); cross.setAttribute("x2", x);
    const value = document.createElement("strong");
    value.textContent = bars && !p.value ? "None" : text(p.value);
    tip.replaceChildren(value, p.title);
    tip.style.left = `${Math.max(0, Math.min(width - tip.offsetWidth, x - tip.offsetWidth / 2))}px`;
  };
  el.onpointermove = el.onpointerdown = (e) => {
    const r = el.getBoundingClientRect(), x = ((e.clientX - r.left) * width / r.width - left) / (width - left - right);
    let i = -1;
    points.forEach((p, j) => { if (p.value !== null && (i < 0 || Math.abs(p.x - x) < Math.abs(points[i].x - x))) i = j; });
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
    do i += move; while (points[i] && points[i].value === null);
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
// entries (or removals, marked deleted) made signed out, offline or just now. There is one entry per date, which is its id.
const readWeights = () => ({ owner: "", list: [], pending: [], ...readJson(WEIGHTS_KEY, {}) });
let weights = readWeights();
let sendWeights = null; // set while signed in
let weightsLoaded = false; // the account's own copy has arrived, so what's pending can be compared with it
let sendingWeights = false;
let weightError = "";
let weightEditing = null; // the date of the entry being changed
let weightsShown = 30;

function weightLog() {
  const byId = new Map(weights.list.map((w) => [w.id, w]));
  for (const w of weights.pending) if (!(byId.get(w.id)?.savedAt > w.savedAt)) byId.set(w.id, w);
  return [...byId.values()].filter((w) => !w.deleted).sort((a, b) => a.date.localeCompare(b.date));
}

function keepWeights() {
  writeJson(WEIGHTS_KEY, weights);
  renderWeights();
}

function changeWeights(changes) {
  const ids = new Set(changes.map((w) => w.id)), known = new Set(weights.list.map((w) => w.id));
  // An entry the account never had is just forgotten: a removal could delete one for that date from another device.
  weights.pending = [...weights.pending.filter((w) => !ids.has(w.id)), ...changes.filter((w) => !w.deleted || known.has(w.id))];
  keepWeights();
  flushWeights();
}

// Later than any copy already here, even one saved on a device whose clock runs ahead.
function saveTime(id) {
  const latest = Math.max(0, ...[...weights.list, ...weights.pending].filter((w) => w.id === id && w.savedAt).map((w) => Date.parse(w.savedAt) || 0));
  return new Date(Math.max(Date.now(), latest + 1)).toISOString();
}
const newWeight = (date, kg) => ({ id: date, date, kg, savedAt: saveTime(date) });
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
addEventListener("storage", (e) => { if (e.key === WEIGHTS_KEY) { weights = readWeights(); renderWeights(); } });

const validKg = (kg) => typeof kg === "number" && kg >= 20 && kg <= 400;

// From a backup: only dates without an entry are added, so nothing here is overwritten.
function importWeights(list) {
  const valid = list.filter((w) => w && validDate(w.date) && validKg(w.kg));
  const here = new Set(weightLog().map((w) => w.date));
  const added = [...new Map(valid.filter((w) => !here.has(w.date)).map((w) =>
    [w.date, { id: w.date, date: w.date, kg: w.kg, savedAt: isNaN(Date.parse(w.savedAt)) ? "" : String(w.savedAt) }])).values()];
  if (added.length) changeWeights(added);
  return added.length ? `Added ${number(added.length)} weight ${added.length === 1 ? "entry" : "entries"}.` : "No new weight entries.";
}

const kgText = (kg) => `${kg.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 2 })} kg`;
const changeText = (d) => { const r = Math.round(d * 100) / 100; return r === 0 ? "No change" : `${r > 0 ? "+" : "−"}${kgText(Math.abs(r))}`; };

// The form is built once, so a sync arriving while typing leaves it alone; everything below it is redrawn.
function buildWeights() {
  weightEditing = null;
  $("fitBody").innerHTML = `<form id="weightForm" class="weight-form card">
      <div><label for="wDate">Date</label><input id="wDate" type="date" required></div>
      <div><label for="wKg">Weight (kg)</label><input id="wKg" inputmode="decimal" autocomplete="off" required></div>
      <button type="submit" class="primary" id="wSave">Add</button>
      <button type="button" id="wCancel" hidden>Cancel</button>
    </form>
    <p class="fit-note" id="wMessage" role="status"></p>
    <div id="weightBody"></div>`;
  $("weightForm").onsubmit = submitWeight;
  $("wCancel").onclick = () => editWeight(null);
  editWeight(null);
  renderWeights();
}

function editWeight(entry) {
  weightEditing = entry?.date ?? null;
  $("wDate").value = entry?.date ?? today();
  $("wDate").max = today();
  $("wKg").value = entry ? String(entry.kg) : "";
  $("wSave").textContent = entry ? "Save" : "Add";
  $("wCancel").hidden = !entry;
  $("wMessage").textContent = "";
  if (entry) { $("weightForm").scrollIntoView({ block: "center" }); $("wKg").focus(); }
}

function submitWeight(e) {
  e.preventDefault();
  const date = $("wDate").value, kg = Math.round(Number($("wKg").value.trim().replace(",", ".")) * 100) / 100;
  if (!validDate(date) || date > today()) { $("wMessage").textContent = "Choose a date up to today."; $("wDate").focus(); return; }
  if (!validKg(kg)) { $("wMessage").textContent = "Enter a weight in kg, such as 72.5."; $("wKg").focus(); return; }
  const there = weightLog().find((w) => w.date === date);
  if (there && date !== weightEditing && !confirm(`${niceDate(date)} already has ${kgText(there.kg)}. Replace it with ${kgText(kg)}?`)) return;
  const moved = weightEditing && weightEditing !== date ? [noWeight(weightEditing)] : [];
  changeWeights([...moved, newWeight(date, kg)]);
  editWeight(null);
  $("wMessage").textContent = `Saved ${kgText(kg)} for ${niceDate(date)}.`;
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
      <div class="card"><small>Latest</small><strong>${kgText(last.kg)}</strong><small>${niceDate(last.date)}</small></div>
      ${compared.map((w) => `<div class="card"><small>Since ${niceDate(w.date)}</small><strong>${changeText(last.kg - w.kg)}</strong><small>From ${kgText(w.kg)}</small></div>`).join("")}</div>
    <div class="fit-tools">${segmented("range", RANGES, fitView.range)}</div>
    <div class="card"><b>Weight</b> <span class="fit-note">kg</span><div class="chart" id="weightChart"></div></div>
    <p class="fit-note">${esc(where)}</p>
    <h2>Entries</h2>
    <table class="fit-table"><thead><tr><th>Date</th><th>kg</th><th>Change</th><th></th></tr></thead><tbody>${rows.slice(0, weightsShown).map((w) => `<tr>
      <td>${niceDate(w.date)}</td><td>${kgText(w.kg).replace(" kg", "")}</td><td>${w.change === null ? "" : changeText(w.change).replace(" kg", "").replace("No change", "0")}</td>
      <td><button type="button" data-f="edit-${w.date}" data-edit="${w.date}" aria-label="Edit ${niceDate(w.date)}">Edit</button>
      <button type="button" data-f="delete-${w.date}" data-delete="${w.date}" aria-label="Delete ${niceDate(w.date)}">Delete</button></td></tr>`).join("")}</tbody></table>
    ${rows.length > weightsShown ? `<div class="row"><button type="button" id="weightsMore">Show all ${number(rows.length)}</button></div>` : ""}`;

  const start = dayNumber(inRange.length ? (fitView.range === "all" ? log[0].date : from) : from);
  const end = Math.max(dayNumber(today()), start + 1);
  const mid = dateOf(Math.round((start + end) / 2));
  const tick = (date, x, anchor) => { const text = niceDate(date); return { x, anchor, text, short: text }; };
  drawChart($("weightChart"), { bars: false, color: WEIGHT_COLOR, text: kgText, axis: (v) => number(v, v % 1 ? 1 : 0), name: "Weight",
    points: inRange.map((w) => ({ x: (dayNumber(w.date) - start) / (end - start), value: w.kg, title: niceDate(w.date) })),
    ticks: [tick(dateOf(start), 0, "start"), ...(end - start > 1 ? [tick(mid, 0.5)] : []), tick(dateOf(end), 1, "end")],
    markLast: true, empty: "No entries in this period." });

  const body = $("weightBody");
  body.querySelectorAll("[data-range]").forEach((b) => { b.onclick = () => setFitView({ range: b.dataset.range }); });
  body.querySelectorAll("[data-edit]").forEach((b) => { b.onclick = () => editWeight(weightLog().find((w) => w.date === b.dataset.edit)); });
  body.querySelectorAll("[data-delete]").forEach((b) => { b.onclick = () => {
    const w = weightLog().find((x) => x.date === b.dataset.delete);
    if (!w || !confirm(`Delete ${kgText(w.kg)} from ${niceDate(w.date)}?`)) return;
    if (weightEditing === w.date) editWeight(null);
    changeWeights([noWeight(w.date)]);
    $("wMessage").textContent = `Deleted the entry for ${niceDate(w.date)}.`;
  }; });
  if ($("weightsMore")) $("weightsMore").onclick = () => { weightsShown = Infinity; renderWeights(); };
  page.scrollTop = scroll;
  if (focused) page.querySelector(`[data-f="${focused}"]`)?.focus({ preventScroll: true });
}

writeJson(FITNESS_MODE_KEY, fitnessMode);
showFitness();
