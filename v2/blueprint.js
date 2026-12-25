/* Kundi Fund blueprints.
 *
 * Draws the machines from models.js the way a drafter would: parallel
 * projection, visible edges solid, hidden edges dotted, axes chained.
 * The sheet is a fixed grid: text and parts list in one field, drawing in the
 * other. Scrolling takes each machine apart, then a straight edge crosses the
 * sheet and swaps text, machine and colour together.
 *
 * Plain WebGL2, no dependencies. */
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

const PLACE = `#version 300 es
precision highp float;
uniform mat3 uTurn;
uniform vec2 uCentre, uSize;     // pixels
uniform float uScale, uApart, uSpin, uUnzip;
vec3 place(vec3 p, vec3 off, float spin) {
  float a = uSpin * spin, c = cos(a), s = sin(a);
  p.xz = mat2(c, s, -s, c) * p.xz;
  off.x *= mix(1., smoothstep(-1.7, 1.7, p.y), uUnzip);
  return p + off * uApart;
}
vec4 project(vec3 p) {
  vec3 q = uTurn * p;
  vec2 px = uCentre + vec2(q.x, -q.y) * uScale;
  return vec4(px.x / uSize.x * 2. - 1., 1. - px.y / uSize.y * 2., -q.z * .08, 1);
}`;

