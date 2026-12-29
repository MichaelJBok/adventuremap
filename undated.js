// The side menu's list of tracks without a date. Picking one shows it on the map; saving a date takes it off the list.
const undatedTyped = new Map(); // dates chosen but not saved yet, by track id, so a redraw keeps them
let undatedDrawn = ""; // what the list shows now: it's only rebuilt when that changes, so a sync can't interrupt typing
let undatedPicked = null; // the id of the track shown on the map
let undatedLast = null; // { id, name } of the last one dated, for Undo

function undatedTracks() {
  const order = (t) => TRACK_KINDS.indexOf(t.kind);
  return tracks.filter((t) => !t.plan && !isDated(t)).sort((a, b) => order(a) - order(b) || (b.distance || 0) - (a.distance || 0));
}

// Called whenever the tracks change.
function renderUndated() {
  const list = undatedTracks();
  $("undatedBox").hidden = !list.length && !undatedLast;
  $("undatedCount").textContent = number(list.length);
  const drawn = JSON.stringify(list.map((t) => [t.id, t.name, t.kind.name, t.distance, t.notes, kindColor(t.kind)]));
  if (drawn === undatedDrawn) return;
  undatedDrawn = drawn;
  $("undatedList").innerHTML = list.map((t) => `<li data-id="${esc(t.id)}"${t.id === undatedPicked ? ' class="picked"' : ""}>
    <button type="button" class="undated-name" aria-pressed="${t.id === undatedPicked}"><i class="dot" style="--c:${esc(kindColor(t.kind))}"></i><span>${esc(t.name || "Untitled")}
      <small>${esc(trackMeta(t))}</small>${t.notes ? `<small>${esc(t.notes)}</small>` : ""}</span></button>
    <form><input type="date" min="1950-01-01" max="${today()}" value="${esc(undatedTyped.get(t.id) ?? "")}" aria-label="Date of ${esc(t.name || "Untitled")}">
      <button type="submit">Save</button></form><small class="undated-note" aria-live="polite"></small></li>`).join("");
  $("undatedList").querySelectorAll("li").forEach((li) => {
    const { id } = li.dataset, input = li.querySelector("input");
    li.querySelector(".undated-name").onclick = () => pickUndated(id);
    input.onfocus = () => { if (undatedPicked !== id) pickUndated(id); };
    input.oninput = () => { undatedTyped.set(id, input.value); noteSameDay(li); };
    li.querySelector("form").noValidate = true; // the reason is given under the date instead
    li.querySelector("form").onsubmit = (e) => { e.preventDefault(); dateUndated(li); };
    if (input.value) noteSameDay(li);
  });
}

function pickUndated(id) {
  const t = tracks.find((x) => x.id === id);
  if (!t) return;
  popup?.remove();
  undatedPicked = id;
  markPicked();
  if (t.lines.flat().length) fitTrack(t);
  highlightTrack(t);
}

function markPicked() {
  $("undatedList").querySelectorAll("li").forEach((li) => {
    li.classList.toggle("picked", li.dataset.id === undatedPicked);
    li.querySelector(".undated-name").setAttribute("aria-pressed", String(li.dataset.id === undatedPicked));
  });
}

// What else is on the map from that day, as it may be the same outing recorded twice.
function noteSameDay(li) {
  const date = li.querySelector("input").value;
  const same = validDate(date) ? tracks.filter((t) => !t.plan && trackDate(t) === date) : [];
  li.querySelector(".undated-note").textContent = same.length
    ? `Already that day: ${same.slice(0, 3).map((t) => `${t.name || "Untitled"}, ${kmText(t.distance || 0)}`).join("; ")}${same.length > 3 ? ` and ${same.length - 3} more` : ""}` : "";
}

function setTrackDate(id, date) {
  const t = tracks.find((x) => x.id === id);
  if (!t) return null;
  const { kind, lines, ...stored } = t;
  saveTrack({ ...stored, date });
  return t;
}

function dateUndated(li) {
  const { id } = li.dataset, date = li.querySelector("input").value;
  if (!validDate(date) || date < "1950-01-01" || date > today()) {
    li.querySelector(".undated-note").textContent = "Choose a full date, up to today.";
    return;
  }
  undatedTyped.delete(id);
  if (undatedPicked === id) { undatedPicked = null; highlightTrack(null); }
  const t = tracks.find((x) => x.id === id);
  undatedLast = t && { id, name: t.name || "Untitled" };
  setTrackDate(id, date);
  $("undatedStatus").innerHTML = `${esc(undatedLast?.name)}: ${niceDate(date)}. <button type="button" class="link" id="undatedUndo">Undo</button>`;
  $("undatedUndo").onclick = () => {
    undatedTyped.set(id, date);
    setTrackDate(id, "");
    $("undatedStatus").textContent = "";
    undatedLast = null;
    renderUndated();
  };
}

// From the Fitness page: back to the map with the list open.
function openUndated() {
  setFitnessMode(false);
  setMenuHidden(false);
  $("undatedBox").open = true;
  $("undatedBox").scrollIntoView({ block: "start" });
}

$("undatedBox").ontoggle = () => {
  if ($("undatedBox").open || !undatedPicked) return;
  undatedPicked = null;
  markPicked();
  highlightTrack(null);
};

// A new base map, or one still loading when a track was picked, starts without the highlight.
map.on("style.load", () => { if (undatedPicked) highlightTrack(tracks.find((t) => t.id === undatedPicked) ?? null); });
