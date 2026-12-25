/* Kundi Fund sheet.
 *
 * Draws the spheres from sphere.js as fine lines between drifting points, with
 * a few faint planes that light up and fade as if clouds passed over them. The
 * page is a fixed grid: text and parts list in one field, drawing in the
 * other. The large shell stays throughout. Scrolling lets each field's spheres
 * appear inside it, then a straight edge crosses the page and swaps text and
 * ground while they withdraw and the next ones form.
 *
 * There are few points, so they are moved, sorted and projected here; WebGL2
 * only fills the result. No dependencies. */
{
const canvas = document.getElementById('drawing');
const callouts = document.getElementById('callouts');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const sections = [...document.querySelectorAll('main section')];
const sheets = sections.map(s => s.firstElementChild);
const area = document.getElementById('frame');
const cells = [...document.querySelectorAll('.cells a')];
const links = [...document.querySelectorAll('nav a')];

const VERT = `#version 300 es
layout(location = 0) in vec2 aPos;       // pixels
layout(location = 1) in vec4 aColour;
uniform vec2 uSize;
out vec4 vColour;
void main() {
  gl_Position = vec4(aPos.x / uSize.x * 2. - 1., 1. - aPos.y / uSize.y * 2., 0, 1);
  vColour = aColour;
}`;
const FRAG = `#version 300 es
precision mediump float;
in vec4 vColour;
out vec4 colour;
void main() { colour = vColour; }`;

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * t * (t * (t * 6 - 15) + 10);
const blend = (a, b, t) => Object.fromEntries(Object.keys(a).map(k => [k, typeof a[k] === 'number' ? mix(a[k], b[k], t) : a[k]]));

// Columns of Rx(pitch) * Ry(turn) * Rz(roll) * Ry(yaw), in degrees
function rotation({ pitch, turn, roll, yaw }) {
  const mul = (a, b) => a.map(r => [0, 1, 2].map(j => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]));
  const cs = d => [Math.cos(d * Math.PI / 180), Math.sin(d * Math.PI / 180)];
  const rx = d => { const [c, s] = cs(d); return [[1, 0, 0], [0, c, -s], [0, s, c]]; };
  const ry = d => { const [c, s] = cs(d); return [[c, 0, s], [0, 1, 0], [-s, 0, c]]; };
  const rz = d => { const [c, s] = cs(d); return [[c, -s, 0], [s, c, 0], [0, 0, 1]]; };
  return mul(mul(rx(pitch), ry(turn)), mul(rz(roll), ry(yaw)));
}

/* Poses. form: which spheres stand inside the shell; open: how many of them
 * have appeared, 0 to 1; x, y: centre, as a share of the field; size: units
 * that must fit the field; scale (added by fit): pixels per unit */
const whole = { x: .5, y: .5, turn: 0, roll: 0, yaw: 0, open: 1 };
const POSES = [
  e => ({ ...whole, form: 0, size: 3.1, pitch: 18 }),
  e => ({ ...whole, form: 1, size: mix(3.1, 2.8, e), pitch: mix(16, 12, e) }),
  e => ({ ...whole, form: 2, size: mix(3.1, 2.8, e), pitch: mix(14, 20, e) }),
  e => ({ ...whole, form: 3, size: mix(3.1, 2.8, e), pitch: mix(20, 34, e) }),
];
const FINAL = [12, 20, 34];         // pitch of the three small drawings

