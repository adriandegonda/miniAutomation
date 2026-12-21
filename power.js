'use strict';
/* =========================================================================
   Strom: Mast (zieht Kabel) und Handgenerator (erzeugt Strom, wenn gedrückt)
   Mast ↔ Maschine bilden ein Netz. Jeder Druck auf den Generator verteilt
   GEN_STEP Strom auf die kleinen Batterien der angeschlossenen Maschinen.
   Strom landet NUR in Batterien – das Federwerk (mechanische Energie) lädt er nicht.
   ========================================================================= */

const CABLE_RANGE = 6;        // maximale Kabellänge in Feldern
const MAST_CABLES = 6;        // so viele Kabel passen an einen Mast
const GEN_STEP = 10;          // Energie pro Druck auf den Generator
const BAT_CAP = 300;          // so viel Strom speichert die Batterie-Station (die eingebaute kleine Batterie: CELL_CAP)
const BAT_LEAK = 0.15;        // Selbstentladung pro Sekunde (≈ 9 pro Minute)
const BAT_RATE = 15;          // so schnell gibt sie Strom an die Maschinen ab (pro Sekunde)
const POWERED = new Set(['drill', 'arm', 'belt', 'horn', 'meter', 'switch', 'charge', 'saw']);            // brauchen Strom
const CABLE_OK = new Set(['source', 'drill', 'arm', 'gen', 'mast', 'bat', 'belt', 'diesel', 'horn', 'meter', 'switch', 'charge', 'saw']);
const SWITCH_CABLES = 6;      // so viele rote Steuerkabel passen an eine Schaltstation
const DIESEL_RATE = 8;        // so viel Strom pro Sekunde liefert der Dieselmotor
const DIESEL_CAP = 100;       // Tankinhalt
const DIESEL_OVERLOAD = 25;   // so viele Sekunden Überschuss hält er aus, dann geht er kaputt
const DIESEL_USE = 0;         // Verbrauch pro Sekunde – vorerst ist immer Diesel da
const ROT_RANGE = 3.5;        // so weit (Felder) verdirbt das Abgas den Boden
const ROT_RATE = 0.06;        // Verschmutzung pro Sekunde direkt am Motor; nimmt mit der Entfernung stark ab (hoch 3)
const ROT_HEAL = 0.0148;      // natürliche Reinigung pro Sekunde (Anteil) – 2 Felder weg bleibt es so nur halb braun

const cablesOf = m => cables.filter(c => c.a === m.id || c.b === m.id);
const otherEnd = (c, m) => byId(c.a === m.id ? c.b : c.a);
const cableBetween = (a, b) => cables.find(c => (c.a === a.id && c.b === b.id) || (c.a === b.id && c.b === a.id));
const tileDist = (a, b) => Math.hypot(a.tx - b.tx, a.ty - b.ty);

// Maschinen, die Strom aus dem Netz aufnehmen können: nur mit eingebauter kleiner Batterie
// (ohne Batterie: nur der kleine Grundspeicher von BASE_CAP)
const wantsPower = o => POWERED.has(o.type) && CELL_SLOT.has(o.type) && !o.broken && stored(o) < storeCap(o) - 1e-6;
// alle Maschinen, die über Kabel mit m verbunden sind (m inklusive)
// Ausgeschaltete Stationen hängen nur noch am Ende: sie werden weiter geladen, geben aber selbst nichts ab
// und leiten nicht weiter (auch ein ausgeschalteter Mast nicht)
function network(m) {
  const seen = new Set([m]), todo = [m];
  if (m.disabled && !PROGRAMMABLE.has(m.type)) return seen;   // Geräte mit Programm: aus = nur die Automatik ist aus
  while (todo.length) {
    const cur = todo.pop();
    for (const c of cablesOf(cur)) { const o = otherEnd(c, cur); if (o && !seen.has(o)) { seen.add(o); if (!o.disabled || PROGRAMMABLE.has(o.type)) todo.push(o); } }
    if (cur.type === 'belt') for (const o of beltPowerGroup(cur)) if (!seen.has(o)) { seen.add(o); todo.push(o); }   // verbundene Bänder
  }
  return seen;
}
const netConsumers = m => [...network(m)].filter(o => POWERED.has(o.type));

// Anschlusspunkt eines Kabels (in Welt-Pixeln, schon mit Höhe)
// other = Maschine am anderen Kabelende: Fliessbänder bekommen das Kabel an ihrem nächstgelegenen Punkt
function plugPoint(m, other) {
  if (m.type === 'belt') {
    // nächster Punkt am Band (nicht ganz am Ende), dann seitlich an den Bandrand Richtung Kabel
    const ox = other ? other.tx * T + T / 2 : m.tx * T + T, oy = other ? other.ty * T + T / 2 : m.ty * T;
    let best = null, bp = 0.5, bd = Infinity;
    for (let i = 0; i <= 10; i++) {
      const p = 0.25 + i * 0.05, q = beltPoint(m, p), d = (q.x - ox) ** 2 + (q.y - oy) ** 2;
      if (d < bd) { bd = d; best = q; bp = p; }
    }
    const k = beltCurve(m);
    let nx, ny;
    if (k) { const a = k.a0 + k.da * bp; nx = Math.cos(a); ny = Math.sin(a); }   // quer zum Bogen
    else { nx = -DY[m.dir]; ny = DX[m.dir]; }                                     // quer zum Band
    if (nx * (ox - best.x) + ny * (oy - best.y) < 0) { nx = -nx; ny = -ny; }
    return { x: best.x + nx * 8, y: best.y + ny * 8 };
  }
  const cx = m.tx * T + T / 2, Y = m.ty * T;
  if (m.type === 'mast') return { x: cx, y: Y - 56 };   // oben am einzigen Isolator
  if (m.type === 'drill') return { x: cx + 14, y: Y + 4 };   // Steckdose hinten rechts am Rand
  if (m.type === 'arm') return { x: cx + 13, y: Y + 22 };
  if (m.type === 'gen') return { x: cx + 9, y: Y - 10 };
  if (m.type === 'diesel') return { x: cx + 12, y: Y - 6 };
  if (m.type === 'source') return { x: cx + 17, y: Y + 27 };
  if (m.type === 'bat') return { x: cx + 7, y: Y + 6 };
  if (m.type === 'meter') return { x: cx + 11, y: Y + 4 };
  if (m.type === 'switch') return { x: cx + 10, y: Y - 1 };
  if (m.type === 'charge') return { x: cx + 6, y: Y - 4 };
  if (m.type === 'saw') return { x: cx - 17, y: Y + 18 };
  if (m.type === 'horn') return { x: cx, y: Y - 4 };
  return { x: cx, y: Y + 20 };
}

