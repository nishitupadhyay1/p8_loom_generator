// Wiring data: what a component's terminals are for. Optional in the library:
// a component without it is still wired by hand.
//
// component.wiring = {
//   role,                                  one of ROLES
//   channels: [{ id, connector, terminal, kind, signals[], common: {connector, terminal} | null, pair? }],
//   pairGroups: [[signal, ...], ...],      signal types that may share a pair of analogue inputs
//   sources:  [{ id, name, zeroName, plus: {..}, zero: {..}, plusColour, zeroColour, voltage (V), maxCurrent (mA), isolatedFrom: [text] }]
// }
// Any object may list fields in `unconfirmed`, as elsewhere in the library.

export const ROLES = ["controller", "sensor", "actuator", "relay", "supply", "busbar"];
export const KINDS = ["AI", "DI", "AO", "DO"];

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** Validate component.wiring. `report` = { err(path, msg), unc(path, key, object) }. */
export function validateWiring(component, report) {
  const w = component.wiring;
  if (w === undefined) return;
  const P = `${component.id}.wiring`;
  if (!isObj(w)) { report.err(P, "must be an object"); return; }
  if (!ROLES.includes(w.role)) report.err(`${P}.role`, `must be one of ${ROLES.join(", ")}`);

  const list = (key) => {
    if (w[key] === undefined) return [];
    if (!Array.isArray(w[key]) || !w[key].every((x) => (key === "pairGroups" ? Array.isArray(x) : isObj(x)))) {
      report.err(`${P}.${key}`, key === "pairGroups" ? "must be a list of lists" : "must be a list of objects");
      return [];
    }
    return w[key];
  };
  const terminalExists = (ref, path) => {
    const connector = isObj(ref) ? component.connectors?.find((k) => k.id === ref.connector) : null;
    if (!connector?.terminals?.some((t) => t.id === ref.terminal))
      report.err(path, `terminal ${isObj(ref) ? `${ref.connector} ${ref.terminal}` : "(missing)"} is not on this component`);
  };
  const unconfirmed = (o, path, always = []) => {
    if (o.unconfirmed !== undefined && !Array.isArray(o.unconfirmed)) { report.err(`${path}.unconfirmed`, "must be a list of field names"); return; }
    const keys = new Set([...(o.unconfirmed ?? []), ...always.filter((k) => o[k] === null || o[k] === undefined)]);
    for (const k of keys) report.unc(path, k, o);
  };
  unconfirmed(w, P);

  const channels = list("channels");
  const byId = new Map();
  channels.forEach((c, i) => {
    const path = `${P}.channels[${i}]`;
    if (typeof c.id !== "string" || !c.id) { report.err(`${path}.id`, "missing"); return; }
    if (byId.has(c.id)) report.err(path, `duplicate channel ${c.id}`);
    byId.set(c.id, c);
    const cp = `${P} ${c.id}`;
    if (!KINDS.includes(c.kind)) report.err(`${cp}.kind`, `must be one of ${KINDS.join(", ")}`);
    if (!Array.isArray(c.signals) || !c.signals.length) report.err(`${cp}.signals`, "needs at least one signal type");
    terminalExists(c, cp);
    if (c.common) terminalExists(c.common, `${cp}.common`);
    unconfirmed(c, cp, ["common"]);
  });
  for (const c of byId.values()) {
    if (c.pair !== undefined && (c.pair === c.id || byId.get(c.pair)?.pair !== c.id))
      report.err(`${P} ${c.id}.pair`, `${c.pair} must be another channel that names ${c.id} as its pair`);
  }

  const seen = new Set();
  for (const s of list("pairGroups").flat()) {
    if (seen.has(s)) report.err(`${P}.pairGroups`, `${s} is in more than one group`);
    seen.add(s);
  }
  if (w.pairGroups !== undefined) for (const c of byId.values()) {
    if (c.pair === undefined || !Array.isArray(c.signals)) continue;
    for (const s of c.signals) if (!seen.has(s)) report.err(`${P} ${c.id}.signals`, `${s} is not in any pair group`);
  }

  const sources = list("sources");
  const sourceIds = new Set();
  sources.forEach((s, i) => {
    const path = `${P}.sources[${i}]`;
    if (typeof s.id !== "string" || !s.id) { report.err(`${path}.id`, "missing"); return; }
    if (sourceIds.has(s.id)) report.err(path, `duplicate source ${s.id}`);
    sourceIds.add(s.id);
    const sp = `${P} ${s.id}`;
    terminalExists(s.plus, `${sp}.plus`);
    terminalExists(s.zero, `${sp}.zero`);
    for (const k of ["voltage", "maxCurrent"])
      if (s[k] !== null && s[k] !== undefined && !(isNum(s[k]) && s[k] > 0)) report.err(`${sp}.${k}`, "must be a positive number");
    unconfirmed(s, sp, ["voltage", "maxCurrent"]);
  });
}

export const wiringOf = (component) => component?.wiring ?? null;
export const isController = (component) => component?.wiring?.role === "controller";

/** Tags in the project whose component is a controller. */
export function controllerTags(prj, lib) {
  return prj.placements.filter((p) => isController(lib.components.find((c) => c.id === p.component))).map((p) => p.tag);
}

/** The primary controller: { tag, component }, or null. A single placed controller is primary without being chosen. */
export function primaryController(prj, lib) {
  const tags = controllerTags(prj, lib);
  const tag = tags.includes(prj.primaryController) ? prj.primaryController : tags.length === 1 ? tags[0] : null;
  if (!tag) return null;
  const id = prj.placements.find((p) => p.tag === tag).component;
  return { tag, component: lib.components.find((c) => c.id === id) };
}

/** Signal types the pair partner may use once a channel is set to `signal`. null = no restriction recorded. */
export function pairAllows(wiring, signal) {
  return wiring?.pairGroups?.find((g) => g.includes(signal)) ?? null;
}

/** What is on a terminal now: wire numbers and the reservation, if any. */
export function terminalUse(prj, tag, ref) {
  const at = (e) => e?.tag === tag && e.connector === ref.connector && e.terminal === ref.terminal;
  return {
    wires: prj.wires.filter((w) => at(w.from) || at(w.to)).map((w) => w.id),
    reservation: (prj.reservations ?? []).find(at) ?? null,
  };
}