// Quiet tints for the planes. The opening sheet holds all three; each field keeps to its own.
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255);
const AI = ['#6f9fd0', '#8fc3dc', '#7f8fd0'].map(hex);
const BIOTECH = ['#9fbf6a', '#7fb89a', '#c3c878'].map(hex);
const TECHNOLOGY = ['#e08a78', '#d9a773', '#cf7488'].map(hex);
const PALETTES = [[AI[0], BIOTECH[0], TECHNOLOGY[0]], AI, BIOTECH, TECHNOLOGY];

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error([gl.getProgramInfoLog(p), ...gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s))].join('\n'));
  }
  const u = {};
  for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) {
    const { name } = gl.getActiveUniform(p, i);
    u[name.replace('[0]', '')] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

function start() {
  const { p: prog, u } = program(VERT, FRAG);
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 8);
  gl.enable(gl.SCISSOR_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  let w, h, dpr, field, quality = 1;
  function resize() {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    dpr = Math.min(devicePixelRatio || 1, 2) * quality;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    field = area.getBoundingClientRect();
  }

  // Where the page is: screen k, how far its spheres have appeared (e), and how far the edge has crossed (t)
  function locate(y) {
    let k = 0;
    while (k < 4 && y >= sections[k + 1]?.offsetTop) k++;
    if (k === 4) return { k: 3, e: 1, t: 1 };
    const vh = sections[4].offsetHeight, top = sections[k].offsetTop, leave = sections[k + 1].offsetTop - vh;
    return { k, e: clamp((y - top - vh * .1) / (leave - top - vh * .35)), t: clamp((y - leave) / vh) };
  }

  // Fits a pose into a box on the page
  const fit = (p, box) => ({
    ...p,
    x: box.left + box.width * p.x,
    y: box.top + box.height * p.y,
    scale: Math.min(box.width, box.height) / p.size,
  });

  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    pointer.x = e.clientX / w * 2 - 1;
    pointer.y = e.clientY / h * 2 - 1;
  }, { passive: true });

  let clock = 0, rise = 0;

  // A function from the space of the shell to the page: [x, y, depth]
  function eye(p) {
    const r = rotation(p), spin = clock * .05, cs = Math.cos(spin), sn = Math.sin(spin);
    return ([a, y, b]) => {
      const x = a * cs - b * sn, z = a * sn + b * cs;
      return [p.x + (r[0][0] * x + r[0][1] * y + r[0][2] * z) * p.scale, p.y - (r[1][0] * x + r[1][1] * y + r[1][2] * z) * p.scale, r[2][0] * x + r[2][1] * y + r[2][2] * z];
    };
  }

  // The drifting points of a mesh, turned about a tilted axis, sized and seated
  function settle({ points, wander }, seat, radius, turn, tilt) {
    const c = Math.cos(turn), s = Math.sin(turn), d = Math.cos(tilt), e = Math.sin(tilt);
    return points.map((p, i) => {
      const { way, far, pace, phase } = wander[i], drift = far * Math.sin(clock * pace + phase);
      const [x, y, z] = p.map((v, k) => v + way[k] * drift), X = x * c - z * s, Z = x * s + z * c;
      return [seat[0] + (X * d - y * e) * radius, seat[1] + (X * e + y * d) * radius, seat[2] + Z * radius];
    });
  }

  // Where each body of a form is and how far it has appeared; they rise from the middle, one after another
  function bodies(p) {
    const all = Spheres.forms[p.form].bodies, out = [];
    all.forEach((b, i) => {
      let grow = ease(clamp(p.open * 1.8 - i / all.length * .8)) * ease(clamp(rise * 2 - 1));
      if (b.pulse) grow *= ease(clamp(.62 + .9 * Math.sin(clock * .22 + i * 1.05)));
      let seat = b.seat.map(v => v * mix(.35, 1, grow));
      if (b.moon !== undefined) {
        const a = clock * .3 + b.start, m = out[b.moon].seat;
        seat = [m[0] + Math.cos(a) * b.orbit * grow, m[1] + Math.sin(a) * b.orbit * .35 * grow, m[2] + Math.sin(a) * b.orbit * grow];
      }
      out.push({ ...b, seat, grow });
    });
    return out;
  }

  // Turns a pose into coloured triangles: planes, then lines, then points
  function build(p, palette, ground, out) {
    const see = eye(p), ink = ground ? .08 : 1, c = [ink, ink, ink], small = p.small, half = small ? .28 : .35;
    const vertex = (x, y, c, a) => out.push(x, y, c[0], c[1], c[2], a);
    const near = z => clamp((z + 1.05) / 2.1);
    const planes = [], dots = [], strokes = [];
    const stroke = (a, b, k) => strokes.push([a, b, k]);

    // The shell steps back as the spheres inside it appear
    const { shell, body, forms } = Spheres, calmness = mix(1, .5, p.form ? p.open : 0);
    const skin = settle(shell, [0, 0, 0], 1, 0, 0).map(see);
    shell.faces.forEach(f => {
      const [x, y, w] = [0, 1, 2].map(k => f.reduce((s, i) => s + shell.points[i][k], 0));
      const cloud = Math.sin(x * 1.1 + clock * .13) + Math.sin(y * 1.3 - clock * .1 + 1) + Math.sin(w * 1.2 + clock * .08 + 2);
      const hue = Math.sin(x * .8 - w * .7 + clock * .05);
      planes.push([f.map(i => skin[i]), palette[hue > .35 ? 1 : hue < -.35 ? 2 : 0], clamp((cloud - .5) / 1.7) * .5 * calmness * clamp(rise * 2 - 1)]);
    });
    shell.lines.forEach(([i, j], n) => {
      const g = ease(clamp(rise * 2.2 - (n * .618 % 1) * 1.2));
      if (g > .01) stroke(skin[i], skin[j].map((v, k) => mix(skin[i][k], v, g)), .75 * calmness);
    });
    skin.forEach(v => dots.push([v, 1.5 * clamp(rise * 3), mix(.4, 1, calmness)]));

    // The spheres inside, each turning its own way
    const placed = bodies(p), at = placed.map((b, i) => b.grow < .01 ? null : settle(body, b.seat, b.r * b.grow, clock * (i % 2 ? -.12 : .1) + i, i * 1.3).map(see));
    placed.forEach((b, i) => {
      if (!at[i]) return;
      const tint = palette[Math.max(0, b.part) % 3];
      body.faces.forEach((f, n) => planes.push([f.map(k => at[i][k]), tint, b.grow * (.07 + .2 * Math.max(0, Math.sin(clock * .2 + n * 2.4 + i)))]));
      body.lines.forEach(([j, k]) => stroke(at[i][j], at[i][k], .8 * b.grow));
      if (b.r > .1) at[i].forEach(v => dots.push([v, 1.1, b.grow]));
    });
    // Lines between them, drawn out from the first to the second
    for (const [a, b, n] of forms[p.form].links) if (at[a] && at[b]) {
      const g = placed[a].grow * placed[b].grow;
      for (let k = 0; k < n; k++) {
        const i = (k * 5 + a) % body.points.length;
        stroke(at[a][i], at[b][i].map((v, q) => mix(at[a][i][q], v, g)), .62 * g);
      }
    }

    planes.map(q => [q, q[0][0][2] + q[0][1][2] + q[0][2][2]]).sort((a, b) => a[1] - b[1]).forEach(([[pts, tint, a], z]) => {
      if (a > .004) for (const v of pts) vertex(v[0], v[1], tint, a * mix(.6, 1.2, near(z / 3)));
    });
    for (const [a, b, k] of strokes) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < .01) continue;
      const nx = (a[1] - b[1]) / len * half, ny = (b[0] - a[0]) / len * half, A = k * mix(.2, 1, near(a[2])), B = k * mix(.2, 1, near(b[2]));
      vertex(a[0] + nx, a[1] + ny, c, A); vertex(a[0] - nx, a[1] - ny, c, A); vertex(b[0] + nx, b[1] + ny, c, B);
      vertex(b[0] + nx, b[1] + ny, c, B); vertex(a[0] - nx, a[1] - ny, c, A); vertex(b[0] - nx, b[1] - ny, c, B);
    }
    for (const [[x, y, z], r, k] of dots) {
      const size = r * (small ? .55 : 1) * mix(.55, 1, near(z)), a = k * mix(.3, 1, near(z));
      for (let q = 0; q < 6; q++) for (const [d, e] of [[0, 0], [q, 1], [q + 1, 1]]) vertex(x + Math.cos(d * Math.PI / 3) * size * e, y + Math.sin(d * Math.PI / 3) * size * e, c, a);
    }
  }

  // The sheet between x0 and x1 (pixels), then any number of drawings in the drawing field
  function sheet(x0, x1, index, poses) {
    const ground = index % 2 ? 0 : 1, a = Math.round(x0 * dpr), b = Math.round(x1 * dpr);
    if (b <= a) return;
    gl.scissor(a, 0, b - a, canvas.height);
    gl.clearColor(ground, ground, ground, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const l = Math.max(a, Math.round(field.left * dpr)), r = Math.min(b, Math.round(field.right * dpr));
    if (r <= l) return;
    gl.scissor(l, Math.round((h - field.bottom) * dpr), r - l, Math.round(field.height * dpr));
    const out = [];
    for (const p of poses) build(p, p.palette || PALETTES[index], ground, out);
    gl.uniform2f(u.uSize, w, h);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(out), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, out.length / 6);
  }

  // Numbers that match the parts list, each led from the middle of its part to a column at the side
  let seats = [];
  function annotate(p, show, dt) {
    if (show <= 0) { callouts.replaceChildren(); seats = []; return; }
    const see = eye(p), all = bodies(p), on = clamp(show), gap = 26, x = p.x + p.scale * 1.28;
    const mids = Array.from({ length: Math.max(...all.map(b => b.part)) + 1 }, (_, g) => {
      const own = all.filter(b => b.part === g);
      return see([0, 1, 2].map(k => own.reduce((s, b) => s + b.seat[k], 0) / own.length));
    });
    // Keep the numbers apart, and let them glide when their order changes
    const order = mids.map((m, g) => ({ g, y: m[1] })).sort((a, b) => a.y - b.y);
    order.forEach((o, i) => { if (i) o.y = Math.max(o.y, order[i - 1].y + gap); });
    for (const { g, y } of order) seats[g] = seats[g] === undefined ? y : mix(seats[g], y, 1 - Math.exp(-dt * 3));
    callouts.innerHTML = mids.map(([ax, ay], g) =>
      `<path d="M${ax} ${ay}L${mix(ax, x - 24, on)} ${mix(ay, seats[g], on)}H${mix(ax, x, on)}"/><text x="${x + 12}" y="${seats[g] + 4.5}" opacity="${clamp(show * 3 - 2)}">${g + 1}</text>`).join('');
  }

  let y = null, current = -1;
  function draw(dt) {
    const still = calm.matches;
    y = still || y === null ? scrollY : mix(y, scrollY, 1 - Math.exp(-dt * 6));
    if (Math.abs(y - scrollY) < .3) y = scrollY;
    if (!still) clock += dt;
    rise = still ? 1 : Math.min(1, rise + dt / 3.2);
    pointer.sx = mix(pointer.sx, still ? 0 : pointer.x, 1 - Math.exp(-dt * 3));
    pointer.sy = mix(pointer.sy, still ? 0 : pointer.y, 1 - Math.exp(-dt * 3));

    const { k, e, t } = locate(y);
    const edge = t === 1 ? 0 : w * (1 - ease(t));
    const lean = p => ({ ...p, yaw: p.yaw + pointer.sx * 8, pitch: p.pitch + pointer.sy * 5 });
    let now = lean(fit(POSES[k](ease(e)), field));
    if (k) now.open = mix(.5, 1, clamp(e * 1.4));

    if (k < 3) {
      // First the old spheres withdraw, then the first of the new ones appear
      if (t > 0) now = { ...blend(now, lean(fit(POSES[k + 1](0), field)), ease(t)), form: t < .5 ? k : k + 1, open: t < .5 ? 1 - t * 2 : t - .5 };
      sheet(0, edge, k, [now]);
      sheet(edge, w, k + 1, [now]);
    } else {
      sheet(0, edge, k, [now]);
      const boxes = cells.map(c => c.getBoundingClientRect());
      sheet(edge, w, 4, FINAL.map((pitch, i) => lean(fit({ ...whole, form: i + 1, y: .46, size: 2.7, pitch, small: true, palette: PALETTES[i + 1] }, boxes[i]))));
    }
    annotate(now, k > 0 && t < .02 ? e * 2.2 - 1.2 : 0, dt);

    // Text changes along the same edge
    sheets.forEach((el, i) => {
      el.style.clipPath = i === k ? `inset(0 ${w - edge}px 0 0)` : i === k + 1 ? `inset(0 0 0 ${edge}px)` : 'inset(0 0 0 100%)';
    });

    const near = k + (t > .5 ? 1 : 0);
    if (near !== current) {
      current = near;
      links.forEach((l, i) => i === near - 1 ? l.setAttribute('aria-current', 'true') : l.removeAttribute('aria-current'));
    }
  }

  // Lower the resolution if the device cannot keep up
  let last = 0, slow = 0;
  function frame(now) {
    const ms = now - last;
    last = now;
    slow = ms > 26 && ms < 200 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 40 && quality > .5) {
      quality -= .25;
      slow = 0;
      resize();
    }
    draw(Math.min(ms / 1000, .05));
    if (!calm.matches) requestAnimationFrame(frame);
  }
  document.body.classList.add('drawn');
  // A link reached with the keyboard brings its sheet with it
  sections.forEach((s, i) => s.addEventListener('focusin', () => { if (i !== current) s.scrollIntoView(); }));
  resize();
  new ResizeObserver(() => { resize(); draw(0); }).observe(canvas);
  addEventListener('scroll', () => { if (calm.matches) draw(0); }, { passive: true });
  calm.addEventListener('change', () => requestAnimationFrame(frame));
  requestAnimationFrame(frame);
}

canvas.addEventListener('webglcontextlost', e => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => location.reload());
if (gl) start();
}
