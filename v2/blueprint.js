/* Kundi Fund planes.
 *
 * Draws the constructions from models.js: translucent flat planes that turn
 * slowly on their hinges, each leaving a faint outline where it was a moment
 * ago. The sheet is a fixed grid: text and parts list in one field, drawing in
 * the other. Scrolling opens each construction, then a straight edge crosses
 * the sheet and swaps text, drawing and ground together.
 *
 * There are few planes, so they are moved, sorted back to front and projected
 * here; WebGL2 only fills them. No dependencies. */
{
const canvas = document.getElementById('blueprint');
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

/* Poses. x, y: centre, as a share of the field; size: units that must fit the
 * field; scale (added by fit): pixels per unit; apart: 0 whole, 1 open;
 * shown: how many of the planes have unfolded, 0 to 1 */
const whole = { x: .5, y: .5, apart: 0, turn: 0, shown: 1 };
const POSES = [
  e => ({ ...whole, model: 0, size: [6, 6], pitch: 90, roll: 0, yaw: 0 }),
  e => ({ ...whole, model: 0, size: [6.6, 6.2], x: .47, pitch: mix(40, 30, e), roll: 0, yaw: mix(20, 44, e), apart: e }),
  e => ({ ...whole, model: 1, size: [5.4, 6.6], pitch: 18, roll: -14, yaw: 20, apart: e }),
  e => ({ ...whole, model: 2, size: [9, 6.2], pitch: 22, turn: 32, roll: 66, yaw: 0, apart: e }),
];
const FINAL = [
  { pitch: 38, turn: 0, roll: 0, yaw: 20, size: [5.4, 6] },
  { pitch: 18, turn: 0, roll: 0, yaw: 20, size: [4, 5] },
  { pitch: 22, turn: 32, roll: 60, yaw: 0, size: [4.8, 6] },
];

// The opening sheet mixes the colours of the three fields; after that each field keeps to its own
const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255);
const AI = ['#4fc9ee', '#5b87ad', '#8fdcef', '#b9dd5f'].map(hex);
const BIOTECH = ['#b7db5e', '#8fa851', '#97d98c', '#62cfd8'].map(hex);
const TECHNOLOGY = ['#fb4159', '#c5384c', '#ee6b58', '#c9b05f'].map(hex);
const MIXED = ['#b7db5e', '#fb4159', '#4fc9ee', '#ee6b58'].map(hex);
const PALETTES = [MIXED, AI, BIOTECH, TECHNOLOGY];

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

  // Where the page is: screen k, how far its machine is apart (e), and how far the edge has crossed (t)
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
    scale: Math.min(box.width / p.size[0], box.height / p.size[1]),
  });

  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    pointer.x = e.clientX / w * 2 - 1;
    pointer.y = e.clientY / h * 2 - 1;
  }, { passive: true });

  let clock = 0;

  // The corners of a plane at a time: turned on its hinge, about the axis, and moved with its group
  function pose(plane, off, time, grow, spin) {
    const [a, b] = plane.pts, angle = plane.swing * Math.sin(time * plane.pace + plane.phase) + (1 - grow) * 1.4;
    const d = b.map((v, i) => v - a[i]), len = Math.hypot(...d), [kx, ky, kz] = d.map(v => v / len);
    const c = Math.cos(angle), s = Math.sin(angle), cs = Math.cos(spin), sn = Math.sin(spin);
    return plane.pts.map(p => {
      const x = (p[0] - a[0]) * grow, y = (p[1] - a[1]) * grow, z = (p[2] - a[2]) * grow, k = (kx * x + ky * y + kz * z) * (1 - c);
      const X = a[0] + x * c + (ky * z - kz * y) * s + kx * k;
      const Y = a[1] + y * c + (kz * x - kx * z) * s + ky * k;
      const Z = a[2] + z * c + (kx * y - ky * x) * s + kz * k;
      return [X * cs - Z * sn, Y + off, X * sn + Z * cs];
    });
  }

  // Turns a construction into coloured triangles, furthest first
  function build(p, palette, ground, out) {
    const r = rotation(p), faces = [], groups = Models[p.model], count = groups.reduce((n, g) => n + g.planes.length, 0);
    const see = v => r.map(row => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
    const page = v => [p.x + v[0] * p.scale, p.y - v[1] * p.scale];
    const vertex = ([x, y], c, a) => out.push(x, y, c[0], c[1], c[2], a);
    let i = 0;
    for (const g of groups) for (const plane of g.planes) {
      const grow = ease(clamp(p.shown * 1.9 - i++ / count * .9));
      if (grow < .01) continue;
      const at = time => pose(plane, g.off * p.apart, time, grow, clock * .05).map(see);
      const now = at(clock);
      for (let k = 1; k < now.length - 1; k++) faces.push({ pts: [now[0], now[k], now[k + 1]], colour: palette[plane.tone], depth: (now[0][2] + now[k][2] + now[k + 1][2]) / 3 });
      // The outline it had a moment ago
      if (!p.small) at(clock - 5).map(page).forEach((a, k, all) => {
        const b = all[(k + 1) % all.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const nx = (a[1] - b[1]) / len * .35, ny = (b[0] - a[0]) / len * .35, q = [[a[0] + nx, a[1] + ny], [a[0] - nx, a[1] - ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny]];
        for (const j of [0, 1, 2, 2, 1, 3]) vertex(q[j], [.5, .5, .5], .4 * grow);
      });
    }
    faces.sort((a, b) => a.depth - b.depth);
    for (const { pts: [a, b, c], colour } of faces) {
      const e = b.map((v, j) => v - a[j]), f = c.map((v, j) => v - a[j]);
      const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], len = Math.hypot(...n) || 1;
      const light = Math.abs(n[0] * -.42 + n[1] * .5 + n[2] * .76) / len;
      const lit = colour.map(v => v * mix(.66, 1.04, light));
      for (const v of [a, b, c]) vertex(page(v), lit, ground ? .84 : .82);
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

  // Numbers that match the parts list, led from the middle of each group
  function annotate(p, show) {
    if (show <= 0) { callouts.replaceChildren(); return; }
    const r = rotation(p), on = clamp(show), flat = p.model === 2;
    callouts.innerHTML = Models[p.model].map(({ planes, off }, i) => {
      const all = planes.flatMap(q => pose(q, off * p.apart, clock, 1, clock * .05));
      const mid = [0, 1, 2].map(k => all.reduce((s, v) => s + v[k], 0) / all.length);
      const [ax, ay] = [0, 1].map(k => (k ? p.y : p.x) + (k ? -1 : 1) * p.scale * (r[k][0] * mid[0] + r[k][1] * mid[1] + r[k][2] * mid[2]));
      // The sequence lies down, so its numbers alternate below and above it
      const side = i % 2 ? -1 : 1, bx = flat ? ax : p.x + p.scale * 2.75, by = flat ? ay + side * p.scale * 1.75 : ay;
      return `<circle cx="${ax}" cy="${ay}" r="1.5"/><path d="M${ax} ${ay}L${mix(ax, bx, on)} ${mix(ay, by, on)}"/><text x="${flat ? bx : bx + 12}" y="${(flat ? by + side * 12 : by) + 4.5}" opacity="${clamp(show * 3 - 2)}">${i + 1}</text>`;
    }).join('');
  }

  let y = null, current = -1;
  function draw(dt) {
    const still = calm.matches;
    y = still || y === null ? scrollY : mix(y, scrollY, 1 - Math.exp(-dt * 6));
    if (Math.abs(y - scrollY) < .3) y = scrollY;
    if (!still) clock += dt;
    pointer.sx = mix(pointer.sx, still ? 0 : pointer.x, 1 - Math.exp(-dt * 3));
    pointer.sy = mix(pointer.sy, still ? 0 : pointer.y, 1 - Math.exp(-dt * 3));

    const { k, e, t } = locate(y);
    const edge = t === 1 ? 0 : w * (1 - ease(t));
    const lean = p => ({ ...p, yaw: p.yaw + pointer.sx * (p.model === 2 || p.pitch > 80 ? 0 : 5), turn: p.turn + (p.model === 2 ? pointer.sx * 4 : 0), pitch: p.pitch > 80 ? p.pitch : p.pitch + pointer.sy * 3 });
    let now = lean(fit(POSES[k](ease(e)), field));

    if (k === 0) {
      // The plan tips up into the round while the colour changes
      if (t > 0) now = blend(now, lean(fit(POSES[1](0), field)), ease(clamp(t * 1.15)));
      sheet(0, edge, 0, [now]);
      sheet(edge, w, 1, [now]);
    } else {
      sheet(0, edge, k, [now]);
      if (k < 3) {
        const next = lean(fit(POSES[k + 1](0), field));
        next.shown = clamp(t * 1.5 - .3);
        sheet(edge, w, k + 1, [next]);
      } else {
        const boxes = cells.map(c => c.getBoundingClientRect());
        sheet(edge, w, 4, FINAL.map((f, i) => lean(fit({ ...whole, ...f, model: i, y: .46, small: true, palette: PALETTES[i + 1] }, boxes[i]))));
      }
    }
    annotate(now, k > 0 && t < .02 ? e * 2.2 - 1.2 : 0);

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
