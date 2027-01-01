import * as THREE from 'three';
import { BASE_SHIP_STATS, CRAZY_ISLANDS, ISLANDS, MAX_WATER_ISLANDS } from './config.js';
import {
  BASE_BOARD_HALF,
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  arbitraryTangent,
} from './planet.js';
import {
  toonMat,
  glowMat,
  addInkEdges,
  enableRealShadows,
  setSurfaceWaterline,
  getWoodPlankTexture,
  getSandTexture,
  getGrassTexture,
} from './toon.js';
import { createWaterMaterial } from './water.js';
import { IslandTown, TOWN_SLOTS } from './islandTown.js';

const SUN_DIR = new THREE.Vector3(145, 138, 95).normalize();
// Cool back-rim light opposite the default camera: rims silhouettes and lays a crisp glint on water
const RIM_DIR = new THREE.Vector3(-115, 160, -125).normalize();

const VISUAL_MOODS = {
  skirmish: {
    sunColor: 0xfff5db,
    sunIntensity: 3.55,
    hemiSky: 0xe6f8ff,
    hemiGround: 0x1b5c78,
    hemiIntensity: 0.68,
    rimColor: 0xb4eeff,
    rimIntensity: 1.45,
    fillColor: 0x6ecdf0,
    fillIntensity: 0.84,
    atmoColor: 0x5ae2f5,
    atmoSunColor: 0xffe49c,
    skyTop: 0x1c62ad,
    skyHorizon: 0x7ad4f2,
    starOpacity: 0.0,
  },
  solo: {
    sunColor: 0xfff1d2,
    sunIntensity: 3.55,
    hemiSky: 0xdff5ff,
    hemiGround: 0x18526e,
    hemiIntensity: 0.65,
    rimColor: 0xa8e8ff,
    rimIntensity: 1.45,
    fillColor: 0x64c2e6,
    fillIntensity: 0.82,
    atmoColor: 0x4fd6ec,
    atmoSunColor: 0xffdc92,
    skyTop: 0x18589e,
    skyHorizon: 0x6ec9ea,
    starOpacity: 0.0,
  },
  bomber: {
    sunColor: 0xffe4b0,
    sunIntensity: 3.5,
    hemiSky: 0xe8f9ff,
    hemiGround: 0x1b5c70,
    hemiIntensity: 0.66,
    rimColor: 0xffd29e,
    rimIntensity: 1.4,
    fillColor: 0x64c8dc,
    fillIntensity: 0.82,
    atmoColor: 0x5ce0ea,
    atmoSunColor: 0xffc680,
    skyTop: 0x2268a8,
    skyHorizon: 0x8adcf0,
    starOpacity: 0.0,
  },
  uber: {
    sunColor: 0xffebb8,
    sunIntensity: 3.6,
    hemiSky: 0xeafaff,
    hemiGround: 0x1c6074,
    hemiIntensity: 0.68,
    rimColor: 0xb6f0ff,
    rimIntensity: 1.45,
    fillColor: 0x6cd0e6,
    fillIntensity: 0.84,
    atmoColor: 0x5ee4ec,
    atmoSunColor: 0xffdc90,
    skyTop: 0x1e66aa,
    skyHorizon: 0x84daf2,
    starOpacity: 0.0,
  },
  crazy: {
    sunColor: 0xfff6d8,
    sunIntensity: 3.65,
    hemiSky: 0xecfbff,
    hemiGround: 0x1a627a,
    hemiIntensity: 0.7,
    rimColor: 0xbcf4ff,
    rimIntensity: 1.5,
    fillColor: 0x70d4ec,
    fillIntensity: 0.86,
    atmoColor: 0x62ebfa,
    atmoSunColor: 0xffe8a6,
    skyTop: 0x1b68b4,
    skyHorizon: 0x86e2f8,
    starOpacity: 0.0,
  },
  neon: {
    sunColor: 0x9be7ff,
    sunIntensity: 2.55,
    hemiSky: 0x67e8f9,
    hemiGround: 0x16092e,
    hemiIntensity: 0.58,
    rimColor: 0xf43fff,
    rimIntensity: 2.45,
    fillColor: 0x22d3ee,
    fillIntensity: 1.05,
    atmoColor: 0x00f5ff,
    atmoSunColor: 0xff2ef5,
    skyTop: 0x030510,
    skyHorizon: 0x111238,
    starOpacity: 1.0,
  },
  wake: {
    sunColor: 0xa6c4d8,
    sunIntensity: 2.1,
    hemiSky: 0x94b8cf,
    hemiGround: 0x102838,
    hemiIntensity: 0.42,
    rimColor: 0x7ba5c2,
    rimIntensity: 0.95,
    fillColor: 0x3b6880,
    fillIntensity: 0.55,
    atmoColor: 0x326a82,
    atmoSunColor: 0x90b6c8,
    skyTop: 0x0e1e34,
    skyHorizon: 0x26415c,
    starOpacity: 0.65,
  },
};

const WAKE_SUNNY_MOOD = {
  sunColor: 0xfff6cc,
  sunIntensity: 4.55,
  hemiSky: 0xf0fcff,
  hemiGround: 0x1d687e,
  hemiIntensity: 0.74,
  rimColor: 0xc6f6ff,
  rimIntensity: 1.65,
  fillColor: 0x78dcf2,
  fillIntensity: 0.95,
  atmoColor: 0x6ef0ff,
  atmoSunColor: 0xffe896,
  skyTop: 0x1e6ec0,
  skyHorizon: 0x98eafc,
  starOpacity: 0.0,
};

/**
 * Image-based lighting for a sunlit maritime diorama: warm golden sun softbox,
 * luminous turquoise zenith sky, cool cyan rim panel, and deep sea bounce.
 */
