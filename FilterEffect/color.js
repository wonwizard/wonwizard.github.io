/* FRAME color engine. Built-in LUT assets: Andrea Volpato / spektrafilm, CC BY-SA 4.0. */
(function (root) {
  'use strict';

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  };

  // Standard sRGB EOTF / OETF
  const decode = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const encode = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055);

  // Mid-gray (0.18) preserving C1-continuous highlight rolloff for wide-DR camera Log inputs
  const rolloff = (x) => {
    const p = Math.max(x, 0);
    return p <= 0.18 ? p : 0.18 + 0.82 * ((p - 0.18) / (p + 0.64));
  };

  const INPUT_SPACES = [
    { id: 'srgb', code: 0, label: 'sRGB / Rec.709' },
    { id: 'slog3', code: 1, label: 'Sony S-Log3' },
    { id: 'vlog', code: 2, label: 'Panasonic V-Log' },
    { id: 'clog3', code: 3, label: 'Canon Log 3' },
    { id: 'logc3', code: 4, label: 'ARRI LogC3 (EI 800)' },
  ];

  const INPUT_SPACE_CODE = Object.fromEntries(INPUT_SPACES.map((s) => [s.id, s.code]));

  function decodeInput(v, space = 'srgb') {
    const code = typeof space === 'number' ? space : (INPUT_SPACE_CODE[space] ?? 0);
    if (code === 0) return decode(v);
    let lin = 0;
    if (code === 1) {
      // Sony S-Log3
      const x = v * 1023.0;
      lin = x >= 171.2102946929
        ? Math.pow(10, (x - 420.0) / 261.5) * 0.19 - 0.01
        : ((x - 95.0) * 0.01125) / (171.2102946929 - 95.0);
    } else if (code === 2) {
      // Panasonic V-Log
      lin = v < 0.181
        ? (v - 0.125) / 5.6
        : Math.pow(10, (v - 0.598206) / 0.241514) - 0.00873;
    } else if (code === 3) {
      // Canon Log 3
      if (v < 0.097465473) {
        lin = -(Math.pow(10, (0.12783901 - v) / 0.36726845) - 1) / 14.98325;
      } else if (v <= 0.15277891) {
        lin = (v - 0.12512219) / 1.9754798;
      } else {
        lin = (Math.pow(10, (v - 0.12267599) / 0.36726845) - 1) / 14.98325;
      }
    } else if (code === 4) {
      // ARRI LogC3 (EI 800)
      lin = v > 0.1496582
        ? (Math.pow(10, (v - 0.385537) / 0.2471896) - 0.052272) / 5.555556
        : (v - 0.092809) / 5.367655;
    }
    return rolloff(lin);
  }

  function lab(rgb) {
    const [r, g, b] = rgb.map(decode);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  }

  function rgb([L, a, b]) {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ].map(encode);
  }

  // Tetrahedral 3D LUT interpolation
  function sample(lut, color) {
    const n = lut.size;
    const scale = n - 1;
    const coords = color.map(
      (v, i) => clamp((v - lut.domainMin[i]) / (lut.domainMax[i] - lut.domainMin[i])) * scale
    );
    const base = coords.map((v) => Math.min(n - 2, Math.floor(v)));
    const f = coords.map((v, i) => v - base[i]);
    const order = [0, 1, 2].sort((a, b) => f[b] - f[a]);
    const vertices = [base.slice()];
    for (const k of order) {
      const next = vertices.at(-1).slice();
      next[k]++;
      vertices.push(next);
    }
    const weights = [
      1 - f[order[0]],
      f[order[0]] - f[order[1]],
      f[order[1]] - f[order[2]],
      f[order[2]],
    ];
    const out = [0, 0, 0];
    vertices.forEach((v, j) => {
      const index = 3 * (v[0] + n * (v[1] + n * v[2]));
      for (let c = 0; c < 3; c++) out[c] += lut.table[index + c] * weights[j];
    });
    return out;
  }

  function wbGain(temp = 0, tint = 0) {
    const t = temp * 0.0025;
    const m = tint * 0.002;
    const r = Math.exp(t);
    const g = Math.exp(-m);
    const b = Math.exp(-t);
    const norm = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return [r / norm, g / norm, b / norm];
  }

  function grade(color, state) {
    const inputSpace = state.inputSpace || 'srgb';
    const exposure = state.exposure || 0;
    const expScale = 2 ** exposure;
    const wb = wbGain(state.temp || 0, state.tint || 0);

    const exposed = color.map((v, i) =>
      clamp(encode(Math.max(decodeInput(v, inputSpace) * expScale * wb[i], 0)))
    );

    const film = sample(state.lut, exposed);
    let c = exposed.map((v, i) => clamp(v + (film[i] - v) * state.amount));

    const shadows = state.shadows || 0;
    const highlights = state.highlights || 0;
    if (shadows !== 0 || highlights !== 0) {
      const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      const sMask = 1 - smoothstep(0.0, 0.55, y);
      const hMask = smoothstep(0.45, 1.0, y);
      const delta = shadows * 0.0025 * sMask * (1 - y) + highlights * 0.0025 * hMask * y;
      c = c.map((v) => clamp(v + delta));
    }

    const contrast = state.contrast || 0;
    if (contrast !== 0) {
      const k = 1 + contrast * 0.0065;
      c = c.map((v) => clamp((v - 0.5) * k + 0.5));
    }

    const saturation = state.saturation || 0;
    if (saturation !== 0) {
      const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      const s = 1 + saturation * 0.01;
      c = c.map((v) => clamp(y + (v - y) * s));
    }

    if (state.match) {
      const ma = state.matchAmount ?? 1;
      if (ma > 0) {
        const a = lab(c);
        const m = state.match;
        const adjusted = a.map((v, i) => (v - m.source[i]) * m.ratio[i] + m.target[i]);
        const b = rgb(adjusted);
        c = c.map((v, i) => v + (b[i] - v) * ma);
      }
    }

    return c.map((v) => clamp(v));
  }

  function makeLut(transform, n = 33) {
    const table = new Float32Array(n ** 3 * 3);
    let k = 0;
    for (let b = 0; b < n; b++) {
      for (let g = 0; g < n; g++) {
        for (let r = 0; r < n; r++) {
          const c = transform([r / (n - 1), g / (n - 1), b / (n - 1)]);
          for (let i = 0; i < 3; i++) table[k++] = c[i];
        }
      }
    }
    return { size: n, domainMin: [0, 0, 0], domainMax: [1, 1, 1], table };
  }

  function parseCube(text) {
    if (text.length > 50 * 1024 * 1024) {
      throw Error('LUT 파일이 너무 큽니다 (최대 50 MB)');
    }
    let size = null;
    let title = 'Imported LUT';
    let domainMin = [0, 0, 0];
    let domainMax = [1, 1, 1];
    const rows = [];
    const comments = [];

    for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith('#')) {
        comments.push(line);
        continue;
      }
      const body = line.split('#')[0].trim();
      const parts = body.split(/\s+/);
      const key = parts[0].toUpperCase();
      if (key === 'TITLE') {
        title = body.slice(5).trim().replace(/^"|"$/g, '');
        continue;
      }
      if (key === 'LUT_1D_SIZE' || key === 'LUT_1D_INPUT_RANGE') {
        throw Error('1D 또는 1D+3D LUT는 지원하지 않습니다');
      }
      if (key === 'LUT_3D_SIZE') {
        if (size !== null) throw Error('LUT_3D_SIZE가 중복되었습니다');
        size = Number(parts[1]);
        continue;
      }
      if (key === 'DOMAIN_MIN' || key === 'DOMAIN_MAX') {
        if (parts.length !== 4) throw Error('DOMAIN 형식 오류');
        const v = parts.slice(1).map(Number);
        if (key === 'DOMAIN_MIN') domainMin = v;
        else domainMax = v;
        continue;
      }
      if (parts.length !== 3 || !parts.every((v) => Number.isFinite(Number(v)))) {
        throw Error('지원하지 않는 LUT 행: ' + body.slice(0, 60));
      }
      rows.push(...parts.map(Number));
    }

    if (!Number.isInteger(size) || size < 2 || size > 65) {
      throw Error('지원 LUT 크기: 2~65');
    }
    if (rows.length !== size ** 3 * 3) {
      throw Error(`LUT 데이터 수 오류: ${size ** 3}개 RGB 행 필요`);
    }
    if (!domainMin.every((v, i) => Number.isFinite(v) && Number.isFinite(domainMax[i]) && v < domainMax[i])) {
      throw Error('LUT 입력 범위가 올바르지 않습니다');
    }

    return {
      size,
      title,
      domainMin,
      domainMax,
      table: new Float32Array(rows),
      comments,
    };
  }

  function cube(lut, title, comments = []) {
    const lines = comments.map((s) => '# ' + s.replace(/[\r\n]/g, ' '));
    lines.push(
      `TITLE "${title.replace(/["\r\n]/g, ' ')}"`,
      `LUT_3D_SIZE ${lut.size}`,
      'DOMAIN_MIN 0 0 0',
      'DOMAIN_MAX 1 1 1'
    );
    for (let i = 0; i < lut.table.length; i += 3) {
      lines.push(Array.from(lut.table.subarray(i, i + 3), (v) => v.toFixed(8)).join(' '));
    }
    return lines.join('\n') + '\n';
  }

  function stats(colors) {
    const samples = colors.map(lab).filter((v) => v.every(Number.isFinite));
    if (samples.length < 16) throw Error('분석할 이미지 데이터가 부족합니다');
    const sorted = samples.map((v) => v[0]).sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.02)];
    const hi = sorted[Math.floor(sorted.length * 0.98)];
    const trimmed = samples.filter((v) => v[0] >= lo && v[0] <= hi);
    const mean = [0, 1, 2].map((i) => trimmed.reduce((s, v) => s + v[i], 0) / trimmed.length);
    const std = [0, 1, 2].map((i) =>
      Math.sqrt(trimmed.reduce((s, v) => s + (v[i] - mean[i]) ** 2, 0) / trimmed.length)
    );
    return { mean, std, count: trimmed.length };
  }

  function match(source, target) {
    const a = stats(source);
    const b = stats(target);
    return {
      source: a.mean,
      target: b.mean.map(
        (v, i) => a.mean[i] + clamp(v - a.mean[i], i === 0 ? -0.3 : -0.12, i === 0 ? 0.3 : 0.12)
      ),
      ratio: a.std.map((v, i) => (v < 0.005 || b.std[i] < 0.005 ? 1 : clamp(b.std[i] / v, 0.5, 2))),
      samples: [a.count, b.count],
    };
  }

  root.FrameColor = {
    INPUT_SPACES,
    INPUT_SPACE_CODE,
    clamp,
    smoothstep,
    decode,
    encode,
    rolloff,
    decodeInput,
    wbGain,
    lab,
    rgb,
    sample,
    grade,
    makeLut,
    parseCube,
    cube,
    stats,
    match,
  };
})(typeof window === 'undefined' ? globalThis : window);
