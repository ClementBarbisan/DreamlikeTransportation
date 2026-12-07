/* Trip Poem — abstract style.
 * No station name ever appears. The trip is only raw material:
 *  - all names + times hash into one seed (same trip → same poem, shown as a hex seed);
 *  - each station's letters choose the words of its line (words begin with letters of the name);
 *  - names are cut into syllables and fused with the next station's into invented words (cut-up);
 *  - the minute of each stop (0–59) places its line across the page; minutes elapsed become vertical space;
 *  - one permutation block per ride (three words rotating, after Brion Gysin);
 *  - some lines are partly erased; walks, changes and waits are rows of marks, one per minute;
 *  - the straight-line distance from the previous stop: far hops get more words, more blank space before
 *    them and fade (more letters erased); near hops shrink to one or two words;
 *  - the arrival hour gives the last word, the total duration a lone numeral, the total distance another.
 * Exposes window.TripAbstract = { compose } → { title, subtitle, layout: "field", items }. */
(function () {
  "use strict";

  // ---------- seeds ----------
  function fnv(str) { // FNV-1a, 32 bit
    let h = 0x811c9dc5;
    for (const ch of str) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }
  function rngFrom(seed) { // mulberry32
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
  const hm = (dt) => dt ? [+dt.slice(9, 11), +dt.slice(11, 13)] : [0, 0];
  const minutesOf = (dt) => { const [h, m] = hm(dt); return h * 60 + m; };
  const numeric = (dt) => dt ? dt.slice(9, 11) + ":" + dt.slice(11, 13) : "";
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // ---------- lexicons, indexed by first letter ----------
  const byLetter = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.split(" ")]));
  const LEX = {
    en: {
      nouns: byLetter({
        a: "ash amber anchor arch atlas", b: "bell bone branch breath brick", c: "chalk cinder coin current cloud",
        d: "dust dial door dune drift", e: "echo ember edge eave elm", f: "fern frost flint feather field",
        g: "glass grain gravel gull gate", h: "hinge hush harbour hive halo", i: "iron ink isle ivy ice",
        j: "jade jar jetty", k: "key kite kiln knot", l: "lantern lime loom lung ledge",
        m: "moth marrow mist mirror moss", n: "needle nest night nail", o: "orbit oar orchard ore",
        p: "pulse pollen pane pebble pier", q: "quartz quill quarry", r: "rust rain reed ribbon rail",
        s: "salt silt seam smoke spire", t: "thread tide tin thorn tunnel", u: "umber undertow urn",
        v: "vein vapour vault vine", w: "wire wick wave wool window", y: "yarrow yard yolk", z: "zinc zero zephyr",
      }),
      adjs: byLetter({
        a: "amber absent ancient", b: "blue blind brittle bright", c: "cold clear calm", d: "dim deep dry distant",
        e: "empty early even", f: "faint folded first", g: "grey gilded gentle", h: "hollow hushed heavy",
        i: "idle inward", j: "jagged", k: "kindled", l: "low late loose lit", m: "muted mild molten",
        n: "narrow near numb", o: "open other old", p: "pale porous patient", q: "quiet quick",
        r: "raw restless rusted", s: "slow soft silver", t: "thin tender tidal", u: "unlit upper",
        v: "violet vast", w: "white warm wet", y: "yellow young",
      }),
      verbs: "folds hums leans drifts burns waits turns breathes hollows sleeps gathers unspools glows settles".split(" "),
      preps: ["under", "against", "into", "beside", "without"],
      hues: ["scarlet", "amber", "saffron", "moss", "teal", "cobalt", "violet", "plum", "slate"],
      hours: [[5, "dawn"], [8, "morning"], [11, "noon"], [14, "afternoon"], [17, "dusk"], [20, "evening"], [23, "night"]],
      phrase(w, n, r) {
        if (n === 1) return w.n();
        if (n === 2) return w.a() + " " + w.n();
        if (n === 3) return r() < 0.5 ? `${w.a()} ${w.n()}, ${w.n()}` : `${w.n()} ${w.v()} ${w.n()}`;
        return `${w.a()} ${w.n()} ${w.v()} ${w.prep()} ${w.n()}`;
      },
    },
    fr: {
      nouns: byLetter({
        a: "ardoise ambre ancre arche aube", b: "braise brume buée branche bruit", c: "craie cendre courant ciel cuivre",
        d: "dune durée doigt drap", e: "écho écume épine étoile", f: "fer fumée fougère flamme fil",
        g: "givre grain gravier grille", h: "houle heure halo hêtre", i: "île iris ivoire", j: "jade jonc jour",
        k: "kiosque", l: "lampe lin lierre lueur", m: "mousse miroir marée métal", n: "neige nuit nacre nœud",
        o: "ombre or orage os", p: "pluie poussière plume pierre pas", q: "quartz", r: "rouille rosée roseau",
        s: "sel sable soie souffle seuil", t: "tuile toile tige", u: "usure", v: "verre vent veine vapeur",
        y: "yeuse", z: "zinc zéro",
      }),
      adjs: null, // French nouns are juxtaposed instead, so no gender agreement is needed
      verbs: "plie bourdonne penche dérive brûle attend tourne respire dort luit glisse s’efface se pose".split(" "),
      preps: ["sous", "contre", "dans", "vers", "sans"],
      hues: ["écarlate", "ambre", "safran", "mousse", "sarcelle", "cobalt", "violette", "prune", "ardoise"],
      hours: [[5, "aube"], [8, "matin"], [11, "midi"], [14, "après-midi"], [17, "crépuscule"], [20, "soir"], [23, "nuit"]],
      phrase(w, n, r) {
        if (n === 1) return w.n();
        if (n === 2) return w.n() + ", " + w.n();
        if (n === 3) return r() < 0.5 ? de(w.n(), w.n()) : `${w.n()} et ${w.n()}`;
        return `${w.n()} ${w.v()} ${w.prep()} ${w.n()}`;
      },
    },
  };
  const de = (a, b) => /^[aeiouyhéèêâîôœ]/i.test(b) ? `${a} d’${b}` : `${a} de ${b}`;

  // Word source for one name: walks through its letters, picking words that start with them.
  // Starts on the name's initial: the line alliterates with its station.
  function wordsFrom(L, name, r, start) {
    const ls = letters(name);
    let i = start == null ? Math.floor(r() * ls.length) : start % ls.length;
    const pickFrom = (dict) => {
      for (let k = 0; k < ls.length; k++) {
        const list = dict[ls[(i++) % ls.length]];
        if (list) return list[Math.floor(r() * list.length)];
      }
      const keys = Object.keys(dict), list = dict[keys[Math.floor(r() * keys.length)]];
      return list[Math.floor(r() * list.length)];
    };
    const any = (arr) => arr[Math.floor(r() * arr.length)];
    return { n: () => pickFrom(L.nouns), a: () => pickFrom(L.adjs || L.nouns), v: () => any(L.verbs), prep: () => any(L.preps) };
  }

  // ---------- cut-up material ----------
  const SMALL = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "et", "sur", "en", "saint", "sainte", "st", "gare", "station", "place", "rue", "porte", "pont", "the", "of", "and"]);
  // Rough syllables: consonants + vowel group (+ one consonant when two follow).
  function syllables(name) {
    const out = [];
    for (const word of plain(name).split(/[^a-z]+/)) {
      if (word.length < 3 || SMALL.has(word)) continue;
      const parts = word.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy](?=[^aeiouy]))?/g) || [word];
      const used = parts.join("").length;
      if (used < word.length) parts[parts.length - 1] += word.slice(used);
      out.push(...parts);
    }
    return out.length ? out : [letters(name).slice(0, 3)];
  }
  // An invented word: a syllable of one station fused with a syllable of another.
  // Syllables are cut to at most three letters, and the result may not contain any name word.
  function fuse(a, b, r, forbidden) {
    const shard = (s) => s.length <= 3 ? s : (r() < 0.5 ? s.slice(0, 3) : s.slice(-3));
    const sa = syllables(a).map(shard), sb = syllables(b).map(shard);
    const any = (arr) => arr[Math.floor(r() * arr.length)];
    const clean = (w) => ![...forbidden].some((f) => f.length >= 4 && w.includes(f));
    for (let k = 0; k < 12; k++) {
      const x = any(sa), y = any(sb), z = r() < 0.35 ? any(sa.concat(sb)) : "";
      if (x === y || y === z) continue;
      const w = x + y + z;
      if (w.length >= 4 && w.length <= 9 && clean(w)) return w;
    }
    const w = (sa[0] + sb[sb.length - 1]).split("").reverse().join("");
    return clean(w) ? w : w.slice(0, 3) + "·" + w.slice(3);
  }
  // Partial erasure: some letters kept, the rest left as gaps.
  function erase(text, r, keep) {
    let out = "";
    for (const ch of text) out += ch === " " || r() < keep ? ch : " ";
    return out.replace(/\s+$/, "") || text;
  }

  function hueWord(L, hex) {
    if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return null;
    const [r, g, b] = [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d < 0.12) return L.hues[8];
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    const edges = [15, 40, 70, 160, 200, 255, 290, 335]; // red … magenta
    const idx = edges.findIndex((e) => h < e);
    return L.hues[idx === -1 ? 0 : idx];
  }
  function hourWord(L, dt) {
    const h = hm(dt)[0];
    let word = L.hours[L.hours.length - 1][1];
    for (const [from, w] of L.hours) if (h >= from) word = w;
    return word;
  }
  const marks = (sec, mark) => Array(Math.max(1, Math.min(9, Math.round(sec / 60)))).fill(mark).join(" ");

  // ---------- composition ----------
  function compose(j, opts) {
    const L = LEX[opts.lang] || LEX.en;
    // The seed is the station names, the moment of departure (HH:MM) and the trip's distance
    // (to the nearest 100 m): the same route leaving at another minute, or a route that winds
    // further, gives another poem, while each station keeps its own identity.
    const departure = numeric(j.dep);
    const key = (j.legs.flatMap((l) => l.kind === "transit" ? l.stops.map((s) => s.name) : []).join("|") || j.from + "|" + j.to) + "@" + departure + "~" + Math.round((j.distance || 0) / 100);
    const variation = opts.variation || 0;
    const vmix = Math.imul(variation, 0x9e3779b1);
    const seed = (fnv(key) ^ vmix) >>> 0;
    const r = rngFrom(seed);
    // Each station is its own seed: the same name gives the same line on any trip.
    const localRng = (name) => rngFrom(fnv(name) ^ vmix);
    const sig = (name) => TripNames.signature(name);

    // Words that must never appear: every word of every place name.
    const forbidden = new Set();
    const addNames = (n) => plain(n).split(/[^a-z]+/).forEach((w) => w && forbidden.add(w));
    [j.from, j.to].forEach(addNames);
    j.legs.forEach((l) => { addNames(l.from); addNames(l.to); (l.stops || []).forEach((s) => addNames(s.name)); });

    const items = [];
    let lastMin = minutesOf(j.dep);
    // x: where on the line (0–1), from the minute of the hour; gap: blank space from minutes elapsed.
    // Across the page: mostly where the name's initial sits in the alphabet, nudged by the minute.
    // Distance band from the previous stop: 0 under 500 m, 1 under 1.5 km, 2 under 4 km, 3 beyond.
    const band = (m) => !m ? 1 : m < 500 ? 0 : m < 1500 ? 1 : m < 4000 ? 2 : 3;
    let group = -1, ink = null, mode = null;
    const place = (at, name, dist) => {
      const m = minutesOf(at);
      const gap = Math.max(0, Math.min(10, m - lastMin)) + (dist ? band(dist) * 0.8 : 0);
      lastMin = Math.max(lastMin, m);
      const minute = hm(at)[1] / 59;
      return { x: name ? 0.75 * sig(name).position + 0.25 * minute : minute, gap };
    };
    const push = (text, at, extra) => items.push({ text, ...place(at, extra && extra.nm, extra && extra.dist), group, ink, mode, ...extra });

    for (const leg of j.legs) {
      group++;
      ink = leg.kind === "transit" ? (leg.line && leg.line.color) || null : null;
      mode = leg.kind === "transit" ? leg.modeKey : null;
      if (leg.kind === "transit") {
        const stops = leg.stops;
        const hue = hueWord(L, leg.line && leg.line.color);
        if (hue) push(hue, stops[0].dep || stops[0].arr, { color: leg.line.color, cls: "hue" }, (leg.line.code ? "line " + leg.line.code : "line") + " · colour");
        let permDone = false;
        stops.forEach((s, k) => {
          const at = s.dep || s.arr;
          const sr = localRng(s.name);
          const w = wordsFrom(L, s.name, sr, variation);
          const nm = s.name, dist = s.dist, b = band(dist);
          const next = stops[k + 1] || stops[k - 1] || s;
          const roll = sr();
          if (!permDone && stops.length > 2 && k > 0 && roll < 0.3) {
            // Permutation block: three words from this name, rotating.
            permDone = true;
            const t = [w.n(), w.n(), w.n()];
            push(t.join(" "), at, { cls: "perm", nm, dist }, s.name);
            items.push({ text: [t[1], t[2], t[0]].join(" "), x: items[items.length - 1].x + 0.05, gap: 0, cls: "perm", group, ink, mode });
            items.push({ text: [t[2], t[0], t[1]].join(" "), x: items[items.length - 1].x + 0.05, gap: 0, cls: "perm", group, ink, mode });
          } else if (roll < 0.55) {
            // Words from the name's syllables, stretched or shrunk by the distance travelled to get here;
            // a doubled letter repeats the last one.
            let ph = L.phrase(w, Math.max(1, Math.min(4, Math.ceil(sig(nm).syllables / 2) + b - 1)), sr);
            if (sig(nm).doubled) ph += " " + ph.split(" ").pop();
            push(ph, at, { nm, dist }, s.name);
          } else if (roll < 0.8) {
            const neo = fuse(s.name, next.name, sr, forbidden);
            push(sr() < 0.5 && b < 2 ? neo : neo + "  " + w.n(), at, { cls: "neo", nm, dist }, s.name + " + " + next.name);
          } else {
            // The further the hop, the more the line fades.
            push(erase(L.phrase(w, 3, sr), sr, 0.78 - 0.12 * b), at, { cls: "erased", nm, dist }, s.name);
          }
        });
      } else if (leg.duration >= 60) {
        const sr = localRng(leg.to + leg.kind);
        const text = leg.kind === "street" ? marks(leg.duration, "—")
          : leg.kind === "transfer" ? wordsFrom(L, leg.to, sr).v() + "  " + marks(leg.duration, "·")
          : marks(leg.duration, "○");
        push(text, leg.dep, { cls: "marks" }, `${leg.kind === "street" ? "walk" : leg.kind}, ${Math.round(leg.duration / 60)} min`);
      }
    }

    // Every station reduced to its strongest syllable, in order: the names heard, not said.
    const allStops = [];
    j.legs.forEach((l) => (l.stops || []).forEach((s) => { if (allStops[allStops.length - 1] !== s.name) allStops.push(s.name); }));
    if (allStops.length) {
      items.push({ text: allStops.map((n) => sig(n).shard).join(" · "), x: 0, gap: 3, cls: "chant" });
    }

    // Close: an invented word from both ends, the hour, the duration as a lone numeral.
    const dr = localRng(j.to + "#end");
    push(fuse(j.to, j.from, dr, forbidden), j.arr, { cls: "neo" }, j.to + " + " + j.from);
    items.push({ text: hourWord(L, j.arr) + ".", x: Math.min(0.92, items[items.length - 1].x + 0.12), gap: 1.5 });
    items.push({ text: String(Math.round(j.duration / 60)), x: 0.92, gap: 1, cls: "num" });
    if (j.distance) {
      const km = (j.distance / 1000).toLocaleString(opts.lang === "fr" ? "fr-FR" : "en-GB", { maximumFractionDigits: 1 });
      items.push({ text: km + " km", x: 0.86, gap: 0.5, cls: "num" });
    }

    // The title depends only on the departure and arrival names: same two ends, same title.
    const from = (j.ends && j.ends.from) || j.from, to = (j.ends && j.ends.to) || j.to;
    const ends = new Set();
    [from, to].forEach((n) => plain(n).split(/[^a-z]+/).forEach((w) => w && ends.add(w)));
    const title = cap(fuse(from, to, rngFrom(fnv(plain(from) + "→" + plain(to))), ends));

    const [y, mo, d] = [j.dep.slice(0, 4), j.dep.slice(4, 6), j.dep.slice(6, 8)];
    return { title, subtitle: `${d}.${mo}.${y}`, layout: "field", items };
  }

  window.TripAbstract = { compose };
})();
