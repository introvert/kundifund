/* Four objects, each one surface described by fine lines.
 *
 *   sphere   the whole fund: random points joined by arcs
 *   fibres   AI: a Hopf torus. Every line is a true circle, and every circle is
 *            linked with every other one
 *   helix    biotech: two strands and the pairs between them
 *   gyroid   technology: a surface that divides a cube into two equal halves
 *            without a single straight line, cut into level layers
 *
 * Each is { film, lines, dots }, about 1 unit in radius:
 *   film    triangles, as position and normal
 *   lines   segments, as start, end, and when they appear on loading (0 to 1)
 *   dots    a function of time that gives the points that travel on the object */
const Shapes = (() => {
  const TAU = Math.PI * 2;
  let seed = 29;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); };
  const range = (n, make) => Array.from({ length: n }, (_, i) => make(i));

  // A film over the surface at(u, v), with u and v from 0 to 1
  function skin(at, nu, nv, film) {
    const corner = (i, j) => {
      const u = i / nu, v = j / nv, d = 1e-3, p = at(u, v);
      return [...p, ...unit(cross(sub(at(u + d, v), at(u - d, v)), sub(at(u, v + d), at(u, v - d))))];
    };
    const grid = range(nu + 1, i => range(nv + 1, j => corner(i, j)));
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = grid[i][j], b = grid[i + 1][j], c = grid[i][j + 1], d = grid[i + 1][j + 1];
      film.push(...a, ...b, ...c, ...b, ...d, ...c);
    }
  }

  // A line along at(t), with t from 0 to 1
  function curve(at, steps, start, lines) {
    let a = at(0);
    for (let i = 1; i <= steps; i++) {
      const b = at(i / steps);
      lines.push(...a, ...b, start + i / steps * .5);
      a = b;
    }
  }

  const shape = (film, lines, dots) => ({ film: new Float32Array(film), lines: new Float32Array(lines), dots });

  function sphere() {
    // Random, but never crowded: of a few candidates, keep the one with most room
    const points = [], film = [], lines = [], count = 90;
    while (points.length < count) {
      const tries = range(8, () => {
        const y = random() * 2 - 1, a = random() * TAU, r = Math.sqrt(1 - y * y), p = [r * Math.cos(a), y, r * Math.sin(a)];
        return [p, Math.min(9, ...points.map(q => Math.hypot(...sub(p, q))))];
      });
      points.push(tries.reduce((a, b) => b[1] > a[1] ? b : a)[0]);
    }
    // Three points are neighbours if every other point lies on one side of them
    const pairs = new Map();
    for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) for (let k = j + 1; k < count; k++) {
      const n = cross(sub(points[j], points[i]), sub(points[k], points[i])), d = dot(n, points[i]), s = Math.sign(d);
      if (points.every((p, m) => m === i || m === j || m === k || (dot(n, p) - d) * s < 0)) for (const [a, b] of [[i, j], [j, k], [i, k]]) pairs.set(a * 999 + b, [a, b]);
    }
    for (const [a, b] of pairs.values()) curve(t => unit(mix(points[a], points[b], t)), 8, random() * .5, lines);
    skin((u, v) => [Math.sin(v * Math.PI) * Math.cos(u * TAU), Math.cos(v * Math.PI), Math.sin(v * Math.PI) * Math.sin(u * TAU)], 72, 36, film);
    return shape(film, lines, () => points);
  }

  function fibres() {
    // u picks a circle, v runs along it
    const at = (u, v) => {
      const tilt = .58 + .13 * Math.sin(u * TAU * 5), a = v * TAU, b = a + u * TAU;
      const x = Math.cos(tilt) * Math.cos(a), z = Math.cos(tilt) * Math.sin(a), y = Math.sin(tilt) * Math.cos(b), w = 1 - Math.sin(tilt) * Math.sin(b);
      return [x / w * .54, y / w * .54, z / w * .54];
    };
    const film = [], lines = [], count = 80;
    skin(at, 160, 72, film);
    for (let i = 0; i < count; i++) curve(t => at(i / count, t), 96, i / count * .5, lines);
    const seats = range(40, i => [Math.floor(random() * count) / count, random(), .006 + random() * .012]);
    return shape(film, lines, time => seats.map(([u, v, pace]) => at(u, v + time * pace)));
  }

  function helix() {
    const height = 2.2, radius = .56, film = [], lines = [], pairs = 40;
    // side 0 and 1 are the strands, set closer on one side than on the other; w is across the strand
    const strand = (side, t, w = 0) => {
      const a = (t * 1.6 + side * .39) * TAU;
      return [radius * Math.cos(a), (.5 - t) * height + w * .1, radius * Math.sin(a)];
    };
    for (const side of [0, 1]) {
      skin((u, v) => strand(side, u, v * 2 - 1), 140, 3, film);
      for (let i = 0; i < 5; i++) curve(t => strand(side, t, i / 2 - 1), 140, i * .1, lines);
    }
    for (let i = 0; i <= pairs; i++) curve(t => mix(strand(0, i / pairs), strand(1, i / pairs), t), 1, i / pairs * .5, lines);
    skin((u, v) => mix(strand(0, u), strand(1, u), v), 140, 6, film);
    const seats = range(44, i => [i % 2, random(), .004 + random() * .006]);
    return shape(film, lines, time => seats.map(([side, t, pace]) => strand(side, (t + time * pace) % 1)));
  }

  function gyroid() {
    const s = .74, k = Math.PI / s, film = [], lines = [], n = 30, m = 44, layers = 22;
    const { sin, cos } = Math;
    const value = ([x, y, z]) => sin(k * x) * cos(k * y) + sin(k * y) * cos(k * z) + sin(k * z) * cos(k * x);
    const normal = ([x, y, z]) => unit([
      cos(k * x) * cos(k * y) - sin(k * z) * sin(k * x),
      cos(k * y) * cos(k * z) - sin(k * x) * sin(k * y),
      cos(k * z) * cos(k * x) - sin(k * y) * sin(k * z)]);
    const zero = (a, b) => mix(a[0], b[0], a[1] / (a[1] - b[1]));
    const sample = p => [p, value(p)];

    // The surface: the cube in small cells, each cell in six tetrahedra, each cut where the value is zero
    const paths = [[1, 3], [1, 5], [2, 3], [2, 6], [4, 5], [4, 6]];
    const at = i => (i / n * 2 - 1) * s;
    for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) {
      const c = range(8, i => sample([at(x + (i & 1)), at(y + (i >> 1 & 1)), at(z + (i >> 2))]));
      if (c.every(q => q[1] > 0) || c.every(q => q[1] <= 0)) continue;
      for (const [i, j] of paths) {
        const four = [c[0], c[i], c[j], c[7]], up = four.filter(q => q[1] > 0), down = four.filter(q => q[1] <= 0);
        if (!up.length || !down.length) continue;
        const cut = up.length === 2 ? [zero(up[0], down[0]), zero(up[0], down[1]), zero(up[1], down[0]), zero(up[1], down[1])]
          : up.length === 1 ? down.map(q => zero(up[0], q)) : up.map(q => zero(q, down[0]));
        for (const p of cut.length === 4 ? [cut[0], cut[1], cut[2], cut[1], cut[3], cut[2]] : cut) film.push(...p, ...normal(p));
      }
    }

    // Its outline on a flat square: place(a, b) puts the square in space
    const outline = (place, start) => {
      for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) {
        const c = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => sample(place(((i + a) / m * 2 - 1) * s, ((j + b) / m * 2 - 1) * s)));
        const cuts = c.flatMap((q, e) => { const r = c[(e + 1) % 4]; return q[1] > 0 !== r[1] > 0 ? [zero(q, r)] : []; });
        for (let e = 0; e + 1 < cuts.length; e += 2) lines.push(...cuts[e], ...cuts[e + 1], start + random() * .1);
      }
    };
    for (let i = 0; i <= layers; i++) outline((a, b) => [a, (1 - i / layers * 2) * s, b], i / layers * .8);
    for (const side of [-s, s]) { outline((a, b) => [side, a, b], .8); outline((a, b) => [a, b, side], .8); }
    const own = lines.length / 7;
    // The edges of the cube it divides
    for (const u of [-s, s]) for (const v of [-s, s]) for (let axis = 0; axis < 3; axis++) {
      curve(t => { const p = [u, u, u]; p[axis] = (t * 2 - 1) * s; p[(axis + 2) % 3] = v; return p; }, 1, .4, lines);
    }
    const seats = range(44, () => { const i = Math.floor(random() * own) * 7; return lines.slice(i, i + 3); });
    return shape(film, lines, () => seats);
  }

  return [sphere(), fibres(), helix(), gyroid()];
})();
