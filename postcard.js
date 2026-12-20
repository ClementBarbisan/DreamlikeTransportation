/* Trip Poem — postcard image, after the logic of hand-drawn data postcards: every mark encodes something.
 * The card is drawn from the poem: one hand-drawn mark per line, in reading order, so the station names
 * and the distances that shape the poem shape the card too.
 *   shape      the line's kind (invented word: star, erased/crossed out: gate, permutation: bridge,
 *              battery aside: town hall, list item: square), else what its words hold, else a loose oval
 *   size       letters in the line
 *   ticks      words in the line
 *   double     a doubled letter in the line (ll, ss…)
 *   hatching   colour of the ride the stanza tells; hatch angle changes with each stanza
 *   dots       how far right the line drifts (indent / blank space)
 *   flag       first line of a stanza; underline: its last
 *   thread     links the lines of one stanza
 *   footsteps / waves / circles: lines of marks (— → · ○), one per mark
 *   tiny letter: the line's initial; invented words are written under their star; the chant runs along the foot
 * Seeded by the poem's text, and by the frequency of the lines taken (trains per hour at boarding).
 * The card's style comes from the stations of the trip (every stop of every ride):
 *   paper & ink   every station adds the place in the alphabet of its main word's initial ("Gare
 *                 Saint-Lazare" reads L); the sum picks one of eight papers
 *   technique     the kind of name most stations share: saints stipple, stations cross-hatch, squares wash,
 *                 gates and bridges hatch; ordinary names leave it to the names' own hash
 *   layout        average name length: short names sit in a grid, then a meander, a wave, long ones a spiral
 *   hand          how many names hold a doubled letter: the more, the shakier the line
 *   lettering     initial of the last station's main word
 *   border        the last station's kind: stamp perforations, a double rule, corner marks, or none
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
  const letters = (s) => plain(s).replace(/[^a-z]/g, "") || "a";
  const numeric = (dt) => dt ? dt.slice(9, 11) + ":" + dt.slice(11, 13) : "";
  const minutesOf = (dt) => dt ? +dt.slice(9, 11) * 60 + +dt.slice(11, 13) : 0;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const FONTS = [
    "'Segoe Print','Bradley Hand','Chalkboard SE','Comic Sans MS',cursive",
    "'Noteworthy','Marker Felt','Segoe Print',cursive",
    "'American Typewriter','Courier New',monospace",
    "'Snell Roundhand','Apple Chancery','Lucida Handwriting',cursive",
    "'Futura','Avenir Next','Gill Sans',sans-serif",
  ];
  // Paper, ink and pencil-grey, eight of them across the alphabet (a–c, d–f, … v–z).
  const PALETTES = [
    ["#f7f0e2", "#2b2622", "#8a7f70"], ["#e6eef4", "#1f2d3d", "#6d8096"], ["#e3cfa8", "#3a2a18", "#86704f"],
    ["#e4f0e6", "#1e3326", "#6b8a74"], ["#f6e4e0", "#3b2226", "#9a7479"], ["#ebebe8", "#222222", "#7c7c78"],
    ["#f8efc8", "#33301c", "#8c8459"], ["#ece6f3", "#2a2238", "#7d7290"],
  ];
  // Set per card by styleFor() at the start of render().
  let HAND = FONTS[0], PAPER = PALETTES[0][0], INK = PALETTES[0][1], MUTED = PALETTES[0][2], WOB = 1;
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
      ox = ox * 0.75 + (r() - 0.5) * amp * WOB; oy = oy * 0.75 + (r() - 0.5) * amp * WOB;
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
    const D = p.R + 4 * k;
    if (p.tech === "wash") {
      // Watercolour: two loose layers of colour, the second slipping off the outline.
      out += `<path d="${outline}" fill="${p.colour}" opacity="0.45"/></g>`;
      out += `<path d="${outline}" fill="${p.colour}" opacity="0.22" transform="translate(${(1.8 * k).toFixed(1)} ${(1.2 * k).toFixed(1)})"/>`;
    } else if (p.tech === "stipple") {
      // Stippling: dots of colour, as many as the shape's area allows.
      const n = Math.round(D * D / (k * k * 5));
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * D;
        out += `<circle cx="${(cx + Math.cos(a) * rr).toFixed(1)}" cy="${(cy + Math.sin(a) * rr).toFixed(1)}" r="${((0.6 + r() * 0.6) * k).toFixed(2)}" fill="${p.colour}"/>`;
      }
      out += "</g>";
    } else {
      // Colour-pencil hatching inside the shape; cross-hatching adds a second pass across it.
      for (const ang of p.tech === "cross" ? [p.angle, p.angle + 90] : [p.angle]) {
        const th = ang * Math.PI / 180, dx = Math.cos(th), dy = Math.sin(th), sp = (p.tech === "cross" ? 3.6 : 2.8) * k;
        for (let t = -D; t <= D; t += sp) {
          const mx = cx - dy * t, my = cy + dx * t;
          out += handLine(mx - dx * D, my - dy * D, mx + dx * D, my + dy * D, r, p.colour, 1.1 * k, 0.6 * k);
        }
      }
      out += "</g>";
    }
    out += stroke(outline, INK, 1.15 * k);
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
    } else if (type === "far") {
      // A long stretch between two stops: a faint dashed track, one dot per kilometre or so.
      out += stroke(wobble(densify([[x0, cy], [x0 + w, cy]], false, 3), r, 0.5 * k, false), MUTED, 0.8 * k, ` stroke-dasharray="${(3 * k).toFixed(1)} ${(4 * k).toFixed(1)}"`);
      for (let i = 0; i < n; i++) out += `<circle cx="${(x0 + (i + 0.5) * w / n).toFixed(1)}" cy="${(cy - 5 * k).toFixed(1)}" r="${(1.3 * k).toFixed(2)}" fill="${INK}"/>`;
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

  // ---------- reading the poem ----------
  // The postcard is drawn from the poem, line by line, so whatever shapes the poem (station names,
  // distances, the hour) shapes the card. Each line becomes one cell:
  //   a line of marks (— → ○ ·)  → footsteps / waves / circles, one per mark
  //   any other line             → one hand-drawn mark: shape from the line's kind, size from its length,
  //                                ticks from its words, hatching from the ride's colour, dots from its indent
  //   the chant                  → written along the foot of the card; invented words → written under their mark
  const MARK_TYPE = { "—": "walk", "→": "change", "·": "far", "○": "wait" };
  const KIND_BY_CLS = { neo: "saint", perm: "pont", erased: "porte", strike: "porte", hue: "gare", aside: "mairie", item: "place", num: "mairie" };
  function linesOf(poem) {
    if (poem.layout === "field") {
      return poem.items.map((it) => ({ text: it.text, cls: it.cls || "", group: it.group, ink: it.ink, mode: it.mode, drift: (it.gap || 0) + it.x * 4 }));
    }
    return poem.stanzas.flatMap((st, g) => st.lines.map((l) => {
      const parts = l.parts.filter((p) => p.cls !== "tm");
      const marks = parts.filter((p) => p.cls === "marks").map((p) => p.t).join(" ");
      const cls = l.cls || (parts.find((p) => p.cls && p.cls !== "marks") || {}).cls || (l.parts.some((p) => p.cls === "tm") ? "stamped" : "");
      return { text: parts.filter((p) => p.cls !== "marks").map((p) => p.t).join("").trim(), marks, cls, group: g, ink: st.ink, mode: st.mode, drift: l.indent || 0 };
    }));
  }
  function cellFor(line) {
    const glyphs = (line.marks || line.text).match(/[—→○·]/g) || [];
    const words = line.text.replace(/[—→○·]/g, " ").trim();
    const hasWords = /[\p{L}\p{N}]/u.test(words);
    if (line.marks || line.cls === "marks" || (glyphs.length && !hasWords)) {
      // A row of dots alone is a long hop between stops; with a verb it is a change.
      const t = glyphs[0] === "·" && hasWords ? "change" : MARK_TYPE[glyphs[0]] || "wait";
      return { type: t, n: glyphs.length || 1 };
    }
    if (!words) return null;
    return { type: "stop", text: words };
  }

  // ---------- style from the stations ----------
  const TECH_BY_KIND = { saint: "stipple", gare: "cross", mairie: "cross", place: "wash", porte: "hatch", pont: "hatch" };
  const TECHS = ["hatch", "cross", "stipple", "wash"];
  const BORDER_BY_KIND = { saint: "stamp", gare: "double", mairie: "double", place: "corners", porte: "corners", pont: "stamp" };
  const BORDERS = ["none", "stamp", "double", "corners"];
  function styleFor(names) {
    const sig = (n) => TripNames.signature(n);
    const all = fnv(names.map(plain).join("|"));
    // A name's main word: its longest word that is not "gare", "saint", "porte"… (the signature's shard).
    const mainLetter = (n) => (sig(n).shard || sig(n).initial)[0] || "a";
    const last = mainLetter(names[names.length - 1]);
    const kinds = {};
    names.forEach((n) => { const kd = kindOf(n); if (kd !== "plain") kinds[kd] = (kinds[kd] || 0) + 1; });
    const top = Object.keys(kinds).sort((a, b) => kinds[b] - kinds[a])[0];
    const avgLen = names.reduce((a, n) => a + sig(n).length, 0) / names.length;
    const doubled = names.filter((n) => sig(n).doubled).length / names.length;
    const lastKind = kindOf(names[names.length - 1]);
    return {
      palette: PALETTES[names.reduce((a, n) => a + mainLetter(n).charCodeAt(0) - 96, 0) % PALETTES.length],
      tech: top && (kinds[top] >= 2 || names.length < 4) ? TECH_BY_KIND[top] : TECHS[all % TECHS.length],
      layout: avgLen < 8 ? "grid" : avgLen < 11 ? "meander" : avgLen < 14 ? "wave" : "spiral",
      wobble: 0.6 + Math.min(1.4, doubled * 2.8),
      font: FONTS[(last.charCodeAt(0) - 97 + FONTS.length * 4) % FONTS.length],
      border: BORDER_BY_KIND[lastKind] || BORDERS[(all >>> 8) % BORDERS.length],
    };
  }

  // Positions for n cells of size s inside the area, or null if they do not fit.
  function layoutCells(kind, n, s, A) {
    if (kind === "spiral") {
      const cx = A.x + A.w / 2, cy = A.y + A.h / 2, ax = Math.min(2.2, A.w / A.h), b = s / (2 * Math.PI) * 1.05;
      const out = [];
      let th = Math.PI * 1.2;
      for (let i = 0; i < n; i++) {
        const R = b * th, x = cx + Math.cos(th) * R * ax, y = cy + Math.sin(th) * R;
        if (Math.abs(y - cy) + s / 2 > A.h / 2 || Math.abs(x - cx) + s / 2 > A.w / 2) return null;
        out.push([x, y]);
        th += s / (R * Math.sqrt((1 + ax * ax) / 2));
      }
      return out;
    }
    let cols = Math.floor(A.w / s);
    if (cols < 1) return null;
    cols = Math.min(cols, n);
    const rows = Math.ceil(n / cols), extra = kind === "wave" ? s * 0.45 : 0;
    if (rows * s + extra > A.h) return null;
    const x0 = A.x + (A.w - cols * s) / 2, y0 = A.y + (A.h - rows * s - extra) / 2 + extra / 2;
    return Array.from({ length: n }, (_, i) => {
      const row = Math.floor(i / cols);
      let c = i % cols;
      if (kind === "meander" && row % 2) c = cols - 1 - c;
      const y = y0 + (row + 0.5) * s + (kind === "wave" ? Math.sin(c / Math.max(1, cols - 1) * Math.PI * 2 + row) * s * 0.22 : 0);
      return [x0 + (c + 0.5) * s, y];
    });
  }

  function border(kind, r) {
    if (kind === "stamp") return `<rect x="12" y="12" width="${W - 24}" height="${H - 24}" fill="none" stroke="${MUTED}" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="0.1 6"/>`;
    if (kind === "double") {
      const box = (m) => stroke(wobble(densify([[m, m], [W - m, m], [W - m, H - m], [m, H - m]], true, 4), r, 0.8, true), MUTED, 0.8);
      return box(10) + box(15);
    }
    if (kind === "corners") {
      let out = "";
      for (const [x, y, sx, sy] of [[14, 14, 1, 1], [W - 14, 14, -1, 1], [W - 14, H - 14, -1, -1], [14, H - 14, 1, -1]]) {
        out += handLine(x, y, x + 26 * sx, y, r, MUTED, 1) + handLine(x, y, x, y + 26 * sy, r, MUTED, 1);
      }
      return out;
    }
    return "";
  }

  // ---------- render ----------
  let counter = 0;
  function render(j, opts) {
    const poem = opts.poem;
    const vmix = Math.imul(opts.variation || 0, 0x9e3779b1);
    // The whole poem is the seed: another poem, another hand.
    // …mixed with the frequency of each line taken (trains per hour at boarding).
    const freq = j.legs.filter((l) => l.kind === "transit").map((l) => (l.perHour == null ? "?" : l.perHour)).join(",");
    const lines = poem ? linesOf(poem) : [];
    const tmix = fnv(lines.map((l) => l.text + l.marks).join("\n") + "#" + freq);
    // The look of the card comes from the stations.
    const stations = j.legs.flatMap((l) => l.kind === "transit" ? l.stops.map((x) => x.name) : []);
    const st = styleFor(stations.length ? stations : [j.from, j.to]);
    [PAPER, INK, MUTED] = st.palette;
    HAND = st.font;
    WOB = st.wobble;
    const run = ++counter;
    const uidFor = (side) => { let n = 0; return () => `pc${run}${side}${n++}`; };

    // Sequence of cells, in poem order. The chant goes along the bottom instead.
    const chant = lines.filter((l) => l.cls === "chant").map((l) => l.text).join(" · ");
    const cells = [];
    const groups = [...new Set(lines.map((l) => l.group))];
    lines.forEach((l) => {
      if (l.cls === "chant") return;
      const c = cellFor(l);
      if (!c) return;
      cells.push({ ...c, line: l, ride: groups.indexOf(l.group),
        colour: l.ink && /^[0-9a-f]{6}$/i.test(l.ink) ? "#" + l.ink : l.mode ? MODE[l.mode] || MODE.transit : MUTED });
    });
    // First and last drawn line of each stanza: flag and underline.
    cells.forEach((c, i) => {
      if (c.type !== "stop") return;
      const same = (d) => cells[i + d] && cells[i + d].type === "stop" && cells[i + d].line.group === c.line.group;
      c.first = !same(-1); c.last = !same(1) && !c.first;
    });

    // Fit the cells to a grid on the card, leaving the foot for the chant.
    const A = { x: 30, y: 78, w: 540, h: chant ? 262 : 286 };
    let s = 92, pos = null;
    for (; s >= 16 && !(pos = layoutCells(st.layout, cells.length, s, A)); s -= 2);
    if (!pos) for (s = 92; s >= 12 && !(pos = layoutCells("grid", cells.length, s, A)); s -= 2);
    pos = pos || [];
    const k = s / 62;
    const centre = (i) => pos[i] || [W / 2, H / 2];

    const uidF = uidFor("f");
    let front = text(30, 44, opts.title || "", 20, INK);
    front += text(W - 30, 44, `${numeric(j.dep)} → ${numeric(j.arr)}`, 12, MUTED, ` text-anchor="end"`);
    front += handLine(30, 56, W - 30, 56, rngFrom(fnv("rule") ^ vmix ^ tmix), MUTED, 0.6, 0.6);
    // Threads first, under the marks: one per stanza, through its lines.
    groups.forEach((g, gi) => {
      const idx = cells.map((c, i) => c.type === "stop" && c.ride === gi ? i : -1).filter((i) => i >= 0);
      if (idx.length < 2) return;
      const pts = densify(idx.map(centre), false, 5);
      front += stroke(wobble(pts, rngFrom(fnv("thread" + gi) ^ vmix ^ tmix), 1.2, false), cells[idx[0]].colour, 1.6 * k, ` opacity="0.55"`);
    });
    cells.forEach((c, i) => {
      const [cx, cy] = centre(i);
      if (c.type === "stop") {
        const t = c.text, ls = letters(t);
        const words = t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
        front += mark(cx, cy, k, {
          kind: KIND_BY_CLS[c.line.cls] || kindOf(t), R: (5 + Math.min(ls.length, 40) / 40 * 12) * k,
          syllables: words.length, doubled: /([a-z])\1/.test(ls),
          colour: c.colour, angle: ANGLES[c.ride % ANGLES.length], first: c.first, last: c.last, tech: st.tech,
          dots: Math.round(c.line.drift || 0), initial: ls[0], seed: fnv(t) ^ vmix ^ tmix,
        }, uidF);
        if (c.line.cls === "neo" && s >= 34) front += text(cx, cy + s * 0.47, t.split(/\s+/)[0], (7 * k + 2).toFixed(1), INK, ` text-anchor="middle"`);
      } else {
        front += between(c.type, c.n, cx, cy, s, k, rngFrom(fnv(c.type + i) ^ vmix ^ tmix));
      }
    });
    if (chant) {
      const size = Math.max(7, Math.min(13, 540 / (chant.length * 0.55)));
      front += text(W / 2, H - 22, chant, size.toFixed(1), MUTED, ` text-anchor="middle" letter-spacing="0.5"`);
    }

    front += border(st.border, rngFrom(fnv("border") ^ tmix));
    return frame(`pc${run}f`, front);
  }

  // ---------- a card designed by the model (server.py /api/card), drawn from the trip data ----------
  // The model picks the encoding (what shape, size and ticks mean), the paper, layout, technique, hand
  // and border, and writes the note. The marks themselves come from the real trip: one per stop,
  // footprints for walks, waves for changes, circles for waits, dotted tracks for long hops.
  // The back carries the legend, written from the encoding that was actually used, and the note.
  const PAPER_BY_NAME = { cream: 0, blue: 1, kraft: 2, mint: 3, pink: 4, grey: 5, yellow: 6, lilac: 7 };
  const RIDE_SHAPES = ["place", "gare", "mairie", "saint", "porte", "pont"];
  const POS_SHAPES = { first: "mairie", mid: "place", last: "gare" };
  const LEGEND = {
    en: {
      head: "how to read this card", to: "to:", ride: "ride", line: (c) => c ? "line " + c : "line",
      kind: { saint: "a saint's name", gare: "a station", mairie: "a town hall", porte: "a gate", pont: "a bridge", place: "a square", plain: "any other name" },
      pos: { first: "where i got on", mid: "a stop on the way", last: "where i got off" },
      size: { distance: "size: metres from the stop before", letters: "size: letters in the name", minutes: "size: minutes since the stop before" },
      ticks: { minutes: "strokes: one per minute since the stop before", words: "strokes: one per word of the name" },
      flag: "flag: on board · underline: off", doubled: "double outline: a doubled letter (ll, ss…)", initial: "small letter: the name's initial",
      walk: "footprints: one per minute on foot", change: "wave: a change, one curve per minute", wait: "circles: one per minute waiting", far: "dots: one per km of a long hop",
      colour: "colour: the line taken",
    },
    fr: {
      head: "comment lire cette carte", to: "à :", ride: "trajet", line: (c) => c ? "ligne " + c : "ligne",
      kind: { saint: "un nom de saint", gare: "une gare", mairie: "une mairie", porte: "une porte", pont: "un pont", place: "une place", plain: "un autre nom" },
      pos: { first: "là où je monte", mid: "un arrêt en route", last: "là où je descends" },
      size: { distance: "taille : mètres depuis l’arrêt d’avant", letters: "taille : lettres du nom", minutes: "taille : minutes depuis l’arrêt d’avant" },
      ticks: { minutes: "traits : un par minute depuis l’arrêt d’avant", words: "traits : un par mot du nom" },
      flag: "drapeau : je monte · souligné : je descends", doubled: "double contour : une lettre doublée (ll, ss…)", initial: "petite lettre : l’initiale du nom",
      walk: "pas : un par minute à pied", change: "vague : une correspondance, une ondulation par minute", wait: "cercles : un par minute d’attente", far: "points : un par km d’un long trajet",
      colour: "couleur : la ligne empruntée",
    },
  };

  function wrap(s, max) {
    const out = [];
    let cur = "";
    for (const w of s.split(/\s+/)) {
      if (cur && (cur + " " + w).length > max) { out.push(cur); cur = w; } else cur = cur ? cur + " " + w : w;
    }
    if (cur) out.push(cur);
    return out;
  }

  // The trip as cells, in order.
  function tripCells(j) {
    const cells = [];
    let ride = 0;
    j.legs.forEach((leg) => {
      if (leg.kind === "transit") {
        const stops = leg.stops && leg.stops.length >= 2 ? leg.stops
          : [{ name: leg.from, dep: leg.dep, dist: 0 }, { name: leg.to, arr: leg.arr, dist: leg.distance || 0 }];
        const colour = leg.line && /^[0-9a-f]{6}$/i.test(leg.line.color || "") ? "#" + leg.line.color : MODE[leg.modeKey] || MODE.transit;
        stops.forEach((s, k) => {
          if (k && s.dist > 1800) cells.push({ type: "far", n: Math.min(12, Math.round(s.dist / 1000)), ride });
          const mins = k ? (minutesOf(s.arr || s.dep) - minutesOf(stops[k - 1].dep || stops[k - 1].arr) + 1440) % 1440 : 0;
          cells.push({ type: "stop", name: s.name, dist: s.dist || 0, mins, ride, colour, code: leg.line && leg.line.code,
            pos: k === 0 ? "first" : k === stops.length - 1 ? "last" : "mid" });
        });
        ride++;
      } else if (leg.duration >= 60) {
        cells.push({ type: leg.kind === "transfer" ? "change" : leg.kind === "wait" ? "wait" : "walk", n: Math.round(leg.duration / 60) });
      }
    });
    return cells;
  }

  function stopParams(c, d, k, tech, seed) {
    const ls = letters(c.name);
    const words = plain(c.name).split(/[^a-z]+/).filter(Boolean).length;
    const sz = d.size === "distance" ? Math.min(c.dist, 2000) / 2000 : d.size === "letters" ? Math.min(ls.length, 25) / 25 : Math.min(c.mins, 6) / 6;
    return {
      kind: d.shape === "ride" ? RIDE_SHAPES[c.ride % RIDE_SHAPES.length] : d.shape === "position" ? POS_SHAPES[c.pos] : kindOf(c.name),
      R: (6 + sz * 16) * k, syllables: d.ticks === "minutes" ? c.mins : d.ticks === "words" ? words : 0,
      doubled: /([a-z])\1/.test(ls), colour: c.colour, angle: ANGLES[c.ride % ANGLES.length],
      first: c.pos === "first", last: c.pos === "last", tech, dots: 0, initial: ls[0], seed,
    };
  }

  function renderDesigned(j, d, opts) {
    const L = LEGEND[opts.lang] || LEGEND.en;
    const vmix = Math.imul(opts.variation || 0, 0x9e3779b1);
    const stations = j.legs.flatMap((l) => l.kind === "transit" ? l.stops.map((x) => x.name) : []);
    const st = styleFor(stations.length ? stations : [j.from, j.to]);
    [PAPER, INK, MUTED] = PALETTES[PAPER_BY_NAME[d.paper] || 0];
    HAND = st.font;
    WOB = d.hand === "shaky" ? 1.8 : 0.6;
    const run = ++counter;
    const uidFor = (side) => { let n = 0; return () => `pc${run}${side}${n++}`; };
    const seedOf = (s) => fnv(s) ^ vmix;
    const cells = tripCells(j);

    // ----- front -----
    const A = { x: 30, y: 78, w: 540, h: 286 };
    let s = 92, pos = null;
    for (; s >= 16 && !(pos = layoutCells(d.layout, cells.length, s, A)); s -= 2);
    if (!pos) for (s = 92; s >= 12 && !(pos = layoutCells("grid", cells.length, s, A)); s -= 2);
    pos = pos || [];
    const k = s / 62;
    const centre = (i) => pos[i] || [W / 2, H / 2];
    const uidF = uidFor("f");
    let front = text(30, 44, d.title || opts.title || "", 20, INK);
    front += text(W - 30, 44, `${numeric(j.dep)} → ${numeric(j.arr)}`, 12, MUTED, ` text-anchor="end"`);
    front += handLine(30, 56, W - 30, 56, rngFrom(seedOf("rule")), MUTED, 0.6, 0.6);
    const rides = [...new Set(cells.filter((c) => c.type === "stop").map((c) => c.ride))];
    rides.forEach((ri) => {
      const idx = cells.map((c, i) => c.type === "stop" && c.ride === ri ? i : -1).filter((i) => i >= 0);
      if (idx.length < 2) return;
      front += stroke(wobble(densify(idx.map(centre), false, 5), rngFrom(seedOf("thread" + ri)), 1.2, false), cells[idx[0]].colour, 1.6 * k, ` opacity="0.55"`);
    });
    cells.forEach((c, i) => {
      const [cx, cy] = centre(i);
      if (c.type === "stop") front += mark(cx, cy, k, stopParams(c, d, k, d.fill, seedOf(c.name + i)), uidF);
      else front += between(c.type, c.n, cx, cy, s, k, rngFrom(seedOf(c.type + i)));
    });
    front += border(d.border, rngFrom(seedOf("border")));

    // ----- back: legend on the left, note, stamp and address on the right -----
    const uidB = uidFor("b");
    const gk = 0.5, lx = 34, tx = 72;
    const rows = [];
    const sample = (p) => (cx, cy) => mark(cx, cy, gk, { R: 10 * gk, syllables: 0, doubled: false, colour: MUTED, angle: 45, tech: d.fill, dots: 0, seed: seedOf("legend" + rows.length), kind: "plain", ...p }, uidB);
    const stopCells = cells.filter((c) => c.type === "stop");
    const has = (t) => cells.some((c) => c.type === t);
    // Shapes (and, when shapes follow the ride, colours too).
    if (d.shape === "ride") {
      rides.forEach((ri) => { const c = stopCells.find((x) => x.ride === ri); rows.push([sample({ kind: RIDE_SHAPES[ri % RIDE_SHAPES.length], colour: c.colour, angle: ANGLES[ri % ANGLES.length] }), `${L.ride} ${ri + 1}: ${L.line(c.code)}`]); });
    } else {
      const kinds = d.shape === "position" ? ["first", "mid", "last"] : [...new Set(stopCells.map((c) => kindOf(c.name)))];
      kinds.forEach((kd) => rows.push([sample({ kind: d.shape === "position" ? POS_SHAPES[kd] : kd }), d.shape === "position" ? L.pos[kd] : L.kind[kd]]));
      rides.forEach((ri) => { const c = stopCells.find((x) => x.ride === ri); rows.push([sample({ colour: c.colour, angle: ANGLES[ri % ANGLES.length] }), `${L.colour.split(":")[0]}: ${L.line(c.code)}`]); });
    }
    rows.push([(cx, cy) => sample({ R: 5 * gk })(cx - 7, cy) + sample({ R: 15 * gk })(cx + 6, cy), L.size[d.size]]);
    if (d.ticks !== "none") rows.push([sample({ syllables: 5 }), L.ticks[d.ticks]]);
    rows.push([sample({ first: true, last: true }), L.flag]);
    if (stopCells.some((c) => /([a-z])\1/.test(letters(c.name)))) rows.push([sample({ doubled: true }), L.doubled]);
    rows.push([sample({ initial: "a" }), L.initial]);
    ["walk", "change", "wait", "far"].forEach((t) => { if (has(t)) rows.push([(cx, cy) => between(t, 4, cx, cy, 44, 0.55, rngFrom(seedOf("lg" + t))), L[t]]); });

    let back = text(lx, 44, L.head, 15, INK);
    back += handLine(lx, 54, 300, 54, rngFrom(seedOf("bl")), MUTED, 0.6, 0.6);
    // Each row as tall as its label; rows that no longer fit are left out.
    let y = 78;
    for (const [draw, label] of rows) {
      const lines = wrap(label, 44).slice(0, 2);
      const h = 13 + lines.length * 12;
      if (y + h > H - 26) break;
      back += draw(lx + 12, y + (lines.length - 1) * 5.5);
      lines.forEach((ln, li) => { back += text(tx, y + 4 + li * 12, ln, 10.5, INK); });
      y += h;
    }
    // Divider, stamp, note, address.
    const dx = 330;
    back += handLine(dx, 30, dx, H - 30, rngFrom(seedOf("div")), MUTED, 0.8, 0.8);
    const sx = W - 96, sy = 28;
    back += `<rect x="${sx}" y="${sy}" width="66" height="78" fill="none" stroke="${MUTED}" stroke-width="2" stroke-dasharray="0.1 5" stroke-linecap="round"/>`;
    back += sample({ R: 18 * gk * 1.4, colour: stopCells.length ? stopCells[0].colour : MUTED, kind: d.shape === "ride" ? RIDE_SHAPES[0] : "place", tech: d.fill })(sx + 33, sy + 34);
    back += text(sx + 33, sy + 68, `${j.dep.slice(6, 8)}.${j.dep.slice(4, 6)}`, 10, MUTED, ` text-anchor="middle"`);
    wrap(d.note || "", 30).slice(0, 9).forEach((ln, i) => { back += text(dx + 20, 140 + i * 17, ln, 12, INK); });
    const lastStop = stopCells.length ? stopCells[stopCells.length - 1].name : j.to;
    const ad = H - 70;
    back += text(dx + 20, ad, `${L.to} ${letters(lastStop)[0]}— · ${letters(lastStop).length} ${opts.lang === "fr" ? "lettres" : "letters"}`, 12, INK);
    [ad + 14, ad + 34].forEach((y) => { back += handLine(dx + 20, y, W - 34, y, rngFrom(seedOf("ad" + y)), MUTED, 0.6, 0.6); });
    back += border(d.border, rngFrom(seedOf("border")));

    return { front: frame(`pc${run}f`, front), back: frame(`pc${run}b`, back) };
  }

  window.TripPostcard = { render, renderDesigned };
})();
