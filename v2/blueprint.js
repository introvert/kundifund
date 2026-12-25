/* Kundi Fund blueprints.
 *
 * Draws the machines from models.js the way a drafter would: parallel
 * projection, visible edges solid, hidden edges dotted, axes chained.
 * Scrolling takes each machine apart, then a straight edge crosses the sheet
 * and swaps black for white and one machine for the next.
 *
 * Plain WebGL2, no dependencies. */
{
const canvas = document.getElementById('blueprint');
const callouts = document.getElementById('callouts');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const sections = [...document.querySelectorAll('main section')];
const titles = [...document.querySelectorAll('main h1, main h2, main p')];
const links = [...document.querySelectorAll('nav a')];
const labels = [...document.querySelectorAll('.peak')];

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
const FILL_F = `#version 300 es
precision highp float;
uniform float uCut, uGround;
in float vY;
out vec4 colour;
void main() {
  if (vY > uCut) discard;
  colour = vec4(vec3(uGround), 1);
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
uniform vec4 uPlate[3];          // text boxes kept clear of lines: left, bottom, right, top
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
  for (int i = 0; i < 3; i++) if (all(greaterThan(px, uPlate[i].xy)) && all(lessThan(px, uPlate[i].zw))) discard;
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

/* Poses. x, y: centre in pixels; scale: pixels per unit; apart: 0 whole, 1 exploded
 * cut: nothing above this height is drawn; reach: how far the circuit traces run */
function pose(screen, e, w, h) {
  const tall = w < h, s = (wide, high) => tall ? high * Math.min(w, h * .56) : wide * Math.min(h, w * .62);
  const whole = { apart: 0, turn: 0, cut: 9, reach: 0 };
  switch (screen) {
    case 0: return { ...whole, model: 0, x: w * (tall ? .56 : .74), y: h * (tall ? .3 : .47), scale: s(.24, .27), pitch: 90, roll: 0, yaw: 0, cut: .315, reach: 12 };
    case 1: return { ...whole, model: 0, x: w * (tall ? .5 : .69), y: h * mix(tall ? .33 : .54, tall ? .37 : .56, e), scale: mix(s(.225, .25), s(.165, .175), e), pitch: 28, roll: 0, yaw: mix(38, 52, e), apart: e, reach: mix(1.9, 1.55, e) };
    case 2: return { ...whole, model: 1, x: w * (tall ? .5 : .69), y: h * (tall ? .33 : .5), scale: mix(s(.2, .24), s(.168, .2), e), pitch: 16, roll: mix(-24, -14, e), yaw: 20, apart: e };
    case 3: return { ...whole, model: 2, x: w * (tall ? .5 : .63), y: h * (tall ? .33 : .47), scale: mix(s(.205, .225), s(.15, .148), e), pitch: 22, turn: tall ? 30 : 32, roll: tall ? 48 : 66, yaw: 0, apart: e };
  }
}
const FINAL = [
  { pitch: 28, turn: 0, roll: 0, yaw: 45, size: 1 },
  { pitch: 14, turn: 0, roll: 0, yaw: 20, size: .78 },
  { pitch: 22, turn: 32, roll: 60, yaw: 0, size: .82 },
];

// Part names: [name, height on the axis, radius on the page, travel when apart]
const NAMES = [
  [['Heat sink', .9, 1.5, 1.35], ['Heat spreader', .38, 1.36, .75], ['Processor', .2, .75, .15], ['Substrate', .04, 1.55, -.55], ['Board', -.12, 1.5, -1.05]],
  [['Clamp', 1.75, .95, .5], ['Strand', 1.0, 1.2, 0], ['Base pair', -.3, .3, 0], ['Clamp', -1.75, .95, -.5]],
  [['Fan', 1.38, 1.2, 1.35], ['Compressor', .44, .8, .29], ['Combustor', -.48, .85, -.3], ['Turbine', -1.02, .78, -.7], ['Nozzle', -1.5, .85, -1.15]],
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
  const fill = program(FILL_V, FILL_F), line = program(LINE_V, LINE_F);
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

  let w, h, dpr, quality = 1;
  function resize() {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    dpr = Math.min(devicePixelRatio || 1, 2) * quality;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  // Where the page is: screen k, how far its machine is apart (e), and how far the edge has crossed (t)
  function locate(y) {
    let k = 0;
    while (k < 4 && y >= sections[k + 1]?.offsetTop) k++;
    if (k === 4) return { k: 3, e: 1, t: 1 };
    const vh = sections[4].offsetHeight, top = sections[k].offsetTop, leave = sections[k + 1].offsetTop - vh;
    return { k, e: clamp((y - top - vh * .1) / (leave - top - vh * .35)), t: clamp((y - leave) / vh) };
  }

  function plates() {
    const pad = 10;
    const seen = [document.querySelector('nav'), ...titles].map(el => el.getBoundingClientRect())
      .filter((b, i) => !i || (b.bottom > 0 && b.top < h)).slice(0, 3);
    return [0, 1, 2].flatMap(i => {
      const b = seen[i];
      return b ? [b.left - pad, h - b.bottom - pad, b.right + pad, h - b.top + pad].map(v => v * dpr) : [0, 0, 0, 0];
    });
  }

  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    pointer.x = e.clientX / w * 2 - 1;
    pointer.y = e.clientY / h * 2 - 1;
  }, { passive: true });

  let clock = 0, boxes;

  // The sheet between x0 and x1 (pixels), then any number of machines on it
  function sheet(x0, x1, ground, poses) {
    const a = Math.round(x0 * dpr), b = Math.round(x1 * dpr);
    if (b <= a) return;
    gl.scissor(a, 0, b - a, canvas.height);
    gl.clearColor(ground, ground, ground, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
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
      gl.depthMask(true);
      gl.depthFunc(gl.LEQUAL);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.bindVertexArray(m.fill);
      gl.drawArrays(gl.TRIANGLES, 0, m.corners);
      gl.disable(gl.POLYGON_OFFSET_FILL);

      set(line);
      gl.uniform1f(line.u.uDpr, dpr);
      gl.uniform1f(line.u.uReach, p.reach);
      gl.uniform4fv(line.u.uPlate, boxes);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.bindVertexArray(m.line);
      for (const hidden of p.small ? [0] : [1, 0]) {
        gl.depthFunc(hidden ? gl.GREATER : gl.LEQUAL);
        gl.uniform1f(line.u.uHidden, hidden);
        gl.uniform1f(line.u.uWidth, hidden || p.small ? .8 : 1.15);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m.edges);
      }
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    }
  }

  function annotate(p, show) {
    if (show <= 0 || w <= 700) { callouts.replaceChildren(); return; }
    const r = rotation(p), on = clamp(show);
    callouts.innerHTML = NAMES[p.model].map(([name, y, radius, off], i) => {
      const up = y + off * p.apart, flat = p.model === 2;
      // The turbine lies down, so its names alternate below and above it
      const side = i % 2 ? -1 : 1;
      const ax = p.x + (r[0][1] * up + (flat ? 0 : radius)) * p.scale, ay = p.y - (r[1][1] * up - (flat ? side * radius : 0)) * p.scale;
      const lx = flat ? ax : p.x + p.scale * 2.15, ly = flat ? ay + side * p.scale * .65 : ay;
      const bx = mix(ax, lx, on), by = mix(ay, ly, on);
      return `<circle cx="${ax}" cy="${ay}" r="2.5"/><path d="M${ax} ${ay}L${bx} ${by}"/><text x="${flat ? lx : lx + 8}" y="${ly + (flat ? 5 + side * 14 : 5)}" text-anchor="${flat ? 'middle' : 'start'}" opacity="${clamp(show * 3 - 2)}">${name}</text>`;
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
    boxes = plates();

    const { k, e, t } = locate(y);
    const g = k % 2 ? 0 : 1, edge = w * (1 - ease(t));
    const lean = p => ({ ...p, yaw: p.yaw + pointer.sx * (p.model === 2 ? 0 : p.pitch > 80 ? 1.5 : 7), turn: p.turn + (p.model === 2 ? pointer.sx * 6 : 0), pitch: Math.min(90, p.pitch + pointer.sy * 5) });
    let now = lean(pose(k, ease(e), w, h));

    if (k === 0) {
      // The plan of the processor tips up into the round while the colour changes
      if (t > 0) now = blend(now, lean(pose(1, 0, w, h)), ease(clamp(t * 1.15)));
      if (t > 0) now.cut = mix(.315, 1.4, ease(clamp(t * 1.6 - .6)));
      sheet(0, edge, 1, [now]);
      sheet(edge, w, 0, [now]);
    } else {
      sheet(0, edge, g, [now]);
      if (k < 3) {
        const next = lean(pose(k + 1, 0, w, h));
        next.cut = mix(-2.8, 2.8, ease(clamp(t * 1.3 - .25)));
        sheet(edge, w, 1 - g, [next]);
      } else {
        const tall = w < h, unit = tall ? Math.min(h * .066, w * .18) : Math.min(w * .078, h * .15);
        const spots = [0, 1, 2].map(i => tall ? [w * .5, h * (.18 + i * .275)] : [w * (1 + i * 2) / 6, h * .42]);
        sheet(edge, w, 1, FINAL.map((f, i) => lean({ ...f, model: i, x: spots[i][0], y: spots[i][1], scale: unit * f.size, apart: 0, cut: 9, reach: -1, small: true })));
        labels.forEach((el, i) => {
          el.style.opacity = clamp(t * 6 - 5);
          el.style.transform = `translate(${spots[i][0]}px, ${spots[i][1] + unit * (tall ? 1.72 : 2.1)}px) translate(-50%, 0)`;
        });
      }
    }
    annotate(now, k > 0 && t < .02 ? e * 2.2 - 1.2 : 0);

    // Fade text before it slides under the header
    titles.forEach(el => { el.style.opacity = clamp((el.getBoundingClientRect().top - 60) / 50); });

    const near = k + (t > .5 ? 1 : 0);
    if (near !== current) {
      current = near;
      document.body.classList.toggle('at-top', near === 0);
      document.body.classList.toggle('at-end', near === 4);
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
  resize();
  new ResizeObserver(() => { resize(); draw(0); }).observe(canvas);
  addEventListener('scroll', () => { if (calm.matches) draw(0); }, { passive: true });
  calm.addEventListener('change', () => requestAnimationFrame(frame));
  requestAnimationFrame(frame);
}

document.body.classList.add('at-top');
canvas.addEventListener('webglcontextlost', e => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => location.reload());
if (gl) start();
else document.body.classList.add('flat');
}
