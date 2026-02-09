const canvas = document.querySelector("#ascii-canvas");
const ctx = canvas.getContext("2d");

const ramp = "  .:-=+*8#%@";
const glyphs = ramp.split("");

const state = {
  cellWidth: 9,
  cellHeight: 16,
  cols: 0,
  rows: 0,
  points: [],
  smoke: null,
  smokeNext: null,
  emitters: [],
  lastMove: 0,
  lastPointer: null,
  swirlStrength: 1.4,
  smokeLife: 2800,
  inkStrength: 0.45,
  inkRadius: 18,
  activeDecay: 2600,
  flowScale: 0.55,
  contrast: 1,
  active: 0.4,
  baseActive: 0.2,
  baseAlpha: 0.0,
  lastTime: 0,
};

const colors = {
  low: [34, 44, 63],
  high: [255, 106, 61],
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const mix = (a, b, t) => a + (b - a) * t;

const resize = () => {
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * scale);
  canvas.height = Math.floor(window.innerHeight * scale);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  state.cols = Math.floor(window.innerWidth / state.cellWidth);
  state.rows = Math.floor(window.innerHeight / state.cellHeight);
  state.points = [];
  state.smoke = new Float32Array(state.cols * state.rows);
  state.smokeNext = new Float32Array(state.cols * state.rows);

  for (let y = 0; y < state.rows; y += 1) {
    for (let x = 0; x < state.cols; x += 1) {
      state.points.push({
        x: x * state.cellWidth,
        y: y * state.cellHeight,
        seed: Math.random() * 10,
      });
    }
  }
};

const noise = (x, y, t) => {
  const n = Math.sin(x * 0.18 + t * 0.9) + Math.cos(y * 0.13 - t * 0.6);
  const m = Math.sin((x + y) * 0.05 - t * 0.4);
  return (n + m) * 0.25;
};

const flowNoise = (x, y, t) => {
  const n1 = Math.sin(x * 0.9 + t * 0.8);
  const n2 = Math.cos(y * 0.7 - t * 0.6);
  const n3 = Math.sin((x + y) * 0.35 + t * 0.3);
  return (n1 + n2 + n3) * 0.33;
};

const flowAt = (x, y, t) => {
  const eps = 0.8;
  const n1 = flowNoise(x + eps, y, t);
  const n2 = flowNoise(x - eps, y, t);
  const n3 = flowNoise(x, y + eps, t);
  const n4 = flowNoise(x, y - eps, t);
  const dx = (n1 - n2) / (2 * eps);
  const dy = (n3 - n4) / (2 * eps);
  return { x: dy, y: -dx };
};

const addEmitter = (clientX, clientY, strength) => {
  const now = performance.now();
  state.emitters.push({
    x: clientX,
    y: clientY,
    born: now,
    strength,
  });
  state.lastMove = now;

  if (state.emitters.length > 40) {
    state.emitters.shift();
  }
};

const handlePointer = (event) => {
  const point = event.touches ? event.touches[0] : event;
  if (!point) return;
  const x = point.clientX;
  const y = point.clientY;
  const now = performance.now();
  let strength = 1;

  if (state.lastPointer) {
    const dx = x - state.lastPointer.x;
    const dy = y - state.lastPointer.y;
    const dist = Math.hypot(dx, dy);
    const dt = Math.max(16, now - state.lastPointer.time);
    strength = clamp(dist / dt, 0.2, 1.6);

    const steps = Math.max(1, Math.floor(dist / 18));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      addEmitter(state.lastPointer.x + dx * t, state.lastPointer.y + dy * t, strength);
    }
  } else {
    addEmitter(x, y, strength);
  }

  state.lastPointer = { x, y, time: now };
};

const sampleField = (field, x, y) => {
  const x0 = clamp(Math.floor(x), 0, state.cols - 1);
  const y0 = clamp(Math.floor(y), 0, state.rows - 1);
  const x1 = clamp(x0 + 1, 0, state.cols - 1);
  const y1 = clamp(y0 + 1, 0, state.rows - 1);
  const sx = x - x0;
  const sy = y - y0;
  const idx = (ix, iy) => iy * state.cols + ix;
  const v00 = field[idx(x0, y0)];
  const v10 = field[idx(x1, y0)];
  const v01 = field[idx(x0, y1)];
  const v11 = field[idx(x1, y1)];
  const v0 = mix(v00, v10, sx);
  const v1 = mix(v01, v11, sx);
  return mix(v0, v1, sy);
};