function buildStudioEnvironment(renderer) {
  const envScene = new THREE.Scene();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(50, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uKeyDir: { value: SUN_DIR },
        uRimDir: { value: RIM_DIR },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uKeyDir;
        uniform vec3 uRimDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float up = d.y * 0.5 + 0.5;
          vec3 col = mix(vec3(0.08, 0.22, 0.34), vec3(0.24, 0.56, 0.78), smoothstep(0.18, 0.58, up));
          col = mix(col, vec3(0.42, 0.72, 0.96), smoothstep(0.58, 1.0, up));
          // Crisp warm sunlit key softbox + gentle golden atmospheric bloom
          col += vec3(1.0, 0.89, 0.68) * 5.8 * smoothstep(0.86, 0.985, dot(d, uKeyDir));
          col += vec3(1.0, 0.93, 0.78) * 0.55 * smoothstep(0.25, 0.9, dot(d, uKeyDir));
          // Clean turquoise sky rim strip
          col += vec3(0.56, 0.9, 1.0) * 2.8 * smoothstep(0.85, 0.98, dot(d, uRimDir));
          col += vec3(0.28, 0.64, 0.84) * 0.42 * smoothstep(0.2, 0.9, dot(d, uRimDir));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  envScene.add(dome);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTexture = pmrem.fromScene(envScene, 0.032).texture;
  pmrem.dispose();
  dome.geometry.dispose();
  dome.material.dispose();
  return envTexture;
}

let sharedGlowTex = null;
export function getSoftGlowTexture() {
  if (sharedGlowTex) return sharedGlowTex;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 240, 185, 1.0)');
  grad.addColorStop(0.35, 'rgba(255, 214, 120, 0.55)');
  grad.addColorStop(1, 'rgba(255, 190, 90, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  sharedGlowTex = new THREE.CanvasTexture(canvas);
  return sharedGlowTex;
}

export function createEnvironment(scene, renderer) {
  // Deep celestial backdrop (complemented by gradient sky dome & twinkling starfield)
  scene.background = new THREE.Color(0x0c1b26);
  scene.fog = null;

  // Image-based studio lighting drives ambient light and every reflection
  scene.environment = buildStudioEnvironment(renderer);
  scene.environmentIntensity = 1.12;

  // Soft sky/bounce ambient, warm shadow-casting 3/4 key and cool rim/fill sculpting
  const hemiLight = new THREE.HemisphereLight(0xd8f4ff, 0x164e64, 0.5);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffefca, 4.15);
  sunLight.position.copy(SUN_DIR).multiplyScalar(220);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 4096;
  sunLight.shadow.mapSize.height = 4096;
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 480;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.045;
  sunLight.shadow.radius = 2.0;
  scene.add(sunLight);
  scene.add(sunLight.target);

  let lastShadowExtent = 155;
  // Fit the shadow frustum tightly to whatever is on stage so texel density stays razor-crisp
  function fitShadowFrustum(extent) {
    const clamped = Math.max(48, Math.min(340, extent));
    if (Math.abs(clamped - lastShadowExtent) < 1.5) return;
    lastShadowExtent = clamped;
    const cam = sunLight.shadow.camera;
    cam.left = -clamped;
    cam.right = clamped;
    cam.top = clamped;
    cam.bottom = -clamped;
    cam.updateProjectionMatrix();
  }
  fitShadowFrustum(110);

  const fillLight = new THREE.DirectionalLight(0x62b7d4, 0.72);
  fillLight.position.set(-140, -110, -120);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0x9ce3ff, 1.35);
  rimLight.position.copy(RIM_DIR).multiplyScalar(210);
  scene.add(rimLight);

  // Subtle celestial gradient sky dome + twinkling multi-hue starfield
  const skyDome = buildSkyBackdrop(scene);
  const starField = buildStarfield(scene);

  // ---- Spherical Ocean Planet with Triplanar Voronoi Foam Web & Localized Cloud Rain Ripples ----
  const islandUniformsVec4 = Array.from({ length: MAX_WATER_ISLANDS }, (_, i) =>
    ISLANDS[i]
      ? new THREE.Vector4(ISLANDS[i].dir.x, ISLANDS[i].dir.y, ISLANDS[i].dir.z, ISLANDS[i].radius)
      : new THREE.Vector4(0, 1, 0, 0)
  );
  const cloudDirUniforms = Array.from({ length: 8 }, () => new THREE.Vector3(0, 1, 0));

  const R = getPlanetRadius();
  const liveSunDir = SUN_DIR.clone();
  const oceanUniforms = {
    uTime: { value: 0 },
    uPlanetRadius: { value: R },
    uSunDir: { value: liveSunDir },
    uRainEnabled: { value: BASE_SHIP_STATS.rainEnabled ? 1.0 : 0.0 },
    uPatternScale: { value: BASE_SHIP_STATS.waterPatternScale || 1.0 },
    uPatternBlend: { value: BASE_SHIP_STATS.waterSurfaceWebEnabled !== false ? (BASE_SHIP_STATS.waterPatternBlend ?? 1.0) : 0.0 },
    uSubCausticBlend: { value: BASE_SHIP_STATS.waterSubCausticEnabled !== false ? (BASE_SHIP_STATS.waterSubCausticBlend ?? 1.0) : 0.0 },
    uFoamScale: { value: BASE_SHIP_STATS.waterFoamScale || 1.0 },
    uSwellBlend: { value: BASE_SHIP_STATS.waterSwellEnabled !== false ? (BASE_SHIP_STATS.waterSwellBlend ?? 1.0) : 0.0 },
    uFoamAmount: { value: BASE_SHIP_STATS.waterFoamEnabled !== false ? (BASE_SHIP_STATS.waterFoamAmount ?? 1.0) : 0.0 },
    uDepthPoolBlend: { value: BASE_SHIP_STATS.waterDepthPoolsEnabled !== false ? (BASE_SHIP_STATS.waterDepthPoolBlend ?? 1.0) : 0.0 },
    uWaveNormalStrength: { value: BASE_SHIP_STATS.waterWaveNormalsEnabled !== false ? (BASE_SHIP_STATS.waterWaveNormalStrength ?? 1.0) : 0.0 },
    uCloudShadow: { value: BASE_SHIP_STATS.waterCloudShadowEnabled !== false ? 1.0 : 0.0 },
    uSunGlare: { value: BASE_SHIP_STATS.waterGlareEnabled !== false ? (BASE_SHIP_STATS.waterSunGlare ?? 1.0) : 0.0 },
    uFresnel: { value: BASE_SHIP_STATS.waterGlareEnabled !== false ? (BASE_SHIP_STATS.waterFresnel ?? 1.0) : 0.0 },
    uRoughness: { value: BASE_SHIP_STATS.waterRoughness ?? 0.28 },
    uShoreWidth: { value: BASE_SHIP_STATS.islandShoreWidth ?? 1.0 },
    uShoreFoam: { value: BASE_SHIP_STATS.islandShoreFoam ?? 1.15 },
    uCloudDirs: { value: cloudDirUniforms },
    ...createWaterPalette(),
    uIslands: { value: islandUniformsVec4 },
    uIslandCount: { value: Math.min(MAX_WATER_ISLANDS, ISLANDS.length) },
  };

  // Unit sphere scaled live to R
  const oceanGeo = new THREE.SphereGeometry(1, 112, 76);
  const oceanMat = createWaterMaterial({ sphere: true, uniforms: oceanUniforms });

  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.scale.setScalar(R);
  oceanMesh.receiveShadow = true;

  const sphereGroup = new THREE.Group();
  scene.add(sphereGroup);
  sphereGroup.add(oceanMesh);

  // Sun-aware translucent atmospheric outer scattering halo around the planet
  const atmoGeo = new THREE.SphereGeometry(1.065, 56, 36);
  const atmoMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uSunDir: { value: liveSunDir },
      uAtmoColor: { value: new THREE.Color(0x44d6e6) },
      uSunColor: { value: new THREE.Color(0xffe09a) },
    },
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      void main() {
        vWorldNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
        vViewNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform vec3 uAtmoColor;
      uniform vec3 uSunColor;
      varying vec3 vWorldNormal;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;
      void main() {
        float ndv = clamp(abs(dot(normalize(vViewNormal), normalize(vViewPos))), 0.0, 1.0);
        float innerGlow = pow(1.0 - ndv, 3.2) * smoothstep(0.0, 0.38, ndv);
        float outerMist = pow(1.0 - ndv, 6.0) * 0.65;
        float sunSide = smoothstep(-0.35, 0.85, dot(normalize(vWorldNormal), normalize(uSunDir)));
        vec3 col = mix(uAtmoColor, mix(uAtmoColor, uSunColor, 0.42), sunSide);
        float alpha = (innerGlow * 0.46 + outerMist * 0.25) * (0.55 + 0.45 * sunSide);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
  atmoMesh.scale.setScalar(R);
  sphereGroup.add(atmoMesh);

  // ---- Harbor Islands Placed Around the Sphere ----
  // Separate groups so Crazy Delivery owns ALL its islands (0..N-1) independently from BASE_ISLANDS[0]
  const baseIslandsGroup = new THREE.Group();
  sphereGroup.add(baseIslandsGroup);
  const islandEntries = [];
  const animated = {
    lighthouseBeams: [],
    rowboats: [],
    gulls: [],
    clouds: [],
    islandTown: null,
  };

  const UP_Y = new THREE.Vector3(0, 1, 0);
  ISLANDS.forEach((isl, idx) => {
    const mesh = buildHarborIsland(isl, isl.seed ?? idx, animated);
    const quat = new THREE.Quaternion().setFromUnitVectors(UP_Y, isl.dir);
    mesh.quaternion.copy(quat);
    mesh.position.copy(isl.dir).multiplyScalar(R - 1.35);
    baseIslandsGroup.add(mesh);
    islandEntries.push({ cfg: isl, mesh });
  });
  buildSeagullsForIslands(ISLANDS, baseIslandsGroup, animated.gulls, 4, 1);

  // Full archipelago group for Crazy Delivery mode (indices 0..N-1, hidden in other modes)
  const crazyIslandsGroup = new THREE.Group();
  crazyIslandsGroup.visible = false;
  sphereGroup.add(crazyIslandsGroup);
  let crazyEntries = [];
  const crazyAnimated = {
    lighthouseBeams: [],
    rowboats: [],
    gulls: [],
    islandTown: null,
  };
  let isCrazyIslandMode = false;
  let baseWaterIslands = ISLANDS;
  let extraWaterShores = [];

  function _flushWaterShores() {
    const baseCount = Math.min(MAX_WATER_ISLANDS, baseWaterIslands.length);
    let total = 0;
    for (let i = 0; i < baseCount && total < MAX_WATER_ISLANDS; i++) {
      const isl = baseWaterIslands[i];
      if (!isl?.dir) continue;
      islandUniformsVec4[total].set(isl.dir.x, isl.dir.y, isl.dir.z, isl.radius);
      total++;
    }
    for (let i = 0; i < extraWaterShores.length && total < MAX_WATER_ISLANDS; i++) {
      const sh = extraWaterShores[i];
      const d = sh?.dir || sh?.up;
      if (!d || !(sh.radius > 0)) continue;
      islandUniformsVec4[total].set(d.x, d.y, d.z, sh.radius);
      total++;
    }
    oceanUniforms.uIslandCount.value = total;
    for (let i = total; i < MAX_WATER_ISLANDS; i++) {
      islandUniformsVec4[i].set(0, 1, 0, 0);
    }
  }

  function uploadWaterIslands(list) {
    baseWaterIslands = Array.isArray(list) ? list : [];
    _flushWaterShores();
  }

  function setExtraWaterShores(shores = []) {
    extraWaterShores = Array.isArray(shores)
      ? shores.map((s) => ({
          dir: s.dir || s.up,
          radius: (s.radius || 7.2) * 1.04,
        }))
      : [];
    _flushWaterShores();
  }

  function disposeGroupChildren(group) {
    const seenGeos = new Set();
    const seenMats = new Set();
    group.traverse((obj) => {
      if (obj.geometry && !obj.geometry.userData?.sharedGeo && !seenGeos.has(obj.geometry)) {
        seenGeos.add(obj.geometry);
        obj.geometry.dispose();
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && !m.userData?.sharedMat && !seenMats.has(m)) {
            seenMats.add(m);
            m.dispose();
          }
        }
      }
    });
    while (group.children.length > 0) {
      group.remove(group.children[0]);
    }
  }

  function rebuildCrazyIslands(list = CRAZY_ISLANDS) {
    disposeGroupChildren(crazyIslandsGroup);
    crazyEntries = [];
    crazyAnimated.lighthouseBeams.length = 0;
    crazyAnimated.rowboats.length = 0;
    crazyAnimated.gulls.length = 0;
    crazyAnimated.islandTown = null;

    const curR = getPlanetRadius();
    const gullHosts = [];
    list.forEach((isl, i) => {
      const mesh = buildHarborIsland(isl, isl.seed ?? i, crazyAnimated);
      const quat = new THREE.Quaternion().setFromUnitVectors(UP_Y, isl.dir);
      mesh.quaternion.copy(quat);
      mesh.position.copy(isl.dir).multiplyScalar(curR - 1.35);
      crazyIslandsGroup.add(mesh);
      crazyEntries.push({ cfg: isl, mesh });
      if (i === 0 || i % 4 === 2) gullHosts.push(isl);
    });
    if (gullHosts.length > 0) {
      buildSeagullsForIslands(gullHosts, crazyIslandsGroup, crazyAnimated.gulls, 2, 1);
    }
    enableRealShadows(crazyIslandsGroup);
    if (isCrazyIslandMode) {
      uploadWaterIslands(list);
    }
    syncIslandShoresAndCorals();
    updateWorldScale();
  }

  function updateIslandPose(idx, isl) {
    const entry = crazyEntries[idx];
    const targetIsl = isl || entry?.cfg;
    if (!targetIsl) return;
    const curR = getPlanetRadius();
    if (entry?.mesh) {
      const quat = new THREE.Quaternion().setFromUnitVectors(UP_Y, targetIsl.dir);
      entry.mesh.quaternion.copy(quat);
      entry.mesh.position.copy(targetIsl.dir).multiplyScalar(curR - 1.35);
      entry.cfg = targetIsl;
    }
    if (isCrazyIslandMode && idx >= 0 && idx < MAX_WATER_ISLANDS) {
      islandUniformsVec4[idx].set(targetIsl.dir.x, targetIsl.dir.y, targetIsl.dir.z, targetIsl.radius);
    }
    for (const g of crazyAnimated.gulls) {
      if (g.islandId && g.islandId === targetIsl.id) {
        g.centerDir.copy(targetIsl.dir);
        g.t1.copy(arbitraryTangent(targetIsl.dir));
        g.t2.crossVectors(targetIsl.dir, g.t1).normalize();
      }
    }
  }

  // Drifting stylized clouds orbiting high around the ocean planet
  buildDriftingClouds(sphereGroup, animated.clouds);

  // Localized radial rain streaks falling ONLY underneath each drifting cloud
  const rainSystem = createCloudRain(sphereGroup, animated.clouds);

  // ---- Isometric Cutaway Diorama Board (Used for Bomber Sea Mode!) ----
  const boardEnv = buildIsometricBoardEnvironment(scene);
  boardEnv.group.visible = false;

  rebuildCrazyIslands(CRAZY_ISLANDS);

  enableRealShadows(scene);

  function setTopology(mode) {
    const useBoard = mode === 'board';
    sphereGroup.visible = !useBoard;
    boardEnv.group.visible = useBoard;
    // Waterline wet-band & contact AO now work on BOTH Flat Board and Spherical Planet!
    setSurfaceWaterline(useBoard, getPlanetRadius());
    updateWorldScale();
  }

  function updateWorldScale() {
    const newR = getPlanetRadius();
    oceanMesh.scale.setScalar(newR);
    atmoMesh.scale.setScalar(newR);
    oceanUniforms.uPlanetRadius.value = newR;
    setSurfaceWaterline(isBoardMode(), newR);

    for (const entry of islandEntries) {
      entry.mesh.position.copy(entry.cfg.dir).multiplyScalar(newR - 1.35);
    }
    for (const entry of crazyEntries) {
      entry.mesh.position.copy(entry.cfg.dir).multiplyScalar(newR - 1.35);
    }

    boardEnv.updateScale();
    fitShadowFrustum(isBoardMode() ? Math.min(130, getBoardHalfSize() * 1.45 + 14) : Math.min(130, newR * 1.15 + 24));
  }

  function setVisualMood(modeId = 'skirmish') {
    wakeRainSuppress = false;
    currentVisualMood = VISUAL_MOODS[modeId] ? modeId : 'skirmish';
    const mood = VISUAL_MOODS[currentVisualMood];
    sunLight.color.setHex(mood.sunColor);
    sunLight.intensity = mood.sunIntensity;
    hemiLight.color.setHex(mood.hemiSky);
    hemiLight.groundColor.setHex(mood.hemiGround);
    hemiLight.intensity = mood.hemiIntensity;
    rimLight.color.setHex(mood.rimColor);
    rimLight.intensity = mood.rimIntensity;
    fillLight.color.setHex(mood.fillColor);
    fillLight.intensity = mood.fillIntensity;
    atmoMat.uniforms.uAtmoColor.value.setHex(mood.atmoColor);
    atmoMat.uniforms.uSunColor.value.setHex(mood.atmoSunColor);
    skyDome.setColors(mood.skyTop, mood.skyHorizon);
    scene.background.setHex(mood.skyTop);
    starField.setOpacity(mood.starOpacity ?? 0.0);
  }

  function setWaterPalette(style = 'classic') {
    const pal = createWaterPalette(style);
    oceanUniforms.uDeepColor.value.copy(pal.uDeepColor.value);
    oceanUniforms.uMidColor.value.copy(pal.uMidColor.value);
    oceanUniforms.uShallowColor.value.copy(pal.uShallowColor.value);
    oceanUniforms.uMintColor.value.copy(pal.uMintColor.value);
    oceanUniforms.uFoamColor.value.copy(pal.uFoamColor.value);
    oceanUniforms.uNeonIntensity.value = pal.uNeonIntensity.value;
  }

  let wakeRainSuppress = false;
  let currentVisualMood = 'skirmish';
  const _eclipseBaseRim = new THREE.Color();
  const _eclipseTargetRim = new THREE.Color(0xff1e6b);
  const _eclipseBaseAtmo = new THREE.Color();
  const _eclipseTargetAtmo = new THREE.Color(0xff2b8a);
  const _eclipseBaseHorizon = new THREE.Color();
  const _eclipseTargetHorizon = new THREE.Color(0x2a0826);
  const _eclipseBlend = new THREE.Color();

  function setNeonEclipse(strength = 0) {
    const t = Math.max(0, Math.min(1, Number(strength) || 0));
    const base = VISUAL_MOODS[currentVisualMood] || VISUAL_MOODS.neon;
    _eclipseBaseRim.setHex(base.rimColor);
    rimLight.color.copy(_eclipseBaseRim).lerp(_eclipseTargetRim, t);
    rimLight.intensity = base.rimIntensity + (3.2 - base.rimIntensity) * t;
    _eclipseBaseAtmo.setHex(base.atmoColor);
    atmoMat.uniforms.uAtmoColor.value.copy(_eclipseBaseAtmo).lerp(_eclipseTargetAtmo, t);
    _eclipseBaseHorizon.setHex(base.skyHorizon);
    _eclipseBlend.copy(_eclipseBaseHorizon).lerp(_eclipseTargetHorizon, t);
    skyDome.setColors(base.skyTop, _eclipseBlend.getHex());
  }

  const _wC1 = new THREE.Color();
  const _wC2 = new THREE.Color();
  function setWakeProgress(progress01 = 0) {
    const t = Math.max(0, Math.min(1, Number(progress01) || 0));
    const a = VISUAL_MOODS.wake;
    const b = WAKE_SUNNY_MOOD;
    const lerpCol = (target, hA, hB) => {
      _wC1.setHex(hA);
      _wC2.setHex(hB);
      target.copy(_wC1).lerp(_wC2, t);
    };
    lerpCol(sunLight.color, a.sunColor, b.sunColor);
    sunLight.intensity = a.sunIntensity + (b.sunIntensity - a.sunIntensity) * t;
    lerpCol(hemiLight.color, a.hemiSky, b.hemiSky);
    lerpCol(hemiLight.groundColor, a.hemiGround, b.hemiGround);
    hemiLight.intensity = a.hemiIntensity + (b.hemiIntensity - a.hemiIntensity) * t;
    lerpCol(rimLight.color, a.rimColor, b.rimColor);
    rimLight.intensity = a.rimIntensity + (b.rimIntensity - a.rimIntensity) * t;
    lerpCol(fillLight.color, a.fillColor, b.fillColor);
    fillLight.intensity = a.fillIntensity + (b.fillIntensity - a.fillIntensity) * t;
    lerpCol(atmoMat.uniforms.uAtmoColor.value, a.atmoColor, b.atmoColor);
    lerpCol(atmoMat.uniforms.uSunColor.value, a.atmoSunColor, b.atmoSunColor);
    const topC = _wC1.setHex(a.skyTop).lerp(_wC2.setHex(b.skyTop), t).getHex();
    const horC = _wC1.setHex(a.skyHorizon).lerp(_wC2.setHex(b.skyHorizon), t).getHex();
    skyDome.setColors(topC, horC);
    scene.background.setHex(topC);

    const pStorm = createWaterPalette('storm');
    const pSun = createWaterPalette('bomber');
    oceanUniforms.uDeepColor.value.copy(pStorm.uDeepColor.value).lerp(pSun.uDeepColor.value, t);
    oceanUniforms.uMidColor.value.copy(pStorm.uMidColor.value).lerp(pSun.uMidColor.value, t);
    oceanUniforms.uShallowColor.value.copy(pStorm.uShallowColor.value).lerp(pSun.uShallowColor.value, t);
    oceanUniforms.uMintColor.value.copy(pStorm.uMintColor.value).lerp(pSun.uMintColor.value, t);
    oceanUniforms.uFoamColor.value.copy(pStorm.uFoamColor.value).lerp(pSun.uFoamColor.value, t);
    oceanUniforms.uNeonIntensity.value = 0.0;
    starField.setOpacity(0.65 * (1 - t));
    wakeRainSuppress = t >= 0.85;
  }

  function setIslandMode(isCrazy) {
    isCrazyIslandMode = Boolean(isCrazy);
    baseIslandsGroup.visible = !isCrazyIslandMode;
    crazyIslandsGroup.visible = isCrazyIslandMode;
    const list = isCrazyIslandMode ? CRAZY_ISLANDS : ISLANDS;
    uploadWaterIslands(list);
  }

  function syncIslandShoresAndCorals() {
    const shoreW = Math.max(0, Math.min(2.2, Number(BASE_SHIP_STATS.islandShoreWidth ?? 1.0)));
    const coralOn = BASE_SHIP_STATS.coralReefEnabled !== false;
    const coralDens = Math.max(0, Math.min(2.5, Number(BASE_SHIP_STATS.coralReefDensity ?? 1.0)));
    const coralScale = Math.max(0.4, Math.min(2.5, Number(BASE_SHIP_STATS.coralReefScale ?? 1.0)));
    const coralSpike = Math.max(0.4, Math.min(2.4, Number(BASE_SHIP_STATS.coralReefSpikiness ?? 1.0)));
    const coralVib = Math.max(0, Math.min(1.8, Number(BASE_SHIP_STATS.coralReefVibrance ?? 1.0)));

    updateSharedCoralVibrance(coralVib);

    const shoreXZ = 0.72 + shoreW * 0.28; // shoreW=1.0 -> 1.0; smoothly widens/narrows apron around cliff
    const radialOffsetMult = 1.0 + (shoreW - 1.0) * 0.14;
    const spikeXZ = 1.0 / Math.sqrt(Math.max(0.35, coralSpike));

    const applyToEntry = (entry) => {
      const rig = entry?.mesh?.userData?.coastalRig;
      if (!rig) return;
      if (rig.shoreGroup) {
        rig.shoreGroup.visible = shoreW > 0.02;
        rig.shoreGroup.scale.set(shoreXZ, 1.0, shoreXZ);
      }
      if (rig.coralGroup) {
        const showAny = coralOn && coralDens > 0.01;
        rig.coralGroup.visible = showAny;
        if (showAny && rig.coralSlots) {
          const activeCount = Math.min(
            rig.coralSlots.length,
            Math.max(0, Math.round((coralDens / 2.5) * rig.coralSlots.length))
          );
          for (let i = 0; i < rig.coralSlots.length; i++) {
            const slot = rig.coralSlots[i];
            const vis = i < activeCount;
            slot.group.visible = vis;
            if (!vis) continue;
            const d = slot.baseDist * radialOffsetMult;
            slot.group.position.set(Math.sin(slot.angle) * d, slot.baseY, Math.cos(slot.angle) * d);
            slot.group.scale.setScalar(slot.baseScale * coralScale);
            if (slot.spikesGroup) {
              slot.spikesGroup.scale.set(spikeXZ, coralSpike, spikeXZ);
            }
          }
        }
      }
    };

    for (const e of islandEntries) applyToEntry(e);
    for (const e of crazyEntries) applyToEntry(e);
  }

  function getCrazyIslandMesh(idx) {
    return crazyEntries[idx]?.mesh || null;
  }

  function addCustomCoralMesh(islandIdx, coralData) {
    const entry = crazyEntries[islandIdx];
    const rig = entry?.mesh?.userData?.coastalRig;
    if (!rig?.customCoralGroup || !coralData) return null;
    const mesh = buildSingleSpikyCoralCluster(coralData);
    rig.customCoralGroup.add(mesh);
    enableRealShadows(mesh);
    return mesh;
  }

  function removeCustomCoralMeshes(islandIdx, idList) {
    const entry = crazyEntries[islandIdx];
    const group = entry?.mesh?.userData?.coastalRig?.customCoralGroup;
    if (!group || !idList || idList.length === 0) return;
    const idSet = new Set(idList);
    for (let i = group.children.length - 1; i >= 0; i--) {
      const ch = group.children[i];
      if (idSet.has(ch.userData?.coralId)) {
        disposeGroupChildren(ch);
        group.remove(ch);
      }
    }
  }

  function syncCustomCoralsForIsland(islandIdx, coralList = []) {
    const entry = crazyEntries[islandIdx];
    const group = entry?.mesh?.userData?.coastalRig?.customCoralGroup;
    if (!group) return;
    disposeGroupChildren(group);
    for (const c of coralList || []) {
      const mesh = buildSingleSpikyCoralCluster(c);
      group.add(mesh);
    }
    enableRealShadows(group);
  }

  syncIslandShoresAndCorals();

  return {
    setTopology,
    setIslandMode,
    setWaterPalette,
    setVisualMood,
    setNeonEclipse,
    setWakeProgress,
    updateWorldScale,
    rebuildCrazyIslands,
    updateIslandPose,
    getCrazyIslandMesh,
    addCustomCoralMesh,
    removeCustomCoralMeshes,
    syncCustomCoralsForIsland,
    syncIslandShoresAndCorals,
    setExtraWaterShores,
    syncWaterUniforms() {
      const glareOn = BASE_SHIP_STATS.waterGlareEnabled !== false;
      oceanUniforms.uPatternScale.value = BASE_SHIP_STATS.waterPatternScale || 1.0;
      oceanUniforms.uPatternBlend.value = BASE_SHIP_STATS.waterSurfaceWebEnabled !== false ? (BASE_SHIP_STATS.waterPatternBlend ?? 1.0) : 0.0;
      oceanUniforms.uSubCausticBlend.value = BASE_SHIP_STATS.waterSubCausticEnabled !== false ? (BASE_SHIP_STATS.waterSubCausticBlend ?? 1.0) : 0.0;
      oceanUniforms.uFoamScale.value = BASE_SHIP_STATS.waterFoamScale || 1.0;
      oceanUniforms.uSwellBlend.value = BASE_SHIP_STATS.waterSwellEnabled !== false ? (BASE_SHIP_STATS.waterSwellBlend ?? 1.0) : 0.0;
      oceanUniforms.uFoamAmount.value = BASE_SHIP_STATS.waterFoamEnabled !== false ? (BASE_SHIP_STATS.waterFoamAmount ?? 1.0) : 0.0;
      oceanUniforms.uDepthPoolBlend.value = BASE_SHIP_STATS.waterDepthPoolsEnabled !== false ? (BASE_SHIP_STATS.waterDepthPoolBlend ?? 1.0) : 0.0;
      oceanUniforms.uWaveNormalStrength.value = BASE_SHIP_STATS.waterWaveNormalsEnabled !== false ? (BASE_SHIP_STATS.waterWaveNormalStrength ?? 1.0) : 0.0;
      oceanUniforms.uCloudShadow.value = BASE_SHIP_STATS.waterCloudShadowEnabled !== false ? 1.0 : 0.0;
      oceanUniforms.uSunGlare.value = glareOn ? (BASE_SHIP_STATS.waterSunGlare ?? 1.0) : 0.0;
      oceanUniforms.uFresnel.value = glareOn ? (BASE_SHIP_STATS.waterFresnel ?? 1.0) : 0.0;
      oceanUniforms.uRoughness.value = BASE_SHIP_STATS.waterRoughness ?? 0.28;
      oceanUniforms.uShoreWidth.value = BASE_SHIP_STATS.islandShoreWidth ?? 1.0;
      oceanUniforms.uShoreFoam.value = BASE_SHIP_STATS.islandShoreFoam ?? 1.15;
      oceanMat.envMapIntensity = glareOn ? (BASE_SHIP_STATS.waterReflection ?? 0.52) : 0.0;
      syncIslandShoresAndCorals();
      boardEnv.syncWaterUniforms();
    },
    syncHarborTown(permLevels, completedDeliveries, animate = true, buildingLevels = {}) {
      return (
        animated.islandTown?.syncFromProgress(
          permLevels,
          completedDeliveries,
          animate,
          buildingLevels
        ) || null
      );
    },
    resetHarborTown() {
      animated.islandTown?.reset();
    },
    getHarborTownTier() {
      return animated.islandTown?.getTownTier() || { tier: 1, totalFloors: 2, label: 'Hamlet' };
    },
    getHarborIslandEntry() {
      return islandEntries[0] || null;
    },
    getIslandTown() {
      return animated.islandTown;
    },
    update(time, dt, focusUp = null, camera = null) {
      const rainOn = Boolean(BASE_SHIP_STATS.rainEnabled) && !wakeRainSuppress;
      starField.update(time);
      if (camera) {
        skyDome.mesh.position.copy(camera.position);
      }

      if (isBoardMode()) {
        // Keep shadow frustum anchored tightly around the player/camera focus on large Flat Boards!
        const halfB = getBoardHalfSize();
        const fx = focusUp && focusUp.isVector3 ? Math.max(-halfB, Math.min(halfB, focusUp.x)) : 0;
        const fz = focusUp && focusUp.isVector3 ? Math.max(-halfB, Math.min(halfB, focusUp.z)) : 0;
        const targetX = halfB > 90 ? fx : 0;
        const targetZ = halfB > 90 ? fz : 0;
        sunLight.target.position.set(targetX, 0, targetZ);
        sunLight.target.updateMatrixWorld();
        sunLight.position.set(targetX, 0, targetZ).addScaledVector(SUN_DIR, 210);
        rimLight.position.set(targetX, 0, targetZ).addScaledVector(RIM_DIR, 185);
        fitShadowFrustum(halfB > 90 ? 105 : halfB * 1.45 + 14);
        liveSunDir.copy(SUN_DIR);
        hemiLight.position.set(0, 1, 0);
        boardEnv.update(time, dt, rainOn, liveSunDir);
        return;
      }

      const curR = getPlanetRadius();

      // Dramatic 3/4 raking globe lighting + tight focus-anchored shadow camera so hulls, sails,
      // cliffs, and ocean swells sculpt crisply with rich shadows even at huge worldScale!
      if (camera) {
        const camDir = camera.position.lengthSq() > 1e-4
          ? camera.position.clone().normalize()
          : (focusUp ? focusUp.clone().normalize() : new THREE.Vector3(0, 1, 0));
        const surfaceFocusDir =
          focusUp && focusUp.lengthSq() > 0.01 ? focusUp.clone().normalize() : camDir;
        const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
        camRight.addScaledVector(camDir, -camRight.dot(camDir));
        if (camRight.lengthSq() > 1e-4) camRight.normalize();
        else camRight.set(1, 0, 0);
        const camUpScreen = new THREE.Vector3().crossVectors(camDir, camRight).normalize();

        // Raking 3/4 golden-hour cross-light (lower elevation & stronger side angle vs old front-lit sun)
        const sunDir = camDir
          .clone()
          .multiplyScalar(0.45)
          .addScaledVector(camUpScreen, 0.56)
          .addScaledVector(camRight, -0.69)
          .normalize();
        const rimDir = camDir
          .clone()
          .multiplyScalar(0.14)
          .addScaledVector(camUpScreen, 0.68)
          .addScaledVector(camRight, 0.72)
          .normalize();
        const fillDir = camDir
          .clone()
          .multiplyScalar(0.48)
          .addScaledVector(camUpScreen, -0.58)
          .addScaledVector(camRight, 0.65)
          .normalize();

        liveSunDir.copy(sunDir);

        const targetPos = surfaceFocusDir.clone().multiplyScalar(curR);
        const camDistToFocus = camera.position.distanceTo(targetPos);
        // Tight shadow frustum around active gameplay area (~64-115m); widens smoothly on menu globe view
        const shadowExtent = Math.min(curR * 1.25 + 24, Math.max(64, camDistToFocus * 0.56));
        fitShadowFrustum(shadowExtent);

        sunLight.target.position.copy(targetPos);
        sunLight.target.updateMatrixWorld();
        sunLight.position.copy(targetPos).addScaledVector(sunDir, 210);

        rimLight.position.copy(targetPos).addScaledVector(rimDir, 180);
        fillLight.position.copy(targetPos).addScaledVector(fillDir, 160);
        hemiLight.position.copy(surfaceFocusDir);
      }

      oceanUniforms.uTime.value = time;
      oceanUniforms.uRainEnabled.value = rainOn ? 1.0 : 0.0;
      const glareOn = BASE_SHIP_STATS.waterGlareEnabled !== false;
      oceanUniforms.uPatternScale.value = BASE_SHIP_STATS.waterPatternScale || 1.0;
      oceanUniforms.uPatternBlend.value = BASE_SHIP_STATS.waterSurfaceWebEnabled !== false ? (BASE_SHIP_STATS.waterPatternBlend ?? 1.0) : 0.0;
      oceanUniforms.uSubCausticBlend.value = BASE_SHIP_STATS.waterSubCausticEnabled !== false ? (BASE_SHIP_STATS.waterSubCausticBlend ?? 1.0) : 0.0;
      oceanUniforms.uFoamScale.value = BASE_SHIP_STATS.waterFoamScale || 1.0;
      oceanUniforms.uSwellBlend.value = BASE_SHIP_STATS.waterSwellEnabled !== false ? (BASE_SHIP_STATS.waterSwellBlend ?? 1.0) : 0.0;
      oceanUniforms.uFoamAmount.value = BASE_SHIP_STATS.waterFoamEnabled !== false ? (BASE_SHIP_STATS.waterFoamAmount ?? 1.0) : 0.0;
      oceanUniforms.uDepthPoolBlend.value = BASE_SHIP_STATS.waterDepthPoolsEnabled !== false ? (BASE_SHIP_STATS.waterDepthPoolBlend ?? 1.0) : 0.0;
      oceanUniforms.uWaveNormalStrength.value = BASE_SHIP_STATS.waterWaveNormalsEnabled !== false ? (BASE_SHIP_STATS.waterWaveNormalStrength ?? 1.0) : 0.0;
      oceanUniforms.uCloudShadow.value = BASE_SHIP_STATS.waterCloudShadowEnabled !== false ? 1.0 : 0.0;
      oceanUniforms.uSunGlare.value = glareOn ? (BASE_SHIP_STATS.waterSunGlare ?? 1.0) : 0.0;
      oceanUniforms.uFresnel.value = glareOn ? (BASE_SHIP_STATS.waterFresnel ?? 1.0) : 0.0;
      oceanUniforms.uRoughness.value = BASE_SHIP_STATS.waterRoughness ?? 0.28;
      oceanMat.envMapIntensity = glareOn ? (BASE_SHIP_STATS.waterReflection ?? 0.52) : 0.0;

      const activeAnim = isCrazyIslandMode ? crazyAnimated : animated;
      for (const beam of activeAnim.lighthouseBeams) {
        beam.rotation.y = time * 0.42;
      }

      for (const boat of activeAnim.rowboats) {
        boat.mesh.position.y = boat.baseY + Math.sin(time * 2.3 + boat.phase) * 0.14;
        boat.mesh.rotation.z = Math.sin(time * 1.8 + boat.phase) * 0.055;
      }

      // Circling seagulls in each island's tangent frame
      for (const g of activeAnim.gulls) {
        const a = time * g.speed + g.phase;
        const localPos = new THREE.Vector3(
          Math.cos(a) * g.radius,
          0,
          Math.sin(a) * g.radius
        );
        const worldDir = g.centerDir
          .clone()
          .addScaledVector(g.t1, localPos.x / curR)
          .addScaledVector(g.t2, localPos.z / curR)
          .normalize();
        const alt = curR + g.height + Math.sin(time * 1.9 + g.phase) * 0.6;
        g.group.position.copy(worldDir).multiplyScalar(alt);

        const velDir = g.t1
          .clone()
          .multiplyScalar(-Math.sin(a))
          .addScaledVector(g.t2, Math.cos(a))
          .normalize();
        const right = new THREE.Vector3().crossVectors(worldDir, velDir).normalize();
        const m = new THREE.Matrix4().makeBasis(right, worldDir, velDir);
        g.group.quaternion.setFromRotationMatrix(m);

        const flap = Math.sin(time * 7.5 + g.phase) * 0.36;
        g.leftWing.rotation.z = flap;
        g.rightWing.rotation.z = -flap;
      }

      // Orbiting stylized clouds around the planet & sync cloud directions to ocean shader
      for (let i = 0; i < animated.clouds.length; i++) {
        const c = animated.clouds[i];
        c.angle += dt * c.speed;
        c.dir
          .copy(c.u)
          .multiplyScalar(Math.cos(c.angle))
          .addScaledVector(c.v, Math.sin(c.angle))
          .normalize();
        c.curHeight = c.height + Math.sin(time * 0.5 + c.phase) * 0.7;
        c.group.position.copy(c.dir).multiplyScalar(curR + c.curHeight);
        c.group.quaternion.setFromUnitVectors(UP_Y, c.dir);
        if (i < cloudDirUniforms.length) {
          cloudDirUniforms[i].copy(c.dir);
        }
      }

      rainSystem.update(dt, curR, rainOn);
      animated.islandTown?.update(dt, time);
    },
  };
}

