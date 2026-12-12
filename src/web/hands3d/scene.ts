// The 3D hands: an 88-key keyboard and two procedural hands (palm, forearm and sleeve as one loft, fingers with
// inverse kinematics, contour line, finger-number badges, the middle C marker) drawn with three.js.
//
// This file only draws. Where every fingertip is at a moment comes from motion.ts (`HandsFrame`), which derives it
// from the notes by rules; nothing here knows a piece. The module is loaded lazily (Hands3DPanel.tsx), so three.js
// is not part of the practice page's first bundle.
//
// Units: one white key = 1, x = 0 at middle C, y up from the white key tops, z towards the player.

import {
  ACESFilmicToneMapping, BackSide, BoxGeometry, BufferGeometry, CanvasTexture, Color, DirectionalLight, ExtrudeGeometry, Float32BufferAttribute, Fog,
  GreaterDepth, Group, HemisphereLight, LatheGeometry, Material, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFSoftShadowMap,
  PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Shape, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, Texture, TorusGeometry,
  Vector2, Vector3, WebGLRenderer,
} from 'three';
import { HAND_COLOURS, handToneColours, type HandTone } from '../../shared/handTones';
import type { Finger, Hand } from '../../shared/score';
import { BLACK_TOP, isBlack, KEY_DIP, keyX, type Focus, type HandSample, type HandsFrame } from './motion';

const KEY_LOW = 21; // A0
const KEY_HIGH = 108; // C8
const X_LOW = keyX(KEY_LOW);
const X_HIGH = keyX(KEY_HIGH);
const X_MID = (X_LOW + X_HIGH) / 2;
const WHITE_COUNT = X_HIGH - X_LOW + 1;

const STAGE = 0x16181c;
const WHITE = new Color(0xf1efe8);
const BLACK = new Color(0x17191c);
const PRESS = new Color(0x5fb8ad);
const TEAL = new Color(0x5fb8ad);

const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
const UP = V(0, 1, 0);

