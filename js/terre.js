/* =============================================================
   EC.WO — terre.js
   La Terre (shader WebGL), EC.WO et les objets du quotidien en orbite.
   Fournit : view (le cadrage courant) et drawAll(t) (dessine une image).
   À charger AVANT accueil.js.
   ============================================================= */

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const lerp = (a, b, k) => a + (b - a) * k;

/* =========================================================
   A. Le cadrage de la Terre change pendant la traversée :
      - dans la cabine : la Terre remplit le bas du hublot,
        l'horizon en haut (comme sur l'image)
      - dans l'espace : la Terre est à droite, le texte à gauche
   ========================================================= */
const VIEW_INTRO = { cx: 0.15, cy: -2.3, r: 2.75, tilt: -0.35, lon: 0.16, grade: 1.0 };
const VIEW_SPACE = { cx: 1.35, cy: -0.9, r: 1.45, tilt: 0.5,   lon: 0.87, grade: 0.45 };
const LON_SPEED = -0.004;   // la Terre défile lentement (radians / seconde)

const view = { ...VIEW_INTRO };   // cadrage courant, mis à jour au défilement


/* =========================================================
   SHADER DE LA TERRE (GLSL, calculé par la carte graphique)
   Avec les photos : vraie Terre (jour, nuit, nuages).
   Sans les photos : Terre générée par le calcul.
   ========================================================= */