/* ---------------------------------------------------------- Kabel ziehen */
function cableProblem(mast, t) {
  if (ui.cableKind === 'ctrl') return ctrlProblem(mast, t);
  if (!t) return 'Ziel anklicken: Greifarm, Bohrmaschine, Fliessband, Antenne, Generator, Batterie, Messstation oder Mast';
  if (t === mast) return 'Das ist der Mast selbst';
  if (t.type === 'robot') return 'Der Baumroboter hat kein Kabel – seine Batterie lädt die Ladestation, sein Federwerk zieht man auf';
  if (!CABLE_OK.has(t.type)) return t.name + ' braucht keinen Strom';
  if (cableBetween(mast, t)) return 'Ist schon verbunden';
  if (tileDist(mast, t) > CABLE_RANGE + 0.01) return `Zu weit weg (höchstens ${CABLE_RANGE} Felder)`;
  if (cablesOf(mast).length >= MAST_CABLES) return 'An diesem Mast ist kein Platz mehr';
  if (t.type === 'mast' && cablesOf(t).length >= MAST_CABLES) return 'Am anderen Mast ist kein Platz mehr';
  return null;
}
function startCable(mast, kind) {
  closePopup();
  if (ui.build) toggleBuild(false);
  ui.cable = mast; ui.cableKind = kind || 'power';
  document.body.classList.add('placing');
  toast(kind === 'ctrl' ? 'Steuerkabel ziehen: Station anklicken · Esc = abbrechen' : 'Kabel ziehen: Ziel anklicken · Esc = abbrechen');
}
function cancelCable() { ui.cable = null; ui.cableKind = null; document.body.classList.remove('placing'); }
function finishCable(t) {
  const mast = ui.cable;
  if (!t) { cancelCable(); return; }
  const why = cableProblem(mast, t);
  if (why) { toast(why); return; }
  if (ui.cableKind === 'ctrl') {
    ctrls.push({ a: mast.id, b: t.id });
    cancelCable();
    toast(`Steuerkabel: ${mast.name} → ${t.name}`);
    return;
  }
  const c = { a: mast.id, b: t.id };
  cables.push(c);
  cancelCable();
  pulse([c]);
  toast(`Kabel: ${mast.name} → ${t.name}`);
}
function removeCable(c) { cables = cables.filter(x => x !== c); }

