/* Kundi Fund terrain.
 *
 * One landscape, drawn only as contour lines. It opens as a rough survey map
 * seen from above. Scrolling flies the camera to each of its three summits,
 * where the noise falls away and leaves a pure geometric landform. The ground
 * flips between white and black in the shape of the summit being approached.
 *
 * Plain WebGL2, no dependencies.
 */
{
const canvas = document.getElementById('terrain');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const sections = [...document.querySelectorAll('main section')];
const links = [...document.querySelectorAll('nav a')];
const titles = [...document.querySelectorAll('main h1, main h2, main p')];
const labels = [...document.querySelectorAll('.peak')];

const FIELD = `#version 300 es
precision highp float;
uniform float uTime, uBase, uRise;
uniform vec2 uRamp;        // direction in which the survey map climbs
uniform vec2 uPos[3];      // summit positions
uniform vec3 uAmp;         // 1 = standing, 0 = sunk below sea level
uniform vec3 uRough;       // 1 = natural, 0 = pure geometry
uniform vec3 uPointer;     // xz, strength

vec2 hash(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453) * 2. - 1.;
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(dot(hash(i), f), dot(hash(i + vec2(1, 0)), f - vec2(1, 0)), u.x),
             mix(dot(hash(i + vec2(0, 1)), f - vec2(0, 1)), dot(hash(i + 1.), f - 1.), u.x), u.y);
}
float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.) / k;
  return min(a, b) - h * h * k * .25;
}
float smax(float a, float b, float k) { return -smin(-a, -b, k); }

// AI: one node and its connections
float ai(vec2 p) {
  float d = length(p) - .2;
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.0471976, beat = .05 * sin(uTime * .9 + a * 2.);
    d = smin(d, length(p - .72 * vec2(cos(a), sin(a))) + beat, .16);
  }
  return .86 - d / 1.05;
}
// Biotech: a cell dividing (Cassini ovals)
float biotech(vec2 p) {
  float a = .56 + .07 * sin(uTime * .5);
  float r1 = dot(p - vec2(a, 0), p - vec2(a, 0)), r2 = dot(p + vec2(a, 0), p + vec2(a, 0));
  return 1.08 - pow((r1 + .012) * (r2 + .012), .25) / 1.1;
}
// Technology: a chip, square rim around a sunken core
float technology(vec2 p) {
  vec2 q = abs(p);
  float d = max(q.x, q.y) - .42 - .04 * sin(uTime * .6);
  return .97 - sqrt(d * d + .0012) / .95;
}
float summit(int i, vec2 p) {
  p -= uPos[i];
  return i == 0 ? ai(p) : i == 1 ? biotech(p) : technology(p);
}

float height(vec2 p) {
  float t = uTime * .035;
  vec2 warp = vec2(noise(p * .8 + t) + .28 * noise(p * 2.1 - t), noise(p * .8 + 40. - t) + .28 * noise(p * 2.1 + 70.));
  float ground = dot(p, uRamp) + .95 * noise(p * .42 + 3.7 + t) + .12 * noise(p * 1.15 - t) - .12;
  float h = min(ground, .5 + .25 * ground) - (1. - uBase) * 3.;
  for (int i = 0; i < 3; i++)
    h = smax(h, summit(i, p + warp * .85 * uRough[i]) - (1. - uAmp[i]) * 1.15, .06 + .3 * uRough[i]);
  vec2 m = p - uPointer.xy;
  return h - (1. - uRise) * 1.5 + uPointer.z * .26 * exp(-dot(m, m) * 2.6);
}`;

const VERT = FIELD + `
in vec2 aPos;
uniform vec2 uCentre, uShift;
uniform float uSpan, uLift;
uniform mat4 uView;
out vec2 vP;
void main() {
  vP = aPos * uSpan + uCentre;
  float h = height(vP);
  gl_Position = uView * vec4(vP.x, max(h, 0.) * uLift, vP.y, 1);
  gl_Position.xy += uShift * gl_Position.w;
}`;

const FRAG = FIELD + `
in vec2 vP;
uniform float uGround, uFlood, uDpr;
uniform int uSource;
uniform vec4 uPlate[3];     // text boxes kept clear of lines: left, bottom, right, top
out vec4 colour;
void main() {
  float h = height(vP), steps = h * 9. - uTime * .07, w = max(fwidth(steps), 1e-5);
  float line = abs(fract(steps - .5) - .5) / w;          // distance to line, in pixels
  float ink = 1. - smoothstep(-.5, .5, line - .58 * uDpr);
  ink *= 1. - smoothstep(.36, .7, w);                    // lines too dense to resolve
  float sea = h / max(fwidth(h), 1e-5);
  ink *= clamp(sea, 0., 1.) * smoothstep(0., .03, h);
  for (int i = 0; i < 3; i++) {
    vec4 b = uPlate[i];
    if (all(greaterThan(gl_FragCoord.xy, b.xy)) && all(lessThan(gl_FragCoord.xy, b.zw))) ink = 0.;
  }

  float g = summit(uSource, vP) - uFlood;                // inversion spreads from the summit
  float flip = clamp(g / max(fwidth(g), 1e-5) + .5, 0., 1.);
  float ground = mix(uGround, 1. - uGround, flip);
  colour = vec4(vec3(mix(ground, 1. - ground, ink)), 1);
}`;

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error([gl.getProgramInfoLog(p), ...gl.getAttachedShaders(p).map(s => gl.getShaderInfoLog(s))].join('\n'));
  }
  return p;
}

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * t * (t * (t * 6 - 15) + 10);
// Interpolates numbers and (nested) arrays of numbers
const blend = (a, b, t) => Array.isArray(a) ? a.map((v, i) => blend(v, b[i], t)) : mix(a, b, t);

