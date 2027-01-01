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
 *                    uIslands[48] packed as (dir.xyz, radius), uIslandCount)
 */
export function createWaterMaterial({ sphere, uniforms }) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.27,
    metalness: 0.02,
    envMapIntensity: 0.52,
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
  uniform vec3 uSunDir;
  uniform float uRainEnabled;
  uniform float uPatternScale;
  uniform float uPatternBlend;
  uniform float uSubCausticBlend;
  uniform float uFoamScale;
  uniform float uSwellBlend;
  uniform float uFoamAmount;
  uniform float uDepthPoolBlend;
  uniform float uWaveNormalStrength;
  uniform float uCloudShadow;
  uniform float uSunGlare;
  uniform float uFresnel;
  uniform float uRoughness;
  uniform float uShoreWidth;
  uniform float uShoreFoam;
  uniform vec3 uDeepColor;
  uniform vec3 uMidColor;
  uniform vec3 uShallowColor;
  uniform vec3 uMintColor;
  uniform vec3 uFoamColor;
  uniform float uNeonIntensity;
  #ifdef WATER_SPHERE
    uniform float uPlanetRadius;
    uniform vec3 uCloudDirs[8];
    uniform vec4 uIslands[48];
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

  // Smooth-min rounded-bubble Voronoi field:
  // Returns x = (md1 - smin) gap that smoothly fillets every cell into plump organic bubbles
  // and widens at 3-way junctions to create Wind-Waker / painterly webbed foam triangles!
  // Returns y = md1 (distance to cell center for subtle inner-cell depth shading).
  vec2 wBubbleVoronoi(vec2 x, float time) {
    // Gentle organic domain warp so cells wobble like liquid surface tension, not stiff polygons
    vec2 warp = vec2(
      wNoise(x * 0.55 + vec2(time * 0.06, -time * 0.04)),
      wNoise(x * 0.55 + vec2(-time * 0.05, time * 0.07) + vec2(11.3, 5.7))
    ) - 0.5;
    vec2 p = x + warp * 0.62;
    vec2 n = floor(p);
    vec2 f = fract(p);
    float md1 = 8.0;
    float smd = 8.0;
    const float k = 0.42;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = wHash2(n + g);
        o = 0.5 + 0.39 * sin(time * 0.46 + 6.2831 * o);
        vec2 r = g + o - f;
        float d = length(r);
        md1 = min(md1, d);
        float h = max(k - abs(smd - d), 0.0) / k;
        smd = min(smd, d) - h * h * k * 0.25;
      }
    }
    return vec2(md1 - smd, md1);
  }

  vec3 wHash3v(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }

  // Seamless 3D rounded-bubble Voronoi for the spherical ocean (zero triplanar double-overlap seams!)
  vec2 wBubbleVoronoi3D(vec3 x, float time) {
    vec3 warp = vec3(
      wNoise3(x * 0.55 + vec3(time * 0.06, -time * 0.04, 0.0)),
      wNoise3(x * 0.55 + vec3(-time * 0.05, time * 0.07, 11.3)),
      wNoise3(x * 0.55 + vec3(5.7, -time * 0.04, time * 0.05))
    ) - 0.5;
    vec3 p = x + warp * 0.45;
    vec3 n = floor(p);
    vec3 f = fract(p);
    float md1 = 8.0;
    float smd = 8.0;
    // Tighter smooth-min radius in 3D prevents cells above/below the sphere surface from thickening strands
    const float k = 0.28;
    for (int z = -1; z <= 1; z++) {
      for (int y = -1; y <= 1; y++) {
        for (int i = -1; i <= 1; i++) {
          vec3 g = vec3(float(i), float(y), float(z));
          vec3 o = wHash3v(n + g);
          o = 0.5 + 0.34 * sin(time * 0.46 + 6.2831 * o);
          vec3 r = g + o - f;
          float d = length(r);
          md1 = min(md1, d);
          float h = max(k - abs(smd - d), 0.0) / k;
          smd = min(smd, d) - h * h * k * 0.25;
        }
      }
    }
    return vec2(md1 - smd, md1);
  }

  vec3 wEvalBubbleWebFromGap(vec2 bv, float thickMod, float edgeLo, float edgeHi, float triLo, float triHi, float haloLo) {
    float gap = bv.x;
    float aa = max(0.003, fwidth(gap) * 1.05);
    // Thin, delicate, crisp rounded-cell web strands (large open turquoise cells!)
    float edgeThresh = mix(edgeLo, edgeHi, thickMod);
    float webOuter = smoothstep(edgeThresh - aa, edgeThresh + 0.009 + aa, gap);
    // Hollow triangular eyelet inside 3-way junctions (signature webbed-corner look!)
    float triPocket = smoothstep(triLo - aa, triHi + aa, gap);
    float webCore = webOuter * (1.0 - triPocket * 0.88);
    // Soft luminous seafoam-aqua halo hugging each rounded cell rim
    float webHalo = smoothstep(haloLo, edgeHi + 0.004, gap) * (1.0 - triPocket * 0.58);
    return vec3(webCore, webHalo, bv.y);
  }

  // Evaluates the stylized painterly foam web + hollow triple-junction webbed eyelets
  vec3 wEvalBubbleWeb(vec2 uv, float time, float thickMod) {
    return wEvalBubbleWebFromGap(wBubbleVoronoi(uv, time), thickMod, 0.069, 0.081, 0.112, 0.125, 0.044);
  }

  vec3 wEvalBubbleWeb3D(vec3 p, float time, float thickMod) {
    return wEvalBubbleWebFromGap(wBubbleVoronoi3D(p, time), thickMod, 0.056, 0.065, 0.086, 0.098, 0.038);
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
  // High-resolution multi-octave wispy foam breakup for crisp wave-peak whitecaps (scaled by uFoamScale)
  float wFoamFreq = 1.0 / max(0.03, uFoamScale);
  vec3 wFrothP = wP * wFoamFreq + wGrad * 1.1;
  float wFroth =
    wNoise3(wFrothP * 0.55 + vec3(uTime * 0.11, -uTime * 0.07, uTime * 0.09)) * 0.48 +
    wNoise3(wFrothP * 1.35 - vec3(uTime * 0.16, uTime * 0.12, -uTime * 0.14)) * 0.28 +
    wNoise3(wFrothP * 2.95 + vec3(-uTime * 0.22, uTime * 0.15, uTime * 0.18)) * 0.15 +
    wNoise3(wFrothP * 6.10 + vec3(uTime * 0.28, -uTime * 0.19, -uTime * 0.24)) * 0.09;
  float wFineLace =
    wNoise3(wFrothP * 3.8 - vec3(uTime * 0.14, 0.0, uTime * 0.12)) * 0.6 +
    wNoise3(wFrothP * 8.2 + vec3(uTime * 0.24, uTime * 0.16, -uTime * 0.18)) * 0.4;

  // ---- Distance to the nearest shoreline ----
  #ifdef WATER_SPHERE
    float wShore = 999.0;
    for (int i = 0; i < 48; i++) {
      if (i >= uIslandCount) break;
      float dp = clamp(dot(wN, uIslands[i].xyz), -1.0, 1.0);
      wShore = min(wShore, acos(dp) * uPlanetRadius - uIslands[i].w);
    }
  #else
    vec2 wXZ = wP.xz;
    // Two rocky back walls (x = -half, z = -half) plus the corner harbor bastion
    float wBackCliff = min(wXZ.x + uHalfSize, wXZ.y + uHalfSize);
    float wBastion = length(wXZ - vec2(-uHalfSize + 8.0, -uHalfSize + 8.0)) - 13.5;
    float wShore = min(wBackCliff - 3.2, wBastion);
  #endif

  // ---- Body colour: deep rich blue base with optional lighter cyan depth pools ----
  float wAbyssNoise = wNoise3(wP * 0.018 + vec3(3.1, -1.7, 5.4));
  vec3 wDeepBase = uDeepColor * 0.62;
  vec3 wDeepTrough = uDeepColor * mix(0.50, 0.62, wAbyssNoise);
  float wPoolMix = smoothstep(0.20, 0.82, wN1);
  float wPoolLight = clamp(wPoolMix * clamp(uDepthPoolBlend, 0.0, 2.0), 0.0, 1.0);
  vec3 wMidOcean = mix(wDeepBase, uMidColor * 0.82, wPoolLight);
  vec3 wSssJade = mix(uMidColor * 0.72, uShallowColor * 0.58, 0.40);
  vec3 wSwellAlbedo = mix(wDeepTrough, wMidOcean, smoothstep(0.14, 0.78, wH0));
  wSwellAlbedo = mix(wSwellAlbedo, wSssJade, clamp(wSss * 0.30 * uSwellBlend, 0.0, 1.0));
  vec3 wAlbedo = mix(wMidOcean, wSwellAlbedo, clamp(uSwellBlend, 0.0, 1.0));

  // Bathymetry: translucent sunlit turquoise & warm sand-shelf glow around every island & cliff
  float wShoreW = max(0.2, uShoreWidth);
  float wShoreF = max(0.0, uShoreFoam);
  float wShoreS = wShore / wShoreW;
  float wBreath = sin(uTime * 1.7 + wN1 * 6.0) * 0.65;
  float wShallowMask = 1.0 - smoothstep(4.2, 17.5, wShoreS - wBreath);
  float wMintMask = 1.0 - smoothstep(1.5, 8.2, wShoreS - wBreath * 0.8);
  float wSandShelf = 1.0 - smoothstep(0.0, 4.6, wShoreS - wBreath * 0.5);
  wAlbedo = mix(wAlbedo, uShallowColor * 0.68, wShallowMask * 0.92);
  wAlbedo = mix(wAlbedo, uMintColor * 0.80, wMintMask * 0.88);
  wAlbedo = mix(wAlbedo, vec3(0.74, 0.68, 0.48), wSandShelf * 0.42);

  float wShoreFoamVal = (1.0 - smoothstep(1.15, 2.55, wShoreS - wBreath * 0.5 - (wN2 - 0.5) * 1.5)) * 0.95;
  float wShoreLine = abs(wShoreS - (4.4 + sin(uTime * 2.1 + wN2 * 5.0) * 0.58));
  wShoreFoamVal = max(wShoreFoamVal, (1.0 - smoothstep(0.08, 0.46, wShoreLine)) * 0.86);
  // Concentric curling surf ripples lapping around every island shore (both Sphere & Board!)
  if (wShoreS > 0.4 && wShoreS < 12.5) {
    float rippleBand = sin(wShoreS * 1.95 - uTime * 2.2 + wN2 * 2.7);
    float rippleMask = smoothstep(0.62, 0.94, rippleBand) * (1.0 - smoothstep(4.5, 12.5, wShoreS));
    wShoreFoamVal = max(wShoreFoamVal, rippleMask * 0.58);
  }
  float wFoam = clamp(wShoreFoamVal * wShoreF, 0.0, 1.0);
  // Crisp, restrained whitecaps clinging only to steep swell ridges (calm open-water visual rest!)
  float wFoamBias = (uFoamAmount - 1.0) * 0.14;
  float wPeakVal = wH0 + (wFroth - 0.5) * 0.28 + wFoamBias;
  float wCapAA = max(0.012, fwidth(wPeakVal) * 1.1);
  float wCapCore = smoothstep(0.935 - wCapAA, 0.975 + wCapAA, wPeakVal);
  float wCapLace = smoothstep(0.84, 0.93, wPeakVal) * smoothstep(0.46, 0.72, wFineLace);
  float wCapShape = max(wCapCore, wCapLace * 0.68);
  float wWhitecap = wCapShape * smoothstep(0.018, 0.095, wSlope + 0.02);
  wFoam = max(wFoam, wWhitecap * clamp(uFoamAmount, 0.0, 1.5) * 0.58);

  // ---- Painterly rounded-bubble foam web + deeper underwater refracted caustic layer ----
  float wWebTime = uTime;
  float wPatFreq = 0.056 * wNoiseScale;
  vec2 wDrift = vec2(wWebTime * 0.022, -wWebTime * 0.015);
  float wThick = wNoise3(wP * (0.06 * wNoiseScale) + vec3(uTime * 0.06, 0.0, uTime * 0.04));
  float wThickMod = smoothstep(0.25, 0.80, wThick);

  #ifdef WATER_SPHERE
    vec3 wWeb = wEvalBubbleWeb3D((wP + wGrad * 1.8) * wPatFreq + vec3(wDrift.x, 0.0, wDrift.y), wWebTime, wThickMod);

    // Secondary deeper refracted underwater caustic layer (offset & softer inside each bubble)
    float wSubCaustic = 0.0;
    if (uSubCausticBlend > 0.001) {
      float wSubFreq = wPatFreq * 1.38;
      vec3 wSubDrift = vec3(-wWebTime * 0.018, wWebTime * 0.012, wWebTime * 0.022) + vec3(3.7, 1.9, -2.4);
      wSubCaustic = wEvalBubbleWeb3D(wP * wSubFreq + wSubDrift, wWebTime * 0.85, 0.5).x;
    }
  #else
    vec2 wWebUv = (wXZ + wGrad.xz * 1.8) * wPatFreq + wDrift;
    vec3 wWeb = wEvalBubbleWeb(wWebUv, wWebTime, wThickMod);
    float wSubCaustic = 0.0;
    if (uSubCausticBlend > 0.001) {
      wSubCaustic = wEvalBubbleWeb(
        wXZ * (wPatFreq * 1.38) + vec2(-wWebTime * 0.018, wWebTime * 0.022) + vec2(3.7, -2.4),
        wWebTime * 0.85,
        0.5
      ).x;
    }
  #endif

  float wWebCore = wWeb.x;
  float wWebHalo = wWeb.y;
  float wCellCenter = 1.0 - smoothstep(0.0, 0.65, wWeb.z);
  float wFoamGrain = 0.82 + 0.18 * (wNoise3(wP * 2.2) * 0.6 + wNoise3(wP * 5.8) * 0.4);

  // Crisp stylized rounded-cell foam web across the whole ocean (with gentle depth & crest variation)
  float wBlend = clamp(uPatternBlend, 0.0, 2.0);
  float wSubBlend = clamp(uSubCausticBlend, 0.0, 2.0);
  wAlbedo = mix(wAlbedo, uShallowColor * 0.92, clamp(wCellCenter * 0.10 * wBlend, 0.0, 0.28));
  wAlbedo = mix(wAlbedo, uMintColor * 0.96, clamp(wSubCaustic * (0.12 + 0.18 * wShallowMask) * wSubBlend, 0.0, 0.55));
  wAlbedo = mix(wAlbedo, uMintColor * 1.0, clamp(wWebHalo * 0.20 * wBlend, 0.0, 0.55));

  float wWebVis = clamp(0.76 + 0.22 * smoothstep(0.25, 0.88, wCrest) + wShallowMask * 0.28, 0.0, 1.22);
  wFoam = max(wFoam, clamp(wWebCore * (0.42 + 0.14 * wCrest + 0.18 * wShallowMask) * wFoamGrain * wWebVis * wBlend, 0.0, 0.90));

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
    wAlbedo = mix(wAlbedo, vec3(0.32, 0.72, 0.88), (1.0 - smoothstep(0.4, 2.2, wFront)) * 0.58);
    wFoam = max(wFoam, (1.0 - smoothstep(0.3, 0.6, wFront)) * 0.82);
  #endif

  float wCloudDark = wCloud * clamp(uCloudShadow, 0.0, 2.0);
  wFoam = clamp(wFoam, 0.0, 1.0);
  wAlbedo = mix(wAlbedo, uFoamColor, wFoam);
  wAlbedo *= 1.0 - min(0.85, wCloudDark * 0.36);

  // Sculptural swell normals + fine wind-ripple breakup so reflections sparkle like real sea water
  float wNormStr = max(0.0, uWaveNormalStrength);
  vec3 wTotalGrad = (wGrad * 2.05 + wMicroGrad * 0.24) * wNormStr;
  float wBaseRough = clamp(uRoughness, 0.05, 0.95);
  #ifdef WATER_SPHERE
    float wRough = mix(wBaseRough, 0.86, wFoam);
    vec3 wNormalObj = normalize(wN - wTotalGrad * (1.0 - wFoam * 0.65));
  #else
    float wRough = mix(max(0.05, wBaseRough - 0.03), 0.82, wFoam);
    vec3 wNormalObj = normalize(wN - wTotalGrad * (1.0 - wFoam * 0.62) * 1.04);
  #endif

  // View-space Fresnel sky reflection + fine broken sun-glint sparkles + backlit wave translucency (SSS)
  vec3 wViewDir = normalize(vViewPosition);
  vec3 wNormalView = normalize(vWaterNM * wNormalObj);
  vec3 wSparkleNormal = normalize(vWaterNM * normalize(wN - (wGrad * 1.7 + wMicroGrad * 0.65) * wNormStr));
  vec3 wSunView = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
  vec3 wHalf = normalize(wSunView + wViewDir);

  float wFresnel = pow(1.0 - clamp(dot(wNormalView, wViewDir), 0.0, 1.0), 3.8);
  wAlbedo = mix(wAlbedo, vec3(0.28, 0.68, 0.92), wFresnel * (1.0 - wFoam) * 0.32 * clamp(uFresnel, 0.0, 2.5));

  float wLitMask = (1.0 - min(0.95, wCloudDark * 0.72)) * (1.0 - wFoam * 0.82);
  float wSunGlint = pow(max(dot(wSparkleNormal, wHalf), 0.0), 260.0) * wLitMask;
  float wSunSheen = pow(max(dot(wNormalView, wHalf), 0.0), 42.0) * wLitMask;
  float wBacklitSss =
    pow(clamp(dot(wViewDir, normalize(-wSunView + wNormalView * 0.55)), 0.0, 1.0), 2.4) *
    wSss *
    uSwellBlend *
    (1.0 - min(0.9, wCloudDark * 0.6));

  // Luminous turquoise wave translucency + crisp foam web glow + diamond sun sparkles
  vec3 wEmissive =
    vec3(0.03, 0.32, 0.30) * (wSss * 0.14 + wBacklitSss * 0.34) * uSwellBlend * (1.0 - min(0.9, wCloudDark * 0.55)) +
    vec3(0.14, 0.50, 0.58) * (wWebCore * 0.14 * wBlend + wWebHalo * 0.09 * wBlend + wSubCaustic * 0.10 * wSubBlend) * (0.65 + 0.55 * wShallowMask) * (1.0 - min(0.9, wCloudDark * 0.5)) +
    vec3(1.18, 0.98, 0.72) * (wSunGlint * 0.85 + wSunSheen * 0.04) * max(0.0, uSunGlare);

  if (uNeonIntensity > 0.01) {
    float neonPulse = 0.78 + 0.22 * sin(uTime * 2.1 + wN1 * 6.2831);
    float neonWave = smoothstep(0.35, 0.92, wCrest);
    vec3 cyanGlow = vec3(0.06, 0.92, 1.18);
    vec3 magentaGlow = vec3(1.05, 0.14, 0.88);
    vec3 bioTint = mix(cyanGlow, magentaGlow, smoothstep(0.32, 0.78, wN2));
    // Glowing bioluminescent Voronoi plankton web + glowing coastal reef surf + luminous wave crests
    vec3 neonBio =
      cyanGlow * (wWebCore * 0.58 + wWebHalo * 0.28 + wSubCaustic * 0.34) * neonPulse +
      bioTint * (wShallowMask * 0.28 + wShoreFoamVal * 0.48) +
      magentaGlow * (neonWave * 0.24 * wSlope * 3.5);
    wEmissive = mix(wEmissive, wEmissive * 0.35 + neonBio, uNeonIntensity);
    wAlbedo = mix(wAlbedo, wAlbedo * 0.52 + bioTint * (wFoam * 0.24), uNeonIntensity);
  }

  diffuseColor.rgb = wAlbedo;
`;
