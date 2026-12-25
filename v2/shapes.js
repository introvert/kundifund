/* Four single objects, each a skin of random points joined to their neighbours.
 *
 *   sphere     the whole fund
 *   hourglass  AI: much goes in, narrows to what matters, and opens again
 *   helix      biotech: a twisted ribbon
 *   cube       technology
 *
 * Every shape is { points, faces, lines, wander, parts }, about 1 unit in
 * radius. `parts` is how many numbered bands it has, from top to bottom. */
const Shapes = (() => {
  const TAU = Math.PI * 2;
  let seed = 29;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const jitter = by => (random() * 2 - 1) * by;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const direction = () => {
    const y = random() * 2 - 1, a = random() * TAU, r = Math.sqrt(1 - y * y);
    return [r * Math.cos(a), y, r * Math.sin(a)];
  };
  // Random, but never crowded: of a few candidates, keep the one with most room
  const scatter = (points, count, make) => {
    while (count--) {
      const tries = Array.from({ length: 8 }, make).map(p => [p, Math.min(9, ...points.map(q => Math.hypot(...sub(p, q))))]);
      points.push(tries.reduce((a, b) => b[1] > a[1] ? b : a)[0]);
    }
    return points;
  };

  // `loose` is how far the points may drift from their place
  function shape(points, faces, parts, loose) {
    const lines = new Map();
    for (const f of faces) f.forEach((a, i) => { const b = f[(i + 1) % 3]; lines.set(Math.min(a, b) * 999 + Math.max(a, b), [a, b]); });
    const wander = points.map(() => ({ way: direction(), far: loose * (.4 + random()), pace: .1 + random() * .18, phase: random() * TAU }));
    return { points, faces, lines: [...lines.values()], wander, parts };
  }

  function sphere() {
    const points = scatter([], 64, direction), n = points.length, faces = [];
    // Three points make a face if every other point lies on one side of them
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
      const normal = cross(sub(points[j], points[i]), sub(points[k], points[i])), d = dot(normal, points[i]), s = Math.sign(d);
      if (points.every((p, m) => m === i || m === j || m === k || (dot(normal, p) - d) * s < 0)) faces.push([i, j, k]);
    }
    return shape(points, faces, 0, .045);
  }

  function hourglass() {
    const rows = 8, around = 11, points = [], faces = [];
    for (let r = 0; r <= rows; r++) for (let i = 0; i < around; i++) {
      const rim = r === 0 || r === rows, v = r / rows * 2 - 1 + (rim ? 0 : jitter(.06)), a = (i + r / 2 + jitter(.26)) / around * TAU;
      const radius = Math.sqrt(.045 + .62 * v * v);
      points.push([radius * Math.cos(a), -v * .98, radius * Math.sin(a)]);
    }
    for (let r = 0; r < rows; r++) for (let i = 0; i < around; i++) {
      // Each row stands half a step further round than the one above
      const a = r * around + i, b = r * around + (i + 1) % around, c = a + around, d = b + around;
      faces.push([a, b, c], [b, d, c]);
    }
    return shape(points, faces, 5, .025);
  }

  function helix() {
    const steps = 22, points = [], faces = [];
    for (let i = 0; i <= steps; i++) for (const side of [0, .5]) {
      const v = i / steps + (i % steps ? jitter(.012) : 0), a = (v * 1.5 + side) * TAU;
      points.push([.46 * Math.cos(a), 1.08 - v * 2.16, .46 * Math.sin(a)]);
    }
    for (let i = 0; i < steps; i++) {
      const a = i * 2, flip = random() < .5;
      faces.push(...(flip ? [[a, a + 1, a + 2], [a + 1, a + 3, a + 2]] : [[a, a + 1, a + 3], [a, a + 3, a + 2]]));
    }
    return shape(points, faces, 4, .02);
  }

  function cube() {
    const s = .68, points = [], faces = [];
    for (const x of [-s, s]) for (const y of [-s, s]) for (const z of [-s, s]) points.push([x, y, z]);
    // Two points on every edge, then a few on every side
    for (let axis = 0; axis < 3; axis++) for (const u of [-s, s]) for (const v of [-s, s]) for (const t of [-1, 1]) {
      const p = [u, u, u];
      p[axis] = s * (t / 3 + jitter(.12));
      p[(axis + 2) % 3] = v;
      points.push(p);
    }
    for (let axis = 0; axis < 3; axis++) for (const side of [-s, s]) {
      const make = () => [0, 1, 2].map(k => k === axis ? side : jitter(s * .7));
      const own = points.filter(p => p[axis] === side), inner = scatter([...own], 5, make).slice(own.length);
      points.push(...inner);
      const at = points.map((p, i) => i).filter(i => points[i][axis] === side), flat = i => points[i].filter((_, k) => k !== axis);
      // Three points of a side make a face if the circle through them holds no other
      for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) for (let k = j + 1; k < at.length; k++) {
        const [a, b, c] = [at[i], at[j], at[k]].map(flat), d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
        if (Math.abs(d) < 1e-6) continue;
        const [A, B, C] = [a, b, c].map(p => p[0] * p[0] + p[1] * p[1]);
        const x = (A * (b[1] - c[1]) + B * (c[1] - a[1]) + C * (a[1] - b[1])) / d, y = (A * (c[0] - b[0]) + B * (a[0] - c[0]) + C * (b[0] - a[0])) / d;
        const r = Math.hypot(a[0] - x, a[1] - y) - 1e-6;
        if (at.every((m, n) => n === i || n === j || n === k || Math.hypot(flat(m)[0] - x, flat(m)[1] - y) > r)) faces.push([at[i], at[j], at[k]]);
      }
    }
    return shape(points, faces, 5, .008);
  }

  return [sphere(), hourglass(), helix(), cube()];
})();
