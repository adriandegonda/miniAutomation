'use strict';
/* =========================================================================
   Automation – Kachelwelt in 3/4-Ansicht (Stil wie misGame)
   WASD/Pfeile: fahren · B: Baumenü · Tab: Inventar · Klick: Maschine · E: Greifarm programmieren
   ========================================================================= */

const T = 48;                        // Kachelgrösse in Welt-Pixeln (wie misGame)
let MAP_W = 34, MAP_H = 24;          // Grösse der Welt (im Level-Editor einstellbar)
const PR = 12;                       // Kollisionsradius Spieler
const SOLID_TOP = 26;                // obere Kachelzone, die man betreten darf
const SAVE_KEY = 'gameAutomation-v1';
const BELT_CAP = 3;                   // so viele Objekte passen auf ein Fliessband
const BELT_SPEED = 0.4;               // Felder pro Sekunde (langsam)
const BELT_GAP = 0.34;                // Mindestabstand zwischen Objekten (Anteil einer Kachel)
const BELT_USE = 0.3;                 // Energie pro Sekunde, solange das Band etwas befördert
const DX = [1, 0, -1, 0], DY = [0, -1, 0, 1];   // Richtung 0=rechts 1=oben 2=links 3=unten (gegen den Uhrzeigersinn)

const DRILL_TIME = 30;               // Sekunden pro Steinstück (Fels ist hart)
const WIND_STEP = 5;                 // Energie pro Knopfdruck (20× = 100)
const REPAIR_PRESSES = 10;           // so oft muss man nach einem Fehler „Reparieren“ drücken
const DRILL_CAP = 1;                 // Platz für Steinstücke auf der Bohrmaschine
const TILE_CAP = 3;                  // Steinstücke auf einer freien Kachel (Robo, Fliessband, Greifarm)
const AUTO_CAP = 3;                  // Fliessband / Greifarm legen höchstens so viele auf eine freie Kachel – das nächste geht kaputt
const CHEST_CAP = 10;                // Platz in einer Truhe
// Energie pro Block des Greifarms
const DRILL_MIN = 5;                 // Bohren fängt erst an (bzw. nach Strommangel wieder an), wenn so viel Strom da ist
const DRILL_RATE = 1;                // Bohren: Energie pro Sekunde (laufend) – 30 s × 1 = 30 pro Steinstück
const CHOP_RATE = 0.5;               // Baum fällen: mechanische Energie pro Sekunde (laufend)
const RATE_COST = { drill: DRILL_RATE, chop: CHOP_RATE };   // diese Blöcke verbrauchen laufend statt einmal
const BLOCK_COST = { saw: 15, goto: 2, gopt: 2, chop: 0, drop: 2, charge: 0, swset: 2, grip: 3, release: 3, ccw: 4, cw: 4, drill: 0, drillon: 8, drilloff: 0, horn: 5, wait: 1, repeat: 20, forever: 20, call: 1, if: 2, ifelse: 2, setvar: 1, changevar: 1 };   // warte: pro Sekunde
const SIG_HEAT_MAX = 10;              // Signale hintereinander: jedes wärmt um 1 – ab hier überhitzt der Sender
const SIG_COOL = 0.6;                 // so schnell kühlt er ab (pro Sekunde) – alle 2 s ein Signal geht dauerhaft gut
const HORN_RANGE = 6;                // so weit (in Feldern) senden Funkmodule
const ANT_RANGE = 10;                // die Antenne sendet weiter
const sendRange = m => m.type === 'horn' ? ANT_RANGE : HORN_RANGE;
const SAW_LOGS = 1, SAW_PLANKS = 5;  // Sägewerk: Platz für 1 Baumstamm und 5 Bretter
const SAW_CAP = SAW_LOGS + SAW_PLANKS;
const SAW_TIME = 5;                  // Sekunden, um einen Stamm zu zersägen
const PLANKS_PER_LOG = 5;            // aus einem Stamm werden so viele Bretter
const CHOP_TIME = 30;                // Sekunden, bis der Baumroboter einen Baum gefällt hat
const DEPOT_CAP = 6;                 // Baumstämme in einem Zwischenlager
const CHOP_CLICKS = 6;               // so oft klicken, bis man von Hand einen Baum fällt
const TREE_REGROW = 150;             // Sekunden, bis aus dem Stumpf wieder ein Baum gewachsen ist
const ROBOT_SPEED = 1.8;             // Felder pro Sekunde (Baumroboter)
const ROBOT_STEP = 0.6;              // mechanische Energie pro Feld
const CHARGE_RATE = 12;              // so schnell lädt die Ladestation (pro Sekunde)
// Energie: zwei getrennte Speicher
//  · mechanisch (m.mech): Federwerk, nur von Hand aufziehen (Kurbel) – Strom lädt es NICHT
//  · elektrisch (m.cell): nur in einer eingebauten kleinen Batterie; null = keine Batterie → kann keinen Strom speichern
// Verbraucht wird zuerst die Batterie, dann die mechanische Energie.
const CELL_CAP = 100;                // kleine Batterie
// Geräte laden ihre kleine Batterie nur langsam: höchstens CELL_IN pro Sekunde (leer → voll ≈ 50 s),
// egal woher der Strom kommt (Netz, Handgenerator, Ladestation). Kleiner Vorrat für einzelne Stösse: 1 Sekunde.
const CELL_IN = 2;
function cellBudget(o) {
  const t = time;
  const gap = t - (o.inT ?? t);
  o.inB = Math.min(CELL_IN, (o.inB ?? CELL_IN) + (gap < 0 ? CELL_IN : gap * CELL_IN));   // Zeit zurückgesprungen (neu geladen): voll
  o.inT = t;
  return o.inB;
}
const CRANK = new Set(['horn', 'robot', 'drill', 'arm']);   // haben ein Federwerk mit Kurbel (bis 100) – Fliessbänder nicht
const CELL_SLOT = new Set(['drill', 'arm', 'horn', 'meter', 'switch', 'charge', 'saw', 'robot']);   // Platz für eine kleine Batterie
// Fliessbänder speichern gar nichts: sie nehmen den Strom direkt aus dem Netz (Batterie-Station oder laufender Dieselmotor), solange sie befördern
const hasCell = m => m.cell != null;
// Ohne Batterie: Grundspeicher von BASE_CAP (m.base) – lädt sich aus dem Netz, reicht aber nur für ganz kleine Dinge
const BASE_CAP = 1;
const storeKey = m => hasCell(m) ? 'cell' : 'base';            // wo der Strom aus dem Netz landet
const storeCap = m => hasCell(m) ? CELL_CAP : BASE_CAP;
const stored = m => (hasCell(m) ? m.cell : m.base) || 0;
// am Netz einer unendlichen Stromquelle: immer genau so viel Strom, wie gebraucht wird
const onInf = m => m.infT != null && time - m.infT < 0.6 && time >= m.infT;
const avail = m => onInf(m) ? 1e6 : (m.mech || 0) + (m.cell || 0) + (m.base || 0);
function useEnergy(m, x) {
  if (onInf(m)) { m.infUse = (m.infUse || 0) + x; return; }   // kommt direkt aus der Stromquelle
  if (hasCell(m)) { const a = Math.min(m.cell, x); m.cell -= a; x -= a; }   // zuerst die Batterie
  if (x > 0 && m.base) { const a = Math.min(m.base, x); m.base -= a; x -= a; }   // dann der Grundspeicher
  if (x > 0 && m.mech) m.mech = Math.max(0, m.mech - x);                    // dann das Federwerk
}
const COLLECT_GOAL = 1000;           // so viele Steinstücke will ein Sammler (Standard – im Level-Editor pro Sammler einstellbar)
const colGoal = m => m.goal || COLLECT_GOAL;
const INV_CAP = 8;                   // Plätze im Inventar von Robo
const REACH = 2.5;                   // so weit (Felder) kann Robo etwas aufheben oder ablegen
const ROT_SLOW = 0.65;               // so viel langsamer ist man auf ganz verdorbenem Boden
const rotSlow = (tx, ty) => 1 - ROT_SLOW * Math.min(1, (rot[key(tx, ty)] || 0) * 1.5);
const blockCost = b => b.op === 'wait' ? (typeof b.s === 'object' ? BLOCK_COST.wait : Math.round(clamp(parseFloat(b.s) || 0, 0, 600) * BLOCK_COST.wait * 10) / 10) : (BLOCK_COST[b.op] || 0);

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  cam.zoom = Math.max(1, Math.min(1.6, Math.min(W, H) / 560));
}
const cam = { x: 0, y: 0, zoom: 1.3 };
addEventListener('resize', resize);
addEventListener('resize', () => { if (typeof ui !== 'undefined' && ui.build) buildBar(); });
resize();

/* ---------------------------------------------------------------- Utils */
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = t => t * t * (3 - 2 * t);
function hash2(x, y) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function shade(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const t = a < 0 ? 0 : 255, p = Math.abs(a);
  r = Math.round(r + (t - r) * p); g = Math.round(g + (t - g) * p); b = Math.round(b + (t - b) * p);
  return `rgb(${r},${g},${b})`;
}
function circle(c, x, y, r, col) { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }
function ellipse(c, x, y, rx, ry, col) { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill(); }
function shadow(c, x, y, rx, ry) { ellipse(c, x, y, rx, ry, 'rgba(40,60,30,0.22)'); }
function rrect(c, x, y, w, h, r, col) { c.fillStyle = col; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); }
function poly(c, pts, col) {
  c.fillStyle = col; c.beginPath(); c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  c.closePath(); c.fill();
}
let toastTimer = 0;
function toast(msg) {
  const el = $('toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

/* ---------------------------------------------------------------- Welt */
const key = (tx, ty) => tx + ',' + ty;
const holes = new Set();             // gelöschte Kacheln (Löcher im Spielbrett)
const inMap = (tx, ty) => tx >= 0 && ty >= 0 && tx < MAP_W && ty < MAP_H && !holes.has(tx + ',' + ty);
const onBoard = (tx, ty) => tx >= 0 && ty >= 0 && tx < MAP_W && ty < MAP_H;   // innerhalb der Grösse (auch Löcher)
const rocks = new Set();
(function makeRocks() {
  // feste Felsen (immer gleich): einige Gruppen und Einzelne
  const groups = [[6, 5], [7, 5], [6, 6], [15, 4], [24, 7], [25, 7], [25, 8], [10, 14], [11, 14], [4, 18],
    [19, 16], [20, 16], [28, 15], [29, 19], [14, 20], [30, 3], [2, 10], [17, 10]];
  for (const [x, y] of groups) rocks.add(key(x, y));
})();
const isRock = (tx, ty) => rocks.has(key(tx, ty));
// Bäume: feste Plätze (immer gleich), ein paar Wäldchen und einzelne Bäume. Gefällt → Stumpf, der wieder nachwächst
const TREE_SPOTS = [];
(function makeTrees() {
  const woods = [[4, 3], [28, 6], [5, 20], [27, 20], [16, 1], [31, 12]];
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
    if (isRock(tx, ty) || Math.hypot(tx - MAP_W / 2, ty - MAP_H / 2) < 4.5) continue;
    const wood = woods.some(([x, y]) => Math.hypot(tx - x, ty - y) < 2.6);
    if (hash2(tx * 13 + 7, ty * 5 + 3) > (wood ? 0.45 : 0.95)) TREE_SPOTS.push(key(tx, ty));
  }
})();
const trees = new Set(TREE_SPOTS);
// Gelände = Grösse, Felsen, Bäume, Löcher – wird mit dem Spielstand gespeichert und im Level-Editor als Level
let levelInfo = { intro: '', win: { k: 'msg', text: '', level: '' }, allow: null };   // Startnachricht · was passiert, wenn alle Sammler ihr Ziel erreicht haben · was gebaut werden darf (null = alles)
let levelWon = false;
let curLevel = '';                     // Name des gespielten Levels ('' = Standard / ohne Namen)
// Levels 1–3 im Menü: Level 1 ist offen, jedes weitere erst, wenn das vorherige gelöst ist
const LEVEL_COUNT = 3;   // so viele Levels werden angeboten; nach dem letzten ist das Spiel abgeschlossen
const PROG_KEY = 'gameAutomation-progress';
const progress = () => { try { return JSON.parse(localStorage.getItem(PROG_KEY)) || { solved: [] }; } catch (e) { return { solved: [] }; } };
const levelNo = n => { const r = /^\s*level\s*(\d+)\s*$/i.exec(n || ''); return r ? +r[1] : 0; };
const findLevel = no => { const all = levelsAll(), k = Object.keys(all).find(n => levelNo(n) === no); return k ? { name: k, t: all[k] } : null; };
const levelSolved = no => progress().solved.some(n => levelNo(n) === no);
const levelOpen = no => no <= 1 || levelSolved(no - 1);
function markSolved(name) {
  if (!levelNo(name)) return;
  const p = progress(); if (!p.solved.includes(name)) p.solved.push(name);
  try { localStorage.setItem(PROG_KEY, JSON.stringify(p)); } catch (e) { /* egal */ }
}
const terrainData = () => ({ w: MAP_W, h: MAP_H, rocks: [...rocks], trees: [...TREE_SPOTS], holes: [...holes],
  collectors: machines.filter(m => m.type === 'collector').map(m => ({ tx: m.tx, ty: m.ty, goal: colGoal(m) })),
  signs: machines.filter(m => m.type === 'sign').map(m => ({ tx: m.tx, ty: m.ty, short: m.short || '', long: m.long || '' })), intro: levelInfo.intro, ...(levelInfo.introAlign ? { introAlign: levelInfo.introAlign } : {}), ...(levelInfo.start ? { start: { ...levelInfo.start } } : {}), win: { ...levelInfo.win }, allow: levelInfo.allow ? [...levelInfo.allow] : null,
  items: Object.fromEntries(Object.entries(items).filter(([k, a]) => { const om = a.length && machineAt(...k.split(',').map(Number)); return a.length && (!om || om.type === 'drill'); }).map(([k, a]) => [k, a.filter(it => ITEM_NAMES[it])])),
  loot: loot.map(l => ({ ...l })),
  ipos: Object.fromEntries(Object.entries(ipos).filter(([k, p]) => (items[k] || []).length && !machineAt(...k.split(',').map(Number))).map(([k, p]) => [k, p.slice(0, items[k].length)])) });
// Level speichern: Gelände + alle Maschinen (ohne laufende Programme, Bänder leer, Sammler auf 0)
const levelData = () => ({ ...terrainData(), nextId,
  machines: machines.map(m => { const q = { ...machineData(m), running: false, ...(m.type === 'belt' ? { bp: [], bs: [] } : {}), ...(m.type === 'collector' ? { got: 0 } : {}) }; delete q.freed; delete q.unlocked; return q; }),   // freigeschaltet: gilt nur im laufenden Spiel
  cables: cables.map(c => ({ ...c })), ctrls: ctrls.map(c => ({ ...c })) });
const DEFAULT_TERRAIN = { w: MAP_W, h: MAP_H, rocks: [...rocks], trees: [...TREE_SPOTS], holes: [], collectors: [], intro: '', win: { k: 'msg', text: '', level: '' } };   // das eingebaute Standard-Level
function applyTerrain(t) {
  MAP_W = clamp(Math.round(+t.w || 34), 6, 120); MAP_H = clamp(Math.round(+t.h || 24), 6, 120);
  const ok = k => { const [x, y] = k.split(',').map(Number); return x >= 0 && y >= 0 && x < MAP_W && y < MAP_H; };
  holes.clear(); for (const k of t.holes || []) if (ok(k)) holes.add(k);
  rocks.clear(); for (const k of t.rocks || []) if (ok(k) && !holes.has(k)) rocks.add(k);
  TREE_SPOTS.length = 0; for (const k of t.trees || []) if (ok(k) && !holes.has(k) && !rocks.has(k)) TREE_SPOTS.push(k);
  trees.clear(); for (const k of TREE_SPOTS) if (!(k in stumps)) trees.add(k);
  levelInfo = { intro: String(t.intro || ''), introAlign: t.introAlign === 'left' ? 'left' : '', start: t.start && Number.isFinite(+t.start.x) && Number.isFinite(+t.start.y) ? { x: Math.round(+t.start.x), y: Math.round(+t.start.y) } : null, win: { k: 'msg', text: '', level: '', ...(t.win || {}) }, allow: Array.isArray(t.allow) ? t.allow.filter(id => typeof id === 'string') : null };
  if (typeof buildBar === 'function' && $('buildbar')) { buildBar(); if (ui.tool && !toolAllowed(ui.tool)) selectTool(null); }
  groundCache = null;
}
let stumps = {};                     // 'x,y' -> Sekunden, bis der Baum nachgewachsen ist
const isTree = (tx, ty) => trees.has(key(tx, ty));
const treeHits = {};                 // 'x,y' -> Klicks beim Fällen von Hand
function fellTree(k) { trees.delete(k); stumps[k] = TREE_REGROW; delete treeHits[k]; const [x, y] = k.split(',').map(Number); fx.push({ k: 'tfall', x: x * T + T / 2, y: y * T + T * 0.8, t: 0, d: 0.7, s: hash2(x, y) > 0.5 ? 1 : -1 }); }
// nach dem Laden: Bäume = feste Plätze ohne Stümpfe; wo etwas steht oder liegt, ist er gefällt
function syncTrees() {
  trees.clear();
  for (const k of TREE_SPOTS) if (!(k in stumps)) trees.add(k);
  const cut = k => { if (trees.has(k)) { trees.delete(k); stumps[k] = TREE_REGROW; } };
  for (const m of machines) cut(key(m.tx, m.ty));
  for (const k in items) if (items[k].length) cut(k);
}
function updateTrees(dt) {
  for (const k in stumps) {
    if ((stumps[k] -= dt) > 0) continue;
    const [x, y] = k.split(',').map(Number);
    const busy = machineAt(x, y) || (items[k] || []).length || lootAt(x, y) || (Math.floor(player.x / T) === x && Math.floor(player.y / T) === y);
    if (busy) { stumps[k] = 3; continue; }   // erst wachsen, wenn der Platz frei ist
    delete stumps[k]; trees.add(k);
  }
}
// Materialien
const ITEM_NAMES = { stone: 'Steinstück', log: 'Baumstamm', plank: 'Brett' };
const countOf = (tx, ty, it) => (items[key(tx, ty)] || []).filter(x => x === it).length;
// Modul als Gegenstand (in der Hand, in der Kiste …): 'mod:radio', 'mod:adv', 'mod:cell:37' (Batterie mit Ladung)
const modOf = it => typeof it === 'string' && it.startsWith('mod:') ? { k: it.split(':')[1], e: +(it.split(':')[2] || 0) } : null;
const modItem = (k, e) => k === 'cell' ? 'mod:cell:' + Math.round(+e || 0) : 'mod:' + k;
const itemName = it => modOf(it) ? MOD_NAMES[modOf(it).k] : ITEM_NAMES[it] || 'Stück';
const carryMod = () => modOf(player.carry) ? modOf(player.carry).k : null;   // Modul in Robos Händen   // Modul in Robos Händen

let machines = [];                   // { id, type:'drill'|'arm', tx, ty, dir, ... }
let items = {};                      // 'x,y' -> ['stone', ...]
let ipos = {};                       // 'x,y' -> [[dx, dy] | null, ...]: genaue Lage der Stücke am Boden (parallel zu items; null = Standardplatz)
let rot = {};                        // 'x,y' -> 0..1: wie stark der Boden durch Dieselabgas verdorben ist
let ctrls = [];                      // { a: Schaltstation, b: Ziel } – rote Steuerkabel
let cables = [];                     // { a: id, b: id } – Kabel vom Mast zu einer Maschine
let nextId = 1;
const player = { x: (MAP_W / 2) * T, y: (MAP_H / 2) * T + 10, dir: { x: 0, y: 1 }, moving: false, phase: 0, inv: [], carry: null, work: null };   // inv: getragene Module · carry: Objekt in der Hand · work: haut Stein / fällt Baum
let loot = [];                       // Module am Boden: { k: 'cell'|'radio'|'adv', e?, tx, ty }
// Nachschlagen per Index statt jedes Mal alle Maschinen zu durchsuchen (wird bei Änderungen neu aufgebaut)
let posIdx = null, idIdx = null;
function machinesChanged() { posIdx = null; idIdx = null; }
function machineAt(tx, ty) {
  if (!posIdx) { posIdx = new Map(); for (const m of machines) { const k = m.tx * 4096 + m.ty; if (!posIdx.has(k)) posIdx.set(k, m); } }
  return posIdx.get(tx * 4096 + ty) || null;
}
function byId(id) {
  if (!idIdx) { idIdx = new Map(); for (const m of machines) idIdx.set(m.id, m); }
  return idIdx.get(id);
}
const alive = m => !!m && byId(m.id) === m;   // steht die Maschine noch?
const blocked = (tx, ty) => { if (!inMap(tx, ty) || isRock(tx, ty) || isTree(tx, ty)) return true; const m = machineAt(tx, ty); return !!m && m.type !== 'belt' && m.type !== 'robot'; };   // über Fliessbänder kann man laufen, durch den Roboter auch
const tileItems = (tx, ty) => items[key(tx, ty)] || (items[key(tx, ty)] = []);
function takeItem(tx, ty) {
  const a = items[key(tx, ty)]; if (!a || !a.length) return null;
  lidOpen(tx, ty);
  const m = machineAt(tx, ty);
  if (!m) { const p = ipos[key(tx, ty)]; if (p) { p.length = Math.min(p.length, a.length - 1); if (!p.length) delete ipos[key(tx, ty)]; } }   // Lage des obersten Stücks weg
  if (m && m.type === 'saw') { const i = a.lastIndexOf('plank'); if (i >= 0) return a.splice(i, 1)[0]; }   // zuerst die fertigen Bretter
  if (m && m.type === 'belt') {          // Greifer nimmt das Objekt, das der Mitte am nächsten ist
    beltSync(m);
    let k = 0; m.bp.forEach((p, i) => { if (Math.abs(p - 0.5) < Math.abs(m.bp[k] - 0.5)) k = i; });
    m.bp.splice(k, 1); m.bs.splice(k, 1);
  }
  return a.pop();
}
// Sammler: nimmt Steinstücke an und gibt sie nie wieder her
function collect(m, landed = false) {   // landed: ist schon hineingeflogen (Robo) – gleich zählen, nicht nochmals hineinfallen lassen
  m.got = (m.got || 0) + 1;
  if (m.vis == null) m.vis = m.got - 1;
  const x = m.tx * T + T / 2, y = m.ty * T;
  if (landed) { m.vis = Math.min(m.got, (m.vis || 0) + 1); m.flash = 0.5; fx.push({ k: 'plus', x, y: y - 8, t: 0, d: 0.9 }); }
  else fx.push({ k: 'cdrop', m, x, y0: y - 2, y1: y + 14, t: 0, d: 0.35 });   // Stein fällt sichtbar hinein, dann „+1“
  if (m.got >= colGoal(m)) colUnlock(m);
  if (m.got === colGoal(m)) { toast(`🎉 ${m.name}: ${colGoal(m)} Steinstücke gesammelt – Ziel erreicht!`); puff(m.tx * T + T / 2, m.ty * T + 10, 16, 'rgba(255,214,90,0.95)'); checkWin(); }
}
// Sammler am Ziel: das im Level-Editor gewählte Objekt wird freigeschaltet (Tafel lesbar, Sperren weg)
function colUnlock(m) {
  if (!m.unlock || m.unlocked) return;
  m.unlocked = true;
  const o = byId(m.unlock); if (!o) return;
  o.freed = true;
  toast(`🔓 ${o.name} freigeschaltet`);
  unlockFx(o);
  if (ui.popup === o) renderPopup();
}
// nicht lesbar → lesbar: Puff (Wolke, goldener Ring, Funken) und ein heller Klang
function unlockFx(o) {
  const x = o.tx * T + T / 2, y = o.ty * T + (o.type === 'sign' ? 8 : 14);
  puff(x, y + 10, 22, 'rgba(255,255,255,0.9)');
  puff(x, y, 16, 'rgba(255,214,90,0.95)');
  fx.push({ k: 'ring', x, y, t: 0, d: 0.6, col: 'rgba(255,200,60,0.95)' }, { k: 'ring', x, y, t: -0.12, d: 0.6, col: 'rgba(255,255,255,0.9)' });
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; fx.push({ k: 'dust', x, y, vx: Math.cos(a) * 90, vy: Math.sin(a) * 60 - 20, t: 0, d: 0.55, r: 2, col: i % 2 ? 'rgba(255,236,140,1)' : 'rgba(255,180,60,1)' }); }
  unlockSound();
}
function unlockSound() {
  if (typeof actx === 'undefined' || !actx) return;
  const t0 = actx.currentTime, out = actx.createGain(); out.gain.value = 0.07; out.connect(actx.destination);
  // weiches „Puff“: kurzes Rauschen
  const n = actx.createBuffer(1, Math.floor(actx.sampleRate * 0.25), actx.sampleRate), d = n.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const ns = actx.createBufferSource(), nf = actx.createBiquadFilter(), ng = actx.createGain();
  ns.buffer = n; nf.type = 'lowpass'; nf.frequency.value = 1200; ng.gain.value = 1.2;
  ns.connect(nf); nf.connect(ng); ng.connect(out); ns.start(t0);
  // dann ein aufsteigendes Glitzern
  [784, 988, 1175, 1568].forEach((f, i) => {
    const o = actx.createOscillator(), g = actx.createGain(), s0 = t0 + 0.08 + i * 0.07;
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0, s0); g.gain.linearRampToValueAtTime(1, s0 + 0.01); g.gain.exponentialRampToValueAtTime(0.001, s0 + 0.35);
    o.connect(g); g.connect(out); o.start(s0); o.stop(s0 + 0.4);
  });
}
function lidOpen(tx, ty) { const m = machineAt(tx, ty); if (m && m.type === 'chest') m.open = 0.9; }
// wie viele Steinstücke auf einer Kachel Platz haben
function capacity(tx, ty) {
  if (!inMap(tx, ty) || isRock(tx, ty) || isTree(tx, ty)) return 0;
  const m = machineAt(tx, ty);
  if (m && m.type === 'collector') return m.got < colGoal(m) ? Infinity : 0;   // bleibt nicht als Haufen liegen
  if (m) return m.type === 'depot' ? DEPOT_CAP : m.type === 'drill' ? DRILL_CAP : m.type === 'chest' ? CHEST_CAP : m.type === 'belt' ? BELT_CAP : m.type === 'saw' ? SAW_CAP : 0;
  return TILE_CAP;
}
// freie Kachel (ohne Maschine), auf der schon AUTO_CAP Stücke liegen – Fliessband und Greifarm legen nichts mehr dazu
const groundFull = (tx, ty) => inMap(tx, ty) && !isRock(tx, ty) && !isTree(tx, ty) && !machineAt(tx, ty) && (items[key(tx, ty)] || []).length >= AUTO_CAP;
const hasRoom = (tx, ty) => (items[key(tx, ty)] || []).length < capacity(tx, ty);
// warum etwas hier nicht abgelegt werden kann (null = geht)
function putProblem(tx, ty, it) {
  const m = machineAt(tx, ty);
  if (m && m.type === 'saw') {
    if (it !== 'log') return 'Ins Sägewerk passen nur Baumstämme';
    if (countOf(tx, ty, 'log') >= SAW_LOGS) return 'Im Sägewerk liegt schon ein Baumstamm';
    return null;
  }
  if (m && m.type === 'collector') return it !== 'stone' ? 'Der Sammler nimmt nur Steinstücke' : m.got >= colGoal(m) ? 'Der Sammler ist voll – Ziel erreicht' : null;
  if (m && m.type === 'depot' && it !== 'log') return 'Ins Zwischenlager passen nur Baumstämme';
  if (m && m.type === 'drill' && it !== 'stone') return 'Auf die Bohrmaschine passen nur Steinstücke';
  if (!hasRoom(tx, ty)) return m && m.type === 'saw' ? 'Das Sägewerk ist voll' : 'Hier ist kein Platz zum Ablegen';
  return null;
}
function putItem(tx, ty, it, pos = null, landed = false) {   // pos: [dx, dy] in der Kachel (nur am Boden) – sonst der Standardplatz
  if (putProblem(tx, ty, it)) return false;
  const m = machineAt(tx, ty);
  if (!m) {
    const k = key(tx, ty), n = (items[k] || []).length;
    if (!n) delete ipos[k];
    if (pos || ipos[k]) { const p = ipos[k] || (ipos[k] = []); p.length = Math.min(p.length, n); while (p.length < n) p.push(null); p.push(pos ? [Math.round(pos[0]), Math.round(pos[1])] : null); }
  }
  if (m && m.type === 'collector') { collect(m, landed); return true; }        // abgegeben: zählt, kommt nicht mehr heraus
  if (m && m.type === 'belt') { beltSync(m); beltInsert(m, 0.5); }   // landet in der Mitte des Bands
  tileItems(tx, ty).push(it); lidOpen(tx, ty); return true;
}
/* Fliessband: m.bp = Positionen der Objekte entlang des Bands (0 = Anfang, 1 = Ende), vorderstes zuerst;
   m.bs = Seite, von der das Objekt hereingekommen ist (für Abzweigungen; null = von hinten/aus der Mitte) */
function beltRelax(m) {
  const pr = m.bp.map((p, i) => [p, m.bs[i] ?? null]).sort((a, b) => b[0] - a[0]);
  const bp = pr.map(x => x[0]);
  for (let i = 0; i < bp.length; i++) bp[i] = Math.min(bp[i], i ? bp[i - 1] - BELT_GAP : 1);
  for (let i = bp.length - 1; i >= 0; i--) bp[i] = Math.max(bp[i], i < bp.length - 1 ? bp[i + 1] + BELT_GAP : 0);
  for (let i = 0; i < bp.length; i++) bp[i] = Math.min(1, bp[i]);
  m.bp = bp; m.bs = pr.map(x => x[1]);
}
function beltInsert(m, p, side = null) { m.bp.push(p); m.bs.push(side); beltRelax(m); }
function beltSync(m) {
  const n = tileItems(m.tx, m.ty).length;
  if (!Array.isArray(m.bp)) m.bp = [];
  if (!Array.isArray(m.bs)) m.bs = [];
  // kaputte Positionen (z. B. aus altem Spielstand) reparieren – sonst blockieren unsichtbare Steine das Band
  if (m.bp.some(p => typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1)) {
    m.bp = m.bp.map(p => typeof p === 'number' && Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0.5);
    while (m.bs.length < m.bp.length) m.bs.push(null);
    m.bs.length = m.bp.length;
    beltRelax(m);
  }
  while (m.bs.length < m.bp.length) m.bs.push(null);
  m.bs.length = m.bp.length;
  while (m.bp.length > n) { m.bp.pop(); m.bs.pop(); }
  while (m.bp.length < n) beltInsert(m, 0.5);
}
const beltNext = m => {
  const o = machineAt(m.tx + DX[m.dir], m.ty + DY[m.dir]);
  return o && o.type === 'belt' && o.dir !== (m.dir + 2) % 4 ? o : null;   // nicht Kopf an Kopf
};
// Strom fliesst zu jedem direkt angrenzenden Band, egal in welche Richtung es läuft
const beltNeighbors = m => m.disabled ? [] : [0, 1, 2, 3].map(d => machineAt(m.tx + DX[d], m.ty + DY[d])).filter(o => o && o.type === 'belt' && !o.disabled);
function beltPowerGroup(m) {
  const seen = new Set([m]), todo = [m];
  while (todo.length) for (const o of beltNeighbors(todo.pop())) if (!seen.has(o)) { seen.add(o); todo.push(o); }
  return seen;
}
// Strom fürs Band direkt aus dem Netz: zuerst ein laufender Dieselmotor, sonst die vollste Batterie-Station
function beltSources(m, dt) {
  if ((m.scan = (m.scan || 0) - dt) <= 0 || !m.net) { m.scan = 0.25; m.net = network(m); }   // Netz nicht jedes Bild neu suchen
  let diesel = null, bat = null;
  for (const o of m.net) {
    if (o.disabled || !alive(o)) continue;
    if (o.type === 'source') return o;   // unendlich
    if (o.type === 'diesel' && o.on && !o.broken && o.fuel > 0) diesel = o;
    else if (o.type === 'bat' && o.energy > 0 && (!bat || o.energy > bat.energy)) bat = o;
  }
  return diesel || bat;
}
function beltDraw(src, amount) {
  if (src.type === 'source') { src.used = (src.used || 0) + amount; src.flow = 0.3; return; }
  if (src.type === 'diesel') src.load = (src.load || 0) + amount;   // zählt beim Motor als Abnahme (kein Überschuss)
  else { src.energy = Math.max(0, src.energy - amount); src.flow = 0.3; }
}
// steht der Roboter wirklich auf dem Band? Mitte des Fusses (Raupen) muss auf der Bandfläche liegen –
// nicht nur irgendwo auf der Kachel. Geprüft wird der Abstand zur Mittellinie des Bands (gerade, Kurve, Abzweigung).
const BELT_HALF = 11;                                   // halbe Bandbreite (wie gezeichnet)
const playerFoot = () => ({ x: player.x, y: player.y - 5 });
function playerOn(m) {
  const f = playerFoot();
  if (Math.floor(f.x / T) !== m.tx || Math.floor(f.y / T) !== m.ty) return false;   // Fuss auf einer anderen Kachel
  const j = beltJunction(m), sides = j ? j.filter(s => s !== (m.dir + 2) % 4).concat((m.dir + 2) % 4) : [undefined];
  for (const sd of sides) {
    let prev = null;
    for (let i = 0; i <= 20; i++) {
      const q = beltPoint(m, i / 20, sd);
      if (prev) {   // Abstand zum Teilstück prev → q
        const vx = q.x - prev.x, vy = q.y - prev.y, l2 = vx * vx + vy * vy;
        const t = l2 ? clamp(((f.x - prev.x) * vx + (f.y - prev.y) * vy) / l2, 0, 1) : 0;
        if (Math.hypot(f.x - prev.x - vx * t, f.y - prev.y - vy * t) <= BELT_HALF) return true;
      }
      prev = q;
    }
  }
  return false;
}
function updateBelt(m, dt) {
  beltSync(m);
  const bp = m.bp, a = tileItems(m.tx, m.ty), rider = playerOn(m);
  m.jam = false; m.nopower = false;
  if (m.disabled) return;
  if (!bp.length && !rider) return;
  const src = beltSources(m, dt);
  if (!src) { m.nopower = true; return; }
  const step = BELT_SPEED * dt;
  let moved = false;
  if (rider) {   // wer auf dem Band steht, wird mitgezogen
    const x0 = player.x, y0 = player.y;
    movePlayer(DX[m.dir] * step * T, DY[m.dir] * step * T);
    if (player.x !== x0 || player.y !== y0) moved = true;
  }
  for (let i = 0; i < bp.length; i++) {
    const np = Math.min(bp[i] + step, i ? bp[i - 1] - BELT_GAP : 1);
    if (np > bp[i]) {
      // Zulauf einer Abzweigung bewegt sich nur, wenn darauf gerade etwas fährt
      if (bp[i] < 0.5 && m.bs[i] != null) { const ao = m.aoff || (m.aoff = {}); ao[m.bs[i]] = (ao[m.bs[i]] || 0) + (np - bp[i]); }
      if (np - bp[i] > 1e-6) moved = true;
      bp[i] = np;   // immer übernehmen – auch winzige Reste, sonst bleibt ein Stein bei 0,9999999 hängen
    }
  }
  if (bp.length && bp[0] >= 1 - 1e-6) {   // am Ende (Rundungsfehler beim Aufsummieren erlauben)
    const nx = beltNext(m);
    if (nx) beltSync(nx);
    // weiter aufs nächste Band, wenn dort am Anfang Platz ist – sonst staut es sich zurück
    const col = !nx && machineAt(m.tx + DX[m.dir], m.ty + DY[m.dir]);
    if (col && col.type === 'collector' && !putProblem(col.tx, col.ty, a[0])) {   // fällt in den Sammler
      bp.shift(); m.bs.shift(); putItem(col.tx, col.ty, a.shift()); moved = true;
    } else if (!nx) {                 // kein Band mehr: fällt auf die Kachel davor – liegen dort schon 3, geht es kaputt
      const q = beltPoint(m, 1), tx2 = m.tx + DX[m.dir], ty2 = m.ty + DY[m.dir];
      bp.shift(); m.bs.shift(); const it = a.shift(); moved = true;
      const pos = [clamp(q.x + DX[m.dir] * 12 - tx2 * T + (Math.random() - 0.5) * 6, 8, T - 8), clamp(q.y + 4 + DY[m.dir] * 12 - ty2 * T + (Math.random() - 0.5) * 4, 12, T - 4)];
      if (inMap(tx2, ty2) && !machineAt(tx2, ty2) && !groundFull(tx2, ty2) && putItem(tx2, ty2, it, pos)) puff(tx2 * T + pos[0], ty2 * T + pos[1], 2, 'rgba(200,190,170,0.7)');
      else { fx.push({ k: 'fall', x: q.x, y: q.y + 4, dx: DX[m.dir], dy: DY[m.dir], t: 0, d: 0.18, it }); spillDirt(tx2, ty2); }
    } else if (nx.bp.length < BELT_CAP && (!nx.bp.length || nx.bp[nx.bp.length - 1] >= BELT_GAP - 1e-6)) {
      bp.shift(); m.bs.shift(); tileItems(nx.tx, nx.ty).push(a.shift()); nx.bp.push(0); nx.bs.push((m.dir + 2) % 4); moved = true;
    } else m.jam = true;       // nächstes Band voll → staut sich zurück
  }
  if (moved) { m.off = (m.off || 0) + step; beltDraw(src, BELT_USE * dt); }
}

// Wo Material vom Bandende auf den Boden fällt, wird er langsam schmutzig (wie beim Dieselmotor, heilt genauso)
const SPILL_DIRT = 0.12, SPILL_NEAR = 0.035;   // pro heruntergefallenem Stück: Aufprallfeld · direkte Nachbarn
function spillDirt(tx, ty) {
  const add = (x, y, v) => { if (inMap(x, y)) { const k = key(x, y); rot[k] = Math.min(1, (rot[k] || 0) + v); } };
  add(tx, ty, SPILL_DIRT);
  for (let d = 0; d < 4; d++) add(tx + DX[d], ty + DY[d], SPILL_NEAR);
}

// Programm einer Maschine = mehrere Skripte, jedes mit eigenem Startereignis
const newScript = trigger => ({ id: 's' + Math.random().toString(36).slice(2, 9), trigger, body: [], ...(trigger === 'meas' ? { what: 'b', cmp: 'lt', val: 20 } : {}) });
const newMeasScript = (o = {}) => Object.assign(newScript('meas'), o);
const scriptsOf = m => m.scripts || (m.scripts = []);
const sigOf = x => (x && x.sig) || 'A';             // Name eines Signals (Skript oder Block), Standard „A“
const trigKey = sc => sc.trigger === 'meas' ? sc.id : sigOf(sc);   // Signalname, beim Messwert-Ereignis das Skript selbst
const hasTrigger = (m, k, sig) => scriptsOf(m).some(sc => sc.trigger === k && (sig == null || trigKey(sc) === sig));
const hasBlocks = (m, k, sig) => scriptsOf(m).some(sc => sc.trigger !== 'none' && (!k || sc.trigger === k) && (sig == null || trigKey(sc) === sig) && sc.body.length);   // 'none' = lose Blöcke, laufen nie
const TRASH_ICON = '<svg class="ico-trash" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h11M6 4V2.6c0-.3.3-.6.6-.6h2.8c.3 0 .6.3.6.6V4M3.8 4l.7 9.4c0 .6.5 1.1 1.1 1.1h4.8c.6 0 1.1-.5 1.1-1.1L12.2 4M6.6 6.8v4.9M9.4 6.8v4.9"/></svg>';   // Papierkorb als Linien-Icon (statt Emoji)
const MACHINE_NAMES = { source: 'Stromquelle', collector: 'Sammler', drill: 'Bohrmaschine', arm: 'Greifarm', chest: 'Kiste', mast: 'Mast', gen: 'Handgenerator', bat: 'Batterie', horn: 'Antenne', belt: 'Fliessband', diesel: 'Dieselmotor', meter: 'Messstation', switch: 'Schaltstation', saw: 'Sägewerk', robot: 'Baumroboter', charge: 'Ladestation', depot: 'Zwischenlager', sign: 'Tafel' };
function newMachine(type, tx, ty, dir) {
  const m = { id: nextId++, type, tx, ty, dir, energy: 0, broken: false, repair: 0, crank: 0, crankTo: 0 };
  if (type === 'switch') Object.assign(m, { scripts: [newScript('start')], run: null, act: null, cur: null, pend: null, errUid: null, heard: 0 });
  if (type === 'meter') Object.assign(m, { scripts: [newMeasScript()], run: null, act: null, cur: null, pend: null, errUid: null, heard: 0 });
  if (type === 'drill' || type === 'horn') Object.assign(m, { prog: 0, pending: false, scripts: [newScript('start')], run: null, act: null, cur: null, pend: null, errUid: null, heard: 0 });
  if (type === 'arm') Object.assign(m, { ang: dir * Math.PI / 2, held: null, closed: false, drop: 0, scripts: [newScript('start')], run: null, act: null, cur: null, pend: null, errUid: null, heard: 0 });
  if (type === 'chest') m.open = 0;
  if (type === 'saw') Object.assign(m, { prog: 0, scripts: [newScript('start')], run: null, act: null, cur: null, pend: null, errUid: null, heard: 0 });
  if (type === 'robot') Object.assign(m, { held: null, walk: null, scripts: [newScript('start')], run: null, act: null, cur: null, pend: null, errUid: null, heard: 0 });
  if (type === 'belt') Object.assign(m, { bp: [], bs: [], off: 0 });
  if (type === 'gen') Object.assign(m, { spin: 0, spinTo: 0, glow: 0 });
  if (type === 'diesel') Object.assign(m, { on: true, fuel: DIESEL_CAP, working: false });
  if (type === 'collector') m.got = 0;
  if (type === 'sign') Object.assign(m, { short: '', long: '' });   // Tafel: kurzer Text (steht drauf) · langer Text (mit E lesen)
  if (CELL_SLOT.has(type)) { delete m.energy; m.cell = null; }   // neu gebaut: ohne Batterie – die muss man einbauen
  if (CRANK.has(type)) m.mech = 0;
  m.name = MACHINE_NAMES[type] + ' ' + (machines.filter(o => o.type === type).length + 1);
  return m;
}

/* ------------------------------------------------------------ Speichern */
// eine Maschine zum Speichern (Spielstand und Level)
function machineData(m) {
  return { ...(m.locked ? { locked: true } : {}), ...(m.progLock ? { progLock: true } : {}), ...(m.freed ? { freed: true } : {}), ...(m.sealed ? { sealed: true } : {}), ...(m.finish ? { finish: true } : {}), ...(m.autoStart ? { autoStart: true } : {}), ...(m.align ? { align: m.align } : {}),
    ...(m.unlock ? { unlock: m.unlock } : {}), ...(m.unlocked ? { unlocked: true } : {}), ...({ ...(m.disabled ? { disabled: true } : {}), ...(m.ctrl ? { ctrl: true } : {}), ...(m.radio ? { radio: true } : {}), ...(m.adv ? { adv: true } : {}),
      ...(CELL_SLOT.has(m.type) ? { cell: hasCell(m) ? m.cell : null, ...(m.base ? { base: m.base } : {}) } : {}), ...(CRANK.has(m.type) ? { mech: m.mech || 0 } : {}), ...(m.type === 'collector' ? { got: m.got || 0, ...(m.goal ? { goal: m.goal } : {}) } : {}),
      ...(m.type === 'chest' || m.type === 'mast' || m.type === 'gen' || m.type === 'bat' || m.type === 'diesel' || m.type === 'charge' || m.type === 'depot' || m.type === 'collector' || m.type === 'sign' || m.type === 'source'
      ? { id: m.id, type: m.type, name: m.name, tx: m.tx, ty: m.ty, dir: m.dir, ...(m.type === 'bat' ? { energy: m.energy } : {}), ...(m.type === 'sign' ? { short: m.short || '', long: m.long || '' } : {}),
          ...(m.type === 'diesel' ? { on: m.on, fuel: m.fuel, over: m.over || 0, broken: m.broken, repair: m.repair, error: m.error } : {}) }
      : m.type === 'belt' ? { id: m.id, type: m.type, name: m.name, tx: m.tx, ty: m.ty, dir: m.dir, bp: m.bp, bs: m.bs }
      : m.type === 'drill' || m.type === 'horn' || m.type === 'meter' || m.type === 'switch' || m.type === 'saw'
      ? { id: m.id, type: m.type, name: m.name, tx: m.tx, ty: m.ty, dir: m.dir, broken: m.broken, repair: m.repair,
          scripts: scriptsOf(m), funcs: m.funcs || [], vars: m.vars || [], vals: m.vals || {}, manualSig: m.manualSig, manualPitch: m.manualPitch, running: armRunning(m) ? runTag(m) : false }
      : { id: m.id, type: m.type, name: m.name, tx: m.tx, ty: m.ty, dir: m.dir, broken: m.broken, repair: m.repair,
          held: m.held, ...(m.type === 'arm' && m.closed && !m.held ? { closed: true } : {}), scripts: scriptsOf(m), funcs: m.funcs || [], vars: m.vars || [], vals: m.vals || {}, running: armRunning(m) ? runTag(m) : false }) }) };
}
function saveData() {
  return {
    player: { x: player.x, y: player.y, ...(player.carry ? { carry: player.carry, ...(carryMod() === 'cell' ? { carryE: player.carryE || 0 } : {}) } : {}) },
    terrain: terrainData(), ...(levelWon ? { won: true } : {}), ...(curLevel ? { level: curLevel } : {}),
    items, ipos, nextId, cables, ctrls, loot,
    stumps: Object.fromEntries(Object.entries(stumps).map(([k, v]) => [k, Math.round(v)])),
    rot: Object.fromEntries(Object.entries(rot).map(([k, v]) => [k, Math.round(v * 1000) / 1000])),
    modV: 4,   // 1: Funkmodule · 2: Antenne mit Häkchen, Schaltstation schaltet alle · 3: 3 Advanced-Module · 4: 5 Advanced-Module
    machines: machines.map(machineData),
  };
}
function save() {
  const data = saveData();
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch (e) { /* voll / gesperrt */ }
}
const runTag = m => m.runKind === 'manual' ? false : m.runKind === 'stone' || m.runKind === 'idle' ? m.runKind : m.runKind === 'horn' ? 'horn:' + (m.runSig || 'A') : m.runKind === 'meas' ? 'meas:' + m.runSig : 'start';
function load() {
  let d; try { d = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { d = null; }
  if (!d) {   // allererster Start: mit Level 1 beginnen (falls vorhanden), sonst Standardwelt
    const l1 = findLevel(1);
    if (l1) { startWorld(l1.t, false, l1.name); if ($('lvlName')) $('lvlName').value = l1.name; return; }
    loot = startLoot(); startBoardAnim(); return;
  }
  loadData(d);
  refreshSigns();
}
// Tafeln des Levels: Text immer aus der aktuellen Level-Datei (ein alter Spielstand behält sonst den alten Text)
function refreshSigns() {
  const lv = curLevel && levelsAll()[curLevel]; if (!lv || !Array.isArray(lv.machines)) return;
  for (const m of machines) {
    if (m.type !== 'sign' || !m.locked) continue;
    const s = lv.machines.find(o => o.type === 'sign' && o.tx === m.tx && o.ty === m.ty); if (!s) continue;
    for (const k of ['short', 'long', 'align', 'finish']) if (k in s) m[k] = s[k]; else delete m[k];
  }
}
// Spielstand übernehmen (aus dem Speicher oder beim Rückgängigmachen im Editor)
function loadData(d) {
  if (d.terrain) { stumps = d.stumps || {}; applyTerrain(d.terrain); }
  levelWon = !!d.won; curLevel = typeof d.level === 'string' ? d.level : '';
  player.x = d.player.x; player.y = d.player.y;
  const oldInv = Array.isArray(d.player.inv) ? d.player.inv.filter(it => it && MOD_NAMES[it.k]) : [];   // alter Spielstand: Inventar → neben Robo auf den Boden (unten)
  player.inv = [];
  const dc = d.player.carry; player.carry = ITEM_NAMES[dc] || (typeof dc === 'string' && dc.startsWith('mod:') && MOD_NAMES[dc.slice(4)]) ? dc : null; player.carryE = +d.player.carryE || 0; player.work = null; player.carryHide = false;
  loot = Array.isArray(d.loot) ? d.loot.filter(it => it && MOD_NAMES[it.k]) : null;   // alter Spielstand: Module neu verteilen (unten)
  items = d.items || {}; ipos = d.ipos || {}; nextId = d.nextId || 1; cables = d.cables || []; ctrls = d.ctrls || []; rot = d.rot || {}; stumps = d.stumps || {};
  machines = (d.machines || []).map(s => reviveMachine(s, d));
  const ids = new Set(machines.map(m => m.id));
  cables = cables.filter(c => ids.has(c.a) && ids.has(c.b));
  ctrls = ctrls.filter(c => ids.has(c.a) && ids.has(c.b));
  machinesChanged();
  if (!loot) loot = startLoot();
  if (typeof oldInv !== 'undefined' && oldInv.length) dropMods(oldInv, Math.floor(player.x / T), Math.floor((player.y - 5) / T));
  else if ((d.modV || 0) < 4) loot.push(...startLoot().filter(l => l.k === 'adv').slice((d.modV || 0) >= 3 ? 3 : 0).filter(l => !lootAt(l.tx, l.ty)));   // neu: Advanced-Module in der Welt (früher nur 3)
  syncTrees();
}
// gespeicherte Maschine wieder aufbauen (Spielstand oder Level); d = ganze Speicherung (für alte Versionen)
function reviveMachine(s, d) {
    const m = newMachine(s.type, s.tx, s.ty, s.dir);
    Object.assign(m, s); m.id = s.id; delete m.advOff;
    if (m.type === 'diesel') delete m.disabled;   // Diesel hat keinen Ein/Aus-Schalter mehr   // Advanced-Chip hat keinen eigenen Schalter mehr
    // Spielstand vor den getrennten Speichern: alles war „energy“. Roboter → Federwerk, sonst → kleine Batterie
    if (CELL_SLOT.has(m.type) && !('cell' in s)) {
      const e = clamp(+s.energy || 0, 0, 100);
      m.cell = m.type === 'robot' ? 0 : e;
      if (CRANK.has(m.type)) m.mech = m.type === 'robot' ? e : 0;
    }
    if (CELL_SLOT.has(m.type)) delete m.energy;
    if (!CRANK.has(m.type)) delete m.mech;   // z. B. Fliessbänder: haben kein Federwerk mehr
    if (m.type === 'belt') {                   // … und keine Batterie mehr: eine früher eingebaute kommt ins Inventar
      delete m.cell; delete m.energy;
    }
    // alter Spielstand: ein Programm + ein Startereignis → ein Skript
    if (PROGRAMMABLE.has(m.type) && !s.scripts) m.scripts = [{ ...newScript(s.trigger || 'start'), body: s.program || [] }];
    delete m.program; delete m.trigger;
    if (m.type === 'meter') {   // früher: Regeln im Popup → jetzt je ein Skript „Wenn Messwert … → sende Signal“
      if (!s.scripts) {
        m.scripts = (s.alarms || []).map(a => newMeasScript({ what: a.what, cmp: a.cmp, val: a.val, body: [{ op: 'horn', uid: 'b' + Math.random().toString(36).slice(2, 10), sig: a.sig || 'A', pitch: 660 }] }));
        if (!m.scripts.length) m.scripts = [newMeasScript()];
      }
      delete m.alarms;
      for (const sc of scriptsOf(m)) sc.on = false;   // nach dem Laden neu prüfen (gilt die Bedingung, wird gleich gesendet)
      Object.assign(m, { run: null, act: null, cur: null, pend: null, errUid: null });
    }
    // nur die Antenne kann senden: alte Sende-Blöcke aus anderen Programmen entfernen
    // Spielstand aus der Zeit vor den Funkmodulen: wer schon Signale benutzt, bekommt das Modul eingebaut
    if (!d.modV && RADIO_SLOT.has(m.type) && usesRadio(m)) m.radio = true;
    if ((d.modV || 0) < 2 && m.type === 'horn') m.radio = true;   // Antennen hatten den Funk früher fest eingebaut
    if ((d.modV || 0) < 2 && m.type === 'switch')                  // Schalt-Blöcke von früher: Ziel fällt weg, gilt für alle
      for (const sc of scriptsOf(m)) (function fix(l) { for (const b of l) { if (b.op === 'swset') { b.mode = b.mode === 'off' ? 'deact' : 'act'; delete b.mid; } kidsOf(b).forEach(fix); } })(sc.body);
    let runKind = s.running === true ? (hasTrigger(m, 'start') ? 'start' : 'horn') : s.running, runSig;
    if (typeof runKind === 'string' && runKind.startsWith('horn')) { runSig = runKind.split(':')[1] || 'A'; runKind = 'horn'; }
    if (typeof runKind === 'string' && runKind.startsWith('meas:')) { runSig = runKind.slice(5); runKind = 'meas'; }
    if (m.type === 'horn' && /^Horn /.test(m.name)) m.name = m.name.replace(/^Horn /, 'Antenne ');
    if (m.type === 'chest' && /^Truhe /.test(m.name)) m.name = m.name.replace(/^Truhe /, 'Kiste ');
    if (m.type === 'diesel' && /^Dieselgenerator /.test(m.name)) m.name = m.name.replace(/^Dieselgenerator /, 'Dieselmotor ');
    if (m.type === 'robot') { m.walk = null; m.goalKey = null; }
    if (m.type === 'drill' || m.type === 'horn' || m.type === 'meter' || m.type === 'switch' || m.type === 'robot' || m.type === 'saw') { m.prog = 0; delete m.running; if (runKind) { startProgram(m, runKind, runSig, true); m.sigCheck = false; } }
    if (m.type === 'arm') { m.ang = m.dir * Math.PI / 2; m.closed = !!m.held || m.closed === true; delete m.running; if (runKind) { startProgram(m, runKind, runSig, true); m.sigCheck = false; } }
  return m;
}
setInterval(save, 1500);
addEventListener('beforeunload', save);
addEventListener('DOMContentLoaded', () => {
  const t = $('cableToggle');
  if (t) { t.checked = ui.showCables; t.addEventListener('change', () => setShowCables(t.checked)); }
  const b = $('btnStopAll');
  if (b) b.addEventListener('click', () => { stopAll(); b.blur(); });
  // Ton und Level-Editor: Schalter im ⚙-Feld oben links (nicht mehr im Menü)
  const snd = $('soundToggle'), sndLbl = $('soundLbl'), ed = $('editorToggle');
  const sndShow = () => { if (sndLbl) sndLbl.textContent = settings.sound ? '🔊 Ton' : '🔇 Ton'; };
  if (snd) { snd.checked = !!settings.sound; sndShow(); snd.addEventListener('change', () => { setSetting('sound', snd.checked); sndShow(); toast(settings.sound ? '🔊 Ton an' : '🔇 Ton aus'); snd.blur(); }); }
  if (ed) { ed.checked = !!settings.editor; ed.addEventListener('change', () => { setSetting('editor', ed.checked); toast(settings.editor ? '🗺 Level-Editor an – Taste L' : 'Level-Editor aus'); ed.blur(); }); }
  // Oben links: ℹ klappt die Steuerung auf/zu, ⚙ Kabel/Alles stoppen/Auslastung – nur eines offen, Zustand gemerkt
  const HUD_KEY = 'gameAutomation-hud';
  const setHud = id => {
    document.querySelectorAll('#hud .hud-item').forEach(it => {
      const on = it.dataset.p === id;
      it.classList.toggle('open', on);
      $(it.dataset.p).classList.toggle('hidden', !on);
    });
    try { localStorage.setItem(HUD_KEY, id || ''); } catch (e) { /* egal */ }
  };
  document.querySelectorAll('#hud .hud-item').forEach(it => {
    const btn = it.querySelector('.hud-ic');
    btn.addEventListener('click', () => { setHud(it.classList.contains('open') ? '' : it.dataset.p); btn.blur(); });
  });
  let hudStart = ''; try { hudStart = localStorage.getItem(HUD_KEY) || ''; } catch (e) { /* egal */ }
  setHud(hudStart === 'help' || hudStart === 'sideBar' ? hudStart : '');
});
// Ein/Aus: jede Station (ausser Kiste) lässt sich ausschalten. Ausgeschaltet ist sie vom Netz getrennt,
// leitet keinen Strom weiter, nimmt keinen auf, führt kein Programm aus und reagiert auf nichts.
// Der Dieselmotor hat dafür schon seinen eigenen Schalter (m.on).
// Dieselmotor: kein Ein/Aus-Schalter – nur „Einschalten“/„Ausschalten“ (m.on)
const CAN_TOGGLE = m => m.type !== 'source' && m.type !== 'chest' && m.type !== 'depot' && m.type !== 'collector' && m.type !== 'diesel';
// Funkmodul (Sender/Empfänger): nur damit kann eine Station Signale senden und empfangen.
// Funkmodule und kleine Batterien sind Gegenstände: Robo trägt sie im Inventar, baut sie ein und aus
// und kann sie am Boden ablegen. Neue Maschinen haben keine; in der Welt liegen zu Beginn ein paar herum.
const RADIO_SLOT = new Set(['horn', 'arm', 'drill', 'meter', 'switch', 'robot', 'saw']);
const canRadio = m => RADIO_SLOT.has(m.type) && !!m.radio;
// benutzt das Programm Signale? (Ereignis „Signal empfangen“ oder Block „sende Signal“)
function usesRadio(m) {
  const walk = l => l.some(b => b.op === 'horn' || kidsOf(b).some(walk));
  return scriptsOf(m).some(sc => sc.trigger === 'horn' || walk(sc.body)) || (m.funcs || []).some(f => walk(f.body));
}
const MOD_NAMES = { cell: 'Batterie', radio: 'Funkmodul', adv: 'Advanced-Chip' };
const MOD_ICON = { cell: '🔋', radio: '📡', adv: '🧠' };
// Advanced-Modul (vorerst nur Greifarm): erkennt, ob ein Stein unter dem Greifer liegt. Eingebaut lässt es sich ein- und ausschalten.
const ADV_SLOT = new Set(['arm']);
const MOD_SLOT = { cell: CELL_SLOT, radio: RADIO_SLOT, adv: ADV_SLOT };
const hasMod = (m, k) => k === 'cell' ? hasCell(m) : !!m[k];
const modLabel = it => MOD_ICON[it.k] + ' ' + MOD_NAMES[it.k] + (it.k === 'cell' ? ` (⚡ ${Math.round(it.e || 0)} / ${CELL_CAP})` : '');
const invFind = k => player.inv.findIndex(it => it.k === k);
// passt das Modul in diese Maschine? (null = ja)
function modProblem(m, k) {
  if (k === 'cell') return !CELL_SLOT.has(m.type) ? `${m.name} hat keinen Platz für eine Batterie` : hasCell(m) ? 'Hier ist schon eine Batterie eingebaut' : null;
  if (k === 'adv') return !ADV_SLOT.has(m.type) ? `${m.name} hat keinen Platz für ein Advanced-Chip (nur Greifarme)` : m.adv ? 'Hier ist schon ein Advanced-Chip eingebaut' : null;
  return !RADIO_SLOT.has(m.type) ? `${m.name} hat keinen Platz für ein Funkmodul` : m.radio ? 'Hier ist schon ein Funkmodul eingebaut' : null;
}
function modsChanged(m) {
  for (const o of machines) o.scan = 0;
  if (ui.popup === m) renderPopup();
  renderInv();
  if (typeof progArm !== 'undefined' && progArm === m) { renderPalette(); renderWs(); progRefreshRun(); }
}
// Modul aus dem Inventar (Platz i) einbauen
function installMod(m, i) {
  const it = player.inv[i]; if (!it) return false;
  const why = modProblem(m, it.k);
  if (why) { toast(why); return false; }
  player.inv.splice(i, 1);
  if (it.k === 'cell') m.cell = clamp(+it.e || 0, 0, CELL_CAP); else if (it.k === 'adv') m.adv = true; else m.radio = true;
  if (ui.held != null) ui.held = null;
  toast(`${MOD_ICON[it.k]} ${MOD_NAMES[it.k]} in ${m.name} eingebaut`);
  modsChanged(m);
  return true;
}
// Modul ausbauen → ins Inventar
function removeMod(m, k) {
  if (!hasMod(m, k)) return;
  if (player.carry || player.work) { toast('Robo hat die Hände nicht frei – erst ablegen (E)'); return; }
  if (k === 'adv' && hasTrigger(m, 'stone') && !confirm('Das Programm wartet auf „Stein unter dem Greifarm“. Ohne Advanced-Chip startet es nicht mehr. Trotzdem ausbauen?')) return;
  if (k === 'radio' && usesRadio(m) && !confirm('Das Programm benutzt Signale. Ohne Funkmodul empfängt die Station nichts mehr und geht beim Senden kaputt. Trotzdem ausbauen?')) return;
  player.carryE = k === 'cell' ? Math.round(m.cell * 10) / 10 : 0;
  if (k === 'cell') m.cell = null; else m[k] = false;
  player.carry = 'mod:' + k; player.carryHide = true;   // fliegt in Robos Hände
  const h = handPos();
  fx.push({ k: 'fly', it: player.carry, x0: m.tx * T + T / 2, y0: m.ty * T + 14, x1: h.x, y1: h.y, t: 0, d: 0.4, up: 30, take: true });
  toast(`${MOD_ICON[k]} ${MOD_NAMES[k]} ausgebaut – Robo hat es in den Händen`);
  modsChanged(m);
}
// Module auf freie Felder legen (an der Stelle oder rundherum)
function dropMods(list, tx, ty) {
  for (const it of list) {
    let spot = null;
    for (let r = 0; r <= 3 && !spot; r++) for (let y = ty - r; y <= ty + r && !spot; y++) for (let x = tx - r; x <= tx + r && !spot; x++)
      if (inMap(x, y) && !isRock(x, y) && !isTree(x, y) && !machineAt(x, y) && !lootAt(x, y) && !(items[key(x, y)] || []).length) spot = { x, y };
    if (spot) loot.push(it.k === 'cell' ? { k: 'cell', e: +it.e || 0, tx: spot.x, ty: spot.y } : { k: it.k, tx: spot.x, ty: spot.y });
  }
}
// ein- oder ausbauen (aus dem Inventar)
function toggleMod(m, k) {
  if (hasMod(m, k)) { removeMod(m, k); return; }
  const i = invFind(k);
  if (i < 0) { toast(`Kein${k === 'cell' ? 'e Batterie' : k === 'adv' ? ' Advanced-Chip' : ' Funkmodul'} im Inventar – erst aufsammeln oder woanders ausbauen`); return; }
  installMod(m, i);
}
const toggleRadio = m => toggleMod(m, 'radio');
// Advanced-Chip eingebaut? (Ein/Aus gibt es nur für die Automatisierung als Ganzes)
const canAdv = m => ADV_SLOT.has(m.type) && !!m.adv;
const ADV_USE = 1;   // „Wenn Stein unter dem Greifarm“ überwachen kostet Strom pro Sekunde
// liegt ein Stein auf der Kachel unter dem Greifer?
const stoneUnder = m => { const t = armTarget(m); return (items[key(t.x, t.y)] || []).includes('stone'); };
// Modul-Plätze im Popup: links steht, wofür der Platz ist, rechts der Platz selbst (wie im Inventar).
// Eingebaut: das Modul ist im Platz zu sehen (anklicken = ausbauen). Leer: anklicken, gehaltenes Modul
// anklicken oder aus dem Inventar hierher ziehen = einsetzen.
const MOD_SLOT_LABEL = { cell: 'Batterie', radio: 'Funk', adv: 'Chip' };
function modSlot(m, k) {
  const has = hasMod(m, k), nm = MOD_NAMES[k];
  let slot;
  if (has) slot = `<button class="inv-slot ms-slot full" data-a="modout" data-k="${k}" title="${nm} – anklicken zum Ausbauen (Robo nimmt es in die Hände)">${MOD_ICON[k]}${k === 'cell' ? `<small>${Math.round(m.cell)}</small>` : ''}</button>`;
  else {
    const held = carryMod() === k;
    slot = `<button class="inv-slot ms-slot empty ${held ? 'ready' : ''}" data-a="modin" data-k="${k}" ${held ? '' : 'disabled'} title="${held ? `Platz für ${nm} – anklicken: das Modul aus Robos Händen einbauen` : `Platz für ${nm} – Modul vom Boden nehmen (E) und mit E vor der Maschine einbauen`}"></button>`;
  }
  return `<div class="ms-row"><span>${MOD_SLOT_LABEL[k]}</span>${slot}</div>`;
}
const modKinds = m => ['cell', 'radio', 'adv'].filter(k => MOD_SLOT[k].has(m.type));
const modsHtml = m => modKinds(m).length ? `<div class="mod-sec"><div class="mod-h">Module</div><div class="ms-grid">${modKinds(m).map(k => modSlot(m, k)).join('')}</div></div>` : '';
const modSig = m => (hasCell(m) ? 'C' : '') + (m.radio ? 'R' : '') + (m.adv ? 'A' : '') + (carryMod() || '');

/* ---------- Inventar (unten in der Mitte) und Module am Boden */
function renderInv() {   // Robo hat kein Inventar mehr: Module trägt er in den Händen
  const el0 = $('inv'); if (el0) el0.classList.add('hidden');
  return;
  const el = $('inv'); if (!el) return;
  let h = `<div class="inv-h">Inventar <span>${player.inv.length} / ${INV_CAP}</span></div><div class="inv-slots">`;
  for (let i = 0; i < INV_CAP; i++) {
    const it = player.inv[i];
    h += it ? `<button class="inv-slot ${ui.held === i ? 'sel' : ''}" data-i="${i}" draggable="true" title="${modLabel(it)} – anklicken, dann Maschine (einbauen) oder freies Feld (ablegen)">${MOD_ICON[it.k]}${it.k === 'cell' ? `<small>${Math.round(it.e || 0)}</small>` : ''}</button>`
      : '<div class="inv-slot empty"></div>';
  }
  h += '</div>';
  h += `<div class="inv-hint">✋ In der Hand: ${player.carry ? itemName(player.carry) + ' · E = ablegen (Kiste, Fliessband, Boden …)' : 'nichts · E = nehmen / Stein hauen'}</div>`;
  if (ui.held != null && player.inv[ui.held]) h += `<div class="inv-hint">${modLabel(player.inv[ui.held])}: Klick auf Maschine = einbauen · auf freies Feld = ablegen · Esc = loslassen</div>`;
  el.innerHTML = h;
}
// Inventar mit Tab öffnen / schliessen
function toggleInv(on = $('inv').classList.contains('hidden')) {
  $('inv').classList.toggle('hidden', !on);
  if (!on && ui.held != null) dropHeld();
  if (on) { renderInv(); positionInv(); }
}
// Inventar steht links neben Robo (1,5 Kacheln Abstand) und fährt mit; ist links kein Platz, rechts
function positionInv() {
  const el = $('inv');
  if (el.classList.contains('hidden')) return;
  const w = el.offsetWidth, h = el.offsetHeight, GAP = T * 1.5, half = 16;   // Robo ist etwa 32 px breit
  const l = worldToScreen(player.x - half - GAP, player.y - 30), r = worldToScreen(player.x + half + GAP, 0);
  let x = l.x - w;
  if (x < 10) x = r.x + w <= W - 10 ? r.x : 10;
  el.style.left = Math.round(x) + 'px';
  el.style.top = Math.round(clamp(l.y - h / 2, 10, H - h - 10)) + 'px';
}
function holdInv(i) {
  if (ui.held === i || !player.inv[i]) { dropHeld(); return; }
  if (ui.tool) selectTool(null);
  if (ui.build) toggleBuild(false);
  if (ui.cable) cancelCable();
  ui.held = i;
  document.body.classList.add('placing');
  renderInv();
}
let invDrag = null;   // Inventar-Platz, der gerade per Ziehen unterwegs ist
function dropHeld() { ui.held = null; document.body.classList.remove('placing'); renderInv(); }
const lootAt = (tx, ty) => loot.find(l => l.tx === tx && l.ty === ty) || null;
/* ---------- Robo: Stein hauen, Baum fällen, tragen, nehmen, ablegen – alles mit E, auf dem Feld direkt vor Robo */
const HAND_MINE_TIME = 15;   // Sekunden (E gedrückt halten), bis Robo ein Steinstück aus dem Fels gehauen hat
const HAND_CHOP_TIME = 8;    // Sekunden (E gedrückt halten), bis Robo einen Baum gefällt hat
const TAKE_FROM = new Set(['drill', 'belt', 'chest', 'depot', 'saw']);                // hier nimmt Robo einzelne Objekte heraus
const PUT_INTO = new Set(['drill', 'belt', 'chest', 'depot', 'saw', 'collector']);    // hier kann er etwas hineinlegen
const FLAT = new Set(['belt']);                                                       // flach: Robo kann darauf stehen
// Blickrichtung auf 4 Richtungen: 0 rechts, 1 oben, 2 links, 3 unten
const faceDir = () => Math.abs(player.dir.x) >= Math.abs(player.dir.y) ? (player.dir.x >= 0 ? 0 : 2) : (player.dir.y < 0 ? 1 : 3);
// das Feld direkt vor Robo (links, rechts, oben, unten). Steht er von oben schon im vorderen Teil eines Felsens/Baums
// (3/4-Ansicht), ist es dieses Feld
function frontTile() {
  const f = playerFoot(), ox = Math.floor(f.x / T), oy = Math.floor(f.y / T);
  const m = machineAt(ox, oy);
  if (isRock(ox, oy) || isTree(ox, oy) || (m && !FLAT.has(m.type))) return { x: ox, y: oy };
  const d = faceDir();
  return { x: ox + DX[d], y: oy + DY[d] };
}
// was E auf diesem Feld tun würde (null = nichts). put: ↓ neben dem E · ground: kein Hinweis
function actionAt(t) {
  if (!inMap(t.x, t.y)) return null;
  const m = machineAt(t.x, t.y), c = player.carry, base = { tx: t.x, ty: t.y, m }, cm = carryMod();
  if (cm) {   // Modul in den Händen: in eine Maschine einbauen oder auf den Boden legen
    if (m && m.type === 'chest') return hasRoom(m.tx, m.ty) ? { ...base, k: 'put', mod: cm } : { ...base, k: 'bad', why: 'Die Kiste ist voll' };   // verstauen
    if (m) { const why = modProblem(m, cm); return why ? { ...base, k: 'bad', why } : { ...base, k: 'put', mod: cm }; }
    if (isRock(t.x, t.y) || isTree(t.x, t.y)) return { ...base, k: 'bad', why: 'Hier kann man nichts ablegen' };
    if (lootAt(t.x, t.y) || (items[key(t.x, t.y)] || []).length) return { ...base, k: 'bad', why: 'Hier liegt schon etwas' };
    return { ...base, k: 'put', ground: true, mod: cm };
  }
  if (m) {
    if (c && PUT_INTO.has(m.type)) {
      const why = putProblem(m.tx, m.ty, c);
      if (!why) return { ...base, k: 'put' };
      if (!PROGRAMMABLE.has(m.type)) return { ...base, k: 'bad', why };
    }
    if (!c && m.type === 'chest' && (items[key(m.tx, m.ty)] || []).some(modOf)) return { ...base, k: 'open' };   // Module in der Kiste: Inhalt zeigen, Robo bekommt das angeklickte
    if (!c && TAKE_FROM.has(m.type) && (items[key(m.tx, m.ty)] || []).length) return { ...base, k: 'take' };
    if (m.type === 'sign') return { ...base, k: signSealed(m) ? 'nosign' : 'sign' };
    if (m.type !== 'mast') return { ...base, k: 'open' };   // E = Fenster der Maschine öffnen (Mast: kein E)
    return null;
  }
  if (isRock(t.x, t.y)) return c ? { ...base, k: 'bad', why: 'Erst die Hände frei machen' } : { ...base, k: 'mine' };
  if (isTree(t.x, t.y)) return c ? { ...base, k: 'bad', why: 'Erst die Hände frei machen' } : { ...base, k: 'chop' };
  if (c) return putProblem(t.x, t.y, c) ? null : { ...base, k: 'put', ground: true };
  const l = !c && lootAt(t.x, t.y);   // Modul am Boden: mit E in die Hände
  if (l) return { ...base, k: 'take', loot: l, ix: l.tx * T + T / 2, iy: l.ty * T + T * 0.66 - 4 };
  return null;   // Steinstücke am Boden: nur über itemInFront – das E steht dann genau über dem Stück
}
// Hände leer: das Objekt (Steinstück, Stamm …) direkt vor Robo – nach seiner Lage, nicht nach der Kachel.
// Am Boden und auf Fliessbändern; das oberste/mittlere Stück, das man wirklich nehmen würde
function itemInFront() {
  const f = playerFoot(), l = Math.hypot(player.dir.x, player.dir.y) || 1, dx = player.dir.x / l, dy = player.dir.y / l;
  const px = f.x + dx * 22, py = f.y + dy * 22;                                     // da greift Robo hin
  const ox = Math.floor(f.x / T), oy = Math.floor(f.y / T);
  let best = null, bd = Infinity;
  for (let ty = oy - 2; ty <= oy + 2; ty++) for (let tx = ox - 2; tx <= ox + 2; tx++) {
    const a = items[key(tx, ty)]; if (!a || !a.length) continue;
    const m = machineAt(tx, ty); if (m && m.type !== 'belt') continue;              // Kiste, Bohrer …: über die Kachel davor
    let i = a.length - 1;
    if (m) { beltSync(m); i = 0; m.bp.forEach((p, j) => { if (Math.abs(p - 0.5) < Math.abs(m.bp[i] - 0.5)) i = j; }); }
    const q = pileSpot(tx, ty, i), vx = q.x - f.x, vy = q.y - f.y, dist = Math.hypot(vx, vy);
    if (dist > 58) continue;                                                       // zu weit weg
    if (dist > 12 && (vx * dx + vy * dy) / dist < 0.3) continue;                  // nicht vor Robo
    const sc = Math.hypot(q.x - px, q.y - py);
    if (sc < bd) { bd = sc; best = { tx, ty, m, ix: q.x, iy: q.y }; }
  }
  return best;
}
function eAction() {
  if (modalOpen() || ui.tool || ui.move || ui.pick || ui.cable || ui.edit) return null;
  if (!player.carry && !player.work) { const it = itemInFront(); if (it) return { ...it, k: 'take' }; }
  return actionAt(frontTile());
}
const handPos = () => ({ x: player.x, y: player.y - 12 });
// Ziel eines Objekts auf einem Feld (zum Hinfliegen)
function dropSpot(tx, ty) {
  const m = machineAt(tx, ty);
  if (m && (m.type === 'chest' || m.type === 'depot' || m.type === 'collector' || m.type === 'saw')) return { x: tx * T + T / 2, y: ty * T + 16 };
  return pileSpot(tx, ty, (items[key(tx, ty)] || []).length);
}
function doE() {
  if ($('lvlMsg')._sign && !$('lvlMsg').classList.contains('hidden')) { closeSign(); return; }   // Tafel offen: E schliesst sie wieder
  const a = eAction(); if (!a) return;
  if (a.k === 'prog') { openProgram(a.m); return; }
  if (a.k === 'open') { if (ui.popup === a.m) closePopup(); else openPopup(a.m); return; }
  if (a.k === 'sign') { readSign(a.m); return; }
  if (a.k === 'nosign') { toast('🔒 Die Tafel ist versperrt'); return; }
  if (a.k === 'bad') { toast(a.why); return; }
  if (a.k === 'mine' || a.k === 'chop') {   // dauert: nur, solange E gedrückt ist
    const w = player.work;
    if (!w || w.tx !== a.tx || w.ty !== a.ty || w.k !== a.k) player.work = { k: a.k, tx: a.tx, ty: a.ty, t: 0, dust: 0, dur: a.k === 'mine' ? HAND_MINE_TIME : HAND_CHOP_TIME };
    return;
  }
  if (a.k === 'take' && a.loot) {   // Modul vom Boden in die Hände
    loot = loot.filter(x => x !== a.loot);
    player.carry = 'mod:' + a.loot.k; player.carryE = a.loot.k === 'cell' ? +a.loot.e || 0 : 0; player.carryHide = true;
    const h = handPos();
    fx.push({ k: 'fly', it: player.carry, x0: a.ix, y0: a.iy, x1: h.x, y1: h.y, t: 0, d: 0.32, up: 26, take: true });
    if (ui.popup) renderPopup();
    return;
  }
  if (a.k === 'put' && a.mod) {   // Modul fliegt in die Maschine bzw. auf den Boden
    const h = handPos(), to = a.m ? { x: a.tx * T + T / 2, y: a.ty * T + 14 } : { x: a.tx * T + T / 2, y: a.ty * T + T * 0.66 };
    fx.push({ k: 'fly', it: player.carry, e: player.carryE, x0: h.x, y0: h.y, x1: to.x, y1: to.y, t: 0, d: 0.3, up: 14, tx: a.tx, ty: a.ty, mod: a.mod, m: a.m });
    player.carry = null;
    return;
  }
  if (a.k === 'take') {   // Objekt springt im Bogen in Robos Hände
    const from = a.ix != null ? { x: a.ix, y: a.iy } : pileSpot(a.tx, a.ty, Math.max(0, (items[key(a.tx, a.ty)] || []).length - 1));
    const it = takeItem(a.tx, a.ty); if (!it) return;
    player.carry = it; player.carryHide = true;
    const mo = modOf(it); if (mo) { player.carry = 'mod:' + mo.k; player.carryE = mo.e; }   // Modul (z. B. aus der Kiste)
    const h = handPos();
    fx.push({ k: 'fly', it, x0: from.x, y0: from.y, x1: h.x, y1: h.y, t: 0, d: 0.32, up: 26, take: true });
  }
  if (a.k === 'put') {    // … und springt hinunter an seinen Platz
    const it = player.carry, h = handPos();
    let to = dropSpot(a.tx, a.ty), pos = null;
    if (a.ground) {   // auf den Boden: genau vor Robo (wenn die Stelle auf dieser Kachel liegt)
      const f = playerFoot(), l = Math.hypot(player.dir.x, player.dir.y) || 1, gx = f.x + player.dir.x / l * 24, gy = f.y + player.dir.y / l * 24 + 4;
      const dx = clamp(gx - a.tx * T, 8, T - 8), dy = clamp(gy - a.ty * T, 12, T - 4);
      pos = [dx, dy]; to = { x: a.tx * T + dx, y: a.ty * T + dy };
    }
    player.carry = null;
    fx.push({ k: 'fly', it, x0: h.x, y0: h.y, x1: to.x, y1: to.y, t: 0, d: 0.3, up: 14, tx: a.tx, ty: a.ty, pos });
  }
  if (ui.popup) renderPopup();
  renderInv();
}
// Flug fertig: beim Ablegen erst jetzt hinlegen (passt es nicht mehr, fällt es vor Robo auf den Boden bzw. bleibt in der Hand)
function flyDone(p) {
  if (p.take) { player.carryHide = false; return; }
  if (p.mod) {   // Modul angekommen: einbauen oder hinlegen
    const k = p.mod, m = p.m && alive(p.m) ? p.m : null;
    if (m && m.type === 'chest' && putItem(m.tx, m.ty, modItem(k, p.e))) return;   // in der Kiste verstaut
    if (m && !modProblem(m, k)) { if (k === 'cell') m.cell = clamp(+p.e || 0, 0, CELL_CAP); else m[k] = true; toast(`${MOD_ICON[k]} ${MOD_NAMES[k]} in ${m.name} eingebaut`); modsChanged(m); return; }
    if (!m && inMap(p.tx, p.ty) && !lootAt(p.tx, p.ty)) { loot.push(k === 'cell' ? { k, e: +p.e || 0, tx: p.tx, ty: p.ty } : { k, tx: p.tx, ty: p.ty }); return; }
    if (!player.carry) { player.carry = 'mod:' + k; player.carryE = +p.e || 0; toast('Hier geht das nicht mehr'); } else dropMods([{ k, e: p.e }], Math.floor(player.x / T), Math.floor((player.y - 5) / T));
    return;
  }
  if (putItem(p.tx, p.ty, p.it, p.pos, true)) return;
  const f = playerFoot(), ox = Math.floor(f.x / T), oy = Math.floor(f.y / T);
  if (!player.carry) { player.carry = p.it; toast('Hier ist kein Platz mehr'); renderInv(); }
  else if (!putItem(ox, oy, p.it)) toast('Hier ist kein Platz mehr');
}
// Stein hauen / Baum fällen: geht nur weiter, solange E gedrückt ist und Robo zum Ziel schaut
function updateWork(dt) {
  const w = player.work; if (!w) return;
  const ft = frontTile();
  const ok = (w.k === 'mine' ? isRock(w.tx, w.ty) : isTree(w.tx, w.ty)) && !player.carry && ft.x === w.tx && ft.y === w.ty;
  if (!ok) { player.work = null; return; }
  if (!keys.has('e') || modalOpen()) return;   // losgelassen: Pause (der Fortschritt bleibt, solange er davor steht)
  w.t += dt;
  if ((w.dust -= dt) <= 0) {
    w.dust = 0.22;
    puff(w.tx * T + T / 2 + (Math.random() - 0.5) * 18, w.ty * T + T * 0.6, 1, w.k === 'mine' ? 'rgba(180,176,166,0.85)' : 'rgba(214,176,120,0.9)');
    if (w.k === 'chop') treeHits[key(w.tx, w.ty) + 't'] = time;   // Baum wackelt
  }
  if (w.t < w.dur) return;
  player.work = null;
  const k = key(w.tx, w.ty), sp = { x: w.tx * T + T / 2, y: w.ty * T + T * 0.6 };
  if (w.k === 'mine') { player.carry = 'stone'; puff(sp.x, sp.y, 6, 'rgba(180,176,166,0.95)'); }
  else { fellTree(k); player.carry = 'log'; }
  player.carryHide = true;
  const h = handPos();
  fx.push({ k: 'fly', it: player.carry, x0: sp.x, y0: sp.y, x1: h.x, y1: h.y, t: 0, d: 0.35, up: 28, take: true });
  renderInv();
}
const nearTile = (tx, ty) => Math.hypot(player.x - (tx * T + T / 2), player.y - (ty * T + T / 2)) <= REACH * T;
function lootProblem(tx, ty) {
  if (!inMap(tx, ty) || isRock(tx, ty) || isTree(tx, ty)) return 'Hier kann man nichts ablegen';
  if (machineAt(tx, ty)) return 'Hier steht eine Maschine – zum Einbauen die Maschine selbst anklicken';
  if (lootAt(tx, ty)) return 'Hier liegt schon etwas';
  if (!nearTile(tx, ty)) return 'Zu weit weg – näher hingehen';
  return null;
}
// gewähltes Inventar-Teil benutzen: in Maschine einbauen oder am Boden ablegen
function useHeld() {
  const i = ui.held, it = player.inv[i]; if (!it) { dropHeld(); return; }
  if (ui.hover) { if (installMod(ui.hover, i)) dropHeld(); return; }
  const t = ui.hoverTile; if (!t) return;
  const why = lootProblem(t.x, t.y);
  if (why) { toast(why); return; }
  player.inv.splice(i, 1);
  loot.push({ ...it, tx: t.x, ty: t.y });
  puff(t.x * T + T / 2, t.y * T + T * 0.7, 4, 'rgba(255,255,255,0.7)');
  dropHeld();
}
function pickLoot(l, quiet) {
  if (player.inv.length >= INV_CAP) { if (!quiet) toast('Inventar voll'); return false; }
  loot = loot.filter(x => x !== l);
  const it = { k: l.k }; if (l.k === 'cell') it.e = l.e || 0;
  player.inv.push(it);
  puff(l.tx * T + T / 2, l.ty * T + T * 0.6, 5, 'rgba(255,236,150,0.9)');
  toast(`${modLabel(it)} aufgehoben`);
  renderInv(); if (ui.popup) renderPopup();
  return true;
}
// beim Darüberfahren automatisch aufheben
let invFullT = -9;
function autoPick() {
  const tx = Math.floor(player.x / T), ty = Math.floor((player.y - 5) / T), l = loot.length && lootAt(tx, ty);
  if (!l || Math.hypot(player.x - (tx * T + T / 2), player.y - (ty * T + T * 0.6)) > 18) return;
  if (player.inv.length >= INV_CAP) { if (time - invFullT > 4) { invFullT = time; toast('Inventar voll – hier liegt ' + MOD_NAMES[l.k]); } return; }
  pickLoot(l, true);
}
// Startverteilung: ein paar Funkmodule und (leere) kleine Batterien liegen in der Welt
const LOOT_START = [[16, 6, 'adv'], [24, 10, 'adv'], [10, 19, 'adv'], [5, 9, 'adv'], [30, 20, 'adv'], [12, 8, 'radio'], [22, 13, 'radio'], [8, 16, 'radio'], [26, 5, 'radio'], [19, 20, 'radio'], [29, 15, 'radio'],
  [14, 15, 'cell'], [20, 9, 'cell'], [11, 11, 'cell'], [23, 16, 'cell']];
function startLoot() {
  const out = [];
  for (const [x0, y0, k] of LOOT_START) {
    let best = null;
    for (let r = 0; r < 4 && !best; r++) for (let y = y0 - r; y <= y0 + r && !best; y++) for (let x = x0 - r; x <= x0 + r && !best; x++)
      if (inMap(x, y) && !isRock(x, y) && !TREE_SPOTS.includes(key(x, y)) && !machineAt(x, y) && !out.some(o => o.tx === x && o.ty === y)) best = k === 'cell' ? { k, e: 0, tx: x, ty: y } : { k, tx: x, ty: y };
    if (best) out.push(best);
  }
  return out;
}
const isOff = m => !!m.disabled;   // deaktiviert
// „an“: Diesel läuft / Programm läuft
const isRunningOn = m => m.type === 'diesel' ? !!m.on : PROGRAMMABLE.has(m.type) ? armRunning(m) : true;
function toggleActive(m) {
  setActive(m, !!m.disabled);
  toast(m.name + (m.disabled ? ' ausgeschaltet' : ' eingeschaltet'));
  renderPopup(); progChanged();
}
// ein- oder ausschalten ohne Meldung (von Hand oder über die Schaltstation)
function setActive(m, on) {
  if (!CAN_TOGGLE(m)) return;
  if (!!m.disabled === !on) return;
  m.disabled = !on;
  if (m.disabled) {
    if (PROGRAMMABLE.has(m.type) && armRunning(m)) stopProgram(m);
    m.heard = 0;   // „Manuell steuern“ bleibt, wie es ist (offen oder zu)
    for (const sc of m.scripts || []) sc.on = false;
  }
  for (const o of machines) o.scan = 0;          // Netze sofort neu bestimmen
}
const offMsg = m => { toast(m.name + ' ist ausgeschaltet'); };
// Knopf „Alles stoppen“: hält jedes laufende Programm an (Greifarme, Bohrer)
const isRunning = m => !!(m.run || m.act || m.pend || m.dr);
function stopAll() {
  const run = machines.filter(isRunning);
  for (const m of run) stopProgram(m);
  for (const m of machines) if (m.heard) m.heard = 0;
  toast(run.length ? (run.length === 1 ? '1 Programm gestoppt' : run.length + ' Programme gestoppt') : 'Es läuft gerade nichts');
}
function updateStopAll() {
  const b = $('btnStopAll'); if (!b) return;
  const any = machines.some(isRunning);
  if (b.disabled === any) b.disabled = !any;
}

/* ------------------------------------------------------------ Eingabe */
const keys = new Set();
const mouse = { x: 0, y: 0, wx: 0, wy: 0, in: false };
const ui = { move: null, build: false, tool: null, dir: 0, popup: null, hover: null, hoverTile: null,
  showCables: localStorage.getItem('gameAutomation-cables') !== '0' };   // Kabel sichtbar?
function setShowCables(on) {
  ui.showCables = on;
  try { localStorage.setItem('gameAutomation-cables', on ? '1' : '0'); } catch (e) { /* egal */ }
  const t = $('cableToggle'); if (t) t.checked = on;
}
const modalOpen = () => !$('progModal').classList.contains('hidden');
const levelDlgOpen = () => $('lvlDlg') && !$('lvlDlg').classList.contains('hidden');
function closeLevelDlg() { if ($('lvlDlg')) $('lvlDlg').classList.add('hidden'); }

function screenToWorld(sx, sy) { return { x: (sx - W / 2) / cam.zoom + cam.x, y: (sy - H / 2) / cam.zoom + cam.y }; }
function worldToScreen(wx, wy) { return { x: (wx - cam.x) * cam.zoom + W / 2, y: (wy - cam.y) * cam.zoom + H / 2 }; }

addEventListener('keydown', e => {
  if (menuOpen) { if (e.key === 'Escape') closeMenu(); return; }
  if (modalOpen()) { if (e.key === 'Escape') closeProgram(); return; }
  if (levelDlgOpen()) { if (e.key === 'Escape') { e.preventDefault(); closeLevelDlg(); } return; }   // Dialog Speichern/Laden: Tippen ≠ Spielsteuerung
  if (e.target.matches && e.target.matches('input, textarea')) { if (e.key === 'Escape' || (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA')) e.target.blur(); return; }   // Textfeld: Enter = neue Zeile   // Zahl tippen ≠ Spielsteuerung
  const k = e.key.toLowerCase();
  if (ui.edit && (e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) editorRedo(); else editorUndo(); return; }   // Editor: rückgängig / wiederholen
  if (ui.edit && (e.metaKey || e.ctrlKey) && k === 'y') { e.preventDefault(); editorRedo(); return; }
  if (e.key === 'Tab') { e.preventDefault(); return; }   // (kein Inventar mehr)
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  keys.add(k);
  if (e.repeat) return;
  if (e.key === 'Escape') {
    if ($('lvlMsg')._sign && !$('lvlMsg').classList.contains('hidden')) closeSign();   // offene Tafel zuerst schliessen, Menü erst beim nächsten Esc
    else if (ui.edit) toggleEditor(false);
    else if (ui.held != null) dropHeld();
    else if (ui.pick) cancelPick();
    else if (ui.move) cancelMove();
    else if (ui.cable) cancelCable();
    else if (ui.tool) selectTool(null);
    else if (ui.popup) closePopup();
    else if (ui.build) toggleBuild(false);
    else openMenu();          // nichts mehr abzubrechen → Pause
  }
  if (ui.build && /^[0-9]$/.test(k)) { const bt = buildTools()[k === '0' ? 9 : +k - 1]; if (bt) selectTool(bt.id); }
  if (k === 'r') {
    if (ui.tool || ui.move) ui.dir = (ui.dir + 3) % 4;                 // im Uhrzeigersinn, wie man es erwartet
    else if (ui.hover) rotateMachine(ui.hover);
  }
  if (k === 'm' && ui.hover && !ui.move && !ui.cable && !ui.tool) startMove(ui.hover);
  if (k === 'e') doE();   // E wirkt dort, wo der Hinweis „E …“ steht
  if (k === 'b' && !ui.edit) toggleBuild();
  if (k === 'l') { if (settings.editor || ui.edit) toggleEditor(); else toast('Level-Editor ist ausgeschaltet – oben links unter ⚙ › Erweitert einschalten'); }
  if (k === ' ' && ui.popup) {
    const m = ui.popup;
    if (m.type === 'gen') genPress(m);
    else if (m.type === 'diesel') { if (m.broken) repairMachine(m); else dieselToggle(m); }
    else if (m.type === 'horn' || m.type === 'robot') { if (m.broken) repairMachine(m); else windMachine(m); }
    else if (m.type === 'drill' || m.type === 'arm') { if (m.broken) repairMachine(m); else if (m.type === 'drill' && m.ctrl) manualDrill(m); else windMachine(m); }
    else if (m.type === 'meter' && m.broken) repairMachine(m);
  }
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());

canvas.addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.in = true; if (ui.edit && ui.editDrag && e.buttons & 1) { updateHover(); editApply(false); } });
addEventListener('pointerup', () => { ui.editDrag = false; });
canvas.addEventListener('pointerleave', () => { mouse.in = false; });
canvas.addEventListener('contextmenu', e => { e.preventDefault(); if (ui.held != null) dropHeld(); else if (ui.pick) cancelPick(); else if (ui.move) cancelMove(); else if (ui.cable) cancelCable(); else if (ui.tool) selectTool(null); else closePopup(); });
canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  if (modalOpen()) { closeProgram(); return; }
  mouse.x = e.clientX; mouse.y = e.clientY;
  updateHover();
  if (ui.edit) { ui.editDrag = true; ui.editLast = null; editApply(true); return; }
  if (ui.pick) { holdPick(); return; }
  if (ui.move) { finishMove(); return; }
  if (ui.cable) { finishCable(ui.hover); return; }
  if (ui.tool) { tryPlace(); return; }
  if (ui.held != null) { useHeld(); return; }
  if (ui.hover) openPopup(ui.hover);
  else closePopup();
});

/* ------------------------------------------------------------ Level-Editor (L): Grösse, Felsen, Bäume, Löcher */
// Formatierter Text (Startnachricht, Ziel-Nachricht): nur fett, kursiv, unterstrichen, Farbe, Grösse, neue Zeilen – alles andere fliegt raus
const RT_KEEP = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'DIV', 'P', 'FONT', 'SPAN', 'IMG']);
const okImg = v => /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(v || '');   // nur eingefügte Bilder (keine Links nach draussen)
const RT_BAR = '<div class="rt-bar"><button data-c="bold" title="Fett"><b>F</b></button><button data-c="italic" title="Kursiv"><i>K</i></button><button data-c="underline" title="Unterstrichen"><u>U</u></button><button data-c="image" title="Bild einfügen (oder Screenshot mit Cmd+V einfügen)">🖼</button><button data-c="alignLeft" title="Linksbündig"><svg width="14" height="12" viewBox="0 0 14 12"><path d="M1 1.5h12M1 4.5h8M1 7.5h12M1 10.5h8" stroke="currentColor" stroke-width="1.6" fill="none"/></svg></button><button data-c="alignCenter" title="Zentriert"><svg width="14" height="12" viewBox="0 0 14 12"><path d="M1 1.5h12M3 4.5h8M1 7.5h12M3 10.5h8" stroke="currentColor" stroke-width="1.6" fill="none"/></svg></button><input type="color" data-c="foreColor" value="#c0392b" title="Farbe"><select data-c="fontSize" title="Grösse"><option value="">Grösse</option><option value="2">klein</option><option value="3">normal</option><option value="5">gross</option><option value="6">sehr gross</option></select></div>';
// Ausrichtung eines ganzen Textes: zentriert (Standard) oder linksbündig
const alignOf = v => v === 'left' ? 'left' : 'center';
function rtAlignShow(bar, ed, a) {
  a = alignOf(a);
  if (ed) ed.style.textAlign = a;
  if (bar) for (const b of bar.querySelectorAll('[data-c^="align"]')) b.classList.toggle('on', b.dataset.c === (a === 'left' ? 'alignLeft' : 'alignCenter'));
}
const alignCmd = c => c === 'alignLeft' ? 'left' : c === 'alignCenter' ? 'center' : null;
const escHtml = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const asRich = t => /<[a-z]/i.test(t || '') ? String(t) : escHtml(t || '').replace(/\n/g, '<br>');   // alter Klartext → mit Zeilenumbrüchen
function cleanRich(html) {
  const tp = document.createElement('template');
  tp.innerHTML = asRich(html);
  if (!tp.content || !tp.content.childNodes) return escHtml(html);
  const okCol = v => /^(#[0-9a-f]{3,8}|rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\))$/i.test(v || '');
  const walk = n => {
    for (const c of [...n.childNodes]) {
      if (c.nodeType === 3) continue;
      if (c.nodeType !== 1 || c.tagName === 'SCRIPT' || c.tagName === 'STYLE') { c.remove(); continue; }
      walk(c);
      if (!RT_KEEP.has(c.tagName)) { c.replaceWith(...c.childNodes); continue; }
      const src = c.getAttribute('src'), col = c.getAttribute('color'), size = c.getAttribute('size'), sc = c.style && c.style.color, fs = c.style && c.style.fontSize;
      for (const a of [...c.attributes]) c.removeAttribute(a.name);
      if (c.tagName === 'IMG') { if (okImg(src)) c.setAttribute('src', src); else c.remove(); continue; }
      if (c.tagName === 'FONT') { if (okCol(col)) c.setAttribute('color', col); if (/^[1-7]$/.test(size || '')) c.setAttribute('size', size); }
      if (c.tagName === 'SPAN') { if (okCol(sc)) c.style.color = sc; if (/^(x-small|small|medium|large|x-large|xx-large|\d+(\.\d+)?(px|em|rem|%))$/.test(fs || '')) c.style.fontSize = fs; }
    }
  };
  walk(tp.content);
  return tp.innerHTML;
}
const richEmpty = h => !/<img/i.test(h || '') && !String(h || '').replace(/<[^>]*>/g, '').replace(/&nbsp;|\s/g, '');
// Bild in ein Textfeld einfügen: verkleinert (höchstens 720 × 540) und als Daten gespeichert
function rtInsertImage(ed, file) {
  if (!file || !/^image\//.test(file.type)) return;
  const rd = new FileReader();
  rd.onload = () => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 720 / img.width, 540 / img.height), w = Math.max(1, Math.round(img.width * k)), hh = Math.max(1, Math.round(img.height * k));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
      const c = cv.getContext('2d'); c.fillStyle = '#fff'; if (file.type !== 'image/png') c.fillRect(0, 0, w, hh); c.drawImage(img, 0, 0, w, hh);
      let url = cv.toDataURL('image/png');
      if (url.length > 160000) { c.globalCompositeOperation = 'destination-over'; c.fillStyle = '#fff'; c.fillRect(0, 0, w, hh); url = cv.toDataURL('image/jpeg', 0.82); }   // gross → JPEG
      ed.focus();
      const sel = getSelection();
      if (ed._rng && sel) { sel.removeAllRanges(); sel.addRange(ed._rng); }
      if (!sel || !sel.rangeCount || !ed.contains(sel.anchorNode)) { const r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
      try { document.execCommand('insertImage', false, url); } catch (e) { ed.insertAdjacentHTML('beforeend', `<img src="${url}">`); }
      ed.dispatchEvent(new Event('input', { bubbles: true }));
    };
    img.src = rd.result;
  };
  rd.readAsDataURL(file);
}
function rtPickImage(ed) {
  const sel = getSelection(); ed._rng = sel && sel.rangeCount && ed.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;   // Cursor merken
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = () => { rtInsertImage(ed, inp.files && inp.files[0]); };
  inp.click();
}
// Screenshot einfügen (Cmd+V) oder Bild hineinziehen – in jedes formatierte Textfeld
const rtImgFile = dt => dt && [...(dt.files || [])].find(f => /^image\//.test(f.type));
document.addEventListener('paste', e => { const ed = e.target.closest && e.target.closest('.rt[contenteditable="true"]'), f = ed && rtImgFile(e.clipboardData); if (!f) return; e.preventDefault(); ed._rng = null; rtInsertImage(ed, f); });
document.addEventListener('drop', e => { const ed = e.target.closest && e.target.closest('.rt[contenteditable="true"]'), f = ed && rtImgFile(e.dataTransfer); if (!f) return; e.preventDefault(); e.stopPropagation(); ed._rng = null; rtInsertImage(ed, f); }, true);
// Werkzeugleiste über einem Textfeld (contenteditable): B / K / U / Farbe / Grösse
function richBar(barId, edId, onChange, onAlign = null) {
  const bar = $(barId), ed = $(edId);
  const run = (cmd, val = null) => { if (cmd === 'image') { rtPickImage(ed); return; } if (alignCmd(cmd)) { if (onAlign) onAlign(alignCmd(cmd)); rtAlignShow(bar, ed, alignCmd(cmd)); return; } ed.focus(); try { document.execCommand('styleWithCSS', false, false); document.execCommand(cmd, false, val); } catch (e) { /* alter Browser */ } onChange(cleanRich(ed.innerHTML)); };
  bar.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });   // Auswahl im Text behalten
  bar.addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (b) run(b.dataset.c); });
  for (const inp of bar.querySelectorAll('[data-c="foreColor"]')) inp.addEventListener('input', () => run('foreColor', inp.value));
  for (const sel of bar.querySelectorAll('select[data-c]')) sel.addEventListener('change', () => { if (sel.value) run(sel.dataset.c, sel.value); sel.value = ''; });
  ed.addEventListener('input', () => onChange(cleanRich(ed.innerHTML)));
  ed.addEventListener('keydown', e => e.stopPropagation());   // Tippen ≠ Spielsteuerung
}
const LEVELS_KEY = 'gameAutomation-levels';
const BUILTIN = typeof BUILTIN_LEVELS === 'object' && BUILTIN_LEVELS ? BUILTIN_LEVELS : {};   // levels.js: mit dem Spiel ausgelieferte Levels
const levelsLocal = () => { try { return JSON.parse(localStorage.getItem(LEVELS_KEY)) || {}; } catch (e) { return {}; } };   // im Editor selbst gespeichert
const levelsAll = () => ({ ...BUILTIN, ...levelsLocal() });   // eigene Levels überdecken eingebaute mit gleichem Namen
const LEVELS_META_KEY = 'gameAutomation-levels-meta';   // { Name: Zeitpunkt des Speicherns (ms) }
const levelsMeta = () => { try { return JSON.parse(localStorage.getItem(LEVELS_META_KEY)) || {}; } catch (e) { return {}; } };
const levelsMetaPut = o => { try { localStorage.setItem(LEVELS_META_KEY, JSON.stringify(o)); } catch (e) {} };
const levelSavedTxt = ms => { if (!ms) return ''; const d = new Date(ms), p = n => String(n).padStart(2, '0'); return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}, ${p(d.getHours())}:${p(d.getMinutes())}`; };
const levelsPut = o => { try { localStorage.setItem(LEVELS_KEY, JSON.stringify(o)); } catch (e) { toast('Speichern nicht möglich'); } };
ui.edTool = 'rock';
// Level-Editor: Rückgängig (Cmd+Z) / Wiederholen (Cmd+Shift+Z) – vor jeder Änderung wird der ganze Zustand gemerkt
const edUndo = [], edRedo = [], ED_UNDO_MAX = 60;
const edSnap = () => JSON.stringify(saveData());
function edPush() {
  edUndo.push(edSnap()); if (edUndo.length > ED_UNDO_MAX) edUndo.shift();
  edRedo.length = 0; ui.edOnce = null; edUndoBtns();
}
const edMarkOnce = tag => { if (ui.edOnce !== tag) { edPush(); ui.edOnce = tag; } };   // Tippen: ein Schritt pro Feld
function edUndoBtns() { const u = $('lvlUndo'), r = $('lvlRedo'); if (u) u.disabled = !edUndo.length; if (r) r.disabled = !edRedo.length; }
function edRestore(from, to, msg) {
  if (!from.length) { toast(from === edUndo ? 'Nichts mehr rückgängig zu machen' : 'Nichts zum Wiederholen'); return; }
  to.push(edSnap());
  const keepLvl = curLevel;
  loadData(JSON.parse(from.pop()));
  curLevel = keepLvl;
  closePopup(); fx.length = 0; boardAnim = null; cancelCable(); player.work = null; ui.edOnce = null;
  if (ui.edSel != null && !byId(ui.edSel)) ui.edSel = null;
  if ($('lvlObjIn')) $('lvlObjIn')._id = null;
  groundCache = null; buildBar(); renderInv(); renderEditor(); edUndoBtns();
  toast(msg);
}
const editorUndo = () => edRestore(edUndo, edRedo, '↶ Rückgängig gemacht');
const editorRedo = () => edRestore(edRedo, edUndo, '↷ Wiederholt');
function toggleEditor(on = !ui.edit) {
  ui.edit = on;
  $('lvlEd').classList.toggle('hidden', !on);
  document.body.classList.toggle('editing', on);
  if (!on) { ui.edSel = null; $('lvlObj').classList.add('hidden'); }
  if (on) { if (ui.build) toggleBuild(false); if (ui.tool) selectTool(null); closePopup(); player.work = null; renderEditor(); }
  groundCache = null;
}
function renderEditor() {
  $('lvlW').value = MAP_W; $('lvlH').value = MAP_H;
  for (const b of document.querySelectorAll('#lvlTools [data-t]')) b.classList.toggle('on', b.dataset.t === ui.edTool);
  const all = levelsAll();
  // Ziele: alle Sammler mit ihrer Anzahl
  const cols = machines.filter(m => m.type === 'collector');
  if ($('lvlGoals')) $('lvlGoals').innerHTML = cols.length ? cols.map(m => `<div class="lvl-goal ${ui.edSel === m.id ? 'sel' : ''}"><span>🎯 ${m.name.replace(/</g, '&lt;')} (${m.tx}, ${m.ty})</span><input type="number" min="1" max="99999" data-id="${m.id}" value="${colGoal(m)}"><small>Steine</small></div>`).join('')
    : '<div class="lvl-none">Noch kein Sammler – mit 🎯 auf eine Kachel klicken</div>';
  $('lvlAllow').innerHTML = TOOLS.map(t => `<label class="lvl-al"><input type="checkbox" data-id="${t.id}" ${toolAllowed(t.id) ? 'checked' : ''}>${t.label}</label>`).join('');
  renderEdObj(); edUndoBtns();
  const w = levelInfo.win;
  if ($('lvlWinK')) {
  $('lvlWinK').value = w.k || 'msg';
  $('lvlWinLevel').innerHTML = '<option value="*">Standard (eingebaut)</option>' + Object.keys(all).sort().map(n => `<option value="${n.replace(/"/g, '&quot;')}">${n.replace(/</g, '&lt;')}</option>`).join('');
  $('lvlWinLevel').value = w.level && (w.level === '*' || all[w.level]) ? w.level : '*';
  $('lvlWinLevel').classList.toggle('hidden', w.k !== 'level' && w.k !== 'next');
  const noText = w.k === 'none' || w.k === 'level';
  $('lvlWinText').classList.toggle('hidden', noText); $('lvlWinBar').classList.toggle('hidden', noText);
  if (document.activeElement !== $('lvlWinText')) $('lvlWinText').innerHTML = cleanRich(w.text || '');
  }
  if (document.activeElement !== $('lvlIntro')) $('lvlIntro').innerHTML = cleanRich(levelInfo.intro || '');
  rtAlignShow($('lvlIntroBar'), $('lvlIntro'), levelInfo.introAlign);
}
const playerTile = () => { const f = playerFoot(); return { x: Math.floor(f.x / T), y: Math.floor(f.y / T) }; };
// warum das Werkzeug hier nicht geht (null = geht)
function editProblem(tx, ty, tool = ui.edTool) {
  if (!onBoard(tx, ty)) return 'Ausserhalb des Spielbretts';
  if (tool === 'tile') return holes.has(key(tx, ty)) ? null : 'Hier ist schon eine Kachel';
  if (!inMap(tx, ty)) return 'Hier ist ein Loch – erst „Kachel setzen“';
  const cm = machineAt(tx, ty);
  if (tool === 'lock' || tool === 'pick') return cm ? null : 'Hier steht keine Maschine';
  if (tool === 'plock') return cm && PROGRAMMABLE.has(cm.type) ? null : 'Hier steht keine programmierbare Maschine';
  if (tool === 'clear') return isRock(tx, ty) || TREE_SPOTS.includes(key(tx, ty)) || cm || (items[key(tx, ty)] || []).length || lootAt(tx, ty) ? null : 'Hier ist nichts zum Entfernen';
  if (tool === 'source' && (isRock(tx, ty) || TREE_SPOTS.includes(key(tx, ty)))) return 'Hier ist ein Fels oder Baum';
  if (tool === 'start') return cm || isRock(tx, ty) || TREE_SPOTS.includes(key(tx, ty)) ? 'Hier kann Robo nicht stehen' : null;
  if (tool === 'goal' && cm && cm.type === 'collector') return null;   // anklicken = Ziel einstellen
  if (tool === 'sign' && cm && cm.type === 'sign') return null;        // anklicken = Text bearbeiten
  if (tool === 'sign' && (isRock(tx, ty) || TREE_SPOTS.includes(key(tx, ty)))) return 'Hier ist ein Fels oder Baum';
  if (MOD_NAMES[tool]) {   // Modul hinlegen (Batterie, Funkmodul, Advanced-Chip)
    if (isRock(tx, ty) || TREE_SPOTS.includes(key(tx, ty)) || cm) return 'Hier ist kein Platz';
    return lootAt(tx, ty) ? 'Hier liegt schon ein Modul' : null;
  }
  if (tool === 'stone' || tool === 'log') {
    if (isRock(tx, ty) || TREE_SPOTS.includes(key(tx, ty))) return 'Hier ist ein Fels oder Baum';
    if (cm && cm.type === 'collector') return 'Nicht in den Sammler';
    return putProblem(tx, ty, tool) || null;
  }
  if (tool === 'goal' && (isRock(tx, ty) || TREE_SPOTS.includes(key(tx, ty)))) return 'Hier ist ein Fels oder Baum';
  if (machineAt(tx, ty)) return 'Hier steht eine Maschine';
  const pt = playerTile(); if (pt.x === tx && pt.y === ty) return 'Hier steht Robo';
  if (tool !== 'hole' && (items[key(tx, ty)] || []).length) return 'Hier liegt etwas';
  if (tool === 'rock' && isRock(tx, ty)) return 'Hier ist schon ein Fels';
  if (tool === 'tree' && TREE_SPOTS.includes(key(tx, ty))) return 'Hier ist schon ein Baum';
  return null;
}
function editApply(click) {
  const t = ui.hoverTile; if (!t) return;
  const k = key(t.x, t.y);
  if (click || !ui.edStroke) ui.edStroke = { pushed: false };   // ein Klick / Ziehen = ein Schritt zum Rückgängigmachen
  if (!click && ui.editLast === k) return;
  ui.editLast = k;
  const om = machineAt(t.x, t.y);
  if (om && !['clear', 'stone', 'log'].includes(ui.edTool)) { if (click) { ui.edSel = om.id; renderEditor(); const inp = om.type === 'collector' && document.querySelector('#lvlObjIn [data-f="goal"]'); if (inp) inp.focus(); } return; }
  const why = editProblem(t.x, t.y);
  if (why) { if (click) toast(why); return; }
  if (!ui.edStroke.pushed && ui.edTool !== 'pick') { edPush(); ui.edStroke.pushed = true; }
  if (ui.edTool === 'source') { const q = newMachine('source', t.x, t.y, 0); q.locked = true; machines.push(q); machinesChanged(); return; }   // im Spiel fest
  if (ui.edTool === 'start') { levelInfo.start = { x: t.x, y: t.y }; player.x = t.x * T + T / 2; player.y = t.y * T + T / 2 + 10; player.work = null; toast(`🤖 Robo startet auf ${t.x}, ${t.y}`); return; }
  if (ui.edTool === 'pick') { if (click) { ui.edSel = machineAt(t.x, t.y).id; renderEditor(); } return; }   // anklicken = Einstellungen unten im Editor
  if (ui.edTool === 'lock' || ui.edTool === 'plock') {   // anklicken = sperren / wieder freigeben
    if (!click) return;
    const cm = machineAt(t.x, t.y), f = ui.edTool === 'lock' ? 'locked' : 'progLock';
    cm[f] = !cm[f]; if (!cm[f]) delete cm[f];
    toast(`${cm.name}: ${ui.edTool === 'lock' ? (cm[f] ? '🔒 gesperrt – kann im Spiel nicht abgebaut, verschoben oder gedreht werden' : 'frei') : (cm[f] ? '🔒 Programm gesperrt' : 'Programm frei')}`);
    return;
  }
  const unTree = () => { const i = TREE_SPOTS.indexOf(k); if (i >= 0) TREE_SPOTS.splice(i, 1); trees.delete(k); delete stumps[k]; delete treeHits[k]; };
  if (ui.edTool === 'rock') { unTree(); rocks.add(k); }
  if (ui.edTool === 'tree') { rocks.delete(k); TREE_SPOTS.push(k); trees.add(k); delete stumps[k]; }
  if (ui.edTool === 'stone' || ui.edTool === 'log') { putItem(t.x, t.y, ui.edTool, machineAt(t.x, t.y) ? null : [clamp(mouse.wx - t.x * T, 8, T - 8), clamp(mouse.wy - t.y * T, 12, T - 4)]); ui.editLast = null; return; }   // genau dort, wo geklickt wurde   // jeder Klick eins mehr
  if (MOD_NAMES[ui.edTool]) { loot.push(ui.edTool === 'cell' ? { k: 'cell', e: 0, tx: t.x, ty: t.y } : { k: ui.edTool, tx: t.x, ty: t.y }); return; }
  if (ui.edTool === 'clear' && lootAt(t.x, t.y)) { loot = loot.filter(l => l.tx !== t.x || l.ty !== t.y); return; }   // zuerst das Modul
  if (ui.edTool === 'clear' && (items[k] || []).length) { const cm = machineAt(t.x, t.y); if (cm && cm.type === 'belt') { cm.bp = []; cm.bs = []; } delete items[k]; delete ipos[k]; return; }   // zuerst die Gegenstände
  if (ui.edTool === 'clear') { const cm = machineAt(t.x, t.y); if (cm) { if (PROGRAMMABLE.has(cm.type) && armRunning(cm)) stopProgram(cm); machines.splice(machines.indexOf(cm), 1); cables = cables.filter(c => c.a !== cm.id && c.b !== cm.id); ctrls = ctrls.filter(c => c.a !== cm.id && c.b !== cm.id); machinesChanged(); renderEditor(); return; } rocks.delete(k); unTree(); }
  if (ui.edTool === 'goal') {
    let cm = machineAt(t.x, t.y);
    if (!cm) { cm = newMachine('collector', t.x, t.y, 0); cm.goal = COLLECT_GOAL; machines.push(cm); machinesChanged(); }
    ui.edSel = cm.id; renderEditor();
    const inp = document.querySelector('#lvlObjIn [data-f="goal"]'); if (inp && click) inp.focus();
    return;
  }
  if (ui.edTool === 'hole') { rocks.delete(k); unTree(); delete items[k]; delete ipos[k]; delete rot[k]; loot = loot.filter(l => l.tx !== t.x || l.ty !== t.y); holes.add(k); }
  if (ui.edTool === 'tile') holes.delete(k);
  groundCache = null; machinesChanged();
}
function editResize() {
  edPush();
  const w = clamp(Math.round(+$('lvlW').value || MAP_W), 6, 120), h = clamp(Math.round(+$('lvlH').value || MAP_H), 6, 120);
  if (machines.some(m => m.tx >= w || m.ty >= h)) { toast('Ausserhalb der neuen Grösse stehen noch Maschinen – erst abbauen'); renderEditor(); return; }
  const t = terrainData(); t.w = w; t.h = h;
  for (const k in items) { const [x, y] = k.split(',').map(Number); if (x >= w || y >= h) delete items[k]; }
  loot = loot.filter(l => l.tx < w && l.ty < h);
  applyTerrain(t);
  player.x = clamp(player.x, T / 2, MAP_W * T - T / 2); player.y = clamp(player.y, T / 2, MAP_H * T - 4);
  if (playerHit(player.x, player.y)) placePlayer();
  renderEditor(); toast(`Grösse: ${MAP_W} × ${MAP_H}`);
}
// Robo auf ein freies Feld möglichst in der Mitte stellen
function placePlayer() {
  const st = levelInfo.start;   // im Level-Editor festgelegt
  if (st && inMap(st.x, st.y) && !blocked(st.x, st.y) && !machineAt(st.x, st.y)) { player.x = st.x * T + T / 2; player.y = st.y * T + T / 2 + 10; return; }
  let best = null, bd = Infinity;
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    if (blocked(x, y) || machineAt(x, y)) continue;
    const d = Math.hypot(x - MAP_W / 2, y - MAP_H / 2); if (d < bd) { bd = d; best = { x, y }; }
  }
  if (best) { player.x = best.x * T + T / 2; player.y = best.y * T + T / 2 + 10; }
}
// neues Spiel auf einem Gelände (Level laden)
function startWorld(t, std = t === DEFAULT_TERRAIN, name = '') {
  edUndo.length = 0; edRedo.length = 0; if (typeof edUndoBtns === 'function') edUndoBtns();
  closeSign();   // offene Tafel gehört zum alten Level
  curLevel = std ? '' : name;   // std: eingebautes Standard-Level (mit allen Modulen am Boden)
  machines = []; items = {}; ipos = {}; cables = []; ctrls = []; rot = {}; stumps = {}; nextId = 1; fx.length = 0; cancelCable();
  applyTerrain(t);
  for (const [k, a] of Object.entries(t.items || {})) { const [x, y] = k.split(',').map(Number); if (inMap(x, y) && !isRock(x, y) && Array.isArray(a)) { items[k] = a.filter(it => ITEM_NAMES[it]).slice(0, TILE_CAP); const p = t.ipos && t.ipos[k]; if (Array.isArray(p) && items[k].length === a.length) ipos[k] = p.slice(0, items[k].length).map(q => Array.isArray(q) ? q.slice(0, 2).map(Number) : null); } }   // Steinstücke / Holz aus dem Level – genau an ihrem Platz
  if (Array.isArray(t.machines)) {   // neue Levels: alle Maschinen (mit Sperren) genau so, wie sie gespeichert wurden
    const seen = new Set();
    machines = t.machines.filter(q => q && MACHINE_NAMES[q.type] && inMap(q.tx, q.ty) && !isRock(q.tx, q.ty) && !seen.has(key(q.tx, q.ty)) && seen.add(key(q.tx, q.ty))).map(q => reviveMachine(JSON.parse(JSON.stringify(q)), { modV: 4 }));
    const ids = new Set(machines.map(m => m.id));
    cables = (t.cables || []).filter(c => ids.has(c.a) && ids.has(c.b)).map(c => ({ ...c }));
    ctrls = (t.ctrls || []).filter(c => ids.has(c.a) && ids.has(c.b)).map(c => ({ ...c }));
    nextId = Math.max(+t.nextId || 1, ...machines.map(m => m.id + 1), 1);
  } else for (const c of t.collectors || []) if (inMap(c.tx, c.ty) && !isRock(c.tx, c.ty)) { const m = newMachine('collector', c.tx, c.ty, 0); m.goal = Math.max(1, Math.round(+c.goal || COLLECT_GOAL)); machines.push(m); }
  machinesChanged();   // Index ohne die alten Maschinen
  if (!Array.isArray(t.machines)) for (const g of t.signs || []) if (inMap(g.tx, g.ty) && !isRock(g.tx, g.ty) && !machineAt(g.tx, g.ty)) { const m = newMachine('sign', g.tx, g.ty, 0); m.short = String(g.short || ''); m.long = String(g.long || ''); machines.push(m); machinesChanged(); }
  machinesChanged(); syncTrees(); levelWon = false;
  // Module am Boden: Standard-Level wie bisher; eigene Levels genau dort, wo sie im Editor hingelegt wurden (sonst keine)
  loot = std ? startLoot() : (t.loot || []).filter(l => l && MOD_NAMES[l.k] && inMap(l.tx, l.ty) && !isRock(l.tx, l.ty) && !machineAt(l.tx, l.ty)).map(l => l.k === 'cell' ? { k: 'cell', e: +l.e || 0, tx: l.tx, ty: l.ty } : { k: l.k, tx: l.tx, ty: l.ty });
  player.carry = null; player.work = null; player.carryHide = false;
  placePlayer(); cam.x = player.x; cam.y = player.y; closePopup();
  save(); renderInv(); renderEditor();
  startBoardAnim(() => { levelAutoStart(); if (!richEmpty(levelInfo.intro)) showLevelMsg('', levelInfo.intro, null, { align: levelInfo.introAlign }); });   // Kacheln fliegen herein, dann die Startnachricht (leer = keine)
}
// Level beginnt (Kacheln gelandet): Programme mit „Start drücken beim Levelstart“ laufen los (ohne Startkosten)
function levelAutoStart() {
  for (const m of machines) if (m.autoStart && PROGRAMMABLE.has(m.type) && !armRunning(m) && !m.broken && !m.disabled && hasTrigger(m, 'start') && hasBlocks(m, 'start', null)) startProgram(m, 'start', 'A', true);
}
// Nachricht mitten im Bild (Startnachricht, Ziel erreicht); go = Knopf „weiter“ (z. B. nächstes Level)
function showLevelMsg(icon, text, go = null, opt = {}) {
  const el = $('lvlMsg'); el._sign = null;
  el.innerHTML = `${icon ? `<div class="lm-icon">${icon}</div>` : ''}<div class="lm-text"></div><div class="lm-btns">${go ? `<button class="btn solid" data-a="go">${go.stars ? '' : '▶ '}${go.label}</button>` : ''}<button class="btn" data-a="ok">${opt.okLabel || (go ? 'Hierbleiben' : 'OK')}</button></div>`;
  el.querySelector('.lm-text').innerHTML = cleanRich(text);
  el.querySelector('.lm-text').style.textAlign = alignOf(opt.align);   // formatiert (fett, Farbe, Grösse …)
  el.classList.remove('hidden');
  el.onclick = e => {
    const b = e.target.closest('[data-a]'); if (!b || el._busy) return;
    if (b.dataset.a === 'go' && go && go.stars) {   // Sterne um den Knopf – eine Sekunde, dann zu
      el._busy = true; starBurst(b);
      setTimeout(() => { el._busy = false; el.classList.add('hidden'); go.run(); }, 1000);
      return;
    }
    el.classList.add('hidden');
    if (b.dataset.a === 'go' && go) go.run(); else if (opt.ok) opt.ok();
  };
}
// Sterne fliegen rund um einen Knopf heraus
function starBurst(b) {
  const box = b.parentNode; box.classList.add('lm-burst');
  const n = 14;
  for (let i = 0; i < n; i++) {
    const st = document.createElement('span'); st.className = 'lm-star'; st.textContent = i % 3 ? '★' : '✦';
    const a = i / n * Math.PI * 2, r = 60 + (i % 4) * 14;
    st.style.left = (b.offsetLeft + b.offsetWidth / 2) + 'px'; st.style.top = (b.offsetTop + b.offsetHeight / 2) + 'px';
    st.style.setProperty('--dx', Math.round(Math.cos(a) * r * 1.4) + 'px'); st.style.setProperty('--dy', Math.round(Math.sin(a) * r) + 'px');
    st.style.animationDelay = (i % 5) * 0.04 + 's'; st.style.color = ['#f2b13c', '#ffd54f', '#e8743b', '#7cc36a'][i % 4];
    box.appendChild(st);
  }
  b.classList.add('lm-glow');
}
// Abschlusstafel: Level geschafft → alle Kacheln fallen hinunter (mit allem darauf), dann wie im Level festgelegt weiter
function finishLevel() {
  closePopup(); player.work = null;
  levelWon = true; markSolved(curLevel);
  const w = levelInfo.win || {};
  let lv = (w.k === 'level' || w.k === 'next') && w.level && (w.level === '*' ? DEFAULT_TERRAIN : levelsAll()[w.level]), ln = w.level;
  const n = levelNo(curLevel), last = n >= LEVEL_COUNT;   // letztes Level geschafft → Spiel abgeschlossen
  if (last) lv = null;
  else if (!lv) { const f = n && findLevel(n + 1); if (f) { lv = f.t; ln = f.name; } }   // sonst: Level N → Level N+1
  boardAnim = { t: 0, out: true, after: () => {
    if (last) {   // Schluss: Glückwunsch, dann Open World oder Menü
      boardAnim = { t: BA_DUR, out: true, hold: true };
      showLevelMsg('🏆', `<b>Geschafft!</b><br>Du hast alle ${LEVEL_COUNT} Levels gelöst.<br><br>In der Open World kannst du frei weiterbauen.`,
        { label: 'Open World', run: () => { startWorld(openWorld(), true, ''); $('lvlName').value = ''; } },
        { okLabel: 'Zum Menü', ok: () => { startBoardAnim(); openMenu(); } });
      return;
    }
    if (lv) { startWorld(lv, ln === '*', ln); if (ln !== '*') $('lvlName').value = ln; return; }   // gleich ins nächste Level
    boardAnim = { t: BA_DUR, out: true, hold: true };   // Brett bleibt weg, bis die Nachricht geschlossen ist
    showLevelMsg('🎉', w.k === 'none' || richEmpty(w.text) ? 'Level abgeschlossen!' : w.text, null, { ok: () => startBoardAnim() });
  } };
}
// alle Sammler am Ziel → was im Level festgelegt ist (Meldung / anderes Level öffnen)
function checkWin() {
  if (machines.some(m => m.type === 'sign' && m.finish)) return;   // mit Abschlusstafel: erst dort abschliessen
  const cols = machines.filter(m => m.type === 'collector');
  if (levelWon || !cols.length || cols.some(m => (m.got || 0) < colGoal(m))) return;
  levelWon = true;
  markSolved(curLevel);   // nächstes Level im Menü frei
  const w = levelInfo.win || {}, txt = richEmpty(w.text) ? 'Alle Ziele erreicht!' : w.text;
  const lv = (w.k === 'level' || w.k === 'next') && w.level && (w.level === '*' ? DEFAULT_TERRAIN : levelsAll()[w.level]);
  if (w.k === 'none') return;
  const open = () => { startWorld(lv, w.level === '*', w.level); if (w.level !== '*') $('lvlName').value = w.level; };
  if (w.k === 'level' && lv) { toast('🎉 Alle Ziele erreicht – nächstes Level'); setTimeout(open, 900); return; }   // direkt weiter
  showLevelMsg('🎉', txt, lv ? { label: 'Nächstes Level', run: open } : null);   // Nachricht (mit Knopf „Nächstes Level“)
}
// ausgewähltes Objekt im Editor: Sperren, Tafel (versperrt, Levelabschluss), Sammler (Ziel, freischalten)
function renderEdObj() {
  const box = $('lvlObj'), el = $('lvlObjIn'), m = ui.edSel != null && byId(ui.edSel);
  if (!box || !el) return;
  if (!m) { box.classList.add('hidden'); el._id = null; return; }
  box.classList.remove('hidden'); positionEdObj();
  if (document.activeElement && el.contains(document.activeElement) && el._id === m.id) return;   // nicht beim Tippen neu aufbauen
  el._id = m.id;
  const ck = (f, txt, tip = '') => `<label class="lvl-ck" title="${tip}"><input type="checkbox" data-f="${f}" ${m[f] ? 'checked' : ''}>${txt}</label>`;
  const others = machines.filter(o => o !== m && o.type !== 'collector');
  el.innerHTML = `<div class="lvl-objh"><b>${escHtml(m.name)}</b> <small>(${m.tx}, ${m.ty})</small><button class="mini x" data-f="close" title="Auswahl aufheben">✕</button></div>
    ${ck('locked', '🔒 Gesperrt', 'Im Spiel nicht abbauen, verschieben oder drehen')}
    ${PROGRAMMABLE.has(m.type) ? ck('progLock', '🔏 Programm gesperrt') + ck('autoStart', '▶ Start drücken beim Levelstart', 'Sobald das Level beginnt, startet das Programm – wie wenn man auf Start drückt') : ''}
    ${['cell', 'radio', 'adv'].some(k => MOD_SLOT[k].has(m.type)) ? `<div class="sg-lbl">Module <small>(Klick = eingebaut)</small></div><div class="ed-mods">${['cell', 'radio', 'adv'].filter(k => MOD_SLOT[k].has(m.type)).map(k => `<label class="ed-mod ${hasMod(m, k) ? 'on' : ''}" title="${hasMod(m, k) ? 'Eingebaut – Klick = ausbauen' : 'Nicht eingebaut – Klick = einbauen'}"><input type="checkbox" data-f="mod:${k}" ${hasMod(m, k) ? 'checked' : ''}>${MOD_ICON[k]} ${MOD_NAMES[k]}<i>${hasMod(m, k) ? '✓' : '+'}</i></label>`).join('')}</div>` : ''}
    ${edStartHtml(m)}
    ${m.type === 'sign' ? `<div class="sg-lbl">Steht auf der Tafel</div><textarea class="ed-sgshort" data-f="short" rows="3" maxlength="60" placeholder="Kurz (bis 3 Zeilen)">${escHtml(m.short || '')}</textarea>
      <div class="sg-lbl">Mit E vor der Tafel lesen</div>${RT_BAR}<div class="rt" contenteditable="true" data-f="long" data-ph="Langer Text …">${cleanRich(m.long || '')}</div>` : ''}
    ${m.type === 'sign' ? ck('sealed', '⛔ Versperrt – langer Text erst lesbar, wenn freigeschaltet') + ck('finish', '🏁 Levelabschluss – Knopf „Level abschliessen“') : ''}
    ${m.type === 'collector' ? `<div class="lvl-row"><span>Ziel</span><input type="number" min="1" max="99999" data-f="goal" value="${colGoal(m)}"><small>Steine</small></div>
      <div class="lvl-row"><span>Dann freischalten</span><select data-f="unlock"><option value="">– nichts –</option>${others.map(o => `<option value="${o.id}" ${m.unlock === o.id ? 'selected' : ''}>${escHtml(o.name)} (${o.tx}, ${o.ty})${o.type === 'sign' && o.finish ? ' 🏁' : ''}</option>`).join('')}</select></div>` : ''}`;
  if (m.type === 'sign') rtAlignShow(el.querySelector('.rt-bar'), el.querySelector('[data-f="long"]'), m.align);
}
// Startzustand beim Levelbeginn / Neustart: Ausrichtung, Greifer, Federwerk, Batterie, Stein im Behälter
const ED_DIRS = [[0, '→ rechts'], [1, '↑ oben'], [2, '← links'], [3, '↓ unten']];
function edStartHtml(m) {
  const rows = [];
  if (m.type === 'arm') {
    rows.push(`<div class="lvl-row"><span>Ausrichtung</span><select data-f="armdir">${ED_DIRS.map(([d, t]) => `<option value="${d}" ${m.dir === d ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`);
    rows.push(`<div class="lvl-row"><span>Hält</span><select data-f="held"><option value="">– nichts –</option>${Object.entries(ITEM_NAMES).map(([k, t]) => `<option value="${k}" ${m.held === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`);
    rows.push(`<label class="lvl-ck" title="Mit einem Gegenstand ist der Greifer immer zu"><input type="checkbox" data-f="armclosed" ${m.closed || m.held ? 'checked' : ''} ${m.held ? 'disabled' : ''}>✊ Greifer geschlossen</label>`);
  }
  if (m.type === 'drill') rows.push(`<label class="lvl-ck"><input type="checkbox" data-f="dstone" ${tileItems(m.tx, m.ty).includes('stone') ? 'checked' : ''}>🪨 Steinstück im Behälter</label>`);
  if (CRANK.has(m.type)) rows.push(`<div class="lvl-row"><span>🔧 Energie manuell</span><input type="number" min="0" max="100" data-f="mech" value="${Math.round(m.mech || 0)}"><small>/ 100</small></div>`);
  if (CELL_SLOT.has(m.type) && hasCell(m)) rows.push(`<div class="lvl-row"><span>⚡ Energie elektrisch</span><input type="number" min="0" max="${CELL_CAP}" data-f="cellE" value="${Math.round(m.cell || 0)}"><small>/ ${CELL_CAP}</small></div>`);
  else if (CELL_SLOT.has(m.type) && (m.type === 'arm' || m.type === 'drill')) rows.push(`<div class="lvl-row"><small>⚡ Energie elektrisch: erst Batterie einbauen</small></div>`);
  return rows.length ? `<div class="sg-lbl">Startzustand <small>(beim Levelstart)</small></div>${rows.join('')}` : '';
}
function edStartSet(m, f, t) {
  if (f === 'armdir') { m.dir = clamp(+t.value || 0, 0, 3); m.ang = m.dir * Math.PI / 2; return true; }
  if (f === 'held') { m.held = t.value || null; m.closed = !!m.held; return true; }
  if (f === 'armclosed') { m.closed = t.checked || !!m.held; return true; }
  if (f === 'dstone') {
    const a = tileItems(m.tx, m.ty);
    if (t.checked) { if (!a.includes('stone') && hasRoom(m.tx, m.ty)) a.push('stone'); }
    else items[key(m.tx, m.ty)] = a.filter(it => it !== 'stone');
    m.pending = false; return true;
  }
  if (f === 'mech') { m.mech = clamp(Math.round(+t.value || 0), 0, 100); return true; }
  if (f === 'cellE') { if (hasCell(m)) m.cell = clamp(Math.round(+t.value || 0), 0, CELL_CAP); return true; }
  return false;
}
function editorInit() {
  $('lvlObj').addEventListener('click', e => { if (e.target.closest('[data-f="close"]')) { ui.edSel = null; renderEditor(); } });
  // Texte der Tafel im Editor-Fenster (mit Format-Knöpfen)
  const edm = () => byId(ui.edSel), edLong = () => $('lvlObjIn').querySelector('[data-f="long"]');
  const edRun = (cmd, val = null) => { const ed = edLong(), m = edm(); if (!ed || !m) return; if (cmd === 'image') { rtPickImage(ed); return; } if (alignCmd(cmd)) { if (alignOf(m.align) !== alignCmd(cmd)) edPush(); if (alignCmd(cmd) === 'left') m.align = 'left'; else delete m.align; rtAlignShow($('lvlObjIn').querySelector('.rt-bar'), ed, alignCmd(cmd)); return; } edMarkOnce('t' + m.id + 'long'); ed.focus(); try { document.execCommand('styleWithCSS', false, false); document.execCommand(cmd, false, val); } catch (e) { /* alter Browser */ } m.long = cleanRich(ed.innerHTML); };
  $('lvlObjIn').addEventListener('input', e => {
    const m = edm(), t = e.target; if (!m) return;
    if (t.dataset.f === 'short' || t.dataset.f === 'long') edMarkOnce('t' + m.id + t.dataset.f);
    if (t.dataset.f === 'short') m.short = t.value.slice(0, 60);
    else if (t.dataset.f === 'long') m.long = cleanRich(t.innerHTML);
    else if (t.dataset.c === 'foreColor') edRun('foreColor', t.value);
  });
  $('lvlObjIn').addEventListener('mousedown', e => { if (e.target.closest('.rt-bar button')) e.preventDefault(); });
  $('lvlObjIn').addEventListener('click', e => { const b = e.target.closest('.rt-bar button[data-c]'); if (b) edRun(b.dataset.c); });
  $('lvlObjIn').addEventListener('keydown', e => { if (e.target.isContentEditable) e.stopPropagation(); });   // Tippen ≠ Spielsteuerung
  $('lvlObjIn').addEventListener('change', e => {
    const t = e.target;
    if (t.tagName === 'SELECT' && t.dataset.c && t.closest('.rt-bar')) { if (t.value) edRun(t.dataset.c, t.value); t.value = ''; return; }
    const m = byId(ui.edSel), f = t.dataset.f; if (!m || !f || f === 'short' || f === 'long') return;
    edPush();
    if (f.startsWith('mod:')) {   // Modul ein- / ausbauen (im Editor ohne Inventar; Batterie voll)
      const k = f.slice(4);
      if (k === 'cell') m.cell = t.checked ? CELL_CAP : null; else m[k] = t.checked;
      modsChanged(m); $('lvlObjIn')._id = null; renderEditor(); return;
    }
    if (edStartSet(m, f, t)) { $('lvlObjIn')._id = null; renderEditor(); return; }
    if (e.target.type === 'checkbox') { if (e.target.checked) m[f] = true; else delete m[f]; if (f === 'sealed' || f === 'locked' || f === 'progLock') delete m.freed; }
    if (f === 'goal') { m.goal = clamp(Math.round(+e.target.value || 1), 1, 99999); levelWon = false; }
    if (f === 'unlock') { if (e.target.value) m.unlock = +e.target.value; else delete m.unlock; delete m.unlocked; }
    $('lvlObjIn')._id = null; renderEditor();
  });
  $('lvlTools').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; ui.edTool = b.dataset.t; renderEditor(); });
  $('lvlClose').onclick = () => toggleEditor(false);
  if ($('lvlGoals')) $('lvlGoals').addEventListener('input', e => { const i = e.target.closest('[data-id]'); if (!i) return; const m = byId(+i.dataset.id); if (m) { m.goal = clamp(Math.round(+i.value || 1), 1, 99999); levelWon = false; } });
  const allowSet = list => { edPush(); levelInfo.allow = list.length === TOOLS.length ? null : list; buildBar(); if (ui.tool && !toolAllowed(ui.tool)) selectTool(null); renderEditor(); };
  $('lvlAllow').addEventListener('change', () => allowSet([...document.querySelectorAll('#lvlAllow input:checked')].map(i => i.dataset.id)));
  $('lvlAllowAll').onclick = () => allowSet(TOOLS.map(t => t.id));
  $('lvlAllowNone').onclick = () => allowSet([]);
  richBar('lvlIntroBar', 'lvlIntro', h => { if (h !== levelInfo.intro) edMarkOnce('intro'); levelInfo.intro = h; }, a => { if (alignOf(levelInfo.introAlign) !== a) edPush(); levelInfo.introAlign = a === 'left' ? 'left' : ''; });
  $('lvlUndo').onclick = editorUndo; $('lvlRedo').onclick = editorRedo;
  if ($('lvlWinK')) {
    richBar('lvlWinBar', 'lvlWinText', h => { levelInfo.win.text = h; });
    $('lvlWinK').onchange = () => { levelInfo.win.k = $('lvlWinK').value; levelWon = false; renderEditor(); };
    $('lvlWinLevel').onchange = () => { levelInfo.win.level = $('lvlWinLevel').value; };
  }
  $('lvlIntroTry').onclick = () => { if (!richEmpty(levelInfo.intro)) showLevelMsg('', levelInfo.intro, null, { align: levelInfo.introAlign }); else toast('Keine Startnachricht – sie wird beim Start nicht angezeigt'); };
  $('lvlSize').onclick = editResize;
  for (const id of ['lvlW', 'lvlH']) $(id).addEventListener('keydown', e => { if (e.key === 'Enter') editResize(); });
  // Speichern / Laden in einem Dialog
  const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const dlgList = mode => {
    const loc = levelsLocal(), meta = levelsMeta();
    const names = [...new Set([...Object.keys(BUILTIN), ...Object.keys(loc)])].sort((a, b) => (levelNo(a) || 1e9) - (levelNo(b) || 1e9) || a.localeCompare(b));
    const rows = names.map(n => {
      const own = !!loc[n], bi = !!BUILTIN[n];
      const info = own ? (levelSavedTxt(meta[n]) ? `gespeichert ${levelSavedTxt(meta[n])}` : 'gespeichert (Zeit unbekannt)') + (bi ? ' · ersetzt eingebautes' : '') : 'eingebaut';
      const act = mode === 'save' ? `<button class="btn" data-a="pick" title="Diesen Namen verwenden">Name übernehmen</button>`
        : `<button class="btn" data-a="load">📂 Laden</button>` + (own ? `<button class="btn ico-btn" data-a="del" title="${bi ? 'Eigene Version löschen – danach gilt wieder das eingebaute Level' : 'Speicherstand löschen'}"><svg class="ico-trash" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h11M6 4V2.6c0-.3.3-.6.6-.6h2.8c.3 0 .6.3.6.6V4M3.8 4l.7 9.4c0 .6.5 1.1 1.1 1.1h4.8c.6 0 1.1-.5 1.1-1.1L12.2 4M6.6 6.8v4.9M9.4 6.8v4.9"/></svg></button>` : '');
      return `<div class="lvl-it ${n === curLevel ? 'cur' : ''}" data-n="${esc(n)}"><div class="nm" data-a="${mode === 'save' ? 'pick' : 'load'}"><span>${esc(n)}</span><small>${info}</small></div>${act}</div>`;
    });
    if (mode === 'load') rows.push(`<div class="lvl-it" data-n="*"><div class="nm" data-a="load"><span>Standard</span><small>eingebaute Open World</small></div><button class="btn" data-a="load">📂 Laden</button></div>`);
    $('lvlDlgList').innerHTML = rows.join('');
  };
  const dlgOpen = mode => {
    $('lvlDlg').dataset.mode = mode;
    $('lvlDlgTitle').textContent = mode === 'save' ? '💾 Level speichern' : '📂 Level laden';
    $('lvlDlgSave').classList.toggle('hidden', mode !== 'save');
    dlgList(mode); $('lvlDlg').classList.remove('hidden');
    if (mode === 'save') { const i = $('lvlName'); if (!i.value && curLevel && curLevel !== '*') i.value = curLevel; i.focus(); i.select(); }
  };
  const dlgSave = () => {
    const n = $('lvlName').value.trim(); if (!n) { toast('Erst einen Namen eingeben'); $('lvlName').focus(); return; }
    if (n === '*') { toast('Dieser Name ist nicht erlaubt'); return; }
    const all = levelsLocal();
    if ((all[n] || BUILTIN[n]) && !confirm(`Level „${n}“ überschreiben?`)) return;
    all[n] = levelData(); levelsPut(all);
    const meta = levelsMeta(); meta[n] = Date.now(); levelsMetaPut(meta);
    curLevel = n; closeLevelDlg(); renderEditor(); toast(`Level „${n}“ gespeichert`);
  };
  $('lvlSave').onclick = () => dlgOpen('save');
  $('lvlLoad').onclick = () => dlgOpen('load');
  $('lvlDlgClose').onclick = closeLevelDlg;
  $('lvlDlg').addEventListener('mousedown', e => { if (e.target === $('lvlDlg')) closeLevelDlg(); });
  $('lvlDlgSaveBtn').onclick = dlgSave;
  $('lvlName').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); dlgSave(); } });
  $('lvlDlgList').addEventListener('click', e => {
    const b = e.target.closest('[data-a]'), it = e.target.closest('.lvl-it'); if (!b || !it) return;
    const n = it.dataset.n, a = b.dataset.a;
    if (a === 'pick') { $('lvlName').value = n; $('lvlName').focus(); return; }
    if (a === 'load') {
      const t = n === '*' ? DEFAULT_TERRAIN : levelsAll()[n]; if (!t) return;
      if (!confirm(`Level „${n === '*' ? 'Standard' : n}“ laden? Das Spiel beginnt neu – alle Maschinen und Gegenstände werden entfernt.`)) return;
      closeLevelDlg(); startWorld(t, n === '*', n); $('lvlName').value = n === '*' ? '' : n; toast('Level geladen – bearbeiten und wieder speichern');
      return;
    }
    if (a === 'del') {
      const all = levelsLocal(); if (!all[n]) return;
      if (!confirm(BUILTIN[n] ? `Eigene Version von „${n}“ löschen? Danach gilt wieder das eingebaute Level.` : `Speicherstand „${n}“ löschen? Das kann nicht rückgängig gemacht werden.`)) return;
      delete all[n]; levelsPut(all); const meta = levelsMeta(); delete meta[n]; levelsMetaPut(meta);
      dlgList('load'); renderEditor(); toast(BUILTIN[n] ? 'Eingebautes Level wiederhergestellt' : 'Speicherstand gelöscht');
    }
  });
  // Alle nummerierten Levels („Level 1“ …) als levels.js herunterladen – diese Datei wird mit dem Spiel ausgeliefert
  $('lvlExport').onclick = () => {
    const all = levelsAll(), out = {};
    for (const n of Object.keys(all).filter(levelNo).sort((a, b) => levelNo(a) - levelNo(b))) out[n] = all[n];
    if (!Object.keys(out).length) { toast('Keine Levels mit Namen „Level 1“, „Level 2“ … gespeichert'); return; }
    const js = '// miniAutomation – eingebaute Levels (im Level-Editor mit „⬇ Levels exportieren“ erzeugt, Datei hier ersetzen)\nconst BUILTIN_LEVELS = ' + JSON.stringify(out, null, 1) + ';\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([js], { type: 'text/javascript' })); a.download = 'levels.js';
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(`⬇ levels.js mit ${Object.keys(out).length} Level(s) heruntergeladen`);
  };
  $('lvlNew').onclick = () => {
    if (!confirm('Neues leeres Level (gleiche Grösse)? Das Spiel beginnt neu – alle Maschinen und Gegenstände werden entfernt.')) return;
    startWorld({ w: MAP_W, h: MAP_H, rocks: [], trees: [], holes: [], intro: '', win: { k: 'msg', text: '', level: '' } }); $('lvlName').value = ''; toast('Leeres Level – Felsen und Bäume setzen');
  };
}

/* ------------------------------------------------------------ Bauen */
const TOOLS = [
  { id: 'drill', label: 'Bohrmaschine' },
  { id: 'arm', label: 'Greifarm' },
  { id: 'chest', label: 'Kiste' },
  { id: 'mast', label: 'Mast' },
  { id: 'gen', label: 'Generator' },
  { id: 'bat', label: 'Batterie' },
  { id: 'horn', label: 'Antenne' },
  { id: 'belt', label: 'Fliessband' },
  { id: 'diesel', label: 'Diesel' },
  { id: 'meter', label: 'Messstation' },
  { id: 'switch', label: 'Schaltstation' },
  { id: 'saw', label: 'Sägewerk' },
  { id: 'robot', label: 'Baumroboter' },
  { id: 'depot', label: 'Zwischenlager' },
  { id: 'charge', label: 'Ladestation' },
  { id: 'collector', label: 'Sammler' },
  { id: 'sign', label: 'Tafel' },
];
// im Level erlaubte Bauteile (Level-Editor: „Darf gebaut werden“) – nicht erlaubte erscheinen nicht im Baumenü
const toolAllowed = id => !levelInfo.allow || levelInfo.allow.includes(id);
const buildTools = () => TOOLS.filter(t => toolAllowed(t.id));
function buildBar() {
  const bar = $('buildbar'), TOOLS = buildTools();
  bar.innerHTML = '<div class="bb-title">Bauen</div>';
  // passt nicht alles auf eine Zeile: gleichmässig auf zwei (oder mehr) Zeilen verteilen
  const grid = document.createElement('div'); grid.className = 'bb-tools';
  const perRow = Math.max(1, Math.floor((innerWidth - 260) / 98)), rows = Math.ceil(TOOLS.length / perRow);
  grid.style.gridTemplateColumns = `repeat(${Math.ceil(TOOLS.length / rows)}, 92px)`;
  bar.append(grid);
  TOOLS.forEach((t, i) => {
    const b = document.createElement('button');
    b.className = 'tool' + (ui.tool === t.id ? ' active' : '');
    const cv = document.createElement('canvas');
    const S = 2; cv.width = 80 * S; cv.height = 70 * S; cv.style.width = '80px'; cv.style.height = '70px';
    const c = cv.getContext('2d');
    c.scale(S, S); c.translate(16, 14);
    drawMachine(c, t.id === 'arm' ? { type: 'arm', tx: 0, ty: 0, dir: 0, ang: 0.55, drop: 0, closed: false, held: null }
      : ghostOf(t.id, 0, 0, 0), true);
    b.innerHTML = i < 10 ? `<span class="key">${(i + 1) % 10}</span>` : '';
    b.append(cv, t.label);
    b.onclick = () => selectTool(ui.tool === t.id ? null : t.id);
    grid.append(b);
  });
  const h = document.createElement('div');
  h.className = 'bb-hint';
  h.innerHTML = ui.tool ? 'Klick = platzieren<br>' + (ui.tool === 'drill' || ui.tool === 'arm' || ui.tool === 'belt' || ui.tool === 'charge' || ui.tool === 'robot' ? 'R = drehen · ' : '') + 'Esc = fertig' : !TOOLS.length ? 'In diesem Level darf nichts gebaut werden' : 'Maschine wählen<br>(Tasten 1 – ' + Math.min(9, TOOLS.length) + (TOOLS.length > 9 ? ', 0' : '') + ')';
  bar.append(h);
}
function toggleBuild(on = !ui.build) {
  ui.build = on;
  $('buildbar').classList.toggle('hidden', !on);
  if (!on) ui.tool = null;
  else closePopup();
  document.body.classList.toggle('placing', !!ui.tool);
  buildBar();
}
function selectTool(id) {
  if (id && !toolAllowed(id)) id = null;   // in diesem Level nicht erlaubt
  ui.tool = id;
  document.body.classList.toggle('placing', !!id);
  if (id && !ui.build) toggleBuild(true);
  buildBar();
}
function canPlace(tx, ty) {
  if (!inMap(tx, ty)) return 'Ausserhalb der Welt';
  if (isRock(tx, ty)) return 'Auf einem Felsen kann man nicht bauen';
  if (isTree(tx, ty)) return 'Hier steht ein Baum – erst fällen';
  if (padAt(tx, ty) && ui.tool !== 'robot') return 'Hier ist das Ladefeld einer Ladestation';
  if (ui.tool === 'charge') { const p = { x: tx + DX[ui.dir], y: ty + DY[ui.dir] }; if (!inMap(p.x, p.y) || isRock(p.x, p.y) || isTree(p.x, p.y) || (machineAt(p.x, p.y) && machineAt(p.x, p.y).type !== 'robot')) return 'Das Ladefeld davor muss frei sein (R = drehen)'; }
  if (machineAt(tx, ty)) return 'Hier steht schon eine Maschine';
  if (lootAt(tx, ty)) return 'Hier liegt ein ' + MOD_NAMES[lootAt(tx, ty).k] + ' – erst aufheben';
  const px = Math.floor(player.x / T), py = Math.floor(player.y / T);
  if (px === tx && py === ty && ui.tool !== 'belt') return 'Hier stehst du gerade';
  return null;
}
function tryPlace() {
  const t = ui.hoverTile; if (!t) return;
  const why = canPlace(t.x, t.y);
  if (why) { toast(why); return; }
  machines.push(newMachine(ui.tool, t.x, t.y, ui.dir));
  machinesChanged();
  puff(t.x * T + T / 2, t.y * T + T * 0.8, 6);
}
/* ---------- Verschieben (Geist-Modus): Objekt hängt an der Maus, Klick = absetzen */
const isLocked = m => !ui.edit && !!(m && m.locked && !m.freed);   // im Level festgelegt: nicht abbauen, verschieben, drehen
const progLocked = m => !ui.edit && !!(m && m.progLock && !m.freed);
const signSealed = m => !!(m && m.sealed && !m.freed);   // Tafel versperrt: langer Text erst lesbar, wenn ein Sammler sie freischaltet
function startMove(m) {
  if (isLocked(m)) { toast('🔒 Im Level festgelegt – kann nicht verschoben werden'); return; }
  if (PROGRAMMABLE.has(m.type) && armRunning(m)) stopProgram(m);
  if (ui.cable) cancelCable();
  if (ui.tool) selectTool(null);
  if (ui.build) toggleBuild(false);
  closePopup();
  ui.move = m; ui.dir = m.dir;
  document.body.classList.add('placing');
  toast(`${m.name} verschieben: Klick = absetzen · R = drehen · Esc = abbrechen`);
}
function cancelMove() { ui.move = null; document.body.classList.remove('placing'); }
function moveProblem(m, tx, ty) {
  if (!inMap(tx, ty)) return 'Ausserhalb der Welt';
  if (isRock(tx, ty)) return 'Auf einem Felsen geht das nicht';
  if (isTree(tx, ty)) return 'Hier steht ein Baum';
  if (padAt(tx, ty) && padAt(tx, ty) !== m && m.type !== 'robot') return 'Hier ist das Ladefeld einer Ladestation';
  const o = machineAt(tx, ty); if (o && o !== m) return 'Hier steht schon eine Maschine';
  if (lootAt(tx, ty)) return 'Hier liegt ein ' + MOD_NAMES[lootAt(tx, ty).k] + ' – erst aufheben';
  const px = Math.floor(player.x / T), py = Math.floor(player.y / T);
  if (px === tx && py === ty && m.type !== 'belt' && !(m.tx === tx && m.ty === ty)) return 'Hier stehst du gerade';
  return null;
}
function finishMove() {
  const m = ui.move, t = ui.hoverTile; if (!m || !t) return;
  if (!alive(m)) { cancelMove(); return; }
  const why = moveProblem(m, t.x, t.y);
  if (why) { toast(why); return; }
  const from = key(m.tx, m.ty), to = key(t.x, t.y);
  // Inhalt (Kiste, Bohrer-Ablage, Band) wandert mit
  if (from !== to && (m.type === 'chest' || m.type === 'drill' || m.type === 'belt' || m.type === 'saw' || m.type === 'depot') && items[from] && items[from].length) {
    items[to] = (items[to] || []).concat(items[from]); delete items[from];
  }
  puff(m.tx * T + T / 2, m.ty * T + T * 0.8, 5, 'rgba(255,255,255,0.7)');
  m.tx = t.x; m.ty = t.y; m.dir = ui.dir;
  machinesChanged();
  if (m.type === 'arm') m.ang = m.dir * Math.PI / 2;
  if (m.type === 'drill') { m.prog = 0; if (m.act && m.act.manual) m.act = null; }
  if (m.type === 'robot') m.walk = null;
  for (const o of machines) if (o.type === 'belt') beltSync(o);
  // zu lange Kabel reissen ab
  const far = c => { const a = byId(c.a), b = byId(c.b); return a && b && tileDist(a, b) > CABLE_RANGE + 0.01; };
  const lost = cables.filter(far).length + ctrls.filter(far).length;
  cables = cables.filter(c => !far(c)); ctrls = ctrls.filter(c => !far(c));
  for (const o of machines) o.scan = 0;
  puff(t.x * T + T / 2, t.y * T + T * 0.8, 6);
  cancelMove();
  if (lost) toast(lost === 1 ? '1 Kabel war zu lang und wurde entfernt' : lost + ' Kabel waren zu lang und wurden entfernt');
}
function rotateMachine(m) {
  if (isLocked(m)) { toast('🔒 Im Level festgelegt – kann nicht gedreht werden'); return; }
  if (PROGRAMMABLE.has(m.type) && armRunning(m)) { toast('Erst das Programm stoppen'); return; }
  m.dir = (m.dir + 3) % 4;
  if (m.type === 'arm') m.ang = m.dir * Math.PI / 2;
  if (m.type === 'drill') m.prog = 0;
}
function removeMachine(m) {
  if (isLocked(m)) { toast('🔒 Im Level festgelegt – kann nicht abgebaut werden'); return; }
  if (m.type === 'collector' && m.got > 0 && !confirm(`${m.name} abbauen? Die ${m.got} gesammelten Steinstücke gehen verloren.`)) return;
  machines = machines.filter(o => o !== m);
  machinesChanged();
  // eingebaute Module kommen ins Inventar (ist es voll, bleiben sie am Boden liegen)
  const mods = (hasCell(m) ? [{ k: 'cell', e: Math.round(m.cell * 10) / 10 }] : []).concat(m.radio ? [{ k: 'radio' }] : [], m.adv ? [{ k: 'adv' }] : []);
  if (mods.length) { dropMods(mods, m.tx, m.ty); toast(mods.map(it => MOD_ICON[it.k]).join(' ') + ' ausgebaut – liegt am Boden'); }
  if ((m.type === 'arm' || m.type === 'robot') && m.held) putItem(m.tx, m.ty, m.held);   // Ladung fällt auf den Boden
  cables = cables.filter(c => c.a !== m.id && c.b !== m.id);
  ctrls = ctrls.filter(c => c.a !== m.id && c.b !== m.id);
  if (ui.cable === m) cancelCable();
  if (ui.move === m) cancelMove();
  if (ui.popup === m) closePopup();
  puff(m.tx * T + T / 2, m.ty * T + T * 0.8, 8);
}

/* ------------------------------------------------------------ Popup */
function openPopup(m) {
  if (ui.popup !== m) ui.popupPos = null;   // anderes Objekt: wieder neben dem Objekt
  ui.popup = m;
  $('popup').classList.remove('hidden');
  renderPopup();
}
function closePopup() { ui.popup = null; $('popup').classList.add('hidden'); }
const armRunning = m => !!(m.run || m.act || m.pend || m.dr);   // m.dr: Bohrer läuft (Block „Bohrer starten“)
// was gegen „keine Energie“ hilft
function powerHint(m) {
  if (m.type === 'belt') return 'Batterie-Station oder laufenden Dieselmotor ans Netz anschliessen';
  const crank = CRANK.has(m.type);
  if (!hasCell(m)) return crank ? `aufziehen oder Batterie einbauen – ohne Batterie nur ⚡${BASE_CAP}` : `Batterie einbauen – ohne Batterie nur ⚡${BASE_CAP}`;
  return m.type === 'robot' ? 'aufziehen oder Ladestation' : crank ? 'aufziehen oder Kabel' : 'Kabel anschliessen';
}
function drillStatus(m) {
  if (m.broken) return 'Kaputt – reparieren!';
  if (m.idleNoPow && !armRunning(m)) return `⚠ Keine Energie – „nichts läuft“ startet nicht (${powerHint(m)})`;
  if (m.nopower && (m.dr || m.act && m.act.act === 'drill')) return `⚠ Zu wenig Energie – bohrt weiter ab ⚡${DRILL_MIN} (${powerHint(m)})`;
  if (m.pend || m.nopower) return `⚠ Keine Energie – wartet (${powerHint(m)})`;
  if (m.dr || m.act && m.act.act === 'drill') return 'Bohrt …';
  if (armRunning(m)) return 'Programm läuft';
  if (!isRock(m.tx + DX[m.dir], m.ty + DY[m.dir])) return 'Kein Fels vor dem Bohrer';
  return hasBlocks(m) ? 'Gestoppt' : 'Kein Programm – mit E programmieren';
}
function armStatus(m) {
  if (m.broken) return 'Kaputt – reparieren!';
  if (m.idleNoPow && !armRunning(m)) return `⚠ Keine Energie – „nichts läuft“ startet nicht (${powerHint(m)})`;
  if (m.type === 'robot' && (m.pend || m.nopower)) return `⚠ Keine Energie – wartet (${powerHint(m)})`;
  if (m.type === 'arm' && m.nopower && !armRunning(m)) return `⚠ Keine Energie – erkennt keine Steine (${powerHint(m)})`;
  if (m.type === 'meter' && m.nopower) return `⚠ Keine Energie – überwacht nichts (${powerHint(m)})`;
  if (m.type === 'robot' && m.act && m.act.act === 'charge') return 'Lädt …';
  if (m.type === 'robot' && m.act && m.act.wait) return 'Wartet, bis Platz frei ist';
  if (m.pend) return `⚠ Keine Energie – wartet (${powerHint(m)})`;
  return armRunning(m) ? 'Programm läuft' : 'Gestoppt';
}
// Energieanzeige: Federwerk (⚙, falls vorhanden) und kleine Batterie (🔋)
function energyBar(m, mini) {
  let h = '';
  if (CRANK.has(m.type)) h += mechBar(m, !mini && m.type !== 'horn', mini);   // Antenne: grosser Aufzieh-Knopf
  if (CELL_SLOT.has(m.type)) h += cellBar(m);
  return h;
}
const cellBar = m => onInf(m) ? '<div class="pp-bar cell inf" title="Am Netz einer unendlichen Stromquelle"><i style="width:100%"></i><span>⚡ ∞ Stromquelle</span></div>' : hasCell(m)
  ? `<div class="pp-bar cell" title="Batterie: speichert Strom aus dem Netz"><i class="${m.cell < 25 ? 'low' : ''}" style="width:${m.cell / CELL_CAP * 100}%"></i><span>🔋 ${Math.round(m.cell)} / ${CELL_CAP}</span></div>`
  : `<div class="pp-bar cell none" title="Ohne Batterie: Grundspeicher von ${BASE_CAP} – lädt sich aus dem Netz"><i style="width:${(m.base || 0) / BASE_CAP * 100}%"></i><span>🔋 keine Batterie · ⚡ ${Math.floor((m.base || 0) * 10 + 1e-6) / 10} / ${BASE_CAP}</span></div>`;
// Federwerk mit mechanischer Energie – Roboter, Bohrer, Greifarm: kleine Kurbel daneben
function mechBar(m, crank, mini) {
  const e = m.mech || 0;
  return `${mini ? '' : '<div class="mech-h">Mechanische Energie</div>'}<div class="mech-row"><div class="pp-bar mech" title="Mechanische Energie (Federwerk) – nur von Hand aufziehen"><i class="${e < 25 ? 'low' : ''}" style="width:${e}%"></i><span>⚙ ${Math.round(e)} / 100</span></div>`
    + (crank ? `<button class="crank" data-a="wind" title="Mit der Kurbel aufziehen (+${WIND_STEP})" ${m.broken || e >= 100 ? 'disabled' : ''}>⟳</button>` : '') + '</div>';
}
const eSig = m => Math.round(m.mech || 0) + '/' + (hasCell(m) ? Math.round(m.cell) : 'x' + Math.round((m.base || 0) * 10));
// Knopf, der sich mit jedem Klick weiter füllt (Reparieren, Bohren von Hand)
const fillStyle = f => `style="--f:${Math.round(clamp(f, 0, 1) * 100)}%"`;
const repairButton = m => `<button class="btn repair wind fill" data-a="repair" ${fillStyle(m.repair / REPAIR_PRESSES)}>🔧 Reparieren</button>`;
// Titelzeile „Manuell steuern“ (auf-/zuklappen); die Bedienelemente hängen direkt darunter
// Geräte ohne Programm: Ein/Aus steht unter „Manuell steuern“ (zusammen mit den Knöpfen zum Bedienen)
function manualBox(m, inner = '') {
  const sw = CAN_TOGGLE(m) && !PROGRAMMABLE.has(m.type)
    ? `<div class="pp-auto"><span>Ein / Aus</span><button class="pwr ${m.disabled ? '' : 'on'}" data-a="active" title="${m.disabled ? 'Einschalten' : 'Ausschalten – gibt keinen Strom ab und leitet nicht weiter'}"><i></i></button></div>` : '';
  if (!sw && !inner) return '';
  return `<div class="man-sec">${ctrlHead(m)}${m.ctrl ? `<div class="ctrl-box">${sw}${inner}</div>` : ''}</div>`;   // auf-/zuklappbar wie bei den anderen
}
const ctrlHead = m => `<button class="btn solid ctrl-btn ${m.ctrl ? 'on' : ''}" data-a="ctrl"><span>🕹 Manuell steuern</span><i>${m.ctrl ? '▾' : '▸'}</i></button>`;
// Steuern von Hand (nur, wenn kein Programm läuft): Greifarm ausrichten/greifen, Bohrer bohren
function controlHtml(m) {
  const manual = !!(m.act && m.act.manual);   // bohrt gerade von Hand
  const lock = (armRunning(m) || !!m.act || m.broken) && !manual;
  const btn = ctrlHead(m);
  if (!m.ctrl) return btn;
  const why = m.broken ? 'Erst reparieren' : m.run || m.pend ? 'Programm läuft – erst stoppen' : m.act && !manual ? 'Bewegt sich …' : '';
  if (m.type === 'robot') return btn + `<div class="ctrl-box ${lock ? 'lock' : ''}">
      <div class="robo-btns">
        <button class="btn solid robo-go" data-a="rpick" ${lock ? 'disabled' : ''} title="Gehe zu – Feld in der Welt anklicken">➜ 📍</button>
        ${[['chop', '🪓 Fällen'], ['drop', '⬇ Abgeben']].map(([op, t]) => `<button class="btn solid" data-a="rdo" data-op="${op}" ${lock ? 'disabled' : ''}>${t}</button>`).join('')}</div>
      ${why ? `<div class="ctrl-why">${why}</div>` : ''}</div>`;
  if (m.type === 'arm') return btn + `<div class="ctrl-box ${lock ? 'lock' : ''}" title="${why}">
      <div class="pose-pad">${POSE_CELLS.map(d => d === null ? '<i></i>' : d === 'c' ? '<i class="hub"></i>'
        : `<button data-a="pdir" data-d="${d}" class="${m.dir === d ? 'on' : ''}" ${lock ? 'disabled' : ''} title="Drehen: ⚡${BLOCK_COST.cw} pro Vierteldrehung">${POSE_ARROWS[d]}</button>`).join('')}</div>
      <button class="btn solid pose-grip" data-a="pgrip" ${lock ? 'disabled' : ''}>${m.closed ? '✋ Öffnen' : '✊ Greifen'} <small>(⚡${BLOCK_COST[m.closed ? 'release' : 'grip']})</small></button>
      ${why ? `<div class="ctrl-why">${why}</div>` : ''}</div>`;
  return btn + `<div class="ctrl-box ${lock ? 'lock' : ''}">
      <button class="btn ${manual ? 'stop' : 'primary'} wind" data-a="mdrill" ${lock ? 'disabled' : ''}>${manual ? '■ Bohren abbrechen' : `⛏ Bohren <small>(${DRILL_TIME} s · ⚡${DRILL_RATE} pro s)</small>`}</button>
      ${why ? `<div class="ctrl-why">${why}</div>` : ''}</div>`;
}
// Bohren von Hand: ein Klick startet – der Bohrer bohrt von allein weiter, solange Energie da ist,
// bis ein Steinstück abbricht (ohne Energie wartet er). Nochmals klicken = abbrechen.
function manualDrill(m) {
  if (m.act && m.act.manual) { m.act = null; m.prog = 0; m.busy = false; m.nopower = false; progChanged(); renderPopup(); return; }
  if (m.broken) { toast('Erst reparieren!'); return; }
  if (armRunning(m) || m.act) { toast('Erst das Programm stoppen'); return; }
  if (!isRock(m.tx + DX[m.dir], m.ty + DY[m.dir])) { toast('Kein Fels vor dem Bohrer'); return; }
  if (m.pending || !hasRoom(m.tx, m.ty)) { toast('Kein Platz – erst das Steinstück wegnehmen'); return; }
  if (avail(m) < DRILL_MIN) { toast(`Zu wenig Energie – Bohren braucht mindestens ⚡${DRILL_MIN} (${powerHint(m)})`); return; }
  m.act = { act: 'drill', t: 0, dur: DRILL_TIME, done: false, manual: true };
  m.crankTo += Math.PI / 2;
  progChanged(); renderPopup();
}
// Steinstück fliegt vom Fels auf die Ablage des Bohrers
function drillChunk(m) {
  m.pending = true;
  const rx = (m.tx + DX[m.dir]) * T + T / 2, ry = (m.ty + DY[m.dir]) * T + T * 0.62;
  const p = pileSpot(m.tx, m.ty, tileItems(m.tx, m.ty).length);
  fx.push({ k: 'chunk', x0: rx - DX[m.dir] * 16, y0: ry - 10, x1: p.x, y1: p.y, t: 0, d: 0.45, tx: m.tx, ty: m.ty, m });
}
function powerButton(m) {
  if (m.broken) {
    return repairButton(m);
  }
  const left = Math.ceil((100 - (m.mech || 0)) / WIND_STEP);
  return `<button class="btn primary wind" data-a="wind" ${left <= 0 ? 'disabled' : ''}>⟳ Aufziehen ${left > 0 ? `<small>(noch ${left}×)</small>` : '– voll'}</button>`;
}
function renderPopup() {
  const m = ui.popup, real = $('popup');
  if (!m) return;
  real.classList.toggle('broken', !!m.broken);
  const el = document.createElement('div');   // erst hier aufbauen, dann nur Unterschiede übernehmen
  const off = isOff(m);
  real.classList.toggle('off', !!m.disabled);
  const head = `<div class="pp-head"><b>${m.name}</b>${isLocked(m) ? '<span class="pp-lock" title="Im Level festgelegt: nicht abbauen, verschieben oder drehen">🔒</span>' : '<button class="mini del" data-a="del" title="Abbauen">' + TRASH_ICON + '</button><button class="mini mv" data-a="move" title="Verschieben (M)">✥</button>'}<button class="mini x" data-a="close">✕</button></div>`
    + (CAN_TOGGLE(m) && off && !PROGRAMMABLE.has(m.type) ? '<div class="pp-off">⏻ Ausgeschaltet – gibt keinen Strom ab und leitet nicht weiter</div>' : '');
  if (m.type === 'mast' || m.type === 'gen' || m.type === 'bat' || m.type === 'diesel' || m.type === 'source') { renderPowerPopup(m, el, head); el.insertAdjacentHTML('beforeend', cableListHtml(m)); morphChildren(real, el); real._sig = popupSig(m); return; }
  const err = m.broken && m.error ? `<div class="pp-err">⚠ ${m.error}</div>` : '';
  if (m.type === 'sign') {   // Tafel: kurzer Text (steht drauf) und langer Text (mit E lesen) – nur einmal aufbauen, sonst springt beim Tippen der Cursor
    if (real._sig === signSig(m) && real.querySelector('#sgShort')) return;
    const ro = isLocked(m) || signSealed(m), hid = signSealed(m);   // im Level festgelegt: nur lesen
    real.innerHTML = `${head}<div class="sg-lbl">Steht auf der Tafel</div>
      <textarea id="sgShort" rows="3" maxlength="60" placeholder="Kurz (bis 3 Zeilen, Enter = neue Zeile)" ${ro ? 'readonly' : ''}>${escHtml(m.short || '')}</textarea>
      <div class="sg-lbl">Mit E vor der Tafel lesen</div>${ro ? '' : RT_BAR}
      ${hid ? '<div class="sg-sealed">🔒 Versperrt – wird von einem Sammler freigeschaltet</div>' : `<div id="sgLong" class="rt" contenteditable="${ro ? 'false' : 'true'}" data-ph="Langer Text …">${cleanRich(m.long || '')}</div>`}`;
    rtAlignShow(real.querySelector('.rt-bar'), $('sgLong'), m.align);
    real._sig = signSig(m);
    return;
  }
  if (m.type === 'depot') {
    const n = tileItems(m.tx, m.ty).length;
    el.innerHTML = `${head}<div class="cgrid">${itemSlots(m)}</div>
      <div class="pp-status">${n} / ${DEPOT_CAP} Baumstämme${n >= DEPOT_CAP ? ' – voll!' : ''} · Baumroboter laden hier ab, Greifarme nehmen heraus</div>`;
  } else if (m.type === 'collector') {
    const n = m.got || 0, G = colGoal(m), done = n >= G;
    el.innerHTML = `${head}<div class="pp-bar collect"><i style="width:${Math.min(100, n / G * 100)}%"></i><span>🪨 ${n} / ${G} Steinstücke</span></div>
      ${done ? '<div class="pp-status">🎉 Ziel erreicht!</div>' : ''}`;
  } else if (m.type === 'chest') {
    const n = tileItems(m.tx, m.ty).length;
    el.innerHTML = `${head}<div class="cgrid">${itemSlots(m)}</div>
      <div class="pp-status">${n} / ${CHEST_CAP} Stück${n >= CHEST_CAP ? ' – voll!' : ''}</div>`;
  } else if (m.type === 'charge') {
    const r = chargeTargets(m);
    const noCell = machines.filter(o => o.type === 'robot' && !hasCell(o) && onPad(m, o));
    el.innerHTML = `${head}${energyBar(m)}
      <div class="pp-status">${m.disabled ? 'Ausgeschaltet' : network(m).size <= 1 ? 'Nicht angeschlossen – vom Mast ein Kabel hierher ziehen' : !hasCell(m) ? 'Keine Batterie eingebaut – kann nicht laden' : r.length ? 'Lädt die Batterie von ' + r.map(o => o.name).join(', ') : noCell.length ? noCell[0].name + ' hat keine Batterie – kann nicht laden' : 'Bereit – Baumroboter aufs Ladefeld fahren (lädt seine Batterie)'}</div>
      ${modsHtml(m)}${manualBox(m)}`;
  } else if (m.type === 'belt') {
    const n = tileItems(m.tx, m.ty).length;
    const st = m.nopower ? `Kein Strom im Netz – steht still (${powerHint(m)})` : m.jam ? 'Nächstes Band voll – staut sich' : n ? 'Befördert' : 'Leer – wartet auf Material';
    el.innerHTML = `${head}
      <div class="pp-status">${st} · ${n} / ${BELT_CAP}${beltNext(m) ? ' · weiter zu ' + beltNext(m).name : ''}</div>
      <div class="pp-status">Speichert keinen Strom: nimmt ⚡${BELT_USE} pro Sekunde direkt aus dem Netz (Batterie-Station oder Dieselmotor), solange es etwas befördert</div>
      <div class="mat-row"><span>Band</span>${itemSlots(m)}</div>
      ${m.broken ? repairButton(m) : ''}${modsHtml(m)}${manualBox(m)}`;
  } else {
    const running = armRunning(m);
    const status = m.type === 'drill' ? `${drillStatus(m)} · ${tileItems(m.tx, m.ty).length} / ${DRILL_CAP} Stück`
      : m.type === 'horn' ? `${armStatus(m)} · sendet ${sendRange(m)} Felder weit · ⚡${BLOCK_COST.horn} pro Signal`
      : m.type === 'meter' ? `${armStatus(m)} · Strom nur übers Kabel`
      : m.type === 'switch' ? `${armStatus(m)} · ${ctrlsOf(m).length} / ${SWITCH_CABLES} Steuerkabel`
      : m.type === 'saw' ? sawStatus(m)
      : m.type === 'robot' ? `${armStatus(m)} · trägt: ${m.held ? itemName(m.held) : 'nichts'}`
      : `${armStatus(m)} · hält: ${m.held ? itemName(m.held) : 'nichts'}`;
    const ant = m.type === 'horn', meter = m.type === 'meter', sw = m.type === 'switch', sig = !hasTrigger(m, 'start');
    const sh = (m.sigHeat || 0) / SIG_HEAT_MAX;
    el.innerHTML = `${head}${err}${energyBar(m)}
      ${sh > 0.05 ? `<div class="pp-bar heat ${sh > 0.7 ? 'hot' : ''}"><i style="width:100%;clip-path:inset(0 ${(100 - sh * 100).toFixed(1)}% 0 0)"></i><span>🌡 Temperatur vom Senden</span></div>` : ''}
      <div class="pp-status">${status}</div>
      ${modsHtml(m)}
      ${meter ? (network(m).size > 1 ? netSummary(m) : '<div class="pp-status">Nicht angeschlossen – vom Mast ein Kabel hierher ziehen</div>') : ''}
      ${sw ? switchListHtml(m) : ''}
      ${m.type === 'robot' || m.type === 'drill' ? workBar(m) : ''}
      ${m.type === 'saw' ? sawSlots(m) : ant || meter || sw ? '' : `<div class="mat-row"><span>${m.type === 'arm' ? 'Greifer' : m.type === 'robot' ? 'Ladung' : 'Ablage'}</span>${itemSlots(m)}</div>`}
      ${ant ? `<div class="sig-row"><button class="btn solid" data-a="blow" ${m.broken || !m.radio || avail(m) < BLOCK_COST.horn ? 'disabled' : ''}>📡 Signal senden <small>(⚡${BLOCK_COST.horn})</small></button>
        <select data-sig title="Welches Signal?">${allSignals().map(n => `<option value="${n}" ${n === (m.manualSig || 'A') ? 'selected' : ''}>${n}</option>`).join('')}</select>
        <button class="mini adv ${m.sigAdv ? 'on' : ''}" data-a="sigadv" title="Erweiterte Einstellungen">⚙</button></div>
        ${m.sigAdv ? `<div class="sig-adv"><span>Tonhöhe</span><select data-pitch>${PITCHES.map(p => `<option value="${p.f}" ${p.f === (m.manualPitch || 660) ? 'selected' : ''}>${p.k}</option>`).join('')}</select></div>` : ''}` : ''}
      ${m.type === 'saw' ? (m.broken ? repairButton(m) : '') + sawButton(m) : m.type === 'arm' || m.type === 'drill' || m.type === 'robot' ? (m.broken ? repairButton(m) : '') + controlHtml(m) : (meter || sw) && !m.broken ? '' : powerButton(m)}
      <div class="pp-auto"><span>Automatisierung</span><button class="pwr ${m.disabled ? '' : 'on'}" data-a="active" title="${m.disabled ? 'Aus – einschalten: Programme und Ereignisse starten wieder' : 'An – ausschalten: Programme und Ereignisse starten nicht (von Hand steuern geht weiter)'}"><i></i></button></div>
      <div class="pp-btns">
        ${progLocked(m) ? '<button class="btn" disabled title="Im Level gesperrt">🔒 Programm gesperrt</button>' : '<button class="btn solid" data-a="prog">✎ Programmieren</button>'}
        <button class="btn ${running ? 'stop' : 'primary'}" data-a="run" ${m.broken || (!running && sig) ? 'disabled' : ''}>${running ? '■ Stopp' : sig ? (hasTrigger(m, 'idle') ? '⏳ wartet' : meter ? '📊 wartet' : '📡 wartet') : `▶ Start <small>(⚡${START_COST})</small>`}</button>
      </div>`;
  }
  el.insertAdjacentHTML('beforeend', cableListHtml(m));
  morphChildren(real, el);
  real._sig = popupSig(m);
}
// angeschlossene Kabel einer Station – direkt hier löschbar
// (Mast: seine Stromkabel stehen schon oben; Schaltstation: ihre roten Kabel ebenso)
function cableListHtml(m) {
  const rows = [];
  if (m.type !== 'mast') for (const c of cablesOf(m)) { const o = otherEnd(c, m); if (o) rows.push(`<div class="cab-row"><span>🔌 ${o.name}</span><button class="mini x" data-a="uncable" data-id="${o.id}" title="Stromkabel entfernen">✕</button></div>`); }
  for (const c of ctrls) if (c.b === m.id) { const o = byId(c.a); if (o) rows.push(`<div class="cab-row"><span><i class="cab-red"></i>${o.name}</span><button class="mini x" data-a="unctrlin" data-id="${o.id}" title="Steuerkabel entfernen">✕</button></div>`); }
  return rows.length ? `<div class="cab-sec"><div class="cab-h">Kabel</div><div class="cab-list">${rows.join('')}</div></div>` : '';
}
const cableSig = m => cablesOf(m).map(c => c.a + '-' + c.b).join(',') + '/' + ctrls.filter(c => c.b === m.id || c.a === m.id).map(c => c.a + '-' + c.b).join(',');
// Popup nicht neu aufbauen, sondern nur geänderte Texte/Attribute übernehmen:
// so bleiben Scrollposition, Scrollbalken und gedrückte Knöpfe erhalten
function morphChildren(dst, src) {
  const a = [...dst.childNodes], b = [...src.childNodes];
  for (let i = 0; i < b.length; i++) {
    const o = a[i], n = b[i];
    if (!o) { dst.appendChild(n); continue; }
    if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) { dst.replaceChild(n, o); continue; }
    if (o.nodeType === 3 || o.nodeType === 8) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; continue; }
    for (const at of [...o.attributes]) if (!n.hasAttribute(at.name)) o.removeAttribute(at.name);
    for (const at of [...n.attributes]) if (o.getAttribute(at.name) !== at.value) o.setAttribute(at.name, at.value);
    morphChildren(o, n);
  }
  for (let i = a.length - 1; i >= b.length; i--) a[i].remove();
}
const ITEM_SVG = {
  stone: '<svg viewBox="-8 -9 16 12" width="26" height="20"><path d="M-5 0L-6-4-2-7 4-6 6-2 4 1Z" fill="#8e8b84"/><path d="M-4-4-1-6 3-5 1-3Z" fill="#b4b1aa"/></svg>',
  plank: '<svg viewBox="-11 -6 22 8" width="30" height="12"><rect x="-10" y="-4" width="20" height="4" rx="1" fill="#c9935a"/><rect x="-9" y="-4" width="18" height="1.3" fill="#e2b47c"/></svg>',
  log: '<svg viewBox="-11 -8 22 12" width="30" height="18"><rect x="-10" y="-6" width="18" height="8" rx="3" fill="#9a6438"/><rect x="-9" y="-5" width="15" height="1.6" rx=".8" fill="#b77a48"/><ellipse cx="8" cy="-2" rx="3" ry="4" fill="#e3c08a"/><ellipse cx="8" cy="-2" rx="1.4" ry="2" fill="none" stroke="#b98b55" stroke-width=".8"/></svg>',
};
const signSig = m => 'sign' + m.id + (signSealed(m) ? 's' : '') + (isLocked(m) ? 'l' : '');
function popupSig(m) { if (m.type === 'sign') return signSig(m);
  return popupSig1(m); }
function popupSig1(m) { return Math.round((m.sigHeat || 0) * 5) + '|' + (m.disabled ? 'D|' : '') + modSig(m) + '|' + eSig(m) + '|' + cableSig(m) + '|' + popupSig0(m); }
function popupSig0(m) {
  if (m.type === 'collector') return 'col' + m.got + '/' + colGoal(m);
  if (m.type === 'switch') return [m.ctrl, m.broken, m.repair, armStatus(m), hasTrigger(m, 'start'), ctrlsOf(m).map(c => { const t = byId(c.b); return t ? t.id + (isOff(t) ? '0' : '1') + (isRunningOn(t) ? 'r' : 's') + t.name : ''; }).join(',')].join('|');
  if (m.type === 'chest' || m.type === 'depot') return 'c' + tileItems(m.tx, m.ty).join(',');
  if (m.type === 'saw') return [m.broken, m.repair, sawStatus(m), tileItems(m.tx, m.ty).join(','), Math.round((m.prog || 0) * 20), armRunning(m), hasTrigger(m, 'start')].join('|');
  if (m.type === 'charge') return [chargeTargets(m).map(o => o.id).join(','), machines.some(o => o.type === 'robot' && onPad(m, o)), network(m).size > 1].join('|');
  if (m.type === 'belt') return ['b', tileItems(m.tx, m.ty).length, m.jam, m.nopower, !!beltNext(m)].join('|');
  if (m.type === 'mast' || m.type === 'gen' || m.type === 'bat' || m.type === 'diesel' || m.type === 'source') return powerSig(m);
  if (m.type === 'meter') return [m.broken, m.repair, armStatus(m), hasTrigger(m, 'start'), powerSig(m)].join('|');
  const base = [m.broken, m.repair];
  const ctl = [m.ctrl, armRunning(m), !!m.act];
  return (m.type === 'drill' ? base.concat(drillStatus(m), tileItems(m.tx, m.ty).length, Math.round((m.prog || 0) * 100), !!m.pending, ctl)
    : base.concat(armStatus(m), m.held, m.dir, m.closed, !!m.nopower,  machines.filter(o => o.type === 'depot').map(o => o.id + o.name).join(','), m.act && m.act.act === 'chop' ? Math.round(m.act.t / m.act.dur * 50) : -1, ctl)).join('|');
}
/* ---------- Materialien in Geräten: in den Papierkorb ziehen = zerstören */
// Felder mit den Materialien einer Maschine (Truhe/Bohrmaschine: auf ihrer Kachel, Greifarm: im Greifer)
const matIcon = it => modOf(it) ? `<span class="mat-mod">${MOD_ICON[modOf(it).k]}${modOf(it).k === 'cell' ? `<small>${modOf(it).e}</small>` : ''}</span>` : ITEM_SVG[it] || ITEM_SVG.stone;
function slotHtml(it, i) {
  return it ? `<div class="cslot full"><div class="mat" draggable="true" data-i="${i}" title="${itemName(it)} – in den Papierkorb ziehen">${matIcon(it)}</div><button class="mat-x" data-a="delmat" data-i="${i}" title="${itemName(it)} zerstören">✕</button></div>` : '<div class="cslot"></div>';
}
// Sägewerk: oben der Stamm, darunter die Bretter (Index = Platz in der Liste der Kachel)
function sawSlots(m) {
  const a = tileItems(m.tx, m.ty), idx = it => a.map((x, i) => x === it ? i : -1).filter(i => i >= 0);
  const logs = idx('log'), planks = idx('plank');
  let l = '', p = '';
  for (let i = 0; i < SAW_LOGS; i++) l += slotHtml(a[logs[i]], logs[i]);
  for (let i = 0; i < SAW_PLANKS; i++) p += slotHtml(a[planks[i]], planks[i]);
  return `<div class="mat-row"><span>Stamm</span>${l}</div><div class="mat-row saw-planks"><span>Bretter</span>${p}</div>`;
}
// Baumroboter: Fortschritt der Arbeit (Fällen) als Balken
function workBar(m) {
  if (m.dr) return `<div class="pp-bar work"><i style="width:${drillPct(m)}%"></i><span>⛏ Bohrer läuft … ${drillPct(m)} %${m.nopower ? ' · ⚡ wartet' : ''}</span></div>`;
  const a = m.act; if (!a || (a.act !== 'chop' && a.act !== 'drill')) return '';
  const f = clamp(a.t / a.dur, 0, 1), what = a.act === 'chop' ? '🪓 Fällt Baum' : '⛏ Bohrt';
  return `<div class="pp-bar work"><i style="width:${(f * 100).toFixed(1)}%"></i><span>${what} … ${Math.round(f * 100)} % · noch ${Math.ceil(a.dur - a.t)} s${m.nopower ? ' · ⚡ wartet' : ''}</span></div>`;
}
function sawProblem(m) {
  if (!countOf(m.tx, m.ty, 'log')) return 'Kein Baumstamm im Sägewerk';
  if (countOf(m.tx, m.ty, 'plank') + PLANKS_PER_LOG > SAW_PLANKS) return 'Kein Platz für die Bretter – erst herausnehmen';
  return null;
}
function sawStatus(m) {
  if (m.act && m.act.act === 'saw') return 'Sägt …';
  const s = armStatus(m);
  if (s !== 'Gestoppt') return s;
  return sawProblem(m) || 'Bereit zum Sägen';
}
// Sägen von Hand: ein Durchgang, braucht Strom wie der Block
const sawButton = m => {
  const busy = !!(m.act && m.act.act === 'saw');
  return `<button class="btn primary wind fill" data-a="dosaw" ${m.broken || armRunning(m) ? 'disabled' : ''} ${fillStyle(busy ? m.prog || 0 : 0)}>🪚 ${busy ? 'Sägt …' : 'Sägen'} <small>(⚡${BLOCK_COST.saw})</small></button>`;
};
function itemSlots(m) {
  const list = m.type === 'arm' || m.type === 'robot' ? [m.held] : tileItems(m.tx, m.ty);
  const cap = m.type === 'depot' ? DEPOT_CAP : m.type === 'chest' ? CHEST_CAP : m.type === 'drill' ? DRILL_CAP : m.type === 'belt' ? BELT_CAP : m.type === 'saw' ? SAW_CAP : 1;
  let h = '';
  for (let i = 0; i < cap; i++) {
    h += list[i] ? `<div class="cslot full"><div class="mat ${m.type === 'chest' ? 'give' : ''}" draggable="true" data-i="${i}" ${m.type === 'chest' ? 'data-a="give"' : ''} title="${itemName(list[i])} – ${m.type === 'chest' ? 'anklicken = Robo nimmt es · ' : ''}in den Papierkorb ziehen">${matIcon(list[i])}</div><button class="mat-x" data-a="delmat" data-i="${i}" title="${itemName(list[i])} zerstören">✕</button></div>`
      : '<div class="cslot"></div>';
  }
  return h;
}
let matDrag = null;   // { m, i } – gerade gezogenes Material
const pop = $('popup');
pop.addEventListener('dragstart', e => {
  const it = e.target.closest('.mat'); if (!it || !ui.popup) return;
  matDrag = { m: ui.popup, i: +it.dataset.i };
  e.dataTransfer.setData('text/plain', 'stone'); e.dataTransfer.effectAllowed = 'move';
  setTimeout(() => it.classList.add('dragging'));
});
pop.addEventListener('dragend', () => { matDrag = null; for (const t of pop.querySelectorAll('.trash.over')) t.classList.remove('over'); renderPopup(); });
pop.addEventListener('dragover', e => {
  const t = e.target.closest('[data-trash]');
  for (const x of pop.querySelectorAll('.trash.over')) if (x !== t) x.classList.remove('over');
  if (!matDrag || !t) return;
  e.preventDefault(); t.classList.add('over');
});
pop.addEventListener('drop', e => {
  const t = e.target.closest('[data-trash]');
  if (!matDrag || !t) return;
  e.preventDefault();
  destroyItem(matDrag.m, matDrag.i);
  matDrag = null;
});
// Kiste: angeklicktes Stück fliegt in Robos Hände
function giveToRobo(m, i) {
  const a = tileItems(m.tx, m.ty); if (!a[i]) return;
  if (player.carry || player.work) { toast('Robo hat die Hände nicht frei – erst ablegen (E)'); return; }
  const it = a.splice(i, 1)[0], mo = modOf(it);
  m.open = 0.9;
  player.carry = mo ? 'mod:' + mo.k : it; player.carryE = mo ? mo.e : 0; player.carryHide = true;
  const h = handPos();
  fx.push({ k: 'fly', it: player.carry, x0: m.tx * T + T / 2, y0: m.ty * T + 16, x1: h.x, y1: h.y, t: 0, d: 0.35, up: 26, take: true });
  closePopup();
}
function destroyItem(m, i) {
  let it;
  if (m.type === 'arm' || m.type === 'robot') { if (!m.held) return; it = m.held; m.held = null; m.closed = false; }
  else {
    const a = tileItems(m.tx, m.ty);
    if (!a[i]) return;
    it = a.splice(i, 1)[0];
    if (m.type === 'belt') { beltSync(m); }
    if (m.type === 'chest') m.open = 0.6;
  }
  puff(m.tx * T + T / 2, m.ty * T + 14, 6, 'rgba(150,146,138,0.85)');
  toast(itemName(it) + ' zerstört');
  renderPopup();
}
$('popup').addEventListener('change', e => {
  const p = e.target.closest('select[data-pitch]');
  if (p && ui.popup) { ui.popup.manualPitch = +p.value; hornSound(0, +p.value); return; }   // Probeton
  const s = e.target.closest('select[data-sig]'); if (!s || !ui.popup) return;
  ui.popup.manualSig = s.value;
});
// Tafel im Popup: Texte übernehmen, Format-Knöpfe
const signRun = (cmd, val = null) => { const ed = $('sgLong'); if (!ed) return; if (cmd === 'image') { rtPickImage(ed); return; } if (alignCmd(cmd)) { if (ui.popup && ui.popup.type === 'sign') ui.popup.align = alignCmd(cmd) === 'left' ? 'left' : undefined; rtAlignShow($('popup').querySelector('.rt-bar'), ed, alignCmd(cmd)); return; } ed.focus(); try { document.execCommand('styleWithCSS', false, false); document.execCommand(cmd, false, val); } catch (e) { /* alter Browser */ } if (ui.popup && ui.popup.type === 'sign') ui.popup.long = cleanRich(ed.innerHTML); };
pop.addEventListener('input', e => {
  const m = ui.popup; if (!m || m.type !== 'sign') return;
  if (isLocked(m) || signSealed(m)) return;
  if (e.target.id === 'sgShort') m.short = e.target.value.slice(0, 60);
  else if (e.target.id === 'sgLong') m.long = cleanRich(e.target.innerHTML);
  else if (e.target.dataset && e.target.dataset.c === 'foreColor') signRun('foreColor', e.target.value);
});
pop.addEventListener('change', e => { const t = e.target; if (t.tagName === 'SELECT' && t.dataset.c && t.closest('.rt-bar')) { if (t.value) signRun(t.dataset.c, t.value); t.value = ''; } });
pop.addEventListener('mousedown', e => { if (e.target.closest('.rt-bar button')) e.preventDefault(); });   // Auswahl im Text behalten
pop.addEventListener('click', e => { const b = e.target.closest('.rt-bar button[data-c]'); if (b) signRun(b.dataset.c); });
pop.addEventListener('keydown', e => { if (e.target.isContentEditable) e.stopPropagation(); });
$('popup').addEventListener('click', e => {
  const a = e.target.closest('[data-a]'); if (!a) return;
  const m = ui.popup; if (!m) return;
  if (a.dataset.a === 'close') closePopup();
  if (a.dataset.a === 'active') { toggleActive(m); return; }
  if (a.dataset.a === 'move') { startMove(m); return; }
  if (a.dataset.a === 'modin') { const k = a.dataset.k; if (carryMod() === k && !modProblem(m, k)) { if (k === 'cell') m.cell = clamp(+player.carryE || 0, 0, CELL_CAP); else m[k] = true; player.carry = null; toast(`${MOD_ICON[k]} ${MOD_NAMES[k]} in ${m.name} eingebaut`); modsChanged(m); } return; }
  if (a.dataset.a === 'del') { removeMachine(m); return; }
  if (a.dataset.a === 'modout') { removeMod(m, a.dataset.k); return; }
  if (a.dataset.a === 'ctrl-cable') { startCable(m, 'ctrl'); return; }
  if (a.dataset.a === 'swall') { manualSwitch(m, a.dataset.mode); return; }
  if (a.dataset.a === 'unctrl') { ctrls = ctrls.filter(c => !(c.a === m.id && c.b === +a.dataset.id)); renderPopup(); return; }
  if (a.dataset.a === 'delmat') { destroyItem(m, +a.dataset.i); return; }
  if (a.dataset.a === 'give') { giveToRobo(m, +a.dataset.i); return; }
  if (a.dataset.a === 'wind') windMachine(m);
  if (a.dataset.a === 'ctrl') { m.ctrl = !m.ctrl; renderPopup(); }
  if (a.dataset.a === 'mdrill') manualDrill(m);
  if (a.dataset.a === 'rpick') { startPick(m); return; }
  if (a.dataset.a === 'rdo') { manualRobot(m, a.dataset.op, a.dataset.g); renderPopup(); }
  if (a.dataset.a === 'dosaw') { if (!sawProblem(m) || armRunning(m)) manualRobot(m, 'saw'); else toast(sawProblem(m)); renderPopup(); }
  if (a.dataset.a === 'pdir' && m.type === 'arm' && !armRunning(m) && !m.act && !m.broken) { manualTurn(m, +a.dataset.d); renderPopup(); }
  if (a.dataset.a === 'pgrip' && m.type === 'arm' && !armRunning(m) && !m.act && !m.broken) { manualGrip(m); renderPopup(); }
  if (a.dataset.a === 'repair') repairMachine(m);
  if (a.dataset.a === 'prog') openProgram(m);
  if (a.dataset.a === 'cable') startCable(m);
  if (a.dataset.a === 'gen') genPress(m);
  if (a.dataset.a === 'diesel') dieselToggle(m);
  if (a.dataset.a === 'netlist') { m.netOpen = !m.netOpen; renderPopup(); }
  if (a.dataset.a === 'blow' && !(m.blow > 0)) manualSignal(m);
  if (a.dataset.a === 'sigadv') { m.sigAdv = !m.sigAdv; renderPopup(); }
  if (a.dataset.a === 'unctrlin') { ctrls = ctrls.filter(c => !(c.b === m.id && c.a === +a.dataset.id)); renderPopup(); return; }
  if (a.dataset.a === 'uncable') { const c = cableBetween(m, byId(+a.dataset.id)); if (c) removeCable(c); renderPopup(); }
  if (a.dataset.a === 'run') { if (armRunning(m)) stopProgram(m); else startProgram(m); renderPopup(); }
});
// Popup am Titel packen und verschieben
pop.addEventListener('pointerdown', e => {
  const h = e.target.closest('.pp-head');
  if (!h || e.button !== 0 || e.target.closest('button, input, select')) return;
  const r = pop.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
  pop.classList.add('dragging');
  const mv = ev => { ui.popupPos = { x: ev.clientX - ox, y: ev.clientY - oy }; positionPopup(); };
  const up = () => { pop.classList.remove('dragging'); removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up);
  e.preventDefault();
});
pop.addEventListener('dblclick', e => { if (e.target.closest('.pp-head') && !e.target.closest('button')) { ui.popupPos = null; positionPopup(); } });   // Doppelklick: zurück ans Objekt
// Editor-Fenster eines Objekts: neben dem Objekt (mind. 1,5 Kacheln Abstand), nicht unter dem Editor
function positionEdObj() {
  const el = $('lvlObj'); if (!el || el.classList.contains('hidden')) return;
  const m = ui.edit && ui.edSel != null && byId(ui.edSel);
  if (!m) { el.classList.add('hidden'); return; }
  const ed = $('lvlEd'), lim = ed && !ed.classList.contains('hidden') ? ed.getBoundingClientRect().left - 10 : W - 10;
  const GAP = T * 1.5, mp = mpx(m), w = el.offsetWidth, hh = el.offsetHeight;
  const r = worldToScreen(mp.x + T + GAP, mp.y - 4), lx = worldToScreen(mp.x - GAP, 0).x - w;
  let x = r.x;
  if (x + w > lim) x = lx >= 10 ? lx : clamp(x, 10, lim - w);
  el.style.left = x + 'px';
  el.style.top = clamp(r.y, 10, Math.max(10, H - hh - 10)) + 'px';
}
function positionPopup() {
  const m = ui.popup, el = $('popup');
  if (!m) return;
  if (!alive(m)) { closePopup(); return; }
  const now = performance.now();   // Änderungen höchstens 10× pro Sekunde prüfen (popupSig kann ganze Netze durchsuchen)
  if (!matDrag && now - (el._chk || 0) > 100) { el._chk = now; if (el._sig !== popupSig(m)) renderPopup(); }
  el.classList.toggle('free', !!ui.popupPos);
  if (ui.popupPos) {   // am Titel verschoben: bleibt dort stehen (im Fenster gehalten)
    el.style.left = clamp(ui.popupPos.x, 6, W - el.offsetWidth - 6) + 'px';
    el.style.top = clamp(ui.popupPos.y, 6, H - 40) + 'px';
    return;
  }
  // mindestens 1,5 Kacheln Abstand zur Maschine, damit nichts Wichtiges daneben verdeckt wird
  const GAP = T * 1.5, mp = mpx(m), r = worldToScreen(mp.x + T + GAP, mp.y - 4);
  const w = el.offsetWidth, lx = worldToScreen(mp.x - GAP, 0).x - w;
  let x = r.x, left = false;
  if (x + w > W - 10) {
    if (lx >= 10) { x = lx; left = true; }
    else x = clamp(x, 10, W - w - 10);   // Fenster zu schmal: so weit wie möglich weg
  }
  el.classList.toggle('left', left);
  el.style.left = x + 'px';
  el.style.top = clamp(r.y, 10, H - el.offsetHeight - 10) + 'px';
}
function windMachine(m) {
  if (m.broken) { toast('Erst reparieren!'); return; }
  if (!CRANK.has(m.type) || (m.mech || 0) >= 100) return;
  m.mech = Math.min(100, (m.mech || 0) + WIND_STEP);
  m.crankTo += Math.PI;
  renderPopup();
}
function repairMachine(m) {
  if (!m.broken) return;
  m.repair++;
  m.crankTo += Math.PI / 2;
  puff(m.tx * T + T / 2 + (Math.random() - 0.5) * 20, m.ty * T + 10, 2, 'rgba(255,214,120,0.9)');
  if (m.repair >= REPAIR_PRESSES) {
    m.broken = false; m.repair = 0; m.error = null; m.sigHeat = 0;
    toast(m.name + (m.type === 'diesel' ? ' ist repariert – wieder einschalten' : m.type === 'arm' || m.type === 'drill' || m.type === 'meter' || m.type === 'robot' ? ' ist repariert' : ' ist repariert – jetzt aufziehen'));
  }
  renderPopup();
  progChanged();
}
// Fehler: alle Energie weg, Maschine kaputt
function breakMachine(m, why) {
  m.broken = true; m.repair = 0; m.error = why;
  if (m.mech) m.mech = 0;
  if (hasCell(m)) m.cell = 0;
  m.base = 0;
  if (m.type === 'diesel') { m.on = false; m.busy = false; }
  if (m.type === 'drill') { m.prog = 0; m.pending = false; m.act = null; m.dr = null; }
  if (m.type === 'arm' || m.type === 'robot') { m.errUid = m.cur; stopProgram(m); }
  setActive(m, false);   // kaputt → automatisch AUS (nach dem Reparieren bleibt es aus, wird aber weiter geladen)
  toast(`⚠ ${m.name}: ${why}`);
  puff(m.tx * T + T / 2, m.ty * T + 4, 10, 'rgba(70,70,75,0.8)');
  if (ui.popup === m) renderPopup();
}

/* ------------------------------------------------------------ Update */
let time = 0;
const fx = [];   // Staub, fliegende Steinstücke

function puff(x, y, n, col = 'rgba(200,190,170,0.8)') {
  for (let i = 0; i < n; i++) fx.push({ k: 'dust', x, y, vx: (Math.random() - 0.5) * 50, vy: -Math.random() * 30 - 5, t: 0, d: 0.5 + Math.random() * 0.4, r: 3 + Math.random() * 3, col });
}

function updatePlayer(dt) {
  updateWork(dt);
  checkSign();
  let mx = 0, my = 0;
  if (keys.has('a') || keys.has('arrowleft')) mx -= 1;
  if (keys.has('d') || keys.has('arrowright')) mx += 1;
  if (keys.has('w') || keys.has('arrowup')) my -= 1;
  if (keys.has('s') || keys.has('arrowdown')) my += 1;
  player.moving = !!(mx || my);
  if (!player.moving) return;
  const l = Math.hypot(mx, my); mx /= l; my /= l;
  player.dir = { x: mx, y: my };
  player.phase += dt * 10;
  const sp = 190 * dt * rotSlow(Math.floor(player.x / T), Math.floor((player.y - 5) / T));   // verdorbene Erde bremst
  movePlayer(mx * sp, my * sp);
}
// schmale Objekte: nur ihr Fuss ist fest – [halbe Breite, oben, unten] in Pixeln der Kachel
const SOLID = { mast: [9, 32, 42] };
function playerHit(x, y) {
  const tx0 = Math.floor((x - PR) / T), tx1 = Math.floor((x + PR) / T);
  const ty0 = Math.floor((y - PR) / T), ty1 = Math.floor((y + PR) / T);
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    if (!blocked(tx, ty)) continue;
    // 3/4-Ansicht: nur der vordere Teil der Kachel ist fest – von oben kommt man nah heran
    const m = machineAt(tx, ty), r = m && SOLID[m.type];
    const cx = r ? clamp(x, tx * T + T / 2 - r[0], tx * T + T / 2 + r[0]) : clamp(x, tx * T, tx * T + T);
    const cy = r ? clamp(y, ty * T + r[1], ty * T + r[2]) : clamp(y, ty * T + (inMap(tx, ty) ? SOLID_TOP : 0), ty * T + T);   // Loch / Rand: ganz fest
    if ((x - cx) ** 2 + (y - cy) ** 2 < PR * PR) return true;
  }
  return false;
}
function movePlayer(dx, dy) {
  if (dx && !playerHit(player.x + dx, player.y)) player.x += dx;
  if (dy && !playerHit(player.x, player.y + dy)) player.y += dy;
}

const PROGRAMMABLE = new Set(['arm', 'drill', 'horn', 'meter', 'switch', 'robot', 'saw']);
// Horn: hupt per Klick oder per Programm (Block „hupen“)
function updateHorn(m, dt) {
  m.crank += (m.crankTo - m.crank) * Math.min(1, dt * 12);
  m.blow = Math.max(0, (m.blow || 0) - dt);
  stepProgram(m);
  const a = m.act;
  if (!a) return;
  a.t += dt;
  if (a.t >= a.dur) m.act = null;
}
function updateDrill(m, dt) {
  m.crank += (m.crankTo - m.crank) * Math.min(1, dt * 12);
  stepProgram(m);
  m.nopower = false;
  drillMotor(m, dt);
  const a = m.act;
  m.busy = !!(a && a.act === 'drill') || !!(m.dr && m.dr.go);
  if (!a) return;
  if (a.act === 'drill') {   // Bohren braucht laufend Strom – ohne steht der Bohrer still
    // erst ab DRILL_MIN Strom (wieder) anfangen – sonst flackert er bei jedem bisschen Strom an und aus
    if (!a.go && avail(m) >= DRILL_MIN) a.go = true;
    if (a.go && avail(m) < DRILL_RATE * dt) a.go = false;
    if (!a.go) { m.nopower = true; m.busy = false; return; }
    useEnergy(m, DRILL_RATE * dt);
  }
  a.t += dt;
  if (a.act === 'drill') {
    m.prog = Math.min(1, a.t / a.dur);
    const rx = (m.tx + DX[m.dir]) * T + T / 2, ry = (m.ty + DY[m.dir]) * T + T * 0.62;
    m.dust = (m.dust || 0) - dt;
    if (m.dust <= 0) { m.dust = 0.18; puff(rx - DX[m.dir] * 20, ry - DY[m.dir] * 14 - 8, 1, 'rgba(180,176,166,0.85)'); }
  }
  if (a.t < a.dur) return;
  m.act = null;
  if (a.act === 'drill') {
    m.prog = 0; m.busy = false;
    // liegt schon ein Stück obenauf (oder fliegt gerade hin), hat das neue keinen Platz → Fehler
    if (m.pending || !hasRoom(m.tx, m.ty)) { breakMachine(m, 'Kein Platz für das zweite Steinstück'); return; }
    drillChunk(m);
  }
}

// Bohrer läuft (Block „Bohrer starten“): bohrt laufend Steinstück um Steinstück, bis „Bohrer stoppen“.
// Das Programm läuft daneben weiter. Braucht laufend Strom wie beim Bohren; ohne Strom steht er still.
function drillStart(m) {
  if (!isRock(m.tx + DX[m.dir], m.ty + DY[m.dir])) { breakMachine(m, 'Kein Fels vor dem Bohrer'); return false; }
  if (!m.dr) { m.dr = { t: 0, go: false }; m.crankTo += Math.PI / 2; }
  return true;
}
function drillStop(m) { m.dr = null; m.prog = 0; m.busy = false; }
function drillMotor(m, dt) {
  const d = m.dr;
  if (!d || m.broken || m.disabled) return;
  if (!d.go && avail(m) >= DRILL_MIN) d.go = true;
  if (d.go && avail(m) < DRILL_RATE * dt) d.go = false;
  if (!d.go) { m.nopower = true; return; }
  useEnergy(m, DRILL_RATE * dt);
  d.t += dt;
  m.prog = Math.min(1, d.t / DRILL_TIME);
  const rx = (m.tx + DX[m.dir]) * T + T / 2, ry = (m.ty + DY[m.dir]) * T + T * 0.62;
  m.dust = (m.dust || 0) - dt;
  if (m.dust <= 0) { m.dust = 0.18; puff(rx - DX[m.dir] * 20, ry - DY[m.dir] * 14 - 8, 1, 'rgba(180,176,166,0.85)'); }
  if (d.t < DRILL_TIME) return;
  d.t = 0; m.prog = 0;
  if (m.pending || !hasRoom(m.tx, m.ty)) { breakMachine(m, 'Kein Platz für das zweite Steinstück'); return; }
  drillChunk(m);
}
const drillPct = m => Math.round((m.prog || 0) * 100);                       // Messwert „gebohrt %“

/* Greifarm: Programm läuft als Generator, jeder Schritt liefert eine Aktion mit Dauer und Energiekosten */
const TURN_TIME = 1.75;  // Sekunden pro Vierteldrehung des Greifarms
const ACT_DUR = { saw: SAW_TIME, goto: 1, chop: CHOP_TIME, drop: 0.8, charge: 1, swset: 0.4, grip: 1.0, release: 0.7, ccw: TURN_TIME, cw: TURN_TIME, horn: 0.7, drill: DRILL_TIME, drillon: 0.3, drilloff: 0.3 };
// Zahl aus einem Feld: fester Wert oder Variable
function evalNum(v, m) {
  if (v && typeof v === 'object') {
    if (v.op === 'var') return +((m.vals || {})[v.vid] || 0);
    if (v.op === 'myenergy') return Math.floor(avail(m));
    if (v.op === 'dprog') return m.type === 'drill' ? drillPct(m) : 0;
    if (v.op === 'dstone') return m.type === 'drill' ? tileItems(m.tx, m.ty).length : 0;
    if (v.op === 'mcons' || v.op === 'mbat') { const p = meterPct(m, v.op === 'mcons' ? 'c' : 'b'); return p == null ? 0 : Math.round(p); }
    if (v.op === 'energyof') { const o = v.mid != null && byId(v.mid); return o ? Math.floor(CELL_SLOT.has(o.type) ? avail(o) : o.energy || 0) : 0; }
    return 0;
  }
  const str = String(v ?? '').trim().toLowerCase();
  if (str === 'true' || str === 'wahr') return 1;     // true / false gehen auch (= 1 / 0)
  if (str === 'false' || str === 'falsch') return 0;
  const n = parseFloat(str.replace(',', '.'));
  return isFinite(n) ? n : 0;
}
// Bedingung: grösser / kleiner / gleich (leer = falsch)
function evalBool(c, m) {
  if (!c) return false;
  if (c.op === 'stoneunder') return canAdv(m) && stoneUnder(m);
  if (c.op === 'ison') { const t = c.mid != null && byId(c.mid); return !!t && !isOff(t); }
  const a = evalNum(c.a, m), b = evalNum(c.b, m);
  if (c.op === 'gt') return a > b;
  if (c.op === 'lt') return a < b;
  if (c.op === 'eq') return Math.abs(a - b) < 1e-9;
  return false;
}
function* exec(list, m, depth = 0) {
  for (const b of list) {
    if (b.op === 'repeat') {
      yield { uid: b.uid, act: 'wait', dur: 0, cost: BLOCK_COST.repeat };
      if (b.mode === 'forever') for (;;) { yield* exec(b.body, m, depth); yield { uid: b.uid, act: 'wait', dur: 0, cost: 0 }; }
      else if (b.mode === 'until') {   // vor jeder Runde prüfen: erfüllt → fertig (leere Bedingung = nie erfüllt)
        while (!evalBool(b.cond, m)) { yield* exec(b.body, m, depth); yield { uid: b.uid, act: 'wait', dur: 0, cost: 0 }; }
      } else {
        const n = clamp(Math.floor(evalNum(b.n, m)), 0, 9999);
        for (let i = 0; i < n; i++) { yield* exec(b.body, m, depth); yield { uid: b.uid, act: 'wait', dur: 0, cost: 0 }; }
      }
    } else if (b.op === 'forever') {   // alter Block (heute: wiederhole ▾ fortlaufend)
      yield { uid: b.uid, act: 'wait', dur: 0, cost: BLOCK_COST.forever };
      for (;;) { yield* exec(b.body, m, depth); yield { uid: b.uid, act: 'wait', dur: 0, cost: 0 }; }
    } else if (b.op === 'wait') {
      const dur = clamp(evalNum(b.s, m), 0, 600);
      yield { uid: b.uid, act: 'wait', dur, cost: Math.round(dur * BLOCK_COST.wait * 10) / 10 };
    } else if (b.op === 'if' || b.op === 'ifelse') {
      yield { uid: b.uid, act: 'wait', dur: 0, cost: BLOCK_COST[b.op] };
      // Bedingung erst prüfen, wenn der Block dran ist; dann der Reihe nach „sonst falls“, zuletzt „sonst“
      if (evalBool(b.cond, m)) yield* exec(b.body, m, depth);
      else {
        let done = false;
        for (const e of b.elifs || []) {
          yield { uid: b.uid, act: 'wait', dur: 0, cost: BLOCK_COST.if };
          if (evalBool(e.cond, m)) { yield* exec(e.body || [], m, depth); done = true; break; }
        }
        if (!done && (b.op === 'ifelse' || Array.isArray(b.body2))) yield* exec(b.body2 || [], m, depth);
      }
    } else if (b.op === 'setvar' || b.op === 'changevar') {
      yield { uid: b.uid, act: 'wait', dur: 0, cost: BLOCK_COST[b.op] };
      if (!(m.vars || []).some(v => v.id === b.vid)) { yield { uid: b.uid, act: 'fail', msg: 'Diese Variable gibt es nicht' }; return; }
      const vals = m.vals || (m.vals = {}), x = evalNum(b.n, m);
      vals[b.vid] = b.op === 'setvar' ? x : (vals[b.vid] || 0) + x;
      if (typeof progVarsChanged === 'function') progVarsChanged(m);
    } else if (b.op === 'gopt') {   // Baumroboter: zu einem festen Feld fahren
      yield { uid: b.uid, act: 'goto', dur: 1, cost: BLOCK_COST.goto, mode: 'pt', pt: b.px != null ? { x: b.px, y: b.py, d: b.pd } : null };
    } else if (b.op === 'call') {
      // Funktion aufrufen: ihre Blöcke laufen hier, danach geht es weiter
      const f = (m.funcs || []).find(f => f.id === b.fid);
      if (!f) { yield { uid: b.uid, act: 'fail', msg: 'Diese Funktion gibt es nicht mehr' }; return; }
      if (depth >= 25) { yield { uid: b.uid, act: 'fail', msg: `Funktion „${f.name}“ ruft sich zu oft selbst auf` }; return; }
      yield { uid: b.uid, act: 'wait', dur: 0, cost: BLOCK_COST.call };
      yield* exec(f.body, m, depth + 1);
    } else {
      yield { uid: b.uid, act: b.op, dur: ACT_DUR[b.op], cost: BLOCK_COST[b.op], sig: b.op === 'horn' ? sigOf(b) : undefined, pitch: b.op === 'horn' ? (+b.pitch || 660) : undefined, mid: b.mid, mode: b.mode };
    }
  }
}
/* Antenne („Horn“): Startsignal an alle programmierbaren Maschinen in Reichweite mit Startereignis „Horn gehört“ starten */
// Signal von Hand: kostet wie der Block Strom
// Tonhöhen für Signale (einstellbar unter „Erweitert“)
const PITCHES = [{ k: 'sehr tief', f: 330 }, { k: 'tief', f: 440 }, { k: 'mittel', f: 660 }, { k: 'hoch', f: 880 }, { k: 'sehr hoch', f: 1100 }];
function manualSignal(m) {
  if (m.broken) { toast('Erst reparieren!'); return; }
  if (!canRadio(m)) { toast('Kein Funkmodul eingebaut'); return; }
  if (avail(m) < BLOCK_COST.horn) { toast(`Zu wenig Energie – ${powerHint(m)}`); return; }
  useEnergy(m, BLOCK_COST.horn);
  hornFrom(m, m.manualSig || 'A', m.manualPitch || 660);
  renderPopup();
}
// sendet das Signal „sig“: Maschinen in Reichweite, die genau auf dieses Signal hören, starten
function hornFrom(src, sig = 'A', pitch = 660) {
  const x = src.tx * T + T / 2, y = src.ty * T + T / 2;
  const R = sendRange(src);
  fx.push({ k: 'horn', x, y, t: 0, d: R > 10 ? 1.8 : 1.1, sig, r: R });
  src.blow = 0.7; src.lastSig = sig;
  src.sigHeat = (src.sigHeat || 0) + 1;
  if (src.sigHeat >= SIG_HEAT_MAX) { breakMachine(src, 'Überhitzt – zu viele Signale hintereinander'); if (armRunning(src)) stopProgram(src); }
  hornSound(Math.hypot(player.x - x, player.y - y) / T, pitch);
  for (const m of machines) {
    if (m === src || !PROGRAMMABLE.has(m.type) || m.disabled || !canRadio(m) || !hasTrigger(m, 'horn', sig)) continue;
    if (Math.hypot(m.tx - src.tx, m.ty - src.ty) > R + 0.01) continue;
    m.heard = 1.2;
    if (!m.broken && !armRunning(m) && hasBlocks(m, 'horn', sig)) startProgram(m, 'horn', sig);
  }
}
// alle Signalnamen, die irgendwo vorkommen (für die Auswahllisten)
function allSignals() {
  const set = new Set(['A']);
  const walk = list => { for (const b of list) { if (b.op === 'horn') set.add(sigOf(b)); kidsOf(b).forEach(walk); } };
  for (const m of machines) {
    for (const sc of m.scripts || []) { if (sc.trigger === 'horn') set.add(sigOf(sc)); walk(sc.body); }
    for (const f of m.funcs || []) walk(f.body);
    if (m.manualSig) set.add(m.manualSig);
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'de'));
}
// Einstellungen (Pausenmenü): Ton an/aus, Level-Editor freigeschaltet (Standard: aus)
const SET_KEY = 'gameAutomation-settings';
const settings = (() => { try { return { sound: true, editor: false, ...JSON.parse(localStorage.getItem(SET_KEY) || '{}') }; } catch (e) { return { sound: true, editor: false }; } })();
function setSetting(k, v) {
  settings[k] = v;
  try { localStorage.setItem(SET_KEY, JSON.stringify(settings)); } catch (e) { /* egal */ }
  if (k === 'sound' && actx) { if (v) actx.resume(); else actx.suspend(); }
  if (k === 'editor' && !v && ui.edit) toggleEditor(false);
}
let actx = null;
addEventListener('pointerdown', () => { if (!actx) { try { actx = new AudioContext(); if (!settings.sound) actx.suspend(); } catch (e) { /* kein Ton */ } } }, { once: true });
function hornSound(distTiles, freq = 660) {
  if (!actx) return;
  const vol = clamp(1 - distTiles / 14, 0, 1) * 0.08;
  if (vol <= 0) return;
  const t0 = actx.currentTime, out = actx.createGain();
  out.gain.value = vol; out.connect(actx.destination);
  // digitales Startsignal: ein kurzer, mittelhoher Pieps
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = 'triangle'; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(1.6, t0 + 0.01);
  g.gain.setValueAtTime(1.6, t0 + 0.11); g.gain.linearRampToValueAtTime(0, t0 + 0.14);
  o.connect(g); g.connect(out); o.start(t0); o.stop(t0 + 0.16);
}
// kind: 'start' (Start-Knopf) oder 'horn' (Signal empfangen) – alle passenden Skripte laufen nacheinander
// kind 'meas' (Messwert erreicht): sig = Id des Skripts
// kind 'stone' (Advanced-Modul): Stein unter dem Greifarm
function* execScripts(m, kind, sig) { for (const sc of scriptsOf(m)) if (sc.trigger === kind && (kind === 'start' || kind === 'stone' || kind === 'idle' || trigKey(sc) === sig)) yield* exec(sc.body, m); }
const START_COST = 5;   // „Wenn ▶ Start geklickt“: jeder Start kostet so viel Strom
const IDLE_USE = 1;     // „Wenn im Leerlauf“ überwachen kostet Strom pro Sekunde
function startProgram(m, kind = 'start', sig = 'A', resume = false) {
  if (m.broken) { toast('Erst reparieren!'); return; }
  if (m.disabled) { if (kind === 'start') offMsg(m); return; }
  if (kind === 'start' && !hasTrigger(m, 'start')) { toast(m.name + (hasTrigger(m, 'meas') ? ' startet nur, wenn ein Messwert erreicht wird' : hasTrigger(m, 'idle') ? ' startet von selbst, sobald nichts mehr läuft' : hasTrigger(m, 'stone') && !hasTrigger(m, 'horn') ? ' startet nur, wenn ein Stein unter dem Greifer liegt' : ' startet nur, wenn es ein Signal empfängt')); return; }
  if (!hasBlocks(m, kind, kind === 'start' || kind === 'stone' || kind === 'idle' ? null : sig)) { if (kind === 'start') toast('Das Programm ist leer – mit E bearbeiten'); return; }
  if (kind === 'start' && !resume) {
    if (avail(m) < START_COST) { toast(`Zu wenig Energie zum Starten (⚡${START_COST}) – ${powerHint(m)}`); return; }
    useEnergy(m, START_COST);
  }
  m.runKind = kind; m.runSig = sig;
  m.run = execScripts(m, kind, sig); m.act = null; m.cur = null; m.pend = null; m.errUid = null;
  m.sigCheck = kind === 'horn' || kind === 'meas';   // beim Signal / Messwert muss sofort genug Strom da sein
  progChanged();
}
function stopProgram(m) {
  if (m.act && (m.act.act === 'ccw' || m.act.act === 'cw')) finishAct(m);
  m.run = null; m.act = null; m.cur = null; m.pend = null; m.drop = 0;
  if (m.type === 'robot') { m.walk = null; m.goalKey = null; m.nopower = false; }
  if (m.type === 'drill') { m.prog = 0; m.busy = false; m.dr = null; }
  progChanged();
}
const armTarget = m => ({ x: m.tx + DX[m.dir], y: m.ty + DY[m.dir] });
// Von Hand steuern kostet dieselbe Energie wie der Block im Programm (zuerst Batterie, dann Federwerk)
// Alles lässt sich auch ausgeschaltet von Hand steuern (aus = Programm und Ereignisse laufen nicht, vom Netz getrennt)
function payManual(m, cost) {
  if (avail(m) < cost) { toast(`Zu wenig Energie (⚡${Math.round(cost * 10) / 10}) – ${powerHint(m)}`); return false; }
  useEnergy(m, cost);
  return true;
}
// Greifarm von Hand drehen: kostet pro Vierteldrehung wie der Block „drehen“ und dauert genauso lange –
// solange er sich dreht, nimmt er keine neuen Befehle an
function manualTurn(m, d) {
  if (m.broken) { toast('Erst reparieren!'); return; }
  if (m.act) { toast('Der Greifarm bewegt sich noch'); return; }
  const steps = (d - m.dir + 4) % 4, turns = Math.min(steps, 4 - steps);
  if (!turns || !payManual(m, turns * BLOCK_COST.cw)) return;
  const sign = steps === 3 ? -1 : 1;   // kürzester Weg (halbe Drehung: gegen den Uhrzeigersinn)
  m.act = { act: sign > 0 ? 'ccw' : 'cw', t: 0, dur: turns * TURN_TIME, done: false, a0: m.ang, a1: m.ang + sign * turns * Math.PI / 2, dir1: d };
}
// Greifer von Hand schliessen/öffnen (solange kein Programm läuft) – kostet wie die Blöcke „greifen“ / „loslassen“
function manualGrip(m) {
  if (m.broken) { toast('Erst reparieren!'); return; }
  if (m.act) { toast('Der Greifarm bewegt sich noch'); return; }
  const rel = m.closed, t = armTarget(m);
  if (rel && m.held && !hasRoom(t.x, t.y)) { toast('Hier ist kein Platz zum Ablegen'); return; }
  if (!payManual(m, BLOCK_COST[rel ? 'release' : 'grip'])) return;
  m.act = { act: rel ? 'release' : 'grip', t: 0, dur: ACT_DUR[rel ? 'release' : 'grip'], done: false };
}
function finishAct(m) {
  const a = m.act;
  if (a.act === 'ccw' || a.act === 'cw') { m.ang = a.a1; m.dir = a.dir1 != null ? a.dir1 : (m.dir + (a.act === 'ccw' ? 1 : 3)) % 4; }
  m.drop = 0;
  m.act = null;
}
// nächsten Block holen (Energie prüfen, Aktion starten)
const IDLE_WAIT = 0.5;   // so lange muss eine Station frei sein, bis „Wenn im Leerlauf“ startet
function stepProgram(m) {
  if (m.disabled && m.runKind !== 'manual') { m.idleSince = null; return; }   // von Hand geht auch ausgeschaltet
  // Ereignis „Wenn im Leerlauf“: nichts läuft (kein Programm, keine Bewegung) → Skript starten
  // Überwachen kostet laufend Strom (solange es ein solches Skript gibt); ohne Strom startet es nicht
  const idt = time - (m.idleLast ?? time); m.idleLast = time;
  m.idleNoPow = false;
  if (!m.disabled && !m.broken && hasBlocks(m, 'idle') && idt > 0 && idt < 0.5) {
    if (avail(m) < IDLE_USE * idt) { m.idleNoPow = true; m.idleSince = null; }
    else useEnergy(m, IDLE_USE * idt);
  }
  if (armRunning(m) || m.broken || m.idleNoPow) m.idleSince = null;
  else if (m.idleSince == null || m.idleSince > time) m.idleSince = time;
  else if (time - m.idleSince >= IDLE_WAIT && hasBlocks(m, 'idle')) { m.idleSince = null; startProgram(m, 'idle'); }
  if (!m.act && m.run) {
    for (let i = 0; i < 40; i++) {
      let v = m.pend;
      if (!v) {
        const r = m.run.next();
        if (r.done) { m.run = null; m.cur = null; progChanged(); break; }
        v = r.value;
      }
      m.cur = v.uid;
      if (v.act === 'fail') { breakMachine(m, v.msg); return; }
      if (v.act === 'horn' && !canRadio(m)) { breakMachine(m, 'Kein Funkmodul eingebaut – kann kein Signal senden'); if (m.type !== 'arm') stopProgram(m); return; }
      // Signal erhalten, aber in diesem Moment zu wenig Strom für den ersten Block → Fehler
      m.sigCheck = false;   // zu wenig Energie: nicht mehr kaputt, sondern warten (Warnung „Keine Energie“)
      // zu wenig Energie: warten, bis aufgezogen wird
      if (avail(m) < v.cost) { if (!m.pend) { m.pend = v; progChanged(); } break; }
      if (m.pend) { m.pend = null; progChanged(); }
      useEnergy(m, v.cost);
      if (v.dur > 0) {
        m.act = { act: v.act, t: 0, dur: v.dur, done: false };
        if (v.act === 'horn') hornFrom(m, v.sig, v.pitch);
        if (v.act === 'swset' && !switchAll(m, v.mode)) return;
        if (m.type === 'robot' && !robotBegin(m, v)) return;
        if (v.act === 'saw') { const why = sawProblem(m); if (why) { breakMachine(m, why); stopProgram(m); return; } }
        if (v.act === 'ccw' || v.act === 'cw') { m.act.a0 = m.ang; m.act.a1 = m.ang + (v.act === 'ccw' ? 1 : -1) * Math.PI / 2; }
        if (v.act === 'drill' && !isRock(m.tx + DX[m.dir], m.ty + DY[m.dir])) breakMachine(m, 'Kein Fels vor dem Bohrer');
        if (v.act === 'drillon' && !drillStart(m)) return;
        if (v.act === 'drilloff') drillStop(m);
        break;
      }
    }
  }
}
function updateArm(m, dt) {
  m.crank += (m.crankTo - m.crank) * Math.min(1, dt * 12);
  stepProgram(m);
  // Advanced-Modul: liegt ein Stein unter dem Greifer und ist der Arm frei → Skript „Wenn Stein unter dem Greifarm“
  // (solange einer daliegt, läuft es immer wieder, sobald der Arm fertig ist). Überwachen kostet laufend Strom.
  m.nopower = false;
  if (canAdv(m) && !m.disabled && !m.broken && hasBlocks(m, 'stone')) {
    if (avail(m) < ADV_USE * dt) m.nopower = true;
    else {
      useEnergy(m, ADV_USE * dt);
      if ((m.advT = (m.advT || 0) - dt) <= 0) { m.advT = 0.1; if (!armRunning(m) && stoneUnder(m)) startProgram(m, 'stone'); }
    }
  }
  const a = m.act;
  if (!a) {
    const d = ((m.dir * Math.PI / 2 - m.ang + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    m.ang += d * Math.min(1, dt * 10);
    return;
  }
  a.t += dt;
  const f = Math.min(1, a.t / a.dur);
  if (a.act === 'ccw' || a.act === 'cw') m.ang = a.a0 + (a.a1 - a.a0) * ease(f);
  if (a.act === 'grip' || a.act === 'release') {
    m.drop = Math.sin(Math.PI * f) * (a.depth ??= gripDepth(m, a.act === 'release'));
    if (f >= 0.5 && !a.done) {
      a.done = true;
      const t = armTarget(m);
      if (a.act === 'grip') {
        if (m.held) { breakMachine(m, 'Der Greifer hält schon ' + (m.held === 'log' ? 'einen Baumstamm' : 'ein Steinstück')); return; }
        m.closed = true;
        m.held = takeItem(t.x, t.y);
      } else {
        m.closed = false;
        if (m.held && groundFull(t.x, t.y)) {   // freie Kachel mit schon 3 Stücken: das nächste geht kaputt
          const p = pileSpot(t.x, t.y, AUTO_CAP);
          fx.push({ k: 'fall', x: p.x, y: p.y, dx: 0, dy: 0, t: 0, d: 0.25, it: m.held }); puff(p.x, p.y, 4, 'rgba(180,176,166,0.85)');
          m.held = null;
        }
        if (m.held) {
          const why = putProblem(t.x, t.y, m.held);
          if (!why) { putItem(t.x, t.y, m.held); m.held = null; }
          else { m.closed = true; breakMachine(m, why); return; }
        }
      }
    }
  }
  if (a.t >= a.dur) finishAct(m);
}

// Wie tief der Greifer am Ziel hinunterfährt (Gefäss/Truhe: nur bis zur Öffnung)
function gripDepth(m, rel) {
  const t = armTarget(m), g = armGeo(m), tm = machineAt(t.x, t.y);
  const y = tm && tm.type === 'collector' ? t.y * T + 12 : tm && tm.type === 'depot' ? t.y * T + 20 : tm && tm.type === 'drill' ? t.y * T + 15 : tm && tm.type === 'chest' ? t.y * T + 14 : tm && tm.type === 'saw' ? t.y * T + 12
    : pileSpot(t.x, t.y, Math.max(0, tileItems(t.x, t.y).length - (rel ? 0 : 1))).y;
  return clamp(y - (g.ty + 17), 2, 22);
}
/* ---------- Baumroboter: fährt selbst (Federwerk), fällt Bäume, bringt die Stämme weg */
const ROBOT_GOALS = { tree: 'Baum', depot: 'Zwischenlager', charge: 'Ladestation' };
const GOAL_FAIL = { tree: 'Kein erreichbarer Baum', depot: 'Kein erreichbares Zwischenlager', charge: 'Keine erreichbare Ladestation' };
const goalOf = g => ROBOT_GOALS[g] ? g : 'depot';   // alte Ziele (Sägewerk, Kiste) → Zwischenlager
const robotFree = (tx, ty, self) => { if (!inMap(tx, ty) || isRock(tx, ty) || isTree(tx, ty)) return false; const o = machineAt(tx, ty); return !o || o === self; };
const robotFront = m => ({ x: m.tx + DX[m.dir], y: m.ty + DY[m.dir] });
// kürzester Weg zu einem Feld direkt neben dem nächsten Ziel (Baum, Sägewerk …) – Breitensuche
function robotPath(m, goal) {
  const tg = new Map();
  const targets = goal === 'pt' ? [] : goal === 'tree'
    ? [...trees].filter(k => !machines.some(o => o !== m && o.goalKey === k)).map(k => k.split(',').map(Number))   // nicht zwei Roboter zum selben Baum
    : goal === 'charge' ? []
    : machines.filter(o => o.type === goal).map(o => [o.tx, o.ty]);
  for (const [x, y] of targets) for (let d = 0; d < 4; d++) { const k = key(x - DX[d], y - DY[d]); if (!tg.has(k)) tg.set(k, { face: d, gx: x, gy: y }); }
  if (goal === 'charge') for (const c of machines) if (c.type === 'charge') { const p = padOf(c); tg.set(key(p.x, p.y), { face: null, gx: p.x, gy: p.y }); }   // aufs Ladefeld fahren
  if (goal === 'pt' && m.pt) tg.set(key(m.pt.x, m.pt.y), { face: m.pt.d ?? null, gx: m.pt.x, gy: m.pt.y });   // genau auf dieses Feld, in diese Richtung schauen
  const start = key(m.tx, m.ty), prev = new Map([[start, null]]), q = [[m.tx, m.ty]];
  while (q.length) {
    const [x, y] = q.shift(), k = key(x, y);
    if (tg.has(k)) {
      const path = []; for (let c = k; c !== start; c = prev.get(c)) path.unshift(c.split(',').map(Number));
      return { path, ...tg.get(k), goal };
    }
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d], ny = y + DY[d], nk = key(nx, ny);
      if (!prev.has(nk) && robotFree(nx, ny, m)) { prev.set(nk, k); q.push([nx, ny]); }
    }
  }
  return null;
}
// Ladestation: geladen wird auf dem Ladefeld vor ihr (in ihrer Richtung)
const padOf = c => ({ x: c.tx + DX[c.dir], y: c.ty + DY[c.dir] });
const onPad = (c, r) => { const p = padOf(c); return r.tx === p.x && r.ty === p.y; };
const padAt = (tx, ty) => machines.find(o => o.type === 'charge' && o.tx + DX[o.dir] === tx && o.ty + DY[o.dir] === ty) || null;
const chargerNear = m => machines.find(o => o.type === 'charge' && onPad(o, m));
// Aktion beginnt: prüfen, ob sie möglich ist (sonst Fehler → kaputt)
function robotBegin(m, v) {
  const a = m.act, f = robotFront(m);
  if (v.act === 'goto') {
    const g = v.mode === 'pt' ? 'pt' : goalOf(v.mode || 'tree');
    if (g === 'pt' && v.pt !== undefined) { if (!v.pt) { breakMachine(m, 'Im Block ist noch kein Punkt gewählt'); return false; } m.pt = v.pt; }
    if (g === 'pt' && m.pt && m.pt.x === m.tx && m.pt.y === m.ty) { a.path = []; a.face = m.pt.d ?? null; a.goal = 'pt'; return true; }   // schon dort
    const r = robotPath(m, g);
    if (!r) { breakMachine(m, g === 'pt' ? 'Dorthin gibt es keinen Weg' : GOAL_FAIL[g]); return false; }
    Object.assign(a, r); m.goalKey = r.goal === 'tree' ? key(r.gx, r.gy) : null;
  }
  if (v.act === 'chop') {
    if (m.held) { breakMachine(m, 'Der Roboter trägt schon ' + (m.held === 'log' ? 'einen Baumstamm' : 'etwas')); return false; }
    if (!isTree(f.x, f.y)) { breakMachine(m, 'Kein Baum vor dem Roboter – falsche Richtung?'); return false; }
    a.tree = key(f.x, f.y); m.goalKey = a.tree;
  }
  if (v.act === 'drop' && !m.held) { breakMachine(m, 'Der Roboter trägt nichts'); return false; }
  if (v.act === 'drop') { const tm = machineAt(f.x, f.y); if (!tm || tm.type !== 'depot') { breakMachine(m, 'Kein Zwischenlager vor dem Roboter – falsche Richtung?'); return false; } }
  if (v.act === 'charge' && !hasCell(m)) { breakMachine(m, 'Keine Batterie eingebaut – kann nicht laden'); return false; }
  if (v.act === 'charge' && !chargerNear(m)) { breakMachine(m, 'Der Roboter steht nicht auf dem Ladefeld einer Ladestation'); return false; }
  return true;
}
function updateRobot(m, dt) {
  m.crank += (m.crankTo - m.crank) * Math.min(1, dt * 12);
  m.charging = Math.max(0, (m.charging || 0) - dt);
  stepProgram(m);
  const a = m.act;
  m.nopower = false;
  if (!a) return;
  if (a.act === 'goto') {
    if (!m.walk) {
      if (!a.path.length) { if (a.face != null) m.dir = a.face; if (a.goal !== 'tree') m.goalKey = null; m.act = null; return; }
      const [nx, ny] = a.path[0];
      if (!robotFree(nx, ny, m) || (a.goal === 'tree' && !isTree(a.gx, a.gy))) {   // Weg versperrt oder Baum weg: neu suchen
        const r = robotPath(m, a.goal);
        if (!r) { breakMachine(m, a.goal === 'tree' ? GOAL_FAIL.tree : 'Weg versperrt'); return; }   // (auch beim Punkt)
        Object.assign(a, r); m.goalKey = r.goal === 'tree' ? key(r.gx, r.gy) : null;
        return;
      }
      if (avail(m) < ROBOT_STEP) { m.nopower = true; return; }   // wartet, bis aufgezogen / geladen
      useEnergy(m, ROBOT_STEP);
      a.path.shift();
      m.dir = DX.findIndex((dx, d) => dx === nx - m.tx && DY[d] === ny - m.ty);
      m.walk = { fx: m.tx, fy: m.ty, f: 0 };
      m.tx = nx; m.ty = ny; machinesChanged();
    }
    m.walk.f += dt * ROBOT_SPEED * rotSlow(m.tx, m.ty);   // auf verdorbenem Boden langsamer
    if (m.walk.f >= 1) m.walk = null;
    return;
  }
  if (a.act === 'charge') {
    a.t += dt;
    if (!hasCell(m) || m.cell >= CELL_CAP - 0.5) { if (hasCell(m)) m.cell = CELL_CAP; m.act = null; }   // Batterie voll
    else if (!chargerNear(m)) breakMachine(m, 'Der Roboter steht nicht auf dem Ladefeld einer Ladestation');
    return;
  }
  if (a.act === 'chop') {   // Fällen braucht laufend Energie – ohne geht es nicht weiter
    if (avail(m) < CHOP_RATE * dt) { m.nopower = true; return; }
    useEnergy(m, CHOP_RATE * dt);
  }
  a.t += dt;
  const f = robotFront(m);
  if (a.act === 'chop' && (m.chip = (m.chip || 0) - dt) <= 0) { m.chip = 0.2; puff(f.x * T + T / 2 - DX[m.dir] * 12, f.y * T + T * 0.55, 1, 'rgba(214,176,120,0.9)'); }
  if (a.t < a.dur) return;
  m.act = null;
  if (a.act === 'chop') {
    m.goalKey = null;
    if (!trees.has(a.tree)) { breakMachine(m, 'Der Baum ist weg'); return; }
    fellTree(a.tree); m.held = 'log';
  }
  if (a.act === 'drop') {
    const d = machineAt(f.x, f.y);
    if (!d || d.type !== 'depot') { breakMachine(m, 'Kein Zwischenlager vor dem Roboter – falsche Richtung?'); return; }
    if (!hasRoom(d.tx, d.ty)) { m.act = a; a.t = a.dur; a.wait = true; return; }   // voll: warten, bis Platz frei wird
    putItem(d.tx, d.ty, m.held); m.held = null;
  }
}
// Sägewerk: zersägt einen Stamm in Bretter (mit Strom)
function updateSaw(m, dt) {
  m.crank += (m.crankTo - m.crank) * Math.min(1, dt * 12);
  stepProgram(m);
  const a = m.act;
  if (!a) { m.prog = 0; return; }
  a.t += dt;
  if (a.act === 'saw') {
    m.prog = Math.min(1, a.t / a.dur);
    if ((m.chip = (m.chip || 0) - dt) <= 0) { m.chip = 0.12; puff(m.tx * T + T / 2 + 8, m.ty * T + 14, 1, 'rgba(232,200,140,0.9)'); }
  }
  if (a.t < a.dur) return;
  m.act = null; m.prog = 0;
  if (a.act === 'saw') {
    const st = tileItems(m.tx, m.ty), i = st.indexOf('log');
    if (i < 0) { breakMachine(m, 'Kein Baumstamm im Sägewerk'); stopProgram(m); return; }
    st.splice(i, 1);
    for (let k = 0; k < PLANKS_PER_LOG; k++) st.push('plank');
  }
}
// „➜ Punkt“: Feld in der Welt anklicken, der Roboter fährt genau dorthin (braucht Energie pro Feld)
function startPick(m, blk = null) {
  if (!blk && m.broken) { toast('Erst reparieren!'); return; }
  if (!blk && armRunning(m)) { toast('Erst das Programm stoppen'); return; }
  ui.pickBlk = blk;
  if (ui.cable) cancelCable();
  if (ui.tool) selectTool(null);
  ui.pick = m; document.body.classList.add('placing'); closePopup();   // Popup weg, damit man den Weg sieht
  toast(`${blk ? 'Punkt für den Block' : 'Ziel für ' + m.name} anklicken – an den Rand klicken, in den er schauen soll · Esc = abbrechen`);
}
function cancelPick() { const m = ui.pick, blk = ui.pickBlk; ui.pick = null; ui.pickHold = null; ui.pickBlk = null; document.body.classList.remove('placing'); if (m && alive(m)) { if (blk) openProgram(m); else openPopup(m); } }
// Richtung aus der Klickstelle in der Kachel: näher am rechten Rand = nach rechts schauen usw.
function pickDir(wx, wy, tx, ty) {
  const dx = wx - (tx * T + T / 2), dy = wy - (ty * T + T / 2);
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 2) : (dy < 0 ? 1 : 3);
}
const DIR_ARROWS = ['→', '↑', '←', '↓'];
function pickProblem(m, tx, ty) {
  if (!inMap(tx, ty)) return 'Ausserhalb der Welt';
  if (!robotFree(tx, ty, m)) return isTree(tx, ty) ? 'Dort steht ein Baum' : isRock(tx, ty) ? 'Dort ist ein Fels' : 'Dort steht schon etwas';
  return null;
}
// Drücken = Ziel-Kachel fest; mit gedrückter Taste in eine Richtung ziehen = Blickrichtung; Loslassen = los
function holdPick() {
  const m = ui.pick, t = ui.hoverTile; if (!m || !t) return;
  const why = pickProblem(m, t.x, t.y);
  if (why) { toast(why); return; }
  ui.pickHold = { x: t.x, y: t.y, wx: mouse.wx, wy: mouse.wy };
}
// Richtung beim Festhalten: Zugrichtung (ab ein paar Pixeln), sonst die Klickstelle in der Kachel
function holdDir(h) {
  const dx = mouse.wx - h.wx, dy = mouse.wy - h.wy;
  if (Math.hypot(dx, dy) < 8) return pickDir(h.wx, h.wy, h.x, h.y);
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 2) : (dy < 0 ? 1 : 3);
}
addEventListener('pointerup', () => { if (ui.pick && ui.pickHold) { const h = ui.pickHold; ui.pickHold = null; finishPick({ x: h.x, y: h.y }, holdDir(h)); } });
addEventListener('pointermove', e => { if (ui.pickHold) { mouse.x = e.clientX; mouse.y = e.clientY; const w = screenToWorld(mouse.x, mouse.y); mouse.wx = w.x; mouse.wy = w.y; } });
function finishPick(t, d) {
  const m = ui.pick; if (!m || !t) return;
  if (!alive(m)) { cancelPick(); return; }
  const why = pickProblem(m, t.x, t.y);
  if (why) { toast(why); return; }
  if (ui.pickBlk) { ui.pickBlk.px = t.x; ui.pickBlk.py = t.y; ui.pickBlk.pd = d; cancelPick(); return; }   // Block bekommt Punkt + Richtung
  m.pt = { x: t.x, y: t.y, d };
  if (!robotPath(m, 'pt')) { toast('Dorthin gibt es keinen Weg'); return; }
  manualRobot(m, 'goto', 'pt');
  cancelPick();
}
// von Hand steuern: eine einzelne Aktion ausführen
function manualRobot(m, op, goal) {   // auch fürs Sägewerk
  if (m.broken) { toast('Erst reparieren!'); return; }
  if (armRunning(m)) { toast('Erst das Programm stoppen'); return; }
  m.runKind = 'manual'; m.runSig = null;
  m.run = exec([{ op, uid: 'manual', mode: goal }], m); m.act = null; m.cur = null; m.pend = null; m.errUid = null; m.sigCheck = false;
  progChanged();
}
// Ladestation: nimmt Strom aus dem Netz (in ihre Batterie) und lädt damit die Batterie der Roboter auf dem Ladefeld
// – das Federwerk lädt sie nicht, das zieht man von Hand auf
const chargeTargets = m => machines.filter(r => r.type === 'robot' && !r.walk && !r.broken && hasCell(r) && r.cell < CELL_CAP && onPad(m, r));   // bewegliche Objekte auf dem Ladefeld
function updateCharger(m, dt) {
  m.charging = Math.max(0, (m.charging || 0) - dt);
  if (m.disabled || !hasCell(m) || m.cell <= 0) return;
  for (const r of chargeTargets(m)) {
    const give = Math.min(m.cell, CHARGE_RATE * dt, CELL_CAP - r.cell, cellBudget(r));
    r.cell += give; m.cell -= give; r.inB -= give;
    if (give > 0) { m.charging = 0.3; r.charging = 0.3; }
  }
}
// Bäume: getroffen wird der Stamm/die Krone über der Kachel
function hitTree(wx, wy) {
  const tx = Math.floor(wx / T);
  for (let ty = Math.floor(wy / T) + 1; ty >= Math.floor(wy / T); ty--) {
    if (!isTree(tx, ty)) continue;
    if (wy <= ty * T + T && wy >= ty * T + T - 82) return key(tx, ty);
  }
  return null;
}
const nearTree = k => { const [x, y] = k.split(',').map(Number); return Math.hypot(player.x - (x * T + T / 2), player.y - (y * T + T * 0.8)) < T * 1.6; };
// von Hand fällen: mehrmals klicken, dann fällt er – der Stamm bleibt am Boden liegen
function chopByHand(k) {
  if (!trees.has(k)) return;
  if (!nearTree(k)) { toast('Zu weit weg – näher zum Baum gehen'); return; }
  treeHits[k] = (treeHits[k] || 0) + 1; treeHits[k + 't'] = time;
  const [x, y] = k.split(',').map(Number);
  puff(x * T + T / 2 + (Math.random() - 0.5) * 10, y * T + T * 0.5, 3, 'rgba(214,176,120,0.9)');
  if (treeHits[k] >= CHOP_CLICKS) { fellTree(k); putItem(x, y, 'log'); }
}
// Maschinen ragen nach oben über ihre Kachel hinaus: getroffen wird die vorderste
const HIT_H = { source: 56, sign: 50, collector: 58, depot: 44, drill: 66, arm: 72, chest: 48, mast: 100, gen: 64, bat: 52, horn: 84, belt: 34, diesel: 62, meter: 56, switch: 60, saw: 52, robot: 58, charge: 62 };
// linke obere Ecke einer Maschine in Welt-Pixeln (der Baumroboter fährt zwischen den Feldern)
function mpx(m) {
  const w = m.walk;
  if (!w) return { x: m.tx * T, y: m.ty * T };
  const f = ease(clamp(w.f, 0, 1));
  return { x: (w.fx + (m.tx - w.fx) * f) * T, y: (w.fy + (m.ty - w.fy) * f) * T };
}
function hitMachine(wx, wy) {
  let best = null;
  for (const m of machines) {
    const p = mpx(m), x0 = p.x + 4, x1 = p.x + T - 4, y1 = p.y + T, y0 = y1 - HIT_H[m.type];
    if (wx >= x0 && wx <= x1 && wy >= y0 && wy <= y1 && (!best || p.y > mpx(best).y)) best = m;
  }
  return best;
}
function updateHover() {
  const w = screenToWorld(mouse.x, mouse.y);
  mouse.wx = w.x; mouse.wy = w.y;
  const tx = Math.floor(w.x / T), ty = Math.floor(w.y / T);
  ui.hoverTile = mouse.in || ui.tool || ui.move || ui.pick ? { x: tx, y: ty } : null;
  const m = ui.tool || ui.move || ui.pick || ui.edit ? null : hitMachine(w.x, w.y);
  ui.hover = m;
  ui.hoverTree = m || ui.tool || ui.move || ui.cable || ui.pick ? null : hitTree(w.x, w.y);
  ui.hoverLoot = m || ui.hoverTree || ui.tool || ui.move || ui.cable || ui.pick || ui.held != null || !loot.length ? null : lootAt(tx, ty);
  document.body.classList.toggle('hover-machine', !!m || !!ui.hoverTree || !!ui.hoverLoot);
}

function update(dt) {
  time += dt;
  updateBoardAnim(dt);
  machinesChanged();   // Index frisch (billig) – falls sich etwas ohne Meldung bewegt hat
  if (!modalOpen() && !boardAnim) updatePlayer(dt);
  for (const m of machines) {
    if (m.type === 'drill') updateDrill(m, dt);
    else if (m.type === 'arm') updateArm(m, dt);
    else if (m.type === 'gen') updateGen(m, dt);
    else if (m.type === 'diesel') updateDiesel(m, dt);
    else if (m.type === 'source') updateSource(m, dt);
    else if (m.type === 'bat') updateBat(m, dt);
    else if (m.type === 'horn') updateHorn(m, dt);
    else if (m.type === 'meter') updateMeter(m, dt);
    else if (m.type === 'switch') updateSwitch(m, dt);
    else if (m.type === 'belt') updateBelt(m, dt);
    else if (m.type === 'robot') updateRobot(m, dt);
    else if (m.type === 'saw') updateSaw(m, dt);
    else if (m.type === 'charge') updateCharger(m, dt);
    if (m.heard > 0) m.heard -= dt;
    if (m.sigHeat > 0) m.sigHeat = Math.max(0, m.sigHeat - SIG_COOL * dt);
    if ((m.type === 'arm' || m.type === 'drill' || m.type === 'switch' || m.type === 'robot') && m.blow > 0) m.blow = Math.max(0, m.blow - dt);
    else if (m.type === 'chest') m.open = Math.max(0, m.open - dt);
    else if (m.type === 'collector' && m.flash > 0) m.flash -= dt;
    if (m.broken && (m.smoke = (m.smoke || 0) - dt) <= 0) { m.smoke = 0.35; puff(m.tx * T + T / 2 + (Math.random() - 0.5) * 14, m.ty * T - 4, 1, 'rgba(80,80,85,0.55)'); }
  }
  healRot(dt);
  updateTrees(dt);
  for (let i = fx.length - 1; i >= 0; i--) {
    const p = fx[i]; p.t += dt;
    if (p.k === 'dust') { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 30 * dt; }
    if (p.t >= p.d) {
      if (p.k === 'tfall') puff(p.x + p.s * 30, p.y - 4, 10, 'rgba(120,170,80,0.8)');
      if (p.k === 'fly') flyDone(p);
      if (p.k === 'fall') puff(p.x + p.dx * 6, p.y + p.dy * 6 + 6, 8, 'rgba(150,146,138,0.85)');
      if (p.k === 'cdrop') { p.m.vis = Math.min(p.m.got, (p.m.vis || 0) + 1); p.m.flash = 0.5; fx.push({ k: 'plus', x: p.x, y: p.y1 - 22, t: 0, d: 0.9 }); }
      if (p.k === 'chunk') { p.m.pending = false; if (alive(p.m) && !putItem(p.tx, p.ty, 'stone')) breakMachine(p.m, 'Kein Platz für das zweite Steinstück'); }
      fx.splice(i, 1);
    }
  }
  // Kamera folgt dem Spieler weich und bleibt stehen, wenn 3 Kacheln hinter dem Rand des Spielfelds sichtbar sind
  // (in allen 4 Richtungen). Ist das Spielfeld samt Rand kleiner als das Bild, steht sie in der Mitte.
  const hw = W / 2 / cam.zoom, hh = H / 2 / cam.zoom, CAM_PAD = 3 * T;
  const camAxis = (p, half, size) => size + 2 * CAM_PAD <= half * 2 ? size / 2 : clamp(p, half - CAM_PAD, size - half + CAM_PAD);
  let tx = camAxis(player.x, hw, MAP_W * T);
  let ty = camAxis(player.y - 20, hh, MAP_H * T);
  if (progArm && modalOpen()) {
    const r = document.querySelector('#progModal .prog').getBoundingClientRect();
    const sx = (r.right + W) / 2;                   // Mitte der freien Fläche rechts vom Editor
    tx = progArm.tx * T + T / 2 + (W / 2 - sx) / cam.zoom;
    ty = progArm.ty * T + T / 2 - 8;
  }
  cam.x += (tx - cam.x) * Math.min(1, dt * 6); cam.y += (ty - cam.y) * Math.min(1, dt * 6);
  if (mouse.in || ui.tool || ui.move || ui.pick) updateHover();
}

/* ============================================================ Zeichnen */
// Der feste Boden (Gras, Flecken, Erde um die Felsen) ändert sich nie: einmal in ein eigenes Bild zeichnen
// und danach nur noch hineinkopieren – das spart pro Bild tausende Zeichenbefehle
let groundCache = null;
const EDGE_H = 14;                   // Höhe der Seitenwand des Spielbretts (vorn)
const EDGE_SIDE = 4;                 // so viel sieht man von den Seitenwänden links/rechts
const EDGE_M = 6;                    // Rand im Bodenbild dafür
function groundLayer() {
  const s = Math.min(2, DPR * cam.zoom);
  if (groundCache && groundCache.s === s) return groundCache;
  const cv = document.createElement('canvas');
  cv.width = Math.ceil((MAP_W * T + 2 * EDGE_M) * s); cv.height = Math.ceil((MAP_H * T + EDGE_H + 6) * s);
  const c = cv.getContext('2d'); c.scale(s, s); c.translate(EDGE_M, 0);   // Rand links/rechts für die schmalen Seitenwände
  // Spielbrett: Kacheln mit sichtbarer Kante haben eine Wand – vorn (unten offen) EDGE_H hoch, links/rechts nur ein schmaler Streifen
  const open = (x, y) => !inMap(x, y);
  c.fillStyle = 'rgba(0,0,0,0.22)';                                                   // Schatten unter dem Brett (eine Fläche, keine Stufen)
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
    if (!inMap(tx, ty) || !open(tx, ty + 1)) continue;
    const l = open(tx - 1, ty) ? EDGE_SIDE : 0, r = open(tx + 1, ty) ? EDGE_SIDE : 0;
    c.fillRect(tx * T - l, (ty + 1) * T + EDGE_H, T + l + r, 6);
  }
  // Reihe für Reihe von hinten nach vorn: so liegt die Seitenwand einer vorderen Kachel über der Vorderwand der Kachel dahinter (innere Ecken)
  for (let ty = 0; ty < MAP_H; ty++) {
    for (let tx = 0; tx < MAP_W; tx++) {                                               // Seitenstreifen links/rechts
      if (!inMap(tx, ty)) continue;
      const y1 = (ty + 1) * T + (open(tx, ty + 1) ? EDGE_H : 0);
      for (const side of [-1, 1]) {
        if (!open(tx + side, ty)) continue;
        const x0 = side < 0 ? tx * T - EDGE_SIDE : (tx + 1) * T;
        const g = c.createLinearGradient(x0, 0, x0 + EDGE_SIDE, 0);
        g.addColorStop(side < 0 ? 0 : 1, '#7c5b37'); g.addColorStop(side < 0 ? 1 : 0, '#8d6a43');   // nur wenig dunkler als die Vorderwand
        c.fillStyle = g; c.fillRect(x0, ty * T, EDGE_SIDE, y1 - ty * T);
      }
    }
    for (let tx = 0; tx < MAP_W; tx++) {                                               // vordere Wand (mit den Ecken der Seitenwände)
      if (!inMap(tx, ty) || !open(tx, ty + 1)) continue;
      const y = (ty + 1) * T, l = open(tx - 1, ty) ? EDGE_SIDE : 0, r = open(tx + 1, ty) ? EDGE_SIDE : 0;
      const g = c.createLinearGradient(0, y, 0, y + EDGE_H);
      g.addColorStop(0, '#9a7448'); g.addColorStop(1, '#6b4c2c');
      c.fillStyle = g; c.fillRect(tx * T - l, y, T + l + r, EDGE_H);
      c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(tx * T - l, y, T + l + r, 1.5);                              // Kante
      if (l) { c.fillStyle = 'rgba(0,0,0,0.07)'; c.fillRect(tx * T - l, y, l, EDGE_H); }                              // Ecke etwas dunkler (Übergang zur Seite)
      if (r) { c.fillStyle = 'rgba(0,0,0,0.07)'; c.fillRect((tx + 1) * T, y, r, EDGE_H); }
      if (inMap(tx + 1, ty) && open(tx + 1, ty + 1)) { c.fillStyle = 'rgba(0,0,0,0.1)'; c.fillRect(tx * T + T - 0.5, y, 1, EDGE_H); }   // Fuge
    }
  }
  c.fillStyle = '#8cc46c';
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) if (inMap(tx, ty)) c.fillRect(tx * T, ty * T, T, T);
  // helle Flecken und Grasbüschel wie in misGame
  c.fillStyle = 'rgba(255,255,255,0.05)';
  c.beginPath();
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
    if (inMap(tx, ty) && hash2(tx * 3, ty * 7) > 0.86) { c.moveTo(tx * T + 44, ty * T + 24); c.ellipse(tx * T + 24, ty * T + 24, 20, 12, 0, 0, Math.PI * 2); }
  }
  c.fill();
  // Erde rund um die Felsen
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
    if (!isRock(tx, ty)) continue;
    rrect(c, tx * T - 3, ty * T + 4, T + 6, T + 2, 16, '#c6aa78');
    rrect(c, tx * T + 1, ty * T + 8, T - 2, T - 6, 13, '#dcc79c');
  }
  c.strokeStyle = '#78ae5a'; c.lineWidth = 2; c.lineCap = 'round';
  c.beginPath();
  for (let ty = 0; ty < MAP_H; ty++) for (let tx = 0; tx < MAP_W; tx++) {
    if (!inMap(tx, ty) || isRock(tx, ty) || hash2(tx, ty) >= 0.4) continue;
    const px = tx * T + 6 + hash2(tx + 99, ty) * 30, py = ty * T + 12 + hash2(tx, ty + 99) * 28;
    c.moveTo(px, py); c.lineTo(px - 2, py - 6);
    c.moveTo(px + 4, py); c.lineTo(px + 5, py - 8);
    c.moveTo(px + 8, py); c.lineTo(px + 10, py - 5);
  }
  c.stroke();
  return (groundCache = { cv, s });
}
// Bäume und Felsen sehen immer gleich aus: je einmal vorzeichnen (in der aktuellen Auflösung), dann nur kopieren
const sprites = new Map();
let spriteScale = 0;
function sprite(id, x0, y0, w, h, draw) {   // x0, y0: linke obere Ecke relativ zum Ankerpunkt
  const s = DPR * cam.zoom;
  if (s !== spriteScale) { sprites.clear(); spriteScale = s; }
  let sp = sprites.get(id);
  if (!sp) {
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(w * s); cv.height = Math.ceil(h * s);
    const c = cv.getContext('2d'); c.scale(s, s); c.translate(-x0, -y0);
    draw(c);
    sp = { cv, x0, y0, w, h }; sprites.set(id, sp);
  }
  return sp;
}
const blit = (sp, x, y) => ctx.drawImage(sp.cv, x + sp.x0, y + sp.y0, sp.w, sp.h);
const XY = new Map();   // 'x,y' → [x, y] (nicht jedes Bild neu zerlegen)
const xyOf = k => XY.get(k) || (XY.set(k, k.split(',').map(Number)), XY.get(k));
// Erster Start eines Levels: die Kacheln fliegen von unten nach oben an ihren Platz (etwas versetzt), dann erscheint der Rest
let boardAnim = null;                  // { t, after }
const BA_FLY = 0.6;                    // Sekunden, die eine Kachel fliegt
const baDelay = (tx, ty) => ty / Math.max(1, MAP_H) * 1.0 + tx / Math.max(1, MAP_W) * 0.3 + hash2(tx + 41, ty + 7) * 0.15;
const BA_DUR = 1.45 + BA_FLY;
function startBoardAnim(after = null) { boardAnim = { t: 0, after }; }
function updateBoardAnim(dt) {
  if (!boardAnim || boardAnim.hold) return;
  boardAnim.t += dt;
  if (boardAnim.t >= BA_DUR) { const a = boardAnim.after; boardAnim = null; if (a) a(); }
}
// alles, was nach y sortiert gezeichnet wird; r = Kachel, auf der es steht (für die Brett-Animation)
function sceneList(tx0, ty0, tx1, ty1, flat = false) {
  const list = [];
  const inView = (x, y) => x >= tx0 - 1 && x <= tx1 + 1 && y >= ty0 - 1 && y <= ty1 + 2;
  chopping = new Map();
  for (const m of machines) if (m.act && m.act.act === 'chop' && m.act.tree) chopping.set(m.act.tree, m);
  for (const k of trees) { const [x, y] = xyOf(k); if (x >= tx0 && x <= tx1 && y >= ty0 && y <= ty1 + 1) list.push({ r: [x, y], y: y * T + T * 0.8, d: () => drawTree(ctx, x, y, k) }); }
  for (const k in stumps) { const [x, y] = xyOf(k); if (x >= tx0 && x <= tx1 && y >= ty0 && y <= ty1) list.push({ r: [x, y], y: y * T + T * 0.8 - 1, d: () => drawStump(ctx, x, y) }); }
  for (const k of rocks) {
    const [x, y] = xyOf(k);
    if (x >= tx0 && x <= tx1 && y >= ty0 && y <= ty1) list.push({ r: [x, y], y: y * T + T * 0.8, d: () => blit(sprite('r' + k, -34, -56, 68, 70, cc => { cc.translate(-(x * T + T / 2), -(y * T + T * 0.8)); drawRock(cc, x, y); }), x * T + T / 2, y * T + T * 0.8) });
  }
  for (const l of loot) if (inView(l.tx, l.ty)) list.push({ r: [l.tx, l.ty], y: l.ty * T + T * 0.66, d: () => drawLoot(ctx, l) });
  for (const k in items) {
    if (!items[k].length) continue;
    const [x, y] = xyOf(k);
    if (x < tx0 || x > tx1 || y < ty0 || y > ty1) continue;
    const mc = machineAt(x, y);
    if (mc && mc.type === 'chest') continue;          // liegt in der Truhe
    if (mc && (mc.type === 'drill' || mc.type === 'belt' || mc.type === 'saw' || mc.type === 'depot')) continue;   // zeichnet die Maschine selbst
    // am Boden: jedes Stück nach seiner Lage einsortiert (vor/hinter Robo, Bäumen, Maschinen)
    const a = items[k];
    for (let i = 0; i < a.length; i++) { const p = pileSpot(x, y, i), it = a[i]; list.push({ r: [x, y], y: p.y + 2, d: () => { shadow(ctx, p.x, p.y + 1, 6, 2); drawItem(ctx, p.x, p.y, 1, it); } }); }
  }
  for (const m of machines) {
    if (!inView(m.tx, m.ty)) continue;
    if (m.type !== 'belt') list.push({ r: [m.tx, m.ty], y: mpx(m).y + 40, d: () => drawMachine(ctx, m, false) });
    // Ausleger nach der Stelle sortieren, über der der Greifer hängt
    if (m.type === 'arm') list.push({ r: [m.tx, m.ty], y: armGeo(m).ggy + 20, d: () => { if (m.disabled) { ctx.save(); ctx.filter = OFF_FILTER; drawArmTop(ctx, m); ctx.restore(); } else drawArmTop(ctx, m); } });
  }
  { const pt = playerTile(); list.push({ r: [pt.x, pt.y], y: player.y, d: () => drawPlayer(ctx) }); }
  // Kabel nur, wenn ihr Rechteck ins Bild reicht
  const cableIn = c => { const a = byId(c.a), b = byId(c.b); return a && b && Math.max(a.tx, b.tx) >= tx0 - 1 && Math.min(a.tx, b.tx) <= tx1 + 1 && Math.max(a.ty, b.ty) >= ty0 - 1 && Math.min(a.ty, b.ty) <= ty1 + 3; };
  if (ui.showCables) for (const c of cables) if (cableIn(c)) list.push({ y: cableSortY(c), d: () => drawCable(c) });
  if (ui.showCables) for (const c of ctrls) if (cableIn(c)) list.push({ y: ctrlSortY(c), d: () => drawCtrl(c) });
  if (flat) {   // flach am Boden (sonst vorher gezeichnet): Ladefelder, Bänder mit Inhalt
    for (const m of machines) if (inView(m.tx, m.ty) && (m.type === 'charge' || m.type === 'belt')) list.push({ r: [m.tx, m.ty], flat: true, y: 0, d: () => { if (m.type === 'charge') drawPad(ctx, m); else { drawMachine(ctx, m, false); drawBeltItems(ctx, m); } } });
  }
  return list;
}
function drawBoardAnim(tx0, ty0, tx1, ty1) {
  const g = groundLayer(), s = g.s, M = EDGE_M, t = boardAnim.t, out = boardAnim.out, open = (x, y) => !inMap(x, y);
  // Lage einer Kachel: hereinfliegen (von unten, abbremsen) oder hinunterfallen (beschleunigen, verblassen)
  const at = (tx, ty) => {
    const f = clamp((t - baDelay(tx, ty)) / BA_FLY, 0, 1);
    if (out) return f >= 1 ? null : { dy: f * f * 300, a: Math.min(1, (1 - f) * 2) };
    if (f <= 0) return null;
    const e = 1 - (1 - f) ** 3; return { dy: (1 - e) * 220, a: Math.min(1, f * 2.5) };
  };
  const rows = new Map();   // Objekte je Kachelreihe
  for (const o of sceneList(tx0, ty0, tx1, ty1, true)) { if (!o.r) continue; const ry = o.r[1]; if (!rows.has(ry)) rows.set(ry, []); rows.get(ry).push(o); }
  const drawRow = ry => {
    const a = rows.get(ry); if (!a) return;
    a.sort((p, q) => (q.flat ? 1 : 0) - (p.flat ? 1 : 0) || p.y - q.y);
    for (const o of a) { const k = at(o.r[0], o.r[1]); if (!k) continue; ctx.save(); ctx.globalAlpha = k.a; ctx.translate(0, k.dy); o.d(); ctx.restore(); }
  };
  for (let ty = ty0 - 1; ty <= ty1 + 3; ty++) {   // von oben nach unten: vordere Kacheln liegen über den hinteren
    for (let tx = tx0; tx <= tx1; tx++) {
      if (!inMap(tx, ty)) continue;
      const k = at(tx, ty); if (!k) continue;
      const l = open(tx - 1, ty) ? EDGE_SIDE : 0, r = open(tx + 1, ty) ? EDGE_SIDE : 0, b = open(tx, ty + 1) ? EDGE_H + 6 : 0;
      ctx.globalAlpha = k.a;
      ctx.drawImage(g.cv, (tx * T - l + M) * s, ty * T * s, (T + l + r) * s, (T + b) * s, tx * T - l, ty * T + k.dy, T + l + r, T + b);
    }
    ctx.globalAlpha = 1;
    drawRow(ty - 1);   // was auf der Reihe dahinter steht – nach dieser Reihe, damit nichts abgeschnitten wird
  }
  ctx.globalAlpha = 1;
}
function drawGround(tx0, ty0, tx1, ty1) {
  const g = groundLayer(), s = g.s;
  const x = tx0 * T, y = ty0 * T, w = (tx1 + 1 - tx0) * T, h = Math.min((ty1 + 1 - ty0) * T + EDGE_H + 6, MAP_H * T + EDGE_H + 6 - y);
  const M = EDGE_M, bx = tx0 === 0 ? -M : x, bw = w + (x - bx) + (tx1 === MAP_W - 1 ? M : 0);   // ganz links/rechts: Seitenwand mitnehmen
  ctx.drawImage(g.cv, (bx + M) * s, y * s, bw * s, h * s, bx, y, bw, h);
  // verdorbener Boden rund um Dieselgeneratoren: erst gelblich, dann braun
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    const r = rot[key(tx, ty)];
    if (!r || isRock(tx, ty) || !inMap(tx, ty)) continue;
    ctx.fillStyle = `rgba(168,140,72,${Math.min(1, r * 1.6) * 0.7})`; ctx.fillRect(tx * T, ty * T, T, T);
    if (r > 0.4) { ctx.fillStyle = `rgba(110,78,44,${(r - 0.4) / 0.6 * 0.75})`; ctx.fillRect(tx * T, ty * T, T, T); }
    // Raster bleibt sichtbar: auf Braun eine etwas kräftigere Linie
    ctx.strokeStyle = `rgba(60,40,18,${Math.min(1, r * 1.6) * 0.1})`; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(tx * T, ty * T); ctx.lineTo(tx * T + T, ty * T); ctx.moveTo(tx * T, ty * T); ctx.lineTo(tx * T, ty * T + T); ctx.stroke();
  }
  // feines Kachelraster (im Baumodus deutlicher)
  ctx.strokeStyle = ui.build ? 'rgba(40,70,30,0.22)' : 'rgba(40,70,30,0.07)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = tx0; x <= tx1 + 1; x++) { ctx.moveTo(x * T, ty0 * T); ctx.lineTo(x * T, (ty1 + 1) * T); }
  for (let y = ty0; y <= ty1 + 1; y++) { ctx.moveTo(tx0 * T, y * T); ctx.lineTo((tx1 + 1) * T, y * T); }
  ctx.stroke();
  // Löcher: Raster wieder weg, nur Hintergrund und die Seitenwand der Kachel darüber
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    if (inMap(tx, ty)) continue;
    ctx.fillStyle = BOARD_BG; ctx.fillRect(tx * T, ty * T, T, T);
    ctx.drawImage(g.cv, (tx * T + EDGE_M) * s, ty * T * s, T * s, T * s, tx * T, ty * T, T, T);
  }
  // unter dem Brett: Raster entfernen
  if (ty1 >= MAP_H - 1) { ctx.fillStyle = BOARD_BG; ctx.fillRect(x, MAP_H * T, w, 1); ctx.drawImage(g.cv, (bx + M) * s, MAP_H * T * s, bw * s, (EDGE_H + 6) * s, bx, MAP_H * T, bw, EDGE_H + 6); }
}

/* Felsen (misGame-Form, grösser und höher) */
const ROCK = [-20, 0, -23, -10, -13, -22, 5, -26, 20, -15, 23, -3, 14, 4, -12, 4];
const ROCKTOP = [-17, -11, -10, -20, 5, -23, 16, -14, 5, -8, -8, -7];
function drawRock(c, tx, ty) {
  const x = tx * T + T / 2, y = ty * T + T * 0.8, h = hash2(tx + 5, ty + 11);
  const sx = 1.02 + h * 0.12, sy = 1.35 + h * 0.25, flip = h > 0.5 ? -1 : 1;
  const P = arr => arr.map((v, i) => (i % 2 ? y + v * sy : x + v * sx * flip));
  shadow(c, x, y + 2, 25, 7);
  poly(c, P(ROCK), '#8e8b84');
  poly(c, P(ROCKTOP), '#b4b1aa');
  // Risse und Glanz
  c.strokeStyle = 'rgba(70,68,64,0.35)'; c.lineWidth = 1.4; c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x - 10 * flip, y - 4); c.lineTo(x - 4 * flip, y - 9); c.lineTo(x - 6 * flip, y - 13);
  c.moveTo(x + 12 * flip, y - 2); c.lineTo(x + 8 * flip, y - 7);
  c.stroke();
  ellipse(c, x + 2 * flip, y - 25 * sy * 0.82, 5, 2, 'rgba(255,255,255,0.25)');
  // kleine Kiesel
  circle(c, x + 18 * flip, y + 3, 2.5, '#a19e97');
  circle(c, x - 19 * flip, y + 5, 2, '#a19e97');
}

/* Steinstück */
function drawStone(c, x, y, s = 1) {
  poly(c, [x - 5 * s, y, x - 6 * s, y - 4 * s, x - 2 * s, y - 7 * s, x + 4 * s, y - 6 * s, x + 6 * s, y - 2 * s, x + 4 * s, y + 1 * s], '#8e8b84');
  poly(c, [x - 4 * s, y - 4 * s, x - 1 * s, y - 6 * s, x + 3 * s, y - 5 * s, x + 1 * s, y - 3 * s], '#b4b1aa');
}
/* Baumstamm */
function drawLog(c, x, y, s = 1) {
  rrect(c, x - 9 * s, y - 7 * s, 17 * s, 7 * s, 3 * s, '#9a6438');
  c.fillStyle = '#b77a48'; c.fillRect(x - 8 * s, y - 6 * s, 14 * s, 1.4 * s);
  ellipse(c, x + 8 * s, y - 3.5 * s, 2.6 * s, 3.6 * s, '#e3c08a');
  c.strokeStyle = '#b98b55'; c.lineWidth = 0.7 * s; c.beginPath(); c.ellipse(x + 8 * s, y - 3.5 * s, 1.2 * s, 1.8 * s, 0, 0, Math.PI * 2); c.stroke();
}
/* Brett */
function drawPlank(c, x, y, s = 1) {
  rrect(c, x - 10 * s, y - 4 * s, 20 * s, 4 * s, 1 * s, '#c9935a');
  c.fillStyle = '#e2b47c'; c.fillRect(x - 9 * s, y - 4 * s, 18 * s, 1.3 * s);
  c.fillStyle = 'rgba(120,70,30,0.35)'; c.fillRect(x - 3 * s, y - 2.6 * s, 6 * s, 0.8 * s);
}
function drawItem(c, x, y, s = 1, it = 'stone') { const mo = modOf(it); if (mo) { drawModule(c, x, y + 6, mo.k, it === player.carry ? player.carryE : mo.e); return; } if (it === 'log') drawLog(c, x, y, s); else if (it === 'plank') drawPlank(c, x, y, s); else drawStone(c, x, y, s); }
// kleiner Fortschrittsbalken in der Welt (Fällen, Sägen)
function workBarAt(c, x, y, f, col = '#ffd54f') {
  rrect(c, x - 16, y, 32, 6, 3, 'rgba(255,255,255,0.9)');
  rrect(c, x - 15, y + 1, 30, 4, 2, 'rgba(0,0,0,0.25)');
  if (f > 0) rrect(c, x - 15, y + 1, Math.max(4, 30 * clamp(f, 0, 1)), 4, 2, col);
}
/* Baum (Laubbaum): Stamm + runde Krone; s = Grösse (Setzling wächst) */
const TREE_GREENS = ['#3f8a35', '#4f9e3f', '#63b44c', '#7cc65e'];
function drawTreeAt(c, x, y, s = 1, h = 0.5) {
  rrect(c, x - 4 * s, y - 44 * s, 8 * s, 46 * s, 3 * s, '#7a4e2c');   // Stamm reicht bis unter die Krone
  c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(x - 3 * s, y - 40 * s, 2 * s, 38 * s);
  const k = h > 0.5 ? 1 : -1;
  circle(c, x - 12 * s * k, y - 30 * s, 13 * s, TREE_GREENS[0]);
  circle(c, x + 12 * s * k, y - 33 * s, 12 * s, TREE_GREENS[0]);
  circle(c, x, y - 44 * s, 17 * s, TREE_GREENS[1]);
  circle(c, x - 8 * s * k, y - 38 * s, 11 * s, TREE_GREENS[1]);
  circle(c, x + 6 * s * k, y - 50 * s, 9 * s, TREE_GREENS[2]);
  circle(c, x - 6 * s * k, y - 51 * s, 5 * s, TREE_GREENS[3]);
  if (h > 0.7 && s > 0.8) for (const [dx, dy] of [[-9, -36], [8, -42], [-2, -52]]) circle(c, x + dx * k, y + dy, 2.2, '#e5484d');   // ein paar Äpfel
}
let chopping = new Map();   // Baum → Roboter, der ihn gerade fällt (einmal pro Bild bestimmt)
function drawTree(c, tx, ty, k = key(tx, ty)) {
  const h = hash2(tx + 3, ty + 17);
  const bot = chopping.get(k);
  const chop = !!bot || time - (treeHits[k + 't'] ?? -9) < 0.25;
  const x = tx * T + T / 2 + (chop ? Math.sin(time * 45) * 1.4 : 0) + (h - 0.5) * 6, y = ty * T + T * 0.8;
  blit(sprite('t' + k, -34, -80, 68, 92, cc => { shadow(cc, 0, 2, 20, 6); drawTreeAt(cc, 0, 0, 0.92 + h * 0.18, h); }), x, y);
  const w = player.work;
  if (w && w.k === 'chop' && key(w.tx, w.ty) === k) workBarAt(c, x, y + 5, w.t / w.dur);
  else if (bot) workBarAt(c, x, y + 5, bot.act.t / bot.act.dur);
}
function drawStump(c, tx, ty) {
  const k = key(tx, ty), x = tx * T + T / 2 + (hash2(tx + 3, ty + 17) - 0.5) * 6, y = ty * T + T * 0.8;
  const g = 1 - clamp(stumps[k] / TREE_REGROW, 0, 1);   // wie weit nachgewachsen
  ellipse(c, x, y, 7, 3, '#6b4527'); rrect(c, x - 6, y - 6, 12, 6, 3, '#7a4e2c'); ellipse(c, x, y - 6, 6, 2.6, '#d9b27c');
  if (g > 0.15) drawTreeAt(c, x + 9, y + 1, 0.12 + g * 0.35, 0.3);
}
const PILE = [[0, 0], [9, 1], [4, -4], [13, -3], [-4, -3], [8, -7], [17, 0], [1, -9], [-7, 1], [12, -10], [20, -5], [5, 3]];
function pileSpot(tx, ty, i) {
  const m = machineAt(tx, ty), o = PILE[i % PILE.length];
  if (m && m.type === 'drill') return { x: tx * T + T / 2 + 1, y: ty * T + 15 };   // im Gefäss
  if (m && m.type === 'belt') { const q = beltPoint(m, m.bp && m.bp[i] != null ? m.bp[i] : 0.5, m.bs && m.bs[i]); return { x: q.x, y: q.y + 4 }; }
  const pp = !m && ipos[key(tx, ty)] && ipos[key(tx, ty)][i];
  if (pp) return { x: tx * T + pp[0], y: ty * T + pp[1] };   // genau dort, wo es hingelegt wurde
  return { x: tx * T + 18 + o[0], y: ty * T + 32 + o[1] };
}
function drawPile(c, tx, ty) {
  const a = items[key(tx, ty)];
  if (!a) return;
  for (let i = 0; i < a.length; i++) { const p = pileSpot(tx, ty, i); shadow(c, p.x, p.y + 1, 6, 2); drawItem(c, p.x, p.y, 1, a[i]); }
}

/* Bohrer-Spitze: Kegel von (x0,y0) in Richtung (dx,dy) */
function drawBit(c, x0, y0, dx, dy, len, rad, spin) {
  const nx = -dy, ny = dx;
  rrect(c, x0 - 6 + dx * 2, y0 - 6 + dy * 2, 12, 12, 3, '#4a5263');   // Futter
  const bx = x0 + dx * 6, by = y0 + dy * 6;
  poly(c, [bx + nx * rad, by + ny * rad, bx + dx * len, by + dy * len, bx - nx * rad, by - ny * rad], '#c8ced8');
  c.save();
  c.beginPath(); c.moveTo(bx + nx * rad, by + ny * rad); c.lineTo(bx + dx * len, by + dy * len); c.lineTo(bx - nx * rad, by - ny * rad); c.closePath(); c.clip();
  c.strokeStyle = '#7d8594'; c.lineWidth = 2;
  c.beginPath();
  const off = (spin * 18) % 6;
  for (let s = -6 + off; s < len; s += 6) {
    const px = bx + dx * s, py = by + dy * s;
    c.moveTo(px + nx * rad, py + ny * rad); c.lineTo(px + dx * 4 - nx * rad, py + dy * 4 - ny * rad);
  }
  c.stroke();
  c.restore();
}

// Bohrkopf; steht ein Fels davor, steckt die vordere Hälfte der Spitze im Stein
function drillBit(c, m, x0, y0, dx, dy, len, spin) {
  const inRock = m.id != null && isRock(m.tx + DX[m.dir], m.ty + DY[m.dir]) && dy <= 0;
  if (!inRock) { drawBit(c, x0, y0, dx, dy, len, 7, spin); return; }
  const cut = 8 + (len - 8) * 0.6;                   // Futter + gut die Hälfte des Kegels sichtbar
  const ex = x0 + dx * cut, ey = y0 + dy * cut;      // Eintrittsstelle = Mitte des Bohrlochs
  // erst das Bohrloch im Fels, dann die Spitze darüber – bis zur Mitte des Lochs sichtbar
  c.fillStyle = 'rgba(40,38,34,0.55)';
  c.beginPath();
  if (dx) c.ellipse(ex, ey, 3, 8, 0, 0, Math.PI * 2); else c.ellipse(ex, ey, 8, 3, 0, 0, Math.PI * 2);
  c.fill();
  c.save();
  c.beginPath();
  if (dx > 0) c.rect(x0 - 20, y0 - 20, cut + 20, 40);
  else if (dx < 0) c.rect(x0 - cut, y0 - 20, cut + 20, 40);
  else c.rect(x0 - 20, y0 - cut, 40, cut + 20);
  c.clip();
  drawBit(c, x0, y0, dx, dy, len, 7, spin);
  c.restore();
}
function drawDrill(c, m) {
  const X = m.tx * T, Y = m.ty * T, cx = X + T / 2;
  const busy = !!m.busy, shake = busy ? Math.sin(time * 70) * 0.6 : 0;
  const col = '#e0a03c';
  const spin = busy ? time : 0;
  const bitY = Y + 29;                    // Bohrachse unten an der Vorderseite
  shadow(c, cx, Y + 40, 22, 6);
  if (m.dir === 1) drillBit(c, m, cx + shake, Y + 6, 0, -1, 22, spin);        // nach hinten
  const bx = cx - 17 + shake;
  if (m.radio) drawRadio(c, bx + 4, Y + 4, 18, m);   // Funkmodul: hinten links auf dem Rand
  // Gefäss: Wanne mit offenem Rand oben
  rrect(c, bx, Y + 2, 34, 38, 7, shade(col, -0.28));          // Vorderseite
  rrect(c, bx, Y + 2, 34, 17, 7, col);                         // Rand oben
  rrect(c, bx + 4, Y + 5, 26, 11, 5, '#6b4a1e');               // Öffnung
  rrect(c, bx + 4, Y + 5, 26, 4, [5, 5, 0, 0], '#4f3514');     // Innenschatten
  const st = m.id != null ? items[key(m.tx, m.ty)] : null;
  if (st && st.length) drawStone(c, cx + 1 + shake, Y + 15, 1.05);
  // vordere Lippe überdeckt den Stein unten → er liegt drin
  rrect(c, bx + 2, Y + 14, 30, 5, [0, 0, 5, 5], col);
  c.fillStyle = 'rgba(255,255,255,0.22)'; c.fillRect(bx + 6, Y + 3, 22, 1.6);
  // Steckdose für das Stromkabel (hinten rechts auf dem Rand)
  rrect(c, cx + 10.5 + shake, Y + 1, 7, 6, 2, '#3b4250');
  circle(c, cx + 14 + shake, Y + 4, 1.6, '#c8d4e0');
  // Warnstreifen unten
  c.save(); c.beginPath(); c.roundRect(bx, Y + 34, 34, 6, [0, 0, 7, 7]); c.clip();
  for (let i = -2; i < 8; i++) poly(c, [bx + i * 7, Y + 40, bx + i * 7 + 4, Y + 34, bx + i * 7 + 8, Y + 34, bx + i * 7 + 4, Y + 40], '#33343a');
  c.restore();
  // Motor-Lämpchen vorne
  circle(c, cx + shake, Y + 25, 2.2, m.broken ? (Math.sin(time * 12) > 0 ? '#ff5d5d' : '#7a2a2a') : busy ? (Math.sin(time * 10) > 0 ? '#7cf2a0' : '#3e8a55') : avail(m) > 0 ? '#3e8a55' : '#ff6b5d');
  // Kurbel unten an der Seite (gegenüber vom Bohrkopf)
  const left = m.dir !== 2, hx = left ? bx - 1 : bx + 35, hy = Y + 29;
  const ca = m.crank, kx = hx + (left ? -1 : 1) * (5 + Math.abs(Math.cos(ca)) * 3), ky = hy + Math.sin(ca) * 6;
  rrect(c, left ? hx - 3 : hx - 1, hy - 4, 4, 8, 2, '#4a5263');
  c.strokeStyle = '#4a5263'; c.lineWidth = 2.6; c.lineCap = 'round';
  c.beginPath(); c.moveTo(hx + (left ? -2 : 2), hy); c.lineTo(kx, ky); c.stroke();
  rrect(c, kx - 2.5, ky - 3.5, 5, 7, 2, '#c4603f');
  // Bohrkopf
  if (m.dir === 0) drillBit(c, m, bx + 34, bitY, 1, 0, 17, spin);
  if (m.dir === 2) drillBit(c, m, bx, bitY, -1, 0, 17, spin);
  if (m.dir === 3) drillBit(c, m, cx + shake, Y + 36, 0, 1, 22, spin);
}

/* Fliessband: flach am Boden, schmales Band mit Querrillen, die sich in Laufrichtung bewegen */
const BELT_Y = 22;   // Mitte des Bands in der Kachel (3 px Rahmen darunter → wirkt mittig)
// Kurve: kommt das Band von der Seite (nicht von hinten), läuft es im Viertelkreis um die gemeinsame Ecke
// Seiten, von denen andere Bänder in dieses hinein liefern
function beltFeeders(m) {
  if (m.id == null) return [];
  const out = [];
  for (let d = 0; d < 4; d++) { const o = machineAt(m.tx + DX[d], m.ty + DY[d]); if (o && o !== m && o.type === 'belt' && beltNext(o) === m) out.push(o); }
  return out;
}
function beltInputs(m) { return beltFeeders(m).map(o => (o.dir + 2) % 4); }
// Abzweigung (T- oder Kreuzstück): von zwei oder mehr Seiten wird angeliefert
function beltJunction(m) {
  const ins = beltInputs(m);
  return ins.length >= 2 ? [...new Set(ins)] : null;
}
function beltCurve(m) {
  if (m.id == null) return null;
  const feeders = beltFeeders(m);
  if (feeders.length !== 1 || feeders[0].dir === m.dir) return null;
  const e = (feeders[0].dir + 2) % 4, d = m.dir;            // e = Seite, von der es hereinkommt
  const cx = m.tx * T + T / 2, cy = m.ty * T + BELT_Y;
  const ox = cx + (DX[e] + DX[d]) * T / 2, oy = cy + (DY[e] + DY[d]) * T / 2;   // Ecke = Kreismittelpunkt
  const a0 = Math.atan2(-DY[d], -DX[d]), a1 = Math.atan2(-DY[e], -DX[e]);   // Winkel Eingang, Ausgang
  let da = a1 - a0; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
  return { e, d, ox, oy, a0, da, r: T / 2 };
}
function beltPoint(m, p, side) {
  const j = beltJunction(m);
  if (j) {   // erst vom Eingang zur Mitte, dann zur Ausgangsseite
    const cx = m.tx * T + T / 2, cy = m.ty * T + BELT_Y;
    const e = side != null ? side : (j.includes((m.dir + 2) % 4) ? (m.dir + 2) % 4 : j[0]);
    const s = (p - 0.5) * T;
    return p >= 0.5 ? { x: cx + DX[m.dir] * s, y: cy + DY[m.dir] * s } : { x: cx - DX[e] * s, y: cy - DY[e] * s };
  }
  const k = beltCurve(m);
  if (k) { const a = k.a0 + k.da * p; return { x: k.ox + Math.cos(a) * k.r, y: k.oy + Math.sin(a) * k.r }; }
  const cx = m.tx * T + T / 2, cy = m.ty * T + BELT_Y, s = (p - 0.5) * T;
  return { x: cx + DX[m.dir] * s, y: cy + DY[m.dir] * s };
}
// Bandstück als Rechteck mit Rillen in Laufrichtung (flow = +1/−1 entlang der Achse)
function drawBand(c, x, y, w, h, horiz, flow, off, rad = 3) {
  c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(x + 1, y + 3, w, h);
  rrect(c, x, y + 3, w, h, rad, '#6b7383');
  rrect(c, x, y, w, h, rad, '#2f3540');
  c.save(); c.beginPath(); c.rect(x + 1, y + 2, w - 2, h - 4); c.clip();
  c.fillStyle = '#454c59';
  const o = off * flow;
  if (horiz) for (let k = -7 + o; k < w + 7; k += 7) c.fillRect(x + k, y + 2, 2.5, h - 4);
  else for (let k = -7 + o; k < h + 7; k += 7) c.fillRect(x + 2, y + k, w - 4, 2.5);
  c.restore();
  c.fillStyle = '#8b93a1';
  if (horiz) { c.fillRect(x, y, w, 1.5); c.fillRect(x, y + h - 1.5, w, 1.5); }
  else { c.fillRect(x, y, 1.5, h); c.fillRect(x + w - 1.5, y, 1.5, h); }
}
// T- oder Kreuzstück: der Ausgang ist ein normales (etwas verkürztes) Band,
// die seitlichen Zuläufe enden an seinem Rand
function drawBeltJunction(c, m, ins, W2) {
  const X = m.tx * T, Y = m.ty * T, cx = X + T / 2, cy = Y + BELT_Y;
  const d = m.dir, back = ins.includes((d + 2) % 4), off = ((m.off || 0) * T) % 7;
  const horiz = d % 2 === 0, flowOut = horiz ? DX[d] : DY[d];
  // seitliche Zuläufe: hinter dem Ausgang die oberen/linken, davor der untere (schliesst ohne Rand an)
  const side = s => {
    const fl = -(s % 2 === 0 ? DX[s] : DY[s]);           // fliesst zur Mitte
    const ao = (((m.aoff && m.aoff[s]) || 0) * T) % 7;   // läuft nur, wenn darauf etwas fährt
    if (s === 1) drawBand(c, cx - W2, Y, W2 * 2, cy - W2 - Y, false, fl, ao);
    if (s === 3) drawBand(c, cx - W2, cy + W2 - 1, W2 * 2, Y + T - (cy + W2 - 1), false, fl, ao, [0, 0, 3, 3]);
    if (s === 2) drawBand(c, X, cy - W2, cx - W2 - X, W2 * 2, true, fl, ao);
    if (s === 0) drawBand(c, cx + W2, cy - W2, X + T - (cx + W2), W2 * 2, true, fl, ao);
  };
  const sides = ins.filter(s => s !== (d + 2) % 4);
  for (const s of sides) if (s !== 3 || !horiz) side(s);
  // Ausgang: von der Rückseite (bzw. knapp hinter der Mitte) bis an den Rand
  const start = back ? 0 : T / 2 - W2 - 2;
  if (d === 0) drawBand(c, X + start, cy - W2, T - start, W2 * 2, true, flowOut, off);
  if (d === 2) drawBand(c, X, cy - W2, T - start, W2 * 2, true, flowOut, off);
  if (d === 1) drawBand(c, cx - W2, Y, W2 * 2, T - start, false, flowOut, off);
  if (d === 3) drawBand(c, cx - W2, Y + start, W2 * 2, T - start, false, flowOut, off);
  if (horiz && sides.includes(3)) side(3);
}
function drawBeltCurve(c, m, k, W2) {
  const ri = k.r - W2, ro = k.r + W2, a0 = k.a0, a1 = k.a0 + k.da, ccw = k.da < 0;
  const ring = (dy, rIn, rOut) => {
    c.beginPath(); c.arc(k.ox, k.oy + dy, rOut, a0, a1, ccw); c.arc(k.ox, k.oy + dy, rIn, a1, a0, !ccw); c.closePath();
  };
  c.fillStyle = 'rgba(0,0,0,0.12)'; ring(3, ri, ro); c.fill();
  c.fillStyle = '#6b7383'; ring(3, ri, ro); c.fill();       // Rahmen
  c.fillStyle = '#2f3540'; ring(0, ri, ro); c.fill();       // Band
  c.save(); ring(0, ri + 2, ro - 2); c.clip();
  c.strokeStyle = '#454c59'; c.lineWidth = 2.5;
  const step = 7 / k.r, sh = (((m.off || 0) * T) % 7) / k.r;
  c.beginPath();
  for (let t = -step; t < Math.abs(k.da) + step; t += step) {
    const a = a0 + Math.sign(k.da) * (t + sh);
    c.moveTo(k.ox + Math.cos(a) * ri, k.oy + Math.sin(a) * ri); c.lineTo(k.ox + Math.cos(a) * ro, k.oy + Math.sin(a) * ro);
  }
  c.stroke(); c.restore();
  c.strokeStyle = '#8b93a1'; c.lineWidth = 1.5;
  for (const r of [ri + 0.75, ro - 0.75]) { c.beginPath(); c.arc(k.ox, k.oy, r, a0, a1, ccw); c.stroke(); }
}
function drawBelt(c, m) {
  const X = m.tx * T, Y = m.ty * T, horiz = m.dir % 2 === 0;
  const off = ((m.off || 0) * T) % 7, sgn = m.dir === 0 || m.dir === 3 ? 1 : -1;
  const real = m.id != null;
  const nb = (d) => { if (!real) return false; const o = machineAt(m.tx + DX[d], m.ty + DY[d]); return !!(o && o.type === 'belt'); };
  const W2 = BELT_HALF;   // halbe Bandbreite
  const k = beltCurve(m), jn = !k && beltJunction(m);
  if (jn) drawBeltJunction(c, m, jn, W2);
  else if (k) drawBeltCurve(c, m, k, W2);
  else if (horiz) {
    const l = nb(2) ? 0 : 4, r = nb(0) ? 0 : 4, y0 = Y + BELT_Y - W2;
    c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(X + l, y0 + 3, T - l - r, W2 * 2);                // Schatten
    rrect(c, X + l, y0, T - l - r, W2 * 2 + 3, 4, '#6b7383');                                       // Rahmen (nur 3 px hoch)
    rrect(c, X + l, y0, T - l - r, W2 * 2, 4, '#2f3540');                                           // Band
    c.save(); c.beginPath(); c.rect(X + l + 1, y0 + 2, T - l - r - 2, W2 * 2 - 4); c.clip();
    c.fillStyle = '#454c59';
    for (let x = -7 + off * sgn; x < T + 7; x += 7) c.fillRect(X + x, y0 + 2, 2.5, W2 * 2 - 4);
    c.restore();
    c.fillStyle = '#8b93a1'; c.fillRect(X + l, y0, T - l - r, 1.5); c.fillRect(X + l, y0 + W2 * 2 - 1.5, T - l - r, 1.5);
  } else {
    const t = nb(1) ? 0 : 4, b = nb(3) ? 0 : 4, x0 = X + T / 2 - W2;
    c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(x0 + 2, Y + t + 3, W2 * 2, T - t - b);
    rrect(c, x0, Y + t, W2 * 2, T - t - b + (b ? 3 : 0), 4, '#6b7383');
    rrect(c, x0, Y + t, W2 * 2, T - t - b, 4, '#2f3540');
    c.save(); c.beginPath(); c.rect(x0 + 2, Y + t + 1, W2 * 2 - 4, T - t - b - 2); c.clip();
    c.fillStyle = '#454c59';
    for (let y = -7 + off * sgn; y < T + 7; y += 7) c.fillRect(x0 + 2, Y + y, W2 * 2 - 4, 2.5);
    c.restore();
    c.fillStyle = '#8b93a1'; c.fillRect(x0, Y + t, 1.5, T - t - b); c.fillRect(x0 + W2 * 2 - 1.5, Y + t, 1.5, T - t - b);
  }
  // Pfeil in Laufrichtung
  const p = jn ? beltPoint(m, 0.75) : beltPoint(m, 0.5);
  let dx = DX[m.dir], dy = DY[m.dir];
  if (k) { const fd = (k.e + 2) % 4; dx = (DX[fd] + DX[m.dir]) / Math.SQRT2; dy = (DY[fd] + DY[m.dir]) / Math.SQRT2; }
  c.strokeStyle = 'rgba(255,213,79,0.75)'; c.lineWidth = 2.4; c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(p.x - dx * 3 - dy * 5, p.y - dy * 3 + dx * 5);   // Winkel mit Spitze in Laufrichtung
  c.lineTo(p.x + dx * 3, p.y + dy * 3);
  c.lineTo(p.x - dx * 3 + dy * 5, p.y - dy * 3 - dx * 5);
  c.stroke();
}
// Steckdose dort, wo ein Kabel am Band ankommt
function drawBeltPlugs(c, m) {
  for (const cb of cables) {
    if (cb.a !== m.id && cb.b !== m.id) continue;
    const o = byId(cb.a === m.id ? cb.b : cb.a);
    if (!o) continue;
    const q = plugPoint(m, o);
    rrect(c, q.x - 3.5, q.y - 3.5, 7, 7, 2, '#3b4250');
    circle(c, q.x, q.y, 1.6, '#c8d4e0');
  }
}
// Objekte auf dem Band – erst nach allen Bändern zeichnen, damit sie am Übergang nie verdeckt werden
function drawBeltItems(c, m) {
  const st = items[key(m.tx, m.ty)];
  if (!st || !st.length) return;
  beltSync(m);
  for (let i = st.length - 1; i >= 0; i--) { const q = pileSpot(m.tx, m.ty, i); shadow(c, q.x, q.y + 1, 6, 2); drawItem(c, q.x, q.y, 1, st[i]); }
}

/* Greifarm: Sockel im normalen Durchgang, Ausleger + Greifer obenauf */
const ARM_H = 34, ARM_R = T;
function armGeo(m) {
  const cx = m.tx * T + T / 2, gy = m.ty * T + 28;
  const tgx = cx + Math.cos(m.ang) * ARM_R, tgy = gy - Math.sin(m.ang) * ARM_R;
  return { cx, gy, px: cx, py: gy - ARM_H, tx: tgx, ty: tgy - ARM_H, ggy: tgy };
}
function drawArmBase(c, m) {
  const g = armGeo(m), col = '#8fa3b8';
  shadow(c, g.cx, g.gy + 6, 20, 7);
  if (m.radio) { rrect(c, g.cx - 15, g.gy - 9, 6, 5, 1.5, '#4a5263'); drawRadio(c, g.cx - 12, g.gy - 8, 22, m); }   // hinten links
  ellipse(c, g.cx, g.gy + 4, 17, 9, '#3b4250');
  c.fillStyle = '#3b4250'; c.fillRect(g.cx - 17, g.gy - 3, 34, 7);
  ellipse(c, g.cx, g.gy - 3, 17, 9, '#5d6676');
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; circle(c, g.cx + Math.cos(a) * 12, g.gy - 3 + Math.sin(a) * 6, 1.6, '#8b93a1'); }
  rrect(c, g.cx - 6, g.py, 12, g.gy - 3 - g.py, 4, shade(col, -0.2));
  c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(g.cx - 4, g.py + 4, 2, g.gy - 10 - g.py);
  drawArmHead(c, m, g);
}
function drawArmTop(c, m) {
  const g = armGeo(m), col = '#8fa3b8';
  const boom = () => {
    c.lineCap = 'round';
    c.strokeStyle = shade(col, -0.3); c.lineWidth = 9;
    c.beginPath(); c.moveTo(g.px, g.py); c.lineTo(g.tx, g.ty); c.stroke();
    c.strokeStyle = col; c.lineWidth = 6;
    c.beginPath(); c.moveTo(g.px, g.py - 1); c.lineTo(g.tx, g.ty - 1); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(g.px, g.py - 3); c.lineTo(g.tx, g.ty - 3); c.stroke();
  };
  const cy = g.ty + 6 + (m.drop || 0);
  const claw = () => {   // Seil + Greifer
    c.lineCap = 'round';
    c.strokeStyle = '#4a5263'; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(g.tx, g.ty); c.lineTo(g.tx, cy); c.stroke();
    if (m.held) drawItem(c, g.tx, cy + 11, 0.95, m.held);
    const sp = m.closed ? (m.held ? 6.5 : 2.5) : 8;
    rrect(c, g.tx - 6, cy - 2, 12, 5, 2, '#4a5263');
    c.strokeStyle = '#4a5263'; c.lineWidth = 2.4;
    c.beginPath();
    c.moveTo(g.tx - 4, cy + 2); c.lineTo(g.tx - sp, cy + 8); c.lineTo(g.tx - sp + 2, cy + 12);
    c.moveTo(g.tx + 4, cy + 2); c.lineTo(g.tx + sp, cy + 8); c.lineTo(g.tx + sp - 2, cy + 12);
    c.stroke();
  };
  // zeigt der Kran nach hinten (oben), hängt der Greifer hinter dem Ausleger
  if (Math.sin(m.ang) > 0.3) { claw(); boom(); }
  else { boom(); claw(); }
  rrect(c, g.tx - 5, g.ty - 5, 10, 8, 3, shade(col, -0.35));   // Laufkatze am Ende
  drawArmHead(c, m, g);
}
function drawArmHead(c, m, g) {
  const col = '#8fa3b8';
  ellipse(c, g.px, g.py + 2, 10, 6, shade(col, -0.25));
  ellipse(c, g.px, g.py - 1, 10, 6, shade(col, 0.15));
  const run = !!(m.run || m.act);
  circle(c, g.px, g.py - 1, 2.4, m.broken ? (Math.sin(time * 12) > 0 ? '#ff5d5d' : '#7a2a2a') : m.pend ? '#ffb14a' : run ? (Math.sin(time * 8) > 0 ? '#7cf2a0' : '#3e8a55') : '#6aa8ff');
}
function ghostOf(type, tx, ty, dir) {
  if (type === 'drill') return { type, tx, ty, dir, energy: 0, prog: 0, crank: 0 };
  if (type === 'chest') return { type, tx, ty, dir, open: 0 };
  if (type === 'mast') return { type, tx, ty, dir };
  if (type === 'gen') return { type, tx, ty, dir, spin: 0, glow: 0 };
  if (type === 'diesel') return { type, tx, ty, dir, on: false, fuel: DIESEL_CAP };
  if (type === 'bat') return { type, tx, ty, dir, energy: BAT_CAP * 0.6 };
  if (type === 'horn') return { type, tx, ty, dir, energy: 0, blow: 0 };
  if (type === 'belt') return { type, tx, ty, dir, energy: 0, bp: [], bs: [], off: 0 };
  if (type === 'meter') return { type, tx, ty, dir, energy: 0 };
  if (type === 'switch') return { type, tx, ty, dir, energy: 0 };
  if (type === 'depot') return { type, tx, ty, dir };
  if (type === 'collector') return { type, tx, ty, dir, got: 0 };
  if (type === 'saw' || type === 'charge') return { type, tx, ty, dir, energy: 0, prog: 0 };
  if (type === 'robot') return { type, tx, ty, dir, energy: 0, held: null, crank: 0 };
  if (type === 'sign') return { type, tx, ty, dir, short: '', long: '' };
  return { type, tx, ty, dir, ang: dir * Math.PI / 2, drop: 0, closed: false, held: null, energy: 0 };
}
/* Truhe (wie in misGame, etwas grösser) */
/* Antenne: Gittermast mit Stab und Signallampe */
function drawHorn(c, m) {
  const cx = m.tx * T + T / 2, y = m.ty * T + 40, on = m.blow > 0;
  shadow(c, cx, y, 15, 5);
  rrect(c, cx - 12, y - 9, 24, 10, 3, '#5d6676');           // Sockel
  rrect(c, cx - 12, y - 9, 24, 4, 2, '#7a8494');
  // Gittermast
  c.strokeStyle = '#8b93a1'; c.lineWidth = 2; c.lineCap = 'round';
  c.beginPath();
  c.moveTo(cx - 8, y - 8); c.lineTo(cx - 2, y - 62);
  c.moveTo(cx + 8, y - 8); c.lineTo(cx + 2, y - 62);
  for (let i = 0; i < 5; i++) {
    const a = y - 8 - i * 11, b = a - 11, wa = 8 - i * 1.2, wb = 8 - (i + 1) * 1.2;
    c.moveTo(cx - wa, a); c.lineTo(cx + wb, b); c.moveTo(cx + wa, a); c.lineTo(cx - wb, b);
  }
  c.stroke();
  // Stab und Querstäbe
  c.strokeStyle = '#c8ced8'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(cx, y - 62); c.lineTo(cx, y - 82);
  c.moveTo(cx - 7, y - 70); c.lineTo(cx + 7, y - 70); c.moveTo(cx - 5, y - 76); c.lineTo(cx + 5, y - 76); c.stroke();
  // Lampe oben: blinkt ruhig, beim Senden hell
  if (on) { c.globalAlpha = 0.45; circle(c, cx, y - 84, 9, '#7fe3f5'); c.globalAlpha = 1; }
  circle(c, cx, y - 84, 3.2, on ? '#e8fbff' : (Math.sin(time * 3 + m.id) > 0.6 ? '#ff6b5d' : '#8a3a33'));
  // Funkbögen beim Senden
  if (on) {
    c.strokeStyle = `rgba(79,179,201,${m.blow / 0.7})`; c.lineWidth = 2;
    for (const r of [8, 14]) {
      c.beginPath(); c.arc(cx, y - 84, r, -0.7, 0.7); c.stroke();
      c.beginPath(); c.arc(cx, y - 84, r, Math.PI - 0.7, Math.PI + 0.7); c.stroke();
    }
  }
}
// Kiste: oben offen, die Steine liegen sichtbar drin, vorne ein Schild mit der Anzahl
const CRATE_SPOTS = [[-10, -22], [-2, -23], [6, -22], [12, -23], [-6, -26], [2, -27], [10, -26], [-12, -26], [-1, -30], [7, -30]];
function drawChest(c, m) {
  const x = m.tx * T + T / 2, y = m.ty * T + 40;
  const n = (m.id != null ? (items[key(m.tx, m.ty)] || []) : []).length;
  shadow(c, x, y, 21, 6);
  // Rahmen (Seiten + Rückwand) und Innenraum
  rrect(c, x - 20, y - 34, 40, 22, 3, '#c79a5e');
  rrect(c, x - 17, y - 32, 34, 20, 2, '#4a3220');
  c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(x - 17, y - 32, 34, 3);           // Schatten der Rückwand
  const its = m.id != null ? (items[key(m.tx, m.ty)] || []) : [];
  const pts = CRATE_SPOTS.slice(0, Math.min(n, CRATE_SPOTS.length)).map((p, i) => [p[0], p[1], its[i]]).sort((a, b) => a[1] - b[1]);   // hinten zuerst
  for (const [dx, dy, it] of pts) drawItem(c, x + dx, y + dy + 6, 0.75, it);
  // niedrige Vorderwand (vorne tief ausgeschnitten, damit man den Inhalt sieht)
  rrect(c, x - 20, y - 12, 40, 12, [1, 1, 4, 4], '#a4723f');
  c.fillStyle = '#8a5d33'; c.fillRect(x - 20, y - 6, 40, 1.5);
  c.fillStyle = '#7d5530'; c.fillRect(x - 20, y - 20, 4, 20); c.fillRect(x + 16, y - 20, 4, 20);   // Eckpfosten
  c.fillStyle = 'rgba(255,255,255,0.15)'; c.fillRect(x - 16, y - 12, 32, 1.5);
}
/* Sägewerk: Werkbank mit Kreissäge, die Stämme liegen obenauf */
function drawSaw(c, m) {
  const x = m.tx * T + T / 2, y = m.ty * T + 40;
  const its = m.id != null ? (items[key(m.tx, m.ty)] || []) : [];
  shadow(c, x, y, 22, 6);
  c.fillStyle = '#6e4a2a'; c.fillRect(x - 19, y - 14, 4, 14); c.fillRect(x + 15, y - 14, 4, 14);   // Beine
  // Kreissäge hinten rechts
  const sx = x + 11, sy = y - 27, a = time * (m.act && m.act.act === 'saw' ? 25 : 0);
  c.fillStyle = '#c8ced8'; c.beginPath();
  for (let i = 0; i < 16; i++) { const r = i % 2 ? 7 : 9.5, t = a + i * Math.PI / 8; c.lineTo(sx + Math.cos(t) * r, sy + Math.sin(t) * r); }
  c.closePath(); c.fill();
  circle(c, sx, sy, 2.4, '#4a5263');
  rrect(c, x - 21, y - 22, 42, 8, 2, '#c79a5e');               // Tischplatte
  rrect(c, x - 21, y - 15, 42, 7, [0, 0, 2, 2], '#a4723f');     // Vorderkante
  c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(x - 19, y - 21, 38, 1.5);
  const logs = its.filter(i => i === 'log').length, planks = its.filter(i => i === 'plank').length, f = m.prog || 0;
  if (logs) {   // Stamm auf dem Tisch – beim Sägen fährt er in die Säge
    c.save(); c.beginPath(); c.rect(x - 30, y - 40, 30 + 12 - f * 2, 40); c.clip();
    drawLog(c, x - 4 + f * 10, y - 18, 0.95); c.restore();
  }
  for (let i = 0; i < planks; i++) drawPlank(c, x - 12 + (i % 2) * 2, y - 2 - i * 3, 0.75);   // Bretter vorne gestapelt
  if (m.act && m.act.act === 'saw') workBarAt(c, x, y - 52, f, '#7cf2a0');
  if (m.radio) drawRadio(c, x - 17, y - 22, 14, m);
}
/* Sammler: offene Wanne – Steine fallen hinein und verschwinden; vorne ein Zähler (Anzahl + Stein) */
function drawCollector(c, m) {
  const x = m.tx * T + T / 2, y = m.ty * T + 40, f = clamp((m.got || 0) / colGoal(m), 0, 1), done = f >= 1;
  shadow(c, x, y, 23, 6);
  rrect(c, x - 21, y - 30, 42, 30, 6, '#566779');                    // Wanne
  rrect(c, x - 21, y - 30, 42, 9, [6, 6, 0, 0], '#6f849b');
  c.fillStyle = 'rgba(255,255,255,0.16)'; c.fillRect(x - 17, y - 28, 34, 2);
  ellipse(c, x, y - 28, 17, 5, '#262e38');                           // Öffnung
  if (m.flash > 0) { c.globalAlpha = m.flash; ellipse(c, x, y - 29, 19, 7, '#fff3a8'); c.globalAlpha = 1; }
  // Zähler vorne: wie viele drin sind, mit einem Stein als Symbol – die Steine selbst verschwinden in der Wanne
  const vis = Math.min(m.vis ?? m.got ?? 0, m.got || 0);
  rrect(c, x - 19, y - 18, 38, 12, 3, '#1f2730');
  if (f > 0) rrect(c, x - 18, y - 17, Math.max(3, 36 * f), 10, 2.5, done ? 'rgba(255,213,79,0.6)' : 'rgba(124,242,160,0.35)');
  c.font = '800 7px system-ui, sans-serif'; c.textAlign = 'right'; c.textBaseline = 'middle'; c.fillStyle = '#eaf7ee';
  c.font = '800 8px system-ui, sans-serif';
  c.fillText(String(vis), x + 4, y - 11.6);
  drawStone(c, x + 10, y - 9.6, 0.62);
  if (done) {                                                         // Fähnchen: geschafft
    c.fillStyle = '#4a5263'; c.fillRect(x + 15, y - 50, 2, 22);
    poly(c, [x + 17, y - 50, x + 29, y - 46, x + 17, y - 42], '#e5484d');
  }
}
/* Modul am Boden (Funkmodul / kleine Batterie): leuchtet leicht, damit man es findet */
function drawLoot(c, l) {
  const x = l.tx * T + T / 2, y = l.ty * T + T * 0.66, b = Math.sin(time * 3 + l.tx * 1.7) * 1.5, yy = y + b;
  shadow(c, x, y + 3, 9, 3);
  c.globalAlpha = 0.28 + 0.14 * Math.sin(time * 4 + l.ty); circle(c, x, yy - 6, 13, '#fff3a8'); c.globalAlpha = 1;
  drawModule(c, x, yy, l.k, l.e);
}
// Modul (Batterie, Funkmodul, Advanced-Chip) – x/yy = unten in der Mitte
function drawModule(c, x, yy, k, e = 0) {
  const l = { k, e };
  if (l.k === 'adv') {                         // kleine Platine mit Chip und Kontakten
    rrect(c, x - 9, yy - 14, 18, 14, 2.5, '#2f7a4f');
    c.fillStyle = '#e6c15a'; for (let i = 0; i < 4; i++) c.fillRect(x - 7 + i * 4, yy - 2, 2, 3);
    rrect(c, x - 5, yy - 11, 10, 8, 1.5, '#1f2730');
    circle(c, x, yy - 7, 1.6, '#7cf2a0');
  } else if (l.k === 'radio') {
    rrect(c, x - 8, yy - 9, 16, 10, 3, '#4a5263');
    rrect(c, x - 6, yy - 7, 7, 4, 1.5, '#7cf2a0');
    c.strokeStyle = '#4a5263'; c.lineWidth = 1.6; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x + 4, yy - 9); c.lineTo(x + 4, yy - 20); c.stroke();
    circle(c, x + 4, yy - 21, 2.4, '#c4603f');
  } else {
    rrect(c, x - 6, yy - 15, 12, 16, 3, '#2f3742');
    rrect(c, x - 2.5, yy - 18, 5, 3, 1, '#c4603f');
    const f = clamp((l.e || 0) / CELL_CAP, 0, 1);
    rrect(c, x - 4, yy - 12, 8, 10, 1.5, 'rgba(255,255,255,0.12)');
    if (f > 0) rrect(c, x - 4, yy - 2 - 10 * f, 8, 10 * f, 1.5, f < 0.25 ? '#ffb14a' : '#7cf2a0');
  }
}
/* Zwischenlager: Holzgestell am Boden, Stämme liegen gestapelt */
const DEPOT_SPOTS = [[-8, -6], [6, -6], [-1, -12], [-12, -12], [10, -12], [3, -18]];
function drawDepot(c, m) {
  const x = m.tx * T + T / 2, y = m.ty * T + 40;
  const n = m.id != null ? (items[key(m.tx, m.ty)] || []).length : 0;
  shadow(c, x, y, 22, 6);
  rrect(c, x - 21, y - 6, 42, 6, 2, '#a4723f');                     // Palette
  c.fillStyle = '#7d5530'; for (const dx of [-21, -2, 17]) c.fillRect(x + dx, y - 3, 4, 4);
  c.fillStyle = '#6e4a2a'; c.fillRect(x - 21, y - 26, 3, 22); c.fillRect(x + 18, y - 26, 3, 22);   // Pfosten
  for (let i = 0; i < Math.min(n, DEPOT_SPOTS.length); i++) drawLog(c, x + DEPOT_SPOTS[i][0], y + DEPOT_SPOTS[i][1], 0.9);
}
// Ladefeld vor der Ladestation: Platte mit Blitz, leuchtet beim Laden
function drawPad(c, m) {
  const p = padOf(m), x = p.x * T, y = p.y * T, on = m.charging > 0;
  if (!inMap(p.x, p.y)) return;
  c.save();
  if (m.disabled) c.filter = OFF_FILTER;
  rrect(c, x + 5, y + 7, T - 10, T - 12, 7, 'rgba(40,60,45,0.28)');
  rrect(c, x + 6, y + 6, T - 12, T - 13, 6, on ? '#5cc58a' : '#8fbfa1');
  c.strokeStyle = on ? 'rgba(255,240,140,0.95)' : 'rgba(255,255,255,0.55)'; c.lineWidth = 1.5; c.setLineDash([4, 3]);
  c.strokeRect(x + 9.5, y + 9.5, T - 19, T - 20); c.setLineDash([]);
  const cx = x + T / 2, cy = y + T / 2;
  poly(c, [cx + 2, cy - 9, cx - 6, cy + 1, cx - 0.5, cy + 1, cx - 3, cy + 9, cx + 6, cy - 2, cx + 0.5, cy - 2], on ? '#ffe066' : 'rgba(255,255,255,0.8)');
  // Verbindung zur Säule
  c.fillStyle = 'rgba(60,70,80,0.5)';
  const sx = m.tx * T + T / 2, sy = m.ty * T + T / 2;
  if (DX[m.dir]) c.fillRect(Math.min(sx, cx) + 12, sy + 8, Math.abs(cx - sx) - 24, 3); else c.fillRect(sx - 1.5, Math.min(sy, cy) + 14, 3, Math.abs(cy - sy) - 22);
  c.restore();
}
/* Ladestation: grüne Säule mit Anzeige, Blitz leuchtet beim Laden */
function drawCharger(c, m) {
  const x = m.tx * T + T / 2, y = m.ty * T + 40, on = m.charging > 0, f = clamp((m.cell || 0) / CELL_CAP, 0, 1);
  shadow(c, x, y, 15, 5);
  rrect(c, x - 12, y - 8, 24, 9, 3, '#5d6676');
  rrect(c, x - 9, y - 46, 18, 40, 5, '#3f9a68');
  rrect(c, x - 9, y - 46, 18, 7, [5, 5, 0, 0], '#5cb884');
  rrect(c, x - 6, y - 36, 12, 16, 2, '#1f2730');
  rrect(c, x - 4, y - 22 - 12 * f, 8, 12 * f, 1, f < 0.25 ? '#ffb14a' : '#7cf2a0');   // Füllstand
  if (on) { c.globalAlpha = 0.4 + 0.3 * Math.sin(time * 14); circle(c, x, y - 50, 8, '#ffe066'); c.globalAlpha = 1; }
  poly(c, [x + 1, y - 56, x - 4, y - 49, x - 0.5, y - 49, x - 2, y - 44, x + 4, y - 51, x + 0.5, y - 51], on ? '#ffe066' : '#c9d6cf');
  c.strokeStyle = '#2b2b33'; c.lineWidth = 2.4; c.lineCap = 'round';                    // Ladekabel an der Seite
  c.beginPath(); c.moveTo(x + 9, y - 30); c.quadraticCurveTo(x + 16, y - 22, x + 13, y - 12); c.stroke();
  rrect(c, x + 10, y - 13, 6, 5, 1.5, '#4a5263');
}
/* Baumroboter: Raupenfahrzeug mit Federwerk und Sägearm in Fahrtrichtung */
function drawRobot(c, m) {
  const p = mpx(m), x = p.x + T / 2, y = p.y + 40, col = '#d99a3b';
  const moving = !!m.walk, chop = !!(m.act && m.act.act === 'chop');
  const dx = DX[m.dir], dy = DY[m.dir];
  shadow(c, x, y + 1, 18, 5);
  const arm = () => {   // Sägearm mit kleiner Kreissäge
    const ax = x + dx * 17, ay = y - 16 + dy * 8;
    c.strokeStyle = '#4a5263'; c.lineWidth = 3.4; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x + dx * 6, y - 18); c.lineTo(ax, ay); c.stroke();
    const a = chop ? time * 30 : 0;
    c.fillStyle = '#c8ced8'; c.beginPath();
    for (let i = 0; i < 12; i++) { const r = i % 2 ? 4 : 6, t = a + i * Math.PI / 6; c.lineTo(ax + Math.cos(t) * r, ay + Math.sin(t) * r); }
    c.closePath(); c.fill(); circle(c, ax, ay, 1.6, '#4a5263');
  };
  if (dy < 0) arm();
  rrect(c, x - 17, y - 10, 34, 10, 4, '#3b4250');                       // Raupen
  const off = moving ? (time * 20) % 7 : 0;
  for (const wx of [-11, -4, 3, 10]) circle(c, x + wx + off * 0.25 * (dx || 1), y - 5, 2.4, '#5d6676');
  rrect(c, x - 14, y - 27, 28, 18, 5, shade(col, -0.2));                 // Körper
  rrect(c, x - 14, y - 27, 28, 8, [5, 5, 0, 0], col);
  rrect(c, x - 8, y - 20, 16, 6, 2, '#2f3742');                          // Fenster
  // Federwerk: Kurbel an der Seite dreht sich beim Aufziehen
  const ca = m.crank || 0;
  c.strokeStyle = '#4a5263'; c.lineWidth = 2; c.beginPath(); c.moveTo(x - 15, y - 16); c.lineTo(x - 15 + Math.cos(ca) * 5, y - 16 + Math.sin(ca) * 5); c.stroke();
  circle(c, x - 15, y - 16, 2, '#4a5263');
  if (dy >= 0) arm();
  if (m.held) drawItem(c, x, y - 26, 1.05, m.held);
  if (m.radio) drawRadio(c, x + 11, y - 27, 13, m);
  const run = !!(m.run || m.act);
  circle(c, x - 9, y - 29, 2.4, m.broken ? (Math.sin(time * 12) > 0 ? '#ff5d5d' : '#7a2a2a') : m.pend || m.nopower ? '#ffb14a' : run ? (Math.sin(time * 8) > 0 ? '#7cf2a0' : '#3e8a55') : '#6aa8ff');
  if (m.charging > 0) { c.globalAlpha = 0.5 + 0.4 * Math.sin(time * 16); c.font = '800 11px system-ui, sans-serif'; c.textAlign = 'center'; c.fillStyle = '#ffd400'; c.fillText('⚡', x + 2, y - 34); c.globalAlpha = 1; }
}
const OFF_FILTER = 'grayscale(1) brightness(0.88)';
function drawMachine(c, m, whole) {
  if (m.disabled) { c.save(); c.filter = OFF_FILTER; drawMachine0(c, m, whole); c.restore(); return; }
  drawMachine0(c, m, whole);
}
function drawMachine0(c, m, whole) {
  if (m.type === 'chest') drawChest(c, m);
  else if (m.type === 'mast') drawMast(c, m);
  else if (m.type === 'gen') drawGen(c, m);
  else if (m.type === 'diesel') drawDiesel(c, m);
  else if (m.type === 'source') drawSource(c, m);
  else if (m.type === 'meter') drawMeter(c, m);
  else if (m.type === 'switch') drawSwitch(c, m);
  else if (m.type === 'bat') drawBat(c, m);
  else if (m.type === 'horn') drawHorn(c, m);
  else if (m.type === 'drill') drawDrill(c, m);
  else if (m.type === 'belt') drawBelt(c, m);
  else if (m.type === 'saw') drawSaw(c, m);
  else if (m.type === 'depot') drawDepot(c, m);
  else if (m.type === 'collector') drawCollector(c, m);
  else if (m.type === 'robot') drawRobot(c, m);
  else if (m.type === 'charge') drawCharger(c, m);
  else if (m.type === 'sign') drawSign(c, m);
  else { drawArmBase(c, m); if (whole) drawArmTop(c, m); }
}

/* Tafel: Holzbrett auf zwei Pfosten, darauf der kurze Text (der lange erscheint mit E) */
function drawSign(c, m) {
  if (!signSealed(m)) { drawSign0(c, m); return; }
  c.save(); c.globalAlpha = 0.5; drawSign0(c, m); c.restore();
  const x = m.tx * T + T / 2, y = m.ty * T + 40;
  c.save(); c.fillStyle = 'rgba(211,58,47,0.18)'; c.fillRect(x - 22, y - 46, 44, 28);
  c.strokeStyle = 'rgba(211,58,47,0.85)'; c.lineWidth = 3; c.lineCap = 'round';
  c.beginPath(); c.moveTo(x - 20, y - 20); c.lineTo(x + 20, y - 44); c.stroke(); c.restore();
}
function drawSign0(c, m) {
  const x = m.tx * T + T / 2, y = m.ty * T + 40;
  shadow(c, x, y + 1, 17, 4);
  rrect(c, x - 14, y - 22, 4, 23, 1.5, '#7a4e2c'); rrect(c, x + 10, y - 22, 4, 23, 1.5, '#7a4e2c');
  rrect(c, x - 22, y - 46, 44, 28, 4, '#5c3d22');
  rrect(c, x - 20, y - 44, 40, 24, 3, '#ead6ac');
  const lines = String(m.short || '').split('\n').slice(0, 3);   // Leerschläge zählen mit (Breite → Schriftgrösse)
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (!lines.length) { c.fillStyle = 'rgba(92,61,34,0.35)'; c.fillRect(x - 12, y - 35, 24, 2); c.fillRect(x - 12, y - 29, 16, 2); return; }
  let fs = 10;
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#3b2a18';
  for (; fs > 5; fs -= 0.5) { c.font = `800 ${fs}px system-ui, sans-serif`; if (lines.every(l => c.measureText(l).width <= 36) && lines.length * fs * 1.1 <= 22) break; }
  const lh = fs * 1.1, y0 = y - 32 - (lines.length - 1) * lh / 2;
  lines.forEach((l, i) => c.fillText(l, x, y0 + i * lh, 37));
}
// Tafel lesen (E): der lange Text als Nachricht – ohne langen Text der kurze
function readSign(m) {
  if (signSealed(m)) { toast('🔒 Die Tafel ist versperrt'); return; }
  const txt = !richEmpty(m.long) ? m.long : (m.short || '').trim() ? asRich(m.short) : '';
  if (m.finish) { showLevelMsg('', txt || 'Level abschliessen?', { label: '🏁 Level abschliessen', stars: true, run: finishLevel }, { okLabel: 'Schliessen', align: m.align }); $('lvlMsg')._sign = m; return; }
  if (!txt) { toast('Auf der Tafel steht nichts'); return; }
  showLevelMsg('', txt, null, { align: m.align });
  $('lvlMsg')._sign = m;
}
// Tafel-Fenster schliessen (wegläuft oder neues Level) – andere Meldungen bleiben
function closeSign() { const el = $('lvlMsg'); if (el._sign && el._busy !== true) { el._sign = null; el.classList.add('hidden'); } }
function checkSign() {
  const m = $('lvlMsg')._sign; if (!m) return;
  if ($('lvlMsg').classList.contains('hidden')) { $('lvlMsg')._sign = null; return; }
  const f = playerFoot();
  if (!alive(m) || Math.hypot(f.x - (m.tx * T + T / 2), f.y - (m.ty * T + T / 2)) > 1.6 * T) closeSign();
}

/* Spieler: kleiner Roboter auf Raupen (wie der Roboter aus misGame) */
// kleine Antenne des Funkmoduls: Stab mit Kugel – leuchtet gelb beim Senden, grün beim Empfangen
function drawRadio(c, x, y, len, m) {
  c.strokeStyle = '#4a5263'; c.lineWidth = 1.6; c.lineCap = 'round';
  c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - len); c.stroke();
  const tx = m.blow > 0 ? 1 : 0, rx = !tx && m.heard > 0 ? 1 : 0;
  const glow = tx ? '#ffe066' : rx ? '#7cf2a0' : null;
  if (glow) { c.globalAlpha = 0.45 + 0.25 * Math.sin(time * 20); circle(c, x, y - len - 1, 7, glow); c.globalAlpha = 1; }
  circle(c, x, y - len - 1, 2.4, glow || '#c4603f');
}
// Thermometer über dem Dieselmotor: füllt sich von gelb über orange zu rot – je voller, desto bedrohlicher
const HEAT_COLS = [[245, 197, 66], [240, 140, 50], [229, 72, 77], [190, 20, 30]];
function heatColor(f) {
  const t = clamp(f, 0, 1) * (HEAT_COLS.length - 1), i = Math.min(HEAT_COLS.length - 2, Math.floor(t)), u = t - i;
  const c = HEAT_COLS[i].map((v, k) => Math.round(v + (HEAT_COLS[i + 1][k] - v) * u));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
function drawHeat(cx, cy, f) {
  f = clamp(f, 0, 1);
  const danger = f > 0.7, shake = danger ? Math.sin(time * 40) * (f - 0.7) * 5 : 0;
  const x = cx - 19 + shake, y = cy + Math.sin(time * 4) * 1.5, w = 40, h = 8, br = 7, col = heatColor(f);
  ctx.save();
  if (f > 0.4) {                                         // Glühen wird stärker und pulsiert schneller
    const p = 0.5 + 0.5 * Math.sin(time * (4 + f * 14));
    ctx.globalAlpha = (f - 0.4) * (0.5 + 0.5 * p); circle(ctx, x + w * f * 0.5, y, 14 + f * 10, col); ctx.globalAlpha = 1;
  }
  // Glas: Röhre + Kugel links, weisser Rand
  rrect(ctx, x - 2, y - h / 2 - 2, w + 4, h + 4, (h + 4) / 2, 'rgba(255,255,255,0.92)');
  circle(ctx, x, y, br + 2, 'rgba(255,255,255,0.92)');
  rrect(ctx, x, y - h / 2, w, h, h / 2, '#3b3f48');
  // Füllung
  const fw = Math.max(h, w * f);
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  HEAT_COLS.forEach((c, i) => g.addColorStop(i / (HEAT_COLS.length - 1), `rgb(${c})`));
  ctx.save(); ctx.beginPath(); ctx.rect(x, y - h / 2, fw, h); ctx.clip();
  rrect(ctx, x, y - h / 2, w, h, h / 2, g);
  ctx.restore();
  circle(ctx, x, y, br, col);
  ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillRect(x + 4, y - h / 2 + 1.5, Math.max(0, fw - 8), 1.5);   // Glanz
  circle(ctx, x - 2, y - 2, 2, 'rgba(255,255,255,0.6)');
  // Skalenstriche
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 1; i < 5; i++) ctx.fillRect(x + w * i / 5, y - h / 2 + 1, 1, h - 2);
  if (danger && Math.sin(time * 9) > -0.3) {             // Warnzeichen blinkt
    ctx.font = '800 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.strokeText('⚠', x + w + 12, y);
    ctx.fillStyle = '#d33a2f'; ctx.fillText('⚠', x + w + 12, y);
  }
  ctx.restore();
}
function drawPlayer(c) {
  const ft = frontTile(), fm = machineAt(ft.x, ft.y);
  const behind = faceDir() === 1 && (!fm || fm.type === 'belt') && ((items[key(ft.x, ft.y)] || []).length || fx.some(p => p.k === 'fly' && p.tx === ft.x && p.ty === ft.y));
  if (behind) { c.save(); c.globalAlpha = 0.55; drawPlayer0(c); c.restore(); return; }   // man sieht, was er dahinter ablegt
  drawPlayer0(c);
}
function drawPlayer0(c) {
  const x = player.x, y = player.y, col = '#4fb3c9';
  const dir = player.dir, bob = player.moving ? Math.sin(player.phase * 2) * 0.8 : 0;
  shadow(c, x, y, 15, 5);
  rrect(c, x - 13, y - 10, 26, 10, 4, '#3b4250');
  const off = player.moving ? (player.phase * 3) % 7 : 0;
  for (const wx of [-8, -1, 6]) circle(c, x + wx + off * 0.2, y - 5, 2.6, '#5d6676');
  const by = y - 9 + bob;
  const sw = player.moving ? Math.sin(player.phase) * 2 : player.work && keys.has('e') ? Math.sin(time * 14) * 3 : 0;   // haut/fällt: Arme schwingen
  rrect(c, x - 16, by - 18 + sw, 5, 13, 2.5, shade(col, -0.25));
  rrect(c, x + 11, by - 18 - sw, 5, 13, 2.5, shade(col, -0.25));
  rrect(c, x - 11, by - 22, 22, 22, 5, col);
  rrect(c, x - 7, by - 17, 14, 8, 2, '#2f3742');
  for (let i = 0; i < 3; i++) circle(c, x - 4 + i * 4, by - 13, 1.4, i === Math.floor(time * 3) % 3 ? '#7cf2a0' : '#56606e');
  const hy = by - 40;
  c.strokeStyle = '#4a5263'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, hy); c.lineTo(x, hy - 8); c.stroke();
  circle(c, x, hy - 9, 3, '#ffbf00');
  rrect(c, x - 12, hy, 24, 17, 6, shade(col, 0.18));
  rrect(c, x - 9, hy + 4, 18, 9, 4, '#1f2730');
  if (dir.y >= -0.4) {
    const ex = x + dir.x * 3;
    rrect(c, ex - 6, hy + 6.5, 4, 4, 1.5, '#6aa8ff');
    rrect(c, ex + 2, hy + 6.5, 4, 4, 1.5, '#6aa8ff');
  }
  if (player.carry && !player.carryHide) drawItem(c, x, by - 3, 0.95, player.carry);   // in den Händen vor dem Körper
}

/* Taste "E" wie in misGame */
function drawEKey(x, y, text = 'E', no = false) {   // no: geht nicht – rot durchgestrichen
  ctx.save();
  ctx.font = '800 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.strokeText(text, x, y);
  ctx.fillStyle = no ? '#c0392b' : '#3b4a33'; ctx.fillText(text, x, y);
  if (no) { ctx.lineCap = 'round'; ctx.lineWidth = 2.2; ctx.strokeStyle = '#d33a2f'; ctx.beginPath(); ctx.moveTo(x - 7, y + 6); ctx.lineTo(x + 7, y - 6); ctx.stroke(); }
  ctx.restore();
}
function label(text, x, y) {
  ctx.font = '700 11px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 12;
  rrect(ctx, x - w / 2, y - 9, w, 18, 9, 'rgba(255,253,247,0.9)');
  ctx.fillStyle = '#33402c'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
}

const BOARD_BG = '#3a4a34';           // Hintergrund rund um das Spielbrett
function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = BOARD_BG;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const z = cam.zoom;
  ctx.setTransform(DPR * z, 0, 0, DPR * z, DPR * (W / 2 - cam.x * z), DPR * (H / 2 - cam.y * z));
  const v0 = screenToWorld(0, 0), v1 = screenToWorld(W, H);
  const tx0 = Math.max(0, Math.floor(v0.x / T) - 1), ty0 = Math.max(0, Math.floor(v0.y / T) - 1);
  const tx1 = Math.min(MAP_W - 1, Math.floor(v1.x / T) + 1), ty1 = Math.min(MAP_H - 1, Math.floor(v1.y / T) + 2);

  if (boardAnim) { drawBoardAnim(tx0, ty0, tx1, ty1); return; }   // Level startet: erst nur die Kacheln
  drawGround(tx0, ty0, tx1, ty1);

  // Kachel unter der Maus
  const ht = ui.hoverTile;
  if (ht && (inMap(ht.x, ht.y) || (ui.edit && onBoard(ht.x, ht.y)))) {
    const held = ui.held != null && player.inv[ui.held];
    const bad = ui.edit ? !!editProblem(ht.x, ht.y) : ui.move ? moveProblem(ui.move, ht.x, ht.y) : held ? (ui.hover ? modProblem(ui.hover, held.k) : lootProblem(ht.x, ht.y)) : ui.tool && canPlace(ht.x, ht.y);
    if (ui.tool || ui.build || ui.move || held || ui.edit) {
      ctx.fillStyle = bad ? 'rgba(229,72,77,0.25)' : 'rgba(255,255,255,0.22)';
      ctx.fillRect(ht.x * T, ht.y * T, T, T);
      ctx.strokeStyle = bad ? 'rgba(229,72,77,0.8)' : 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2;
      ctx.strokeRect(ht.x * T + 1, ht.y * T + 1, T - 2, T - 2);
    }
  }
  const vBelts = machines.filter(m => m.type === 'belt' && m.tx >= tx0 - 1 && m.tx <= tx1 + 1 && m.ty >= ty0 - 1 && m.ty <= ty1 + 1);
  for (const m of machines) if (m.type === 'charge') drawPad(ctx, m);   // Ladefelder flach am Boden
  for (const m of vBelts) drawMachine(ctx, m, false);        // flach am Boden
  if (ui.showCables) for (const m of vBelts) drawBeltPlugs(ctx, m);
  for (const m of vBelts) drawBeltItems(ctx, m);
  if (ui.hover) {
    const m = ui.hover, hp = mpx(m);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
    ctx.strokeRect(hp.x + 2, hp.y + 2, T - 4, T - 4); ctx.setLineDash([]);
    if (m.type === 'arm') {   // Zielkachel des Greifarms
      const t = armTarget(m);
      ctx.fillStyle = 'rgba(106,168,255,0.22)'; ctx.fillRect(t.x * T + 4, t.y * T + 4, T - 8, T - 8);
    }
  }

  // Maschine im Editor: am Boden markieren (unter der Maschine)
  if (progArm && modalOpen()) {
    const m = progArm, t = armTarget(m);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,213,79,0.95)'; ctx.lineWidth = 2.5; ctx.setLineDash([7, 5]); ctx.lineDashOffset = -time * 20;
    ctx.strokeRect(m.tx * T + 2, m.ty * T + 2, T - 4, T - 4);
    ctx.restore();
    if (m.type === 'arm' || m.type === 'drill') { ctx.fillStyle = 'rgba(106,168,255,0.16)'; ctx.fillRect(t.x * T + 4, t.y * T + 4, T - 8, T - 8); }
  }
  // Funkreichweite der ausgewählten Station (nur mit Funkmodul)
  if (ui.popup && alive(ui.popup) && canRadio(ui.popup)) {
    const m = ui.popup, p = mpx(m), cx = p.x + T / 2, cy = p.y + T / 2, R = (sendRange(m) + 0.5) * T;
    ctx.save();
    ctx.fillStyle = 'rgba(79,179,201,0.08)'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(47,140,170,0.75)'; ctx.lineWidth = 2.5; ctx.setLineDash([10, 7]); ctx.lineDashOffset = -time * 12;
    ctx.stroke(); ctx.setLineDash([]);
    label(`📡 ${sendRange(m)} Felder`, cx, cy - R + 12);
    ctx.restore();
  }
  // Objekte nach y sortiert (3/4-Ansicht) – nur was im Bild ist
  const list = sceneList(tx0, ty0, tx1, ty1);
  const inView = (x, y) => x >= tx0 - 1 && x <= tx1 + 1 && y >= ty0 - 1 && y <= ty1 + 2;
  list.sort((a, b) => a.y - b.y);
  for (const o of list) o.d();
  if (ui.edit) {   // Level-Editor: fein gestrichelt, wie gross das Spielfeld höchstens ist (auch über Löcher hinweg)
    ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1; ctx.setLineDash([5, 5]);
    ctx.strokeRect(0.5, 0.5, MAP_W * T - 1, MAP_H * T - 1); ctx.restore();
  }
  if (ui.edit && levelInfo.start && inMap(levelInfo.start.x, levelInfo.start.y)) {   // Level-Editor: Startplatz von Robo
    const sx = levelInfo.start.x * T, sy = levelInfo.start.y * T;
    ctx.save(); ctx.strokeStyle = 'rgba(255,213,79,0.95)'; ctx.lineWidth = 2.5; ctx.setLineDash([6, 4]); ctx.lineDashOffset = -time * 15;
    ctx.strokeRect(sx + 3, sy + 3, T - 6, T - 6); ctx.restore();
    label('🤖 Start', sx + T / 2, sy - 6);
  }
  if (ui.edit) for (const m of machines) if (m.locked || m.progLock || m.finish || (m.type === 'collector' && m.unlock)) {   // Level-Editor: was gesperrt ist
    const x = m.tx * T + T / 2, y = m.ty * T + 6;
    ctx.font = '13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((m.locked ? '🔒' : '') + (m.progLock ? '🔏' : '') + (m.finish ? '🏁' : '') + (m.type === 'collector' && m.unlock ? '🔓' : ''), x, y);
  }

  drawCables();   // nur noch die Vorschau beim Kabelziehen

  // „➜ Punkt“: Weg-Vorschau zum Feld unter der Maus
  if (ui.pick && alive(ui.pick) && ht && inMap(ht.x, ht.y)) {
    const hold = ui.pickHold, pt = hold || ht;   // festgehalten: Kachel bleibt, die Maus gibt nur noch die Richtung
    const m = ui.pick, bad = pickProblem(m, pt.x, pt.y);
    const pd = hold ? holdDir(hold) : pickDir(mouse.wx, mouse.wy, ht.x, ht.y);
    m.pt = { x: pt.x, y: pt.y, d: pd };
    const r = bad ? null : pt.x === m.tx && pt.y === m.ty ? { path: [] } : robotPath(m, 'pt'), ok = !!r;
    ctx.fillStyle = ok ? 'rgba(255,255,255,0.25)' : 'rgba(229,72,77,0.25)'; ctx.fillRect(pt.x * T, pt.y * T, T, T);
    ctx.strokeStyle = ok ? 'rgba(255,255,255,0.9)' : 'rgba(229,72,77,0.8)'; ctx.lineWidth = 2; ctx.strokeRect(pt.x * T + 1, pt.y * T + 1, T - 2, T - 2);
    if (r) {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (const [x, y] of r.path) { ctx.beginPath(); ctx.arc(x * T + T / 2, y * T + T / 2, 3.5, 0, Math.PI * 2); ctx.fill(); }
      // Richtungspfeil in der Kachel
      ctx.save(); ctx.translate(pt.x * T + T / 2, pt.y * T + T / 2); ctx.rotate(-pd * Math.PI / 2);
      poly(ctx, [16, 0, 2, -10, 2, -4, -12, -4, -12, 4, 2, 4, 2, 10], 'rgba(255,255,255,0.95)'); ctx.restore();
      label(`📍 ${pt.x}, ${pt.y} ${DIR_ARROWS[pd]} · ${r.path.length} Felder · ⚙ ${Math.round((r.path.length * ROBOT_STEP + BLOCK_COST.goto) * 10) / 10}`, pt.x * T + T / 2, pt.y * T - 10);
    }
  }
  // Verschieben: alter Platz gestrichelt, Geist an der Maus
  if (ui.move && alive(ui.move)) {
    const m = ui.move;
    ctx.save(); ctx.strokeStyle = 'rgba(255,213,79,0.95)'; ctx.lineWidth = 2.5; ctx.setLineDash([7, 5]); ctx.lineDashOffset = -time * 20;
    ctx.strokeRect(m.tx * T + 2, m.ty * T + 2, T - 4, T - 4); ctx.restore();
    if (ht && inMap(ht.x, ht.y)) {
      const g = ghostOf(m.type, ht.x, ht.y, ui.dir);
      // Kabel ab dem neuen Platz: bleiben (gestrichelt) oder reissen ab (blass rot mit ✕)
      const gp = { ...g, id: m.id };
      const show = (o, ctrl) => {
        if (!o) return;
        const ok = Math.hypot(o.tx - ht.x, o.ty - ht.y) <= CABLE_RANGE + 0.01;
        const p = ctrl ? ctrlPoint(gp, o) : plugPoint(gp, o), q = ctrl ? ctrlPoint(o, m) : plugPoint(o, m);
        strokeCable(p, q, ok ? (ctrl ? '#d33a2f' : '#2b2b33') : 'rgba(229,72,77,0.45)', ok ? 2 : 2.5, [6, 4]);
        if (!ok) {
          const k = cablePath(p, q), x = 0.25 * p.x + 0.5 * k.cx + 0.25 * q.x, y = 0.25 * p.y + 0.5 * k.cy + 0.25 * q.y;
          circle(ctx, x, y, 8, 'rgba(255,255,255,0.92)');
          ctx.strokeStyle = '#d33a2f'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(x - 3.5, y - 3.5); ctx.lineTo(x + 3.5, y + 3.5); ctx.moveTo(x + 3.5, y - 3.5); ctx.lineTo(x - 3.5, y + 3.5); ctx.stroke();
        }
      };
      for (const c of cablesOf(m)) show(otherEnd(c, m), false);
      for (const c of ctrls) if (c.a === m.id) show(byId(c.b), true); else if (c.b === m.id) show(byId(c.a), true);
      ctx.save(); ctx.globalAlpha = moveProblem(m, ht.x, ht.y) ? 0.35 : 0.65;
      drawMachine(ctx, g, true);
      ctx.restore();
      if (m.type === 'charge') drawPad(ctx, g);
      if (m.type === 'drill' || m.type === 'arm' || m.type === 'belt' || m.type === 'robot' || m.type === 'charge') {
        const cx = ht.x * T + T / 2 + DX[ui.dir] * 34, cy = ht.y * T + T / 2 + DY[ui.dir] * 34;
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(-ui.dir * Math.PI / 2);
        poly(ctx, [8, 0, -4, -7, -4, 7], 'rgba(255,255,255,0.9)');
        ctx.restore();
      }
    }
  }
  // Vorschau beim Bauen
  if (ui.tool && ht && inMap(ht.x, ht.y)) {
    const g = ghostOf(ui.tool, ht.x, ht.y, ui.dir);
    ctx.save(); ctx.globalAlpha = canPlace(ht.x, ht.y) ? 0.35 : 0.6;
    if (ui.tool === 'charge') drawPad(ctx, g);
    drawMachine(ctx, g, true);
    ctx.restore();
    // Richtungspfeil
    if (ui.tool !== 'chest' && ui.tool !== 'meter' && ui.tool !== 'saw' && ui.tool !== 'charge' && ui.tool !== 'depot') {
    const cx = ht.x * T + T / 2 + DX[ui.dir] * 34, cy = ht.y * T + T / 2 + DY[ui.dir] * 34;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-ui.dir * Math.PI / 2);
    poly(ctx, [8, 0, -4, -7, -4, 7], 'rgba(255,255,255,0.9)');
    ctx.restore();
    }
  }

  // Effekte
  for (const p of fx) {
    const f = p.t / p.d;
    if (p.k === 'dust') { ctx.globalAlpha = 1 - f; circle(ctx, p.x, p.y, p.r * (1 + f), p.col); ctx.globalAlpha = 1; }
    else if (p.k === 'ring') { if (f > 0) { ctx.globalAlpha = 1 - f; ctx.strokeStyle = p.col; ctx.lineWidth = 1 + 3 * (1 - f); ctx.beginPath(); ctx.ellipse(p.x, p.y, 6 + f * 42, (6 + f * 42) * 0.7, 0, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1; } }
    else if (p.k === 'fall') {
      drawItem(ctx, p.x + p.dx * f * 6, p.y + p.dy * f * 6 + f * f * 8, 1, p.it);
    }
    else if (p.k === 'tfall') {   // gefällter Baum kippt um und verschwindet
      ctx.save(); ctx.globalAlpha = 1 - f * f; ctx.translate(p.x, p.y); ctx.rotate(p.s * f * f * 1.5);
      drawTreeAt(ctx, 0, 0, 1, 0.3); ctx.restore();
    }
    else if (p.k === 'cdrop') drawStone(ctx, p.x, p.y0 + (p.y1 - p.y0) * f * f, 0.95);
    else if (p.k === 'fly') {   // Objekt springt im Bogen (zu Robo hinauf / an seinen Platz hinunter)
      const x = p.x0 + (p.x1 - p.x0) * f, y = p.y0 + (p.y1 - p.y0) * f - Math.sin(Math.PI * f) * p.up;
      drawItem(ctx, x, y, 1, p.it);
    }
    else if (p.k === 'plus') {
      ctx.globalAlpha = 1 - f; ctx.font = '800 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.strokeText('+1', p.x, p.y - f * 14);
      ctx.fillStyle = '#3f6b35'; ctx.fillText('+1', p.x, p.y - f * 14); ctx.globalAlpha = 1;
    }
    else if (p.k === 'chunk') {
      const x = p.x0 + (p.x1 - p.x0) * f, y = p.y0 + (p.y1 - p.y0) * f - Math.sin(Math.PI * f) * 24;
      drawStone(ctx, x, y);
    } else if (p.k === 'horn') {
      // Schallwellen bis zur Reichweite
      for (let i = 0; i < 3; i++) {
        const g = f * 1.4 - i * 0.2;
        if (g <= 0 || g >= 1) continue;
        ctx.strokeStyle = `rgba(79,179,201,${(1 - g) * 0.85})`; ctx.lineWidth = 2.5; ctx.setLineDash([10, 6]);
        ctx.beginPath(); ctx.arc(p.x, p.y, g * ((p.r || HORN_RANGE) + 0.5) * T, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      }
    }
  }

  // Hinweise über Maschinen: kaputt (⚠), keine Energie (⚡), Diesel überhitzt (Thermometer)
  ctx.font = '800 14px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (const m of machines) {
    if (!inView(m.tx, m.ty)) continue;
    // direkt auf der Oberkante des Objekts (je nach Höhe der Maschine)
    const mp = mpx(m), cx = mp.x + T / 2, Y = m.type === 'drill' ? mp.y + 3 : mp.y + T - (HIT_H[m.type] || 56) + 4;
    if (m.type === 'drill' && (m.dr || m.act && m.act.act === 'drill')) workBarAt(ctx, cx, Y - 18, m.prog || 0);   // Arbeitsbalken beim Bohren
    let sym = null, col = '#e0782c';
    if (m.broken) { sym = '⚠'; col = '#d33a2f'; }
    else if (m.disabled) { sym = '⏻'; col = '#6b7383'; }
    else if (m.pend || m.nopower || m.idleNoPow) sym = m.type === 'robot' ? '⚙' : '⚡';
    else if (m.type === 'diesel' && m.over > 0.3) { drawHeat(cx, m.ty * T - 26, m.over / DIESEL_OVERLOAD); continue; }
    if (!m.broken && m.sigHeat > SIG_HEAT_MAX * 0.25) drawHeat(cx, Y - 20, m.sigHeat / SIG_HEAT_MAX);   // heiss vom Senden
    if (m.broken || m.disabled || m.pend || m.nopower) { /* oben schon gesetzt */ }
    else if (m.act && m.act.act === 'horn') { sym = '📡 ' + (m.lastSig || 'A'); col = '#3b4a33'; }
    else if (m.heard > 0) { sym = '!'; col = '#5a3e00'; }
    if ((sym === '⚡' || sym === '⚙') && !m.disabled) {   // Warnung: keine Energie – arbeitet nicht weiter
      ctx.font = '800 12px system-ui, sans-serif';
      const yy = Y + Math.sin(time * 4) * 1.5;
      circle(ctx, cx, yy, 10, 'rgba(255,248,230,0.95)');
      ctx.strokeStyle = '#e0782c'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(cx, yy, 10, 0, Math.PI * 2); ctx.stroke();
      if (Math.sin(time * 5) > -0.3) { ctx.fillStyle = '#b4531a'; ctx.fillText(sym, cx, yy + 0.5); }
      continue;
    }
    if (!sym || ((sym === '⚠' || sym === '⚡' || sym === '⚙') && Math.sin(time * 5) < -0.3)) continue;
    const low = sym === '!' || sym.startsWith('📡') ? T / 3 : 0;   // Signal-Zeichen sitzen tiefer
    ctx.font = sym.startsWith('📡') ? '800 11px system-ui, sans-serif' : '800 14px system-ui, sans-serif';
    const y = sym === '⏻' ? Y : Y + low + Math.sin(time * 4) * 1.5;   // deaktiviert: steht still
    if (m.broken) { circle(ctx, cx, y, 10, 'rgba(255,255,255,0.9)'); }
    if (sym === '!') circle(ctx, cx, y, 9, '#ffd54f');
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.strokeText(sym, cx, y);
    ctx.fillStyle = col; ctx.fillText(sym, cx, y);
  }

  if (ui.hover && !modalOpen()) {
    const m = ui.hover, mp = mpx(m), cx = mp.x + T / 2, ly = mp.y + T - HIT_H[m.type] - 8;
    label(m.type === 'chest' ? `${m.name} · ${(items[key(m.tx, m.ty)] || []).length}/${CHEST_CAP}` : m.name, cx, ly);
  }
  // „E“ über dem Objekt, auf das die Taste E gerade wirkt (↓ daneben: wird hier abgelegt) – nichts beim Ablegen auf den Boden
  const ea = eAction();
  if (ea && !ea.ground) {
    const em = ea.m, cx = ea.ix != null ? ea.ix : ea.tx * T + T / 2;   // über dem Objekt selbst
    const top = ea.iy != null ? ea.iy - 22 : em ? mpx(em).y + T - HIT_H[em.type] - 10 : isTree(ea.tx, ea.ty) ? ea.ty * T + T - 98 : isRock(ea.tx, ea.ty) ? ea.ty * T - 14 : ea.ty * T + 8;
    const y = top + Math.sin(time * 4);
    ctx.save(); if (ea.k === 'bad') ctx.globalAlpha = 0.45;
    if (ea.k === 'put') { drawEKey(cx - 6, y); drawEKey(cx + 6, y + 1, '↓'); } else drawEKey(cx, y, 'E', ea.k === 'nosign');
    ctx.restore();
  }
  const pw = player.work;
  if (pw && pw.k === 'mine') workBarAt(ctx, pw.tx * T + T / 2, pw.ty * T + T * 0.8 + 5, pw.t / pw.dur);   // Fortschritt beim Stein hauen
  if (ui.hoverLoot && loot.includes(ui.hoverLoot) && !modalOpen()) label(modLabel(ui.hoverLoot), ui.hoverLoot.tx * T + T / 2, ui.hoverLoot.ty * T - 4);   // nur der Name (aufheben: E)

}

/* ------------------------------------------------------------ Pausenmenü (Esc) – wie in misGame */
let menuOpen = false;
const MENU_ART = `<svg class="menu-art" viewBox="0 0 760 260" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="msky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd0f2"/><stop offset="1" stop-color="#d9f1e6"/></linearGradient>
    <linearGradient id="mttl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2b13c"/><stop offset="1" stop-color="#d9772c"/></linearGradient>
  </defs>
  <rect width="760" height="260" fill="url(#msky)"/>
  <circle cx="676" cy="48" r="28" fill="#ffe28a"/><circle cx="676" cy="48" r="42" fill="#ffe28a" opacity=".25"/>
  <g fill="#fff" opacity=".85"><ellipse cx="98" cy="46" rx="44" ry="13"/><ellipse cx="128" cy="38" rx="28" ry="13"/><ellipse cx="520" cy="32" rx="38" ry="10"/></g>
  <g class="menu-breathe"><text id="menuTitle" x="380" y="146" text-anchor="middle" font-family="Futura, 'Century Gothic', 'Arial Rounded MT Bold', ui-rounded, sans-serif" font-size="104" font-weight="700" fill="url(#mttl)" letter-spacing="2">Automation</text>
  <text id="menuMini" x="162" y="86" text-anchor="middle" font-family="Futura, 'Century Gothic', 'Arial Rounded MT Bold', ui-rounded, sans-serif" font-size="42" font-weight="700" fill="#c9692a" letter-spacing="1.5">mini</text></g>
  <path d="M0 176 Q120 132 250 170 T520 160 T760 152 V260 H0Z" fill="#9fd07a"/>
  <path d="M0 212 Q160 182 330 208 T760 196 V260 H0Z" fill="#8cc46c"/>
  <!-- Bäume links -->
  <g><rect x="56" y="170" width="9" height="34" fill="#7a4e2c"/><circle cx="48" cy="160" r="16" fill="#3f8a35"/><circle cx="72" cy="162" r="15" fill="#3f8a35"/><circle cx="60" cy="146" r="20" fill="#4f9e3f"/><circle cx="66" cy="138" r="9" fill="#63b44c"/></g>
  <g><rect x="112" y="184" width="8" height="28" fill="#7a4e2c"/><circle cx="116" cy="170" r="18" fill="#4f9e3f"/><circle cx="110" cy="164" r="9" fill="#63b44c"/></g>
  <!-- Mast mit Kabel -->
  <g><rect x="196" y="148" width="5" height="66" fill="#8b6b4a"/><rect x="186" y="152" width="25" height="4" rx="2" fill="#6e5238"/>
    <path d="M200 154 Q260 176 318 196" stroke="#2b2b33" stroke-width="2" fill="none"/></g>
  <!-- Greifarm -->
  <g transform="translate(320,212)"><ellipse cx="0" cy="6" rx="18" ry="5" fill="#000" opacity=".15"/><rect x="-14" y="-12" width="28" height="16" rx="4" fill="#6b7d91"/>
    <rect x="-3" y="-44" width="6" height="34" fill="#8fa3b8"/><path d="M0 -44 L46 -52" stroke="#8fa3b8" stroke-width="7" stroke-linecap="round"/>
    <path d="M46 -52 V-34" stroke="#4a5263" stroke-width="2"/><path d="M40 -30 l6 -5 l6 5" stroke="#4a5263" stroke-width="2.5" fill="none"/><circle cx="0" cy="-45" r="6" fill="#a8b9cb"/></g>
  <!-- Fliessband mit Brettern -->
  <g transform="translate(388,214)"><rect x="0" y="-8" width="150" height="14" rx="6" fill="#3b4250"/><rect x="4" y="-6" width="142" height="9" rx="4" fill="#5d6676"/>
    <rect x="30" y="-12" width="22" height="5" rx="1" fill="#c9935a"/><rect x="84" y="-12" width="22" height="5" rx="1" fill="#c9935a"/><rect x="124" y="-15" width="14" height="8" rx="3" fill="#8e8b84"/></g>
  <!-- Baumroboter mit Stamm -->
  <g transform="translate(610,214)"><ellipse cx="0" cy="6" rx="20" ry="5" fill="#000" opacity=".15"/><rect x="-18" y="-6" width="36" height="11" rx="5" fill="#3b4250"/>
    <rect x="-15" y="-24" width="30" height="19" rx="5" fill="#b9802f"/><rect x="-15" y="-24" width="30" height="8" rx="5" fill="#d99a3b"/><rect x="-8" y="-17" width="16" height="6" rx="2" fill="#2f3742"/>
    <rect x="-11" y="-34" width="20" height="8" rx="3" fill="#9a6438"/><ellipse cx="9" cy="-30" rx="3" ry="4" fill="#e3c08a"/>
    <path d="M15 -14 L28 -8" stroke="#4a5263" stroke-width="3" stroke-linecap="round"/><circle cx="29" cy="-8" r="6" fill="#c8ced8"/></g>
  <!-- Spieler-Roboter -->
  <g transform="translate(700,222)"><ellipse cx="0" cy="4" rx="14" ry="4" fill="#000" opacity=".15"/><rect x="-12" y="-8" width="24" height="10" rx="4" fill="#3b4250"/>
    <rect x="-10" y="-28" width="20" height="20" rx="5" fill="#4fb3c9"/><rect x="-11" y="-46" width="22" height="16" rx="6" fill="#6cc3d6"/><rect x="-8" y="-42" width="16" height="8" rx="4" fill="#1f2730"/>
    <rect x="-6" y="-39.5" width="4" height="4" rx="1.5" fill="#6aa8ff"/><rect x="2" y="-39.5" width="4" height="4" rx="1.5" fill="#6aa8ff"/><path d="M0 -46 V-53" stroke="#4a5263" stroke-width="2"/><circle cx="0" cy="-54" r="3" fill="#ffbf00"/></g>
</svg>`;
const MENU_KEYS = [
  ['Fahren', [['WASD / ←↑→↓', 'Roboter fahren']]],
  ['Bauen', [['B', 'Baumenü'], ['1 – 0', 'Maschine wählen'], ['R', 'drehen'], ['M', 'verschieben']]],
  ['Maschinen', [['Klick', 'Maschine öffnen / Baum fällen'], ['E', 'Aktion: nehmen, ablegen, Fenster öffnen'], ['Leertaste', 'aufziehen / reparieren']]],
  ['Sonstiges', [['Esc', 'abbrechen · Pause'], ['P', 'Neu beginnen']]],
];
function openMenu() {
  if (menuOpen) return;
  menuOpen = true; keys.clear(); closePopup();
  const m = document.createElement('div');
  m.id = 'menu';
  m.innerHTML = `<div class="card menu-card">
    <div class="menu-art-wrap">${MENU_ART}<div class="menu-sticker"><b>PLAYTESTING</b></div></div>
    <div class="menu-body">
      <div class="menu-caps">
        <div class="cap-group"><div class="cap-cross"><div><kbd class="cap">W</kbd></div><div><kbd class="cap">A</kbd><kbd class="cap">S</kbd><kbd class="cap">D</kbd></div></div><span class="cap-lbl">Fahren</span></div>
        <div class="cap-group"><div class="cap-row"><kbd class="cap">B</kbd></div><span class="cap-lbl">Bauen</span></div>
        <div class="cap-group"><div class="cap-row"><kbd class="cap">E</kbd></div><span class="cap-lbl">Aktion</span></div>
      </div>
      <button class="menu-toggle" data-m="keys"><span>Alle Tasten</span><i>›</i></button>
      <div class="menu-all">${MENU_KEYS.map(([t, rows]) => `<div class="mc-sec"><div class="mc-title">${t}</div>${rows.map(([k, x]) => `<div class="mc-row"><kbd>${k}</kbd><span>${x}</span></div>`).join('')}</div>`).join('')}</div>
      <div class="menu-levels">${Array.from({ length: LEVEL_COUNT }, (_, i) => i + 1).map(no => {
        const lv = findLevel(no), open = levelOpen(no), cur = lv && lv.name === curLevel, done = levelSolved(no);
        const tip = !lv ? 'Noch nicht erstellt – im Level-Editor als „Level ' + no + '“ speichern' : !open ? 'Erst Level ' + (no - 1) + ' lösen' : cur ? 'Wird gerade gespielt' : 'Level ' + no + ' starten';
        return `<button class="lvl-pick ${cur ? 'cur' : ''} ${done ? 'done' : ''}" data-m="level" data-no="${no}" ${lv && open ? '' : 'disabled'} title="${tip}"><b>${no}</b><span>${!open ? '🔒' : done ? '✓' : cur ? '▶' : 'Level'}</span></button>`;
      }).join('')}</div>
      ${progress().solved.length ? '<div class="menu-lvl-reset"><button class="btn small" data-m="lvlreset" title="Alle Levels wieder sperren (ausser Level 1)">↺ Gelöste Levels zurücksetzen</button></div>' : ''}
      <div class="menu-modes">
        <button class="btn mode-btn" data-m="open" title="Neue, leere Welt mit einigen Felsen und Bäumen – frei bauen">🌍 Open World <small>neue leere Welt</small></button>
        <button class="btn mode-btn" disabled title="Kommt bald">📖 Story <small>folgt</small></button>
      </div>
      <div class="menu-btns">
        <button class="btn primary" data-m="close">▶ Weiterspielen</button>
        <button class="btn solid small" data-m="reset">↺ Neu beginnen</button>
      </div>
      <div class="menu-imp"><button class="menu-imp-btn" data-m="imp">Impressum</button><div class="menu-imp-text">Entwicklung: Adrian Degonda</div></div>
    </div></div>`;
  m.addEventListener('mousedown', e => { if (e.target === m) closeMenu(); });
  m.addEventListener('click', e => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    if (b.dataset.m === 'close') closeMenu();
    if (b.dataset.m === 'imp') m.querySelector('.menu-imp').classList.toggle('open');
    if (b.dataset.m === 'keys') m.querySelector('.menu-card').classList.toggle('keys-all');
    if (b.dataset.m === 'reset') { closeMenu(); resetGame(); }
    if (b.dataset.m === 'open' && confirm('Neue Open World beginnen? Das aktuelle Spiel wird ersetzt.')) { closeMenu(); startWorld(openWorld(), true, ''); $('lvlName').value = ''; toast('🌍 Neue Welt – viel Spass beim Bauen'); }
    if (b.dataset.m === 'lvlreset' && confirm('Gelöste Levels zurücksetzen? Danach ist wieder nur Level 1 offen.')) {
      try { localStorage.removeItem(PROG_KEY); } catch (e) { /* egal */ }
      closeMenu(); openMenu(); toast('Levels zurückgesetzt – nur Level 1 ist offen');
    }
    if (b.dataset.m === 'level') {
      const no = +b.dataset.no, lv = findLevel(no); if (!lv || !levelOpen(no)) return;
      if (lv.name !== curLevel || confirm(`Level ${no} neu beginnen?`)) { closeMenu(); startWorld(lv.t, false, lv.name); $('lvlName').value = lv.name; }
    }
  });
  document.body.append(m);
  // „mini“ genau über die Lücke zwischen A und t setzen (je nach Schrift verschieden breit)
  try { const t = $('menuTitle'), mini = $('menuMini'), a = t.getExtentOfChar(0), b = t.getExtentOfChar(1); mini.setAttribute('x', ((a.x + a.width + b.x) / 2 + 12).toFixed(1)); mini.setAttribute('y', (146 - 104 * 0.58).toFixed(1)); /* Grundlinie knapp unter der Oberkante der Grossbuchstaben: sitzt in der Lücke */ } catch (e) { /* Schätzung bleibt */ }
}
// Open World: neue, leere Welt – einige Felsen (einzeln und in Gruppen) und ein paar Wäldchen, die Mitte bleibt frei
function openWorld(w = 34, h = 24) {
  const rnd = Math.random, rocks = new Set(), trees = new Set(), cx = w / 2, cy = h / 2;
  const free = (x, y) => x >= 1 && y >= 1 && x < w - 1 && y < h - 1 && Math.hypot(x - cx, y - cy) > 4 && !rocks.has(key(x, y)) && !trees.has(key(x, y));
  for (let g = 0; g < 9 + Math.floor(rnd() * 4); g++) {   // Felsgruppen
    let x = Math.floor(rnd() * w), y = Math.floor(rnd() * h);
    const n = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) { if (free(x, y)) rocks.add(key(x, y)); if (rnd() < 0.5) x += rnd() < 0.5 ? -1 : 1; else y += rnd() < 0.5 ? -1 : 1; }
  }
  for (let g = 0; g < 4 + Math.floor(rnd() * 3); g++) {   // Wäldchen
    const x0 = 2 + rnd() * (w - 4), y0 = 2 + rnd() * (h - 4), r = 1.4 + rnd() * 1.4;
    for (let y = Math.floor(y0 - r); y <= y0 + r; y++) for (let x = Math.floor(x0 - r); x <= x0 + r; x++) if (Math.hypot(x - x0, y - y0) <= r && rnd() < 0.6 && free(x, y)) trees.add(key(x, y));
  }
  for (let i = 0; i < 8; i++) { const x = Math.floor(rnd() * w), y = Math.floor(rnd() * h); if (free(x, y)) trees.add(key(x, y)); }   // einzelne Bäume
  return { w, h, rocks: [...rocks], trees: [...trees], holes: [], collectors: [], intro: '', win: { k: 'none', text: '', level: '' } };
}
function closeMenu() { menuOpen = false; const m = $('menu'); if (m) m.remove(); last = performance.now(); }
/* ------------------------------------------------------------ Schleife */
let last = performance.now();
// Auslastung: wie viel Rechenzeit das Spiel pro Bild braucht (Anzeige unter „Alles stoppen“)
const perf = { work: 0, gap: 0, n: 0, t: 0 };
function updatePerf(work, gap, now) {
  perf.work += work; perf.gap += gap; perf.n++;
  if (now - perf.t < 1000) return;                 // einmal pro Sekunde auswerten (Mittelwert glättet Firefox' grobe Zeitstempel)
  const el = $('perfInfo');
  if (el && perf.n) {
    const ms = perf.work / perf.n, fps = Math.round(1000 * perf.n / Math.max(1, perf.gap));
    const load = Math.min(100, Math.round(100 * perf.work / Math.max(1, perf.gap)));   // Anteil der Zeit, in der das Spiel rechnet
    const lvl = load >= 50 || fps < 40 ? 'high' : load >= 20 || fps < 55 ? 'mid' : 'low';
    el.className = 'side-perf ' + lvl;
    el.innerHTML = `<b>${{ low: '● wenig', mid: '● mittel', high: '● viel' }[lvl]}</b><span>CPU ${load}% · ${ms.toFixed(1)} ms · ${fps} FPS</span>`;
    el.title = `Browser-Auslastung durch das Spiel: ${load}% der Zeit am Rechnen (${ms.toFixed(1)} ms pro Bild, ${fps} Bilder/s)`;
  }
  perf.work = perf.gap = perf.n = 0; perf.t = now;
}
function frame(now) {
  // höchstens ~60 Bilder pro Sekunde: auf 120-Hz-Bildschirmen jedes zweite auslassen (halbiert dort die Last)
  if (now - last < 12 && now >= last) { requestAnimationFrame(frame); return; }
  const gap = now - last;
  const dt = Math.max(0, Math.min(0.05, gap / 1000)); last = now;
  const t0 = performance.now();
  if (!menuOpen) update(dt);   // Pause: alles steht still
  render();
  positionPopup();
  positionEdObj();
  positionInv();
  updateStopAll();
  if (typeof progTick === 'function') progTick();
  updatePerf(performance.now() - t0, gap, now);
  requestAnimationFrame(frame);
}
function resetGame() {
  keys.clear();
  const lv = curLevel && levelsAll()[curLevel];   // gespieltes Level: alles (Maschinen, Gegenstände, Module …) wie beim Start laden
  if (lv) {
    if (!confirm(`„${curLevel}“ neu beginnen? Das Level wird so geladen wie beim Start – alles Gebaute und Programmierte geht verloren.`)) return;
    if (ui.build) toggleBuild(false);
    player.inv = []; dropHeld(); player.dir = { x: 0, y: 1 };
    startWorld(lv, false, curLevel);
    toast('Level neu begonnen');
    return;
  }
  if (!confirm('Ganzes Spiel zurücksetzen? Alle Maschinen, Programme und Steinstücke werden entfernt.')) return;
  machines = []; items = {}; cables = []; ctrls = []; rot = {}; stumps = {}; machinesChanged(); syncTrees(); nextId = 1; fx.length = 0; cancelCable();
  player.inv = []; loot = startLoot(); dropHeld();
  closePopup();
  if (ui.build) toggleBuild(false);
  placePlayer(); player.dir = { x: 0, y: 1 }; player.carry = null; player.work = null; player.carryHide = false;
  cam.x = player.x; cam.y = player.y;
  save(); startBoardAnim();
  toast('Spiel zurückgesetzt');
}
$('btnReset').onclick = resetGame;
function progChanged() { if (typeof progRefreshRun === 'function') progRefreshRun(); }

// Start erst, wenn alle Skripte (power.js, prog.js) geladen sind
addEventListener('DOMContentLoaded', () => {
  load();
  cam.x = player.x; cam.y = player.y;
  buildBar();
  renderInv();
  editorInit();
  if (typeof reopenProgram === 'function') reopenProgram();   // Programm-Editor war offen → nach dem Neuladen wieder da
  $('inv').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { holdInv(+b.dataset.i); b.blur(); } });
  // Module aus dem Inventar auf einen Modul-Platz im Popup ziehen
  $('inv').addEventListener('dragstart', e => { const b = e.target.closest('[data-i]'); if (!b) return; invDrag = +b.dataset.i; e.dataTransfer.setData('text/plain', 'mod'); e.dataTransfer.effectAllowed = 'move'; });
  $('inv').addEventListener('dragend', () => { invDrag = null; document.querySelectorAll('.ms-slot.over').forEach(s => s.classList.remove('over')); });
  const slotFor = e => { const s = e.target.closest && e.target.closest('.ms-slot.empty'), it = invDrag != null && player.inv[invDrag]; return s && it && it.k === s.dataset.k ? s : null; };
  $('popup').addEventListener('dragover', e => { const s = slotFor(e); if (!s) return; e.preventDefault(); s.classList.add('over'); });
  $('popup').addEventListener('dragleave', e => { const s = e.target.closest && e.target.closest('.ms-slot'); if (s) s.classList.remove('over'); });
  $('popup').addEventListener('drop', e => { const s = slotFor(e); if (!s || !ui.popup) return; e.preventDefault(); const i = invDrag; invDrag = null; installMod(ui.popup, i); });
  requestAnimationFrame(frame);
});
