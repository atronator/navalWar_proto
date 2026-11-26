import * as THREE from 'three';
import { ARENA_RADIUS, ISLANDS } from './config.js';
import { toonMat, addInkEdges } from './toon.js';

// Shared soft radial glow texture for lamp posts, lighthouse & lanterns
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
  // Deep cozy dark-slate / charcoal-teal diorama backdrop
  scene.background = new THREE.Color(0x1b2726);
  scene.fog = null;

  // Soft warm storybook daylight + cool teal shadow fill
  const hemiLight = new THREE.HemisphereLight(0xfff4dc, 0x3b636b, 1.1);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff2d6, 1.5);
  sunLight.position.set(95, 135, 65);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 380;
  const d = 155;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  // Subtle rim backlight for crisp toon silhouettes
  const rimLight = new THREE.DirectionalLight(0x9ce3ee, 0.35);
  rimLight.position.set(-90, 60, -80);
  scene.add(rimLight);

  // Bounded Circular Diorama Ocean Disc (Voronoi foam web + raindrop ripples + sun glints + rich shore foam)
  const islandUniforms = ISLANDS.map(
    (isl) => new THREE.Vector3(isl.x, isl.z, isl.radius)
  );

  const oceanUniforms = {
    uTime: { value: 0 },
    uDeepColor: { value: new THREE.Color(0x3a93ca) },
    uMidColor: { value: new THREE.Color(0x4eaee1) },
    uShallowColor: { value: new THREE.Color(0x68d5de) },
    uMintColor: { value: new THREE.Color(0xa9f2ea) },
    uFoamColor: { value: new THREE.Color(0xf7feff) },
    uIslands: { value: islandUniforms },
    uArenaRadius: { value: ARENA_RADIUS },
  };

  const oceanGeo = new THREE.CircleGeometry(ARENA_RADIUS + 4, 112);
  oceanGeo.rotateX(-Math.PI / 2);

  const oceanMat = new THREE.ShaderMaterial({
    uniforms: oceanUniforms,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uDeepColor;
      uniform vec3 uMidColor;
      uniform vec3 uShallowColor;
      uniform vec3 uMintColor;
      uniform vec3 uFoamColor;
      uniform vec3 uIslands[4];
      uniform float uArenaRadius;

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
            if (rnd.x > 0.62) continue;

            float phase = fract(time * speed + rnd.y * 7.31);
            vec2 center = vec2(float(i), float(j)) + 0.2 + 0.6 * hash2(cell + 19.3);
            float d = length(f - center);

            float radius = mix(0.04, 0.34, phase);
            float width = mix(0.04, 0.017, phase);
            float alpha = (1.0 - smoothstep(0.45, 1.0, phase)) * smoothstep(0.0, 0.08, phase);
            float circle = 1.0 - smoothstep(width * 0.5, width, abs(d - radius));
            ring = max(ring, circle * alpha);
          }
        }
        return ring;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float r = length(p);

        // Organic domain warp
        float w1 = noise(p * 0.055 + vec2(uTime * 0.06, -uTime * 0.04));
        float w2 = noise(p * 0.11 - vec2(uTime * 0.05, uTime * 0.07));
        vec2 warp = vec2(w1 - 0.5, w2 - 0.5) * 2.2;

        // Distance to nearest island
        float minIslandDist = 999.0;
        for (int i = 0; i < 4; i++) {
          float d = length(p - uIslands[i].xy) - uIslands[i].z;
          minIslandDist = min(minIslandDist, d);
        }

        // Rich cerulean base with subtle radial depth gradient + cel depth pools
        float poolNoise = noise(p * 0.032 + vec2(uTime * 0.025, 0.0));
        float radialTint = smoothstep(20.0, uArenaRadius + 4.0, r) * 0.16;
        vec3 col = mix(uDeepColor, uMidColor, step(0.46, poolNoise));
        col *= (1.0 - radialTint);

        // Layered coastal aqua -> mint -> scalloped white shoreline foam + secondary wave line
        float waveBreath = sin(uTime * 1.7 + w1 * 6.0) * 0.78;
        if (minIslandDist < 15.5 + waveBreath) {
          col = uShallowColor;
        }
        if (minIslandDist < 7.8 + waveBreath * 0.8) {
          col = uMintColor;
        }
        // Subtle secondary white shore ripple line
        float shoreWaveLine = abs(minIslandDist - (5.1 + sin(uTime * 2.1 + w2 * 5.0) * 0.55));
        if (shoreWaveLine < 0.36) {
          col = mix(col, uFoamColor, 0.72);
        }
        // Thick scalloped shoreline foam hugging cliff/tetrapods
        if (minIslandDist < 3.0 + waveBreath * 0.6 + (w2 - 0.5) * 1.45) {
          col = uFoamColor;
        }

        // Stylized Voronoi caustic foam web (crisp white-cyan interconnected loops)
        vec2 webPos = (p + warp * 2.1) * 0.092 + vec2(uTime * 0.032, -uTime * 0.022);
        float edge = voronoiEdge(webPos, uTime);
        float thickMod = noise(p * 0.08 + vec2(uTime * 0.08, uTime * 0.05));
        float webThresh = mix(0.02, 0.082, smoothstep(0.32, 0.82, thickMod));
        float webMask = 1.0 - smoothstep(webThresh * 0.65, webThresh, edge);

        // Soft cyan caustic glow beside foam lines
        float webHalo = (1.0 - smoothstep(webThresh, webThresh + 0.06, edge)) * 0.34;
        col = mix(col, vec3(0.75, 0.95, 1.0), webHalo);
        col = mix(col, uFoamColor, webMask * 0.86);

        // Subtle sunlit water glints
        float glintNoise = noise(p * 0.42 + vec2(uTime * 0.45, -uTime * 0.32));
        float glintNoise2 = noise(p * 0.68 - vec2(uTime * 0.38, uTime * 0.51));
        float sparkle = smoothstep(0.79, 0.92, glintNoise * glintNoise2 * 1.65);
        col = mix(col, vec3(1.0, 0.99, 0.9), sparkle * 0.55);

        // Animated expanding raindrop ripple rings
        float rip1 = rainRipples(p, 0.16, 0.62, uTime);
        float rip2 = rainRipples(p + vec2(17.4, 9.2), 0.24, 0.78, uTime + 1.7);
        float ripples = max(rip1 * 0.85, rip2 * 0.7);
        col = mix(col, uFoamColor, ripples * 0.82);

        // Crisp sky-cyan diorama disc bevel rim & dark navy outer ink border
        float edgeDist = uArenaRadius + 4.0 - r;
        if (edgeDist < 2.8) {
          col = mix(col, vec3(0.68, 0.92, 0.98), 0.62);
        }
        if (edgeDist < 0.85) {
          col = vec3(0.14, 0.35, 0.5);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.receiveShadow = true;
  scene.add(oceanMesh);

  // Thick Multi-Strata Cutaway Diorama Ocean Base (darker blue geological water layers)
  const rimR = ARENA_RADIUS + 4.0;
  const strata = [
    { h: 2.6, y: -1.31, rTop: rimR, rBot: rimR - 0.15, color: 0x2d80b0 },
    { h: 3.4, y: -4.3, rTop: rimR - 0.15, rBot: rimR - 0.55, color: 0x21638c },
    { h: 3.8, y: -7.9, rTop: rimR - 0.55, rBot: rimR - 1.35, color: 0x164462 },
  ];
  for (const st of strata) {
    const geo = new THREE.CylinderGeometry(st.rTop, st.rBot, st.h, 112, 1, true);
    const mesh = new THREE.Mesh(geo, toonMat(st.color));
    mesh.position.y = st.y;
    scene.add(mesh);
  }

  // Soft diorama drop-shadow disc cast onto the dark background void
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const sCtx = shadowCanvas.getContext('2d');
  const sGrad = sCtx.createRadialGradient(128, 128, 70, 128, 128, 128);
  sGrad.addColorStop(0, 'rgba(6, 12, 14, 0.72)');
  sGrad.addColorStop(0.75, 'rgba(6, 12, 14, 0.45)');
  sGrad.addColorStop(1, 'rgba(6, 12, 14, 0.0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 256, 256);
  const shadowDisc = new THREE.Mesh(
    new THREE.PlaneGeometry((rimR + 28) * 2, (rimR + 28) * 2),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(shadowCanvas),
      transparent: true,
      depthWrite: false,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = -10.2;
  scene.add(shadowDisc);

  // Build cozy coastal harbor islands with cliffs, tetrapods, cottages, fences, lamp posts, rowboats & lighthouse
  const islandGroup = new THREE.Group();
  const animated = {
    lighthouseBeams: [],
    rowboats: [],
    gulls: [],
    clouds: [],
  };

  ISLANDS.forEach((isl, idx) => {
    islandGroup.add(buildHarborIsland(isl, idx, animated));
  });
  scene.add(islandGroup);

  // Circling coastal seagulls above the main harbor islands
  buildCirclingSeagulls(scene, animated.gulls);

  // Soft stylized clouds drifting gently around the diorama outer rim
  buildDriftingClouds(scene, animated.clouds);

  // Illustrated vertical rain streaks
  const rainSystem = createIllustratedRain(scene);

  return {
    update(time, dt, focusPos) {
      oceanUniforms.uTime.value = time;
      rainSystem.update(dt, focusPos);

      // Sweep lighthouse volumetric beam
      for (const beam of animated.lighthouseBeams) {
        beam.rotation.y = time * 0.42;
      }

      // Gently bob moored wooden rowboats
      for (const boat of animated.rowboats) {
        boat.mesh.position.y = boat.baseY + Math.sin(time * 2.3 + boat.phase) * 0.14;
        boat.mesh.rotation.z = Math.sin(time * 1.8 + boat.phase) * 0.055;
      }

      // Circling seagulls with gentle wing flaps
      for (const g of animated.gulls) {
        const a = time * g.speed + g.phase;
        g.group.position.set(
          g.cx + Math.cos(a) * g.radius,
          g.height + Math.sin(time * 1.9 + g.phase) * 0.7,
          g.cz + Math.sin(a) * g.radius
        );
        g.group.rotation.y = -a;
        const flap = Math.sin(time * 7.5 + g.phase) * 0.36;
        g.leftWing.rotation.z = flap;
        g.rightWing.rotation.z = -flap;
      }

      // Slowly drift diorama edge clouds
      for (const c of animated.clouds) {
        c.angle += dt * c.speed;
        c.group.position.set(
          Math.cos(c.angle) * c.dist,
          c.height + Math.sin(time * 0.5 + c.phase) * 0.8,
          Math.sin(c.angle) * c.dist
        );
        c.group.rotation.y = -c.angle + Math.PI * 0.5;
      }
    },
  };
}

function buildHarborIsland(cfg, seed, animated) {
  const group = new THREE.Group();
  group.position.set(cfg.x, 0, cfg.z);

  const cliffMat = toonMat(0x88877d);
  const darkCliffMat = toonMat(0x6e6f68);
  const sandMat = toonMat(0xe8daba);
  const grassMat = toonMat(0x94b384);

  // Flat-topped rocky diorama cliff base
  const plateauH = Math.min(4.6, cfg.height * 0.34);
  const baseCliff = new THREE.Mesh(
    new THREE.CylinderGeometry(cfg.radius * 0.93, cfg.radius * 1.04, plateauH, 14),
    cliffMat
  );
  baseCliff.position.y = plateauH * 0.45;
  baseCliff.castShadow = true;
  baseCliff.receiveShadow = true;
  addInkEdges(baseCliff, 26);
  group.add(baseCliff);

  // Chunkier rocky outcrops around cliff skirt
  const rockCount = 7;
  for (let i = 0; i < rockCount; i++) {
    const a = (i / rockCount) * Math.PI * 2 + seed * 0.9;
    const dist = cfg.radius * (0.92 + (i % 2) * 0.08);
    const rSize = 1.6 + ((i * 13) % 7) * 0.25;
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(rSize, 0),
      i % 2 === 0 ? cliffMat : darkCliffMat
    );
    rock.scale.set(1.2, 0.72, 1.0);
    rock.position.set(Math.cos(a) * dist, 0.7, Math.sin(a) * dist);
    rock.rotation.set(i * 0.5, a, i * 0.3);
    rock.castShadow = true;
    addInkEdges(rock, 28);
    group.add(rock);
  }

  // Concrete Tetrapod Breakwater Stones clustered along the shoreline!
  const toCenter = Math.atan2(-cfg.x, -cfg.z);
  const tetraMat = toonMat(0xbdb8ab);
  const tetraClusters = cfg.hasLighthouse ? 2 : 1;
  for (let c = 0; c < tetraClusters; c++) {
    const baseAngle = toCenter + (c === 0 ? 0.65 : -0.78);
    for (let t = 0; t < 4; t++) {
      const a = baseAngle + (t - 1.5) * 0.16;
      const dist = cfg.radius * 1.06 + (t % 2) * 0.9;
      const tetra = buildTetrapod(tetraMat);
      tetra.position.set(Math.sin(a) * dist, 0.65, Math.cos(a) * dist);
      tetra.rotation.set((t * 0.7) % 1.2, a + t * 0.9, (t * 0.4) % 0.8);
      group.add(tetra);
    }
  }

  // Warm cream-sand harbor plateau cap
  const topCap = new THREE.Mesh(
    new THREE.CylinderGeometry(cfg.radius * 0.9, cfg.radius * 0.93, 0.75, 14),
    sandMat
  );
  topCap.position.y = plateauH * 0.95;
  topCap.receiveShadow = true;
  addInkEdges(topCap, 32);
  group.add(topCap);

  // Soft grassy meadow patch
  const meadow = new THREE.Mesh(
    new THREE.CylinderGeometry(cfg.radius * 0.56, cfg.radius * 0.62, 0.35, 11),
    grassMat
  );
  meadow.position.set(-cfg.radius * 0.12, plateauH + 0.38, -cfg.radius * 0.1);
  meadow.receiveShadow = true;
  group.add(meadow);

  const deckY = plateauH + 0.35;

  // Stylized coastal pines
  const pineCount = cfg.palms + 2;
  for (let i = 0; i < pineCount; i++) {
    const a = (i / pineCount) * Math.PI * 2 + seed * 1.3;
    const dist = cfg.radius * (0.52 + ((i * 23) % 10) * 0.025);
    const pine = buildPineTree(0.85 + ((i * 17) % 10) * 0.045);
    pine.position.set(Math.cos(a) * dist, deckY, Math.sin(a) * dist);
    group.add(pine);
  }

  // Wooden coastal fence segments & glowing harbor lamp posts along cliff rim
  for (let f = 0; f < 3; f++) {
    const a = toCenter + (f - 1) * 0.48 + 0.28;
    const fence = buildWoodenFence(4.2);
    fence.position.set(Math.sin(a) * cfg.radius * 0.8, deckY, Math.cos(a) * cfg.radius * 0.8);
    fence.rotation.y = a;
    group.add(fence);
  }

  const lampAngle1 = toCenter + 0.22;
  const lamp1 = buildHarborLamp();
  lamp1.position.set(
    Math.sin(lampAngle1) * cfg.radius * 0.76,
    deckY,
    Math.cos(lampAngle1) * cfg.radius * 0.76
  );
  group.add(lamp1);

  // Harbor cottages, piers, rowboats, barrels & red-and-white striped lighthouse
  if (cfg.hasLighthouse) {
    const { mesh: lh, beamPivot } = buildHarborLighthouse();
    lh.position.set(cfg.radius * 0.34, deckY, cfg.radius * 0.24);
    group.add(lh);
    animated.lighthouseBeams.push(beamPivot);

    const lamp2 = buildHarborLamp();
    lamp2.position.set(-cfg.radius * 0.28, deckY, cfg.radius * 0.38);
    group.add(lamp2);

    const cottages = [
      { x: -7.5, z: -6.5, rot: 0.45, roof: 0xc45f46, scale: 1.15 },
      { x: -1.5, z: -9.5, rot: 0.42, roof: 0xc97352, scale: 1.0 },
      { x: 4.5, z: -5.2, rot: 0.5, roof: 0x4b7683, scale: 0.95 },
      { x: -2.2, z: 2.5, rot: 0.48, roof: 0xc45f46, scale: 1.05 },
    ];
    for (const c of cottages) {
      const house = buildCottage(c.roof, c.scale);
      house.position.set(c.x, deckY, c.z);
      house.rotation.y = c.rot;
      group.add(house);
    }

    // Wooden pier jutting out toward open ocean + moored rowboats
    const pier = buildWoodenPier(12.0, animated.rowboats, seed);
    pier.rotation.y = toCenter;
    pier.position.set(
      Math.sin(toCenter) * (cfg.radius * 0.85),
      1.35,
      Math.cos(toCenter) * (cfg.radius * 0.85)
    );
    group.add(pier);
  } else {
    const house1 = buildCottage(seed % 2 === 0 ? 0xc45f46 : 0x4b7683, 0.95);
    house1.position.set(-2.2, deckY, -1.8);
    house1.rotation.y = seed * 0.8;
    group.add(house1);

    if (cfg.radius >= 16) {
      const house2 = buildCottage(0x4b7683, 0.82);
      house2.position.set(4.2, deckY, 2.5);
      house2.rotation.y = seed * 0.8 + 0.3;
      group.add(house2);
    }

    const pier = buildWoodenPier(8.0, animated.rowboats, seed);
    pier.rotation.y = toCenter;
    pier.position.set(
      Math.sin(toCenter) * (cfg.radius * 0.82),
      1.3,
      Math.cos(toCenter) * (cfg.radius * 0.82)
    );
    group.add(pier);
  }

  return group;
}

function buildTetrapod(mat) {
  const g = new THREE.Group();
  const legGeo = new THREE.CylinderGeometry(0.28, 0.46, 1.55, 6);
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
    leg.position.copy(d).multiplyScalar(0.58);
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
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.15, 0.22), woodMat);
    post.position.set(x, 0.57, 0);
    addInkEdges(post);
    g.add(post);
  }
  const railTop = new THREE.Mesh(new THREE.BoxGeometry(width + 0.2, 0.16, 0.14), woodMat);
  railTop.position.set(0, 0.92, 0);
  g.add(railTop);
  const railMid = railTop.clone();
  railMid.position.y = 0.48;
  g.add(railMid);
  return g;
}

