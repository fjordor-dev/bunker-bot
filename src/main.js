const { Plugin, ItemView, TFile, PluginSettingTab, Setting } = require("obsidian");
const { gsap } = require("gsap");
const rawRobotSvg = require("./robot.svg");

const VIEW_TYPE_BUNKER_BOT = "bunker-bot-view";
const SVG_NS = "http://www.w3.org/2000/svg";

const DEFAULT_SETTINGS = {
  locationLabel: "LOCAL TIME",
  showControls: true,
  showTaskBadge: true,
  showPomodoro: true,
  showBubbles: true,
  autopilot: true,
  dailyRhythm: true,
  decemberMode: "auto", // "auto" | "on" | "off" (legacy)
  seasonMode: "auto", // "auto" | "december" | "halloween" | "summer" | "newyear" | "off"
  useAccentColor: true,
  livingBackground: true,
  showPlant: true,
  showMeters: true,
  soundEnabled: false,
  soundVolume: 0.25,
  pomodoroMinutes: 25,
  pomodoroBreakMinutes: 5,
  afkMinutes: 3,
  customQuips: ""
};

const DEFAULT_IDLE_QUIPS = [
  "Still waiting on that second cup of coffee.",
  "0% productivity. 100% vibes.",
  "Just checking if my antenna still works.",
  "You look like someone who needs a coffee break.",
  "I checked your inbox and threw it in the trash.",
  "Did you remember to drink water? I can't, I'll rust.",
  "My servos are begging for a stretch."
];

class RetroSound {
  constructor(getSettings) {
    this.getSettings = getSettings;
    this.ctx = null;
  }

  ensureCtx() {
    const s = this.getSettings();
    if (!s.soundEnabled) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, startOffset, duration, type = "sine", freqEnd = null, gainScale = 1) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const vol = Math.max(0.02, Math.min(1, Number(this.getSettings().soundVolume) || 0.25)) * 0.22 * gainScale;
    const now = ctx.currentTime + startOffset;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  play(name) {
    if (!this.getSettings().soundEnabled) return;

    if (name === "chirp") {
      this.tone(540, 0, 0.07, "sine", 780, 0.8);
      this.tone(760, 0.06, 0.06, "triangle", 980, 0.6);
    } else if (name === "pickup") {
      this.tone(320, 0, 0.14, "sine", 760, 0.9);
    } else if (name === "boing") {
      this.tone(210, 0, 0.18, "sine", 620, 1);
      this.tone(520, 0.12, 0.14, "triangle", 340, 0.6);
    } else if (name === "bonk") {
      this.tone(170, 0, 0.14, "triangle", 55, 1.3);
      this.tone(110, 0.03, 0.1, "square", 45, 0.45);
    } else if (name === "sneeze") {
      this.tone(420, 0, 0.08, "sawtooth", 120, 0.7);
      this.tone(240, 0.05, 0.12, "triangle", 80, 0.9);
    } else if (name === "glitch") {
      this.tone(880, 0, 0.04, "square", 240, 0.6);
      this.tone(310, 0.05, 0.04, "sawtooth", 920, 0.6);
      this.tone(640, 0.1, 0.05, "square", 180, 0.5);
    } else if (name === "fanfare") {
      this.tone(523.25, 0, 0.11, "triangle", null, 0.9);
      this.tone(659.25, 0.1, 0.11, "triangle", null, 0.9);
      this.tone(783.99, 0.2, 0.11, "triangle", null, 0.9);
      this.tone(1046.5, 0.3, 0.26, "triangle", null, 1.0);
    } else if (name === "sad") {
      this.tone(440, 0, 0.14, "sine", 370, 0.8);
      this.tone(360, 0.14, 0.2, "sine", 280, 0.8);
    } else if (name === "wifi") {
      this.tone(280, 0, 0.09, "square", 210, 0.55);
      this.tone(210, 0.11, 0.12, "square", 150, 0.55);
    }
  }

  destroy() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

class BunkerBotView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.sound = new RetroSound(() => this.plugin.settings);

    this.ctx = null;
    this.activeTl = null;
    this.dragFlailTl = null;
    this.tickerFn = null;

    this.clockTimer = null;
    this.autoTimer = null;
    this.blinkTimer = null;
    this.fidgetTimer = null;
    this.particleTimer = null;
    this.snowTimer = null;
    this.afkTimer = null;
    this.bubbleTimer = null;
    this.pomoInterval = null;
    this.resizeObserver = null;

    this.currentScene = "coffee";
    this.currentMood = "normal";
    this.lastRhythmSlot = null;
    this.parts = null;
    this.svgEl = null;
    this.u = 1;

    this.isDragging = false;
    this.dragCleanup = null;

    this.pomoMode = "work";
    this.pomoRunning = false;
    this.pomoRemainingSec = (Number(plugin.settings.pomodoroMinutes) || 25) * 60;
    this.pomoWorkElapsed = 0;

