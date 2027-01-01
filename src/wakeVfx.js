import * as THREE from 'three';
import { getPlanetRadius, isBoardMode } from './planet.js';

const MAX_CONTROL_SAMPLES = 64;
const SUBDIV_PER_SEG = 3;
const MAX_RENDER_VERTS = ((MAX_CONTROL_SAMPLES - 1) * SUBDIV_PER_SEG + 1) * 2;
const _tmpL = new THREE.Vector3();
const _tmpR = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _spPos = new THREE.Vector3();
const _spNext = new THREE.Vector3();
const _spUp = new THREE.Vector3();
const _spTan = new THREE.Vector3();
const _spSide = new THREE.Vector3();

let sharedBubbleTex = null;
let sharedSprayTex = null;
let sharedFoamPuffTex = null;
let sharedSharpSplashTex = null;
let sharedPuffGeo = null;
const _puffMat4 = new THREE.Matrix4();
const _puffPos = new THREE.Vector3();
const _puffQuat = new THREE.Quaternion();
const _puffRotQ = new THREE.Quaternion();
const _puffScale = new THREE.Vector3();
const _UP_Y = new THREE.Vector3(0, 1, 0);

/**
 * Glossy translucent water bubble sprite texture (crisp cyan-white rim + specular glint + clear center).
 */
export function getBubbleTexture() {
  if (sharedBubbleTex) return sharedBubbleTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);

  // Faint aqua interior fill
  const fill = ctx.createRadialGradient(32, 32, 4, 32, 32, 26);
  fill.addColorStop(0, 'rgba(190, 250, 255, 0.04)');
  fill.addColorStop(0.68, 'rgba(130, 238, 252, 0.16)');
  fill.addColorStop(0.9, 'rgba(235, 252, 255, 0.72)');
  fill.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(32, 32, 27, 0, Math.PI * 2);
  ctx.fill();

  // Crisp bright rim
  ctx.strokeStyle = 'rgba(240, 253, 255, 0.86)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(32, 32, 23.5, 0, Math.PI * 2);
  ctx.stroke();

  // Top-left specular highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.beginPath();
  ctx.ellipse(23, 22, 5.5, 3.6, -0.65, 0, Math.PI * 2);
  ctx.fill();

  // Small secondary bounce glint bottom-right
  ctx.fillStyle = 'rgba(165, 243, 252, 0.68)';
  ctx.beginPath();
  ctx.arc(41, 42, 2.5, 0, Math.PI * 2);
  ctx.fill();

  sharedBubbleTex = new THREE.CanvasTexture(c);
  return sharedBubbleTex;
}

/**
 * Fine lacy white spray / mist droplet cluster texture.
 */
export function getSprayTexture() {
  if (sharedSprayTex) return sharedSprayTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);

  const puffs = [
    { x: 32, y: 32, r: 16, a: 0.78 },
    { x: 20, y: 24, r: 9, a: 0.68 },
    { x: 45, y: 27, r: 8, a: 0.64 },
    { x: 27, y: 45, r: 10, a: 0.58 },
    { x: 42, y: 44, r: 6, a: 0.55 },
  ];
  for (const p of puffs) {
    const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, p.r);
    g.addColorStop(0, `rgba(255, 255, 255, ${p.a})`);
    g.addColorStop(0.55, `rgba(225, 249, 255, ${p.a * 0.55})`);
    g.addColorStop(1, 'rgba(200, 242, 255, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  sharedSprayTex = new THREE.CanvasTexture(c);
  return sharedSprayTex;
}

/**
 * Crisp stylized cel-shaded foam puff texture (plump white cloudlet with soft ice-blue rim).
 */
