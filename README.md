# Kundi Fund

Landing page. Plain HTML, CSS and WebGL2: no build step, no dependencies.

    python3 -m http.server

- `index.html`: text and icons
- `style.css`: layout; text inverts against the ground with `mix-blend-mode`
- `terrain.js`: the landscape. Landforms are the `ai`, `biotech` and `technology` functions; camera positions are in `stops`
- `v2/`: variation with moving planes. `models.js` holds the three constructions, `blueprint.js` draws them, `blueprint.css` sets the grid
- `CNAME`: the domain, read by GitHub Pages

The font is Archivo, under the SIL Open Font License (`fonts/LICENSE`).
