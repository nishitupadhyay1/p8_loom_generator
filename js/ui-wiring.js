// Wiring page: commons and busbars, then the primary controller with its channels and supplies.
import { h, table } from "./dom.js";
import { isUnconfirmed } from "./library.js";
import { KINDS, isController, controllerTags, primaryController, terminalUse } from "./wiring.js";
import { analyseCommons, holeCount, landings, pointText, proposeBusbar, acceptBusbar } from "./commons.js";

const KIND_NAMES = { AI: "Analogue inputs", DI: "Digital inputs", AO: "Analogue outputs", DO: "Relay outputs" };
const badge = () => h("span", { class: "unc", title: "Not confirmed from a source" }, "unconfirmed");
const refText = (r) => `${r.connector === "-" ? "" : `${r.connector} `}${r.terminal}`;

function val(o, key, fmt = String) {
  const v = o[key];
  if (v === null || v === undefined) return badge();
  return isUnconfirmed(o, key) ? [fmt(v), " ", badge()] : fmt(v);
}

export function renderWiring(container, state, changed) {
  const { library: lib, project: prj } = state;
  container.replaceChildren();
  const add = (...parts) => container.append(...parts.flat().filter(Boolean));
  if (!lib) { add(h("p", { class: "muted" }, "Load a library first.")); return; }
  if (!prj) { add(h("p", { class: "muted" }, "Create or open a project first.")); return; }

  const available = lib.components.filter(isController);
  if (!available.length) {
    add(h("p", { class: "warn" }, `Library rev ${lib.libraryRev} has no controller with wiring data. Load a library revision that has it.`));
    return;
  }

  const tags = controllerTags(prj, lib);
  const primary = primaryController(prj, lib);

  if (tags.length > 1) {
    add(h("p", {}, "Primary controller ",
      h("select", { id: "primary-controller", onchange: (e) => { prj.primaryController = e.target.value || null; changed(); } },
        h("option", { value: "" }, "– choose –"),
        tags.map((t) => h("option", { value: t, selected: t === primary?.tag }, t)))));
  }
  if (!tags.length) addController(add, prj, available, changed);
  if (!primary) return;

  renderCommons(add, state, changed);

  const { tag, component } = primary;
  const w = component.wiring;
  const channels = w.channels ?? [];
  const count = (k) => channels.filter((c) => c.kind === k).length;
  add(h("p", {}, h("strong", {}, `${tag} – ${component.name ?? component.id}`), ` (primary controller): ${KINDS.map((k) => `${count(k)} ${k}`).join(" · ")}`),
    w.notes ? h("p", { class: "muted" }, w.notes) : null);

  if (w.sources?.length) {
    add(h("h3", {}, "Supplies from the controller"),
      h("div", { class: "scroll" }, table(["Supply", "+ terminal", "0 V terminal", "Voltage (V)", "Maximum (mA)", "Source"],
        w.sources.map((s) => [s.name ?? s.id, refText(s.plus), refText(s.zero), val(s, "voltage"), val(s, "maxCurrent"), s.source ?? ""]))));
  }

  for (const kind of KINDS) {
    const rows = channels.filter((c) => c.kind === kind);
    if (!rows.length) continue;
    const paired = rows.some((c) => c.pair);
    add(h("h3", {}, `${KIND_NAMES[kind]} (${rows.length})`),
      h("div", { class: "scroll" }, table(
        ["Channel", "Terminal", "Common", "Signal types", ...(paired ? ["Paired with"] : []), "In use"],
        rows.map((c) => [c.id, refText(c), val(c, "common", refText), val(c, "signals", (s) => s.join(", ")),
          ...(paired ? [c.pair ?? "–"] : []), useText(terminalUse(prj, tag, c))]))));
  }
  if (w.pairGroups?.length) {
    add(h("h3", {}, "Signal types that can share a pair"),
      h("p", { class: "muted" }, "Both inputs of a pair must use types from the same line. ", isUnconfirmed(w, "pairGroups") ? badge() : null),
      h("ul", {}, w.pairGroups.map((g) => h("li", {}, g.join(", ")))));
  }
}

function useText({ wires, reservation }) {
  const parts = [];
  if (wires.length) parts.push(wires.join(", "));
  if (reservation) parts.push(`${wires.length ? "" : "free, "}reserved: ${reservation.reservedFor || reservation.packs}`);
  return parts.length ? parts.join(" · ") : h("span", { class: "ok" }, "free");
}

function addController(add, prj, available, changed) {
  const pick = h("select", { id: "add-controller" }, available.map((c) => h("option", { value: c.id }, `${c.id} – ${c.name ?? ""}`)));
  const tagIn = h("input", { id: "add-controller-tag", type: "text", size: 8, value: available[0].defaultTag ?? "" });
  pick.addEventListener("change", () => { tagIn.value = available.find((c) => c.id === pick.value).defaultTag ?? ""; });
  add(h("p", {}, "No controller in this project yet."),
    h("div", { class: "actions" }, pick, h("span", {}, "Tag "), tagIn,
      h("button", { id: "add-controller-btn", type: "button", onclick: () => {
        const tag = tagIn.value.trim();
        if (!tag || /\s/.test(tag)) { window.alert("Enter a tag without spaces."); return; }
        const existing = prj.placements.find((p) => p.tag === tag);
        if (existing?.component) { window.alert(`${tag} is already used for ${existing.component}.`); return; }
        if (existing) existing.component = pick.value;
        else prj.placements.push({ tag, component: pick.value, plate: null, x: null, y: null, rot: 0 });
        prj.primaryController = tag;
        changed();
      } }, "Add controller")));
}