/* ---------------------------------------------------------- Generator */
function genPress(g) {
  g.spinTo = (g.spinTo || 0) + Math.PI / 2;
  g.glow = 0.35;
  if (g.disabled) { toast(g.name + ' ist ausgeschaltet und damit vom Netz getrennt – der Strom geht verloren'); return; }
  const net = network(g);
  if (net.size <= 1) { toast('Nicht angeschlossen – vom Mast ein Kabel zum Generator ziehen'); return; }
  const need = [...net].filter(wantsPower);
  const bats = [...net].filter(m => m.type === 'bat' && m.energy < BAT_CAP);
  if (!need.length && !bats.length) { toast(net.size > 1 && [...net].some(m => (POWERED.has(m.type) && CELL_SLOT.has(m.type)) || m.type === 'bat') ? 'Alle Speicher am Netz sind voll (oder kaputt)' : 'Niemand am Netz kann Strom speichern'); return; }
  // zuerst die Maschinen, was übrig bleibt, geht in die Batterie-Stationen
  const rest = share(need, GEN_STEP, () => CELL_CAP, 'cell');
  share(bats, rest, () => BAT_CAP);
  pulseFrom(g, rest > 1e-6 ? need.concat(bats) : need);
  renderPopup();
}
// verteilt amount gleichmässig; gibt zurück, was übrig bleibt
// f = Speicher: 'energy' (Batterie-Station) oder 'cell' (kleine Batterie einer Maschine)
// Kleine Batterien nehmen höchstens CELL_IN pro Sekunde auf (cellBudget) – der Rest bleibt übrig
function share(list, amount, cap, f = 'energy') {
  // 'cell': Maschine – Batterie, oder ohne Batterie der Grundspeicher (storeKey/storeCap)
  const key = m => f === 'cell' ? storeKey(m) : f, val = m => m[key(m)] || 0;
  const lim = f === 'cell' ? new Map(list.map(m => [m, Math.min(storeCap(m), val(m) + cellBudget(m))])) : null;
  const top = m => lim ? lim.get(m) : cap(m);
  list = list.slice();
  while (amount > 1e-6 && list.length) {
    const part = amount / list.length;
    for (const m of list) { const add = Math.max(0, Math.min(part, top(m) - val(m))); m[key(m)] = val(m) + add; amount -= add; if (lim) m.inB -= add; }
    list = list.filter(m => val(m) < top(m) - 1e-6);
  }
  return amount;
}
// Batterie: entlädt sich langsam und gibt Strom an Maschinen im Netz ab
function updateBat(m, dt) {
  m.energy = Math.max(0, m.energy - BAT_LEAK * dt);
  m.flow = Math.max(0, (m.flow || 0) - dt);
  if (m.energy <= 0) return;
  m.scan = (m.scan || 0) - dt;
  if (m.scan <= 0) { m.scan = 0.25; m.net = network(m); }    // Netz nicht jedes Bild neu suchen
  const need = [...m.net].filter(o => alive(o) && wantsPower(o));
  if (!need.length) return;
  const give = Math.min(m.energy, BAT_RATE * dt);
  const before = m.energy;
  const rest = share(need, give, () => CELL_CAP, 'cell');
  m.energy = before - (give - rest);
  if ((m.pulseT = (m.pulseT || 0) - dt) <= 0) { m.pulseT = 0.7; pulseFrom(m, need); }
  m.flow = 0.3;
}
// Dieselmotor: liefert laufend Strom, solange er an ist und Diesel hat
// Boden erholt sich langsam von selbst: Gleichgewicht aus Abgas und Reinigung
const rotActive = new Set();   // Felder, die in diesem Bild Abgas abbekommen haben
function healRot(dt) {
  for (const k in rot) {
    rot[k] -= rot[k] * ROT_HEAL * dt;
    if (rot[k] < 0.01 && !rotActive.has(k)) delete rot[k];   // fast sauber und kein Abgas mehr → wieder ganz grün
  }
  rotActive.clear();
}
function updateDiesel(m, dt) {
  m.working = false;
  if (!m.on || m.disabled || m.fuel <= 0 || m.broken) { m.over = Math.max(0, (m.over || 0) - dt * 2); return; }
  m.fuel = Math.max(0, m.fuel - DIESEL_USE * dt);
  // Abgas: der Boden ringsum verdirbt langsam – je näher und je länger, desto mehr
  const R = Math.ceil(ROT_RANGE);
  for (let y = m.ty - R; y <= m.ty + R; y++) for (let x = m.tx - R; x <= m.tx + R; x++) {
    const d = Math.hypot(x - m.tx, y - m.ty);
    if (d > ROT_RANGE || !inMap(x, y)) continue;
    const k = key(x, y), f = 1 - d / (ROT_RANGE + 0.5);
    rot[k] = Math.min(1, (rot[k] || 0) + dt * ROT_RATE * f * f * f);   // näher = viel schneller dreckig
    rotActive.add(k);
  }
  if ((m.smoke = (m.smoke || 0) - dt) <= 0) {                 // Abgas aus dem Auspuff
    m.smoke = m.busy ? 0.22 : 0.5;
    puff(m.tx * T + T / 2 - 11 + (Math.random() - 0.5) * 3, m.ty * T - 10, 1, 'rgba(90,90,95,0.45)');
  }
  m.scan = (m.scan || 0) - dt;
  if (m.scan <= 0) { m.scan = 0.25; m.net = network(m); }
  const net = [...m.net].filter(alive);
  const need = net.filter(wantsPower);
  const bats = net.filter(batWants);
  // was Fliessbänder seit dem letzten Mal direkt abgenommen haben (sie speichern nichts)
  const load = Math.min(DIESEL_RATE * dt, m.load || 0); m.load = 0;
  // Überschuss: was niemand abnimmt, überhitzt den Motor – lange zu viel Strom → kaputt
  let surplus = 1 - load / (DIESEL_RATE * dt);
  if (need.length || bats.length) {
    const rest = share(need, DIESEL_RATE * dt - load, () => CELL_CAP, 'cell');
    surplus = share(bats, rest, () => BAT_CAP) / (DIESEL_RATE * dt);
  }
  m.over = Math.max(0, (m.over || 0) + (surplus > 0.05 ? dt * surplus : -dt * 1.5));
  if (m.over > DIESEL_OVERLOAD * 0.25 && !m.warned) { m.warned = true; toast(`⚠ ${m.name}: Überschuss – niemand braucht den Strom. Ausschalten, sonst überhitzt er!`); }
  if (m.over <= 0) m.warned = false;
  if (m.over >= DIESEL_OVERLOAD) { m.on = false; m.busy = false; m.over = 0; breakMachine(m, 'Überhitzt – zu lange zu viel Strom erzeugt'); return; }
  if (!need.length && !bats.length) { m.busy = m.working = load > 0; return; }
  for (const b of bats) batWants(b);   // gerade voll geworden → bis zum nächsten Mal nicht mehr laden
  m.busy = m.working = true;
  if ((m.pulseT = (m.pulseT || 0) - dt) <= 0) { m.pulseT = 0.7; pulseFrom(m, need.length ? need : bats); }
}
// Unendliche Stromquelle (nur im Level-Editor platzierbar): alle am Netz bekommen genau so viel Strom, wie sie gerade brauchen
function updateSource(m, dt) {
  m.flow = Math.max(0, (m.flow || 0) - dt);
  m.scan = (m.scan || 0) - dt;
  if (m.scan <= 0 || !m.net) { m.scan = 0.2; m.net = network(m); }
  let used = 0;
  for (const o of m.net) {
    if (o === m || !alive(o)) continue;
    if (POWERED.has(o.type) && !o.broken) {
      o.infT = time;                                                        // Verbrauch läuft direkt über die Quelle
      if (hasCell(o) && o.cell < CELL_CAP) { used += CELL_CAP - o.cell; o.cell = CELL_CAP; }   // z. B. Ladestation gibt weiter
    }
    if (o.infUse) { used += o.infUse; o.infUse = 0; }
    if (o.type === 'bat' && o.energy < BAT_CAP) { used += BAT_CAP - o.energy; o.energy = BAT_CAP; }
  }
  m.used = (m.used || 0) + used;
  m.acc = (m.acc || 0) + dt;
  if (m.acc >= 1) { m.rate = m.used / m.acc; m.used = 0; m.acc = 0; }   // Strom pro Sekunde (Anzeige)
  if (used > 0) { m.flow = 0.3; if ((m.pulseT = (m.pulseT || 0) - dt) <= 0) { m.pulseT = 0.9; pulseFrom(m, [...m.net].filter(o => o !== m && POWERED.has(o.type))); } }
}
function drawSource(c, m) {   // fremdartige Technik: schwebender Kristall über einem dunklen Ring-Sockel
  const X = m.tx * T, Y = m.ty * T, cx = X + T / 2, t = time + m.id * 1.7;
  const on = m.flow > 0, k = 0.5 + 0.5 * Math.sin(t * 2.4), bob = Math.sin(t * 1.6) * 2.2;
  const G = on ? '#6ff7dc' : '#4fd8c0', G2 = '#b48cff';
  shadow(c, cx, Y + 40, 19, 5);
  // Sockel: dunkles Metall, drei Krallen, leuchtender Ring
  for (const s of [-1, 1]) { c.fillStyle = '#231d31'; c.beginPath(); c.moveTo(cx + s * 13, Y + 30); c.lineTo(cx + s * 20, Y + 39); c.lineTo(cx + s * 9, Y + 37); c.closePath(); c.fill(); }
  ellipse(c, cx, Y + 33, 18, 7, '#1c1728');
  ellipse(c, cx, Y + 31, 17, 6.2, '#3a3150');
  ellipse(c, cx, Y + 30.5, 12, 4.2, '#140f1f');
  c.save(); c.strokeStyle = G; c.lineWidth = 1.4; c.globalAlpha = 0.55 + 0.4 * k;
  c.beginPath(); c.ellipse(cx, Y + 30.5, 12, 4.2, 0, 0, Math.PI * 2); c.stroke();
  // Zeichen am Rand, laufen langsam rundherum
  c.globalAlpha = 0.85; c.fillStyle = G;
  for (let i = 0; i < 7; i++) {
    const a = t * 0.7 + i / 7 * Math.PI * 2, sx = Math.cos(a), sy = Math.sin(a);
    if (sy < 0) continue;                                       // nur vorne sichtbar
    c.fillRect(cx + sx * 15.2 - 1, Y + 32 + sy * 5.2 - (i % 2 ? 1.6 : 0.8), 2, i % 2 ? 3.2 : 1.6);
  }
  c.restore();
  // Lichtsäule vom Sockel zum Kristall
  c.save(); const lg = c.createLinearGradient(0, Y + 30, 0, Y - 4);
  lg.addColorStop(0, 'rgba(111,247,220,0.55)'); lg.addColorStop(1, 'rgba(111,247,220,0)');
  c.fillStyle = lg; c.globalAlpha = 0.5 + 0.4 * k; c.fillRect(cx - 4, Y - 4, 8, 34); c.restore();
  // Bahn der Lichtpunkte (hinten)
  const cy = Y + 5 + bob, orb = i => { const a = t * 2 + i * Math.PI * 2 / 3; return { x: cx + Math.cos(a) * 16, y: cy + 4 + Math.sin(a) * 4.5, front: Math.sin(a) > 0 }; };
  const dot = o => { c.save(); c.globalAlpha = 0.35; circle(c, o.x, o.y, 3.4, G2); c.globalAlpha = 1; circle(c, o.x, o.y, 1.6, '#f1e6ff'); c.restore(); };
  for (let i = 0; i < 3; i++) { const o = orb(i); if (!o.front) dot(o); }
  // Schein
  c.save(); c.globalAlpha = 0.18 + 0.2 * k; circle(c, cx, cy, 17 + 3 * k, G); c.restore();
  // Kristall: Doppelspitze mit Facetten
  const top = cy - 15, mid = cy + 1, bot = cy + 13, w = 8;
  c.fillStyle = '#2fb7a3'; c.beginPath(); c.moveTo(cx, top); c.lineTo(cx - w, mid); c.lineTo(cx, bot); c.closePath(); c.fill();   // links (dunkler)
  c.fillStyle = '#7ff9e3'; c.beginPath(); c.moveTo(cx, top); c.lineTo(cx + w, mid); c.lineTo(cx, bot); c.closePath(); c.fill();   // rechts (hell)
  c.fillStyle = 'rgba(255,255,255,0.55)'; c.beginPath(); c.moveTo(cx, top); c.lineTo(cx + 3, mid - 3); c.lineTo(cx, mid + 2); c.closePath(); c.fill();
  c.fillStyle = 'rgba(20,60,70,0.35)'; c.beginPath(); c.moveTo(cx - w, mid); c.lineTo(cx + w, mid); c.lineTo(cx, bot); c.closePath(); c.fill();
  // Kern pulsiert
  c.save(); c.globalAlpha = 0.6 + 0.4 * k; circle(c, cx, mid - 1, 2.4 + k, '#ffffff'); c.restore();
  // Lichtpunkte vorne
  for (let i = 0; i < 3; i++) { const o = orb(i); if (o.front) dot(o); }
  // Anschluss (seitlich am Sockel, violett)
  rrect(c, cx + 14, Y + 26, 6, 5, 2, '#3a3150'); circle(c, cx + 17, Y + 28.5, 1.3, G2);
}
// Batterie wird erst wieder geladen, wenn sie deutlich leerer ist (nicht bei jedem kleinen Verlust)
const BAT_RECHARGE_GAP = 10; // fehlen mehr als 10 → laden, bis sie wieder voll ist
function batWants(b) {
  if (b.type !== 'bat') return false;
  if (b.energy >= BAT_CAP - 1e-6) b.charging = false;
  else if (b.energy < BAT_CAP - BAT_RECHARGE_GAP) b.charging = true;
  return !!b.charging;
}
function dieselToggle(m) {
  if (!m.on && m.fuel <= 0) { toast('Kein Diesel mehr'); return; }
  m.on = !m.on;
  if (m.on) puff(m.tx * T + T / 2 - 11, m.ty * T - 10, 5, 'rgba(90,90,95,0.55)');
  renderPopup();
}
function updateGen(m, dt) {
  m.spin = (m.spin || 0) + ((m.spinTo || 0) - (m.spin || 0)) * Math.min(1, dt * 10);
  m.glow = Math.max(0, (m.glow || 0) - dt);
}
function pulse(list) { for (const c of list) fx.push({ k: 'pulse', c, t: 0, d: 0.55 }); }
// Strom fliesst von der Quelle weg, nur auf den Wegen zu den Maschinen, die ihn bekommen
// (nicht zum Generator o. ä.), Kabel für Kabel nacheinander
function pulseFrom(src, targets) {
  const dist = new Map([[src, 0]]), via = new Map(), todo = [src];
  const step = (cur, o, c) => { if (o && !dist.has(o)) { dist.set(o, dist.get(cur) + 1); via.set(o, [c, cur]); todo.push(o); } };
  while (todo.length) {
    const cur = todo.shift();
    for (const c of cablesOf(cur)) step(cur, otherEnd(c, cur), c);
    if (cur.type === 'belt') {   // verbundene Bänder leiten den Strom weiter
      for (const o of beltNeighbors(cur)) step(cur, o, null);
    }
  }
  const used = new Map();   // Kabel oder Band → woher der Strom kommt
  for (const t of targets) for (let o = t; via.has(o); o = via.get(o)[1]) { const [c, from] = via.get(o); used.set(c || o, from); }
  for (const [x, from] of used) {
    const delay = -dist.get(from) * 0.3;
    if (x.type === 'belt') continue;   // im Band selbst ist der Strom unsichtbar
    fx.push({ k: 'pulse', c: x, rev: from.id === x.b, t: delay, d: 0.55 });
  }
}

