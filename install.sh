#!/usr/bin/env bash
# Dreamlike Transportation — installer for Linux and macOS.
#
# Sets up everything the site needs on a new machine:
#   1. checks Python 3 (installs it with the system package manager if missing)
#   2. installs Ollama if missing, and makes sure it is running
#   3. downloads the poem model, unless it is already on this computer
#   4. on Linux with systemd: installs and starts a service that runs server.py at boot
#   5. checks that the site answers, loads the models and checks that they are on the GPU
#
# Usage:   ./install.sh [--no-service]
# Settings (environment variables, all optional):
#   POEM_MODEL (gemma3:4b)  HOST (0.0.0.0)  PORT (8765)  OLLAMA_URL (http://localhost:11434)  POEM_TIMEOUT (90)
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
POEM_MODEL="${POEM_MODEL:-gemma3:4b}"
HOST="${HOST:-0.0.0.0}"
PORT="${PORT:-8765}"
OLLAMA_URL="${OLLAMA_URL:-http://localhost:11434}"
POEM_TIMEOUT="${POEM_TIMEOUT:-90}"
SERVICE=1
for arg in "$@"; do
  case "$arg" in
    --no-service) SERVICE=0 ;;
    -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

step() { printf '\n==> %s\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }
SUDO=""; [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null && SUDO="sudo"

# ---------- 1. Python ----------
step "Python 3"
if ! command -v python3 >/dev/null; then
  if command -v apt-get >/dev/null; then $SUDO apt-get update && $SUDO apt-get install -y python3
  elif command -v dnf >/dev/null; then $SUDO dnf install -y python3
  elif command -v pacman >/dev/null; then $SUDO pacman -Sy --noconfirm python
  elif command -v brew >/dev/null; then brew install python
  else die "Python 3 not found and no known package manager. Install Python 3.8+ and run again."; fi
fi
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' || die "Python 3.8 or newer is needed."
python3 --version

command -v curl >/dev/null || die "curl is needed (install it with your package manager)."

# ---------- 2. Ollama ----------
step "Ollama"
ollama_up() { curl -fsS -m 3 "$OLLAMA_URL/api/tags" >/dev/null 2>&1; }
if ! command -v ollama >/dev/null; then
  if [ "$(uname)" = "Darwin" ]; then
    command -v brew >/dev/null || die "Install Ollama from https://ollama.com/download and run again."
    brew install ollama
  else
    # Official Ollama installer (also sets up its own systemd service and GPU drivers support).
    curl -fsSL https://ollama.com/install.sh | sh
  fi
fi
ollama --version || true
if ! ollama_up; then
  if command -v systemctl >/dev/null && systemctl list-unit-files ollama.service >/dev/null 2>&1; then
    $SUDO systemctl enable --now ollama
  elif [ "$(uname)" = "Darwin" ] && command -v brew >/dev/null; then
    brew services start ollama
  else
    nohup ollama serve >"$APP_DIR/ollama.log" 2>&1 &
  fi
  for _ in $(seq 1 30); do ollama_up && break; sleep 1; done
fi
ollama_up || die "Ollama does not answer at $OLLAMA_URL."
echo "Ollama is running at $OLLAMA_URL"

# ---------- 3. Model ----------
step "Model $POEM_MODEL"
# Succeeds if Ollama already has the model.
has_model() { curl -fsS -m 10 "$OLLAMA_URL/api/show" -d "{\"model\":\"$1\"}" >/dev/null 2>&1; }
if has_model "$POEM_MODEL"; then
  echo "$POEM_MODEL is already on this computer: no download. (To update it: ollama pull $POEM_MODEL)"
else
  echo "$POEM_MODEL is not on this computer: downloading it (several GB)."
  OLLAMA_HOST="$OLLAMA_URL" ollama pull "$POEM_MODEL"
fi
# The poem model: the base model with the site's voice (poet.Modelfile, built by tools/build-poet.js).
# Always rebuilt, even if present: it takes a second, downloads nothing, and follows poet.Modelfile and POEM_MODEL.
POET_MODEL="${POET_MODEL:-dreamlike-poet}"
if has_model "$POET_MODEL"; then echo "$POET_MODEL is already on this computer: updating it from $POEM_MODEL."
else echo "Creating $POET_MODEL from $POEM_MODEL."; fi
sed "s|^FROM .*|FROM $POEM_MODEL|" "$APP_DIR/poet.Modelfile" > "$APP_DIR/.poet.Modelfile"
OLLAMA_HOST="$OLLAMA_URL" ollama create "$POET_MODEL" -f "$APP_DIR/.poet.Modelfile"
rm -f "$APP_DIR/.poet.Modelfile"

# ---------- 4. Service ----------
if [ "$SERVICE" -eq 1 ] && [ "$(uname)" = "Linux" ] && command -v systemctl >/dev/null; then
  step "Service dreamlike-transportation"
  RUN_USER="${SUDO_USER:-$(id -un)}"
  $SUDO tee /etc/systemd/system/dreamlike-transportation.service >/dev/null <<EOF
[Unit]
Description=Dreamlike Transportation (poem server)
After=network-online.target ollama.service
Wants=ollama.service

[Service]
User=$RUN_USER
WorkingDirectory=$APP_DIR
Environment=HOST=$HOST
Environment=PORT=$PORT
Environment=OLLAMA_URL=$OLLAMA_URL
Environment=POEM_MODEL=$POEM_MODEL
Environment=POET_MODEL=$POET_MODEL
Environment=POEM_TIMEOUT=$POEM_TIMEOUT
ExecStart=$(command -v python3) $APP_DIR/server.py
Restart=on-failure

[Install]
WantedBy=multi-user.target
EOF
  $SUDO systemctl daemon-reload
  $SUDO systemctl enable dreamlike-transportation
  $SUDO systemctl restart dreamlike-transportation
else
  step "Starting the server"
  if [ "$SERVICE" -eq 1 ]; then echo "(no systemd here: starting it in the background instead)"; fi
  HOST="$HOST" PORT="$PORT" OLLAMA_URL="$OLLAMA_URL" POEM_MODEL="$POEM_MODEL" POET_MODEL="$POET_MODEL" POEM_TIMEOUT="$POEM_TIMEOUT" \
    nohup python3 "$APP_DIR/server.py" >"$APP_DIR/server.log" 2>&1 &
  echo "Log: $APP_DIR/server.log"
fi

# ---------- 5. Check ----------
step "Check"
for _ in $(seq 1 15); do curl -fsS -m 3 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break; sleep 1; done
curl -fsS -m 3 "http://127.0.0.1:$PORT/api/health" >/dev/null || die "The server does not answer on port $PORT."
echo "The server answers on port $PORT."

step "Loading the models on the GPU"
# Load a model (keep_alive 30m) or unload it (0). num_ctx is the one server.py uses: another would load it differently.
load_model() {
  curl -fsS -m 300 "$OLLAMA_URL/api/generate" \
    -d "{\"model\":\"$1\",\"stream\":false,\"keep_alive\":\"$2\",\"options\":{\"num_ctx\":8192}}" >/dev/null 2>&1
}
# Percentage of a loaded model that is in GPU memory (nothing if unknown). The poet and its base
# share their weights, so Ollama may list them once, under either name.
gpu_percent() {
  curl -fsS -m 10 "$OLLAMA_URL/api/ps" 2>/dev/null | python3 -c '
import json, sys
full = lambda n: n if ":" in n.rsplit("/", 1)[-1] else n + ":latest"
loaded = {m["name"]: m for m in json.load(sys.stdin).get("models") or []}
for m in filter(None, (loaded.get(full(n)) for n in sys.argv[1:])):
    if m.get("size"):
        print(100 * m.get("size_vram", 0) // m["size"])
        break
' "$@" 2>/dev/null || true
}
# Ollama uses the GPU by itself. A model loaded while the GPU was busy stays partly on the
# processor though, so if one is not fully on the GPU, unload it and load it once more.
gpu_check() {
  local model="$1" other="$2" pct
  if ! load_model "$model" 30m; then
    echo "Warning: $model did not load; the built-in generators are used until it does."; return
  fi
  pct="$(gpu_percent "$model" "$other")"
  if [ -n "$pct" ] && [ "$pct" -lt 100 ]; then
    echo "$model is $pct% on the GPU: loading it again..."
    load_model "$other" 0 || true
    load_model "$model" 0 || true
    sleep 2
    load_model "$model" 30m || true
    pct="$(gpu_percent "$model" "$other")"
  fi
  case "$pct" in
    "") echo "Warning: could not tell where $model runs (see: ollama ps)." ;;
    100) echo "$model: 100% on the GPU." ;;
    0) echo "Warning: $model runs on the processor, which is slow. If this computer has a GPU, update its driver, restart Ollama and run this again." ;;
    *) echo "Warning: only $pct% of $model fits on the GPU, so it is slower. Close programs that use the GPU, or choose a smaller POEM_MODEL." ;;
  esac
}
gpu_check "$POEM_MODEL" "$POET_MODEL"
gpu_check "$POET_MODEL" "$POEM_MODEL"

ADDR="$HOST"
if [ "$HOST" = "0.0.0.0" ]; then ADDR="$(hostname -I 2>/dev/null | awk '{print $1}')"; ADDR="${ADDR:-localhost}"; fi
printf '\nDone. Dreamlike Transportation runs on http://%s:%s (model %s).\n' "$ADDR" "$PORT" "$POEM_MODEL"
