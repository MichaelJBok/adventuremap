// The Training tab of Fitness mode: a 15-week calendar up to a 33 km trail race, in the style of Hal Higdon's plans (a long run that
// builds up with easier weeks between, short runs midweek, then a taper), with two lifting days and a spinning class a week.
const RACE = { date: "2027-04-10", km: 33 };
// km per week: easy run, midweek run, long run. The race week is set out below.
const PLAN_WEEKS = [
  [5, 7, 14], [5, 8, 16], [6, 8, 18], [5, 7, 14], [6, 9, 20], [6, 10, 22], [5, 8, 16], [7, 10, 24], [6, 8, 18], [8, 12, 26],
  [6, 9, 20], [8, 12, 28], [6, 9, 20], [5, 7, 12],
];
const RACE_WEEK = { 6: ["spin"], 5: ["easy", 5], 4: ["light"], 2: ["mid", 4], 0: ["race", RACE.km] }; // by days before the race
const SESSIONS = {
  heavy: { name: "Heavy lifting", about: "The main strength day: a few big lifts for the legs, back and core, with heavy sets of about 4–6 and good rests. Stop with a repetition or two in hand. In the week before the race week, do half the sets." },
  easy: { name: "Easy run", run: true, about: "Slow enough to talk in whole sentences." },
  light: { name: "Light lifting", about: "About half the effort of the heavy day: mostly upper body and core, sets of 10–15. Keep any leg work very easy, so your legs are fresh for the long run." },
  mid: { name: "Midweek run", run: true, about: "A steady run, on hilly ground or trail when you can. Go easy in the lighter weeks." },
  rest: { name: "Rest", about: "A real day off." },
  long: { name: "Long run", run: true, about: "Slow, and on trail when you can. Walk the steep climbs, and practise with the shoes, food and drink you'll use in the race." },
  spin: { name: "Spinning", about: "Keep most of it easy, so it loosens the legs between the harder days. Leave the hard intervals for another time of year." },
  race: { name: "Race", run: true },
};
const USUAL_DAYS = ["easy", "heavy", "spin", "mid", "light", "long", "rest"]; // Monday to Sunday
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const LIFT_COLOR = "#8D6E63";
const TRAINING_KEY = "adventuremap.training"; // { owner, days, done }: a copy of the account's, or what was entered signed out

// `days` is the chosen order of the week. `done` holds the ticks, as "week-session", so a tick follows its session when the days are
// swapped. A tick taken away is kept as false, so that reaches the other devices too.
const goodDays = (days) => Array.isArray(days) && days.length === 7 && USUAL_DAYS.every((s) => days.includes(s));
const cleanTraining = (d) => ({ days: goodDays(d?.days) ? d.days : null,
  done: Object.fromEntries(Object.entries(d?.done ?? {}).filter(([k, v]) => /^\d{1,2}-[a-z]+$/.test(k) && typeof v === "boolean")) });
const readTraining = () => { const d = readJson(TRAINING_KEY, {}); return { owner: d?.owner ?? "", ...cleanTraining(d) }; };
let training = readTraining();
let sendTraining = null; // set while signed in
let trainingState = "loading", trainingError = "";
const weeksOpen = new Map(); // weeks opened or closed by hand

function trainingWeeks() {
  const raceMonday = dayNumber(mondayOf(RACE.date)), days = training.days ?? USUAL_DAYS;
  return [...PLAN_WEEKS, null].map((km, i) => {
    const monday = raceMonday - (PLAN_WEEKS.length - i) * 7;
    const list = DAY_NAMES.map((_, d) => {
      const [kind, distance] = km ? [days[d], { easy: km[0], mid: km[1], long: km[2] }[days[d]]]
        : RACE_WEEK[dayNumber(RACE.date) - monday - d] ?? ["rest"];
      return { date: dateOf(monday + d), kind, km: distance, id: `${i + 1}-${kind}` };
    });
    return { n: i + 1, days: list, from: list[0].date, to: list[6].date, km: list.reduce((sum, d) => sum + (d.km ?? 0), 0) };
  });
}

function changeTraining(change) {
  training = { ...training, days: change.days ?? training.days, done: { ...training.done, ...change.done } };
  writeJson(TRAINING_KEY, training);
  renderFitness();
  sendTraining?.(change).catch(trainingFailed);
}

// The next four are called by sync.js. Firestore itself keeps changes made offline until they can be sent, and merges ticks one by one.
function trainingSignedIn(uid, send) {
  const before = training;
  sendTraining = send;
  trainingState = "loading"; trainingError = "";
  training = { ...(before.owner && before.owner !== uid ? cleanTraining() : before), owner: uid };
  writeJson(TRAINING_KEY, training);
  // Send up what was entered here before signing in.
  const done = Object.fromEntries(Object.entries(before.done).filter(([, v]) => v));
  if (!before.owner && (before.days || Object.keys(done).length)) send({ ...(before.days && { days: before.days }), done }).catch(trainingFailed);
}

