'use strict';
/* =========================================================================
   Programm-Editor für den Greifarm (Blöcke wie Scratch / misGame)
   ========================================================================= */

const BLOCK_CATS = {
  arm: { label: 'Greifarm', color: '#3fb34f' },
  bohrer: { label: 'Bohrmaschine', color: '#c4603f' },
  robo: { label: 'Baumroboter', color: '#c98a2c' },
  saege: { label: 'Sägewerk', color: '#a8743c' },
  hornc: { label: 'Signale', color: '#4fb3c9' },
  schalten: { label: 'Schalten', color: '#d9453d' },
  steuerung: { label: 'Steuerung', color: '#ffab19' },
  operatoren: { label: 'Vergleiche', color: '#2e8fd6' },
  variablen: { label: 'Variablen', color: '#8a5cf5' },
  funktionen: { label: 'Funktionen', color: '#ff6680' },
};
const BLOCKS = {
  grip:    { cat: 'arm', for: 'arm', parts: ['greifen'] },
  release: { cat: 'arm', for: 'arm', parts: ['loslassen'] },
  ccw:     { cat: 'arm', for: 'arm', parts: ['drehe 90°', { sym: '↺' }] },
  stoneunder: { cat: 'arm', for: 'arm', adv: true, kind: 'bool', parts: [{ sym: '🪨' }, 'Stein unter Greifer'] },   // braucht das Advanced-Modul
  cw:      { cat: 'arm', for: 'arm', parts: ['drehe 90°', { sym: '↻' }] },
  drill:   { cat: 'bohrer', for: 'drill', old: true, parts: ['bohren', { sym: '⛏' }] },   // alter Block (nicht mehr in der Palette, alte Programme laufen weiter)
  drillon: { cat: 'bohrer', for: 'drill', parts: ['Bohrer starten', { sym: '⛏' }] },
  drilloff: { cat: 'bohrer', for: 'drill', parts: ['Bohrer stoppen', { sym: '⏹' }] },
  dprog:   { cat: 'bohrer', for: 'drill', kind: 'num', parts: ['gebohrt %'] },                      // Messwert: Fortschritt des aktuellen Steinstücks (0–100)
  dstone:  { cat: 'bohrer', for: 'drill', kind: 'num', parts: ['Anzahl Steine im Lager'] },         // Messwert: Steinstücke auf dem Bohrer (0 oder 1)
  goto:    { cat: 'robo', for: 'robot', parts: ['gehe zu', { sym: '➜' }, { opt: 'mode', o: 'ROBOT_GOALS' }] },
  gopt:    { cat: 'robo', for: 'robot', parts: ['gehe zu', { sym: '➜' }, { pt: true }] },
  chop:    { cat: 'robo', for: 'robot', parts: ['Baum fällen', { sym: '🪓' }] },
  drop:    { cat: 'robo', for: 'robot', parts: ['Ladung abgeben', { sym: '⬇' }] },
  charge:  { cat: 'robo', for: 'robot', parts: ['aufladen bis voll', { sym: '🔋' }] },
  saw:     { cat: 'saege', for: 'saw', parts: ['Stamm zersägen', { sym: '🪚' }] },
  horn:    { cat: 'hornc', radio: true, parts: ['sende Signal', { sig: 'sig' }, { sym: '📡' }, { adv: 'pitch' }] },
  swset:   { cat: 'schalten', for: 'switch', parts: ['alle Geräte', { opt: 'mode', o: 'SWITCH_MODES' }] },
  ison:    { cat: 'schalten', for: 'switch', kind: 'bool', parts: [{ tgt: 'mid' }, 'ist an'] },
  wait:    { cat: 'steuerung', parts: ['warte', { k: 's', d: '1', dec: true }, 'Sekunden'] },
  repeat:  { cat: 'steuerung', parts: ['wiederhole', { k: 'n', d: '4' }, 'mal'], body: true },
  forever: { cat: 'steuerung', old: true, parts: ['wiederhole fortlaufend'], body: true },   // alt: heute „wiederhole“ mit Auswahl „fortlaufend“
  if:      { cat: 'steuerung', parts: ['falls', { c: 'cond' }, 'dann'], body: true },
  ifelse:  { cat: 'steuerung', old: true, parts: ['falls', { c: 'cond' }, 'dann'], body: true, body2: true, mid: 'sonst' },   // alt: heute „falls“ mit + → sonst
  // Vergleiche (Sechseck) – passen in das Feld von „falls“
  gt:      { cat: 'operatoren', kind: 'bool', parts: [{ k: 'a', d: '0', any: true }, '>', { k: 'b', d: '0', any: true }] },
  lt:      { cat: 'operatoren', kind: 'bool', parts: [{ k: 'a', d: '0', any: true }, '<', { k: 'b', d: '0', any: true }] },
  eq:      { cat: 'operatoren', kind: 'bool', parts: [{ k: 'a', d: '0', any: true }, '=', { k: 'b', d: '0', any: true }] },
  // Variablen: runder Wert-Block passt in jedes Zahlenfeld
  var:     { cat: 'variablen', kind: 'num', parts: [] },
  // Systemwerte (nur lesen)
  myenergy: { cat: 'variablen', kind: 'num', parts: ['eigener Strom', { sym: '⚡' }] },
  energyof: { cat: 'variablen', kind: 'num', parts: ['Strom von', { obj: 'mid' }] },
  mcons:   { cat: 'variablen', kind: 'num', for: 'meter', parts: ['Verbraucher', { sym: '%' }] },   // Messstation: Füllstand im Netz
  mbat:    { cat: 'variablen', kind: 'num', for: 'meter', parts: ['Batterien', { sym: '%' }] },
  setvar:  { cat: 'variablen', parts: ['setze', { v: 'vid' }, 'auf', { k: 'n', d: '0', any: true }] },
  changevar: { cat: 'variablen', parts: ['ändere', { v: 'vid' }, 'um', { k: 'n', d: '1', any: true }] },
  call:    { cat: 'funktionen', parts: [] },          // Name kommt von der Funktion
};
const isRep = op => !!BLOCKS[op].kind;
const CMP_OPS = { lt: '<', gt: '>', eq: '=' };   // Vergleiche – im Programm per Auswahl wechselbar               // Wert- oder Bedingungsblock (kein Stapelblock)
const TRIGGERS = { start: '▶ Start geklickt', idle: '⏳ nichts läuft', horn: '📡 Signal empfangen', meas: '📊 Messwert', stone: '🪨 Stein unter dem Greifarm' };
const TRIGGER_FOR = { meas: ['meter'], stone: ['arm'] };
const trigUse = k => k === 'meas' ? MEAS_USE : k === 'stone' ? ADV_USE : k === 'idle' ? IDLE_USE : 0;   // Überwachen kostet Strom pro Sekunde
const trigCost = k => trigUse(k) ? [`⚡${trigUse(k)}/s`, `Überwachen braucht ${trigUse(k)} Strom pro Sekunde`] : k === 'start' ? [`⚡${START_COST}`, `Jeder Start kostet ${START_COST} Strom`] : null;
const useTag = k => trigCost(k) ? ` <span class="sig-tag" title="${trigCost(k)[1]}">${trigCost(k)[0]}</span>` : '';   // nur diese Maschinen kennen das Ereignis
const triggersFor = m => Object.keys(TRIGGERS).filter(k => (!TRIGGER_FOR[k] || TRIGGER_FOR[k].includes(m.type)) && (k !== 'horn' || canRadio(m)) && (k !== 'stone' || canAdv(m)));
const measDefaults = sc => { if (sc.trigger === 'meas') { sc.what ??= 'b'; sc.cmp ??= 'lt'; sc.val ??= 20; } return sc; };
const measText = sc => `${METER_WHAT[sc.what || 'b']} ${METER_CMP[sc.cmp || 'lt']} ${sc.val ?? 20} %`;
const newUid = () => 'b' + Math.random().toString(36).slice(2, 10);
function newBlock(op, fid) {
  const b = { op, uid: newUid() };
  if (op === 'call') b.fid = fid;
  if (op === 'var') b.vid = fid;
  for (const p of BLOCKS[op].parts) {
    if (p.k) b[p.k] = p.d;
    if (p.c) b[p.c] = null;
    if (p.v) b[p.v] = fid || (progArm && varsOf(progArm)[0] ? varsOf(progArm)[0].id : null);
    if (p.sig) b[p.sig] = 'A';
    if (p.obj) b[p.obj] = null;
    if (p.tgt) { const c = progArm && progArm.type === 'switch' && ctrlsOf(progArm)[0]; b[p.tgt] = c ? c.b : null; }
    if (p.opt) b[p.opt] = Object.keys(optsOf(p))[0];
    if (p.adv) b[p.adv] = 660;
  }
  if (BLOCKS[op].body) b.body = [];
  if (BLOCKS[op].body2) b.body2 = [];
  return b;
}
const optsOf = p => p.o === 'ROBOT_GOALS' ? ROBOT_GOALS : SWITCH_MODES;
const varsOf = m => m.vars || (m.vars = []);
const ENERGY_TYPES = new Set(['drill', 'arm', 'belt', 'horn', 'bat', 'meter', 'switch', 'robot', 'charge', 'saw']);   // Objekte mit Stromspeicher
const varName = vid => { const v = progArm && varsOf(progArm).find(v => v.id === vid); return v ? v.name : '(gelöscht)'; };
// falls: b.elifs = [{ cond, body }] („sonst falls“), b.body2 = „sonst“ (bei „falls“ nur, wenn mit + hinzugefügt)
const kidsOf = b => [b.body, ...(b.elifs || []).map(e => e.body), b.body2].filter(Boolean);
const hasElse = b => b.op === 'ifelse' || Array.isArray(b.body2);
// Standardwert eines Feldes (wenn ein Block herausgezogen wird)
const slotDefault = (owner, key) => { if (!BLOCKS[owner.op]) return null; const p = BLOCKS[owner.op].parts.find(p => p.k === key || p.c === key); return p && p.k ? p.d : null; };
const deepClone = o => JSON.parse(JSON.stringify(o));
const funcsOf = m => m.funcs || (m.funcs = []);
const funcName = fid => { const f = progArm && funcsOf(progArm).find(f => f.id === fid); return f ? f.name : '(gelöscht)'; };
const allRoot = () => [...scriptsOf(progArm).map(sc => ({ body: sc.body })), ...funcsOf(progArm).map(f => ({ body: f.body }))];
// Liste, an die ein Klick in der Palette anhängt: erstes Skript (sonst neues Start-Skript)
const mainList = () => { const all = scriptsOf(progArm), sc = all.filter(o => o.trigger !== 'none'); if (!sc.length) { const n = newScript('start'); all.unshift(n); return n.body; } return sc[0].body; };
const isLoose = sc => sc.trigger === 'none';   // freistehende Blöcke ohne Ereignis – werden nie ausgeführt
const energySym = () => progArm && progArm.type === 'robot' ? '⚙' : '⚡';   // Baumroboter: mechanische Energie
const fmtCost = v => energySym() + (Math.round(v * 10) / 10).toString().replace('.', ',');
function validNum(p, v) {
  if (p.any && /^(true|false|wahr|falsch)$/i.test(String(v).trim())) return true;   // = 1 / 0
  if (p.any) return /^-?\d+([.,]\d+)?$/.test(String(v).trim()) && Math.abs(parseFloat(String(v).replace(',', '.'))) <= 1e6;
  if (!/^\d+([.,]\d+)?$/.test(String(v).trim())) return false;
  const n = parseFloat(String(v).replace(',', '.'));
  return p.dec ? n <= 600 : Number.isInteger(n) && n <= 9999;
}