/* Camera stops, one per section.
 * at: point looked at · dist · pitch: 90 is straight down · yaw
 * lift: vertical scale, low for maps so that no slope hides another
 * shift: where that point lands on screen, -1..1 */
function stops(aspect) {
  const tall = aspect < 1;
  const map = tall ? [[-.75, -2.5], [1.15, -1.45], [-.55, -.3]] : [[.5, -1.75], [3, -.85], [1.9, 1.55]];
  const row = tall ? [[0, -4], [0, 0], [0, 3.7]] : [[-3.7, 0], [0, 0], [3.7, 0]];
  const near = tall ? clamp(5 / aspect, 7, 11.5) : clamp(11.5 / aspect, 6.2, 9);
  const shift = tall ? [0, .3] : [.36, .04];
  const visit = (i, yaw, pitch) => ({
    pos: map, amp: [0, 1, 2].map(k => +(k === i)), rough: [0, 0, 0], base: 0,
    at: map[i], dist: near, pitch, yaw, shift, lift: 1,
  });
  return [
    { pos: map, amp: [1, 1, 1], rough: [1, 1, 1], base: 1, at: [0, 0], dist: tall ? 11.5 : 9.4, pitch: 90, yaw: 0, shift: [0, tall ? .16 : 0], lift: .12 },
    visit(0, 14, 44), visit(1, -24, 44), visit(2, 32, 53),
    { pos: row, amp: [1, 1, 1], rough: [0, 0, 0], base: 0, at: [0, 0], dist: tall ? Math.max(26.5, 9 / aspect) : Math.max(12.5, 21 / aspect), pitch: 90, yaw: 0, shift: [0, tall ? .07 : .05], lift: .12 },
  ];
}

const REACH = [1.75, 1.25, 1.55];            // from each summit's centre to its label
const FOV = Math.tan(15 * Math.PI / 180);   // half of 30 degrees

