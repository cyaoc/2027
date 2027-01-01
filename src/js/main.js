// SPDX-License-Identifier: CC-BY-NC-SA-4.0
// Project: 2027 跨年烟火大会 (flight-to-2027)
// Author: 吮指原味小p (cccwinp) — https://v.douyin.com/0xs1NcfouF0/
// Repo: https://github.com/cccwinp/flight-to-2027
// Non-commercial use only. Keep author attribution & LICENSE notice intact.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { PhotorealPyroEngine } from './pyroEngine.js';
import { NightSkyHorizon } from './skyHorizon.js';
import { FPVDroneDirector } from './fpvFlight.js';
import { CinemaPhotoMontage } from './photoMontage.js';
import { MusicBeatEngine } from './audio.js';
import { SparkText } from './sparkText.js';
import bgmUrl from '../assets/bgm.mp3';

// Lyric lines stay out of the countdown (15.7-24.3s) so only one line of text is on screen at a time.
// cn: null is the giver's own closing line.
// Countdown on the bgm beat grid (t = 0.460 + N * 0.4766): 10..1 two beats apart (about a second each) from beat 32,
// so 1 bursts on beat 50 as the four beams rise and "2027" lands on beat 52, where zero would be.
const BEAT0 = 0.46;
const BEAT = 0.4766;
const BEAT_LEAD = 0.025; // the eye wants the hit a hair before the drum
const NAME_FX = { start: 13.33, form: 0.42, hold: 1.95, stagger: 0.2, fade: 0.45, drift: 0.55, hot: 0.7, gain: 2.2, edge: 0xff8fb3, w: 0.78, h: 0.27, y: 0.1, grow: 0.035 };
const DIGIT_FX = { form: 0.14, hold: 0.66, stagger: 0.08, fade: 0.24, drift: 0.16, hot: 0.36, gain: 2.3, edge: 0xffb35c, w: 0.92, y: 0.08, grow: 0.06 };

const SUBTITLES = [
  { t: 0.0, cn: '跨年的烟火' },
  { t: 4.2, cn: '绽放天空' },
  { t: 8.0, cn: '我想起我们 最快乐时的笑容' },
  { t: 15.6, cn: '这一年，谢谢有你' },
  { t: 17.6, cn: '新的一年，一起倒数' },
  { t: 19.5, cn: '' },
  { t: 26.3, cn: null },
];

// Captured before anything touches the DOM: "save page" re-emits this with a new gift.
const PRISTINE_HTML = '<!doctype html>\n' + document.documentElement.outerHTML;
// The waiting line covers a slow download and places where this script never runs. Here it does.
const needsBrowser = document.getElementById('needs-browser');
needsBrowser.hidden = true;
const DEFAULT_NOTE = '新的一年，还要一起看烟花';
const clip = (s, n) => Array.from(String(s || '').trim()).slice(0, n).join('');