function buildHarborLamp() {
  const g = new THREE.Group();
  const poleMat = toonMat(0x2d3a3c);
  const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffe49e });

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 3.2, 6), poleMat);
  pole.position.y = 1.6;
  pole.castShadow = true;
  g.add(pole);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.42), lanternMat);
  head.position.y = 3.35;
  g.add(head);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.3, 4), poleMat);
  cap.position.y = 3.74;
  g.add(cap);

  // Warm soft glow halo sprite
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
  halo.scale.set(3.2, 3.2, 1);
  halo.position.y = 3.35;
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

  // Pitched gable roof
  const roofGeo = new THREE.CylinderGeometry(0.05, 3.45, 2.2, 4);
  roofGeo.rotateY(Math.PI / 4);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.scale.set(1.06, 1.0, 0.92);
  roof.position.y = 4.05;
  roof.castShadow = true;
  addInkEdges(roof);
  g.add(roof);

  // Chimney
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.5, 0.75), toonMat(0xb6a997));
  chimney.position.set(1.1, 4.5, -0.5);
  addInkEdges(chimney);
  g.add(chimney);

  // Door
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.55, 0.12), woodMat);
  door.position.set(-0.95, 0.82, 1.82);
  g.add(door);

  // Warm glowing cottage windows (front & side)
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

  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.55, 2.8), hullMat);
  hull.castShadow = true;
  addInkEdges(hull);
  g.add(hull);

  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.12, 0.45), seatMat);
  seat.position.set(0, 0.22, 0);
  g.add(seat);

  return g;
}

