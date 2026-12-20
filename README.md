# Dreamlike_transportation

Plan a public-transport journey and get a poem written from it.

## Installing on a new machine

Poems are written on the server by a local open model, through [Ollama](https://ollama.com).
The installers set up everything: Python if missing, Ollama, the model, a service that
starts the server automatically, and a final check.

Linux / macOS:

```
./install.sh                # add --no-service to skip the systemd service
```

Windows (PowerShell):

```
powershell -ExecutionPolicy Bypass -File install.ps1      # add -NoService to skip the logon task
```

By default the server listens on all addresses (`0.0.0.0`), port 8765. Settings can be
changed with the environment variables below (`install.sh`) or parameters
(`install.ps1 -Model gemma3:12b -Port 8080 -BindHost 127.0.0.1`).

On Linux the server runs as the `dreamlike-transportation` systemd service
(`sudo systemctl status dreamlike-transportation`). On Windows it runs from
`run-server.cmd`, started at logon by the scheduled task "Dreamlike Transportation".

## Running it by hand

1. Install Ollama and pull a model:

   ```
   ollama pull gemma3:4b
   ```

2. Start the server (Python 3, standard library only):

   ```
   python server.py
   ```

3. Open http://localhost:8765.

Poems come from `dreamlike-poet`: `gemma3:4b` with the site's poetics (fields of metaphor,
images, devices) in its system prompt, written in [poet.Modelfile](poet.Modelfile). After editing it:

```
ollama create dreamlike-poet -f poet.Modelfile
```

(the installers do this; if `dreamlike-poet` is missing, the server falls back to `gemma3:4b`).

The same model also designs the postcard, in the manner of hand-drawn data postcards: it
chooses what each mark's shape, size and strokes encode, the paper, layout, pencil technique
and border, and writes the note on the back. The page then draws one mark per stop from the real
trip data, with a legend on the back that explains the encoding actually used.

If the model is unreachable or answers badly, the page falls back to the built-in
generators (`contemporary.js`, `abstract.js`). Opening `index.html` without the server
also works, with the built-in generators only.

## Settings

Environment variables read by `server.py`:

| Variable       | Default                  | Meaning                                         |
| -------------- | ------------------------ | ----------------------------------------------- |
| `HOST`         | `127.0.0.1`              | Address to listen on (`0.0.0.0` on a server)    |
| `PORT`         | `8765`                   | Port                                            |
| `OLLAMA_URL`   | `http://localhost:11434` | Where Ollama runs                               |
| `POEM_MODEL`   | `gemma3:4b`              | Base model: postcards, and the poet's base      |
| `POET_MODEL`   | `dreamlike-poet`         | Model for poems (built from `poet.Modelfile`)   |
| `POEM_TIMEOUT` | `90`                     | Seconds to wait for the model before giving up  |
