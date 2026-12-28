// Wiring page. Step 1: the primary controller, its channels and its supplies.
import { h, table } from "./dom.js";
import { isUnconfirmed } from "./library.js";
import { KINDS, isController, controllerTags, primaryController, terminalUse } from "./wiring.js";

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