function trainingFromAccount(data, state) {
  if (!data && state !== "synced") return; // not known yet
  trainingState = state;
  if (state === "synced") trainingError = "";
  training = { owner: training.owner, ...cleanTraining(data) };
  writeJson(TRAINING_KEY, training);
  if (fitView.tab === "Training") renderFitness();
}

function trainingFailed(e) {
  trainingError = e.code === "permission-denied" ? "The database refused access, so ticks aren't being saved to your account." : `Sync problem: ${e.message}`;
  if (fitView.tab === "Training") renderFitness();
}

function trainingSignedOut() {
  sendTraining = null;
  trainingError = "";
  if (!training.owner) return;
  training = { owner: "", ...cleanTraining() }; // don't leave the account's ticks behind
  writeJson(TRAINING_KEY, training);
  if (fitView.tab === "Training") renderFitness();
}

addEventListener("storage", (e) => { if (e.key === TRAINING_KEY) { training = readTraining(); if (fitView.tab === "Training") renderFitness(); } });

const trainingBackup = () => ({ days: training.days, done: training.done });

// From a backup: only ticks that aren't here are added, and the order of the days only if none was chosen here.
function importTraining(data) {
  const { days, done } = cleanTraining(data);
  const added = Object.fromEntries(Object.entries(done).filter(([k, v]) => v && !(k in training.done)));
  const newDays = days && !training.days ? { days } : {};
  const n = Object.keys(added).length;
  if (n || newDays.days) changeTraining({ ...newDays, done: added });
  return n ? `Added ${n} training ${n === 1 ? "tick" : "ticks"}.` : "No new training ticks.";
}

// --- The page ---
const planKm = (km) => `${number(km, km % 1 ? 1 : 0)} km`;
const shortDay = (date, options) => niceDate(date, { day: "numeric", month: "short", ...options });

