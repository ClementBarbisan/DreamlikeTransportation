"""Dreamlike Transportation — web server with model-written poems.

Serves the static site and one endpoint, POST /api/poem, which asks a local open model
(through Ollama) to write the poem for a journey. The page falls back to its own
hand-written generators (contemporary.js / abstract.js) if this endpoint fails.

Standard library only. Settings come from environment variables:
  HOST            address to listen on          (default 127.0.0.1; use 0.0.0.0 on a server)
  PORT            port                          (default 8765)
  OLLAMA_URL      Ollama base URL               (default http://localhost:11434)
  POEM_MODEL      Ollama model for the postcard, and for poems if POET_MODEL is missing (default gemma3:4b)
  POET_MODEL      Ollama model for poems: gemma3 with the site's poetics (default dreamlike-poet,
                  created from poet.Modelfile by the installers)
  POEM_TIMEOUT    seconds to wait for the model (default 90)

Run:  python server.py
"""

import hashlib
import json
import os
import re
import threading
import unicodedata
import urllib.error
import urllib.request
from collections import OrderedDict
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8765"))
OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://localhost:11434").rstrip("/")
MODEL = os.environ.get("POEM_MODEL", "gemma3:4b")
POET = os.environ.get("POET_MODEL", "dreamlike-poet")
_poet_missing = False  # set when Ollama does not know POET: poems then use MODEL
TIMEOUT = float(os.environ.get("POEM_TIMEOUT", "90"))

MAX_BODY = 200_000          # bytes accepted from the page
STATIC_EXT = {".html", ".js", ".css", ".svg", ".png", ".ico", ".woff2", ".txt"}

# One poem at a time per model: a small local model runs on one GPU, queueing is fairer than thrashing.
_model_lock = threading.Lock()
# Same trip, same variation → same poem, without asking the model again.
_cache: "OrderedDict[str, dict]" = OrderedDict()
_CACHE_MAX = 500


# ---------- prompt ----------

def plain(s):
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn").lower()


def hhmm(dt):
    return f"{dt[9:11]}:{dt[11:13]}" if dt and len(dt) >= 13 else ""


def minutes(sec):
    return max(1, round((sec or 0) / 60))


def dist(m):
    m = m or 0
    return f"{max(10, round(m / 10) * 10)} m" if m < 950 else f"{m / 1000:.1f} km"


HINTS = {
    "en": {"saint": "saint something", "gare": "corridors", "porte": "a door that isn't", "pont": "a bridge, allegedly",
           "mairie": "town hall", "place": "a square", "letters": "{n} letters", "long": "unpronounceable"},
    "fr": {"saint": "saint quelque chose", "gare": "couloirs", "porte": "une porte qui n'est plus", "pont": "un pont, paraît-il",
           "mairie": "mairie", "place": "une place", "letters": "{n} lettres", "long": "imprononçable"},
}


def hint(name, lang):
    """Oblique ways to name a station without its name, in the poem's language."""
    H = HINTS.get(lang, HINTS["en"])
    p = plain(name)
    ls = re.sub(r"[^a-z]", "", p) or "a"
    out = []
    for pat, key in [(r"\b(saint|sainte|st|ste)\b", "saint"), (r"\b(gare|station|bahnhof)\b", "gare"),
                     (r"\b(porte|gate)\b", "porte"), (r"\b(pont|bridge)\b", "pont"),
                     (r"\b(mairie|hotel de ville|town hall)\b", "mairie"), (r"\b(place|square|platz)\b", "place")]:
        if re.search(pat, p):
            out.append(H[key])
    out += [ls[0] + "—", H["letters"].format(n=len(ls))]
    if len(ls) > 16:
        out.append(H["long"])
    # One hint only, chosen by the name: offered several, the model writes them all in a row.
    return f'"{out[sum(map(ord, p)) % len(out)]}"'


STYLE_GUIDE = {
    "contemporary": (
        "Contemporary style: lowercase, present tense, first person, short lines, white space, lines that drift right. "
        "The everyday is the door into something stranger: a coffee cup, a tote bag, a phone's light are signs, "
        "not an inventory. Put the clock time (HH:MM) on lines that happen at a stop. "
        "Use indent 0-6 so some lines drift right; far hops drift further."
    ),
    "abstract": (
        "Abstract style, after cut-up poetry and incantation: no sentences, only shards of 1-5 words, "
        "lowercase, broken syntax; repetition, permutation and refrains like a chant. "
        "Long hops get more words and more space; near hops one or two words. "
        "Use indent 0-6 freely to scatter the words across the page. Leave time empty on most lines."
    ),
}

