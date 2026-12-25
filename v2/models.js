/* Three constructions made of loose, folded planes.
 *
 * Each stands on the y axis and is a list of groups, one per numbered part. A
 * group has an `off` (where it goes when the construction opens) and planes.
 * A plane turns slowly on its hinge, the edge between its first two points;
 * `tone` picks its colour from the palette of the sheet. */
const Models = (() => {
  const TAU = Math.PI * 2;
  const times = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const polar = (r, a, y = 0) => [r * Math.cos(a), y, r * Math.sin(a)];
  let seed = 4;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const vary = d => (random() - .5) * 2 * d;

  // `swing` is how far the plane turns, in radians; `pace` and `phase` keep neighbours out of step
  const plane = (pts, tone, swing = .2) => ({ pts, tone, swing: swing * (.6 + random() * .6), pace: .16 + random() * .2, phase: random() * TAU });

  // A folded fan between two angles: hinged on the inside, uneven on the outside
  const fan = (y, r0, r1, a0, a1, n, tones, fold = .22, swing = .2) => {
    const rim = times(n + 1, i => [r0 + vary(.08), r1 + vary(.22), a0 + (a1 - a0) * i / n, (i % 2 ? 1 : -1) * fold]);
    return times(n, i => {
      const [p, q, a, f] = rim[i], [u, v, b, g] = rim[i + 1];
      return plane([polar(p, a, y), polar(u, b, y), polar(v, b, y + g), polar(q, a, y + f)], tones[i % tones.length], swing);
    });
  };

  // AI: a broken ring. Seen from above it is one figure; open, it is a stair of five steps
  function stair() {
    const sizes = [[.95, 2.2, 4], [.8, 1.9, 3], [.95, 2.3, 4], [.85, 1.8, 3], [.7, 1.6, 2]];
    const order = [[0, 1, 0, 2], [1, 1, 3], [2, 0, 0, 1], [3, 2, 0], [1, 0]];
    let a = -2.5;
    return sizes.map(([r0, r1, n], k) => {
      const from = a, to = a + n * .3;
      a = to + .22;
      const y = .5 - k * .25;
      const loose = polar(.42 + vary(.14), from + .5, y), size = .7 + random() * 1.1, tilt = random() * TAU, c = Math.cos(tilt), d = Math.sin(tilt);
      return {
        off: (2 - k) * .52,
        planes: [
          ...fan(y, r0, r1, from, to, n, order[k]),
          // A small plane adrift in the middle
          plane([[-.16, 0, -.08], [.17, 0, -.12], [.12, 0, .1], [-.1, 0, .13]].map(([x, , z]) => [loose[0] + (x * c - z * d) * size, y, loose[2] + (x * d + z * c) * size]), order[k][0], .8),
        ],
      };
    });
  }

  // Biotech: two ribbons winding round each other between a hexagon and a ring
  function ribbons() {
    const ribbon = (phase, tones) => {
      const n = 11, edge = times(n + 1, i => {
        const t = i / n, a = phase + t * TAU * .85, r = .82 + vary(.07), y = 1.05 - t * 2.1;
        return [polar(r, a, y + .24), polar(r * .82, a + .1, y - .24)];
      });
      return times(n, i => plane([edge[i][0], edge[i][1], edge[i + 1][1], edge[i + 1][0]], tones[i % tones.length], .24));
    };
    const petals = (y, r, n, tones) => times(n, i => plane([polar(r, i / n * TAU, y), polar(r, (i + 1) / n * TAU, y), [0, y + .16, 0]], tones[i % tones.length], .3));
    return [
      { off: 1.0, planes: petals(1.45, .7, 6, [0, 1, 0]) },
      { off: .42, planes: ribbon(0, [0, 0, 1, 0, 2]) },
      { off: -.42, planes: ribbon(Math.PI, [1, 0, 3, 1]) },
      { off: -1.0, planes: fan(-1.45, .5, .95, 0, TAU * .9, 9, [0, 1, 0, 2], .1) },
    ];
  }

  // Technology: ring, prism, drum, crystal and wheel on one axis
  function sequence() {
    const drum = times(8, i => {
      const a = i / 8 * TAU, b = (i + .82) / 8 * TAU;
      return plane([polar(.72, a, .5), polar(.72, a, -.2), polar(.72, b, -.2), polar(.72, b, .5)], [0, 1, 0, 2][i % 4], .34);
    });
    const tips = times(4, i => polar(.66, i / 4 * TAU, -.62));
    const crystal = tips.flatMap((p, i) => [1, -1].map(s => plane([p, tips[(i + 1) % 4], [0, -.62 + s * .72, 0]], [0, 1, 2, 0, 3][(i * 2 + (s > 0)) % 5], .1)));
    return [
      { off: 1.5, planes: fan(1.25, .85, 1.4, 0, TAU * .93, 12, [0, 0, 1, 0, 2], .14, .22) },
      { off: .9, planes: times(3, i => plane([polar(1, i / 3 * TAU, .8), polar(1, (i + 1) / 3 * TAU, .8), [0, .62, 0]], [1, 3, 0][i], .3)) },
      { off: .1, planes: drum },
      { off: -.75, planes: crystal },
      { off: -1.6, planes: fan(-1.3, .2, 1.05, 0, TAU, 9, [1, 0, 0, 2], .12, .26) },
    ];
  }

  return [stair, ribbons, sequence].map(f => f());
})();