function renderTraining() {
  const weeks = trainingWeeks(), now = today(), first = weeks[0].from;
  const runs = new Map(); // the runs of each date
  for (const t of ofSport("Runs").filter(isDated)) runs.set(trackDate(t), [...(runs.get(trackDate(t)) ?? []), t]);
  const ran = new Map([...runs].map(([date, list]) => [date, addUp(list).metres])); // metres run by date
  // The pace of a day's runs together, or nothing when none has a usable moving time.
  const paceOn = (date) => { const rate = rateOf(addUp(runs.get(date) ?? []), "Runs"); return rate === null ? "" : `<span class="day-pace">${rateText(rate, "Runs")}</span>`; };
  const ranIn = (week) => week.days.reduce((sum, d) => sum + (ran.get(d.date) ?? 0), 0);
  const week = weeks.find((w) => now >= w.from && now <= w.to), day = week?.days.find((d) => d.date === now);
  const left = dayNumber(RACE.date) - dayNumber(now);
  const isDone = (d) => !!training.done[d.id] || !!(SESSIONS[d.kind].run && ran.get(d.date));
  const said = (d) => SESSIONS[d.kind].name + (d.km ? `, ${planKm(d.km)}` : "");
  const next = weeks.flatMap((w) => w.days).find((d) => d.date > now && d.kind !== "rest");
  const colorOfSession = (kind) => SESSIONS[kind].run ? sportColor("Runs") : kind === "spin" ? sportColor("Rides") : kind === "rest" ? "transparent" : LIFT_COLOR;

  const cell = (d, i) => {
    const session = SESSIONS[d.kind], done = isDone(d), metres = ran.get(d.date);
    const inside = `<span class="day-date"><abbr title="${DAY_NAMES[i]}">${DAY_NAMES[i].slice(0, 3)}</abbr> ${shortDay(d.date)}</span>
      <span class="day-what">${session.name}${d.km ? ` <b>${planKm(d.km)}</b>` : ""}</span>
      <span class="day-done">${metres && session.run ? `✓ Ran ${kmText(metres)}${paceOn(d.date)}` : done ? "✓ Done" : ""}</span>${metres && !session.run ? `<span class="day-done also">Ran ${kmText(metres)}${paceOn(d.date)}</span>` : ""}`;
    const look = `class="day${d.date === now ? " now" : ""}${done ? " done" : ""}${d.kind === "rest" ? " rest" : ""}${d.kind === "race" ? " race" : ""}" style="--c:${esc(colorOfSession(d.kind))}"`;
    // A run that's on the map ticks itself. Everything else is ticked by hand, once its day has come.
    return d.kind === "rest" || d.date > now && !done || session.run && metres ? `<div ${look}>${inside}</div>`
      : `<button type="button" ${look} data-f="tick-${d.id}" data-tick="${d.id}" aria-pressed="${done}">${inside}${done ? "" : `<span class="day-done todo">Tick when done</span>`}</button>`;
  };
  const wide = $("fitness").clientWidth > 700;
  const calendar = weeks.map((w) => {
    const open = weeksOpen.get(w.n) ?? (wide || w === week || !week && w.n === 1);
    return `<details class="week" data-week="${w.n}"${open ? " open" : ""}><summary data-f="week-${w.n}"><b>Week ${w.n}</b> ${shortDay(w.from)} – ${shortDay(w.to)}
      <span class="fit-note">${w.from <= now ? `${kmText(ranIn(w))} of ${planKm(w.km)}` : planKm(w.km)}</span></summary><div class="days">${w.days.map(cell).join("")}</div></details>`;
  }).join("");

  const days = training.days ?? USUAL_DAYS;
  const beforeLong = days[(days.indexOf("long") + 6) % 7];
  const where = trainingError || (!sendTraining ? "Ticks are saved only in this browser. Sign in on the map's side menu to sync them privately to your account."
    : { loading: "Loading from your account…", waiting: "Saved on this device. Will sync when you're online.", synced: "Ticks are synced privately to your account." }[trainingState]);
  const card = (small, strong, note) => `<div class="card"><small>${small}</small><strong>${strong}</strong><small>${note}</small></div>`;
  $("fitBody").innerHTML = `<div class="tiles">
      ${card(`${RACE.km} km trail race`, left > 0 ? `${left} ${left === 1 ? "day" : "days"}` : left === 0 ? "Today" : "Finished", niceDate(RACE.date, { weekday: "short", day: "numeric", month: "short", year: "numeric" }))}
      ${week ? card(`Week ${week.n} of ${weeks.length}`, kmText(ranIn(week)), `run of ${planKm(week.km)} planned`) : ""}
      ${day ? card("Today", said(day), next ? `Next: ${said(next)}, ${niceDate(next.date, { weekday: "short" })}` : "") : now < first ? card("Starts", shortDay(first), said(weeks[0].days[0])) : ""}</div>
    <h2>Calendar</h2>${calendar}
    <p class="fit-note">Runs tick themselves once they're on the map. Tap a lifting day, a spinning class or a treadmill run to tick it. ${esc(where)}</p>
    <details id="trainingDays"${weeksOpen.get("days") ? " open" : ""}><summary>Change the days</summary>
      <p class="fit-note">Choosing a session for a day swaps it with the one that was there, in every week except the race week. Ticks move with their session.</p>
      <div class="day-picks">${DAY_NAMES.map((name, i) => `<label>${name}<select data-f="day-${i}" data-day="${i}">${USUAL_DAYS.map((s) =>
        `<option value="${s}"${s === days[i] ? " selected" : ""}>${SESSIONS[s].name}</option>`).join("")}</select></label>`).join("")}</div>
      ${beforeLong === "heavy" ? `<p>Heavy lifting is now the day before the long run, so your legs will be tired for it. A day or two after works better.</p>` : ""}</details>
    <h2>The sessions</h2><ul class="fit-basis">${USUAL_DAYS.map((s) => `<li><b>${SESSIONS[s].name}:</b> ${SESSIONS[s].about}</li>`).join("")}</ul>
    <h2>About this plan</h2><ul class="fit-basis">
      <li>It follows the pattern of Hal Higdon's plans but isn't one of them. It has three runs a week, to leave room for the lifting and spinning.</li>
      <li>The long run builds to ${planKm(Math.max(...PLAN_WEEKS.map((w) => w[2])))} three weeks before the race, with an easier week after every one to three harder ones. The last three weeks taper off.</li>
      <li>Lifting goes down before the race: half the sets on the last heavy day, and only one light day in the race week.</li>
      <li>If you miss a session, skip it rather than catching up. If you're ill or something hurts when you run, rest, and get pain that stays looked at.</li></ul>`;

  const body = $("fitBody");
  body.querySelectorAll("[data-tick]").forEach((b) => { b.onclick = () => changeTraining({ done: { [b.dataset.tick]: !training.done[b.dataset.tick] } }); });
  body.querySelectorAll("details.week > summary").forEach((s) => { s.onclick = () => weeksOpen.set(Number(s.parentElement.dataset.week), !s.parentElement.open); });
  body.querySelector("#trainingDays > summary").onclick = () => weeksOpen.set("days", !$("trainingDays").open);
  body.querySelectorAll("[data-day]").forEach((select) => { select.onchange = () => {
    const swapped = [...days], to = Number(select.dataset.day);
    swapped[days.indexOf(select.value)] = days[to];
    swapped[to] = select.value;
    changeTraining({ days: swapped });
  }; });
}
