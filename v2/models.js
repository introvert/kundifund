/* Three abstract constructions made of pure shapes: one shape per part.
 *
 * Each stands on the y axis. A part has an `off` (where it goes when the
 * construction opens), a `spin` (its speed about the y axis) and a `weight`
 * (how strongly it is drawn, 0 to 1). */
const Models = (() => {
  const TAU = Math.PI * 2;
  const LINE = 0, AXIS = 1, FIELD = 2, STRETCH = 3;   // STRETCH lines grow with the gaps between parts
  const OPEN = 1.5;                                   // how much those gaps grow

  const times = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const polar = (r, a, y = 0) => [r * Math.cos(a), y, r * Math.sin(a)];
  const loop = points => points.map((p, i) => [p, points[(i + 1) % points.length]]);
  const ngon = (n, r, turn = 0, y = 0) => loop(times(n, i => polar(r, i / n * TAU + turn, y)));
  const circle = (r, y = 0) => ngon(144, r, 0, y);
  const at = (y, lines) => lines.map(l => l.map(([a, b, c]) => [a, b + y, c]));

  const bake = parts => new Float32Array(parts.flatMap(({ lines, off = 0, spin = 0, kind = LINE, weight = 1 }) =>
    lines.flatMap(([a, b]) => [...a, ...b, off, spin, kind, weight])));

  // AI: a square becomes a circle becomes a point
  function reduction() {
    const layer = (y, lines, spin = 0) => ({ lines: at(y, lines), off: y * OPEN, spin });
    const corner = Math.SQRT2;
    return bake([
      layer(.7, ngon(4, corner, TAU / 8)),
      layer(.35, ngon(4, 1), .25),
      layer(0, circle(1)),
      layer(-.35, ngon(3, .7, -TAU / 4), -.4),
      layer(-.7, circle(.14)),
      { kind: STRETCH, weight: .6, lines: times(4, i => [polar(corner, (i + .5) / 4 * TAU, .7), [0, -.7, 0]]) },
      // Around the plan
      { kind: FIELD, weight: .8, lines: circle(2.6) },
      { kind: FIELD, spin: .3, lines: times(3, i => circle(.09).map(l => l.map(([x, , z]) => { const c = polar(2.6, i / 3 * TAU); return [x + c[0], 0, z + c[2]]; }))).flat() },
      { kind: FIELD, weight: .5, lines: [[[-3.3, 0, 0], [3.3, 0, 0]], [[0, 0, -3.3], [0, 0, 3.3]]] },
    ]);
  }

  // Biotech: a hexagon, a twist, a cell, a ring
  function twist() {
    const sphere = times(3, k => circle(.62).map(l => l.map(([x, , z]) => {
      const a = k / 3 * Math.PI;
      return [x * Math.cos(a), z, x * Math.sin(a)];
    }))).flat();
    return bake([
      { off: 1.15, spin: .4, lines: at(1, ngon(6, .85)) },
      { off: .75, spin: .4, weight: .7, lines: times(16, i => [polar(.85, i / 16 * TAU, -.8), polar(.85, i / 16 * TAU + 2.1, .8)]) },
      { off: .75, spin: .4, lines: [...circle(.85, .8), ...circle(.85, -.8)] },
      { off: -.95, spin: -.5, lines: [...sphere, ...circle(.62)] },
      { off: -1.35, lines: at(-1, [...circle(.85), ...circle(.6)]) },
      { kind: AXIS, weight: .7, lines: [[[0, -2.8, 0], [0, 2.8, 0]]] },
    ]);
  }

  // Technology: five solids and planes on one axis
  function sequence() {
    const r = .68, tips = [[r, 0, 0], [0, 0, r], [-r, 0, 0], [0, 0, -r]];
    return bake([
      { off: 1.7, lines: at(1.2, [...circle(1.15), ...circle(.95)]) },
      { off: 1.0, spin: .5, lines: at(.72, [...ngon(3, .92), ...ngon(3, .92, TAU / 2)]) },
      { off: .15, spin: -.4, lines: [...circle(.6, .55), ...circle(.6, -.25), ...times(8, i => [polar(.6, i / 8 * TAU, .55), polar(.6, i / 8 * TAU, -.25)])] },
      { off: -.75, spin: .6, lines: at(-.62, [...loop(tips), ...tips.flatMap(p => [[p, [0, r, 0]], [p, [0, -r, 0]]])]) },
      { off: -1.7, spin: -.3, lines: at(-1.25, [...circle(.85), ...ngon(4, .85), ...circle(.601)]) },
      { kind: AXIS, weight: .7, lines: [[[0, -3.6, 0], [0, 3.6, 0]]] },
    ]);
  }

  return [reduction, twist, sequence].map(f => f());
})();
