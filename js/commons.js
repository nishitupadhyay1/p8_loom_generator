// Commons: each supply terminal (+ or 0 V) with everything wired to it, worked out from the wires.
// Nothing here is stored except the wires themselves and project.allowZeroLink.
import { componentById, generatedMarking, nextWireNumber, sortWires } from "./project.js";
import { terminalUse } from "./wiring.js";

const key = (r) => `${r.tag}|${r.connector}|${r.terminal}`;
export const pointText = (r) => [r.tag, r.connector === "-" ? "" : r.connector, r.terminal].filter(Boolean).join(" ");
const isBase = (prj, pack) => prj.packs.find((p) => p.id === pack)?.role === "base";

/** Every supply terminal of every placed component. One entry per terminal, even if two supplies share it. */
export function supplyTerminals(prj, lib) {
  const out = new Map();
  for (const p of prj.placements) {
    const w = componentById(lib, p.component)?.wiring;
    for (const s of w?.sources ?? []) for (const pole of ["plus", "zero"]) {
      const ref = { tag: p.tag, connector: s[pole].connector, terminal: s[pole].terminal };
      const k = key(ref);
      if (out.has(k)) continue;
      out.set(k, {
        id: k, pole, ref, source: s,
        name: pole === "plus" ? s.name ?? `${p.tag} ${s.id}` : s.zeroName ?? `${p.tag} 0 V`,
        colour: (pole === "plus" ? s.plusColour : s.zeroColour) ?? "",
      });
    }
  }
  return [...out.values()];
}

/** Placed busbars with the state of every hole. */
export function busbars(prj, lib) {
  return prj.placements.flatMap((p) => {
    const c = componentById(lib, p.component);
    if (c?.wiring?.role !== "busbar") return [];
    const holes = c.connectors.flatMap((k) => k.terminals.map((t) => {
      const ref = { tag: p.tag, connector: k.id, terminal: t.id };
      return { ref, ...terminalUse(prj, p.tag, ref) };
    }));
    return [{ tag: p.tag, component: c, holes }];
  });
}

/** Groups of connected terminals. All holes of a busbar are one point; contacts and devices are not bridged. */
function connections(prj, bars) {
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); }
    return x;
  };
  const barTags = new Set(bars.map((b) => b.tag));
  const node = (ref) => (barTags.has(ref.tag) ? `bar|${ref.tag}` : key(ref));
  for (const w of prj.wires) {
    if (!w.from?.terminal || !w.to?.terminal) continue;
    parent.set(find(node(w.from)), find(node(w.to)));
  }
  return { of: (ref) => find(node(ref)), ofBar: (tag) => find(`bar|${tag}`) };
}

/**
 * { commons: [{ ...supply terminal, bars }], unfed: [bar], joined: [[common, common, ...]] }
 * `joined` lists groups of different supply terminals that wires connect together.
 */
export function analyseCommons(prj, lib) {
  const bars = busbars(prj, lib);
  const net = connections(prj, bars);
  const supplies = supplyTerminals(prj, lib).map((s) => ({ ...s, net: net.of(s.ref) }));
  const commons = supplies.map((s) => ({ ...s, bars: bars.filter((b) => net.ofBar(b.tag) === s.net) }));
  const groups = new Map();
  for (const c of commons) groups.set(c.net, [...(groups.get(c.net) ?? []), c]);
  return {
    commons, bars,
    unfed: bars.filter((b) => !groups.has(net.ofBar(b.tag))),
    joined: [...groups.values()].filter((g) => g.length > 1),
    netOfBar: net.ofBar, net,
  };
}

export function holeCount(bar) {
  const used = bar.holes.filter((x) => x.wires.length).length;
  const reserved = bar.holes.filter((x) => !x.wires.length && x.reservation).length;
  return { total: bar.holes.length, used, reserved, free: bar.holes.length - used - reserved };
}

const packsOf = (reservation) => String(reservation?.packs ?? "").split(";").map((s) => s.trim()).filter(Boolean);

/** Holes a wire of `pack` may use now, best first. An add-on uses its reserved holes (Rule 6). */
export function openHoles(prj, bar, pack) {
  const empty = bar.holes.filter((x) => !x.wires.length);
  const mine = empty.filter((x) => packsOf(x.reservation).includes(pack));
  const free = empty.filter((x) => !x.reservation);
  if (isBase(prj, pack)) return [...free, ...mine];
  const basePoint = bar.holes.some((x) => x.reservation || x.wires.some((id) => isBase(prj, prj.wires.find((w) => w.id === id).pack)));
  return basePoint ? mine : [...mine, ...free];
}

