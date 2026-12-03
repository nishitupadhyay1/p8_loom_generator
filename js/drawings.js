// Phase 1 drawings in simple form: loom diagram per pack, combined interconnect diagram, panel layout.
// Each returns { sheet, items, title2, title3, problems[] } in paper-space mm for dxf.buildDxf.
import { SHEETS, drawingArea } from "./dxf.js";
import { resolveRef, componentById, markingOf } from "./project.js";
import { lengthUsed, routeWire, boxCorners, placementPlaced, anchorPoints, plateById } from "./geometry.js";

const TXT_W = 0.62; // average character width / height, for fitting text
const tw = (s, h) => String(s).length * h * TXT_W;
const fit = (s, h, width) => { s = String(s ?? ""); const n = Math.max(1, Math.floor(width / (h * TXT_W))); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const T = (p, s, h = 2.5, extra = {}) => ({ t: "text", p, s, h, layer: "Annotations", ...extra });
const L = (a, b, extra = {}) => ({ t: "line", a, b, layer: "Visible Narrow", ...extra });
const R = (x0, y0, x1, y1, extra = {}) => ({ t: "poly", pts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], closed: true, layer: "Visible Narrow", ...extra });
const sizeText = (lib, w) => { const t = lib.wireTypes.find((x) => x.id === w.type); return !t ? w.type : (t.kind ?? "single") === "cable" ? "Cat" : `${t.size}`; };
const endLabel = (prj, lib, ref) => {
  const r = resolveRef(prj, lib, ref);
  if (!r.terminal) return ref?.raw ? `${ref.raw.unit} ${ref.raw.terminal}` : "?";
  const t = r.terminal;
  return `${ref.tag}${r.connector.id !== "-" ? " " + r.connector.id : ""} ${t.id}${t.name && t.name !== t.id && t.mark !== t.id ? " " + t.name : ""}`;
};
function pickSheet(fits) { for (const s of ["A3", "A2", "A1", "A0"]) if (fits(s)) return s; return null; }