POETICS = (
    "Make it poetic and esoteric: nothing described plainly, everything turned into something else. "
    "Mix two or three fields of metaphor (the body, rite and liturgy, alchemy, the sky, water, growth, thread, "
    "writing, the underworld, the oracle, minerals). Read at least one number of this journey as an omen. "
    "Use crossed senses, a refrain that returns changed, and end on an image that opens. "
    "Anchor every stanza in the body: feet, breath, hands, heat or cold.\n"
    "Avoid: lists of objects, explaining feelings, clichés, the word 'journey', "
    "and never speak about the poem itself, its lines, its indentation or these instructions."
)


COLOURS = {"en": ["red", "orange", "yellow", "green", "turquoise", "blue", "purple", "pink", "grey"],
           "fr": ["rouge", "orange", "jaune", "vert", "turquoise", "bleu", "violet", "rose", "gris"]}


def colour_name(hex_, lang):
    """A line's colour as a word (the model copies hex codes and '#none' into the poem otherwise)."""
    if not re.fullmatch(r"[0-9a-fA-F]{6}", hex_ or ""):
        return ""
    r, g, b = (int(hex_[k:k + 2], 16) / 255 for k in (0, 2, 4))
    mx, mn = max(r, g, b), min(r, g, b)
    names = COLOURS.get(lang, COLOURS["en"])
    if mx - mn < 0.12:
        return names[8]
    d = mx - mn
    h = ((g - b) / d % 6 if mx == r else (b - r) / d + 2 if mx == g else (r - g) / d + 4) * 60
    for i, edge in enumerate([15, 40, 70, 160, 200, 255, 290, 335]):
        if h < edge:
            return names[i]
    return names[0]


def describe(j, lang):
    """The trip as plain facts for the model. Station names are given with their hint so the model
    can tell stops apart, but it is told never to write them."""
    out = [f"departure {hhmm(j.get('dep'))}, arrival {hhmm(j.get('arr'))}, "
           f"{minutes(j.get('duration'))} minutes, {dist(j.get('distance'))}, {j.get('transfers', 0)} change(s)."]
    for leg in j.get("legs", [])[:20]:
        kind = leg.get("kind")
        if kind == "transit":
            line = leg.get("line") or {}
            out.append(f"- {hhmm(leg.get('dep'))} ride {leg.get('modeKey', 'transit')}" + (f" line {line['code']}" if line.get('code') else "")
                       + (f" ({colour_name(line.get('color'), lang)})" if colour_name(line.get('color'), lang) else "")
                       + f", {minutes(leg.get('duration'))} min, {dist(leg.get('distance'))}:")
            for s in (leg.get("stops") or [])[:30]:
                t = hhmm(s.get("dep") or s.get("arr"))
                d = s.get("dist") or 0
                hop = f", {dist(d)} from previous stop" + (", a long hop" if d > 1800 else "") if d else ""
                out.append(f"    {t} a stop, if named at all: {hint(s.get('name', ''), lang)}{hop}")
        else:
            word = {"transfer": "change of platform", "wait": "wait on the platform"}.get(kind, leg.get("mode") or "walk")
            out.append(f"- {hhmm(leg.get('dep'))} {word}, {minutes(leg.get('duration'))} min")
    return "\n".join(out)


def build_prompt(j, lang, style):
    language = "French" if lang == "fr" else "English"
    return (
        f"Write a poem in {language} about this public transport journey.\n\n"
        f"{STYLE_GUIDE.get(style, STYLE_GUIDE['contemporary'])}\n\n{POETICS}\n\n"
        "Rules:\n"
        f"- Every word in {language}.\n"
        "- NEVER write a station name. Call a stop only by one of the quoted words given for it, "
        "and not at every stop: most stops are just a time and what happens.\n"
        "- Do not copy the journey description; turn it into images.\n"
        "- Follow the journey in order: leaving, walks, rides, changes, waits, arrival.\n"
        "- 4 to 6 stanzas, 2 to 6 lines each, 15 to 30 lines in total. A blank line between stanzas.\n"
        "- Times only between departure and arrival, in order.\n"
        "- Leading spaces push a line right (up to 12 spaces).\n"
        "- Answer with the poem only, in exactly this shape, nothing before or after:\n"
        "TITLE: <one invented word, 4-9 letters, lowercase, not a real word, not a station name>\n\n"
        f"{hhmm(j.get('dep'))} first line of the first stanza\n"
        "      a line drifting right, no time\n\n"
        f"{hhmm(j.get('arr')) or hhmm(j.get('dep'))} first line of the next stanza\n"
        "...\n\n"
        f"Journey:\n{describe(j, lang)}\n\n"
        + ("Écris tout le poème en français, chaque mot, chaque ligne. Aucun mot anglais."
           if lang == "fr" else "Write the whole poem in English.")
    )


