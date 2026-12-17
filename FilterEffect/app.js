'use strict';

const $ = (id) => document.getElementById(id);
const C = FrameColor;

let currentLut = null;
let externalLut = null;
let matchData = null;
let matchActive = false;
let refImage = null;
let refURL = null;
let refGeneration = 0;
let rematchTimer = null;

const profileKeys = [
  'vision250', 'vision500', 'vision50', 'portra', 'ektar',
  null, null, 'ektachrome', null, null,
];

const presets = [
  ['Vision3 250D', '5207 · DAYLIGHT', '부드러운 하이라이트, 따뜻한 일광의 색', null, null, null, null],
  ['Vision3 500T', '5219 · TUNGSTEN', '차가운 그림자와 따뜻한 피부톤', null, null, null, null],
  ['Vision3 50D', '5203 · DAYLIGHT', '깨끗하고 섬세한 입자, 맑은 색', null, null, null, null],
  ['Portra 400', 'COLOR NEGATIVE · ISO 400', '부드러운 대비와 차분한 파스텔', null, null, null, null],
  ['Ektar 100', 'COLOR NEGATIVE · ISO 100', '풍부한 붉은색과 선명한 채도', null, null, null, null],
  ['CineStill 800T (추정)', 'COLOR NEGATIVE · ISO 800', '청록빛 그림자와 붉은 빛 번짐', [1.035, 1.025, 1.11], 1.1, 0.92, 0.025],
  ['Velvia 50 (추정)', 'REVERSAL · ISO 50', '깊은 녹색과 강렬한 풍경의 색', [0.98, 1.045, 1.035], 1.28, 1.35, 0],
  ['Ektachrome E100', 'REVERSAL · ISO 100', '청명한 블루와 단단한 대비', null, null, null, null],
  ['Tri-X 400 (추정)', 'BLACK & WHITE · ISO 400', '거친 입자와 클래식 흑백 대비', [1, 1, 1], 1.24, 0, 0.025],
  ['Bleach Bypass (추정)', 'SILVER RETENTION · 50%', '은빛 하이라이트, 절제된 색', [1.01, 1.02, 1.025], 1.38, 0.42, 0],
];

let selected = 0;
let compare = true;
let source = null;
let kind = 'demo';
let objectURL = null;
let currentVideoFile = null;
let lastDownloadURL = null;
let mediaGeneration = 0;
let exporting = false;
let exportAborted = false;
let activeRecorder = null;
let exportCancelResolve = null;
let imageExporting = false;
let rafId = null;

let splitPosition = 0.5;
let zoom = 1;
let panX = 0;
let panY = 0;
let sourceWidth = 1920;
let sourceHeight = 1080;

const defaultValues = {
  amount: 100,
  exposure: 0,
  temp: 0,
  tint: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  saturation: 0,
  grain: 22,
  halation: 15,
  vignette: 18,
};

const values = { ...defaultValues };
let inputSpace = 'srgb';

const colorControlIds = new Set([
  'amount', 'exposure', 'temp', 'tint', 'contrast', 'highlights', 'shadows', 'saturation',
]);

const controlGroups = [
  {
    label: '기본 · 노출 / Base & Exposure',
    items: [
      ['amount', '필름 강도 / Strength', 0, 100, 1, '%'],
      ['exposure', '노출 / Exposure', -2, 2, 0.05, ' EV'],
    ],
  },
  {
    label: '톤 · 색감 / Tone & Color',
    items: [
      ['temp', '색온도 / Temp', -100, 100, 1, ''],
      ['tint', '틴트 / Tint', -100, 100, 1, ''],
      ['contrast', '대비 / Contrast', -100, 100, 1, ''],
      ['highlights', '하이라이트 / Highlights', -100, 100, 1, ''],
      ['shadows', '섀도우 / Shadows', -100, 100, 1, ''],
      ['saturation', '채도 / Saturation', -100, 100, 1, ''],
    ],
  },
  {
    label: '필름 효과 / Film Effects (PNG·영상 전용)',
    items: [
      ['grain', '필름 입자 / Grain', 0, 100, 1, '%'],
      ['halation', '빛 번짐 / Halation', 0, 100, 1, '%'],
      ['vignette', '비네트 / Vignette', 0, 100, 1, '%'],
    ],
  },
];

const definitions = controlGroups.flatMap((g) => g.items);

// --- Build Stock & Control UI ---
$('stocks').innerHTML = presets
  .map(
    (p, i) =>
      `<button class="stock ${i === 0 ? 'selected' : ''}" data-index="${i}">` +
      `<span class="swatch" style="filter:hue-rotate(${i * 22}deg) ${i === 8 ? 'grayscale(1)' : ''}"></span>` +
      `<span><strong>${p[0]}</strong><small>${p[1]}</small></span>` +
      `</button>`
  )
  .join('');

$('controls').innerHTML = controlGroups
  .map(
    (group) =>
      `<div class="group-label">${group.label}</div>` +
      group.items
        .map(
          ([id, name, min, max, step, suffix]) =>
            `<div class="control">` +
            `<label for="${id}">${name}<output id="${id}Value">${formatControlValue(id, values[id], suffix)}</output></label>` +
            `<input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${values[id]}">` +
            `</div>`
        )
        .join('')
  )
  .join('');

function formatControlValue(id, val, suffix) {
  const signed = ['exposure', 'temp', 'tint', 'contrast', 'highlights', 'shadows', 'saturation'].includes(id);
  const text = signed && val > 0 ? '+' + val : String(val);
  return text + suffix;
}

function status(text) {
  $('status').textContent = text;
}

function updateDimensionsMeta() {
  const spaceObj = C.INPUT_SPACES.find((s) => s.id === inputSpace) || C.INPUT_SPACES[0];
  $('dimensions').textContent = `${sourceWidth} × ${sourceHeight} · 미리보기 ${canvas.width} × ${canvas.height} · ${spaceObj.label}`;
}

// --- WebGL 2 / WebGL 1 Setup ---
const canvas = $('canvas');
const glOpts = { preserveDrawingBuffer: true, alpha: false };
let isWebGL2 = false;
let gl = canvas.getContext('webgl2', glOpts);
if (gl) {
  isWebGL2 = true;
} else {
  gl = canvas.getContext('webgl', glOpts);
}
if (!gl) {
  status('WebGL을 지원하는 브라우저가 필요합니다.');
  throw Error('WebGL unavailable');
}

const extFloat = isWebGL2 ? null : gl.getExtension('OES_texture_float');
const extHalfFloat = isWebGL2 || extFloat ? null : gl.getExtension('OES_texture_half_float');
const lutTextureMode = isWebGL2
  ? 'webgl2-f32'
  : extFloat
    ? 'webgl1-f32'
    : extHalfFloat
      ? 'webgl1-f16'
      : 'u8-fallback';

const vertexSource = `
attribute vec2 p;
varying vec2 uv;
void main() {
  uv = vec2((p.x + 1.0) * 0.5, (1.0 - p.y) * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const fragmentSource = `
precision highp float;
varying vec2 uv;

uniform sampler2D tex;
uniform sampler2D lutTex;
uniform vec2 res;
uniform float lutSize;
uniform vec3 domainMin;
uniform vec3 domainMax;
uniform int inputSpace;
uniform vec3 wbGain;
uniform float amount;
uniform float exposure;
uniform float contrast;
uniform float highlights;
uniform float shadows;
uniform float saturation;
uniform float grain;
uniform float halo;
uniform float vignette;
uniform float split;
uniform float seed;
uniform float matchAmount;
uniform vec3 matchSource;
uniform vec3 matchTarget;
uniform vec3 matchRatio;

float decCh(float c) {
  return c <= 0.04045 ? c / 12.92 : pow(max((c + 0.055) / 1.055, 0.0), 2.4);
}

vec3 dec(vec3 c) {
  return mix(c / 12.92, pow(max((c + 0.055) / 1.055, vec3(0.0)), vec3(2.4)), step(vec3(0.04045), c));
}

