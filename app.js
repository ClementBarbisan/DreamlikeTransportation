/* Trip Poem — page logic: Transitous calls, autocomplete, journey picker, rendering.
 * Transitous (https://transitous.org) is a free, community-run routing service built on
 * open GTFS timetables. No API key; please keep usage light and credit it. */
(function () {
  "use strict";

  const API = "https://api.transitous.org/api/v1";
  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");

  const state = { journeys: [], index: 0, seed: 1 };

  // ---------- persisted settings ----------
  const store = {
    get: (k, d) => { try { return localStorage.getItem("tripPoem." + k) ?? d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem("tripPoem." + k, v); } catch { /* private mode */ } },
  };
  $("#lang").value = store.get("lang", "en");
  $("#style").value = store.get("style", "contemporary") === "abstract" ? "abstract" : "contemporary";
  ["lang", "style"].forEach((k) => $("#" + k).addEventListener("change", (e) => store.set(k, e.target.value)));

  const now = new Date();
  $("#when").value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;

  function setStatus(msg, isError) {
    const el = $("#status");
    el.textContent = msg || "";
    el.classList.toggle("error", !!isError);
  }

  // ---------- Transitous ----------
  async function api(path, params, signal) {
    const url = new URL(API + path);
    Object.entries(params).forEach(([k, v]) => v != null && url.searchParams.set(k, v));
    let res;
    try {
      res = await fetch(url, { signal });
    } catch (e) {
      if (e.name === "AbortError") throw e;
      throw new Error("Could not reach Transitous. Check your connection.");
    }
    if (res.status === 429) throw new Error("Transitous is busy (too many requests). Try again in a moment.");
    if (!res.ok) throw new Error(`Transitous error ${res.status}.`);
    return res.json();
  }

  // Bias place search toward the other chosen place, or the last one used.
  function biasFor(input) {
    const other = input.id === "from" ? $("#to") : $("#from");
    return other.dataset.lat ? `${other.dataset.lat},${other.dataset.lon}` : store.get("bias", null);
  }

  const cityOf = (p) => ((p.areas || []).find((a) => a.default) || {}).name || "";
  const KIND = { STOP: "station", ADDRESS: "address", PLACE: "place" };

  async function searchPlaces(q, input, signal) {
    const places = await api("/geocode", { text: q, place: biasFor(input), language: $("#lang").value }, signal);
    // Drop duplicates (same name + city + type), keep the first 8.
    const seen = new Set();
    return places.filter((p) => {
      const key = p.type + "|" + p.name + "|" + cityOf(p);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 8);
  }

  function setPlace(input, p) {
    input.value = p.name;
    Object.assign(input.dataset, { id: p.type === "STOP" ? p.id : "", lat: p.lat, lon: p.lon, label: p.name });
    store.set("bias", `${p.lat},${p.lon}`);
  }
  function clearPlace(input) {
    ["id", "lat", "lon", "label"].forEach((k) => delete input.dataset[k]);
  }

  // ---------- autocomplete ----------
  function autocomplete(input) {
    const list = input.parentElement.querySelector(".suggestions");
    let timer, ctrl, items = [], active = -1;

    const hide = () => { list.hidden = true; active = -1; };
    const choose = (p) => { setPlace(input, p); hide(); };
    const highlight = () => [...list.children].forEach((li, i) => li.classList.toggle("active", i === active));

    input.addEventListener("input", () => {
      clearPlace(input);
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) return hide();
      timer = setTimeout(async () => {
        if (ctrl) ctrl.abort();
        ctrl = new AbortController();
        try {
          items = await searchPlaces(q, input, ctrl.signal);
          list.innerHTML = items.length
            ? items.map((p, i) => `<li data-i="${i}"><span>${esc(p.name)}</span><small>${esc([cityOf(p), KIND[p.type]].filter(Boolean).join(" · "))}</small></li>`).join("")
            : `<li class="msg">No match</li>`;
        } catch (e) {
          if (e.name === "AbortError") return;
          items = [];
          list.innerHTML = `<li class="msg">${esc(e.message)}</li>`;
        }
        active = -1;
        list.hidden = false;
      }, 300);
    });
    list.addEventListener("mousedown", (e) => {
      const li = e.target.closest("li[data-i]");
      if (li) { e.preventDefault(); choose(items[+li.dataset.i]); }
    });
    input.addEventListener("keydown", (e) => {
      if (list.hidden || !items.length) return;
      if (e.key === "ArrowDown") { active = (active + 1) % items.length; highlight(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { active = (active - 1 + items.length) % items.length; highlight(); e.preventDefault(); }
      else if (e.key === "Enter" && active >= 0) { choose(items[active]); e.preventDefault(); }
      else if (e.key === "Escape") hide();
    });
    input.addEventListener("blur", () => setTimeout(hide, 120));
  }
  autocomplete($("#from"));
  autocomplete($("#to"));

  async function resolve(input) {
    if (input.dataset.lat) return;
    const q = input.value.trim();
    if (!q) throw new Error("Fill in both From and To.");
    const places = await searchPlaces(q, input);
    if (!places.length) throw new Error(`Nothing found for “${q}”.`);
    setPlace(input, places[0]);
  }
  const placeParam = (input) => input.dataset.id || `${input.dataset.lat},${input.dataset.lon}`;

  // ---------- journey normalisation ----------
  // Transitous gives UTC instants plus each stop's time zone; the poem wants local "YYYYMMDDTHHMMSS".
  const fmtCache = {};
  function localDT(iso, tz) {
    if (!iso) return "";
    const zone = tz || Intl.DateTimeFormat().resolvedOptions().timeZone;
    const f = fmtCache[zone] || (fmtCache[zone] = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }));
    const p = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
    return `${p.year}${p.month}${p.day}T${p.hour}${p.minute}${p.second}`;
  }

  function modeKey(mode) {
    if (/SUBWAY|METRO/.test(mode)) return "metro";
    if (/TRAM/.test(mode)) return "tram";
    if (/BUS|COACH|ODM/.test(mode)) return "bus";
    if (/RAIL|SUBURBAN|LONG_DISTANCE|TRAIN/.test(mode)) return "train";
    if (/FERRY/.test(mode)) return "boat";
    if (/FUNICULAR|AERIAL|CABLE/.test(mode)) return "cable";
    return "transit";
  }
  // Great-circle distance in metres between two places with lat/lon (0 if either is unknown).
  function metres(a, b) {
    if (!a || !b || a.lat == null || b.lat == null) return 0;
    const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return Math.round(6371000 * 2 * Math.asin(Math.sqrt(h)));
  }
  const STREET_MODE = { WALK: "walking", BIKE: "bike", BIKE_RENTAL: "bike", CAR: "car", CAR_PARKING: "car", RENTAL: "bike" };

  function simplify(it, labels) {
    const name = (pl) => pl.name === "START" ? labels.from : pl.name === "END" ? labels.to : pl.name;
    const isTransit = (l) => !!l.tripId;
    const legs = [];
    it.legs.forEach((l, i) => {
      const prev = legs[legs.length - 1];
      const start = localDT(l.startTime, l.from.tz), end = localDT(l.endTime, l.to.tz);
      // A gap before this leg is time spent waiting on a platform.
      if (prev && i > 0) {
        const gap = (new Date(l.startTime) - new Date(it.legs[i - 1].endTime)) / 1000;
        if (gap >= 60) legs.push({ kind: "wait", duration: gap, dep: prev.arr, arr: start, from: prev.to, to: prev.to });
      }
      const base = { duration: l.duration, dep: start, arr: end, from: name(l.from), to: name(l.to) };
      if (isTransit(l)) {
        // dist: metres in a straight line from the previous stop of this ride (0 for the first).
        const stops = [l.from, ...(l.intermediateStops || []), l.to].map((s, k, all) => ({
          name: s.name, dep: localDT(s.departure, s.tz), arr: localDT(s.arrival, s.tz),
          dist: k ? metres(all[k - 1], s) : 0,
        }));
        legs.push({
          ...base, kind: "transit", modeKey: modeKey(l.mode), stops, distance: stops.reduce((a, s) => a + s.dist, 0),
          line: {
            code: l.routeShortName || l.displayName || l.tripShortName || "",
            color: l.routeColor, textColor: l.routeTextColor,
            direction: l.headsign || (l.tripTo && l.tripTo.name) || "", network: l.agencyName,
            routeId: l.routeId, directionId: l.directionId,
          },
          // Where and when we board: used to count how many trains of this line pass per hour.
          board: l.from.stopId ? { stopId: l.from.stopId, time: l.startTime } : null,
        });
      } else {
        // A walk between two transit legs is a change of platform or station.
        const between = i > 0 && i < it.legs.length - 1 && isTransit(it.legs[i - 1]) && isTransit(it.legs[i + 1]);
        legs.push({ ...base, kind: between ? "transfer" : "street", mode: STREET_MODE[l.mode] || "walking", distance: l.distance || metres(l.from, l.to) });
      }
    });
    return {
      distance: legs.reduce((a, l) => a + (l.distance || 0), 0),
      dep: localDT(it.startTime, it.legs[0].from.tz), arr: localDT(it.endTime, it.legs[it.legs.length - 1].to.tz),
      duration: it.duration, transfers: it.transfers || 0,
      from: name(it.legs[0].from), to: name(it.legs[it.legs.length - 1].to),
      // The places the reader chose: titles are built from these alone.
      ends: { from: labels.from, to: labels.to },
      legs,
    };
  }

  // ---------- rendering ----------
  const hhmm = (dt) => dt.slice(9, 11) + ":" + dt.slice(11, 13);
  const badge = (line) => {
    if (!line || !line.code) return "";
    const bg = line.color ? "#" + line.color : "var(--ink)";
    const fg = line.textColor ? "#" + line.textColor : "var(--paper)";
    return `<span class="badge" style="background:${esc(bg)};color:${esc(fg)}">${esc(line.code)}</span>`;
  };

  function renderJourneys() {
    const box = $("#journeys");
    box.hidden = state.journeys.length < 2;
    box.innerHTML = state.journeys.map((j, i) => {
      const lines = j.legs.filter((l) => l.kind === "transit").map((l) => badge(l.line)).join("");
      return `<button type="button" class="journey" data-i="${i}" aria-pressed="${i === state.index}">
        <span>${hhmm(j.dep)} → ${hhmm(j.arr)}</span>${lines}<span class="meta">${Math.round(j.duration / 60)} min</span></button>`;
    }).join("");
  }
  $("#journeys").addEventListener("click", (e) => {
    const b = e.target.closest(".journey");
    if (!b) return;
    state.index = +b.dataset.i;
    renderJourneys();
    renderPoem();
  });

  // ---------- model-written poems (server.py → local model), with the built-in generators as fallback ----------
  const MODEL_TIMEOUT = 100000;
  let poemRequest = 0;

  // The model answers { title, stanzas: [{ lines: [{ time, text, indent }] }] }; shape it like the built-in poems.
  function fromModel(m, local, abstract) {
    if (abstract) {
      const items = m.stanzas.flatMap((st, g) => st.lines.map((l, k) => ({
        text: (l.time ? l.time + "  " : "") + l.text, x: Math.min(0.9, l.indent / 6), gap: k ? 0.8 : 3, group: g,
      })));
      return { title: m.title, subtitle: local.subtitle, layout: "field", items, model: m.model };
    }
    const stanzas = m.stanzas.map((st) => ({
      kind: "plain",
      lines: st.lines.map((l) => ({
        parts: l.time ? [{ t: l.time, cls: "tm" }, { t: "   " }, { t: l.text }] : [{ t: l.text }], stamp: "", indent: l.indent,
      })),
    }));
    return { title: m.title, subtitle: local.subtitle, stanzas, model: m.model };
  }

  async function askModel(j, lang, style, endpoint) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), MODEL_TIMEOUT);
    try {
      const res = await fetch(endpoint || "api/poem", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: ctrl.signal,
        body: JSON.stringify({ journey: j, lang, style, variation: 0 }),
      });
      // No server (static hosting, file://): stop asking for the rest of the visit.
      if (res.status === 404 || res.status === 405 || res.status === 501) state.noModel = true;
      if (!res.ok) throw new Error("model " + res.status);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function renderPoem() {
    const j = state.journeys[state.index];
    if (!j) return;
    const abstract = $("#style").value === "abstract";
    const lang = $("#lang").value;
    // Poems are seeded by the trip itself: same trip, same departure, same poem.
    const local = abstract ? TripAbstract.compose(j, { lang }) : TripContemporary.compose(j, { lang });
    const id = ++poemRequest;
    if (state.noModel) return showPoem(local, abstract, lang);
    $("#poem").hidden = false;
    $("#poem").classList.add("writing");
    $("#poem-title").textContent = "…";
    $("#poem-sub").textContent = local.subtitle;
    $("#poem-body").innerHTML = `<p class="writing-note">${lang === "fr" ? "le poème s’écrit…" : "the poem is being written…"}</p>`;
    let poem = local;
    try {
      poem = fromModel(await askModel(j, lang, abstract ? "abstract" : "contemporary", "api/poem"), local, abstract);
      setStatus("");
    } catch {
      if (id === poemRequest) setStatus("The model is unavailable: showing the built-in poem.");
    }
    if (id !== poemRequest) return; // another journey, language or style was picked meanwhile
    $("#poem").classList.remove("writing");
    showPoem(poem, abstract, lang);
  }

  let lastPoemText = "";
  function showPoem(poem, abstract, lang) {
    $("#poem").classList.toggle("abstract", abstract);
    $("#poem").classList.toggle("contemporary", !abstract);
    let delay = 0;
    const partHtml = (p) => p.cls ? `<span class="${p.cls}">${esc(p.t)}</span>` : esc(p.t);
    $("#poem-title").textContent = poem.title;
    $("#poem-sub").textContent = poem.subtitle;
    document.documentElement.lang = lang;
    $("#poem").hidden = false;
    state.poem = poem;
    // The postcard comes with every poem.
    $("#postcard").hidden = false;
    renderPostcard();
    if (poem.layout === "field") return renderField(poem);
    $("#poem-body").innerHTML = poem.stanzas.map((s) => {
      const border = s.kind === "transit" && s.line && s.line.color ? ` style="border-left-color:#${esc(s.line.color)}"` : "";
      const cls = s.kind === "transit" ? "stanza" : s.kind === "close" ? "stanza close" : s.kind === "plain" ? "stanza plain" : "stanza interlude";
      return `<div class="${cls}"${border}>${s.kind === "transit" ? badge(s.line) : ""}${s.lines.map((l) =>
        `<div class="line ${l.cls || ""}" style="animation-delay:${(delay += 70)}ms"><span${l.indent ? ` style="margin-left:${l.indent}em"` : ""}>${l.parts.map(partHtml).join("")}</span><span class="stamp" title="${esc(l.stamp)}">${esc(l.stamp)}</span></div>`
      ).join("")}</div>`;
    }).join("");
    lastPoemText = poem.title + "\n" + poem.subtitle + "\n\n"
      + poem.stanzas.map((s) => s.lines.map((l) => l.parts.map((p) => p.t).join("")).join("\n")).join("\n\n");
  }

  // ---------- postcard image: one hand-drawn mark per stop, every attribute a piece of data ----------
  let lastCard = null;
  // Trains per hour on the line we take, at the boarding stop, in the hour around boarding:
  // counted from the stop's timetable (same route, same direction), part of the drawing's seed.
  const freqCache = new Map();
  function perHourFor(leg) {
    if (leg.perHour !== undefined) return Promise.resolve(leg.perHour);
    if (!leg.board || !leg.line.routeId) { leg.perHour = null; return Promise.resolve(null); }
    const t0 = new Date(new Date(leg.board.time).getTime() - 30 * 60000);
    const key = [leg.board.stopId, leg.line.routeId, leg.line.directionId, t0.toISOString().slice(0, 15)].join("|");
    if (!freqCache.has(key)) {
      freqCache.set(key, api("/stoptimes", { stopId: leg.board.stopId, time: t0.toISOString(), n: 200 }).then((d) => {
        const st = d.stopTimes || [];
        if (!st.length) return 0;
        const when = (x) => new Date(x.place.departure || x.place.arrival).getTime();
        const end = Math.min(t0.getTime() + 3600000, when(st[st.length - 1]));
        const minutes = (end - t0.getTime()) / 60000;
        const count = st.filter((x) => x.routeId === leg.line.routeId
          && (leg.line.directionId == null || x.directionId === leg.line.directionId) && when(x) <= end).length;
        // A busy station may not fill the hour in one page: scale what we saw to an hour.
        return minutes >= 15 ? Math.round(count * 60 / minutes) : count;
      }).catch(() => null));
    }
    return freqCache.get(key).then((n) => (leg.perHour = n));
  }

  // The model designs the card (what each mark encodes, paper, layout, note); postcard.js draws it from the trip.
  let lastBack = null, cardRequest = 0;
  async function renderPostcard() {
    const box = $("#postcard");
    const j = state.journeys[state.index];
    if (box.hidden || !j || !state.poem) return;
    const id = ++cardRequest, lang = $("#lang").value;
    if (!state.noModel) {
      $("#pc-front").innerHTML = `<p class="writing-note">${lang === "fr" ? "la carte se dessine…" : "the card is being drawn…"}</p>`;
      $("#pc-back").hidden = true;
      try {
        const design = await askModel(j, lang, "", "api/card");
        if (id !== cardRequest || state.journeys[state.index] !== j) return;
        const card = TripPostcard.renderDesigned(j, design, { lang, title: state.poem.title });
        lastCard = card.front;
        lastBack = card.back;
        $("#pc-front").innerHTML = card.front;
        $("#pc-back").innerHTML = card.back;
        $("#pc-back").hidden = false;
        $("#pc-png-back").hidden = false;
        return;
      } catch {
        if (id !== cardRequest) return;
      }
    }
    drawPoemCard(j, id);
  }
  // Without the model: the card drawn from the poem, front only.
  function drawPoemCard(j, id) {
    lastBack = null;
    $("#pc-back").hidden = true;
    $("#pc-png-back").hidden = true;
    const rides = j.legs.filter((l) => l.kind === "transit");
    const missing = rides.filter((l) => l.perHour === undefined);
    if (missing.length) {
      Promise.all(missing.map(perHourFor)).then(() => { if (state.journeys[state.index] === j && id === cardRequest) drawPoemCard(j, id); });
      return;
    }
    lastCard = TripPostcard.render(j, { title: state.poem.title, poem: state.poem });
    $("#pc-front").innerHTML = lastCard;
  }
  function download(name, blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const cardName = (ext) => "trip-postcard-" + ((state.poem && state.poem.title) || "card").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") + "." + ext;

  // Abstract poems are a field: x from the minute of the hour, vertical space from minutes elapsed.
  function renderField(poem) {
    let delay = 0;
    const field = poem.items.map((it) => {
      const style = [`margin-left:${(it.x * 58).toFixed(1)}%`, `margin-top:${(it.gap * 0.45).toFixed(2)}em`, `animation-delay:${(delay += 90)}ms`];
      const mark = it.color ? `<i class="swatch" style="background:#${esc(it.color)}"></i>` : "";
      return `<div class="fitem ${it.cls || ""}" style="${style.join(";")}">${mark}${esc(it.text)}</div>`;
    }).join("");
    $("#poem-body").innerHTML = `<div class="field">${field}</div>`;
    lastPoemText = poem.title + "\n" + poem.subtitle + "\n\n"
      + poem.items.map((it) => "\n".repeat(it.gap > 4 ? 1 : 0) + " ".repeat(Math.round(it.x * 40)) + it.text).join("\n");
  }
  const lang = () => $("#lang").value;


  function show(itineraries, labels) {
    state.journeys = itineraries.slice(0, 6).map((it) => simplify(it, labels));
    state.index = 0;
    if (!state.journeys.length) throw new Error("No journey found for this trip.");
    renderJourneys();
    renderPoem();
    $("#poem").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- actions ----------
  $("#trip-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.submitter || $("button.primary");
    btn.disabled = true;
    setStatus("Looking for the way…");
    try {
      await resolve($("#from"));
      await resolve($("#to"));
      const when = $("#when").value ? new Date($("#when").value) : new Date();
      const data = await api("/plan", { fromPlace: placeParam($("#from")), toPlace: placeParam($("#to")), time: when.toISOString() });
      // Prefer journeys that ride something; fall back to walking-only ones.
      const its = (data.itineraries && data.itineraries.length ? data.itineraries : data.direct) || [];
      if (!its.length) throw new Error("No journey found. Transitous may not cover this area or time.");
      show(its, { from: $("#from").dataset.label || $("#from").value, to: $("#to").dataset.label || $("#to").value });
      setStatus(state.journeys.length > 1 ? `${state.journeys.length} journeys found. Pick one to read its poem.` : "");
    } catch (err) {
      setStatus(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });


  $("#lang").addEventListener("change", renderPoem);
  $("#style").addEventListener("change", renderPoem);
  $("#copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(lastPoemText); $("#copy").textContent = "Copied"; }
    catch { $("#copy").textContent = "Copy failed"; }
    setTimeout(() => { $("#copy").textContent = "Copy"; }, 1500);
  });
  function downloadPng(svg, side) {
    if (!svg) return;
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    img.onload = () => {
      const scale = 3, c = document.createElement("canvas");
      c.width = img.width * scale; c.height = img.height * scale;
      const ctx = c.getContext("2d");
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      c.toBlob((b) => download(cardName(side ? side + ".png" : "png"), b), "image/png");
    };
    img.src = url;
  }
  $("#pc-png").addEventListener("click", () => downloadPng(lastCard, ""));
  $("#pc-png-back").addEventListener("click", () => downloadPng(lastBack, "back"));

  $("#speak").addEventListener("click", () => {
    if (!("speechSynthesis" in window)) return;
    if (speechSynthesis.speaking) { speechSynthesis.cancel(); return; }
    const u = new SpeechSynthesisUtterance(lastPoemText.split("\n").slice(2).join("\n"));
    u.lang = $("#lang").value === "fr" ? "fr-FR" : "en-GB";
    u.rate = 0.9;
    speechSynthesis.speak(u);
  });

})();
