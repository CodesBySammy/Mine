(() => {
  "use strict";

  const DATA = window.ROSE_DATA;
  const canvas = document.getElementById("roseCanvas");
  const ctx = canvas.getContext("2d", { alpha: true });
  const spotlightEl = document.getElementById("spotlight");
  const spotlightPhraseEl = document.getElementById("spotlightPhrase");
  const spotlightLangEl = document.getElementById("spotlightLang");
  const captionEl = document.getElementById("caption");
  const replayBtn = document.getElementById("replayBtn");

  // "I like you, baby" in 34 languages
  const PHRASES = [
    { text: "I like you, baby", lang: "English" },
    { text: "Je t'aime bien, bébé", lang: "French" },
    { text: "Me gustas, bebé", lang: "Spanish" },
    { text: "Mi piaci, tesoro", lang: "Italian" },
    { text: "Eu gosto de você, baby", lang: "Portuguese" },
    { text: "Ich mag dich, Baby", lang: "German" },
    { text: "Ik vind je leuk, schat", lang: "Dutch" },
    { text: "Jag gillar dig, älskling", lang: "Swedish" },
    { text: "Jeg liker deg, kjære", lang: "Norwegian" },
    { text: "Jeg kan lide dig, skat", lang: "Danish" },
    { text: "Lubię cię, kochanie", lang: "Polish" },
    { text: "Líbíš se mi, zlato", lang: "Czech" },
    { text: "Senden hoşlanıyorum, bebeğim", lang: "Turkish" },
    { text: "Μου αρέσεις, μωρό μου", lang: "Greek" },
    { text: "Ты мне нравишься, детка", lang: "Russian" },
    { text: "Ти мені подобаєшся, крихітко", lang: "Ukrainian" },
    { text: "好きだよ、ベイビー", lang: "Japanese" },
    { text: "좋아해, 자기야", lang: "Korean" },
    { text: "我喜欢你，宝贝", lang: "Mandarin" },
    { text: "मुझे तुम पसंद हो, बेबी", lang: "Hindi" },
    { text: "مجھے تم پسند ہو، بے بی", lang: "Urdu" },
    { text: "أعجبني فيك يا حبيبي", lang: "Arabic" },
    { text: "از تو خوشم میاد، عزیزم", lang: "Persian" },
    { text: "Gusto kita, baby", lang: "Filipino" },
    { text: "Aku suka kamu, sayang", lang: "Indonesian" },
    { text: "Saya suka awak, sayang", lang: "Malay" },
    { text: "Anh thích em, bé ơi", lang: "Vietnamese" },
    { text: "ฉันชอบเธอนะ ที่รัก", lang: "Thai" },
    { text: "Nakupenda, mpenzi", lang: "Swahili" },
    { text: "Is maith liom thú, a stór", lang: "Irish" },
    { text: "Îmi placi, iubire", lang: "Romanian" },
    { text: "Tetszel nekem, édesem", lang: "Hungarian" },
    { text: "Pidän sinusta, kulta", lang: "Finnish" },
    { text: "Makemake au iā ʻoe, aloha", lang: "Hawaiian" }
  ];

  // Deterministic RNG
  function mulberry32(seed) {
    let a = seed;
    return function () {
      let t = (a += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Offscreen high-DPI baked typographic rose canvases (2x resolution of ROSE_DATA for ultra-crisp zoom!)
  const TEX_SCALE = 2;
  const texW = DATA.width * TEX_SCALE;   // 2240
  const texH = DATA.height * TEX_SCALE;  // 1080

  const roseImg = new Image();
  let bakedCanvas = null;      // Final razor-sharp exact typographic rose (2240x1080)
  let bakedHalfCanvas = null;  // Half-res (1120x540) cached copy for fast reveal compositing
  let shimmerCanvas = null;    // Pre-clipped shimmer layer
  let revealMaskCanvas = null; // Tiny feathered alpha mask (280x135) for silky zero-lag blending
  let maskCtx = null;
  const maskW = Math.round(DATA.width / 4);  // 280
  const maskH = Math.round(DATA.height / 4); // 135
  let compositeCanvas = null;  // Holds revealMask ∩ bakedHalfCanvas during entrance
  let compCtx = null;
  const compW = DATA.width;    // 1120
  const compH = DATA.height;   // 540

  const FONT_STACK = `"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;

  let flyingPhrases = [];
  let phraseSpriteCache = new Map();
  let ambientDust = [];
  let ripples = [];
  let pixelData = null;

  // Viewport & layout
  let width = 0;
  let height = 0;
  let dpr = 1;
  let drawW = 0;
  let drawH = 0;
  let drawX = 0;
  let drawY = 0;

  // Animation state
  let ready = false;
  let startTime = 0;
  let lastTime = 0;
  let bloomFinished = false;
  let lastSpotlightTime = 0;
  let autoLoopIndex = 0;

  const pointer = {
    x: 0,
    y: 0,
    inside: false,
    loupeAlpha: 0,
    overRose: false,
    down: false
  };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const aspect = DATA.width / DATA.height; // ~2.07
    const isPortrait = height > width * 1.1;
    const maxW = isPortrait ? width * 0.94 : Math.min(width * 0.88, 1180);
    const maxH = isPortrait ? height * 0.56 : height * 0.66;

    drawW = maxW;
    drawH = drawW / aspect;
    if (drawH > maxH) {
      drawH = maxH;
      drawW = drawH * aspect;
    }

    drawX = (width - drawW) * 0.5;
    drawY = (height - drawH) * (isPortrait ? 0.48 : 0.47);
  }

  /**
   * Build the ultra-crisp 2240x1080 exact-match typographic rose texture:
   * - Dense rows of "I like you, baby" in all 34 languages
   * - Subtle offset micro-text fill so thin stem, thorns & petal creases stay crisp
   * - Curved tangent-aligned edge highlights along detected Sobel petal folds & leaf rim
   * - Masked strictly to the exact uploaded rose image RGB & alpha via source-in!
   */
  function bakeTypographicRose() {
    const rand = mulberry32(20261219);

    // 1. Sample pixel data from the original rose image for exact flying-phrase target colors
    const sampleCanvas = document.createElement("canvas");
    sampleCanvas.width = DATA.width;
    sampleCanvas.height = DATA.height;
    const sctx = sampleCanvas.getContext("2d", { willReadFrequently: true });
    sctx.drawImage(roseImg, 0, 0, DATA.width, DATA.height);
    pixelData = sctx.getImageData(0, 0, DATA.width, DATA.height).data;

    // 2. Build pure white dense multilingual text canvas
    const textCanvas = document.createElement("canvas");
    textCanvas.width = texW;
    textCanvas.height = texH;
    const tctx = textCanvas.getContext("2d");

    const buildShuffledLine = (seedOffset) => {
      const r = mulberry32(9973 + seedOffset * 131);
      const idxs = PHRASES.map((_, i) => i);
      for (let i = idxs.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [idxs[i], idxs[j]] = [idxs[j], idxs[i]];
      }
      return idxs.map((i) => PHRASES[i].text).join("  ·  ") + "  ·  ";
    };

    // Layer A: Light micro-text base so thin stem, thorns, and petal edges stay complete without muddying Layer B
    tctx.textBaseline = "middle";
    tctx.textAlign = "left";
    tctx.font = `600 9.5px ${FONT_STACK}`;
    tctx.fillStyle = "rgba(255, 255, 255, 0.44)";
    const microLH = 11;
    for (let row = 0, y = 5; y < texH + microLH; row++, y += microLH) {
      const line = buildShuffledLine(row * 7 + 19);
      const lineW = tctx.measureText(line).width || 800;
      let x = -((row * 197) % lineW);
      while (x < texW) {
        tctx.fillText(line, x, y);
        x += lineW;
      }
    }

    // Layer B: Primary razor-sharp legible multilingual text rows
    tctx.font = `700 14.5px ${FONT_STACK}`;
    tctx.fillStyle = "rgba(255, 255, 255, 1.0)";
    const mainLH = 14.2;
    for (let row = 0, y = 7; y < texH + mainLH; row++, y += mainLH) {
      const line = buildShuffledLine(row + 3);
      const lineW = tctx.measureText(line).width || 900;
      let x = -((row * 263 + 80) % lineW);
      while (x < texW) {
        tctx.fillText(line, x, y);
        x += lineW;
      }
    }

    // Layer C: Slight angled contour-following text snippets along the real petal folds & leaf rim
    tctx.font = `700 11.5px ${FONT_STACK}`;
    tctx.textAlign = "center";
    tctx.fillStyle = "rgba(255, 255, 255, 0.96)";
    for (let i = 0; i < DATA.contours.length; i++) {
      const [nx, ny, ang, , , , strength] = DATA.contours[i];
      if (strength < 0.28) continue;
      const phrase = PHRASES[(i * 3) % PHRASES.length].text;
      tctx.save();
      tctx.translate(nx * texW, ny * texH);
      tctx.rotate(ang);
      tctx.fillText(phrase, 0, 0);
      tctx.restore();
    }

    // 3. Compose exact-color typographic rose using source-in against the uploaded photo
    const maskedText = document.createElement("canvas");
    maskedText.width = texW;
    maskedText.height = texH;
    const mctx = maskedText.getContext("2d");
    mctx.drawImage(textCanvas, 0, 0);
    mctx.globalCompositeOperation = "source-in";
    mctx.drawImage(roseImg, 0, 0, texW, texH);

    // 4. Final baked canvas: subtle 14% velvet photo base (preserves sharp thorns & dark folds)
    //    + vivid masked typography so every single word pops razor-sharp in true rose colors!
    bakedCanvas = document.createElement("canvas");
    bakedCanvas.width = texW;
    bakedCanvas.height = texH;
    const bctx = bakedCanvas.getContext("2d");

    bctx.globalAlpha = 0.14;
    bctx.drawImage(roseImg, 0, 0, texW, texH);

    bctx.globalAlpha = 1.0;
    bctx.drawImage(maskedText, 0, 0);

    // Gentle luminous pop on sunlit petal rims and green leaf via screen pass
    bctx.save();
    bctx.globalCompositeOperation = "screen";
    bctx.globalAlpha = 0.42;
    bctx.drawImage(maskedText, 0, 0);
    bctx.restore();

    // Crisp bent contour highlight words along the strongest petal folds & silhouette edges
    const rimWords = document.createElement("canvas");
    rimWords.width = texW;
    rimWords.height = texH;
    const rctx = rimWords.getContext("2d");
    rctx.font = `700 11px ${FONT_STACK}`;
    rctx.textAlign = "center";
    rctx.textBaseline = "middle";
    for (let i = 0; i < DATA.contours.length; i++) {
      const [nx, ny, ang, cr, cg, cb, strength] = DATA.contours[i];
      if (strength < 0.34) continue;
      const br = Math.min(255, Math.round(cr * 1.2 + 24));
      const bg = Math.min(255, Math.round(cg * 1.15 + 10));
      const bb = Math.min(255, Math.round(cb * 1.15 + 14));
      const shortWord = PHRASES[i % PHRASES.length].text;
      rctx.save();
      rctx.translate(nx * texW, ny * texH);
      rctx.rotate(ang);
      rctx.fillStyle = `rgba(${br},${bg},${bb},${Math.min(0.68, strength * 0.72)})`;
      rctx.fillText(shortWord, 0, 0);
      rctx.restore();
    }
    rctx.globalCompositeOperation = "destination-in";
    rctx.drawImage(roseImg, 0, 0, texW, texH);

    bctx.globalCompositeOperation = "source-over";
    bctx.globalAlpha = 0.78;
    bctx.drawImage(rimWords, 0, 0);

    // 4b. Pre-scaled 1x copy for silky 60-120fps entrance compositing
    bakedHalfCanvas = document.createElement("canvas");
    bakedHalfCanvas.width = compW;
    bakedHalfCanvas.height = compH;
    const bhctx = bakedHalfCanvas.getContext("2d");
    bhctx.imageSmoothingEnabled = true;
    bhctx.imageSmoothingQuality = "high";
    bhctx.drawImage(bakedCanvas, 0, 0, compW, compH);

    // 5. Shimmer mask canvas (exact silhouette for smooth velvet sheen sweep)
    shimmerCanvas = document.createElement("canvas");
    shimmerCanvas.width = DATA.width;
    shimmerCanvas.height = DATA.height;

    // 6. Entrance reveal mask (tiny 280x135 for ultra-fast smooth feather) & composite buffer (1120x540)
    revealMaskCanvas = document.createElement("canvas");
    revealMaskCanvas.width = maskW;
    revealMaskCanvas.height = maskH;
    maskCtx = revealMaskCanvas.getContext("2d");

    compositeCanvas = document.createElement("canvas");
    compositeCanvas.width = compW;
    compositeCanvas.height = compH;
    compCtx = compositeCanvas.getContext("2d");
    compCtx.imageSmoothingEnabled = true;

    // 7. Build pre-rendered flying phrase swarm targeting exact real pixels of the uploaded rose!
    buildFlyingPhrases(rand);
  }

  /**
   * Pre-render a flying phrase into a lightweight offscreen sprite once.
   * Zero ctx.font or fillText calls inside the animation loop!
   */
  function getFlyingSprite(text, r, g, b) {
    // Quantize color slightly (step 16) to keep cache tiny & super fast
    const qr = Math.min(255, (r >> 4) << 4);
    const qg = Math.min(255, (g >> 4) << 4);
    const qb = Math.min(255, (b >> 4) << 4);
    const key = `${text}|${qr},${qg},${qb}`;
    const existing = phraseSpriteCache.get(key);
    if (existing) return existing;

    const off = document.createElement("canvas");
    const octx = off.getContext("2d");
    const basePx = 22;
    const fontStr = `600 ${basePx}px ${FONT_STACK}`;
    octx.font = fontStr;
    const m = octx.measureText(text);
    const pad = 10;
    const w = Math.ceil(m.width + pad * 2);
    const h = Math.ceil(basePx * 1.45 + pad * 2);
    off.width = w;
    off.height = h;

    octx.font = fontStr;
    octx.textAlign = "center";
    octx.textBaseline = "middle";
    octx.shadowColor = `rgba(${qr},${qg},${qb},0.5)`;
    octx.shadowBlur = 7;
    octx.fillStyle = `rgb(${qr},${qg},${qb})`;
    octx.fillText(text, w / 2, h / 2);

    const sprite = { canvas: off, w, h, basePx };
    phraseSpriteCache.set(key, sprite);
    return sprite;
  }

  function buildFlyingPhrases(rand) {
    flyingPhrases = [];
    const targetCount = 340;
    const w = DATA.width;
    const h = DATA.height;
    const [headX, headY] = DATA.headCenter;

    let attempts = 0;
    while (flyingPhrases.length < targetCount && attempts < 14000) {
      attempts++;
      const x = Math.floor(rand() * w);
      const y = Math.floor(rand() * h);
      const idx = (y * w + x) * 4;
      const a = pixelData[idx + 3];
      if (a < 130) continue;

      const r = pixelData[idx];
      const g = pixelData[idx + 1];
      const b = pixelData[idx + 2];

      const tx = x / w;
      const ty = y / h;
      const distFromHead = Math.hypot((tx - headX) * 1.45, ty - headY);

      // Gentle outer drift spawn (closer to edges so travel velocity feels graceful & calm)
      const spawnAngle = rand() * Math.PI * 2;
      const spawnDist = 0.52 + rand() * 0.58;
      const sx = 0.5 + Math.cos(spawnAngle) * spawnDist;
      const sy = 0.5 + Math.sin(spawnAngle) * spawnDist * 0.85;

      const fr = Math.min(255, Math.round(r * 1.18 + 22));
      const fg = Math.min(255, Math.round(g * 1.12 + 10));
      const fb = Math.min(255, Math.round(b * 1.12 + 14));

      const pObj = PHRASES[Math.floor(rand() * PHRASES.length)];
      const sprite = getFlyingSprite(pObj.text, fr, fg, fb);

      flyingPhrases.push({
        sprite,
        tx,
        ty,
        sx,
        sy,
        fontSize: 10 + rand() * 6,
        startAngle: (rand() - 0.5) * 0.85,
        endAngle: (rand() - 0.5) * 0.14,
        // Slow, dreamy wave from rose center -> petals -> leaf -> stem
        delay: Math.min(4.2, distFromHead * 2.25 + rand() * 1.1),
        duration: 3.2 + rand() * 1.35,
        curveArc: (rand() - 0.5) * 0.28
      });
    }

    // Add contour-hugging accent phrases (especially along the leaf, outer petals & stem)
    for (let i = 0; i < DATA.contours.length; i += 4) {
      const [tx, ty, ang, cr, cg, cb] = DATA.contours[i];
      const distFromHead = Math.hypot((tx - headX) * 1.45, ty - headY);
      const spawnAngle = rand() * Math.PI * 2;
      const spawnDist = 0.48 + rand() * 0.52;
      const pObj = PHRASES[(i + 5) % PHRASES.length];
      const fr = Math.min(255, cr + 28);
      const fg = Math.min(255, cg + 16);
      const fb = Math.min(255, cb + 18);
      const sprite = getFlyingSprite(pObj.text, fr, fg, fb);

      flyingPhrases.push({
        sprite,
        tx,
        ty,
        sx: 0.5 + Math.cos(spawnAngle) * spawnDist,
        sy: 0.5 + Math.sin(spawnAngle) * spawnDist * 0.85,
        fontSize: 9.5 + rand() * 4.5,
        startAngle: ang + (rand() - 0.5) * 0.65,
        endAngle: ang,
        delay: Math.min(4.3, distFromHead * 2.25 + rand() * 0.85),
        duration: 3.0 + rand() * 1.15,
        curveArc: (rand() - 0.5) * 0.2
      });
    }

    // Initialize ambient floating embers
    const isCompact = Math.min(width, height) < 600;
    ambientDust = Array.from({ length: isCompact ? 26 : 44 }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.8 + Math.random() * 2.0,
      vy: -0.14 - Math.random() * 0.32,
      vx: (Math.random() - 0.5) * 0.18,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.14 + Math.random() * 0.32,
      hue: Math.random() > 0.82 ? "140, 210, 130" : "255, 110, 138"
    }));
  }

  function easeOutQuart(t) {
    return 1 - Math.pow(1 - t, 4);
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function easeInOutSine(t) {
    return -(Math.cos(Math.PI * t) - 1) / 2;
  }

  function smoothstep(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  function showSpotlight(phraseObj) {
    spotlightPhraseEl.textContent = phraseObj.text;
    spotlightLangEl.textContent = phraseObj.lang;
    spotlightEl.classList.add("visible");
    lastSpotlightTime = performance.now();
  }

  function resetAnimation() {
    bloomFinished = false;
    captionEl.classList.remove("visible");
    replayBtn.classList.remove("visible");
    spotlightEl.classList.remove("visible");
    ripples = [];
    buildFlyingPhrases(mulberry32(Date.now() % 100000));
    startTime = 0; // synced cleanly on next rAF tick
    lastTime = 0;
  }

  function drawAmbientDust(elapsed) {
    for (const d of ambientDust) {
      d.y += d.vy;
      d.x += d.vx + Math.sin(elapsed * 0.8 + d.phase) * 0.12;
      if (d.y < -12) {
        d.y = height + 12;
        d.x = Math.random() * width;
      }
      const flicker = 0.55 + 0.45 * Math.sin(elapsed * 1.5 + d.phase);
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${d.hue}, ${d.alpha * flicker})`;
      ctx.fill();
    }
  }

  function drawRoseGlow(rx, ry, rw, rh, alpha) {
    if (alpha <= 0.01) return;
    const [hx, hy] = DATA.headCenter;
    const gx = rx + hx * rw;
    const gy = ry + hy * rh;
    const gr = rw * 0.32;
    const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
    grad.addColorStop(0, `rgba(215, 22, 58, ${0.24 * alpha})`);
    grad.addColorStop(0.55, `rgba(140, 12, 36, ${0.10 * alpha})`);
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.fill();

    // Subtle green aura around the leaf area
    const lx = rx + 0.44 * rw;
    const ly = ry + 0.36 * rh;
    const lr = rw * 0.16;
    const lgrad = ctx.createRadialGradient(lx, ly, 0, lx, ly, lr);
    lgrad.addColorStop(0, `rgba(85, 165, 35, ${0.11 * alpha})`);
    lgrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = lgrad;
    ctx.beginPath();
    ctx.arc(lx, ly, lr, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawLoupe(rx, ry, rw, rh) {
    if (pointer.loupeAlpha <= 0.02 || !bakedCanvas) return;

    const radius = Math.min(92, Math.max(66, Math.min(width, height) * 0.12));
    const zoom = 2.6;
    const px = pointer.x;
    const py = pointer.y;

    // Map cursor position into normalized texture coords
    const nx = (px - rx) / rw;
    const ny = (py - ry) / rh;

    // Source rectangle inside high-res 2240x1080 bakedCanvas
    const srcW = (radius * 2) / zoom * (texW / rw);
    const srcH = (radius * 2) / zoom * (texH / rh);
    const srcX = nx * texW - srcW / 2;
    const srcY = ny * texH - srcH / 2;

    ctx.save();
    ctx.globalAlpha = pointer.loupeAlpha;

    // Soft outer drop shadow
    ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
    ctx.shadowBlur = 28;
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.fillStyle = "#0a0306";
    ctx.fill();
    ctx.shadowBlur = 0;

    // Clipped magnified view
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = "#080205";
    ctx.fillRect(px - radius, py - radius, radius * 2, radius * 2);

    ctx.drawImage(
      bakedCanvas,
      srcX,
      srcY,
      srcW,
      srcH,
      px - radius,
      py - radius,
      radius * 2,
      radius * 2
    );

    // Subtle glass inner sheen
    const sheen = ctx.createRadialGradient(
      px - radius * 0.35,
      py - radius * 0.35,
      radius * 0.05,
      px,
      py,
      radius
    );
    sheen.addColorStop(0, "rgba(255, 235, 240, 0.14)");
    sheen.addColorStop(0.55, "rgba(255, 255, 255, 0)");
    sheen.addColorStop(1, "rgba(0, 0, 0, 0.25)");
    ctx.fillStyle = sheen;
    ctx.fillRect(px - radius, py - radius, radius * 2, radius * 2);
    ctx.restore();

    // Elegant rose-gold rim
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "rgba(255, 165, 185, 0.55)";
    ctx.stroke();

    ctx.restore();
  }

  function animate(now) {
    requestAnimationFrame(animate);
    if (!ready) return;

    if (startTime === 0) {
      startTime = now;
      lastTime = now;
    }
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    const elapsed = (now - startTime) / 1000;

    ctx.clearRect(0, 0, width, height);

    // 1. Background floating embers
    drawAmbientDust(elapsed);

    // 2. Silky continuous living motion (smooth ramp from 0 -> 1 so zero sudden start!)
    const settleFactor = smoothstep(4.5, 9.2, elapsed);
    const breathe = 1 + Math.sin(elapsed * 0.95) * 0.01 * settleFactor;
    const floatY = Math.sin(elapsed * 0.72) * 3.5 * settleFactor;

    const rw = drawW * breathe;
    const rh = drawH * breathe;
    const rx = drawX - (rw - drawW) * 0.5;
    const ry = drawY - (rh - drawH) * 0.5 + floatY;

    // 3. Soft crimson & leaf-green velvet aura behind the rose
    const glowProgress = smoothstep(0.3, 5.2, elapsed);
    drawRoseGlow(rx, ry, rw, rh, glowProgress);

    // 4. Slow, seamless, zero-pop reveal of the EXACT typographic rose!
    //    - 1.40s -> 8.00s: Dreamy wide-feathered radial bloom
    //    - 6.80s -> 8.60s: Silky cross-fade directly into full 2240x1080 razor-sharp bakedCanvas!
    const revealStart = 1.4;
    const revealEnd = 8.0;
    const hiResFade = smoothstep(6.8, 8.6, elapsed);

    if (elapsed > revealStart && hiResFade < 0.999) {
      const p = easeInOutSine(Math.min(1, Math.max(0, (elapsed - revealStart) / (revealEnd - revealStart))));
      maskCtx.clearRect(0, 0, maskW, maskH);

      const [hx, hy] = DATA.headCenter;
      const cx = hx * maskW;
      const cy = hy * maskH;
      const maxR = Math.hypot(maskW * 0.95, maskH * 0.95);
      // Wide feathered band so the rose melts gently into view with zero hard circle edge!
      const outerR = p * maxR * 1.18 + 6;
      const innerR = Math.max(0, outerR - maxR * 0.42);

      const mg = maskCtx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
      mg.addColorStop(0, "rgba(255,255,255,1)");
      mg.addColorStop(0.55, "rgba(255,255,255,0.65)");
      mg.addColorStop(1, "rgba(255,255,255,0)");
      maskCtx.fillStyle = mg;
      maskCtx.fillRect(0, 0, maskW, maskH);

      // Composite half-res cached rose through the tiny feathered mask (super fast!)
      compCtx.globalCompositeOperation = "source-over";
      compCtx.clearRect(0, 0, compW, compH);
      compCtx.drawImage(bakedHalfCanvas, 0, 0, compW, compH);
      compCtx.globalCompositeOperation = "destination-in";
      compCtx.drawImage(revealMaskCanvas, 0, 0, compW, compH);

      ctx.globalAlpha = 1 - hiResFade;
      ctx.drawImage(compositeCanvas, rx, ry, rw, rh);
      ctx.globalAlpha = 1;
    }

    if (hiResFade > 0.001) {
      ctx.globalAlpha = hiResFade;
      ctx.drawImage(bakedCanvas, rx, ry, rw, rh);
      ctx.globalAlpha = 1;

      // Periodic velvet shimmer sweep gliding gently across the rose petals & stem
      if (hiResFade > 0.98) {
        const sweepCycle = (elapsed - 8.6) % 7.5;
        if (sweepCycle < 3.2) {
          const sp = easeInOutSine(sweepCycle / 3.2);
          const sx = (-0.28 + sp * 1.6) * DATA.width;
          const sctx = shimmerCanvas.getContext("2d");
          sctx.globalCompositeOperation = "source-over";
          sctx.clearRect(0, 0, DATA.width, DATA.height);
          const sg = sctx.createLinearGradient(sx - 95, 0, sx + 95, DATA.height * 0.42);
          sg.addColorStop(0, "rgba(255,230,238,0)");
          sg.addColorStop(0.5, "rgba(255,235,242,0.20)");
          sg.addColorStop(1, "rgba(255,230,238,0)");
          sctx.fillStyle = sg;
          sctx.fillRect(0, 0, DATA.width, DATA.height);
          sctx.globalCompositeOperation = "destination-in";
          sctx.drawImage(roseImg, 0, 0, DATA.width, DATA.height);

          ctx.save();
          ctx.globalCompositeOperation = "screen";
          ctx.drawImage(shimmerCanvas, rx, ry, rw, rh);
          ctx.restore();
        }
      }
    }

    // 5. Ultra-smooth pre-rendered flying phrase sprites converging into the rose!
    //    Zero ctx.font / fillText / save() / restore() overhead — locked 60-120fps!
    if (elapsed < 9.1) {
      const sizeBase = rw / 760;
      const globalTailFade = 1 - smoothstep(6.9, 8.95, elapsed);

      for (let i = 0; i < flyingPhrases.length; i++) {
        const fp = flyingPhrases[i];
        const tRaw = (elapsed - fp.delay) / fp.duration;
        if (tRaw <= 0 || tRaw >= 1) continue;

        const e = easeOutQuart(tRaw);

        // Smooth bell-shaped alpha: gentle fade in, hold while gliding, silky melt on arrival
        const fadeIn = smoothstep(0.0, 0.22, tRaw);
        const fadeOut = 1 - smoothstep(0.62, 1.0, tRaw);
        const alpha = fadeIn * fadeOut * globalTailFade * 0.94;
        if (alpha <= 0.01) continue;

        // Smooth quadratic Bezier swoop from outer edge into exact destination on rose
        const sx = fp.sx * width;
        const sy = fp.sy * height;
        const tx = rx + fp.tx * rw;
        const ty = ry + fp.ty * rh;
        const mx = (sx + tx) * 0.5 - (ty - sy) * fp.curveArc;
        const my = (sy + ty) * 0.5 + (tx - sx) * fp.curveArc;
        const oneMinus = 1 - e;
        const px = oneMinus * oneMinus * sx + 2 * oneMinus * e * mx + e * e * tx;
        const py = oneMinus * oneMinus * sy + 2 * oneMinus * e * my + e * e * ty;

        const rot = fp.startAngle + (fp.endAngle - fp.startAngle) * e;
        const spr = fp.sprite;
        const drawScale = ((fp.fontSize * (1.22 - 0.34 * e) * sizeBase) / spr.basePx);
        const cos = Math.cos(rot) * drawScale * dpr;
        const sin = Math.sin(rot) * drawScale * dpr;

        ctx.globalAlpha = alpha;
        ctx.setTransform(cos, sin, -sin, cos, px * dpr, py * dpr);
        ctx.drawImage(spr.canvas, -spr.w * 0.5, -spr.h * 0.5);
      }

      // Restore base DPR transform & alpha once after batch
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
    }

    // 6. Tap ripples
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rip = ripples[i];
      rip.age += dt;
      if (rip.age > 1.25) {
        ripples.splice(i, 1);
        continue;
      }
      const prog = rip.age / 1.25;
      const rad = 14 + easeOutCubic(prog) * 145;
      ctx.beginPath();
      ctx.arc(rip.x, rip.y, rad, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 130, 160, ${(1 - prog) * 0.42})`;
      ctx.lineWidth = 2 * (1 - prog * 0.6);
      ctx.stroke();
    }

    // 7. Reveal bottom caption & replay button once bloom completes
    if (!bloomFinished && elapsed > 8.1) {
      bloomFinished = true;
      captionEl.classList.add("visible");
      replayBtn.classList.add("visible");
      showSpotlight(PHRASES[0]);
    }

    if (bloomFinished && now - lastSpotlightTime > 5500) {
      autoLoopIndex = (autoLoopIndex + 1) % PHRASES.length;
      showSpotlight(PHRASES[autoLoopIndex]);
    }

    // 8. Interactive glass text magnifier loupe
    const wantsLoupe =
      bloomFinished &&
      pointer.inside &&
      pointer.overRose &&
      (pointer.down || window.matchMedia("(hover: hover)").matches);
    const targetLoupe = wantsLoupe ? 1 : 0;
    pointer.loupeAlpha += (targetLoupe - pointer.loupeAlpha) * 0.16;
    if (pointer.loupeAlpha > 0.02) {
      drawLoupe(rx, ry, rw, rh);
    }
  }

  function checkOverRose(clientX, clientY) {
    if (!pixelData) return false;
    const nx = (clientX - drawX) / drawW;
    const ny = (clientY - drawY) / drawH;
    if (nx < -0.04 || nx > 1.04 || ny < -0.08 || ny > 1.08) return false;
    const cx = Math.max(0, Math.min(DATA.width - 1, Math.floor(nx * DATA.width)));
    const cy = Math.max(0, Math.min(DATA.height - 1, Math.floor(ny * DATA.height)));
    // Soft hit test radius of 22px so hovering near the thin stem still activates smoothly!
    for (let dy = -22; dy <= 22; dy += 11) {
      for (let dx = -22; dx <= 22; dx += 11) {
        const sx = Math.max(0, Math.min(DATA.width - 1, cx + dx));
        const sy = Math.max(0, Math.min(DATA.height - 1, cy + dy));
        if (pixelData[(sy * DATA.width + sx) * 4 + 3] > 60) return true;
      }
    }
    return false;
  }

  canvas.addEventListener("pointermove", (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.inside = true;
    pointer.overRose = checkOverRose(e.clientX, e.clientY);
  });

  canvas.addEventListener("pointerdown", (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.inside = true;
    pointer.down = true;
    pointer.overRose = checkOverRose(e.clientX, e.clientY);
    ripples.push({ x: e.clientX, y: e.clientY, age: 0 });
    autoLoopIndex = (autoLoopIndex + 1 + Math.floor(Math.random() * 5)) % PHRASES.length;
    showSpotlight(PHRASES[autoLoopIndex]);
  });

  window.addEventListener("pointerup", () => {
    pointer.down = false;
  });

  canvas.addEventListener("pointerleave", () => {
    pointer.inside = false;
    pointer.down = false;
  });

  replayBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    resetAnimation();
  });

  window.addEventListener("resize", resize);

  // Boot once inline WebP rose data decodes (usually <15ms!)
  roseImg.onload = () => {
    resize();
    bakeTypographicRose();

    // Pre-warm GPU textures once so frame 1 of the animation has zero upload hitch!
    ctx.globalAlpha = 0.004;
    ctx.drawImage(bakedCanvas, drawX, drawY, drawW, drawH);
    ctx.drawImage(bakedHalfCanvas, drawX, drawY, drawW, drawH);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);

    ready = true;
    // Start timer cleanly on the first rAF tick so frame 0 always begins at elapsed = 0
    requestAnimationFrame((ts) => {
      startTime = ts;
      lastTime = ts;
      requestAnimationFrame(animate);
    });
  };
  roseImg.src = DATA.imageUri;
})();