/* ---------------------------------------------------------- Zeichnen */
function drawDiesel(c, m) {
  const X = m.tx * T, Y = m.ty * T, cx = X + T / 2, col = '#d0643b';
  const run = m.on && m.fuel > 0, sh = run ? Math.sin(time * 55) * 0.5 : 0;
  shadow(c, cx, Y + 40, 22, 6);
  // Gehäuse
  rrect(c, cx - 19 + sh, Y + 2, 38, 38, 6, shade(col, -0.3));
  rrect(c, cx - 19 + sh, Y + 2, 38, 20, 6, col);
  c.fillStyle = 'rgba(255,255,255,0.2)'; c.fillRect(cx - 15 + sh, Y + 4, 30, 2);
  // Kamin: kommt oben aus dem Blech (Kragen auf dem Gehäuse), steht vor dessen Oberseite
  const kx = cx - 11 + sh;
  ellipse(c, kx, Y + 12, 7, 3.2, shade(col, -0.35));                 // Loch/Schatten im Blech
  rrect(c, kx - 3.5, Y - 10, 7, 22, 2, '#4a5263');                    // Rohr
  c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(kx - 2, Y - 8, 1.5, 18);
  ellipse(c, kx, Y + 11.5, 5.5, 2.4, '#3b4250');                      // Kragen unten (Rundung)
  rrect(c, kx - 4.5, Y - 12, 9, 4, 2, '#3b4250');                     // Rand oben
  // Kühlergitter vorne
  rrect(c, cx - 14 + sh, Y + 25, 18, 11, 2, '#3b4250');
  c.fillStyle = '#6b7383';
  for (let i = 0; i < 4; i++) c.fillRect(cx - 12 + i * 4.3 + sh, Y + 27, 2, 7);
  // Tank (gelb) rechts mit Füllstand
  rrect(c, cx + 6 + sh, Y - 4, 11, 16, 4, '#e8b33a');
  c.fillStyle = 'rgba(255,255,255,0.25)'; c.fillRect(cx + 8 + sh, Y - 2, 2, 12);
  rrect(c, cx + 9 + sh, Y - 7, 5, 4, 1.5, '#3b4250');
  const lv = Math.max(0, Math.min(1, m.fuel / DIESEL_CAP));
  rrect(c, cx + 7 + sh, Y + 26, 9, 10, 2, '#2f3742');
  if (lv > 0) rrect(c, cx + 8 + sh, Y + 35 - 8 * lv, 7, 8 * lv, 1.5, lv < 0.2 ? '#ff6b5d' : '#ffd54f');
  // Lampe: grün = läuft
  circle(c, cx + 1 + sh, Y + 12, 2.6, run ? (m.busy ? (Math.sin(time * 8) > 0 ? '#7cf2a0' : '#3e8a55') : '#7cf2a0') : '#7a2a2a');
  // Anschluss
  rrect(c, cx + 8.5 + sh, Y - 3, 7, 6, 2, '#4a5263');
}