/** Places a new busbar or link can start from: a bare supply terminal, or a hole of a bar. */
export function landings(prj, lib, pack) {
  const { commons, bars } = analyseCommons(prj, lib);
  const out = [];
  for (const c of commons) {
    const use = terminalUse(prj, c.ref.tag, c.ref);
    if (!use.wires.length && !use.reservation) out.push({ id: key(c.ref), ref: c.ref, label: `${c.name}: terminal ${pointText(c.ref)}` });
  }
  for (const b of bars) {
    const name = commons.find((c) => c.bars.some((x) => x.tag === b.tag))?.name ?? "not connected";
    const open = openHoles(prj, b, pack);
    if (open.length) { out.push({ id: key(open[0].ref), ref: open[0].ref, bar: b.tag, label: `${name}: ${b.tag} hole ${open[0].ref.terminal}` }); continue; }
    if (!isBase(prj, pack)) continue;
    // Full bar: a reserved hole can carry the link if its reservation moves to the other bar.
    for (const x of b.holes) if (!x.wires.length && x.reservation)
      out.push({ id: key(x.ref), ref: x.ref, bar: b.tag, moves: x.reservation,
        label: `${name}: ${b.tag} hole ${x.ref.terminal}, moving its reservation (${x.reservation.reservedFor})` });
  }
  return out;
}

/**
 * Work out the wire for a new busbar (`newBar: { tag, component }`) or a link to an existing bar (`toBar`).
 * Changes nothing. Returns { ok, error } or { ok, wire, marking, placement, moved }.
 */
export function proposeBusbar(prj, lib, { from, pack, newBar, toBar }) {
  const fail = (error) => ({ ok: false, error });
  const start = landings(prj, lib, pack).find((l) => l.id === from);
  if (!start) return fail("Choose where the wire starts.");
  const id = nextWireNumber(prj, pack);
  if (!id) return fail(`Pack ${pack} has no wire number left in its range.`);

  let trial = prj;
  let placement = null;
  let tag = toBar;
  if (newBar) {
    tag = String(newBar.tag ?? "").trim();
    if (!tag || /\s/.test(tag)) return fail("Enter a tag without spaces for the new busbar.");
    if (prj.placements.some((p) => p.tag === tag)) return fail(`${tag} is already used in this project.`);
    placement = { tag, component: newBar.component, plate: null, x: null, y: null, rot: 0 };
    trial = { ...prj, placements: [...prj.placements, placement] };
  }
  const state = analyseCommons(trial, lib);
  const target = state.bars.find((b) => b.tag === tag);
  if (!target) return fail("Choose the busbar to connect.");
  if (start.bar === tag) return fail("Choose two different busbars.");

  const commonOf = (net) => state.commons.filter((c) => c.net === net);
  const netA = state.net.of(start.ref), netB = state.netOfBar(tag);
  const a = commonOf(netA), b = commonOf(netB);
  if (netA === netB) return fail(`${start.bar ?? pointText(start.ref)} and ${tag} are already connected. A second link would make a loop.`);
  if (!a.length && !b.length) return fail("Neither side is connected to a supply yet. Connect one of them first.");
  if (a.length && b.length) {
    const names = `${a[0].name} and ${b[0].name}`;
    if ([...a, ...b].some((c) => c.pole !== "zero")) return fail(`${names} are different supplies and cannot be linked.`);
    if (!prj.allowZeroLink) return fail(`${names} are kept separate in this project.`);
  }

  const holes = openHoles(trial, target, pack);
  if (!holes.length) return fail(`${tag} has no hole free for ${pack}.`);
  if (start.moves && holes.length < 2) return fail(`${tag} needs two free holes: one for the link and one for the reservation that moves.`);
  const common = a[0] ?? b[0];
  const size = lib.rules.sizeRule?.[prj.variant]?.default;
  const type = lib.wireTypes.find((t) => (t.kind ?? "single") === "single" && t.size === size);
  const wire = {
    id, pack, dwg: "", from: { ...start.ref }, to: { ...holes[0].ref },
    function: start.bar ? `${common.name} link, ${start.bar} to ${tag}` : `${common.name} feed to ${tag}`,
    type: type?.id ?? "", colour: common.colour, markingOverride: null, importedMarking: null, measured: null,
    anchors: null, extLength: { from: null, to: null }, role: start.bar ? "link" : "feed",
  };
  return { ok: true, wire, placement, marking: generatedMarking(trial, lib, wire),
    moved: start.moves ? { reservation: start.moves, to: { ...holes[1].ref } } : null };
}

/** Apply an accepted proposal to the project. */
export function acceptBusbar(prj, proposal) {
  if (proposal.placement) prj.placements.push(proposal.placement);
  if (proposal.moved) Object.assign(proposal.moved.reservation, proposal.moved.to);
  prj.wires.push(proposal.wire);
  sortWires(prj);
}

/** Issues for the checks list: different supplies wired together. */
export function supplyIssues(prj, lib) {
  return analyseCommons(prj, lib).joined.flatMap((group) => {
    const names = group.map((c) => `${c.name} (${pointText(c.ref)})`).join(" and ");
    if (group.some((c) => c.pole === "plus")) return [{ code: "SHORT", target: group.map((c) => c.id).sort().join("+"), msg: `${names} are wired together` }];
    if (!prj.allowZeroLink) return [{ code: "ZERO-LINK", target: group.map((c) => c.id).sort().join("+"), msg: `${names} are joined, but this project keeps its supplies separate` }];
    return [];
  });
}
