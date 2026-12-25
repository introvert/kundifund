/* Spheres within a sphere.
 *
 * A mesh is a sphere of random points, each joined to its neighbours. One
 * large mesh, the shell, is always there. Inside it every field sets out
 * smaller ones, the bodies, in a regular order and ties them together:
 *   seat   where a body sits, within a shell of radius 1
 *   r      its radius
 *   part   the number it belongs to in the parts list, or -1
 *   moon   the body it circles, instead of keeping still
 *   pulse  true if it comes and goes by itself
 * A link [a, b, n] runs n lines between matching points of two bodies. */
const Spheres = (() => {
  const TAU = Math.PI * 2;
  let seed = 29;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const direction = () => {
    const y = random() * 2 - 1, a = random() * TAU, r = Math.sqrt(1 - y * y);
    return [r * Math.cos(a), y, r * Math.sin(a)];
  };

  function mesh(count) {
    // Random, but never crowded: of a few candidates, keep the one with most room
    const points = [];
    while (points.length < count) {
      const tries = Array.from({ length: 6 }, direction).map(p => [p, Math.min(9, ...points.map(q => Math.hypot(...sub(p, q))))]);
      points.push(tries.reduce((a, b) => b[1] > a[1] ? b : a)[0]);
    }
    // Three points make a face if every other point lies on one side of them
    const faces = [], lines = new Map();
    for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) for (let k = j + 1; k < count; k++) {
      const n = cross(sub(points[j], points[i]), sub(points[k], points[i])), d = dot(n, points[i]), s = Math.sign(d);
      if (points.every((p, m) => m === i || m === j || m === k || (dot(n, p) - d) * s < 0)) faces.push([i, j, k]);
    }
    for (const [a, b, c] of faces) for (const [i, j] of [[a, b], [b, c], [a, c]]) lines.set(i * 999 + j, [i, j]);
    const wander = points.map(() => ({ way: direction(), far: .03 + .07 * random() ** 3, pace: .1 + random() * .18, phase: random() * TAU }));
    return { points, faces, lines: [...lines.values()], wander };
  }

  const ring = (n, radius, y, turn = 0) => Array.from({ length: n }, (_, i) => {
    const a = (i / n + turn) * TAU;
    return [radius * Math.cos(a), y, radius * Math.sin(a)];
  });
  const between = (as, bs, n) => as.flatMap(a => bs.map(b => [a, b, n]));

  // The whole: a core, and six spheres that come and go where the axes meet the shell
  const whole = {
    bodies: [{ seat: [0, 0, 0], r: .4, part: -1 }, ...[...ring(4, 1, 0), [0, 1, 0], [0, -1, 0]].map(seat => ({ seat, r: .15, part: -1, pulse: true }))],
    links: between([0], [1, 2, 3, 4, 5, 6], 5),
  };

  // AI: a network of five layers
  const levels = [ring(4, .5, .74), ring(4, .62, .37, .125), [[0, 0, 0]], ring(3, .56, -.4), [[0, -.78, 0]]];
  const sizes = [.12, .12, .3, .14, .17];
  const network = { bodies: levels.flatMap((l, part) => l.map(seat => ({ seat, r: sizes[part], part }))), links: [] };
  const level = part => network.bodies.flatMap((b, i) => b.part === part ? [i] : []);
  [0, 1, 2, 3].forEach(p => network.links.push(...between(level(p), level(p + 1), 2)));

  // Biotech: four cells, each with a nucleus
  const s = .6 / Math.sqrt(3);
  const tissue = {
    bodies: [[s, s, s], [-s, s, -s], [s, -s, -s], [-s, -s, s]].flatMap((seat, part) => [{ seat, r: .35, part }, { seat, r: .13, part }]),
    links: [[0, 2, 7], [0, 4, 7], [0, 6, 7], [2, 4, 7], [2, 6, 7], [4, 6, 7]],
  };

  // Technology: five stations round a hub, each with its moons
  const system = {
    bodies: [
      ...ring(5, .68, 0).map((seat, part) => ({ seat, r: .18, part })),
      { seat: [0, 0, 0], r: .27, part: -1 },
      ...ring(5, .68, 0).flatMap((seat, part) => [0, 1].map(k => ({ seat, r: .055, part: -1, moon: part, orbit: .29, start: k * Math.PI + part }))),
    ],
    links: [...between([5], [0, 1, 2, 3, 4], 4), [0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 4, 4], [4, 0, 4]],
  };

  return { shell: mesh(84), body: mesh(26), forms: [whole, network, tissue, system] };
})();