function drawMast(c, m) {
  const x = m.tx * T + T / 2, y = m.ty * T + 38;
  shadow(c, x, y + 2, 13, 4);
  rrect(c, x - 9, y - 8, 18, 10, 3, '#9e9a90');           // Betonsockel
  rrect(c, x - 9, y - 8, 18, 4, 2, '#c2bfb6');
  rrect(c, x - 3.5, y - 84, 7, 78, 3, '#8a5f34');         // Holzmast
  c.fillStyle = 'rgba(255,255,255,0.16)'; c.fillRect(x - 2, y - 82, 2, 74);
  // ein einziger Anschluss oben auf der Spitze: Isolator mit zwei Rippen
  rrect(c, x - 4.5, y - 87, 9, 4, 2, '#5e3f22');           // Kappe auf dem Mast
  rrect(c, x - 3, y - 95, 6, 9, 2, '#e8eef5');
  rrect(c, x - 4.5, y - 92, 9, 2, 1, '#d3dde8'); rrect(c, x - 4.5, y - 89, 9, 2, 1, '#d3dde8');
  circle(c, x, y - 95, 3, '#c8d4e0');
}
function drawGen(c, m) {
  const X = m.tx * T, Y = m.ty * T, cx = X + T / 2, col = '#3fa87a';
  const a = m.spin || 0, glow = m.glow || 0;
  shadow(c, cx, Y + 40, 21, 6);
  rrect(c, cx - 17, Y - 2, 34, 42, 6, shade(col, -0.3));
  rrect(c, cx - 17, Y - 2, 34, 26, 6, col);
  c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(cx - 13, Y, 26, 2);
  // Schwungrad vorne
  circle(c, cx - 5, Y + 31, 7.5, '#2f3742');
  circle(c, cx - 5, Y + 31, 5.5, '#5d6676');
  c.strokeStyle = '#c8ced8'; c.lineWidth = 1.6; c.lineCap = 'round';
  c.beginPath();
  for (let i = 0; i < 3; i++) { const b = a * 2 + i * 2.094; c.moveTo(cx - 5, Y + 31); c.lineTo(cx - 5 + Math.cos(b) * 5, Y + 31 + Math.sin(b) * 5); }
  c.stroke();
  // Blitz vorne
  poly(c, [cx + 9, Y + 25, cx + 5, Y + 32, cx + 8, Y + 32, cx + 6, Y + 38, cx + 12, Y + 30, cx + 9, Y + 30, cx + 11, Y + 25], '#ffd54f');
  // Lampe oben (leuchtet beim Drücken)
  rrect(c, cx - 13, Y - 10, 13, 14, 4, '#5d6676');
  if (glow > 0) { c.globalAlpha = glow / 0.35 * 0.5; circle(c, cx - 6.5, Y - 5, 11, '#ffe066'); c.globalAlpha = 1; }
  circle(c, cx - 6.5, Y - 5, 4, glow > 0 ? '#fff3a8' : '#bfae55');
  // Kurbel seitlich
  const hx = cx + 14, hy = Y + 12, kx = hx + Math.cos(a) * 8, ky = hy + Math.sin(a) * 5;
  circle(c, hx, hy, 3.4, '#4a5263');
  c.strokeStyle = '#4a5263'; c.lineWidth = 2.6;
  c.beginPath(); c.moveTo(hx, hy); c.lineTo(kx, ky); c.stroke();
  rrect(c, kx - 2.5, ky - 6, 5, 7, 2, '#c4603f');
  // Anschluss
  rrect(c, cx + 5.5, Y - 8, 7, 8, 2, '#4a5263');
  circle(c, cx + 9, Y - 10, 2.4, '#c8d4e0');
}

// Messstation: Pfosten mit Anzeigekasten – zwei Balken (Verbraucher grün, Batterien blau), wenn am Netz
function meterLevels(m) {
  if (m.id == null) return null;
  const net = [...network(m)];
  if (net.length <= 1) return null;
  // Verbraucher = Maschinen mit kleiner Batterie (Messstationen messen, zählen aber nicht mit)
  const cons = net.filter(o => POWERED.has(o.type) && o.type !== 'meter' && hasCell(o)), bats = net.filter(o => o.type === 'bat');
  const f = (l, cap, k) => l.length ? l.reduce((a, o) => a + (o[k] || 0), 0) / (l.length * cap) : null;
  return { c: f(cons, CELL_CAP, 'cell'), b: f(bats, BAT_CAP, 'energy') };
}
// Messwert-Ereignis „Wenn 📊 [Verbraucher|Batterien] [unter|über|genau] X %“: startet das Skript einmal,
// sobald die Bedingung eintritt (nicht dauernd, solange sie gilt)
const METER_WHAT = { c: 'Verbraucher', b: 'Batterien' }, METER_CMP = { lt: '<', gt: '>', eq: '=' };
const MEAS_USE = 1;   // Messwert überwachen kostet Strom pro Sekunde (solange ein Skript „Wenn Messwert“ da ist)
function meterPct(m, w) {
  if (m.type === 'meter' && m.lv !== undefined && time - (m.lvT || 0) <= 0.1) { const v = m.lv && m.lv[w]; return v == null ? null : v * 100; }
  m.lv = meterLevels(m); m.lvT = time;
  const v = m.lv && m.lv[w]; return v == null ? null : v * 100;
}
// Messwert-Ereignis „Wenn 📊 [Verbraucher|Batterien] [unter|über|genau] X %“: solange die Bedingung gilt,
// läuft das Skript immer wieder (sobald die Station frei ist). Wer dabei dauernd sendet, überhitzt.
function updateMeter(m, dt) {
  m.blow = Math.max(0, (m.blow || 0) - dt);
  m.nopower = false;
  if (m.disabled) return;
  stepProgram(m);
  if (m.act) { m.act.t += dt; if (m.act.t >= m.act.dur) m.act = null; }
  // Überwachen braucht laufend Strom – ohne prüft die Station nichts
  if (!m.broken && hasBlocks(m, 'meas')) {
    if (avail(m) < MEAS_USE * dt) { m.nopower = true; return; }
    useEnergy(m, MEAS_USE * dt);
  }
  if ((m.alT = (m.alT ?? 1) - dt) > 0) return;   // nach Bauen/Laden erst kurz Strom fliessen lassen
  m.alT = 0.05;
  const prev = m.mPrev || (m.mPrev = {});
  const list = scriptsOf(m).filter(sc => sc.trigger === 'meas');
  if (!list.length) return;
  const k0 = (m.measNext || 0) % list.length;               // reihum, damit jedes passende Skript drankommt
  for (let i = 0; i < list.length; i++) {
    const sc = list[(k0 + i) % list.length];
    const cur = meterPct(m, sc.what || 'b');
    if (cur == null) { prev[sc.id] = null; continue; }
    const v = +sc.val || 0;
    const cond = sc.cmp === 'gt' ? cur > v : sc.cmp === 'eq' ? Math.round(cur) === v : cur < v;
    const hit = cond || (sc.cmp === 'eq' && prev[sc.id] != null && (prev[sc.id] - v) * (cur - v) < 0);   // genau: auch beim Überspringen
    prev[sc.id] = cur;
    if (!hit || m.broken || armRunning(m) || !sc.body.length) continue;
    m.measNext = (k0 + i + 1) % list.length;
    startProgram(m, 'meas', sc.id);
    break;
  }
}
function drawMeter(c, m) {
  const cx = m.tx * T + T / 2, Y = m.ty * T;
  shadow(c, cx, Y + 40, 12, 4);
  rrect(c, cx - 8, Y + 32, 16, 8, 3, '#9e9a90');                 // Sockel
  rrect(c, cx - 2.5, Y + 12, 5, 22, 2, '#6b7383');               // Pfosten
  if (m.radio) drawRadio(c, cx + 10, Y - 9, 11, m);              // Funkmodul: kleine Antenne
  rrect(c, cx - 15, Y - 10, 30, 26, 5, '#2f8a8a');               // Gehäuse
  rrect(c, cx - 15, Y - 10, 30, 6, [5, 5, 0, 0], '#3aa3a3');
  rrect(c, cx - 11, Y - 3, 22, 15, 3, '#1c2430');                // Bildschirm
  const lv = m.id != null && (m.lvT === undefined || time - m.lvT > 0.3) ? (m.lv = meterLevels(m), m.lvT = time, m.lv) : m.lv;
  if (!lv) { c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(cx - 7, Y + 4, 14, 1.5); return; }   // aus
  const row = (y, f, col) => {
    rrect(c, cx - 8, y, 16, 4, 1.5, 'rgba(255,255,255,0.12)');
    if (f != null && f > 0) rrect(c, cx - 8, y, Math.max(1.5, 16 * Math.min(1, f)), 4, 1.5, col);
  };
  row(Y, lv.c, '#7cf2a0');
  row(Y + 6, lv.b, '#6aa8ff');
}
function drawBat(c, m) {
  const cx = m.tx * T + T / 2, Y = m.ty * T, f = clamp(m.energy / BAT_CAP, 0, 1);
  shadow(c, cx, Y + 40, 16, 5);
  rrect(c, cx - 13, Y + 8, 26, 32, 5, '#2f3742');            // Gehäuse
  rrect(c, cx - 13, Y + 8, 26, 16, 5, '#4a5263');            // Deckel
  c.fillStyle = 'rgba(255,255,255,0.15)'; c.fillRect(cx - 9, Y + 10, 18, 2);
  rrect(c, cx + 3, Y + 3, 8, 7, 2, '#c4603f');               // + Pol
  rrect(c, cx - 11, Y + 3, 8, 7, 2, '#1f2730');              // − Pol
  c.fillStyle = '#fff'; c.font = '800 7px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('+', cx + 7, Y + 6.5); c.fillText('−', cx - 7, Y + 6.5);
  // Ladestand: 5 Balken vorne
  const n = Math.ceil(f * 5 - 0.001), low = f < 0.2;
  for (let i = 0; i < 5; i++) {
    const on = i < n;
    rrect(c, cx - 9 + i * 3.8, Y + 27, 3, 9, 1, on ? (low ? '#ffb14a' : '#7cf2a0') : 'rgba(255,255,255,0.12)');
  }
  if (m.flow > 0) { c.globalAlpha = 0.5 + 0.5 * Math.sin(time * 20); poly(c, [cx + 1, Y + 12, cx - 3, Y + 19, cx, Y + 19, cx - 2, Y + 24, cx + 4, Y + 16, cx + 1, Y + 16, cx + 3, Y + 12], '#ffd54f'); c.globalAlpha = 1; }
}