export function getFoamPuffTexture() {
  if (sharedFoamPuffTex) return sharedFoamPuffTex;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.scale(4, 4);

  // Soft ice-blue outer rim / cel underside
  const lobes = [
    { x: 64, y: 64, r: 44 },
    { x: 40, y: 56, r: 28 },
    { x: 88, y: 60, r: 26 },
    { x: 56, y: 40, r: 24 },
    { x: 74, y: 86, r: 22 },
  ];
  ctx.fillStyle = '#c8e9ff';
  for (const l of lobes) {
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp bright pure-white top/core shifted slightly up-left for stylized shading
  ctx.fillStyle = '#ffffff';
  for (const l of lobes) {
    ctx.beginPath();
    ctx.arc(l.x - 2.5, l.y - 2.5, l.r * 0.84, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle high-res rim micro-bubbles for extra crispness up close
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  const flecks = [
    [22, 42, 4.2], [96, 44, 3.8], [32, 86, 3.5], [96, 82, 3.2],
    [48, 22, 3.0], [82, 28, 3.4], [58, 102, 2.8], [108, 62, 2.6],
  ];
  for (const [fx, fy, fr] of flecks) {
    ctx.beginPath();
    ctx.arc(fx, fy, fr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  sharedFoamPuffTex = new THREE.CanvasTexture(c);
  sharedFoamPuffTex.generateMipmaps = true;
  sharedFoamPuffTex.minFilter = THREE.LinearMipmapLinearFilter;
  sharedFoamPuffTex.magFilter = THREE.LinearFilter;
  sharedFoamPuffTex.needsUpdate = true;
  return sharedFoamPuffTex;
}

/**
 * Razor-sharp angular water-blade / jagged spray shard texture (not round puffs).
 */
export function getSharpSplashTexture() {
  if (sharedSharpSplashTex) return sharedSharpSplashTex;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // Outer aqua-white jagged spear silhouette pointing toward +Y (top of canvas)
  ctx.fillStyle = 'rgba(145, 240, 255, 0.92)';
  ctx.beginPath();
  ctx.moveTo(64, 4);   // razor tip
  ctx.lineTo(84, 46);
  ctx.lineTo(106, 58); // sharp right barb
  ctx.lineTo(80, 74);
  ctx.lineTo(94, 114);
  ctx.lineTo(64, 96);  // notched tail
  ctx.lineTo(34, 114);
  ctx.lineTo(48, 74);
  ctx.lineTo(22, 58);  // sharp left barb
  ctx.lineTo(44, 46);
  ctx.closePath();
  ctx.fill();

  // Crisp pure-white inner blade core
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(64, 10);
  ctx.lineTo(78, 50);
  ctx.lineTo(92, 62);
  ctx.lineTo(73, 74);
  ctx.lineTo(80, 104);
  ctx.lineTo(64, 88);
  ctx.lineTo(48, 104);
  ctx.lineTo(55, 74);
  ctx.lineTo(36, 62);
  ctx.lineTo(50, 50);
  ctx.closePath();
  ctx.fill();

  sharedSharpSplashTex = new THREE.CanvasTexture(c);
  sharedSharpSplashTex.needsUpdate = true;
  return sharedSharpSplashTex;
}

const PUFF_VERT = /* glsl */ `
  attribute float aPuffAlpha;
  attribute vec3 aPuffColor;
  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vUv = uv;
    vAlpha = aPuffAlpha;
    vColor = aPuffColor;
    vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const PUFF_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying vec2 vUv;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    if (vAlpha <= 0.004) discard;
    vec4 tex = texture2D(uMap, vUv);
    float a = tex.a * vAlpha;
    if (a <= 0.008) discard;
    gl_FragColor = vec4(tex.rgb * vColor, a);
  }
`;

const NOISE_GLSL = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p = p * 2.07 + vec2(13.1, 7.7);
      a *= 0.5;
    }
    return v;
  }
`;

const WAKE_VERT = /* glsl */ `
  attribute float aAlpha;
  varying vec2 vUv;
  varying float vAlpha;
  void main() {
    vUv = uv;
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const WAKE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uBoost;
  varying vec2 vUv;
  varying float vAlpha;
  ${NOISE_GLSL}

  void main() {
    if (vAlpha <= 0.005) discard;

    // Layer 1: Clean, silky translucent sky-blue/white under-wash (no busy noise)
    float edgeDist = abs(vUv.x - 0.5) * 2.0; // 0 at center, 1 at outer edges
    float ageT = 1.0 - vAlpha;

    // Gentle low-frequency organic edge undulation
    float wave = fbm(vec2(vUv.x * 2.2, vUv.y * 0.85 - uTime * 0.25)) - 0.5;
    float outerMask = 1.0 - smoothstep(0.62 + wave * 0.16, 1.0, edgeDist);

    // Subtle twin V-wash rails + airy center bridge
    float rail = exp(-pow((edgeDist - 0.50) / 0.34, 2.0));
    float center = exp(-pow(edgeDist / 0.56, 2.0)) * 0.65;
    float wash = outerMask * (rail * 0.65 + center * 0.45);

    float alpha = wash * vAlpha * mix(0.58, 0.26, ageT);
    if (alpha < 0.015) discard;

    vec3 washAqua = mix(vec3(0.45, 0.82, 0.98), vec3(0.40, 0.95, 1.0), uBoost);
    vec3 washIce = vec3(0.84, 0.95, 1.0);
    vec3 col = mix(washAqua, washIce, smoothstep(0.25, 0.85, wash * vAlpha));

    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Continuous frothy ribbon wake trailing smoothly behind a ship on either Sphere or Board.
 */
export class WakeRibbon {
  constructor(scene, isPlayer = false, shipMesh = null) {
    this.scene = scene;
    this.isPlayer = isPlayer;
    this.shipMesh = shipMesh;
    this.samples = [];
    this.sampleAccum = 0;
    this.trailDist = 0;

    const maxVerts = MAX_RENDER_VERTS;
    this.positions = new Float32Array(maxVerts * 3);
    this.uvs = new Float32Array(maxVerts * 2);
    this.alphas = new Float32Array(maxVerts);

    const maxSegs = (MAX_CONTROL_SAMPLES - 1) * SUBDIV_PER_SEG;
    const indices = [];
    for (let i = 0; i < maxSegs; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(this.uvs, 2));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    this.geo.setIndex(indices);
    this.geo.setDrawRange(0, 0);

    this.mat = new THREE.ShaderMaterial({
      vertexShader: WAKE_VERT,
      fragmentShader: WAKE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uBoost: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);

    // Layer 2: Instanced stylized foam puffs (1 draw call per ship)
    this.maxPuffs = 420;
    this.puffs = [];
    this.puffEmitAccum = 0;

    if (!sharedPuffGeo) {
      sharedPuffGeo = new THREE.PlaneGeometry(1, 1);
      sharedPuffGeo.rotateX(-Math.PI / 2);
    }
    this.puffGeo = sharedPuffGeo.clone();
    this.puffAlphas = new Float32Array(this.maxPuffs);
    this.puffColors = new Float32Array(this.maxPuffs * 3);
    this.puffAlphaAttr = new THREE.InstancedBufferAttribute(this.puffAlphas, 1);
    this.puffColorAttr = new THREE.InstancedBufferAttribute(this.puffColors, 3);
    this.puffGeo.setAttribute('aPuffAlpha', this.puffAlphaAttr);
    this.puffGeo.setAttribute('aPuffColor', this.puffColorAttr);

    this.puffMat = new THREE.ShaderMaterial({
      vertexShader: PUFF_VERT,
      fragmentShader: PUFF_FRAG,
      uniforms: {
        uMap: { value: getFoamPuffTexture() },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.puffMesh = new THREE.InstancedMesh(this.puffGeo, this.puffMat, this.maxPuffs);
    this.puffMesh.frustumCulled = false;
    this.puffMesh.renderOrder = 3;
    this.puffMesh.count = 0;
    scene.add(this.puffMesh);

    // Layer 3: Purely visual bow & hull waterline splash spray droplets
    this.maxBowSplashes = 110;
    this.bowSplashes = [];
    this.bowSplashAccum = 0;

    this.bowSplashGeo = sharedPuffGeo.clone();
    this.bowSplashAlphas = new Float32Array(this.maxBowSplashes);
    this.bowSplashColors = new Float32Array(this.maxBowSplashes * 3);
    this.bowSplashAlphaAttr = new THREE.InstancedBufferAttribute(this.bowSplashAlphas, 1);
    this.bowSplashColorAttr = new THREE.InstancedBufferAttribute(this.bowSplashColors, 3);
    this.bowSplashGeo.setAttribute('aPuffAlpha', this.bowSplashAlphaAttr);
    this.bowSplashGeo.setAttribute('aPuffColor', this.bowSplashColorAttr);

    this.bowSplashMat = new THREE.ShaderMaterial({
      vertexShader: PUFF_VERT,
      fragmentShader: PUFF_FRAG,
      uniforms: {
        uMap: { value: getSprayTexture() },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.bowSplashMesh = new THREE.InstancedMesh(
      this.bowSplashGeo,
      this.bowSplashMat,
      this.maxBowSplashes
    );
    this.bowSplashMesh.frustumCulled = false;
    this.bowSplashMesh.renderOrder = 5;
    this.bowSplashMesh.count = 0;
    scene.add(this.bowSplashMesh);

    // Layer 3b: Glossy translucent bubbles matching the Drift Splash Shield (smaller, concentrated at bow tip)
    this.maxBowBubbles = 44;
    this.bowBubbles = [];
    this.bowBubbleGeo = sharedPuffGeo.clone();
    this.bowBubbleAlphas = new Float32Array(this.maxBowBubbles);
    this.bowBubbleColors = new Float32Array(this.maxBowBubbles * 3);
    this.bowBubbleAlphaAttr = new THREE.InstancedBufferAttribute(this.bowBubbleAlphas, 1);
    this.bowBubbleColorAttr = new THREE.InstancedBufferAttribute(this.bowBubbleColors, 3);
    this.bowBubbleGeo.setAttribute('aPuffAlpha', this.bowBubbleAlphaAttr);
    this.bowBubbleGeo.setAttribute('aPuffColor', this.bowBubbleColorAttr);

    this.bowBubbleMat = new THREE.ShaderMaterial({
      vertexShader: PUFF_VERT,
      fragmentShader: PUFF_FRAG,
      uniforms: {
        uMap: { value: getBubbleTexture() },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.bowBubbleMesh = new THREE.InstancedMesh(
      this.bowBubbleGeo,
      this.bowBubbleMat,
      this.maxBowBubbles
    );
    this.bowBubbleMesh.frustumCulled = false;
    this.bowBubbleMesh.renderOrder = 6;
    this.bowBubbleMesh.count = 0;
    scene.add(this.bowBubbleMesh);

    // Layer 4: Mini Drift-Splash-Shield curling turquoise & foam wave crests — positioned OUTSIDE the actual bow tip (z ~ +4.3)!
    this.sideCrests = [];
    this.hullSplash = null;
    if (this.shipMesh) {
      // Twin compact bow-shoulder curling wave wings angled in a natural V (clear of hull planks)
      for (const sideSign of [1, -1]) {
        const crest = createDriftWaveCrest(0.65, sideSign);
        crest.mesh.position.set(sideSign * 1.28, 0.07, 2.45);
        crest.mesh.rotation.y = -sideSign * 0.34;
        crest.mesh.rotation.z = -sideSign * 0.24;
        crest.mesh.visible = false;
        this.shipMesh.add(crest.mesh);
        this.sideCrests.push({ ...crest, sideSign, isTip: false });
      }
      // Compact prow-tip curling crest pushed cleanly forward of the bow tip (no hull clipping!)
      const tipCrest = createDriftWaveCrest(0.76, 1);
      tipCrest.mesh.position.set(0, 0.11, 4.45);
      tipCrest.mesh.rotation.y = -Math.PI * 0.5;
      tipCrest.mesh.rotation.z = -0.2;
      tipCrest.mesh.visible = false;
      this.shipMesh.add(tipCrest.mesh);
      this.sideCrests.push({ ...tipCrest, sideSign: 1, isTip: true });

      // Matching translucent turquoise-to-white frothy foam base, pushed cleanly forward around the prow tip
      const collarGeo = new THREE.PlaneGeometry(5.5, 6.2, 1, 1);
      collarGeo.rotateX(-Math.PI / 2);
      const collarMat = new THREE.ShaderMaterial({
        vertexShader: HULL_SPLASH_VERT,
        fragmentShader: HULL_SPLASH_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uSpeed: { value: 0 },
          uBoost: { value: 0 },
          uFlicker: { value: 0.5 },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const collarMesh = new THREE.Mesh(collarGeo, collarMat);
      collarMesh.position.set(0, 0.25, 3.15);
      collarMesh.renderOrder = 4;
      this.shipMesh.add(collarMesh);
      this.hullSplash = { mesh: collarMesh, geo: collarGeo, mat: collarMat };
    }
  }

  clear() {
    this.samples = [];
    this.sampleAccum = 0;
    this.trailDist = 0;
    this.geo.setDrawRange(0, 0);
    this.puffs = [];
    this.puffMesh.count = 0;
    this.bowSplashes = [];
    this.bowSplashMesh.count = 0;
    this.bowBubbles = [];
    if (this.bowBubbleMesh) this.bowBubbleMesh.count = 0;
    for (const c of this.sideCrests) {
      c.mesh.visible = false;
    }
    if (this.hullSplash?.mesh) {
      this.hullSplash.mesh.visible = false;
    }
  }

  _spawnPuff(pos, up, driftDir, driftSpeed, size, maxAge, spin, isEdge) {
    if (this.puffs.length >= this.maxPuffs) {
      this.puffs.shift();
    }
    this.puffs.push({
      pos: pos.clone(),
      up: up.clone(),
      driftDir: driftDir.clone(),
      driftSpeed,
      size,
      age: 0,
      maxAge,
      rot: Math.random() * Math.PI * 2,
      spin,
      isEdge,
    });
  }

  _updatePuffs(dt, ship, R, board, cargoLoad) {
    const ironMult = ship.isIronclad ? 1.35 : 1.0;
    const cargoWidthMult = (1 + cargoLoad * 1.15) * ironMult;
    // Emit crisp foam puffs along both hull flanks & stern while moving
    if (ship.alive && ship.speed > 0.7) {
      this.puffEmitAccum += dt * ship.speed * 3.2;
      const port = ship.getPortDir();
      const fwd = ship.forward;
      while (this.puffEmitAccum >= 1.0) {
        this.puffEmitAccum -= 1.0;
        for (const sideSign of [-1, 1]) {
          const along = -0.35 - Math.random() * 2.15;
          const lat = sideSign * (1.1 + Math.random() * 0.55) * cargoWidthMult;
          const up = ship.up.clone();
          const pos = new THREE.Vector3();
          if (board) {
            pos
              .copy(ship.position)
              .addScaledVector(fwd, along)
              .addScaledVector(port, lat);
            pos.y = 0;
          } else {
            up.copy(ship.up)
              .addScaledVector(fwd, along / R)
              .addScaledVector(port, lat / R)
              .normalize();
            pos.copy(up).multiplyScalar(R);
          }
          const driftDir = port
            .clone()
            .multiplyScalar(sideSign)
            .addScaledVector(fwd, -0.35 - Math.random() * 0.25)
            .normalize();
          const baseSize = (0.95 + Math.random() * 0.75) * ironMult;
          this._spawnPuff(
            pos,
            up,
            driftDir,
            (1.15 + Math.random() * 0.95) * cargoWidthMult,
            baseSize * (0.9 + cargoLoad * 0.55),
            3.9 * (0.85 + Math.random() * 0.35) * (1 + cargoLoad * 0.45),
            (Math.random() - 0.5) * 1.2,
            true
          );
        }
        // Occasional smaller center bubble cluster
        if (Math.random() < 0.55) {
          const along = -1.6 - Math.random() * 1.1;
          const lat = (Math.random() - 0.5) * 1.6 * cargoWidthMult;
          const up = ship.up.clone();
          const pos = new THREE.Vector3();
          if (board) {
            pos
              .copy(ship.position)
              .addScaledVector(fwd, along)
              .addScaledVector(port, lat);
            pos.y = 0;
          } else {
            up.copy(ship.up)
              .addScaledVector(fwd, along / R)
              .addScaledVector(port, lat / R)
              .normalize();
            pos.copy(up).multiplyScalar(R);
          }
          const driftDir = port
            .clone()
            .multiplyScalar((Math.random() - 0.5) * 0.7)
            .addScaledVector(fwd, -0.5)
            .normalize();
          this._spawnPuff(
            pos,
            up,
            driftDir,
            0.55 + Math.random() * 0.45,
            (0.65 + Math.random() * 0.45) * (0.9 + cargoLoad * 0.4) * ironMult,
            3.2 * (0.85 + Math.random() * 0.35),
            (Math.random() - 0.5) * 1.5,
            false
          );
        }
      }
    }

    const lift = 0.24;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.puffs.splice(i, 1);
        continue;
      }
      const damp = Math.max(0.2, 1 - (p.age / p.maxAge) * 0.75);
      const step = p.driftSpeed * damp * dt;
      if (board) {
        p.pos.addScaledVector(p.driftDir, step);
        p.pos.y = 0;
      } else {
        p.up.addScaledVector(p.driftDir, step / R).normalize();
        p.pos.copy(p.up).multiplyScalar(R);
      }
      p.rot += p.spin * dt;
    }

    const count = this.puffs.length;
    for (let i = 0; i < count; i++) {
      const p = this.puffs[i];
      const t = p.age / p.maxAge;
      const popIn = t < 0.08 ? t / 0.08 : 1.0;
      const growOut = 1.0 + t * 0.48;
      const shrinkTail = t > 0.45 ? 1.0 - ((t - 0.45) / 0.55) * 0.72 : 1.0;
      const sc = p.size * popIn * growOut * shrinkTail;

      if (board) {
        _puffPos.set(p.pos.x, lift + (p.isEdge ? 0.04 : 0), p.pos.z);
        _puffQuat.setFromAxisAngle(_UP_Y, p.rot);
      } else {
        _puffPos.copy(p.up).multiplyScalar(R + lift + (p.isEdge ? 0.04 : 0));
        _puffQuat.setFromUnitVectors(_UP_Y, p.up);
        _puffRotQ.setFromAxisAngle(_UP_Y, p.rot);
        _puffQuat.multiply(_puffRotQ);
      }
      _puffScale.set(sc, sc, sc);
      _puffMat4.compose(_puffPos, _puffQuat, _puffScale);
      this.puffMesh.setMatrixAt(i, _puffMat4);

      // Bright crisp white near boat -> soft ice-blue/periwinkle along tail
      const blueT = Math.max(0, Math.min(1, (t - 0.18) / 0.72));
      const r = 1.0 - blueT * 0.34;
      const g = 1.0 - blueT * 0.14;
      const b = 1.0;
      this.puffColors[i * 3] = r;
      this.puffColors[i * 3 + 1] = g;
      this.puffColors[i * 3 + 2] = b;

      const fadeOut = Math.pow(Math.max(0, 1 - t), 2.1);
      this.puffAlphas[i] = popIn * fadeOut * (p.isEdge ? 0.94 : 0.72);
    }

    this.puffMesh.count = count;
    if (count > 0) {
      this.puffMesh.instanceMatrix.needsUpdate = true;
      this.puffAlphaAttr.needsUpdate = true;
      this.puffColorAttr.needsUpdate = true;
    }
  }

  _updateBowSplashes(dt, ship, R, board) {
    // Emit heavy, front-focused sharp angular water-blade splashes off the bow!
    if (ship.alive) {
      const speedNorm = Math.min(2.2, Math.max(0.2, ship.speed / 6.2));
      const boostMult = ship.isBoosting ? 1.65 : 1.0;
      const emitRate = ship.speed > 0.7 ? 46 * speedNorm * boostMult : 6;
      this.bowSplashAccum += dt * emitRate;
      const port = ship.getPortDir();
      const fwd = ship.forward;
      while (this.bowSplashAccum >= 1.0) {
        this.bowSplashAccum -= 1.0;
        const sideSign = Math.random() < 0.5 ? -1 : 1;
        // 88% right off the ACTUAL front bow tip (z ~ +3.2..+4.6), outside the hull!
        const isFrontBow = Math.random() < 0.88;
        const along = isFrontBow ? 3.2 + Math.random() * 1.4 : 1.0 + Math.random() * 2.2;
        const lat = sideSign * (isFrontBow ? 0.45 + Math.random() * 1.15 : 1.45 + Math.random() * 0.55);
        const up = ship.up.clone();
        const pos = new THREE.Vector3();
        if (board) {
          pos
            .copy(ship.position)
            .addScaledVector(fwd, along)
            .addScaledVector(port, lat);
          pos.y = 0;
        } else {
          up.copy(ship.up)
            .addScaledVector(fwd, along / R)
            .addScaledVector(port, lat / R)
            .normalize();
          pos.copy(up).multiplyScalar(R);
        }
        // Surge forward-and-outward with the bow tip so spray & glossy bubbles hug the prow instead of lagging behind!
        const driftDir = port
          .clone()
          .multiplyScalar(sideSign * (0.65 + Math.random() * 0.3))
          .addScaledVector(fwd, isFrontBow ? 0.72 + Math.random() * 0.25 : 0.35 + Math.random() * 0.2)
          .normalize();
        if (this.bowSplashes.length >= this.maxBowSplashes) {
          this.bowSplashes.shift();
        }
        const moving = ship.speed > 0.7;
        const tipScale = isFrontBow ? 1.15 : 0.8;
        const spawnBubble = moving && isFrontBow && Math.random() < 0.38;
        const entry = {
          pos,
          up,
          driftDir,
          driftSpeed: moving
            ? ship.speed * 0.72 + (1.8 + Math.random() * 2.0) * boostMult
            : 0.45 + Math.random() * 0.3,
          vy: moving
            ? (2.6 + Math.random() * 2.4) * (0.75 + speedNorm * 0.35) * boostMult
            : 0.55 + Math.random() * 0.35,
          size:
            (moving ? (spawnBubble ? 0.48 + Math.random() * 0.45 : 0.63 + Math.random() * 0.57) : 0.36 + Math.random() * 0.22) *
            tipScale *
            (ship.isBoosting ? 1.2 : 1.0),
          age: 0,
          maxAge: moving ? (spawnBubble ? 0.46 : 0.36) + Math.random() * 0.18 : 0.45 + Math.random() * 0.2,
          rot: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 3.8,
        };
        if (spawnBubble) {
          if (this.bowBubbles.length >= this.maxBowBubbles) this.bowBubbles.shift();
          this.bowBubbles.push(entry);
        } else {
          this.bowSplashes.push(entry);
        }
      }
    }

    const stepPool = (list, mesh, colors, alphas, gravity, isBubble) => {
      for (let i = list.length - 1; i >= 0; i--) {
        const s = list[i];
        s.age += dt;
        if (s.age >= s.maxAge) {
          list.splice(i, 1);
          continue;
        }
        const step = s.driftSpeed * dt;
        if (board) {
          s.pos.addScaledVector(s.driftDir, step);
          s.pos.y = 0;
        } else {
          s.up.addScaledVector(s.driftDir, step / R).normalize();
          s.pos.copy(s.up).multiplyScalar(R);
        }
        s.rot += s.spin * dt;
      }

      const count = list.length;
      for (let i = 0; i < count; i++) {
        const s = list[i];
        const t = s.age / s.maxAge;
        const arcH = Math.max(0.2, 0.3 + s.vy * s.age - 0.5 * gravity * s.age * s.age);
        const sc = s.size * (isBubble ? 0.65 + t * 0.55 : 0.75 + t * 0.75);

        if (board) {
          _puffPos.set(s.pos.x, arcH, s.pos.z);
          _puffQuat.setFromAxisAngle(_UP_Y, s.rot);
        } else {
          _puffPos.copy(s.up).multiplyScalar(R + arcH);
          _puffQuat.setFromUnitVectors(_UP_Y, s.up);
          _puffRotQ.setFromAxisAngle(_UP_Y, s.rot);
          _puffQuat.multiply(_puffRotQ);
        }
        _puffScale.set(sc, sc, sc);
        _puffMat4.compose(_puffPos, _puffQuat, _puffScale);
        mesh.setMatrixAt(i, _puffMat4);

        colors[i * 3] = isBubble ? 0.88 : 0.96;
        colors[i * 3 + 1] = isBubble ? 0.98 : 0.995;
        colors[i * 3 + 2] = 1.0;

        const fadeIn = Math.min(1, t / 0.14);
        const fadeOut = Math.pow(Math.max(0, 1 - t), 1.45);
        alphas[i] = fadeIn * fadeOut * (isBubble ? 0.92 : 0.88);
      }

      mesh.count = count;
      if (count > 0) {
        mesh.instanceMatrix.needsUpdate = true;
      }
    };

    stepPool(this.bowSplashes, this.bowSplashMesh, this.bowSplashColors, this.bowSplashAlphas, 11.5, false);
    if (this.bowSplashes.length > 0) {
      this.bowSplashAlphaAttr.needsUpdate = true;
      this.bowSplashColorAttr.needsUpdate = true;
    }
    if (this.bowBubbleMesh) {
      stepPool(this.bowBubbles, this.bowBubbleMesh, this.bowBubbleColors, this.bowBubbleAlphas, 7.8, true);
      if (this.bowBubbles.length > 0) {
        this.bowBubbleAlphaAttr.needsUpdate = true;
        this.bowBubbleColorAttr.needsUpdate = true;
      }
    }
  }

  update(dt, time, ship, R) {
    this.mat.uniforms.uTime.value = time;
    this.mat.uniforms.uBoost.value = ship.isBoosting ? 1.0 : 0.0;

    const board = isBoardMode();
    const cargoLoad = Math.max(0, Math.min(1, (1 - (ship.cargoSpeedMult ?? 1)) / 0.48));
    this._updatePuffs(dt, ship, R, board, cargoLoad);
    this._updateBowSplashes(dt, ship, R, board);

    // Update purely-visual curling bow/flank wave crests + horizontal V-bow splash collar
    // with irregular wave-contact flickering as the prow slaps choppy swells!
    const sailSpeedRatio = ship.alive ? Math.max(0, Math.min(1, (ship.speed - 0.3) / 5.0)) : 0;
    const contactTime = time * (1.0 + sailSpeedRatio * 0.55 + (ship.isBoosting ? 0.4 : 0));
    const waveChop = (phaseOff) => {
      const s =
        Math.sin(contactTime * 7.6 + phaseOff) * 0.46 +
        Math.sin(contactTime * 14.9 + phaseOff * 1.7 + 1.1) * 0.34 +
        Math.sin(contactTime * 24.7 + phaseOff * 2.3 + 2.6) * 0.2;
      return 0.5 + 0.5 * s; // irregular 0..1 wave-slap pulse
    };
    const bowFlicker = waveChop(ship.id * 1.9);

    if (this.hullSplash) {
      this.hullSplash.mesh.visible = ship.alive;
      this.hullSplash.mat.uniforms.uTime.value = time;
      this.hullSplash.mat.uniforms.uSpeed.value = sailSpeedRatio;
      this.hullSplash.mat.uniforms.uBoost.value = ship.isBoosting ? 1.0 : 0.0;
      this.hullSplash.mat.uniforms.uFlicker.value = bowFlicker;
    }
    for (const c of this.sideCrests) {
      if (sailSpeedRatio <= 0.02) {
        c.mesh.visible = false;
        continue;
      }
      c.mesh.visible = true;
      const phaseOff = ship.id * 1.9 + (c.isTip ? 0.35 : c.sideSign > 0 ? 1.85 : 3.4);
      const slap = waveChop(phaseOff);
      // Snappy surge-and-drop flicker as each wave crest hits the prow/shoulders
      const pulseScale = 0.68 + slap * 0.56;
      if (c.isTip) {
        const sc = (0.29 + sailSpeedRatio * 0.2 + (ship.isBoosting ? 0.11 : 0)) * pulseScale;
        c.mesh.scale.set(sc * 0.95, sc * (0.72 + slap * 0.36), sc * 0.65);
      } else {
        const sc = (0.18 + sailSpeedRatio * 0.14 + (ship.isBoosting ? 0.07 : 0)) * pulseScale;
        c.mesh.scale.set(c.sideSign * sc, sc * (0.62 + slap * 0.34), sc * 0.92);
      }
      c.mat.uniforms.uTime.value = time * (2.2 + sailSpeedRatio * 1.5);
      // Rapidly oscillate between fresh surge (0.06) and lacy breaking droplets (0.48)
      c.mat.uniforms.uProgress.value = 0.06 + (1.0 - slap) * 0.42;
    }
    const maxAge = 4.1 * (1 + cargoLoad * 0.65);

    // Age & prune old samples
    for (let i = this.samples.length - 1; i >= 0; i--) {
      this.samples[i].age += dt;
      if (this.samples[i].age >= this.samples[i].maxAge) {
        this.samples.splice(i, 1);
      }
    }

    // Record a new stern sample when ship moves
    if (ship.alive && ship.speed > 0.7) {
      this.sampleAccum += dt * ship.speed;
      const stepSpacing = 0.9;
      if (this.samples.length === 0 || this.sampleAccum >= stepSpacing) {
        this.sampleAccum = 0;
        const port = ship.getPortDir();
        const sternPos = new THREE.Vector3();
        const up = ship.up.clone();
        if (board) {
          sternPos
            .copy(ship.position)
            .addScaledVector(ship.forward, -1.55);
          sternPos.y = 0;
        } else {
          up.copy(ship.up)
            .addScaledVector(ship.forward, -1.55 / R)
            .normalize();
          sternPos.copy(up).multiplyScalar(R);
        }

        if (this.samples.length > 0) {
          this.trailDist += sternPos.distanceTo(this.samples[0].pos) * 0.24;
        }
        const turnBoost = Math.abs(ship.turnInput || 0) * 0.55 + (ship.isBoosting ? 0.42 : 0);
        const ironWidthMult = ship.isIronclad ? 1.35 : 1.0;
        const cargoWidthMult = (1 + cargoLoad * 1.45) * ironWidthMult;
        this.samples.unshift({
          pos: sternPos,
          up,
          side: port.clone(),
          baseWidth: (1.85 + turnBoost) * cargoWidthMult,
          spreadRate: 2.85 + cargoLoad * 1.25,
          vCoord: this.trailDist,
          age: 0,
          maxAge,
        });
        if (this.samples.length > MAX_CONTROL_SAMPLES) {
          this.samples.pop();
        }
      }
    }

    const n = this.samples.length;
    if (n < 2) {
      this.geo.setDrawRange(0, 0);
      return;
    }

    const catmull = (p0, p1, p2, p3, t) => {
      const t2 = t * t;
      const t3 = t2 * t;
      return (
        0.5 *
        (2 * p1 +
          (-p0 + p2) * t +
          (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
          (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
      );
    };

    const evalSplinePoint = (segIdx, u, outPos, outUp) => {
      const i0 = Math.max(0, segIdx - 1);
      const i1 = segIdx;
      const i2 = Math.min(n - 1, segIdx + 1);
      const i3 = Math.min(n - 1, segIdx + 2);
      const s0 = this.samples[i0];
      const s1 = this.samples[i1];
      const s2 = this.samples[i2];
      const s3 = this.samples[i3];
      outPos.set(
        catmull(s0.pos.x, s1.pos.x, s2.pos.x, s3.pos.x, u),
        catmull(s0.pos.y, s1.pos.y, s2.pos.y, s3.pos.y, u),
        catmull(s0.pos.z, s1.pos.z, s2.pos.z, s3.pos.z, u)
      );
      if (board) {
        outUp.set(0, 1, 0);
      } else {
        outUp.copy(outPos).normalize();
        outPos.copy(outUp).multiplyScalar(R);
      }
    };

    const lift = 0.16;
    const totalPts = (n - 1) * SUBDIV_PER_SEG + 1;

    for (let k = 0; k < totalPts; k++) {
      const segIdx = Math.min(n - 2, Math.floor(k / SUBDIV_PER_SEG));
      const u = k === totalPts - 1 ? 1.0 : (k % SUBDIV_PER_SEG) / SUBDIV_PER_SEG;
      const s1 = this.samples[segIdx];
      const s2 = this.samples[segIdx + 1];

      evalSplinePoint(segIdx, u, _spPos, _spUp);
      if (k < totalPts - 1) {
        const nextSeg = Math.min(n - 2, Math.floor((k + 1) / SUBDIV_PER_SEG));
        const nextU = k + 1 === totalPts - 1 ? 1.0 : ((k + 1) % SUBDIV_PER_SEG) / SUBDIV_PER_SEG;
        evalSplinePoint(nextSeg, nextU, _spNext, _tmpDir);
        _spTan.subVectors(_spNext, _spPos);
      } else {
        const prevSeg = Math.min(n - 2, Math.floor((k - 1) / SUBDIV_PER_SEG));
        const prevU = ((k - 1) % SUBDIV_PER_SEG) / SUBDIV_PER_SEG;
        evalSplinePoint(prevSeg, prevU, _spNext, _tmpDir);
        _spTan.subVectors(_spPos, _spNext);
      }
      _spTan.addScaledVector(_spUp, -_spTan.dot(_spUp));
      if (_spTan.lengthSq() > 1e-6) {
        _spTan.normalize();
        // Samples go from stern (newest) toward tail (oldest), so reverse tangent = ship forward
        _spSide.crossVectors(_spTan, _spUp).normalize();
      } else {
        _spSide.lerpVectors(s1.side, s2.side, u).normalize();
      }

      const age = s1.age + (s2.age - s1.age) * u;
      const sMaxAge = s1.maxAge + (s2.maxAge - s1.maxAge) * u;
      const baseW = s1.baseWidth + (s2.baseWidth - s1.baseWidth) * u;
      const spreadR = (s1.spreadRate ?? 2.25) + ((s2.spreadRate ?? 2.25) - (s1.spreadRate ?? 2.25)) * u;
      const vCoord = s1.vCoord + (s2.vCoord - s1.vCoord) * u;

      const ageT = Math.min(1, age / sMaxAge);
      const halfW = baseW * (0.85 + ageT * spreadR);

      if (board) {
        _tmpL.copy(_spPos).addScaledVector(_spSide, halfW);
        _tmpL.y = lift;
        _tmpR.copy(_spPos).addScaledVector(_spSide, -halfW);
        _tmpR.y = lift;
      } else {
        _tmpDir.copy(_spUp).addScaledVector(_spSide, halfW / R).normalize();
        _tmpL.copy(_tmpDir).multiplyScalar(R + lift);
        _tmpDir.copy(_spUp).addScaledVector(_spSide, -halfW / R).normalize();
        _tmpR.copy(_tmpDir).multiplyScalar(R + lift);
      }

      const vi = k * 2;
      this.positions[vi * 3] = _tmpL.x;
      this.positions[vi * 3 + 1] = _tmpL.y;
      this.positions[vi * 3 + 2] = _tmpL.z;
      this.positions[(vi + 1) * 3] = _tmpR.x;
      this.positions[(vi + 1) * 3 + 1] = _tmpR.y;
      this.positions[(vi + 1) * 3 + 2] = _tmpR.z;

      this.uvs[vi * 2] = 0;
      this.uvs[vi * 2 + 1] = vCoord;
      this.uvs[(vi + 1) * 2] = 1;
      this.uvs[(vi + 1) * 2 + 1] = vCoord;

      const headFade = k === 0 ? 0.25 : Math.min(1, k / (2.5 * SUBDIV_PER_SEG));
      const tailFade = Math.pow(Math.max(0, 1 - ageT), 2.0);
      const a = headFade * tailFade * 0.92;
      this.alphas[vi] = a;
      this.alphas[vi + 1] = a;
    }

    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.uv.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
    this.geo.setDrawRange(0, (totalPts - 1) * 6);
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.geo.dispose();
    this.mat.dispose();
    if (this.puffMesh) {
      this.scene.remove(this.puffMesh);
      this.puffGeo.dispose();
      this.puffMat.dispose();
    }
    if (this.bowSplashMesh) {
      this.scene.remove(this.bowSplashMesh);
      this.bowSplashGeo.dispose();
      this.bowSplashMat.dispose();
    }
    if (this.bowBubbleMesh) {
      this.scene.remove(this.bowBubbleMesh);
      this.bowBubbleGeo.dispose();
      this.bowBubbleMat.dispose();
    }
    for (const c of this.sideCrests) {
      if (c.mesh.parent) c.mesh.parent.remove(c.mesh);
      c.mat.dispose();
    }
    if (this.hullSplash) {
      if (this.hullSplash.mesh.parent) this.hullSplash.mesh.parent.remove(this.hullSplash.mesh);
      this.hullSplash.geo.dispose();
      this.hullSplash.mat.dispose();
      this.hullSplash = null;
    }
  }
}

const HULL_SPLASH_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const HULL_SPLASH_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSpeed;
  uniform float uBoost;
  uniform float uFlicker;
  varying vec2 vUv;
  ${NOISE_GLSL}

  void main() {
    // Plane local coords (after rotateX(-PI/2)): x in [-1, 1], y in [-1, 1] (+1 = front bow/+Z, -1 = stern/-Z)
    vec2 p = vec2(vUv.x * 2.0 - 1.0, (1.0 - vUv.y) * 2.0 - 1.0);
    float ax = abs(p.x);

    // Thickest & biggest right around the front tip of the ship (y ~ 0.65), tapering smoothly back
    float frontWeight = smoothstep(-0.72, 0.32, p.y) * smoothstep(0.99, 0.62, p.y);
    float scroll = uTime * (3.2 + uSpeed * 5.6 + uBoost * 3.0);

    float n1 = fbm(vec2(p.x * 6.0, p.y * 5.2 + scroll));
    float n2 = fbm(vec2(p.x * 14.5 - uTime * 2.6, p.y * 11.5 + scroll * 1.75));
    // Fast high-frequency wave-slap flicker at the bow contact edge
    float flickerRipple = sin(uTime * 19.0 + p.y * 14.0 + ax * 10.0) * 0.5 + 0.5;
    float contactPulse = 0.68 + uFlicker * 0.52 + (flickerRipple - 0.5) * 0.24;

    // Thick frothy prow-tip cushion surging & flickering right at the nose of the ship
    float tipDist = length(vec2(ax * 1.25, (p.y - 0.64) * 1.55));
    float tipCushion = (1.0 - smoothstep(0.10, (0.46 + uFlicker * 0.18) + n1 * 0.24, tipDist)) *
      (0.35 + uSpeed * 0.92 + uBoost * 0.35) * contactPulse;

    // Sweeping translucent turquoise-and-foam V-wave arms matching Drift Splash Shield palette
    float bowProgress = max(0.0, 0.78 - p.y);
    float vDist = abs(ax - (0.06 + bowProgress * (0.54 + uSpeed * 0.2)));
    float armWidth = (0.12 + n1 * 0.18 + uFlicker * 0.06) * (0.55 + uSpeed * 0.6 + uBoost * 0.25);
    float vArms = (1.0 - smoothstep(armWidth * 0.32, armWidth, vDist)) * frontWeight *
      (0.32 + uSpeed * 0.85) * (0.76 + flickerRipple * 0.38);

    float body = clamp(max(tipCushion, vArms) * (0.64 + n2 * 0.72), 0.0, 1.0);
    // Crisp flickering lacy holes along the outer spray edge
    float edgeBreak = smoothstep(0.14 + (1.0 - uFlicker) * 0.16, 0.48, body);
    float alpha = edgeBreak * (0.78 + uFlicker * 0.18);
    if (alpha < 0.03) discard;

    // Exact Drift Splash Shield palette: deep backlit turquoise -> glowing aqua -> lacy pure-white foam
    vec3 deepTeal = vec3(0.05, 0.62, 0.74);
    vec3 glowAqua = vec3(0.32, 0.95, 0.92);
    vec3 pureFoam = vec3(0.97, 0.998, 1.0);

    vec3 col = mix(deepTeal, glowAqua, smoothstep(0.12, 0.44, body));
    col = mix(col, pureFoam, smoothstep(0.34, 0.70, body + (n2 - 0.5) * 0.32 + uFlicker * 0.12));

    gl_FragColor = vec4(col, alpha);
  }
`;

const WAVE_CREST_VERT = /* glsl */ `
  uniform float uProgress;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = position;
    // Grow upward fast, then curl further outward as the wave breaks
    float rise = uProgress < 0.25 ? mix(0.25, 1.0, uProgress / 0.25) : mix(1.0, 0.72, (uProgress - 0.25) / 0.75);
    p.y *= rise;
    p.x += pow(uv.y, 1.6) * uProgress * 1.45;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const WAVE_CREST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform float uSeed;
  varying vec2 vUv;
  ${NOISE_GLSL}

  void main() {
    // Taper crescent horizontally so wave ends feather naturally
    float hMask = sin(vUv.x * 3.14159265);
    hMask = pow(max(0.0, hMask), 0.72);

    float n1 = fbm(vec2(vUv.x * 6.5 + uSeed, vUv.y * 4.5 - uTime * 1.6));
    float n2 = fbm(vec2(vUv.x * 14.0 - uSeed * 2.0, vUv.y * 9.0 - uTime * 2.4));

    // Organic jagged wave silhouette along the top edge
    float crestHeight = hMask * (0.72 + n1 * 0.42);
    float topCutoff = 1.0 - smoothstep(crestHeight - 0.22, crestHeight + 0.06, vUv.y);

    // Dissolve into lacy droplets near end of life
    float dissolveNoise = n2 * 0.7 + n1 * 0.3;
    float lifeFade = 1.0 - smoothstep(0.45, 1.0, uProgress);
    float holeMask = smoothstep(uProgress * 0.62 - 0.08, uProgress * 0.62 + 0.24, dissolveNoise + (1.0 - vUv.y) * 0.35);

    float alpha = topCutoff * holeMask * lifeFade * smoothstep(0.0, 0.14, vUv.y) * 0.94;
    if (alpha < 0.025) discard;

    // Backlit translucent turquoise lower wave -> bright lacy white foam crest on top
    vec3 deepTeal = vec3(0.05, 0.62, 0.74);
    vec3 glowAqua = vec3(0.32, 0.95, 0.92);
    vec3 pureFoam = vec3(0.97, 0.998, 1.0);

    float bodyGrad = smoothstep(0.05, 0.65, vUv.y);
    vec3 waterCol = mix(deepTeal, glowAqua, bodyGrad * (0.65 + n1 * 0.55));
    float foamBand = smoothstep(crestHeight - 0.34, crestHeight - 0.08, vUv.y + (n2 - 0.5) * 0.24);
    vec3 col = mix(waterCol, pureFoam, clamp(foamBand + n2 * 0.28, 0.0, 1.0));

    gl_FragColor = vec4(col, alpha);
  }
`;

let sharedWaveCrestGeo = null;
function getWaveCrestGeometry() {
  if (sharedWaveCrestGeo) return sharedWaveCrestGeo;
  // Curved arched wave sheet extending along Z (length) and rising in Y, curling outward toward +X
  const segX = 16;
  const segY = 10;
  const geo = new THREE.PlaneGeometry(6.8, 3.6, segX, segY);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / 6.8; // -0.5 .. +0.5 along ship length
    const v = (pos.getY(i) + 1.8) / 3.6; // 0 .. 1 from water to crest
    const archCurve = Math.cos(u * Math.PI) * 1.15;
    const curlX = archCurve + Math.pow(v, 1.8) * 1.55;
    const heightY = Math.sin(v * Math.PI * 0.62) * 3.25 * (0.65 + 0.35 * Math.cos(u * Math.PI));
    const alongZ = u * 6.8;
    pos.setXYZ(i, curlX, heightY, alongZ);
  }
  geo.computeVertexNormals();
  sharedWaveCrestGeo = geo;
  return sharedWaveCrestGeo;
}

/**
 * Creates a translucent curling turquoise-and-foam drift wave crest mesh.
 * `outwardSign`: +1 if wave curls toward local +X (port), -1 toward -X (starboard).
 */
export function createDriftWaveCrest(scaleFactor = 1.0, outwardSign = 1) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: WAVE_CREST_VERT,
    fragmentShader: WAVE_CREST_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uSeed: { value: Math.random() * 20.0 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(getWaveCrestGeometry(), mat);
  mesh.scale.set(outwardSign * scaleFactor, scaleFactor, scaleFactor);
  mesh.renderOrder = 4;
  return { mesh, mat };
}

const SPLASH_CROWN_VERT = /* glsl */ `
  uniform float uProgress;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = position;
    float rise = uProgress < 0.28 ? mix(0.2, 1.0, uProgress / 0.28) : mix(1.0, 0.58, (uProgress - 0.28) / 0.72);
    float flare = 1.0 + uProgress * 0.65 * uv.y;
    p.x *= flare;
    p.z *= flare;
    p.y *= rise;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const SPLASH_CROWN_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform float uSeed;
  varying vec2 vUv;
  ${NOISE_GLSL}

  void main() {
    // Wrap seamlessly around 0..1 cylinder circumference using sin/cos
    float ang = vUv.x * 6.2831853;
    vec2 ringUv = vec2(cos(ang), sin(ang)) * 1.8;

    float n1 = fbm(ringUv * 1.4 + vec2(uSeed, vUv.y * 3.0 - uTime * 1.4));
    float n2 = fbm(ringUv * 3.2 - vec2(uSeed * 1.7, vUv.y * 6.5 - uTime * 2.2));

    float crestHeight = 0.62 + n1 * 0.44;
    float topCutoff = 1.0 - smoothstep(crestHeight - 0.24, crestHeight + 0.06, vUv.y);

    float dissolveNoise = n2 * 0.68 + n1 * 0.32;
    float lifeFade = 1.0 - smoothstep(0.42, 1.0, uProgress);
    float holeMask = smoothstep(uProgress * 0.65 - 0.08, uProgress * 0.65 + 0.22, dissolveNoise + (1.0 - vUv.y) * 0.32);

    float alpha = topCutoff * holeMask * lifeFade * smoothstep(0.0, 0.14, vUv.y) * 0.92;
    if (alpha < 0.025) discard;

    vec3 deepTeal = vec3(0.06, 0.64, 0.76);
    vec3 glowAqua = vec3(0.36, 0.96, 0.94);
    vec3 pureFoam = vec3(0.97, 0.998, 1.0);

    float bodyGrad = smoothstep(0.05, 0.65, vUv.y);
    vec3 waterCol = mix(deepTeal, glowAqua, bodyGrad * (0.62 + n1 * 0.52));
    float foamBand = smoothstep(crestHeight - 0.36, crestHeight - 0.08, vUv.y + (n2 - 0.5) * 0.24);
    vec3 col = mix(waterCol, pureFoam, clamp(foamBand + n2 * 0.26, 0.0, 1.0));

    gl_FragColor = vec4(col, alpha);
  }
`;

let sharedSplashCrownGeo = null;
function getSplashCrownGeometry() {
  if (sharedSplashCrownGeo) return sharedSplashCrownGeo;
  const geo = new THREE.CylinderGeometry(2.15, 0.95, 2.8, 28, 8, true);
  geo.translate(0, 1.4, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const v = Math.max(0, Math.min(1, y / 2.8));
    const flare = 1.0 + Math.pow(v, 1.7) * 0.35;
    const archY = Math.sin(v * Math.PI * 0.64) * 2.8;
    pos.setXYZ(i, x * flare, archY, z * flare);
  }
  geo.computeVertexNormals();
  sharedSplashCrownGeo = geo;
  return sharedSplashCrownGeo;
}

/**
 * 360-degree translucent turquoise & lacy white foam splash crown for bomb/cannonball water impacts.
 */
export function createSplashCrown(scaleFactor = 1.0) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SPLASH_CROWN_VERT,
    fragmentShader: SPLASH_CROWN_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uSeed: { value: Math.random() * 20.0 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(getSplashCrownGeometry(), mat);
  mesh.scale.setScalar(scaleFactor);
  mesh.renderOrder = 4;
  return { mesh, mat };
}
