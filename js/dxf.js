// DXF output on the Dynaflow A3 template (loaded by the user; never stored in the repository).
// The template is edited as group-code pairs: sheet border swapped for a bigger sheet when needed
// (title block stays the same size, bottom right), title block attributes filled, a revision row and
// status stamp added, and the drawing's own LINE / LWPOLYLINE / CIRCLE / TEXT entities appended
// to the paper space of the "Component Detail" layout.

export const SHEETS = {
  A3: { w: 420, h: 297, block: "ISO_A3_SHEET" },
  A2: { w: 594, h: 420, block: "ISO_A2_SHEET" },
  A1: { w: 841, h: 594, block: "ISO_A1_SHEET" },
  A0: { w: 1189, h: 841, block: "ISO_A0_SHEET" },
};
// Usable drawing area inside the border, above the title block and revision table (mm).
export function drawingArea(sheet) {
  const s = SHEETS[sheet];
  return { x0: 22, y0: 48, x1: s.w - 12, y1: s.h - 12 };
}
export const TITLE_ATTRS = ["TITLE_1", "TITLE 1", "TITLE 2", "TITLE 3", "MNG_REVISION", "SHEET", "CREATED_BY", "CREATED_DATE",
  "MODELLED_BY", "MODELLED_DATE", "CHECKED_BY", "CHECKED_DATE", "APPROVED_BY", "APPROVED_DATE", "MASS"];
export const LOGO_FILE = "Dynaflow New Logo (Nothing Left to Chance).png";

// ---- Pairs
export function parse(text) {
  const L = text.replace(/\r\n?/g, "\n").split("\n");
  const P = [];
  for (let i = 0; i + 1 < L.length; i += 2) P.push([L[i].trim(), L[i + 1]]);
  return P;
}
const serialise = (P) => P.map(([c, v]) => `${c.padStart(3, " ")}\n${v}`).join("\n") + "\n";

/** Check a template: returns null if usable, else a message. */
export function checkTemplate(text) {
  let P;
  try { P = parse(text); } catch { return "not a DXF file"; }
  if (!P.some(([c, v]) => c === "0" && v === "SECTION")) return "not a DXF file";
  if (!P.some(([c, v]) => c === "2" && v === "ISO_A3_SHEET")) return 'no "ISO_A3_SHEET" border block – is this the Dynaflow A3 template?';
  if (!P.some(([c, v]) => c === "2" && v === "Dynaflow A3 - Details")) return 'no "Dynaflow A3 - Details" title block';
  return null;
}

// Entity start indices in the ENTITIES section
function entities(P) {
  const s = P.findIndex(([c, v], i) => c === "0" && v === "SECTION" && P[i + 1]?.[1] === "ENTITIES");
  const out = [];
  let end = -1;
  for (let i = s + 2; i < P.length; i++) {
    if (P[i][0] === "0") {
      if (P[i][1] === "ENDSEC") { end = i; break; }
      out.push(i);
    }
  }
  return { list: out, end };
}
const entityEnd = (P, i) => { let j = i + 1; while (j < P.length && P[j][0] !== "0") j++; return j; };
const getCode = (P, i, code) => { for (let j = i + 1; j < entityEnd(P, i); j++) if (P[j][0] === code) return j; return -1; };

/**
 * Build a drawing DXF.
 * opts: { sheet, attrs:{TAG:value}, revRow:{rev,date,desc,drawn,approved}, stamp, items:[entity specs] }
 * Entity specs (paper-space mm):
 *   { t:"line", a:[x,y], b:[x,y], layer?, colour? }
 *   { t:"poly", pts:[[x,y]...], closed?, layer?, colour? }
 *   { t:"circle", c:[x,y], r, layer?, colour? }
 *   { t:"text", p:[x,y], s:text, h, align?:"left"|"centre"|"right", layer?, colour? }
 */