# ---------- model ----------

def name_words(j):
    words = set()
    names = [j.get("from", ""), j.get("to", "")] + [(j.get("ends") or {}).get(k, "") for k in ("from", "to")]
    for leg in j.get("legs", []):
        names += [s.get("name", "") for s in leg.get("stops") or []]
    for n in names:
        for w in re.split(r"[^a-z]+", plain(n or "")):
            if len(w) >= 4 and w not in {"gare", "place", "porte", "pont", "saint", "sainte", "station", "line", "ligne"}:
                words.add(w)
    return words


def scrub(text, forbidden):
    """Small models leak names: replace any station word with its initial and a dash."""
    def repl(m):
        return m.group(0)[0].lower() + "—" if plain(m.group(0)) in forbidden else m.group(0)
    return re.sub(r"[^\W\d_]+", repl, text)


LINE = re.compile(r"^(\s*)(?:\*\*)?(\d{1,2}[:h]\d{2})?(?:\*\*)?\s*(.*?)\s*$")


def parse(text):
    """Read the model's plain-text poem: TITLE line, stanzas split by blank lines,
    an optional leading HH:MM time, leading spaces as indent."""
    text = re.sub(r"^```\w*|```$", "", text.strip(), flags=re.M).strip("\n")
    title, stanzas, cur, pending = "", [], [], ""
    for raw in text.splitlines():
        raw = raw.replace("\t", "    ").rstrip()
        m = re.match(r"^\s*(?:\*\*|#+\s*)?(?:title|titre)\s*:?\s*(?:\*\*)?\s*(.*)$", raw, re.I)
        if m and not title and not stanzas and not cur:
            title = m.group(1).strip(" *#\"'")
            continue
        if not raw.strip():
            if cur:
                stanzas.append({"lines": cur})
                cur = []
            continue
        raw = re.sub(r"^(\s*)HH\s*:\s*(MM|\d{2})\b\s*", r"\1", raw)  # the example's placeholder, copied
        lead, t, body = LINE.match(raw).groups()
        body = re.sub(r"^[—–\-:|]+\s*", "", body.strip("*_ "))
        t = (t or "").replace("h", ":")
        if not body:
            pending = t or pending  # a time alone on its line belongs to the next line
            continue
        if re.match(r"^(a stop|stop\b|un arrêt)", body, re.I) and "call it" in body.lower():
            continue  # the journey description copied back
        t = t or pending
        pending = ""
        cur.append({"time": t.zfill(5) if t else "", "text": body, "indent": min(6, len(lead) / 2)})
    if cur:
        stanzas.append({"lines": cur})
    # No TITLE line: a lone first word (often written "<word>") is the title.
    if not title and stanzas:
        first = stanzas[0]["lines"][0]
        word = first["text"].strip("<>*#\"' .")
        if not first["time"] and re.fullmatch(r"[^\W\d_]{3,14}", word):
            title = word
            stanzas[0]["lines"].pop(0)
            if not stanzas[0]["lines"]:
                stanzas.pop(0)
    title = title.strip("<>*#\"' ")
    # The model often indents everything by the same amount: only the differences mean something.
    base = min((l["indent"] for st in stanzas for l in st["lines"]), default=0)
    for st in stanzas:
        for l in st["lines"]:
            l["indent"] -= base
    return {"title": title, "stanzas": stanzas}


