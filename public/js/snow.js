// snow.js — new-year snow on one canvas: three depths of flakes, a drift that
// builds up on the bottom panel and breaks off when the tab changes.

const Snow = (() => {
  const STEP = 4; // px between drift columns
  const SETTLE_S = 18; // seconds to a full drift
  const TAU = Math.PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);
  let canvas, ctx, frame = 0, last = 0, clock = 0, checkAt = 0;
  let W = 0, H = 0, dpr = 1;
  let flakes = [], powder = [], chunks = [], sprites;
  let pill = null, radius = 0, height = new Float32Array(0), limit = new Float32Array(0), shown = false;

  const still = () => document.documentElement.dataset.motion === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches;

  function sprite(size, draw) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    g.translate(size / 2, size / 2);
    draw(g, size / 2);
    return c;
  }

  const softDot = (core) => sprite(64, (g, r) => {
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, r);
    glow.addColorStop(0, "rgba(255,255,255,1)");
    glow.addColorStop(core, "rgba(238,247,255,.85)");
    glow.addColorStop(1, "rgba(220,236,255,0)");
    g.fillStyle = glow;
    g.fillRect(-r, -r, r * 2, r * 2);
  });

  // a six-armed crystal for the few flakes closest to the eye
  const crystal = () => sprite(64, (g, r) => {
    g.strokeStyle = "#f4faff";
    g.lineCap = "round";
    g.shadowColor = "#bfe0ff";
    g.shadowBlur = 4;
    for (let arm = 0; arm < 6; arm++) {
      g.rotate(TAU / 6);
      g.lineWidth = 3;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -r * 0.82); g.stroke();
      g.lineWidth = 2;
      for (const [at, len] of [[0.38, 0.24], [0.62, 0.17]]) {
        g.beginPath();
        g.moveTo(-r * len, -r * (at + len * 0.8));
        g.lineTo(0, -r * at);
        g.lineTo(r * len, -r * (at + len * 0.8));
        g.stroke();
      }
    }
  });

  function flake(kind, anywhere) {
    const k = [
      { size: [2, 4], fall: [14, 24], alpha: [0.25, 0.45], sway: 6 },
      { size: [5, 8], fall: [28, 44], alpha: [0.5, 0.8], sway: 14 },
      { size: [11, 17], fall: [46, 68], alpha: [0.6, 0.9], sway: 24 },
    ][kind];
    return {
      kind, x: rnd(0, W), y: anywhere ? rnd(-H, H) : rnd(-60, -10), size: rnd(...k.size), fall: rnd(...k.fall),
      alpha: rnd(...k.alpha), sway: k.sway * rnd(0.6, 1.3), phase: rnd(0, TAU), freq: rnd(0.4, 1.1), spin: rnd(-0.7, 0.7), angle: rnd(0, TAU),
    };
  }

  // address bar and keyboard only change the height: keep the flakes and the drift
  function resize() {
    const sameWidth = flakes.length && W === window.innerWidth;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    if (sameWidth) return shapeDrift(false);
    const many = Math.min(2, Math.max(1, W / 420));
    flakes = [[46, 0], [28, 1], [7, 2]].flatMap(([n, kind]) => Array.from({ length: Math.round(n * many) }, () => flake(kind, true)));
    shapeDrift(true);
  }

  // Panel position, and the uneven top the drift grows towards.
  function shapeDrift(reset) {
    pill = document.querySelector(".bottomnav .navpill");
    const box = pill?.getBoundingClientRect();
    if (!box?.width) return;
    radius = Math.min(parseFloat(getComputedStyle(pill).borderTopLeftRadius) || 0, box.height / 2);
    const count = Math.floor(box.width / STEP) + 1;
    if (!reset && count === height.length) return;
    height = new Float32Array(count);
    const a = rnd(0, TAU), b = rnd(0, TAU);
    limit = Float32Array.from({ length: count }, (_, i) => {
      const x = i * STEP;
      const edge = Math.min(1, Math.min(x, box.width - x) / (radius + 14));
      const wave = 11 + 3.6 * Math.sin(x / 31 + a) + 2.2 * Math.sin(x / 11.5 + b);
      return Math.max(0, wave * Math.sin((edge * Math.PI) / 2));
    });
  }

  // top edge of the rounded panel at a given offset from its left side
  function surface(box, x) {
    const d = Math.min(x, box.width - x);
    return box.top + (d < radius ? radius - Math.sqrt(Math.max(0, radius * radius - (radius - d) ** 2)) : 0) + 1;
  }

  function drawDrift(box) {
    const n = height.length;
    const xs = (i) => box.left + Math.min(box.width, i * STEP);
    const top = (i) => surface(box, Math.min(box.width, i * STEP)) - height[i];
    ctx.beginPath();
    ctx.moveTo(xs(0), top(0));
    for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(xs(i), top(i), (xs(i) + xs(i + 1)) / 2, (top(i) + top(i + 1)) / 2);
    ctx.lineTo(xs(n - 1), top(n - 1));
    for (let i = n - 1; i >= 0; i--) {
      // a soft lip hanging over the edge
      const lip = height[i] > 2 ? 1.5 + Math.sin(i * 0.9) * 1.1 + Math.sin(i * 0.37) * 0.9 : 0;
      ctx.lineTo(xs(i), surface(box, Math.min(box.width, i * STEP)) + lip);
    }
    ctx.closePath();
    const paint = ctx.createLinearGradient(0, box.top - 16, 0, box.top + 5);
    paint.addColorStop(0, "#ffffff");
    paint.addColorStop(0.55, "#eef7ff");
    paint.addColorStop(1, "#b9d4ea");
    ctx.save();
    ctx.shadowColor = "rgba(0,12,24,.35)";
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = paint;
    ctx.fill();
    ctx.restore();
    // glints that come and go
    ctx.fillStyle = "#fff";
    for (let i = 3; i < n - 3; i += 7) {
      if (height[i] < 5) continue;
      ctx.globalAlpha = Math.max(0, Math.sin(clock * 1.7 + i * 2.3)) ** 6;
      ctx.fillRect(xs(i), top(i) + 2 + (i % 5), 1.6, 1.6);
    }
    ctx.globalAlpha = 1;
  }

  function burst(box) {
    for (let i = 0; i < height.length; i++) {
      const h = height[i];
      if (h < 1.5) continue;
      const x = box.left + i * STEP, y = surface(box, i * STEP) - h / 2;
      for (let k = 0; k < 3; k++) {
        powder.push({ x: x + rnd(-3, 3), y: y + rnd(-h / 2, h / 2), vx: rnd(-28, 28), vy: rnd(-70, 25), size: rnd(1.4, 3.6), life: 0, ttl: rnd(0.6, 1.3), wait: rnd(0, 0.1) + (i / height.length) * 0.14 });
      }
      if (i % 3 === 0) {
        const r = rnd(0.45, 0.8) * h;
        chunks.push({
          x, y, vx: rnd(-36, 36), vy: rnd(-85, -10), r, angle: rnd(0, TAU), spin: rnd(-5, 5), life: 0, ttl: rnd(0.8, 1.25), wait: (i / height.length) * 0.16 + rnd(0, 0.06),
          shape: Array.from({ length: 7 }, () => rnd(0.7, 1.2)),
        });
      }
    }
    height.fill(0);
  }

  function drawDebris(dt) {
    const move = (p, gravity, drag) => {
      if (p.wait > 0) p.wait -= dt;
      else {
        p.life += dt;
        p.vy += gravity * dt;
        p.vx *= 1 - drag * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      return Math.max(0, 1 - (p.life / p.ttl) ** 2);
    };
    for (const p of powder) {
      ctx.globalAlpha = move(p, 260, 1.8) * 0.85;
      ctx.drawImage(sprites[0], p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
    }
    for (const c of chunks) {
      const alpha = move(c, 620, 0.6);
      c.angle += c.wait > 0 ? 0 : c.spin * dt;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      c.shape.forEach((s, k) => {
        const a = c.angle + (k / c.shape.length) * TAU;
        const px = c.x + Math.cos(a) * c.r * s, py = c.y + Math.sin(a) * c.r * s * 0.78;
        k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      });
      ctx.closePath();
      const g = ctx.createLinearGradient(c.x, c.y - c.r, c.x, c.y + c.r);
      g.addColorStop(0, "#fff");
      g.addColorStop(1, "#c3dbef");
      ctx.fillStyle = g;
      ctx.lineJoin = "round";
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = g;
      ctx.stroke();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    powder = powder.filter((p) => p.life < p.ttl);
    chunks = chunks.filter((c) => c.life < c.ttl);
  }

  function tick(now) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    clock += dt;
    // no snow over a game, and nothing to draw with motion switched off
    const idle = still() || ["game", "chess", "pvp-screen"].some((id) => document.getElementById(id)?.hidden === false);
    if (canvas.hidden !== idle) canvas.hidden = idle;
    if (idle) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const box = pill?.getBoundingClientRect();
    // the drift belongs to the panel: not drawn over a game or a sheet
    if (now > checkAt) {
      checkAt = now + 200;
      shapeDrift(false);
      shown = !!box?.width && !!document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest(".navpill");
    }
    if (shown) {
      for (let i = 0; i < height.length; i++) height[i] = Math.min(limit[i], height[i] + (limit[i] / SETTLE_S) * dt * (1 + Math.sin(i * 0.43 + clock * 0.6) * 0.5));
      drawDrift(box);
    }

    const wind = Math.sin(clock * 0.21) * 14 + Math.sin(clock * 0.57 + 1.3) * 7;
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      const depth = (f.kind + 1) / 3;
      f.y += f.fall * dt;
      f.x += wind * depth * dt;
      f.angle += f.spin * dt;
      const x = f.x + Math.sin(clock * f.freq + f.phase) * f.sway;
      if (shown && f.kind === 1 && x > box.left && x < box.right) {
        const col = Math.round((x - box.left) / STEP);
        if (f.y >= surface(box, x - box.left) - height[col]) {
          for (let k = -2; k <= 2; k++) {
            const c = col + k;
            if (c >= 0 && c < height.length) height[c] = Math.min(limit[c], height[c] + 0.7 / (1 + Math.abs(k)));
          }
          flakes[i] = flake(f.kind);
          continue;
        }
      }
      if (f.y > H + 20) { flakes[i] = flake(f.kind); continue; }
      if (f.x < -40) f.x += W + 80;
      if (f.x > W + 40) f.x -= W + 80;
      ctx.globalAlpha = f.alpha;
      if (f.kind === 2) {
        ctx.save();
        ctx.translate(x, f.y);
        ctx.rotate(f.angle);
        ctx.drawImage(sprites[2], -f.size / 2, -f.size / 2, f.size, f.size);
        ctx.restore();
      } else ctx.drawImage(sprites[f.kind], x - f.size / 2, f.y - f.size / 2, f.size, f.size);
    }
    ctx.globalAlpha = 1;
    drawDebris(dt);
  }

  return {
    start() {
      if (canvas) return;
      canvas = document.createElement("canvas");
      canvas.className = "snow";
      canvas.setAttribute("aria-hidden", "true");
      document.body.append(canvas);
      ctx = canvas.getContext("2d");
      sprites = [softDot(0.25), softDot(0.45), crystal()];
      window.addEventListener("resize", resize);
      resize();
      last = 0;
      frame = requestAnimationFrame(tick);
    },
    stop() {
      if (!canvas) return;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      canvas.remove();
      canvas = null;
      powder = [];
      chunks = [];
      flakes = [];
      height = new Float32Array(0);
    },
    // knock the drift off the panel
    shake() {
      const box = pill?.getBoundingClientRect();
      if (!canvas || !box?.width || still() || !height.some((h) => h > 2.5)) return;
      burst(box);
    },
    // for checking in a browser
    stats: () => ({ drift: Math.max(0, ...height), pieces: powder.length + chunks.length }),
  };
})();
