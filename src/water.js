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
    roughness: 0.28,
    metalness: 0.02,
    envMapIntensity: 0.55,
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
  uniform float uPatternBlend;
  uniform float uFoamScale;
  uniform float uSwellBlend;
  uniform float uFoamAmount;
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

  // Broad, sweeping ridged ocean swells (calm, sculptural waves rather than busy chop)
  float wWaves(vec3 q) {
    float t = uTime;
    vec3 sq = q / max(0.03, uFoamScale);
    // Two broad primary rolling swells with smooth troughs and sculpted ridges
    float s1 = 1.0 - abs(wNoise3(sq * 0.044 + vec3(t * 0.075, t * 0.03, -t * 0.065)) * 2.0 - 1.0);
    float s2 = 1.0 - abs(wNoise3(sq * 0.082 + vec3(-t * 0.095, t * 0.05, t * 0.085)) * 2.0 - 1.0);
    float h = s1 * s1 * 0.66 + s2 * s2 * 0.34;
    // Soft secondary swell undulation
    h += wNoise3(sq * 0.17 + vec3(t * 0.11, -t * 0.08, t * 0.10)) * 0.14;
    return h;
  }

  // Soft painterly wind-ripple texture (no noisy pixel-glitter)
  float wMicro(vec3 q) {
    float t = uTime;
    float r1 = wNoise3(q * 0.42 + vec3(-t * 0.18, t * 0.12, -t * 0.15));
    float r2 = wNoise3(q * 0.85 + vec3(t * 0.24, -t * 0.18, t * 0.21));
    return r1 * 0.72 + r2 * 0.28;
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

  // ---- Wave field: height + macro swell slope + gentle surface ripple ----
  const float wEps = 0.45;
  float wH0 = wWaves(wP);
  vec3 wGrad = vec3(
    wWaves(wP + vec3(wEps, 0.0, 0.0)) - wH0,
    wWaves(wP + vec3(0.0, wEps, 0.0)) - wH0,
    wWaves(wP + vec3(0.0, 0.0, wEps)) - wH0
  ) / wEps;
  wGrad -= wN * dot(wGrad, wN);

  const float wMEps = 0.22;
  float wM0 = wMicro(wP);
  vec3 wMicroGrad = vec3(
    wMicro(wP + vec3(wMEps, 0.0, 0.0)) - wM0,
    wMicro(wP + vec3(0.0, wMEps, 0.0)) - wM0,
    wMicro(wP + vec3(0.0, 0.0, wMEps)) - wM0
  ) / wMEps;
  wMicroGrad -= wN * dot(wMicroGrad, wN);

  float wSlope = length(wGrad);
  float wCrest = smoothstep(0.42, 0.92, wH0);
  float wSss = smoothstep(0.56, 0.96, wH0);

  float wNoiseScale = 1.0 / max(0.03, uPatternScale);
  float wN1 = wNoise3(wP * (0.035 * wNoiseScale) + vec3(uTime * 0.015, 0.0, -uTime * 0.012));
  float wN2 = wNoise3(wP * (0.09 * wNoiseScale) + vec3(-uTime * 0.03, uTime * 0.02, uTime * 0.04));
  // Soft wispy foam breakup for localized wave-peak whitecaps (scaled by uFoamScale)
  float wFoamFreq = 1.0 / max(0.03, uFoamScale);
  float wFroth =
    wNoise3(wP * (0.55 * wFoamFreq) + wGrad * 1.2 + vec3(uTime * 0.11, -uTime * 0.07, uTime * 0.09)) * 0.65 +
    wNoise3(wP * (1.25 * wFoamFreq) - vec3(uTime * 0.16, uTime * 0.12, -uTime * 0.14)) * 0.35;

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

  // ---- Body colour (linear space calibrated for 3.7x sunLight): deep ocean teal troughs, jade-emerald crests ----
  vec3 wDeepTrough = vec3(0.009, 0.065, 0.115);
  vec3 wMidOcean = mix(vec3(0.015, 0.115, 0.175), vec3(0.028, 0.195, 0.255), smoothstep(0.25, 0.78, wN1));
  vec3 wSssJade = vec3(0.045, 0.34, 0.29);
  vec3 wSwellAlbedo = mix(wDeepTrough, wMidOcean, smoothstep(0.18, 0.76, wH0));
  wSwellAlbedo = mix(wSwellAlbedo, wSssJade, clamp(wSss * 0.62 * uSwellBlend, 0.0, 1.0));
  vec3 wAlbedo = mix(wMidOcean, wSwellAlbedo, clamp(uSwellBlend, 0.0, 1.0));

  float wBreath = sin(uTime * 1.7 + wN1 * 6.0) * 0.65;
  wAlbedo = mix(wAlbedo, uShallowColor, 1.0 - smoothstep(4.5, 13.0, wShore - wBreath));
  wAlbedo = mix(wAlbedo, uMintColor, 1.0 - smoothstep(1.6, 6.4, wShore - wBreath * 0.8));

  float wFoam = 1.0 - smoothstep(1.3, 2.5, wShore - wBreath * 0.5 - (wN2 - 0.5) * 1.5);
  float wShoreLine = abs(wShore - (4.4 + sin(uTime * 2.1 + wN2 * 5.0) * 0.5));
  wFoam = max(wFoam, (1.0 - smoothstep(0.1, 0.42, wShoreLine)) * 0.78);
  // Sparse, delicate breaking whitecaps controlled live by uFoamAmount (0 = off, 1 = default, 2 = heavy)
  float wFoamBias = (uFoamAmount - 1.0) * 0.14;
  float wPeakVal = wH0 + (wFroth - 0.5) * 0.24 + wFoamBias;
  float wWhitecap = smoothstep(0.87, 1.06, wPeakVal) * smoothstep(0.015, 0.09, wSlope + 0.02);
  wFoam = max(wFoam, wWhitecap * clamp(uFoamAmount, 0.0, 1.5) * 0.86);
  #ifndef WATER_SPHERE
    // Concentric gentle shoreline ripples lapping onto the sandy beaches
    if (wShore > 0.5 && wShore < 10.5) {
      float rippleBand = sin(wShore * 2.1 - uTime * 2.2 + wN2 * 2.5);
      float rippleMask = smoothstep(0.62, 0.94, rippleBand) * (1.0 - smoothstep(4.5, 10.5, wShore));
      wFoam = max(wFoam, rippleMask * 0.52);
    }
  #endif

  // ---- Subtle ghostly stylized Voronoi caustic web (refracted by swells) ----
  float wWebTime = uTime;
  float wPatFreq = 0.115 * wNoiseScale;
  vec2 wDrift = vec2(wWebTime * 0.028, -wWebTime * 0.019);
  #ifdef WATER_SPHERE
    float wEdge =
      wVoronoiEdge((wP.yz + wGrad.yz * 2.4) * wPatFreq + wDrift, wWebTime) * wTri.x +
      wVoronoiEdge((wP.xz + wGrad.xz * 2.4) * wPatFreq + wDrift, wWebTime) * wTri.y +
      wVoronoiEdge((wP.xy + wGrad.xy * 2.4) * wPatFreq + wDrift, wWebTime) * wTri.z;
  #else
    vec2 wWarp = vec2(wN1 - 0.5, wN2 - 0.5) * 4.2 + wGrad.xz * 2.4;
    float wEdge = wVoronoiEdge((wXZ + wWarp) * wPatFreq + wDrift, wWebTime);
  #endif
  float wThick = wNoise3(wP * (0.08 * wNoiseScale) + vec3(uTime * 0.08, 0.0, uTime * 0.05));
  float wThresh = mix(0.012, 0.042, smoothstep(0.32, 0.82, wThick));
  float wAA = fwidth(wEdge) * 1.1;
  float wWebCore = 1.0 - smoothstep(wThresh * 0.5 - wAA, wThresh + wAA, wEdge);
  float wWebHalo = 1.0 - smoothstep(wThresh, wThresh + 0.11, wEdge);
  float wFoamGrain = 0.72 + 0.28 * wNoise3(wP * 2.1);

  wAlbedo = mix(wAlbedo, vec3(0.20, 0.62, 0.74), clamp(wWebHalo * wWebHalo * 0.07 * uPatternBlend, 0.0, 0.85));
  wFoam = max(wFoam, clamp(wWebCore * (0.075 + 0.055 * wCrest) * wFoamGrain * uPatternBlend, 0.0, 0.95));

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

  // Smooth sculptural swell normals + very subtle satin wind-ripple (eliminates noisy sparkle)
  vec3 wTotalGrad = wGrad * 2.4 + wMicroGrad * 0.10;
  #ifdef WATER_SPHERE
    float wRough = mix(0.28, 0.86, wFoam);
    vec3 wNormalObj = normalize(wN - wTotalGrad * (1.0 - wFoam * 0.65));
  #else
    float wRough = mix(0.24, 0.82, wFoam);
    vec3 wNormalObj = normalize(wN - wTotalGrad * (1.0 - wFoam * 0.62) * 1.05);
  #endif

  // Subtle grazing-angle Fresnel sky sheen near the horizon
  vec3 wViewDir = normalize(vViewPosition);
  vec3 wNormalView = normalize(vWaterNM * wNormalObj);
  float wFresnel = pow(1.0 - clamp(dot(wNormalView, wViewDir), 0.0, 1.0), 4.0);
  wAlbedo = mix(wAlbedo, vec3(0.16, 0.34, 0.44), wFresnel * (1.0 - wFoam) * 0.26);

  // Soft translucent jade-emerald SSS lift on sunlit swells + Voronoi caustic shimmer
  vec3 wEmissive =
    vec3(0.015, 0.18, 0.15) * wSss * 0.16 * uSwellBlend * (1.0 - wCloud * 0.55) +
    vec3(0.04, 0.22, 0.30) * wWebHalo * 0.02 * uPatternBlend * (1.0 - wCloud * 0.5);

  diffuseColor.rgb = wAlbedo;
`;