    this.taskCounts = new Map();
    this.completedToday = 0;
    this.plantStage = 0;
    this.typingTimestamps = [];
    this.writerBlockTimer = null;
    this.sweatbandTimer = null;
    this.tagFxTimer = null;
    this.lastTagReactAt = {};
    this.battery = 85;
    this.coffee = 70;
    this.meterTimer = null;
    this.lastTaskReactionAt = 0;
    this.typingBurst = 0;
    this.lastTypingPraiseAt = 0;
    this.lastLeafId = null;
    this.pokeCount = 0;
    this.pokeStreak = 0;
    this.lastPokeAt = 0;
  }

  getViewType() { return VIEW_TYPE_BUNKER_BOT; }
  getDisplayText() { return "BunkerBot"; }
  getIcon() { return "bot"; }

  getActiveSeason() {
    const s = this.plugin.settings;
    let mode = s.seasonMode || "auto";
    if (mode === "auto" && s.decemberMode === "on") mode = "december";
    if (mode !== "auto") return mode;
    const now = new Date();
    const m = now.getMonth();
    const d = now.getDate();
    if ((m === 11 && d === 31) || (m === 0 && d <= 2)) return "newyear";
    if (m === 11) return "december";
    if (m === 9) return "halloween";
    if (m >= 5 && m <= 7) return "summer";
    return "off";
  }

  isDecemberActive() {
    return this.getActiveSeason() === "december";
  }

  updateSkyBackground(now = new Date()) {
    const card = this.containerEl.querySelector("#bb-card");
    const sky = this.containerEl.querySelector("#bb-sky");
    if (!card || !sky) return;
    const enabled = this.plugin.settings.livingBackground !== false;
    sky.style.display = enabled ? "block" : "none";
    card.classList.toggle("bb-has-sky", enabled);
    if (!enabled) return;

    const h = now.getHours();
    let phase = "night";
    if (h >= 5 && h < 8) phase = "dawn";
    else if (h >= 8 && h < 17) phase = "day";
    else if (h >= 17 && h < 21) phase = "dusk";

    if (sky.dataset.phase === phase) return;
    sky.dataset.phase = phase;
    sky.className = `bunker-bot-sky is-${phase}`;

    if (phase === "night") {
      sky.innerHTML = `
        <div class="bb-moon"></div>
        <span class="bb-star" style="top:14%;left:16%;animation-delay:0s"></span>
        <span class="bb-star" style="top:22%;left:82%;animation-delay:0.8s"></span>
        <span class="bb-star" style="top:34%;left:26%;animation-delay:1.5s"></span>
        <span class="bb-star" style="top:12%;left:68%;animation-delay:2.1s"></span>
        <span class="bb-star" style="top:42%;left:86%;animation-delay:0.4s"></span>
        <span class="bb-star" style="top:28%;left:12%;animation-delay:1.9s"></span>
      `;
    } else if (phase === "dawn" || phase === "dusk") {
      sky.innerHTML = `<div class="bb-sun is-low"></div>`;
    } else {
      sky.innerHTML = `<div class="bb-sun"></div>`;
    }
  }

  renderPlant() {
    const el = this.containerEl.querySelector("#bb-plant");
    if (!el) return;
    const show = this.plugin.settings.showPlant !== false;
    el.style.display = show ? "block" : "none";
    if (!show) return;

    const st = Math.max(0, Math.min(4, this.plantStage));
    const pot = `<rect x="4" y="13" width="8" height="3" fill="#b45309"/><rect x="5" y="16" width="6" height="4" fill="#92400e"/>`;
    let sprout = "";
    if (st === 0) {
      sprout = `<rect x="7" y="12" width="2" height="1" fill="#4ade80"/>`;
    } else if (st === 1) {
      sprout = `<rect x="7" y="10" width="2" height="3" fill="#22c55e"/><rect x="5" y="10" width="2" height="2" fill="#4ade80"/>`;
    } else if (st === 2) {
      sprout = `<rect x="7" y="8" width="2" height="5" fill="#22c55e"/><rect x="5" y="9" width="2" height="2" fill="#4ade80"/><rect x="9" y="8" width="2" height="2" fill="#4ade80"/>`;
    } else if (st === 3) {
      sprout = `<rect x="7" y="6" width="2" height="7" fill="#16a34a"/><rect x="4" y="8" width="3" height="2" fill="#4ade80"/><rect x="9" y="7" width="3" height="2" fill="#4ade80"/><rect x="6" y="5" width="4" height="2" fill="#22c55e"/>`;
    } else {
      sprout = `<rect x="7" y="6" width="2" height="7" fill="#16a34a"/><rect x="4" y="9" width="3" height="2" fill="#4ade80"/><rect x="9" y="8" width="3" height="2" fill="#4ade80"/><rect x="6" y="3" width="4" height="3" fill="#f43f5e"/><rect x="7" y="4" width="2" height="1" fill="#facc15"/>`;
    }
    el.innerHTML = `<svg viewBox="0 0 16 20" shape-rendering="crispEdges">${sprout}${pot}</svg>`;
    el.title = `Pixel plant (Stage ${st}/4) - grows with tasks & focus sessions`;
  }

  renderMeters() {
    const wrap = this.containerEl.querySelector("#bb-meters");
    if (!wrap) return;
    const show = this.plugin.settings.showMeters !== false;
    wrap.style.display = show ? "flex" : "none";
    if (!show) return;

    const batEl = this.containerEl.querySelector("#bb-battery-fill");
    const cofEl = this.containerEl.querySelector("#bb-coffee-fill");
    if (batEl) {
      batEl.style.width = `${this.battery}%`;
      batEl.classList.toggle("is-low", this.battery <= 25);
    }
    if (cofEl) {
      cofEl.style.width = `${this.coffee}%`;
      cofEl.classList.toggle("is-low", this.coffee <= 25);
    }
  }

  boostMeters(batDelta = 0, cofDelta = 0) {
    this.battery = Math.max(0, Math.min(100, this.battery + batDelta));
    this.coffee = Math.max(0, Math.min(100, this.coffee + cofDelta));
    this.renderMeters();
  }

  giveCoffee() {
    this.resetAfkTimer(true);
    this.boostMeters(10, 35);
    this.sound.play("chirp");
    this.wiggleAntenna();
    this.spawnFloaters(["☕", "✨"], 3, "#f59e0b");
    if (!this.pomoRunning && this.parts) {
      this.showOnlyProp("coffee");
      this.setMood("happy");
      this.say("Fresh brew! Energy restored.", 2600);
      setTimeout(() => {
        if (this.currentScene === "coffee") this.setMood("normal");
      }, 2400);
    }
  }

  growPlant() {
    if (this.plantStage < 4) {
      this.plantStage++;
      this.renderPlant();
    this.renderMeters();
      const el = this.containerEl.querySelector("#bb-plant");
      if (el) {
        gsap.fromTo(el, { scale: 0.7 }, { scale: 1, duration: 0.45, ease: "back.out(2.2)" });
      }
    }
  }

  triggerFastTyping() {
    if (!this.parts || this.isDragging) return;
    if (this.parts.sweatband) {
      this.parts.sweatband.style.display = "";
    }
    this.wiggleAntenna();
    this.spawnFloaters(["⚡", "✨"], 2, "#facc15");
    clearTimeout(this.sweatbandTimer);
    this.sweatbandTimer = setTimeout(() => {
      if (this.parts?.sweatband) this.parts.sweatband.style.display = "none";
    }, 5500);
  }

  triggerWriterBlockTap() {
    if (!this.parts || this.isDragging || this.pomoRunning || this.currentScene !== "coffee") return;
    const u = this.u;
    const { robot, head, rightArm } = this.parts;
    gsap.timeline()
      .to(robot, { scaleX: 1.24, scaleY: 1.24, y: 55 * u, duration: 0.45, ease: "power2.out" })
      .to(head, { rotation: 6, duration: 0.3 }, "<")
      .to(rightArm, { rotation: -95, duration: 0.18 })
      .to(rightArm, { rotation: -75, duration: 0.09, repeat: 3, yoyo: true })
      .to(robot, { scaleX: 1, scaleY: 1, y: 0, duration: 0.45, delay: 0.35, ease: "power2.inOut" })
      .to([head, rightArm], { rotation: 0, duration: 0.4 }, "<");
  }

  triggerTagReaction(tagType) {
    if (!this.parts || !this.parts.tagProp || !this.parts.headMetrics) return;
    const now = Date.now();
    if (now - (this.lastTagReactAt[tagType] || 0) < 20000) return;
    this.lastTagReactAt[tagType] = now;

    const { hx, hy, hw, hatH } = this.parts.headMetrics;
    const em = this.parts.eyeMetrics;
    const prop = this.parts.tagProp;
    clearTimeout(this.tagFxTimer);

    if (tagType === "idea") {
      this.setSvgMarkup(prop, `
        <circle cx="${hx}" cy="${hy - hatH * 0.95}" r="${hw * 0.17}" fill="#facc15" stroke="#ca8a04" stroke-width="${Math.max(1.5, hw * 0.016)}"/>
        <rect x="${hx - hw * 0.06}" y="${hy - hatH * 0.78}" width="${hw * 0.12}" height="${hw * 0.09}" rx="2" fill="#94a3b8"/>
        <line x1="${hx}" y1="${hy - hatH * 1.28}" x2="${hx}" y2="${hy - hatH * 1.18}" stroke="#facc15" stroke-width="${Math.max(2, hw * 0.02)}" stroke-linecap="round"/>
        <line x1="${hx - hw * 0.24}" y1="${hy - hatH * 1.12}" x2="${hx - hw * 0.18}" y2="${hy - hatH * 1.06}" stroke="#facc15" stroke-width="${Math.max(2, hw * 0.02)}" stroke-linecap="round"/>
        <line x1="${hx + hw * 0.24}" y1="${hy - hatH * 1.12}" x2="${hx + hw * 0.18}" y2="${hy - hatH * 1.06}" stroke="#facc15" stroke-width="${Math.max(2, hw * 0.02)}" stroke-linecap="round"/>
      `);
      this.sound.play("chirp");
      this.setMood("star");
      this.wiggleAntenna();
    } else if (tagType === "bug") {
      const gx = hx + hw * 0.42;
      const gy = hy + hw * 0.28;
      this.setSvgMarkup(prop, `
        <circle cx="${gx}" cy="${gy}" r="${hw * 0.16}" fill="rgba(56,189,248,0.28)" stroke="#e2e8f0" stroke-width="${Math.max(2, hw * 0.025)}"/>
        <line x1="${gx + hw * 0.11}" y1="${gy + hw * 0.11}" x2="${gx + hw * 0.28}" y2="${gy + hw * 0.28}" stroke="#94a3b8" stroke-width="${Math.max(3, hw * 0.035)}" stroke-linecap="round"/>
      `);
      this.setMood("squint");
    } else if (tagType === "todo") {
      const nx = hx - hw * 0.56;
      const ny = hy + hw * 0.16;
      this.setSvgMarkup(prop, `
        <rect x="${nx}" y="${ny}" width="${hw * 0.24}" height="${hw * 0.30}" rx="3" fill="#fef9c3" stroke="#ca8a04" stroke-width="${Math.max(1.5, hw * 0.015)}"/>
        <line x1="${nx + hw * 0.05}" y1="${ny + hw * 0.09}" x2="${nx + hw * 0.19}" y2="${ny + hw * 0.09}" stroke="#475569" stroke-width="${Math.max(1.5, hw * 0.015)}"/>
        <line x1="${nx + hw * 0.05}" y1="${ny + hw * 0.16}" x2="${nx + hw * 0.17}" y2="${ny + hw * 0.16}" stroke="#475569" stroke-width="${Math.max(1.5, hw * 0.015)}"/>
        <line x1="${nx + hw * 0.05}" y1="${ny + hw * 0.23}" x2="${nx + hw * 0.15}" y2="${ny + hw * 0.23}" stroke="#475569" stroke-width="${Math.max(1.5, hw * 0.015)}"/>
      `);
      this.setMood("squint");
    } else if (tagType === "urgent") {
      this.setSvgMarkup(prop, `
        <circle cx="${hx}" cy="${hy - hatH * 0.92}" r="${hw * 0.14}" fill="#ef4444" stroke="#fca5a5" stroke-width="${Math.max(2, hw * 0.02)}"/>
      `);
      this.sound.play("wifi");
      this.setMood("shocked");
      gsap.fromTo(prop, { opacity: 1 }, { opacity: 0.2, duration: 0.25, repeat: 9, yoyo: true });
    } else if (tagType === "read" && em) {
      const { cx, cy, sep, r } = em;
      const rad = r * 1.15;
      this.setSvgMarkup(prop, `
        <circle cx="${cx - sep}" cy="${cy}" r="${rad}" fill="rgba(255,255,255,0.12)" stroke="#e2e8f0" stroke-width="${Math.max(2, r * 0.22)}"/>
        <circle cx="${cx + sep}" cy="${cy}" r="${rad}" fill="rgba(255,255,255,0.12)" stroke="#e2e8f0" stroke-width="${Math.max(2, r * 0.22)}"/>
        <line x1="${cx - sep + rad}" y1="${cy}" x2="${cx + sep - rad}" y2="${cy}" stroke="#e2e8f0" stroke-width="${Math.max(2, r * 0.22)}"/>
      `);
    } else if (tagType === "coffee") {
      this.boostMeters(10, 30);
      this.showOnlyProp("coffee");
      this.spawnFloaters(["☕"], 2, "#f59e0b");
      this.setMood("happy");
    }

    prop.style.display = "";
    this.tagFxTimer = setTimeout(() => {
      if (this.parts?.tagProp) {
        gsap.killTweensOf(this.parts.tagProp);
        gsap.set(this.parts.tagProp, { opacity: 1 });
        this.parts.tagProp.style.display = "none";
      }
      if (this.currentScene === "coffee") this.setMood("normal");
    }, 5200);
  }

  getDailyRhythmInfo(now = new Date()) {
    const h = now.getHours();
    const day = now.getDay();
    const isWeekendEve = (day === 5 || day === 6) && h >= 17 && h < 23;

    if (h >= 23 || h < 6) {
      return {
        slot: "night",
        scene: "sleep",
        headline: "Way past bedtime...",
        subline: "Low battery. Power-saving mode."
      };
    }
    if (isWeekendEve) {
      return {
        slot: "weekend_eve",
        scene: "drunk",
        headline: "Weekend vibes!",
        subline: "Earned a cold one after a long week."
      };
    }
    if (h >= 6 && h < 11) {
      return {
        slot: "morning",
        scene: "coffee",
        headline: "Coffee first.",
        subline: "He's a robot. Brewing a strong morning pot."
      };
    }
    if (h >= 11 && h < 14) {
      return {
        slot: "lunch",
        scene: "coffee",
        headline: "Midday fuel.",
        subline: "Thinking about lunch and squats."
      };
    }
    if (h >= 14 && h < 16) {
      return {
        slot: "afternoon_wifi",
        scene: "wifi",
        headline: "No Wi-Fi?!",
        subline: "Yours works fine. His doesn't."
      };
    }
    return {
      slot: "evening",
      scene: "vibe",
      headline: "Evening groove.",
      subline: "Winding down with some tunes."
    };
  }

  returnToBaseScene() {
    if (this.pomoRunning) {
      this.playScene("focus");
      return;
    }
    if (this.plugin.settings.dailyRhythm) {
      const info = this.getDailyRhythmInfo();
      this.lastRhythmSlot = info.slot;
      this.playScene(info.scene, info.headline, info.subline);
    } else {
      this.playScene("coffee");
    }
  }

  getCustomQuips() {
    const raw = this.plugin.settings.customQuips || "";
    return raw
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  }

  pickRandomQuip(fallbackList = DEFAULT_IDLE_QUIPS) {
    const custom = this.getCustomQuips();
    if (custom.length > 0) {
      return custom[Math.floor(Math.random() * custom.length)];
    }
    return fallbackList[Math.floor(Math.random() * fallbackList.length)];
  }

  applySettings() {
    const s = this.plugin.settings;

    const locEl = this.containerEl.querySelector("#bb-location");
    if (locEl) locEl.textContent = s.locationLabel?.trim() || "LOCAL TIME";

    const controlsEl = this.containerEl.querySelector("#bb-controls");
    if (controlsEl) controlsEl.style.display = s.showControls ? "flex" : "none";

    const badgeEl = this.containerEl.querySelector("#bb-task-badge");
    if (badgeEl) badgeEl.style.display = s.showTaskBadge ? "inline-block" : "none";

    const pomoEl = this.containerEl.querySelector("#bb-pomo");
    if (pomoEl) pomoEl.style.display = s.showPomodoro ? "flex" : "none";

    const autoBtn = this.containerEl.querySelector("#bb-auto-btn");
    if (autoBtn) {
      autoBtn.textContent = s.autopilot ? "🤖 Auto: ON" : "🤖 Auto: OFF";
      autoBtn.classList.toggle("is-active", s.autopilot);
    }

    const soundBtn = this.containerEl.querySelector("#bb-sound-btn");
    if (soundBtn) {
      soundBtn.textContent = s.soundEnabled ? "🔊 Sound: ON" : "🔇 Sound: OFF";
      soundBtn.classList.toggle("is-active", s.soundEnabled);
    }

    if (!this.pomoRunning) {
      this.pomoRemainingSec =
        (this.pomoMode === "work"
          ? Number(s.pomodoroMinutes) || 25
          : Number(s.pomodoroBreakMinutes) || 5) * 60;
      this.renderPomodoroUI();
    }

    const cardEl = this.containerEl.querySelector("#bb-card");
    if (cardEl) cardEl.classList.toggle("bb-accent-eyes", s.useAccentColor !== false);
    this.updateSkyBackground();
    this.renderPlant();
    this.updateDecemberVisuals();

    if (!s.showBubbles) {
      const bubble = this.containerEl.querySelector("#bb-bubble");
      if (bubble) {
        clearTimeout(this.bubbleTimer);
    clearTimeout(this.writerBlockTimer);
    clearTimeout(this.sweatbandTimer);
    clearTimeout(this.tagFxTimer);
        gsap.to(bubble, { opacity: 0, duration: 0.2 });
      }
    }

    if (s.autopilot) {
      this.scheduleNextAutoEvent();
    } else {
      clearTimeout(this.autoTimer);
    }

    const afkMins = Number(s.afkMinutes) || 0;
    if (afkMins <= 0) {
      clearTimeout(this.afkTimer);
      if (this.currentScene === "sleep" && this.parts && !this.plugin.settings.dailyRhythm) {
        this.playScene("coffee");
      }
    } else {
      this.resetAfkTimer(false);
    }
  }

  updateDecemberVisuals() {
    const season = this.getActiveSeason();
    const isDec = season === "december";
    const isHal = season === "halloween";
    const isSum = season === "summer";
    const isNy = season === "newyear";

    [this.parts?.santaHat, this.parts?.santaBeard, this.parts?.santaSuit].forEach((el) => {
      if (el) el.style.display = isDec ? "" : "none";
    });
    if (this.parts?.halloweenHat) this.parts.halloweenHat.style.display = isHal ? "" : "none";
    if (this.parts?.summerGlasses) this.parts.summerGlasses.style.display = isSum ? "" : "none";
    if (this.parts?.partyHat) this.parts.partyHat.style.display = isNy ? "" : "none";

    clearInterval(this.snowTimer);
    this.snowTimer = null;
    this.containerEl.querySelectorAll(".bunker-bot-snowflake").forEach((el) => el.remove());

    if (isDec) {
      this.spawnSnowflake();
      this.snowTimer = setInterval(() => this.spawnSnowflake(), 700);
    }
  }

  spawnSnowflake() {
    const card = this.containerEl.querySelector("#bb-card");
    if (!card) return;
    if (card.querySelectorAll(".bunker-bot-snowflake").length > 22) return;

    const cardW = card.clientWidth || 240;
    const cardH = card.clientHeight || 320;
    const flake = document.createElement("div");
    flake.className = "bunker-bot-snowflake";
    flake.textContent = Math.random() < 0.6 ? "•" : "❄";
    flake.style.fontSize = `${8 + Math.random() * 8}px`;
    flake.style.left = `${Math.random() * cardW}px`;
    card.appendChild(flake);

    const drift = (Math.random() - 0.5) * 46;
    const dur = 3.8 + Math.random() * 3.2;

    gsap.to(flake, {
      y: cardH + 24,
      x: drift,
      rotation: (Math.random() - 0.5) * 180,
      opacity: 0.15,
      duration: dur,
      ease: "none",
      onComplete: () => flake.remove()
    });
  }

  renderPomodoroUI() {
    const timeEl = this.containerEl.querySelector("#bb-pomo-time");
    const modeEl = this.containerEl.querySelector("#bb-pomo-mode");
    const toggleBtn = this.containerEl.querySelector("#bb-pomo-toggle");
    const pomoBox = this.containerEl.querySelector("#bb-pomo");
    if (!timeEl) return;

    const mins = Math.floor(this.pomoRemainingSec / 60);
    const secs = this.pomoRemainingSec % 60;
    timeEl.textContent = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

    if (modeEl) modeEl.textContent = this.pomoMode === "work" ? "FOCUS" : "BREAK";
    if (toggleBtn) {
      toggleBtn.textContent = this.pomoRunning ? "⏸" : "▶";
      toggleBtn.classList.toggle("is-primary", this.pomoRunning);
    }
    if (pomoBox) {
      pomoBox.classList.toggle("is-running", this.pomoRunning);
      pomoBox.classList.toggle("is-break", this.pomoMode === "break");
    }
  }

  async adjustPomodoroMinutes(delta) {
    if (this.pomoRunning) return;
    if (this.pomoMode === "work") {
      const next = Math.max(5, Math.min(90, (Number(this.plugin.settings.pomodoroMinutes) || 25) + delta));
      this.plugin.settings.pomodoroMinutes = next;
      this.pomoRemainingSec = next * 60;
      await this.plugin.saveSettings();
    } else {
      const next = Math.max(1, Math.min(30, (Number(this.plugin.settings.pomodoroBreakMinutes) || 5) + delta));
      this.plugin.settings.pomodoroBreakMinutes = next;
      this.pomoRemainingSec = next * 60;
      await this.plugin.saveSettings();
    }
    this.renderPomodoroUI();
  }

  togglePomodoro() {
    if (this.pomoRunning) {
      clearInterval(this.pomoInterval);
    clearInterval(this.meterTimer);
      this.pomoInterval = null;
      this.pomoRunning = false;
      this.renderPomodoroUI();
      this.say("Timer paused.", 2200);
      this.returnToBaseScene();
      return;
    }

    this.pomoRunning = true;
    this.pomoWorkElapsed = 0;
    this.sound.play("chirp");
    this.renderPomodoroUI();

    if (this.pomoMode === "work") {
      this.playScene("focus");
      this.say("Focus mode engaged. Eyes on the prize!", 3200);
    } else {
      this.playScene("coffee");
      this.say("Break time! Stretch those legs.", 3200);
    }

    this.pomoInterval = setInterval(() => {
      this.pomoRemainingSec = Math.max(0, this.pomoRemainingSec - 1);
      this.pomoWorkElapsed++;
      this.renderPomodoroUI();

      if (this.pomoMode === "work" && this.pomoWorkElapsed > 0 && this.pomoWorkElapsed % 600 === 0) {
        this.wiggleAntenna();
        this.say("Still crushing it! Keep going.", 3000);
      }

      if (this.pomoRemainingSec <= 0) {
        this.completePomodoroCycle();
      }
    }, 1000);
  }

  completePomodoroCycle() {
    clearInterval(this.pomoInterval);
    this.pomoInterval = null;
    this.pomoRunning = false;

    this.sound.play("fanfare");

    if (this.pomoMode === "work") {
      this.pomoMode = "break";
      this.pomoRemainingSec = (Number(this.plugin.settings.pomodoroBreakMinutes) || 5) * 60;
      this.renderPomodoroUI();
      this.growPlant();
      this.boostMeters(25, 10);
      this.playScene("celebrate", "FOCUS COMPLETE!", "Awesome session. Time for a break!");
      this.say("Session complete! Take a breather.", 4500);
    } else {
      this.pomoMode = "work";
      this.pomoRemainingSec = (Number(this.plugin.settings.pomodoroMinutes) || 25) * 60;
      this.renderPomodoroUI();
      this.playScene("coffee");
      this.wiggleAntenna();
      this.say("Break's over! Ready for round two?", 4000);
    }
  }

  resetPomodoro() {
    clearInterval(this.pomoInterval);
    this.pomoInterval = null;
    this.pomoRunning = false;
    this.pomoMode = "work";
    this.pomoRemainingSec = (Number(this.plugin.settings.pomodoroMinutes) || 25) * 60;
    this.renderPomodoroUI();
    this.returnToBaseScene();
  }

  setupDragAndDrop(stage) {
    this.registerDomEvent(stage, "pointerdown", (e) => {
      if (e.button !== 0 || !this.parts || !this.svgEl) return;

      this.resetAfkTimer(true);
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = Number(gsap.getProperty(this.parts.robot, "x")) || 0;
      const origY = Number(gsap.getProperty(this.parts.robot, "y")) || 0;

      const svgRect = this.svgEl.getBoundingClientRect();
      const side = Math.max(1, Math.min(svgRect.width, svgRect.height));
      const vbWidth = this.svgEl.viewBox?.baseVal?.width || 1024;
      const pxToSvg = vbWidth / side;

      let dragging = false;
      let lastClientX = startX;
      let curX = origX;
      let curY = origY;

      const onMove = (ev) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;

        if (!dragging && Math.hypot(dx, dy) > 8) {
          dragging = true;
          this.isDragging = true;
          stage.addClass("is-dragging");
          this.beginDrag();
        }

        if (!dragging || !this.parts) return;

        const vx = ev.clientX - lastClientX;
        lastClientX = ev.clientX;

        curX = Math.max(-340 * this.u, Math.min(340 * this.u, origX + dx * pxToSvg));
        curY = Math.max(-420 * this.u, Math.min(60 * this.u, origY + dy * pxToSvg));

        const swing = Math.max(-24, Math.min(24, vx * 1.15));
        gsap.to(this.parts.robot, {
          x: curX,
          y: curY,
          rotation: swing,
          duration: 0.08,
          overwrite: "auto"
        });
      };

      const finish = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        this.dragCleanup = null;
        stage.removeClass("is-dragging");

        if (!dragging) {
          this.handlePoke();
        } else {
          this.isDragging = false;
          this.endDrag(curX, curY);
        }
      };

      this.dragCleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
    });
  }

  beginDrag() {
    if (!this.parts) return;
    if (this.activeTl) {
      this.activeTl.kill();
      this.activeTl = null;
    }
    clearInterval(this.particleTimer);
    this.particleTimer = null;

    const { robot, upperBody, head, leftArm, rightArm, leftLeg, rightLeg } = this.parts;
    gsap.killTweensOf([robot, upperBody, head, leftArm, rightArm, leftLeg, rightLeg]);

    this.setMood("shocked");
    this.sound.play("pickup");
    const lines = [
      "WHOA! Put me down!!",
      "Hey! I'm not a stress ball!",
      "High altitude warning!!",
      "Watch the antenna!"
    ];
    this.say(lines[Math.floor(Math.random() * lines.length)], 2200);
    this.setText("AIRBORNE!!", "Dangling helplessly in mid-air.");

    gsap.to(robot, { scaleX: 0.96, scaleY: 1.05, duration: 0.15 });
    this.dragFlailTl = gsap.timeline({ repeat: -1, yoyo: true });
    this.dragFlailTl
      .to(leftArm, { rotation: 155, duration: 0.11, ease: "sine.inOut" }, 0)
      .to(rightArm, { rotation: -125, duration: 0.11, ease: "sine.inOut" }, 0)
      .to(leftLeg, { rotation: 34, duration: 0.09, ease: "sine.inOut" }, 0)
      .to(rightLeg, { rotation: -34, duration: 0.09, ease: "sine.inOut" }, 0)
      .to(leftArm, { rotation: 120, duration: 0.11, ease: "sine.inOut" })
      .to(rightArm, { rotation: -158, duration: 0.11, ease: "sine.inOut" }, "<")
      .to(leftLeg, { rotation: -32, duration: 0.09, ease: "sine.inOut" }, "<")
      .to(rightLeg, { rotation: 32, duration: 0.09, ease: "sine.inOut" }, "<");
  }

  endDrag(dropX, dropY) {
    if (!this.parts) return;
    if (this.dragFlailTl) {
      this.dragFlailTl.kill();
      this.dragFlailTl = null;
    }

    const u = this.u;
    const { robot, head, leftArm, rightArm, leftLeg, rightLeg } = this.parts;
    const card = this.containerEl.querySelector("#bb-card");
    const dropHeight = Math.max(0, -dropY);
    const bigDrop = dropHeight > 110 * u;
    const fallDuration = Math.max(0.18, Math.min(0.45, Math.sqrt(dropHeight / (600 * u)) * 0.42));

    this.activeTl = gsap.timeline({
      onComplete: () => this.returnToBaseScene()
    });

    this.activeTl
      .to(robot, {
        y: 0,
        rotation: bigDrop ? (dropX >= 0 ? 12 : -12) : 0,
        scaleX: 1,
        scaleY: 1,
        duration: fallDuration,
        ease: "power2.in"
      })
      .call(() => {
        if (bigDrop) {
          this.sound.play("bonk");
          this.setMood("dizzy");
          this.say("Oof! Gentle next time...", 2400);
          this.spawnFloaters(["💥", "💫"], 3, "#facc15");
          if (card) {
            gsap.fromTo(
              card,
              { y: 6 },
              { y: 0, duration: 0.05, repeat: 3, yoyo: true, clearProps: "x,y" }
            );
          }
        } else {
          this.sound.play("chirp");
          this.setMood("happy");
          this.say("Safe landing!", 1800);
        }
      })
      .to(robot, { scaleY: bigDrop ? 0.72 : 0.86, scaleX: bigDrop ? 1.24 : 1.12, duration: 0.08, ease: "power2.out" })
      .to(robot, { scaleY: 1, scaleX: 1, rotation: 0, duration: 0.45, ease: "elastic.out(1, 0.4)" })
      .to([leftArm, rightArm, leftLeg, rightLeg], { rotation: 0, duration: 0.35, ease: "power2.out" }, "<");

    if (Math.abs(dropX) > 45 * u) {
      const steps = 2;
      for (let i = 1; i <= steps; i++) {
        const nextX = dropX * (1 - i / steps);
        const even = i % 2 === 0;
        this.activeTl
          .to(robot, { x: nextX, y: -16 * u, duration: 0.19, ease: "sine.inOut" })
          .to(leftLeg, { rotation: even ? 20 : -20, duration: 0.19 }, "<")
          .to(rightLeg, { rotation: even ? -20 : 20, duration: 0.19 }, "<")
          .to(robot, { y: 0, duration: 0.14, ease: "power2.in" })
          .to([leftLeg, rightLeg], { rotation: 0, duration: 0.14 }, "<");
      }
    } else {
      this.activeTl.to(robot, { x: 0, duration: 0.25, ease: "power2.out" });
    }

    if (bigDrop) {
      this.activeTl
        .to(head, { rotation: -16, duration: 0.07 })
        .to(head, { rotation: 16, duration: 0.07, repeat: 2, yoyo: true })
        .to(head, { rotation: 0, duration: 0.2 });
    }
  }

  parseFillRgb(fill) {
    if (!fill || fill === "none") return null;
    const f = fill.trim().toLowerCase();
    if (f.startsWith("#")) {
      let hex = f.slice(1);
      if (hex.length === 3) {
        hex = hex.split("").map((c) => c + c).join("");
      }
      if (hex.length !== 6) return null;
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16)
      };
    }
    const m = f.match(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (m) return { r: +m[1], g: +m[2], b: +m[3] };
    return null;
  }

  countCompletedTasks(content) {
    const matches = content.match(/^\s*[-*+]\s+\[[xX]\]/gm);
    return matches ? matches.length : 0;
  }

  async cacheFileTasks(file) {
    if (!(file instanceof TFile) || file.extension !== "md") return;
    try {
      const content = await this.app.vault.cachedRead(file);
      this.taskCounts.set(file.path, this.countCompletedTasks(content));
    } catch {
      // Ignore unreadable files
    }
  }

  say(text, durationMs = 3600) {
    if (!this.plugin.settings.showBubbles) return;
    const bubble = this.containerEl.querySelector("#bb-bubble");
    if (!bubble) return;

    clearTimeout(this.bubbleTimer);
    bubble.textContent = text;
    gsap.killTweensOf(bubble);
    gsap.fromTo(
      bubble,
      { opacity: 0, y: 8, scale: 0.82 },
      { opacity: 1, y: 0, scale: 1, duration: 0.25, ease: "back.out(2)" }
    );

    this.bubbleTimer = setTimeout(() => {
      gsap.to(bubble, { opacity: 0, y: -6, scale: 0.9, duration: 0.25, ease: "power2.in" });
    }, durationMs);
  }

  setSvgMarkup(targetEl, markup) {
    while (targetEl.firstChild) targetEl.removeChild(targetEl.firstChild);
    if (!markup) return;
    const doc = new DOMParser().parseFromString(
      `<svg xmlns="${SVG_NS}">${markup}</svg>`,
      "image/svg+xml"
    );
    const root = doc.documentElement;
    Array.from(root.childNodes).forEach((node) => {
      targetEl.appendChild(document.importNode(node, true));
    });
  }

  setMood(mood = "normal") {
    if (!this.parts) return;
    this.currentMood = mood;
    const { eyes, faceFx, eyeMetrics } = this.parts;
    if (!faceFx || !eyeMetrics) return;

    if (mood === "normal") {
      eyes.style.display = "";
      this.setSvgMarkup(faceFx, "");
      return;
    }

    eyes.style.display = "none";
    const { cx, cy, sep, r } = eyeMetrics;
    const lx = cx - sep;
    const rx = cx + sep;
    const sw = Math.max(2, r * 0.42);

    if (mood === "happy") {
      this.setSvgMarkup(faceFx, `
        <path d="M ${lx - r} ${cy + r * 0.25} Q ${lx} ${cy - r * 1.05} ${lx + r} ${cy + r * 0.25}"
              stroke="#38bdf8" stroke-width="${sw}" fill="none" stroke-linecap="round"/>
        <path d="M ${rx - r} ${cy + r * 0.25} Q ${rx} ${cy - r * 1.05} ${rx + r} ${cy + r * 0.25}"
              stroke="#38bdf8" stroke-width="${sw}" fill="none" stroke-linecap="round"/>
      `);
    } else if (mood === "angry") {
      this.setSvgMarkup(faceFx, `
        <path d="M ${lx - r} ${cy - r * 0.55} L ${lx + r * 0.9} ${cy + r * 0.1}"
              stroke="#ef4444" stroke-width="${sw}" stroke-linecap="round"/>
        <path d="M ${rx + r} ${cy - r * 0.55} L ${rx - r * 0.9} ${cy + r * 0.1}"
              stroke="#ef4444" stroke-width="${sw}" stroke-linecap="round"/>
        <circle cx="${lx}" cy="${cy + r * 0.35}" r="${r * 0.42}" fill="#ef4444"/>
        <circle cx="${rx}" cy="${cy + r * 0.35}" r="${r * 0.42}" fill="#ef4444"/>
      `);
    } else if (mood === "shocked") {
      this.setSvgMarkup(faceFx, `
        <circle cx="${lx}" cy="${cy}" r="${r * 1.15}" stroke="#38bdf8" stroke-width="${sw * 0.75}" fill="none"/>
        <circle cx="${lx}" cy="${cy}" r="${r * 0.32}" fill="#e0f2fe"/>
        <circle cx="${rx}" cy="${cy}" r="${r * 1.15}" stroke="#38bdf8" stroke-width="${sw * 0.75}" fill="none"/>
        <circle cx="${rx}" cy="${cy}" r="${r * 0.32}" fill="#e0f2fe"/>
      `);
    } else if (mood === "dizzy") {
      const s = r * 0.78;
      this.setSvgMarkup(faceFx, `
        <line x1="${lx - s}" y1="${cy - s}" x2="${lx + s}" y2="${cy + s}" stroke="#f59e0b" stroke-width="${sw}" stroke-linecap="round"/>
        <line x1="${lx + s}" y1="${cy - s}" x2="${lx - s}" y2="${cy + s}" stroke="#f59e0b" stroke-width="${sw}" stroke-linecap="round"/>
        <circle cx="${rx}" cy="${cy + r * 0.12}" r="${r * 0.85}" stroke="#a855f7" stroke-width="${sw * 0.85}" fill="none"/>
        <circle cx="${rx}" cy="${cy + r * 0.12}" r="${r * 0.28}" fill="#f59e0b"/>
      `);
    } else if (mood === "sleepy") {
      this.setSvgMarkup(faceFx, `
        <path d="M ${lx - r * 0.95} ${cy + r * 0.15} Q ${lx} ${cy + r * 0.65} ${lx + r * 0.95} ${cy + r * 0.15}"
              stroke="#64748b" stroke-width="${sw * 0.9}" fill="none" stroke-linecap="round"/>
        <path d="M ${rx - r * 0.95} ${cy + r * 0.15} Q ${rx} ${cy + r * 0.65} ${rx + r * 0.95} ${cy + r * 0.15}"
              stroke="#64748b" stroke-width="${sw * 0.9}" fill="none" stroke-linecap="round"/>
      `);
    } else if (mood === "squint") {
      this.setSvgMarkup(faceFx, `
        <rect x="${lx - r * 1.05}" y="${cy - r * 0.22}" width="${r * 2.1}" height="${r * 0.48}" rx="${r * 0.24}" fill="#38bdf8"/>
        <rect x="${rx - r * 1.05}" y="${cy - r * 0.22}" width="${r * 2.1}" height="${r * 0.48}" rx="${r * 0.24}" fill="#38bdf8"/>
      `);
    } else if (mood === "star") {
      const starPath = (x, y, rad) =>
        `M ${x} ${y - rad} L ${x + rad * 0.32} ${y - rad * 0.32} L ${x + rad} ${y} L ${x + rad * 0.32} ${y + rad * 0.32} L ${x} ${y + rad} L ${x - rad * 0.32} ${y + rad * 0.32} L ${x - rad} ${y} L ${x - rad * 0.32} ${y - rad * 0.32} Z`;
      this.setSvgMarkup(faceFx, `
        <path d="${starPath(lx, cy, r * 1.25)}" fill="#facc15"/>
        <path d="${starPath(rx, cy, r * 1.25)}" fill="#facc15"/>
      `);
    } else if (mood === "glitch") {
      this.setSvgMarkup(faceFx, `
        <rect x="${lx - r * 1.2}" y="${cy - r * 0.6}" width="${r * 2.2}" height="${r * 0.4}" fill="#ef4444"/>
        <rect x="${lx - r * 0.6}" y="${cy + r * 0.1}" width="${r * 2.1}" height="${r * 0.35}" fill="#38bdf8"/>
        <rect x="${rx - r * 0.9}" y="${cy - r * 0.3}" width="${r * 2.3}" height="${r * 0.4}" fill="#a855f7"/>
        <rect x="${rx - r * 1.2}" y="${cy + r * 0.35}" width="${r * 1.8}" height="${r * 0.35}" fill="#10b981"/>
      `);
    }
  }

  resetAfkTimer(wakeIfSleeping = true) {
    clearTimeout(this.afkTimer);
    if (wakeIfSleeping && this.currentScene === "sleep") {
      this.wakeUpStartled();
    }
    const afkMins = Number(this.plugin.settings.afkMinutes) || 0;
    if (afkMins <= 0 || !this.plugin.settings.autopilot || this.pomoRunning) return;

    this.afkTimer = setTimeout(() => {
      if (
        this.plugin.settings.autopilot &&
        !this.pomoRunning &&
        !this.isDragging &&
        this.currentScene !== "sleep" &&
        this.currentScene !== "walk"
      ) {
        this.playScene("sleep");
      }
    }, afkMins * 60000);
  }

  wakeUpStartled() {
    if (!this.parts) return;
    const quips = [
      "I wasn't sleeping! Just calibrating my optics.",
      "Whoa! I'm awake, I swear!",
      "Just resting my circuits for two seconds..."
    ];
    this.sound.play("chirp");
    this.playScene("coffee");
    this.setMood("shocked");
    this.say(quips[Math.floor(Math.random() * quips.length)], 4000);
    gsap
      .timeline({ onComplete: () => this.setMood("normal") })
      .fromTo(
        this.parts.robot,
        { y: 0, scaleY: 0.86 },
        { y: -48 * this.u, scaleY: 1.08, duration: 0.16, yoyo: true, repeat: 1, ease: "power2.out" }
      )
      .to([this.parts.leftArm, this.parts.rightArm], { rotation: (i) => (i === 0 ? 110 : -110), duration: 0.14, yoyo: true, repeat: 1 }, 0)
      .to({}, { duration: 0.7 });
    this.wiggleAntenna();
  }

  wiggleAntenna() {
    if (!this.parts?.antenna || this.parts.antenna.childElementCount === 0) return;
    gsap.fromTo(
      this.parts.antenna,
      { rotation: -26 },
      { rotation: 0, duration: 0.8, ease: "elastic.out(1.2, 0.25)", overwrite: "auto" }
    );
  }

  startShadowSync() {
    if (this.tickerFn) return;
    this.tickerFn = () => {
      if (!this.parts?.shadow || !this.parts?.robot) return;
      const rx = Number(gsap.getProperty(this.parts.robot, "x")) || 0;
      const ry = Number(gsap.getProperty(this.parts.robot, "y")) || 0;
      const rs = Number(gsap.getProperty(this.parts.robot, "scaleX")) || 1;
      const lift = Math.max(0, -ry / (220 * this.u));
      const scale = Math.max(0.2, (1 - lift * 0.65) * Math.min(1.35, rs));
      const opacity = Math.max(0.08, 0.42 - lift * 0.34);

      gsap.set(this.parts.shadow, {
        x: rx,
        scaleX: scale,
        scaleY: scale,
        opacity
      });
    };
    gsap.ticker.add(this.tickerFn);
  }

  setupObsidianWatchers() {
    this.app.workspace.iterateAllLeaves((leaf) => {
      const file = leaf.view?.file;
      if (file) this.cacheFileTasks(file);
    });

    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        if (!file) return;
        this.cacheFileTasks(file);
        this.resetAfkTimer(true);

        if (!this.pomoRunning && /^\d{4}-\d{2}-\d{2}/.test(file.basename)) {
          this.wiggleAntenna();
          this.setMood("happy");
          this.sound.play("chirp");
          this.say("Daily note! Let's conquer the day.");
          this.quickWave(() => {
            if (this.currentScene === "coffee") this.setMood("normal");
          });
        }
      })
    );

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        if (!leaf || !leaf.view) return;
        const viewType = (leaf.view.getViewType?.() || "").toLowerCase();
        if (viewType === VIEW_TYPE_BUNKER_BOT) return;

        const leafKey = `${viewType}:${leaf.view.file?.path || leaf.view.getDisplayText?.() || ""}`;
        if (leafKey === this.lastLeafId) return;
        this.lastLeafId = leafKey;
        this.resetAfkTimer(true);
        if (this.pomoRunning) return;

        const label = `${viewType} ${(leaf.view.getDisplayText?.() || "").toLowerCase()}`;
        if (label.includes("spindeck")) {
          this.playScene("vibe");
          this.say("Great record choice! Vibing along.", 4000);
        } else if (label.includes("readdeck")) {
          this.wiggleAntenna();
          this.setMood("happy");
          this.say("Reading time! I'll try to stay quiet.", 3800);
          setTimeout(() => {
            if (this.currentScene === "coffee") this.setMood("normal");
          }, 2600);
        } else if (label.includes("watchdeck")) {
          this.wiggleAntenna();
          this.setMood("star");
          this.say("Movie night? Loading the popcorn module.", 3800);
          setTimeout(() => {
            if (this.currentScene === "coffee") this.setMood("normal");
          }, 2600);
        }
      })
    );

    this.registerEvent(
      this.app.workspace.on("editor-change", (editor) => {
        this.resetAfkTimer(true);
        this.typingBurst++;

        const nowTs = Date.now();
        this.typingTimestamps.push(nowTs);
        this.typingTimestamps = this.typingTimestamps.filter((t) => nowTs - t < 4000);
        if (this.typingTimestamps.length >= 16) {
          this.typingTimestamps = [];
          this.triggerFastTyping();
        }

        clearTimeout(this.writerBlockTimer);
        this.writerBlockTimer = setTimeout(() => {
          this.triggerWriterBlockTap();
        }, 18000);

        if (editor && typeof editor.getCursor === "function") {
          try {
            const line = (editor.getLine(editor.getCursor().line) || "").toLowerCase();
            if (/#(idea|id[eé]|brainstorm)\b/.test(line)) this.triggerTagReaction("idea");
            else if (/#(bug|fix|error)\b/.test(line)) this.triggerTagReaction("bug");
            else if (/#(todo|task|wip)\b/.test(line)) this.triggerTagReaction("todo");
            else if (/#(urgent|important|deadline)\b/.test(line)) this.triggerTagReaction("urgent");
            else if (/#(book|read|study|research)\b/.test(line)) this.triggerTagReaction("read");
            else if (/#(coffee|break|fika)\b/.test(line)) this.triggerTagReaction("coffee");
          } catch {}
        }

        if (
          this.parts &&
          !this.isDragging &&
          (this.currentScene === "coffee" || this.currentScene === "focus") &&
          this.typingBurst % 5 === 0
        ) {
          const dir = (Math.random() - 0.5) * 2;
          gsap.to(this.parts.upperBody, {
            rotation: dir * 2.5,
            duration: 0.3,
            ease: "power2.out",
            overwrite: "auto"
          });
          gsap.to(this.parts.head, {
            rotation: dir * 7,
            duration: 0.25,
            delay: 0.05,
            ease: "power2.out",
            overwrite: "auto"
          });
          if (this.parts.eyesWrap) {
            gsap.to(this.parts.eyesWrap, {
              x: dir * 13 * this.u,
              duration: 0.2,
              overwrite: "auto"
            });
          }
        }

        const now = Date.now();
        if (this.typingBurst >= 26 && now - this.lastTypingPraiseAt > 45000) {
          this.typingBurst = 0;
          this.lastTypingPraiseAt = now;
          const praise = [
            "Look at that writing flow!",
            "Those keys are practically smoking.",
            "Nice pace, keep it rolling!",
            "Impressive productivity. I'll just grab coffee."
          ];
          this.wiggleAntenna();
          this.say(praise[Math.floor(Math.random() * praise.length)], 3800);
        }
      })
    );

    this.registerEvent(
      this.app.vault.on("create", (file) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        this.resetAfkTimer(true);
        this.wiggleAntenna();
        if (!this.pomoRunning) {
          this.setMood("happy");
          this.quickWave(() => {
            if (this.currentScene === "coffee") this.setMood("normal");
          });
        }
        this.sound.play("chirp");
        this.say(`New note! "${file.basename}"`);
        this.spawnFloaters(["✨", "💡"], 4, "#facc15");
      })
    );

    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        this.resetAfkTimer(true);
        if (!this.pomoRunning && this.parts) {
          this.playScene("sweep");
        }
      })
    );

    this.registerEvent(
      this.app.vault.on("modify", async (file) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;

        const content = await this.app.vault.read(file);
        const newCount = this.countCompletedTasks(content);
        const prevCount = this.taskCounts.get(file.path);
        this.taskCounts.set(file.path, newCount);

        if (prevCount === undefined || newCount === prevCount) return;

        const now = Date.now();
        if (now - this.lastTaskReactionAt < 1200) return;
        this.lastTaskReactionAt = now;
        this.resetAfkTimer(true);

        if (newCount > prevCount) {
          this.completedToday += (newCount - prevCount);
          this.updateTaskBadge();
          this.growPlant();
          this.boostMeters(15, 10);
          this.playScene("celebrate");
        } else {
          this.completedToday = Math.max(0, this.completedToday - (prevCount - newCount));
          this.updateTaskBadge();
          this.playScene("uncheck");
        }
      })
    );
  }

  updateTaskBadge() {
    const badge = this.containerEl.querySelector("#bb-task-badge");
    if (!badge) return;
    badge.textContent =
      this.completedToday === 1
        ? "✅ 1 task completed"
        : `✅ ${this.completedToday} tasks completed`;
    badge.classList.toggle("has-tasks", this.completedToday > 0);
  }

  buildUI(container) {
    const card = container.createDiv({ cls: "bunker-bot-card", attr: { id: "bb-card" } });
    card.createDiv({ cls: "bunker-bot-sky", attr: { id: "bb-sky" } });
    card.createDiv({ cls: "bunker-bot-location", attr: { id: "bb-location" }, text: "LOCAL TIME" });
    card.createDiv({ cls: "bunker-bot-clock", attr: { id: "bb-clock" }, text: "00:00" });
    card.createDiv({ cls: "bunker-bot-date", attr: { id: "bb-date" }, text: "Loading..." });
    card.createDiv({ cls: "bunker-bot-task-badge", attr: { id: "bb-task-badge" }, text: "✅ 0 tasks completed" });

    const pomo = card.createDiv({ cls: "bunker-bot-pomo", attr: { id: "bb-pomo" } });
    pomo.createSpan({ cls: "bb-pomo-mode", attr: { id: "bb-pomo-mode" }, text: "FOCUS" });
    pomo.createEl("button", { cls: "bb-pomo-btn", attr: { id: "bb-pomo-minus", title: "-5 min" }, text: "−" });
    pomo.createSpan({ cls: "bb-pomo-time", attr: { id: "bb-pomo-time" }, text: "25:00" });
    pomo.createEl("button", { cls: "bb-pomo-btn", attr: { id: "bb-pomo-plus", title: "+5 min" }, text: "+" });
    pomo.createEl("button", { cls: "bb-pomo-btn", attr: { id: "bb-pomo-toggle", title: "Start / Pause" }, text: "▶" });
    pomo.createEl("button", { cls: "bb-pomo-btn", attr: { id: "bb-pomo-reset", title: "Reset" }, text: "↺" });

    const meters = card.createDiv({ cls: "bunker-bot-meters", attr: { id: "bb-meters" } });
    meters.innerHTML = `
      <div class="bb-meter" title="Battery level">
        <span class="bb-meter-icon">🔋</span>
        <div class="bb-meter-track"><div class="bb-meter-fill is-battery" id="bb-battery-fill"></div></div>
      </div>
      <div class="bb-meter" title="Coffee level">
        <span class="bb-meter-icon">☕</span>
        <div class="bb-meter-track"><div class="bb-meter-fill is-coffee" id="bb-coffee-fill"></div></div>
      </div>
      <button class="bb-coffee-btn" id="bb-give-coffee" title="Give BunkerBot a coffee">+☕</button>
    `;

    const stage = card.createDiv({
      cls: "bunker-bot-stage",
      attr: { id: "bb-stage", title: "Click to poke, or drag & drop me!" }
    });
    const bubble = stage.createDiv({ cls: "bunker-bot-bubble", attr: { id: "bb-bubble" } });
    stage.createDiv({ cls: "bunker-bot-plant", attr: { id: "bb-plant" } });

    container.createDiv({ cls: "bunker-bot-headline", attr: { id: "bb-headline" }, text: "Booting up..." });
    container.createDiv({ cls: "bunker-bot-subline", attr: { id: "bb-subline" }, text: "Waking up BunkerBot." });

    const controls = container.createDiv({ cls: "bunker-bot-controls", attr: { id: "bb-controls" } });
    const scenes = [
      ["coffee", "☕ Coffee"],
      ["vibe", "🎵 Vibe"],
      ["wifi", "📡 Wi-Fi"],
      ["workout", "🏋️ Squats"],
      ["inspect", "👀 Inspect"],
      ["sneeze", "🤧 Sneeze"],
      ["glitch", "⚡ Glitch"],
      ["spill", "💥 Spill"],
      ["drunk", "🍺 Drunk"],
      ["flip", "🤸 Flip"],
      ["faceplant", "💥 Glass"],
      ["tumble", "🪂 Drop in"],
      ["walk", "🚶 Walk"],
      ["sleep", "💤 Sleep"],
      ["celebrate", "🎉 Party"]
    ];
    scenes.forEach(([key, label]) => {
      controls.createEl("button", { text: label, attr: { "data-scene": key } });
    });
    controls.createEl("button", { cls: "is-active", attr: { id: "bb-auto-btn" }, text: "🤖 Auto: ON" });
    controls.createEl("button", { attr: { id: "bb-sound-btn" }, text: "🔇 Sound: OFF" });

    return { card, stage, bubble };
  }

  async onOpen() {
    const container = this.containerEl.children[1];
    container.empty();
    container.addClass("bunker-bot-container");

    const { card, stage, bubble } = this.buildUI(container);
    this.applySettings();

    try {
      const doc = new DOMParser().parseFromString(rawRobotSvg, "image/svg+xml");
      const parsedSvg = doc.querySelector("svg");
      if (!parsedSvg) throw new Error("Bundled robot.svg is not a valid SVG.");
      const svgEl = document.importNode(parsedSvg, true);

      if (!svgEl.getAttribute("viewBox")) {
        const w = parseFloat(svgEl.getAttribute("width")) || 1024;
        const h = parseFloat(svgEl.getAttribute("height")) || 1024;
        svgEl.setAttribute("viewBox", `0 0 ${w} ${h}`);
      }
      svgEl.removeAttribute("width");
      svgEl.removeAttribute("height");
      svgEl.style.background = "transparent";
      this.svgEl = svgEl;
      stage.insertBefore(svgEl, bubble);

      this.setupDragAndDrop(stage);

      this.registerDomEvent(container.querySelector("#bb-pomo-minus"), "click", () => this.adjustPomodoroMinutes(-5));
      this.registerDomEvent(container.querySelector("#bb-pomo-plus"), "click", () => this.adjustPomodoroMinutes(5));
      this.registerDomEvent(container.querySelector("#bb-pomo-toggle"), "click", () => this.togglePomodoro());
      this.registerDomEvent(container.querySelector("#bb-pomo-reset"), "click", () => this.resetPomodoro());
      const giveCoffeeBtn = container.querySelector("#bb-give-coffee");
      if (giveCoffeeBtn) {
        this.registerDomEvent(giveCoffeeBtn, "click", () => this.giveCoffee());
      }
      this.renderMeters();
      this.meterTimer = setInterval(() => {
        this.battery = Math.max(5, this.battery - 1);
        this.coffee = Math.max(0, this.coffee - 1);
        this.renderMeters();
      }, 90000);

      this.registerDomEvent(card, "mousemove", (e) => {
        if (!this.parts || this.isDragging || this.currentScene === "sleep" || this.currentScene === "inspect") return;
        const rect = card.getBoundingClientRect();
        const relX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        const relY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;

        if (this.parts.eyesWrap) {
          gsap.to(this.parts.eyesWrap, {
            x: relX * 16 * this.u,
            y: relY * 10 * this.u,
            duration: 0.18,
            ease: "power2.out",
            overwrite: "auto"
          });
        }
        gsap.to(this.parts.head, {
          rotation: relX * 11,
          x: relX * 10 * this.u,
          y: relY * 6 * this.u,
          duration: 0.3,
          ease: "power2.out",
          overwrite: "auto"
        });
        gsap.to(this.parts.upperBody, {
          rotation: relX * 4,
          duration: 0.42,
          ease: "power2.out",
          overwrite: "auto"
        });
        gsap.to(this.parts.antenna, {
          rotation: -relX * 12,
          duration: 0.55,
          ease: "elastic.out(1, 0.5)",
          overwrite: "auto"
        });
      });

      this.registerDomEvent(card, "mouseleave", () => {
        if (!this.parts || this.isDragging || this.currentScene === "sleep" || this.currentScene === "inspect") return;
        if (this.parts.eyesWrap) {
          gsap.to(this.parts.eyesWrap, { x: 0, y: 0, duration: 0.35, ease: "power2.out", overwrite: "auto" });
        }
        gsap.to(this.parts.head, { rotation: 0, x: 0, y: 0, duration: 0.5, ease: "elastic.out(1, 0.5)", overwrite: "auto" });
        gsap.to(this.parts.upperBody, { rotation: 0, duration: 0.5, ease: "power2.out", overwrite: "auto" });
        gsap.to(this.parts.antenna, { rotation: 0, duration: 0.6, ease: "elastic.out(1, 0.4)", overwrite: "auto" });
      });

      container.querySelectorAll(".bunker-bot-controls button[data-scene]").forEach((btn) => {
        this.registerDomEvent(btn, "click", () => {
          this.resetAfkTimer(false);
          this.playScene(btn.dataset.scene);
        });
      });

      this.registerDomEvent(container.querySelector("#bb-auto-btn"), "click", async () => {
        this.plugin.settings.autopilot = !this.plugin.settings.autopilot;
        await this.plugin.saveSettings();
      });

      this.registerDomEvent(container.querySelector("#bb-sound-btn"), "click", async () => {
        this.plugin.settings.soundEnabled = !this.plugin.settings.soundEnabled;
        await this.plugin.saveSettings();
        if (this.plugin.settings.soundEnabled) {
          this.sound.play("chirp");
          this.say("Sound effects enabled!", 2200);
        }
      });

      this.setupObsidianWatchers();
      this.updateClock();
      this.clockTimer = setInterval(() => this.updateClock(), 15000);

      const initWhenVisible = () => {
        if (this.parts) return;
        const rect = svgEl.getBoundingClientRect();
        if (rect.width < 20 || rect.height < 20) return;

        if (this.resizeObserver) {
          this.resizeObserver.disconnect();
          this.resizeObserver = null;
        }

        this.parts = this.autoGroupSvg(svgEl);
        this.ctx = gsap.context(() => {}, container);
        this.startShadowSync();

        this.updateDecemberVisuals();
        this.returnToBaseScene();
        this.say(this.isDecemberActive() ? "Ho ho ho! Coffee's on." : "Hey! Ready when you are.", 3500);

        this.scheduleBlink();
        this.scheduleFidget();
        this.applySettings();
      };

      requestAnimationFrame(() => initWhenVisible());
      this.resizeObserver = new ResizeObserver(() => initWhenVisible());
      this.resizeObserver.observe(stage);
    } catch (err) {
      stage.empty();
      stage.createDiv({ cls: "bunker-bot-error", text: err.message });
      this.setText("Something went wrong", "Could not initialize BunkerBot.");
    }
  }

  handlePoke() {
    const now = Date.now();
    if (now - this.lastPokeAt < 3500) {
      this.pokeStreak++;
    } else {
      this.pokeStreak = 1;
    }
    this.lastPokeAt = now;
    this.pokeCount++;

    if (this.pokeStreak >= 4) {
      this.pokeStreak = 0;
      this.sound.play("wifi");
      this.setMood("angry");
      this.say("Seriously, stop poking the chassis!!", 3500);
      this.wiggleAntenna();
      if (this.parts) {
        const u = this.u;
        gsap
          .timeline({
            onComplete: () => {
              if (this.currentScene === "coffee") this.setMood("normal");
            }
          })
          .to(this.parts.upperBody, { rotation: -8, y: 10 * u, duration: 0.1 })
          .to(this.parts.leftArm, { rotation: 65, duration: 0.1 }, "<")
          .to(this.parts.rightArm, { rotation: -65, duration: 0.1 }, "<")
          .to(this.parts.robot, { x: -10 * u, duration: 0.05, repeat: 5, yoyo: true })
          .to([this.parts.robot, this.parts.upperBody, this.parts.leftArm, this.parts.rightArm], {
            x: 0,
            y: 0,
            rotation: 0,
            duration: 0.45,
            delay: 0.5,
            ease: "elastic.out(1, 0.5)"
          });
      }
      return;
    }

    if (this.pomoRunning) {
      this.sound.play("chirp");
      this.wiggleAntenna();
      this.say("Shh, we're in focus mode!", 2400);
      return;
    }

    const custom = this.getCustomQuips();
    const roll = this.pokeCount % 5;

    if (roll === 1) {
      this.sound.play("chirp");
      this.setMood("happy");
      this.quickWave(() => {
        if (this.currentScene === "coffee") this.setMood("normal");
      });
      this.wiggleAntenna();
      this.say(custom.length > 0 && Math.random() < 0.55 ? this.pickRandomQuip() : "Hey there!");
    } else if (roll === 2) {
      this.playScene("flip");
      this.say("Watch this!");
    } else if (roll === 3) {
      this.playScene("inspect");
    } else if (roll === 4) {
      this.playScene("sneeze");
    } else {
      this.playScene("vibe");
      this.say("Alright, quick dance break!");
    }
  }

  quickWave(onDone) {
    if (!this.parts) return;
    gsap
      .timeline({ onComplete: onDone })
      .to(this.parts.upperBody, { rotation: -5, duration: 0.18, ease: "power2.out" })
      .to(this.parts.leftArm, { rotation: 135, duration: 0.2, ease: "back.out(1.8)" }, "<")
      .to(this.parts.leftArm, { rotation: 98, duration: 0.13, repeat: 3, yoyo: true })
      .to(this.parts.leftArm, { rotation: 0, duration: 0.35, ease: "elastic.out(1, 0.5)" })
      .to(this.parts.upperBody, { rotation: 0, duration: 0.35, ease: "power2.out" }, "<");
  }

  scheduleBlink() {
    clearTimeout(this.blinkTimer);
    const delay = 2000 + Math.random() * 3600;
    this.blinkTimer = setTimeout(() => {
      if (
        this.parts?.eyesWrap &&
        !this.isDragging &&
        (this.currentMood === "normal" || this.currentMood === "squint") &&
        this.currentScene !== "sleep"
      ) {
        const doubleBlink = Math.random() < 0.25;
        const tl = gsap.timeline();
        tl.to(this.parts.eyesWrap, { scaleY: 0.08, duration: 0.055, ease: "power2.in" })
          .to(this.parts.eyesWrap, { scaleY: 1, duration: 0.08, ease: "power2.out" });
        if (doubleBlink) {
          tl.to(this.parts.eyesWrap, { scaleY: 0.08, duration: 0.055, delay: 0.09, ease: "power2.in" })
            .to(this.parts.eyesWrap, { scaleY: 1, duration: 0.08, ease: "power2.out" });
        }
      }
      this.scheduleBlink();
    }, delay);
  }

  scheduleFidget() {
    clearTimeout(this.fidgetTimer);
    const delay = 4800 + Math.random() * 5500;
    this.fidgetTimer = setTimeout(() => {
      if (this.parts && !this.isDragging && !this.pomoRunning && this.currentScene === "coffee") {
        const r = Math.random();
        const u = this.u;
        const { robot, upperBody, head, eyesWrap, leftArm, rightArm, leftLeg, rightLeg } = this.parts;

        if (r < 0.25) {
          const dir = Math.random() < 0.5 ? -1 : 1;
          this.setMood("squint");
          gsap
            .timeline({
              onComplete: () => {
                if (this.currentScene === "coffee") this.setMood("normal");
              }
            })
            .to(eyesWrap, { x: dir * 18 * u, duration: 0.22, ease: "power2.out" })
            .to(head, { rotation: dir * 10, duration: 0.3, ease: "power2.out" }, "<0.05")
            .to(upperBody, { rotation: dir * 4, duration: 0.35, ease: "power2.out" }, "<0.06")
            .to(eyesWrap, { x: 0, duration: 0.28, delay: 1.1, ease: "power2.inOut" })
            .to([head, upperBody], { rotation: 0, duration: 0.38, ease: "power2.inOut" }, "<");
        } else if (r < 0.50) {
          const dir = Math.random() < 0.5 ? -1 : 1;
          const stepDist = dir * 42 * u;
          gsap
            .timeline()
            .to(robot, { x: stepDist, y: -16 * u, duration: 0.22, ease: "sine.inOut" })
            .to(leftLeg, { rotation: dir * 20, duration: 0.22 }, "<")
            .to(rightLeg, { rotation: -dir * 20, duration: 0.22 }, "<")
            .to(leftArm, { rotation: -dir * 18, duration: 0.22 }, "<")
            .to(rightArm, { rotation: dir * 18, duration: 0.22 }, "<")
            .to(robot, { x: stepDist * 2, y: 0, duration: 0.22, ease: "sine.inOut" })
            .to(leftLeg, { rotation: -dir * 18, duration: 0.22 }, "<")
            .to(rightLeg, { rotation: dir * 18, duration: 0.22 }, "<")
            .to([leftLeg, rightLeg, leftArm, rightArm], { rotation: 0, duration: 0.2 })
            .to(head, { rotation: dir * 12, duration: 0.35 })
            .to(head, { rotation: -dir * 8, duration: 0.45, delay: 0.5 })
            .to(robot, { x: stepDist, y: -16 * u, duration: 0.22, delay: 0.3, ease: "sine.inOut" })
            .to(leftLeg, { rotation: -dir * 20, duration: 0.22 }, "<")
            .to(rightLeg, { rotation: dir * 20, duration: 0.22 }, "<")
            .to(robot, { x: 0, y: 0, duration: 0.24, ease: "sine.inOut" })
            .to([leftLeg, rightLeg, head], { rotation: 0, duration: 0.24 }, "<");
        } else if (r < 0.72) {
          this.setMood("happy");
          gsap
            .timeline({
              onComplete: () => {
                if (this.currentScene === "coffee") this.setMood("normal");
              }
            })
            .to(upperBody, { scaleY: 1.07, y: -12 * u, duration: 0.55, ease: "power2.out" })
            .to(leftArm, { rotation: 152, duration: 0.55, ease: "power2.out" }, "<")
            .to(rightArm, { rotation: -152, duration: 0.55, ease: "power2.out" }, "<")
            .to(head, { y: -8 * u, rotation: -6, duration: 0.55 }, "<")
            .to(upperBody, { rotation: 4, duration: 0.35, yoyo: true, repeat: 1, ease: "sine.inOut" })
            .to([upperBody, head, leftArm, rightArm], {
              y: 0,
              rotation: 0,
              scaleY: 1,
              duration: 0.5,
              ease: "elastic.out(1, 0.55)"
            });
        } else if (r < 0.86) {
          this.wiggleAntenna();
          this.say(this.pickRandomQuip(), 4200);
        } else {
          gsap
            .timeline()
            .to(upperBody, { rotation: -6, x: -10 * u, duration: 0.4, ease: "sine.inOut" })
            .to(head, { rotation: 8, duration: 0.4 }, "<0.08")
            .to([upperBody, head], { rotation: 0, x: 0, duration: 0.5, delay: 0.5, ease: "sine.inOut" });
        }
      }
      this.scheduleFidget();
    }, delay);
  }

  autoGroupSvg(svgEl) {
    const vbHeight = svgEl.viewBox?.baseVal?.height || 1024;
    this.u = vbHeight / 1024;

    const svgRect = svgEl.getBoundingClientRect();
    const side = Math.min(svgRect.width, svgRect.height);
    const originX = svgRect.left + (svgRect.width - side) / 2;
    const originY = svgRect.top + (svgRect.height - side) / 2;

    const shapes = Array.from(
      svgEl.querySelectorAll("path, rect, circle, ellipse, polygon, polyline")
    ).filter((el) => !el.closest("defs, clipPath, mask, symbol"));

    const parent = shapes[0]?.parentElement || svgEl;

    let invCtm = null;
    try {
      const ctm = parent.getScreenCTM();
      if (ctm) invCtm = ctm.inverse();
    } catch {
      invCtm = null;
    }

    const screenToLocal = (sx, sy) => {
      if (invCtm && typeof svgEl.createSVGPoint === "function") {
        const pt = svgEl.createSVGPoint();
        pt.x = sx;
        pt.y = sy;
        const res = pt.matrixTransform(invCtm);
        return { x: res.x, y: res.y };
      }
      const vb = svgEl.viewBox.baseVal;
      return {
        x: ((sx - originX) / side) * vb.width + vb.x,
        y: ((sy - originY) / side) * vb.height + vb.y
      };
    };

    const makeGroup = (id) => {
      const g = document.createElementNS(SVG_NS, "g");
      g.setAttribute("id", id);
      return g;
    };

    const gShadowWrap = makeGroup("bb-shadow");
    const gRobot = makeGroup("bb-robot");
    const gLeftLeg = makeGroup("bb-left-leg");
    const gRightLeg = makeGroup("bb-right-leg");
    const gPelvis = makeGroup("bb-pelvis");
    const gUpperBody = makeGroup("bb-upper-body");
    const gTorso = makeGroup("bb-torso");
    const gHead = makeGroup("bb-head");
    const gAntenna = makeGroup("bb-antenna");
    const gSantaHat = makeGroup("bb-santa-hat");
    const gSantaBeard = makeGroup("bb-santa-beard");
    const gSantaSuit = makeGroup("bb-santa-suit");
    const gHalloweenHat = makeGroup("bb-halloween-hat");
    const gSummerGlasses = makeGroup("bb-summer-glasses");
    const gPartyHat = makeGroup("bb-party-hat");
    const gSweatband = makeGroup("bb-sweatband");
    const gTagProp = makeGroup("bb-tag-prop");
    const gBroom = makeGroup("bb-broom");
    const gEyesWrap = makeGroup("bb-eyes-wrap");
    const gEyes = makeGroup("bb-eyes");
    const gFaceFx = makeGroup("bb-face-fx");
    const gLeftArm = makeGroup("bb-left-arm");
    const gRightArm = makeGroup("bb-right-arm");

    const gCoffee = makeGroup("bb-prop-coffee");
    const gBeer = makeGroup("bb-prop-beer");
    const gSpill = makeGroup("bb-prop-spill");

    gEyesWrap.appendChild(gEyes);
    gEyesWrap.appendChild(gFaceFx);

    gUpperBody.appendChild(gTorso);
    gUpperBody.appendChild(gLeftArm);
    gUpperBody.appendChild(gRightArm);
    gUpperBody.appendChild(gHead);

    gRobot.appendChild(gLeftLeg);
    gRobot.appendChild(gRightLeg);
    gRobot.appendChild(gPelvis);
    gRobot.appendChild(gUpperBody);

    const headCandidates = [];
    const bodyCandidates = [];
    let headMinX = 1, headMaxX = 0, headMinY = 1, headMaxY = 0;
    let robotScreenMinX = Infinity, robotScreenMaxX = -Infinity, robotScreenMaxY = -Infinity;

    shapes.forEach((el) => {
      const r = el.getBoundingClientRect();
      if (!r || (r.width === 0 && r.height === 0)) return;

      const nx = (r.left + r.width / 2 - originX) / side;
      const ny = (r.top + r.height / 2 - originY) / side;
      const nw = r.width / side;
      const nh = r.height / side;
      const fill = (el.getAttribute("fill") || "").toLowerCase();

      if ((nw > 0.80 && nh > 0.80) || (fill === "#171a21" && nw > 0.55 && nh > 0.55)) {
        el.remove();
        return;
      }
      if (nx < 0.22 && ny < 0.22 && nw < 0.35 && nh < 0.35) {
        el.remove();
        return;
      }
      if (nx >= 0.195 && nx < 0.332 && ny > 0.70) {
        el.remove();
        return;
      }

      if (nx < 0.195 && ny > 0.68) {
        gCoffee.appendChild(el);
      } else if (nx >= 0.332 && nx < 0.415 && ny > 0.64) {
        gBeer.appendChild(el);
      } else if (nx > 0.72 && ny > 0.75) {
        gSpill.appendChild(el);
      } else {
        if (r.left < robotScreenMinX) robotScreenMinX = r.left;
        if (r.right > robotScreenMaxX) robotScreenMaxX = r.right;
        if (r.bottom > robotScreenMaxY) robotScreenMaxY = r.bottom;

        if (ny < 0.425) {
          headCandidates.push({ el, r, nx, ny, nw, nh, fill });
          const leftEdge = (r.left - originX) / side;
          const rightEdge = (r.right - originX) / side;
          const topEdge = (r.top - originY) / side;
          const botEdge = (r.bottom - originY) / side;
          if (leftEdge < headMinX) headMinX = leftEdge;
          if (rightEdge > headMaxX) headMaxX = rightEdge;
          if (topEdge < headMinY) headMinY = topEdge;
          if (botEdge > headMaxY) headMaxY = botEdge;
        } else {
          bodyCandidates.push({ el, r, nx, ny, nw });
        }
      }
    });

    const robotCenterX = headMaxX > headMinX ? (headMinX + headMaxX) / 2 : 0.55;
    const headSpanY = Math.max(0.01, headMaxY - headMinY);

    const helmetEls = [];
    const eyeEls = [];
    const antennaEls = [];
    let eyeMinL = Infinity, eyeMaxR = -Infinity, eyeMinT = Infinity, eyeMaxB = -Infinity;
    let helmL = Infinity, helmR = -Infinity, helmT = Infinity, helmB = -Infinity;
    let headMetrics = null;

    headCandidates.forEach(({ el, r, nx, ny, nw, nh, fill }) => {
      const relY = (ny - headMinY) / headSpanY;
      const rgb = this.parseFillRgb(fill);
      const isCyanEye = rgb && rgb.g > 115 && rgb.b > 135 && rgb.r < 120;
      const isEyeGlint =
        rgb &&
        rgb.r > 180 &&
        rgb.g > 180 &&
        rgb.b > 180 &&
        nw < 0.032 &&
        nh < 0.032 &&
        relY > 0.44 &&
        relY < 0.78 &&
        Math.abs(nx - robotCenterX) < 0.08;

      if (relY < 0.27 && nw < 0.09) {
        antennaEls.push(el);
      } else if (isCyanEye || isEyeGlint) {
        eyeEls.push(el);
        if (r.left < eyeMinL) eyeMinL = r.left;
        if (r.right > eyeMaxR) eyeMaxR = r.right;
        if (r.top < eyeMinT) eyeMinT = r.top;
        if (r.bottom > eyeMaxB) eyeMaxB = r.bottom;
      } else {
        helmetEls.push(el);
        if (r.left < helmL) helmL = r.left;
        if (r.right > helmR) helmR = r.right;
        if (r.top < helmT) helmT = r.top;
        if (r.bottom > helmB) helmB = r.bottom;
      }
    });

    gHead.appendChild(gAntenna);
    antennaEls.forEach((el) => gAntenna.appendChild(el));
    helmetEls.forEach((el) => gHead.appendChild(el));
    gHead.appendChild(gEyesWrap);
    eyeEls.forEach((el) => gEyes.appendChild(el));

    let eyeMetrics = null;
    if (eyeMaxR > eyeMinL) {
      const p1 = screenToLocal(eyeMinL, eyeMinT);
      const p2 = screenToLocal(eyeMaxR, eyeMaxB);
      const spanX = Math.abs(p2.x - p1.x);
      const spanY = Math.abs(p2.y - p1.y);
      eyeMetrics = {
        cx: (p1.x + p2.x) / 2,
        cy: (p1.y + p2.y) / 2,
        sep: Math.max(18 * this.u, spanX * 0.34),
        r: Math.max(10 * this.u, spanY * 0.46)
      };
    }

    if (helmR > helmL && helmB > helmT) {
      const h1 = screenToLocal(helmL, helmT);
      const h2 = screenToLocal(helmR, helmB);
      const hx = (h1.x + h2.x) / 2;
      const hw = Math.abs(h2.x - h1.x);
      const hy = h1.y;
      const hatH = hw * 0.54;
      const brimH = hw * 0.14;

      this.setSvgMarkup(gSantaHat, `
        <path d="M ${hx - hw * 0.36} ${hy + brimH * 0.45}
                 C ${hx - hw * 0.22} ${hy - hatH * 0.92}, ${hx + hw * 0.25} ${hy - hatH * 0.96}, ${hx + hw * 0.5} ${hy - hatH * 0.18}
                 L ${hx + hw * 0.34} ${hy + brimH * 0.45} Z"
              fill="#dc2626" stroke="#991b1b" stroke-width="${Math.max(1.5, hw * 0.015)}"/>
        <rect x="${hx - hw * 0.41}" y="${hy - brimH * 0.25}" width="${hw * 0.82}" height="${brimH}" rx="${brimH * 0.5}"
              fill="#f8fafc" stroke="#cbd5e1" stroke-width="${Math.max(1.2, hw * 0.012)}"/>
        <circle cx="${hx + hw * 0.51}" cy="${hy - hatH * 0.16}" r="${hw * 0.1}"
                fill="#f8fafc" stroke="#cbd5e1" stroke-width="${Math.max(1.2, hw * 0.012)}"/>
      `);
      gSantaHat.style.display = this.isDecemberActive() ? "" : "none";
      gHead.appendChild(gSantaHat);

      const bx = eyeMetrics ? eyeMetrics.cx : hx;
      const headH = eyeMetrics
        ? Math.max(hw * 0.55, (eyeMetrics.cy - hy) * 1.92)
        : hw * 0.66;
      const by = hy + headH * 0.86;
      const bsw = Math.max(1.2, hw * 0.014);

      this.setSvgMarkup(gSantaBeard, `
        <path d="M ${bx - hw * 0.30} ${by}
                 Q ${bx - hw * 0.34} ${by + headH * 0.34}, ${bx - hw * 0.17} ${by + headH * 0.54}
                 Q ${bx} ${by + headH * 0.72}, ${bx + hw * 0.17} ${by + headH * 0.54}
                 Q ${bx + hw * 0.34} ${by + headH * 0.34}, ${bx + hw * 0.30} ${by}
                 Z"
              fill="#f8fafc" stroke="#cbd5e1" stroke-width="${bsw}"/>
        <path d="M ${bx} ${by - headH * 0.06}
                 C ${bx - hw * 0.10} ${by - headH * 0.18}, ${bx - hw * 0.25} ${by - headH * 0.06}, ${bx - hw * 0.29} ${by + headH * 0.12}
                 C ${bx - hw * 0.17} ${by + headH * 0.20}, ${bx - hw * 0.05} ${by + headH * 0.12}, ${bx} ${by + headH * 0.04}
                 C ${bx + hw * 0.05} ${by + headH * 0.12}, ${bx + hw * 0.17} ${by + headH * 0.20}, ${bx + hw * 0.29} ${by + headH * 0.12}
                 C ${bx + hw * 0.25} ${by - headH * 0.06}, ${bx + hw * 0.10} ${by - headH * 0.18}, ${bx} ${by - headH * 0.06} Z"
              fill="#ffffff" stroke="#cbd5e1" stroke-width="${bsw}"/>
      `);
      gSantaBeard.style.display = this.isDecemberActive() ? "" : "none";
      gHead.appendChild(gSantaBeard);

      this.setSvgMarkup(gHalloweenHat, `
        <ellipse cx="${hx}" cy="${hy + brimH * 0.25}" rx="${hw * 0.54}" ry="${brimH * 0.55}" fill="#1e1b4b" stroke="#312e81" stroke-width="${Math.max(1.2, hw * 0.012)}"/>
        <path d="M ${hx - hw * 0.30} ${hy + brimH * 0.15} L ${hx + hw * 0.05} ${hy - hatH * 1.15} L ${hx + hw * 0.32} ${hy + brimH * 0.15} Z" fill="#1e1b4b" stroke="#312e81" stroke-width="${Math.max(1.2, hw * 0.012)}"/>
        <rect x="${hx - hw * 0.27}" y="${hy - brimH * 0.55}" width="${hw * 0.54}" height="${brimH * 0.65}" rx="${brimH * 0.2}" fill="#f97316"/>
      `);
      gHalloweenHat.style.display = this.getActiveSeason() === "halloween" ? "" : "none";
      gHead.appendChild(gHalloweenHat);

      this.setSvgMarkup(gPartyHat, `
        <path d="M ${hx - hw * 0.26} ${hy + brimH * 0.25} L ${hx} ${hy - hatH * 1.05} L ${hx + hw * 0.26} ${hy + brimH * 0.25} Z" fill="#6366f1" stroke="#4338ca" stroke-width="${Math.max(1.2, hw * 0.012)}"/>
        <circle cx="${hx}" cy="${hy - hatH * 1.08}" r="${hw * 0.09}" fill="#facc15"/>
        <circle cx="${hx - hw * 0.08}" cy="${hy - hatH * 0.35}" r="${hw * 0.04}" fill="#f43f5e"/>
        <circle cx="${hx + hw * 0.09}" cy="${hy - hatH * 0.20}" r="${hw * 0.04}" fill="#38bdf8"/>
      `);
      gPartyHat.style.display = this.getActiveSeason() === "newyear" ? "" : "none";
      gHead.appendChild(gPartyHat);

      if (eyeMetrics) {
        const { cx, cy, sep, r } = eyeMetrics;
        const lw = r * 2.3;
        const lh = r * 1.55;
        this.setSvgMarkup(gSummerGlasses, `
          <rect x="${cx - sep - lw / 2}" y="${cy - lh / 2}" width="${lw}" height="${lh}" rx="${r * 0.4}" fill="#0f172a" stroke="#e2e8f0" stroke-width="${Math.max(1.5, r * 0.2)}"/>
          <rect x="${cx + sep - lw / 2}" y="${cy - lh / 2}" width="${lw}" height="${lh}" rx="${r * 0.4}" fill="#0f172a" stroke="#e2e8f0" stroke-width="${Math.max(1.5, r * 0.2)}"/>
          <line x1="${cx - sep + lw / 2}" y1="${cy - lh * 0.15}" x2="${cx + sep - lw / 2}" y2="${cy - lh * 0.15}" stroke="#e2e8f0" stroke-width="${Math.max(2, r * 0.25)}"/>
          <line x1="${cx - sep - lw * 0.25}" y1="${cy + lh * 0.2}" x2="${cx - sep + lw * 0.1}" y2="${cy - lh * 0.25}" stroke="rgba(255,255,255,0.45)" stroke-width="${Math.max(1.5, r * 0.18)}" stroke-linecap="round"/>
          <line x1="${cx + sep - lw * 0.25}" y1="${cy + lh * 0.2}" x2="${cx + sep + lw * 0.1}" y2="${cy - lh * 0.25}" stroke="rgba(255,255,255,0.45)" stroke-width="${Math.max(1.5, r * 0.18)}" stroke-linecap="round"/>
        `);
        gSummerGlasses.style.display = this.getActiveSeason() === "summer" ? "" : "none";
        gHead.appendChild(gSummerGlasses);
      }

      headMetrics = { hx, hy, hw, hatH, brimH };

      // Fast-typing sweatband
      this.setSvgMarkup(gSweatband, `
        <rect x="${hx - hw * 0.37}" y="${hy + brimH * 0.45}" width="${hw * 0.74}" height="${brimH * 0.72}" rx="${brimH * 0.3}" fill="#ef4444" stroke="#991b1b" stroke-width="${Math.max(1.2, hw * 0.012)}"/>
        <rect x="${hx - hw * 0.36}" y="${hy + brimH * 0.72}" width="${hw * 0.72}" height="${brimH * 0.18}" fill="#f8fafc"/>
      `);
      gSweatband.style.display = "none";
      gHead.appendChild(gSweatband);

      gTagProp.style.display = "none";
      gHead.appendChild(gTagProp);
    }

    const armThreshold = 0.096;
    let torsoL = Infinity, torsoR = -Infinity, torsoT = Infinity, torsoB = -Infinity;

    bodyCandidates.forEach(({ el, r, nx, ny, nw }) => {
      if (ny >= 0.42 && ny <= 0.73 && nx < robotCenterX - armThreshold) {
        gLeftArm.appendChild(el);
      } else if (ny >= 0.42 && ny <= 0.73 && nx > robotCenterX + armThreshold) {
        gRightArm.appendChild(el);
      } else if (ny > 0.65 && nw < 0.145 && nx < robotCenterX - 0.015) {
        gLeftLeg.appendChild(el);
      } else if (ny > 0.65 && nw < 0.145 && nx > robotCenterX + 0.015) {
        gRightLeg.appendChild(el);
      } else if (ny >= 0.615 && ny <= 0.69) {
        gPelvis.appendChild(el);
      } else {
        gTorso.appendChild(el);
        if (ny < 0.65) {
          if (r.left < torsoL) torsoL = r.left;
          if (r.right > torsoR) torsoR = r.right;
          if (r.top < torsoT) torsoT = r.top;
          if (r.bottom > torsoB) torsoB = r.bottom;
        }
      }
    });

    if (torsoR > torsoL && torsoB > torsoT) {
      const t1 = screenToLocal(torsoL, torsoT);
      const t2 = screenToLocal(torsoR, torsoB);
      const tx = t1.x;
      const ty = t1.y;
      const tw = Math.abs(t2.x - t1.x);
      const th = Math.abs(t2.y - t1.y);
      const tsw = Math.max(1.2, tw * 0.015);

      this.setSvgMarkup(gSantaSuit, `
        <rect x="${tx + tw * 0.02}" y="${ty + th * 0.02}" width="${tw * 0.96}" height="${th * 0.94}" rx="${tw * 0.16}"
              fill="#dc2626" stroke="#991b1b" stroke-width="${tsw}"/>
        <rect x="${tx + tw * 0.43}" y="${ty + th * 0.02}" width="${tw * 0.14}" height="${th * 0.92}" rx="${tw * 0.04}"
              fill="#f8fafc"/>
        <rect x="${tx - tw * 0.02}" y="${ty + th * 0.82}" width="${tw * 1.04}" height="${th * 0.18}" rx="${th * 0.09}"
              fill="#f8fafc" stroke="#cbd5e1" stroke-width="${tsw * 0.85}"/>
        <rect x="${tx}" y="${ty + th * 0.60}" width="${tw}" height="${th * 0.18}" rx="${th * 0.04}"
              fill="#1e293b"/>
        <rect x="${tx + tw * 0.37}" y="${ty + th * 0.57}" width="${tw * 0.26}" height="${th * 0.24}" rx="${th * 0.05}"
              fill="none" stroke="#facc15" stroke-width="${Math.max(2, tw * 0.048)}"/>
      `);
      gSantaSuit.style.display = this.isDecemberActive() ? "" : "none";
      gTorso.appendChild(gSantaSuit);
    }

    if (robotScreenMaxX > robotScreenMinX && robotScreenMaxY > 0) {
      const sLeft = screenToLocal(robotScreenMinX, robotScreenMaxY);
      const sRight = screenToLocal(robotScreenMaxX, robotScreenMaxY);
      const shadowW = Math.abs(sRight.x - sLeft.x);
      const ellipse = document.createElementNS(SVG_NS, "ellipse");
      ellipse.setAttribute("cx", String((sLeft.x + sRight.x) / 2));
      ellipse.setAttribute("cy", String(sLeft.y + 6 * this.u));
      ellipse.setAttribute("rx", String(shadowW * 0.34));
      ellipse.setAttribute("ry", String(Math.max(10 * this.u, shadowW * 0.065)));
      ellipse.setAttribute("fill", "#000000");
      gShadowWrap.appendChild(ellipse);
    }

    if (robotScreenMaxX > robotScreenMinX && robotScreenMaxY > 0) {
      const bPt = screenToLocal(robotScreenMaxX, robotScreenMaxY);
      const bx = bPt.x - 10 * this.u;
      const by = bPt.y - 10 * this.u;
      this.setSvgMarkup(gBroom, `
        <line x1="${bx - 35 * this.u}" y1="${by - 210 * this.u}" x2="${bx + 20 * this.u}" y2="${by - 30 * this.u}" stroke="#a16207" stroke-width="${14 * this.u}" stroke-linecap="round"/>
        <path d="M ${bx - 18 * this.u} ${by - 35 * this.u} L ${bx + 58 * this.u} ${by - 35 * this.u} L ${bx + 74 * this.u} ${by + 16 * this.u} L ${bx - 30 * this.u} ${by + 16 * this.u} Z" fill="#eab308" stroke="#a16207" stroke-width="${5 * this.u}"/>
      `);
      gBroom.style.display = "none";
      gRobot.appendChild(gBroom);
      gsap.set(gBroom, { transformOrigin: "50% 10%" });
    }
    parent.appendChild(gShadowWrap);
    parent.appendChild(gRobot);
    parent.appendChild(gCoffee);
    parent.appendChild(gBeer);
    parent.appendChild(gSpill);

    gsap.set(gShadowWrap, { transformOrigin: "50% 50%", opacity: 0.42 });
    gsap.set(gRobot, { transformOrigin: "50% 100%" });
    gsap.set(gUpperBody, { transformOrigin: "50% 95%" });
    gsap.set(gHead, { transformOrigin: "50% 90%" });
    gsap.set(gAntenna, { transformOrigin: "50% 100%" });
    gsap.set(gEyesWrap, { transformOrigin: "50% 50%" });
    gsap.set(gLeftArm, { transformOrigin: "75% 12%" });
    gsap.set(gRightArm, { transformOrigin: "25% 12%" });
    gsap.set(gLeftLeg, { transformOrigin: "55% 10%" });
    gsap.set(gRightLeg, { transformOrigin: "45% 10%" });
    gsap.set([gCoffee, gBeer, gSpill], {
      transformOrigin: "50% 100%",
      autoAlpha: 0,
      scale: 0.6
    });

    return {
      shadow: gShadowWrap,
      robot: gRobot,
      upperBody: gUpperBody,
      pelvis: gPelvis,
      torso: gTorso,
      head: gHead,
      antenna: gAntenna,
      santaHat: gSantaHat,
      santaBeard: gSantaBeard,
      santaSuit: gSantaSuit,
      halloweenHat: gHalloweenHat,
      summerGlasses: gSummerGlasses,
      partyHat: gPartyHat,
      sweatband: gSweatband,
      tagProp: gTagProp,
      broom: gBroom,
      headMetrics,
      eyesWrap: gEyesWrap,
      eyes: gEyes,
      faceFx: gFaceFx,
      eyeMetrics,
      leftArm: gLeftArm,
      rightArm: gRightArm,
      leftLeg: gLeftLeg,
      rightLeg: gRightLeg,
      props: {
        coffee: gCoffee,
        beer: gBeer,
        spill: gSpill
      }
    };
  }

  spawnFloaters(symbols, count = 1, color = "#38bdf8") {
    const card = this.containerEl.querySelector("#bb-card");
    if (!card) return;
    const cardW = card.clientWidth || 240;
    const cardH = card.clientHeight || 320;

    for (let i = 0; i < count; i++) {
      const el = document.createElement("div");
      el.className = "bunker-bot-floater";
      el.textContent = symbols[Math.floor(Math.random() * symbols.length)];
      el.style.color = color;
      el.style.left = `${cardW * (0.38 + Math.random() * 0.28)}px`;
      el.style.top = `${cardH * (0.44 + Math.random() * 0.14)}px`;
      card.appendChild(el);

      gsap
        .timeline({ onComplete: () => el.remove() })
        .fromTo(
          el,
          { opacity: 0, scale: 0.4, y: 0, x: 0 },
          { opacity: 1, scale: 1.05, y: -24, duration: 0.35, delay: i * 0.12, ease: "power2.out" }
        )
        .to(el, {
          y: -95 - Math.random() * 35,
          x: (Math.random() - 0.5) * 48,
          rotation: (Math.random() - 0.5) * 28,
          opacity: 0,
          duration: 1.3 + Math.random() * 0.4,
          ease: "power1.out"
        });
    }
  }

  spawnConfetti() {
    const card = this.containerEl.querySelector("#bb-card");
    if (!card) return;
    const colors = ["#10b981", "#f59e0b", "#38bdf8", "#ef4444", "#a855f7", "#facc15"];
    const cardW = card.clientWidth || 240;
    const cardH = card.clientHeight || 320;

    for (let i = 0; i < 28; i++) {
      const el = document.createElement("div");
      el.className = "bunker-bot-confetti";
      el.style.background = colors[i % colors.length];
      el.style.left = `${cardW * 0.5}px`;
      el.style.top = `${cardH * 0.55}px`;
      card.appendChild(el);

      const angle = (Math.random() * Math.PI * 1.2) + Math.PI * 0.9;
      const dist = 60 + Math.random() * 115;
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist - 40;

      gsap
        .timeline({ onComplete: () => el.remove() })
        .to(el, {
          x: dx,
          y: dy,
          rotation: Math.random() * 360,
          duration: 0.45 + Math.random() * 0.25,
          ease: "power2.out"
        })
        .to(el, {
          y: `+=${140 + Math.random() * 80}`,
          x: `+=${(Math.random() - 0.5) * 40}`,
          rotation: `+=${240 + Math.random() * 300}`,
          opacity: 0,
          duration: 0.9 + Math.random() * 0.5,
          ease: "power1.in"
        });
    }
  }

  setText(headline, subline) {
    const h = this.containerEl.querySelector("#bb-headline");
    const s = this.containerEl.querySelector("#bb-subline");
    if (h) h.textContent = headline;
    if (s) s.textContent = subline;
  }

  showOnlyProp(propName) {
    Object.entries(this.parts.props).forEach(([key, el]) => {
      if (key === propName) {
        gsap.to(el, {
          autoAlpha: 1,
          scale: 1,
          rotation: 0,
          x: 0,
          y: 0,
          duration: 0.4,
          ease: "back.out(1.8)"
        });
      } else {
        gsap.to(el, { autoAlpha: 0, scale: 0.6, duration: 0.25, ease: "power2.in" });
      }
    });
  }

  resetPose() {
    clearInterval(this.particleTimer);
    this.particleTimer = null;

    if (this.activeTl) {
      this.activeTl.kill();
      this.activeTl = null;
    }

    const { robot, upperBody, head, eyesWrap, antenna, leftArm, rightArm, leftLeg, rightLeg, props } = this.parts;
    const all = [robot, upperBody, head, eyesWrap, antenna, leftArm, rightArm, leftLeg, rightLeg, ...Object.values(props)];
    gsap.killTweensOf(all);
    this.setMood("normal");
    if (this.parts.broom) this.parts.broom.style.display = "none";

    gsap.to(robot, { x: 0, y: 0, rotation: 0, skewX: 0, scaleX: 1, scaleY: 1, duration: 0.25 });
    gsap.to(upperBody, { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, duration: 0.25 });
    gsap.to(head, { x: 0, y: 0, rotation: 0, duration: 0.25 });
    gsap.to(antenna, { rotation: 0, duration: 0.25 });
    gsap.to(eyesWrap, { x: 0, y: 0, scaleX: 1, scaleY: 1, duration: 0.2 });
    gsap.to([leftArm, rightArm, leftLeg, rightLeg], { x: 0, y: 0, rotation: 0, scaleY: 1, duration: 0.25 });
  }

  playScene(scene, customHeadline = null, customSubline = null) {
    if (!this.parts) return;
    const u = this.u;
    const { robot, upperBody, head, eyesWrap, antenna, leftArm, rightArm, leftLeg, rightLeg, props } = this.parts;

    this.currentScene = scene;
    this.resetPose();

    if (scene === "coffee") {
      this.setText(customHeadline || "Coffee first.", customSubline || "He's a robot. Brewing a strong pot.");
      this.showOnlyProp("coffee");
      this.activeTl = gsap.timeline({ repeat: -1, yoyo: true });
      this.activeTl
        .to(upperBody, { y: -12 * u, scaleY: 1.025, rotation: 1.8, duration: 1.7, ease: "sine.inOut" }, 0)
        .to(head, { rotation: -2.5, y: -4 * u, duration: 1.7, ease: "sine.inOut" }, 0.12)
        .to(antenna, { rotation: 7, duration: 1.7, ease: "sine.inOut" }, 0.22)
        .to(leftArm, { rotation: 14, duration: 1.7, ease: "sine.inOut" }, 0.15)
        .to(rightArm, { rotation: -9, duration: 1.7, ease: "sine.inOut" }, 0.18);
    }

    else if (scene === "focus") {
      this.setText("Deep focus.", "Zero distractions until the bell rings.");
      this.showOnlyProp("coffee");
      this.setMood("squint");
      this.activeTl = gsap.timeline({ repeat: -1, yoyo: true });
      this.activeTl
        .to(upperBody, { y: -7 * u, rotation: 1, duration: 2.0, ease: "sine.inOut" }, 0)
        .to(head, { y: 4 * u, rotation: 2, duration: 2.0, ease: "sine.inOut" }, 0.15)
        .to(leftArm, { rotation: 18, duration: 2.0, ease: "sine.inOut" }, 0.1)
        .to(rightArm, { rotation: -18, duration: 2.0, ease: "sine.inOut" }, 0.1);
    }

    else if (scene === "wifi") {
      this.setText(customHeadline || "No Wi-Fi?!", customSubline || "Yours works fine. His doesn't.");
      this.showOnlyProp(null);
      this.setMood("angry");
      this.sound.play("wifi");
      this.spawnFloaters(["⚠", "📡"], 2, "#ef4444");
      this.particleTimer = setInterval(() => {
        this.spawnFloaters(["⚠", "✕"], 1, "#ef4444");
      }, 1500);

      this.activeTl = gsap.timeline({ repeat: -1 });
      this.activeTl
        .to(robot, { x: -10 * u, duration: 0.08, repeat: 5, yoyo: true })
        .to(antenna, { rotation: -35, duration: 0.12 }, 0)
        .to(antenna, { rotation: 35, duration: 0.14, repeat: 3, yoyo: true })
        .to(leftArm, { rotation: 110, duration: 0.25 }, 0.1)
        .to(rightArm, { rotation: -110, duration: 0.25 }, 0.1)
        .to([leftArm, rightArm, antenna, robot], { x: 0, rotation: 0, duration: 0.5, delay: 0.6 });
    }

    else if (scene === "vibe") {
      this.setText(customHeadline || "Good groove!", customSubline || "Bobbing along to the music.");
      this.showOnlyProp(null);
      this.setMood("happy");
      this.spawnFloaters(["♪", "♫"], 2, "#a855f7");
      this.particleTimer = setInterval(() => {
        this.spawnFloaters(["♪", "♫", "♬"], 1, "#a855f7");
      }, 900);

      this.activeTl = gsap.timeline({ repeat: -1 });
      this.activeTl
        .to(robot, { x: -24 * u, y: 12 * u, duration: 0.26, ease: "power2.in" })
        .to(upperBody, { rotation: -8, scaleY: 0.94, duration: 0.26, ease: "power2.in" }, "<")
        .to(head, { y: 12 * u, rotation: -10, duration: 0.26 }, "<0.04")
        .to(leftLeg, { rotation: -16, duration: 0.26 }, "<")
        .to(rightLeg, { rotation: 12, duration: 0.26 }, "<")
        .to(leftArm, { rotation: 72, duration: 0.26, ease: "power2.out" }, "<")
        .to(rightArm, { rotation: -15, duration: 0.26, ease: "power2.out" }, "<")
        .to(antenna, { rotation: -20, duration: 0.26 }, "<0.06")
        .to(robot, { x: 0, y: -18 * u, duration: 0.22, ease: "power2.out" })
        .to(upperBody, { rotation: 0, scaleY: 1.04, duration: 0.22 }, "<")
        .to([leftLeg, rightLeg, head], { rotation: 0, y: 0, duration: 0.22 }, "<")
        .to(robot, { x: 24 * u, y: 12 * u, duration: 0.26, ease: "power2.in" })
        .to(upperBody, { rotation: 8, scaleY: 0.94, duration: 0.26, ease: "power2.in" }, "<")
        .to(head, { y: 12 * u, rotation: 10, duration: 0.26 }, "<0.04")
        .to(leftLeg, { rotation: -12, duration: 0.26 }, "<")
        .to(rightLeg, { rotation: 16, duration: 0.26 }, "<")
        .to(leftArm, { rotation: 15, duration: 0.26, ease: "power2.out" }, "<")
        .to(rightArm, { rotation: -72, duration: 0.26, ease: "power2.out" }, "<")
        .to(antenna, { rotation: 20, duration: 0.26 }, "<0.06")
        .to(robot, { x: 0, y: -18 * u, duration: 0.22, ease: "power2.out" })
        .to(upperBody, { rotation: 0, scaleY: 1.04, duration: 0.22 }, "<")
        .to([leftLeg, rightLeg, head], { rotation: 0, y: 0, duration: 0.22 }, "<");
    }

    else if (scene === "workout") {
      this.setText("Leg day!", "Getting those daily squats in.");
      this.showOnlyProp(null);
      this.setMood("squint");

      this.activeTl = gsap.timeline({
        onComplete: () => this.returnToBaseScene()
      });

      for (let rep = 1; rep <= 3; rep++) {
        this.activeTl
          .to(robot, { y: 55 * u, scaleY: 0.84, scaleX: 1.1, duration: 0.42, ease: "power2.inOut" })
          .to(leftLeg, { rotation: 22, duration: 0.42, ease: "power2.inOut" }, "<")
          .to(rightLeg, { rotation: -22, duration: 0.42, ease: "power2.inOut" }, "<")
          .to(leftArm, { rotation: 78, duration: 0.42, ease: "power2.out" }, "<")
          .to(rightArm, { rotation: -78, duration: 0.42, ease: "power2.out" }, "<")
          .to(upperBody, { y: 12 * u, duration: 0.42 }, "<")
          .call(() => {
            if (rep >= 2) this.spawnFloaters(["💧"], 1, "#38bdf8");
            this.say(rep === 3 ? "Last rep... ugh!" : `Rep ${rep}!`, 900);
          })
          .to(robot, { y: 0, scaleY: 1.03, scaleX: 0.98, duration: 0.36, ease: "power2.out" })
          .to([leftLeg, rightLeg, leftArm, rightArm], { rotation: 0, duration: 0.36, ease: "power2.out" }, "<")
          .to(upperBody, { y: 0, duration: 0.36 }, "<");
      }

      this.activeTl
        .call(() => {
          this.sound.play("chirp");
          this.setMood("happy");
          this.say("Pure iron chassis.", 2400);
          this.wiggleAntenna();
        })
        .to(robot, { scaleY: 1, scaleX: 1, duration: 0.2 })
        .to(leftArm, { rotation: 118, duration: 0.28, ease: "back.out(2)" }, "<")
        .to(rightArm, { rotation: -118, duration: 0.28, ease: "back.out(2)" }, "<")
        .to(upperBody, { y: -10 * u, duration: 0.28 }, "<")
        .to({}, { duration: 1.2 });
    }

    else if (scene === "inspect") {
      this.setText("Whatcha writing?", "Inspecting your notes up close.");
      this.showOnlyProp(null);
      this.setMood("squint");

      this.activeTl = gsap.timeline({
        onComplete: () => this.returnToBaseScene()
      });

      this.activeTl
        .to(robot, { scaleX: 1.48, scaleY: 1.48, y: 120 * u, duration: 0.55, ease: "back.out(1.2)" })
        .to(upperBody, { rotation: 5, duration: 0.55 }, "<")
        .call(() => this.say("Hmm... interesting notes.", 2200))
        .to(eyesWrap, { x: -22 * u, duration: 0.3, ease: "power2.out" })
        .to(head, { rotation: -12, duration: 0.35 }, "<0.05")
        .to(eyesWrap, { x: 22 * u, duration: 0.35, delay: 0.6, ease: "power2.inOut" })
        .to(head, { rotation: 12, duration: 0.4 }, "<0.05")
        .to(rightArm, { rotation: -85, duration: 0.22, delay: 0.3 })
        .to(rightArm, { rotation: -70, duration: 0.1, repeat: 3, yoyo: true })
        .call(() => {
          this.sound.play("chirp");
          this.setMood("happy");
          this.say("Carry on!", 1800);
        })
        .to(robot, { scaleX: 1, scaleY: 1, y: 0, duration: 0.5, delay: 0.5, ease: "power2.inOut" })
        .to([upperBody, head, rightArm, eyesWrap], { x: 0, rotation: 0, duration: 0.45 }, "<");
    }

    else if (scene === "sneeze") {
      this.setText("Ah... ah...", "Incoming dust particle!");
      this.showOnlyProp(null);
      this.setMood("squint");

      this.activeTl = gsap.timeline({
        onComplete: () => this.returnToBaseScene()
      });

      this.activeTl
        .call(() => this.say("Ah... ahhh...", 1400))
        .to(upperBody, { y: -26 * u, rotation: -12, scaleY: 1.07, duration: 0.75, ease: "power1.in" })
        .to(head, { rotation: -18, y: -10 * u, duration: 0.75 }, "<")
        .to(leftArm, { rotation: 45, duration: 0.75 }, "<")
        .to(rightArm, { rotation: -45, duration: 0.75 }, "<")
        .to(head, { x: 6 * u, duration: 0.05, repeat: 9, yoyo: true })
        .call(() => {
          this.sound.play("sneeze");
          this.setMood("shocked");
          this.setText("ACHOO!!", "Excuse me. Dusty circuits.");
          this.say("ACHOO!!", 1800);
          this.spawnFloaters(["💨", "💦"], 3, "#e2e8f0");
        })
        .to(robot, { x: -46 * u, y: -35 * u, rotation: -14, duration: 0.13, ease: "power3.out" })
        .to(upperBody, { y: 18 * u, rotation: 22, scaleY: 0.9, duration: 0.13 }, "<")
        .to(head, { rotation: 26, x: 0, y: 14 * u, duration: 0.13 }, "<")
        .to(antenna, { rotation: 48, duration: 0.13 }, "<")
        .to(leftArm, { rotation: 135, duration: 0.13 }, "<")
        .to(rightArm, { rotation: -135, duration: 0.13 }, "<")
        .to(robot, { x: -20 * u, y: 0, rotation: 0, duration: 0.25, ease: "bounce.out" })
        .to(antenna, { rotation: 0, duration: 0.85, ease: "elastic.out(1.4, 0.22)" }, "<")
        .to([robot, upperBody, head, leftArm, rightArm], {
          x: 0,
          y: 0,
          rotation: 0,
          scaleY: 1,
          duration: 0.6,
          delay: 0.4,
          ease: "power2.out"
        })
        .call(() => {
          this.setMood("happy");
          this.say("Sorry about that.", 1800);
        })
        .to({}, { duration: 1.0 });
    }

    else if (scene === "glitch") {
      this.setText("ERR_404_CAFFEINE", "Rebooting personality core...");
      this.showOnlyProp(null);
      this.setMood("glitch");
      this.sound.play("glitch");
      this.say("BZZZT—010010—ERR!", 1800);
      this.spawnFloaters(["⚡", "0", "1"], 4, "#facc15");

      this.activeTl = gsap.timeline({
        onComplete: () => this.returnToBaseScene()
      });

      this.activeTl
        .to(robot, { x: 18 * u, skewX: 12, duration: 0.05 })
        .to(head, { rotation: 28, x: -20 * u, duration: 0.05 }, "<")
        .to(robot, { x: -22 * u, skewX: -14, duration: 0.05 })
        .to(head, { rotation: -24, x: 18 * u, duration: 0.05 }, "<")
        .to(leftArm, { rotation: 110, duration: 0.05 }, "<")
        .to(robot, { x: 12 * u, skewX: 8, duration: 0.05, repeat: 4, yoyo: true })
        .to(robot, { x: 0, skewX: 0, duration: 0.08 })
        .to(head, { rotation: 16, x: 0, duration: 0.12 })
        .to(rightArm, { rotation: -145, duration: 0.18, ease: "power2.in" })
        .call(() => {
          this.sound.play("bonk");
          this.setMood("happy");
          this.setText("Fixed it!", "Good old percussive maintenance.");
          this.say("Ah, much better!", 2200);
          this.wiggleAntenna();
        })
        .to(head, { rotation: -14, duration: 0.08 })
        .to(head, { rotation: 0, duration: 0.5, ease: "elastic.out(1.2, 0.4)" })
        .to([leftArm, rightArm], { rotation: 0, duration: 0.4, ease: "power2.out" }, "<")
        .to({}, { duration: 1.1 });
    }

    else if (scene === "faceplant") {
      this.setText("BONK!!", "Tripped straight into the glass.");
      this.showOnlyProp(null);
      const card = this.containerEl.querySelector("#bb-card");

      this.activeTl = gsap.timeline({
        onComplete: () => {
          if (card) gsap.set(card, { x: 0, y: 0 });
          this.returnToBaseScene();
        }
      });

      this.activeTl
        .call(() => {
          this.setMood("shocked");
          this.say("Whoa—WHOA!!", 1000);
        })
        .to(leftLeg, { rotation: -26, duration: 0.14 })
        .to(rightLeg, { rotation: 28, duration: 0.14 }, "<")
        .to(leftArm, { rotation: 130, duration: 0.16 }, "<")
        .to(rightArm, { rotation: -130, duration: 0.16 }, "<")
        .to(robot, { y: -28 * u, rotation: 8, duration: 0.14, ease: "power1.out" }, "<")
        .to(robot, {
          scaleX: 2.08,
          scaleY: 1.78,
          y: 235 * u,
          rotation: -4,
          duration: 0.18,
          ease: "power3.in"
        })
        .call(() => {
          this.sound.play("bonk");
          this.setMood("dizzy");
          this.say("Oof... clean glass though.", 2600);
          this.spawnFloaters(["💥", "💫"], 3, "#f59e0b");
          if (card) {
            gsap.fromTo(
              card,
              { x: -7, y: 5 },
              { x: 0, y: 0, duration: 0.05, repeat: 5, yoyo: true, clearProps: "x,y" }
            );
          }
        })
        .to(robot, { scaleX: 1.92, scaleY: 1.95, duration: 0.25, ease: "power2.out" })
        .to(leftArm, { rotation: 158, duration: 0.25 }, "<")
        .to(rightArm, { rotation: -158, duration: 0.25 }, "<")
        .to(robot, { y: 310 * u, rotation: -7, duration: 0.65, ease: "power1.inOut" })
        .to(robot, { y: 365 * u, rotation: -2, duration: 0.55, ease: "power1.in" })
        .to(robot, { scaleX: 1, scaleY: 1, y: 0, rotation: 0, duration: 0.45, ease: "bounce.out" })
        .to([leftArm, rightArm, leftLeg, rightLeg], { rotation: 0, duration: 0.4, ease: "power2.out" }, "<")
        .to(head, { rotation: -18, duration: 0.07 })
        .to(head, { rotation: 18, duration: 0.07, repeat: 3, yoyo: true })
        .to(head, { rotation: 0, duration: 0.2 })
        .call(() => this.wiggleAntenna())
        .to({}, { duration: 0.5 });
    }

    else if (scene === "tumble") {
      this.setText("INCOMING!!", "Dropped in from orbit.");
      this.showOnlyProp(null);
      const card = this.containerEl.querySelector("#bb-card");

      gsap.set(robot, { x: -50 * u, y: -640 * u, rotation: -150, scaleX: 1, scaleY: 1 });
      gsap.set(leftArm, { rotation: 140 });
      gsap.set(rightArm, { rotation: -140 });
      gsap.set(leftLeg, { rotation: 25 });
      gsap.set(rightLeg, { rotation: -25 });
      this.setMood("shocked");

      this.activeTl = gsap.timeline({
        onComplete: () => {
          if (card) gsap.set(card, { x: 0, y: 0 });
          this.returnToBaseScene();
        }
      });

      this.activeTl
        .to(robot, {
          x: 10 * u,
          y: 18 * u,
          rotation: 86,
          duration: 0.42,
          ease: "power2.in"
        })
        .call(() => {
          this.sound.play("bonk");
          this.setMood("dizzy");
          this.say("Nailed the landing...", 2600);
          this.spawnFloaters(["💥", "💫", "⭐"], 4, "#facc15");
          if (card) {
            gsap.fromTo(
              card,
              { y: 7 },
              { y: 0, duration: 0.06, repeat: 3, yoyo: true, clearProps: "x,y" }
            );
          }
        })
        .to(robot, { y: -55 * u, rotation: 66, duration: 0.16, ease: "power2.out" })
        .to(robot, { y: 12 * u, rotation: 88, duration: 0.18, ease: "bounce.out" })
        .to(leftArm, { rotation: 40, duration: 0.2 }, "<")
        .to(rightArm, { rotation: -20, duration: 0.2 }, "<")
        .to({}, { duration: 0.85 })
        .to(robot, { x: 0, y: -25 * u, rotation: -10, duration: 0.35, ease: "power2.out" })
        .to([leftArm, rightArm, leftLeg, rightLeg], { rotation: 0, duration: 0.35 }, "<")
        .to(robot, { y: 0, rotation: 0, duration: 0.3, ease: "bounce.out" })
        .to(head, { rotation: -16, duration: 0.07 })
        .to(head, { rotation: 16, duration: 0.07, repeat: 3, yoyo: true })
        .to(head, { rotation: 0, duration: 0.2 })
        .call(() => {
          this.setMood("happy");
          this.wiggleAntenna();
        })
        .to({}, { duration: 0.6 });
    }

    else if (scene === "sleep") {
      this.setText(customHeadline || "Standby mode...", customSubline || "Quietly recharging batteries.");
      this.showOnlyProp(null);
      this.setMood("sleepy");
      this.spawnFloaters(["Z", "z"], 1, "#94a3b8");
      this.particleTimer = setInterval(() => {
        this.spawnFloaters(["Z", "z", "Zzz"], 1, "#94a3b8");
      }, 1700);

      this.activeTl = gsap.timeline({ repeat: -1, yoyo: true });
      this.activeTl
        .to(upperBody, { y: 12 * u, rotation: -5, scaleY: 0.96, duration: 2.3, ease: "sine.inOut" }, 0)
        .to(head, { y: 18 * u, rotation: -14, duration: 2.3, ease: "sine.inOut" }, 0.15)
        .to(leftArm, { rotation: -8, y: 12 * u, duration: 2.3, ease: "sine.inOut" }, 0.1)
        .to(rightArm, { rotation: 8, y: 12 * u, duration: 2.3, ease: "sine.inOut" }, 0.1);
    }

    else if (scene === "flip") {
      this.setText("WEEEEEE!", "Pulling off a completely unnecessary backflip.");
      this.setMood("happy");
      this.sound.play("boing");
      this.activeTl = gsap.timeline({
        onComplete: () => this.returnToBaseScene()
      });
      this.activeTl
        .to(robot, { scaleY: 0.78, scaleX: 1.18, y: 26 * u, duration: 0.2, ease: "power2.in" })
        .to(leftLeg, { rotation: 16, duration: 0.2 }, "<")
        .to(rightLeg, { rotation: -16, duration: 0.2 }, "<")
        .to(leftArm, { rotation: 50, duration: 0.2 }, "<")
        .to(rightArm, { rotation: -50, duration: 0.2 }, "<")
        .to(robot, { y: -215 * u, scaleY: 1.12, scaleX: 0.9, rotation: -360, duration: 0.55, ease: "power2.out" })
        .to(leftArm, { rotation: 145, duration: 0.22 }, "<")
        .to(rightArm, { rotation: -145, duration: 0.22 }, "<")
        .to([leftLeg, rightLeg], { rotation: 0, duration: 0.22 }, "<")
        .to(robot, { y: 0, duration: 0.3, ease: "power2.in" })
        .to(robot, { scaleY: 0.76, scaleX: 1.22, duration: 0.09, ease: "power2.out" })
        .to(head, { y: 14 * u, duration: 0.09 }, "<")
        .to(robot, { scaleY: 1, scaleX: 1, rotation: 0, duration: 0.5, ease: "elastic.out(1, 0.4)" })
        .to([head, leftArm, rightArm], { y: 0, rotation: 0, duration: 0.48, ease: "elastic.out(1, 0.45)" }, "<")
        .call(() => this.wiggleAntenna());
    }

    else if (scene === "spill") {
      this.setText("WHOOPS!!", "Spilled coffee all over the desk...");
      this.showOnlyProp("coffee");
      gsap.set(props.spill, { autoAlpha: 0, scale: 0.1 });

      this.activeTl = gsap.timeline();
      this.activeTl
        .to(props.coffee, { rotation: 85, x: 40 * u, y: 24 * u, duration: 0.2, ease: "power2.in" })
        .call(() => {
          this.sound.play("bonk");
          this.setMood("shocked");
        })
        .to(props.spill, { autoAlpha: 1, scale: 1, duration: 0.5, ease: "elastic.out(1.2, 0.35)" }, "-=0.05")
        .to(robot, { x: -34 * u, y: -22 * u, rotation: -10, duration: 0.16, ease: "power2.out" }, "<")
        .to(leftLeg, { rotation: 24, duration: 0.16 }, "<")
        .to(rightLeg, { rotation: -12, duration: 0.16 }, "<")
        .to(head, { rotation: -22, duration: 0.16 }, "<")
        .to(leftArm, { rotation: 142, duration: 0.16, ease: "back.out(2)" }, "<")
        .to(rightArm, { rotation: -142, duration: 0.16, ease: "back.out(2)" }, "<")
        .to(robot, { y: 0, duration: 0.14, ease: "power2.in" })
        .to(robot, { x: -24 * u, duration: 0.06, repeat: 6, yoyo: true })
        .call(() => {
          this.setMood("squint");
          this.say("Nobody saw that, right?", 2600);
        })
        .to(robot, { x: 14 * u, rotation: 0, duration: 0.55, delay: 0.25, ease: "power2.inOut" })
        .to(upperBody, { rotation: 14, duration: 0.55, ease: "power2.inOut" }, "<")
        .to(head, { rotation: 16, duration: 0.55, ease: "power2.inOut" }, "<0.08")
        .to([leftLeg, rightLeg], { rotation: 0, duration: 0.4 }, "<")
        .to(leftArm, { rotation: 14, duration: 0.5 }, "<")
        .to(rightArm, { rotation: -14, duration: 0.5 }, "<");
    }

    else if (scene === "drunk") {
      this.setText(customHeadline || "One pint too many...", customSubline || "Wobbling dangerously in the sidebar.");
      this.showOnlyProp("beer");
      this.setMood("dizzy");

      this.activeTl = gsap.timeline({ repeat: -1 });
      this.activeTl
        .to(robot, { x: -46 * u, duration: 1.05, ease: "sine.inOut" })
        .to(upperBody, { rotation: -15, y: 8 * u, duration: 1.05, ease: "sine.inOut" }, "<")
        .to(head, { rotation: 22, duration: 1.0, ease: "sine.inOut" }, "<0.1")
        .to(leftLeg, { rotation: 18, duration: 1.05 }, "<")
        .to(rightLeg, { rotation: -8, duration: 1.05 }, "<")
        .to(leftArm, { rotation: 44, duration: 1.05, ease: "sine.inOut" }, "<0.08")
        .to(rightArm, { rotation: 16, duration: 1.05, ease: "sine.inOut" }, "<0.08")
        .to(robot, { y: -34 * u, scaleY: 1.08, duration: 0.12, ease: "power2.out" })
        .to(leftArm, { rotation: 85, duration: 0.12 }, "<")
        .call(() => this.spawnFloaters(["*hic*"], 1, "#f59e0b"))
        .to(robot, { y: 4 * u, scaleY: 0.96, duration: 0.18, ease: "bounce.out" })
        .to(robot, { x: 48 * u, duration: 1.15, ease: "sine.inOut" })
        .to(upperBody, { rotation: 16, y: 8 * u, duration: 1.15, ease: "sine.inOut" }, "<")
        .to(head, { rotation: -22, duration: 1.1, ease: "sine.inOut" }, "<0.1")
        .to(leftLeg, { rotation: -10, duration: 1.15 }, "<")
        .to(rightLeg, { rotation: -18, duration: 1.15 }, "<")
        .to(leftArm, { rotation: -16, duration: 1.15, ease: "sine.inOut" }, "<0.08")
        .to(rightArm, { rotation: -46, duration: 1.15, ease: "sine.inOut" }, "<0.08")
        .to([robot, upperBody, head, leftArm, rightArm, leftLeg, rightLeg], {
          x: 0,
          y: 0,
          rotation: 0,
          duration: 0.9,
          ease: "sine.inOut"
        });
    }

    else if (scene === "walk") {
      this.setText("Taking a break.", "Be right back.");
      this.showOnlyProp(null);

      const waddleOut = gsap.timeline();
      for (let i = 0; i < 6; i++) {
        const even = i % 2 === 0;
        waddleOut
          .to(robot, { x: `-=${135 * u}`, y: even ? -22 * u : 0, duration: 0.21, ease: "sine.inOut" })
          .to(upperBody, { rotation: even ? -6 : 5, duration: 0.21, ease: "sine.inOut" }, "<")
          .to(leftLeg, { rotation: even ? 26 : -26, duration: 0.21, ease: "sine.inOut" }, "<")
          .to(rightLeg, { rotation: even ? -26 : 26, duration: 0.21, ease: "sine.inOut" }, "<")
          .to(leftArm, { rotation: even ? -28 : 28, duration: 0.21, ease: "sine.inOut" }, "<")
          .to(rightArm, { rotation: even ? 28 : -28, duration: 0.21, ease: "sine.inOut" }, "<");
      }

      this.activeTl = gsap.timeline({
        onComplete: () => this.returnToBaseScene()
      });

      this.activeTl
        .add(waddleOut)
        .set(robot, { x: 800 * u, y: 0, rotation: 0 })
        .set([upperBody, leftArm, rightArm, leftLeg, rightLeg], { rotation: 0 })
        .call(() => this.setText("Out on a coffee run...", "Nobody's home."))
        .to(robot, { x: 540 * u, duration: 0.5, delay: 1.9, ease: "back.out(1.4)" })
        .to(upperBody, { rotation: -20, duration: 0.5, ease: "back.out(1.4)" }, "<")
        .call(() => {
          this.sound.play("chirp");
          this.setMood("happy");
          this.setText("Peekaboo!", "Just checking if you're actually working.");
          this.say("Peekaboo!");
        })
        .to(leftArm, { rotation: 125, duration: 0.22 }, "-=0.1")
        .to(leftArm, { rotation: 96, duration: 0.13, repeat: 3, yoyo: true })
        .to(robot, { x: 360 * u, y: -22 * u, duration: 0.22, ease: "sine.inOut" })
        .to(upperBody, { rotation: 5, duration: 0.22 }, "<")
        .to(leftLeg, { rotation: 24, duration: 0.22 }, "<")
        .to(rightLeg, { rotation: -24, duration: 0.22 }, "<")
        .to(leftArm, { rotation: -22, duration: 0.22 }, "<")
        .to(rightArm, { rotation: 22, duration: 0.22 }, "<")
        .to(robot, { x: 180 * u, y: 0, duration: 0.22, ease: "sine.inOut" })
        .to(upperBody, { rotation: -5, duration: 0.22 }, "<")
        .to(leftLeg, { rotation: -24, duration: 0.22 }, "<")
        .to(rightLeg, { rotation: 24, duration: 0.22 }, "<")
        .to(leftArm, { rotation: 22, duration: 0.22 }, "<")
        .to(rightArm, { rotation: -22, duration: 0.22 }, "<")
        .to(robot, { x: 0, y: -18 * u, duration: 0.22, ease: "sine.inOut" })
        .to(robot, { x: 0, y: 0, duration: 0.26, ease: "bounce.out" })
        .to([upperBody, leftArm, rightArm, leftLeg, rightLeg], { rotation: 0, duration: 0.28 }, "<");
    }

    else if (scene === "celebrate") {
      const cheers = [
        ["NAILED IT!", "Another task crossed off the list."],
        ["BOOM! DONE!", "Deploying completely unnecessary confetti."],
        ["UNSTOPPABLE!", "Knocking them down one by one."]
      ];
      const [h, s] = cheers[Math.floor(Math.random() * cheers.length)];
      this.setText(customHeadline || h, customSubline || s);
      this.setMood("star");
      this.sound.play("fanfare");
      if (!customHeadline) this.say("Nice check!", 3000);
      this.spawnConfetti();
      this.wiggleAntenna();

      this.activeTl = gsap.timeline({
        onComplete: () => this.returnToBaseScene()
      });

      this.activeTl
        .to(leftArm, { rotation: 155, duration: 0.2, ease: "back.out(2)" })
        .to(rightArm, { rotation: -155, duration: 0.2, ease: "back.out(2)" }, "<")
        .to(leftLeg, { rotation: 22, duration: 0.2 }, "<")
        .to(rightLeg, { rotation: -22, duration: 0.2 }, "<")
        .to(robot, { y: -80 * u, scaleY: 1.08, scaleX: 0.94, duration: 0.22, ease: "power2.out" }, "<")
        .to(robot, { y: 0, scaleY: 0.86, scaleX: 1.12, duration: 0.18, ease: "power2.in" })
        .to([leftLeg, rightLeg], { rotation: 0, duration: 0.18 }, "<")
        .to(leftArm, { rotation: 110, duration: 0.13 })
        .to(rightArm, { rotation: -110, duration: 0.13 }, "<")
        .to(leftArm, { rotation: 160, duration: 0.16, ease: "back.out(2)" })
        .to(rightArm, { rotation: -160, duration: 0.16, ease: "back.out(2)" }, "<")
        .to(leftLeg, { rotation: 26, duration: 0.16 }, "<")
        .to(rightLeg, { rotation: -26, duration: 0.16 }, "<")
        .to(robot, { y: -95 * u, rotation: 8, scaleY: 1.08, scaleX: 0.94, duration: 0.22, ease: "power2.out" }, "<")
        .to(robot, { y: 0, rotation: 0, scaleY: 1, scaleX: 1, duration: 0.35, ease: "bounce.out" })
        .to([leftLeg, rightLeg], { rotation: 0, duration: 0.25 }, "<")
        .to([leftArm, rightArm], { rotation: 0, duration: 0.45, delay: 0.35, ease: "elastic.out(1, 0.5)" });
    }

    else if (scene === "uncheck") {
      this.setText("Second thoughts?", "Back on the to-do list it goes...");
      this.setMood("sleepy");
      this.sound.play("sad");
      this.say("Oops, not quite done?", 3000);
      this.activeTl = gsap.timeline({
        onComplete: () => this.returnToBaseScene()
      });
      this.activeTl
        .to(upperBody, { y: 14 * u, rotation: -6, scaleY: 0.94, duration: 0.35, ease: "power2.out" })
        .to(head, { y: 18 * u, rotation: -14, duration: 0.35, ease: "power2.out" }, "<0.06")
        .to(leftArm, { y: 18 * u, rotation: -8, duration: 0.35 }, "<")
        .to(rightArm, { y: 18 * u, rotation: 8, duration: 0.35 }, "<")
        .to({}, { duration: 1.3 })
        .to([upperBody, head, leftArm, rightArm], {
          x: 0,
          y: 0,
          rotation: 0,
          scaleY: 1,
          duration: 0.45,
          ease: "power2.out"
        });
    }

    else if (scene === "sweep") {
      this.setText("Gone!", "Sweeping up the digital crumbs.");
      this.showOnlyProp(null);
      this.setMood("squint");
      this.say("Poof! Sweeping up the crumbs.", 2800);
      if (this.parts.broom) this.parts.broom.style.display = "";
      this.spawnFloaters(["·", "•", "✨"], 4, "#94a3b8");

      this.activeTl = gsap.timeline({
        onComplete: () => {
          if (this.parts?.broom) this.parts.broom.style.display = "none";
          this.returnToBaseScene();
        }
      });

      this.activeTl
        .to(upperBody, { rotation: 8, y: 10 * u, duration: 0.25 })
        .to(rightArm, { rotation: -55, duration: 0.25 }, "<")
        .to(this.parts.broom, { rotation: 24, x: -30 * u, duration: 0.25, ease: "sine.inOut" })
        .to(rightArm, { rotation: -25, duration: 0.25, ease: "sine.inOut" }, "<")
        .to(this.parts.broom, { rotation: -22, x: 25 * u, duration: 0.28, repeat: 3, yoyo: true, ease: "sine.inOut" })
        .to(rightArm, { rotation: -65, duration: 0.28, repeat: 3, yoyo: true, ease: "sine.inOut" }, "<")
        .call(() => this.spawnFloaters(["💨", "·"], 3, "#cbd5e1"))
        .to([upperBody, rightArm], { rotation: 0, y: 0, duration: 0.35 })
        .to(this.parts.broom, { rotation: 0, x: 0, duration: 0.35 }, "<");
    }
  }

  scheduleNextAutoEvent() {
    clearTimeout(this.autoTimer);
    if (!this.plugin.settings.autopilot) return;

    const delayMs = 35000 + Math.random() * 45000;
    this.autoTimer = setTimeout(() => {
      if (!this.plugin.settings.autopilot) return;
      if (!this.pomoRunning && !this.isDragging && this.currentScene !== "sleep") {
        const hour = new Date().getHours();
        const events = ["vibe", "workout", "inspect", "sneeze", "glitch", "flip", "faceplant", "tumble", "spill", "walk"];
        if (hour >= 14 && hour < 16) events.push("wifi", "wifi");
        if (hour >= 17) events.push("drunk");
        const pick = events[Math.floor(Math.random() * events.length)];
        this.playScene(pick);
      }
      this.scheduleNextAutoEvent();
    }, delayMs);
  }

  updateClock() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const clockEl = this.containerEl.querySelector("#bb-clock");
    if (clockEl) clockEl.textContent = `${hh}:${mm}`;

    const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const dateEl = this.containerEl.querySelector("#bb-date");
    if (dateEl) dateEl.textContent = `${days[now.getDay()]} · ${months[now.getMonth()]} ${now.getDate()}`;
    this.updateSkyBackground(now);

    if (this.parts && this.plugin.settings.dailyRhythm && !this.pomoRunning && !this.isDragging) {
      const info = this.getDailyRhythmInfo(now);
      if (this.lastRhythmSlot && info.slot !== this.lastRhythmSlot) {
        this.lastRhythmSlot = info.slot;
        this.playScene(info.scene, info.headline, info.subline);
      }
    }
  }

  async onClose() {
    clearInterval(this.clockTimer);
    clearInterval(this.particleTimer);
    clearInterval(this.snowTimer);
    clearInterval(this.pomoInterval);
    clearTimeout(this.autoTimer);
    clearTimeout(this.blinkTimer);
    clearTimeout(this.fidgetTimer);
    clearTimeout(this.afkTimer);
    clearTimeout(this.bubbleTimer);
    if (this.dragCleanup) {
      this.dragCleanup();
      this.dragCleanup = null;
    }
    if (this.tickerFn) {
      gsap.ticker.remove(this.tickerFn);
      this.tickerFn = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.dragFlailTl) this.dragFlailTl.kill();
    if (this.activeTl) this.activeTl.kill();
    if (this.ctx) this.ctx.revert();
    this.sound.destroy();
  }
}

class BunkerBotSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName("Appearance").setHeading();

    new Setting(containerEl)
      .setName("Location label")
      .setDesc("Header text displayed above the clock.")
      .addText((text) =>
        text
          .setPlaceholder("LOCAL TIME")
          .setValue(this.plugin.settings.locationLabel)
          .onChange(async (value) => {
            this.plugin.settings.locationLabel = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Show control buttons")
      .setDesc("Display the scene buttons below BunkerBot. Turn off for a minimal look.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showControls)
          .onChange(async (value) => {
            this.plugin.settings.showControls = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Show task counter")
      .setDesc("Display the completed tasks badge below the date.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showTaskBadge)
          .onChange(async (value) => {
            this.plugin.settings.showTaskBadge = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Show speech bubbles")
      .setDesc("Allow BunkerBot to pop up quips and reactions above his head.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showBubbles)
          .onChange(async (value) => {
            this.plugin.settings.showBubbles = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl).setName("Behavior and seasons").setHeading();

    new Setting(containerEl)
      .setName("Daily rhythm")
      .setDesc("Adapts BunkerBot's base mood to the time of day (morning coffee, afternoon Wi-Fi outage, weekend beers, night sleep).")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.dailyRhythm)
          .onChange(async (value) => {
            this.plugin.settings.dailyRhythm = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Autopilot")
      .setDesc("Let BunkerBot trigger random scenes (flips, squats, sneezes, faceplants, walks) on his own.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autopilot)
          .onChange(async (value) => {
            this.plugin.settings.autopilot = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Match Obsidian accent color")
      .setDesc("Tint BunkerBot's glowing eyes with your current Obsidian theme accent color.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.useAccentColor !== false)
          .onChange(async (value) => {
            this.plugin.settings.useAccentColor = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Living day/night background")
      .setDesc("Subtle sky gradient with sun, moon, and twinkling stars that follow the time of day.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.livingBackground !== false)
          .onChange(async (value) => {
            this.plugin.settings.livingBackground = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Show battery & coffee meters")
      .setDesc("Display BunkerBot's energy and coffee bars with a quick coffee refill button.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showMeters !== false)
          .onChange(async (value) => {
            this.plugin.settings.showMeters = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Show pixel plant")
      .setDesc("A tiny pixel plant in the corner that grows as you complete tasks and focus sessions.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showPlant !== false)
          .onChange(async (value) => {
            this.plugin.settings.showPlant = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Season & holiday outfit")
      .setDesc("Auto switches between December (Santa), Halloween, Summer shades, and New Year.")
      .addDropdown((dd) =>
        dd
          .addOption("auto", "Auto (by date)")
          .addOption("december", "December (Santa + snow)")
          .addOption("halloween", "Halloween (witch hat)")
          .addOption("summer", "Summer (sunglasses)")
          .addOption("newyear", "New Year (party hat)")
          .addOption("off", "Off")
          .setValue(this.plugin.settings.seasonMode || "auto")
          .onChange(async (value) => {
            this.plugin.settings.seasonMode = value;
            this.plugin.settings.decemberMode = value === "december" ? "on" : "off";
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Sleep timer (minutes)")
      .setDesc("Minutes of inactivity before BunkerBot nods off. Set to 0 to disable sleep.")
      .addSlider((slider) =>
        slider
          .setLimits(0, 30, 1)
          .setValue(this.plugin.settings.afkMinutes)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.afkMinutes = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl).setName("Pomodoro focus timer").setHeading();

    new Setting(containerEl)
      .setName("Show Pomodoro timer")
      .setDesc("Display the built-in focus timer bar inside the BunkerBot card.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showPomodoro)
          .onChange(async (value) => {
            this.plugin.settings.showPomodoro = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Default focus duration (minutes)")
      .setDesc("You can also adjust this directly on the widget using the − and + buttons.")
      .addSlider((slider) =>
        slider
          .setLimits(5, 90, 5)
          .setValue(this.plugin.settings.pomodoroMinutes)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.pomodoroMinutes = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Break duration (minutes)")
      .setDesc("Length of the break timer after completing a focus session.")
      .addSlider((slider) =>
        slider
          .setLimits(1, 30, 1)
          .setValue(this.plugin.settings.pomodoroBreakMinutes)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.pomodoroBreakMinutes = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl).setName("Retro sound effects").setHeading();

    new Setting(containerEl)
      .setName("Enable retro sound effects")
      .setDesc("Lightweight synthesized Web Audio beeps and fanfares (zero audio files).")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.soundEnabled)
          .onChange(async (value) => {
            this.plugin.settings.soundEnabled = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Sound volume")
      .setDesc("Adjust volume for BunkerBot's beeps and fanfares.")
      .addSlider((slider) =>
        slider
          .setLimits(5, 100, 5)
          .setValue(Math.round((Number(this.plugin.settings.soundVolume) || 0.25) * 100))
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.soundVolume = value / 100;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl).setName("Custom speech lines").setHeading();

    new Setting(containerEl)
      .setName("Custom speech bubble lines")
      .setDesc("Enter one line per row. BunkerBot will randomly say these when poked or idling.")
      .addTextArea((text) => {
        text
          .setPlaceholder("Time for another coffee.\nDon't forget to stretch.")
          .setValue(this.plugin.settings.customQuips)
          .onChange(async (value) => {
            this.plugin.settings.customQuips = value;
            await this.plugin.saveSettings();
          });
        text.inputEl.rows = 5;
        text.inputEl.style.width = "100%";
      });

    new Setting(containerEl)
      .setName("Test speech bubble")
      .setDesc("Make BunkerBot say a random line right now in the sidebar.")
      .addButton((btn) =>
        btn
          .setButtonText("Test line")
          .setCta()
          .onClick(() => {
            this.plugin.triggerTestQuip();
          })
      );
  }
}

class BunkerBotPlugin extends Plugin {
  async onload() {
    await this.loadSettings();

    this.registerView(VIEW_TYPE_BUNKER_BOT, (leaf) => new BunkerBotView(leaf, this));
    this.addRibbonIcon("bot", "Open BunkerBot", () => this.activateView());
    this.addSettingTab(new BunkerBotSettingTab(this.app, this));
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.refreshViews();
  }

  refreshViews() {
    this.app.workspace.getLeavesOfType(VIEW_TYPE_BUNKER_BOT).forEach((leaf) => {
      if (leaf.view instanceof BunkerBotView) {
        leaf.view.applySettings();
      }
    });
  }

  triggerTestQuip() {
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_BUNKER_BOT)[0];
    if (leaf && leaf.view instanceof BunkerBotView) {
      leaf.view.wiggleAntenna();
      leaf.view.sound.play("chirp");
      leaf.view.say(leaf.view.pickRandomQuip(), 4000);
    }
  }

  async activateView() {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE_BUNKER_BOT)[0];
    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      await leaf.setViewState({ type: VIEW_TYPE_BUNKER_BOT, active: true });
    }
    workspace.revealLeaf(leaf);
  }

  async onunload() {}
}

module.exports = BunkerBotPlugin;
