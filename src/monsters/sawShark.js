import * as THREE from 'three';
import { BASE_SHIP_STATS, ISLANDS } from '../config.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  surfaceDistance,
  tangentDirection,
  worldSurfaceDistance,
  worldTangentDirection,
  setSurfaceQuaternion,
  arbitraryTangent,
  advanceWorldPose,
  rotateAroundUp,
  projectLocalToSphere,
} from '../planet.js';
import { toonMat, glowMat, addInkEdges } from '../toon.js';
import { sound } from '../audio.js';
import { getSoftGlowTexture } from '../environment.js';
import { getBubbleTexture, getSprayTexture } from '../wakeVfx.js';
import {
  UP_Y,
  _tmpTan,
  _tmpRepel,
  _bastionPos,
  WARN_RING_GEO,
  makeHealthBarSprite,
  drawHealthBar,
  createCreatureStunRing,
} from './shared.js';

const _toTarget = new THREE.Vector3();
const _coneP = new THREE.Vector3();

let sharedSawBladeGeo = null;
let sharedHazardTex = null;
let sharedBodyGeo = null;
let sharedBellyGeo = null;
let sharedPecFinGeo = null;
let sharedPecTipGeo = null;
let sharedDorsalFinGeo = null;
let sharedTailGeo = null;
let sharedTailTipGeo = null;

function getHazardDiscTexture() {
  if (sharedHazardTex) return sharedHazardTex;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f2bc2e';
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(size * 0.5, size * 0.5);
  ctx.rotate(-Math.PI * 0.25);
  ctx.fillStyle = '#262b30';
  for (let x = -size; x <= size; x += 48) {
    ctx.fillRect(x, -size, 22, size * 2);
  }
  ctx.restore();

  // Soft steel border ring so the stripes sit cleanly inside the saw teeth
  ctx.strokeStyle = '#9aa8b2';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.5, size * 0.48, 0, Math.PI * 2);
  ctx.stroke();

  sharedHazardTex = new THREE.CanvasTexture(c);
  sharedHazardTex.colorSpace = THREE.SRGBColorSpace;
  return sharedHazardTex;
}

function getCircularSawBladeGeo() {
  if (sharedSawBladeGeo) return sharedSawBladeGeo;
  const shape = new THREE.Shape();
  const teeth = 14;
  const innerR = 0.78;
  const outerR = 1.08;
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2;
    const aTip = ((i + 0.3) / teeth) * Math.PI * 2;
    const aMid = ((i + 0.62) / teeth) * Math.PI * 2;
    const x0 = Math.cos(a0) * innerR;
    const y0 = Math.sin(a0) * innerR;
    if (i === 0) shape.moveTo(x0, y0);
    else shape.lineTo(x0, y0);
    shape.lineTo(Math.cos(aTip) * outerR, Math.sin(aTip) * outerR);
    shape.lineTo(Math.cos(aMid) * innerR, Math.sin(aMid) * innerR);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -0.07, 0);
  sharedSawBladeGeo = geo;
  return sharedSawBladeGeo;
}

/**
 * Smooth organic sculpted teardrop shark body profile (revolved along +Z nose to -Z tail).
 */
function getSharkBodyGeo() {
  if (sharedBodyGeo) return sharedBodyGeo;
  const pts = [
    new THREE.Vector2(0.01, -2.55), // tail peduncle tip
    new THREE.Vector2(0.32, -2.15),
    new THREE.Vector2(0.56, -1.45),
    new THREE.Vector2(0.84, -0.65),
    new THREE.Vector2(1.06, 0.15),
    new THREE.Vector2(1.18, 0.85),  // plump shoulders
    new THREE.Vector2(1.08, 1.55),  // wide shark cheeks
    new THREE.Vector2(0.76, 2.25),
    new THREE.Vector2(0.34, 2.75),
    new THREE.Vector2(0.01, 2.98),  // rounded pointed snout
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  geo.rotateX(Math.PI / 2); // revolve axis Y -> +Z forward
  geo.scale(1.05, 0.68, 1.0); // organic sleek shark proportions
  geo.computeVertexNormals();
  sharedBodyGeo = geo;
  return sharedBodyGeo;
}

function getSharkBellyGeo() {
  if (sharedBellyGeo) return sharedBellyGeo;
  const geo = getSharkBodyGeo().clone();
  geo.scale(0.88, 0.72, 0.92);
  geo.translate(0, -0.22, -0.05);
  sharedBellyGeo = geo;
  return sharedBellyGeo;
}

function getPectoralFinGeo() {
  if (sharedPecFinGeo) return sharedPecFinGeo;
  const s = new THREE.Shape();
  s.moveTo(0, 0.62);
  s.quadraticCurveTo(0.85, 0.25, 2.35, -0.82); // bold swept leading edge
  s.quadraticCurveTo(2.45, -1.0, 2.15, -1.02);
  s.quadraticCurveTo(1.05, -0.58, 0.0, -0.52); // curved trailing edge
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 2 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -0.08, 0);
  sharedPecFinGeo = geo;
  return sharedPecFinGeo;
}

function getPectoralTipGeo() {
  if (sharedPecTipGeo) return sharedPecTipGeo;
  const s = new THREE.Shape();
  s.moveTo(1.22, -0.18);
  s.quadraticCurveTo(1.75, -0.45, 2.37, -0.82);
  s.quadraticCurveTo(2.48, -1.0, 2.16, -1.04);
  s.quadraticCurveTo(1.62, -0.82, 1.18, -0.68);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.21, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -0.105, 0);
  sharedPecTipGeo = geo;
  return sharedPecTipGeo;
}

function getDorsalFinGeo() {
  if (sharedDorsalFinGeo) return sharedDorsalFinGeo;
  const s = new THREE.Shape();
  s.moveTo(0.0, 0.85);
  s.quadraticCurveTo(-0.35, 0.72, -1.15, 0.15);
  s.lineTo(-0.92, -0.55);
  s.quadraticCurveTo(-0.15, -0.42, 0.35, -0.35);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 1 });
  geo.rotateY(-Math.PI / 2);
  geo.translate(0.08, 0, 0);
  sharedDorsalFinGeo = geo;
  return sharedDorsalFinGeo;
}

function getCrescentTailGeo() {
  if (sharedTailGeo) return sharedTailGeo;
  const s = new THREE.Shape();
  s.moveTo(0, 0.42);
  s.quadraticCurveTo(0.75, 0.35, 1.85, -0.95);
  s.quadraticCurveTo(1.92, -1.15, 1.65, -1.1);
  s.quadraticCurveTo(0.85, -0.45, 0, -0.25);
  s.quadraticCurveTo(-0.85, -0.45, -1.65, -1.1);
  s.quadraticCurveTo(-1.92, -1.15, -1.85, -0.95);
  s.quadraticCurveTo(-0.75, 0.35, 0, 0.42);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 1 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -0.09, 0);
  sharedTailGeo = geo;
  return sharedTailGeo;
}

function getTailTipGeo() {
  if (sharedTailTipGeo) return sharedTailTipGeo;
  const s = new THREE.Shape();
  s.moveTo(0.95, -0.26);
  s.quadraticCurveTo(1.42, -0.58, 1.87, -0.95);
  s.quadraticCurveTo(1.94, -1.16, 1.65, -1.12);
  s.quadraticCurveTo(1.22, -0.82, 0.92, -0.62);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -0.11, 0);
  sharedTailTipGeo = geo;
  return sharedTailTipGeo;
}

const VISION_CONE_VERT = /* glsl */ `
  varying vec2 vConeUv;
  void main() {
    vConeUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const VISION_CONE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uAlert;
  uniform float uAlpha;
  varying vec2 vConeUv;

  void main() {
    // vConeUv.x: 0 = left cone edge, 0.5 = center axis, 1 = right cone edge
    // vConeUv.y: 0 = shark snout, 1 = max view range
    float r = vConeUv.y;
    float edgeDist = min(vConeUv.x, 1.0 - vConeUv.x);

    // Crisp searchlight boundary lines along left/right FOV edges + outer arc
    float sideEdge = 1.0 - smoothstep(0.0, 0.045, edgeDist);
    float farEdge = smoothstep(0.94, 0.99, r) * (1.0 - smoothstep(0.99, 1.0, r));

    // Outward sweeping sonar scan pulse
    float scanWave = fract(r * 2.2 - uTime * (0.85 + uAlert * 2.4));
    float scanLine = smoothstep(0.86, 0.98, scanWave) * (1.0 - r * 0.45);

    // Soft interior gradient fading gracefully with range
    float bodyFade = (1.0 - smoothstep(0.25, 1.0, r)) * smoothstep(0.0, 0.08, r);
    float body = bodyFade * (0.18 + uAlert * 0.22);

    vec3 calmCol = vec3(0.22, 0.88, 0.96);
    vec3 alertCol = vec3(1.65, 0.34, 0.14);
    vec3 col = mix(calmCol, alertCol, uAlert);
    col += mix(vec3(0.35, 0.95, 1.0), vec3(2.2, 0.92, 0.32), uAlert) * (sideEdge * 0.72 + farEdge * 0.65 + scanLine * 0.42);

    float alpha = (body + sideEdge * 0.55 + farEdge * 0.48 + scanLine * 0.22) * uAlpha;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(col, min(0.92, alpha));
  }
`;