const render = (time) => {
  const t = time * 0.001;
  const dt = state.lastTime ? time - state.lastTime : 16;
  state.lastTime = time;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = "14px 'IBM Plex Mono', monospace";
  ctx.textBaseline = "top";

  const targetActive =
    state.baseActive +
    (1 - state.baseActive) * clamp(1 - (time - state.lastMove) / state.activeDecay, 0, 1);
  state.active += (targetActive - state.active) * 0.08;
  const active = state.active;

  const decay = Math.exp(-dt / state.smokeLife);
  const cols = state.cols;
  const rows = state.rows;
  const cellW = state.cellWidth;
  const cellH = state.cellHeight;

  if (state.emitters.length) {
    for (const emitter of state.emitters) {
      const gx = emitter.x / cellW;
      const gy = emitter.y / cellH;
      const radiusX = state.inkRadius / cellW;
      const radiusY = state.inkRadius / cellH;
      const minX = Math.max(0, Math.floor(gx - radiusX));
      const maxX = Math.min(cols - 1, Math.ceil(gx + radiusX));
      const minY = Math.max(0, Math.floor(gy - radiusY));
      const maxY = Math.min(rows - 1, Math.ceil(gy + radiusY));
      for (let y = minY; y <= maxY; y += 1) {
        for (let x = minX; x <= maxX; x += 1) {
          const dx = (x - gx) * cellW;
          const dy = (y - gy) * cellH;
          const dist = Math.hypot(dx, dy);
          if (dist > state.inkRadius) continue;
          const falloff = Math.exp(-dist * 0.12);
          state.smoke[y * cols + x] += emitter.strength * state.inkStrength * falloff;
        }
      }
    }
    state.emitters.length = 0;
  }

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const flow = flowAt(x * state.flowScale, y * state.flowScale, t);
      const step = (dt / 1000) * 6.5 * state.swirlStrength;
      const prevX = x - flow.x * step;
      const prevY = y - flow.y * step;
      const advected = sampleField(state.smoke, prevX, prevY);
      const blur =
        (sampleField(state.smoke, x - 1, y) +
          sampleField(state.smoke, x + 1, y) +
          sampleField(state.smoke, x, y - 1) +
          sampleField(state.smoke, x, y + 1)) *
        0.25;
      const next = (advected * 0.75 + blur * 0.25) * decay;
      state.smokeNext[y * cols + x] = next;
    }
  }

  const swap = state.smoke;
  state.smoke = state.smokeNext;
  state.smokeNext = swap;

  for (const point of state.points) {
    const nx = point.x * 0.08;
    const ny = point.y * 0.08;
    let value = 0.35 + noise(nx, ny, t) * 0.08;
    const index = Math.floor(point.y / state.cellHeight) * state.cols +
      Math.floor(point.x / state.cellWidth);
    const smoke = state.smoke[index] || 0;
    const smokeBoost = smoke * 0.85 * active;
    value += smokeBoost;
    value += Math.sin(t * 0.8 + point.seed) * 0.05;
    value = clamp(value, 0, 1);

    const glyphIndex = Math.floor(value * (glyphs.length - 1));
    const boosted = 0.2 + (value - 0.2) * state.contrast;
    const shade = clamp(boosted, 0.15, 1);
    const colorR = Math.floor(mix(colors.low[0], colors.high[0], shade));
    const colorG = Math.floor(mix(colors.low[1], colors.high[1], shade));
    const colorB = Math.floor(mix(colors.low[2], colors.high[2], shade));

    const motionIntensity = clamp(smokeBoost * 2.6, 0, 1);
    const alpha = clamp(state.baseAlpha + motionIntensity * 0.95, 0, 1);
    ctx.fillStyle = `rgba(${colorR}, ${colorG}, ${colorB}, ${alpha})`;
    ctx.fillText(glyphs[glyphIndex], point.x, point.y);
  }
  requestAnimationFrame(render);
};

const bindControl = (id, onChange) => {
  const input = document.querySelector(`#${id}`);
  const valueEl = document.querySelector(`[data-value="${id}"]`);
  if (!input || !valueEl) return;

  const update = () => {
    const value = parseFloat(input.value);
    valueEl.textContent = input.value;
    onChange(value);
  };

  input.addEventListener("input", update);
  update();
};

window.addEventListener("resize", resize);
window.addEventListener("pointermove", handlePointer);
window.addEventListener("touchmove", handlePointer, { passive: true });
window.addEventListener("pointerdown", handlePointer);

resize();
bindControl("cellWidth", (value) => {
  state.cellWidth = value;
  resize();
});
bindControl("cellHeight", (value) => {
  state.cellHeight = value;
  resize();
});
bindControl("swirlStrength", (value) => {
  state.swirlStrength = value;
});
bindControl("smokeLife", (value) => {
  state.smokeLife = value;
});
bindControl("inkStrength", (value) => {
  state.inkStrength = value;
});
bindControl("inkRadius", (value) => {
  state.inkRadius = value;
});
bindControl("activeDecay", (value) => {
  state.activeDecay = value;
});
bindControl("flowScale", (value) => {
  state.flowScale = value;
});
bindControl("contrast", (value) => {
  state.contrast = value;
});
bindControl("baseAlpha", (value) => {
  state.baseAlpha = value;
});
requestAnimationFrame(render);