// Scattering colours of the water body (linear-lit, so deliberately deeper than the old flat-shaded palette)
function createWaterPalette(style = 'classic') {
  if (style === 'storm') {
    return {
      uDeepColor: { value: new THREE.Color(0x0b2538) },
      uMidColor: { value: new THREE.Color(0x133c52) },
      uShallowColor: { value: new THREE.Color(0x266c7c) },
      uMintColor: { value: new THREE.Color(0x5da4ac) },
      uFoamColor: { value: new THREE.Color(0xb8d4dc) },
      uNeonIntensity: { value: 0.0 },
    };
  }
  if (style === 'neon') {
    return {
      uDeepColor: { value: new THREE.Color(0x04091b) },
      uMidColor: { value: new THREE.Color(0x081635) },
      uShallowColor: { value: new THREE.Color(0x0c5b7c) },
      uMintColor: { value: new THREE.Color(0x28f3ff) },
      uFoamColor: { value: new THREE.Color(0xd2f8ff) },
      uNeonIntensity: { value: 1.0 },
    };
  }
  if (style === 'bomber') {
    return {
      uDeepColor: { value: new THREE.Color(0x0d6b94) },
      uMidColor: { value: new THREE.Color(0x1d9cc2) },
      uShallowColor: { value: new THREE.Color(0x45dbe2) },
      uMintColor: { value: new THREE.Color(0xa8f8ec) },
      uFoamColor: { value: new THREE.Color(0xf6fdff) },
      uNeonIntensity: { value: 0.0 },
    };
  }
  return {
    uDeepColor: { value: new THREE.Color(0x0d58b8) },
    uMidColor: { value: new THREE.Color(0x1b80d8) },
    uShallowColor: { value: new THREE.Color(0x32cce2) },
    uMintColor: { value: new THREE.Color(0x96f4e6) },
    uFoamColor: { value: new THREE.Color(0xf4fcff) },
    uNeonIntensity: { value: 0.0 },
  };
}