function buildWoodenPier(length, rowboatsList, seed) {
  const g = new THREE.Group();
  const plankMat = toonMat(0xb88b63);
  const postMat = toonMat(0x7c593c);
  const crateMat = toonMat(0xcfa172);
  const barrelMat = toonMat(0x8c5b37);

  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.42, length), plankMat);
  deck.position.set(0, 0, length * 0.45);
  deck.castShadow = true;
  deck.receiveShadow = true;
  addInkEdges(deck);
  g.add(deck);

  const pairs = Math.max(2, Math.floor(length / 3.4));
  for (let i = 0; i <= pairs; i++) {
    const z = (i / pairs) * length * 0.9;
    for (const side of [-1.45, 1.45]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 3.2, 6), postMat);
      post.position.set(side, -0.8, z);
      addInkEdges(post, 35);
      g.add(post);
    }
  }

  // Harbor barrels & crates on the pier
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), crateMat);
  crate.position.set(-0.85, 0.66, length * 0.72);
  addInkEdges(crate);
  g.add(crate);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.92, 8), barrelMat);
  barrel.position.set(0.82, 0.66, length * 0.56);
  addInkEdges(barrel, 35);
  g.add(barrel);

  // Tiny moored wooden rowboat bobbing beside the pier
  const boat = buildRowboat();
  boat.position.set(2.85, -1.05, length * 0.58);
  boat.rotation.y = 0.22;
  g.add(boat);
  rowboatsList.push({ mesh: boat, baseY: -1.05, phase: seed * 1.9 });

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

  // Octagonal stone base
  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3.2, 1.4, 8), stoneMat);
  base.position.y = 0.7;
  addInkEdges(base);
  g.add(base);

  // Red & cream striped tower segments
  const bands = [
    { y: 2.2, rTop: 2.15, rBot: 2.38, h: 1.8, mat: creamMat },
    { y: 4.0, rTop: 1.92, rBot: 2.15, h: 1.8, mat: redMat },
    { y: 5.8, rTop: 1.7, rBot: 1.92, h: 1.8, mat: creamMat },
    { y: 7.6, rTop: 1.48, rBot: 1.7, h: 1.8, mat: redMat },
    { y: 9.2, rTop: 1.32, rBot: 1.48, h: 1.4, mat: creamMat },
  ];
  for (const b of bands) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(b.rTop, b.rBot, b.h, 10), b.mat);
    seg.position.y = b.y;
    seg.castShadow = true;
    addInkEdges(seg, 35);
    g.add(seg);
  }

  // Gallery platform
  const gallery = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 1.75, 0.55, 10), darkMat);
  gallery.position.y = 10.15;
  addInkEdges(gallery);
  g.add(gallery);

  // Warm glowing lantern room + soft glow halo
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 1.65, 8), glowMat);
  lantern.position.y = 11.2;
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
  lanternGlow.scale.set(7.5, 7.5, 1);
  lanternGlow.position.y = 11.2;
  g.add(lanternGlow);

  // Sweeping Volumetric Lighthouse Beam Cone
  const beamPivot = new THREE.Group();
  beamPivot.position.y = 11.2;
  const beamGeo = new THREE.ConeGeometry(5.6, 36, 14, 1, true);
  beamGeo.translate(0, -18, 0);
  beamGeo.rotateX(Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe8a3,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beam1 = new THREE.Mesh(beamGeo, beamMat);
  beamPivot.add(beam1);
  const beam2 = new THREE.Mesh(beamGeo, beamMat);
  beam2.rotation.y = Math.PI;
  beamPivot.add(beam2);
  g.add(beamPivot);

  // Terracotta dome roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.55, 1.8, 10), redMat);
  roof.position.y = 12.85;
  roof.castShadow = true;
  addInkEdges(roof, 35);
  g.add(roof);

  return { mesh: g, beamPivot };
}