def clean(poem, j):
    forbidden = name_words(j)
    stanzas = []
    for st in (poem.get("stanzas") or [])[:10]:
        lines = []
        for ln in (st.get("lines") or [])[:12]:
            text = str(ln.get("text", "")).strip()
            # Bits of the journey description copied back ("650m near", "g— . 470m usual").
            text = re.sub(r"\s*[.,]?\s*\d+[.,]?\d*\s*k?m\s+(near|usual|far)\b\.?", "", text, flags=re.I)
            text = re.sub(r"\s*#(none|[0-9a-f]{3,8})\b", "", text, flags=re.I).strip()  # colour codes
            text = re.sub(r"\s*,\s*([.;:!?])", r"\1", text)
            text = scrub(text, forbidden)[:160]
            if not text:
                continue
            t = str(ln.get("time", "")).strip()
            try:
                indent = max(0.0, min(6.0, float(ln.get("indent") or 0)))
            except (TypeError, ValueError):
                indent = 0.0
            lines.append({"time": t if re.fullmatch(r"\d{2}:\d{2}", t) else "", "text": text, "indent": indent})
        if lines:
            stanzas.append({"lines": lines})
    if not stanzas:
        raise ValueError("the model returned no lines")
    title = scrub(re.sub(r"[^\w\- ]", "", str(poem.get("title", ""))).strip().lower(), forbidden)[:30] or "untitled"
    return {"title": title, "stanzas": stanzas, "model": MODEL}