let progArm = null;
let dragData = null;       // { kind: 'new', op } | { kind: 'move', uid }
let dropSlots = [];        // Ablageplätze beim Ziehen (Positionen beim Start des Ziehens)
let dropSel = null;
let dragGhost = [];        // Elemente, deren Form die Vorschau zeigt
const selected = new Set(); // ausgewählte Blöcke (uid)

function openProgram(m) {
  if (progLocked(m)) { toast('🔒 Programm im Level gesperrt'); return; }
  progArm = m;
  selected.clear();
  closePopup();
  keys.clear();
  $('progTitle').textContent = m.name;
  $('progModal').classList.remove('hidden');
  renderPalette();
  renderWs();
  shownEnergy = '';
  progRefreshRun();
  try { localStorage.setItem(PROG_OPEN_KEY, String(m.id)); } catch (e) { /* egal */ }   // nach dem Neuladen wieder offen
}
const PROG_OPEN_KEY = 'gameAutomation-progOpen';
function closeProgram(keep = false) {
  $('progModal').classList.add('hidden');
  progArm = null;
  if (!keep) try { localStorage.removeItem(PROG_OPEN_KEY); } catch (e) { /* egal */ }
}
// beim Laden: war der Editor offen, wieder öffnen (gleiche Maschine)
function reopenProgram() {
  let id = null; try { id = localStorage.getItem(PROG_OPEN_KEY); } catch (e) { /* egal */ }
  const m = id != null && machines.find(o => String(o.id) === id && PROGRAMMABLE.has(o.type));
  if (m && !progLocked(m)) openProgram(m); else closeProgram();
}
$('progClose').onclick = closeProgram;
$('progEnergy').addEventListener('click', e => { if (progArm && e.target.closest('[data-a="wind"]')) { windMachine(progArm); shownEnergy = ''; progTick(); } });
$('progPwr').onclick = () => { const m = progArm; if (!m) return; toggleActive(m); progRefreshRun(); };
$('progRunBtn').onclick = () => {
  const m = progArm; if (!m) return;
  if (armRunning(m)) stopProgram(m); else startProgram(m);
  progRefreshRun();
};
function progRefreshRun() {
  if (!progArm) return;
  const on = armRunning(progArm), b = $('progRunBtn'), sig = !hasTrigger(progArm, 'start');
  const pw = $('progPwr'), act = !progArm.disabled;
  pw.classList.toggle('on', act); pw.title = act ? 'Automatisierung an – ausschalten: Programme und Ereignisse starten nicht mehr (von Hand steuern geht weiter)' : 'Automatisierung aus – einschalten';
  pw.hidden = !CAN_TOGGLE(progArm);
  b.textContent = on ? '■ Stopp' : sig ? (hasTrigger(progArm, 'idle') ? '⏳ wartet, bis nichts läuft' : hasTrigger(progArm, 'meas') && !hasTrigger(progArm, 'horn') ? '📊 wartet auf Messwert' : hasTrigger(progArm, 'stone') && !hasTrigger(progArm, 'horn') ? '🪨 wartet auf Stein' : '📡 wartet auf Signal') : `▶ Start (⚡${START_COST})`;
  b.classList.toggle('stop', on); b.classList.toggle('primary', !on);
  b.disabled = !!progArm.broken || (!on && sig);
  markError();
  renderPose();
}
// Greifarm von Hand ausrichten (nur, solange kein Programm läuft): kleines Steuerkreuz im Kopf
const POSE_CELLS = [null, 1, null, 2, 'c', 0, null, 3, null];   // 3×3-Raster, Zahl = Richtung
const POSE_ARROWS = ['→', '↑', '←', '↓'];
function renderPose() {
  const el = $('progPose'), m = progArm;
  if (!m || m.type !== 'arm') { el.innerHTML = ''; el.hidden = true; return; }
  el.hidden = false;
  const lock = armRunning(m) || !!m.act;
  el.classList.toggle('lock', lock);
  el.title = lock ? 'Erst das Programm stoppen' : 'Ausrichtung des Greifarms';
  el.innerHTML = `<span>Aus&shy;richtung</span><div class="pose-pad">${POSE_CELLS.map(d =>
    d === null ? '<i></i>' : d === 'c' ? '<i class="hub"></i>'
    : `<button data-d="${d}" class="${m.dir === d ? 'on' : ''}" ${lock ? 'disabled' : ''} title="Drehen: ⚡${BLOCK_COST.cw} pro Vierteldrehung">${POSE_ARROWS[d]}</button>`).join('')}</div>
    <button class="pose-grip" data-g ${lock ? 'disabled' : ''} title="${m.closed ? 'Greifer öffnen' : 'Greifer schliessen'} (⚡${BLOCK_COST[m.closed ? 'release' : 'grip']})">${m.closed ? '✋ Auf' : '✊ Zu'}</button>`;
  el._sig = poseSig(m);
}
const poseSig = m => [m.dir, m.closed, !!m.act, armRunning(m)].join('|');
$('progPose').addEventListener('click', e => {
  const g = e.target.closest('[data-g]');
  if (g && progArm && !armRunning(progArm) && !progArm.act) { manualGrip(progArm); renderPose(); return; }
  const b = e.target.closest('[data-d]'), m = progArm;
  if (!b || !m || armRunning(m) || m.act) return;
  manualTurn(m, +b.dataset.d);   // kostet Energie wie der Block „drehen“
  renderPose();
});