vec3 enc(vec3 c) {
  return mix(12.92 * c, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}

float rolloff(float x) {
  float p = max(x, 0.0);
  return p <= 0.18 ? p : 0.18 + 0.82 * ((p - 0.18) / (p + 0.64));
}

float decodeInputCh(float v, int space) {
  if (space == 0) return decCh(v);
  float lin = 0.0;
  if (space == 1) {
    float x = v * 1023.0;
    lin = x >= 171.2102946929
      ? pow(10.0, (x - 420.0) / 261.5) * 0.19 - 0.01
      : (x - 95.0) * 0.01125 / (171.2102946929 - 95.0);
  } else if (space == 2) {
    lin = v < 0.181
      ? (v - 0.125) / 5.6
      : pow(10.0, (v - 0.598206) / 0.241514) - 0.00873;
  } else if (space == 3) {
    if (v < 0.097465473) {
      lin = -(pow(10.0, (0.12783901 - v) / 0.36726845) - 1.0) / 14.98325;
    } else if (v <= 0.15277891) {
      lin = (v - 0.12512219) / 1.9754798;
    } else {
      lin = (pow(10.0, (v - 0.12267599) / 0.36726845) - 1.0) / 14.98325;
    }
  } else {
    lin = v > 0.1496582
      ? (pow(10.0, (v - 0.385537) / 0.2471896) - 0.052272) / 5.555556
      : (v - 0.092809) / 5.367655;
  }
  return rolloff(lin);
}

vec3 decodeInput(vec3 c, int space) {
  if (space == 0) return dec(c);
  return vec3(decodeInputCh(c.r, space), decodeInputCh(c.g, space), decodeInputCh(c.b, space));
}

vec3 safeCbrt(vec3 v) {
  return mix(vec3(0.0), pow(max(v, vec3(1e-7)), vec3(1.0 / 3.0)), step(vec3(1e-7), v));
}

vec3 toLab(vec3 c) {
  c = dec(c);
  vec3 lms = vec3(
    dot(c, vec3(0.4122214708, 0.5363325363, 0.0514459929)),
    dot(c, vec3(0.2119034982, 0.6806995451, 0.1073969566)),
    dot(c, vec3(0.0883024619, 0.2817188376, 0.6299787005))
  );
  lms = safeCbrt(lms);
  return vec3(
    dot(lms, vec3(0.2104542553, 0.793617785, -0.0040720468)),
    dot(lms, vec3(1.9779984951, -2.428592205, 0.4505937099)),
    dot(lms, vec3(0.0259040371, 0.7827717662, -0.808675766))
  );
}

vec3 fromLab(vec3 c) {
  vec3 q = vec3(
    c.x + 0.3963377774 * c.y + 0.2158037573 * c.z,
    c.x - 0.1055613458 * c.y - 0.0638541728 * c.z,
    c.x - 0.0894841775 * c.y - 1.291485548 * c.z
  );
  q = q * q * q;
  return enc(vec3(
    dot(q, vec3(4.0767416621, -3.3077115913, 0.2309699292)),
    dot(q, vec3(-1.2684380046, 2.6097574011, -0.3413193965)),
    dot(q, vec3(-0.0041960863, -0.7034186147, 1.707614701))
  ));
}

vec3 at(vec3 p) {
  return texture2D(lutTex, vec2((p.x + p.y * lutSize + 0.5) / (lutSize * lutSize), (p.z + 0.5) / lutSize)).rgb;
}

vec3 lut(vec3 c) {
  vec3 pos = clamp((c - domainMin) / (domainMax - domainMin), 0.0, 1.0) * (lutSize - 1.0);
  vec3 p = min(floor(pos), vec3(lutSize - 2.0));
  vec3 f = pos - p;
  vec3 e1, e2;
  float a, b, d;
  if (f.x >= f.y) {
    if (f.y >= f.z) { e1 = vec3(1, 0, 0); e2 = vec3(1, 1, 0); a = f.x; b = f.y; d = f.z; }
    else if (f.x >= f.z) { e1 = vec3(1, 0, 0); e2 = vec3(1, 0, 1); a = f.x; b = f.z; d = f.y; }
    else { e1 = vec3(0, 0, 1); e2 = vec3(1, 0, 1); a = f.z; b = f.x; d = f.y; }
  } else {
    if (f.x >= f.z) { e1 = vec3(0, 1, 0); e2 = vec3(1, 1, 0); a = f.y; b = f.x; d = f.z; }
    else if (f.y >= f.z) { e1 = vec3(0, 1, 0); e2 = vec3(0, 1, 1); a = f.y; b = f.z; d = f.x; }
    else { e1 = vec3(0, 0, 1); e2 = vec3(0, 1, 1); a = f.z; b = f.y; d = f.x; }
  }
  return at(p) * (1.0 - a) + at(p + e1) * (a - b) + at(p + e2) * (b - d) + at(p + vec3(1.0)) * d;
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21)) + seed * 0.0173;
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

vec3 sampleHalation(vec2 coord, vec2 unit) {
  vec3 acc = max(texture2D(tex, coord).rgb - vec3(0.62), 0.0) * 1.4;
  float total = 1.4;
  float r1 = 0.0055;
  float r2 = 0.0125;
  for (int i = 0; i < 8; i++) {
    float a1 = float(i) * 0.78539816;
    vec2 o1 = vec2(cos(a1), sin(a1)) * r1 * unit;
    acc += max(texture2D(tex, clamp(coord + o1, 0.0, 1.0)).rgb - vec3(0.62), 0.0) * 1.0;
    total += 1.0;

    float a2 = a1 + 0.39269908;
    vec2 o2 = vec2(cos(a2), sin(a2)) * r2 * unit;
    acc += max(texture2D(tex, clamp(coord + o2, 0.0, 1.0)).rgb - vec3(0.62), 0.0) * 0.55;
    total += 0.55;
  }
  return acc / total;
}