// ---------------------------------------------------------------- Loom diagram (graphical wire list)
export function loomDiagram(prj, lib, packId) {
  const pack = prj.packs.find((p) => p.id === packId);
  const wires = prj.wires.filter((w) => w.pack === packId);
  const problems = [];
  const tags = [...new Set(wires.flatMap((w) => [w.from?.tag, w.to?.tag]).filter(Boolean))].sort();
  const rowH = 7, headRows = 3, noteRows = 4;
  const legendRows = tags.length + 2;
  const fits = (s) => {
    const a = drawingArea(s), rows = Math.floor((a.y1 - a.y0) / rowH);
    const side = a.x1 - a.x0 >= 330 + 20 + 200; // legend beside the list
    return side ? wires.length + headRows + noteRows <= rows && legendRows <= rows : wires.length + headRows + noteRows + legendRows <= rows;
  };
  const sheet = pickSheet(fits);
  if (!sheet) { problems.push(`${wires.length} wires do not fit on one A0 sheet`); return { sheet: "A0", items: [], problems }; }
  const a = drawingArea(sheet);
  const side = a.x1 - a.x0 >= 550;
  const items = [];
  // Shared terminals within the pack (twin-entry ferrules)
  const use = new Map();
  for (const w of wires) for (const ref of [w.from, w.to]) { if (!ref?.terminal) continue; const k = `${ref.tag}|${ref.connector}|${ref.terminal}`; use.set(k, [...(use.get(k) ?? []), w.id]); }
  const twinOf = (w, ref) => { const k = `${ref.tag}|${ref.connector}|${ref.terminal}`; const ids = (use.get(k) ?? []).filter((x) => x !== w.id); return ids.length ? `TW ${ids.join(",")}` : ""; };

  // Columns: From box 70 | wire 160 | To box 70 | length 25  (330 total)
  const X = a.x0, bw = 70, lw = 160, lenX = X + bw + lw + bw + 4;
  let y = a.y1 - 4;
  items.push(T([X, y], `LOOM DIAGRAM – ${pack.drawing} – ${wires.length} WIRES`, 4));
  y -= rowH;
  items.push(T([X, y], "FROM", 2.5), T([X + bw + lw / 2, y], "WIRE · SIZE (mm²) · COLOUR  /  MARKING (BOTH ENDS)", 2.5, { align: "centre" }), T([X + bw + lw, y], "TO", 2.5), T([lenX, y], "LENGTH (mm)", 2.5));
  y -= rowH * 0.6;
  items.push(L([X, y], [lenX + 26, y]));
  for (const w of wires) {
    y -= rowH;
    const mid = y + 2.5;
    const L1 = endLabel(prj, lib, w.from), L2 = endLabel(prj, lib, w.to);
    items.push(R(X, y, X + bw, y + 5), T([X + 1.5, y + 1.5], fit(L1, 2.5, bw - 3), 2.5));
    items.push(R(X + bw + lw, y, X + 2 * bw + lw, y + 5), T([X + bw + lw + 1.5, y + 1.5], fit(L2, 2.5, bw - 3), 2.5));
    const t1 = twinOf(w, w.from), t2 = twinOf(w, w.to);
    if (t1) items.push(T([X + bw - 1, y + 5.6], t1, 1.6, { align: "right", colour: 5 }));
    if (t2) items.push(T([X + 2 * bw + lw - 1, y + 5.6], t2, 1.6, { align: "right", colour: 5 }));
    items.push(L([X + bw, mid], [X + bw + lw, mid], { layer: "Visible" }));
    items.push(T([X + bw + lw / 2, mid + 0.9], `${w.id}   ${sizeText(lib, w)}   ${w.colour || "?"}`, 2.5, { align: "centre" }));
    items.push(T([X + bw + lw / 2, mid - 3.2], fit(markingOf(prj, lib, w) ?? "", 2, lw - 4), 2, { align: "centre" }));
    const Lu = lengthUsed(prj, lib, w);
    items.push(T([lenX, y + 1.5], Lu.length !== null ? String(Lu.length) : /^EL/.test(Lu.source) ? "EL" : "TBC", 2.5));
  }
  // Notes
  let ny = y - rowH;
  const notes = [
    "NOTES: 1. MARKING PRINTED AT BOTH ENDS IN THE FORMAT < FROM / TO >.  2. TW = TWIN-ENTRY FERRULE SHARED WITH THE WIRE(S) LISTED.",
    "3. LENGTHS: MEASURED WHERE ENTERED, ELSE ESTIMATED FROM THE PANEL LAYOUT; EL = TO BE MEASURED; TBC = NOT YET KNOWN. NO CUTTING TOLERANCE.",
    "4. NO YELLOW, GREEN OR GREEN/YELLOW WIRE (EARTH BONDING). SCHEDULE: SEE THE LOOM CONNECTION SCHEDULE FOR THIS DRAWING NUMBER.",
  ];
  if (!side) ny -= 0;
  for (const n of notes) { items.push(T([X, ny], n, 2)); ny -= 4.5; }

  // Component legend
  const lx = side ? lenX + 40 : X;
  let ly = side ? a.y1 - 4 - rowH : ny - rowH;
  items.push(T([lx, ly], "COMPONENTS", 3));
  ly -= rowH;
  for (const tag of tags) {
    const pl = prj.placements.find((p) => p.tag === tag);
    const c = componentById(lib, pl?.component);
    items.push(T([lx, ly], tag, 2.5), T([lx + 18, ly], fit(c ? `${c.partNumber ?? c.id} – ${c.name ?? ""}` : "(no component)", 2.2, 175), 2.2));
    ly -= rowH * 0.8;
  }
  return { sheet, items, title2: "LOOM DIAGRAM", title3: `${pack.id} – ${prj.variant}`, problems };
}

