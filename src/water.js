import * as THREE from 'three';

/**
 * Physically lit stylized ocean.
 *
 * Built on MeshStandardMaterial so the water takes real shadows, sun/fire/lighthouse specular
 * and environment reflections, while the albedo keeps the game's graphic identity: drifting
 * depth pools, the Voronoi foam web, scalloped shoreline foam, cloud shadows and rain rings.
 *
 * `sphere: false` => flat board (object-space XZ plane, expects uHalfSize + uClouds[4])
 * `sphere: true`  => unit sphere scaled to the planet (expects uPlanetRadius, uCloudDirs[8],
 *                    uIslandDirs[1], uIslandRadii[1])
 */
export function createWaterMaterial({ sphere, uniforms }) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.24,
    metalness: 0.0,
    envMapIntensity: 1.0,
  });
  if (sphere) mat.defines.WATER_SPHERE = '';

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWaterPos;
        varying mat3 vWaterNM;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWaterPos = position;
        vWaterNM = normalMatrix;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WATER_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${WATER_SURFACE}`)
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = wRough;`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        normal = normalize(vWaterNM * wNormalObj);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += wEmissive;`
      );
  };
  mat.customProgramCacheKey = () => (sphere ? 'water-sphere' : 'water-board');
  return mat;
}

const WATER_PARS = /* glsl */ `
  varying vec3 vWaterPos;
  varying mat3 vWaterNM;

  uniform float uTime;
  uniform float uRainEnabled;
  uniform float uPatternScale;
  uniform vec3 uDeepColor;
  uniform vec3 uMidColor;
  uniform vec3 uShallowColor;
  uniform vec3 uMintColor;
  uniform vec3 uFoamColor;
  #ifdef WATER_SPHERE
    uniform float uPlanetRadius;
    uniform vec3 uCloudDirs[8];
    uniform vec3 uIslandDirs[20];
    uniform float uIslandRadii[20];
    uniform int uIslandCount;
  #else
    uniform float uHalfSize;
    uniform vec2 uClouds[4];
  #endif

  float wHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  vec2 wHash2(vec2 p) {
    return fract(sin(vec2(
      dot(p, vec2(127.1, 311.7)),
      dot(p, vec2(269.5, 183.3))
    )) * 43758.5453);
  }

  float wNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x),
      mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float wHash3(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float wNoise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(wHash3(i), wHash3(i + vec3(1, 0, 0)), f.x),
          mix(wHash3(i + vec3(0, 1, 0)), wHash3(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(wHash3(i + vec3(0, 0, 1)), wHash3(i + vec3(1, 0, 1)), f.x),
          mix(wHash3(i + vec3(0, 1, 1)), wHash3(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }

  // Rolling swell + chop + ripple; the time offsets slide each octave through the noise volume.
  float wWaves(vec3 q) {
    float t = uTime;
    float h = wNoise3(q * 0.15 + vec3(t * 0.10, t * 0.08, -t * 0.07));
    h += wNoise3(q * 0.36 + vec3(-t * 0.16, t * 0.11, t * 0.19)) * 0.42;
    h += wNoise3(q * 0.85 + vec3(t * 0.27, -t * 0.21, -t * 0.17)) * 0.1;
    return h;
  }

  float wVoronoiEdge(vec2 x, float time) {
    vec2 n = floor(x);
    vec2 f = fract(x);
    float md1 = 8.0;
    float md2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = wHash2(n + g);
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

  float wRainRipples(vec2 p, float scale, float speed, float time) {
    vec2 uv = p * scale;
    vec2 id = floor(uv);
    vec2 f = fract(uv);
    float ring = 0.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 cell = id + vec2(float(i), float(j));
        vec2 rnd = wHash2(cell);
        if (rnd.x > 0.58) continue;
        float phase = fract(time * speed + rnd.y * 7.31);
        vec2 center = vec2(float(i), float(j)) + 0.2 + 0.6 * wHash2(cell + 19.3);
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
`;

const WATER_SURFACE = /* glsl */ `
  #ifdef WATER_SPHERE
    vec3 wN = normalize(vWaterPos);
    vec3 wP = wN * uPlanetRadius;
    vec3 wTri = pow(abs(wN), vec3(6.0));
    wTri /= (wTri.x + wTri.y + wTri.z);
  #else
    vec3 wN = vec3(0.0, 1.0, 0.0);
    vec3 wP = vec3(vWaterPos.x, 0.0, vWaterPos.z);
  #endif

  // ---- Wave field: height + tangent-plane slope ----
  const float wEps = 0.3;
  float wH0 = wWaves(wP);
  vec3 wGrad = vec3(
    wWaves(wP + vec3(wEps, 0.0, 0.0)) - wH0,
    wWaves(wP + vec3(0.0, wEps, 0.0)) - wH0,
    wWaves(wP + vec3(0.0, 0.0, wEps)) - wH0
  ) / wEps;
  wGrad -= wN * dot(wGrad, wN);
  float wCrest = smoothstep(0.55, 1.25, wH0);

  float wNoiseScale = 1.0 / max(0.2, uPatternScale);
  float wN1 = wNoise3(wP * (0.04 * wNoiseScale) + vec3(uTime * 0.02, 0.0, -uTime * 0.016));
  float wN2 = wNoise3(wP * (0.1 * wNoiseScale) + vec3(-uTime * 0.04, uTime * 0.03, uTime * 0.05));

  // ---- Distance to the nearest shoreline ----
  #ifdef WATER_SPHERE
    float wShore = 999.0;
    for (int i = 0; i < 20; i++) {
      if (i >= uIslandCount) break;
      float dp = clamp(dot(wN, uIslandDirs[i]), -1.0, 1.0);
      wShore = min(wShore, acos(dp) * uPlanetRadius - uIslandRadii[i]);
    }
  #else
    vec2 wXZ = wP.xz;
    // Two rocky back walls (x = -half, z = -half) plus the corner harbor bastion
    float wBackCliff = min(wXZ.x + uHalfSize, wXZ.y + uHalfSize);
    float wBastion = length(wXZ - vec2(-uHalfSize + 8.0, -uHalfSize + 8.0)) - 13.5;
    float wShore = min(wBackCliff - 3.2, wBastion);
  #endif

  // ---- Body colour: deep pools, lit swell crests, shelving shallows ----
  vec3 wAlbedo = mix(uDeepColor, uMidColor, smoothstep(0.34, 0.6, wN1));
  wAlbedo = mix(wAlbedo, uMidColor * 1.18, wCrest * 0.4);

  float wBreath = sin(uTime * 1.7 + wN1 * 6.0) * 0.65;
  wAlbedo = mix(wAlbedo, uShallowColor, 1.0 - smoothstep(4.5, 13.0, wShore - wBreath));
  wAlbedo = mix(wAlbedo, uMintColor, 1.0 - smoothstep(1.6, 6.4, wShore - wBreath * 0.8));

  float wFoam = 1.0 - smoothstep(1.3, 2.5, wShore - wBreath * 0.5 - (wN2 - 0.5) * 1.5);
  float wShoreLine = abs(wShore - (4.4 + sin(uTime * 2.1 + wN2 * 5.0) * 0.5));
  wFoam = max(wFoam, (1.0 - smoothstep(0.1, 0.42, wShoreLine)) * 0.7);
  #ifndef WATER_SPHERE
    // Concentric gentle shoreline ripples lapping onto the sandy beaches
    if (wShore > 0.5 && wShore < 10.5) {
      float rippleBand = sin(wShore * 2.1 - uTime * 2.2 + wN2 * 2.5);
      float rippleMask = smoothstep(0.62, 0.94, rippleBand) * (1.0 - smoothstep(4.5, 10.5, wShore));
      wFoam = max(wFoam, rippleMask * 0.52);
    }
  #endif

  // ---- Voronoi foam web: bright crest core over a soft caustic halo ----
  float wWebTime = uTime;
  float wPatFreq = 0.095 * wNoiseScale;
  vec2 wDrift = vec2(wWebTime * 0.032, -wWebTime * 0.022);
  #ifdef WATER_SPHERE
    float wEdge =
      wVoronoiEdge((wP.yz + wGrad.yz * 1.4) * wPatFreq + wDrift, wWebTime) * wTri.x +
      wVoronoiEdge((wP.xz + wGrad.xz * 1.4) * wPatFreq + wDrift, wWebTime) * wTri.y +
      wVoronoiEdge((wP.xy + wGrad.xy * 1.4) * wPatFreq + wDrift, wWebTime) * wTri.z;
  #else
    vec2 wWarp = vec2(wN1 - 0.5, wN2 - 0.5) * 4.2 + wGrad.xz * 1.4;
    float wEdge = wVoronoiEdge((wXZ + wWarp) * wPatFreq + wDrift, wWebTime);
  #endif
  float wThick = wNoise3(wP * (0.08 * wNoiseScale) + vec3(uTime * 0.08, 0.0, uTime * 0.05));
  float wThresh = mix(0.018, 0.064, smoothstep(0.32, 0.82, wThick));
  float wAA = fwidth(wEdge) * 0.9;
  float wWebCore = 1.0 - smoothstep(wThresh * 0.55 - wAA, wThresh + wAA, wEdge);
  float wWebHalo = 1.0 - smoothstep(wThresh, wThresh + 0.12, wEdge);
  float wFoamGrain = 0.72 + 0.28 * wNoise3(wP * 2.1);

  wAlbedo = mix(wAlbedo, vec3(0.16, 0.55, 0.82), wWebHalo * wWebHalo * 0.34);
  wFoam = max(wFoam, wWebCore * 0.84 * wFoamGrain);

  // ---- Cloud shadow + rain rings directly beneath each drifting cloud ----
  float wCloud = 0.0;
  #ifdef WATER_SPHERE
    for (int i = 0; i < 8; i++) {
      float cdp = clamp(dot(wN, uCloudDirs[i]), -1.0, 1.0);
      wCloud = max(wCloud, 1.0 - smoothstep(7.5, 13.5, acos(cdp) * uPlanetRadius));
    }
  #else
    for (int i = 0; i < 4; i++) {
      wCloud = max(wCloud, 1.0 - smoothstep(8.0, 14.5, length(wXZ - uClouds[i])));
    }
  #endif
  if (uRainEnabled > 0.5 && wCloud > 0.01) {
    #ifdef WATER_SPHERE
      float wRip =
        wRainRipples(wP.yz, 0.17, 0.62, uTime) * wTri.x +
        wRainRipples(wP.xz, 0.17, 0.62, uTime) * wTri.y +
        wRainRipples(wP.xy, 0.17, 0.62, uTime) * wTri.z;
    #else
      float wRip = wRainRipples(wXZ, 0.17, 0.62, uTime);
    #endif
    wFoam = max(wFoam, wRip * wCloud * 0.85);
  }

  #ifndef WATER_SPHERE
    // Glassy cutaway lip along the two open front edges
    float wFront = min(uHalfSize - wXZ.x, uHalfSize - wXZ.y);
    wAlbedo = mix(wAlbedo, vec3(0.3, 0.68, 0.86), (1.0 - smoothstep(0.4, 2.2, wFront)) * 0.55);
    wFoam = max(wFoam, (1.0 - smoothstep(0.3, 0.6, wFront)) * 0.8);
  #endif

  wFoam = clamp(wFoam, 0.0, 1.0);
  wAlbedo = mix(wAlbedo, uFoamColor, wFoam);
  wAlbedo *= 1.0 - wCloud * 0.32;

  #ifdef WATER_SPHERE
    float wRough = mix(0.24, 0.8, wFoam);
    vec3 wNormalObj = normalize(wN - wGrad * (1.0 - wFoam * 0.75) * 0.46);
  #else
    // Glossy choppy surface on the diorama board so fire braziers cast warm reflections on the water
    float wRough = mix(0.16, 0.76, wFoam);
    vec3 wNormalObj = normalize(wN - wGrad * (1.0 - wFoam * 0.7) * 0.62);
  #endif
  // Faint self-lit caustic shimmer so the web still reads inside cast shadows
  vec3 wEmissive = vec3(0.1, 0.42, 0.6) * wWebHalo * 0.05 * (1.0 - wCloud * 0.5);

  diffuseColor.rgb = wAlbedo;
`;
