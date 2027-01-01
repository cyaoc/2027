// Text written in sparks: bursts open from its centre, hangs, then falls away. Used for the name and for the 10-to-1 countdown.
// It lives in camera space and is sized from the viewport, so it is centred and uncut on a phone or a wide screen alike.
import * as THREE from 'three';

const DIST = 90;
const FONT_PX = 300;
const STEP_PX = 9;

// Sample the string into points in em units (1 = one character tall), with its measured width in em.
function sampleText(text, perNode) {
  const n = Math.max(1, Array.from(text).length);
  const W = n * FONT_PX + 160;
  const H = 440;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // the same heavy sans as the closing "2027", so the countdown and the year read as one set
  g.font = `900 ${FONT_PX}px "PingFang SC", "Microsoft YaHei", "Heiti SC", "Noto Sans SC", "Helvetica Neue", "Arial Black", sans-serif`;
  g.fillText(text, W / 2, H / 2 + 8, W - 40);
  const data = g.getImageData(0, 0, W, H).data;
  const ink = (x, y) => data[(y * W + x) * 4 + 3] > 140;
  const out = []; // x, y, z, core, r1, r2, r3
  const jit = STEP_PX * 0.5;
  for (let y = STEP_PX; y < H - STEP_PX; y += STEP_PX) {
    for (let x = STEP_PX; x < W - STEP_PX; x += STEP_PX) {
      if (!ink(x, y)) continue;
      const edge = !ink(x - STEP_PX, y) || !ink(x + STEP_PX, y) || !ink(x, y - STEP_PX) || !ink(x, y + STEP_PX);
      for (let k = 0; k < perNode; k++) {
        out.push(
          (x + (Math.random() - 0.5) * 2 * jit - W / 2) / FONT_PX,
          (H / 2 - y + (Math.random() - 0.5) * 2 * jit) / FONT_PX,
          (Math.random() - 0.5) * 0.06,
          edge && k % 2 ? 0 : 1,
          Math.random(), Math.random(), Math.random()
        );
      }
    }
  }
  // measured width, so Latin names (narrow letters) are sized as large as CJK ones
  return { data: new Float32Array(out), wEm: Math.max(1, Math.min(W - 40, g.measureText(text).width) / FONT_PX) };
}

export class SparkText {
  // o.start: loop time of the burst. o.form / hold / stagger / fade: seconds to open, to hang, to let go one by one, and to die out.
  // o.hot: seconds it stays white-hot. o.gain: brightness once settled. o.drift: sideways scatter as it falls. o.edge: colour of the outer sparks.
  // o.w / o.h: the most of the view's width and height it may take. o.y: centre, as a fraction of the half height.
  constructor(scene, text, perNode, o) {
    this.o = o;
    this.perNode = perNode;
    this.life = o.hold + o.stagger + o.fade;
    this.wEm = 1;
    this.uniforms = {
      uT: { value: 0 },
      uPx: { value: 1 },
      uK: { value: new THREE.Vector4(o.form, o.hold, o.stagger, o.fade) },
      uL: { value: new THREE.Vector3(o.hot, o.gain, o.drift) },
      uEdge: { value: new THREE.Color(o.edge) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute float aCore;
        attribute vec3 aRand;
        uniform float uT, uPx;
        uniform vec4 uK;
        uniform vec3 uL;
        uniform vec3 uEdge;
        varying vec3 vCol;
        void main() {
          float open = 1.0 - pow(1.0 - clamp(uT / uK.x, 0.0, 1.0), 3.0);
          vec3 p = position * open;
          p.xy += (aRand.xy - 0.5) * 0.028 * sin(uT * 5.0 + aRand.z * 40.0); // each spark breathes a little
          p.y -= 0.018 * uT;
          float rel = max(0.0, uT - uK.y - aRand.x * uK.z);                  // let go a few at a time
          p.x += (aRand.y - 0.3) * uL.z * rel;
          p.y -= 1.1 * rel * rel + 0.12 * rel;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          float hot = 1.0 - smoothstep(0.0, uL.x, uT);                       // white-hot as it bursts
          float fade = 1.0 - smoothstep(0.2 * uK.w, uK.w, rel);
          float tw = 0.74 + 0.26 * sin(uT * 7.0 + aRand.z * 63.0);
          vec3 base = mix(uEdge, vec3(1.0, 0.93, 0.9), aCore);
          vCol = mix(base, vec3(1.0, 0.97, 0.92), hot) * (uL.y + 1.5 * hot) * tw * fade;
          gl_PointSize = max(1.5, (aCore > 0.5 ? 1.9 : 1.5) * (0.75 + 0.5 * aRand.y) * uPx);
        }`,
      fragmentShader: `
        varying vec3 vCol;
        void main() {
          float r = length(gl_PointCoord - 0.5);
          if (r > 0.5) discard;
          gl_FragColor = vec4(vCol * exp(-r * r * 14.0) * (1.0 - smoothstep(0.4, 0.5, r)), 1.0);
        }`,
    });
    this.points = new THREE.Points(new THREE.BufferGeometry(), mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 21;
    this.points.visible = false;
    scene.add(this.points);
    this.setText(text);
  }

  setText(text) {
    const { data, wEm } = sampleText(text, this.perNode);
    this.wEm = wEm;
    const buf = new THREE.InterleavedBuffer(data, 7);
    this.points.geometry.dispose();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.InterleavedBufferAttribute(buf, 3, 0));
    geo.setAttribute('aCore', new THREE.InterleavedBufferAttribute(buf, 1, 3));
    geo.setAttribute('aRand', new THREE.InterleavedBufferAttribute(buf, 3, 4));
    this.points.geometry = geo;
  }

  update(director, dpr = 1) {
    const o = this.o;
    const t = director.loopTime - o.start;
    this.points.visible = director.mode === 'auto' && t >= 0 && t < this.life;
    if (!this.points.visible) return;
    const cam = director.camera;
    const halfH = DIST * Math.tan(THREE.MathUtils.degToRad(cam.fov) * 0.5);
    const em = Math.min((halfH * cam.aspect * 2 * o.w) / this.wEm, halfH * 2 * o.h) * (1 + o.grow * t);
    this.points.quaternion.copy(cam.quaternion);
    this.points.position.set(0, halfH * o.y, -DIST).applyQuaternion(cam.quaternion).add(cam.position);
    this.points.scale.setScalar(em);
    this.uniforms.uT.value = t;
    this.uniforms.uPx.value = ((em / (2 * halfH)) * window.innerHeight * dpr) / 110;
  }
}