// ---------------------------------------------------------------- Interconnect diagram (all packs)
const PACK_COLOURS = [7, 1, 5, 3, 6, 30, 4, 2];
export function interconnect(prj, lib) {
  const tags = [...new Set(prj.wires.flatMap((w) => [w.from?.tag, w.to?.tag]).filter(Boolean))].sort();
  const pairs = new Map();
  for (const w of prj.wires) {
    if (!w.from?.tag || !w.to?.tag || w.from.tag === w.to.tag) continue;
    const k = [w.from.tag, w.to.tag].sort().join("|");
    if (!pairs.has(k)) pairs.set(k, []);
    pairs.get(k).push(w);
  }
  const n = tags.length;
  const cols = Math.max(2, Math.ceil(Math.sqrt(n * 1.6)));
  const rows = Math.ceil(n / cols);
  const bw = 46, bh = 14;
  const sheet = pickSheet((s) => { const a = drawingArea(s); return (a.x1 - a.x0) / cols >= bw * 2.4 && (a.y1 - a.y0 - 40) / rows >= bh * 3; }) ?? "A0";
  const a = drawingArea(sheet);
  const cw = (a.x1 - a.x0) / cols, ch = (a.y1 - a.y0 - 40) / rows;
  const pos = new Map();
  // Busbars and the PLC near the middle helps; simple order: most-connected first, spiral from the centre is overkill – fill row by row.
  const degree = (t) => [...pairs.keys()].filter((k) => k.split("|").includes(t)).length;
  const order = [...tags].sort((x, y) => degree(y) - degree(x) || x.localeCompare(y));
  // place the most connected in the middle cells
  const cells = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push([r, c]);
  const cr = (rows - 1) / 2, cc = (cols - 1) / 2;
  cells.sort((p, q) => Math.hypot(p[0] - cr, p[1] - cc) - Math.hypot(q[0] - cr, q[1] - cc));
  order.forEach((t, i) => { const [r, c] = cells[i]; pos.set(t, [a.x0 + cw * (c + 0.5), a.y1 - 34 - ch * (r + 0.5)]); });

  const items = [T([a.x0, a.y1 - 4], `INTERCONNECT DIAGRAM – ${prj.variant} – ALL PACKS (${prj.wires.length} WIRES)`, 4)];
  const packIds = prj.packs.filter((p) => prj.wires.some((w) => w.pack === p.id)).map((p) => p.id);
  const colourOf = (id) => PACK_COLOURS[packIds.indexOf(id) % PACK_COLOURS.length];
  let lx = a.x0;
  for (const id of packIds) {
    const p = prj.packs.find((x) => x.id === id);
    items.push(L([lx, a.y1 - 14], [lx + 12, a.y1 - 14], { colour: colourOf(id), layer: "Visible" }), T([lx + 14, a.y1 - 15], `${id} ${p.drawing}`, 2.2));
    lx += tw(`${id} ${p.drawing}`, 2.2) + 30;
  }
  // Edges (clipped to box borders), label = wire numbers
  const clip = ([x, y], [tx, ty]) => {
    const dx = tx - x, dy = ty - y;
    const s = Math.min(dx ? (bw / 2) / Math.abs(dx) : Infinity, dy ? (bh / 2) / Math.abs(dy) : Infinity);
    return [x + dx * s, y + dy * s];
  };
  for (const [k, ws] of pairs) {
    const [t1, t2] = k.split("|");
    const p1 = pos.get(t1), p2 = pos.get(t2);
    const byPack = new Map();
    for (const w of ws) byPack.set(w.pack, [...(byPack.get(w.pack) ?? []), w.id]);
    let off = 0;
    for (const [pk, ids] of byPack) {
      const nx = -(p2[1] - p1[1]), ny = p2[0] - p1[0], nl = Math.hypot(nx, ny) || 1;
      const o = [nx / nl * off, ny / nl * off];
      const a1 = clip([p1[0] + o[0], p1[1] + o[1]], [p2[0] + o[0], p2[1] + o[1]]);
      const a2 = clip([p2[0] + o[0], p2[1] + o[1]], [p1[0] + o[0], p1[1] + o[1]]);
      items.push(L(a1, a2, { colour: colourOf(pk), layer: "Visible" }));
      const m = [(a1[0] + a2[0]) / 2, (a1[1] + a2[1]) / 2 + 0.8];
      items.push(T(m, fit(ids.join(","), 1.8, Math.max(30, Math.hypot(a2[0] - a1[0], a2[1] - a1[1]) - 4)), 1.8, { align: "centre", colour: colourOf(pk) }));
      off += 3;
    }
  }
  for (const t of tags) {
    const [x, y] = pos.get(t);
    const pl = prj.placements.find((p) => p.tag === t);
    const c = componentById(lib, pl?.component);
    items.push(R(x - bw / 2, y - bh / 2, x + bw / 2, y + bh / 2, { layer: "Visible" }));
    items.push(T([x, y + 1.2], t, 3.5, { align: "centre" }), T([x, y - 4.5], fit(c?.partNumber ?? c?.id ?? "", 1.8, bw - 2), 1.8, { align: "centre" }));
  }
  return { sheet, items, title2: "INTERCONNECT DIAGRAM", title3: `ALL PACKS – ${prj.variant}`, problems: [] };
}

