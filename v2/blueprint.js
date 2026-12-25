/* Kundi Fund blueprints.
 *
 * Draws the constructions from models.js in parallel projection, as hairlines
 * that carry a soft colour gradient and grow fainter with depth. The sheet is
 * a fixed grid: text and parts list in one field, drawing in the other.
 * Scrolling opens each construction, then a straight edge crosses the sheet
 * and swaps text, drawing and ground together.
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

const LINE_V = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aEnd;       // which end, which side
layout(location = 1) in vec3 aA;
layout(location = 2) in vec3 aB;
layout(location = 3) in vec4 aPart;      // travel, spin, kind, weight
uniform mat3 uTurn;
uniform vec2 uCentre, uSize;             // pixels
uniform float uScale, uApart, uSpin, uWidth;
out vec3 vP;
out vec2 vAcross;                        // place in the drawing, for the gradient
out float vSide, vRun, vDepth;
flat out float vKind, vWeight;

vec3 place(vec3 p) {
  float a = uSpin * aPart.y, c = cos(a), s = sin(a);
  p.xz = mat2(c, s, -s, c) * p.xz;
  p.y += aPart.z == 3. ? p.y * uApart * 1.5 : aPart.x * uApart;
  return p;
}
void main() {
  vec3 pa = place(aA), pb = place(aB), qa = uTurn * pa, qb = uTurn * pb;
  vec2 a = vec2(qa.x, -qa.y) * uScale, b = vec2(qb.x, -qb.y) * uScale;
  float len = max(distance(a, b), 1e-4), w = uWidth * .5 + .75;
  vec2 d = (b - a) / len;
  vec2 at = uCentre + mix(a, b, aEnd.x) + d * (aEnd.x - .5) * .5 + vec2(-d.y, d.x) * aEnd.y * w;
  gl_Position = vec4(at.x / uSize.x * 2. - 1., 1. - at.y / uSize.y * 2., 0, 1);
  vP = mix(pa, pb, aEnd.x);
  vAcross = mix(qa.xy, qb.xy, aEnd.x);
  vDepth = mix(qa.z, qb.z, aEnd.x);
  vSide = aEnd.y * w;
  vRun = aEnd.x * len;
  vKind = aPart.z;
  vWeight = aPart.w;
}`;
const LINE_F = `#version 300 es
precision highp float;
uniform float uCut, uReach, uWidth, uDpr, uTime;
uniform vec3 uTintA, uTintB, uTintC;
in vec3 vP;
in vec2 vAcross;
in float vSide, vRun, vDepth;
flat in float vKind, vWeight;
out vec4 colour;
void main() {
  if (vP.y > uCut) discard;
  if (vKind == 2. && max(abs(vP.x), abs(vP.z)) > uReach) discard;
  float dash = abs(mod(vRun, 26.) - 21.);
  if (vKind == 1. && (uReach < 0. || (dash < 5. && dash > 1.5))) discard;
  float ink = clamp((uWidth * .5 + .5 / uDpr - abs(vSide)) * uDpr, 0., 1.);
  float t = .5 + dot(vAcross, vec2(.24, -.2)) + .12 * sin(uTime * .3 + vAcross.y);
  vec3 c = mix(mix(uTintA, uTintB, smoothstep(0., .5, t)), uTintC, smoothstep(.5, 1., t));
  colour = vec4(c, ink * vWeight * mix(.6, 1., smoothstep(-1.3, .7, vDepth)));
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
  e => ({ ...whole, model: 0, size: [8.4, 8.4], pitch: 90, roll: 0, yaw: 0, reach: 9 }),
  e => ({ ...whole, model: 0, size: [6.2, 6.6], pitch: 26, roll: 0, yaw: mix(38, 48, e), apart: e }),
  e => ({ ...whole, model: 1, size: [5.4, 7.6], pitch: 20, roll: -14, yaw: 20, apart: e }),
  e => ({ ...whole, model: 2, size: [9.2, 6.2], pitch: 22, turn: 32, roll: 66, yaw: 0, apart: e }),
];
// Three colours along each drawing: strong enough for a hairline on its ground
const TINTS = [
  [[.93, .33, .2], [.72, .3, .5], [.12, .4, .9]],
  [[.52, .68, 1], [.45, .87, 1], [.52, 1, .8]],
  [[0, .55, .5], [.3, .6, .22], [.88, .5, 0]],
  [[1, .78, .42], [1, .58, .48], [1, .55, .8]],
];
const ON_WHITE = [[.12, .4, .9], [.05, .52, .66], [0, .6, .45]], EMBER = [[.9, .5, .05], [.9, .32, .22], [.82, .2, .45]];
const FINAL = [
  { pitch: 26, turn: 0, roll: 0, yaw: 45, tint: ON_WHITE },
  { pitch: 18, turn: 0, roll: 0, yaw: 20, tint: TINTS[2] },
  { pitch: 22, turn: 32, roll: 60, yaw: 0, tint: EMBER },
];

// Where each numbered part is: height on the axis, radius on the page, travel when apart
const PARTS = [
  [[.7, 1.35, 1.05], [.35, 1.35, .525], [0, 1.35, 0], [-.35, 1.35, -.525], [-.7, 1.35, -1.05]],
  [[1.12, .95, 1.3], [.6, .8, .95], [-.6, .5, -.95], [-1.12, 1, -1.3]],
  [[1.2, 1.2, 1.7], [.72, .95, 1], [.15, .65, .15], [-.62, .62, -.75], [-1.25, .9, -1.7]],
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
  const { p: prog, u } = program(LINE_V, LINE_F);
  const models = Models.map(lines => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    layout(new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), [2], 0, false);
    return { array, count: layout(lines, [3, 3, 4], 1, true) };
  });
  gl.useProgram(prog);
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

  // The sheet between x0 and x1 (pixels), then any number of drawings in the drawing field
  function sheet(x0, x1, index, poses) {
    const ground = index % 2 ? 0 : 1;
    const a = Math.round(x0 * dpr), b = Math.round(x1 * dpr);
    if (b <= a) return;
    gl.scissor(a, 0, b - a, canvas.height);
    gl.clearColor(ground, ground, ground, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const l = Math.max(a, Math.round(field.left * dpr)), rgt = Math.min(b, Math.round(field.right * dpr));
    if (rgt <= l) return;
    gl.scissor(l, Math.round((h - field.bottom) * dpr), rgt - l, Math.round(field.height * dpr));
    for (const p of poses) {
      const { array, count } = models[p.model], r = rotation(p), tint = p.tint || TINTS[index];
      gl.uniformMatrix3fv(u.uTurn, false, [0, 1, 2].flatMap(j => [r[0][j], r[1][j], r[2][j]]));
      gl.uniform2f(u.uCentre, p.x, p.y);
      gl.uniform2f(u.uSize, w, h);
      gl.uniform1f(u.uScale, p.scale);
      gl.uniform1f(u.uApart, p.apart);
      gl.uniform1f(u.uSpin, clock * .22);
      gl.uniform1f(u.uTime, clock);
      gl.uniform1f(u.uCut, p.cut);
      gl.uniform1f(u.uReach, p.reach);
      gl.uniform1f(u.uWidth, p.reach < 0 ? .45 : .55);
      gl.uniform1f(u.uDpr, dpr);
      gl.uniform3fv(u.uTintA, tint[0]);
      gl.uniform3fv(u.uTintB, tint[1]);
      gl.uniform3fv(u.uTintC, tint[2]);
      gl.bindVertexArray(array);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }
  }

  // Numbered balloons that match the parts list
  function annotate(p, show) {
    if (show <= 0) { callouts.replaceChildren(); return; }
    const r = rotation(p), on = clamp(show), R = 11;
    callouts.innerHTML = PARTS[p.model].map(([y, radius, off], i) => {
      // The instruments lie down, so their numbers alternate below and above it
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
      // The plan tips up into the round while the colour changes
      if (t > 0) now = blend(now, lean(fit(POSES[1](0), field)), ease(clamp(t * 1.15)));
      sheet(0, edge, 0, [now]);
      sheet(edge, w, 1, [now]);
    } else {
      sheet(0, edge, k, [now]);
      if (k < 3) {
        const next = lean(fit(POSES[k + 1](0), field));
        next.cut = mix(-1.8, 3.7, ease(clamp(t * 1.5 - .15)));
        sheet(edge, w, k + 1, [next]);
      } else {
        const boxes = cells.map(c => c.getBoundingClientRect());
        sheet(edge, w, 4, FINAL.map((f, i) => lean(fit({ ...whole, ...f, model: i, size: [5.4, 6.4], y: .46, reach: -1 }, boxes[i]))));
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