def chat(key, system, prompt, fmt=None, num_predict=900, attempt=0, model=None, temperature=0.9):
    """One call to the local model, cached by key and seeded by it (same input → same answer)."""
    if key in _cache:
        _cache.move_to_end(key)
        return _cache[key]
    body = {
        "model": model or MODEL,
        "stream": False,
        # No system message keeps the model's own (dreamlike-poet carries the site's poetics in it).
        "messages": ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": prompt}],
        "options": {"temperature": temperature, "top_p": 0.95, "seed": (int(key[:8], 16) + attempt) & 0x7FFFFFFF, "num_predict": num_predict, "num_ctx": 8192},
        "keep_alive": "30m",
    }
    if fmt:
        body["format"] = fmt
    req = urllib.request.Request(OLLAMA_URL + "/api/chat", data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"})
    with _model_lock:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as res:
            return json.load(res)["message"]["content"]


def remember(key, value):
    _cache[key] = value
    if len(_cache) > _CACHE_MAX:
        _cache.popitem(last=False)
    return value


def cache_key(*parts):
    return hashlib.sha256(json.dumps([*parts, MODEL], sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def ask_model(j, lang, style, variation):
    global _poet_missing
    key = cache_key("poem", j, lang, style, variation, POET)
    if key in _cache:
        return _cache[key]
    prompt = build_prompt(j, lang, style)
    text, used = None, POET
    if not _poet_missing:
        try:
            text = chat(key, None, prompt, model=POET, temperature=1.0)
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            _poet_missing = True  # not created yet (run the installer): use the base model
            print(f"model {POET} not found in Ollama, poems use {MODEL}")
    if text is None:
        used = MODEL
        text = chat(key, "You are a poet who writes short experimental poems about commutes. "
                         "You answer only with the poem, in the requested shape.", prompt)
    poem = clean(parse(text), j)
    poem["model"] = used
    return remember(key, poem)


# ---------- postcard design ----------
# The model designs a hand-drawn data postcard, in the spirit of hand-drawn data-visualisation postcards:
# it picks which piece of data each visual property encodes, and writes the note on the back.
# The page draws it from the real trip data, so every mark stays true.

CARD_CHOICES = {
    "shape": ["kind", "ride", "position"],      # what a stop's outline encodes
    "size": ["distance", "letters", "minutes"],  # what a stop's size encodes
    "ticks": ["minutes", "words", "none"],       # little strokes around a stop
    "fill": ["hatch", "cross", "stipple", "wash"],
    "layout": ["grid", "meander", "wave", "spiral"],
    "paper": ["cream", "blue", "kraft", "mint", "pink", "grey", "yellow", "lilac"],
    "hand": ["steady", "shaky"],
    "border": ["none", "stamp", "double", "corners"],
}

CARD_SCHEMA = {
    "type": "object",
    "properties": {**{k: {"type": "string", "enum": v} for k, v in CARD_CHOICES.items()},
                   "title": {"type": "string"}, "note": {"type": "string"}},
    "required": list(CARD_CHOICES) + ["title", "note"],
}


def card_prompt(j, lang):
    language = "French" if lang == "fr" else "English"
    return (
        "Design a hand-drawn data postcard about this public transport journey, in the spirit of "
        "slow, personal, hand-drawn data visualisation: every mark encodes a real piece of data, "
        "and the back of the card carries a handwritten legend and a short note.\n\n"
        "One mark is drawn per stop; walks are footprints, changes are waves, waits are little circles, "
        "long hops are dotted tracks. Choose the encoding that reveals the most about THIS trip:\n"
        "- shape: what a stop's outline means. kind = the kind of name (saint, station, square, bridge, gate, town hall); "
        "ride = each ride gets its own shape; position = boarding, middle and alighting stops differ.\n"
        "- size: distance = metres from the previous stop (good when hops vary); letters = length of the name; "
        "minutes = minutes since the previous stop.\n"
        "- ticks (strokes around a stop): minutes since the previous stop, words in the name, or none.\n"
        "- fill (colour-pencil technique): hatch, cross (cross-hatching), stipple (dots), wash (watercolour).\n"
        "- layout: grid, meander (rows that turn back), wave, spiral.\n"
        "- paper: cream, blue, kraft, mint, pink, grey, yellow, lilac. Match the hour and the mood.\n"
        "- hand: steady or shaky. border: none, stamp (perforations), double, corners.\n"
        f"- title: 1 to 3 words in {language}, lowercase, for the front of the card.\n"
        f"- note: the message on the back, in {language}, 2 or 3 short sentences, under 45 words in all, first person, concrete, "
        "addressed to a friend (\"dear …\" is not needed), about noticing this trip through data. "
        "Never write a station name.\n\n"
        f"Journey:\n{describe(j, lang)}\n"
    )


def ask_card(j, lang, variation):
    key = cache_key("card", j, lang, variation)
    if key in _cache:
        return _cache[key]
    raw = None
    for attempt in range(2):  # a small model sometimes breaks its JSON: one more try with another seed
        try:
            raw = json.loads(chat(key, "You design hand-drawn data postcards. You answer only with the requested JSON.",
                                  card_prompt(j, lang), fmt=CARD_SCHEMA, num_predict=600, attempt=attempt))
            break
        except json.JSONDecodeError:
            if attempt:
                raise
    forbidden = name_words(j)
    design = {k: raw.get(k) if raw.get(k) in v else v[0] for k, v in CARD_CHOICES.items()}
    design["title"] = scrub(re.sub(r"[^\w\-' ]", "", str(raw.get("title", ""))).strip().lower(), forbidden)[:40]
    note = scrub(re.sub(r"\s+", " ", str(raw.get("note", ""))).strip(), forbidden)
    design["note"] = note[:320]
    if not design["note"]:
        raise ValueError("the model wrote no note")
    design["model"] = MODEL
    return remember(key, design)


# ---------- HTTP ----------

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def _json(self, code, obj):
        raw = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def _allowed(self):
        """Serve only the site's own files: no dotfiles (.git, .claude), no server source."""
        path = self.path.split("?", 1)[0]
        if path in ("", "/"):
            path = "/index.html"
        parts = [p for p in path.split("/") if p]
        if any(p.startswith(".") for p in parts) or os.path.splitext(path)[1].lower() not in STATIC_EXT:
            return False
        self.path = path
        return True

    def do_GET(self):
        if self.path.split("?", 1)[0] == "/api/health":
            return self._json(200, {"model": MODEL, "poet": MODEL if _poet_missing else POET})
        return super().do_GET() if self._allowed() else self.send_error(404)

    def do_HEAD(self):
        return super().do_HEAD() if self._allowed() else self.send_error(404)

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        if path not in ("/api/poem", "/api/card"):
            return self.send_error(404)
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0 or length > MAX_BODY:
                return self._json(413, {"error": "request too large"})
            req = json.loads(self.rfile.read(length))
            j = req["journey"]
            if not isinstance(j, dict) or not isinstance(j.get("legs"), list):
                raise ValueError("bad journey")
            lang = "fr" if req.get("lang") == "fr" else "en"
            style = "abstract" if req.get("style") == "abstract" else "contemporary"
            variation = int(req.get("variation") or 0)
        except (ValueError, KeyError, TypeError, json.JSONDecodeError):
            return self._json(400, {"error": "bad request"})
        try:
            if path == "/api/card":
                return self._json(200, ask_card(j, lang, variation))
            return self._json(200, ask_model(j, lang, style, variation))
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            self.log_message("model unreachable: %s", e)
            return self._json(503, {"error": "model unavailable"})
        except (ValueError, KeyError, json.JSONDecodeError) as e:
            self.log_message("model output unusable: %s", e)
            return self._json(502, {"error": "model output unusable"})


if __name__ == "__main__":
    print(f"Dreamlike Transportation on http://{HOST}:{PORT}  (poems {POET}, cards {MODEL}, via {OLLAMA_URL})")
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