const FILL_V = PLACE + `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aOff;
layout(location = 2) in float aSpin;
out float vY;
void main() {
  vec3 p = place(aPos, aOff, aSpin);
  vY = p.y;
  gl_Position = project(p);
}`;
// The paper: white or black with two soft, slowly drifting colours in the drawing field
const PAPER = `#version 300 es
precision highp float;
uniform float uGround, uTime;
uniform vec4 uField;             // centre and half size, in drawing-buffer pixels
uniform vec3 uTintA, uTintB;
vec3 paper() {
  vec2 p = (gl_FragCoord.xy - uField.xy) / uField.zw;
  vec2 a = vec2(-.32 + .16 * sin(uTime * .13), .3 + .14 * cos(uTime * .11));
  vec2 b = vec2(.36 + .14 * cos(uTime * .1), -.28 + .16 * sin(uTime * .12));
  float wa = exp(-dot(p - a, p - a) * 2.4), wb = exp(-dot(p - b, p - b) * 2.4);
  vec3 c = uGround > .5 ? 1. - (1. - uTintA) * wa - (1. - uTintB) * wb : uTintA * wa + uTintB * wb;
  // A trace of noise keeps the dark gradients from banding
  return c + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
}`;
const PAPER_V = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1, 1, 1); }`;
const PAPER_F = PAPER + `
out vec4 colour;
void main() { colour = vec4(paper(), 1); }`;

const FILL_F = PAPER + `
uniform float uCut;
in float vY;
out vec4 colour;
void main() {
  if (vY > uCut) discard;
  colour = vec4(paper(), 1);
}`;

const LINE_V = PLACE + `
layout(location = 0) in vec2 aEnd;       // which end, which side
layout(location = 1) in vec3 aA;
layout(location = 2) in vec3 aB;
layout(location = 3) in vec3 aN;
layout(location = 4) in vec3 aM;
layout(location = 5) in vec3 aOff;
layout(location = 6) in vec2 aSpinKind;
uniform float uWidth, uHidden;
out vec3 vP;
out float vSide, vRun;
flat out float vKind;
void main() {
  float a = uSpin * aSpinKind.x, c = cos(a), s = sin(a), kind = aSpinKind.y;
  vec3 n = aN, m = aM;
  n.xz = mat2(c, s, -s, c) * n.xz;
  m.xz = mat2(c, s, -s, c) * m.xz;
  // A smooth edge shows only where the surface turns away from the viewer
  bool drop = kind == 0. && (uTurn * n).z * (uTurn * m).z > 0.;
  if (drop || (uHidden > .5 && kind != 1.)) { gl_Position = vec4(2, 2, 2, 1); return; }

  vec3 pa = place(aA, aOff, aSpinKind.x), pb = place(aB, aOff, aSpinKind.x);
  vec4 qa = project(pa), qb = project(pb);
  vec2 d = (qb.xy - qa.xy) * uSize * .5;
  float len = max(length(d), 1e-4), w = uWidth * .5 + .75;
  d /= len;
  vec2 grow = d * (aEnd.x * 2. - 1.) * .35 + vec2(-d.y, d.x) * aEnd.y * w;
  gl_Position = mix(qa, qb, aEnd.x);
  gl_Position.xy += grow / uSize * 2.;
  gl_Position.z -= .0012;
  vP = mix(pa, pb, aEnd.x);
  vSide = aEnd.y * w;
  vRun = aEnd.x * len;
  vKind = kind;
}`;
const LINE_F = `#version 300 es
precision highp float;
uniform float uCut, uReach, uGround, uWidth, uHidden, uDpr;
in vec3 vP;
in float vSide, vRun;
flat in float vKind;
out vec4 colour;
void main() {
  if (vP.y > uCut) discard;
  if (vKind == 3. && max(abs(vP.x), abs(vP.z)) > uReach) discard;
  if (vKind == 2. && uReach < 0.) discard;
  if (vKind == 2. && abs(mod(vRun, 26.) - 21.) < 5. && abs(mod(vRun, 26.) - 21.) > 1.5) discard;
  vec2 px = gl_FragCoord.xy;
  if (uHidden > .5 && mod(px.x + px.y * .62, 6. * uDpr) > 1.6 * uDpr) discard;
  float ink = clamp((uWidth * .5 + .5 / uDpr - abs(vSide)) * uDpr, 0., 1.);
  colour = vec4(vec3(1. - uGround), ink);
}`;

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

/* Poses. scale: pixels per unit; apart: 0 whole, 1 exploded; size: units that
 * must fit the drawing field; cut: nothing above this height is drawn;
 * reach: how far the circuit traces run */
const whole = { x: .5, y: .5, apart: 0, turn: 0, cut: 9, reach: 0 };
const POSES = [
  e => ({ ...whole, model: 0, size: [9.4, 9.4], pitch: 90, roll: 0, yaw: 0, cut: .315, reach: 12 }),
  e => ({ ...whole, model: 0, size: [6.2, 7.1], y: mix(.5, .54, e), pitch: 28, roll: 0, yaw: mix(38, 48, e), apart: e, reach: 1.6 }),
  e => ({ ...whole, model: 1, size: [5.4, 7.3], pitch: 16, roll: -14, yaw: 20, apart: e }),
  e => ({ ...whole, model: 2, size: [9.2, 6.2], x: mix(.5, .48, e), pitch: 22, turn: 32, roll: 66, yaw: 0, apart: e }),
];
// Two colours per sheet, pale on white and deep on black
const TINTS = [
  [[1, .83, .74], [.78, .88, 1]],
  [[.06, .14, .34], [.02, .22, .25]],
  [[.83, .95, .87], [1, .94, .79]],
  [[.33, .13, .06], [.25, .06, .17]],
  [[.8, .93, .9], [1, .85, .78]],
];
const FINAL = [
  { pitch: 28, turn: 0, roll: 0, yaw: 45 },
  { pitch: 14, turn: 0, roll: 0, yaw: 20 },
  { pitch: 22, turn: 32, roll: 60, yaw: 0 },
];

// Where each numbered part is: height on the axis, radius on the page, travel when apart
const PARTS = [
  [[.9, 1.5, 1.35], [.38, 1.36, .75], [.2, .75, .15], [.04, 1.55, -.55], [-.12, 1.5, -1.05]],
  [[1.75, 1.0, .5], [1.0, 1.2, 0], [-.3, .3, 0], [-1.75, 1.0, -.5]],
  [[1.38, 1.2, 1.35], [.44, .8, .29], [-.48, .85, -.3], [-1.02, .78, -.7], [-1.5, .85, -1.15]],
];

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

// One vertex array per layout: sizes in floats, `each` = instanced
function layout(data, sizes, first, each) {
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const stride = sizes.reduce((a, b) => a + b);
  let at = 0;
  sizes.forEach((n, i) => {
    gl.enableVertexAttribArray(first + i);
    gl.vertexAttribPointer(first + i, n, gl.FLOAT, false, stride * 4, at * 4);
    gl.vertexAttribDivisor(first + i, each ? 1 : 0);
    at += n;
  });
  return data.length / stride;
}

function start() {
  const fill = program(FILL_V, FILL_F), line = program(LINE_V, LINE_F), back = program(PAPER_V, PAPER_F);
  const blank = gl.createVertexArray();
  const models = Models.map(make => {
    const { fill: f, edges } = make(), m = { fill: gl.createVertexArray(), line: gl.createVertexArray() };
    gl.bindVertexArray(m.fill);
    m.corners = layout(f, [3, 3, 1], 0, false);
    gl.bindVertexArray(m.line);
    layout(new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), [2], 0, false);
    m.edges = layout(edges, [3, 3, 3, 3, 3, 2], 1, true);
    return m;
  });
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.SCISSOR_TEST);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.polygonOffset(1, 2);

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

  // The sheet between x0 and x1 (pixels), then any number of machines in the drawing field
  function sheet(x0, x1, index, poses) {
    const ground = index % 2 ? 0 : 1;
    const a = Math.round(x0 * dpr), b = Math.round(x1 * dpr);
    if (b <= a) return;
    gl.scissor(a, 0, b - a, canvas.height);
    gl.clearColor(ground, ground, ground, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const tint = u => {
      gl.uniform1f(u.uGround, ground);
      gl.uniform1f(u.uTime, clock);
      gl.uniform4f(u.uField, (field.left + field.width / 2) * dpr, (h - field.top - field.height / 2) * dpr, field.width / 2 * dpr, field.height / 2 * dpr);
      gl.uniform3fv(u.uTintA, TINTS[index][0]);
      gl.uniform3fv(u.uTintB, TINTS[index][1]);
    };
    gl.useProgram(back.p);
    tint(back.u);
    gl.bindVertexArray(blank);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const l = Math.max(a, Math.round(field.left * dpr)), rgt = Math.min(b, Math.round(field.right * dpr));
    if (rgt <= l) return;
    gl.scissor(l, Math.round((h - field.bottom) * dpr), rgt - l, Math.round(field.height * dpr));
    for (const p of poses) {
      const m = models[p.model], r = rotation(p);
      const turn = [0, 1, 2].flatMap(j => [r[0][j], r[1][j], r[2][j]]);
      const set = ({ p: prog, u }) => {
        gl.useProgram(prog);
        gl.uniformMatrix3fv(u.uTurn, false, turn);
        gl.uniform2f(u.uCentre, p.x, p.y);
        gl.uniform2f(u.uSize, w, h);
        gl.uniform1f(u.uScale, p.scale);
        gl.uniform1f(u.uApart, p.apart);
        gl.uniform1f(u.uSpin, clock * .22);
        gl.uniform1f(u.uUnzip, p.model === 1 ? 1 : 0);
        gl.uniform1f(u.uCut, p.cut);
        gl.uniform1f(u.uGround, ground);
      };
      set(fill);
      tint(fill.u);
      gl.depthMask(true);
      gl.depthFunc(gl.LEQUAL);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.bindVertexArray(m.fill);
      gl.drawArrays(gl.TRIANGLES, 0, m.corners);
      gl.disable(gl.POLYGON_OFFSET_FILL);

      set(line);
      gl.uniform1f(line.u.uDpr, dpr);
      gl.uniform1f(line.u.uReach, p.reach);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.bindVertexArray(m.line);
      for (const hidden of p.small ? [0] : [1, 0]) {
        gl.depthFunc(hidden ? gl.GREATER : gl.LEQUAL);
        gl.uniform1f(line.u.uHidden, hidden);
        gl.uniform1f(line.u.uWidth, hidden ? .7 : p.small ? .8 : 1);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m.edges);
      }
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    }
  }

  // Numbered balloons that match the parts list
  function annotate(p, show) {
    if (show <= 0) { callouts.replaceChildren(); return; }
    const r = rotation(p), on = clamp(show), R = 11;
    callouts.innerHTML = PARTS[p.model].map(([y, radius, off], i) => {
      // The turbine lies down, so its numbers alternate below and above it
      const up = y + off * p.apart, flat = p.model === 2, side = i % 2 ? -1 : 1;
      const ax = p.x + (r[0][1] * up + (flat ? 0 : radius)) * p.scale, ay = p.y - (r[1][1] * up - (flat ? side * radius : 0)) * p.scale;
      const bx = flat ? ax : p.x + p.scale * 2.15, by = flat ? ay + side * p.scale * .5 : ay;
      return `<path d="M${ax} ${ay}L${mix(ax, bx, on)} ${mix(ay, by, on)}"/><g opacity="${clamp(show * 3 - 2)}"><circle cx="${flat ? bx : bx + R}" cy="${flat ? by + side * R : by}" r="${R}"/><text x="${flat ? bx : bx + R}" y="${(flat ? by + side * R : by) + 4.5}">${i + 1}</text></g>`;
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
      // The plan of the processor tips up into the round while the colour changes
      if (t > 0) now = blend(now, lean(fit(POSES[1](0), field)), ease(clamp(t * 1.15)));
      if (t > 0) now.cut = mix(.315, 1.4, ease(clamp(t * 1.6 - .6)));
      sheet(0, edge, 0, [now]);
      sheet(edge, w, 1, [now]);
    } else {
      sheet(0, edge, k, [now]);
      if (k < 3) {
        const next = lean(fit(POSES[k + 1](0), field));
        next.cut = mix(-2.8, 2.8, ease(clamp(t * 1.3 - .25)));
        sheet(edge, w, k + 1, [next]);
      } else {
        const boxes = cells.map(c => c.getBoundingClientRect());
        sheet(edge, w, 4, FINAL.map((f, i) => lean(fit({ ...whole, ...f, model: i, size: [5.4, 6.4], y: .46, reach: -1, small: true }, boxes[i]))));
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