export function buildDxf(templateText, opts) {
  const P = parse(templateText);
  const sheet = SHEETS[opts.sheet] ?? SHEETS.A3;

  // Handles
  const hs = P.findIndex(([c, v]) => c === "9" && v === "$HANDSEED");
  let next = parseInt(P[hs + 1][1].trim(), 16);
  const handle = () => (next++).toString(16).toUpperCase();

  // Paper space owner and the two inserts
  const { list, end } = entities(P);
  let owner = null, titleIdx = -1, borderIdx = -1;
  for (const i of list) {
    if (P[i][1] !== "INSERT") continue;
    const n = P[getCode(P, i, "2")][1];
    if (n === "ISO_A3_SHEET") borderIdx = i;
    if (n === "Dynaflow A3 - Details") titleIdx = i;
    owner ??= P[getCode(P, i, "330")][1];
  }

  // Sheet size: swap the border block, move the title block (and its attributes) to the bottom right
  const dx = sheet.w - 420;
  if (borderIdx >= 0 && sheet.block !== "ISO_A3_SHEET") P[getCode(P, borderIdx, "2")][1] = sheet.block;
  if (titleIdx >= 0) {
    for (let j = titleIdx; j < P.length; j++) {
      if (j > titleIdx && P[j][0] === "0" && P[j][1] === "SEQEND") break;
      if (j > titleIdx && P[j][0] === "0" && !["ATTRIB"].includes(P[j][1])) break;
      if (P[j][0] === "10" || P[j][0] === "11") {
        // x of insert / attribute insertion and alignment points
        P[j][1] = String(Number(P[j][1]) + dx);
      }
    }
  }
  // Layout limits and header paper extents
  const setHeader = (name, x, y) => {
    const i = P.findIndex(([c, v]) => c === "9" && v === name);
    if (i < 0) return;
    for (let j = i + 1; j < i + 6; j++) { if (P[j][0] === "10") P[j][1] = String(x); if (P[j][0] === "20") P[j][1] = String(y); }
  };
  setHeader("$PLIMMAX", sheet.w, sheet.h);
  setHeader("$PEXTMAX", sheet.w, sheet.h);

  // Title block attributes
  for (let j = titleIdx + 1; j < P.length; j++) {
    if (P[j][0] !== "0") continue;
    if (P[j][1] !== "ATTRIB") break;
    const tag = P[getCode(P, j, "2")]?.[1];
    if (tag && Object.prototype.hasOwnProperty.call(opts.attrs ?? {}, tag)) {
      const vi = getCode(P, j, "1");
      if (vi >= 0) P[vi][1] = String(opts.attrs[tag] ?? "").toUpperCase();
    }
  }

  // Logo: linked image next to the DXF
  for (let i = 0; i < P.length; i++) {
    if (P[i][0] === "0" && P[i][1] === "IMAGEDEF") {
      const fi = getCode(P, i, "1");
      if (fi >= 0) P[fi][1] = LOGO_FILE;
    }
  }

  // New entities
  const items = [...(opts.items ?? [])];
  if (opts.stamp) items.push({ t: "text", p: [20, 31], s: opts.stamp, h: 5, layer: "Annotations", colour: 1 });
  if (opts.revRow) {
    // Revision history table (bottom left): columns REV 20-27, DATE 27-43, DESCRIPTION 43-99, DRAWN BY 99-116, APPROVED 116-133; data row 22.6-27.5
    const r = opts.revRow, y = 23.8, h = 2.2;
    items.push({ t: "text", p: [23.5, y], s: r.rev, h, align: "centre", layer: "BOM" });
    items.push({ t: "text", p: [35, y], s: r.date, h, align: "centre", layer: "BOM" });
    items.push({ t: "text", p: [44, y], s: r.desc, h: r.desc.length > 34 ? 1.6 : h, layer: "BOM" });
    items.push({ t: "text", p: [107.5, y], s: r.drawn, h, align: "centre", layer: "BOM" });
    items.push({ t: "text", p: [124.5, y], s: r.approved, h, align: "centre", layer: "BOM" });
  }

  const add = [];
  const head = (type, it) => {
    add.push(["0", type], ["5", handle()], ["330", owner], ["100", "AcDbEntity"], ["67", "1"], ["8", it.layer ?? "Visible Narrow"]);
    if (it.colour !== undefined) add.push(["62", String(it.colour)]);
  };
  const n = (x) => String(Math.round(x * 1000) / 1000);
  for (const it of items) {
    if (it.t === "line") {
      head("LINE", it);
      add.push(["100", "AcDbLine"], ["10", n(it.a[0])], ["20", n(it.a[1])], ["30", "0"], ["11", n(it.b[0])], ["21", n(it.b[1])], ["31", "0"]);
    } else if (it.t === "poly") {
      head("LWPOLYLINE", it);
      add.push(["100", "AcDbPolyline"], ["90", String(it.pts.length)], ["70", it.closed ? "1" : "0"]);
      for (const [x, y] of it.pts) add.push(["10", n(x)], ["20", n(y)]);
    } else if (it.t === "circle") {
      head("CIRCLE", it);
      add.push(["100", "AcDbCircle"], ["10", n(it.c[0])], ["20", n(it.c[1])], ["30", "0"], ["40", n(it.r)]);
    } else if (it.t === "text") {
      const s = String(it.s ?? "").replace(/[\r\n]+/g, " ");
      if (!s) continue;
      head("TEXT", it);
      const hal = { centre: "1", right: "2" }[it.align] ?? "0";
      add.push(["100", "AcDbText"], ["10", n(it.p[0])], ["20", n(it.p[1])], ["30", "0"], ["40", n(it.h ?? 2.5)], ["1", s], ["7", "Standard"]);
      if (hal !== "0") add.push(["72", hal], ["11", n(it.p[0])], ["21", n(it.p[1])], ["31", "0"]);
      add.push(["100", "AcDbText"]);
    }
  }
  P.splice(end, 0, ...add);
  P[hs + 1][1] = (next + 1).toString(16).toUpperCase();
  return serialise(P);
}
