import * as THREE from 'three';
import { BASE_SHIP_STATS, ISLANDS } from './config.js';
import { getPlanetRadius, arbitraryTangent } from './planet.js';
import { toonMat, addInkEdges } from './toon.js';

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

export function createEnvironment(scene) {
  // Deep starry dark-slate backdrop matching tiny-planet diorama aesthetic
  scene.background = new THREE.Color(0x131f20);
  scene.fog = null;

  // Ambient + sunlit directional light + cool rim light so both hemispheres remain cozy & legible
  const hemiLight = new THREE.HemisphereLight(0xfff4dc, 0x3b636b, 1.2);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff2d6, 1.45);
  sunLight.position.set(140, 185, 110);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 520;
  const d = 155;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  const fillLight = new THREE.DirectionalLight(0x88d4e6, 0.55);
  fillLight.position.set(-140, -110, -120);
  scene.add(fillLight);

  // Starfield scattered far around the ocean planet
  buildStarfield(scene);

  // ---- Spherical Ocean Planet with Triplanar Voronoi Foam Web & Localized Cloud Rain Ripples ----
  const islandDirs = ISLANDS.map((isl) => isl.dir.clone());
  const islandRadii = ISLANDS.map((isl) => isl.radius);
  const cloudDirUniforms = Array.from({ length: 8 }, () => new THREE.Vector3(0, 1, 0));

  const R = getPlanetRadius();
  const oceanUniforms = {
    uTime: { value: 0 },
    uPlanetRadius: { value: R },
    uRainEnabled: { value: BASE_SHIP_STATS.rainEnabled ? 1.0 : 0.0 },
    uCloudDirs: { value: cloudDirUniforms },
    uDeepColor: { value: new THREE.Color(0x3a93ca) },
    uMidColor: { value: new THREE.Color(0x4eaee1) },
    uShallowColor: { value: new THREE.Color(0x68d5de) },
    uMintColor: { value: new THREE.Color(0xa9f2ea) },
    uFoamColor: { value: new THREE.Color(0xf7feff) },
    uIslandDirs: { value: islandDirs },
    uIslandRadii: { value: islandRadii },
    uLightDir: { value: new THREE.Vector3(140, 185, 110).normalize() },
  };

  // Unit sphere scaled live to R
  const oceanGeo = new THREE.SphereGeometry(1, 96, 64);
  const oceanMat = new THREE.ShaderMaterial({
    uniforms: oceanUniforms,
    vertexShader: `
      varying vec3 vNormalDir;
      varying vec3 vWorldPos;
      void main() {
        vNormalDir = normalize(position);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uPlanetRadius;
      uniform float uRainEnabled;
      uniform vec3 uCloudDirs[8];
      uniform vec3 uDeepColor;
      uniform vec3 uMidColor;
      uniform vec3 uShallowColor;
      uniform vec3 uMintColor;
      uniform vec3 uFoamColor;
      uniform vec3 uIslandDirs[1];
      uniform float uIslandRadii[1];
      uniform vec3 uLightDir;

      varying vec3 vNormalDir;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      vec2 hash2(vec2 p) {
        return fract(sin(vec2(
          dot(p, vec2(127.1, 311.7)),
          dot(p, vec2(269.5, 183.3))
        )) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float voronoiEdge(vec2 x, float time) {
        vec2 n = floor(x);
        vec2 f = fract(x);

        float md1 = 8.0;
        float md2 = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = hash2(n + g);
            o = 0.5 + 0.42 * sin(time * 0.62 + 6.2831 * o);
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < md1) {
              md2 = md1;
              md1 = d;
            } else if (d < md2) {
              md2 = d;
            }
          }
        }
        return sqrt(md2) - sqrt(md1);
      }

      float rainRipples(vec2 p, float scale, float speed, float time) {
        vec2 uv = p * scale;
        vec2 id = floor(uv);
        vec2 f = fract(uv);

        float ring = 0.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 cell = id + vec2(float(i), float(j));
            vec2 rnd = hash2(cell);
            if (rnd.x > 0.58) continue;

            float phase = fract(time * speed + rnd.y * 7.31);
            vec2 center = vec2(float(i), float(j)) + 0.2 + 0.6 * hash2(cell + 19.3);
            float d = length(f - center);

            float radius = mix(0.04, 0.34, phase);
            float width = mix(0.042, 0.018, phase);
            float alpha = (1.0 - smoothstep(0.45, 1.0, phase)) * smoothstep(0.0, 0.08, phase);
            float circle = 1.0 - smoothstep(width * 0.5, width, abs(d - radius));
            ring = max(ring, circle * alpha);
          }
        }
        return ring;
      }

      // Triplanar sampling so there is zero stretching or pinching at poles!
      float sampleVoronoiWeb(vec3 pos, vec3 w, float time, out float haloOut) {
        vec2 pXY = pos.xy * 0.095 + vec2(time * 0.03, -time * 0.02);
        vec2 pXZ = pos.xz * 0.095 + vec2(time * 0.03, -time * 0.02);
        vec2 pYZ = pos.yz * 0.095 + vec2(time * 0.03, -time * 0.02);

        float eXY = voronoiEdge(pXY, time);
        float eXZ = voronoiEdge(pXZ, time);
        float eYZ = voronoiEdge(pYZ, time);

        float edge = eYZ * w.x + eXZ * w.y + eXY * w.z;

        float modN = noise(pos.xz * 0.08 + pos.xy * 0.05 + vec2(time * 0.07));
        float thresh = mix(0.028, 0.085, smoothstep(0.3, 0.82, modN));
        haloOut = (1.0 - smoothstep(thresh, thresh + 0.065, edge)) * 0.34;
        return 1.0 - smoothstep(thresh * 0.62, thresh, edge);
      }

      float sampleRipples(vec3 pos, vec3 w, float time) {
        float rXY = rainRipples(pos.xy, 0.17, 0.62, time);
        float rXZ = rainRipples(pos.xz, 0.17, 0.62, time);
        float rYZ = rainRipples(pos.yz, 0.17, 0.62, time);
        return rYZ * w.x + rXZ * w.y + rXY * w.z;
      }

      void main() {
        vec3 N = normalize(vNormalDir);
        vec3 sPos = N * uPlanetRadius;

        // Sharp triplanar blend weights
        vec3 w = pow(abs(N), vec3(6.0));
        w /= (w.x + w.y + w.z);

        // Organic noise for pools & wave breathing
        float n1 = noise(sPos.xz * 0.038 + sPos.xy * 0.025 + vec2(uTime * 0.025, -uTime * 0.02));
        float n2 = noise(sPos.yz * 0.09 - sPos.xz * 0.06 + vec2(-uTime * 0.04, uTime * 0.05));

        // Great-circle arc distance to nearest island shoreline
        float minIslandDist = 999.0;
        for (int i = 0; i < 1; i++) {
          float dp = clamp(dot(N, uIslandDirs[i]), -1.0, 1.0);
          float arcDist = acos(dp) * uPlanetRadius - uIslandRadii[i];
          minIslandDist = min(minIslandDist, arcDist);
        }

        // Cel-shaded cerulean base with soft 2-step planet sunlight shading
        float sunDot = dot(N, uLightDir);
        float shade = mix(0.78, 1.06, smoothstep(-0.35, 0.45, sunDot));
        vec3 col = mix(uDeepColor, uMidColor, step(0.47, n1)) * shade;

        // Layered coastal aqua -> mint -> scalloped white shoreline foam
        float waveBreath = sin(uTime * 1.7 + n1 * 6.0) * 0.72;
        if (minIslandDist < 13.0 + waveBreath) {
          col = uShallowColor * mix(0.86, 1.04, smoothstep(-0.35, 0.45, sunDot));
        }
        if (minIslandDist < 6.4 + waveBreath * 0.8) {
          col = uMintColor * mix(0.9, 1.02, smoothstep(-0.35, 0.45, sunDot));
        }
        float shoreWaveLine = abs(minIslandDist - (4.2 + sin(uTime * 2.1 + n2 * 5.0) * 0.5));
        if (shoreWaveLine < 0.34) {
          col = mix(col, uFoamColor, 0.72);
        }
        if (minIslandDist < 2.4 + waveBreath * 0.55 + (n2 - 0.5) * 1.3) {
          col = uFoamColor;
        }

        // Voronoi caustic foam web (triplanar)
        float webHalo = 0.0;
        float webMask = sampleVoronoiWeb(sPos, w, uTime, webHalo);
        col = mix(col, vec3(0.75, 0.95, 1.0), webHalo);
        col = mix(col, uFoamColor, webMask * 0.84);

        // Subtle sunlit water glints
        float g1 = noise(sPos.xz * 0.38 + sPos.xy * 0.28 + vec2(uTime * 0.42, -uTime * 0.3));
        float g2 = noise(sPos.yz * 0.55 - sPos.xz * 0.32 + vec2(-uTime * 0.35, uTime * 0.48));
        float sparkle = smoothstep(0.8, 0.93, g1 * g2 * 1.68);
        col = mix(col, vec3(1.0, 0.99, 0.9), sparkle * 0.5);

        // Localized cloud shadow & raindrop ripple mask directly under orbiting clouds
        float cloudMask = 0.0;
        for (int i = 0; i < 8; i++) {
          float cdp = clamp(dot(N, uCloudDirs[i]), -1.0, 1.0);
          float cArc = acos(cdp) * uPlanetRadius;
          float m = 1.0 - smoothstep(7.5, 13.5, cArc);
          cloudMask = max(cloudMask, m);
        }

        // Subtle cool cloud shadow over the ocean beneath each cloud
        col *= (1.0 - cloudMask * 0.13);

        // Raindrop ripple rings ONLY under clouds when rain is enabled
        if (uRainEnabled > 0.5 && cloudMask > 0.01) {
          float ripples = sampleRipples(sPos, w, uTime);
          col = mix(col, uFoamColor, ripples * cloudMask * 0.88);
        }

        // Cozy atmospheric Fresnel cyan rim around the ocean planet horizon
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(N, viewDir), 0.0), 3.2);
        col = mix(col, vec3(0.62, 0.92, 0.97), fresnel * 0.46);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.scale.setScalar(R);
  oceanMesh.receiveShadow = true;
  scene.add(oceanMesh);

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
  scene.add(atmoMesh);

  // ---- Harbor Islands Placed Around the Sphere ----
  const islandEntries = [];
  const animated = {
    lighthouseBeams: [],
    rowboats: [],
    gulls: [],
    clouds: [],
  };

  const UP_Y = new THREE.Vector3(0, 1, 0);
  ISLANDS.forEach((isl, idx) => {
    const mesh = buildHarborIsland(isl, idx, animated);
    const quat = new THREE.Quaternion().setFromUnitVectors(UP_Y, isl.dir);
    mesh.quaternion.copy(quat);
    mesh.position.copy(isl.dir).multiplyScalar(R - 1.35);
    scene.add(mesh);
    islandEntries.push({ cfg: isl, mesh });
  });

  // Circling seagulls orbiting around islands on the sphere
  buildCirclingSeagulls(scene, animated.gulls);

  // Drifting stylized clouds orbiting high around the ocean planet
  buildDriftingClouds(scene, animated.clouds);

  // Localized radial rain streaks falling ONLY underneath each drifting cloud
  const rainSystem = createCloudRain(scene, animated.clouds);

  function updateWorldScale() {
    const newR = getPlanetRadius();
    oceanMesh.scale.setScalar(newR);
    atmoMesh.scale.setScalar(newR);
    oceanUniforms.uPlanetRadius.value = newR;

    for (const entry of islandEntries) {
      entry.mesh.position.copy(entry.cfg.dir).multiplyScalar(newR - 1.35);
    }
  }

  return {
    updateWorldScale,
    update(time, dt) {
      const curR = getPlanetRadius();
      const rainOn = Boolean(BASE_SHIP_STATS.rainEnabled);
      oceanUniforms.uTime.value = time;
      oceanUniforms.uRainEnabled.value = rainOn ? 1.0 : 0.0;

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
    },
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

  const cliffMat = toonMat(0x88877d);
  const darkCliffMat = toonMat(0x6e6f68);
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
  const tetraMat = toonMat(0xbdb8ab);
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

  // Stylized coastal pines
  const pineCount = cfg.palms + 2;
  for (let i = 0; i < pineCount; i++) {
    const a = (i / pineCount) * Math.PI * 2 + seed * 1.3;
    const dist = cfg.radius * (0.5 + ((i * 23) % 10) * 0.024);
    const pine = buildPineTree(0.8 + ((i * 17) % 10) * 0.04);
    pine.position.set(Math.cos(a) * dist, deckY, Math.sin(a) * dist);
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

    const cottages = [
      { x: -5.2, z: -4.2, rot: 0.45, roof: 0xc45f46, scale: 0.95 },
      { x: 0.5, z: -6.2, rot: 0.42, roof: 0xc97352, scale: 0.88 },
      { x: 3.4, z: -2.4, rot: 0.5, roof: 0x4b7683, scale: 0.84 },
    ];
    for (const c of cottages) {
      const house = buildCottage(c.roof, c.scale);
      house.position.set(c.x, deckY, c.z);
      house.rotation.y = c.rot;
      group.add(house);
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
  const woodMat = toonMat(0x9b7251);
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
  const poleMat = toonMat(0x2d3a3c);
  const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffe49e });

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
  const warmWinMat = new THREE.MeshBasicMaterial({ color: 0xffdf8c });
  const frameMat = toonMat(0x3a5966);
  const woodMat = toonMat(0x9b7251);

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
  const hullMat = toonMat(0xa8764c);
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
  const plankMat = toonMat(0xb88b63);
  const postMat = toonMat(0x7c593c);
  const crateMat = toonMat(0xcfa172);
  const barrelMat = toonMat(0x8c5b37);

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
  const trunkMat = toonMat(0x7d5a3e);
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
  const stoneMat = toonMat(0x7b8280);
  const darkMat = toonMat(0x2d3a3c);
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffe8a3 });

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

  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.5, 8), glowMat);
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
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe8a3,
    transparent: true,
    opacity: 0.15,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  beamPivot.add(new THREE.Mesh(beamGeo, beamMat));
  const beam2 = new THREE.Mesh(beamGeo, beamMat);
  beam2.rotation.y = Math.PI;
  beamPivot.add(beam2);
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

function buildDriftingClouds(scene, cloudsList) {
  const cloudMat = new THREE.MeshBasicMaterial({
    color: 0xdceae8,
    transparent: true,
    opacity: 0.35,
  });

  const count = 8;
  for (let i = 0; i < count; i++) {
    const group = new THREE.Group();
    const puffs = [
      { x: 0, y: 0, z: 0, r: 4.5, sx: 1.5, sy: 0.55, sz: 0.9 },
      { x: 4.2, y: -0.5, z: 0.6, r: 3.3, sx: 1.3, sy: 0.5, sz: 0.85 },
      { x: -4.4, y: -0.6, z: -0.4, r: 3.5, sx: 1.3, sy: 0.48, sz: 0.85 },
    ];
    for (const p of puffs) {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(p.r, 1), cloudMat);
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