void main() {
  vec3 original = texture2D(tex, uv).rgb;
  vec3 linInput = decodeInput(original, inputSpace) * pow(2.0, exposure) * wbGain;
  vec3 inputColor = clamp(enc(max(linInput, vec3(0.0))), 0.0, 1.0);
  vec3 c = clamp(mix(inputColor, lut(inputColor), amount), 0.0, 1.0);

  if (shadows != 0.0 || highlights != 0.0) {
    float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float sMask = 1.0 - smoothstep(0.0, 0.55, y);
    float hMask = smoothstep(0.45, 1.0, y);
    float delta = shadows * 0.0025 * sMask * (1.0 - y) + highlights * 0.0025 * hMask * y;
    c = clamp(c + vec3(delta), 0.0, 1.0);
  }

  if (contrast != 0.0) {
    float k = 1.0 + contrast * 0.0065;
    c = clamp((c - 0.5) * k + 0.5, 0.0, 1.0);
  }

  if (saturation != 0.0) {
    float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = clamp(mix(vec3(y), c, 1.0 + saturation * 0.01), 0.0, 1.0);
  }

  if (matchAmount > 0.0) {
    vec3 matched = fromLab((toLab(c) - matchSource) * matchRatio + matchTarget);
    c = clamp(mix(c, matched, matchAmount), 0.0, 1.0);
  }

  float shortSide = max(min(res.x, res.y), 1.0);
  if (halo > 0.0) {
    vec2 unit = vec2(shortSide / res.x, shortSide / res.y);
    vec3 glow = sampleHalation(uv, unit);
    c += glow * vec3(1.0, 0.25, 0.08) * halo * 1.45;
  }

  if (grain > 0.0) {
    vec2 gCoord = uv * (res / shortSide) * 720.0;
    float n = (valueNoise(gCoord) * 0.65 + valueNoise(gCoord * 2.03 + 13.7) * 0.35) - 0.5;
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float midWeight = 0.35 + 2.6 * luma * (1.0 - luma);
    c += n * grain * 0.13 * midWeight;
  }

  if (vignette > 0.0) {
    c *= 1.0 - vignette * dot(uv - 0.5, uv - 0.5) * 1.5;
  }

  gl_FragColor = vec4(uv.x < split ? original : clamp(c, 0.0, 1.0), 1.0);
}
`;

function compileShader(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw Error(gl.getShaderInfoLog(s));
  }
  return s;
}

const program = gl.createProgram();
gl.attachShader(program, compileShader(gl.VERTEX_SHADER, vertexSource));
gl.attachShader(program, compileShader(gl.FRAGMENT_SHADER, fragmentSource));
gl.linkProgram(program);
if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
  throw Error(gl.getProgramInfoLog(program));
}
gl.useProgram(program);

const buffer = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
const posLoc = gl.getAttribLocation(program, 'p');
gl.enableVertexAttribArray(posLoc);
gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

const texture = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, texture);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

const lutTexture = gl.createTexture();

const uniformLocations = Object.create(null);
function uLoc(name) {
  if (!(name in uniformLocations)) {
    uniformLocations[name] = gl.getUniformLocation(program, name);
  }
  return uniformLocations[name];
}

// IEEE-754 float32 -> float16 encoder for WebGL1 OES_texture_half_float fallback
const f32View = new Float32Array(1);
const u32View = new Uint32Array(f32View.buffer);
function floatToHalf(val) {
  f32View[0] = val;
  const x = u32View[0];
  const sign = (x >> 16) & 0x8000;
  let exp = ((x >> 23) & 0xff) - 112;
  let mant = x & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x800000) >> (1 - exp);
    return sign | ((mant + 0x1000) >> 13);
  }
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | ((mant + 0x1000) >> 13);
}

function uploadLut() {
  const n = currentLut.size;
  if (n * n > gl.getParameter(gl.MAX_TEXTURE_SIZE)) {
    throw Error('이 기기의 LUT 텍스처 크기 제한을 초과했습니다');
  }
  const count = n ** 3;
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, lutTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  if (lutTextureMode === 'webgl2-f32' || lutTextureMode === 'webgl1-f32') {
    const rgba = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      rgba[i * 4] = currentLut.table[i * 3];
      rgba[i * 4 + 1] = currentLut.table[i * 3 + 1];
      rgba[i * 4 + 2] = currentLut.table[i * 3 + 2];
      rgba[i * 4 + 3] = 1;
    }
    const internal = isWebGL2 ? gl.RGBA32F : gl.RGBA;
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, n * n, n, 0, gl.RGBA, gl.FLOAT, rgba);
  } else if (lutTextureMode === 'webgl1-f16') {
    const rgba = new Uint16Array(count * 4);
    for (let i = 0; i < count; i++) {
      rgba[i * 4] = floatToHalf(currentLut.table[i * 3]);
      rgba[i * 4 + 1] = floatToHalf(currentLut.table[i * 3 + 1]);
      rgba[i * 4 + 2] = floatToHalf(currentLut.table[i * 3 + 2]);
      rgba[i * 4 + 3] = 0x3c00;
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n * n, n, 0, gl.RGBA, extHalfFloat.HALF_FLOAT_OES, rgba);
  } else {
    const rgba = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) {
      rgba[i * 4] = Math.round(C.clamp(currentLut.table[i * 3]) * 255);
      rgba[i * 4 + 1] = Math.round(C.clamp(currentLut.table[i * 3 + 1]) * 255);
      rgba[i * 4 + 2] = Math.round(C.clamp(currentLut.table[i * 3 + 2]) * 255);
      rgba[i * 4 + 3] = 255;
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n * n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    status('8비트 LUT 호환 모드로 실행 중입니다');
  }
  gl.activeTexture(gl.TEXTURE0);
}

function colorState() {
  return {
    lut: currentLut,
    inputSpace,
    amount: values.amount / 100,
    exposure: values.exposure,
    temp: values.temp,
    tint: values.tint,
    contrast: values.contrast,
    highlights: values.highlights,
    shadows: values.shadows,
    saturation: values.saturation,
    match: matchData,
    matchAmount: +$('matchStrength').value / 100,
  };
}

function draw(full = false, frameSource = source, frameSeed = null) {
  if (!frameSource || !currentLut) return;
  if (frameSource.tagName === 'VIDEO' && frameSource.readyState < 2) return;
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frameSource);

  gl.uniform1i(uLoc('tex'), 0);
  gl.uniform1i(uLoc('lutTex'), 1);
  gl.uniform1i(uLoc('inputSpace'), C.INPUT_SPACE_CODE[inputSpace] ?? 0);
  gl.uniform2f(uLoc('res'), canvas.width, canvas.height);
  gl.uniform3fv(uLoc('domainMin'), currentLut.domainMin);
  gl.uniform3fv(uLoc('domainMax'), currentLut.domainMax);
  gl.uniform3fv(uLoc('wbGain'), C.wbGain(values.temp, values.tint));
  gl.uniform3fv(uLoc('matchSource'), matchData?.source || [0, 0, 0]);
  gl.uniform3fv(uLoc('matchTarget'), matchData?.target || [0, 0, 0]);
  gl.uniform3fv(uLoc('matchRatio'), matchData?.ratio || [1, 1, 1]);

  gl.uniform1f(uLoc('lutSize'), currentLut.size);
  gl.uniform1f(uLoc('amount'), values.amount / 100);
  gl.uniform1f(uLoc('exposure'), values.exposure);
  gl.uniform1f(uLoc('contrast'), values.contrast);
  gl.uniform1f(uLoc('highlights'), values.highlights);
  gl.uniform1f(uLoc('shadows'), values.shadows);
  gl.uniform1f(uLoc('saturation'), values.saturation);
  gl.uniform1f(uLoc('matchAmount'), matchData ? +$('matchStrength').value / 100 : 0);
  gl.uniform1f(uLoc('grain'), values.grain / 100);
  gl.uniform1f(uLoc('halo'), values.halation / 100);
  gl.uniform1f(uLoc('vignette'), values.vignette / 100);
  gl.uniform1f(uLoc('split'), full || exporting || imageExporting || !compare ? 0 : splitUV());
  gl.uniform1f(
    uLoc('seed'),
    frameSeed !== null ? frameSeed : kind === 'video' ? Math.floor($('video').currentTime * 24) + 1 : 1
  );

  gl.drawArrays(gl.TRIANGLES, 0, 6);
}

// --- Film LUT Selection & State ---
function filmDescription() {
  if (externalLut) return '사용자 LUT · ' + externalLut.name;
  return profileKeys[selected]
    ? 'spektrafilm 데이터 기반 · ' + presets[selected][2]
    : presets[selected][2] + ' · 자체 추정값';
}

function setFilmLut() {
  if (externalLut) {
    currentLut = externalLut;
    uploadLut();
    return;
  }
  const key = profileKeys[selected];
  if (key) {
    const data = window.FRAME_LUTS?.[key];
    if (!data) throw Error('필름 LUT 파일이 누락되었습니다: ' + key);
    currentLut = {
      size: data.size,
      domainMin: data.domainMin,
      domainMax: data.domainMax,
      table: data.table instanceof Float32Array ? data.table : new Float32Array(data.table),
    };
  } else {
    const p = presets[selected];
    currentLut = C.makeLut((c) => {
      const v = c.map((x, i) => (x * p[3][i] - 0.5) * p[4] + 0.5 + p[6]);
      const y = v[0] * 0.2126 + v[1] * 0.7152 + v[2] * 0.0722;
      return v.map((x) => C.clamp(y + (x - y) * p[5]));
    });
  }
  uploadLut();
}

function syncControls() {
  if (exporting) return;
  $('matchRef').disabled = !refImage || !source;
  $('clearRef').disabled = !matchData;
  $('matchStrength').disabled = !matchData;
}

function invalidateMatch(silentStatus = false) {
  clearTimeout(rematchTimer);
  rematchTimer = null;
  if (!matchData && !matchActive) return;
  matchData = null;
  matchActive = false;
  $('clearRef').disabled = true;
  $('refName').textContent = '색 보정 설정이 바뀌었습니다. 참조에 맞추기를 다시 실행하세요.';
  if (!silentStatus) status('참조 매칭 해제 · 다시 맞추기를 실행하세요');
  syncControls();
}

function onGradeSettingChanged(immediate = true) {
  if (matchActive && refImage && source && $('autoMatch').checked) {
    scheduleRematch(immediate);
  } else {
    invalidateMatch();
  }
}

function scheduleRematch(immediate = false) {
  clearTimeout(rematchTimer);
  if (immediate) {
    rematchTimer = null;
    applyMatch({ auto: true, keepStrength: true });
    return;
  }
  rematchTimer = setTimeout(() => {
    rematchTimer = null;
    if (matchActive && refImage && source && $('autoMatch').checked) {
      applyMatch({ auto: true, keepStrength: true });
    }
  }, 80);
}

// --- Stock & Control Event Bindings ---
$('stocks').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  selected = +b.dataset.index;
  externalLut = null;
  setFilmLut();
  document.querySelectorAll('.stock').forEach((x) => x.classList.toggle('selected', x === b));
  $('title').textContent = presets[selected][0].toUpperCase();
  $('desc').textContent = filmDescription();
  onGradeSettingChanged(true);
  draw();
};

$('inputSpace').onchange = () => {
  inputSpace = $('inputSpace').value;
  updateDimensionsMeta();
  onGradeSettingChanged(true);
  draw();
};

definitions.forEach(([id, , , , , suffix]) => {
  const input = $(id);
  input.oninput = () => {
    values[id] = +input.value;
    $(id + 'Value').textContent = formatControlValue(id, values[id], suffix);
    if (colorControlIds.has(id)) onGradeSettingChanged(false);
    draw();
  };
  input.onchange = () => {
    if (colorControlIds.has(id) && matchActive && refImage && source && $('autoMatch').checked) {
      scheduleRematch(true);
    }
  };
});

// --- Viewer Geometry, Zoom, Pan, Split ---
function size(w, h) {
  sourceWidth = w;
  sourceHeight = h;
  const scale = Math.min(1, 1920 / w, 1080 / h);
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  updateDimensionsMeta();
  fitView();
}

function viewGeometry() {
  const viewer = $('viewer');
  const box = viewer.getBoundingClientRect();
  const width = viewer.clientWidth;
  const height = viewer.clientHeight;
  const fit = Math.min(width / canvas.width, height / canvas.height);
  return { box, width, height, w: canvas.width * fit * zoom, h: canvas.height * fit * zoom };
}

function splitUV() {
  const g = viewGeometry();
  return C.clamp((g.width * splitPosition - (g.width - g.w) / 2 - panX) / g.w);
}

function updateView() {
  if (!canvas.width) return;
  const g = viewGeometry();
  panX = C.clamp(panX, -Math.max(0, (g.w - g.width) / 2), Math.max(0, (g.w - g.width) / 2));
  panY = C.clamp(panY, -Math.max(0, (g.h - g.height) / 2), Math.max(0, (g.h - g.height) / 2));
  const left = (g.width - g.w) / 2 + panX;
  const top = (g.height - g.h) / 2 + panY;
  Object.assign($('imageStage').style, {
    left: left + 'px',
    top: top + 'px',
    width: g.w + 'px',
    height: g.h + 'px',
  });
  const visibleTop = Math.max(0, top);
  const visibleBottom = Math.min(g.height, top + g.h);
  Object.assign($('divider').style, {
    left: g.width * splitPosition + 'px',
    top: visibleTop + 'px',
    height: Math.max(0, visibleBottom - visibleTop) + 'px',
  });
  $('compareHandle').setAttribute('aria-valuenow', Math.round(splitPosition * 100));
  $('compareHandle').setAttribute('aria-valuetext', Math.round(splitPosition * 100) + '%');
  $('zoomValue').textContent = Math.round(zoom * 100) + '%';
  $('viewer').classList.toggle('can-pan', g.w > g.width + 1 || g.h > g.height + 1);
  $('zoomOut').disabled = exporting || zoom <= 0.25001;
  $('zoomIn').disabled = exporting || zoom >= 7.9999;
  draw();
}

function fitView() {
  zoom = 1;
  panX = 0;
  panY = 0;
  updateView();
}

function changeZoom(next, clientX, clientY) {
  if (exporting || imageExporting) return;
  const g = viewGeometry();
  const x = clientX === undefined ? 0 : clientX - g.box.left - g.width / 2;
  const y = clientY === undefined ? 0 : clientY - g.box.top - g.height / 2;
  const newZoom = C.clamp(next, 0.25, 8);
  const ratio = newZoom / zoom;
  panX = x - (x - panX) * ratio;
  panY = y - (y - panY) * ratio;
  zoom = newZoom;
  updateView();
}

function setCompare() {
  const visible = compare && !exporting;
  $('divider').hidden = !visible;
  $('before').hidden = !visible;
  $('comparison').classList.toggle('active', compare);
  updateView();
}

function moveSplit(event) {
  const viewer = $('viewer');
  const box = viewer.getBoundingClientRect();
  splitPosition = C.clamp((event.clientX - box.left) / viewer.clientWidth, 0.015, 0.985);
  updateView();
}

const handle = $('compareHandle');
let splitPointer = null;
let panPointer = null;

handle.onpointerdown = (e) => {
  if (exporting) return;
  e.preventDefault();
  e.stopPropagation();
  splitPointer = e.pointerId;
  handle.setPointerCapture(e.pointerId);
  moveSplit(e);
};
handle.onpointermove = (e) => {
  if (splitPointer === e.pointerId) moveSplit(e);
};
function endSplit(e) {
  if (e.pointerId === splitPointer) splitPointer = null;
}
handle.onpointerup = endSplit;
handle.onpointercancel = endSplit;
handle.onlostpointercapture = endSplit;

handle.onkeydown = (e) => {
  if (exporting) return;
  let next = splitPosition;
  const step = e.shiftKey ? 0.05 : 0.01;
  if (e.key === 'ArrowLeft') next -= step;
  else if (e.key === 'ArrowRight') next += step;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = 1;
  else return;
  e.preventDefault();
  splitPosition = C.clamp(next, 0.015, 0.985);
  updateView();
};

$('viewer').onpointerdown = (e) => {
  if (exporting || imageExporting || e.target.closest('button') || !$('viewer').classList.contains('can-pan')) return;
  e.preventDefault();
  panPointer = { id: e.pointerId, x: e.clientX, y: e.clientY, panX, panY };
  $('viewer').setPointerCapture(e.pointerId);
  $('viewer').classList.add('panning');
};
$('viewer').onpointermove = (e) => {
  if (panPointer?.id !== e.pointerId) return;
  panX = panPointer.panX + e.clientX - panPointer.x;
  panY = panPointer.panY + e.clientY - panPointer.y;
  updateView();
};
function endPan(e) {
  if (panPointer?.id !== e.pointerId) return;
  panPointer = null;
  $('viewer').classList.remove('panning');
}
$('viewer').onpointerup = endPan;
$('viewer').onpointercancel = endPan;
$('viewer').onlostpointercapture = endPan;

$('viewer').addEventListener(
  'wheel',
  (e) => {
    if (exporting || imageExporting) return;
    e.preventDefault();
    changeZoom(zoom * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
  },
  { passive: false }
);

$('zoomIn').onclick = () => changeZoom(zoom * 1.25);
$('zoomOut').onclick = () => changeZoom(zoom / 1.25);
$('zoomFit').onclick = fitView;
$('viewer').ondblclick = (e) => {
  if (!e.target.closest('button')) fitView();
};
new ResizeObserver(() => updateView()).observe($('viewer'));

$('comparison').onclick = () => {
  compare = !compare;
  setCompare();
};
$('demo').onclick = demo;
$('open').onclick = () => $('file').click();

// --- Video Playback Loop (On-Demand, Zero Idle Spin) ---
function formatTime(t) {
  if (!Number.isFinite(t) || t < 0) return '00:00';
  return `${Math.floor(t / 60).toString().padStart(2, '0')}:${Math.floor(t % 60).toString().padStart(2, '0')}`;
}

function updateVideoTimeUI() {
  const v = $('video');
  $('time').textContent = formatTime(v.currentTime);
  if (Number.isFinite(v.duration) && v.duration > 0) {
    $('seek').value = (v.currentTime / v.duration) * 1000;
  }
}

function stopLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function startLoop() {
  if (rafId !== null) return;
  const tick = () => {
    rafId = null;
    const v = $('video');
    if (kind !== 'video' || v.paused || v.ended) return;
    if (!imageExporting) {
      draw();
      updateVideoTimeUI();
      if (exporting && Number.isFinite(v.duration) && v.duration > 0) {
        const pct = Math.min(100, Math.round((v.currentTime / v.duration) * 100));
        status(`실시간 내보내기… ${pct}% (${formatTime(v.currentTime)} / ${formatTime(v.duration)})`);
      }
    }
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

function togglePlay() {
  if (kind !== 'video' || exporting) return;
  const v = $('video');
  if (v.paused) {
    v.play().catch(() => status('재생할 수 없습니다'));
  } else {
    v.pause();
  }
}

$('play').onclick = togglePlay;
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !['INPUT', 'BUTTON', 'SELECT'].includes(document.activeElement.tagName)) {
    e.preventDefault();
    togglePlay();
  }
});

$('seek').oninput = () => {
  const v = $('video');
  if (kind === 'video' && !exporting && Number.isFinite(v.duration) && v.duration > 0) {
    v.currentTime = ($('seek').value / 1000) * v.duration;
  }
};
$('video').onseeked = () => {
  updateVideoTimeUI();
  draw();
};
$('video').onplay = () => {
  $('play').textContent = 'Ⅱ';
  startLoop();
};
$('video').onpause = () => {
  $('play').textContent = '▶';
  stopLoop();
};
$('video').onended = () => {
  $('play').textContent = '▶';
  stopLoop();
};

// --- Media Loading & Demo Pattern ---
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|bmp|avif|svg|ico)$/i;
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogv|ogg|mkv)$/i;

function detectMediaKind(file) {
  if (file.type?.startsWith('image/')) return 'image';
  if (file.type?.startsWith('video/')) return 'video';
  if (IMAGE_EXT.test(file.name)) return 'image';
  if (VIDEO_EXT.test(file.name)) return 'video';
  return null;
}

function demo() {
  if (exporting) return;
  stopLoop();
  const hadAutoMatch = matchActive && refImage && $('autoMatch').checked;
  if (!hadAutoMatch) invalidateMatch(true);
  const v = $('video');
  v.pause();
  v.removeAttribute('src');
  if (objectURL) {
    URL.revokeObjectURL(objectURL);
    objectURL = null;
  }
  currentVideoFile = null;
  kind = 'demo';
  const c = document.createElement('canvas');
  c.width = 1920;
  c.height = 1080;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1920, 1080);
  g.addColorStop(0, '#9daeb1');
  g.addColorStop(0.5, '#42635b');
  g.addColorStop(1, '#192d2d');
  x.fillStyle = g;
  x.fillRect(0, 0, 1920, 1080);
  x.fillStyle = '#d6c9a8';
  x.fillRect(220, 170, 640, 740);
  x.fillStyle = '#bf6847';
  x.beginPath();
  x.arc(1110, 535, 300, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = '#e4ad68';
  x.fillRect(1320, 650, 400, 260);
  x.fillStyle = '#263e39';
  x.fillRect(380, 390, 640, 520);
  x.fillStyle = '#eee8d0';
  x.font = '28px monospace';
  x.fillText('FRAME / COLOR STUDY', 280, 260);
  for (let i = 0; i < 12; i++) {
    x.fillStyle = `hsl(${i * 30} 42% 56%)`;
    x.fillRect(260 + i * 117, 960, 117, 38);
  }
  source = c;
  size(1920, 1080);
  $('filename').textContent = 'COLOR STUDY / DEMO';
  $('duration').textContent = 'STILL';
  $('time').textContent = '00:00';
  $('play').textContent = '▶';
  $('seek').value = 0;
  if (hadAutoMatch) applyMatch({ auto: true, keepStrength: true });
  else draw();
}

function load(file) {
  if (exporting || !file) return;
  const detected = detectMediaKind(file);
  if (!detected) {
    status('이미지 또는 영상을 선택하세요');
    return;
  }
  const gen = ++mediaGeneration;
  stopLoop();
  const hadAutoMatch = matchActive && refImage && $('autoMatch').checked;
  if (!hadAutoMatch) invalidateMatch(true);
  const v = $('video');
  v.pause();
  v.onloadeddata = null;
  v.onloadedmetadata = null;
  v.onerror = null;
  if (objectURL) URL.revokeObjectURL(objectURL);
  objectURL = URL.createObjectURL(file);
  $('filename').textContent = file.name;
  status('불러오는 중…');

  if (detected === 'image') {
    currentVideoFile = null;
    const image = new Image();
    image.onload = () => {
      if (gen !== mediaGeneration) return;
      kind = 'image';
      source = image;
      size(image.naturalWidth || image.width, image.naturalHeight || image.height);
      $('duration').textContent = 'STILL';
      $('time').textContent = '00:00';
      $('play').textContent = '▶';
      $('seek').value = 0;
      if (hadAutoMatch) {
        applyMatch({ auto: true, keepStrength: true });
      } else {
        draw();
        status('READY');
      }
      syncControls();
    };
    image.onerror = () => {
      if (gen !== mediaGeneration) return;
      status('이미지를 읽을 수 없습니다');
    };
    image.src = objectURL;
  } else {
    currentVideoFile = file;
    let sized = false;
    let finished = false;
    const finishVideoFrame = () => {
      if (gen !== mediaGeneration || finished || v.readyState < 2) return;
      finished = true;
      if (!sized && v.videoWidth && v.videoHeight) {
        sized = true;
        kind = 'video';
        source = v;
        size(v.videoWidth, v.videoHeight);
        $('duration').textContent = formatTime(v.duration);
        $('time').textContent = '00:00';
        $('play').textContent = '▶';
        $('seek').value = 0;
      }
      if (hadAutoMatch) {
        applyMatch({ auto: true, keepStrength: true });
      } else {
        draw();
        status('READY');
      }
      syncControls();
    };
    const onVideoMeta = () => {
      if (gen !== mediaGeneration || sized || !v.videoWidth || !v.videoHeight) return;
      sized = true;
      kind = 'video';
      source = v;
      size(v.videoWidth, v.videoHeight);
      $('duration').textContent = formatTime(v.duration);
      $('time').textContent = '00:00';
      $('play').textContent = '▶';
      $('seek').value = 0;
      if (v.readyState >= 2) draw();
      const canPrimeSeek = v.paused && (!Number.isFinite(v.duration) || v.duration > 0.02);
      if (canPrimeSeek && v.currentTime < 0.001) {
        v.addEventListener('seeked', finishVideoFrame, { once: true });
        v.addEventListener('canplay', finishVideoFrame, { once: true });
        try {
          v.currentTime = 0.001;
        } catch {
          if (v.readyState >= 2) finishVideoFrame();
        }
      } else if (v.readyState >= 2) {
        finishVideoFrame();
      } else {
        v.addEventListener('loadeddata', finishVideoFrame, { once: true });
        v.addEventListener('canplay', finishVideoFrame, { once: true });
      }
    };
    v.onloadedmetadata = onVideoMeta;
    v.onloadeddata = () => {
      onVideoMeta();
      if (v.readyState >= 2 && !finished) draw();
    };
    v.onerror = () => {
      if (gen !== mediaGeneration) return;
      status('영상 코덱을 지원하지 않습니다. MP4 / WebM을 사용하세요.');
    };
    v.src = objectURL;
    v.load();
  }
}

$('file').onchange = (e) => {
  load(e.target.files[0]);
  e.target.value = '';
};

['dragenter', 'dragover'].forEach((name) =>
  $('viewer').addEventListener(name, (e) => {
    e.preventDefault();
    $('viewer').classList.add('drop');
  })
);
['dragleave', 'drop'].forEach((name) =>
  $('viewer').addEventListener(name, (e) => {
    e.preventDefault();
    $('viewer').classList.remove('drop');
    if (name === 'drop') load(e.dataTransfer.files[0]);
  })
);

// --- Download, PNG Export, Offline Video Export ---
function download(blob, name) {
  if (lastDownloadURL) URL.revokeObjectURL(lastDownloadURL);
  const url = URL.createObjectURL(blob);
  lastDownloadURL = url;
  const link = $('saveReadyLink');
  if (link) {
    link.href = url;
    link.download = name;
    link.hidden = false;
  }
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

$('png').onclick = async () => {
  if (!source || exporting || imageExporting) return;
  const w = source.naturalWidth || source.videoWidth || source.width;
  const h = source.naturalHeight || source.videoHeight || source.height;
  const limit = Math.min(
    gl.getParameter(gl.MAX_TEXTURE_SIZE),
    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
    ...gl.getParameter(gl.MAX_VIEWPORT_DIMS)
  );
  if (w > limit || h > limit) {
    status('원본 이미지가 이 기기의 최대 출력 크기(' + limit + 'px)를 초과합니다');
    return;
  }
  const oldWidth = canvas.width;
  const oldHeight = canvas.height;
  imageExporting = true;
  const disabledStates = Array.from(document.querySelectorAll('button,input,select'), (e) => [e, e.disabled]);
  disabledStates.forEach(([e]) => (e.disabled = true));
  status('원본 해상도 PNG 생성 중…');
  try {
    canvas.width = w;
    canvas.height = h;
    draw(true);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw Error('PNG를 생성할 수 없습니다');
    const name = $('filename').textContent.replace(/\.[^.]+$/, '').replace(/[<>:"/\\|?*]/g, '_');
    download(blob, 'FRAME-' + name + '.png');
    status('이미지 내보내기 완료 · PNG ' + w + ' × ' + h);
  } catch (e) {
    status('이미지 내보내기 실패: ' + e.message);
  } finally {
    canvas.width = oldWidth;
    canvas.height = oldHeight;
    imageExporting = false;
    disabledStates.forEach(([e, disabled]) => (e.disabled = disabled));
    updateView();
    syncControls();
  }
};

function pickVideoFormat(hasAudio, preferred = 'mp4') {
  const mp4Candidates = hasAudio
    ? [
        'video/mp4;codecs=avc1.64002A,mp4a.40.2',
        'video/mp4;codecs=avc1.640028,mp4a.40.2',
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4;codecs=avc1,mp4a.40.2',
        'video/mp4',
      ]
    : [
        'video/mp4;codecs=avc1.64002A',
        'video/mp4;codecs=avc1.640028',
        'video/mp4;codecs=avc1.42E01E',
        'video/mp4;codecs=avc1',
        'video/mp4',
      ];
  const webmCandidates = hasAudio
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

  const findMp4 = () => mp4Candidates.find((t) => MediaRecorder.isTypeSupported(t));
  const findWebm = () => webmCandidates.find((t) => MediaRecorder.isTypeSupported(t));

  if (preferred === 'webm') {
    const webm = findWebm();
    if (webm) return { mime: webm, ext: 'webm', isMp4: false };
    const mp4 = findMp4();
    if (mp4) return { mime: mp4, ext: 'mp4', isMp4: true };
    return null;
  }
  const mp4 = findMp4();
  if (mp4) return { mime: mp4, ext: 'mp4', isMp4: true };
  const webm = findWebm();
  if (webm) return { mime: webm, ext: 'webm', isMp4: false };
  return null;
}

function currentExportLabel() {
  const raw = externalLut ? externalLut.title : presets[selected][0];
  return raw.replace(/[<>:"/\\|?*]/g, '_');
}

function setExportProgress(pct, message) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  $('exportProgress').value = clamped;
  $('exportOverlayText').textContent = message;
  status(message);
}

function abortCurrentExport() {
  if (!exporting) return;
  exportAborted = true;
  if (activeRecorder && activeRecorder.state !== 'inactive') {
    activeRecorder.stop();
  }
  if (exportCancelResolve) {
    exportCancelResolve();
    exportCancelResolve = null;
  }
}

$('cancelExport').onclick = abortCurrentExport;
$('cancelExportOverlay').onclick = abortCurrentExport;

const exportDialog = $('exportDialog');

$('exportDialogCancel').onclick = () => exportDialog.close();
exportDialog.addEventListener('click', (e) => {
  if (e.target === exportDialog) exportDialog.close();
});

const VIDEO_QUALITY_PRESETS = {
  high: { id: 'high', label: '고화질', mbps: 15, bitrate: 15000000, bitrateMode: 'variable' },
  standard: { id: 'standard', label: '표준', mbps: 8, bitrate: 8000000, bitrateMode: 'variable' },
  compact: { id: 'compact', label: '경량', mbps: 3, bitrate: 3000000, bitrateMode: 'variable' },
};

function getQualityPreset(key) {
  if (key === 'custom') {
    const raw = Number($('customBitrate')?.value);
    const mbps = C.clamp(Number.isFinite(raw) && raw > 0 ? raw : 8, 1, 100);
    return {
      id: 'custom',
      label: '직접 입력',
      mbps: Number(mbps.toFixed(1)),
      bitrate: Math.round(mbps * 1000000),
      bitrateMode: 'variable',
    };
  }
  return VIDEO_QUALITY_PRESETS[key] || VIDEO_QUALITY_PRESETS.standard;
}

function getExportDimensions() {
  const w = Math.max(2, sourceWidth & ~1);
  const h = Math.max(2, sourceHeight & ~1);
  return { w, h };
}

async function pickWebCodecsVideoConfig(preferred, width, height, bitrate, fps, bitrateMode = 'variable') {
  if (typeof VideoEncoder !== 'function' || typeof VideoFrame !== 'function' || !window.FrameMuxer) {
    return null;
  }
  const mp4Codecs = [
    ...(width * height > 2073600 ? [{ codec: 'avc1.640033', format: 'mp4', avc: { format: 'avc' } }] : []),
    { codec: 'avc1.64002A', format: 'mp4', avc: { format: 'avc' } },
    { codec: 'avc1.640028', format: 'mp4', avc: { format: 'avc' } },
    { codec: 'avc1.4D002A', format: 'mp4', avc: { format: 'avc' } },
    { codec: 'avc1.42E028', format: 'mp4', avc: { format: 'avc' } },
    { codec: 'avc1.42001F', format: 'mp4', avc: { format: 'avc' } },
  ];
  const webmCodecs = [
    { codec: 'vp09.00.41.08', format: 'webm', codecId: 'V_VP9' },
    { codec: 'vp09.00.31.08', format: 'webm', codecId: 'V_VP9' },
    { codec: 'vp8', format: 'webm', codecId: 'V_VP8' },
  ];
  const list = preferred === 'webm' ? [...webmCodecs, ...mp4Codecs] : [...mp4Codecs, ...webmCodecs];
  const modes = bitrateMode === 'variable' ? ['variable', 'constant'] : ['constant', 'variable'];

  for (const item of list) {
    for (const mode of modes) {
      for (const accel of ['prefer-software', 'no-preference', 'prefer-hardware']) {
        const cfg = {
          codec: item.codec,
          width,
          height,
          bitrate,
          bitrateMode: mode,
          framerate: fps,
          hardwareAcceleration: accel,
          ...(item.avc ? { avc: item.avc } : {}),
        };
        try {
          const res = await VideoEncoder.isConfigSupported(cfg);
          if (res.supported) {
            return {
              config: { ...(res.config || cfg), bitrate, bitrateMode: mode },
              ext: item.format,
              isMp4: item.format === 'mp4',
              codecId: item.codecId || 'avc1',
            };
          }
        } catch {
          // try next candidate
        }
      }
    }
  }
  return null;
}

function seekVideoElement(videoEl, timeSec, timeoutMs = 2500) {
  return new Promise((resolve) => {
    if (Math.abs(videoEl.currentTime - timeSec) < 0.0005 && videoEl.readyState >= 2) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      videoEl.removeEventListener('seeked', finish);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    videoEl.addEventListener('seeked', finish, { once: true });
    videoEl.currentTime = timeSec;
  });
}

async function resolveVideoDuration(videoEl) {
  if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) return videoEl.duration;
  // WebM clips without duration header report Infinity until seeked past EOF
  await seekVideoElement(videoEl, 1e7, 2000);
  const d = Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : 0;
  await seekVideoElement(videoEl, 0, 2000);
  return d;
}

async function encodeAudioOffline(file, maxDurationSec, isMp4) {
  if (!file || typeof AudioEncoder !== 'function' || typeof AudioData !== 'function') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;

  let decoded = null;
  const ctx = new AudioCtx();
  try {
    const buf = await file.arrayBuffer();
    decoded = await ctx.decodeAudioData(buf.slice(0));
  } catch {
    return null; // No audio track or unsupported audio stream
  } finally {
    ctx.close().catch(() => {});
  }
  if (!decoded || decoded.numberOfChannels < 1 || decoded.length < 1) return null;

  const channels = Math.min(2, decoded.numberOfChannels);
  let audioBuffer = decoded;
  const targetSampleRate = isMp4 ? decoded.sampleRate : 48000;

  if (audioBuffer.sampleRate !== targetSampleRate && window.OfflineAudioContext) {
    const length = Math.max(1, Math.round(audioBuffer.duration * targetSampleRate));
    const offline = new OfflineAudioContext(channels, length, targetSampleRate);
    const src = offline.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(offline.destination);
    src.start(0);
    audioBuffer = await offline.startRendering();
  }

  const codec = isMp4 ? 'mp4a.40.2' : 'opus';
  const cfg = {
    codec,
    sampleRate: audioBuffer.sampleRate,
    numberOfChannels: channels,
    bitrate: 192000,
  };
  let support;
  try {
    support = await AudioEncoder.isConfigSupported(cfg);
  } catch {
    return null;
  }
  if (!support.supported) return null;

  const samples = [];
  let description = null;
  let encError = null;
  const encoder = new AudioEncoder({
    output(chunk, meta) {
      if (meta?.decoderConfig?.description && !description) {
        description = new Uint8Array(meta.decoderConfig.description).slice();
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({
        data,
        timestamp: chunk.timestamp,
        duration: chunk.duration || 0,
      });
    },
    error(err) {
      encError = err;
    },
  });
  encoder.configure(support.config || cfg);

  const totalSamples = Math.min(
    audioBuffer.length,
    Math.ceil(maxDurationSec * audioBuffer.sampleRate)
  );
  const chunkSize = 4096;
  const channelData = [];
  for (let ch = 0; ch < channels; ch++) channelData.push(audioBuffer.getChannelData(ch));

  for (let offset = 0; offset < totalSamples; offset += chunkSize) {
    if (exportAborted || encError) break;
    const frames = Math.min(chunkSize, totalSamples - offset);
    const planar = new Float32Array(frames * channels);
    for (let ch = 0; ch < channels; ch++) {
      planar.set(channelData[ch].subarray(offset, offset + frames), ch * frames);
    }
    const ad = new AudioData({
      format: 'f32-planar',
      sampleRate: audioBuffer.sampleRate,
      numberOfFrames: frames,
      numberOfChannels: channels,
      timestamp: Math.round((offset * 1e6) / audioBuffer.sampleRate),
      data: planar,
    });
    encoder.encode(ad);
    ad.close();
    if (encoder.encodeQueueSize > 16) {
      await new Promise((r) => setTimeout(r, 2));
    }
  }

  if (!exportAborted && !encError) {
    await encoder.flush();
  }
  if (encoder.state !== 'closed') encoder.close();
  if (encError || !samples.length) return null;

  return {
    samples,
    config: {
      sampleRate: audioBuffer.sampleRate,
      channels,
      bitrate: 192000,
      description,
    },
  };
}

function updateExportMetaText() {
  const isCustom = $('exportQuality').value === 'custom';
  $('customBitrateRow').hidden = !isCustom;
  const preset = getQualityPreset($('exportQuality').value);
  const { w, h } = getExportDimensions();
  const v = $('video');
  const durText = Number.isFinite(v.duration) ? formatTime(v.duration) : '--:--';
  const hasWebCodecs = typeof VideoEncoder === 'function' && typeof VideoFrame === 'function' && Boolean(window.FrameMuxer);
  const modeNote = hasWebCodecs ? '고속 변환 (재생 없음)' : '실시간 녹화 폴백';
  $('exportMeta').textContent = `출력: ${w} × ${h} (원본 해상도) · 30fps · ${preset.mbps} Mbps · 길이 ${durText} · ${modeNote}`;
}

$('exportQuality').onchange = () => {
  updateExportMetaText();
  if ($('exportQuality').value === 'custom') $('customBitrate').focus();
};
$('customBitrate').oninput = updateExportMetaText;
$('exportFormat').onchange = updateExportMetaText;

$('export').onclick = async () => {
  if (kind !== 'video') {
    status('내보낼 영상을 먼저 열어 주세요');
    return;
  }
  const hasWebCodecs = typeof VideoEncoder === 'function' && typeof VideoFrame === 'function' && Boolean(window.FrameMuxer);
  const hasRecorder = Boolean(window.MediaRecorder && canvas.captureStream);
  if (!hasWebCodecs && !hasRecorder) {
    status('이 브라우저는 영상 내보내기를 지원하지 않습니다');
    return;
  }

  const preset = getQualityPreset($('exportQuality').value);
  const { w: wEven, h: hEven } = getExportDimensions();
  let mp4Supported = false;
  let webmSupported = false;
  if (hasWebCodecs) {
    const mp4Probe = await pickWebCodecsVideoConfig('mp4', wEven, hEven, preset.bitrate, 30, preset.bitrateMode);
    const webmProbe = await pickWebCodecsVideoConfig('webm', wEven, hEven, preset.bitrate, 30, preset.bitrateMode);
    mp4Supported = Boolean(mp4Probe?.isMp4);
    webmSupported = Boolean(webmProbe && !webmProbe.isMp4);
  }
  if (!mp4Supported && hasRecorder) {
    mp4Supported = Boolean(pickVideoFormat(false, 'mp4')?.isMp4);
  }
  if (!webmSupported && hasRecorder) {
    const wf = pickVideoFormat(false, 'webm');
    webmSupported = Boolean(wf && !wf.isMp4);
  }

  const mp4Opt = $('exportFormat').querySelector('option[value="mp4"]');
  const webmOpt = $('exportFormat').querySelector('option[value="webm"]');
  mp4Opt.disabled = !mp4Supported;
  mp4Opt.textContent = mp4Supported ? 'MP4 (H.264) — 높은 호환성' : 'MP4 (이 브라우저 미지원)';
  webmOpt.disabled = !webmSupported;
  webmOpt.textContent = webmSupported ? 'WebM (VP9 / VP8) — 웹 표준' : 'WebM (이 브라우저 미지원)';
  if (!mp4Supported && webmSupported) $('exportFormat').value = 'webm';
  else if (mp4Supported && !webmSupported) $('exportFormat').value = 'mp4';

  updateExportMetaText();
  exportDialog.showModal();
};

$('exportDialogConfirm').onclick = async () => {
  const preferredFormat = $('exportFormat').value;
  const qualityKey = $('exportQuality').value;
  exportDialog.close();

  const fileName = `FRAME-${currentExportLabel()}.${preferredFormat}`;
  let fileHandle = null;
  if (typeof window.showSaveFilePicker === 'function' && window.top === window) {
    try {
      fileHandle = await window.showSaveFilePicker({
        suggestedName: fileName,
        types: [
          {
            description: preferredFormat === 'mp4' ? 'MP4 Video' : 'WebM Video',
            accept: {
              [preferredFormat === 'mp4' ? 'video/mp4' : 'video/webm']: ['.' + preferredFormat],
            },
          },
        ],
      });
    } catch (err) {
      if (err.name === 'AbortError') return;
      fileHandle = null;
    }
  }

  startVideoExport(preferredFormat, qualityKey, fileHandle);
};

async function deliverExportBlob(blob, fileName, fileHandle) {
  if (fileHandle) {
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    return true;
  }
  download(blob, fileName);
  return false;
}

async function startVideoExport(preferredFormat = 'mp4', qualityKey = 'standard', fileHandle = null) {
  if (kind !== 'video' || exporting) return;
  const preset = getQualityPreset(qualityKey);
  const { w: wEven, h: hEven } = getExportDimensions();
  const wcChoice = await pickWebCodecsVideoConfig(
    preferredFormat,
    wEven,
    hEven,
    preset.bitrate,
    30,
    preset.bitrateMode
  );

  if (wcChoice) {
    await exportVideoOfflineWebCodecs(wcChoice, preset, fileHandle);
  } else {
    await exportVideoFallbackRecorder(preferredFormat, preset, fileHandle);
  }
}

async function exportVideoOfflineWebCodecs(wcChoice, preset, fileHandle) {
  const bitrate = preset.bitrate;
  const v = $('video');
  const fps = 30;
  const oldWidth = canvas.width;
  const oldHeight = canvas.height;
  const exportW = wcChoice.config.width;
  const exportH = wcChoice.config.height;

  // Freeze visible preview so user never sees flickering/playback during offline export
  const freeze = $('freezeCanvas');
  freeze.width = canvas.width;
  freeze.height = canvas.height;
  freeze.getContext('2d').drawImage(canvas, 0, 0);
  freeze.hidden = false;

  exporting = true;
  exportAborted = false;
  $('saveReadyLink').hidden = true;
  v.pause();
  stopLoop();
  document.querySelectorAll('button,input,select').forEach((e) => (e.disabled = true));
  $('cancelExport').hidden = false;
  $('cancelExport').disabled = false;
  $('cancelExportOverlay').disabled = false;
  $('exportOverlay').hidden = false;
  setExportProgress(0, `${wcChoice.ext.toUpperCase()} 변환 준비 중…`);

  const expVideo = document.createElement('video');
  expVideo.className = 'media-source';
  expVideo.muted = true;
  expVideo.playsInline = true;
  expVideo.preload = 'auto';
  document.body.appendChild(expVideo);

  let videoEncoder = null;
  try {
    await new Promise((resolve, reject) => {
      expVideo.onloadedmetadata = resolve;
      expVideo.onerror = () => reject(Error('영상 디코딩 소스를 열 수 없습니다'));
      expVideo.src = objectURL;
      expVideo.load();
    });

    const duration = await resolveVideoDuration(expVideo);
    if (!Number.isFinite(duration) || duration <= 0) {
      throw Error('영상 길이를 확인할 수 없습니다');
    }

    const totalFrames = Math.max(1, Math.round(duration * fps));
    canvas.width = exportW;
    canvas.height = exportH;

    const videoSamples = [];
    let videoDescription = null;
    let encError = null;

    videoEncoder = new VideoEncoder({
      output(chunk, meta) {
        if (meta?.decoderConfig?.description && !videoDescription) {
          videoDescription = new Uint8Array(meta.decoderConfig.description).slice();
        }
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        videoSamples.push({
          data,
          timestamp: chunk.timestamp,
          duration: chunk.duration || Math.round(1e6 / fps),
          isKey: chunk.type === 'key',
        });
      },
      error(err) {
        encError = err;
      },
    });
    videoEncoder.configure(wcChoice.config);

    const frameDurationUs = Math.round(1e6 / fps);
    const maxSeekTime = Math.max(0, duration - 0.004);
    const label = wcChoice.ext.toUpperCase();

    for (let i = 0; i < totalFrames; i++) {
      if (exportAborted || encError) break;
      const targetTime = Math.min(i / fps, maxSeekTime);
      await seekVideoElement(expVideo, targetTime);
      if (exportAborted || encError) break;

      draw(true, expVideo, i + 1);
      const vf = new VideoFrame(canvas, {
        timestamp: Math.round((i * 1e6) / fps),
        duration: frameDurationUs,
      });
      videoEncoder.encode(vf, { keyFrame: i % 30 === 0 });
      vf.close();

      while (videoEncoder.encodeQueueSize > 8 && !exportAborted && !encError) {
        await new Promise((r) => setTimeout(r, 4));
      }

      if (i % 2 === 0 || i === totalFrames - 1) {
        const pct = ((i + 1) / totalFrames) * 90;
        setExportProgress(pct, `${label} 변환 중… ${Math.round(pct)}% (${i + 1}/${totalFrames} 프레임)`);
      }
    }

    if (encError) throw encError;
    if (exportAborted) {
      status('영상 내보내기 취소됨');
      return;
    }

    setExportProgress(92, `${label} 영상 인코딩 마무리 중…`);
    await videoEncoder.flush();
    videoEncoder.close();
    videoEncoder = null;

    setExportProgress(95, '오디오 트랙 처리 중…');
    const audioResult = await encodeAudioOffline(currentVideoFile, duration, wcChoice.isMp4);
    if (exportAborted) {
      status('영상 내보내기 취소됨');
      return;
    }

    setExportProgress(98, `${label} 파일 생성 중…`);
    const blob = wcChoice.isMp4
      ? FrameMuxer.muxMp4({
          width: exportW,
          height: exportH,
          fps,
          videoSamples,
          videoDescription,
          audioSamples: audioResult?.samples || [],
          audioConfig: audioResult?.config || null,
        })
      : FrameMuxer.muxWebm({
          width: exportW,
          height: exportH,
          fps,
          videoCodecId: wcChoice.codecId,
          videoSamples,
          audioSamples: audioResult?.samples || [],
          audioConfig: audioResult?.config || null,
        });

    const outName = `FRAME-${currentExportLabel()}.${wcChoice.ext}`;
    const directSaved = await deliverExportBlob(blob, outName, fileHandle);
    setExportProgress(100, '저장 완료');
    const audioNote = audioResult ? '오디오 포함' : '무음';
    status(
      `${label} 변환·저장 완료 (${preset.label} · ${exportW}×${exportH} · ${preset.mbps} Mbps · ${audioNote}${directSaved ? '' : ' · 자동 다운로드'})`
    );
  } catch (e) {
    status('내보내기 실패: ' + e.message);
  } finally {
    if (videoEncoder && videoEncoder.state !== 'closed') {
      try { videoEncoder.close(); } catch {}
    }
    expVideo.pause();
    expVideo.removeAttribute('src');
    expVideo.remove();
    canvas.width = oldWidth;
    canvas.height = oldHeight;
    exporting = false;
    $('exportOverlay').hidden = true;
    $('cancelExport').hidden = true;
    freeze.hidden = true;
    document.querySelectorAll('button,input,select').forEach((e) => (e.disabled = false));
    setCompare();
    syncControls();
    draw();
  }
}

async function exportVideoFallbackRecorder(preferredFormat = 'mp4', preset = VIDEO_QUALITY_PRESETS.standard, fileHandle = null) {
  const bitrate = preset.bitrate;
  const v = $('video');
  let recorder = null;
  let stream = null;
  let audioStream = null;
  const oldTime = v.currentTime;
  const wasPaused = v.paused;
  exportAborted = false;

  try {
    v.pause();
    await seekVideoElement(v, 0, 2000);

    exporting = true;
    $('saveReadyLink').hidden = true;
    document.querySelectorAll('button,input,select').forEach((e) => (e.disabled = true));
    $('cancelExport').hidden = false;
    $('cancelExport').disabled = false;
    setCompare();

    stream = canvas.captureStream(30);
    const capture = v.captureStream || v.mozCaptureStream;
    if (capture) {
      audioStream = capture.call(v);
      audioStream.getAudioTracks().forEach((t) => stream.addTrack(t));
    }

    const hasAudio = stream.getAudioTracks().length > 0;
    const format = pickVideoFormat(hasAudio, preferredFormat);
    if (!format) throw Error('지원되는 출력 코덱이 없습니다');

    recorder = new MediaRecorder(stream, {
      mimeType: format.mime,
      videoBitsPerSecond: bitrate,
      ...(hasAudio ? { audioBitsPerSecond: 192000 } : {}),
    });
    activeRecorder = recorder;
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    const done = new Promise((resolve, reject) => {
      recorder.onstop = resolve;
      recorder.onerror = reject;
    });

    recorder.start(250);
    const audioLabel = hasAudio ? '원본 오디오 포함' : '무음 출력';
    const formatLabel = format.ext.toUpperCase();
    status(`실시간 ${formatLabel} 내보내기… 0% · ${audioLabel}`);

    await v.play();
    await new Promise((resolve) => {
      exportCancelResolve = resolve;
      v.addEventListener('ended', resolve, { once: true });
    });
    exportCancelResolve = null;

    if (recorder.state !== 'inactive') recorder.stop();
    await done;

    if (exportAborted) {
      status('영상 내보내기 취소됨');
    } else {
      const blob = new Blob(chunks, { type: format.mime });
      await deliverExportBlob(blob, `FRAME-${currentExportLabel()}.${format.ext}`, fileHandle);
      status(`${format.ext.toUpperCase()} 내보내기 완료 (${preset.mbps} Mbps)`);
    }
  } catch (e) {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    status('내보내기 실패: ' + e.message);
  } finally {
    activeRecorder = null;
    exportCancelResolve = null;
    stream?.getTracks().forEach((t) => t.stop());
    audioStream?.getTracks().forEach((t) => t.stop());
    exporting = false;
    $('cancelExport').hidden = true;
    document.querySelectorAll('button,input,select').forEach((e) => (e.disabled = false));
    v.currentTime = oldTime;
    if (!wasPaused && !exportAborted) v.play().catch(() => {});
    setCompare();
    syncControls();
  }
}

// --- Reset Controls ---
$('reset').onclick = () => {
  Object.assign(values, defaultValues);
  inputSpace = 'srgb';
  $('inputSpace').value = 'srgb';
  definitions.forEach(([id, , , , , suffix]) => {
    $(id).value = values[id];
    $(id + 'Value').textContent = formatControlValue(id, values[id], suffix);
  });
  updateDimensionsMeta();
  onGradeSettingChanged(true);
  draw();
};

// --- Reference Color Matching ---
function imageColors(image) {
  const sample = document.createElement('canvas');
  const w = 160;
  const h = 100;
  sample.width = w;
  sample.height = h;
  const ctx = sample.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const colors = [];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    colors.push([data[i] / 255, data[i + 1] / 255, data[i + 2] / 255]);
  }
  return colors;
}

function applyMatch({ auto = false, keepStrength = false } = {}) {
  if (!refImage || !source) return;
  try {
    if (kind === 'video' && !auto) $('video').pause();
    const state = { ...colorState(), match: null };
    const input = imageColors(source).map((c) => C.grade(c, state));
    const reference = imageColors(refImage);
    matchData = C.match(input, reference);
    matchActive = true;
    if (!keepStrength && +$('matchStrength').value === 0) {
      $('matchStrength').value = 100;
      $('matchValue').textContent = '100%';
    }
    $('refName').textContent = auto
      ? '매칭 자동 적용 · 색 보정 설정에 맞춰 유지됩니다.'
      : '매칭 적용 · 이 프레임에서 계산한 보정을 영상 전체에 유지합니다.';
    syncControls();
    draw();
    status(auto ? '참조 색감 자동 매칭 완료' : '참조 색감 매칭 완료');
  } catch (e) {
    status('매칭 실패: ' + e.message);
  }
}

$('openRef').onclick = () => $('refFile').click();

$('refFile').onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const generation = ++refGeneration;
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    if (generation !== refGeneration) {
      URL.revokeObjectURL(url);
      return;
    }
    if (refURL) URL.revokeObjectURL(refURL);
    refURL = url;
    refImage = image;
    $('refPreview').src = url;
    $('refPreview').hidden = false;
    if ($('autoMatch').checked && source) {
      applyMatch({ auto: true });
    } else {
      matchData = null;
      matchActive = false;
      $('refName').textContent = file.name + ' · 참조에 맞추기를 실행하세요.';
      syncControls();
      draw();
    }
  };
  image.onerror = () => {
    URL.revokeObjectURL(url);
    status('참조 이미지를 읽을 수 없습니다');
  };
  image.src = url;
  e.target.value = '';
};

$('matchRef').onclick = () => applyMatch({ auto: false });

$('clearRef').onclick = () => {
  clearTimeout(rematchTimer);
  rematchTimer = null;
  matchData = null;
  matchActive = false;
  $('refName').textContent = '매칭 해제 · 참조 이미지는 유지됩니다.';
  syncControls();
  draw();
  status('참조 매칭 해제');
};

$('autoMatch').onchange = () => {
  if ($('autoMatch').checked && refImage && source && !matchData) {
    applyMatch({ auto: true });
  }
};

$('matchStrength').oninput = () => {
  $('matchValue').textContent = $('matchStrength').value + '%';
  draw();
};

// --- External .cube LUT Load & Export ---
$('loadLut').onclick = () => $('lutFile').click();

$('lutFile').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const lut = C.parseCube(await file.text());
    if (lut.size * lut.size > gl.getParameter(gl.MAX_TEXTURE_SIZE)) {
      throw Error('이 기기에서는 ' + lut.size + '³ LUT를 지원하지 않습니다');
    }
    externalLut = { ...lut, name: file.name };
    setFilmLut();
    invalidateMatch(true);
    Object.assign(values, {
      amount: 100,
      exposure: 0,
      temp: 0,
      tint: 0,
      contrast: 0,
      highlights: 0,
      shadows: 0,
      saturation: 0,
    });
    definitions.forEach(([id, , , , , suffix]) => {
      if (colorControlIds.has(id)) {
        $(id).value = values[id];
        $(id + 'Value').textContent = formatControlValue(id, values[id], suffix);
      }
    });
    document.querySelectorAll('.stock').forEach((x) => x.classList.remove('selected'));
    $('title').textContent = lut.title;
    $('desc').textContent = filmDescription();
    draw();
    status('LUT 불러오기 완료 · ' + lut.size + '³ / 파일에 지정된 입력 공간을 확인하세요');
  } catch (err) {
    status('LUT 불러오기 실패: ' + err.message);
  } finally {
    e.target.value = '';
  }
};

$('saveLut').onclick = async () => {
  const matchingOnly = $('lutScope').value === 'match';
  if (matchingOnly && !matchData) {
    status('참조에 맞추기를 먼저 실행하세요');
    return;
  }
  const button = $('saveLut');
  button.disabled = true;
  status('33³ LUT 생성 중…');
  await new Promise((resolve) => requestAnimationFrame(resolve));
  try {
    const state = colorState();
    const spaceObj = C.INPUT_SPACES.find((s) => s.id === inputSpace) || C.INPUT_SPACES[0];
    const title = matchingOnly
      ? 'FRAME Reference Match'
      : externalLut
        ? externalLut.title
        : presets[selected][0];
    const comments = [
      'FRAME LUT export',
      `Input: ${matchingOnly ? 'sRGB encoded RGB [0,1]' : spaceObj.label + ' [0,1]'}; Output: sRGB encoded RGB [0,1]`,
      'Grain, halation and vignette are NOT included.',
      'Scope: ' +
        (matchingOnly
          ? 'reference correction only; apply after the same base grade'
          : 'input transform + exposure/develop + film/user LUT strength + reference correction'),
    ];
    let transform;
    if (matchingOnly) {
      transform = (c) => {
        const a = C.lab(c);
        const m = state.match;
        const b = C.rgb(a.map((v, i) => (v - m.source[i]) * m.ratio[i] + m.target[i]));
        return c.map((v, i) => C.clamp(v + (b[i] - v) * state.matchAmount));
      };
      comments.push('Global OKLab statistical color transfer; not a film profile.');
    } else {
      transform = (c) => C.grade(c, state);
      if (externalLut) {
        comments.push(
          'Imported LUT: ' + externalLut.name,
          ...externalLut.comments.map((c) => c.replace(/^#\s?/, ''))
        );
      } else if (profileKeys[selected]) {
        comments.push(
          'Derived from spektrafilm by Andrea Volpato',
          'Source: https://github.com/andreavolpato/spektrafilm',
          'Upstream commit: 3bb2c2d2801ff68b92019cf1dbcbb133d60832bc',
          'Licensed CC BY-SA 4.0. Modified: FRAME exposure/develop/strength/reference composition.',
          'License: https://github.com/andreavolpato/spektrafilm/blob/3bb2c2d2801ff68b92019cf1dbcbb133d60832bc/SPEKTRAFILM_LICENSE.txt'
        );
      } else {
        comments.push('Estimated film look by FRAME; not measured film data.');
      }
    }
    const lut = C.makeLut(transform, 33);
    const text = C.cube(lut, title, comments);
    download(
      new Blob([text], { type: 'text/plain;charset=utf-8' }),
      'FRAME-' + (matchingOnly ? 'reference-match' : title.replace(/[^a-z0-9_-]/gi, '_')) + '.cube'
    );
    status('LUT 저장 완료 · 색 보정만 포함 (입자·빛 번짐·비네트 제외)');
  } catch (err) {
    status('LUT 저장 실패: ' + err.message);
  } finally {
    button.disabled = false;
  }
};

// Expose minimal read-only diagnostics for QA checks
window.FRAME_DEBUG = {
  get isWebGL2() { return isWebGL2; },
  get lutTextureMode() { return lutTextureMode; },
  get rafRunning() { return rafId !== null; },
  currentExportLabel,
  pickVideoFormat,
};

// --- Initial Boot ---
setFilmLut();
$('desc').textContent = filmDescription();
demo();
syncControls();
