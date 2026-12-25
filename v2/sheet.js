/* Kundi Fund sheet.
 *
 * Draws the shapes from shapes.js as fine lines between drifting points, with
 * a few faint planes that light up and fade as if clouds passed over them. The
 * page is a fixed grid: text and parts list in one field, one object in the
 * other. Scrolling turns the object, then a straight edge crosses the page and
 * swaps text, ground and object at once.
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

// Columns of Rx(pitch) * Ry(turn) * Rz(roll) * Ry(yaw), in degrees
function rotation({ pitch, turn, roll, yaw }) {
  const mul = (a, b) => a.map(r => [0, 1, 2].map(j => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]));
  const cs = d => [Math.cos(d * Math.PI / 180), Math.sin(d * Math.PI / 180)];
  const rx = d => { const [c, s] = cs(d); return [[1, 0, 0], [0, c, -s], [0, s, c]]; };
  const ry = d => { const [c, s] = cs(d); return [[c, 0, s], [0, 1, 0], [-s, 0, c]]; };
  const rz = d => { const [c, s] = cs(d); return [[c, -s, 0], [s, c, 0], [0, 0, 1]]; };
  return mul(mul(rx(pitch), ry(turn)), mul(rz(roll), ry(yaw)));
}

/* Poses, one for each shape. x, y: centre, as a share of the field; size: units
 * that must fit the field; scale (added by fit): pixels per unit */
const whole = { x: .5, y: .5, turn: 0, roll: 0, yaw: 0, pitch: 0, size: 3 };
const POSES = [
  e => ({ ...whole, form: 0, pitch: 16 }),
  e => ({ ...whole, form: 1, pitch: mix(24, 14, e), yaw: e * 50 }),
  e => ({ ...whole, form: 2, pitch: mix(16, 6, e), yaw: e * 50 }),
  e => ({ ...whole, form: 3, pitch: mix(16, 26, e), yaw: e * 50 }),
];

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

  // Where the page is: screen k, how far its object has turned (e), and how far the edge has crossed (t)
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

  // A function from the space of a shape to the page: [x, y, depth]
  function eye(p) {
    const r = rotation(p), spin = clock * .05, cs = Math.cos(spin), sn = Math.sin(spin);
    return ([a, y, b]) => {
      const x = a * cs - b * sn, z = a * sn + b * cs;
      return [p.x + (r[0][0] * x + r[0][1] * y + r[0][2] * z) * p.scale, p.y - (r[1][0] * x + r[1][1] * y + r[1][2] * z) * p.scale, r[2][0] * x + r[2][1] * y + r[2][2] * z];
    };
  }

  // Turns a pose into coloured triangles: planes, then lines, then points
  function build(p, palette, ground, out) {
    const see = eye(p), ink = ground ? .08 : 1, c = [ink, ink, ink], small = p.small, half = small ? .28 : .35;
    const vertex = (x, y, c, a) => out.push(x, y, c[0], c[1], c[2], a);
    const near = z => clamp((z + 1.05) / 2.1);

    const { points, faces, lines, wander } = Shapes[p.form];
    const at = points.map((q, i) => {
      const { way, far, pace, phase } = wander[i], drift = far * Math.sin(clock * pace + phase);
      return see(q.map((v, k) => v + way[k] * drift));
    });
    const planes = faces.map(f => {
      const [x, y, z] = [0, 1, 2].map(k => f.reduce((s, i) => s + points[i][k], 0));
      const cloud = Math.sin(x * 1.1 + clock * .13) + Math.sin(y * 1.3 - clock * .1 + 1) + Math.sin(z * 1.2 + clock * .08 + 2);
      const hue = Math.sin(x * .8 - z * .7 + clock * .05);
      return [f.map(i => at[i]), palette[hue > .35 ? 1 : hue < -.35 ? 2 : 0], clamp((cloud - .1) / 2) * .36 * clamp(rise * 2 - 1)];
    });
    // On loading, each line grows from one point to the other
    const strokes = lines.map(([i, j], n) => {
      const g = ease(clamp(rise * 2.2 - (n * .618 % 1) * 1.2));
      return [at[i], at[j].map((v, k) => mix(at[i][k], v, g)), .8];
    });

    planes.map(q => [q, q[0][0][2] + q[0][1][2] + q[0][2][2]]).sort((a, b) => a[1] - b[1]).forEach(([[corners, tint, a], z]) => {
      if (a > .004) for (const v of corners) vertex(v[0], v[1], tint, a * mix(.6, 1.2, near(z / 3)));
    });
    for (const [a, b, k] of strokes) {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < .01) continue;
      const nx = (a[1] - b[1]) / len * half, ny = (b[0] - a[0]) / len * half, A = k * mix(.2, 1, near(a[2])), B = k * mix(.2, 1, near(b[2]));
      vertex(a[0] + nx, a[1] + ny, c, A); vertex(a[0] - nx, a[1] - ny, c, A); vertex(b[0] + nx, b[1] + ny, c, B);
      vertex(b[0] + nx, b[1] + ny, c, B); vertex(a[0] - nx, a[1] - ny, c, A); vertex(b[0] - nx, b[1] - ny, c, B);
    }
    for (const [x, y, z] of at) {
      const size = (small ? .8 : 1.5) * clamp(rise * 3) * mix(.55, 1, near(z)), a = mix(.3, 1, near(z));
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

  // Numbers that match the parts list, evenly spaced from the top of the object to the bottom
  function annotate(p, show) {
    if (show <= 0) { callouts.replaceChildren(); return; }
    const { points, parts } = Shapes[p.form], see = eye(p), top = Math.max(...points.map(q => q[1]));
    const on = ease(clamp(show)), x = p.x + p.scale * 1.28;
    callouts.innerHTML = Array.from({ length: parts }, (_, i) => {
      const [, y] = see([0, top * (1 - (2 * i + 1) / parts), 0]);
      return `<path d="M${x - p.scale * .24 * on} ${y}H${x}"/><text x="${x + 12}" y="${y + 4.5}" opacity="${clamp(show * 3 - 2)}">${i + 1}</text>`;
    }).join('');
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
    const now = lean(fit(POSES[k](ease(e)), field));
    sheet(0, edge, k, [now]);
    if (k < 3) {
      sheet(edge, w, k + 1, [lean(fit(POSES[k + 1](0), field))]);
    } else {
      const boxes = cells.map(c => c.getBoundingClientRect());
      sheet(edge, w, 4, boxes.map((box, i) => lean(fit({ ...POSES[i + 1](1), y: .46, size: 2.7, small: true, palette: PALETTES[i + 1] }, box))));
    }
    annotate(now, k > 0 && t < .02 ? e * 2.2 - .8 : 0);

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