// Kabel hängt leicht durch: Bezier durch den abgesenkten Mittelpunkt
function cablePath(p, q) {
  const sag = 8 + Math.hypot(q.x - p.x, q.y - p.y) * 0.12;
  const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2 + sag;
  return { cx: 2 * mx - (p.x + q.x) / 2, cy: 2 * my - (p.y + q.y) / 2 };
}
function strokeCable(p, q, col, w, dash) {
  const k = cablePath(p, q);
  ctx.save();
  ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash);
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo(k.cx, k.cy, q.x, q.y); ctx.stroke();
  ctx.restore();
}
// ein Kabel mit seinen Stromstössen – wird mit den Objekten nach y sortiert gezeichnet
function drawCable(c) {
  const a = byId(c.a), b = byId(c.b);
  if (!a || !b) return;
  const p = plugPoint(a, b), q = plugPoint(b, a);
  strokeCable(p, q, 'rgba(255,255,255,0.25)', 3.6);
  strokeCable(p, q, '#2b2b33', 2);
  for (const f of fx) {
    if (f.k !== 'pulse' || f.c !== c || f.t < 0) continue;
    const k = cablePath(p, q), t = f.rev ? 1 - f.t / f.d : f.t / f.d, u = f.rev ? t : 1 - t;
    for (const tt of [t, f.rev ? Math.min(1, t + 0.12) : Math.max(0, t - 0.12)]) {
      const v = 1 - tt;
      const x = v * v * p.x + 2 * v * tt * k.cx + tt * tt * q.x, y = v * v * p.y + 2 * v * tt * k.cy + tt * tt * q.y;
      ctx.globalAlpha = u * (tt === t ? 1 : 0.5);
      circle(ctx, x, y, 3, 'rgba(255,224,102,0.45)');
      circle(ctx, x, y, 1.3, '#fff3a8');
    }
    ctx.globalAlpha = 1;
  }
}
// Sortierschlüssel: knapp vor der vorderen der beiden Maschinen → diese verdeckt das Kabelende
function cableSortY(c) {
  const a = byId(c.a), b = byId(c.b);
  return Math.max(a ? a.ty : 0, b ? b.ty : 0) * T + 39;
}
function drawCables() {
  // Vorschau beim Kabelziehen
  if (ui.cable && alive(ui.cable)) {
    const p = plugPoint(ui.cable), t = ui.hover && ui.hover !== ui.cable ? ui.hover : null;
    const isCtrl = ui.cableKind === 'ctrl', p0 = isCtrl ? ctrlPoint(ui.cable) : p;
    const q = t && (isCtrl ? t.type !== 'chest' : CABLE_OK.has(t.type)) ? (isCtrl ? ctrlPoint(t, ui.cable) : plugPoint(t, ui.cable)) : { x: mouse.wx, y: mouse.wy };
    const bad = t ? cableProblem(ui.cable, t) : Math.hypot(mouse.wx / T - ui.cable.tx - 0.5, mouse.wy / T - ui.cable.ty - 0.5) > CABLE_RANGE;
    strokeCable(p0, q, bad ? 'rgba(120,120,120,0.9)' : isCtrl ? '#d33a2f' : '#2b2b33', 2, [6, 4]);
    // Reichweite
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 6]);
    ctx.beginPath(); ctx.arc(ui.cable.tx * T + T / 2, ui.cable.ty * T + T / 2, (CABLE_RANGE + 0.5) * T, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
}