// On the web a gift rides in the link, after "#": one page serves everyone and no name is stored on the server.
// Letters, digits, "-" and "_" only, so a chat app keeps the link whole.
const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (b) => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
const LINK_GIFT = (location.hash.match(/^#([\w-]{2,})/) || [])[1];
const giftLink = (gift) => location.origin + location.pathname + '#' + b64(`${gift.to}\n${gift.note}`);

function readGift() {
  let g = {};
  try {
    if (LINK_GIFT) [g.to, g.note] = unb64(LINK_GIFT).split('\n');
    else g = JSON.parse(document.getElementById('gift').textContent) || {};
  } catch {}
  return { to: clip(g.to, 6), note: clip(g.note, 16) };
}

// "<" is escaped so typed text can never close the script tag; it is only ever shown via textContent or canvas.
function giftHtml(gift) {
  const json = JSON.stringify(gift).replace(/</g, '\\u003c');
  return PRISTINE_HTML.replace(/(<script type="application\/json" id="gift">)[\s\S]*?(<\/script>)/, (_, a, b) => a + json + b)
    .replace('id="btn-write"', 'hidden id="btn-write"') // the copy that gets sent has no "write a wish" entry points
    .replace('id="btn-write-cover"', 'hidden id="btn-write-cover"');
}

class FPVFireworksApp {
  constructor() {
    this.stage = document.getElementById('stage');
    this.isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && window.innerWidth < 1024);
    this.elapsed = 0;
    this.spaceHeld = false;
    this.shiftHeld = false;
    this.lastSubIdx = -1;
    this.particleScale = 1.0;
    this._avgFrameMs = 16.7;
    this._reflectInterval = this.isMobile ? 3 : 2;
    this._perfTier = 1; // 1 = FULL CINEMA | 2 = Balanced (auto on <34fps) | 3 = Smooth Rescue (auto on <22fps / software GPU)
    this._lowFpsSec = 0;
    this._highFpsSec = 0;

    this.gift = readGift();
    this._initRenderer();
    this._initScene();
    this._initUI();
    this._initInputs();
    this._exposeDebug();

    this.director.seedOpeningVolley();
    this.montage.setEnabled(false); // countdown cards stay off behind the cover

    this._clock = new THREE.Clock();
    this._animate();
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: false, // EffectComposer renders offscreen; disabling default MSAA saves VRAM & boosts FPS!
      powerPreference: 'high-performance',
    });
    const maxDpr = this._computeSafeDpr();
    this._curDpr = maxDpr;
    this.renderer.setPixelRatio(maxDpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.stage.appendChild(this.renderer.domElement);

    // Detect pure software WebGL renderers (SwiftShader/llvmpipe) & integrated GPUs (Intel Iris Xe / UHD / Vega)
    this._gpuName = 'unknown';
    this._isIntegratedGpu = this.isMobile;
    try {
      const gl = this.renderer.getContext();
      const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) this._gpuName = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || 'unknown');
      if (/intel|uhd|iris|hd graphics|vega|swiftshader|llvmpipe|mesa/i.test(this._gpuName)) {
        this._isIntegratedGpu = true;
      }
      if (/swiftshader|llvmpipe|software/i.test(this._gpuName)) {
        this._perfTier = 3;
        document.body.classList.add('perf-tier-3');
      }
    } catch {}
    this._curDpr = this._computeSafeDpr();
    this.renderer.setPixelRatio(this._curDpr);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x010207);

    this.camera = new THREE.PerspectiveCamera(80, window.innerWidth / window.innerHeight, 0.4, 3400);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // Keep crisp full-DPR scene buffer; run soft Gaussian bloom consistently at CSS viewport resolution
    // (fixes 2.25× oversized initial bloom pass on 1.5x HiDPI Chrome — identical silky glow, ZERO blocky mips!)
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.38,
      0.72,
      0.60
    );
    // Wide silky knee (`0.32`) removes hard luminosity cutoff flicker.
    if (this.bloomPass.highPassUniforms && this.bloomPass.highPassUniforms.smoothWidth) {
      this.bloomPass.highPassUniforms.smoothWidth.value = 0.32;
    }
    // Fix Three.js UnrealBloomPass's truncated box-like blur kernel: default sigma = kernelRadius
    // leaves 0.80 weight at the kernel edge (±2 half-res texels = visible 10-14px square halos on
    // isolated fading embers!). Replace with true tapering Gaussian weights (< 0.045 at edge ->
    // < 0.2% corner energy) so every bloom halo is perfectly circular & silky at all brightness levels.
    const bloomKernelRadii = [3, 5, 7, 9, 11];
    this.bloomPass.separableBlurMaterials.forEach((mat, idx) => {
      const k = bloomKernelRadii[idx] || 5;
      const sigma = Math.max(0.85, (k - 0.5) * 0.36);
      const coeffs = [];
      for (let i = 0; i < k; i++) {
        const g = Math.exp((-0.5 * i * i) / (sigma * sigma));
        const taper = Math.cos((i / k) * Math.PI * 0.5);
        coeffs.push(g * taper);
      }
      mat.uniforms.gaussianCoefficients.value = coeffs;
    });
    this.composer.addPass(this.bloomPass);
    this.bloomPass.setSize(window.innerWidth, window.innerHeight);
    this.composer.addPass(new OutputPass());
  }

  // Universal pixel-budget DPR cap: keeps 720p/1080p razor sharp while protecting 2K/4K/HiDPI Chrome & iGPUs
  // from rendering 4M–8M pixels per frame!
  // Full-quality default DPR (`1.5` desktop / `1.25` mobile); only eases down silently when a real device drops FPS!
  _computeSafeDpr() {
    const native = window.devicePixelRatio || 1;
    const hardCap = this.isMobile ? 1.25 : 1.5;
    if (this._perfTier === 3) return Math.min(native, this.isMobile ? 0.85 : 0.90);
    if (this._perfTier === 2) return Math.min(native, this.isMobile ? 1.0 : 1.1);
    return Math.min(native, hardCap);
  }

  _applyPerfTier(tier) {
    if (this._perfTier === tier) return;
    this._perfTier = tier;
    document.body.classList.toggle('perf-tier-2', tier === 2);
    document.body.classList.toggle('perf-tier-3', tier === 3);
    if (this.renderer && this.composer && this.bloomPass) {
      this._curDpr = this._computeSafeDpr();
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.renderer.setPixelRatio(this._curDpr);
      this.renderer.setSize(w, h);
      this.composer.setSize(w, h);
      this.bloomPass.setSize(w, h);
    }
    if (this.horizon) {
      this.horizon.uniforms.uPixelRatio.value = this._curDpr;
    }
    if (this.pyro && this.pyro.sparkMat) {
      this.pyro.sparkMat.uniforms.uPixelRatio.value = this._curDpr;
      if (this.pyro.wandMat) this.pyro.wandMat.uniforms.uPixelRatio.value = this._curDpr;
    }
  }

  _initScene() {
    this.music = new MusicBeatEngine(bgmUrl);
    this.horizon = new NightSkyHorizon(this.scene, this.isMobile, this.renderer, !this._isIntegratedGpu);

    this.pyro = new PhotorealPyroEngine(
      this.scene,
      (pos, scale, type) => {
        if (!this.montage || !this.montage.active) {
          const dx = pos.x - this.camera.position.x;
          const pan = THREE.MathUtils.clamp(dx / 85, -0.85, 0.85);
          this.music.playFireworkBoom(scale, pan, type);
        }
        const dist = pos.distanceTo(this.camera.position);
        if (!this.montage || !this.montage.active) {
          if (dist < 145 || type === 'shakuCrackle') {
            const proximity = type === 'shakuCrackle' ? 1.0 : 1 - dist / 145;
            this.director.addShake(proximity * (type === 'flyThroughCrown' || type === 'shakuCrackle' ? 0.78 : 0.42));
          }
        }
      },
      (pos, col, intensity) => this.horizon.setFlash(pos, col, intensity),
      (pos, isHero) => {
        if (!this.montage || !this.montage.active) {
          const dx = pos.x - this.camera.position.x;
          const pan = THREE.MathUtils.clamp(dx / 85, -0.85, 0.85);
          this.music.playRocketLaunch(pan, isHero);
        }
      },
      this.isMobile
    );

    this.montage = new CinemaPhotoMontage();

    this.director = new FPVDroneDirector(this.camera, this.pyro, (strength) => {
      if (this.el && this.el.beatPulse) {
        this.el.beatPulse.style.opacity = String(Math.min(0.36, 0.20 * strength));
        clearTimeout(this._beatFlashTimer);
        this._beatFlashTimer = setTimeout(() => {
          this.el.beatPulse.style.opacity = '0';
        }, 120);
      }
    });
    this.director.jumpTo(0);

    const perNode = this.isMobile ? 6 : 8; // many fine sparks, not a few fat ones
    this.nameFx = new SparkText(this.scene, '新年快乐', perNode, NAME_FX);
    // 10..1, each a touch larger than the last
    this.countFx = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(
      (n, i) => new SparkText(this.scene, String(n), perNode, { ...DIGIT_FX, start: BEAT0 + (32 + 2 * i) * BEAT - BEAT_LEAD, h: 0.44 + 0.008 * i })
    );
    this._noReflect = [this.pyro.smokeGroup, this.nameFx.points, ...this.countFx.map((d) => d.points)];
  }

  _initUI() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      subCn: $('sub-cn'),
      beatPulse: $('beat-pulse'),
      statusToast: $('status-toast'),
      btnMute: $('btn-mute'),
      coverTo: $('cover-to'),
      editor: $('editor'),
      giftTo: $('gift-to'),
      giftNote: $('gift-note'),
    };
    this._applyGift();

    $('btn-start').addEventListener('click', () => this._startShow());
    $('btn-replay').addEventListener('click', () => this._startShow());
    this.el.btnMute.addEventListener('click', () => {
      this.music.setMuted(!this.music.muted);
      this._syncMuteUI();
    });

    const openEditor = () => {
      this.el.giftTo.value = this.gift.to;
      this.el.giftNote.value = this.gift.note;
      this.el.editor.showModal();
    };
    $('btn-write').addEventListener('click', openEditor);
    $('btn-write-cover').addEventListener('click', openEditor);
    if (LINK_GIFT) $('btn-write').hidden = $('btn-write-cover').hidden = true; // a link someone was sent is the finished gift
    const typed = () => ({ to: clip(this.el.giftTo.value, 6), note: clip(this.el.giftNote.value, 16) });
    $('editor-form').addEventListener('submit', () => {
      this.gift = typed();
      this._applyGift();
      this._startShow();
    });
    const online = location.protocol.startsWith('http'); // on the web a gift is a link; opened from disk it is a saved page
    if (online) $('btn-save').textContent = '复制链接';
    $('btn-save').addEventListener('click', async (e) => {
      if (online) {
        const link = giftLink(typed());
        try {
          await navigator.clipboard.writeText(link);
          e.target.textContent = '已复制';
          setTimeout(() => (e.target.textContent = '复制链接'), 1600);
          this._showStatus('链接已复制，粘贴发给对方');
        } catch {
          window.prompt('复制这条链接，发给对方', link); // in-app browsers that refuse the clipboard
        }
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([giftHtml(typed())], { type: 'text/html' }));
      a.download = '一起跨年.html';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      this._showStatus('已保存，把下载的网页发给对方');
    });
    this.el.editor.addEventListener('pointerdown', (e) => {
      if (e.target === this.el.editor) this.el.editor.close(); // tap outside the form
    });

    // Controls fade out when the pointer rests so nothing sits on top of the show.
    const wake = () => {
      document.body.classList.remove('idle');
      clearTimeout(this._idleTimer);
      this._idleTimer = setTimeout(() => document.body.classList.add('idle'), 2600);
    };
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
  }

  _applyGift() {
    this.el.coverTo.textContent = this.gift.to ? `致 ${this.gift.to}` : '新年快乐';
    this.nameFx.setText(this.gift.to || '新年快乐');
    document.title = this.gift.to ? `${this.gift.to}，新年快乐` : '2027 · 给你的烟花';
  }

  // The cover button is the one tap browsers require before sound; everything restarts from 0 with it.
  async _startShow() {
    document.body.classList.remove('is-cover');
    this.montage.setEnabled(true);
    this.music.seek(0);
    await this.music.play();
    this.director.jumpTo(0);
    this.montage.reset();
    this._forceReflect = true;
    this.lastSubIdx = -1;
    this._syncMuteUI();
  }

  _syncMuteUI() {
    const on = this.music.isPlaying && !this.music.muted;
    this.el.btnMute.textContent = on ? '音乐' : '静音';
    this.el.btnMute.classList.toggle('active', on);
  }

  _showStatus(msg) {
    this.el.statusToast.textContent = msg;
    this.el.statusToast.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.el.statusToast.classList.remove('show');
    }, 2800);
  }

  _initInputs() {
    const dom = this.renderer.domElement;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let dragMoved = 0;

    window.addEventListener('pointermove', (e) => {
      if (dragging) {
        const dx = (e.clientX - lastX) / window.innerWidth;
        const dy = (e.clientY - lastY) / window.innerHeight;
        dragMoved += Math.hypot(e.clientX - lastX, e.clientY - lastY);
        lastX = e.clientX;
        lastY = e.clientY;
        this.director.addLookAroundDelta(dx, dy);
        return;
      }
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = -((e.clientY / window.innerHeight) * 2 - 1);
      this.director.setSteer(nx * 0.78, ny * 0.62);
    });

    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      dragMoved = 0;
    });

    window.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      dragging = false;
      // Clean click launches a rising waterline firework to the cursor; dragging looks around / glances back!
      if (dragMoved < 8) {
        const nx = (e.clientX / window.innerWidth) * 2 - 1;
        const ny = -((e.clientY / window.innerHeight) * 2 - 1);
        this.director.fireAhead(nx, ny, false);
      }
    });

    dom.addEventListener('dblclick', () => {
      this.director.resetLookAround();
    });

    window.addEventListener('keydown', (e) => {
      if (this.el.editor.open) return;
      if (e.code === 'Space') {
        e.preventDefault();
        this.spaceHeld = true;
      } else if (e.key === 'Shift') {
        this.shiftHeld = true;
      } else if (e.key === 'm' || e.key === 'M') {
        this.el.btnMute.click();
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') this.spaceHeld = false;
      if (e.key === 'Shift') this.shiftHeld = false;
      if (['w', 'a', 's', 'd', 'W', 'A', 'S', 'D'].includes(e.key)) {
        this.director.setKey(e.key, false);
      }
    });

    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this._curDpr = this._computeSafeDpr();
      this.renderer.setPixelRatio(this._curDpr);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.composer.setSize(w, h);
      this.bloomPass.setSize(w, h);
      this.pyro.onResize(this._curDpr);
      this.horizon.onResize(this._curDpr);
    });
  }

  _exposeDebug() {
    // Used by check.mjs to land on a given second of the show.
    window.__FPV_PYRO__ = {
      app: this,
      jump: (t) => {
        this.music.seek(t);
        this.director.jumpTo(t);
        this.montage.reset();
        this._forceReflect = true;
      },
    };
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const realDelta = this._clock.getDelta();
    const rawDt = Math.min(0.05, realDelta);
    const rocketDt = Math.min(0.25, realDelta);
    this.elapsed += rawDt;

    // Universal Auto-FPS Quality Governor (keeps Chrome, Edge, Safari, iGPUs, 2K/4K & phones buttery smooth!):
    // Silent 3-Tier Auto-FPS Governor (zero user settings! Full MAX cinema beauty on fast GPUs,
    // automatically rescues integrated GPUs / 2.5K-4K Chrome / older phones without cutting a single firework!)
    if (!document.hidden && realDelta > 0.002 && realDelta < 0.15) {
      this._avgFrameMs = this._avgFrameMs * 0.92 + (realDelta * 1000) * 0.08;
      if (this._avgFrameMs > 29) {
        this._lowFpsSec += realDelta;
        this._highFpsSec = 0;
        if (this._perfTier === 1 && this._lowFpsSec > 1.8) {
          this._applyPerfTier(2);
          this._lowFpsSec = 0;
        } else if (this._perfTier === 2 && this._avgFrameMs > 44 && this._lowFpsSec > 2.0) {
          this._applyPerfTier(3);
          this._lowFpsSec = 0;
        }
      } else if (this._avgFrameMs < 19) {
        this._highFpsSec += realDelta;
        this._lowFpsSec = 0;
        if (this._perfTier > 1 && this._highFpsSec > 4.0) {
          this._applyPerfTier(this._perfTier - 1);
          this._highFpsSec = 0;
        }
      } else {
        this._lowFpsSec = Math.max(0, this._lowFpsSec - realDelta * 0.5);
      }
    }
    // Keep reflection camera tightly locked to FPV rolls (ZERO 4-5 frame stale double-edge ghosting!).
    // dGPU updates every frame (`1`); iGPU / mobile caps at `2` frames max (never 4-5 during flight!).
    if (this.isMobile) {
      this._reflectInterval = this._perfTier === 3 ? 3 : 2;
    } else if (!this._isIntegratedGpu && this._perfTier === 1) {
      this._reflectInterval = 1;
    } else {
      this._reflectInterval = 2;
    }

    this.music.update(rawDt);

    let userParticleSlowMo = this.spaceHeld;
    let turbo = this.shiftHeld;


    const isFree = this.director.mode === 'free';
    const audioTime = !isFree ? this.music.getCurrentTime() : null;
    this.director.update(this.elapsed, rawDt, 1.0, turbo, userParticleSlowMo, audioTime, false);
    this.nameFx.update(this.director, this._curDpr);
    for (const d of this.countFx) d.update(this.director, this._curDpr);

    const isParticleSlowMo = this.director.inVocalSlowMo || userParticleSlowMo;
    document.body.classList.toggle('slowmo-glow', isParticleSlowMo && !this.montage.active);
    this.particleScale = THREE.MathUtils.lerp(this.particleScale, isParticleSlowMo ? 0.22 : 1.0, Math.min(1, rawDt * 7.5));
    this.pyro.bokehBoost = isParticleSlowMo ? 1.0 : 0.0;

    this.montage.update(this.director.loopTime, isFree);
    this.pyro.update(this.elapsed, rawDt * this.particleScale, rocketDt);
    this.horizon.update(this.elapsed, rawDt, this.camera.position);

    const musicKick = Math.max(this.music.beatPulse, this.director.beatFlash);
    if (this.music.beatPulse > 0.35 && !this.montage.active && !this.director.inVocalSlowMo) {
      this.director.addShake(this.music.beatPulse * 0.16);
    }
    // Calm, razor-sharp non-glaring bloom during Acts 1-4 flight (`~0.34-0.48`, threshold `0.62`),
    // then smoothly swells into lush, radiant molten-gold bloom across the entire `25.0s-30.0s` `2027` + waterfall finale!
    const tLoop = this.director.loopTime;
    const isFinaleBloom = tLoop >= 25.0;
    // Ease glow smoothly down during late 28.5s-30.0s fadeout so dying golden embers stay silky round!
    const lateFade = tLoop > 28.5 ? Math.max(0, 1 - (tLoop - 28.5) / 1.45) : 1.0;
    const climaxBoost =
      tLoop >= 27.0 && tLoop <= 29.8
        ? 0.14 + 0.14 * lateFade
        : isFinaleBloom
          ? 0.18
          : 0.0;
    const slowMoWarmth = isParticleSlowMo ? 0.06 : 0.0;
    const targetBloom = (isFinaleBloom ? 0.42 : 0.34) + climaxBoost + slowMoWarmth + this.music.bassEnergy * 0.06 + musicKick * 0.08;
    // Never drop threshold below 0.58 (prevents UnrealBloomPass finite-kernel square halos on pinpoint sparks!)
    const targetThreshold = isFinaleBloom ? 0.58 : 0.64;
    this.bloomPass.strength = THREE.MathUtils.lerp(this.bloomPass.strength, targetBloom, Math.min(1, rawDt * 10));
    this.bloomPass.threshold = THREE.MathUtils.lerp(this.bloomPass.threshold, targetThreshold, Math.min(1, rawDt * 8));
    // Smoothly ramp firework shader glow ONLY during the 25.0s-30.0s finale (easing gently on late fadeout)
    const targetGlowMul = isFinaleBloom ? 1.08 + 0.34 * lateFade : 1.0;
    if (this.pyro.ribbonMat && this.pyro.ribbonMat.uniforms.uGlowMul) {
      const gCur = this.pyro.ribbonMat.uniforms.uGlowMul.value;
      const gNext = THREE.MathUtils.lerp(gCur, targetGlowMul, Math.min(1, rawDt * 6));
      this.pyro.ribbonMat.uniforms.uGlowMul.value = gNext;
      this.pyro.sparkMat.uniforms.uGlowMul.value = gNext;
    }

    let sIdx = 0;
    for (let i = SUBTITLES.length - 1; i >= 0; i--) {
      if (this.director.loopTime >= SUBTITLES[i].t) {
        sIdx = i;
        break;
      }
    }
    if (sIdx !== this.lastSubIdx) {
      this.lastSubIdx = sIdx;
      const own = SUBTITLES[sIdx].cn === null;
      this.el.subCn.textContent = own ? this.gift.note || DEFAULT_NOTE : SUBTITLES[sIdx].cn;
      this.el.subCn.classList.toggle('is-promise', own);
    }

    // Adaptive Planar Mirror Reflection pass (Tier 3 skips redraw behind photos to keep beat-cuts locked on-time!)
    if (!(this._perfTier === 3 && this.montage.active)) {
      const reflStep = this.montage.active ? this._reflectInterval * 2 : this._reflectInterval;
      this.horizon.renderReflection(this.renderer, this.camera, !!this._forceReflect, this._noReflect, reflStep);
      this._forceReflect = false;
    }
    this.composer.render();
  }
}

const start = () => {
  try {
    new FPVFireworksApp();
  } catch (e) {
    // No 3D here (some in-app viewers): say so, with the reason, instead of sitting black behind a dead button.
    needsBrowser.hidden = false;
    needsBrowser.className = 'failed';
    needsBrowser.firstChild.textContent = '这里放不了这场烟花';
    needsBrowser.querySelector('small').textContent = '请换一个浏览器打开';
    needsBrowser.append(Object.assign(document.createElement('small'), { textContent: String((e && e.message) || e).slice(0, 90) }));
    throw e;
  }
};
// Loaded as a separate file, this script can arrive after the page has finished loading.
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', start);
else start();
