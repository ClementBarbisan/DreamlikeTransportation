# Dreamlike Transportation

Plan a public-transport journey and get a poem written from it, with a hand-drawn postcard.

Choose two places and a departure time. The page finds up to six journeys; pick one to read
its poem. Every stop, time and distance along the way shapes the text, but station names
never appear in it: they are only hinted at.

- Poems in English or French, in two styles: contemporary or abstract.
- A postcard for each poem, downloadable as PNG.
- Copy the poem, or have the browser read it aloud.

## Running it

It is a static site: no build step, no dependencies, no API key. Open `index.html` in a
browser, or serve the folder:

```
python -m http.server 8765
```

Then open http://localhost:8765. (Use `python3` if `python` is not found.)

The browser needs internet access, to look up places and journeys. To put the site online,
upload the files to any static host.

## How it works

1. The browser asks [Transitous](https://transitous.org) for places, journeys and timetables.
   It is a free community service, so keep usage light.
2. The poem is composed in the browser, by rules rather than by an AI model. The trip itself is
   the seed: the same journey at the same time always gives the same poem.
3. The postcard is drawn from the poem, one hand-drawn mark per line. Its paper, layout and
   border come from the names of the stations.

The two styles read the trip differently:

- **Contemporary**: lowercase, present tense, everyday things and timestamps. Lines drift
  further right after a long hop between stops.
- **Abstract**: cut-up words, permutations and erasures, scattered across the page.

The comment at the top of each script lists its rules in detail.

## Files

| File                                | Role                                              |
| ----------------------------------- | ------------------------------------------------- |
| `index.html`, `style.css`           | The page                                          |
| `app.js`                            | Place search, journeys, display                   |
| `contemporary.js`, `abstract.js`    | Poem generators, one per style                    |
| `postcard.js`                       | Draws the postcard                                |
| `names.js`                          | What the generators read from a station name      |

## Credits

Routing by [Transitous](https://transitous.org), built on open timetables from transit agencies.
Place data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
