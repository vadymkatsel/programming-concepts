/**
 * Winter / Holiday Theme Module (Landing + Quarto Practices)
 *
 * Easy rollback:
 *   - Set WINTER_THEME_ENABLED = false below to disable everywhere immediately, OR
 *   - Remove the themes/winter.css and themes/winter.js includes from index.html & _quarto.yml.
 */
(function () {
  "use strict";

  // Master kill-switch for seasonal mode
  const WINTER_THEME_ENABLED = true;
  const STORAGE_KEY = "kse_winter_theme_muted";

  if (!WINTER_THEME_ENABLED) {
    document.documentElement.removeAttribute("data-season");
    return;
  }

  const prefersReducedMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const isLandingPage = Boolean(
    document.querySelector(".course-card") ||
      document.getElementById("typing-fact")
  );

  let isMuted = localStorage.getItem(STORAGE_KEY) === "true";

  // =========================================================================
  // 1. TERMINAL HOLIDAY EDITION (Landing Page Hook)
  //    ~70% Holiday messages (wit + heartfelt thank-you), ~30% regular trivia
  // =========================================================================
  const DEFAULT_TERM_HEADER = "terminal@user:~$ ./fetch_fun_facts.sh";
  const WINTER_TERM_HEADER = "santa@kse:~$ ./holidays.py --no-bugs";

  const holidayPayloads = [
    // Warm & sentimental thank-you notes
    {
      source: "Course Team (Holiday Note)",
      text: "Thank you for being part of this course — for every question asked, every bug debugged, and every late-night 'it finally works!' moment. Wishing you warm, joyful holidays!",
    },
    {
      source: "Course Team (Holiday Note)",
      text: "From your very first print('Hello, World!') to solving real problems in Python — thank you for learning, experimenting, and growing with us this semester. Happy Holidays!",
    },
    {
      source: "Course Team (Holiday Note)",
      text: "Behind every working script is curiosity and persistence. Thank you for bringing both to our sessions this year. Warmest wishes for Christmas and a bright New Year!",
    },
    {
      source: "Course Team (Holiday Note)",
      text: "May this winter break bring you quiet mornings, warm light, and well-deserved rest with the people who matter most. Thank you for making this course truly special.",
    },

    // Witty dev / Python holiday humor
    {
      source: "North Pole CI/CD (v2026.12)",
      text: "2026 -> 2027 migration scheduled. May your only RecursionError next year be an infinite loop of good moments.",
    },
    {
      source: "Santa's Code Review",
      text: "Dear Santa, I promise I wrote readable code, avoided pushing broken commits to main, and always closed files with 'with open()'.",
    },
    {
      source: "Python History (Dec 1989)",
      text: "Guido van Rossum created Python during his Christmas holiday in December 1989. Coding over winter break is officially a Python tradition.",
    },
    {
      source: "Holiday Exception Handler",
      text: "try: celebrate()  except BurnoutError: rest(days=14)  finally: happy_new_year()",
    },
    {
      source: "Winter Telemetry Stream",
      text: "Wishing you O(1) deadlines, zero merge conflicts, clean tracebacks, and hot cocoa that never returns None.",
    },
    {
      source: "git log --holidays",
      text: "git commit -m 'feat(winter): deploy cozy holidays, warm lights, and zero overdue assignments'",
    },
    {
      source: "CPython Festive Kernel",
      text: "May your winter exams pass on the first run, your loops always terminate, and your ambitions never hit a MemoryError.",
    },
  ];

  // Shuffle order once per page load so students see varied messages
  const shuffledHolidays = holidayPayloads
    .map((item) => ({ item, sort: Math.random() }))
    .sort((a, b) => a.sort - b.sort)
    .map(({ item }) => item);

  let holidayIndex = 0;

  // Exposed hook consumed by index.html's getPayload()
  window.TERMINAL_SEASON_HOOK = function () {
    if (isMuted || document.documentElement.getAttribute("data-season") !== "winter") {
      return null;
    }
    // 70% holiday greetings, 30% fallback to regular Python trivia
    if (Math.random() < 0.7) {
      const payload = shuffledHolidays[holidayIndex % shuffledHolidays.length];
      holidayIndex++;
      return payload;
    }
    return null;
  };

  function syncTerminalHeader() {
    const header = document.querySelector(".terminal-header");
    if (!header) return;
    header.textContent = isMuted ? DEFAULT_TERM_HEADER : WINTER_TERM_HEADER;
  }

  // =========================================================================
  // 2. CASUALLY DRAPED SVG GARLANDS (Unique per Course Card + Multi-Swag Navbar)
  // =========================================================================
  const BULB_CLASSES = ["b-orange", "b-gold", "b-emerald", "b-ice", "b-rose"];

  function evalCubic(seg, t) {
    const u = 1 - t;
    const x =
      u * u * u * seg[0] +
      3 * u * u * t * seg[2] +
      3 * u * t * t * seg[4] +
      t * t * t * seg[6];
    const y =
      u * u * u * seg[1] +
      3 * u * u * t * seg[3] +
      3 * u * t * t * seg[5] +
      t * t * t * seg[7];
    return { x, y };
  }

  function buildMultiSwagHTML(segments, viewW, viewH, usePctY, colorOffset) {
    let pathD = "";
    let bulbs = "";
    let bulbIdx = colorOffset || 0;

    segments.forEach((item) => {
      const s = item.seg;
      pathD += `M ${s[0]},${s[1]} C ${s[2]},${s[3]} ${s[4]},${s[5]} ${s[6]},${s[7]} `;

      item.ts.forEach((t, localIdx) => {
        const pt = evalCubic(s, t);
        const leftPct = ((pt.x / viewW) * 100).toFixed(2);
        const topVal = usePctY
          ? `${((pt.y / viewH) * 100).toFixed(2)}%`
          : `${pt.y.toFixed(1)}px`;

        const colorClass = BULB_CLASSES[bulbIdx % BULB_CLASSES.length];
        // Slight organic tilt (-26deg .. +26deg) so lights look hand-draped
        const rot = item.rots
          ? item.rots[localIdx]
          : Math.round(Math.sin(bulbIdx * 2.1) * 24);
        const delay = (((bulbIdx * 0.58) % 3.6) + 0.1).toFixed(2);
        const duration = (3.1 + ((bulbIdx * 0.47) % 1.6)).toFixed(2);

        bulbs += `<span class="winter-bulb ${colorClass}" style="left:${leftPct}%;top:${topVal};--bulb-rot:${rot}deg;animation-delay:${delay}s;animation-duration:${duration}s;"></span>`;
        bulbIdx++;
      });
    });

    return `
      <svg viewBox="0 0 ${viewW} ${viewH}" preserveAspectRatio="none" aria-hidden="true">
        <path d="${pathD.trim()}" class="winter-wire" />
      </svg>
      ${bulbs}
    `;
  }

  // Distinct, relaxed hand-draped garland presets for each course card (viewBox 100x100)
  // Carefully routed through top/corner margins so text & badges stay 100% clear
  const CARD_GARLAND_PRESETS = {
    // BE: casual double swag across top + wraps playfully around top-right rounded corner down right edge
    be: [
      {
        seg: [2, 1, 18, 12, 34, 11, 52, 2],
        ts: [0.2, 0.48, 0.78],
        rots: [-16, 6, 18],
      },
      {
        seg: [52, 2, 68, 9, 82, 7, 92, 14],
        ts: [0.24, 0.58, 0.88],
        rots: [-12, 14, 28],
      },
      {
        seg: [92, 14, 98, 22, 95, 34, 99, 44],
        ts: [0.32, 0.74],
        rots: [32, -18],
      },
    ],
    // EBD: uneven hand-taped swags across top + loose tail dipping down top-right + subtle bottom-right corner loop
    ebd: [
      {
        seg: [0, 3, 14, 13, 27, 11, 39, 1],
        ts: [0.24, 0.62],
        rots: [-18, 15],
      },
      {
        seg: [39, 1, 56, 10, 74, 12, 94, 2],
        ts: [0.18, 0.46, 0.76],
        rots: [-10, 8, 20],
      },
      {
        seg: [94, 2, 99, 12, 94, 24, 98, 35],
        ts: [0.42, 0.82],
        rots: [26, -14],
      },
    ],
    // Math: climbs casually up from left margin around top-left rounded corner + relaxed uneven top swags
    math: [
      {
        seg: [1, 36, 5, 24, 3, 12, 14, 4],
        ts: [0.28, 0.72],
        rots: [-28, -14],
      },
      {
        seg: [14, 4, 32, 12, 48, 11, 63, 2],
        ts: [0.22, 0.52, 0.82],
        rots: [-15, 5, 16],
      },
      {
        seg: [63, 2, 77, 11, 88, 9, 99, 1],
        ts: [0.28, 0.66],
        rots: [-12, 22],
      },
    ],
  };

  // Navbar multi-swag preset (3 relaxed uneven festoon loops, viewBox 100x14)
  const NAVBAR_GARLAND_SEGMENTS = [
    {
      seg: [0, 1, 10, 13, 22, 12, 33, 1],
      ts: [0.18, 0.44, 0.7, 0.9],
      rots: [-18, -5, 8, 18],
    },
    {
      seg: [33, 1, 45, 11, 56, 13, 68, 1],
      ts: [0.16, 0.42, 0.66, 0.88],
      rots: [-15, 4, -8, 16],
    },
    {
      seg: [68, 1, 79, 13, 90, 11, 100, 1],
      ts: [0.18, 0.45, 0.72, 0.92],
      rots: [-16, 6, -10, 20],
    },
  ];

  function injectGarlands() {
    // Landing page: unique, casually draped garland per course card
    document.querySelectorAll(".course-card").forEach((card, idx) => {
      if (card.querySelector(".winter-card-garland")) return;
      let preset = CARD_GARLAND_PRESETS.be;
      if (card.classList.contains("card-ebd")) preset = CARD_GARLAND_PRESETS.ebd;
      else if (card.classList.contains("card-math")) preset = CARD_GARLAND_PRESETS.math;

      const wrapper = document.createElement("div");
      wrapper.className = "winter-garland winter-card-garland";
      wrapper.setAttribute("aria-hidden", "true");
      wrapper.innerHTML = buildMultiSwagHTML(preset, 100, 100, true, idx * 2);
      card.prepend(wrapper);
    });

    // Quarto practice pages: relaxed 3-swag festoon garland along bottom edge of navbar
    const navbar = document.querySelector(".navbar");
    if (navbar && !navbar.querySelector(".winter-navbar-garland")) {
      const wrapper = document.createElement("div");
      wrapper.className = "winter-garland winter-navbar-garland";
      wrapper.setAttribute("aria-hidden", "true");
      wrapper.innerHTML = buildMultiSwagHTML(NAVBAR_GARLAND_SEGMENTS, 100, 14, false, 0);
      navbar.appendChild(wrapper);
    }
  }

  // =========================================================================
  // 3. ULTRA-MINIMALIST SNOW CANVAS
  // =========================================================================
  let snowCanvas = null;
  let snowCtx = null;
  let flakes = [];
  let animFrameId = null;

  function isDarkSurface() {
    if (isLandingPage) return true;
    return document.body.classList.contains("quarto-dark");
  }

  function createFlakes(w, h) {
    const count = window.innerWidth < 768 ? 18 : 30;
    const list = [];
    for (let i = 0; i < count; i++) {
      list.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: Math.random() * 1.6 + 1.1, // 1.1px – 2.7px
        speedY: Math.random() * 0.45 + 0.25, // very slow, non-distracting
        driftPhase: Math.random() * Math.PI * 2,
        driftSpeed: Math.random() * 0.012 + 0.005,
        driftAmp: Math.random() * 0.35 + 0.15,
        alpha: Math.random() * 0.3 + 0.22, // 0.22 – 0.52
      });
    }
    return list;
  }

  function resizeSnow() {
    if (!snowCanvas) return;
    const w = (snowCanvas.width = window.innerWidth);
    const h = (snowCanvas.height = window.innerHeight);
    const targetCount = w < 768 ? 18 : 30;
    if (flakes.length !== targetCount) {
      flakes = createFlakes(w, h);
    } else {
      for (let i = 0; i < flakes.length; i++) {
        flakes[i].x = flakes[i].x % w;
        flakes[i].y = flakes[i].y % h;
      }
    }
  }

  function renderSnow() {
    if (isMuted || document.hidden || prefersReducedMotion || !snowCanvas || !snowCtx) {
      animFrameId = null;
      return;
    }

    const w = snowCanvas.width;
    const h = snowCanvas.height;
    snowCtx.clearRect(0, 0, w, h);

    const dark = isDarkSurface();
    const rgb = dark ? "226, 232, 240" : "115, 160, 220";

    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.y += f.speedY;
      f.driftPhase += f.driftSpeed;
      f.x += Math.sin(f.driftPhase) * f.driftAmp;

      if (f.y > h + 6) {
        f.y = -6;
        f.x = Math.random() * w;
      }
      if (f.x > w + 6) f.x = -6;
      if (f.x < -6) f.x = w + 6;

      snowCtx.beginPath();
      snowCtx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      snowCtx.fillStyle = `rgba(${rgb}, ${f.alpha})`;
      snowCtx.fill();
    }

    animFrameId = window.requestAnimationFrame(renderSnow);
  }

  function startSnow() {
    if (prefersReducedMotion || isMuted) return;
    if (!snowCanvas) {
      snowCanvas = document.createElement("canvas");
      snowCanvas.id = "winter-snow-canvas";
      snowCanvas.setAttribute("aria-hidden", "true");
      document.body.appendChild(snowCanvas);
      snowCtx = snowCanvas.getContext("2d");
      resizeSnow();
      window.addEventListener("resize", resizeSnow, { passive: true });
    }
    if (!animFrameId) {
      animFrameId = window.requestAnimationFrame(renderSnow);
    }
  }

  function stopSnow() {
    if (animFrameId) {
      window.cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
    if (snowCtx && snowCanvas) {
      snowCtx.clearRect(0, 0, snowCanvas.width, snowCanvas.height);
    }
  }

  // =========================================================================
  // 4. OPTIONAL STUDENT TOGGLE BUTTON (❄️)
  // =========================================================================
  function injectToggleButton() {
    if (document.getElementById("winter-theme-toggle")) return;

    const btn = document.createElement("button");
    btn.id = "winter-theme-toggle";
    btn.type = "button";
    btn.className = "winter-toggle-btn";
    btn.textContent = "❄";
    btn.setAttribute("aria-label", "Toggle winter decorations");

    const updateBtnState = () => {
      btn.title = isMuted
        ? "Увімкнути святковий режим"
        : "Вимкнути святковий режим";
      btn.setAttribute("aria-pressed", String(!isMuted));
    };

    btn.addEventListener("click", () => {
      isMuted = !isMuted;
      localStorage.setItem(STORAGE_KEY, String(isMuted));
      applySeasonState();
      updateBtnState();
    });

    updateBtnState();

    // Landing page: place next to version badge in .system-bar
    const searchGroup = document.querySelector(".system-bar .search-group");
    if (searchGroup) {
      searchGroup.appendChild(btn);
      return;
    }

    // Quarto practice pages: place in navbar tools or right side of navbar
    const navTools = document.querySelector(".quarto-navbar-tools");
    if (navTools) {
      navTools.appendChild(btn);
      return;
    }
    const navbarContainer = document.querySelector(".navbar .navbar-container");
    if (navbarContainer) {
      navbarContainer.appendChild(btn);
    }
  }

  // =========================================================================
  // 5. STATE APPLICATION & INIT
  // =========================================================================
  function applySeasonState() {
    if (isMuted) {
      document.documentElement.removeAttribute("data-season");
      stopSnow();
    } else {
      document.documentElement.setAttribute("data-season", "winter");
      startSnow();
    }
    syncTerminalHeader();
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopSnow();
    } else if (!isMuted) {
      startSnow();
    }
  });

  function init() {
    injectGarlands();
    injectToggleButton();
    applySeasonState();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