function barText(bar) {
  const n = holeCount(bar);
  return h("div", {}, h("strong", {}, bar.tag), ` – ${n.free} free, ${n.used} used, ${n.reserved} reserved`);
}

function renderCommons(add, state, changed) {
  const { library: lib, project: prj } = state;
  const { commons, bars, unfed } = analyseCommons(prj, lib);
  add(h("h3", {}, "Commons and busbars"),
    h("div", { class: "scroll" }, table(["Common", "Supply terminal", "Busbars", "Free holes"], commons.map((c) => [
      c.name, pointText(c.ref),
      c.bars.length ? c.bars.map(barText) : "–",
      c.bars.length ? c.bars.reduce((s, b) => s + holeCount(b).free, 0) : "–"]))),
    unfed.length ? h("div", { class: "warn" }, "Not connected to a supply: ", unfed.map(barText)) : null,
    h("p", {}, h("label", {},
      h("input", { id: "allow-zero-link", type: "checkbox", checked: !!prj.allowZeroLink, onchange: (e) => { prj.allowZeroLink = e.target.checked; changed(); } }),
      " This project may join the 0 V of separate supplies. Leave off to keep them separate.")));

  const types = lib.components.filter((c) => c.wiring?.role === "busbar");
  if (!types.length) return;
  const f = state.busForm ??= { pack: null, from: "", to: "new", tag: "", component: types[0].id };
  if (!prj.packs.some((p) => p.id === f.pack)) f.pack = prj.packs.find((p) => p.role === "base")?.id ?? "";
  if (!types.some((c) => c.id === f.component)) f.component = types[0].id;
  const options = landings(prj, lib, f.pack);
  if (!options.some((o) => o.id === f.from)) f.from = "";
  if (f.to !== "new" && !bars.some((b) => b.tag === f.to)) f.to = "new";
  // Changing any field drops the preview, so what is accepted is always what is shown.
  const set = (k) => (e) => { f[k] = e.target.value; state.busPreview = null; renderWiringAgain(state, changed); };
  const choose = (id, k, list) => h("select", { id, onchange: set(k) }, list.map(([v, t]) => h("option", { value: v, selected: v === f[k] }, t)));

  add(h("h4", {}, "Add or link a busbar"),
    h("div", { class: "actions", style: "flex-wrap: wrap" },
      h("span", {}, "Pack "), choose("bus-pack", "pack", prj.packs.map((p) => [p.id, p.id])),
      h("span", {}, "From "), choose("bus-from", "from", [["", "– choose –"], ...options.map((o) => [o.id, o.label])]),
      h("span", {}, "To "), choose("bus-to", "to", [["new", "New busbar"], ...bars.map((b) => [b.tag, b.tag])]),
      f.to === "new" ? [h("span", {}, "Tag "), h("input", { id: "bus-tag", type: "text", size: 8, value: f.tag, oninput: (e) => { f.tag = e.target.value; state.busPreview = null; document.getElementById("bus-result")?.remove(); } }),
        types.length > 1 ? choose("bus-type", "component", types.map((c) => [c.id, `${c.id} – ${c.name ?? ""}`])) : null] : null,
      h("button", { id: "bus-preview", type: "button", onclick: () => {
        state.busPreview = proposeBusbar(prj, lib, { from: f.from, pack: f.pack, ...(f.to === "new" ? { newBar: { tag: f.tag, component: f.component } } : { toBar: f.to }) });
        renderWiringAgain(state, changed);
      } }, "Preview")));

  const p = state.busPreview;
  if (!p) return;
  if (!p.ok) { add(h("p", { id: "bus-result", class: "bad" }, p.error)); return; }
  add(h("div", { id: "bus-result", class: "editor" },
    h("div", { class: "scroll" }, table(["Wire", "From", "To", "Function", "Size", "Colour", "Marking"], [[p.wire.id, pointText(p.wire.from), pointText(p.wire.to), p.wire.function,
      p.wire.type || "not set", p.wire.colour || "not set", h("code", {}, p.marking ?? "–")]])),
    p.moved ? h("p", { class: "warn" }, `The reservation "${p.moved.reservation.reservedFor}" moves from ${pointText(p.moved.reservation)} to ${pointText(p.moved.to)}. Any add-on schedule that names the old hole must change too.`) : null,
    h("div", { class: "actions" },
      h("button", { id: "bus-accept", type: "button", onclick: () => { acceptBusbar(prj, p); state.busPreview = null; state.busForm = { ...f, from: "", to: "new", tag: "" }; changed(); } }, "Accept"),
      h("button", { type: "button", onclick: () => { state.busPreview = null; renderWiringAgain(state, changed); } }, "Cancel"))));
}

function renderWiringAgain(state, changed) {
  renderWiring(document.getElementById("wiring-view"), state, changed);
}
