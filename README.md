# Cube Crowd

A small HTML5 puzzle demo. The board is packed with coloured blocks, each a
crowd of little cube people with an arrow on top. Tap a block and its crowd
walks out the way the arrow points, as long as nothing is in the way, then
heads for the bus stop. People climb into a bus of their colour if one is at
the stop; everyone else waits. A full bus drives off and the next one in its
column pulls up. Fill every bus before the waiting area overflows.

**Play:** https://senihyildirim.github.io/cube-crowd/

Three levels: Easy, Medium and Hard.

## Run locally

The game is plain static files with no build step. ES modules do not load from
`file://`, so start the small local server:

```
python serve.py
```

Then open http://localhost:8766.

## Handy URLs

- `?level=1` … `?level=3` starts a level directly.
- `?sim=1` shows how the tuning bots do on each level.

## Tuning levels

Levels are generated from a seed (`src/generator.js`, specs in
`src/levels.js`). To look for other seeds or waiting-area sizes:

```
node tools/tune.mjs hard 50
```

It prints, per seed, the smallest waiting area the level can be won with and
how often a random-tapping bot and a colour-matching bot win.

## Credits

- [three.js](https://threejs.org) (MIT), vendored in `vendor/three`.
- [Fredoka](https://fonts.google.com/specimen/Fredoka) font (OFL), vendored in `vendor/fonts`.

All models are generated in code (`src/models.js`) and all sounds are
synthesized with WebAudio (`src/audio.js`).
