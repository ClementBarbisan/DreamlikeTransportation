/* Trip Poem — postcard image, after the logic of hand-drawn data postcards: every mark encodes something.
 * One drawn side only: one hand-drawn mark per stop, in reading order.
 *   shape      what the name holds (saint, station, town hall, gate, bridge, square, or none)
 *   size       letters in the name
 *   ticks      syllables in the name
 *   double     a doubled letter in the name (ll, ss…)
 *   hatching   colour of the line taken; hatch angle changes with each ride
 *   dots       minutes since the previous stop
 *   flag       getting on; underline: getting off
 *   thread     links the stops of one ride
 *   footsteps / waves / circles: walking / changing / waiting, one per minute
 *   tiny letter: the name's initial
 * No station name is written. The drawing is seeded by the schedule: each mark by its station's name
 * and the time the train is there, the threads and in-between marks by the departure time; all of them
 * also by the frequency of the line taken (trains per hour at boarding, around the departure time).
 * Exposes window.TripPostcard = { render } → SVG string. */
(function () {
  "use strict";

  function fnv(str) {
    let h = 0x811c9dc5;
    for (const ch of str) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }
  function rngFrom(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const plain = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const numeric = (dt) => dt ? dt.slice(9, 11) + ":" + dt.slice(11, 13) : "";
  const minutesOf = (dt) => dt ? +dt.slice(9, 11) * 60 + +dt.slice(11, 13) : 0;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const HAND = "'Segoe Print','Bradley Hand','Chalkboard SE','Comic Sans MS',cursive";
  const INK = "#2b2622", MUTED = "#8a7f70", PAPER = "#f7f0e2";
  const MODE = { metro: "#3b6ea8", bus: "#d0703a", tram: "#4f9a6a", train: "#8a4f9a", boat: "#2c8a9a", cable: "#a8883b", transit: "#7a6e62" };
  const ANGLES = [45, -45, 0, 90, 25, -65];
  const W = 600, H = 400;

  function kindOf(name) {
    const p = plain(name);
    if (/\b(saint|sainte|st|ste|san|sankt)\b/.test(p)) return "saint";
    if (/\b(gare|station|bahnhof|hbf)\b/.test(p)) return "gare";
    if (/\b(mairie|hotel de ville|rathaus|town hall)\b/.test(p)) return "mairie";
    if (/\b(porte|gate|tor)\b/.test(p)) return "porte";
    if (/\b(pont|bridge|brucke)\b/.test(p)) return "pont";
    if (/\b(place|platz|square|plaza)\b/.test(p)) return "place";
    return "plain";
  }

  // ---------- hand-drawn primitives ----------
  function densify(pts, closed, step) {
    const out = [], n = pts.length, segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % n];
      const k = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / step));
      for (let j = 0; j < k; j++) out.push([x1 + (x2 - x1) * j / k, y1 + (y2 - y1) * j / k]);
    }
    if (!closed) out.push(pts[n - 1]);
    return out;
  }
  // A slow, drifting offset makes a line look drawn by hand rather than jittered.
  function wobble(pts, r, amp, closed) {
    let ox = 0, oy = 0;
    const d = pts.map(([x, y], i) => {
      ox = ox * 0.75 + (r() - 0.5) * amp; oy = oy * 0.75 + (r() - 0.5) * amp;
      return (i ? "L" : "M") + (x + ox).toFixed(1) + " " + (y + oy).toFixed(1);
    }).join(" ");
    return d + (closed ? " Z" : "");
  }
  const stroke = (d, colour, w, extra) => `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${w.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"${extra || ""}/>`;
  const handLine = (x1, y1, x2, y2, r, colour, w, amp) => stroke(wobble(densify([[x1, y1], [x2, y2]], false, 4), r, amp == null ? 0.8 : amp, false), colour, w);
  const ring = (cx, cy, R, n) => Array.from({ length: n || 32 }, (_, i) => { const a = i / (n || 32) * Math.PI * 2; return [cx + Math.cos(a) * R, cy + Math.sin(a) * R]; });
  const text = (x, y, s, size, colour, extra) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="${HAND}" font-size="${size}" fill="${colour || INK}"${extra || ""}>${esc(s)}</text>`;

  function shapePts(kind, cx, cy, R, r) {
    switch (kind) {
      case "gare": { const a = R * 0.85; return [[cx - a, cy - a], [cx + a, cy - a], [cx + a, cy + a], [cx - a, cy + a]]; }
      case "mairie": return [[cx, cy - R], [cx + R, cy + R * 0.75], [cx - R, cy + R * 0.75]];
      case "saint": return Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? R * 0.45 : R; return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]; });
      case "porte": {
        const arc = Array.from({ length: 13 }, (_, i) => { const a = Math.PI + i * Math.PI / 12; return [cx + Math.cos(a) * R * 0.8, cy - R * 0.1 + Math.sin(a) * R * 0.8]; });
        return [[cx - R * 0.8, cy + R * 0.9], ...arc, [cx + R * 0.8, cy + R * 0.9]];
      }
      case "pont": return Array.from({ length: 15 }, (_, i) => { const a = Math.PI + i * Math.PI / 14; return [cx + Math.cos(a) * R, cy + R * 0.45 + Math.sin(a) * R]; });
      case "place": return ring(cx, cy, R);
      default: { const sy = 0.7 + r() * 0.35; return ring(cx, cy, R).map(([x, y]) => [x, cy + (y - cy) * sy]); }
    }
  }

  // One mark. p: { kind, R, syllables, doubled, colour, angle, first, last, dots, initial, seed }
  function mark(cx, cy, k, p, uid) {
    const r = rngFrom(p.seed);
    const pts = densify(shapePts(p.kind, cx, cy, p.R, r), true, 2.5);
    const outline = wobble(pts, r, 0.9 * k, true);
    const id = uid();
    let out = `<clipPath id="${id}"><path d="${outline}"/></clipPath><g clip-path="url(#${id})" opacity="0.85">`;
    // Colour-pencil hatching inside the shape.
    const th = p.angle * Math.PI / 180, dx = Math.cos(th), dy = Math.sin(th), D = p.R + 4 * k, sp = 2.8 * k;
    for (let t = -D; t <= D; t += sp) {
      const mx = cx - dy * t, my = cy + dx * t;
      out += handLine(mx - dx * D, my - dy * D, mx + dx * D, my + dy * D, r, p.colour, 1.1 * k, 0.6 * k);
    }
    out += "</g>" + stroke(outline, INK, 1.15 * k);
    if (p.doubled) out += stroke(wobble(densify(shapePts(p.kind, cx, cy, p.R + 3.2 * k, r), true, 2.5), r, 0.9 * k, true), INK, 0.7 * k, ` opacity="0.7"`);
    if (p.kind === "place") out += `<circle cx="${cx}" cy="${cy}" r="${(1.6 * k).toFixed(2)}" fill="${INK}"/>`;
    if (p.kind === "pont") out += handLine(cx - p.R * 1.35, cy + p.R * 0.45, cx + p.R * 1.35, cy + p.R * 0.45, r, INK, 1.1 * k);
    // Syllables: little strokes around the mark.
    const n = Math.min(8, p.syllables), a0 = r() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = a0 + i * Math.PI * 2 / n, r1 = p.R + 3 * k, r2 = p.R + 7 * k;
      out += handLine(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, cx + Math.cos(a) * r2, cy + Math.sin(a) * r2, r, INK, 0.9 * k, 0.3 * k);
    }
    if (p.first) {
      const fx = cx - p.R - 6 * k, top = cy - p.R - 9 * k;
      out += handLine(fx, cy + 2 * k, fx, top, r, INK, 1 * k, 0.4 * k);
      out += `<path d="M${fx} ${top} L${fx + 7 * k} ${top + 2.5 * k} L${fx} ${top + 5 * k} Z" fill="${p.colour}" stroke="${INK}" stroke-width="${(0.7 * k).toFixed(2)}"/>`;
    }
    if (p.last) {
      out += handLine(cx - p.R, cy + p.R + 4.5 * k, cx + p.R, cy + p.R + 4.5 * k, r, INK, 1.1 * k, 0.6 * k);
      out += handLine(cx - p.R * 0.8, cy + p.R + 6.5 * k, cx + p.R * 0.8, cy + p.R + 6.5 * k, r, INK, 0.8 * k, 0.6 * k);
    }
    const dots = Math.min(8, p.dots || 0);
    for (let i = 0; i < dots; i++) out += `<circle cx="${(cx + (i - (dots - 1) / 2) * 3.6 * k).toFixed(1)}" cy="${(cy + 26 * k).toFixed(1)}" r="${(1.25 * k).toFixed(2)}" fill="${INK}"/>`;
    if (p.initial) out += text(cx + 16 * k, cy - 17 * k, p.initial, (8.5 * k).toFixed(1), MUTED);
    return out;
  }

  // In-between time, one mark per minute.
  function between(type, n, cx, cy, s, k, r) {
    n = Math.max(1, Math.min(12, n));
    let out = "";
    const w = s * 0.8, x0 = cx - w / 2;
    if (type === "walk") {
      for (let i = 0; i < n; i++) {
        const x = x0 + (i + 0.5) * w / n, y = cy + (i % 2 ? 3.2 : -3.2) * k;
        out += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(1.5 * k).toFixed(2)}" ry="${(2.6 * k).toFixed(2)}" fill="none" stroke="${INK}" stroke-width="${(0.9 * k).toFixed(2)}" transform="rotate(${(r() * 30 - 15).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
      }
    } else if (type === "change") {
      const pts = Array.from({ length: 60 }, (_, i) => [x0 + w * i / 59, cy + Math.sin(i / 59 * n * Math.PI * 2) * 4.5 * k]);
      out += stroke(wobble(pts, r, 0.4 * k, false), INK, 1 * k);
      out += stroke(`M${(x0 + w - 4 * k).toFixed(1)} ${(cy - 3 * k).toFixed(1)} L${(x0 + w + 1 * k).toFixed(1)} ${cy.toFixed(1)} L${(x0 + w - 4 * k).toFixed(1)} ${(cy + 3 * k).toFixed(1)}`, INK, 1 * k);
    } else {
      for (let i = 0; i < n; i++) {
        const a = i * 2.4, rr = 3.4 * k * Math.sqrt(i);
        out += stroke(wobble(densify(ring(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 2.1 * k, 12), true, 1.5), r, 0.3 * k, true), INK, 0.85 * k);
      }
    }
    return out;
  }

  function frame(prefix, body) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<defs>
<filter id="${prefix}pencil" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="1" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.3"/></filter>
<filter id="${prefix}grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="3" seed="11"/><feColorMatrix values="0 0 0 0 0.42  0 0 0 0 0.36  0 0 0 0 0.28  0 0 0 0.09 0"/></filter>
</defs>
<rect width="${W}" height="${H}" fill="${PAPER}"/><rect width="${W}" height="${H}" filter="url(#${prefix}grain)"/>
<g filter="url(#${prefix}pencil)">${body}</g>
</svg>`;
  }

  // ---------- render ----------
  let counter = 0;
  function render(j, opts) {
    const vmix = Math.imul(opts.variation || 0, 0x9e3779b1);
    // Seeds follow the schedule: another departure time draws another hand.
    // …and the frequency of each line taken (trains per hour at boarding).
    const freq = j.legs.filter((l) => l.kind === "transit").map((l) => (l.perHour == null ? "?" : l.perHour)).join(",");
    const tmix = fnv("@" + numeric(j.dep) + "#" + freq);
    const atMix = (dt) => fnv("@" + numeric(dt));
    const run = ++counter;
    const uidFor = (side) => { let n = 0; return () => `pc${run}${side}${n++}`; };
    const sig = (name) => TripNames.signature(name);

    // Sequence of cells, in time order.
    const cells = [];
    let ride = -1;
    for (const leg of j.legs) {
      if (leg.kind === "transit") {
        ride++;
        const colour = leg.line && leg.line.color ? "#" + leg.line.color : MODE[leg.modeKey] || MODE.transit;
        const stops = leg.stops.length >= 2 ? leg.stops : [{ name: leg.from, dep: leg.dep }, { name: leg.to, arr: leg.arr }];
        let prev = null;
        stops.forEach((s, k) => {
          const at = s.dep || s.arr;
          cells.push({ type: "stop", s, at, perHour: leg.perHour, ride, colour, first: k === 0, last: k === stops.length - 1, dots: prev == null ? 0 : Math.max(0, minutesOf(at) - prev) });
          prev = minutesOf(at);
        });
      } else if (leg.duration >= 60) {
        cells.push({ type: leg.kind === "street" ? "walk" : leg.kind === "transfer" ? "change" : "wait", n: Math.round(leg.duration / 60) });
      }
    }

    // Fit the cells to a grid on the card.
    const AW = 540, AH = 286, top = 82;
    let s = 92, cols, rows;
    for (; s > 18; s -= 2) { cols = Math.floor(AW / s); rows = Math.ceil(cells.length / cols); if (rows * s <= AH) break; }
    cols = Math.min(cols, cells.length);
    rows = Math.ceil(cells.length / cols);
    const k = s / 62, x0 = (W - cols * s) / 2, y0 = top + (AH - rows * s) / 2;
    const centre = (i) => [x0 + (i % cols + 0.5) * s, y0 + (Math.floor(i / cols) + 0.5) * s];

    // Front
    const uidF = uidFor("f");
    let front = text(30, 44, opts.title || "", 20, INK);
    front += text(W - 30, 44, `${numeric(j.dep)} → ${numeric(j.arr)}`, 12, MUTED, ` text-anchor="end"`);
    front += handLine(30, 56, W - 30, 56, rngFrom(fnv("rule") ^ vmix ^ tmix), MUTED, 0.6, 0.6);
    // Threads first, under the marks.
    for (let rd = 0; rd <= ride; rd++) {
      const idx = cells.map((c, i) => c.type === "stop" && c.ride === rd ? i : -1).filter((i) => i >= 0);
      if (idx.length < 2) continue;
      const pts = densify(idx.map(centre), false, 5);
      front += stroke(wobble(pts, rngFrom(fnv("thread" + rd) ^ vmix ^ tmix), 1.2, false), cells[idx[0]].colour, 1.6 * k, ` opacity="0.55"`);
    }
    cells.forEach((c, i) => {
      const [cx, cy] = centre(i);
      if (c.type === "stop") {
        const g = sig(c.s.name);
        front += mark(cx, cy, k, {
          kind: kindOf(c.s.name), R: (5 + Math.min(g.length, 24) / 24 * 12) * k, syllables: g.syllables, doubled: g.doubled,
          colour: c.colour, angle: ANGLES[c.ride % ANGLES.length], first: c.first, last: c.last, dots: c.dots,
          initial: g.initial, seed: g.hash ^ vmix ^ atMix(c.at) ^ fnv("#" + c.perHour),
        }, uidF);
      } else {
        front += between(c.type, c.n, cx, cy, s, k, rngFrom(fnv(c.type + i) ^ vmix ^ tmix));
      }
    });

    return frame(`pc${run}f`, front);
  }

  window.TripPostcard = { render };
})();