// Projection * view, column-major, for a camera orbiting `at`
function camera(at, dist, pitch, yaw, aspect) {
  const a = pitch * Math.PI / 180, b = yaw * Math.PI / 180;
  const sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b);
  const right = [cb, 0, -sb], up = [-sb * sa, ca, -cb * sa], back = [sb * ca, sa, cb * ca];
  const eye = [at[0] + back[0] * dist, back[1] * dist, at[1] + back[2] * dist];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const f = 1 / FOV, near = 1, far = 60, A = (far + near) / (near - far), B = 2 * far * near / (near - far);
  const m = new Float32Array(16);
  for (let i = 0; i < 3; i++) {
    m[i * 4] = right[i] * f / aspect;
    m[i * 4 + 1] = up[i] * f;
    m[i * 4 + 2] = back[i] * A;
    m[i * 4 + 3] = -back[i];
  }
  m[12] = -dot(right, eye) * f / aspect;
  m[13] = -dot(up, eye) * f;
  m[14] = -dot(back, eye) * A + B;
  m[15] = dot(back, eye);
  return { m, eye, right, up, back };
}

function start() {
  const prog = program(VERT, FRAG);
  const u = {};
  for (let i = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i--;) {
    const { name } = gl.getActiveUniform(prog, i);
    u[name.replace('[0]', '')] = gl.getUniformLocation(prog, name);
  }

  // Flat grid; the vertex shader raises it
  const n = matchMedia('(pointer: coarse)').matches ? 220 : 340;
  const grid = new Float32Array((n + 1) ** 2 * 2), tri = new Uint32Array(n * n * 6);
  for (let y = 0, k = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
    grid[k++] = x / n - .5;
    grid[k++] = y / n - .5;
  }
  for (let y = 0, k = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const a = y * (n + 1) + x, b = a + n + 1;
    tri.set([a, b, a + 1, a + 1, b, b + 1], k);
    k += 6;
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, grid, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tri, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(prog);
  gl.enable(gl.DEPTH_TEST);

  let width, height, aspect, dpr, quality = 1, path;
  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    aspect = width / height;
    dpr = Math.min(devicePixelRatio || 1, 2) * quality;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    path = stops(aspect);
  }

  // Scroll position as a stop number: 0 is the hero, 4 the last screen
  function scrolled() {
    const vh = sections[4].offsetHeight, y = scrollY;
    let k = 0;
    while (k < 3 && y >= sections[k + 1].offsetTop) k++;
    const from = sections[k].offsetTop + vh * .35, to = sections[k + 1].offsetTop;
    return k + clamp((y - from) / (to - from));
  }

  // Header and heading boxes in drawing-buffer pixels
  function plates() {
    const pad = 10;
    return [document.querySelector('nav'), ...titles].map(el => el.getBoundingClientRect())
      .filter((b, i) => !i || (b.bottom > 0 && b.top < height)).slice(0, 3)
      .concat([0, 0]).slice(0, 3)
      .flatMap(b => b ? [b.left - pad, height - b.bottom - pad, b.right + pad, height - b.top + pad].map(v => v * dpr) : [0, 0, 0, 0]);
  }

  const pointer = { x: 0, y: 0, on: 0, wx: 0, wz: 0, power: 0 };
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    pointer.x = e.clientX / width * 2 - 1;
    pointer.y = 1 - e.clientY / height * 2;
    pointer.on = 1;
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { pointer.on = 0; });

  let at = null, clock = 0, rise = 0, current = -1;

  function draw(dt) {
    const still = calm.matches;
    const goal = still ? Math.round(scrolled()) : scrolled();
    at = still || at === null ? goal : mix(at, goal, 1 - Math.exp(-dt * 5));
    if (Math.abs(at - goal) < 1e-4) at = goal;
    if (!still) clock += dt;
    rise = still ? 1 : Math.min(1, rise + dt / 2.4);

    const k = Math.min(3, Math.floor(at)), t = at - k, e = ease(t);
    const a = path[k], b = path[k + 1], s = {};
    for (const key in a) s[key] = blend(a[key], b[key], e);
    // The old summit sinks before the new one rises
    s.amp = a.amp.map((v, i) => v > b.amp[i] ? 1 - ease(clamp(t * 2)) : v < b.amp[i] ? ease(clamp(t * 1.9 - .75)) : v);
    s.base = mix(a.base, b.base, ease(clamp(t * 1.4)));
    const sway = still || (k === 0 && t === 0) || at === 4 ? 0 : Math.sin(clock * .16) * 7 * clamp(Math.cos(s.pitch * Math.PI / 180) * 1.4);
    const cam = camera(s.at, s.dist, s.pitch, s.yaw + sway, aspect);

    // Pointer ray to sea level
    const px = (pointer.x - s.shift[0]) * aspect * FOV, py = (pointer.y - s.shift[1]) * FOV;
    const ray = [0, 1, 2].map(i => cam.right[i] * px + cam.up[i] * py - cam.back[i]);
    if (ray[1] < -.05) {
      const l = -cam.eye[1] / ray[1], follow = pointer.power < .02 ? 1 : 1 - Math.exp(-dt * 7);
      pointer.wx = mix(pointer.wx, cam.eye[0] + ray[0] * l, follow);
      pointer.wz = mix(pointer.wz, cam.eye[2] + ray[2] * l, follow);
    }
    pointer.power = mix(pointer.power, still ? 0 : pointer.on, 1 - Math.exp(-dt * 3));

    const source = Math.min(k, 2), span = s.dist * FOV * 2 * Math.max(1, aspect) * 2.1;
    gl.uniform1f(u.uTime, clock);
    gl.uniform1f(u.uBase, s.base);
    gl.uniform1f(u.uRise, 1 - (1 - rise) ** 4);
    gl.uniform2fv(u.uRamp, aspect < 1 ? [.05, -.3] : [.27, -.13]);
    gl.uniform2fv(u.uPos, s.pos.flat());
    gl.uniform3fv(u.uAmp, s.amp);
    gl.uniform3fv(u.uRough, s.rough);
    gl.uniform3f(u.uPointer, pointer.wx, pointer.wz, pointer.power);
    gl.uniform2fv(u.uCentre, s.at);
    gl.uniform2fv(u.uShift, s.shift);
    gl.uniform1f(u.uSpan, span);
    gl.uniform1f(u.uLift, s.lift);
    gl.uniform4fv(u.uPlate, plates());
    gl.uniformMatrix4fv(u.uView, false, cam.m);
    gl.uniform1f(u.uGround, k % 2 ? 0 : 1);
    gl.uniform1i(u.uSource, source);
    gl.uniform1f(u.uFlood, mix(1.3, -16, clamp((t - .3) / .62) ** 2.4));
    gl.uniform1f(u.uDpr, dpr);
    const g = k % 2 ? 0 : 1;
    gl.clearColor(g, g, g, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, tri.length, gl.UNSIGNED_INT, 0);

    // Name each landform on the last map
    if (at > 3) labels.forEach((el, i) => {
      const [x, z] = path[4].pos[i], half = s.dist * FOV;
      const sx = ((x / (half * aspect) + path[4].shift[0]) * .5 + .5) * width;
      const sy = (.5 - (-(z + (aspect < 1 ? REACH[i] : REACH[0])) / half + path[4].shift[1]) * .5) * height;
      el.style.opacity = clamp((at - 3.85) * 8);
      el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, 0)`;
    });

    // Fade text before it slides under the header
    titles.forEach(el => { el.style.opacity = clamp((el.getBoundingClientRect().top - 60) / 50); });

    const near = Math.round(at);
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
  const redraw = () => { if (calm.matches) draw(0); };
  resize();
  new ResizeObserver(() => { resize(); draw(0); }).observe(canvas);
  addEventListener('scroll', redraw, { passive: true });
  calm.addEventListener('change', () => requestAnimationFrame(frame));
  requestAnimationFrame(frame);
}

document.body.classList.add('at-top');
canvas.addEventListener('webglcontextlost', e => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => location.reload());
if (gl) start();
else document.body.classList.add('flat');
}