const EARTH_SHADER = `
  precision highp float;
  uniform vec2  uRes;
  uniform float uTime;
  uniform float uLon;
  uniform sampler2D uDay;
  uniform sampler2D uNight;
  uniform sampler2D uClouds;
  uniform float uHasDay;
  uniform float uHasNight;
  uniform float uHasClouds;

  #define PI 3.14159265
  uniform vec2  uC;      // centre de la Terre (change pendant la traversée du hublot)
  uniform float uR;      // rayon de la Terre
  uniform float uTilt;   // inclinaison : quelle latitude on regarde
  uniform float uGrade;  // étalonnage bleu-vert, pour coller à l'image de la cabine

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.13));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i),               hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 6; i++) { v += a * noise(p); p = p * 2.02 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
    return v;
  }
  float fbm4(vec3 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec3(5.1, 1.3, 7.7); a *= 0.5; }
    return v;
  }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  // inclinaison : on regarde l'hémisphère nord (l'Europe) d'en haut
  vec3 geo(vec3 n) {
    float c = cos(uTilt), s = sin(uTilt);
    return vec3(n.x, n.y * c + n.z * s, -n.y * s + n.z * c);
  }
  vec3 rotY(vec3 n, float a) {
    float c = cos(a), s = sin(a);
    return vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);
  }
  vec2 toUV(vec3 g, float lonOff) {
    float lat = asin(clamp(g.y, -1.0, 1.0));
    float lon = atan(g.x, g.z) + lonOff;
    return vec2(fract(lon / (2.0 * PI) + 0.5), 0.5 - lat / PI);
  }
  vec3 aces(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }
  float procClouds(vec3 g, float lonOff) {
    vec3 pc = rotY(g, lonOff);
    return smoothstep(0.50, 0.78, fbm(pc * 3.2 + fbm4(pc * 4.0) * 1.2));
  }

  void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * uRes.y);
    vec3 sunDir = normalize(vec3(-0.7, 0.55, -0.1));
    vec2 sunPos = vec2(-0.95, 0.65);
    vec3 sunCol = vec3(1.0, 0.97, 0.92);

    /* Espace et soleil */
    vec3 col = vec3(0.0006, 0.0010, 0.0022);
    float st = hash2(floor(gl_FragCoord.xy / 1.3));
    if (st > 0.9985) col += vec3(0.6, 0.7, 0.9) * ((st - 0.9985) / 0.0015) * 0.07;
    float sd = length(uv - sunPos);
    col += sunCol * 0.0016 / (sd * sd + 0.0006);
    col += vec3(0.35, 0.55, 1.0) * 0.05 * exp(-sd * 2.5);
    float ang = atan(uv.y - sunPos.y, uv.x - sunPos.x);
    col += sunCol * pow(abs(cos(ang * 3.0)), 80.0) * exp(-sd * 9.0) * 0.08;

    /* La Terre */
    vec2 d = (uv - uC) / uR;
    float d2 = dot(d, d);
    float dist = sqrt(d2);

    if (d2 < 1.0) {
      vec3 n = vec3(d, sqrt(1.0 - d2));
      vec3 g = geo(n);
      float diff = dot(n, sunDir);
      float light = clamp(diff * 1.15 + 0.04, 0.0, 1.0);
      float cloudLon = uLon + uTime * 0.0015;
      vec2 tuv = toUV(g, uLon);

      vec3 albedo; float water;
      if (uHasDay > 0.5) {
        vec3 t = texture2D(uDay, tuv).rgb;
        water = smoothstep(0.02, 0.09, t.b - t.r);
        albedo = pow(t, vec3(2.2)) * 1.15;
      } else {
        vec3 p = rotY(g, uLon);
        float m = fbm4(p * 9.0);
        float h = fbm(p * 2.1 + fbm4(p * 1.6) * 0.9);
        float land = smoothstep(0.515, 0.535, h);
        water = 1.0 - land;
        vec3 ocean  = mix(vec3(0.004, 0.028, 0.085), vec3(0.02, 0.12, 0.21), smoothstep(0.42, 0.515, h));
        vec3 ground = mix(vec3(0.05, 0.10, 0.035), vec3(0.20, 0.16, 0.085), smoothstep(0.40, 0.65, m));
        ground = mix(ground, vec3(0.40, 0.33, 0.20), smoothstep(0.58, 0.68, h) * smoothstep(0.45, 0.6, m));
        albedo = mix(ocean, ground, land);
        albedo = mix(albedo, vec3(0.72, 0.78, 0.85), smoothstep(0.86, 0.93, abs(p.y) + (m - 0.5) * 0.2));
      }

      float clouds, cshadow;
      vec3 gs = geo(normalize(n - sunDir * 0.006));
      if (uHasClouds > 0.5) {
        clouds  = smoothstep(0.08, 0.9, texture2D(uClouds, toUV(g,  cloudLon)).r);
        cshadow = smoothstep(0.08, 0.9, texture2D(uClouds, toUV(gs, cloudLon)).r);
      } else {
        clouds  = procClouds(g,  cloudLon);
        cshadow = procClouds(gs, cloudLon);
      }

      vec3 surf = albedo * light * sunCol * 1.6;
      surf *= 1.0 - cshadow * 0.45 * (1.0 - clouds);

      vec3 hv = normalize(sunDir + vec3(0.0, 0.0, 1.0));
      float nh = max(dot(n, hv), 0.0);
      surf += sunCol * water * (1.0 - clouds) * (pow(nh, 120.0) * 2.5 + pow(nh, 12.0) * 0.06) * step(0.0, diff);
      surf += vec3(0.05, 0.1, 0.2) * water * pow(1.0 - n.z, 5.0) * light * 0.5;

      float twilight = exp(-diff * diff * 60.0) * step(-0.15, diff);
      vec3 cloudLit = vec3(1.0) * light * 1.7 + vec3(1.0, 0.45, 0.18) * twilight * 0.25;
      surf = mix(surf, cloudLit, clouds);
      surf += vec3(1.0, 0.4, 0.15) * twilight * 0.03;

      float night = 1.0 - smoothstep(-0.08, 0.12, diff);
      vec3 lights;
      if (uHasNight > 0.5) {
        lights = pow(texture2D(uNight, tuv).rgb, vec3(2.2)) * vec3(1.0, 0.8, 0.55) * 2.0;
      } else {
        vec3 p = rotY(g, uLon);
        lights = vec3(1.0, 0.62, 0.25) * smoothstep(0.62, 0.72, fbm4(p * 40.0)) * (1.0 - water) * 0.35;
      }
      surf += lights * night * (1.0 - clouds * 0.85);

      float rim = pow(1.0 - n.z, 2.2);
      vec3 atmo = vec3(0.30, 0.55, 1.0) * smoothstep(-0.25, 0.6, diff);
      surf = mix(surf, atmo * 0.9, rim * 0.75);
      surf += atmo * 0.04;

      col = mix(col, surf, smoothstep(1.0, 0.997, dist));
    }

    /* Limbe */
    float h = max(dist - 1.0, 0.0) * uR;
    vec3 limbN = vec3(normalize(d), 0.0);
    float ls = dot(limbN, sunDir);
    float limbLight = smoothstep(-0.35, 0.5, ls);
    vec3 limbCol = mix(vec3(0.35, 0.62, 1.0), vec3(1.0, 0.55, 0.25), exp(-pow(ls + 0.05, 2.0) * 30.0) * 0.5);
    float band = exp(-h * 110.0) * 1.2 + exp(-h * 18.0) * 0.22;
    col += limbCol * band * limbLight * smoothstep(0.99, 1.0, dist);

    /* étalonnage : teinte bleu-vert et voile atmosphérique, comme l'image de la cabine */
    col *= mix(vec3(1.0), vec3(0.72, 1.0, 1.1), uGrade);
    col += vec3(0.0, 0.025, 0.035) * uGrade * smoothstep(1.02, 0.9, dist);
    col = aces(col * 1.1);
    col = pow(col, vec3(1.0 / 2.2));
    col += (hash2(gl_FragCoord.xy + fract(uTime * 7.0) * 311.0) - 0.5) * 0.018;
    gl_FragColor = vec4(col, 1.0);
  }
  
`;

