/* Kundi Fund sheet.
 *
 * Draws the objects from shapes.js as hairlines on a clear film. The page is a
 * fixed grid: text and parts list in one field, one object in the other.
 * Scrolling turns the object, then a straight edge crosses the page and swaps
 * text, ground and object at once.
 *
 * Colour comes only from the film, the way it does on a soap bubble: it depends
 * on the thickness of the film and the angle it is seen at, so it gathers where
 * the surface turns away and moves as the object turns. On black the film adds
 * light, on white it takes light away; neither depends on the order of drawing,
 * so nothing needs sorting. WebGL2, no dependencies. */
{
const canvas = document.getElementById('drawing');
const callouts = document.getElementById('callouts');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const sections = [...document.querySelectorAll('main section')];
const sheets = sections.map(s => s.firstElementChild);
const area = document.getElementById('frame');
const cells = [...document.querySelectorAll('.cells a')];
const PARTS = sections.map(s => s.querySelectorAll('ol li').length);
const links = [...document.querySelectorAll('nav a')];

// Every shader places points the same way: a slow swell, the pose, a little perspective
const PLACE = `#version 300 es
precision highp float;
uniform mat3 uTurn;
uniform vec2 uSize, uCentre;             // pixels
uniform float uScale, uTime, uRise;
vec3 place(vec3 p) {
  p += .014 * sin(p.yzx * 3.1 + uTime * vec3(.31, .23, .27));
  vec3 q = uTurn * p;
  return vec3(uCentre + vec2(q.x, -q.y) * uScale / (1. - q.z * .13), q.z);
}
vec4 page(vec2 p) { return vec4(p.x / uSize.x * 2. - 1., 1. - p.y / uSize.y * 2., 0, 1); }
float near(float z) { return clamp(z * .5 + .5, 0., 1.); }
`;
const FILM = [PLACE + `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
out vec3 vNormal, vPos;
out float vNear;
void main() {
  vec3 p = place(aPos);
  gl_Position = page(p.xy);
  vNormal = uTurn * aNormal;
  vPos = aPos;
  vNear = near(p.z);
}`, `#version 300 es
precision highp float;
uniform float uGround, uTime, uRise, uFilm;
in vec3 vNormal, vPos;
in float vNear;
out vec4 colour;
void main() {
  float facing = abs(normalize(vNormal).z);
  // Light that crosses the film and comes back is out of step by twice its thickness
  float thick = uFilm + .05 * sin(vPos.y * 2.1 + uTime * .11) + .05 * sin(vPos.x * 1.7 - vPos.z * 1.3 - uTime * .08);
  float path = thick * sqrt(1. - (1. - facing * facing) / 1.77);
  vec3 film = .5 - .5 * cos(6.2832 * path * vec3(1., 1.2, 1.46));
  film = mix(vec3(dot(film, vec3(.3, .5, .2))), film, .7);
  float amount = (.035 + .5 * pow(1. - facing, 2.2)) * mix(.45, 1., vNear) * smoothstep(.5, 1., uRise);
  colour = vec4(uGround > .5 ? 1. - (1. - film) * amount * .8 : film * amount, 1);
}`];
// A segment is a thin quad; corner.x runs along it, corner.y across
const LINE = [PLACE + `
layout(location = 0) in vec3 aFrom;
layout(location = 1) in vec3 aTo;
layout(location = 2) in float aStart;
uniform float uWidth, uPixel;            // half the width of the line, one device pixel
out float vInk, vSide;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, (gl_VertexID >> 1) * 2 - 1);
  vec3 a = place(aFrom), b = place(aTo), p = mix(a, b, corner.x);
  vec2 d = b.xy - a.xy;
  d /= max(length(d), 1e-4);
  vSide = corner.y * (uWidth + uPixel);
  gl_Position = page(p.xy + vec2(-d.y, d.x) * vSide);
  vInk = mix(.1, .72, near(p.z) * near(p.z)) * smoothstep(aStart, aStart + .12, uRise * 1.15);
}`, `#version 300 es
precision highp float;
uniform float uGround, uWidth, uPixel, uInk;
in float vInk, vSide;
out vec4 colour;
void main() {
  float ink = uInk * vInk * clamp((uWidth - abs(vSide)) / uPixel + .5, 0., 1.);
  colour = vec4(vec3(uGround > .5 ? 1. - ink : ink), 1);
}`];
const DOT = [PLACE + `
layout(location = 0) in vec3 aPos;
uniform float uDot;                      // diameter in device pixels
out float vInk;
void main() {
  vec3 p = place(aPos);
  gl_Position = page(p.xy);
  gl_PointSize = uDot * mix(.6, 1., near(p.z));
  vInk = mix(.2, 1., near(p.z)) * smoothstep(.3, .8, uRise);
}`, `#version 300 es
precision mediump float;
uniform float uGround;
in float vInk;
out vec4 colour;
void main() {
  float ink = vInk * smoothstep(.5, .3, length(gl_PointCoord - .5));
  colour = vec4(vec3(uGround > .5 ? 1. - ink : ink), 1);
}`];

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

/* Poses, one for each object. x, y: centre, as a share of the field; size: units
 * that must fit the field; film: thickness, which sets the range of colours;
 * scale (added by fit): pixels per unit */
const whole = { x: .5, y: .5, turn: 0, roll: 0, yaw: 0, pitch: 0, size: 3 };
const POSES = [
  e => ({ ...whole, form: 0, film: 1.3, pitch: 16 }),
  e => ({ ...whole, form: 1, film: 1.5, size: 3.3, pitch: mix(62, 38, e), yaw: e * 50 }),
  e => ({ ...whole, form: 2, film: 1.75, size: 3.2, pitch: mix(16, 6, e), roll: mix(16, 10, e), yaw: e * 60 }),
  e => ({ ...whole, form: 3, film: 1, pitch: mix(16, 26, e), yaw: e * 50 }),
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

function start() {
  const film = program(...FILM), line = program(...LINE), point = program(...DOT);
  const objects = Shapes.map(({ film: f, lines, dots }) => {
    // A vertex array for data with the given attribute sizes
    const array = (data, sizes, each) => {
      const vao = gl.createVertexArray(), buffer = gl.createBuffer(), stride = sizes.reduce((a, b) => a + b) * 4;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      sizes.reduce((offset, size, i) => {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, offset);
        gl.vertexAttribDivisor(i, each);
        return offset + size * 4;
      }, 0);
      return { vao, buffer, count: data ? data.length * 4 / stride : 0 };
    };
    return { film: array(f, [3, 3], 0), lines: array(lines, [3, 3, 1], 1), points: array(null, [3], 0), dots };
  });
  gl.enable(gl.SCISSOR_TEST);
  gl.enable(gl.BLEND);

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

  // Draws one object: its film, then its lines, then the points on it
  function draw(p, ground) {
    const { film: skin, lines, points, dots } = objects[p.form];
    const turn = rotation({ ...p, yaw: p.yaw + clock * 3 }), small = p.small;
    const use = ({ p: prog, u }, { vao }) => {
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.uniformMatrix3fv(u.uTurn, true, turn.flat());
      gl.uniform2f(u.uSize, w, h);
      gl.uniform2f(u.uCentre, p.x, p.y);
      gl.uniform1f(u.uScale, p.scale);
      gl.uniform1f(u.uTime, clock);
      gl.uniform1f(u.uRise, rise);
      gl.uniform1f(u.uGround, ground);
      return u;
    };
    if (ground) gl.blendFunc(gl.ZERO, gl.SRC_COLOR); else gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniform1f(use(film, skin).uFilm, p.film);
    gl.drawArrays(gl.TRIANGLES, 0, skin.count);
    const u = use(line, lines);
    gl.uniform1f(u.uWidth, small ? .25 : .36);
    gl.uniform1f(u.uPixel, 1 / dpr);
    gl.uniform1f(u.uInk, clamp(p.scale / 180, .6)); // lighter where the lines crowd together
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lines.count);
    gl.uniform1f(use(point, points).uDot, (small ? 2 : 3.6) * dpr);
    const at = new Float32Array(dots(clock).flat());
    gl.bindBuffer(gl.ARRAY_BUFFER, points.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, at, gl.STREAM_DRAW);
    gl.drawArrays(gl.POINTS, 0, at.length / 3);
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
    for (const p of poses) draw(p, ground);
  }

  // Numbers that match the parts list, evenly spaced beside the object
  function annotate(p, show) {
    if (show <= 0) { callouts.replaceChildren(); return; }
    const parts = PARTS[p.form], on = ease(clamp(show)), x = p.x + p.scale * p.size * .455;
    callouts.innerHTML = Array.from({ length: parts }, (_, i) => {
      const y = p.y + p.scale * p.size * .27 * (2 * i / (parts - 1) - 1);
      return `<path d="M${x - p.scale * p.size * .06 * on} ${y}H${x}"/><text x="${x + 12}" y="${y + 4.5}" opacity="${clamp(show * 3 - 2)}">${i + 1}</text>`;
    }).join('');
  }

  let y = null, current = -1;
  function update(dt) {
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
      sheet(edge, w, 4, boxes.map((box, i) => lean(fit({ ...POSES[i + 1](1), y: .46, size: 2.9, small: true }, box))));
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
    update(Math.min(ms / 1000, .05));
    if (!calm.matches) requestAnimationFrame(frame);
  }
  document.body.classList.add('drawn');
  // A link reached with the keyboard brings its sheet with it
  sections.forEach((s, i) => s.addEventListener('focusin', () => { if (i !== current) s.scrollIntoView(); }));
  resize();
  new ResizeObserver(() => { resize(); update(0); }).observe(canvas);
  addEventListener('scroll', () => { if (calm.matches) update(0); }, { passive: true });
  calm.addEventListener('change', () => requestAnimationFrame(frame));
  requestAnimationFrame(frame);
}

canvas.addEventListener('webglcontextlost', e => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => location.reload());
if (gl) start();
}