/* ---------------------------------------------------------- Schaltstation: rote Steuerkabel */
// ctrls = [{ a: Schaltstation, b: Ziel }] – damit schaltet sie Stationen ein und aus (keinen Strom!)
const ctrlsOf = m => ctrls.filter(c => c.a === m.id);
const ctrlBetween = (s, t) => ctrls.find(c => c.a === s.id && c.b === t.id);
const SWITCH_MODES = { on: 'an', off: 'aus', act: 'aktivieren', deact: 'deaktivieren' };
const SWITCH_ICONS = { on: '▶', off: '■', act: '✔', deact: '⏻' };
function ctrlProblem(s, t) {
  if (!t) return 'Gerät anklicken, das geschaltet werden soll';
  if (t === s) return 'Das ist die Schaltstation selbst';
  if (t.type === 'chest') return 'Eine Kiste kann man nicht schalten';
  if (ctrlBetween(s, t)) return 'Ist schon verbunden';
  if (tileDist(s, t) > CABLE_RANGE + 0.01) return `Zu weit weg (höchstens ${CABLE_RANGE} Felder)`;
  if (ctrlsOf(s).length >= SWITCH_CABLES) return 'An dieser Schaltstation ist kein Platz mehr';
  return null;
}
// Anschluss der roten Kabel: an der Schaltstation oben in der Mitte, sonst knapp neben dem Stromanschluss
function ctrlPoint(m, other) {
  if (m.type === 'switch' && (!other || ctrlBetween(m, other))) return { x: m.tx * T + T / 2 - 2, y: m.ty * T - 3 };
  const p = CABLE_OK.has(m.type) ? plugPoint(m, other) : { x: m.tx * T + T / 2, y: m.ty * T + 16 };
  return { x: p.x - 4, y: p.y + 2 };
}
// ein Befehl an ein Gerät: an/aus = Motor bzw. Programm, aktivieren/deaktivieren = Ein/Aus-Schalter der Station
function applySwitch(t, mode) {
  if (mode === 'act') setActive(t, true);
  else if (mode === 'deact') setActive(t, false);
  else if (t.disabled) return;                                    // deaktiviert: an/aus wirkt nicht
  else if (t.type === 'diesel') { if (mode === 'on' && !t.on && t.fuel > 0 && !t.broken) { t.on = true; puff(t.tx * T + T / 2 - 11, t.ty * T - 10, 5, 'rgba(90,90,95,0.55)'); } else if (mode === 'off') t.on = false; }
  else if (PROGRAMMABLE.has(t.type)) {
    if (mode === 'on' && !armRunning(t) && !t.broken && hasTrigger(t, 'start') && hasBlocks(t, 'start')) startProgram(t);
    else if (mode === 'off' && armRunning(t)) stopProgram(t);
  }
}
// Schaltstation sendet einen Befehl an alle Geräte an ihren roten Kabeln – mit Impuls entlang jedes Kabels
function switchAll(s, mode) {
  const cs = ctrlsOf(s).filter(c => byId(c.b));
  if (!cs.length) { breakMachine(s, 'Keine Geräte angeschlossen – erst rote Steuerkabel ziehen'); return false; }
  for (const c of cs) { applySwitch(byId(c.b), mode); fx.push({ k: 'cpulse', c, t: 0, d: 0.45 }); }
  s.lever = 0.4;
  for (const o of machines) o.scan = 0;
  renderPopup();
  return true;
}
function manualSwitch(s, mode) {
  if (s.broken) { toast('Erst reparieren!'); return; }
  if (!ctrlsOf(s).length) { toast('Noch keine Geräte angeschlossen'); return; }
  switchAll(s, mode);
}
// Lämpchen: rot = deaktiviert, grün = aktiv und an, gelb = aktiv, aber aus
const switchLamp = t => isOff(t) ? '#e5484d' : isRunningOn(t) ? '#7cf2a0' : '#ffd54f';
function switchListHtml(m) {
  const rows = ctrlsOf(m).map(c => {
    const t = byId(c.b); if (!t) return '';
    const st = isOff(t) ? 'deaktiviert' : t.type === 'diesel' ? (t.on ? 'an' : 'aus') : PROGRAMMABLE.has(t.type) ? (armRunning(t) ? 'läuft' : 'gestoppt') : 'aktiv';
    return `<div class="cab-row sw-row"><i class="sw-lamp" style="background:${switchLamp(t)}"></i><span>${t.name}</span><span class="cab-e">${st}</span>
      <button class="mini x" data-a="unctrl" data-id="${t.id}" title="Steuerkabel entfernen">✕</button></div>`;
  }).join('');
  const dis = m.broken || !ctrlsOf(m).length ? 'disabled' : '';
  // Geräteliste und Schaltknöpfe stecken unter „Manuell steuern“ (wie beim Greifarm und Bohrer)
  const box = m.ctrl ? `<div class="ctrl-box sw-box"><div class="cab-list">${rows || '<div class="pp-status">Noch keine Geräte angeschlossen.</div>'}</div>
    <div class="sw-btns">${Object.entries(SWITCH_MODES).map(([k, t]) => `<button class="btn solid" data-a="swall" data-mode="${k}" ${dis} title="An alle angeschlossenen Geräte">${SWITCH_ICONS[k]} ${t}</button>`).join('')}</div></div>` : '';
  return `${ctrlHead(m)}${box}
    <button class="btn solid sw-cable" data-a="ctrl-cable" ${ctrlsOf(m).length >= SWITCH_CABLES ? 'disabled' : ''}>🔴 Steuerkabel ziehen</button>`;
}
function updateSwitch(m, dt) {
  m.lever = Math.max(0, (m.lever || 0) - dt);
  stepProgram(m);
  if (m.act) { m.act.t += dt; if (m.act.t >= m.act.dur) m.act = null; }
}
// Schaltkasten auf einem Fuss: Lämpchen für die ersten Ziele, roter Hebel, Steckdosen oben
function drawSwitch(c, m) {
  const cx = m.tx * T + T / 2, Y = m.ty * T;
  shadow(c, cx, Y + 40, 14, 4);
  rrect(c, cx - 9, Y + 33, 18, 7, 3, '#9e9a90');
  rrect(c, cx - 4, Y + 24, 8, 11, 2, '#5d6676');
  if (m.radio) drawRadio(c, cx - 11, Y + 1, 14, m);
  rrect(c, cx - 2 - 3.5, Y - 6, 7, 7, 2, '#8a2a24');                        // Steckdose rote Kabel
  circle(c, cx - 2, Y - 3, 1.5, '#f2b3ad');
  rrect(c, cx + 10 - 3.5, Y - 4, 7, 7, 2, '#3b4250');                        // Strom
  circle(c, cx + 10, Y - 1, 1.5, '#c8d4e0');
  rrect(c, cx - 15, Y - 1, 30, 27, 5, '#6b7383');                            // Gehäuse
  rrect(c, cx - 15, Y - 1, 30, 6, [5, 5, 0, 0], '#828a99');
  rrect(c, cx - 11, Y + 7, 22, 9, 3, '#1c2430');                             // Lämpchenleiste
  const ts = m.id != null ? ctrlsOf(m).map(k => byId(k.b)).filter(Boolean).slice(0, 3) : [];
  for (let i = 0; i < 3; i++) {
    const t = ts[i], col = !t ? '#3a4150' : switchLamp(t);
    if (t && !isOff(t) && isRunningOn(t)) { c.globalAlpha = 0.35; circle(c, cx - 6 + i * 6, Y + 11.5, 4, col); c.globalAlpha = 1; }
    circle(c, cx - 6 + i * 6, Y + 11.5, 2, col);
  }
  // Hebel rechts: kippt beim Schalten
  const a = -0.6 + (m.lever > 0 ? Math.sin(m.lever / 0.4 * Math.PI) * 1.1 : 0);
  const hx = cx + 6, hy = Y + 21;
  rrect(c, hx - 4, hy - 2, 8, 5, 2, '#3b4250');
  c.strokeStyle = '#c8ced8'; c.lineWidth = 2; c.lineCap = 'round';
  c.beginPath(); c.moveTo(hx, hy); c.lineTo(hx + Math.sin(a) * 8, hy - Math.cos(a) * 8); c.stroke();
  circle(c, hx + Math.sin(a) * 8, hy - Math.cos(a) * 8, 2.6, '#e5484d');
  rrect(c, cx - 11, Y + 19, 9, 3, 1.5, 'rgba(255,255,255,0.25)');
}
// rotes Steuerkabel mit Schaltimpuls
function drawCtrl(c) {
  const a = byId(c.a), b = byId(c.b);
  if (!a || !b) return;
  const p = ctrlPoint(a, b), q = ctrlPoint(b, a);
  strokeCable(p, q, 'rgba(255,255,255,0.25)', 3.2);
  strokeCable(p, q, '#c8302a', 1.8);
  for (const f of fx) {
    if (f.k !== 'cpulse' || f.c !== c) continue;
    const k = cablePath(p, q), t = f.t / f.d, v = 1 - t;
    const x = v * v * p.x + 2 * v * t * k.cx + t * t * q.x, y = v * v * p.y + 2 * v * t * k.cy + t * t * q.y;
    ctx.globalAlpha = 1 - t * 0.5; circle(ctx, x, y, 3.2, 'rgba(255,120,110,0.55)'); circle(ctx, x, y, 1.4, '#ffd9d6'); ctx.globalAlpha = 1;
  }
}
const ctrlSortY = c => { const a = byId(c.a), b = byId(c.b); return Math.max(a ? a.ty : 0, b ? b.ty : 0) * T + 38; };

