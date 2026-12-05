/* Trip Poem — station-name signatures, shared by both styles.
 * A signature is everything the poem reads from a name, computed from the name alone,
 * so a station always "sounds" the same, whatever the trip or the hour:
 *   hash      stable seed for that station's choices
 *   initial   first letter (alliteration, the hint "c—")
 *   length    number of letters (indentation, hint "8 letters")
 *   syllables rough syllable count (how many words its line gets)
 *   shard     its strongest syllable, cut to three letters (the closing chant, invented words)
 *   doubled   has a doubled letter, like "ll" or "ss" (the line stutters)
 *   position  initial's place in the alphabet, 0–1 (where the line sits across the page)
 * Exposes window.TripNames = { signature }. */
(function () {
  "use strict";

  function fnv(str) {
    let h = 0x811c9dc5;
    for (const ch of str) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }
  const plain = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const SMALL = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "et", "sur", "en", "saint", "sainte", "st", "ste",
    "gare", "station", "place", "rue", "porte", "pont", "the", "of", "and", "am", "an", "der", "die", "das", "bahnhof"]);
  const syllablesOf = (w) => w.match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy](?=[^aeiouy]))?/g) || [w];

  const cache = new Map();
  function signature(name) {
    if (cache.has(name)) return cache.get(name);
    const p = plain(name);
    const ls = p.replace(/[^a-z]/g, "") || "a";
    const words = p.split(/[^a-z]+/).filter(Boolean);
    const content = words.filter((w) => w.length >= 3 && !SMALL.has(w));
    const main = content.slice().sort((a, b) => b.length - a.length)[0] || ls;
    const sig = {
      hash: fnv(p),
      initial: ls[0],
      length: ls.length,
      syllables: Math.max(1, (content.length ? content : [ls]).flatMap(syllablesOf).length),
      shard: syllablesOf(main)[0].slice(0, 3),
      doubled: /([a-z])\1/.test(ls),
      position: Math.min(1, Math.max(0, (ls.charCodeAt(0) - 97) / 25)),
    };
    cache.set(name, sig);
    return sig;
  }

  window.TripNames = { signature };
})();
