const CELL = 48;
const DOT_STEP = 4;

/**
 * Pure, frame-rate-independent smoothing step for the interactive room backdrop.
 * Returns true while another animation frame is needed, or false when settled.
 */
export function stepBackdropState(state, dtMs) {
  if (state.reducedMotion) {
    state.alpha = 0;
    state.targetAlpha = 0;
    state.boost = 0;
    state.targetBoost = 0;
    return false;
  }

  const dt = Math.min(Math.max(dtMs || 16, 0), 64);
  const posEase = 1 - Math.exp(-dt * 0.018);
  const trailEase = 1 - Math.exp(-dt * 0.007);
  const alphaEase = 1 - Math.exp(-dt * (state.targetAlpha > state.alpha ? 0.016 : 0.011));
  const boostEase = 1 - Math.exp(-dt * 0.01);

  state.x += (state.targetX - state.x) * posEase;
  state.y += (state.targetY - state.y) * posEase;
  state.tx += (state.x - state.tx) * trailEase;
  state.ty += (state.y - state.ty) * trailEase;
  state.alpha += (state.targetAlpha - state.alpha) * alphaEase;
  state.boost += (state.targetBoost - state.boost) * boostEase;

  const restBoost = state.dragging ? 0.75 : 0;
  state.targetBoost = restBoost + (state.targetBoost - restBoost) * Math.exp(-dt * 0.008);
  if (Math.abs(state.targetBoost - restBoost) < 0.002) state.targetBoost = restBoost;

  const alphaSettled = Math.abs(state.alpha - state.targetAlpha) < 0.002;
  if (alphaSettled) state.alpha = state.targetAlpha;

  if (alphaSettled && state.targetAlpha === 0) {
    state.boost = 0;
    state.targetBoost = 0;
    return false;
  }

  const posSettled = Math.hypot(state.targetX - state.x, state.targetY - state.y) < 0.25;
  const trailSettled = Math.hypot(state.x - state.tx, state.y - state.ty) < 0.35;
  const boostSettled = Math.abs(state.boost - state.targetBoost) < 0.005;

  if (alphaSettled && posSettled && trailSettled && boostSettled) {
    state.x = state.targetX;
    state.y = state.targetY;
    state.tx = state.targetX;
    state.ty = state.targetY;
    state.boost = state.targetBoost;
    return false;
  }

  return true;
}