function buildSkyBackdrop(scene) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    uniforms: {
      uTopColor: { value: new THREE.Color(0x0b1c28) },
      uHorizonColor: { value: new THREE.Color(0x163b4c) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        // Clean storybook cerulean-to-aqua sky gradient with smooth feathered horizon
        float band = 1.0 - abs(d.y);
        float glow = smoothstep(0.0, 1.0, band);
        float swirl = sin(d.x * 2.6 + d.z * 2.0) * 0.5 + 0.5;
        vec3 col = mix(uTopColor, uHorizonColor, glow * 0.82);
        col += mix(vec3(0.02, 0.06, 0.1), vec3(0.11, 0.1, 0.06), smoothstep(0.0, 1.0, swirl)) * glow * 0.35;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(920, 32, 20), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  scene.add(mesh);
  return {
    mesh,
    setColors(topHex, horizonHex) {
      mat.uniforms.uTopColor.value.setHex(topHex);
      mat.uniforms.uHorizonColor.value.setHex(horizonHex);
    },
  };
}

function buildStarfield(scene) {
  const count = 640;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const palette = [
    new THREE.Color(0xfff5e0),
    new THREE.Color(0xdcf3ff),
    new THREE.Color(0xffe1b0),
    new THREE.Color(0xbce7ff),
  ];

  for (let i = 0; i < count; i++) {
    const u = Math.random() * 2 - 1;
    const phi = Math.random() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    const r = 420 + Math.random() * 220;
    positions[i * 3] = s * Math.cos(phi) * r;
    positions[i * 3 + 1] = u * r;
    positions[i * 3 + 2] = s * Math.sin(phi) * r;

    const c = palette[i % palette.length];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
    sizes[i] = 1.6 + Math.pow(Math.random(), 2.2) * 3.8;
    phases[i] = Math.random() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.0 } },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      uniform float uTime;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vColor = aColor;
        vTwinkle = 0.62 + 0.38 * sin(uTime * (1.3 + fract(aPhase) * 1.9) + aPhase * 6.28);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * (380.0 / max(80.0, -mv.z)), 1.5, 6.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        if (uOpacity < 0.01) discard;
        vec2 q = gl_PointCoord - 0.5;
        float r = length(q) * 2.0;
        if (r > 1.0) discard;
        float core = exp(-r * r * 5.2);
        gl_FragColor = vec4(vColor * (0.9 + core * 0.5), core * vTwinkle * 0.85 * uOpacity);
      }
    `,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.visible = false;
  scene.add(pts);
  return {
    update(time) {
      mat.uniforms.uTime.value = time;
    },
    setOpacity(alpha = 0.0) {
      const a = Math.max(0, Math.min(1, Number(alpha) || 0));
      mat.uniforms.uOpacity.value = a;
      pts.visible = a > 0.01;
    },
  };
}

function buildHarborIsland(cfg, seed, animated) {
  const group = new THREE.Group();

  const cliffMat = toonMat(0x88877d, { surface: 'stone' });
  const darkCliffMat = toonMat(0x6e6f68, { surface: 'stone' });
  const sandMat = toonMat(0xdcc69c, { map: getSandTexture(2, 2) });
  const grassMat = toonMat(0x7eb86a, { map: getGrassTexture(2, 2) });

  // Extended rocky cliff base sculpted organically so each island has faceted strata, not a bare cylinder
  const plateauH = Math.min(4.6, cfg.height * 0.36);
  const skirtDepth = 4.2;
  const baseCliffGeo = new THREE.CylinderGeometry(cfg.radius * 0.92, cfg.radius * 1.09, plateauH + skirtDepth, 18, 3);
  const bcPos = baseCliffGeo.attributes.position;
  for (let i = 0; i < bcPos.count; i++) {
    const x = bcPos.getX(i);
    const y = bcPos.getY(i);
    const z = bcPos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 0.5) {
      const ang = Math.atan2(z, x);
      const ridge =
        Math.sin(ang * 3 + seed * 1.9) * 0.065 +
        Math.cos(ang * 5 - seed * 1.3 + y * 0.35) * 0.045;
      const mult = 1.0 + ridge;
      bcPos.setX(i, x * mult);
      bcPos.setZ(i, z * mult);
    }
  }
  baseCliffGeo.computeVertexNormals();
  const baseCliff = new THREE.Mesh(baseCliffGeo, cliffMat);
  baseCliff.position.y = (plateauH - skirtDepth) * 0.5;
  baseCliff.castShadow = true;
  baseCliff.receiveShadow = true;
  addInkEdges(baseCliff, 26);
  group.add(baseCliff);

  // Chunkier rocky outcrops around cliff skirt
  const rockCount = 7;
  for (let i = 0; i < rockCount; i++) {
    const a = (i / rockCount) * Math.PI * 2 + seed * 0.9;
    const dist = cfg.radius * (0.9 + (i % 2) * 0.08);
    const rSize = 1.45 + ((i * 13) % 7) * 0.22;
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(rSize, 0),
      i % 2 === 0 ? cliffMat : darkCliffMat
    );
    rock.scale.set(1.2, 0.72, 1.0);
    rock.position.set(Math.cos(a) * dist, 0.9, Math.sin(a) * dist);
    rock.rotation.set(i * 0.5, a, i * 0.3);
    rock.castShadow = true;
    addInkEdges(rock, 28);
    group.add(rock);
  }

  // Concrete Tetrapod Breakwater Stones clustered along the shoreline
  const pierAngle = cfg.pierAngle ?? seed * 1.45;
  const tetraMat = toonMat(0xbdb8ab, { surface: 'stone' });
  const tetraClusters = cfg.hasLighthouse ? 2 : 1;
  for (let c = 0; c < tetraClusters; c++) {
    const baseAngle = pierAngle + (c === 0 ? 0.85 : -0.92);
    for (let t = 0; t < 4; t++) {
      const a = baseAngle + (t - 1.5) * 0.18;
      const dist = cfg.radius * 1.04 + (t % 2) * 0.75;
      const tetra = buildTetrapod(tetraMat);
      tetra.position.set(Math.sin(a) * dist, 1.15, Math.cos(a) * dist);
      tetra.rotation.set((t * 0.7) % 1.2, a + t * 0.9, (t * 0.4) % 0.8);
      group.add(tetra);
    }
  }

  // Warm cream-sand harbor plateau cap sculpted to match island coastline ridges
  const topCapGeo = new THREE.CylinderGeometry(cfg.radius * 0.89, cfg.radius * 0.93, 0.75, 18);
  const tcPos = topCapGeo.attributes.position;
  for (let i = 0; i < tcPos.count; i++) {
    const x = tcPos.getX(i);
    const z = tcPos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 0.5) {
      const ang = Math.atan2(z, x);
      const mult = 1.0 + Math.sin(ang * 3 + seed * 1.9) * 0.06 + Math.cos(ang * 5 - seed * 1.3) * 0.035;
      tcPos.setX(i, x * mult);
      tcPos.setZ(i, z * mult);
    }
  }
  topCapGeo.computeVertexNormals();
  const topCap = new THREE.Mesh(topCapGeo, sandMat);
  topCap.position.y = plateauH * 0.96;
  topCap.receiveShadow = true;
  addInkEdges(topCap, 32);
  group.add(topCap);

  // Soft grassy meadow patch with a terraced overhanging Nintendo diorama lip
  const meadow = new THREE.Mesh(
    new THREE.CylinderGeometry(cfg.radius * 0.62, cfg.radius * 0.56, 0.48, 13),
    grassMat
  );
  meadow.position.set(-cfg.radius * 0.12, plateauH + 0.42, -cfg.radius * 0.1);
  meadow.castShadow = true;
  meadow.receiveShadow = true;
  group.add(meadow);

  const deckY = plateauH + 0.32;

  // Lush mix of curved tropical palm trees & coastal pines (skip Harbor Island town slots)
  const treeCount = cfg.palms + 2;
  for (let i = 0; i < treeCount; i++) {
    const a = (i / treeCount) * Math.PI * 2 + seed * 1.3;
    const dist = cfg.radius * (0.5 + ((i * 23) % 10) * 0.024);
    const px = Math.cos(a) * dist;
    const pz = Math.sin(a) * dist;
    if (cfg.hasLighthouse) {
      const overlapsSlot = TOWN_SLOTS.some((s) => Math.hypot(px - s.x, pz - s.z) < 2.4);
      if (overlapsSlot) continue;
    }
    const usePalm = (i + seed) % 3 !== 0;
    const tree = usePalm
      ? buildPalmTree(0.86 + ((i * 17) % 10) * 0.04, seed * 11 + i)
      : buildPineTree(0.8 + ((i * 17) % 10) * 0.04);
    tree.position.set(px, deckY, pz);
    tree.rotation.y = a + i * 0.7;
    group.add(tree);
  }

  // Wooden coastal fences & glowing harbor lamp posts
  for (let f = 0; f < 3; f++) {
    const a = pierAngle + (f - 1) * 0.55 + 0.32;
    const fence = buildWoodenFence(3.6);
    fence.position.set(Math.sin(a) * cfg.radius * 0.76, deckY, Math.cos(a) * cfg.radius * 0.76);
    fence.rotation.y = a;
    group.add(fence);
  }

  const lampAngle1 = pierAngle + 0.28;
  const lamp1 = buildHarborLamp();
  lamp1.position.set(
    Math.sin(lampAngle1) * cfg.radius * 0.72,
    deckY,
    Math.cos(lampAngle1) * cfg.radius * 0.72
  );
  group.add(lamp1);

  if (cfg.hasLighthouse) {
    const { mesh: lh, beamPivot } = buildHarborLighthouse();
    lh.position.set(cfg.radius * 0.32, deckY, cfg.radius * 0.22);
    group.add(lh);
    animated.lighthouseBeams.push(beamPivot);

    const lamp2 = buildHarborLamp();
    lamp2.position.set(-cfg.radius * 0.28, deckY, cfg.radius * 0.35);
    group.add(lamp2);

    const islandTown = new IslandTown(group, deckY);
    if (!animated.islandTown) {
      animated.islandTown = islandTown;
    }

    const pier = buildWoodenPier(9.0, animated.rowboats, seed);
    pier.rotation.y = pierAngle;
    pier.position.set(
      Math.sin(pierAngle) * (cfg.radius * 0.8),
      1.75,
      Math.cos(pierAngle) * (cfg.radius * 0.8)
    );
    group.add(pier);
  } else {
    const house1 = buildCottage(seed % 2 === 0 ? 0xc45f46 : 0x4b7683, 0.85);
    house1.position.set(-1.6, deckY, -1.4);
    house1.rotation.y = seed * 0.8;
    group.add(house1);

    if (cfg.radius >= 13) {
      const house2 = buildCottage(0x4b7683, 0.75);
      house2.position.set(3.2, deckY, 2.0);
      house2.rotation.y = seed * 0.8 + 0.3;
      group.add(house2);
    }

    const pier = buildWoodenPier(6.5, animated.rowboats, seed);
    pier.rotation.y = pierAngle;
    pier.position.set(
      Math.sin(pierAngle) * (cfg.radius * 0.78),
      1.7,
      Math.cos(pierAngle) * (cfg.radius * 0.78)
    );
    group.add(pier);
  }

  // ---- Upgraded Multi-Tier Sloping Sandy Shore & Tide-Line Dressing ----
  const shoreGroup = buildIslandShoreApron(cfg, seed, pierAngle);
  group.add(shoreGroup);

  // ---- Stylized Spiky Coral Reefs Ringing the Island Shallows ----
  const { group: coralGroup, slots: coralSlots } = buildIslandSpikyCoralRing(cfg, seed, pierAngle);
  group.add(coralGroup);

  // ---- User-Painted Custom Sharp Corals (Island-Local! Moves & rotates with this island!) ----
  const customCoralGroup = new THREE.Group();
  for (const cc of cfg.customCorals || []) {
    customCoralGroup.add(buildSingleSpikyCoralCluster(cc));
  }
  group.add(customCoralGroup);

  group.userData.coastalRig = { shoreGroup, coralGroup, coralSlots, customCoralGroup };

  return group;
}

const CORAL_PALETTE_DEFS = [
  { vivid: 0xf45d7b, muted: 0x9b8e8b, emissive: 0x6b172c }, // Coral Rose
  { vivid: 0xfb843c, muted: 0xa19184, emissive: 0x6b2b0c }, // Sunset Tangerine
  { vivid: 0xf5be3d, muted: 0xa69d88, emissive: 0x5c4108 }, // Golden Staghorn
  { vivid: 0x2dd4bf, muted: 0x7e9491, emissive: 0x0b4c47 }, // Lagoon Teal
  { vivid: 0xb36ef5, muted: 0x8e8699, emissive: 0x3b1866 }, // Reef Orchid
  { vivid: 0xe84855, muted: 0x968587, emissive: 0x5c1118 }, // Crimson Fire-Coral
];

let sharedCoralMats = null;
let sharedReefRockMat = null;
let sharedReefSpireMat = null;

function getSharedCoralMaterials() {
  if (!sharedCoralMats) {
    sharedCoralMats = CORAL_PALETTE_DEFS.map((def) => {
      const m = toonMat(def.vivid, { surface: 'stone' });
      m.roughness = 0.62;
      m.emissive = new THREE.Color(def.emissive);
      m.emissiveIntensity = 0.14;
      m.userData.sharedMat = true;
      m.userData.vividColor = new THREE.Color(def.vivid);
      m.userData.mutedColor = new THREE.Color(def.muted);
      return m;
    });
    sharedReefRockMat = toonMat(0x52575a, { surface: 'stone' });
    sharedReefRockMat.userData.sharedMat = true;
    sharedReefSpireMat = toonMat(0x3f464c, { surface: 'stone' });
    sharedReefSpireMat.userData.sharedMat = true;
  }
  return { coralMats: sharedCoralMats, rockMat: sharedReefRockMat, spireMat: sharedReefSpireMat };
}

function updateSharedCoralVibrance(vibrance = 1.0) {
  const { coralMats } = getSharedCoralMaterials();
  const v = Math.max(0, Math.min(1.8, Number(vibrance ?? 1.0)));
  const t = Math.min(1.0, v);
  const boost = Math.max(0, v - 1.0);
  const hsl = { h: 0, s: 0, l: 0 };
  for (const m of coralMats) {
    m.color.copy(m.userData.mutedColor).lerp(m.userData.vividColor, t);
    if (boost > 0.001) {
      m.color.getHSL(hsl);
      m.color.setHSL(hsl.h, Math.min(1, hsl.s + boost * 0.24), Math.min(0.76, hsl.l + boost * 0.08));
    }
    m.emissiveIntensity = 0.02 + v * 0.16;
  }
}

function buildIslandShoreApron(cfg, seed, pierAngle) {
  const shoreGroup = new THREE.Group();
  const segs = 32;
  // 4 concentric rings: tucked into cliff -> golden beach -> rich damp wet-sand rim -> submerged turquoise sandbar
  const ringSpecs = [
    { rFrac: 0.87, y: 1.92, col: new THREE.Color(0xcfae78) }, // Warm sunlit upper dune sand
    { rFrac: 1.06, y: 1.56, col: new THREE.Color(0xb9925a) }, // Golden beach shelf
    { rFrac: 1.19, y: 1.32, col: new THREE.Color(0x82603b) }, // Rich damp wet-sand surf rim (waterline y≈1.35)
    { rFrac: 1.35, y: 0.18, col: new THREE.Color(0x3f7a70) }, // Submerged shallow turquoise sandbar
  ];

  const positions = [];
  const colors = [];
  const indices = [];
  const ringCount = ringSpecs.length;
  const colsPerRing = segs + 1;

  for (let ri = 0; ri < ringCount; ri++) {
    const spec = ringSpecs[ri];
    for (let si = 0; si <= segs; si++) {
      const ang = (si / segs) * Math.PI * 2;
      // Match the island's organic cliff contour + carve a gentle harbor cove around the pier
      const coastWave =
        Math.sin(ang * 3 + seed * 1.9) * 0.075 +
        Math.cos(ang * 5 - seed * 1.3) * 0.045 +
        Math.sin(ang * 2 + seed * 0.7) * 0.05;
      // Smoothly pull beach apron slightly inward at the pier lane so the pier opens into deep water
      let dPier = ang - (Math.PI * 0.5 - pierAngle);
      while (dPier > Math.PI) dPier -= Math.PI * 2;
      while (dPier < -Math.PI) dPier += Math.PI * 2;
      const pierNotch = Math.exp(-(dPier * dPier) / 0.14);
      const rFactor = spec.rFrac * (1.0 + coastWave) * (1.0 - pierNotch * (ri >= 1 ? 0.14 : 0.04));
      const r = cfg.radius * rFactor;
      const yJitter = ri === 1 ? Math.sin(ang * 4 + seed * 2.1) * 0.12 : 0;
      const y = spec.y + yJitter - pierNotch * (ri === 1 ? 0.18 : 0);

      positions.push(Math.cos(ang) * r, y, Math.sin(ang) * r);
      colors.push(spec.col.r, spec.col.g, spec.col.b);
    }
  }

  for (let ri = 0; ri < ringCount - 1; ri++) {
    for (let si = 0; si < segs; si++) {
      const a = ri * colsPerRing + si;
      const b = a + 1;
      const c = (ri + 1) * colsPerRing + si;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const beachGeo = new THREE.BufferGeometry();
  beachGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  beachGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  beachGeo.setIndex(indices);
  beachGeo.computeVertexNormals();

  const beachMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    flatShading: true,
  });
  const beachMesh = new THREE.Mesh(beachGeo, beachMat);
  beachMesh.receiveShadow = true;
  beachMesh.castShadow = true;
  shoreGroup.add(beachMesh);

  // Coastal flat tide-line stones, pebbles, and weathered driftwood logs resting on the sandy shore
  const pebbleMat = toonMat(0x9a968c, { surface: 'stone' });
  const warmStoneMat = toonMat(0xb6a992, { surface: 'stone' });
  const driftMat = toonMat(0x8a6a4b, { surface: 'wood' });

  const pebbleCount = 9;
  for (let i = 0; i < pebbleCount; i++) {
    const a = (i / pebbleCount) * Math.PI * 2 + seed * 1.37;
    let dPier = a - pierAngle;
    while (dPier > Math.PI) dPier -= Math.PI * 2;
    while (dPier < -Math.PI) dPier += Math.PI * 2;
    if (Math.abs(dPier) < 0.36) continue;

    const r = cfg.radius * (1.03 + ((i * 7) % 5) * 0.025);
    const sz = 0.55 + ((i * 11) % 6) * 0.14;
    const stone = new THREE.Mesh(
      new THREE.DodecahedronGeometry(sz, 0),
      i % 2 === 0 ? pebbleMat : warmStoneMat
    );
    stone.scale.set(1.35, 0.48, 1.05);
    stone.position.set(Math.sin(a) * r, 1.48, Math.cos(a) * r);
    stone.rotation.set(0.12 * (i % 3), a + i * 0.6, 0.08);
    stone.castShadow = true;
    stone.receiveShadow = true;
    addInkEdges(stone, 30);
    shoreGroup.add(stone);
  }

  // 2 weathered driftwood logs tucked along the dry beach shelf
  for (let d = 0; d < 2; d++) {
    const a = pierAngle + (d === 0 ? 1.85 : -2.1) + seed * 0.25;
    const r = cfg.radius * 1.04;
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 2.3, 6), driftMat);
    log.position.set(Math.sin(a) * r, 1.66, Math.cos(a) * r);
    log.rotation.set(Math.PI * 0.5, a + 0.35, 0.12);
    log.castShadow = true;
    addInkEdges(log, 34);
    shoreGroup.add(log);
  }

  return shoreGroup;
}

function buildIslandSpikyCoralRing(cfg, seed, pierAngle) {
  const coralGroup = new THREE.Group();
  const { coralMats, rockMat, spireMat } = getSharedCoralMaterials();
  const MAX_CLUSTERS = 14;
  const slots = [];

  // Deterministic pseudo-random helper per island so slider drags never scramble positions
  const hash = (k) => {
    const s = Math.sin(seed * 127.1 + k * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };

  // Golden-angle spacing distributes clusters evenly regardless of how many are active!
  const GOLDEN_ANGLE = 2.3999632297;
  let placed = 0;
  let attempt = 0;
  while (placed < MAX_CLUSTERS && attempt < 48) {
    attempt++;
    const angle = pierAngle + Math.PI + attempt * GOLDEN_ANGLE + (hash(attempt * 3) - 0.5) * 0.22;
    let dPier = angle - pierAngle;
    while (dPier > Math.PI) dPier -= Math.PI * 2;
    while (dPier < -Math.PI) dPier += Math.PI * 2;
    // Keep pier approach channel wide open for ships!
    if (Math.abs(dPier) < 0.44) continue;

    const baseDist = cfg.radius * (1.14 + hash(attempt * 7 + 1) * 0.24);
    const baseY = 1.12 + hash(attempt * 11 + 2) * 0.16;
    const baseScale = 1.05 + hash(attempt * 13 + 3) * 0.65;

    const cluster = new THREE.Group();
    cluster.position.set(Math.sin(angle) * baseDist, baseY, Math.cos(angle) * baseDist);
    cluster.rotation.y = hash(attempt * 17) * Math.PI * 2;

    // Rugged submerged-to-waterline reef limestone base
    const baseStone = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 0), rockMat);
    baseStone.scale.set(1.25, 0.65, 1.15);
    baseStone.position.y = -0.15;
    baseStone.castShadow = true;
    baseStone.receiveShadow = true;
    addInkEdges(baseStone, 30);
    cluster.add(baseStone);

    // Spikes sub-group (scaled independently by Coral Spikiness!)
    const spikesGroup = new THREE.Group();
    cluster.add(spikesGroup);

    const primaryMat = coralMats[(Math.floor(seed * 3) + placed) % coralMats.length];
    const accentMat = coralMats[(Math.floor(seed * 3) + placed + 2) % coralMats.length];

    // 5-7 sharp faceted staghorn coral spikes fanning outward
    const spikeCount = 5 + (placed % 3);
    for (let s = 0; s < spikeCount; s++) {
      const sa = (s / spikeCount) * Math.PI * 2 + hash(attempt * 23 + s) * 0.45;
      const h = 1.55 + hash(attempt * 29 + s * 5) * 1.65;
      const rad = 0.24 + hash(attempt * 31 + s * 7) * 0.18;
      const tilt = 0.22 + hash(attempt * 37 + s * 3) * 0.62;
      const mat = s === 0 ? spireMat : s % 3 === 0 ? accentMat : primaryMat;

      const spikeGeo = new THREE.ConeGeometry(rad, h, 5);
      spikeGeo.translate(0, h * 0.5, 0);
      const spike = new THREE.Mesh(spikeGeo, mat);
      const spreadR = 0.15 + hash(attempt * 41 + s) * 0.55;
      spike.position.set(Math.cos(sa) * spreadR, -0.1, Math.sin(sa) * spreadR);
      spike.rotation.order = 'YXZ';
      spike.rotation.y = sa;
      spike.rotation.x = tilt;
      spike.castShadow = true;
      addInkEdges(spike, 26);
      spikesGroup.add(spike);

      // Branching side-tine mini-spike on taller coral horns for authentic staghorn silhouette!
      if (s > 0 && h > 2.05) {
        const subH = h * 0.48;
        const subGeo = new THREE.ConeGeometry(rad * 0.62, subH, 5);
        subGeo.translate(0, subH * 0.5, 0);
        const tine = new THREE.Mesh(subGeo, mat);
        tine.position.set(0, h * 0.42, 0);
        tine.rotation.set(0.55, s * 1.7, 0.45);
        tine.castShadow = true;
        addInkEdges(tine, 28);
        spike.add(tine);
      }
    }

    // Add a sharp dark rocky sea-stack needle beside every 2nd cluster for coastal grit
    if (placed % 2 === 0) {
      const needleH = 1.9 + hash(attempt * 43) * 1.4;
      const needleGeo = new THREE.ConeGeometry(0.52, needleH, 5);
      needleGeo.translate(0, needleH * 0.5, 0);
      const needle = new THREE.Mesh(needleGeo, spireMat);
      needle.position.set(0.85, -0.35, -0.55);
      needle.rotation.set(0.18, hash(attempt * 47) * Math.PI, -0.22);
      needle.castShadow = true;
      addInkEdges(needle, 26);
      spikesGroup.add(needle);
    }

    coralGroup.add(cluster);
    slots.push({ group: cluster, spikesGroup, angle, baseDist, baseY, baseScale });
    placed++;
  }

  return { group: coralGroup, slots };
}

function buildSingleSpikyCoralCluster(cfg) {
  const { coralMats, rockMat, spireMat } = getSharedCoralMaterials();
  const seed = Number(cfg?.seed ?? 1);
  const hash = (k) => {
    const s = Math.sin(seed * 127.1 + k * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };

  const cluster = new THREE.Group();
  const scale = Math.max(0.4, Math.min(3.0, Number(cfg?.scale ?? 1.25)));
  const spikiness = Math.max(0.4, Math.min(2.8, Number(cfg?.spikiness ?? 1.35)));
  const spikeXZ = 1.0 / Math.sqrt(Math.max(0.35, spikiness));
  cluster.position.set(Number(cfg?.x ?? 0), 1.18, Number(cfg?.z ?? 0));
  cluster.rotation.y = Number(cfg?.rot ?? 0);
  cluster.scale.setScalar(scale);
  cluster.userData.coralId = cfg?.id || '';
  cluster.userData.coralData = cfg;

  // Rugged reef stone base anchored at the waterline
  const baseStone = new THREE.Mesh(new THREE.DodecahedronGeometry(1.12, 0), rockMat);
  baseStone.scale.set(1.22, 0.62, 1.12);
  baseStone.position.y = -0.14;
  baseStone.castShadow = true;
  baseStone.receiveShadow = true;
  addInkEdges(baseStone, 30);
  cluster.add(baseStone);

  const spikesGroup = new THREE.Group();
  spikesGroup.scale.set(spikeXZ, spikiness, spikeXZ);
  cluster.add(spikesGroup);

  const cIdx = Number.isFinite(Number(cfg?.colorIdx)) && Number(cfg.colorIdx) >= 0
    ? Math.round(Number(cfg.colorIdx)) % coralMats.length
    : Math.floor(hash(5) * coralMats.length);
  const primaryMat = coralMats[cIdx];
  const accentMat = coralMats[(cIdx + 2) % coralMats.length];

  // 6-8 sharp faceted staghorn coral horns & jagged sea-stack spires
  const spikeCount = 6 + (seed % 3);
  for (let s = 0; s < spikeCount; s++) {
    const sa = (s / spikeCount) * Math.PI * 2 + hash(11 + s) * 0.48;
    const h = 1.7 + hash(19 + s * 5) * 1.95;
    const rad = 0.22 + hash(23 + s * 7) * 0.17;
    const tilt = 0.16 + hash(29 + s * 3) * 0.62;
    const mat = s === 0 ? spireMat : s % 3 === 0 ? accentMat : primaryMat;

    const spikeGeo = new THREE.ConeGeometry(rad, h, 5);
    spikeGeo.translate(0, h * 0.5, 0);
    const spike = new THREE.Mesh(spikeGeo, mat);
    const spreadR = 0.12 + hash(31 + s) * 0.54;
    spike.position.set(Math.cos(sa) * spreadR, -0.1, Math.sin(sa) * spreadR);
    spike.rotation.order = 'YXZ';
    spike.rotation.y = sa;
    spike.rotation.x = tilt;
    spike.castShadow = true;
    addInkEdges(spike, 26);
    spikesGroup.add(spike);

    if (s > 0 && h > 2.0) {
      const subH = h * 0.48;
      const subGeo = new THREE.ConeGeometry(rad * 0.6, subH, 5);
      subGeo.translate(0, subH * 0.5, 0);
      const tine = new THREE.Mesh(subGeo, mat);
      tine.position.set(0, h * 0.42, 0);
      tine.rotation.set(0.58, s * 1.6, 0.42);
      tine.castShadow = true;
      addInkEdges(tine, 28);
      spike.add(tine);
    }
  }

  return cluster;
}

function buildTetrapod(mat) {
  const g = new THREE.Group();
  const legGeo = new THREE.CylinderGeometry(0.25, 0.42, 1.4, 6);
  const dirs = [
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0.94, -0.33, 0),
    new THREE.Vector3(-0.47, -0.33, 0.82),
    new THREE.Vector3(-0.47, -0.33, -0.82),
  ];
  const up = new THREE.Vector3(0, 1, 0);
  for (const d of dirs) {
    const leg = new THREE.Mesh(legGeo, mat);
    leg.quaternion.setFromUnitVectors(up, d.clone().normalize());
    leg.position.copy(d).multiplyScalar(0.52);
    leg.castShadow = true;
    addInkEdges(leg, 35);
    g.add(leg);
  }
  return g;
}

function buildWoodenFence(width) {
  const g = new THREE.Group();
  const woodMat = toonMat(0x9b7251, { surface: 'wood' });
  const posts = 4;
  for (let i = 0; i < posts; i++) {
    const x = -width * 0.5 + (i / (posts - 1)) * width;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.1, 0.2), woodMat);
    post.position.set(x, 0.55, 0);
    addInkEdges(post);
    g.add(post);
  }
  const railTop = new THREE.Mesh(new THREE.BoxGeometry(width + 0.2, 0.15, 0.14), woodMat);
  railTop.position.set(0, 0.88, 0);
  g.add(railTop);
  const railMid = railTop.clone();
  railMid.position.y = 0.46;
  g.add(railMid);
  return g;
}

function buildHarborLamp() {
  const g = new THREE.Group();
  const poleMat = toonMat(0x2d3a3c, { surface: 'metal' });
  const lanternMat = glowMat(0xffe49e, 3.2);

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 3.0, 6), poleMat);
  pole.position.y = 1.5;
  pole.castShadow = true;
  g.add(pole);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.48, 0.4), lanternMat);
  head.position.y = 3.15;
  g.add(head);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.28, 4), poleMat);
  cap.position.y = 3.52;
  g.add(cap);

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getSoftGlowTexture(),
      color: 0xffdf8c,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  halo.scale.set(3.0, 3.0, 1);
  halo.position.y = 3.15;
  g.add(halo);

  return g;
}

function buildCottage(roofColor, scale = 1.0) {
  const g = new THREE.Group();
  const wallMat = toonMat(0xf3ebd1);
  const roofMat = toonMat(roofColor);
  const warmWinMat = glowMat(0xffd27a, 2.6);
  const frameMat = toonMat(0x3a5966);
  const woodMat = toonMat(0x9b7251, { surface: 'wood' });

  const body = new THREE.Mesh(new THREE.BoxGeometry(4.4, 3.0, 3.6), wallMat);
  body.position.y = 1.5;
  body.castShadow = true;
  body.receiveShadow = true;
  addInkEdges(body);
  g.add(body);

  const roofGeo = new THREE.CylinderGeometry(0.05, 3.45, 2.2, 4);
  roofGeo.rotateY(Math.PI / 4);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.scale.set(1.06, 1.0, 0.92);
  roof.position.y = 4.05;
  roof.castShadow = true;
  addInkEdges(roof);
  g.add(roof);

  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.5, 0.75), toonMat(0xb6a997));
  chimney.position.set(1.1, 4.5, -0.5);
  addInkEdges(chimney);
  g.add(chimney);

  const door = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.55, 0.12), woodMat);
  door.position.set(-0.95, 0.82, 1.82);
  g.add(door);

  const winFrame = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.02, 0.1), frameMat);
  winFrame.position.set(0.85, 1.65, 1.81);
  g.add(winFrame);
  const winGlow = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.78, 0.13), warmWinMat);
  winGlow.position.set(0.85, 1.65, 1.82);
  g.add(winGlow);

  const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.78, 0.88), warmWinMat);
  sideWin.position.set(2.22, 1.65, 0.1);
  g.add(sideWin);

  g.scale.setScalar(scale);
  return g;
}

function buildRowboat() {
  const g = new THREE.Group();
  const hullMat = toonMat(0xa8764c, { surface: 'wood' });
  const seatMat = toonMat(0xd9b88c);

  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.52, 2.6), hullMat);
  hull.castShadow = true;
  addInkEdges(hull);
  g.add(hull);

  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.12, 0.42), seatMat);
  seat.position.set(0, 0.2, 0);
  g.add(seat);

  return g;
}

function buildWoodenPier(length, rowboatsList, seed) {
  const g = new THREE.Group();
  const plankMat = toonMat(0xb88b63, { surface: 'wood', map: getWoodPlankTexture(1, 2) });
  const postMat = toonMat(0x7c593c, { surface: 'wood' });
  const crateMat = toonMat(0xcfa172, { surface: 'wood' });
  const barrelMat = toonMat(0x8c5b37, { surface: 'wood' });

  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.4, length), plankMat);
  deck.position.set(0, 0, length * 0.45);
  deck.castShadow = true;
  deck.receiveShadow = true;
  addInkEdges(deck);
  g.add(deck);

  const pairs = Math.max(2, Math.floor(length / 3.2));
  for (let i = 0; i <= pairs; i++) {
    const z = (i / pairs) * length * 0.9;
    for (const side of [-1.35, 1.35]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 3.6, 6), postMat);
      post.position.set(side, -1.0, z);
      addInkEdges(post, 35);
      g.add(post);
    }
  }

  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.85, 0.85), crateMat);
  crate.position.set(-0.78, 0.62, length * 0.72);
  addInkEdges(crate);
  g.add(crate);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.4, 0.88, 8), barrelMat);
  barrel.position.set(0.75, 0.62, length * 0.56);
  addInkEdges(barrel, 35);
  g.add(barrel);

  const boat = buildRowboat();
  boat.position.set(2.65, -0.75, length * 0.58);
  boat.rotation.y = 0.22;
  g.add(boat);
  rowboatsList.push({ mesh: boat, baseY: -0.75, phase: seed * 1.9 });

  return g;
}

function buildPalmTree(scale = 1.0, seed = 0) {
  const g = new THREE.Group();
  const trunkMat = toonMat(0x9c6e46, { surface: 'wood' });
  const nutMat = toonMat(0x5f3c22, { surface: 'wood' });
  const frondDark = toonMat(0x4f9d4a, { side: THREE.DoubleSide });
  const frondLight = toonMat(0x74c652, { side: THREE.DoubleSide });

  const lean = 0.85 + (seed % 5) * 0.14;
  const height = 4.6 + (seed % 4) * 0.38;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(lean * 0.25, height * 0.36, 0),
    new THREE.Vector3(lean * 0.72, height * 0.74, 0.12),
    new THREE.Vector3(lean, height, 0.08),
  ]);
  const trunkGeo = new THREE.TubeGeometry(curve, 9, 0.22, 6, false);
  // Gently taper trunk radius from wide base to slender crown
  const tPos = trunkGeo.attributes.position;
  for (let i = 0; i < tPos.count; i++) {
    const y = tPos.getY(i);
    const f = Math.max(0, Math.min(1, y / height));
    const c = curve.getPoint(f);
    const taper = 1.32 - f * 0.56;
    tPos.setX(i, c.x + (tPos.getX(i) - c.x) * taper);
    tPos.setZ(i, c.z + (tPos.getZ(i) - c.z) * taper);
  }
  trunkGeo.computeVertexNormals();
  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  trunk.castShadow = true;
  addInkEdges(trunk, 42);
  g.add(trunk);

  const crown = new THREE.Group();
  crown.position.set(lean, height, 0.08);
  g.add(crown);

  // Cluster of 3 stylized coconuts under the fronds
  for (let c = 0; c < 3; c++) {
    const ca = (c / 3) * Math.PI * 2 + seed * 0.4;
    const nut = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 5), nutMat);
    nut.position.set(Math.cos(ca) * 0.26, -0.18, Math.sin(ca) * 0.26);
    crown.add(nut);
  }

  // 7 arched drooping palm fronds fanning out in a vibrant storybook crown
  const frondGeo = new THREE.PlaneGeometry(0.92, 2.75, 2, 5);
  frondGeo.translate(0, 1.38, 0);
  const fPos = frondGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const x = fPos.getX(i);
    const y = fPos.getY(i);
    const f = y / 2.75;
    const pinch = 1.0 - Math.pow(f * 2.0 - 1.0, 2.0) * 0.72;
    fPos.setX(i, x * (f > 0.8 ? (1.0 - f) * 5.0 : Math.max(0.28, pinch)));
    fPos.setZ(i, -f * f * 1.15); // graceful downward arch
  }
  frondGeo.computeVertexNormals();

  const frondCount = 7;
  for (let i = 0; i < frondCount; i++) {
    const fa = (i / frondCount) * Math.PI * 2 + seed * 0.5;
    const frondPivot = new THREE.Group();
    frondPivot.rotation.y = fa;
    const frond = new THREE.Mesh(frondGeo, i % 2 === 0 ? frondLight : frondDark);
    frond.rotation.x = 1.06 + (i % 3) * 0.14;
    frond.castShadow = true;
    frondPivot.add(frond);
    crown.add(frondPivot);
  }

  g.scale.setScalar(scale);
  return g;
}

function buildPineTree(scale = 1.0) {
  const g = new THREE.Group();
  const trunkMat = toonMat(0x7d5a3e, { surface: 'wood' });
  const leafDark = toonMat(0x5d8764);
  const leafLight = toonMat(0x739f75);

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 1.6, 6), trunkMat);
  trunk.position.y = 0.8;
  g.add(trunk);

  const tiers = [
    { y: 2.1, r: 1.65, h: 2.4, mat: leafDark },
    { y: 3.4, r: 1.3, h: 2.1, mat: leafLight },
    { y: 4.5, r: 0.85, h: 1.7, mat: leafDark },
  ];
  for (const t of tiers) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(t.r, t.h, 7), t.mat);
    cone.position.y = t.y;
    cone.castShadow = true;
    addInkEdges(cone, 35);
    g.add(cone);
  }
  g.scale.setScalar(scale);
  return g;
}

function buildHarborLighthouse() {
  const g = new THREE.Group();
  const creamMat = toonMat(0xf5efe0);
  const redMat = toonMat(0xc4513d);
  const stoneMat = toonMat(0x7b8280, { surface: 'stone' });
  const darkMat = toonMat(0x2d3a3c, { surface: 'metal' });
  const lanternGlassMat = glowMat(0xffe8a3, 4.5);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.9, 1.3, 8), stoneMat);
  base.position.y = 0.65;
  addInkEdges(base);
  g.add(base);

  const bands = [
    { y: 2.0, rTop: 1.95, rBot: 2.15, h: 1.6, mat: creamMat },
    { y: 3.6, rTop: 1.75, rBot: 1.95, h: 1.6, mat: redMat },
    { y: 5.2, rTop: 1.55, rBot: 1.75, h: 1.6, mat: creamMat },
    { y: 6.8, rTop: 1.35, rBot: 1.55, h: 1.6, mat: redMat },
    { y: 8.3, rTop: 1.2, rBot: 1.35, h: 1.3, mat: creamMat },
  ];
  for (const b of bands) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(b.rTop, b.rBot, b.h, 10), b.mat);
    seg.position.y = b.y;
    seg.castShadow = true;
    addInkEdges(seg, 35);
    g.add(seg);
  }

  const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 1.6, 0.5, 10), darkMat);
  gallery.position.y = 9.15;
  addInkEdges(gallery);
  g.add(gallery);

  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.5, 8), lanternGlassMat);
  lantern.position.y = 10.1;
  g.add(lantern);

  const lanternGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getSoftGlowTexture(),
      color: 0xffe49e,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  lanternGlow.scale.set(6.8, 6.8, 1);
  lanternGlow.position.y = 10.1;
  g.add(lanternGlow);

  const beamPivot = new THREE.Group();
  beamPivot.position.y = 10.1;
  const beamGeo = new THREE.ConeGeometry(4.8, 30, 14, 1, true);
  beamGeo.translate(0, -15, 0);
  beamGeo.rotateX(Math.PI / 2);
  // Volumetric light shaft: brightest at the lamp, dissolving with distance and at its silhouette
  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(0xffe2a0) } },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vBeamNormal;
      varying vec3 vBeamView;
      void main() {
        vUv = uv;
        vBeamNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vBeamView = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vBeamNormal;
      varying vec3 vBeamView;
      void main() {
        float facing = abs(dot(normalize(vBeamNormal), normalize(vBeamView)));
        // max(): MSAA can extrapolate the varying slightly below zero at the cone rim
        float alpha = pow(max(vUv.y, 0.0), 1.7) * pow(facing, 1.4) * 0.5;
        gl_FragColor = vec4(uColor * 1.5, alpha);
      }
    `,
  });
  // Both shafts dip slightly so the real spotlights underneath them sweep across the sea
  const beam1 = new THREE.Mesh(beamGeo, beamMat);
  beam1.rotation.set(-0.1, 0, 0);
  beamPivot.add(beam1);
  const beam2 = new THREE.Mesh(beamGeo, beamMat);
  beam2.rotation.set(0.1, Math.PI, 0);
  beamPivot.add(beam2);
  for (const sign of [-1, 1]) {
    const spot = new THREE.SpotLight(0xffdf9e, 9000, 120, 0.2, 0.8, 2);
    spot.target.position.set(0, -15.5, sign * 46);
    beamPivot.add(spot);
    beamPivot.add(spot.target);
  }
  g.add(beamPivot);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.4, 1.6, 10), redMat);
  roof.position.y = 11.6;
  roof.castShadow = true;
  addInkEdges(roof, 35);
  g.add(roof);

  return { mesh: g, beamPivot };
}