/* ---------------------------------------------------------- Darstellung */
// Teile eines Blocks (Text, Symbol, Zahlenfeld, Bedingungsfeld, Variablenwahl) in row einfügen
function appendParts(row, b, parts, inPalette, onChange) {
  for (const p of parts) {
    if (typeof p === 'string' && !inPalette && CMP_OPS[b.op] && Object.values(CMP_OPS).includes(p)) {   // Vergleich: < > = per Auswahl wechseln
      const sel = document.createElement('select');
      sel.className = 'var-sel cmp-sel'; sel.title = 'Vergleich wechseln';
      for (const [op, t] of Object.entries(CMP_OPS)) sel.add(new Option(t, op));
      sel.value = b.op;
      sel.onchange = () => { b.op = sel.value; renderWs(); };
      sel.addEventListener('pointerdown', e => e.stopPropagation());
      row.append(sel);
    }
    else if (typeof p === 'string') { const s = document.createElement('span'); s.textContent = p; if (b.op === 'call') s.className = 'fn-call'; row.append(s); }
    else if (p.sym) { const s = document.createElement('span'); s.className = 'sym'; s.textContent = p.sym; row.append(s); }
    else if (p.pt) {                                  // Punkt in der Welt: Knopf → Editor zu, Feld anklicken, Editor wieder auf
      const btn = document.createElement('button');
      btn.className = 'pt-btn'; btn.textContent = b.px != null ? `📍 ${b.px}, ${b.py} ${b.pd != null ? DIR_ARROWS[b.pd] : ''}`.trim() : '📍';
      btn.title = 'Feld in der Welt anklicken';
      btn.disabled = inPalette;
      btn.addEventListener('pointerdown', e => e.stopPropagation());
      btn.onclick = e => { e.stopPropagation(); const m = progArm; closeProgram(true); startPick(m, b); };
      row.append(btn);
    }
    else if (p.v) {                                   // Variable auswählen
      const sel = document.createElement('select');
      sel.className = 'var-sel';
      for (const v of varsOf(progArm)) sel.add(new Option(v.name, v.id));
      if (!varsOf(progArm).length) sel.add(new Option('–', ''));
      sel.value = b[p.v] || '';
      sel.disabled = inPalette;
      sel.onchange = () => { b[p.v] = sel.value; };
      sel.addEventListener('pointerdown', e => e.stopPropagation());
      row.append(sel);
    }
    else if (p.obj) {                                 // Objekt auswählen (alles, was Strom speichert)
      const sel = document.createElement('select');
      sel.className = 'var-sel';
      sel.add(new Option('–', ''));
      for (const o of machines.filter(o => ENERGY_TYPES.has(o.type)).sort((a, c) => a.name.localeCompare(c.name, 'de', { numeric: true })))
        sel.add(new Option(o === progArm ? o.name + ' (selbst)' : o.name, o.id));
      if (b[p.obj] != null && !machines.some(o => o.id === b[p.obj])) sel.add(new Option('(abgebaut)', b[p.obj]));
      sel.value = b[p.obj] != null ? String(b[p.obj]) : '';
      sel.disabled = inPalette;
      sel.onchange = () => { b[p.obj] = sel.value ? +sel.value : null; };
      sel.addEventListener('pointerdown', e => e.stopPropagation());
      row.append(sel);
    }
    else if (p.tgt) {                                 // Schaltstation: Ziel = Station am roten Kabel
      const sel = document.createElement('select');
      sel.className = 'var-sel';
      const ts = progArm ? ctrlsOf(progArm).map(c => byId(c.b)).filter(Boolean) : [];
      if (!ts.length) sel.add(new Option('– kein Kabel –', ''));
      for (const o of ts) sel.add(new Option(o.name, o.id));
      if (b[p.tgt] != null && !ts.some(o => o.id === b[p.tgt])) { const o = byId(b[p.tgt]); sel.add(new Option((o ? o.name : 'Station') + ' (kein Kabel!)', b[p.tgt])); }
      sel.value = b[p.tgt] != null ? String(b[p.tgt]) : '';
      sel.disabled = inPalette;
      sel.title = 'Station, die über ein rotes Steuerkabel angeschlossen ist';
      sel.onchange = () => { b[p.tgt] = sel.value ? +sel.value : null; };
      sel.addEventListener('pointerdown', e => e.stopPropagation());
      row.append(sel);
    }
    else if (p.rmode) {                               // wiederhole: … mal / fortlaufend / bis …
      const sel = document.createElement('select');
      sel.className = 'var-sel rep-mode';
      for (const [k, t] of Object.entries({ n: 'mal', forever: 'fortlaufend', until: 'bis' })) sel.add(new Option(t, k));
      sel.value = b.mode || 'n';
      sel.disabled = inPalette;
      sel.onchange = () => { b.mode = sel.value; if (b.mode === 'n' && (b.n == null || typeof b.n === 'object' && !b.n)) b.n = '4'; renderWs(); };
      sel.addEventListener('pointerdown', e => e.stopPropagation());
      row.append(sel);
    }
    else if (p.opt) {                                 // feste Auswahl (z. B. einschalten / ausschalten / umschalten)
      const sel = document.createElement('select');
      sel.className = 'var-sel';
      for (const [k, t] of Object.entries(optsOf(p))) sel.add(new Option(t, k));
      sel.value = b[p.opt] || Object.keys(optsOf(p))[0];
      sel.disabled = inPalette;
      sel.onchange = () => { b[p.opt] = sel.value; };
      sel.addEventListener('pointerdown', e => e.stopPropagation());
      row.append(sel);
    }
    else if (p.sig) row.append(sigSelect(b, inPalette));                           // Signalname
    else if (p.adv) {                                  // ⚙ erweiterte Einstellungen: Tonhöhe
      if (inPalette) continue;
      const btn = document.createElement('button');
      btn.className = 'adv-btn' + (b.adv ? ' on' : ''); btn.textContent = '⚙'; btn.title = 'Erweiterte Einstellungen';
      btn.onclick = e => { e.stopPropagation(); b.adv = !b.adv; renderWs(); };
      row.append(btn);
      if (b.adv) {
        const l = document.createElement('span'); l.textContent = 'Ton';
        const sel = document.createElement('select'); sel.className = 'var-sel';
        for (const pt of PITCHES) sel.add(new Option(pt.k, pt.f));
        sel.value = String(+b[p.adv] || 660);
        sel.onchange = () => { b[p.adv] = +sel.value; hornSound(0, +sel.value); };   // Probeton
        sel.addEventListener('pointerdown', e => e.stopPropagation());
        row.append(l, sel);
      }
    }
    else if (p.c) row.append(slotEl2(b, p.c, 'bool', inPalette, onChange));   // Bedingung
    else if (b[p.k] && typeof b[p.k] === 'object') row.append(slotEl2(b, p.k, 'num', inPalette, onChange));
    else {
      const wrap = slotEl2(b, p.k, 'num', inPalette, onChange, true);
      const inp = document.createElement('input');
      inp.value = String(b[p.k]).replace('.', ','); inp.inputMode = 'decimal';
      if (inPalette) inp.disabled = true;
      else {
        inp.oninput = () => {
          const ok = validNum(p, inp.value);
          inp.classList.toggle('invalid', !ok);
          if (ok) { b[p.k] = inp.value.trim().replace(',', '.'); if (onChange) onChange(); }
        };
        // Text markieren statt Block ziehen
        inp.addEventListener('pointerdown', e => { e.stopPropagation(); const d = inp.closest('[draggable]'); if (d) { d.draggable = false; inp._drag = d; } });
        inp.addEventListener('blur', () => { if (inp._drag) inp._drag.draggable = true; });
      }
      wrap.append(inp);
      row.append(wrap);
    }
  }
}
// Auswahl des Signalnamens (A, B, …); „Neues Signal…“ fragt nach einem Namen
function sigSelect(o, disabled) {
  const sel = document.createElement('select');
  sel.className = 'var-sel sig-sel';
  const names = allSignals(); if (!names.includes(sigOf(o))) names.push(sigOf(o));
  for (const n of names) sel.add(new Option(n, n));
  sel.add(new Option('Neues Signal…', '__new'));
  sel.value = sigOf(o);
  sel.disabled = !!disabled;
  sel.title = 'Name des Signals';
  sel.onchange = () => {
    if (sel.value === '__new') {
      const n = (prompt('Name des neuen Signals:', String.fromCharCode(65 + allSignals().length)) || '').trim().slice(0, 16);
      if (n) o.sig = n;
      renderWs(); renderPalette(); return;
    }
    o.sig = sel.value;
    if (typeof renderPopup === 'function') renderPopup();
  };
  sel.addEventListener('pointerdown', e => e.stopPropagation());
  return sel;
}
function blockRow(b, inPalette) {
  const def = b.op === 'call' ? { parts: [{ sym: 'ƒ' }, funcName(b.fid)] }
    : b.op === 'repeat' ? { parts: b.mode === 'forever' ? ['wiederhole', { rmode: true }] : b.mode === 'until' ? ['wiederhole', { rmode: true }, { c: 'cond' }] : ['wiederhole', { k: 'n', d: '4' }, { rmode: true }] }
    : BLOCKS[b.op], row = document.createElement('div');
  row.className = 'blk-row';
  const cost = document.createElement('span');
  cost.className = 'blk-cost'; cost.title = b.op === 'wait' ? 'Energie: 1 pro Sekunde' : RATE_COST[b.op] ? 'Energie laufend pro Sekunde, solange gearbeitet wird' : 'Energie pro Ausführung';
  const showCost = () => { cost.textContent = b.op === 'wait' ? fmtCost(BLOCK_COST.wait) + '/s' : RATE_COST[b.op] ? fmtCost(RATE_COST[b.op]) + '/s' : fmtCost(blockCost(b)); };
  appendParts(row, b, def.parts, inPalette, showCost);
  showCost();
  row.append(cost);
  if (!inPalette) {
    const x = document.createElement('button');
    x.className = 'blk-x'; x.textContent = '✕'; x.title = 'Löschen';
    x.onclick = () => { removeBlock(allRoot(), b.uid); renderWs(); };
    row.append(x);
  }
  return row;
}
function blockEl(b, inPalette) {
  const el = document.createElement('div');
  el.className = 'blk' + (BLOCKS[b.op].body ? ' c' : '');
  el.style.setProperty('--c', BLOCK_CATS[BLOCKS[b.op].cat].color);
  el.dataset.uid = b.uid;
  if (b.op === 'call') el.dataset.fid = b.fid;
  el.draggable = true;
  el.append(blockRow(b, inPalette));
  if (BLOCKS[b.op].body) {
    const body = document.createElement('div');
    body.className = 'blk-body';
    if (!inPalette) renderList(b.body, body);
    el.append(body);
    const isIf = b.op === 'if' || b.op === 'ifelse';
    // Zeile „sonst falls …“ / „sonst“ mit ✕ (entfernt diesen Teil)
    const midRow = (label, cond, remove) => {
      const mid = document.createElement('div'); mid.className = 'blk-row blk-mid';
      const nm = document.createElement('i'); nm.className = 'blk-notch'; mid.append(nm);   // Loch für die Nase darüber
      const t = document.createElement('span'); t.textContent = label; mid.append(t);
      if (cond) { mid.append(slotEl2(cond, 'cond', 'bool', inPalette, null)); const d = document.createElement('span'); d.textContent = 'dann'; mid.append(d); }
      if (!inPalette) {
        const x = document.createElement('button'); x.className = 'blk-x mid-x'; x.textContent = '✕'; x.title = `„${label}“ entfernen`;
        x.onclick = e => { e.stopPropagation(); remove(); renderWs(); };
        mid.append(x);
      }
      return mid;
    };
    const askDrop = list => !countBlocks(list) || confirm('Die Blöcke in diesem Teil werden gelöscht. Weiter?');
    if (isIf) for (const e of b.elifs || []) {          // „sonst falls“-Teile
      const body = document.createElement('div'); body.className = 'blk-body';
      if (!inPalette) renderList(e.body, body);
      el.append(midRow('sonst falls', e, () => { if (askDrop(e.body)) b.elifs = b.elifs.filter(o => o !== e); }), body);
    }
    if (isIf ? hasElse(b) : BLOCKS[b.op].body2) {      // „sonst“-Teil
      const body2 = document.createElement('div'); body2.className = 'blk-body';
      if (!inPalette) renderList(b.body2 || (b.body2 = []), body2);
      el.append(midRow('sonst', null, () => { if (!askDrop(b.body2)) return; if (b.op === 'ifelse') b.op = 'if'; delete b.body2; }), body2);
    }
    const foot = document.createElement('div'); foot.className = 'blk-foot';
    const nf = document.createElement('i'); nf.className = 'blk-notch'; foot.append(nf);
    if (isIf) {   // + : zuerst „sonst“, danach jedes Mal ein „sonst falls“ (vor dem „sonst“)
      const add = document.createElement('button'); add.className = 'blk-add';
      add.title = hasElse(b) ? '„sonst falls“ hinzufügen' : '„sonst“ hinzufügen';
      if (inPalette) add.tabIndex = -1;
      else add.onclick = e => {
        e.stopPropagation();
        if (!hasElse(b)) b.body2 = [];
        else (b.elifs || (b.elifs = [])).push({ uid: newUid(), cond: null, body: [] });
        renderWs();
      };
      foot.append(add);
      // − : den untersten Teil entfernen (zuerst „sonst“, dann das letzte „sonst falls“)
      if (hasElse(b) || (b.elifs || []).length) {
        const rm = document.createElement('button'); rm.className = 'blk-add blk-rm';
        rm.title = hasElse(b) ? '„sonst“ entfernen' : 'letztes „sonst falls“ entfernen';
        if (inPalette) rm.tabIndex = -1;
        else rm.onclick = e => {
          e.stopPropagation();
          if (hasElse(b)) { if (!askDrop(b.body2)) return; if (b.op === 'ifelse') b.op = 'if'; delete b.body2; }
          else { const last = b.elifs[b.elifs.length - 1]; if (!askDrop(last.body)) return; b.elifs.pop(); }
          renderWs();
        };
        foot.append(rm);
      }
    }
    el.append(foot);
  }
  el.addEventListener('dragstart', e => {
    e.stopPropagation();
    let els = [el];
    if (inPalette) dragData = { kind: 'new', op: b.op, fid: b.fid, mode: b.mode };
    else {
      // Teil der Auswahl? Dann alle ausgewählten Blöcke zusammen verschieben
      if (!selected.has(b.uid)) setSelection([]);
      const uids = selected.size > 1 ? topSelected() : [b.uid];
      dragData = { kind: 'move', uids };
      els = uids.map(u => document.querySelector(`#progWs .blk[data-uid="${u}"]`)).filter(Boolean);
    }
    e.dataTransfer.setData('text/plain', b.op);
    e.dataTransfer.effectAllowed = 'copyMove';
    dragGhost = els;
    snapshotSlots(inPalette ? [] : els);
    setTimeout(() => { document.body.classList.add('dragging'); if (!inPalette) for (const x of els) x.classList.add('dragging'); });
  });
  if (!inPalette) el.addEventListener('click', e => {
    if (e.target.closest('input, button, select')) return;
    e.stopPropagation();
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      if (selected.has(b.uid)) selected.delete(b.uid); else selected.add(b.uid);
      showSelection();
    } else setSelection([]);
  });
  el.addEventListener('dragend', endDrag);
  if (inPalette) el.addEventListener('click', () => { mainList().push(b.mode ? { ...newBlock(b.op, b.fid), mode: b.mode } : newBlock(b.op, b.fid)); renderWs(); });
  return el;
}
/* ---------- Wert- und Bedingungsblöcke (rund / Sechseck) und ihre Felder ---------- */
// rep = { op: 'var'|'gt'|'lt'|'eq', ... }; ctx: { palette } oder { owner, key } (wo er steckt)
function repEl(rep, ctx) {
  const def = BLOCKS[rep.op], el = document.createElement('span');
  el.className = 'rep ' + def.kind;
  el.style.setProperty('--c', BLOCK_CATS[def.cat].color);
  el.draggable = true;
  if (rep.op === 'var') {
    const n = document.createElement('span'); n.textContent = varName(rep.vid); el.append(n);
    if (ctx.palette) { const v = document.createElement('b'); v.className = 'var-val'; v.dataset.vid = rep.vid; v.textContent = fmtVal((progArm.vals || {})[rep.vid]); el.append(v); }
  } else appendParts(el, rep, def.parts, !!ctx.palette, null);
  el.addEventListener('dragstart', e => {
    e.stopPropagation();
    dragData = ctx.palette ? { kind: 'newrep', rep, type: def.kind } : { kind: 'rep', rep, owner: ctx.owner, key: ctx.key, type: def.kind };
    const r = el.getBoundingClientRect();   // wo der Block gepackt wurde – so liegt der gehaltene Block beim Ziehen
    Object.assign(dragData, { el, gx: e.clientX - r.left, gy: e.clientY - r.top, gw: r.width, gh: r.height });
    e.dataTransfer.setData('text/plain', rep.op); e.dataTransfer.effectAllowed = 'copyMove';
    setTimeout(() => { document.body.classList.add('dragging', 'drag-' + def.kind); el.classList.add('dragging'); });
  });
  el.addEventListener('dragend', e => { e.stopPropagation(); endDrag(); });
  el.addEventListener('click', e => e.stopPropagation());
  if (!ctx.palette) el._rep = { rep, owner: ctx.owner, key: ctx.key };
  return el;
}
const fmtVal = v => String(Math.round((+v || 0) * 1000) / 1000).replace('.', ',');
const sysValText = (op, m) => fmtVal(evalNum({ op }, m));
// Feld in einem Block: nimmt passende Wert-/Bedingungsblöcke auf
function slotEl2(owner, key, type, inPalette, onChange, inputOnly) {
  const s = document.createElement('span');
  s.className = 'slot ' + type;
  const v = owner[key];
  if (!inputOnly && v && typeof v === 'object') s.append(repEl(v, { owner, key }));
  else if (!inputOnly && type === 'bool') s.classList.add('empty');
  if (inPalette) return s;
  s._owner = owner; s._key = key; s._type = type;   // Ziel wird beim Ziehen nach Überlappung bestimmt (repTarget)
  return s;
}
function slotEl(list, i) {
  const s = document.createElement('div');
  s.className = 'blk-slot';
  s._list = list; s._i = i;
  return s;
}
function renderList(list, parent) {
  list.forEach((b, i) => { parent.append(slotEl(list, i)); parent.append(blockEl(b, false)); });
  parent.append(slotEl(list, list.length));
}
function renderWs() {
  const ws = $('progWs');
  ws.innerHTML = '';
  progArm.scripts = scriptsOf(progArm).filter(sc => !isLoose(sc) || sc.body.length);   // leere lose Stapel verschwinden
  for (const sc of scriptsOf(progArm)) {
    if (isLoose(sc)) {   // freistehend: kein Kopfblock, nur ein dezenter Hinweis
      const tag = document.createElement('div'); tag.className = 'loose-tag'; tag.textContent = 'ohne Ereignis – wird nie ausgeführt';
      ws.append(tag);
      const box = document.createElement('div'); box.className = 'loose'; box._sc = sc;
      box.title = 'Ereignis aus der Palette hierher ziehen, damit diese Blöcke laufen';
      renderList(sc.body, box);
      ws.append(box);
      continue;
    }
    ws.append(hatEl(sc));
    renderList(sc.body, ws);
  }
  // Funktionen: eigene Skripte unter dem Hauptprogramm
  for (const f of funcsOf(progArm)) {
    const fh = document.createElement('div');
    fh.className = 'blk hat fn'; fh._fn = f;
    const fr = document.createElement('div'); fr.className = 'blk-row';
    const name = document.createElement('input');
    name.className = 'fn-name'; name.value = f.name; name.title = 'Name der Funktion';
    name.oninput = () => { f.name = name.value.trim() || 'Funktion'; renderPalette(); for (const sp of document.querySelectorAll(`#progWs .blk[data-fid="${f.id}"] .fn-call`)) sp.textContent = f.name; };
    const x = document.createElement('button');
    x.className = 'blk-x'; x.textContent = '✕'; x.title = 'Funktion löschen';
    x.onclick = () => {
      if (f.body.length && !confirm(`Funktion „${f.name}“ mit allen Blöcken löschen?`)) return;
      progArm.funcs = funcsOf(progArm).filter(o => o !== f);
      renderPalette(); renderWs();
    };
    fr.append('Funktion', name, x);
    fh.append(fr);
    ws.append(fh);
    renderList(f.body, ws);
  }
  // ganz unten ablegen = neuer freistehender Stapel
  const nl = document.createElement('div'); nl.className = 'blk-slot loose-new'; nl._loose = true;
  ws.append(nl);
  noseColors(ws);
  markRunning(true);
  markError();
  for (const u of [...selected]) if (!findBlock(allRoot(), u)) selected.delete(u);
  showSelection();
}
// Kopfblock eines Skripts: Startereignis wählbar, ✕ löscht das Skript
function hatEl(sc) {
  const hat = document.createElement('div');
  hat.className = 'blk hat'; hat._sc = sc;
  const row = document.createElement('div'); row.className = 'blk-row';
  const sel = document.createElement('select');
  for (const k of triggersFor(progArm)) sel.add(new Option(TRIGGERS[k], k));
  if (!triggersFor(progArm).includes(sc.trigger) && TRIGGERS[sc.trigger]) sel.add(new Option(TRIGGERS[sc.trigger] + (sc.trigger === 'stone' ? ' – Advanced ist aus!' : ' – kein Funkmodul!'), sc.trigger));
  sel.value = sc.trigger;
  sel.title = 'Wann soll dieses Skript starten?';
  sel.onchange = () => { sc.trigger = sel.value; measDefaults(sc); renderWs(); progRefreshRun(); if (typeof renderPopup === 'function') renderPopup(); };
  const x = document.createElement('button');
  x.className = 'blk-x'; x.textContent = '✕'; x.title = 'Skript löschen';
  x.onclick = () => {
    if (sc.body.length && !confirm('Dieses Skript mit allen Blöcken löschen?')) return;
    progArm.scripts = scriptsOf(progArm).filter(o => o !== sc);
    renderWs(); progRefreshRun();
  };
  row.append('Wenn', sel);
  if (sc.trigger === 'horn') row.append(sigSelect(sc, false));
  if (sc.trigger === 'meas') row.append(...measParts(sc));
  if (trigCost(sc.trigger)) { const c = document.createElement('span'); c.className = 'sig-tag'; [c.textContent, c.title] = trigCost(sc.trigger); row.append(c); }
  row.append(x);
  hat.append(row);
  return hat;
}
// Messwert-Ereignis: [Verbraucher|Batterien] [unter|über|genau] [Zahl] %
function measParts(sc) {
  const mk = (o, k) => {
    const sel = document.createElement('select'); sel.className = 'var-sel';
    for (const [v, t] of Object.entries(o)) sel.add(new Option(t, v));
    sel.value = sc[k]; sel.onchange = () => { sc[k] = sel.value; sc.on = false; };
    sel.addEventListener('pointerdown', e => e.stopPropagation());
    return sel;
  };
  const inp = document.createElement('input');
  inp.type = 'number'; inp.min = 0; inp.max = 100; inp.step = 1; inp.value = sc.val; inp.className = 'meas-val';
  inp.title = 'Prozent (0 – 100)';
  inp.oninput = () => { if (inp.value !== '') { sc.val = clamp(Math.round(+inp.value), 0, 100); sc.on = false; } };
  inp.onchange = () => { inp.value = sc.val; };
  inp.addEventListener('pointerdown', e => e.stopPropagation());
  const num = document.createElement('span'); num.className = 'meas-num'; num.append(inp, ' %');
  return [mk(METER_WHAT, 'what'), mk(METER_CMP, 'cmp'), num];
}
// Linie um eine Nase = Linie des Blocks, in dem sie steckt (sonst wechselt die Umrissfarbe mitten im Block)
function noseColors(root) {
  const cOf = el => el && el.style.getPropertyValue('--c');
  const nextBlk = s => s && s.classList.contains('blk-slot') && s.nextElementSibling && s.nextElementSibling.classList.contains('blk') ? s.nextElementSibling : null;
  for (const el of root.querySelectorAll('.blk')) {
    let to = nextBlk(el.nextElementSibling);
    if (!to && el.parentElement.classList.contains('blk-body')) to = el.parentElement.parentElement;   // letzter im Innenraum: Kerbe von „sonst“ / Fuss
    el.style.setProperty('--nc', cOf(to) || cOf(el));
    if (el.classList.contains('c')) for (const row of el.querySelectorAll(':scope > .blk-row')) {
      const body = row.nextElementSibling, first = body && body.classList.contains('blk-body') && body.querySelector(':scope > .blk');
      row.style.setProperty('--nc', cOf(first) || cOf(el));
    }
  }
}
function addScript(trigger) {
  scriptsOf(progArm).push(newScript(trigger));
  renderWs(); progRefreshRun();
  const ws = $('progWs'); ws.scrollTop = ws.scrollHeight;
}
// Startereignis in der Palette: ziehen oder klicken = neues Skript
function hatPaletteEl(trigger) {
  const el = document.createElement('div');
  el.className = 'blk hat'; el.draggable = true;
  // sieht aus wie im Programm: Ereignis als Auswahl (hier gesperrt – nach dem Hineinziehen wählbar)
  el.innerHTML = `<div class="blk-row">Wenn <select disabled tabindex="-1"><option>${TRIGGERS[trigger]}</option></select>${trigger === 'horn' ? ' <span class="sig-tag">A</span>' : ''}${trigger === 'meas' ? ` <span class="sig-tag">${measText({})}</span>` : ''}${useTag(trigger)}</div>`;
  el.addEventListener('dragstart', e => {
    dragData = { kind: 'hat', trigger };
    e.dataTransfer.setData('text/plain', 'hat');
    setTimeout(() => document.body.classList.add('dragging', 'drag-hat'));
  });
  el.addEventListener('dragend', endDrag);
  el.addEventListener('click', () => addScript(trigger));
  return el;
}
function renderPalette() {
  const pal = $('progPal');
  pal.innerHTML = '';
  const eh = document.createElement('div');
  eh.className = 'pal-cat'; eh.style.setProperty('--c', '#ffbf00'); eh.innerHTML = '<i></i>Ereignisse';
  pal.append(eh);
  { const ks = triggersFor(progArm); if (ks.length) pal.append(hatPaletteEl(ks.includes('start') ? 'start' : ks[0])); }   // nur ein Ereignis – im Programm per Auswahl wechseln
  for (const [cat, c] of Object.entries(BLOCK_CATS)) {
    const h = document.createElement('div');
    h.className = 'pal-cat'; h.style.setProperty('--c', c.color);
    h.innerHTML = `<i></i>${c.label}`;
    pal.append(h);
    if (cat === 'variablen') {
      for (const op of ['myenergy', 'energyof', ...(progArm.type === 'meter' ? ['mcons', 'mbat'] : [])]) {
        const w = document.createElement('div'); w.className = 'rep-pal';
        const el = repEl(newBlock(op), { palette: true });
        if (op !== 'energyof') { const v = document.createElement('b'); v.className = 'var-val sys-val'; v.dataset.op = op; v.textContent = sysValText(op, progArm); el.append(v); }
        w.append(el); pal.append(w);
      }
      for (const v of varsOf(progArm)) {
        const row = document.createElement('div'); row.className = 'var-pal';
        row.append(repEl(newBlock('var', v.id), { palette: true }));
        const x = document.createElement('button'); x.className = 'mini x'; x.textContent = '✕'; x.title = 'Variable löschen';
        x.onclick = () => {
          if (!confirm(`Variable „${v.name}“ löschen?`)) return;
          progArm.vars = varsOf(progArm).filter(o => o !== v);
          renderPalette(); renderWs();
        };
        row.append(x);
        pal.append(row);
      }
      const add = document.createElement('button');
      add.className = 'add'; add.textContent = '+ Neue Variable';
      add.onclick = () => {
        const name = (prompt('Name der neuen Variable:', 'Zähler') || '').trim();
        if (!name) return;
        varsOf(progArm).push({ id: newUid(), name });
        renderPalette(); renderWs();
      };
      pal.append(add);
      if (varsOf(progArm).length) for (const op of ['setvar', 'changevar']) pal.append(blockEl(newBlock(op), true));
      continue;
    }
    if (cat === 'operatoren') {
      for (const op of ['gt']) {   // nur einer – < > = wird im Programm per Auswahl gewechselt
        const w = document.createElement('div'); w.className = 'rep-pal'; w.append(repEl(newBlock(op), { palette: true })); pal.append(w); }
      continue;
    }
    if (cat === 'funktionen') {
      for (const f of funcsOf(progArm)) pal.append(blockEl(newBlock('call', f.id), true));
      const add = document.createElement('button');
      add.className = 'add'; add.textContent = '+ Neue Funktion';
      add.onclick = () => {
        const name = (prompt('Name der neuen Funktion:', 'Funktion ' + (funcsOf(progArm).length + 1)) || '').trim();
        if (!name) return;
        funcsOf(progArm).push({ id: newUid(), name, body: [] });
        renderPalette(); renderWs();
      };
      pal.append(add);
      continue;
    }
    const ops = Object.keys(BLOCKS).filter(op => BLOCKS[op].cat === cat && !isRep(op) && !BLOCKS[op].old && (!BLOCKS[op].for || [].concat(BLOCKS[op].for).includes(progArm.type)) && (!BLOCKS[op].radio || canRadio(progArm)));
    if (cat === 'arm' && ADV_SLOT.has(progArm.type)) {   // mit Advanced-Chip: Bedingung „Stein unter Greifer“
      for (const op of ops) pal.append(blockEl(newBlock(op), true));
      if (!canAdv(progArm)) { const t = document.createElement('div'); t.className = 'pal-note'; t.textContent = 'Kein Advanced-Chip eingebaut (Popup → Module → Chip). Damit erkennt der Arm Steine unter dem Greifer.'; pal.append(t); }
      else { const w = document.createElement('div'); w.className = 'rep-pal'; w.append(repEl(newBlock('stoneunder'), { palette: true })); pal.append(w); }
      continue;
    }
    if (cat === 'hornc' && RADIO_SLOT.has(progArm.type)) {   // Funkmodul: Häkchen direkt hier
      const n = document.createElement('label'); n.className = 'mod-row pal-mod';
      n.innerHTML = `<input type="checkbox" ${progArm.radio ? 'checked' : ''}><span>📡 Funkmodul</span>`;
      const cb = n.querySelector('input'); cb.onchange = () => { toggleRadio(progArm); cb.checked = !!progArm.radio; };
      pal.append(n);
      if (!progArm.radio) { const t = document.createElement('div'); t.className = 'pal-note'; t.textContent = 'Ohne Funkmodul keine Signale senden oder empfangen.'; pal.append(t); continue; }
    }
    if (cat === 'schalten' && progArm.type === 'switch') {
      if (!ctrlsOf(progArm).length) { const t = document.createElement('div'); t.className = 'pal-note'; t.textContent = 'Noch keine Geräte angeschlossen – im Popup „Steuerkabel ziehen“.'; pal.append(t); }
      for (const k of Object.keys(SWITCH_MODES)) pal.append(blockEl({ ...newBlock('swset'), mode: k }, true));
      continue;
    }
    if (cat === 'robo' && progArm.type === 'robot') {   // „fahre zu …“ für jedes Ziel, dann die übrigen
      pal.append(blockEl(newBlock('gopt'), true));   // zuerst: gehe zu ➜ 📍 (Punkt)
      for (const k of Object.keys(ROBOT_GOALS)) pal.append(blockEl({ ...newBlock('goto'), mode: k }, true));
      for (const op of ['chop', 'drop', 'charge']) pal.append(blockEl(newBlock(op), true));
      continue;
    }
    if (!ops.length) { h.remove(); continue; }
    if (cat === 'bohrer') { const t = document.createElement('div'); t.className = 'pal-note';
      t.textContent = `Bohrer kostet während Betrieb ${fmtCost(DRILL_RATE)}/s`; pal.append(t); }
    for (const op of ops) pal.append(blockEl(newBlock(op), true));
    if (cat === 'bohrer') for (const op of ['dprog', 'dstone']) {   // Mess-Blöcke (rund), ohne Wertanzeige
      const w = document.createElement('div'); w.className = 'rep-pal';
      w.append(repEl(newBlock(op), { palette: true })); pal.append(w);
    }
  }
}