// ---------------------------------------------------------------- Panel layout (each plate drawn flat, hinge closed)
const SCALES = [1, 2, 2.5, 5, 10, 20];
export function panelLayout(prj, lib) {
  const plates = (prj.plates ?? []).filter((p) => [p.x, p.y, p.w, p.h].every((v) => typeof v === "number"));
  const problems = [];
  if (!plates.length) return { sheet: "A3", items: [], problems: ["No plates with a size – enter them in Layout."] };
  const totalW = plates.reduce((s, p) => s + p.w, 0), maxH = Math.max(...plates.map((p) => p.h));
  let sheet = null, scale = null;
  for (const s of ["A3", "A2", "A1", "A0"]) {
    const a = drawingArea(s);
    const k = SCALES.find((sc) => totalW / sc + 30 * (plates.length - 1) <= a.x1 - a.x0 && maxH / sc + 30 <= a.y1 - a.y0);
    if (k) { sheet = s; scale = k; break; }
  }
  if (!sheet) { sheet = "A0"; scale = 20; problems.push("Plates too big for A0 at 1:20"); }
  const a = drawingArea(sheet);
  const items = [T([a.x0, a.y1 - 4], `PANEL LAYOUT – ${prj.variant} – HINGE CLOSED – SCALE 1:${scale}`, 4)];
  let ox = a.x0;
  const routes = prj.wires.map((w) => routeWire(prj, lib, w, 0)).filter((r) => r.ok);
  for (const pl of plates) {
    const mirror = pl.facing === -1; // components face -Z: draw as seen from the component side
    const sx = (x) => ox + (mirror ? (pl.x + pl.w - x) : (x - pl.x)) / scale;
    const sy = (y) => a.y0 + 10 + (y - pl.y) / scale;
    items.push(R(sx(pl.x), sy(pl.y), sx(pl.x + pl.w), sy(pl.y + pl.h), { layer: "Visible" }));
    items.push(T([ox, sy(pl.y + pl.h) + 3], `${pl.id} – ${pl.name || ""}${mirror ? " (SEEN FROM THE COMPONENT SIDE)" : ""}`, 3));
    for (const p of prj.placements) {
      if (p.plate !== pl.id || !placementPlaced(p)) continue;
      const { corners, env } = boxCorners(prj, lib, p, 0);
      const xs = corners.map((c) => c.x), ys = corners.map((c) => c.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      items.push(R(Math.min(sx(x0), sx(x1)), sy(y0), Math.max(sx(x0), sx(x1)), sy(y1), env.approx ? { colour: 30 } : {}));
      items.push(T([(sx(x0) + sx(x1)) / 2, (sy(y0) + sy(y1)) / 2 - 1], p.tag, Math.min(3, Math.max(1.6, (y1 - y0) / scale / 3)), { align: "centre" }));
    }
    for (const an of prj.anchors ?? []) {
      if (an.plate !== pl.id || ![an.x, an.y].every((v) => typeof v === "number")) continue;
      if (an.type === "line" && [an.x2, an.y2].every((v) => typeof v === "number")) {
        const w2 = (an.width || 25) / 2, dx = an.x2 - an.x, dy = an.y2 - an.y, l = Math.hypot(dx, dy) || 1;
        const nx = -dy / l * w2, ny = dx / l * w2;
        items.push({ t: "poly", pts: [[sx(an.x + nx), sy(an.y + ny)], [sx(an.x2 + nx), sy(an.y2 + ny)], [sx(an.x2 - nx), sy(an.y2 - ny)], [sx(an.x - nx), sy(an.y - ny)]], closed: true, layer: "Hidden", colour: 8 });
        items.push(T([sx((an.x + an.x2) / 2), sy((an.y + an.y2) / 2) + w2 / scale + 1], `${an.id} DUCT`, 2, { align: "centre" }));
      } else {
        items.push({ t: "circle", c: [sx(an.x), sy(an.y)], r: an.type === "exit" ? 2.5 : 1.5, layer: "Visible", colour: an.type === "exit" ? 6 : 30 });
        items.push(T([sx(an.x) + 3, sy(an.y) + 1], an.type === "exit" ? `${an.id} EXIT` : an.id, 2));
      }
    }
    // Routes: segments with both points on this plate's side of the hinge
    for (const r of routes) {
      const pts = r.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const p = pts[i], q = pts[i + 1];
        if (p.moves !== !!pl.moves || q.moves !== !!pl.moves) continue;
        items.push(L([sx(p.p.x), sy(p.p.y)], [sx(q.p.x), sy(q.p.y)], { colour: 8 }));
      }
    }
    ox += pl.w / scale + 30;
  }
  items.push(T([a.x0, a.y0 + 2], "COORDINATES IN mm, HINGE CLOSED. BOXES = COMPONENT ENVELOPES (ORANGE = SIZE UNCONFIRMED). GREY LINES = ESTIMATED WIRE ROUTES. CIRCLES = CABLE TIES / EXITS.", 2));
  return { sheet, items, title2: "PANEL LAYOUT", title3: `${prj.variant} – BACKPLATE AND HINGE PLATE`, scale, problems };
}