function buildSeagullsForIslands(islands, parent, gullsList, gullCount = 2, step = 1) {
  const wingMat = new THREE.MeshBasicMaterial({ color: 0xf7f4eb, side: THREE.DoubleSide });
  const bodyMat = new THREE.MeshBasicMaterial({ color: 0xe2dfd4 });

  for (let hIdx = 0; hIdx < islands.length; hIdx += step) {
    const isl = islands[hIdx];
    if (!isl) continue;
    for (let idx = 0; idx < gullCount; idx++) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.1, 4), bodyMat);
      body.rotation.x = Math.PI / 2;
      group.add(body);

      const wingGeo = new THREE.BoxGeometry(1.08, 0.06, 0.36);
      const leftWing = new THREE.Mesh(wingGeo, wingMat);
      leftWing.position.x = 0.54;
      group.add(leftWing);

      const rightWing = new THREE.Mesh(wingGeo, wingMat);
      rightWing.position.x = -0.54;
      group.add(rightWing);

      parent.add(group);
      const t1 = arbitraryTangent(isl.dir);
      const t2 = new THREE.Vector3().crossVectors(isl.dir, t1).normalize();
      gullsList.push({
        islandId: isl.id || null,
        group,
        leftWing,
        rightWing,
        centerDir: isl.dir.clone(),
        t1,
        t2,
        radius: isl.radius + 5 + idx * 2.6,
        height: 14.5 + idx * 2.1 + (hIdx % 2) * 1.4,
        speed: 0.34 + idx * 0.06,
        phase: idx * 2.1 + hIdx * 1.3,
      });
    }
  }
}

