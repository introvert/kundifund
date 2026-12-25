/* The three machines, built from polygons.
 *
 * Every model stands on the y axis. A part carries an `off` (where it goes
 * when the machine comes apart) and a `spin` (its speed about the y axis).
 * Hidden edges are dotted unless the part is `quiet`, for dense parts.
 * bake() turns polygons into fill triangles and into edges; each edge keeps
 * the normals of its two faces so that the shader can find silhouettes. */
const Models = (() => {
  const TAU = Math.PI * 2;
  const CREASE = 1, SMOOTH = 0, AXIS = 2, TRACE = 3, QUIET = 4;

  // ---- shapes: each returns a list of polygons ----
  const prism = (pts, y0, y1) => [
    pts.map(([x, z]) => [x, y1, z]),
    pts.map(([x, z]) => [x, y0, z]).reverse(),
    ...pts.map(([x, z], i) => {
      const [u, w] = pts[(i + 1) % pts.length];
      return [[x, y0, z], [u, y0, w], [u, y1, w], [x, y1, z]];
    }),
  ];
  const box = (x, y, z, w, h, d) => prism([[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]], y, y + h);
  // Revolves [radius, y] points about the y axis
  const lathe = (profile, n = 64) => {
    const at = ([r, y], i) => [r * Math.cos(i / n * TAU), y, r * Math.sin(i / n * TAU)];
    const out = [];
    for (let k = 0; k < profile.length - 1; k++) for (let i = 0; i < n; i++) {
      const a = profile[k], b = profile[k + 1], q = [at(a, i), at(a, i + 1), at(b, i + 1), at(b, i)];
      if (a[0] < 1e-6) q.splice(1, 1); else if (b[0] < 1e-6) q.splice(2, 1);
      out.push(q);
    }
    return out;
  };
  const ring = (r0, r1, y0, y1, n) => lathe([[r0, y0], [r1, y0], [r1, y1], [r0, y1], [r0, y0]], n);
  const disc = (r, y0, y1, n) => lathe([[0, y0], [r, y0], [r, y1], [0, y1]], n);
  const move = (polys, x, y, z) => polys.map(p => p.map(v => [v[0] + x, v[1] + y, v[2] + z]));
  const around = (n, make) => Array.from({ length: n }, (_, i) => {
    const a = i / n * TAU, c = Math.cos(a), s = Math.sin(a);
    return make(i).map(p => p.map(([x, y, z]) => [x * c - z * s, y, x * s + z * c]));
  }).flat();
  // A thin twisted blade pointing along +x
  const blade = (r0, r1, y, chord0, chord1, twist0, twist1, steps = 5) => {
    const rail = side => Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps, c = (chord0 + (chord1 - chord0) * t) / 2 * side, a = twist0 + (twist1 - twist0) * t;
      return [r0 + (r1 - r0) * t, y + c * Math.cos(a), c * Math.sin(a) + .1 * t * t * (r1 - r0)];
    });
    const a = rail(-1), b = rail(1);
    return a.slice(1).map((_, i) => [a[i], a[i + 1], b[i + 1], b[i]]);
  };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); };
  const tube = (path, r, n = 10) => {
    const rings = path.map((p, i) => {
      const q = path[Math.min(i + 1, path.length - 1)], o = path[Math.max(i - 1, 0)];
      const t = unit(q.map((c, k) => c - o[k])), u = unit(cross(t, Math.abs(t[1]) > .9 ? [1, 0, 0] : [0, 1, 0])), v = cross(t, u);
      return Array.from({ length: n }, (_, k) => {
        const a = k / n * TAU, c = Math.cos(a) * r, s = Math.sin(a) * r;
        return p.map((x, j) => x + u[j] * c + v[j] * s);
      });
    });
    const out = [rings[0].slice().reverse(), rings[rings.length - 1]];
    for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < n; k++) {
      const m = (k + 1) % n;
      out.push([rings[i][k], rings[i][m], rings[i + 1][m], rings[i + 1][k]]);
    }
    return out;
  };

  // ---- polygons to buffers ----
  function bake(parts) {
    const fill = [], edges = [];
    const normal = p => {                       // Newell's method, safe for uneven polygons
      const n = [0, 0, 0];
      p.forEach((a, i) => {
        const b = p[(i + 1) % p.length];
        n[0] += (a[1] - b[1]) * (a[2] + b[2]);
        n[1] += (a[2] - b[2]) * (a[0] + b[0]);
        n[2] += (a[0] - b[0]) * (a[1] + b[1]);
      });
      return unit(n);
    };
    const key = v => v.map(c => Math.round(c * 2e4)).join();
    for (const { polys = [], lines = [], off = [0, 0, 0], spin = 0, quiet = false } of parts) {
      const seen = new Map();
      for (const p of polys) {
        const n = normal(p);
        for (let i = 1; i < p.length - 1; i++) for (const v of [p[0], p[i], p[i + 1]]) fill.push(...v, ...off, spin);
        p.forEach((a, i) => {
          const b = p[(i + 1) % p.length], ka = key(a), kb = key(b);
          if (ka === kb) return;
          const k = ka < kb ? ka + '|' + kb : kb + '|' + ka, e = seen.get(k);
          if (e) e.m = n; else seen.set(k, { a, b, n });
        });
      }
      for (const { a, b, n, m } of seen.values()) {
        const d = m ? n[0] * m[0] + n[1] * m[1] + n[2] * m[2] : -1;
        if (d < .9999) edges.push(...a, ...b, ...n, ...(m || n), ...off, spin, d >= .8 ? SMOOTH : quiet ? QUIET : CREASE);
      }
      for (const { a, b, kind } of lines) edges.push(...a, ...b, 0, 1, 0, 0, 1, 0, ...off, spin, kind);
    }
    return { fill: new Float32Array(fill), edges: new Float32Array(edges) };
  }
  const axis = (y0, y1) => ({ lines: [{ a: [0, y0, 0], b: [0, y1, 0], kind: AXIS }] });

  // ---- AI: a processor package ----
  function processor() {
    const grid = (nx, nz, f) => Array.from({ length: nx * nz }, (_, i) => f(i % nx - (nx - 1) / 2, Math.floor(i / nx) - (nz - 1) / 2)).flat();
    const memory = [-1, 1].flatMap(s => [-1, 0, 1].flatMap(k => [0, 1, 2, 3].flatMap(l => box(s * .62, .14 + l * .045, k * .4, .3, .035, .34))));
    const traces = [];
    let seed = 7;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let side = 0; side < 4; side++) for (let i = 0; i < 30; i++) {
      const s = (i - 14.5) / 14.5, bend = 1.42 + (1 - Math.abs(s)) * .75, shift = s * 1.05;
      const end = bend + Math.abs(shift) + .25 + Math.floor(random() * 5) * .24 + (i % 2) * .12;
      const path = [[s * 1.12, 1.22], [s * 1.12, bend], [s * 1.12 + shift, bend + Math.abs(shift)], [s * 1.12 + shift, end]];
      const turn = ([x, z]) => [[x, z], [-z, x], [-x, -z], [z, -x]][side];
      const put = (p, q) => {
        const [a, b] = [turn(p), turn(q)];
        traces.push({ a: [a[0], -.12, a[1]], b: [b[0], -.12, b[1]], kind: TRACE });
      };
      path.slice(1).forEach((p, k) => put(path[k], p));
      const via = k => [path[3][0] + .045 * Math.cos(k / 10 * TAU), end + .045 + .045 * Math.sin(k / 10 * TAU)];
      for (let k = 0; k < 10; k++) put(via(k), via(k + 1));
    }
    return bake([
      { lines: traces, off: [0, -1.05, 0] },
      { polys: grid(13, 13, (x, z) => move(disc(.045, -.1, 0, 10), x * .17, 0, z * .17)), off: [0, -.75, 0] },
      { polys: box(0, 0, 0, 2.4, .08, 2.4), off: [0, -.55, 0] },
      { polys: box(0, .08, 0, 1.75, .05, 1.4), off: [0, -.2, 0] },
      { quiet: true, polys: memory, off: [0, .15, 0] },
      { quiet: true, polys: [...box(0, .13, 0, .8, .08, 1.14), ...grid(6, 8, (x, z) => box(x * .122, .21, z * .134, .094, .012, .104))], off: [0, .15, 0] },
      { quiet: true, polys: [...box(0, .32, 0, 2.1, .07, 2.1), ...box(0, .39, 0, 1.6, .05, 1.6)], off: [0, .75, 0] },
      { quiet: true, polys: [...box(0, .44, 0, 2.3, .1, 2.3), ...Array.from({ length: 17 }, (_, i) => box((i - 8) * .1375, .54, 0, .05, .62, 2.3)).flat()], off: [0, 1.35, 0] },
    ]);
  }

  // ---- Biotech: a DNA strand held in an instrument ----
  function helix() {
    const R = .56, turns = 2.1, half = 1.5;
    const point = (t, phase, r = R) => {
      const a = t * turns * TAU + phase;
      return [Math.cos(a) * r, (t * 2 - 1) * half, Math.sin(a) * r];
    };
    const strand = phase => [
      ...tube(Array.from({ length: 121 }, (_, i) => point(i / 120, phase)), .075, 12),
      ...Array.from({ length: 23 }, (_, i) => {
        const t = (i + .5) / 23;
        return tube([point(t, phase, R - .05), point(t, phase, .035)], .034, 8);
      }).flat(),
    ];
    const flange = (y, s) => [
      ...ring(.3, 1.02, y, y + .1 * s, 72),
      ...ring(.3, .46, y + .1 * s, y + .26 * s, 48),
      ...around(8, () => move(disc(.05, 0, .06, 6), .9, s > 0 ? y + .1 : y - .16, 0)),
    ];
    return bake([
      { polys: strand(0), off: [-.62, 0, 0], spin: 1 },
      { polys: strand(Math.PI * .86), off: [.62, 0, 0], spin: 1 },
      { polys: flange(1.68, 1), off: [0, .5, 0] },
      { polys: flange(-1.68, -1), off: [0, -.5, 0] },
      { polys: around(4, () => move(disc(.03, -1.68, 1.68, 10), .9, 0, 0)) },
      axis(-2.7, 2.7),
    ]);
  }

  // ---- Technology: a turbine ----
  function turbine() {
    const stage = (y, hub, tip, n, chord, lean) => [
      ...ring(hub * .55, hub, y - chord * .4, y + chord * .4, 56),
      ...around(n, () => blade(hub, tip, y, chord * .8, chord, lean * .6, lean)),
    ];
    const parts = [
      { polys: lathe([[0, 2.02], [.1, 1.98], [.2, 1.87], [.28, 1.72], [.32, 1.55], [0, 1.55]], 48), off: [0, 1.75, 0], spin: 1 },
      { polys: stage(1.38, .33, 1.16, 22, .3, .95), off: [0, 1.35, 0], spin: 1 },
      { polys: ring(1.2, 1.27, 1.12, 1.66, 96), off: [0, .85, 0] },
      { polys: around(10, () => box(.86, 1.02, 0, .68, .2, .025)), off: [0, .85, 0] },
    ];
    [0, 1, 2, 3, 4].forEach(i => parts.push({
      polys: stage(.84 - i * .2, .36 + i * .025, .78 - i * .05, 30, .13, -.7), off: [0, .55 - i * .13, 0], spin: -1.6,
    }));
    parts.push(
      { polys: [...lathe([[.3, -.18], [.5, -.18], [.66, -.32], [.66, -.62], [.52, -.78], [.3, -.78], [.3, -.18]], 72),
        ...around(12, () => [...tube([[.6, -.47, 0], [.8, -.47, 0]], .035, 10), ...tube([[.8, -.47, 0], [.84, -.47, 0]], .06, 10)])], off: [0, -.3, 0] },
      { polys: stage(-.92, .38, .68, 34, .14, .8), off: [0, -.6, 0], spin: -1.6 },
      { polys: stage(-1.12, .36, .74, 30, .15, .8), off: [0, -.8, 0], spin: 1 },
      { polys: ring(.74, .79, -1.75, -1.28, 72), off: [0, -1.15, 0] },
      { polys: lathe([[0, -1.28], [.34, -1.28], [.3, -1.55], [.18, -1.85], [0, -2.1]], 48), off: [0, -1.45, 0] },
      { polys: disc(.09, -1.2, 1.5, 20) },
      axis(-4.1, 4.3),
    );
    return bake(parts.map(p => ({ quiet: true, ...p })));
  }

  return [processor, helix, turbine];
})();