/* =========================================================
   C. La Terre en WebGL
   ========================================================= */
const TEXTURES = {
  day:    'img/terre-jour.jpg',
  night:  'img/terre-nuit.jpg',
  clouds: 'img/terre-nuages.jpg'
};

const earthCanvas = document.getElementById('earth');
const gl = earthCanvas.getContext('webgl', { antialias: false });
let renderEarth = () => {};

if (gl) {
  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }'));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, EARTH_SHADER));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const U = name => gl.getUniformLocation(prog, name);
  const uRes = U('uRes'), uTime = U('uTime'), uLon = U('uLon');
  const uC = U('uC'), uR = U('uR'), uTilt = U('uTilt'), uGrade = U('uGrade');
  const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const credit = document.getElementById('credit');

  [
    { key: 'day',    sampler: 'uDay',    flag: 'uHasDay' },
    { key: 'night',  sampler: 'uNight',  flag: 'uHasNight' },
    { key: 'clouds', sampler: 'uClouds', flag: 'uHasClouds' }
  ].forEach((slot, unit) => {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    gl.uniform1i(U(slot.sampler), unit);
    gl.uniform1f(U(slot.flag), 0);

    const img = new Image();
    img.onload = () => {
      try {
        let source = img;
        if (img.width > maxSize) {           // photo trop grande pour la carte graphique : on la réduit
          const cv = document.createElement('canvas');
          cv.width = maxSize; cv.height = maxSize / 2;
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          source = cv;
        }
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.uniform1f(U(slot.flag), 1);
        credit.classList.add('show');
        if (reduceMotion) drawAll(0);
      } catch (e) {
        console.info('Photo ' + TEXTURES[slot.key] + ' non utilisable : ouvrez la page avec Live Server.');
      }
    };
    img.src = TEXTURES[slot.key];
  });

  const resizeEarth = () => {
    const r = earthCanvas.getBoundingClientRect();
    // Allègement mobile : moins de pixels calculés sur petit écran.
    // L'image reste nette car la Terre est floue par nature (nuages, atmosphère).
    const small = r.width < 700;
    const dpr = Math.min(window.devicePixelRatio || 1, small ? 1.25 : 2);
    const budget = small ? 450000 : 1400000;
    const scale = Math.min(dpr, Math.sqrt(budget / (r.width * r.height)));
    const w = Math.round(r.width * scale), h = Math.round(r.height * scale);
    earthCanvas.width = w;
    earthCanvas.height = h;
    gl.viewport(0, 0, w, h);
    gl.uniform2f(uRes, w, h);
  };
  resizeEarth();
  window.addEventListener('resize', resizeEarth);

  renderEarth = (t) => {
    gl.uniform1f(uTime, t);
    gl.uniform1f(uLon, view.lon + t * LON_SPEED);
    gl.uniform2f(uC, view.cx, view.cy);
    gl.uniform1f(uR, view.r);
    gl.uniform1f(uTilt, view.tilt);
    gl.uniform1f(uGrade, view.grade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}


/* =========================================================
   D. EC.WO et trois objets du quotidien en orbite
      Tous tournent dans le même sens que la Terre, sur des
      orbites parallèles à l'horizon : ils apparaissent derrière
      le bord de la planète, longent l'atmosphère et passent
      devant. EC.WO garde son cap (aligné sur sa trajectoire),
      les objets, eux, tournent doucement sur eux-mêmes.
   ========================================================= */
const oc = document.getElementById('objects');
const ctx = oc.getContext('2d');
let OW = 0, OH = 0;
const resizeObjects = () => {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const r = oc.getBoundingClientRect();
  OW = r.width; OH = r.height;
  oc.width = OW * dpr; oc.height = OH * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
};
resizeObjects();
window.addEventListener('resize', resizeObjects);

const LIGHT = { x: -0.8, y: -0.6 };   // le soleil est en haut à gauche

const SHAPES = {
  parapluie: new Path2D('M12 3C6.5 3 2.2 7 2 12c1.2-1.1 2.6-1.1 3.8 0 1.2-1.1 2.8-1.1 4 0 .7-.6 1.4-.9 2.2-.9s1.5.3 2.2.9c1.2-1.1 2.8-1.1 4 0 1.2-1.1 2.6-1.1 3.8 0C21.8 7 17.5 3 12 3zM11.3 11.6h1.4v7.6a2.7 2.7 0 0 1-5.4 0h1.4a1.3 1.3 0 0 0 2.6 0zM11.5 1.4h1v1.8h-1z'),
  chaise:    new Path2D('M6 2h2v10h11v2h-1v8h-2v-8H8v8H6z'),
  tasse:     new Path2D('M3 6h13v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM16 8.5h2.2a3.3 3.3 0 0 1 0 6.6H16v-2.2h2.2a1.1 1.1 0 0 0 0-2.2H16z')
};

// k = altitude (× rayon), depth = combien l'orbite passe devant la Terre,
// period = durée d'un passage, phase = décalage de départ
const ORBITERS = [
  { kind: 'ecwo',      k: 1.03, depth: 0.9,  period: 34, phase: 0.15, size: 0.036, span: [-0.5, 0.5] },
  { kind: 'parapluie', k: 1.13, depth: 0.50, period: 54, phase: 0.62, size: 0.065, spin: 0.22 },
  { kind: 'chaise',    k: 1.04, depth: 0.25, period: 66, phase: 0.36, size: 0.055, spin: -0.18 },
  { kind: 'tasse',     k: 1.20, depth: 0.60, period: 47, phase: 0.85, size: 0.045, spin: 0.3 }
];
const THETA_MIN = -1.5, THETA_SPAN = 3.0;

// Repère de l'orbite pour le cadrage courant :
// e1 pointe du centre de la Terre vers l'écran ; e2 suit l'horizon
// dans le sens du défilement de la Terre (vers la droite).
function orbitFrame(depth) {
  const vx = -view.cx, vy = -view.cy, vl = Math.hypot(vx, vy);
  const e1 = { x: vx / vl, y: vy / vl };
  let tx = -e1.y, ty = e1.x;
  if (tx < 0) { tx = -tx; ty = -ty; }
  const n = Math.hypot(1, depth);
  return { e1, e2: { x: tx / n, y: ty / n, z: depth / n } };
}
function orbitPoint(o, theta) {
  const f = orbitFrame(o.depth);
  const c = Math.cos(theta), s = Math.sin(theta), r = view.r * o.k;
  return {
    x: view.cx + r * (c * f.e1.x + s * f.e2.x),
    y: view.cy + r * (c * f.e1.y + s * f.e2.y),
    z: r * s * f.e2.z
  };
}
function visibility(p) {
  if (p.z > 0) return 1;
  const d = Math.hypot(p.x - view.cx, p.y - view.cy) - view.r;
  return Math.min(Math.max(d / 0.03, 0), 1);
}
const toPx = p => ({ x: OW / 2 + p.x * OH / 2, y: OH / 2 - p.y * OH / 2 });

// dégradé de lumière fixe (le soleil) même quand l'objet tourne
function litGradient(angle, size, colors, cx = 0, cy = 0) {
  const ca = Math.cos(-angle), sa = Math.sin(-angle);
  const lx = LIGHT.x * ca - LIGHT.y * sa, ly = LIGHT.x * sa + LIGHT.y * ca;
  const g = ctx.createLinearGradient(cx + lx * size, cy + ly * size, cx - lx * size, cy - ly * size);
  colors.forEach(([stop, c]) => g.addColorStop(stop, c));
  return g;
}

const frac = (o, t) => ((t / o.period) + o.phase) % 1;
const thetaOf = (o, t) => o.span
  ? o.span[0] + frac(o, t) * (o.span[1] - o.span[0])
  : THETA_MIN + frac(o, t) * THETA_SPAN;

// EC.WO : sigle lumineux en lettres fines + fine traînée de lumière derrière lui
function drawEcwo(o, theta, q, s, v, p) {
  // apparition et disparition en douceur aux extrémités du passage
  const f = (theta - o.span[0]) / (o.span[1] - o.span[0]);
  const fade = Math.min(1, Math.min(f, 1 - f) / 0.12);
  const alpha = v * fade;
  if (alpha <= 0.01) return;

  // traînée : quelques points de l'orbite juste derrière lui
  ctx.save();
  ctx.lineCap = 'round';
  let prev = null;
  const STEPS = 28;
  for (let k = 0; k <= STEPS; k++) {
    const pt = orbitPoint(o, theta - 0.0035 * k * 4);
    const vis = visibility(pt);
    const px = toPx(pt);
    if (prev && vis > 0) {
      ctx.strokeStyle = `rgba(200, 238, 255, ${0.35 * alpha * vis * (1 - k / STEPS)})`;
      ctx.lineWidth = 1.2 * (1 - k / STEPS) + 0.3;
      ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(px.x, px.y); ctx.stroke();
    }
    prev = px;
  }

  // le sigle, orienté dans le sens de la marche
  const ahead = toPx(orbitPoint(o, theta + 0.01));
  const angle = Math.atan2(ahead.y - q.y, ahead.x - q.x);
  const size = Math.max(14, s);
  ctx.translate(q.x, q.y);
  ctx.rotate(angle);
  ctx.globalAlpha = alpha;
  ctx.font = `300 ${Math.round(size)}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  ctx.textBaseline = 'middle';

  // lettres espacées à la main (fonctionne dans tous les navigateurs)
  const letters = 'EC.WO'.split('');
  const gap = size * 0.32;
  const widths = letters.map(ch => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + gap * (letters.length - 1);
  const drawLetters = () => {
    let x = -total / 2;
    letters.forEach((ch, i) => { ctx.fillText(ch, x, 0); x += widths[i] + gap; });
  };
  // halo
  ctx.shadowColor = 'rgba(150, 220, 255, .9)';
  ctx.shadowBlur = size * 0.6;
  ctx.fillStyle = 'rgba(190, 235, 255, .55)';
  drawLetters();
  // lettres nettes par-dessus
  ctx.shadowBlur = size * 0.12;
  ctx.fillStyle = 'rgba(240, 250, 255, .95)';
  drawLetters();
  ctx.restore();
}

function drawOrbiter(o, t) {
  const theta = thetaOf(o, t);
  const p = orbitPoint(o, theta);
  const v = visibility(p);
  if (v <= 0) return;
  const q = toPx(p);
  const s = OH * o.size * (1 + 0.2 * p.z);

  ctx.save();
  ctx.globalAlpha = v;
  ctx.translate(q.x, q.y);
  ctx.shadowColor = 'rgba(150, 210, 255, .25)';
  ctx.shadowBlur = s * 0.25;

  if (o.kind === 'ecwo') {
    // EC.WO : le sigle seul, en lettres fines, aligné sur sa trajectoire
    ctx.restore();
    drawEcwo(o, theta, q, s, v, p);
    return;
  } else {
    // objet du quotidien : il dérive dans le même sens et tourne doucement sur lui-même
    const angle = t * o.spin;
    const squash = 0.5 + 0.5 * Math.abs(Math.cos(t * o.spin * 0.8));
    ctx.rotate(angle);
    ctx.scale(squash * s / 24, s / 24);
    ctx.translate(-12, -12);
    ctx.fillStyle = litGradient(angle, 12, [[0, '#e6ecf1'], [0.45, '#7a8894'], [1, '#12171c']], 12, 12);
    ctx.fill(SHAPES[o.kind]);
  }
  ctx.restore();
}

function drawOrbiters(t) {
  ctx.clearRect(0, 0, OW, OH);
  ORBITERS
    .map(o => ({ o, z: orbitPoint(o, thetaOf(o, t)).z }))
    .sort((a, b) => a.z - b.z)            // les plus lointains d'abord
    .forEach(({ o }) => drawOrbiter(o, t));
}


/* Dessine une image complète : la Terre puis les objets en orbite */
function drawAll(t) {
  renderEarth(t);
  drawOrbiters(t);
}