const CONE_ANG_SEGS = 20;
const CONE_RAD_SEGS = 6;

function createCurvedConeGeometry() {
  const verts = (CONE_ANG_SEGS + 1) * (CONE_RAD_SEGS + 1);
  const positions = new Float32Array(verts * 3);
  const uvs = new Float32Array(verts * 2);
  const indices = [];
  for (let ri = 0; ri <= CONE_RAD_SEGS; ri++) {
    const v = ri / CONE_RAD_SEGS;
    for (let ai = 0; ai <= CONE_ANG_SEGS; ai++) {
      const u = ai / CONE_ANG_SEGS;
      const idx = ri * (CONE_ANG_SEGS + 1) + ai;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
      if (ri < CONE_RAD_SEGS && ai < CONE_ANG_SEGS) {
        const a = idx;
        const b = idx + 1;
        const c = idx + (CONE_ANG_SEGS + 1);
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * 6. Circular Saw Shark (Stealth-Cone Hydro-Jet Torpedo Monster)
 * Rises from the deep ocean in staggered clusters, patrols on the surface projecting a narrow
 * forward vision cone (default 50 deg), and rockets straight like a torpedo toward any player
 * ship or towed cargo that enters its sight — detonating violently on impact!
 */
export class SawShark {
  constructor(scene, posOrDir, opts = null) {
    this.scene = scene;
    this.type = 'sawShark';

    if (isBoardMode()) {
      this.up = new THREE.Vector3(0, 1, 0);
      this.position = new THREE.Vector3(posOrDir.x, 0, posOrDir.z);
      if (opts?.forward) {
        this.forward = new THREE.Vector3(opts.forward.x, 0, opts.forward.z).normalize();
      } else {
        const a = Math.random() * Math.PI * 2;
        this.forward = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      }
    } else {
      this.up = posOrDir.clone().normalize();
      if (opts?.forward) {
        this.forward = opts.forward.clone();
        this.forward.addScaledVector(this.up, -this.forward.dot(this.up));
        if (this.forward.lengthSq() < 1e-4) arbitraryTangent(this.up, this.forward);
        else this.forward.normalize();
      } else {
        this.forward = arbitraryTangent(this.up);
      }
      this.position = this.up.clone().multiplyScalar(getPlanetRadius());
    }

    this.surfaceQuat = new THREE.Quaternion();
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);

    const hpMult = opts?.hpMult ?? 1.0;
    const speedMult = opts?.speedMult ?? 1.0;
    const damageMult = opts?.damageMult ?? 1.0;

    this.speedMult = speedMult;
    this.damageMult = damageMult;
    this.maxHp = Math.max(12, Math.round((BASE_SHIP_STATS.sawSharkHp ?? 56) * hpMult));
    this.hp = this.maxHp;
    this.radius = 2.45;
    this.blastRadius = BASE_SHIP_STATS.sawSharkBlastRadius ?? 6.8;
    this.blastDamage = Math.max(8, Math.round((BASE_SHIP_STATS.sawSharkDamage ?? 30) * damageMult));

    this.homePos = opts?.homePos ? opts.homePos.clone() : null;
    this.clusterRadius = opts?.clusterRadius ?? 52;
    this.leashRadius = opts?.leashRadius ?? 0;
    this.aggroRange = opts?.aggroRange ?? 0;
    this.packId = opts?.packId ?? 0;

    this.alive = true;
    this.hitFlash = 0;
    this.critFlash = 0;
    this.stunTimer = 0;
    this.phase = Math.random() * Math.PI * 2;
    this.lastBoardHalf = getBoardHalfSize();

    // Lifecycle: 'submerged' -> 'bubbling' -> 'rising' -> 'lookaround' -> 'patrol' -> ('diving' -> 'submerged') OR ('lockon' -> 'rocket')
    this.state = 'bubbling';
    this.bubbleDur = 1.05;
    this.riseDur = 0.62;
    this.lookDur = 2.35;
    this.diveDur = 0.95;
    this.stateTimer = this.bubbleDur;
    this.depthOffset = -5.6;
    this.breachSplashDone = false;
    this.lookDir = Math.random() < 0.5 ? 1 : -1;
    this.lookBaseFwd = this.forward.clone();
    this.bubbleAccum = 0;
    this.rocketTraveled = 0;
    this.maxRocketDist = 52;
    this.alertLookPos = null;
    this.alertTimer = 0;
    this.booShy = false;
    this.booEngaged = false;
    this.jetAccum = 0;
    this.steamAccum = 0;
    this.jetParticles = [];

    this._coneCache = { range: -1, fov: -1, R: -1, board: null };
    this._buildVisuals();
    this._syncTransform(0);
  }

  _getFovDeg() {
    return Math.max(10, Math.min(180, BASE_SHIP_STATS.sawSharkFovDeg ?? 50));
  }

  _getViewRange() {
    return Math.max(10, Math.min(90, BASE_SHIP_STATS.sawSharkViewRange ?? 34));
  }

  _buildVisuals() {
    this.mesh = new THREE.Group();
    this.bodyGroup = new THREE.Group();
    this.mesh.add(this.bodyGroup);

    // Stylized sea-blue creature skin + warm cream belly + iconic golden-yellow hazard trim!
    this.steelMat = toonMat(0x5d8ba0, { surface: 'skin', mottle: 0.18, bump: 0.2 }); // keeps hitFlash ref
    this.bellyMat = toonMat(0xdde9ee, { surface: 'skin', mottle: 0.08, bump: 0.08 });
    this.hazardYellowMat = toonMat(0xf2b632, { surface: 'wood', roughness: 0.42, metalness: 0.25, mottle: 0.1, bump: 0.12 });
    this.darkTrimMat = toonMat(0x2f434f, { surface: 'skin', mottle: 0.12, bump: 0.15 });
    this.bladeMat = toonMat(0xdde7ed, { surface: 'metal', roughness: 0.26, metalness: 0.85, mottle: 0.1, bump: 0.08 });
    this.toothMat = toonMat(0xfaf6ec, { surface: 'skin', mottle: 0.02, bump: 0.0 });
    this.hazardDiscMat = new THREE.MeshStandardMaterial({
      map: getHazardDiscTexture(),
      roughness: 0.36,
      metalness: 0.18,
    });
    this.eyeGlowMat = glowMat(0xffa91a, 2.4);
    this.furnaceGlowMat = glowMat(0xff8c24, 2.0);
    // Warm golden-orange tail rocket jet flame matching the screenshot!
    this.jetGlowMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xffb440).multiplyScalar(2.4),
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    // ---- 1. SMOOTH ORGANIC SHARK BODY ----
    const torso = new THREE.Mesh(getSharkBodyGeo(), this.steelMat);
    torso.position.set(0, 0.38, 0.0);
    torso.castShadow = true;
    this.bodyGroup.add(torso);

    const belly = new THREE.Mesh(getSharkBellyGeo(), this.bellyMat);
    belly.position.set(0, 0.36, 0.0);
    this.bodyGroup.add(belly);

    // Compact rounded golden shoulder saddle plate (matches iconic yellow carapace!)
    const saddleGeo = new THREE.SphereGeometry(0.92, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.44);
    const saddle = new THREE.Mesh(saddleGeo, this.hazardYellowMat);
    saddle.scale.set(0.92, 0.65, 1.05);
    saddle.position.set(0, 0.62, 0.92);
    addInkEdges(saddle, 34);
    this.bodyGroup.add(saddle);

    // ---- 2. EXPRESSIVE CREATURE FACE: ANGRY BROWS, BIG AMBER EYES, TEETH & CURVED GILLS ----
    for (const side of [-1, 1]) {
      // Big expressive glowing amber eye
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), this.eyeGlowMat);
      eye.scale.set(0.8, 0.88, 1.2);
      eye.position.set(side * 0.84, 0.56, 1.78);
      this.bodyGroup.add(eye);

      // Slanted angry shark brow ridge giving creature personality
      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.42, 4, 6), this.darkTrimMat);
      brow.position.set(side * 0.86, 0.72, 1.82);
      brow.rotation.set(0.38, side * 0.32, side * 0.45);
      this.bodyGroup.add(brow);

      // Cute/menacing triangular white teeth peeking along upper jaw edge
      for (let t = 0; t < 3; t++) {
        const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.24, 4), this.toothMat);
        tooth.rotation.x = Math.PI;
        tooth.rotation.z = side * -0.25;
        tooth.position.set(side * (0.94 - t * 0.14), 0.24, 1.58 + t * 0.28);
        this.bodyGroup.add(tooth);
      }

      // Smooth organic curved gill slits with subtle warm ember glow
      for (let g = 0; g < 3; g++) {
        const gill = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.34, 3, 5), this.furnaceGlowMat);
        gill.position.set(side * (1.14 - g * 0.04), 0.42, 0.68 - g * 0.32);
        gill.rotation.z = side * 0.28;
        gill.rotation.x = -0.22;
        this.bodyGroup.add(gill);
      }
    }

    // ---- 3. TWO CUTE CHUNKY DORSAL STEAM STACKS (matches screenshot's white puff stacks!) ----
    for (const side of [-1, 1]) {
      const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.22, 8), this.hazardYellowMat);
      mount.position.set(side * 0.48, 0.94, -0.35);
      this.bodyGroup.add(mount);

      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.85, 8), this.darkTrimMat);
      pipe.position.set(side * 0.56, 1.24, -0.68);
      pipe.rotation.x = -0.52;
      pipe.rotation.z = side * -0.2;
      this.bodyGroup.add(pipe);

      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.035, 6, 10), this.hazardYellowMat);
      rim.position.set(side * 0.65, 1.62, -0.89);
      rim.rotation.x = 1.05;
      this.bodyGroup.add(rim);
    }

    // ---- 4. BOLD CURVED DORSAL FIN & SWEPT PECTORAL FINS WITH GOLDEN TIPS ----
    const dorsalFin = new THREE.Mesh(getDorsalFinGeo(), this.steelMat);
    dorsalFin.position.set(0, 1.06, -0.15);
    dorsalFin.rotation.y = Math.PI * 0.5;
    dorsalFin.rotation.x = 0.0;
    dorsalFin.scale.set(1.0, 1.05, 1.0);
    dorsalFin.castShadow = true;
    addInkEdges(dorsalFin, 34);
    this.bodyGroup.add(dorsalFin);

    // Golden-yellow cap on dorsal fin tip
    const dorsalTip = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.58, 4), this.hazardYellowMat);
    dorsalTip.scale.set(0.45, 1.0, 1.3);
    dorsalTip.rotation.x = -0.78;
    dorsalTip.position.set(0, 1.72, -0.66);
    this.bodyGroup.add(dorsalTip);

    const pecGeo = getPectoralFinGeo();
    const pecTipGeo = getPectoralTipGeo();
    for (const side of [-1, 1]) {
      const finGroup = new THREE.Group();
      finGroup.position.set(side * 0.92, 0.34, 0.12);
      if (side === -1) finGroup.scale.x = -1; // mirror cleanly!
      finGroup.rotation.z = -0.12;

      const pec = new THREE.Mesh(pecGeo, this.steelMat);
      pec.castShadow = true;
      addInkEdges(pec, 36);
      finGroup.add(pec);

      const tip = new THREE.Mesh(pecTipGeo, this.hazardYellowMat);
      finGroup.add(tip);

      // Cute small yellow fin cuff strap near shoulder
      const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.24, 0.62), this.hazardYellowMat);
      cuff.position.set(0.32, 0.05, -0.05);
      cuff.rotation.y = -0.45;
      finGroup.add(cuff);

      this.bodyGroup.add(finGroup);

      // Small rear pelvic side fins for unmistakable organic shark silhouette
      const pelv = new THREE.Mesh(pecGeo, this.steelMat);
      pelv.scale.set(0.42, 0.72, 0.42);
      pelv.position.set(side * 0.62, 0.26, -1.35);
      if (side === -1) pelv.scale.x = -0.42;
      this.bodyGroup.add(pelv);
    }

    // ---- 5. ARTICULATED CRESCENT TAIL FIN + GOLDEN TIPS + WARM ROCKET JETS ----
    this.tailPivot = new THREE.Group();
    this.tailPivot.position.set(0, 0.34, -2.25);
    this.bodyGroup.add(this.tailPivot);

    const tailFin = new THREE.Mesh(getCrescentTailGeo(), this.steelMat);
    tailFin.scale.set(1.05, 1.0, 1.15);
    tailFin.position.set(0, 0.06, -0.25);
    tailFin.castShadow = true;
    addInkEdges(tailFin, 36);
    this.tailPivot.add(tailFin);

    const tailTipGeo = getTailTipGeo();
    this.jetCones = [];
    for (const side of [-1, 1]) {
      const tipWrap = new THREE.Group();
      tipWrap.position.set(0, 0.06, -0.25);
      tipWrap.scale.set(side * 1.05, 1.0, 1.15);
      const tTip = new THREE.Mesh(tailTipGeo, this.hazardYellowMat);
      tipWrap.add(tTip);
      this.tailPivot.add(tipWrap);

      // Compact golden rocket thruster tucked at each tail lobe base
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.46, 8), this.hazardYellowMat);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(side * 0.72, 0.06, -0.78);
      this.tailPivot.add(nozzle);

      const jetGeo = new THREE.ConeGeometry(0.38, 3.3, 8, 1, true);
      jetGeo.translate(0, -1.65, 0);
      jetGeo.rotateX(-Math.PI / 2);
      const jet = new THREE.Mesh(jetGeo, this.jetGlowMat);
      jet.position.set(side * 0.72, 0.06, -1.0);
      jet.visible = false;
      this.tailPivot.add(jet);
      this.jetCones.push(jet);
    }

    // ---- 6. SIMPLIFIED BOLD TWIN YELLOW ARMS & HAZARD-STRIPED CIRCULAR SAWS! ----
    this.sawBlades = [];
    const sawGeo = getCircularSawBladeGeo();
    const discGeo = new THREE.CylinderGeometry(0.79, 0.79, 0.165, 24);
    for (const side of [-1, 1]) {
      // Clean chunky golden-yellow bracket arm hugging cheek -> saw hub
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 1.55, 4, 7), this.hazardYellowMat);
      arm.rotation.x = Math.PI / 2;
      arm.rotation.z = side * 0.08;
      arm.position.set(side * 1.24, 0.42, 2.22);
      addInkEdges(arm, 36);
      this.bodyGroup.add(arm);

      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), this.hazardYellowMat);
      shoulder.position.set(side * 1.08, 0.44, 1.4);
      this.bodyGroup.add(shoulder);

      // Oversized iconic circular saw blade with yellow/black diagonal hazard center!
      const sawPivot = new THREE.Group();
      sawPivot.position.set(side * 1.38, 0.36, 3.12);
      sawPivot.rotation.z = side * -0.06;

      const teethMesh = new THREE.Mesh(sawGeo, this.bladeMat);
      teethMesh.scale.setScalar(1.22);
      teethMesh.castShadow = true;
      sawPivot.add(teethMesh);

      const hazardDisc = new THREE.Mesh(discGeo, this.hazardDiscMat);
      hazardDisc.scale.setScalar(1.2);
      sawPivot.add(hazardDisc);

      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.24, 10), this.bladeMat);
      sawPivot.add(hub);

      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.28, 6), this.darkTrimMat);
      sawPivot.add(bolt);

      this.bodyGroup.add(sawPivot);
      this.sawBlades.push({ pivot: sawPivot, dir: side });
    }

    // Surface rise / dive bubble rings (primary outer + secondary inner ripple)
    this.surfaceRingMat = new THREE.MeshBasicMaterial({
      color: 0xa5f3fc,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.surfaceRing = new THREE.Mesh(WARN_RING_GEO, this.surfaceRingMat);
    this.surfaceRing.position.y = 0.22;
    this.surfaceRing.scale.setScalar(3.4);
    this.mesh.add(this.surfaceRing);

    this.surfaceRing2Mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.surfaceRing2 = new THREE.Mesh(WARN_RING_GEO, this.surfaceRing2Mat);
    this.surfaceRing2.position.y = 0.25;
    this.surfaceRing2.scale.setScalar(1.8);
    this.mesh.add(this.surfaceRing2);

    // Subtle dark underwater silhouette blob rising beneath bubbling surface
    this.shadowBlobMat = new THREE.MeshBasicMaterial({
      color: 0x0b2d40,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.shadowBlob = new THREE.Mesh(new THREE.CircleGeometry(2.6, 18).rotateX(-Math.PI / 2), this.shadowBlobMat);
    this.shadowBlob.position.y = 0.14;
    this.shadowBlob.scale.set(0.7, 1.0, 1.35);
    this.mesh.add(this.shadowBlob);

    // Diegetic water-surface Vision Cone (curved onto sphere/board cleanly!)
    this.visionConeGeo = createCurvedConeGeometry();
    this.visionConeMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAlert: { value: 0 },
        uAlpha: { value: 0 },
      },
      vertexShader: VISION_CONE_VERT,
      fragmentShader: VISION_CONE_FRAG,
      transparent: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.visionCone = new THREE.Mesh(this.visionConeGeo, this.visionConeMat);
    this.visionCone.frustumCulled = false;
    this.visionCone.visible = false;
    this.mesh.add(this.visionCone);

    // Overhead health bar
    this.hpBar = makeHealthBarSprite(3.4);
    this.hpBar.sprite.position.set(0, 3.2, 0);
    drawHealthBar(this.hpBar, 1, '#f97316');
    this.mesh.add(this.hpBar.sprite);

    this.stunVisual = createCreatureStunRing(3.0, 1.35);
    this.mesh.add(this.stunVisual);

    this.scene.add(this.mesh);
  }

  _updateVisionConeGeometry(range, fovDeg) {
    const board = isBoardMode();
    const R = getPlanetRadius();
    const c = this._coneCache;
    if (
      Math.abs(c.range - range) < 0.05 &&
      Math.abs(c.fov - fovDeg) < 0.1 &&
      Math.abs(c.R - R) < 0.5 &&
      c.board === board
    ) {
      return;
    }
    c.range = range;
    c.fov = fovDeg;
    c.R = R;
    c.board = board;

    const halfRad = (fovDeg * Math.PI) / 360;
    const posAttr = this.visionConeGeo.attributes.position;
    const lift = 0.26;
    const startDist = 2.4; // begins just ahead of twin saw blades

    for (let ri = 0; ri <= CONE_RAD_SEGS; ri++) {
      const frac = ri / CONE_RAD_SEGS;
      const dist = startDist + (range - startDist) * frac;
      for (let ai = 0; ai <= CONE_ANG_SEGS; ai++) {
        const angFrac = ai / CONE_ANG_SEGS;
        const ang = -halfRad + angFrac * (halfRad * 2);
        const lx = Math.sin(ang) * dist;
        const lz = Math.cos(ang) * dist;
        const idx = ri * (CONE_ANG_SEGS + 1) + ai;
        if (board) {
          posAttr.setXYZ(idx, lx, lift, lz);
        } else {
          projectLocalToSphere(lx, lz, lift, R, _coneP);
          posAttr.setXYZ(idx, _coneP.x, _coneP.y, _coneP.z);
        }
      }
    }
    posAttr.needsUpdate = true;
    this.visionConeGeo.computeBoundingSphere();
  }

  /**
   * Returns true if `pos` lies inside this shark's front vision cone (within FOV° & View Range).
   */
  isPointInVisionCone(pos, extraRadius = 0) {
    const range = this._getViewRange();
    const dist = worldSurfaceDistance(this.position, pos);
    if (dist > range + extraRadius || dist < 0.05) return false;
    const dir = worldTangentDirection(this.position, this.up, pos, _toTarget);
    if (!dir) return false;
    const halfCos = Math.cos(((this._getFovDeg() * 0.5) * Math.PI) / 180);
    return this.forward.dot(dir) >= halfCos;
  }

  /**
   * Returns true when an attacker is flanking OUTSIDE the shark's vision cone (blind-spot bonus!).
   */
  isInBlindSpot(attackerPos) {
    if (!attackerPos) return false;
    const dir = worldTangentDirection(this.position, this.up, attackerPos, _toTarget);
    if (!dir) return false;
    const halfCos = Math.cos(((this._getFovDeg() * 0.5) * Math.PI) / 180);
    return this.forward.dot(dir) < halfCos;
  }

  /**
   * Optional pack-alert signal from a nearby packmate when `sawSharkPackAlert` is enabled.
   */
  receivePackAlert(targetPos) {
    if (!this.alive || (this.state !== 'patrol' && this.state !== 'lookaround') || !targetPos) return;
    this.alertLookPos = targetPos.clone();
    this.alertTimer = 1.6;
  }

  takeDamage(amount, isBlindSpotCrit = false) {
    if (!this.alive) return false;
    if (this.state === 'submerged' || this.state === 'bubbling') return false;
    const finalDmg = isBlindSpotCrit ? amount * 2.0 : amount;
    this.hp -= finalDmg;
    this.hitFlash = 0.22;
    if (isBlindSpotCrit) this.critFlash = 0.3;
    drawHealthBar(this.hpBar, Math.max(0, this.hp / this.maxHp), isBlindSpotCrit ? '#fde047' : '#f97316');
    if (this.hp <= 0) {
      this.alive = false;
      return true;
    }
    return false;
  }

  applyStun(duration = 2.5) {
    if (!this.alive || duration <= 0 || this.state === 'submerged' || this.state === 'bubbling') return;
    this.stunTimer = Math.max(this.stunTimer, duration);
    this.hitFlash = Math.max(this.hitFlash, 0.16);
    this.booEngaged = false;
    if (this.state === 'lockon') {
      this.state = 'patrol';
      this.stateTimer = Math.max(2.0, (BASE_SHIP_STATS.sawSharkSurfaceSec ?? 7.5) * 0.5);
    }
  }

  syncWorldScale(ratio) {
    if (isBoardMode()) {
      const clampB = getBoardHalfSize() - 4.5;
      if (ratio) {
        this.position.x = Math.max(-clampB, Math.min(clampB, this.position.x * ratio));
        this.position.z = Math.max(-clampB, Math.min(clampB, this.position.z * ratio));
      }
      this.up.set(0, 1, 0);
    } else {
      const R = getPlanetRadius();
      this.position.copy(this.up).multiplyScalar(R);
    }
    this._coneCache.R = -1;
    this._syncTransform(0);
  }

  _spawnJetPuff(mode = 'jet') {
    if (this.jetParticles.length >= 42) {
      const old = this.jetParticles.shift();
      this.scene.remove(old.sprite);
      old.sprite.material.dispose();
    }
    const isSpark = mode === true || mode === 'spark';
    const isSteam = mode === 'steam';
    const isBubble = mode === 'bubble';
    const isSplash = mode === 'splash';
    const right = new THREE.Vector3().crossVectors(this.up, this.forward).normalize();
    const side = Math.random() < 0.5 ? -1 : 1;
    const spawnPos = this.position.clone();
    if (isBubble) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 0.35 + Math.random() * 2.1;
      spawnPos
        .addScaledVector(this.up, 0.2 + Math.random() * 0.2)
        .addScaledVector(this.forward, Math.cos(ang) * rad * 1.15)
        .addScaledVector(right, Math.sin(ang) * rad);
    } else if (isSplash) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 0.8 + Math.random() * 1.8;
      spawnPos
        .addScaledVector(this.up, 0.35)
        .addScaledVector(this.forward, Math.cos(ang) * rad * 1.2)
        .addScaledVector(right, Math.sin(ang) * rad);
    } else if (isSteam) {
      spawnPos
        .addScaledVector(this.up, 1.68)
        .addScaledVector(this.forward, -0.92)
        .addScaledVector(right, side * 0.65);
    } else if (isSpark) {
      spawnPos
        .addScaledVector(this.up, 0.55)
        .addScaledVector(this.forward, 2.8)
        .addScaledVector(right, side * 1.38);
    } else {
      spawnPos
        .addScaledVector(this.up, 0.36)
        .addScaledVector(this.forward, -3.5)
        .addScaledVector(right, side * 0.72);
    }
    const normalBlend = isSteam || isBubble || isSplash;
    const mat = new THREE.SpriteMaterial({
      map: isSpark ? getSoftGlowTexture() : isBubble ? getBubbleTexture() : getSprayTexture(),
      color: isSpark
        ? 0xffc655
        : isSteam
          ? 0xf5fbff
          : isBubble
            ? 0xdffaff
            : isSplash
              ? 0xf4fcff
              : 0xffaa44,
      transparent: true,
      opacity: isSpark ? 0.92 : isSteam ? 0.68 : isBubble ? 0.94 : isSplash ? 0.88 : 0.85,
      blending: normalBlend ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: normalBlend,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.copy(spawnPos);
    const s0 = isSpark
      ? 0.85 + Math.random() * 0.55
      : isBubble
        ? 0.65 + Math.random() * 0.85
        : isSplash
          ? 1.35 + Math.random() * 0.95
          : isSteam
            ? 0.65 + Math.random() * 0.35
            : 1.15 + Math.random() * 0.65;
    sp.scale.set(s0, s0, 1);
    this.scene.add(sp);
    let vel;
    if (isBubble) {
      vel = this.up
        .clone()
        .multiplyScalar(2.4 + Math.random() * 2.2)
        .addScaledVector(right, (Math.random() - 0.5) * 1.1)
        .addScaledVector(this.forward, (Math.random() - 0.5) * 1.1);
    } else if (isSplash) {
      const outDir = spawnPos.clone().sub(this.position);
      outDir.addScaledVector(this.up, -outDir.dot(this.up));
      if (outDir.lengthSq() > 1e-4) outDir.normalize();
      vel = this.up
        .clone()
        .multiplyScalar(4.8 + Math.random() * 3.8)
        .addScaledVector(outDir, 2.2 + Math.random() * 2.8);
    } else if (isSteam) {
      vel = this.up
        .clone()
        .multiplyScalar(1.8 + Math.random() * 0.8)
        .addScaledVector(this.forward, -1.5)
        .addScaledVector(right, side * (0.2 + Math.random() * 0.35));
    } else {
      vel = this.forward
        .clone()
        .multiplyScalar(isSpark ? -5 - Math.random() * 4 : -9 - Math.random() * 5)
        .addScaledVector(this.up, isSpark ? 2.8 + Math.random() * 2.2 : 0.7 + Math.random() * 0.9)
        .addScaledVector(right, (Math.random() - 0.5) * (isSpark ? 5.2 : 2.0));
    }
    this.jetParticles.push({
      sprite: sp,
      vel,
      age: 0,
      maxAge: isSpark ? 0.26 : isBubble ? 0.62 + Math.random() * 0.25 : isSplash ? 0.58 : isSteam ? 0.78 : 0.38,
      startScale: s0,
      startOpacity: mat.opacity,
      isSpark,
      gravity: isSplash ? 12.0 : 0,
    });
  }

  _updateJetParticles(dt) {
    for (let i = this.jetParticles.length - 1; i >= 0; i--) {
      const p = this.jetParticles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.scene.remove(p.sprite);
        p.sprite.material.dispose();
        this.jetParticles.splice(i, 1);
      } else {
        const t = p.age / p.maxAge;
        if (p.gravity > 0) {
          p.vel.addScaledVector(this.up, -p.gravity * dt);
        }
        p.sprite.position.addScaledVector(p.vel, dt);
        const sc = p.startScale * (p.isSpark ? 1 - t * 0.7 : 1 + t * 0.85);
        p.sprite.scale.set(sc, sc, 1);
        p.sprite.material.opacity = (1 - t) * p.startOpacity;
      }
    }
  }

  _syncTransform(time) {
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);
    this.mesh.position.copy(this.position);
    this.mesh.quaternion.copy(this.surfaceQuat);

    const bob =
      this.state === 'patrol' || this.state === 'lookaround'
        ? Math.sin(time * 2.8 + this.phase) * 0.14
        : 0;
    const shakeX =
      this.state === 'lockon'
        ? Math.sin(time * 52 + this.phase) * 0.14
        : this.booShy
          ? Math.sin(time * 34 + this.phase) * 0.08
          : 0;
    this.bodyGroup.position.set(shakeX, this.depthOffset + bob, 0);

    // Nose pitch up dramatically when breaching from deep, pitch down when diving
    if (this.state === 'rising') {
      const t = 1 - Math.max(0, this.stateTimer / this.riseDur);
      // Upward breach nose angle settling smoothly flat on splashdown
      this.bodyGroup.rotation.x = t < 0.65 ? -0.68 * (1 - t / 0.65) : 0.18 * Math.sin(((t - 0.65) / 0.35) * Math.PI);
    } else if (this.state === 'diving') {
      const t = 1 - Math.max(0, this.stateTimer / this.diveDur);
      this.bodyGroup.rotation.x = 0.58 * t;
    } else {
      this.bodyGroup.rotation.x = 0;
    }
  }

  /**
   * Returns true if the player ship is facing toward this shark (Mario Boo freeze check!).
   */
  _isPlayerLookingAtMe(player) {
    if (!player || !player.alive) return false;
    const dirToShark = worldTangentDirection(player.position, player.up, this.position, _toTarget);
    if (!dirToShark) return false;
    // Generous ~124° front gaze cone (dot > cos(62°)) so turning bow toward shark freezes it reliably
    return player.forward.dot(dirToShark) >= 0.47;
  }

  _findSpottedTarget(player, ships, combat) {
    const viewRange = this._getViewRange();
    let bestPos = null;
    let bestDist = Infinity;

    // 1. Check player & ally ships inside front vision cone
    for (const s of ships) {
      if (!s.alive || s.team !== 'blue') continue;
      if (!this.isPointInVisionCone(s.position, s.radius * 0.75)) continue;
      const d = worldSurfaceDistance(this.position, s.position);
      if (d < bestDist && d <= viewRange + s.radius) {
        bestDist = d;
        bestPos = s.position;
      }
    }

    // 2. Check towed cargo crates (Uber & Crazy Delivery!) — tail swinging into cone triggers attack!
    const cargoList = combat?.getTargetCargoPoints?.() || [];
    for (const c of cargoList) {
      if (!c?.position) continue;
      if (!this.isPointInVisionCone(c.position, 1.4)) continue;
      const d = worldSurfaceDistance(this.position, c.position);
      if (d < bestDist && d <= viewRange + 1.5) {
        bestDist = d;
        bestPos = c.position;
      }
    }

    return bestPos;
  }

  _hitsTerrainOrBorder() {
    const board = isBoardMode();
    const R = getPlanetRadius();
    if (board) {
      const B = getBoardHalfSize() - 4.2;
      if (Math.abs(this.position.x) >= B || Math.abs(this.position.z) >= B) return true;
      const bx = -getBoardHalfSize() + 7.5;
      const bz = -getBoardHalfSize() + 7.5;
      if (Math.hypot(this.position.x - bx, this.position.z - bz) < 14.5 + this.radius) return true;
      for (const isl of ISLANDS) {
        const half = getBoardHalfSize();
        const ix = (isl.boardFrac?.[0] || 0) * half;
        const iz = (isl.boardFrac?.[1] || 0) * half;
        if (Math.hypot(this.position.x - ix, this.position.z - iz) < isl.radius + this.radius + 0.6) return true;
      }
    } else {
      for (const isl of ISLANDS) {
        if (surfaceDistance(this.up, isl.dir, R) < isl.radius + this.radius + 0.8) return true;
      }
    }
    return false;
  }

  update(dt, time, player, ships, combat, allMonsters, onDetonate, onAlertPack = null) {
    if (!this.alive) return;
    this._updateJetParticles(dt);

    // Sync live debug stat values for blast damage/radius
    this.blastRadius = BASE_SHIP_STATS.sawSharkBlastRadius ?? 6.8;
    this.blastDamage = Math.max(8, Math.round((BASE_SHIP_STATS.sawSharkDamage ?? 30) * this.damageMult));

    // Hit / Blind-spot Crit flash
    if (this.hitFlash > 0) {
      this.hitFlash = Math.max(0, this.hitFlash - dt);
      this.critFlash = Math.max(0, this.critFlash - dt);
      const t = this.hitFlash / 0.22;
      if (this.critFlash > 0) {
        this.steelMat.emissive.setRGB(t * 1.4, t * 1.05, t * 0.15);
      } else {
        this.steelMat.emissive.setRGB(t * 1.1, t * 0.3, t * 0.15);
      }
    } else {
      this.steelMat.emissive.setRGB(0, 0, 0);
    }

    // Circular saws stay completely still until the shark spots/locks onto the player ship!
    const sawRpm =
      this.stunTimer > 0 || this.booShy
        ? 0
        : this.state === 'rocket'
          ? 38
          : this.state === 'lockon'
            ? 28
            : this.booEngaged && this.state === 'patrol'
              ? 16
              : 0;
    if (sawRpm > 0) {
      for (const sb of this.sawBlades) {
        sb.pivot.rotation.y += sb.dir * sawRpm * dt;
      }
    }
    const tailFreq = this.booShy ? 1.8 : this.state === 'rocket' ? 18 : this.state === 'lockon' ? 14 : 4.2;
    const tailAmp = this.booShy ? 0.06 : this.state === 'rocket' ? 0.12 : 0.24;
    this.tailPivot.rotation.y = Math.sin(time * tailFreq + this.phase) * tailAmp;
    this.booShy = false;

    // Stun pause
    if (this.stunTimer > 0) {
      this.stunTimer = Math.max(0, this.stunTimer - dt);
      this.stunVisual.visible = this.stunTimer > 0;
      this.stunVisual.rotation.y = time * 5.6;
      this.visionCone.visible = false;
      for (const j of this.jetCones) j.visible = false;
      this._syncTransform(time);
      return;
    } else if (this.stunVisual.visible) {
      this.stunVisual.visible = false;
    }

    const fovDeg = this._getFovDeg();
    const viewRange = this._getViewRange();
    this.visionConeMat.uniforms.uTime.value = time;

    // ---- STATE: SUBMERGED (waiting silently beneath ocean until bubble telegraph begins) ----
    if (this.state === 'submerged') {
      this.mesh.visible = false;
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.state = 'bubbling';
        this.stateTimer = this.bubbleDur;
        this.depthOffset = -5.6;
        this.breachSplashDone = false;
        this.bubbleAccum = 0;
        this.mesh.visible = true;
        this.bodyGroup.visible = false;
        this.visionCone.visible = false;
        this.hpBar.sprite.visible = false;
        this.surfaceRing.visible = true;
        this.surfaceRing2.visible = true;
        this.shadowBlob.visible = true;
        // Slight random facing re-roll on new emergence for fresh stealth geometry
        rotateAroundUp(this.forward, this.up, (Math.random() - 0.5) * 1.6);
        this.lookBaseFwd.copy(this.forward);
        this._syncTransform(time);
      }
      return;
    }

    this.mesh.visible = true;

    // ---- STATE: BUBBLING (boils surface with bubbles & growing dark shadow BEFORE shark pops up!) ----
    if (this.state === 'bubbling') {
      this.stateTimer -= dt;
      const t = 1 - Math.max(0, this.stateTimer / this.bubbleDur);
      this.bodyGroup.visible = false;
      this.visionCone.visible = false;
      this.hpBar.sprite.visible = false;
      for (const j of this.jetCones) j.visible = false;

      // Dual pulsing expanding bubble rings on the surface
      const p1 = (t * 2.4) % 1;
      const p2 = (t * 2.4 + 0.5) % 1;
      this.surfaceRing.visible = true;
      this.surfaceRing.scale.setScalar(1.2 + p1 * 3.8);
      this.surfaceRingMat.opacity = (1 - p1) * (0.45 + 0.4 * t);

      this.surfaceRing2.visible = true;
      this.surfaceRing2.scale.setScalar(0.9 + p2 * 3.2);
      this.surfaceRing2Mat.opacity = (1 - p2) * (0.38 + 0.35 * t);

      // Growing dark shark silhouette rising underneath the bubbles
      this.shadowBlob.visible = true;
      const blobSc = 0.55 + t * 0.65;
      this.shadowBlob.scale.set(blobSc * 0.72, 1.0, blobSc * 1.45);
      this.shadowBlobMat.opacity = 0.14 + t * 0.34;

      // Continuous rising bubble cluster popping out of the water
      this.bubbleAccum += dt;
      const interval = t > 0.6 ? 0.055 : 0.095;
      if (this.bubbleAccum >= interval) {
        this.bubbleAccum = 0;
        this._spawnJetPuff('bubble');
        if (t > 0.5) this._spawnJetPuff('bubble');
      }

      this._syncTransform(time);
      if (this.stateTimer <= 0) {
        this.state = 'rising';
        this.stateTimer = this.riseDur;
        this.depthOffset = -5.6;
        this.bodyGroup.visible = true;
        this.shadowBlob.visible = false;
        this.breachSplashDone = false;
      }
      return;
    }

    this.bodyGroup.visible = true;
    this.shadowBlob.visible = false;

    // ---- STATE: RISING / POP-UP BREACH (shoots up nose-first from beneath surface with splash!) ----
    if (this.state === 'rising') {
      this.stateTimer -= dt;
      const t = 1 - Math.max(0, this.stateTimer / this.riseDur);

      // Dramatic pop-up curve: rockets from -5.6 up past surface (+1.15m overshoot) then splashes down to 0
      if (t < 0.55) {
        const u = t / 0.55;
        const easeOut = 1 - Math.pow(1 - u, 2.5);
        this.depthOffset = -5.6 + easeOut * 6.75; // -5.6 -> +1.15
      } else {
        const u = (t - 0.55) / 0.45;
        this.depthOffset = 1.15 * Math.cos(u * Math.PI * 0.5); // +1.15 -> 0
      }

      // Splash burst right as the shark breaks through the water surface!
      if (!this.breachSplashDone && t >= 0.25) {
        this.breachSplashDone = true;
        sound.playSplash(0.55);
        for (let k = 0; k < 8; k++) {
          this._spawnJetPuff(k % 2 === 0 ? 'splash' : 'bubble');
        }
      }

      this.visionCone.visible = t > 0.65;
      if (this.visionCone.visible) {
        this._updateVisionConeGeometry(viewRange, fovDeg);
        this.visionConeMat.uniforms.uAlert.value = 0;
        this.visionConeMat.uniforms.uAlpha.value = ((t - 0.65) / 0.35) * 0.68;
      }
      this.surfaceRing.visible = true;
      this.surfaceRing.scale.setScalar(2.4 + t * 4.4);
      this.surfaceRingMat.opacity = (1 - t) * 0.85;
      this.surfaceRing2.visible = true;
      this.surfaceRing2.scale.setScalar(1.6 + t * 3.1);
      this.surfaceRing2Mat.opacity = (1 - t) * 0.65;
      for (const j of this.jetCones) j.visible = false;
      this.hpBar.sprite.visible = t > 0.4;

      if (this.stateTimer <= 0) {
        // After popping up, deliberately LOOK AROUND left & right to search for a target!
        this.state = 'lookaround';
        this.stateTimer = this.lookDur;
        this.depthOffset = 0;
        this.lookBaseFwd.copy(this.forward);
        this.lookDir = Math.random() < 0.5 ? 1 : -1;
        this.surfaceRing.visible = false;
        this.surfaceRing2.visible = false;
      }
      this._syncTransform(time);
      return;
    }

    // ---- STATE: LOOK-AROUND SCAN (sweeps vision cone left -> right -> center right after surfacing!) ----
    if (this.state === 'lookaround') {
      this.depthOffset = 0;
      this.surfaceRing.visible = false;
      this.surfaceRing2.visible = false;
      this.hpBar.sprite.visible = true;
      for (const j of this.jetCones) j.visible = false;

      this._updateVisionConeGeometry(viewRange, fovDeg);
      this.visionCone.visible = true;
      this.visionConeMat.uniforms.uAlert.value = 0;
      this.visionConeMat.uniforms.uAlpha.value = 0.86;

      this.stateTimer -= dt;
      const t = 1 - Math.max(0, this.stateTimer / this.lookDur);
      // Smooth full searchlight sweep: left (-52°) -> right (+52°) -> settle straight (0°)
      const maxSweep = 0.92;
      const sweepAngle = Math.sin(t * Math.PI * 2) * maxSweep * this.lookDir * (1 - t * 0.25);
      this.forward.copy(this.lookBaseFwd);
      rotateAroundUp(this.forward, this.up, sweepAngle);

      // Gentle idle steam puff from dorsal pipes while scanning
      this.steamAccum += dt;
      if (this.steamAccum >= 0.3) {
        this.steamAccum = 0;
        this._spawnJetPuff('steam');
      }

      // Immediately react if a target enters the sweeping vision cone!
      const spottedPos = this._findSpottedTarget(player, ships, combat);
      if (spottedPos) {
        const aimDir = worldTangentDirection(this.position, this.up, spottedPos, _tmpTan);
        if (aimDir) this.forward.copy(aimDir);
        sound.playSawCharge?.();
        if (BASE_SHIP_STATS.sawSharkPackAlert && onAlertPack) {
          onAlertPack(this, spottedPos);
        }
        if (BASE_SHIP_STATS.sawSharkBooMode && player && player.alive) {
          // Boo Mode: spotting the ship activates Boo stalking instead of immediate rocket launch!
          this.booEngaged = true;
          this.state = 'patrol';
          this.stateTimer = Math.max(1.5, BASE_SHIP_STATS.sawSharkSurfaceSec ?? 7.5);
        } else {
          this.state = 'lockon';
          this.stateTimer = Math.max(0.15, BASE_SHIP_STATS.sawSharkLockSec ?? 0.48);
          this.maxRocketDist = Math.max(viewRange * 1.55, 48);
        }
      } else if (this.stateTimer <= 0) {
        this.state = 'patrol';
        this.stateTimer = Math.max(1.5, BASE_SHIP_STATS.sawSharkSurfaceSec ?? 7.5);
      }

      this._syncTransform(time);
      return;
    }

    // ---- STATE: DIVING BACK DOWN ----
    if (this.state === 'diving') {
      this.stateTimer -= dt;
      const t = 1 - Math.max(0, this.stateTimer / this.diveDur);
      this.depthOffset = -5.6 * (t * t);
      this.visionCone.visible = t < 0.4;
      if (this.visionCone.visible) {
        this.visionConeMat.uniforms.uAlpha.value = (1 - t / 0.4) * 0.55;
      }
      this.surfaceRing.visible = true;
      this.surfaceRing.scale.setScalar(3.8 - t * 2.2);
      this.surfaceRingMat.opacity = (1 - t) * 0.65;
      this.surfaceRing2.visible = false;
      for (const j of this.jetCones) j.visible = false;
      this.hpBar.sprite.visible = t < 0.6;

      if (this.stateTimer <= 0) {
        this.state = 'submerged';
        this.stateTimer = Math.max(0.8, BASE_SHIP_STATS.sawSharkSubmergeSec ?? 3.2);
        this.booEngaged = false;
        this.mesh.visible = false;
        this.surfaceRing.visible = false;
      }
      this._syncTransform(time);
      return;
    }

    // ---- STATE: SURFACE PATROL (SCANNING WITH 50° VISION CONE OR MARIO "BOO" STALK ONCE SPOTTED!) ----
    if (this.state === 'patrol') {
      const board = isBoardMode();
      const R = getPlanetRadius();
      if (!BASE_SHIP_STATS.sawSharkBooMode || !player || !player.alive) {
        this.booEngaged = false;
      }
      const booStalking = Boolean(BASE_SHIP_STATS.sawSharkBooMode && this.booEngaged && player && player.alive);

      this.surfaceRing.visible = false;
      this.hpBar.sprite.visible = true;
      for (const j of this.jetCones) j.visible = false;

      this._updateVisionConeGeometry(viewRange, fovDeg);
      this.visionCone.visible = true;
      this.visionConeMat.uniforms.uAlert.value = 0;

      if (booStalking) {
        const lookedAt = this._isPlayerLookingAtMe(player);
        this.booShy = lookedAt;

        if (lookedAt) {
          // Boo freeze: stop dead, duck slightly into the water, shiver nervously & dim vision cone!
          this.depthOffset += (-0.48 - this.depthOffset) * Math.min(1, dt * 8.0);
          this.visionConeMat.uniforms.uAlpha.value = 0.28;
          this._syncTransform(time);
          return;
        }

        // Player's back is turned — glide silently straight toward the player's stern!
        this.depthOffset += (0 - this.depthOffset) * Math.min(1, dt * 8.0);
        this.visionConeMat.uniforms.uAlpha.value = 0.88;
        const chaseDir = worldTangentDirection(this.position, this.up, player.position, _tmpTan);
        if (chaseDir) {
          const cross = new THREE.Vector3().crossVectors(this.forward, chaseDir).dot(this.up);
          const turnAmt = Math.max(-2.6, Math.min(2.6, cross * 4.2));
          rotateAroundUp(this.forward, this.up, turnAmt * dt);
        }
        advanceWorldPose(this.position, this.up, this.forward, 6.2 * this.speedMult * dt, 5.2, true);

        // Once Boo creeps right up behind the player's stern, lock on & rocket straight to detonate!
        const distToPlayer = worldSurfaceDistance(this.position, player.position);
        const lungeDist = Math.max(12, viewRange * 0.42);
        if (distToPlayer <= lungeDist) {
          if (chaseDir) this.forward.copy(chaseDir);
          this.state = 'lockon';
          this.stateTimer = Math.max(0.15, BASE_SHIP_STATS.sawSharkLockSec ?? 0.48);
          this.maxRocketDist = Math.max(viewRange * 1.55, 48);
          sound.playSawCharge?.();
          this._syncTransform(time);
          return;
        }
      } else {
        this.depthOffset = 0;
        this.visionConeMat.uniforms.uAlpha.value = 0.82;

        // Gentle patrol swim + subtle scanning sweep (or pack-alert swivel if enabled!)
        let desiredTurn = Math.sin(time * 0.72 + this.phase) * 0.28;

        if (this.alertTimer > 0 && this.alertLookPos) {
          this.alertTimer = Math.max(0, this.alertTimer - dt);
          const dirToAlert = worldTangentDirection(this.position, this.up, this.alertLookPos, _tmpTan);
          if (dirToAlert) {
            const cross = new THREE.Vector3().crossVectors(this.forward, dirToAlert);
            const sign = cross.dot(this.up);
            desiredTurn = Math.max(-1.6, Math.min(1.6, sign * 2.4));
          }
        } else if (this.homePos && this.leashRadius > 0) {
          if (worldSurfaceDistance(this.position, this.homePos) > this.leashRadius * 0.85) {
            const homeDir = worldTangentDirection(this.position, this.up, this.homePos, _tmpTan);
            if (homeDir) {
              const sign = new THREE.Vector3().crossVectors(this.forward, homeDir).dot(this.up);
              desiredTurn = sign >= 0 ? 1.1 : -1.1;
            }
          }
        }

        rotateAroundUp(this.forward, this.up, desiredTurn * dt);
        advanceWorldPose(this.position, this.up, this.forward, 2.35 * this.speedMult * dt, 5.2, true);
      }

      // Keep clear of islands & board bastion during patrol / Boo stalk
      if (board) {
        const bx = -getBoardHalfSize() + 7.5;
        const bz = -getBoardHalfSize() + 7.5;
        const dx = this.position.x - bx;
        const dz = this.position.z - bz;
        const d = Math.hypot(dx, dz);
        if (d < 18.5 && d > 0.01) {
          this.forward.set(dx / d, 0, dz / d);
        }
      } else {
        for (const isl of ISLANDS) {
          const minD = isl.radius + this.radius + 3.5;
          if (surfaceDistance(this.up, isl.dir, R) < minD) {
            const away = tangentDirection(isl.dir, this.up, _tmpRepel);
            if (away) this.forward.lerp(away, Math.min(1, dt * 4)).normalize();
          }
        }
      }

      // Gentle stylized steam puffs drifting off twin dorsal pipes during patrol!
      this.steamAccum += dt;
      if (this.steamAccum >= 0.26) {
        this.steamAccum = 0;
        this._spawnJetPuff('steam');
      }

      // Check Vision Cone for Player / Allies / Towed Cargo (only while NOT already Boo-stalking)
      if (!booStalking) {
        const spottedPos = this._findSpottedTarget(player, ships, combat);
        if (spottedPos) {
          const aimDir = worldTangentDirection(this.position, this.up, spottedPos, _tmpTan);
          if (aimDir) this.forward.copy(aimDir);
          sound.playSawCharge?.();
          if (BASE_SHIP_STATS.sawSharkPackAlert && onAlertPack) {
            onAlertPack(this, spottedPos);
          }
          if (BASE_SHIP_STATS.sawSharkBooMode && player && player.alive) {
            // Engage Boo stalking now that the player entered sight!
            this.booEngaged = true;
          } else {
            this.state = 'lockon';
            this.stateTimer = Math.max(0.15, BASE_SHIP_STATS.sawSharkLockSec ?? 0.48);
            this.maxRocketDist = Math.max(viewRange * 1.55, 48);
          }
        } else {
          this.stateTimer -= dt;
          if (this.stateTimer <= 0) {
            this.state = 'diving';
            this.stateTimer = this.diveDur;
          }
        }
      }

      this._syncTransform(time);
      return;
    }

    // ---- STATE: LOCK-ON TELEGRAPH (REV SAWS + RED CONE + PRIME HYDRO-JETS) ----
    if (this.state === 'lockon') {
      this.stateTimer -= dt;
      const lockDur = Math.max(0.15, BASE_SHIP_STATS.sawSharkLockSec ?? 0.48);
      const u = 1 - Math.max(0, this.stateTimer / lockDur);

      this._updateVisionConeGeometry(viewRange, fovDeg);
      this.visionCone.visible = true;
      this.visionConeMat.uniforms.uAlert.value = 1.0;
      this.visionConeMat.uniforms.uAlpha.value = 0.72 + Math.sin(time * 34) * 0.24;

      // Prime twin cyan rocket flames & throw saw sparks!
      for (const j of this.jetCones) {
        j.visible = true;
        j.scale.set(0.55 + u * 0.55, 0.55 + u * 0.55, 0.45 + u * 0.85);
      }
      this.jetAccum += dt;
      if (this.jetAccum >= 0.06) {
        this.jetAccum = 0;
        this._spawnJetPuff(true);
      }

      if (this.stateTimer <= 0) {
        this.state = 'rocket';
        this.rocketTraveled = 0;
        sound.playRocketLaunch?.();
        combat?.spawnFlashLight?.(this.position, 0xffaa38, 42, 36, 0.25);
      }
      this._syncTransform(time);
      return;
    }

    // ---- STATE: STRAIGHT-LINE ROCKET TORPEDO CHARGE! ----
    if (this.state === 'rocket') {
      const rocketSpd = Math.max(12, BASE_SHIP_STATS.sawSharkRocketSpeed ?? 38) * this.speedMult;
      const stepDist = rocketSpd * dt;
      advanceWorldPose(this.position, this.up, this.forward, stepDist, 3.8, false);
      this.rocketTraveled += stepDist;

      // Thin blazing attack flash cone fades out rapidly once launched
      this.visionCone.visible = this.rocketTraveled < 18;
      if (this.visionCone.visible) {
        this.visionConeMat.uniforms.uAlert.value = 1.0;
        this.visionConeMat.uniforms.uAlpha.value = Math.max(0, (1 - this.rocketTraveled / 18) * 0.75);
      }

      // Blazing pulsing twin cyan hydro-jet thruster cones
      const pulse = 0.88 + Math.sin(time * 48 + this.phase) * 0.22;
      for (const j of this.jetCones) {
        j.visible = true;
        j.scale.set(1.15 * pulse, 1.15 * pulse, 1.65 * pulse);
      }

      // High-pressure bubble-jet + spinning saw spark trail!
      this.jetAccum += dt;
      if (this.jetAccum >= 0.025) {
        this.jetAccum = 0;
        this._spawnJetPuff(false);
        if (Math.random() < 0.65) this._spawnJetPuff(true);
      }

      this._syncTransform(time);

      // Check impact against ANY ship (friendly fire!), towed cargo, monsters, or islands!
      let exploded = false;

      for (const s of ships) {
        if (!s.alive) continue;
        if (worldSurfaceDistance(this.position, s.position) <= this.radius + s.radius + 0.65) {
          exploded = true;
          break;
        }
      }

      if (!exploded && combat?.checkBombFishContact?.(this.position, this.radius + 0.4)) {
        exploded = true;
      }

      if (!exploded && allMonsters) {
        // Collide & chain-detonate into Bomb Fish, Octopuses, or other Saw Sharks!
        for (const bf of allMonsters.bombFish || []) {
          if (bf.alive && worldSurfaceDistance(this.position, bf.position) <= this.radius + bf.radius + 0.4) {
            exploded = true;
            break;
          }
        }
        if (!exploded) {
          for (const other of allMonsters.sawSharks || []) {
            if (other !== this && other.alive && other.state !== 'submerged' && other.state !== 'bubbling') {
              if (worldSurfaceDistance(this.position, other.position) <= this.radius + other.radius + 0.35) {
                exploded = true;
                break;
              }
            }
          }
        }
        if (!exploded) {
          for (const octo of allMonsters.octopuses || []) {
            if (octo.alive && worldSurfaceDistance(this.position, octo.position) <= this.radius + octo.radius) {
              exploded = true;
              break;
            }
          }
        }
      }

      if (!exploded && this._hitsTerrainOrBorder()) {
        exploded = true;
      }

      if (!exploded && this.rocketTraveled >= this.maxRocketDist) {
        exploded = true;
      }

      if (exploded) {
        this.alive = false;
        onDetonate?.(this);
      }
    }
  }

  deactivate() {
    this.alive = false;
    this.spawnSlot = null;
    this.spawnCluster = null;
    for (const p of this.jetParticles) {
      this.scene.remove(p.sprite);
      p.sprite.material.dispose();
    }
    this.jetParticles = [];
    this.mesh.visible = false;
  }

  reset(posOrDir, opts = null) {
    if (isBoardMode()) {
      this.up.set(0, 1, 0);
      this.position.set(posOrDir.x, 0, posOrDir.z);
      if (opts?.forward) {
        this.forward.set(opts.forward.x, 0, opts.forward.z).normalize();
      } else {
        const a = Math.random() * Math.PI * 2;
        this.forward.set(Math.sin(a), 0, Math.cos(a));
      }
    } else {
      this.up.copy(posOrDir).normalize();
      if (opts?.forward) {
        this.forward.copy(opts.forward);
        this.forward.addScaledVector(this.up, -this.forward.dot(this.up));
        if (this.forward.lengthSq() < 1e-4) arbitraryTangent(this.up, this.forward);
        else this.forward.normalize();
      } else {
        this.forward.copy(arbitraryTangent(this.up));
      }
      this.position.copy(this.up).multiplyScalar(getPlanetRadius());
    }
    setSurfaceQuaternion(this.up, this.forward, this.surfaceQuat);

    const hpMult = opts?.hpMult ?? 1.0;
    const speedMult = opts?.speedMult ?? 1.0;
    const damageMult = opts?.damageMult ?? 1.0;
    this.speedMult = speedMult;
    this.damageMult = damageMult;
    this.maxHp = Math.max(12, Math.round((BASE_SHIP_STATS.sawSharkHp ?? 56) * hpMult));
    this.hp = this.maxHp;
    this.blastRadius = BASE_SHIP_STATS.sawSharkBlastRadius ?? 6.8;
    this.blastDamage = Math.max(8, Math.round((BASE_SHIP_STATS.sawSharkDamage ?? 30) * damageMult));

    this.homePos = opts?.homePos ? opts.homePos.clone() : null;
    this.clusterRadius = opts?.clusterRadius ?? 52;
    this.leashRadius = opts?.leashRadius ?? 0;
    this.aggroRange = opts?.aggroRange ?? 0;
    this.packId = opts?.packId ?? 0;

    this.alive = true;
    this.hitFlash = 0;
    this.critFlash = 0;
    this.stunTimer = 0;
    this.phase = Math.random() * Math.PI * 2;
    this.lastBoardHalf = getBoardHalfSize();
    this.state = 'bubbling';
    this.stateTimer = this.bubbleDur;
    this.depthOffset = -5.6;
    this.breachSplashDone = false;
    this.lookDir = Math.random() < 0.5 ? 1 : -1;
    this.lookBaseFwd.copy(this.forward);
    this.bubbleAccum = 0;
    this.rocketTraveled = 0;
    this.alertLookPos = null;
    this.alertTimer = 0;
    this.booShy = false;
    this.booEngaged = false;
    this.jetAccum = 0;
    this.steamAccum = 0;
    for (const p of this.jetParticles) {
      this.scene.remove(p.sprite);
      p.sprite.material.dispose();
    }
    this.jetParticles = [];
    if (this.steelMat?.emissive) this.steelMat.emissive.setRGB(0, 0, 0);
    if (this.hpBar) drawHealthBar(this.hpBar, 1, '#f97316');
    this.mesh.visible = true;
    this._syncTransform(0);
  }

  dispose() {
    for (const p of this.jetParticles) {
      this.scene.remove(p.sprite);
      p.sprite.material.dispose();
    }
    this.jetParticles = [];
    this.scene.remove(this.mesh);
    this.visionConeGeo.dispose();
    this.visionConeMat.dispose();
    this.surfaceRingMat.dispose();
    this.surfaceRing2Mat.dispose();
    this.shadowBlobMat.dispose();
    this.jetGlowMat.dispose();
    if (this.hpBar) this.hpBar.tex.dispose();
  }
}