function buildCirclingSeagulls(scene, gullsList) {
  const wingMat = new THREE.MeshBasicMaterial({ color: 0xf7f4eb, side: THREE.DoubleSide });
  const bodyMat = new THREE.MeshBasicMaterial({ color: 0xe2dfd4 });

  const centers = [
    { x: ISLANDS[0].x, z: ISLANDS[0].z, r: 24, h: 17 },
    { x: ISLANDS[0].x, z: ISLANDS[0].z, r: 19, h: 20 },
    { x: ISLANDS[1].x, z: ISLANDS[1].z, r: 18, h: 15 },
    { x: ISLANDS[2].x, z: ISLANDS[2].z, r: 16, h: 14 },
  ];

  centers.forEach((c, idx) => {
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
    gullsList.push({
      group,
      leftWing,
      rightWing,
      cx: c.x,
      cz: c.z,
      radius: c.r,
      height: c.h,
      speed: 0.38 + idx * 0.06,
      phase: idx * 1.7,
    });
  });
}

function buildDriftingClouds(scene, cloudsList) {
  const cloudMat = new THREE.MeshBasicMaterial({
    color: 0xdceae8,
    transparent: true,
    opacity: 0.32,
  });

  const count = 6;
  for (let i = 0; i < count; i++) {
    const group = new THREE.Group();
    const puffs = [
      { x: 0, y: 0, z: 0, r: 5.5, sx: 1.5, sy: 0.55, sz: 0.9 },
      { x: 5.2, y: -0.6, z: 0.8, r: 4.0, sx: 1.3, sy: 0.5, sz: 0.85 },
      { x: -5.4, y: -0.7, z: -0.5, r: 4.2, sx: 1.3, sy: 0.48, sz: 0.85 },
    ];
    for (const p of puffs) {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(p.r, 1), cloudMat);
      m.position.set(p.x, p.y, p.z);
      m.scale.set(p.sx, p.sy, p.sz);
      group.add(m);
    }
    scene.add(group);
    cloudsList.push({
      group,
      angle: (i / count) * Math.PI * 2 + 0.4,
      dist: ARENA_RADIUS + 24 + (i % 2) * 14,
      height: 22 + (i % 3) * 6,
      speed: 0.012 + (i % 3) * 0.004,
      phase: i * 1.4,
    });
  }
}