// rounded box without addons: a rounded-rect cross-section extruded along z, centred
function roundedBox(w: number, h: number, d: number, r: number): BufferGeometry {
  const s = new Shape();
  const x = w / 2 - r;
  const y = h / 2 - r;
  s.absarc(x, y, r, 0, Math.PI / 2);
  s.absarc(-x, y, r, Math.PI / 2, Math.PI);
  s.absarc(-x, -y, r, Math.PI, Math.PI * 1.5);
  s.absarc(x, -y, r, Math.PI * 1.5, Math.PI * 2);
  const g = new ExtrudeGeometry(s, { depth: d - 2 * r, bevelEnabled: true, bevelSize: 0, bevelThickness: r, bevelSegments: 1, curveSegments: 3 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  return g;
}

// tapered capsule along +y: joint sphere r0 at the origin, r1 at y = L; `blush` reddens the tip (vertex colours)
function taperGeo(r0: number, r1: number, L: number, blush = 0): BufferGeometry {
  const pts: Vector2[] = [];
  const tilt = Math.asin(Math.max(-1, Math.min(1, (r0 - r1) / L)));
  for (let i = 0; i <= 8; i++) {
    const a = -Math.PI / 2 + (i / 8) * (Math.PI / 2 + tilt);
    pts.push(new Vector2(Math.max(1e-4, r0 * Math.cos(a)), r0 * Math.sin(a)));
  }
  for (let i = 0; i <= 8; i++) {
    const a = tilt + (i / 8) * (Math.PI / 2 - tilt);
    pts.push(new Vector2(Math.max(1e-4, r1 * Math.cos(a)), L + r1 * Math.sin(a)));
  }
  const g = new LatheGeometry(pts, 22);
  const c: number[] = [];
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const k = blush * Math.max(0, Math.min(1, (pos.getY(i) / L - 0.25) / 0.75));
    c.push(1, 1 - 0.2 * k, 1 - 0.2 * k);
  }
  g.setAttribute('color', new Float32BufferAttribute(c, 3));
  return g;
}

interface Section { z: number; x: number; y: number; w: number; h: number; n: number }

// lofted tube of superelliptic cross-sections (in x–y) along z; closed with a fan at the last section
function loftGeo(sections: Section[], sub = 6, warp: ((p: Vector3) => void) | null = null): BufferGeometry {
  const keys = ['z', 'x', 'y', 'w', 'h', 'n'] as const;
  const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
    0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  const rings: Section[] = [];
  for (let i = 0; i < sections.length - 1; i++) {
    for (let k = 0; k < sub; k++) {
      const o = {} as Section;
      for (const key of keys) o[key] = cr(sections[Math.max(0, i - 1)][key], sections[i][key], sections[i + 1][key], sections[Math.min(sections.length - 1, i + 2)][key], k / sub);
      rings.push(o);
    }
  }
  rings.push({ ...sections[sections.length - 1] });
  const M = 36;
  const pos: number[] = [];
  const idx: number[] = [];
  const sp = (v: number, n: number) => Math.sign(v) * Math.pow(Math.abs(v), 2 / n);
  for (const r of rings) {
    for (let j = 0; j < M; j++) {
      const a = (j / M) * Math.PI * 2;
      const p = V(r.x + Math.max(0, r.w) * sp(Math.cos(a), r.n), r.y + Math.max(0, r.h) * sp(Math.sin(a), r.n), r.z);
      warp?.(p);
      pos.push(p.x, p.y, p.z);
    }
  }
  for (let ri = 0; ri < rings.length - 1; ri++) {
    for (let j = 0; j < M; j++) {
      const a = ri * M + j;
      const b = ri * M + ((j + 1) % M);
      idx.push(a, a + M, b, b, a + M, b + M);
    }
  }
  const last = rings.length - 1;
  const centre = V(rings[last].x, rings[last].y, rings[last].z);
  warp?.(centre);
  const ci = pos.length / 3;
  pos.push(centre.x, centre.y, centre.z);
  for (let j = 0; j < M; j++) idx.push(last * M + j, ci, last * M + ((j + 1) % M));
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const whiteColours = (g: BufferGeometry) => {
  g.setAttribute('color', new Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
  return g;
};

// ------------------------------------------------------------------ the hand (modelled as a right hand)
// Hand-local coordinates: x from the thumb to the little finger in white keys from the thumb's natural key, y up
// from the key tops, z towards the player. The left hand is the same group mirrored with scale.x = -1.

interface FingerDef { K: Vector3; len: number[]; r: number[] }
const FINGERS: Record<2 | 3 | 4 | 5, FingerDef> = {
  2: { K: V(1.12, 2.2, 4.15), len: [1.75, 1.05, 0.82], r: [0.4, 0.36, 0.33, 0.29] },
  3: { K: V(2.02, 2.28, 3.98), len: [1.95, 1.2, 0.86], r: [0.41, 0.37, 0.34, 0.3] },
  4: { K: V(2.9, 2.2, 4.14), len: [1.85, 1.1, 0.8], r: [0.39, 0.35, 0.32, 0.285] },
  5: { K: V(3.72, 1.96, 4.48), len: [1.45, 0.85, 0.72], r: [0.35, 0.31, 0.285, 0.255] },
};
const PITCH = -0.12;
const COUPLE = 0.66;
const LIMITS: [number, number][] = [[-0.4, 1.3], [0.05, 1.7]];
// thumb: saddle joint near the wrist on the side of the palm, metacarpal (thenar) + two phalanges
const THUMB = { K: V(0.9, 1.62, 6.0), len: [1.9, 1.35, 1.1], r: [0.6, 0.44, 0.39, 0.34], couple: 0.75, lim: [[-0.15, 1.0], [0.0, 1.5]] as [number, number][] };
const fingerDef = (f: number): FingerDef => (f === 1 ? THUMB : FINGERS[f as 2 | 3 | 4 | 5]);

// palm + wrist + forearm as one loft (back → front), flat-ish superellipse sections
const ARM_SECTIONS: Section[] = [
  { z: 34.0, x: 4.9, y: 3.6, w: 1.6, h: 1.3, n: 2.2 },
  { z: 19.0, x: 3.5, y: 2.5, w: 1.38, h: 1.12, n: 2.2 },
  { z: 13.0, x: 2.95, y: 2.1, w: 1.2, h: 0.95, n: 2.2 },
  { z: 9.6, x: 2.58, y: 1.84, w: 1.06, h: 0.76, n: 2.4 },
  { z: 7.8, x: 2.42, y: 1.78, w: 1.08, h: 0.66, n: 2.6 }, // wrist
  { z: 6.8, x: 2.34, y: 1.8, w: 1.5, h: 0.68, n: 2.8 },
  { z: 5.6, x: 2.36, y: 1.86, w: 1.86, h: 0.64, n: 3.0 },
  { z: 4.6, x: 2.4, y: 1.92, w: 1.96, h: 0.56, n: 3.0 }, // knuckle row
  { z: 4.06, x: 2.4, y: 1.95, w: 1.9, h: 0.42, n: 2.6 },
  { z: 3.84, x: 2.4, y: 1.95, w: 1.72, h: 0.2, n: 2.2 },
];
// shirt sleeve over the forearm
const SLEEVE_SECTIONS: Section[] = [
  { z: 34.0, x: 4.9, y: 3.6, w: 1.8, h: 1.5, n: 2.1 },
  { z: 19.0, x: 3.5, y: 2.5, w: 1.56, h: 1.3, n: 2.1 },
  { z: 14.0, x: 3.04, y: 2.17, w: 1.42, h: 1.16, n: 2.1 },
  { z: 11.6, x: 2.8, y: 2.0, w: 1.34, h: 1.06, n: 2.1 },
  { z: 11.2, x: 2.76, y: 1.97, w: 1.3, h: 1.02, n: 2.1 },
  { z: 11.05, x: 2.75, y: 1.96, w: 1.0, h: 0.72, n: 2.2 },
];
const palmWarp = (p: Vector3) => {
  // the knuckle row is an arc and drops towards the little finger
  const front = Math.max(0, Math.min(1, (6.5 - p.z) / 2.2));
  const dx = p.x - 2.0;
  p.z += front * front * 0.115 * dx * dx;
  p.y -= front * 0.075 * Math.max(0, dx) * Math.max(0, dx);
};

// damped least-squares solve of a planar 3-link chain with 2 DOF (last joint coupled); deterministic (fixed start)
function planar(len: number[], phisOf: (a: number[]) => number[], tu: number, tv: number, a: number[], lim: [number, number][]): number[] {
  const tip = (q: number[]): [number, number] => {
    const ph = phisOf(q);
    let u = 0;
    let v = 0;
    for (let k = 0; k < ph.length; k++) {
      u += len[k] * Math.cos(ph[k]);
      v += len[k] * Math.sin(ph[k]);
    }
    return [u, v];
  };
  for (let it = 0; it < 24; it++) {
    const [u, v] = tip(a);
    const eu = tu - u;
    const ev = tv - v;
    if (eu * eu + ev * ev < 1e-7) break;
    const e = 1e-4;
    const [u0, v0] = tip([a[0] + e, a[1]]);
    const [u1, v1] = tip([a[0], a[1] + e]);
    const j00 = (u0 - u) / e;
    const j01 = (u1 - u) / e;
    const j10 = (v0 - v) / e;
    const j11 = (v1 - v) / e;
    const lam = 0.03;
    const a00 = j00 * j00 + j10 * j10 + lam;
    const a01 = j00 * j01 + j10 * j11;
    const a11 = j01 * j01 + j11 * j11 + lam;
    const b0 = j00 * eu + j10 * ev;
    const b1 = j01 * eu + j11 * ev;
    const det = a00 * a11 - a01 * a01;
    const s0 = (a11 * b0 - a01 * b1) / det;
    const s1 = (a00 * b1 - a01 * b0) / det;
    const sl = Math.hypot(s0, s1);
    const k = sl > 0.5 ? 0.5 / sl : 1;
    a[0] = Math.min(lim[0][1], Math.max(lim[0][0], a[0] + s0 * k));
    a[1] = Math.min(lim[1][1], Math.max(lim[1][0], a[1] + s1 * k));
  }
  return phisOf(a);
}

function badgeTexture(text: string, state: 'idle' | 'cue' | 'active'): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.arc(64, 64, 54, 0, Math.PI * 2);
  g.fillStyle = state === 'active' ? '#5fb8ad' : state === 'cue' ? '#e6fffb' : 'rgba(22,26,30,0.78)';
  g.fill();
  g.lineWidth = state === 'cue' ? 10 : 6;
  g.strokeStyle = state === 'active' ? '#e6fffb' : state === 'cue' ? '#2f8f84' : 'rgba(255,255,255,0.35)';
  g.stroke();
  g.fillStyle = state === 'idle' ? '#ffffff' : '#0d2a27';
  g.font = 'bold 72px Inter, system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 64, 69);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

interface FingerState {
  segs: Mesh[];
  sprite: Sprite;
  mat: MeshStandardMaterial;
  joints: Vector3[];
  err: number;
  badge: 'idle' | 'cue' | 'active';
  tex: Record<'idle' | 'cue' | 'active', Texture>;
}

interface Shared {
  palm: BufferGeometry;
  sleeve: BufferGeometry;
  sleeveMat: MeshStandardMaterial;
}

class HandRig {
  readonly group = new Group();
  private body = new Group();
  private web: Mesh;
  private fingers: FingerState[] = [];
  private xray: MeshBasicMaterial;
  private skins: MeshStandardMaterial[] = [];
  private nail = new MeshStandardMaterial({ color: 0xf8d9cc, roughness: 0.25 });
  private crease = new MeshStandardMaterial({ color: 0xb06a4c, roughness: 0.8 });
  private rim = { color: { value: new Color(1.0, 0.8, 0.66) }, k: { value: 0.42 } };
  // inverted-hull contour: back faces pushed out along the normal
  private outline = new ShaderMaterial({
    uniforms: { w: { value: 0.036 }, color: { value: new Color(0x200c06) } },
    vertexShader: 'uniform float w; void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normalize(normal) * w, 1.0); }',
    fragmentShader: 'uniform vec3 color; void main(){ gl_FragColor = vec4(color, 1.0); }',
    side: BackSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4,
  });
  // scratch, avoids per-frame garbage
  private px = new Vector3();
  private pz = new Vector3();
  private pm = new Matrix4();
  readonly side: 1 | -1;

  constructor(readonly hand: Hand, scene: Scene, shared: Shared) {
    this.side = hand === 'R' ? 1 : -1;
    this.group.scale.x = this.side;
    scene.add(this.group);
    this.group.add(this.body);
    const skin = this.makeSkin();
    const add = (geo: BufferGeometry, mat: Material, parent: Group | Mesh = this.group) => {
      const m = new Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      m.add(new Mesh(geo, this.outline));
      parent.add(m);
      return m;
    };
    add(shared.palm, skin, this.body);
    add(shared.sleeve, shared.sleeveMat, this.body);
    // web of skin between palm and thumb (follows the thumb's base joint)
    this.web = add(taperGeo(0.44, 0.4, 1), skin);
    for (const f of [2, 3, 4, 5] as const) {
      const d = FINGERS[f];
      const k = add(whiteColours(new SphereGeometry(d.r[0] * 1.04, 20, 14)), skin, this.body);
      k.position.copy(d.K).add(V(0, -0.02, 0.12));
    }
    for (let f = 1; f <= 5; f++) {
      const d = fingerDef(f);
      const mat = this.makeSkin();
      const segs = d.len.map((l, k) => add(taperGeo(d.r[k], d.r[k + 1], l, k === 2 ? 1 : 0), mat));
      // joint creases on the back of the middle and end joints
      for (const k of f === 1 ? [2] : [1, 2]) {
        const crease = new Mesh(new TorusGeometry(d.r[k] * 0.99, 0.024, 6, 18, Math.PI * 0.62), this.crease);
        crease.rotation.set(Math.PI / 2, 0, 0); // ring around the finger axis (y) …
        crease.rotation.order = 'YXZ';
        crease.rotation.y = -Math.PI * 0.19; // … centred on the dorsal side (+z)
        crease.position.y = 0.02;
        segs[k].add(crease);
      }
      // soft nail on the last phalanx
      const L = d.len[2];
      const r = d.r[3];
      const nail = new Mesh(new SphereGeometry(1, 16, 12), this.nail);
      nail.scale.set(r * 0.74, L * 0.3, r * 0.3);
      nail.position.set(0, L * 0.74, r * 0.8);
      nail.rotation.x = 0.06;
      segs[2].add(nail);
      const tex = { idle: badgeTexture(String(f), 'idle'), cue: badgeTexture(String(f), 'cue'), active: badgeTexture(String(f), 'active') };
      const sprite = new Sprite(new SpriteMaterial({ map: tex.idle, depthTest: false, transparent: true }));
      sprite.scale.set(0.8, 0.8, 1);
      sprite.renderOrder = 10;
      scene.add(sprite);
      this.fingers.push({ segs, sprite, mat, joints: [], err: 0, badge: 'idle', tex });
    }
    // x-ray ghost of the thumb, shown only where it is hidden (thumb under the palm)
    this.xray = new MeshBasicMaterial({ color: 0x8fe6da, transparent: true, opacity: 0, depthFunc: GreaterDepth, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -40 });
    for (const seg of this.fingers[0].segs.slice(2)) {
      const g = new Mesh(seg.geometry, this.xray);
      g.renderOrder = 5;
      seg.add(g);
    }
  }

  private makeSkin(): MeshStandardMaterial {
    const m = new MeshStandardMaterial({ color: 0xe7a27a, roughness: 0.62, metalness: 0, emissive: new Color(0), vertexColors: true });
    // soft warm fresnel rim so the silhouette reads against the dark stage
    m.onBeforeCompile = (sh) => {
      sh.uniforms.rimColor = this.rim.color;
      sh.uniforms.rimK = this.rim.k;
      sh.fragmentShader = 'uniform vec3 rimColor; uniform float rimK;\n' + sh.fragmentShader.replace(
        '#include <opaque_fragment>',
        'float rimF = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 2.6);\n outgoingLight += rimColor * rimF * rimK;\n#include <opaque_fragment>',
      );
    };
    this.skins.push(m);
    return m;
  }

  /** skin tone from the shared palette; 'neutral' = a glove in the light tint of the hand colour */
  setTone(tone: HandTone): void {
    const colours = handToneColours(tone);
    const glove = !colours;
    const c = new Color(colours ? colours.skin : HAND_COLOURS[this.hand]);
    if (glove) c.lerp(new Color(0xffffff), 0.58);
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    const dark = Math.max(0, Math.min(1, (0.62 - hsl.l) / 0.4)); // 0 for light tones … 1 for the darkest
    for (const m of this.skins) m.color.copy(c);
    this.crease.color.copy(c).multiplyScalar(0.7);
    this.nail.color.copy(c).lerp(new Color(glove ? 0xffffff : 0xffe6dc), glove ? 0 : 0.5);
    this.nail.roughness = glove ? 0.62 : 0.25;
    this.outline.uniforms.color.value.copy(c).multiplyScalar(0.12);
    // dark skin on the dark stage needs a stronger, lighter rim; light skin on white keys relies on the contour
    this.rim.color.value.copy(c).lerp(new Color(glove ? 0xffffff : 0xffd9bd), 0.7);
    this.rim.k.value = 0.38 + 0.5 * dark;
  }

  // place one segment: origin at joint p, +y along dir, +z = dorsal side
  private place(seg: Mesh, p: Vector3, dir: Vector3, dorsal: Vector3): void {
    const x = this.px.crossVectors(dir, dorsal).normalize();
    const z = this.pz.crossVectors(x, dir).normalize();
    seg.position.copy(p);
    seg.quaternion.setFromRotationMatrix(this.pm.makeBasis(x, dir, z));
  }

  // fingers 2..5 bend in the vertical plane through knuckle and target
  private solveFinger(f: 2 | 3 | 4 | 5, target: Vector3, lift: number): void {
    const d = FINGERS[f];
    const st = this.fingers[f - 1];
    const base = d.K.clone();
    base.y += lift;
    const hx = target.x - base.x;
    const hz = target.z - base.z;
    const hd = Math.hypot(hx, hz) || 1e-6;
    const h = V(hx / hd, 0, hz / hd);
    // angles below the horizontal: knuckle a0, middle joint a1, end joint coupled
    const phis = planar(d.len, (a) => [PITCH + a[0], PITCH + a[0] + a[1], PITCH + a[0] + a[1] * (1 + COUPLE)], hd, base.y - target.y, [0.55, 0.85], LIMITS);
    const p = base.clone();
    st.joints = [p.clone()];
    phis.forEach((phi, k) => {
      const dir = h.clone().multiplyScalar(Math.cos(phi)).addScaledVector(UP, -Math.sin(phi));
      const dorsal = h.clone().multiplyScalar(Math.sin(phi)).addScaledVector(UP, Math.cos(phi));
      this.place(st.segs[k], p, dir, dorsal);
      p.addScaledVector(dir, d.len[k]);
      st.joints.push(p.clone());
    });
    st.err = p.distanceTo(target);
  }

  // thumb: chain in the plane through saddle joint, target and a pole pointing out and up (joint bows away from the palm)
  private solveThumb(target: Vector3, lift: number): void {
    const d = THUMB;
    const st = this.fingers[0];
    const base = d.K.clone();
    base.y += lift;
    const to = target.clone().sub(base);
    const dist = to.length();
    const A = to.clone().normalize();
    const pole = V(-1, 0.45, 0);
    const B = pole.addScaledVector(A, -pole.dot(A)).normalize();
    const phis = planar(d.len, (a) => [a[0], a[0] - a[1], a[0] - a[1] * (1 + d.couple)], dist, 0, [0.3, 0.45], d.lim);
    const p = base.clone();
    st.joints = [p.clone()];
    const dorsalRef = B.clone().multiplyScalar(0.55).addScaledVector(UP, 0.85);
    phis.forEach((phi, k) => {
      const dir = A.clone().multiplyScalar(Math.cos(phi)).addScaledVector(B, Math.sin(phi));
      this.place(st.segs[k], p, dir, dorsalRef);
      p.addScaledVector(dir, d.len[k]);
      st.joints.push(p.clone());
    });
    st.err = p.distanceTo(target);
  }

  setVisible(on: boolean): void {
    this.group.visible = on;
    for (const f of this.fingers) f.sprite.visible = on;
  }

  /** `s.tips` are fingertip centres in the scene */
  update(s: HandSample, cue: Finger[]): void {
    const side = this.side;
    const hx = s.anchor;
    this.group.position.set(hx, 0, s.reach);
    this.body.position.y = s.lift;
    this.xray.opacity = 0.5 * s.ghost;
    for (let f = 1; f <= 5; f++) {
      const st = this.fingers[f - 1];
      if (f === 2) {
        const w0 = V(1.02, 1.86 + s.lift, 4.9);
        const w1 = this.fingers[0].joints[1].clone().lerp(this.fingers[0].joints[0], 0.12);
        const dir = w1.sub(w0);
        const len = dir.length();
        this.place(this.web, w0, dir.normalize(), UP);
        this.web.scale.y = len;
      }
      const t = s.tips[f - 1];
      const local = V((t.x - hx) * side, t.y, t.z - s.reach);
      if (f === 1) this.solveThumb(local, s.lift);
      else this.solveFinger(f as 2 | 3 | 4 | 5, local, s.lift);
      const active = s.active.includes(f as Finger);
      const badge = active ? 'active' : cue.includes(f as Finger) ? 'cue' : 'idle';
      if (badge !== st.badge) {
        st.badge = badge;
        (st.sprite.material as SpriteMaterial).map = st.tex[badge];
        st.sprite.scale.setScalar(badge === 'idle' ? 0.8 : 0.95);
      }
      st.mat.emissive.copy(TEAL).multiplyScalar(active ? 0.16 : badge === 'cue' ? 0.07 : 0);
      // number badge floats above the middle joint
      const j = f === 1 ? st.joints[1].clone().lerp(st.joints[2], 0.6) : st.joints[0].clone().lerp(st.joints[1], 0.62);
      st.sprite.position.set(hx + side * j.x, j.y + 0.5, j.z + s.reach);
    }
  }

  disposeTextures(): void {
    for (const f of this.fingers) for (const t of Object.values(f.tex)) t.dispose();
  }

  /** largest distance between a fingertip and its target (0 = every key reached), for tests */
  maxError(): number {
    return Math.max(...this.fingers.map((f) => f.err));
  }
}

// ------------------------------------------------------------------ the scene

export interface SceneFrame {
  hands: HandsFrame['hands'];
  /** keys held down by something else than the drawn hands (the learner): pitch → 0..1 */
  keys?: Map<number, number>;
  /** keys to point out (the next notes): pitch → 0..1 */
  marks?: Map<number, number>;
  focus: Focus;
}

/** critically damped spring */
function spring(x: number, v: number, target: number, dt: number, omega: number): [number, number] {
  const f = 1 + 2 * dt * omega;
  const hoo = dt * omega * omega;
  const hhoo = dt * hoo;
  const det = 1 / (f + hhoo);
  return [(f * x + dt * v + hhoo * target) * det, (v + hoo * (target - x)) * det];
}

const FOV = 27;
const CAM_YAW = 0.34;
const CAM_PITCH = 0.9;

export class HandScene {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 2, 0.1, 220);
  private rigs: Record<Hand, HandRig>;
  private keys = new Map<number, { mesh: Mesh; mat: MeshStandardMaterial; down: number; mark: number; black: boolean }>();
  private cam = { x: 0, vx: 0, side: 0, vside: 0, dist: 30, vdist: 0, set: false };
  private aspect = 2;
  private height = 200;
  private frames = 0;
  private sun: DirectionalLight;

  /** throws when WebGL is not available */
  constructor(canvas: HTMLCanvasElement, opts: { tone: HandTone; middleC: string }) {
    // preserveDrawingBuffer stays off: it costs a copy per frame
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'default' });
    const r = this.renderer;
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFSoftShadowMap;
    r.toneMapping = ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    const scene = this.scene;
    scene.background = new Color(STAGE);
    scene.fog = new Fog(STAGE, 70, 150);

    scene.add(new HemisphereLight(0xfff4e6, 0x3a2c2a, 0.85));
    const sun = new DirectionalLight(0xffffff, 2.2);
    sun.position.set(X_MID - 8, 22, 12);
    sun.target.position.set(X_MID, 0, 0);
    scene.add(sun.target);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 1024);
    Object.assign(sun.shadow.camera, { left: -31, right: 31, top: 14, bottom: -14, near: 1, far: 60 });
    sun.shadow.bias = -0.0004;
    sun.shadow.radius = 4;
    scene.add(sun);
    this.sun = sun;
    const fill = new DirectionalLight(0xbfd8ff, 0.5);
    fill.position.set(10, 8, 16);
    scene.add(fill);

    // case and floor
    const caseMat = new MeshStandardMaterial({ color: 0x0f1013, roughness: 0.5, metalness: 0.2 });
    const back = new Mesh(new BoxGeometry(WHITE_COUNT + 2, 1.6, 2.2), caseMat);
    back.position.set(X_MID, 0.3, -4.1);
    back.receiveShadow = true;
    scene.add(back);
    const bed = new Mesh(new BoxGeometry(WHITE_COUNT + 2, 0.8, 7.4), caseMat);
    bed.position.set(X_MID, -1.0, 0.1);
    scene.add(bed);
    const floor = new Mesh(new PlaneGeometry(260, 200), new MeshStandardMaterial({ color: 0x1b1e23, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(X_MID, -1.4, 0);
    floor.receiveShadow = true;
    scene.add(floor);

    // the 88 keys
    const whiteGeo = roundedBox(0.95, 0.62, 6, 0.06);
    const blackGeo = roundedBox(0.56, 0.6, 3.9, 0.07);
    for (let p = KEY_LOW; p <= KEY_HIGH; p++) {
      const black = isBlack(p);
      const mat = new MeshStandardMaterial(black ? { color: BLACK.clone(), roughness: 0.38, emissive: new Color(0) } : { color: WHITE.clone(), roughness: 0.32 });
      const mesh = new Mesh(black ? blackGeo : whiteGeo, mat);
      mesh.position.set(keyX(p), black ? BLACK_TOP - 0.3 : -0.31, black ? -1.05 : 0);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
      this.keys.set(p, { mesh, mat, down: 0, mark: 0, black });
    }

    // middle C marker on the rail behind the keys: never hidden by a hand
    {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 160;
      const g = c.getContext('2d')!;
      g.fillStyle = '#6cc3b8';
      g.beginPath();
      g.moveTo(128, 156);
      g.lineTo(104, 122);
      g.lineTo(152, 122);
      g.closePath();
      g.fill();
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      const m = /^(\D+)(\d)$/.exec(opts.middleC);
      if (opts.middleC.endsWith('¹')) {
        // "c¹": the stroke as a raised digit
        g.font = 'bold 104px Inter, system-ui, sans-serif';
        g.fillText(opts.middleC.slice(0, -1), 112, 104);
        g.font = 'bold 60px Inter, system-ui, sans-serif';
        g.fillText('1', 162, 62);
      } else {
        g.font = `bold ${m ? 92 : 80}px Inter, system-ui, sans-serif`;
        g.fillText(opts.middleC, 128, 102);
      }
      const tex = new CanvasTexture(c);
      tex.colorSpace = SRGBColorSpace;
      tex.anisotropy = 8;
      const mark = new Sprite(new SpriteMaterial({ map: tex, transparent: true, fog: false }));
      mark.scale.set(2.4, 1.5, 1);
      mark.position.set(0, 1.95, -3.6);
      scene.add(mark);
    }

    const shared: Shared = {
      palm: whiteColours(loftGeo(ARM_SECTIONS, 6, palmWarp)),
      sleeve: loftGeo(SLEEVE_SECTIONS, 4),
      sleeveMat: new MeshStandardMaterial({ color: 0x4c5f8f, roughness: 0.85 }),
    };
    this.rigs = { R: new HandRig('R', scene, shared), L: new HandRig('L', scene, shared) };
    this.setTone(opts.tone);
  }

  setTone(tone: HandTone): void {
    this.rigs.R.setTone(tone);
    this.rigs.L.setTone(tone);
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.aspect = width / Math.max(1, height);
    this.height = height;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  /** how far the camera has to be away so that `span` white keys fit into the width (and the hands into the height) */
  private distFor(span: number): number {
    const t = Math.tan((FOV * Math.PI) / 360);
    const forWidth = span / (2 * t * this.aspect);
    // a low picture shows less of the hand from the same distance: step back a little (but stay close enough to read)
    const forHeight = 20 + Math.max(0, 200 - this.height) * 0.03;
    return Math.max(forHeight, Math.min(80, forWidth));
  }

  /**
   * Draw one frame. `dt` in seconds since the last frame; undefined = no way for the camera (first frame, seek,
   * reduced motion). Returns true while the camera is still on its way.
   */
  render(frame: SceneFrame, dt: number | undefined): boolean {
    const shown = new Set(frame.hands.map((h) => h.hand));
    for (const h of ['R', 'L'] as const) this.rigs[h].setVisible(shown.has(h));
    for (const h of frame.hands) this.rigs[h.hand].update(h, h.cue);

    // keys: down with the fingers (or the learner), tinted while they sound, pointed out when they come next
    const down = new Map<number, number>(frame.keys ?? []);
    for (const h of frame.hands) for (const [p, k] of h.keysDown) down.set(p, Math.max(down.get(p) ?? 0, k));
    for (const [p, key] of this.keys) {
      const d = down.get(p) ?? 0;
      const m = frame.marks?.get(p) ?? 0;
      if (d === key.down && m === key.mark) continue;
      key.down = d;
      key.mark = m;
      const tint = Math.max(d * 0.85, m * 0.34);
      if (key.black) {
        key.mesh.position.y = BLACK_TOP - 0.3 - 0.2 * d;
        key.mat.color.copy(BLACK).lerp(PRESS, tint * 0.8);
        key.mat.emissive.copy(PRESS).multiplyScalar(tint * 0.3);
      } else {
        key.mesh.position.y = -0.31 - KEY_DIP * d;
        key.mat.color.copy(WHITE).lerp(PRESS, tint);
      }
    }

    // camera: a player's view from above and behind that follows its target with a critically damped spring
    const c = this.cam;
    const dist = this.distFor(frame.focus.span);
    let moving = false;
    if (dt === undefined || !c.set || dt > 0.25) Object.assign(c, { x: frame.focus.x, vx: 0, side: frame.focus.side, vside: 0, dist, vdist: 0, set: true });
    else {
      [c.x, c.vx] = spring(c.x, c.vx, frame.focus.x, dt, 4.5);
      [c.side, c.vside] = spring(c.side, c.vside, frame.focus.side, dt, 3.5);
      [c.dist, c.vdist] = spring(c.dist, c.vdist, dist, dt, 3.5);
      moving = Math.abs(c.x - frame.focus.x) > 0.004 || Math.abs(c.side - frame.focus.side) > 0.004 || Math.abs(c.dist - dist) > 0.01
        || Math.abs(c.vx) > 0.01 || Math.abs(c.vside) > 0.01 || Math.abs(c.vdist) > 0.02;
    }
    // the view turns towards the thumb side of a single hand, so thumb and fingers stay visible
    // (less in a wide picture, where a turned keyboard would run diagonally through it)
    const yaw = -c.side * Math.min(CAM_YAW, 0.5 / this.aspect);
    const tx = c.x + 0.4 * c.side;
    const ty = 0.8;
    const tz = 1.2;
    this.camera.position.set(tx + c.dist * Math.cos(CAM_PITCH) * Math.sin(yaw), ty + c.dist * Math.sin(CAM_PITCH), tz + c.dist * Math.cos(CAM_PITCH) * Math.cos(yaw));
    this.camera.lookAt(tx, ty, tz);
    this.renderer.render(this.scene, this.camera);
    this.frames++;
    return moving;
  }

  /** for tests: frames drawn so far, and how well the fingers reach their keys */
  debug(): { frames: number; reachError: number; camera: number[] } {
    return { frames: this.frames, reachError: Math.max(this.rigs.R.group.visible ? this.rigs.R.maxError() : 0, this.rigs.L.group.visible ? this.rigs.L.maxError() : 0), camera: [this.cam.x, this.cam.side, this.cam.dist] };
  }

  /** free every GPU resource (geometries, materials, textures, the context) */
  dispose(): void {
    const geos = new Set<BufferGeometry>();
    const mats = new Set<Material>();
    this.scene.traverse((o) => {
      const m = o as Mesh | Sprite;
      if ((m as Mesh).geometry) geos.add((m as Mesh).geometry);
      const mat = (m as Mesh).material as Material | Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => mats.add(x));
      else if (mat) mats.add(mat);
    });
    for (const g of geos) g.dispose();
    for (const m of mats) {
      const map = (m as MeshBasicMaterial).map;
      if (map) map.dispose();
      m.dispose();
    }
    for (const rig of Object.values(this.rigs)) rig.disposeTextures();
    this.sun.shadow.map?.dispose();
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