export function initRoomBackdrop(canvas) {
  const ctx = canvas?.getContext?.('2d');
  if (!canvas || !ctx) return {setActive() {}, refreshTheme() {}};

  const isDark = () => document.documentElement.dataset.theme === 'dark';

  const motionQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  const pointerQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(hover: hover) and (pointer: fine)')
    : null;

  const state = {
    x: 0,
    y: 0,
    tx: 0,
    ty: 0,
    targetX: 0,
    targetY: 0,
    alpha: 0,
    targetAlpha: 0,
    boost: 0,
    targetBoost: 0,
    dragging: false,
    reducedMotion: Boolean(motionQuery?.matches)
  };

  let enabled = false;
  let active = false;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let pattern = null;
  let patternDpr = 0;
  let patternTheme = '';
  let rafId = 0;
  let lastFrame = 0;

  function buildPattern() {
    const theme = isDark() ? 'dark' : 'light';
    if (pattern && patternDpr === dpr && patternTheme === theme) return;
    const useMatrix = typeof DOMMatrix === 'function';
    const tileScale = useMatrix ? dpr : 1;
    const tile = document.createElement('canvas');
    tile.width = Math.max(1, Math.round(CELL * tileScale));
    tile.height = Math.max(1, Math.round(CELL * tileScale));
    const tctx = tile.getContext('2d');
    if (!tctx) return;

    tctx.scale(tileScale, tileScale);
    tctx.fillStyle = theme === 'dark' ? 'rgba(255, 255, 255, 0.08)' : 'rgba(52, 54, 72, 0.11)';
    for (let i = DOT_STEP; i < CELL; i += DOT_STEP) {
      tctx.fillRect(i, 0, 1, 1);
      tctx.fillRect(0, i, 1, 1);
    }
    tctx.fillStyle = theme === 'dark' ? 'rgba(255, 255, 255, 0.14)' : 'rgba(52, 54, 72, 0.17)';
    tctx.fillRect(0, 0, 1.25, 1.25);

    pattern = ctx.createPattern(tile, 'repeat');
    if (pattern && useMatrix) pattern.setTransform(new DOMMatrix().scale(1 / tileScale));
    patternDpr = dpr;
    patternTheme = theme;
  }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    buildPattern();
  }

  function strokeGridGlow(cx, cy, radius, intensity, originX, originY, dark) {
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    if (dark) {
      grad.addColorStop(0, `rgba(255, 186, 102, ${0.78 * intensity})`);
      grad.addColorStop(0.28, `rgba(244, 124, 76, ${0.62 * intensity})`);
      grad.addColorStop(0.58, `rgba(116, 134, 255, ${0.58 * intensity})`);
      grad.addColorStop(0.86, `rgba(98, 116, 238, ${0.24 * intensity})`);
      grad.addColorStop(1, 'rgba(98, 116, 238, 0)');
    } else {
      grad.addColorStop(0, `rgba(237, 98, 47, ${0.68 * intensity})`);
      grad.addColorStop(0.26, `rgba(217, 134, 30, ${0.56 * intensity})`);
      grad.addColorStop(0.56, `rgba(52, 63, 177, ${0.52 * intensity})`);
      grad.addColorStop(0.85, `rgba(74, 90, 204, ${0.20 * intensity})`);
      grad.addColorStop(1, 'rgba(52, 63, 177, 0)');
    }

    const minCol = Math.floor((cx - radius - originX) / CELL);
    const maxCol = Math.ceil((cx + radius - originX) / CELL);
    const minRow = Math.floor((cy - radius - originY) / CELL);
    const maxRow = Math.ceil((cy + radius - originY) / CELL);
    const startX = originX + minCol * CELL;
    const endX = originX + maxCol * CELL;
    const startY = originY + minRow * CELL;
    const endY = originY + maxRow * CELL;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    ctx.strokeStyle = grad;
    ctx.lineWidth = 1.35;
    ctx.setLineDash([1.2, 2.8]);
    ctx.lineDashOffset = 0;

    ctx.beginPath();
    for (let col = minCol; col <= maxCol; col++) {
      const gx = originX + col * CELL;
      ctx.moveTo(gx + 0.5, startY);
      ctx.lineTo(gx + 0.5, endY);
    }
    for (let row = minRow; row <= maxRow; row++) {
      const gy = originY + row * CELL;
      ctx.moveTo(startX, gy + 0.5);
      ctx.lineTo(endX, gy + 0.5);
    }
    ctx.stroke();

    ctx.fillStyle = grad;
    const rSq = radius * radius;
    for (let col = minCol; col <= maxCol; col++) {
      const gx = originX + col * CELL;
      const dx = gx - cx;
      for (let row = minRow; row <= maxRow; row++) {
        const gy = originY + row * CELL;
        const dy = gy - cy;
        if (dx * dx + dy * dy <= rSq) ctx.fillRect(gx - 0.6, gy - 0.6, 2.2, 2.2);
      }
    }
    ctx.restore();
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const originX = ((width / 2) % CELL + CELL) % CELL;
    const originY = ((height / 2) % CELL + CELL) % CELL;

    if (pattern) {
      ctx.save();
      ctx.translate(originX, originY);
      ctx.fillStyle = pattern;
      ctx.fillRect(-originX, -originY, width, height);
      ctx.restore();
    }

    if (state.reducedMotion || state.alpha <= 0.003) return;

    const dark = isDark();
    const radius = 210 + state.boost * 55;
    const washRadius = radius * 0.9;
    const wash = ctx.createRadialGradient(state.x, state.y, 0, state.x, state.y, washRadius);
    if (dark) {
      wash.addColorStop(0, `rgba(255, 202, 123, ${(0.09 + 0.03 * state.boost) * state.alpha})`);
      wash.addColorStop(0.4, `rgba(244, 124, 76, ${0.045 * state.alpha})`);
      wash.addColorStop(0.72, `rgba(116, 134, 255, ${0.05 * state.alpha})`);
      wash.addColorStop(1, 'rgba(116, 134, 255, 0)');
    } else {
      wash.addColorStop(0, `rgba(255, 202, 123, ${(0.12 + 0.04 * state.boost) * state.alpha})`);
      wash.addColorStop(0.4, `rgba(237, 98, 47, ${0.05 * state.alpha})`);
      wash.addColorStop(0.72, `rgba(52, 63, 177, ${0.045 * state.alpha})`);
      wash.addColorStop(1, 'rgba(52, 63, 177, 0)');
    }
    ctx.fillStyle = wash;
    ctx.beginPath();
    ctx.arc(state.x, state.y, washRadius, 0, Math.PI * 2);
    ctx.fill();

    if (Math.hypot(state.x - state.tx, state.y - state.ty) > 6) {
      strokeGridGlow(state.tx, state.ty, radius * 0.85, state.alpha * (0.34 + 0.16 * state.boost), originX, originY, dark);
    }
    strokeGridGlow(state.x, state.y, radius, state.alpha * (0.95 + 0.15 * state.boost), originX, originY, dark);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastFrame = 0;
  }

  function frame(now) {
    rafId = 0;
    if (!active || document.hidden) return;
    const dt = lastFrame ? now - lastFrame : 16;
    lastFrame = now;
    const keepGoing = stepBackdropState(state, dt);
    draw();
    if (keepGoing) rafId = requestAnimationFrame(frame);
    else lastFrame = 0;
  }

  function schedule() {
    if (!active || document.hidden || rafId) return;
    lastFrame = 0;
    rafId = requestAnimationFrame(frame);
  }

  function isOverUi(target) {
    return target instanceof Element && Boolean(target.closest('.chat-shell, .hero, .create-bar, .card, header, dialog'));
  }

  function onPointerMove(event) {
    if (!active || state.reducedMotion || event.pointerType === 'touch') return;
    if (isOverUi(event.target)) {
      state.targetAlpha = 0;
      schedule();
      return;
    }
    const distance = state.alpha < 0.02
      ? 0
      : Math.hypot(event.clientX - state.targetX, event.clientY - state.targetY);
    const speedBoost = Math.min(1, distance / 42);
    state.targetBoost = Math.max(state.dragging ? 0.85 : 0, Math.max(state.targetBoost, speedBoost));
    if (state.alpha < 0.02) {
      state.x = state.tx = event.clientX;
      state.y = state.ty = event.clientY;
    }
    state.targetX = event.clientX;
    state.targetY = event.clientY;
    state.targetAlpha = 1;
    schedule();
  }

  function onPointerDown(event) {
    if (!active || state.reducedMotion || event.pointerType === 'touch' || event.button !== 0 || isOverUi(event.target)) return;
    state.dragging = true;
    state.targetBoost = 0.85;
    if (state.alpha < 0.02) {
      state.x = state.tx = event.clientX;
      state.y = state.ty = event.clientY;
    }
    state.targetX = event.clientX;
    state.targetY = event.clientY;
    state.targetAlpha = 1;
    schedule();
  }

  function onPointerUp() {
    if (!active || !state.dragging) return;
    state.dragging = false;
    schedule();
  }

  function onLeave() {
    if (!active) return;
    state.dragging = false;
    state.targetAlpha = 0;
    schedule();
  }

  function onResize() {
    if (!active) return;
    resize();
    draw();
  }

  function onVisibilityChange() {
    if (!active) return;
    if (document.hidden) stopLoop();
    else {
      draw();
      if (state.alpha > 0.002 || state.targetAlpha > 0) schedule();
    }
  }

  function onMotionChange(event) {
    state.reducedMotion = event.matches;
    if (state.reducedMotion) {
      stopLoop();
      state.alpha = 0;
      state.targetAlpha = 0;
      state.boost = 0;
      state.targetBoost = 0;
      state.dragging = false;
      if (active) draw();
    }
  }

  function bindEvents(on) {
    const method = on ? 'addEventListener' : 'removeEventListener';
    window[method]('pointermove', onPointerMove, {passive: true});
    window[method]('pointerdown', onPointerDown, {passive: true});
    window[method]('pointerup', onPointerUp, {passive: true});
    window[method]('pointercancel', onPointerUp, {passive: true});
    window[method]('blur', onLeave);
    window[method]('resize', onResize, {passive: true});
    document[method]('pointerleave', onLeave);
    document[method]('visibilitychange', onVisibilityChange);
    motionQuery?.[method]('change', onMotionChange);
  }

  function resetState() {
    state.alpha = 0;
    state.targetAlpha = 0;
    state.dragging = false;
    state.boost = 0;
    state.targetBoost = 0;
  }

  function syncRunning() {
    const shouldRun = enabled && (pointerQuery ? pointerQuery.matches : true);
    if (active === shouldRun) return;
    active = shouldRun;
    canvas.hidden = !active;
    if (active) {
      state.reducedMotion = Boolean(motionQuery?.matches);
      resetState();
      bindEvents(true);
      resize();
      draw();
    } else {
      stopLoop();
      bindEvents(false);
      resetState();
    }
  }

  function setActive(nextEnabled) {
    const shouldEnable = Boolean(nextEnabled);
    if (enabled === shouldEnable) return;
    enabled = shouldEnable;
    pointerQuery?.[enabled ? 'addEventListener' : 'removeEventListener']('change', syncRunning);
    syncRunning();
  }

  function refreshTheme() {
    if (!active) return;
    buildPattern();
    draw();
  }

  return {setActive, refreshTheme};
}
