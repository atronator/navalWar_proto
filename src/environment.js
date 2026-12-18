import * as THREE from 'three';
import { BASE_SHIP_STATS, CRAZY_ISLANDS, ISLANDS } from './config.js';
import {
  BASE_BOARD_HALF,
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  arbitraryTangent,
} from './planet.js';
import { toonMat, glowMat, addInkEdges, enableRealShadows, setSurfaceWetLine } from './toon.js';
import { createWaterMaterial } from './water.js';
import { IslandTown, TOWN_SLOTS } from './islandTown.js';

const SUN_DIR = new THREE.Vector3(140, 185, 110).normalize();
// Cool back light opposite the default camera: rims silhouettes and lays a glitter path on the water
const RIM_DIR = new THREE.Vector3(-95, 190, -110).normalize();

/**
 * Image-based lighting for a tabletop miniature: a dark studio with a large warm key softbox
 * (matching the sun), a cool rim panel behind the set and a dim teal floor bounce.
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
          vec3 col = mix(vec3(0.012, 0.045, 0.06), vec3(0.05, 0.13, 0.17), smoothstep(0.15, 0.62, up));
          col = mix(col, vec3(0.1, 0.2, 0.26), smoothstep(0.62, 1.0, up));
          col += vec3(1.0, 0.82, 0.6) * 5.5 * smoothstep(0.82, 0.97, dot(d, uKeyDir));
          col += vec3(1.0, 0.9, 0.75) * 0.5 * smoothstep(0.2, 0.9, dot(d, uKeyDir));
          col += vec3(0.5, 0.8, 1.0) * 2.6 * smoothstep(0.86, 0.98, dot(d, uRimDir));
          col += vec3(0.25, 0.5, 0.65) * 0.3 * smoothstep(0.2, 0.9, dot(d, uRimDir));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  envScene.add(dome);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTexture = pmrem.fromScene(envScene, 0.035).texture;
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
  // Deep starry dark-slate backdrop matching tiny-planet diorama aesthetic
  scene.background = new THREE.Color(0x131f20);
  scene.fog = null;

  // Image-based studio lighting drives ambient light and every reflection
  scene.environment = buildStudioEnvironment(renderer);
  scene.environmentIntensity = 1.0;

  // Soft sky/bounce ambient, warm shadow-casting key and a cool underside fill for the far hemisphere
  const hemiLight = new THREE.HemisphereLight(0xdcefff, 0x2c5560, 0.4);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffe6bd, 3.7);
  sunLight.position.copy(SUN_DIR).multiplyScalar(258);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 4096;
  sunLight.shadow.mapSize.height = 4096;
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 520;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.06;
  sunLight.shadow.radius = 2.5;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Fit the shadow frustum to whatever is on stage so texel density stays high
  function fitShadowFrustum(extent) {
    const cam = sunLight.shadow.camera;
    cam.left = -extent;
    cam.right = extent;
    cam.top = extent;
    cam.bottom = -extent;
    cam.updateProjectionMatrix();
  }
  fitShadowFrustum(155);

  const fillLight = new THREE.DirectionalLight(0x88d4e6, 0.7);
  fillLight.position.set(-140, -110, -120);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xbfe4ff, 1.1);
  rimLight.position.copy(RIM_DIR).multiplyScalar(240);
  scene.add(rimLight);

  // Starfield scattered far around the ocean planet
  buildStarfield(scene);

  // ---- Spherical Ocean Planet with Triplanar Voronoi Foam Web & Localized Cloud Rain Ripples ----
  const islandDirs = Array.from({ length: 20 }, (_, i) =>
    ISLANDS[i] ? ISLANDS[i].dir.clone() : new THREE.Vector3(0, 1, 0)
  );
  const islandRadii = Array.from({ length: 20 }, (_, i) =>
    ISLANDS[i] ? ISLANDS[i].radius : 0
  );
  const cloudDirUniforms = Array.from({ length: 8 }, () => new THREE.Vector3(0, 1, 0));

  const R = getPlanetRadius();
  const oceanUniforms = {
    uTime: { value: 0 },
    uPlanetRadius: { value: R },
    uRainEnabled: { value: BASE_SHIP_STATS.rainEnabled ? 1.0 : 0.0 },
    uPatternScale: { value: BASE_SHIP_STATS.waterPatternScale || 1.0 },
    uPatternBlend: { value: BASE_SHIP_STATS.waterPatternBlend ?? 1.0 },
    uFoamScale: { value: BASE_SHIP_STATS.waterFoamScale || 1.0 },
    uSwellBlend: { value: BASE_SHIP_STATS.waterSwellBlend ?? 1.0 },
    uFoamAmount: { value: BASE_SHIP_STATS.waterFoamAmount ?? 1.0 },
    uCloudDirs: { value: cloudDirUniforms },
    ...createWaterPalette(),
    uIslandDirs: { value: islandDirs },
    uIslandRadii: { value: islandRadii },
    uIslandCount: { value: ISLANDS.length },
  };

  // Unit sphere scaled live to R
  const oceanGeo = new THREE.SphereGeometry(1, 96, 64);
  const oceanMat = createWaterMaterial({ sphere: true, uniforms: oceanUniforms });

  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.scale.setScalar(R);
  oceanMesh.receiveShadow = true;

  const sphereGroup = new THREE.Group();
  scene.add(sphereGroup);
  sphereGroup.add(oceanMesh);

  // Subtle translucent atmospheric outer halo shell around the planet
  const atmoGeo = new THREE.SphereGeometry(1.045, 48, 32);
  const atmoMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        float rim = pow(clamp(1.0 - abs(dot(normalize(vNormal), normalize(vViewPos))), 0.0, 1.0), 2.5);
        gl_FragColor = vec4(0.45, 0.86, 0.94, rim * 0.28);
      }
    `,
  });
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
  atmoMesh.scale.setScalar(R);
  sphereGroup.add(atmoMesh);

  // ---- Harbor Islands Placed Around the Sphere ----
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
    const mesh = buildHarborIsland(isl, idx, animated);
    const quat = new THREE.Quaternion().setFromUnitVectors(UP_Y, isl.dir);
    mesh.quaternion.copy(quat);
    mesh.position.copy(isl.dir).multiplyScalar(R - 1.35);
    sphereGroup.add(mesh);
    islandEntries.push({ cfg: isl, mesh });
  });

  // Extra islands for Crazy Delivery mode (hidden in other modes)
  const crazyIslandsGroup = new THREE.Group();
  crazyIslandsGroup.visible = false;
  sphereGroup.add(crazyIslandsGroup);
  const crazyExtraEntries = [];
  CRAZY_ISLANDS.slice(1).forEach((isl, i) => {
    const mesh = buildHarborIsland(isl, i + 1, animated);
    const quat = new THREE.Quaternion().setFromUnitVectors(UP_Y, isl.dir);
    mesh.quaternion.copy(quat);
    mesh.position.copy(isl.dir).multiplyScalar(R - 1.35);
    crazyIslandsGroup.add(mesh);
    crazyExtraEntries.push({ cfg: isl, mesh });
  });

  // Circling seagulls orbiting around islands on the sphere
  buildCirclingSeagulls(sphereGroup, animated.gulls);

  // Drifting stylized clouds orbiting high around the ocean planet
  buildDriftingClouds(sphereGroup, animated.clouds);

  // Localized radial rain streaks falling ONLY underneath each drifting cloud
  const rainSystem = createCloudRain(sphereGroup, animated.clouds);

  // ---- Isometric Cutaway Diorama Board (Used for Bomber Sea Mode!) ----
  const boardEnv = buildIsometricBoardEnvironment(scene);
  boardEnv.group.visible = false;

  enableRealShadows(scene);

  function setTopology(mode) {
    const useBoard = mode === 'board';
    sphereGroup.visible = !useBoard;
    boardEnv.group.visible = useBoard;
    // The tide-line wet band is defined against world y = 0, which only exists on the flat board
    setSurfaceWetLine(useBoard);
    updateWorldScale();
  }

  function updateWorldScale() {
    const newR = getPlanetRadius();
    oceanMesh.scale.setScalar(newR);
    atmoMesh.scale.setScalar(newR);
    oceanUniforms.uPlanetRadius.value = newR;

    for (const entry of islandEntries) {
      entry.mesh.position.copy(entry.cfg.dir).multiplyScalar(newR - 1.35);
    }
    for (const entry of crazyExtraEntries) {
      entry.mesh.position.copy(entry.cfg.dir).multiplyScalar(newR - 1.35);
    }

    boardEnv.updateScale();
    fitShadowFrustum(isBoardMode() ? getBoardHalfSize() * 1.5 + 14 : newR * 1.3 + 30);
  }

  function setWaterPalette(style = 'classic') {
    const pal = createWaterPalette(style);
    oceanUniforms.uDeepColor.value.copy(pal.uDeepColor.value);
    oceanUniforms.uMidColor.value.copy(pal.uMidColor.value);
    oceanUniforms.uShallowColor.value.copy(pal.uShallowColor.value);
    oceanUniforms.uMintColor.value.copy(pal.uMintColor.value);
    oceanUniforms.uFoamColor.value.copy(pal.uFoamColor.value);
  }

  function setIslandMode(isCrazy) {
    crazyIslandsGroup.visible = Boolean(isCrazy);
    const list = isCrazy ? CRAZY_ISLANDS : ISLANDS;
    oceanUniforms.uIslandCount.value = Math.min(20, list.length);
    for (let i = 0; i < 20; i++) {
      if (i < list.length) {
        islandDirs[i].copy(list[i].dir);
        islandRadii[i] = list[i].radius;
      } else {
        islandRadii[i] = 0;
      }
    }
  }

  return {
    setTopology,
    setIslandMode,
    setWaterPalette,
    updateWorldScale,
    syncWaterUniforms() {
      oceanUniforms.uPatternScale.value = BASE_SHIP_STATS.waterPatternScale || 1.0;
      oceanUniforms.uPatternBlend.value = BASE_SHIP_STATS.waterPatternBlend ?? 1.0;
      oceanUniforms.uFoamScale.value = BASE_SHIP_STATS.waterFoamScale || 1.0;
      oceanUniforms.uSwellBlend.value = BASE_SHIP_STATS.waterSwellBlend ?? 1.0;
      oceanUniforms.uFoamAmount.value = BASE_SHIP_STATS.waterFoamAmount ?? 1.0;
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
      const rainOn = Boolean(BASE_SHIP_STATS.rainEnabled);

      if (isBoardMode()) {
        sunLight.target.position.set(0, 0, 0);
        sunLight.target.updateMatrixWorld();
        hemiLight.position.set(0, 1, 0);
        boardEnv.update(time, dt, rainOn);
        return;
      }

      const curR = getPlanetRadius();

      // Camera-relative globe lighting so ocean swells, specular glints, and shadows stay
      // consistently lit no matter where the ship sails on the sphere!
      if (camera) {
        const camDir = camera.position.lengthSq() > 1e-4
          ? camera.position.clone().normalize()
          : (focusUp ? focusUp.clone().normalize() : new THREE.Vector3(0, 1, 0));
        const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
        camRight.addScaledVector(camDir, -camRight.dot(camDir));
        if (camRight.lengthSq() > 1e-4) camRight.normalize();
        else camRight.set(1, 0, 0);
        const camUpScreen = new THREE.Vector3().crossVectors(camDir, camRight).normalize();

        const sunDir = camDir
          .clone()
          .multiplyScalar(0.76)
          .addScaledVector(camUpScreen, 0.44)
          .addScaledVector(camRight, -0.48)
          .normalize();
        const rimDir = camDir
          .clone()
          .multiplyScalar(0.32)
          .addScaledVector(camUpScreen, 0.78)
          .addScaledVector(camRight, 0.54)
          .normalize();
        const fillDir = camDir
          .clone()
          .multiplyScalar(0.58)
          .addScaledVector(camUpScreen, -0.52)
          .addScaledVector(camRight, 0.62)
          .normalize();

        const targetPos = camDir.clone().multiplyScalar(curR);
        sunLight.target.position.copy(targetPos);
        sunLight.target.updateMatrixWorld();
        sunLight.position.copy(targetPos).addScaledVector(sunDir, 210);

        rimLight.position.copy(targetPos).addScaledVector(rimDir, 180);
        fillLight.position.copy(targetPos).addScaledVector(fillDir, 160);
        hemiLight.position.copy(camDir);
      }

      oceanUniforms.uTime.value = time;
      oceanUniforms.uRainEnabled.value = rainOn ? 1.0 : 0.0;
      oceanUniforms.uPatternScale.value = BASE_SHIP_STATS.waterPatternScale || 1.0;
      oceanUniforms.uPatternBlend.value = BASE_SHIP_STATS.waterPatternBlend ?? 1.0;
      oceanUniforms.uFoamScale.value = BASE_SHIP_STATS.waterFoamScale || 1.0;
      oceanUniforms.uSwellBlend.value = BASE_SHIP_STATS.waterSwellBlend ?? 1.0;
      oceanUniforms.uFoamAmount.value = BASE_SHIP_STATS.waterFoamAmount ?? 1.0;

      for (const beam of animated.lighthouseBeams) {
        beam.rotation.y = time * 0.42;
      }

      for (const boat of animated.rowboats) {
        boat.mesh.position.y = boat.baseY + Math.sin(time * 2.3 + boat.phase) * 0.14;
        boat.mesh.rotation.z = Math.sin(time * 1.8 + boat.phase) * 0.055;
      }

      // Circling seagulls in each island's tangent frame
      for (const g of animated.gulls) {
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
  if (style === 'bomber') {
    return {
      uDeepColor: { value: new THREE.Color(0x155f7d) },
      uMidColor: { value: new THREE.Color(0x2084a4) },
      uShallowColor: { value: new THREE.Color(0x4cc4cf) },
      uMintColor: { value: new THREE.Color(0x9ceee3) },
      uFoamColor: { value: new THREE.Color(0xeaf8fc) },
    };
  }
  return {
    uDeepColor: { value: new THREE.Color(0x134f9e) },
    uMidColor: { value: new THREE.Color(0x1d69bf) },
    uShallowColor: { value: new THREE.Color(0x30b4c8) },
    uMintColor: { value: new THREE.Color(0x84e4d6) },
    uFoamColor: { value: new THREE.Color(0xdcecf2) },
  };
}

function buildStarfield(scene) {
  const count = 420;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = Math.random() * 2 - 1;
    const phi = Math.random() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    const r = 340 + Math.random() * 160;
    positions[i * 3] = s * Math.cos(phi) * r;
    positions[i * 3 + 1] = u * r;
    positions[i * 3 + 2] = s * Math.sin(phi) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xf5efe0,
    size: 2.0,
    transparent: true,
    opacity: 0.65,
    sizeAttenuation: true,
  });
  scene.add(new THREE.Points(geo, mat));
}

function buildHarborIsland(cfg, seed, animated) {
  const group = new THREE.Group();

  const cliffMat = toonMat(0x88877d, { surface: 'stone' });
  const darkCliffMat = toonMat(0x6e6f68, { surface: 'stone' });
  const sandMat = toonMat(0xe8daba);
  const grassMat = toonMat(0x94b384);

  // Extended rocky cliff base so it embeds seamlessly into the curved ocean sphere
  const plateauH = Math.min(4.6, cfg.height * 0.36);
  const skirtDepth = 4.2;
  const baseCliff = new THREE.Mesh(
    new THREE.CylinderGeometry(cfg.radius * 0.92, cfg.radius * 1.08, plateauH + skirtDepth, 14),
    cliffMat
  );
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
  const pierAngle = seed * 1.45;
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

  // Warm cream-sand harbor plateau cap
  const topCap = new THREE.Mesh(
    new THREE.CylinderGeometry(cfg.radius * 0.89, cfg.radius * 0.92, 0.75, 14),
    sandMat
  );
  topCap.position.y = plateauH * 0.96;
  topCap.receiveShadow = true;
  addInkEdges(topCap, 32);
  group.add(topCap);

  // Soft grassy meadow patch
  const meadow = new THREE.Mesh(
    new THREE.CylinderGeometry(cfg.radius * 0.56, cfg.radius * 0.62, 0.35, 11),
    grassMat
  );
  meadow.position.set(-cfg.radius * 0.12, plateauH + 0.36, -cfg.radius * 0.1);
  meadow.receiveShadow = true;
  group.add(meadow);

  const deckY = plateauH + 0.32;

  // Stylized coastal pines (skip pines that would overlap Harbor Island town slots)
  const pineCount = cfg.palms + 2;
  for (let i = 0; i < pineCount; i++) {
    const a = (i / pineCount) * Math.PI * 2 + seed * 1.3;
    const dist = cfg.radius * (0.5 + ((i * 23) % 10) * 0.024);
    const px = Math.cos(a) * dist;
    const pz = Math.sin(a) * dist;
    if (cfg.hasLighthouse) {
      const overlapsSlot = TOWN_SLOTS.some((s) => Math.hypot(px - s.x, pz - s.z) < 2.4);
      if (overlapsSlot) continue;
    }
    const pine = buildPineTree(0.8 + ((i * 17) % 10) * 0.04);
    pine.position.set(px, deckY, pz);
    group.add(pine);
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

  return group;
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
  const plankMat = toonMat(0xb88b63, { surface: 'wood' });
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

function buildCirclingSeagulls(scene, gullsList) {
  const wingMat = new THREE.MeshBasicMaterial({ color: 0xf7f4eb, side: THREE.DoubleSide });
  const bodyMat = new THREE.MeshBasicMaterial({ color: 0xe2dfd4 });

  const mainIsl = ISLANDS[0];
  const gullCount = 3;
  for (let idx = 0; idx < gullCount; idx++) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.1, 4), bodyMat);
    body.rotation.x = Math.PI / 2;
    group.add(body);

    const wingGeo = new THREE.BoxGeometry(1.05, 0.06, 0.36);
    const leftWing = new THREE.Mesh(wingGeo, wingMat);
    leftWing.position.x = 0.52;
    group.add(leftWing);

    const rightWing = new THREE.Mesh(wingGeo, wingMat);
    rightWing.position.x = -0.52;
    group.add(rightWing);

    scene.add(group);
    const t1 = arbitraryTangent(mainIsl.dir);
    const t2 = new THREE.Vector3().crossVectors(mainIsl.dir, t1).normalize();
    gullsList.push({
      group,
      leftWing,
      rightWing,
      centerDir: mainIsl.dir.clone(),
      t1,
      t2,
      radius: mainIsl.radius + 5 + idx * 2.5,
      height: 15 + idx * 1.8,
      speed: 0.36 + idx * 0.06,
      phase: idx * 2.1,
    });
  }
}

// Soft, sun-lit vapour: shaded by the real lights so each puff has a bright crown and a cool belly
function createCloudMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0xb9c8cf,
    roughness: 1.0,
    metalness: 0.0,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  });
}

function buildDriftingClouds(scene, cloudsList) {
  const cloudMat = createCloudMaterial();

  const count = 8;
  for (let i = 0; i < count; i++) {
    const group = new THREE.Group();
    const puffs = [
      { x: 0, y: 0, z: 0, r: 4.5, sx: 1.5, sy: 0.55, sz: 0.9 },
      { x: 4.2, y: -0.5, z: 0.6, r: 3.3, sx: 1.3, sy: 0.5, sz: 0.85 },
      { x: -4.4, y: -0.6, z: -0.4, r: 3.5, sx: 1.3, sy: 0.48, sz: 0.85 },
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
    uRainEnabled: { value: 1.0 },
    uPatternScale: { value: BASE_SHIP_STATS.waterPatternScale || 1.0 },
    uPatternBlend: { value: BASE_SHIP_STATS.waterPatternBlend ?? 1.0 },
    uFoamScale: { value: BASE_SHIP_STATS.waterFoamScale || 1.0 },
    uSwellBlend: { value: BASE_SHIP_STATS.waterSwellBlend ?? 1.0 },
    uFoamAmount: { value: BASE_SHIP_STATS.waterFoamAmount ?? 1.0 },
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
      boardOceanUniforms.uPatternScale.value = BASE_SHIP_STATS.waterPatternScale || 1.0;
      boardOceanUniforms.uPatternBlend.value = BASE_SHIP_STATS.waterPatternBlend ?? 1.0;
      boardOceanUniforms.uFoamScale.value = BASE_SHIP_STATS.waterFoamScale || 1.0;
      boardOceanUniforms.uSwellBlend.value = BASE_SHIP_STATS.waterSwellBlend ?? 1.0;
      boardOceanUniforms.uFoamAmount.value = BASE_SHIP_STATS.waterFoamAmount ?? 1.0;
    },
    update(time, dt, rainOn) {
      boardOceanUniforms.uTime.value = time;
      boardOceanUniforms.uRainEnabled.value = rainOn ? 1.0 : 0.0;
      boardOceanUniforms.uPatternScale.value = BASE_SHIP_STATS.waterPatternScale || 1.0;
      boardOceanUniforms.uPatternBlend.value = BASE_SHIP_STATS.waterPatternBlend ?? 1.0;
      boardOceanUniforms.uFoamScale.value = BASE_SHIP_STATS.waterFoamScale || 1.0;
      boardOceanUniforms.uSwellBlend.value = BASE_SHIP_STATS.waterSwellBlend ?? 1.0;
      boardOceanUniforms.uFoamAmount.value = BASE_SHIP_STATS.waterFoamAmount ?? 1.0;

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