/* ---------------------------------------------------------- Ziehen & Ablegen
   Beim Start des Ziehens werden alle Ablageplätze vermessen. Während des Ziehens
   wird der nächste Platz zur Maus gewählt und dort eine Lücke mit Vorschau gezeigt. */
function snapshotSlots(dragEls) {
  const ws = $('progWs'), wr = ws.getBoundingClientRect();
  dropSlots = [];
  for (const s of ws.querySelectorAll('.blk-slot')) {
    if (dragEls.some(d => d.contains(s))) continue;      // nicht in sich selbst
    const r = s.getBoundingClientRect();
    dropSlots.push({ s, x: r.left - wr.left + ws.scrollLeft, y: r.top - wr.top + ws.scrollTop });
  }
  const h = dragEls.reduce((a, d) => a + d.getBoundingClientRect().height, 0);
  dropSlots.h = clamp(h || 32, 28, 600);
}
// Plätze werden jedes Mal neu vermessen – so wie sie gerade zu sehen sind (mit der Vorschau-Lücke).
// Liegt die Maus auf der Vorschau, bleibt es bei diesem Platz: was man sieht, ist, wo der Block landet.
function pickSlot(e) {
  const x = e.clientX, y = e.clientY - 10;
  let best = null, bd = Infinity;
  for (const d of dropSlots) {
    const r = d.s.getBoundingClientRect();
    const dy = d.s === dropSel ? (y >= r.top - 4 && y <= r.bottom + 4 ? 0 : Math.min(Math.abs(y - r.top), Math.abs(y - r.bottom)))
      : Math.abs(y - r.top);
    // tiefer eingerückte Plätze nur, wenn die Maus weit genug rechts ist
    const d2 = dy + (x < r.left - 12 ? 400 : 0) - Math.min(r.left, x) * 0.02;
    if (d2 < bd) { bd = d2; best = d; }
  }
  // unter allem (freie Fläche unten) = neuer freistehender Stapel „ohne Ereignis“ (wird nicht ausgeführt).
  // Die Vorschau-Lücke weiter oben schiebt das Ende nach unten – ihre Höhe zählt nicht mit.
  const nl = dropSlots.find(d => d.s._loose);
  if (nl && dropSel !== nl.s) {
    const gap = dropSel ? dropSel.getBoundingClientRect().height : 0;
    if (y > nl.s.getBoundingClientRect().top - gap + 16) best = nl;
  }
  setDropSel(best && best.s);
}
function setDropSel(s) {
  if (dropSel === s) return;
  if (dropSel) { dropSel.classList.remove('over'); dropSel.innerHTML = ''; }
  dropSel = s;
  if (!s) return;
  s.classList.add('over');
  // ganz unten: schon beim Halten zeigen, dass die Blöcke freistehend (ohne Ereignis) landen
  if (s._loose) { const tag = document.createElement('div'); tag.className = 'loose-tag'; tag.textContent = 'ohne Ereignis – wird nie ausgeführt'; s.append(tag); }
  // Vorschau = Form der gezogenen Blöcke, angedockt an den Block darüber
  for (const src of dragGhost) {
    const g = src.cloneNode(true);
    g.classList.remove('dragging', 'sel'); g.classList.add('ghost');
    g.removeAttribute('draggable'); g.removeAttribute('data-uid');
    for (const x of g.querySelectorAll('[data-uid], [draggable], .sel')) { x.removeAttribute('data-uid'); x.removeAttribute('draggable'); x.classList.remove('sel'); }
    for (const x of g.querySelectorAll('input, select, button')) x.tabIndex = -1;
    s.append(g);
  }
}
function endDrag() {
  dragData = null; setDropSel(null); dropSlots = []; dragGhost = [];
  document.body.classList.remove('dragging', 'drag-hat', 'drag-bool', 'drag-num');
  for (const el of document.querySelectorAll('.slot.over, .rep.dragging')) el.classList.remove('over', 'dragging');
  for (const el of document.querySelectorAll('.blk.dragging')) el.classList.remove('dragging');
  $('progPal').classList.remove('over');
}
/* ---------------------------------------------------------- Auswahl */
function showSelection() {
  for (const el of document.querySelectorAll('#progWs .blk')) el.classList.toggle('sel', selected.has(el.dataset.uid));
  drawSelOutline();
}
// Ein gemeinsamer Rahmen um zusammenhängende ausgewählte Blöcke (keine Linie dazwischen)
function drawSelOutline() {
  const ws = $('progWs');
  if (!ws) return;
  ws.querySelector('.sel-outline')?.remove();
  const tops = [...ws.querySelectorAll('.blk.sel')].filter(el => !el.parentElement.closest('.blk.sel'));
  if (!tops.length) return;
  const wr = ws.getBoundingClientRect(), ox = ws.scrollLeft - wr.left, oy = ws.scrollTop - wr.top;
  const groups = [];
  for (const el of tops) {
    const prev = el.previousElementSibling?.previousElementSibling;
    const g = groups[groups.length - 1];
    if (g && prev === g[g.length - 1]) g.push(el); else groups.push([el]);
  }
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'sel-outline');
  svg.setAttribute('width', ws.scrollWidth); svg.setAttribute('height', ws.scrollHeight);
  const R = 6;
  for (const g of groups) {
    const rs = g.map(el => { const r = el.getBoundingClientRect(); return { l: r.left + ox, t: r.top + oy, r: r.right + ox, b: r.bottom + oy }; });
    const L = Math.min(...rs.map(r => r.l)), last = rs[rs.length - 1];
    // Umriss: oben links → rechte Kante treppenweise hinunter → unten zurück
    let d = `M${L},${rs[0].t + R} Q${L},${rs[0].t} ${L + R},${rs[0].t} H${rs[0].r - R} Q${rs[0].r},${rs[0].t} ${rs[0].r},${rs[0].t + R}`;
    for (let i = 0; i < rs.length; i++) {
      const r = rs[i], n = rs[i + 1];
      if (!n) { d += ` V${r.b - R} Q${r.r},${r.b} ${r.r - R},${r.b}`; break; }
      const y = n.t + 1;
      if (Math.abs(n.r - r.r) < 1) continue;
      d += ` V${y - (n.r < r.r ? R : 0)}`;
      d += n.r < r.r ? ` Q${r.r},${y} ${r.r - R},${y} H${n.r}` : ` H${n.r - R} Q${n.r},${y} ${n.r},${y + R}`;
    }
    d += ` H${L + R} Q${L},${last.b} ${L},${last.b - R} Z`;
    for (const [w, c] of [[7, 'rgba(76,151,255,0.25)'], [3, '#4c97ff']]) {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', c); p.setAttribute('stroke-width', w); p.setAttribute('stroke-linejoin', 'round');
      svg.append(p);
    }
  }
  ws.append(svg);
}
function setSelection(uids) { selected.clear(); for (const u of uids) selected.add(u); showSelection(); }
// ausgewählte Blöcke in Programm-Reihenfolge, ohne die, deren Schleife schon mitkommt
function topSelected() {
  const out = [];
  const walk = list => { for (const b of list) { if (selected.has(b.uid)) out.push(b.uid); else kidsOf(b).forEach(walk); } };
  walk(allRoot());
  return out;
}
const ws = $('progWs');
ws.addEventListener('input', () => { if (selected.size) drawSelOutline(); });
addEventListener('resize', () => { if (selected.size) drawSelOutline(); });
// Gummiband: auf freier Fläche klicken und ziehen
let band = null;
ws.addEventListener('pointerdown', e => {
  if (e.button !== 0 || e.target.closest('.blk')) return;
  const wr = ws.getBoundingClientRect();
  const x = e.clientX - wr.left + ws.scrollLeft, y = e.clientY - wr.top + ws.scrollTop;
  const el = document.createElement('div'); el.className = 'sel-band';
  ws.append(el);
  band = { x, y, el, add: e.shiftKey || e.metaKey || e.ctrlKey, base: new Set(selected) };
  if (!band.add) setSelection([]);
  ws.setPointerCapture(e.pointerId);
  e.preventDefault();
});
ws.addEventListener('pointermove', e => {
  if (!band) return;
  const wr = ws.getBoundingClientRect();
  const x = e.clientX - wr.left + ws.scrollLeft, y = e.clientY - wr.top + ws.scrollTop;
  const l = Math.min(x, band.x), t = Math.min(y, band.y), w = Math.abs(x - band.x), h = Math.abs(y - band.y);
  Object.assign(band.el.style, { left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px' });
  const sel = new Set(band.add ? band.base : []);
  for (const b of ws.querySelectorAll('.blk[data-uid]')) {
    const r = b.querySelector('.blk-row').getBoundingClientRect();
    const bl = r.left - wr.left + ws.scrollLeft, bt = r.top - wr.top + ws.scrollTop;
    if (bl < l + w && bl + r.width > l && bt < t + h && bt + r.height > t) sel.add(b.dataset.uid);
  }
  setSelection([...sel]);
});
const endBand = () => { if (band) { band.el.remove(); band = null; } };
ws.addEventListener('pointerup', endBand);
ws.addEventListener('pointercancel', endBand);
/* ---------- Rechtsklick-Menü: Duplizieren, Kopieren, Einfügen, Löschen … */
let clip = null;   // kopierte Blöcke (Liste) – bleibt beim Wechsel zu einer anderen Maschine erhalten
// tiefe Kopie mit neuen uids (auch in Bedingungen und Werten)
function cloneBlocks(list) {
  const fresh = o => { if (Array.isArray(o)) return o.forEach(fresh); if (o && typeof o === 'object') { if (o.uid) o.uid = newUid(); Object.values(o).forEach(fresh); } };
  const c = deepClone(list); fresh(c); return c;
}
// Blöcke, auf die sich ein Rechtsklick auf b bezieht: die Auswahl, wenn b dazugehört, sonst nur b
const ctxTargets = uid => selected.has(uid) && selected.size > 1 ? topSelected() : [uid];
// nur Blöcke, die die Maschine auch kann (z. B. „bohren“ nicht beim Greifarm)
const blockFits = b => !BLOCKS[b.op] || ((!BLOCKS[b.op].for || [].concat(BLOCKS[b.op].for).includes(progArm.type)) && (!BLOCKS[b.op].radio || canRadio(progArm)));
function fitsMachine(list) {   // unpassende Blöcke weglassen, auch im Inneren von Schleifen
  const out = list.filter(blockFits);
  for (const b of out) { if (b.body) b.body = fitsMachine(b.body); if (b.body2) b.body2 = fitsMachine(b.body2); for (const e of b.elifs || []) e.body = fitsMachine(e.body); }
  return out;
}
const countBlocks = l => l.reduce((n, b) => n + 1 + kidsOf(b).reduce((m, k) => m + countBlocks(k), 0), 0);
function pasteInto(list, i) {
  if (!clip) return;
  const add = fitsMachine(cloneBlocks(clip));
  if (countBlocks(add) < countBlocks(clip)) toast('Manche Blöcke passen nicht zu dieser Maschine – weggelassen');
  if (!add.length) return;
  list.splice(i, 0, ...add);
  setSelection(add.map(b => b.uid)); renderWs(); showSelection();
}
function closeCtx() { const m = $('ctxMenu'); if (m) m.remove(); }
function openCtx(x, y, items) {
  closeCtx();
  const m = document.createElement('div'); m.id = 'ctxMenu'; m.className = 'ctx-menu';
  for (const it of items) {
    if (it === '-') { const hr = document.createElement('div'); hr.className = 'ctx-sep'; m.append(hr); continue; }
    const b = document.createElement('button');
    b.innerHTML = `<span class="ctx-ic">${it.icon || ''}</span><span>${it.label}</span>${it.key ? `<kbd>${it.key}</kbd>` : ''}`;
    if (it.danger) b.classList.add('danger');
    b.disabled = !!it.disabled;
    b.onclick = () => { closeCtx(); it.run(); };
    m.append(b);
  }
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 6) + 'px';
  m.style.top = Math.min(y, innerHeight - r.height - 6) + 'px';
}
const MOD = /Mac/.test(navigator.platform) ? '⌘' : 'Strg+';
ws.addEventListener('contextmenu', e => {
  if (!progArm || e.target.closest('input, select')) return;
  e.preventDefault();
  const repEl = e.target.closest('.rep'), blkEl = e.target.closest('.blk');
  let items;
  if (repEl && repEl._rep) {                                      // Wert / Bedingung in einem Feld
    const { owner, key } = repEl._rep;
    items = [{ icon: TRASH_ICON, label: 'Entfernen', danger: true, run: () => { owner[key] = slotDefault(owner, key); renderWs(); } }];
  } else if (blkEl && blkEl._sc) {                                // Kopf eines Skripts
    const sc = blkEl._sc;
    items = [
      { icon: '⧉', label: 'Skript duplizieren', run: () => { const n = { ...deepClone(sc), id: newScript('start').id, body: cloneBlocks(sc.body), on: false }; const all = scriptsOf(progArm); all.splice(all.indexOf(sc) + 1, 0, n); renderWs(); progRefreshRun(); } },
      { icon: '📋', label: 'Einfügen am Anfang', disabled: !clip, run: () => pasteInto(sc.body, 0) },
      '-',
      { icon: TRASH_ICON, label: 'Skript löschen', danger: true, run: () => { if (sc.body.length && !confirm('Dieses Skript mit allen Blöcken löschen?')) return; progArm.scripts = scriptsOf(progArm).filter(o => o !== sc); renderWs(); progRefreshRun(); } },
    ];
  } else if (blkEl && blkEl._fn) {                                // Kopf einer Funktion
    const f = blkEl._fn;
    items = [
      { icon: '📋', label: 'Einfügen am Anfang', disabled: !clip, run: () => pasteInto(f.body, 0) },
      '-',
      { icon: TRASH_ICON, label: 'Funktion löschen', danger: true, run: () => { if (f.body.length && !confirm(`Funktion „${f.name}“ mit allen Blöcken löschen?`)) return; progArm.funcs = funcsOf(progArm).filter(o => o !== f); renderPalette(); renderWs(); } },
    ];
  } else if (blkEl && blkEl.dataset.uid) {                        // Stapelblock
    const uid = blkEl.dataset.uid, us = ctxTargets(uid), many = us.length > 1;
    const r = findBlock(allRoot(), uid); if (!r) return;
    if (!selected.has(uid)) setSelection([uid]);
    const blocks = us.map(u => findBlock(allRoot(), u)).filter(Boolean).map(x => x.b);
    const what = many ? `${us.length} Blöcke` : 'Block';
    items = [
      { icon: '⧉', label: `${what} duplizieren`, key: MOD + 'D', run: () => duplicateBlocks(us) },
      { icon: '⎘', label: `${what} kopieren`, key: MOD + 'C', run: () => { clip = deepClone(blocks); toast(many ? `${us.length} Blöcke kopiert` : 'Block kopiert'); } },
      { icon: '📋', label: 'Darunter einfügen', key: MOD + 'V', disabled: !clip, run: () => { const t = findBlock(allRoot(), us[us.length - 1]); if (t) pasteInto(t.list, t.i + 1); } },
    ];
    if (!many && BLOCKS[r.b.op].body && kidsOf(r.b).some(k => k.length))
      items.push({ icon: '⬚', label: 'Nur Rahmen entfernen – Inhalt bleibt', run: () => { const t = findBlock(allRoot(), uid); t.list.splice(t.i, 1, ...kidsOf(t.b).flat()); setSelection([]); renderWs(); } });
    items.push('-', { icon: TRASH_ICON, label: `${what} löschen`, key: 'Entf', danger: true, run: () => { for (const u of us) removeBlock(allRoot(), u); setSelection([]); renderWs(); } });
  } else {                                                        // freie Fläche
    items = [
      { icon: '📋', label: 'Hier einfügen (freistehend)', disabled: !clip, run: () => { const sc = newScript('none'); scriptsOf(progArm).push(sc); pasteInto(sc.body, 0); } },
      { icon: '⬚', label: 'Alles auswählen', key: MOD + 'A', run: () => { const all = []; const w = l => l.forEach(b => { all.push(b.uid); kidsOf(b).forEach(w); }); w(allRoot()); setSelection(all); } },
    ];
  }
  openCtx(e.clientX, e.clientY, items);
});
function duplicateBlocks(us) {
  const last = findBlock(allRoot(), us[us.length - 1]); if (!last) return;
  const copy = cloneBlocks(us.map(u => findBlock(allRoot(), u)).filter(Boolean).map(x => x.b));
  last.list.splice(last.i + 1, 0, ...copy);
  setSelection(copy.map(b => b.uid)); renderWs(); showSelection();
}
addEventListener('pointerdown', e => { if (!e.target.closest('#ctxMenu')) closeCtx(); }, true);
addEventListener('keydown', e => { if (e.key === 'Escape' && $('ctxMenu')) { closeCtx(); e.stopImmediatePropagation(); } }, true);
ws.addEventListener('scroll', closeCtx);
// Tastenkürzel: ⌘/Strg + C, V, D, A
addEventListener('keydown', e => {
  if (!progArm || !(e.metaKey || e.ctrlKey) || e.target.closest('input, select, textarea')) return;
  const k = e.key.toLowerCase(), top = topSelected();
  if (k === 'c' && top.length) { clip = deepClone(top.map(u => findBlock(allRoot(), u).b)); toast(top.length > 1 ? `${top.length} Blöcke kopiert` : 'Block kopiert'); e.preventDefault(); }
  else if (k === 'd' && top.length) { duplicateBlocks(top); e.preventDefault(); }
  else if (k === 'v' && clip) {
    e.preventDefault();
    const t = top.length && findBlock(allRoot(), top[top.length - 1]);
    if (t) pasteInto(t.list, t.i + 1); else pasteInto(mainList(), mainList().length);
  } else if (k === 'a') { e.preventDefault(); const all = []; const w = l => l.forEach(b => { all.push(b.uid); kidsOf(b).forEach(w); }); w(allRoot()); setSelection(all); }
});
// Entf / Rücktaste löscht die Auswahl
addEventListener('keydown', e => {
  if (!progArm || !selected.size || e.target.closest('input, select')) return;
  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    for (const u of topSelected()) removeBlock(allRoot(), u);
    setSelection([]); renderWs();
  }
});
// Wert-/Bedingungsblock: Ziel ist das passende Feld, das der gehaltene Block am meisten überdeckt
// (die Maus muss nicht darüber sein). Das Ziel bekommt einen deutlichen Rand.
function repTarget(e) {
  const d = dragData;
  if (!e.clientX && !e.clientY) return d.target || null;   // Firefox meldet manchmal 0/0 – letztes Ziel behalten
  const x0 = e.clientX - d.gx, y0 = e.clientY - d.gy, x1 = x0 + d.gw, y1 = y0 + d.gh;
  let best = null, ba = 0;
  for (const sl of ws.querySelectorAll('.slot.' + d.type)) {
    if (!sl._owner || (d.el && d.el.contains(sl))) continue;           // nicht in sich selbst
    const r = sl.getBoundingClientRect();
    const a = Math.max(0, Math.min(x1, r.right) - Math.max(x0, r.left)) * Math.max(0, Math.min(y1, r.bottom) - Math.max(y0, r.top));
    if (a > ba) { ba = a; best = sl; }
  }
  return best;
}
function setRepTarget(sl) {
  if (dragData.target === sl) return;
  if (dragData.target) dragData.target.classList.remove('over');
  dragData.target = sl;
  if (sl) sl.classList.add('over');
}
ws.addEventListener('dragover', e => {
  if (!dragData) return;
  if (dragData.kind === 'rep' || dragData.kind === 'newrep') { e.preventDefault(); setRepTarget(repTarget(e)); return; }
  e.preventDefault(); if (dragData.kind !== 'hat') pickSlot(e);
});
// Firefox meldet beim Verlassen oft kein Ziel (relatedTarget = null): nur löschen, wenn die Maus wirklich draussen ist
ws.addEventListener('dragleave', e => {
  if (e.relatedTarget && ws.contains(e.relatedTarget)) return;
  const r = ws.getBoundingClientRect();
  if (e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom) return;
  setDropSel(null);
});
ws.addEventListener('drop', e => {
  e.preventDefault();
  if (!dragData) return;
  if (dragData.kind === 'rep' || dragData.kind === 'newrep') {
    const d = dragData, sl = repTarget(e) || d.target;
    if (sl && !(d.kind === 'rep' && d.owner === sl._owner && d.key === sl._key)) {
      const val = d.kind === 'newrep' ? { ...deepClone(d.rep), uid: newUid() } : d.rep;
      if (d.kind === 'rep') d.owner[d.key] = slotDefault(d.owner, d.key);   // aus dem alten Feld nehmen
      sl._owner[sl._key] = val;
    }
    endDrag(); renderWs(); return;
  }
  if (!dropSel && dragData.kind !== 'hat') pickSlot(e);   // Vorschau verloren (z. B. Firefox) → an der Maus neu bestimmen
  const s = dropSel;
  if (dragData.kind === 'hat') {
    const lb = e.target.closest('.loose');   // Ereignis auf freistehende Blöcke ziehen → werden zum Skript
    if (lb) { lb._sc.trigger = dragData.trigger; measDefaults(lb._sc); endDrag(); renderWs(); progRefreshRun(); return; }
    addScript(dragData.trigger); endDrag(); return;
  }
  if (s && s._loose) { const sc = newScript('none'); scriptsOf(progArm).push(sc); dropAt(sc.body, 0); }
  else if (s) dropAt(s._list, s._i); else { const l = mainList(); dropAt(l, l.length); }
});
// Fenster am rechten Rand breiter/schmaler ziehen (Breite wird gemerkt)
{
  const box = document.querySelector('#progModal .prog'), grip = $('progResize'), KEY = 'gameAutomation-progW';
  const setW = w => { box.style.width = Math.round(clamp(w, 520, innerWidth - 40)) + 'px'; };
  try { const w = +localStorage.getItem(KEY); if (w) setW(w); } catch (e) { /* egal */ }
  grip.addEventListener('pointerdown', e => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId);
    const x0 = e.clientX, w0 = box.getBoundingClientRect().width;
    document.body.classList.add('prog-resizing');
    const move = ev => setW(w0 + ev.clientX - x0);
    const up = () => {
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
      document.body.classList.remove('prog-resizing');
      try { localStorage.setItem(KEY, String(parseInt(box.style.width))); } catch (e) { /* egal */ }
    };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  });
}
// Block zurück in die Palette = löschen
const pal = $('progPal');
pal.addEventListener('dragover', e => { if (dragData && (dragData.kind === 'move' || dragData.kind === 'rep')) { e.preventDefault(); pal.classList.add('over'); setDropSel(null); if (dragData.kind === 'rep') setRepTarget(null); } });
pal.addEventListener('dragleave', e => { if (!pal.contains(e.relatedTarget)) pal.classList.remove('over'); });
pal.addEventListener('drop', e => {
  e.preventDefault(); pal.classList.remove('over');
  if (dragData && dragData.kind === 'rep') { const d = dragData; endDrag(); d.owner[d.key] = slotDefault(d.owner, d.key); renderWs(); return; }
  if (dragData && dragData.kind === 'move') { const us = dragData.uids; endDrag(); for (const u of us) removeBlock(allRoot(), u); setSelection([]); renderWs(); }
});

