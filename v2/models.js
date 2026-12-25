/* Three abstract constructions, made only of line segments.
 *
 * Each stands on the y axis and is a list of parts. A part has an `off` (where
 * it goes when the construction opens), a `spin` (its speed about the y axis)
 * and a `weight` (how strongly it is drawn, 0 to 1). */
const Models = (() => {
  const TAU = Math.PI * 2;
  const LINE = 0, AXIS = 1, FIELD = 2, STRETCH = 3;   // STRETCH lines grow with the gaps between parts
  const OPEN = 1.5;                                   // how much those gaps grow

  const times = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const polar = (r, a, y = 0) => [r * Math.cos(a), y, r * Math.sin(a)];
  const join = (points, closed) => points.slice(closed ? 0 : 1).map((p, i) => closed ? [p, points[(i + 1) % points.length]] : [points[i], p]);
  const circle = (r, y = 0, n = 96) => join(times(n, i => polar(r, i / n * TAU, y)), true);
  const arc = (r, a, b, y = 0) => join(times(33, i => polar(r, a + (b - a) * i / 32, y)));
  const ticks = (n, r0, r1, y = 0) => times(n, i => {
    const reach = typeof r1 === 'function' ? r1(i) : r1;
    return [polar(r0, i / n * TAU, y), polar(reach, i / n * TAU, y)];
  });
  const ngon = (n, r, turn = 0, y = 0) => join(times(n, i => polar(r, i / n * TAU + turn, y)), true);
  const cross = (x, z, s, y = 0) => [[[x - s, y, z], [x + s, y, z]], [[x, y, z - s], [x, y, z + s]]];
  const at = (y, lines) => lines.map(l => l.map(([a, b, c]) => [a, b + y, c]));
  const random = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;

  const bake = parts => new Float32Array(parts.flatMap(({ lines, off = 0, spin = 0, kind = LINE, weight = 1 }) =>
    lines.flatMap(([a, b]) => [...a, ...b, off, spin, kind, weight])));

  // AI: five layers. Everything that enters at the top leaves through one point.
  function layers() {
    const r = random(11), S = Math.SQRT1_2 * 2;
    const square = ngon(4, S, TAU / 8);
    const cells = (x, z, w, d) => {
      if (d === 0 || (d < 3 && r() < .3)) return [];
      const h = w / 2;
      return [
        [[x - h, 0, z], [x + h, 0, z]], [[x, 0, z - h], [x, 0, z + h]],
        ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([i, j]) => cells(x + i * h / 2, z + j * h / 2, h, d - 1)),
      ];
    };
    const n = 96, step = TAU / 40, shrink = 1 / (Math.cos(step) + Math.sin(step));
    const layer = (y, lines, rest) => ({ lines: at(y, lines), off: y * OPEN, ...rest });
    const grid = times(121, i => [(i % 11 - 5) / 5.6, (Math.floor(i / 11) - 5) / 5.6]);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    return bake([
      layer(.7, [...square, ...grid.flatMap(([x, z]) => cross(x, z, .03))]),
      layer(.35, [...square, ...cells(0, 0, 2, 4)], {}),
      layer(0, square, { weight: .6 }),
      layer(0, [...circle(.97), ...circle(.92), ...ticks(n, .92, .97), ...times(n, i => [polar(.92, i / n * TAU), polar(.92, i * 5 / n * TAU)])], { spin: .5, weight: .8 }),
      layer(-.35, times(15, k => ngon(4, S * shrink ** k, TAU / 8 + step * k)).flat(), { spin: -.35 }),
      layer(-.7, [...square, ...cross(0, 0, 1)], { weight: .6 }),
      layer(-.7, [...circle(.1, 0, 32), ...circle(.18, 0, 48), ...circle(.62), ...ticks(72, .62, i => i % 6 ? .66 : .74)], { spin: 1 }),
      { kind: STRETCH, weight: .4, lines: grid.filter((_, i) => i % 2 === 0).map(([x, z]) => [[x, .7, z], [x * .1, -.7, z * .1]]) },
      { kind: STRETCH, weight: .9, lines: corners.map(([x, z]) => [[x, -.7, z], [x, .7, z]]) },
      // The measured field around the plan
      { kind: FIELD, weight: 1, lines: [...circle(1.7, 0, 160), ...ticks(180, 1.7, i => i % 15 ? i % 5 ? 1.74 : 1.79 : 1.88), ...ticks(24, 1.98, 2.9)] },
      { kind: FIELD, weight: .85, spin: .12, lines: [...circle(2.9, 0, 200), ...ticks(24, 2.9, 3), ...times(12, i => circle(.05, 0, 20).map(l => l.map(([x, , z]) => { const c = polar(2.9, i / 12 * TAU); return [x + c[0], 0, z + c[2]]; }))).flat()] },
      { kind: FIELD, weight: .85, spin: -.2, lines: [arc(2.3, .2, 1.5), arc(2.3, 2.6, 3.4), arc(2.3, 4.1, 5.8), arc(2.45, .9, 2.3), arc(2.45, 3.6, 5.1)].flat() },
      { kind: FIELD, weight: .85, lines: [...cross(0, 0, 3.5), ...corners.map(([x, z]) => [[x, 0, z], [x * 2.05, 0, z * 2.05]])] },
    ]);
  }

  // Biotech: a sleeve of straight lines around a living profile
  function sleeve() {
    const r = random(5), n = 60, H = 1;
    const ruled = s => times(n, i => [polar(.95, i / n * TAU, -H), polar(.95, i / n * TAU + s * 2.25, H)]);
    const profile = t => .36 + .2 * Math.sin(t * 7.2 + .6) + .06 * Math.sin(t * 17);
    // Hexagons that fit inside the disc
    const hexes = times(121, i => {
      const q = i % 11 - 5, k = Math.floor(i / 11) - 5, x = (q + k / 2) * .19, z = k * .1645;
      return Math.hypot(x, z) < .78 ? ngon(6, .0935, TAU / 12).map(l => l.map(([a, , c]) => [a + x, 0, c + z])) : [];
    }).flat();
    return bake([
      { off: 1.3, spin: .5, lines: at(1.12, [...circle(.95), ...circle(.9), ...hexes]) },
      { off: .95, spin: .3, weight: .6, lines: [...ruled(1), ...ruled(-1)] },
      { off: .95, spin: .3, lines: [...circle(.95, H), ...circle(.95, -H)] },
      { off: -.95, spin: -.4, weight: .75, lines: times(41, i => circle(profile(i / 40), (i / 20 - 1) * H, 72)).flat() },
      { off: -.95, spin: -.4, weight: .55, lines: times(12, k => join(times(41, i => polar(profile(i / 40), k / 12 * TAU + i * .05, (i / 20 - 1) * H)))).flat() },
      { off: -1.3, spin: .8, lines: at(-1.12, [...circle(.98), ...circle(.5), ...ticks(180, .54, () => .56 + r() * .36), ...ticks(36, .98, 1.04)]) },
      { kind: AXIS, weight: .8, lines: [[[0, -3, 0], [0, 3, 0]]] },
    ]);
  }

  // Technology: five instruments on one axis
  function instruments() {
    const n = 36, ring = (r, y) => circle(r, y, 120);
    const truss = times(n, i => {
      const a = i / n * TAU, b = (i + .5) / n * TAU, c = (i + 1) / n * TAU;
      return [[polar(1.15, a, .14), polar(1.15, b, -.14)], [polar(1.15, b, -.14), polar(1.15, c, .14)], [polar(1.15, a, .14), polar(1.02, a, .14)]];
    }).flat();
    // Straight blades, each touching the same inner circle
    const iris = times(48, i => {
      const a = i / 48 * TAU, reach = Math.acos(.3 / .92);
      return [polar(.92, a - reach), polar(.92, a + reach * .15)];
    });
    const r = random(23);
    const drum = times(64, i => {
      const a = i / 64 * TAU, out = [];
      for (let y = -.42; y < .4;) {
        const l = .03 + r() * .2, e = Math.min(.42, y + l);
        if (r() < .62) out.push([polar(.62, a, y), polar(.62, a, e)]);
        y = e + .03;
      }
      return out;
    }).flat();
    const f = (1 + Math.sqrt(5)) / 2, k = .62 / Math.hypot(1, f);
    const ico = [[0, 1, f], [0, 1, -f], [0, -1, f], [0, -1, -f]].flatMap(([a, b, c]) => [[a, b, c], [b, c, a], [c, a, b]]).map(v => v.map(x => x * k));
    const near = (list, d) => list.flatMap((p, i) => list.slice(i + 1).filter(q => Math.abs(Math.hypot(...p.map((x, j) => x - q[j])) - d) < 1e-3).map(q => [p, q]));
    const shell = near(ico, 2 * k);
    const gear = join(times(30, i => {
      const a = i / 30 * TAU, w = TAU / 30;
      return [polar(.78, a), polar(.78, a + w * .4), polar(.9, a + w * .52), polar(.9, a + w * .88)];
    }).flat(), true);
    const spiral = turn => join(times(60, i => polar(.16 + i / 59 * .54, i / 59 * 2.4 + turn)));
    return bake([
      { off: 1.7, spin: .25, lines: at(1.2, [...ring(1.15, .14), ...ring(1.15, -.14), ...ring(1.02, .14), ...truss]) },
      { off: 1.7, lines: at(1.2, ticks(120, 1.2, i => i % 10 ? 1.24 : 1.32, .14)), weight: .8 },
      { off: 1.0, spin: -.5, weight: .8, lines: at(.72, [...ring(.92, 0), ...ring(.96, 0), ...iris]) },
      { off: .15, spin: .9, lines: at(.15, [...ring(.62, .46), ...ring(.62, -.46), ...ring(.56, .46), ...drum]) },
      { off: -.75, spin: -.7, lines: at(-.62, [...shell, ...shell.map(l => l.map(v => v.map(x => x * .5)))]) },
      { off: -.75, spin: -.7, weight: .5, lines: at(-.62, ico.map(v => [v, v.map(x => x * .5)])) },
      { off: -1.7, spin: .6, lines: at(-1.25, [...gear, ...gear.map(l => l.map(([x, , z]) => [x, -.12, z])), ...ring(.16, 0), ...ring(.7, 0)]) },
      { off: -1.7, spin: .6, weight: .7, lines: at(-1.25, times(18, i => spiral(i / 18 * TAU)).flat()) },
      { kind: AXIS, weight: .8, lines: [[[0, -3.6, 0], [0, 3.6, 0]]] },
    ]);
  }

  return [layers, sleeve, instruments].map(f => f());
})();