// Sunlit storybook cumulus puffs: warm cream crowns with soft sky-blue undersides
function createCloudMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0xfffdf5,
    emissive: 0x7cb8e6,
    emissiveIntensity: 0.22,
    roughness: 0.92,
    metalness: 0.0,
    transparent: true,
    opacity: 0.96,
    depthWrite: true,
  });
}

function buildDriftingClouds(scene, cloudsList) {
  const cloudMat = createCloudMaterial();

  const count = 8;
  for (let i = 0; i < count; i++) {
    const group = new THREE.Group();
    const puffs = [
      { x: 0, y: 0.45, z: 0, r: 4.6, sx: 1.45, sy: 0.66, sz: 0.95 },
      { x: 4.1, y: -0.35, z: 0.6, r: 3.4, sx: 1.35, sy: 0.54, sz: 0.88 },
      { x: -4.2, y: -0.45, z: -0.4, r: 3.6, sx: 1.35, sy: 0.52, sz: 0.88 },
      { x: 1.6, y: 1.15, z: -0.8, r: 3.1, sx: 1.2, sy: 0.64, sz: 0.92 },
      { x: -1.8, y: 0.9, z: 0.9, r: 2.8, sx: 1.15, sy: 0.58, sz: 0.86 },
    ];
    for (const p of puffs) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(p.r, 3), cloudMat);
      m.position.set(p.x, p.y, p.z);
      m.scale.set(p.sx, p.sy, p.sz);
      group.add(m);
    }
    scene.add(group);

    // Random great-circle orbital plane (u, v orthonormal)
    const u = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    const v = arbitraryTangent(u);
    const angle = (i / count) * Math.PI * 2;
    const height = 18 + (i % 3) * 4.5;
    cloudsList.push({
      group,
      u,
      v,
      dir: u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle)).normalize(),
      angle,
      height,
      curHeight: height,
      speed: 0.03 + (i % 3) * 0.01,
      phase: i * 1.4,
    });
  }
}