/* ---------------------------------------------------------- Bearbeiten */
function findBlock(list, uid) {
  for (let i = 0; i < list.length; i++) {
    if (list[i].uid === uid) return { list, i, b: list[i] };
    for (const k of kidsOf(list[i])) { const r = findBlock(k, uid); if (r) return r; }
  }
  return null;
}
function removeBlock(list, uid) { const r = findBlock(list, uid); if (r) r.list.splice(r.i, 1); return r && r.b; }
function contains(b, list) { return kidsOf(b).some(k => k === list || k.some(c => contains(c, list))); }
function dropAt(list, i) {
  const d = dragData;
  endDrag();
  if (!d || !list) return;
  if (d.kind === 'new') list.splice(i, 0, d.mode ? { ...newBlock(d.op, d.fid), mode: d.mode } : newBlock(d.op, d.fid));
  else {
    const moving = d.uids.map(u => findBlock(allRoot(), u)).filter(Boolean).map(r => r.b);
    if (!moving.length || moving.some(b => contains(b, list))) return;   // nicht in sich selbst schieben
    // Markierung an der Zielstelle, dann die Blöcke herausnehmen und dort einsetzen
    const MARK = { op: 'mark' };
    list.splice(i, 0, MARK);
    for (const b of moving) removeBlock(allRoot(), b.uid);
    list.splice(list.indexOf(MARK), 1, ...moving);
  }
  renderWs();
}

