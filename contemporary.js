/* Trip Poem — contemporary style, leaning abstract.
 * Lowercase, present tense, timestamps, everyday things, but fragmentary: short clauses,
 * white space, lines that drift right, sentences that cascade down the page.
 * Station names never appear: they are hinted at ("saint something", "corridors", "c—", "11 letters"),
 * their letters choose the everyday things, and one invented word is fused from syllables of the
 * first and last stops. Times stay as timestamps; the phone battery drains with the minutes.
 * Distance between stops (straight line) shapes the lines: near hops are terse and hug the margin,
 * far hops drift right, open a row of dots and speak the distance; the close says how far it all went.
 * Same trip, same departure → same poem.
 * Exposes window.TripContemporary = { compose } → { title, subtitle, stanzas: [{ kind, lines: [{ parts, stamp, cls, indent }] }] }. */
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
  const hour = (dt) => dt ? +dt.slice(9, 11) : 0;
  const mins = (sec) => Math.max(1, Math.round(sec / 60));
  const by = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.split(" | ")]));

  const LANG = {
    en: {
      things: by({
        a: "one earbud, the other one lost | an alarm nobody turns off", b: "a banana going brown | a bike folded like an apology",
        c: "a cardboard coffee cup | a charging cable that doesn't fit", d: "a dog in a tote bag | a delivery rider's cube backpack",
        e: "an email marked urgent | an escalator that has stopped", f: "a fern in a plastic pot | a flyer for a lost cat",
        g: "a guy doing his eyebrows | a gym bag that smells like effort", h: "headphones bigger than the head | a hoodie that says nothing",
        i: "an iced latte in december | an inbox at 2,481", j: "a jacket with the tag still on | a kid's game, sound off",
        k: "a kid explaining dinosaurs | keys on a lanyard", l: "a laptop open on a spreadsheet | a lanyard from a conference",
        m: "a mask under a chin | a map someone drew a heart on", n: "a notification swiped away | a newspaper nobody reads",
        o: "an orange peeled in one piece | an out-of-office reply", p: "a plant someone is taking home | a pram with nobody in it",
        q: "a quiet couple | a queue for nothing", r: "a ring light in a suitcase | a receipt longer than the trip",
        s: "a scooter folded like a heron | a screen showing a video of the sea", t: "a tote bag with a slogan | a student highlighting everything",
        u: "an umbrella still wet from yesterday | an unread message", v: "a voice note played out loud | a vape cloud that tastes of mango",
        w: "a woman learning spanish on her phone | wired headphones, like a statement", y: "a yawn travelling down the carriage | a yoga mat",
        z: "a zip that won't close | a video call on mute",
      }),
      article: /^(a|an|the|one) /,
      colours: ["red", "orange", "yellow", "green", "turquoise", "blue", "purple", "pink", "grey"],
      line: (code, colour) => "the " + [colour, code].filter(Boolean).join(" ") + (code ? "" : " line"),
      ref: {
        saint: "saint something", gare: "corridors", porte: "a door that isn't", pont: "a bridge, allegedly",
        mairie: "town hall", place: "a square", letter: (l) => `${l}—`, count: (n) => `${n} letters`, long: "unpronounceable",
      },
      leave: ["out.", "door. keys. phone.", "i leave like it's a decision.", "cold on the step. my breath goes first.", "out. the air decides what to wear.", "hands in pockets. keys, phone, keys.", "keys. phone. ticket? ticket."],
      walk: ["{n} minutes on foot.", "{n} minutes of pavement.", "walking, {n} minutes, nothing in my head.", "{n} minutes. my feet know the way better than me.", "{n} minutes on foot, breath in little clouds.", "{n} minutes. one sock slowly losing the argument.", "{n} minutes, hands deep in my sleeves."],
      oneMinute: { walk: "one minute on foot.", wait: "one minute. enough to feel it.", change: "change. one minute of corridor." },
      battery: "battery {b}%",
      board: ["{line}. {thing}.", "{line}, doors open like a question.", "{line}. a wall of warm air.", "{line}. the heating set to august.", "{line}. i hold the pole where everyone holds it.", "{line}. i tap in. the gate thinks about it. green.", "{line}. someone slips through the gate behind me, close as a shadow.", "{line}."],
      event: ["{ref}. nobody.", "{ref}. {thing}.", "{ref}. the doors sigh.", "{ref}. i look up. i look down.",
        "{ref}. someone leaves with {thing}.", "{ref}. a gust of cold walks in.", "{ref}. someone's feet on the seat.", "{ref}. the window fogs, clears, fogs.", "{ref}. a hand on the door, just in case.", "{ref}. someone writes a name in the fog with one finger.", "{ref}. inspectors in blue get on. everyone finds their ticket very interesting.", "{ref}. a man gets off quickly when the inspectors get on.", "{ref}."],
      alight: ["{ref}. off.", "{ref}. mine.", "{ref}. i step out before it stops.", "{ref}. outside, the weather has changed its mind."],
      // The hop from the previous stop decides the wording: a breath, or a long stretch of window.
      near: ["{ref}. already.", "{ref}, a breath after the last.", "{ref}. close enough to touch.", "{ref}. we barely moved.", "{ref}. one breath in, one breath out."],
      far: ["{ref}. {dist} of window.", "{ref}, {dist} later.", "{ref}. the city stretches, {dist}.", "{dist} of nothing, then {ref}.", "{ref}. {dist}, and the air got colder."],
      listHead: ["{line}:", "inventory, {line}"],
      listLast: "me, {ref}",
      cascade: ["{line}.", "{count} stops, {dist}.", "{thing} at {ref}.", "{thought}.", "gone by {ref2}."],
      thought: ["thinking of texting you. not texting you", "same sentence, four times", "someone's music, leaking, good",
        "my reflection looks away first", "the group chat, muted, alive", "how many of these this year",
        "breathing in someone else's perfume", "my feet are cold, my face is hot", "the weather app says feels like 2",
        "the summers are longer every year, someone says", "a breath held through a tunnel, for luck",
        "my thumb scrolling on its own", "a stranger's hand, almost on mine, on the rail", "cold fingers, warm phone",
        "the ticket in my pocket, folded into a tiny accordion", "did i validate? i validated. did i?", "a fine for €50, read out loud, quietly", "a ticket on the floor, already stamped, already nobody's"],
      change: ["change. {n} minutes of arrows.", "stairs, {n} minutes. legs with opinions.", "change. {n} minutes. the gate says no. the second gate says yes.", "change. {n} minutes. out of breath, for no one."],
      wait: ["{n} minutes. the screen says 2 min. it lies.", "waiting, {n}. checking the time, {n}.", "{n} minutes on the platform. shifting from foot to foot.", "{n} minutes. the cold climbs up through the soles.", "{n} minutes. blowing into my hands.", "{n} minutes. the ticket machine only takes coins i don't have."],
      arrive: ["here.", "'here', i text.", "arrived. that's the plot.", "here. i take off a layer.", "here. i breathe like i mean it.", "here. i wash the city off my hands.", "here. the ticket stays in my pocket for three weeks."],
      total: ["{total} minutes. ~{songs} songs.", "{total} minutes, {changes}.", "{total} minutes i don't want back.", "{total} minutes. ~{steps} steps."],
      distance: ["{dist} from where i started.", "{dist}, and i didn't move a muscle.", "{dist} carried like a parcel.", "{dist}, the climate barely changed."],
      changes: (n) => n === 0 ? "no change" : n === 1 ? "one change" : n + " changes",
      tod: { morning: "already somewhere.", day: "the afternoon, an open tab.", evening: "the evening, an unopened tab.", night: "everyone asleep but the way back." },
      locale: "en-GB",
    },
    fr: {
      things: by({
        a: "un seul écouteur, l’autre perdu | une alarme que personne n’arrête", b: "une banane qui noircit | un vélo plié comme une excuse",
        c: "un gobelet de café en carton | un câble qui ne rentre pas", d: "un chien dans un tote bag | un sac cubique de livreur",
        e: "un mail marqué urgent | un escalator à l’arrêt", f: "une fougère dans un pot en plastique | un flyer pour un chat perdu",
        g: "un mec qui se fait les sourcils | un sac de sport qui sent l’effort", h: "un casque plus grand que la tête | un hoodie qui ne dit rien",
        i: "un latte glacé en décembre | une boîte mail à 2 481", j: "une veste avec l’étiquette encore | un jeu de gamin, son coupé",
        k: "un enfant qui explique les dinosaures | des clés sur un lanyard", l: "un laptop ouvert sur un tableur | un badge de conférence",
        m: "un masque sous le menton | un plan avec un cœur dessiné dessus", n: "une notification balayée | un journal que personne ne lit",
        o: "une orange épluchée d’un seul tenant | une réponse d’absence automatique", p: "une plante qu’on ramène chez soi | une poussette vide",
        q: "un couple silencieux | une file d’attente pour rien", r: "un ring light dans une valise | un ticket de caisse plus long que le trajet",
        s: "une trottinette pliée comme un héron | un écran qui montre une vidéo de la mer", t: "un tote bag à slogan | une étudiante qui surligne tout",
        u: "un parapluie encore mouillé d’hier | un message non lu", v: "un vocal écouté sans écouteurs | un nuage de vapoteuse goût mangue",
        w: "une odeur de croissant | des écouteurs filaires, comme une prise de position", y: "un bâillement qui descend la rame | un tapis de yoga",
        z: "une fermeture éclair qui ne ferme pas | une visio en sourdine",
      }),
      article: /^(un|une|des) /,
      colours: ["rouge", "orange", "jaune", "verte", "turquoise", "bleue", "violette", "rose", "grise"],
      line: (code, colour) => "la " + (code ? "ligne " + code : "ligne") + (colour ? " " + colour : ""),
      ref: {
        saint: "saint quelque chose", gare: "couloirs", porte: "une porte qui n’est plus", pont: "un pont, paraît-il",
        mairie: "mairie", place: "une place", letter: (l) => `${l}—`, count: (n) => `${n} lettres`, long: "imprononçable",
      },
      leave: ["dehors.", "porte. clés. téléphone.", "je pars comme si c’était une décision.", "froid sur le palier. mon souffle sort le premier.", "dehors. l’air décide de la tenue.", "mains dans les poches. clés, téléphone, clés.", "clés. téléphone. ticket ? ticket."],
      walk: ["{n} minutes à pied.", "{n} minutes de trottoir.", "marcher, {n} minutes, rien dans la tête.", "{n} minutes. mes pieds connaissent le chemin mieux que moi.", "{n} minutes à pied, le souffle en petits nuages.", "{n} minutes. une chaussette qui perd lentement la bataille.", "{n} minutes, les mains au fond des manches."],
      oneMinute: { walk: "une minute à pied.", wait: "une minute. assez pour la sentir.", change: "correspondance. une minute de couloir." },
      battery: "batterie {b} %",
      board: ["{line}. {thing}.", "{line}, portes ouvertes comme une question.", "{line}. un mur d’air chaud.", "{line}. le chauffage réglé sur août.", "{line}. je tiens la barre là où tout le monde la tient.", "{line}. je valide. le portique réfléchit. vert.", "{line}. quelqu’un passe le portique derrière moi, collé comme une ombre.", "{line}."],
      event: ["{ref}. personne.", "{ref}. {thing}.", "{ref}. les portes soupirent.", "{ref}. je lève les yeux. je les baisse.",
        "{ref}. quelqu’un part avec {thing}.", "{ref}. une bouffée de froid monte à bord.", "{ref}. des pieds sur le siège d’en face.", "{ref}. la vitre s’embue, s’éclaircit, s’embue.", "{ref}. une main sur la porte, au cas où.", "{ref}. quelqu’un écrit un prénom dans la buée, d’un doigt.", "{ref}. contrôle. tout le monde trouve son ticket passionnant.", "{ref}. un homme descend vite quand les contrôleurs montent.", "{ref}."],
      alight: ["{ref}. descendre.", "{ref}. le mien.", "{ref}. je sors avant l’arrêt.", "{ref}. dehors, le temps a changé d’avis."],
      near: ["{ref}. déjà.", "{ref}, un souffle après l’autre.", "{ref}. si près qu’on pourrait toucher.", "{ref}. on a à peine bougé.", "{ref}. une inspiration, une expiration."],
      far: ["{ref}. {dist} de vitre.", "{ref}, {dist} plus tard.", "{ref}. la ville s’étire, {dist}.", "{dist} de rien, puis {ref}.", "{ref}. {dist}, et l’air a fraîchi."],
      listHead: ["{line} :", "inventaire, {line}"],
      listLast: "moi, {ref}",
      cascade: ["{line}.", "{count} arrêts, {dist}.", "{thing} à {ref}.", "{thought}.", "parti à {ref2}."],
      thought: ["penser t’écrire. ne pas t’écrire", "la même phrase, quatre fois", "la musique de quelqu’un, qui fuit, bien",
        "mon reflet détourne les yeux le premier", "le groupe, en sourdine, vivant", "combien de ceux-là cette année",
        "respirer le parfum de quelqu’un d’autre", "les pieds gelés, le visage brûlant", "l’appli météo dit ressenti 2",
        "les étés sont plus longs chaque année, dit quelqu’un", "retenir son souffle dans le tunnel, pour la chance",
        "mon pouce qui fait défiler tout seul", "la main d’un inconnu, presque sur la mienne, sur la barre", "doigts froids, téléphone chaud",
        "le ticket dans ma poche, plié en petit accordéon", "j’ai validé ? j’ai validé. j’ai validé ?", "une amende de 50 €, lue à voix haute, tout bas", "un ticket par terre, déjà composté, déjà à personne"],
      change: ["correspondance. {n} minutes de flèches.", "escaliers, {n} minutes. des jambes qui ont un avis.", "correspondance. {n} minutes. le portique dit non. le deuxième dit oui.", "correspondance. {n} minutes. essoufflé·e, pour personne."],
      wait: ["{n} minutes. l’écran dit 2 min. il ment.", "attendre, {n}. regarder l’heure, {n}.", "{n} minutes sur le quai. d’un pied sur l’autre.", "{n} minutes. le froid remonte par les semelles.", "{n} minutes. souffler dans mes mains.", "{n} minutes. le distributeur ne prend que les pièces que je n’ai pas."],
      arrive: ["ici.", "« ici », j’écris.", "arrivé·e. c’est toute l’intrigue.", "ici. j’enlève une couche.", "ici. je respire pour de vrai.", "ici. je me lave la ville des mains.", "ici. le ticket restera trois semaines dans ma poche."],
      total: ["{total} minutes. ~{songs} chansons.", "{total} minutes, {changes}.", "{total} minutes que je ne veux pas récupérer.", "{total} minutes. ~{steps} pas."],
      distance: ["{dist} depuis le départ.", "{dist}, sans bouger un muscle.", "{dist} transporté·e comme un colis.", "{dist}, le climat n’a presque pas changé."],
      changes: (n) => n === 0 ? "sans changement" : n === 1 ? "un changement" : n + " changements",
      tod: { morning: "déjà quelque part.", day: "l’après-midi, un onglet ouvert.", evening: "le soir, un onglet pas encore ouvert.", night: "tout le monde dort sauf le retour." },
      locale: "fr-FR",
    },
  };

  // Distances: "350 m", "1.4 km" / "1,4 km". Bands: 0 near (<500 m), 1 usual, 2 far (>1.8 km).
  const NEAR = 500, FAR = 1800;
  function distWord(L, m) {
    if (m < 950) return Math.max(10, Math.round(m / 10) * 10) + " m";
    return (m / 1000).toLocaleString(L.locale, { maximumFractionDigits: m < 10000 ? 1 : 0 }) + " km";
  }
  const band = (m) => !m ? 1 : m < NEAR ? 0 : m > FAR ? 2 : 1;

  function colourWord(L, hex) {
    if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return "";
    const [r, g, b] = [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d < 0.12) return L.colours[8];
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    const idx = [15, 40, 70, 160, 200, 255, 290, 335].findIndex((e) => h < e);
    return L.colours[idx === -1 ? 0 : idx];
  }

  // An oblique hint at a station: never its name.
  function refFor(L, name, r) {
    const p = plain(name), n = letters(name).length;
    if (/\b(saint|sainte|st|ste|san|sankt)\b/.test(p)) return L.ref.saint;
    if (/\b(gare|station|bahnhof|hbf)\b/.test(p)) return L.ref.gare;
    if (/\b(porte|gate|tor)\b/.test(p)) return L.ref.porte;
    if (/\b(pont|bridge|brucke)\b/.test(p)) return L.ref.pont;
    if (/\b(mairie|hotel de ville|rathaus|town hall)\b/.test(p)) return L.ref.mairie;
    if (/\b(place|platz|square|plaza)\b/.test(p)) return L.ref.place;
    if (n > 16 && r() < 0.6) return L.ref.long;
    return r() < 0.55 ? L.ref.letter(letters(name)[0]) : L.ref.count(n);
  }
  // An everyday thing chosen by the station's letters; sometimes without its article, as a bare image.
  // Starts on the name's initial (or a later letter to avoid a repeat), so things alliterate with the name.
  function thingFor(L, name, r, start) {
    const ls = letters(name);
    let i = (start || 0) % ls.length, out = null;
    for (let k = 0; k < ls.length && !out; k++) {
      const list = L.things[ls[(i++) % ls.length]];
      if (list) out = list[Math.floor(r() * list.length)];
    }
    if (!out) { const keys = Object.keys(L.things), list = L.things[keys[Math.floor(r() * keys.length)]]; out = list[0]; }
    return r() < 0.5 ? out.replace(L.article, "") : out;
  }

  // One invented word: a syllable shard of the first stop fused with one of the last, never containing a name word.
  const SMALL = new Set(["de", "du", "des", "la", "le", "les", "et", "sur", "en", "saint", "sainte", "gare", "place", "rue", "porte", "pont", "the", "of", "and"]);
  function shards(name) {
    const out = [];
    for (const w of plain(name).split(/[^a-z]+/)) {
      if (w.length < 3 || SMALL.has(w)) continue;
      for (const s of w.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy](?=[^aeiouy]))?/g) || [w]) out.push(s.slice(0, 3));
    }
    return out.length ? out : [letters(name).slice(0, 3)];
  }
  function invent(a, b, r, forbidden) {
    const sa = shards(a), sb = shards(b);
    for (let k = 0; k < 12; k++) {
      const w = sa[Math.floor(r() * sa.length)] + sb[Math.floor(r() * sb.length)];
      if (w.length >= 4 && ![...forbidden].some((f) => f.length >= 4 && w.includes(f))) return w;
    }
    return (sa[0] + sb[sb.length - 1]).split("").reverse().join("");
  }

  function fill(tpl, vars) {
    const parts = [];
    let last = 0;
    tpl.replace(/\{(\w+)\}/g, (m, key, idx) => {
      if (idx > last) parts.push({ t: tpl.slice(last, idx) });
      const v = vars[key];
      parts.push(v && typeof v === "object" ? v : { t: v == null ? "" : String(v) });
      last = idx + m.length;
      return m;
    });
    if (last < tpl.length) parts.push({ t: tpl.slice(last) });
    return parts.filter((p) => p.t !== "");
  }

  function compose(j, opts) {
    const L = LANG[opts.lang] || LANG.en;
    // The seed is the station names, the moment of departure (HH:MM) and the trip's distance
    // (to the nearest 100 m): the same route leaving at another minute, or a route that winds
    // further, gives another poem, while each station keeps its own identity.
    const departure = numeric(j.dep);
    const key = (j.legs.flatMap((l) => l.kind === "transit" ? l.stops.map((s) => s.name) : []).join("|") || j.from + "|" + j.to) + "@" + departure + "~" + Math.round((j.distance || 0) / 100);
    const variation = opts.variation || 0;
    const vmix = Math.imul(variation, 0x9e3779b1);
    const seed = (fnv(key) ^ vmix) >>> 0;
    const r = rngFrom(seed);
    const used = new Set();
    const pick = (arr) => {
      let fresh = arr.filter((x) => !used.has(x));
      if (!fresh.length) { arr.forEach((x) => used.delete(x)); fresh = arr; }
      const c = fresh[Math.floor(r() * fresh.length)];
      used.add(c);
      return c;
    };
    const drift = () => [0, 0, 0, 1.5, 3, 4.5][Math.floor(r() * 6)]; // lines wander right
    const tm = (dt) => ({ t: numeric(dt), cls: "tm" });
    const stampLine = (dt, tpl, vars, extra) => ({ parts: [tm(dt), { t: "   " }, ...fill(tpl, vars)], stamp: "", ...extra });
    const textLine = (tpl, vars, extra) => ({ parts: fill(tpl, vars), stamp: "", ...extra });
    // Each station is its own seed: same name → same hint, same thing, same place on the page, on any trip.
    const sig = (s) => TripNames.signature(s.name);
    const ref = (s) => refFor(L, s.name, rngFrom(sig(s).hash ^ vmix));
    const thing = (s) => thingFor(L, s.name, rngFrom(fnv(s.name + "#t") ^ vmix), variation);
    const nameDrift = (s) => (sig(s).length % 5) * 1.2;
    // The further from the previous stop, the further right the line sits.
    const hopDrift = (s) => s && s.dist ? Math.min(6, s.dist / 700) : 0;
    // A doubled letter (ll, ss, rr…) makes the line stutter on the name's own syllable.
    const stutter = (line, s) => {
      if (sig(s).doubled) line.parts.push({ t: "  " + sig(s).shard + " " + sig(s).shard, cls: "shard" });
      return line;
    };

    const forbidden = new Set();
    const addNames = (n) => plain(n).split(/[^a-z]+/).forEach((w) => w && forbidden.add(w));
    [j.from, j.to].forEach(addNames);
    j.legs.forEach((l) => (l.stops || []).forEach((s) => addNames(s.name)));

    // A touch of abstraction, decided by the names themselves:
    // only very long names wear away a little, the thought in a cascade is crossed out,
    // and in-between time is drawn as marks.
    const erode = (line, s) => {
      const g = sig(s);
      if (g.length <= 16) return line;
      const er = rngFrom(g.hash ^ vmix ^ 0xe7);
      line.parts = line.parts.map((p) => p.cls ? p : { t: [...p.t].map((ch) => ch === " " || er() < 0.88 ? ch : " ").join("") });
      return line;
    };
    const MARK = { walk: "—", change: "→", wait: "○" };

    const stanzas = [];
    let battery = 22 + Math.floor(r() * 60);
    let batteryShown = false;
    const batteryLine = () => {
      const tpl = batteryShown ? "{b}%" : L.battery;
      batteryShown = true;
      return textLine(tpl, { b: battery }, { cls: "aside", indent: 6 + Math.floor(r() * 4) });
    };
    const transits = j.legs.filter((l) => l.kind === "transit");
    const forms = ["log", "list", "cascade"].sort(() => r() - 0.5);
    let rideNo = 0;

    // Opening
    const open = [stampLine(j.dep, pick(L.leave), {})];
    const firstWalk = j.legs[0] && j.legs[0].kind === "street" && j.legs[0].duration >= 60 ? j.legs[0] : null;
    if (firstWalk) open.push(textLine(mins(firstWalk.duration) === 1 ? L.oneMinute.walk : pick(L.walk), { n: mins(firstWalk.duration) }, { indent: drift() }));
    open.push(batteryLine());
    stanzas.push({ kind: "plain", lines: open });

    j.legs.forEach((leg) => {
      if (leg === firstWalk) return;
      if (leg.kind === "transit") {
        const line = L.line(leg.line.code, colourWord(L, leg.line.color));
        const stops = leg.stops.length >= 2 ? leg.stops : [{ name: leg.from, dep: leg.dep }, { name: leg.to, arr: leg.arr }];
        const first = stops[0], last = stops[stops.length - 1], inner = stops.slice(1, -1);
        const form = forms[rideNo++ % forms.length];
        const lines = [];
        if (form === "log") {
          lines.push(stutter(stampLine(first.dep || first.arr, pick(L.board), { line, thing: thing(first) }), first));
          inner.forEach((s, k) => {
            if (inner.length > 6 && k % 2 && band(s.dist) < 2) return; // long rides: every other stop, the rest is silence
            // Distance from the previous stop: near hops stay close to the margin and terse,
            // far ones drift right, open a blank stretch of dots and speak of the distance.
            const b = band(s.dist);
            if (b === 2) lines.push(textLine(Array(Math.min(7, Math.round(s.dist / 1000) + 1)).fill("·").join(" "), {}, { cls: "marks", indent: hopDrift(s) }));
            const tpl = pick(b === 0 ? L.near : b === 2 ? L.far : L.event);
            lines.push(erode(stutter(stampLine(s.dep || s.arr, tpl, { ref: ref(s), thing: thing(s), dist: distWord(L, s.dist) }, { indent: nameDrift(s) + hopDrift(s) }), s), s));
          });
          lines.push(stutter(stampLine(last.arr || last.dep, pick(L.alight), { ref: ref(last) }), last));
        } else if (form === "list") {
          lines.push(stampLine(first.dep || first.arr, pick(L.listHead), { line }));
          const seen = new Set();
          stops.slice(0, -1).forEach((s, k) => {
            // A thing already listed moves on to the name's next letter instead of repeating.
            let it = thing(s);
            for (let shift = 1; seen.has(it) && shift < 4; shift++) it = thingFor(L, s.name, rngFrom(fnv(s.name + "#t") ^ vmix), variation + shift);
            seen.add(it);
            lines.push(stutter(textLine(it, {}, { cls: "item", indent: nameDrift(s) * 0.6 + hopDrift(stops[k + 1]) }), s));
          });
          lines.push(textLine(L.listLast, { ref: ref(last) }, { cls: "item", indent: 3 }));
        } else {
          // Cascade: one clause per line, each a step further right.
          const a = inner[Math.floor(r() * Math.max(1, inner.length / 2))] || first;
          const b = inner[inner.length - 1 - Math.floor(r() * Math.max(1, inner.length / 2))] || last;
          const vars = { line, count: stops.length - 1, dist: distWord(L, leg.distance || 0), ref: ref(a), ref2: ref(b === a ? last : b), thing: thing(a), thought: { t: pick(L.thought), cls: "strike" } };
          L.cascade.forEach((tpl, k) => lines.push(textLine(leg.distance ? tpl : tpl.replace(", {dist}", ""), vars, { indent: k * 1.4 })));
          lines.push(textLine("{time}", { time: tm(last.arr || last.dep) }, { indent: L.cascade.length * 1.4 }));
        }
        battery = Math.max(1, battery - Math.max(1, Math.round(mins(leg.duration) / 3)));
        lines.push(batteryLine());
        stanzas.push({ kind: "plain", lines, ink: leg.line.color || null, mode: leg.modeKey });
      } else if (leg.duration >= 60) {
        const n = mins(leg.duration);
        const kind = leg.kind === "transfer" ? "change" : leg.kind === "wait" ? "wait" : "walk";
        const ln = stampLine(leg.dep, n === 1 ? L.oneMinute[kind] : pick(L[kind]), { n }, { indent: drift() });
        ln.parts.push({ t: "   " + Array(Math.min(9, n)).fill(MARK[kind]).join(" "), cls: "marks" });
        const prev = stanzas[stanzas.length - 1];
        if (prev && prev.between) prev.lines.push(ln);
        else stanzas.push({ kind: "plain", between: true, lines: [ln] });
      }
    });

    // Every station on the way, reduced to its strongest syllable: the names, heard but not said.
    const allStops = [];
    transits.forEach((t) => t.stops.forEach((s) => { if (allStops[allStops.length - 1] !== s.name) allStops.push(s.name); }));
    const chant = allStops.map((n) => TripNames.signature(n).shard).join(" · ");
    const firstStop = transits.length ? transits[0].stops[0].name : j.from;
    const lastT = transits[transits.length - 1];
    const lastStop = lastT ? lastT.stops[lastT.stops.length - 1].name : j.to;
    const total = mins(j.duration);
    // Steps taken on foot (walks and changes), ~100 a minute; at least a few, the platform counts too.
    const walkSteps = Math.max(40, Math.round(j.legs.filter((l) => l.kind !== "transit" && l.kind !== "wait").reduce((a, l) => a + (l.duration || 0), 0) / 60 * 100 / 10) * 10);
    const h = hour(j.arr);
    const tod = h >= 5 && h < 11 ? "morning" : h >= 11 && h < 17 ? "day" : h >= 17 && h < 22 ? "evening" : "night";
    stanzas.push({
      kind: "plain",
      lines: [
        stampLine(j.arr, pick(L.arrive), {}),
        textLine(invent(firstStop, lastStop, rngFrom(seed ^ 0x5eed), forbidden), {}, { cls: "neo", indent: 4.5 }),
        textLine(pick(L.total), { total, songs: Math.max(1, Math.round(total / 3.5)), steps: walkSteps.toLocaleString(L.locale), changes: L.changes(j.transfers) }, { indent: 1.5 }),
        ...(j.distance ? [textLine(pick(L.distance), { dist: distWord(L, j.distance) }, { indent: 2 + Math.min(4, j.distance / 4000) })] : []),
        textLine(L.tod[tod], {}, { indent: 3 }),
        textLine(chant, {}, { cls: "chant" }),
      ],
    });

    const [y, mo, d] = [+j.dep.slice(0, 4), +j.dep.slice(4, 6), +j.dep.slice(6, 8)];
    const date = new Date(y, mo - 1, d);
    // The title depends only on the departure and arrival names: same two ends, same title,
    // whatever the route or the hour.
    const from = (j.ends && j.ends.from) || j.from, to = (j.ends && j.ends.to) || j.to;
    const ends = new Set();
    [from, to].forEach((n) => plain(n).split(/[^a-z]+/).forEach((w) => w && ends.add(w)));
    const title = invent(from, to, rngFrom(fnv(plain(from) + "→" + plain(to))), ends);
    return {
      title,
      subtitle: date.toLocaleDateString(L.locale, { weekday: "long", day: "numeric", month: "long" }).toLowerCase(),
      stanzas,
    };
  }

  window.TripContemporary = { compose };
})();