/* ---------------------------------------------------------- Popups */
function renderPowerPopup(m, el, head) {
  if (m.type === 'mast') {
    const rows = cablesOf(m).map(c => {
      const o = otherEnd(c, m);
      return o ? `<div class="cab-row"><span>🔌 ${o.name}</span><button class="mini x" data-a="uncable" data-id="${o.id}" title="Kabel entfernen">✕</button></div>` : '';
    }).join('');
    el.innerHTML = `${head}
      <div class="cab-list">${rows || '<div class="pp-status">Noch keine Kabel.</div>'}</div>
      <div class="pp-status">${cablesOf(m).length} / ${MAST_CABLES} Kabel · Reichweite ${CABLE_RANGE} Felder</div>
      <button class="btn primary wind" data-a="cable">🔌 Kabel ziehen</button>${manualBox(m)}`;
  } else if (m.type === 'bat') {
    const connected = network(m).size > 1;
    el.innerHTML = `${head}
      <div class="pp-bar"><i class="${m.energy < BAT_CAP * 0.2 ? 'low' : ''}" style="width:${m.energy / BAT_CAP * 100}%"></i><span>⚡ ${Math.round(m.energy)} / ${BAT_CAP}</span></div>
      ${connected ? '' : '<div class="pp-status">Nicht angeschlossen – vom Mast ein Kabel hierher ziehen</div>'}${manualBox(m)}`;
  } else if (m.type === 'source') {
    const connected = network(m).size > 1;
    el.innerHTML = `${head}
      <div class="pp-bar cell inf"><i style="width:100%"></i><span>⚡ ∞ unendlich</span></div>
      <div class="pp-status">${connected ? `Liefert genau den Strom, den das Netz gerade braucht${m.rate > 0.05 ? ` – jetzt ${Math.round(m.rate * 10) / 10} pro Sekunde` : ' – gerade braucht niemand Strom'}` : 'Nicht angeschlossen – vom Mast ein Kabel hierher ziehen'}</div>`;
  } else if (m.type === 'diesel') {
    const connected = network(m).size > 1;
    const st = m.broken ? 'Kaputt – reparieren!' : !connected ? 'Nicht angeschlossen – vom Mast ein Kabel hierher ziehen'
      : !m.on ? 'Ausgeschaltet' : m.fuel <= 0 ? 'Kein Diesel mehr' : m.working ? `Läuft – liefert ${DIESEL_RATE} Strom pro Sekunde` : 'Leerlauf – am Netz ist alles voll';
    const heat = Math.min(1, (m.over || 0) / DIESEL_OVERLOAD);
    const err = m.broken && m.error ? `<div class="pp-err">⚠ ${m.error}</div>` : '';
    const btn = m.broken
      ? repairButton(m)
      : `<button class="btn ${m.on ? 'stop' : 'primary'} wind" data-a="diesel">${m.on ? '⏻ Ausschalten' : '⏻ Einschalten'}</button>`;
    el.innerHTML = `${head}
      <div class="pp-bar"><i style="width:${m.fuel / DIESEL_CAP * 100}%;background:#e8b33a"></i><span>⛽ Diesel${DIESEL_USE ? ` ${Math.round(m.fuel)} / ${DIESEL_CAP}` : ': immer voll'}</span></div>
      ${err}
      <div class="pp-bar heat ${heat > 0.7 ? 'hot' : ''}"><i style="width:100%;clip-path:inset(0 ${(100 - heat * 100).toFixed(1)}% 0 0)"></i><span>🌡 Temperatur</span></div>
      <div class="pp-status">${st}${m.on && !m.broken && heat > 0 && !m.working ? ' · zu viel Strom – ausschalten, sonst überhitzt er!' : ''}</div>
      ${m.broken ? btn : ''}${manualBox(m, m.broken ? '' : btn)}`;
  } else {
    const connected = network(m).size > 1;
    el.innerHTML = `${head}
      <div class="pp-status">${connected ? 'Am Netz angeschlossen – wie viel Strom da ist, zeigt eine Messstation' : 'Nicht angeschlossen – vom Mast ein Kabel hierher ziehen'}</div>
      ${manualBox(m, `<button class="btn primary wind" data-a="gen">⚡ Strom erzeugen <small>(+${GEN_STEP})</small></button>`)}`;
  }
}
// ganzes Netz eines Generators: Verbraucher und Batterien zusammengefasst, aufklappbar mit allen Geräten
function netSummary(m) {
  const net = [...network(m)], cons = net.filter(o => POWERED.has(o.type) && o.type !== 'meter' && hasCell(o)), bats = net.filter(o => o.type === 'bat');
  if (!cons.length && !bats.length) return '<div class="pp-status">Keine Batterie am Netz – Maschinen ohne Batterie speichern keinen Strom</div>';
  const sum = l => l.reduce((a, o) => a + ((o.type === 'bat' ? o.energy : o.cell) || 0), 0);
  const bar = (icon, label, have, cap, extra = '') => `<div class="net-sum"><span class="net-lbl">${icon} ${label}</span>
    <div class="pp-bar"><i class="${have < cap * 0.25 ? 'low' : ''}" style="width:${cap ? have / cap * 100 : 0}%"></i><span>⚡ ${Math.round(have)} / ${cap} · ${cap ? Math.floor(have / cap * 100) : 0} %${extra}</span></div></div>`;
  const broken = cons.filter(o => o.broken).length;
  let h = '<div class="net-box">';
  if (cons.length) h += bar('⚙', `${cons.length} Verbraucher`, sum(cons), cons.length * CELL_CAP, broken ? ` · ${broken} ⚠` : '');
  if (bats.length) h += bar('🔋', `${bats.length} Batterie${bats.length === 1 ? '' : 'n'}`, sum(bats), bats.length * BAT_CAP);
  h += `<button class="net-toggle" data-a="netlist">${m.netOpen ? '▾ Geräte ausblenden' : `▸ Alle ${cons.length + bats.length} Geräte anzeigen`}</button>`;
  if (m.netOpen) h += '<div class="cab-list">' + cons.map(o => `<div class="cab-row"><span>${o.name}</span><span class="cab-e">🔋 ${Math.round(o.cell)}${o.broken ? ' ⚠' : ''}</span></div>`).join('')
    + bats.map(o => `<div class="cab-row"><span>🔋 ${o.name}</span><span class="cab-e">⚡ ${Math.round(o.energy)} / ${BAT_CAP}</span></div>`).join('') + '</div>';
  return h + '</div>';
}
const eOf = o => Math.round((CELL_SLOT.has(o.type) ? o.cell : o.energy) || 0);
function powerSig(m) {
  if (m.type === 'source') return 'src' + (network(m).size > 1) + Math.round((m.rate || 0) * 10);
  if (m.type === 'gen' || m.type === 'diesel') return m.type + (network(m).size > 1) + (m.type === 'diesel' ? [m.on, m.working, Math.round(m.fuel), m.broken, m.repair, Math.round((m.over || 0) / DIESEL_OVERLOAD * 100)].join('') : '');
  if (m.type === 'mast') return 'm' + cablesOf(m).map(c => c.a + '-' + c.b).join(',');
  if (m.type === 'meter') return 'me' + (m.netOpen ? 'o' : 'c') + [...network(m)].map(o => eOf(o) + (o.broken ? 'x' : '')).join(',');
  return m.type + (m.netOpen ? 'o' : 'c') + network(m).size + Math.round(m.energy || 0) + (m.type === 'diesel' ? [m.on, m.working, Math.round(m.fuel), m.broken, m.repair, Math.round((m.over || 0) / DIESEL_OVERLOAD * 100)].join('') : '') + [...network(m)].map(o => eOf(o) + (o.broken ? 'x' : '')).join(',');
}
