# Dreamlike Transportation

Plan a public-transport journey and get a poem written from it, with a hand-drawn postcard.

Choose two places and a departure time. The page finds up to six journeys; pick one to read
its poem. Every stop, time and distance along the way shapes the text, but station names
never appear in it.

- Poems in English or French, in two styles: contemporary or abstract.
- A postcard for each poem, downloadable as PNG.
- Copy the poem, or have the browser read it aloud.

Poems and postcards are designed by a local open model, through [Ollama](https://ollama.com).
Without the model, the page uses its own built-in generators.

## Installing on a new machine

The installers set up everything: Python (3.8 or newer) if missing, Ollama, the models
(several GB), a service that starts the server automatically, and a final check.

Linux / macOS:

```
./install.sh                # add --no-service to skip the systemd service
```

Windows (PowerShell):

```
powershell -ExecutionPolicy Bypass -File install.ps1      # add -NoService to skip the logon task
```

Then open http://localhost:8765.

Models already on the computer are not downloaded again. At the end, the installers load the
models and say how much of each is on the GPU. Ollama uses the GPU by itself when there is one;
a model too big for its memory runs partly on the processor, and slowly. With 8 GB of GPU memory,
`gemma3:4b` fits entirely and `gemma3:12b` does not.

How the server runs afterwards:

| System  | Runs as                                                                           | Log                                      |
| ------- | --------------------------------------------------------------------------------- | ---------------------------------------- |
| Linux   | systemd service `dreamlike-transportation`                                        | `journalctl -u dreamlike-transportation` |
| macOS   | background process: run `install.sh` again after a reboot                         | `server.log`                             |
| Windows | scheduled task "Dreamlike Transportation", which starts `run-server.cmd` at logon | `server.log`                             |

With `--no-service` / `-NoService` the server is still started, but only until the next reboot.

The installers make the server listen on all addresses (`0.0.0.0`), so other machines on the
network can reach it. It has no login: use `127.0.0.1` to keep it to this machine.
Settings are the [environment variables](#settings) below, or parameters on Windows:

```
HOST=127.0.0.1 PORT=8080 ./install.sh
powershell -ExecutionPolicy Bypass -File install.ps1 -Model gemma3:12b -Port 8080 -BindHost 127.0.0.1
```

On Windows, stop a server that is already running on the same port before reinstalling with new
settings: the installer leaves it running as it is.

## Running it by hand

1. Install Ollama, pull the base model and create the poet from it:

   ```
   ollama pull gemma3:4b
   ollama create dreamlike-poet -f poet.Modelfile
   ```

2. Start the server (Python 3.8+, standard library only, nothing to `pip install`):

   ```
   python server.py
   ```

3. Open http://localhost:8765.

Opening `index.html` without the server also works, with the built-in generators only.
Either way the browser needs internet access, to look up places and journeys.

## How it works

1. The browser asks [Transitous](https://transitous.org) for places and journeys. No API key is
   needed; it is a free community service, so keep usage light.
2. It sends the chosen journey to `server.py`, which asks the model for a poem, then for a postcard
   design. Answers are kept in memory: the same trip gives the same poem until the server restarts.
3. If the model is unreachable or answers badly, the page falls back to the built-in generators.

**Poems** come from `dreamlike-poet`: `gemma3:4b` with the site's poetics (fields of metaphor,
images, devices) in its system prompt, written in [poet.Modelfile](poet.Modelfile). After editing
that file, run `ollama create dreamlike-poet -f poet.Modelfile` again. If you use another base
model, change its `FROM` line first (the installers do this for you).

If `dreamlike-poet` is missing, the server uses the base model instead, until it is restarted.

**Postcards** are designed by the base model, in the manner of hand-drawn data postcards: it chooses
what each mark's shape, size and strokes encode, the paper, layout, pencil technique and border.
The page then draws one mark per stop from the real trip data.

### Files

| File                                | Role                                                        |
| ----------------------------------- | ----------------------------------------------------------- |
| `server.py`                         | Serves the site and talks to Ollama                         |
| `poet.Modelfile`                    | The poet's system prompt and parameters                     |
| `index.html`, `style.css`, `app.js` | The page: place search, journeys, display                   |
| `contemporary.js`, `abstract.js`    | Built-in poem generators, one per style                     |
| `postcard.js`                       | Draws the postcard, designed by the model or from the poem  |
| `names.js`                          | What the generators read from a station name                |
| `install.sh`, `install.ps1`         | Installers                                                  |

### Endpoints

| Endpoint          | Answer                                                    |
| ----------------- | --------------------------------------------------------- |
| `POST /api/poem`  | A poem for a journey                                      |
| `POST /api/card`  | A postcard design for a journey                           |
| `GET /api/health` | The model names in use (does not check that Ollama is up) |

## Settings

Environment variables read by `server.py` and the installers:

| Variable       | Default                  | Meaning                                                           |
| -------------- | ------------------------ | ----------------------------------------------------------------- |
| `HOST`         | `127.0.0.1`              | Address to listen on (the installers default to `0.0.0.0`)        |
| `PORT`         | `8765`                   | Port                                                              |
| `OLLAMA_URL`   | `http://localhost:11434` | Where Ollama runs                                                 |
| `POEM_MODEL`   | `gemma3:4b`              | Base model: postcards, and poems if the poet is missing           |
| `POET_MODEL`   | `dreamlike-poet`         | Model for poems (built from `poet.Modelfile`)                     |
| `POEM_TIMEOUT` | `90`                     | Seconds to wait for the model (the page itself gives up after 100) |

## Troubleshooting

- **"The model is unavailable: showing the built-in poem."** Check that Ollama is running and that
  `ollama list` shows both models, then look at the server log. On a slow machine the model may
  simply be running out of time: try a smaller one.
- **Poems are slow.** Run `ollama ps` just after a poem: `PROCESSOR` should say `100% GPU`. If not,
  close programs that use the GPU, choose a smaller model, or update the GPU driver and restart Ollama.
- **"No journey found."** Transitous may not cover that area or time.
- **Other machines cannot connect.** Check `HOST`, and that the firewall allows the port.

## Credits

Routing by [Transitous](https://transitous.org), built on open timetables from transit agencies.
Place data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