/* ---------------------------------------------------------- Laufender Block */
let shownCur = null;
function markRunning(force) {
  const cur = progArm && progArm.cur;
  if (!force && cur === shownCur) return;
  shownCur = cur;
  for (const el of document.querySelectorAll('#progWs .blk.running')) el.classList.remove('running');
  if (cur) { const el = document.querySelector(`#progWs .blk[data-uid="${cur}"]`); if (el) el.classList.add('running'); }
}
function markError() {
  for (const el of document.querySelectorAll('#progWs .blk.error')) el.classList.remove('error');
  const u = progArm && progArm.broken && progArm.errUid;
  if (u) { const el = document.querySelector(`#progWs .blk[data-uid="${u}"]`); if (el) el.classList.add('error'); }
}
let shownEnergy = '';
// aktuelle Variablenwerte in der Palette nachführen
function progVarsChanged(m) {
  if (m !== progArm) return;
  for (const el of document.querySelectorAll('#progPal .var-val:not(.sys-val)')) el.textContent = fmtVal((m.vals || {})[el.dataset.vid]);
}
function progTick() {
  if (!progArm) return;
  markRunning(false);
  const on = armRunning(progArm);
  if (on !== $('progRunBtn').classList.contains('stop')) progRefreshRun();
  const m = progArm;
  if (m.type === 'arm' && $('progPose')._sig !== poseSig(m)) renderPose();
  const sig = [eSig(m), m.broken, !!m.disabled, !!m.pend, !!m.nopower, m.type, m.type === 'meter' ? evalNum({ op: 'mcons' }, m) + ',' + evalNum({ op: 'mbat' }, m) : m.type === 'drill' ? evalNum({ op: 'dprog' }, m) + ',' + evalNum({ op: 'dstone' }, m) : ''].join('|');
  if (sig !== shownEnergy) {
    shownEnergy = sig;
    for (const v of document.querySelectorAll('#progPal .sys-val')) v.textContent = sysValText(v.dataset.op || 'myenergy', m);
    const el = $('progEnergy');
    el.classList.toggle('broken', !!m.broken);
    el.innerHTML = m.broken ? '⚠ Kaputt' : m.disabled ? '⏻ Ausgeschaltet'
      : (m.pend || m.nopower ? '<span title="Keine Energie">⚡</span>' : '') + (CRANK.has(m.type) ? mechBar(m, true, true) + (CELL_SLOT.has(m.type) ? cellBar(m) : '') : energyBar(m, true));   // mit Kurbel: hier auch aufziehen
  }
}