function createIllustratedRain(scene) {
  const dropCount = 180;
  const positions = new Float32Array(dropCount * 2 * 3);
  const drops = [];
  const spread = 135;

  for (let i = 0; i < dropCount; i++) {
    drops.push({
      x: (Math.random() - 0.5) * spread,
      y: Math.random() * 55,
      z: (Math.random() - 0.5) * spread,
      speed: 26 + Math.random() * 14,
      len: 2.2 + Math.random() * 1.8,
    });
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({
    color: 0xf4fbff,
    transparent: true,
    opacity: 0.32,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  scene.add(lines);

  return {
    update(dt, focusPos) {
      const fx = focusPos ? focusPos.x : 0;
      const fz = focusPos ? focusPos.z : 0;
      const posAttr = geo.attributes.position.array;

      for (let i = 0; i < dropCount; i++) {
        const d = drops[i];
        d.y -= d.speed * dt;
        d.x -= d.speed * 0.06 * dt;

        if (d.y < 0) {
          d.y = 48 + Math.random() * 12;
          d.x = fx + (Math.random() - 0.5) * spread;
          d.z = fz + (Math.random() - 0.5) * spread;
        }
        if (Math.abs(d.x - fx) > spread * 0.55) {
          d.x = fx + (Math.random() - 0.5) * spread;
        }
        if (Math.abs(d.z - fz) > spread * 0.55) {
          d.z = fz + (Math.random() - 0.5) * spread;
        }

        const idx = i * 6;
        posAttr[idx] = d.x;
        posAttr[idx + 1] = d.y;
        posAttr[idx + 2] = d.z;
        posAttr[idx + 3] = d.x + d.len * 0.06;
        posAttr[idx + 4] = d.y + d.len;
        posAttr[idx + 5] = d.z;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}