function createCloudRain(scene, cloudsList) {
  const dropsPerCloud = 22;
  const totalDrops = cloudsList.length * dropsPerCloud;
  const positions = new Float32Array(totalDrops * 2 * 3);
  const drops = [];

  for (let cIdx = 0; cIdx < cloudsList.length; cIdx++) {
    const maxH = cloudsList[cIdx].height - 1.2;
    for (let j = 0; j < dropsPerCloud; j++) {
      // Sample evenly inside cloud's circular footprint
      const r = Math.sqrt(Math.random()) * 7.8;
      const a = Math.random() * Math.PI * 2;
      drops.push({
        cloudIdx: cIdx,
        offX: Math.cos(a) * r,
        offZ: Math.sin(a) * r,
        alt: Math.random() * maxH,
        speed: 22 + Math.random() * 12,
        len: 1.9 + Math.random() * 1.4,
      });
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({
    color: 0xf4fbff,
    transparent: true,
    opacity: 0.42,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  scene.add(lines);

  const t1 = new THREE.Vector3();
  const t2 = new THREE.Vector3();
  const dir = new THREE.Vector3();

  return {
    update(dt, R, enabled) {
      lines.visible = enabled;
      if (!enabled) return;

      const posAttr = geo.attributes.position.array;
      for (let i = 0; i < totalDrops; i++) {
        const d = drops[i];
        const cloud = cloudsList[d.cloudIdx];
        const maxAlt = Math.max(4, cloud.curHeight - 1.0);

        d.alt -= d.speed * dt;
        if (d.alt < 0.15) {
          d.alt = maxAlt - Math.random() * 2.0;
          const r = Math.sqrt(Math.random()) * 7.8;
          const a = Math.random() * Math.PI * 2;
          d.offX = Math.cos(a) * r;
          d.offZ = Math.sin(a) * r;
        }

        arbitraryTangent(cloud.dir, t1);
        t2.crossVectors(cloud.dir, t1).normalize();
        dir
          .copy(cloud.dir)
          .addScaledVector(t1, d.offX / R)
          .addScaledVector(t2, d.offZ / R)
          .normalize();

        const r0 = R + d.alt;
        const r1 = Math.min(R + maxAlt, r0 + d.len);
        const idx = i * 6;
        posAttr[idx] = dir.x * r0;
        posAttr[idx + 1] = dir.y * r0;
        posAttr[idx + 2] = dir.z * r0;
        posAttr[idx + 3] = dir.x * r1;
        posAttr[idx + 4] = dir.y * r1;
        posAttr[idx + 5] = dir.z * r1;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

/**
 * Warm glowing cel-shaded Stone & Iron Fire Brazier (inspired by isometric tabletop diorama!)
 */
export function buildFireBrazier(scale = 1.0) {
  const g = new THREE.Group();
  const ironMat = toonMat(0x283236, { surface: 'metal' });
  const flameOuter = glowMat(0xff7a1e, 3.0);
  const flameCore = glowMat(0xffd070, 5.5);

  // Iron bowl & legs
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.55, 0.65, 7), ironMat);
  bowl.position.y = 0.45;
  addInkEdges(bowl, 30);
  g.add(bowl);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.85, 0.18), ironMat);
    leg.position.set(Math.cos(a) * 0.58, 0.32, Math.sin(a) * 0.58);
    g.add(leg);
  }

  // Flickering stylized fire cones
  const f1 = new THREE.Mesh(new THREE.ConeGeometry(0.68, 1.55, 6), flameOuter);
  f1.position.y = 1.25;
  g.add(f1);

  const f2 = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1.05, 5), flameCore);
  f2.position.set(0.08, 1.15, 0.05);
  g.add(f2);

  // Warm additive glow halo
  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getSoftGlowTexture(),
      color: 0xffb347,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  halo.scale.set(5.4, 5.4, 1);
  halo.position.y = 1.35;
  g.add(halo);

  // Real firelight spilling onto nearby stone, hulls and water
  // Decay is gentler than inverse-square so the glow reaches across the water without scorching the bowl
  const light = new THREE.PointLight(0xff8f3a, BRAZIER_LIGHT_INTENSITY, 60, 1.25);
  light.position.y = 2.4;
  g.add(light);

  g.scale.setScalar(scale);
  return { group: g, flame1: f1, flame2: f2, halo, light };
}

export const BRAZIER_LIGHT_INTENSITY = 16;

/** Shared flame flicker: `flicker` hovers around 1. */
export function animateBrazier(brazier, flicker) {
  brazier.flame1.scale.set(1, flicker, 1);
  brazier.halo.scale.setScalar(5.2 * flicker);
  brazier.light.intensity = BRAZIER_LIGHT_INTENSITY * flicker * flicker;
}

let sharedCloudTex = null;
function getSoftCloudTexture() {
  if (sharedCloudTex) return sharedCloudTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
  grad.addColorStop(0.45, 'rgba(236, 245, 250, 0.58)');
  grad.addColorStop(0.78, 'rgba(215, 232, 240, 0.18)');
  grad.addColorStop(1, 'rgba(200, 224, 235, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  sharedCloudTex = new THREE.CanvasTexture(canvas);
  return sharedCloudTex;
}

/**
 * Square Cutaway Isometric Ocean Diorama Board for Bomber Sea Mode!
 * Features translucent turquoise cutaway water edges, single weathered stone base,
 * sandy beaches, craggy back cliffs, snowy mountain-peak corner fortress + base glacier,
 * warm fire braziers, soft wispy clouds, and subtle volumetric sunbeams.
 */
function buildIsometricBoardEnvironment(scene) {
  const root = new THREE.Group();
  scene.add(root);

  const scalable = new THREE.Group();
  root.add(scalable);

  const B = BASE_BOARD_HALF;
  const fullW = B * 2;

  const cloudPosUniforms = [
    new THREE.Vector2(-24, -18),
    new THREE.Vector2(26, -12),
    new THREE.Vector2(-14, 28),
    new THREE.Vector2(22, 24),
  ];

  const boardOceanUniforms = {
    uTime: { value: 0 },
    uHalfSize: { value: B },
    uSunDir: { value: SUN_DIR.clone() },
    uRainEnabled: { value: 1.0 },
    uPatternScale: { value: BASE_SHIP_STATS.waterPatternScale || 1.0 },
    uPatternBlend: { value: BASE_SHIP_STATS.waterSurfaceWebEnabled !== false ? (BASE_SHIP_STATS.waterPatternBlend ?? 1.0) : 0.0 },
    uSubCausticBlend: { value: BASE_SHIP_STATS.waterSubCausticEnabled !== false ? (BASE_SHIP_STATS.waterSubCausticBlend ?? 1.0) : 0.0 },
    uFoamScale: { value: BASE_SHIP_STATS.waterFoamScale || 1.0 },
    uSwellBlend: { value: BASE_SHIP_STATS.waterSwellEnabled !== false ? (BASE_SHIP_STATS.waterSwellBlend ?? 1.0) : 0.0 },
    uFoamAmount: { value: BASE_SHIP_STATS.waterFoamEnabled !== false ? (BASE_SHIP_STATS.waterFoamAmount ?? 1.0) : 0.0 },
    uDepthPoolBlend: { value: BASE_SHIP_STATS.waterDepthPoolsEnabled !== false ? (BASE_SHIP_STATS.waterDepthPoolBlend ?? 1.0) : 0.0 },
    uWaveNormalStrength: { value: BASE_SHIP_STATS.waterWaveNormalsEnabled !== false ? (BASE_SHIP_STATS.waterWaveNormalStrength ?? 1.0) : 0.0 },
    uCloudShadow: { value: BASE_SHIP_STATS.waterCloudShadowEnabled !== false ? 1.0 : 0.0 },
    uSunGlare: { value: BASE_SHIP_STATS.waterGlareEnabled !== false ? (BASE_SHIP_STATS.waterSunGlare ?? 1.0) : 0.0 },
    uFresnel: { value: BASE_SHIP_STATS.waterGlareEnabled !== false ? (BASE_SHIP_STATS.waterFresnel ?? 1.0) : 0.0 },
    uRoughness: { value: BASE_SHIP_STATS.waterRoughness ?? 0.28 },
    uShoreWidth: { value: BASE_SHIP_STATS.islandShoreWidth ?? 1.0 },
    uShoreFoam: { value: BASE_SHIP_STATS.islandShoreFoam ?? 1.15 },
    uClouds: { value: cloudPosUniforms },
    ...createWaterPalette('bomber'),
  };

  const waterGeo = new THREE.PlaneGeometry(fullW, fullW, 1, 1);
  waterGeo.rotateX(-Math.PI / 2);

  const waterMat = createWaterMaterial({ sphere: false, uniforms: boardOceanUniforms });

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.receiveShadow = true;
  scalable.add(waterMesh);

  // ---- Translucent Cutaway Water Volume + Seabed + Weathered Stone Base ----
  const seabedGeo = new THREE.PlaneGeometry(fullW, fullW, 1, 1);
  seabedGeo.rotateX(-Math.PI / 2);
  const seabedMesh = new THREE.Mesh(
    seabedGeo,
    toonMat(0x1b5d78, { surface: 'stone', detailScale: 0.55 })
  );
  seabedMesh.position.y = -3.78;
  scalable.add(seabedMesh);

  const waterVolumeMat = new THREE.MeshStandardMaterial({
    color: 0x3eb4cf,
    emissive: 0x0b3a4d,
    emissiveIntensity: 0.45,
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
  });
  const waterVolume = new THREE.Mesh(
    new THREE.BoxGeometry(fullW - 0.04, 3.74, fullW - 0.04),
    waterVolumeMat
  );
  waterVolume.position.y = -1.91;
  scalable.add(waterVolume);

  const baseStrata = [
    { h: 3.4, y: -5.5, pad: 0.25, color: 0x6d736e }, // Main weathered stone cutaway slab
    { h: 2.2, y: -8.3, pad: 0.0, color: 0x3b4042 },  // Dark slate underside rim
  ];
  baseStrata.forEach((st, idx) => {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(fullW + st.pad, st.h, fullW + st.pad),
      toonMat(st.color, { surface: 'stone', detailScale: idx === 0 ? 0.8 : 0.5 })
    );
    box.position.y = st.y;
    addInkEdges(box, 28);
    scalable.add(box);
  });

  // Soft square diorama drop shadow onto dark void
  const shadowC = document.createElement('canvas');
  shadowC.width = 128;
  shadowC.height = 128;
  const sCtx = shadowC.getContext('2d');
  const sGrad = sCtx.createRadialGradient(64, 64, 24, 64, 64, 64);
  sGrad.addColorStop(0, 'rgba(5, 10, 12, 0.78)');
  sGrad.addColorStop(0.75, 'rgba(5, 10, 12, 0.42)');
  sGrad.addColorStop(1, 'rgba(5, 10, 12, 0.0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 128, 128);
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(fullW * 1.42, fullW * 1.42),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(shadowC),
      transparent: true,
      depthWrite: false,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = -10.1;
  scalable.add(shadowPlane);

  // ---- Sandy Beaches & Craggy Angular Back Cliffs (x = -B and z = -B) ----
  const cliffDark = toonMat(0x52595c, { surface: 'stone' });
  const cliffMid = toonMat(0x757a74, { surface: 'stone' });
  const mossMat = toonMat(0x516b43, { surface: 'stone' });
  const snowMat = toonMat(0xeaf2f6, { surface: 'ice' });
  const sandMat = toonMat(0xe0cca4);

  // Sloped warm sandy beach strips along both back cliff bases
  const beachLeft = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.75, fullW - 6), sandMat);
  beachLeft.position.set(-B + 3.6, 0.08, 2.0);
  beachLeft.rotation.z = -0.14;
  beachLeft.receiveShadow = true;
  scalable.add(beachLeft);

  const beachBack = new THREE.Mesh(new THREE.BoxGeometry(fullW - 6, 0.75, 6.2), sandMat);
  beachBack.position.set(2.0, 0.08, -B + 3.6);
  beachBack.rotation.x = 0.14;
  beachBack.receiveShadow = true;
  scalable.add(beachBack);

  // Angular faceted rock crags + mossy crevices + coastal pine trees along both back walls
  const segCount = 14;
  for (let i = 0; i < segCount; i++) {
    const t = -B + 8 + (i / (segCount - 1)) * (fullW - 11);
    const h1 = 6.2 + ((i * 19) % 7) * 1.05;
    const rockL = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1 + (i % 2) * 0.7, 3.8 + (i % 3) * 0.65, h1, 5),
      i % 2 === 0 ? cliffMid : cliffDark
    );
    rockL.position.set(-B + 0.5, h1 * 0.42, t);
    rockL.rotation.set(((i % 3) - 1) * 0.14, i * 0.85, -0.15);
    rockL.castShadow = true;
    rockL.receiveShadow = true;
    addInkEdges(rockL, 26);
    scalable.add(rockL);

    const h2 = 6.2 + ((i * 23) % 7) * 1.05;
    const rockB = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1 + ((i + 1) % 2) * 0.7, 3.8 + ((i + 1) % 3) * 0.65, h2, 5),
      i % 2 === 1 ? cliffMid : cliffDark
    );
    rockB.position.set(t, h2 * 0.42, -B + 0.5);
    rockB.rotation.set(0.15, i * 0.9, ((i % 3) - 1) * 0.14);
    rockB.castShadow = true;
    rockB.receiveShadow = true;
    addInkEdges(rockB, 26);
    scalable.add(rockB);

    if (i % 4 === 2) {
      const mossL = new THREE.Mesh(new THREE.DodecahedronGeometry(1.35, 0), mossMat);
      mossL.position.set(-B + 2.5, 2.2, t + 1.2);
      mossL.scale.set(1.2, 0.55, 1.3);
      scalable.add(mossL);

      const mossB = new THREE.Mesh(new THREE.DodecahedronGeometry(1.35, 0), mossMat);
      mossB.position.set(t + 1.2, 2.2, -B + 2.5);
      mossB.scale.set(1.3, 0.55, 1.2);
      scalable.add(mossB);
    }

    if (i % 3 === 1) {
      const pineL = buildPineTree(0.84);
      pineL.position.set(-B - 0.6, h1 * 0.76, t);
      scalable.add(pineL);

      const pineB = buildPineTree(0.84);
      pineB.position.set(t, h2 * 0.76, -B - 0.6);
      scalable.add(pineB);
    }
  }

  // ---- Corner Snowy Fortress Rampart + Cobblestone Path + Mountain Peak + Base Glacier (-B, -B) ----
  const bastion = new THREE.Group();
  bastion.position.set(-B + 7.5, 0, -B + 7.5);
  scalable.add(bastion);

  // Rounded stone bastion wall jutting into the sea
  const bastionBase = new THREE.Mesh(new THREE.CylinderGeometry(12.2, 13.8, 4.6, 12), cliffMid);
  bastionBase.position.y = 2.1;
  bastionBase.castShadow = true;
  bastionBase.receiveShadow = true;
  addInkEdges(bastionBase, 26);
  bastion.add(bastionBase);

  const bastionTop = new THREE.Mesh(
    new THREE.CylinderGeometry(11.8, 12.2, 0.65, 12),
    toonMat(0x99958b, { surface: 'stone' })
  );
  bastionTop.position.y = 4.65;
  bastionTop.receiveShadow = true;
  addInkEdges(bastionTop, 28);
  bastion.add(bastionTop);

  // Curved cobblestone path leading up toward the snowy mountain peak
  const pathSlab = new THREE.Mesh(
    new THREE.BoxGeometry(5.2, 0.45, 12.5),
    toonMat(0xa8a195, { surface: 'stone' })
  );
  pathSlab.position.set(-1.2, 5.15, -1.2);
  pathSlab.rotation.y = Math.PI * 0.25;
  pathSlab.rotation.x = -0.14;
  pathSlab.receiveShadow = true;
  addInkEdges(pathSlab, 26);
  bastion.add(pathSlab);

  // Central jagged snow-capped mountain peak behind the rampart
  const peakSpecs = [
    { x: -5.2, y: 8.6, z: -5.2, rTop: 1.4, rBot: 6.2, h: 11.5 },
    { x: -8.6, y: 6.8, z: -2.6, rTop: 1.0, rBot: 4.5, h: 8.4 },
    { x: -2.6, y: 6.8, z: -8.6, rTop: 1.0, rBot: 4.5, h: 8.4 },
  ];
  for (const pk of peakSpecs) {
    const rock = new THREE.Mesh(new THREE.CylinderGeometry(pk.rTop, pk.rBot, pk.h, 6), cliffDark);
    rock.position.set(pk.x, pk.y, pk.z);
    rock.castShadow = true;
    rock.receiveShadow = true;
    addInkEdges(rock, 24);
    bastion.add(rock);

    const snowCap = new THREE.Mesh(
      new THREE.ConeGeometry(pk.rBot * 0.56, pk.h * 0.42, 6),
      snowMat
    );
    snowCap.position.set(pk.x, pk.y + pk.h * 0.36, pk.z);
    snowCap.castShadow = true;
    addInkEdges(snowCap, 28);
    bastion.add(snowCap);
  }

  // Snow patches & pines framing the fortress
  const snowDrift = new THREE.Mesh(new THREE.DodecahedronGeometry(3.2, 0), snowMat);
  snowDrift.scale.set(1.8, 0.35, 1.3);
  snowDrift.position.set(-4.5, 5.05, -4.5);
  bastion.add(snowDrift);

  const fortPine1 = buildPineTree(1.05);
  fortPine1.position.set(-9.5, 5.1, 1.2);
  bastion.add(fortPine1);
  const fortPine2 = buildPineTree(1.05);
  fortPine2.position.set(1.2, 5.1, -9.5);
  bastion.add(fortPine2);

  // Small faceted glacier/iceberg jutting into the water at the bastion base
  const glacierMat = toonMat(0xbbe8f5, { surface: 'ice' });
  const glacierMain = new THREE.Mesh(new THREE.ConeGeometry(2.6, 4.8, 5), glacierMat);
  glacierMain.position.set(11.6, 1.6, 11.6);
  glacierMain.rotation.y = 0.4;
  glacierMain.castShadow = true;
  addInkEdges(glacierMain, 24);
  bastion.add(glacierMain);

  const glacierSide = new THREE.Mesh(new THREE.ConeGeometry(1.6, 3.0, 5), glacierMat);
  glacierSide.position.set(13.2, 0.9, 9.8);
  glacierSide.rotation.z = -0.25;
  addInkEdges(glacierSide, 24);
  bastion.add(glacierSide);

  // Warm Fire Braziers along the bastion rampart & back cliffs!
  const braziers = [];
  const brazierCoords = [
    { x: -B + 15.8, y: 4.9, z: -B + 5.8, s: 1.15 },
    { x: -B + 5.8, y: 4.9, z: -B + 15.8, s: 1.15 },
    { x: -B + 2.2, y: 7.4, z: 8.0, s: 1.15 },
    { x: 8.0, y: 7.4, z: -B + 2.2, s: 1.15 },
  ];
  for (const bc of brazierCoords) {
    const bz = buildFireBrazier(bc.s);
    bz.group.position.set(bc.x, bc.y, bc.z);
    scalable.add(bz.group);
    braziers.push(bz);
  }

  // ---- Subtle Volumetric Sunbeam / Light Shaft from Upper-Right ----
  const rayGeo = new THREE.ConeGeometry(34, 130, 24, 1, true);
  const rayMat = new THREE.MeshBasicMaterial({
    color: 0xfff0d4,
    transparent: true,
    opacity: 0.045,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sunBeam = new THREE.Mesh(rayGeo, rayMat);
  sunBeam.position.set(22, 42, -16);
  sunBeam.rotation.set(0.32, 0, 0.56);
  root.add(sunBeam);

  // ---- Soft Wispy Drifting Clouds & Localized Cloud Rain ----
  const cloudTex = getSoftCloudTexture();
  const boardClouds = [];
  for (let i = 0; i < 4; i++) {
    const cg = new THREE.Group();
    for (const p of [
      { x: 0, y: 0, z: 0, sx: 17, sy: 8.5 },
      { x: 4.2, y: -0.4, z: 0.8, sx: 13, sy: 7.0 },
      { x: -4.4, y: -0.3, z: -0.6, sx: 13.5, sy: 7.2 },
    ]) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: cloudTex,
          color: 0xdcebf2,
          transparent: true,
          opacity: 0.52,
          depthWrite: false,
        })
      );
      sp.position.set(p.x, p.y, p.z);
      sp.scale.set(p.sx, p.sy, 1);
      cg.add(sp);
    }
    const cx = (i % 2 === 0 ? -1 : 1) * 24;
    const cz = (i < 2 ? -1 : 1) * 20;
    const cy = 22 + (i % 2) * 3;
    cg.position.set(cx, cy, cz);
    scalable.add(cg);
    boardClouds.push({ group: cg, baseX: cx, baseZ: cz, y: cy, phase: i * 1.7 });
  }

  // Localized rain lines beneath the 4 board clouds
  const dropsPerCloud = 20;
  const totalDrops = 4 * dropsPerCloud;
  const rainArr = new Float32Array(totalDrops * 6);
  const rainDrops = [];
  for (let c = 0; c < 4; c++) {
    for (let j = 0; j < dropsPerCloud; j++) {
      const r = Math.sqrt(Math.random()) * 7.5;
      const a = Math.random() * Math.PI * 2;
      rainDrops.push({
        c,
        ox: Math.cos(a) * r,
        oz: Math.sin(a) * r,
        y: Math.random() * 20,
        spd: 24 + Math.random() * 12,
        len: 2.0 + Math.random() * 1.4,
      });
    }
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainArr, 3));
  const rainLines = new THREE.LineSegments(
    rainGeo,
    new THREE.LineBasicMaterial({ color: 0xf4fbff, transparent: true, opacity: 0.4 })
  );
  rainLines.frustumCulled = false;
  scalable.add(rainLines);

  return {
    group: root,
    updateScale() {
      const ws = BASE_SHIP_STATS.worldScale || 1.0;
      scalable.scale.set(ws, 1, ws);
    },
    syncWaterUniforms() {
      const glareOn = BASE_SHIP_STATS.waterGlareEnabled !== false;
      boardOceanUniforms.uPatternScale.value = BASE_SHIP_STATS.waterPatternScale || 1.0;
      boardOceanUniforms.uPatternBlend.value = BASE_SHIP_STATS.waterSurfaceWebEnabled !== false ? (BASE_SHIP_STATS.waterPatternBlend ?? 1.0) : 0.0;
      boardOceanUniforms.uSubCausticBlend.value = BASE_SHIP_STATS.waterSubCausticEnabled !== false ? (BASE_SHIP_STATS.waterSubCausticBlend ?? 1.0) : 0.0;
      boardOceanUniforms.uFoamScale.value = BASE_SHIP_STATS.waterFoamScale || 1.0;
      boardOceanUniforms.uSwellBlend.value = BASE_SHIP_STATS.waterSwellEnabled !== false ? (BASE_SHIP_STATS.waterSwellBlend ?? 1.0) : 0.0;
      boardOceanUniforms.uFoamAmount.value = BASE_SHIP_STATS.waterFoamEnabled !== false ? (BASE_SHIP_STATS.waterFoamAmount ?? 1.0) : 0.0;
      boardOceanUniforms.uDepthPoolBlend.value = BASE_SHIP_STATS.waterDepthPoolsEnabled !== false ? (BASE_SHIP_STATS.waterDepthPoolBlend ?? 1.0) : 0.0;
      boardOceanUniforms.uWaveNormalStrength.value = BASE_SHIP_STATS.waterWaveNormalsEnabled !== false ? (BASE_SHIP_STATS.waterWaveNormalStrength ?? 1.0) : 0.0;
      boardOceanUniforms.uCloudShadow.value = BASE_SHIP_STATS.waterCloudShadowEnabled !== false ? 1.0 : 0.0;
      boardOceanUniforms.uSunGlare.value = glareOn ? (BASE_SHIP_STATS.waterSunGlare ?? 1.0) : 0.0;
      boardOceanUniforms.uFresnel.value = glareOn ? (BASE_SHIP_STATS.waterFresnel ?? 1.0) : 0.0;
      boardOceanUniforms.uRoughness.value = BASE_SHIP_STATS.waterRoughness ?? 0.28;
      boardOceanUniforms.uShoreWidth.value = BASE_SHIP_STATS.islandShoreWidth ?? 1.0;
      boardOceanUniforms.uShoreFoam.value = BASE_SHIP_STATS.islandShoreFoam ?? 1.15;
      waterMat.envMapIntensity = glareOn ? (BASE_SHIP_STATS.waterReflection ?? 0.52) : 0.0;
    },
    update(time, dt, rainOn, sunDir = null) {
      boardOceanUniforms.uTime.value = time;
      if (sunDir) boardOceanUniforms.uSunDir.value.copy(sunDir);
      boardOceanUniforms.uRainEnabled.value = rainOn ? 1.0 : 0.0;
      const glareOn = BASE_SHIP_STATS.waterGlareEnabled !== false;
      boardOceanUniforms.uPatternScale.value = BASE_SHIP_STATS.waterPatternScale || 1.0;
      boardOceanUniforms.uPatternBlend.value = BASE_SHIP_STATS.waterSurfaceWebEnabled !== false ? (BASE_SHIP_STATS.waterPatternBlend ?? 1.0) : 0.0;
      boardOceanUniforms.uSubCausticBlend.value = BASE_SHIP_STATS.waterSubCausticEnabled !== false ? (BASE_SHIP_STATS.waterSubCausticBlend ?? 1.0) : 0.0;
      boardOceanUniforms.uFoamScale.value = BASE_SHIP_STATS.waterFoamScale || 1.0;
      boardOceanUniforms.uSwellBlend.value = BASE_SHIP_STATS.waterSwellEnabled !== false ? (BASE_SHIP_STATS.waterSwellBlend ?? 1.0) : 0.0;
      boardOceanUniforms.uFoamAmount.value = BASE_SHIP_STATS.waterFoamEnabled !== false ? (BASE_SHIP_STATS.waterFoamAmount ?? 1.0) : 0.0;
      boardOceanUniforms.uDepthPoolBlend.value = BASE_SHIP_STATS.waterDepthPoolsEnabled !== false ? (BASE_SHIP_STATS.waterDepthPoolBlend ?? 1.0) : 0.0;
      boardOceanUniforms.uWaveNormalStrength.value = BASE_SHIP_STATS.waterWaveNormalsEnabled !== false ? (BASE_SHIP_STATS.waterWaveNormalStrength ?? 1.0) : 0.0;
      boardOceanUniforms.uCloudShadow.value = BASE_SHIP_STATS.waterCloudShadowEnabled !== false ? 1.0 : 0.0;
      boardOceanUniforms.uSunGlare.value = glareOn ? (BASE_SHIP_STATS.waterSunGlare ?? 1.0) : 0.0;
      boardOceanUniforms.uFresnel.value = glareOn ? (BASE_SHIP_STATS.waterFresnel ?? 1.0) : 0.0;
      boardOceanUniforms.uRoughness.value = BASE_SHIP_STATS.waterRoughness ?? 0.28;
      boardOceanUniforms.uShoreWidth.value = BASE_SHIP_STATS.islandShoreWidth ?? 1.0;
      boardOceanUniforms.uShoreFoam.value = BASE_SHIP_STATS.islandShoreFoam ?? 1.15;
      waterMat.envMapIntensity = glareOn ? (BASE_SHIP_STATS.waterReflection ?? 0.52) : 0.0;

      for (let i = 0; i < braziers.length; i++) {
        const bz = braziers[i];
        const flk = 0.92 + Math.sin(time * 14 + i * 2.1) * 0.12;
        animateBrazier(bz, flk);
      }

      for (let i = 0; i < boardClouds.length; i++) {
        const bc = boardClouds[i];
        const x = bc.baseX + Math.sin(time * 0.18 + bc.phase) * 14;
        const z = bc.baseZ + Math.cos(time * 0.14 + bc.phase) * 14;
        bc.group.position.set(x, bc.y, z);
        cloudPosUniforms[i].set(x, z);
      }

      rainLines.visible = rainOn;
      if (rainOn) {
        const arr = rainGeo.attributes.position.array;
        for (let i = 0; i < totalDrops; i++) {
          const d = rainDrops[i];
          const cl = boardClouds[d.c];
          d.y -= d.spd * dt;
          if (d.y < 0.2) {
            d.y = cl.y - 1.5;
          }
          const x = cl.group.position.x + d.ox;
          const z = cl.group.position.z + d.oz;
          const idx = i * 6;
          arr[idx] = x;
          arr[idx + 1] = d.y;
          arr[idx + 2] = z;
          arr[idx + 3] = x;
          arr[idx + 4] = Math.min(cl.y - 1, d.y + d.len);
          arr[idx + 5] = z;
        }
        rainGeo.attributes.position.needsUpdate = true;
      }
    },
  };
}
