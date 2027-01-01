import * as THREE from 'three';

/**
 * Stylized-realism surface materials.
 *
 * `toonMat` keeps its historical name (it is used everywhere), but it now builds a physically
 * based material with hand-painted procedural detail: mottled albedo, micro bump, roughness
 * breakup and a dark, glossy wet band just above the waterline.
 */

// Shared across every surface material:
// uWetLine: 0 = off, 1 = flat board (waterline y = 0), 2 = sphere (waterline length(pos) = uWaterRadius)
const sharedSurfaceUniforms = {
  uWetLine: { value: 0 },
  uWaterRadius: { value: 82 },
};

export function setSurfaceWetLine(enabled, planetRadius = null) {
  if (typeof enabled === 'number') {
    sharedSurfaceUniforms.uWetLine.value = enabled;
  } else {
    sharedSurfaceUniforms.uWetLine.value = enabled ? 1 : 0;
  }
  if (typeof planetRadius === 'number' && planetRadius > 1) {
    sharedSurfaceUniforms.uWaterRadius.value = planetRadius;
  }
}

export function setSurfaceWaterline(isBoard, planetRadius = 82) {
  sharedSurfaceUniforms.uWetLine.value = isBoard ? 1 : 2;
  if (typeof planetRadius === 'number' && planetRadius > 1) {
    sharedSurfaceUniforms.uWaterRadius.value = planetRadius;
  }
}

const SURFACE_PRESETS = {
  default: { roughness: 0.64, metalness: 0.0, mottle: 0.16, bump: 0.2, scale: 1.3 },
  stone:   { roughness: 0.78, metalness: 0.0, mottle: 0.24, bump: 0.42, scale: 1.0 },
  wood:    { roughness: 0.56, metalness: 0.0, mottle: 0.20, bump: 0.26, scale: 2.0 },
  cloth:   { roughness: 0.84, metalness: 0.0, mottle: 0.09, bump: 0.10, scale: 2.8 },
  metal:   { roughness: 0.34, metalness: 0.85, mottle: 0.16, bump: 0.16, scale: 2.2 },
  ice:     { roughness: 0.16, metalness: 0.0, mottle: 0.14, bump: 0.22, scale: 0.9 },
  gem:     { roughness: 0.10, metalness: 0.12, mottle: 0.04, bump: 0.0, scale: 1.0 },
  skin:    { roughness: 0.44, metalness: 0.0, mottle: 0.16, bump: 0.14, scale: 1.7 },
};

function injectSurfaceDetail(shader) {
  shader.uniforms.uWetLine = sharedSurfaceUniforms.uWetLine;
  shader.uniforms.uWaterRadius = sharedSurfaceUniforms.uWaterRadius;
  shader.uniforms.uDetail = this.userData.detailUniform;

  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec3 vDetailPos;
      varying vec3 vDetailWorldPos;`
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vDetailPos = position;
      vDetailWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;`
    );

  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec3 vDetailPos;
      varying vec3 vDetailWorldPos;
      uniform float uWetLine;
      uniform float uWaterRadius;
      uniform vec3 uDetail; // x: albedo mottle, y: bump strength, z: pattern scale

      float sdHash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float sdNoise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(sdHash(i), sdHash(i + vec3(1, 0, 0)), f.x),
              mix(sdHash(i + vec3(0, 1, 0)), sdHash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(sdHash(i + vec3(0, 0, 1)), sdHash(i + vec3(1, 0, 1)), f.x),
              mix(sdHash(i + vec3(0, 1, 1)), sdHash(i + vec3(1, 1, 1)), f.x), f.y),
          f.z);
      }`
    )
    .replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      vec3 sdP = vDetailPos * uDetail.z;
      float sdBroad = sdNoise(sdP * 0.55) * 0.62 + sdNoise(sdP * 1.7 + 11.3) * 0.38;
      float sdFine = sdNoise(sdP * 4.6 + 5.7);
      // Hand-painted mottling: warm sun-bleached highs, cooler damp lows + clean vertical toy gradient
      diffuseColor.rgb *= 1.0 + (sdBroad - 0.5) * uDetail.x * 1.15 + (sdFine - 0.5) * uDetail.x * 0.28;
      diffuseColor.rgb *= mix(vec3(0.93, 0.98, 1.06), vec3(1.07, 1.01, 0.92), sdBroad);
      float sdGradY = clamp(vDetailPos.y * 0.2 + 0.5, 0.0, 1.0);
      diffuseColor.rgb *= mix(0.91, 1.07, sdGradY);
      // Waterline height (works seamlessly on BOTH Flat Board and Spherical Planet!)
      float sdWaterH = uWetLine > 1.5 ? (length(vDetailWorldPos) - uWaterRadius) : vDetailWorldPos.y;
      float sdHasWater = step(0.5, uWetLine);
      // Glossy damp tide band hugging the waterline
      float sdWet = sdHasWater
        * smoothstep(-0.6, -0.05, sdWaterH)
        * (1.0 - smoothstep(0.22, 1.45, sdWaterH + (sdBroad - 0.5) * 0.95));
      // Subtle ambient-occlusion contact crease right where hulls/cliffs meet the water
      float sdContactAo = sdHasWater
        * smoothstep(-0.5, 0.0, sdWaterH)
        * (1.0 - smoothstep(0.0, 0.72, sdWaterH));
      diffuseColor.rgb *= mix(1.0, 0.56, sdWet);
      diffuseColor.rgb *= mix(1.0, 0.78, sdContactAo * 0.85);`
    )
    .replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor + (sdFine - 0.5) * 0.24, 0.05, 1.0);
      roughnessFactor = mix(roughnessFactor, 0.14, sdWet);`
    )
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      {
        float sdH = (sdBroad * 0.7 + sdFine * 0.3) * uDetail.y * 0.14;
        vec3 sdSurf = -vViewPosition;
        vec3 sdDx = dFdx(sdSurf);
        vec3 sdDy = dFdy(sdSurf);
        vec3 sdR1 = cross(sdDy, normal);
        vec3 sdR2 = cross(normal, sdDx);
        float sdDet = dot(sdDx, sdR1);
        vec3 sdGrad = sign(sdDet) * (dFdx(sdH) * sdR1 + dFdy(sdH) * sdR2);
        // Degenerate screen-space derivatives (sub-pixel triangles) must not produce a zero normal
        vec3 sdBumped = abs(sdDet) * normal - sdGrad;
        float sdLen = length(sdBumped);
        if (sdLen > 1e-7) normal = sdBumped / sdLen;
      }`
    )
    .replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      {
        float sdDirectLuma = dot(reflectedLight.directDiffuse, vec3(0.299, 0.587, 0.114));
        float sdShadowMask = 1.0 - smoothstep(0.02, 0.44, sdDirectLuma);
        // Saturated azure-cobalt bounce in shadow regions (never dead muddy grey/black)
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.11, 0.22, 0.36) * sdShadowMask;
        // Crisp top-weighted Fresnel sunlit toy rim highlight
        float sdNdv = clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0);
        float sdRim = pow(1.0 - sdNdv, 3.1) * smoothstep(0.04, 0.45, sdDirectLuma + 0.22);
        float sdTopWeight = smoothstep(-0.2, 0.72, geometryNormal.y);
        vec3 sdRimCol = mix(vec3(0.32, 0.80, 1.0), vec3(1.0, 0.95, 0.80), sdTopWeight);
        reflectedLight.indirectSpecular += sdRimCol * sdRim * (0.18 + 0.18 * sdTopWeight);
      }`
    );
}

/**
 * @param {number} color sRGB hex
 * @param {object} opts  MeshStandardMaterial options, plus `surface` (preset name from
 *                       SURFACE_PRESETS) and optional `mottle` / `bump` / `detailScale` overrides.
 */
export function toonMat(color, opts = {}) {
  const { surface = 'default', mottle, bump, detailScale, ...rest } = opts;
  const preset = SURFACE_PRESETS[surface] || SURFACE_PRESETS.default;
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: preset.roughness,
    metalness: preset.metalness,
    ...rest,
  });
  mat.userData.detailUniform = {
    value: new THREE.Vector3(mottle ?? preset.mottle, bump ?? preset.bump, detailScale ?? preset.scale),
  };
  // Shared function reference => all surface materials share one compiled program per variant.
  mat.onBeforeCompile = injectSurfaceDetail;
  return mat;
}

/** Unlit HDR emitter (lantern glass, windows, flames) bright enough to bloom. */
export function glowMat(color, strength = 2.5, opts = {}) {
  const mat = new THREE.MeshBasicMaterial({ color, ...opts });
  mat.color.multiplyScalar(strength);
  return mat;
}

const INK_LINE_MAT = new THREE.LineBasicMaterial({
  color: 0x163244,
  transparent: true,
  opacity: 0.045,
});

const _inkEdgesCache = new WeakMap();

// Formerly bold ink outlines; now a faint crease line that reads as edge occlusion.
export function addInkEdges(mesh, thresholdAngle = 24) {
  const geo = mesh.geometry;
  let angleMap = _inkEdgesCache.get(geo);
  if (!angleMap) {
    angleMap = new Map();
    _inkEdgesCache.set(geo, angleMap);
  }
  let edges = angleMap.get(thresholdAngle);
  if (!edges) {
    edges = new THREE.EdgesGeometry(geo, thresholdAngle);
    edges.userData.sharedGeo = true;
    angleMap.set(thresholdAngle, edges);
  }
  const line = new THREE.LineSegments(edges, INK_LINE_MAT);
  line.raycast = () => {};
  mesh.add(line);
  return line;
}

/** Every lit surface under `root` casts and receives real shadows. */
export function enableRealShadows(root) {
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const mat = obj.material;
    if (!mat || !mat.isMeshStandardMaterial) return;
    obj.receiveShadow = true;
    if (!mat.transparent) obj.castShadow = true;
  });
}

// ---------------------------------------------------------------------------
// Phase 2: Hand-painted procedural CanvasTextures (cached singletons, zero I/O)
// ---------------------------------------------------------------------------
const _paintedTexCache = {};

function makeCanvasTex(key, size, drawFn, repeatX = 1, repeatY = 1) {
  if (_paintedTexCache[key]) return _paintedTexCache[key];
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _paintedTexCache[key] = tex;
  return tex;
}

export function getWoodPlankTexture(repeatX = 1, repeatY = 1) {
  const key = `wood_${repeatX}_${repeatY}`;
  return makeCanvasTex(
    key,
    256,
    (ctx, s) => {
      ctx.fillStyle = '#e8d8c0';
      ctx.fillRect(0, 0, s, s);
      const planks = 6;
      const h = s / planks;
      for (let i = 0; i < planks; i++) {
        const y = i * h;
        const shade = (i % 2 === 0 ? 12 : -8) + ((i * 19) % 11) - 5;
        ctx.fillStyle = `rgb(${232 + shade}, ${212 + shade}, ${184 + shade})`;
        ctx.fillRect(0, y + 1.5, s, h - 3);
        // Subtle painted brush grain streaks
        ctx.strokeStyle = `rgba(110, 72, 42, ${0.09 + (i % 3) * 0.03})`;
        ctx.lineWidth = 2;
        for (let g = 0; g < 5; g++) {
          const gy = y + 6 + g * ((h - 12) / 4);
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.bezierCurveTo(s * 0.33, gy + ((i + g) % 2 ? 2.5 : -2.5), s * 0.66, gy - 1.5, s, gy);
          ctx.stroke();
        }
        // Plank seam groove
        ctx.fillStyle = 'rgba(72, 44, 24, 0.28)';
        ctx.fillRect(0, y, s, 2.2);
        // Butt joint & painted iron nails
        const jointX = ((i * 97 + 44) % (s - 40)) + 20;
        ctx.fillRect(jointX, y, 2, h);
        ctx.fillStyle = 'rgba(60, 42, 30, 0.42)';
        ctx.beginPath();
        ctx.arc(jointX - 6, y + h * 0.3, 1.9, 0, Math.PI * 2);
        ctx.arc(jointX - 6, y + h * 0.72, 1.9, 0, Math.PI * 2);
        ctx.arc(jointX + 8, y + h * 0.3, 1.9, 0, Math.PI * 2);
        ctx.arc(jointX + 8, y + h * 0.72, 1.9, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    repeatX,
    repeatY
  );
}

export function getSailClothTexture() {
  return makeCanvasTex(
    'sail_cloth',
    256,
    (ctx, s) => {
      const grad = ctx.createLinearGradient(0, 0, 0, s);
      grad.addColorStop(0, '#fffdf5');
      grad.addColorStop(0.55, '#f8f0dc');
      grad.addColorStop(1, '#e8dcc0');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
      // Stitched horizontal canvas panels
      const panels = 5;
      for (let i = 1; i < panels; i++) {
        const y = (i / panels) * s;
        ctx.strokeStyle = 'rgba(130, 108, 82, 0.26)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(s, y);
        ctx.stroke();
        ctx.setLineDash([5, 6]);
        ctx.strokeStyle = 'rgba(120, 96, 70, 0.20)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, y + 4);
        ctx.lineTo(s, y + 4);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // Subtle painted hem border along top & bottom
      ctx.fillStyle = 'rgba(148, 120, 88, 0.14)';
      ctx.fillRect(0, 0, s, 10);
      ctx.fillRect(0, s - 10, s, 10);
    },
    1,
    1
  );
}

export function getSandTexture(repeatX = 2, repeatY = 2) {
  const key = `sand_${repeatX}_${repeatY}`;
  return makeCanvasTex(
    key,
    256,
    (ctx, s) => {
      ctx.fillStyle = '#f2e4c2';
      ctx.fillRect(0, 0, s, s);
      // Soft wind-rippled sand bands
      for (let i = 0; i < 12; i++) {
        const y = (i / 12) * s;
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 250, 232, 0.35)' : 'rgba(176, 144, 92, 0.16)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(s * 0.3, y + 8, s * 0.7, y - 8, s, y);
        ctx.stroke();
      }
      // Warm painted pebble/shell flecks
      for (let k = 0; k < 64; k++) {
        const x = (k * 73) % s;
        const y = (k * 137) % s;
        ctx.fillStyle = k % 3 === 0 ? 'rgba(255, 252, 240, 0.5)' : 'rgba(164, 132, 82, 0.25)';
        ctx.beginPath();
        ctx.arc(x, y, 1.5 + (k % 3) * 0.7, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    repeatX,
    repeatY
  );
}

export function getGrassTexture(repeatX = 2, repeatY = 2) {
  const key = `grass_${repeatX}_${repeatY}`;
  return makeCanvasTex(
    key,
    256,
    (ctx, s) => {
      ctx.fillStyle = '#92c47e';
      ctx.fillRect(0, 0, s, s);
      // Soft painterly mottled patches
      for (let i = 0; i < 36; i++) {
        const x = (i * 89) % s;
        const y = (i * 151) % s;
        const r = 14 + (i % 4) * 7;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(182, 224, 128, 0.24)' : 'rgba(84, 142, 74, 0.18)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Crisp tiny grass blade tufts
      ctx.strokeStyle = 'rgba(72, 124, 62, 0.28)';
      ctx.lineWidth = 2;
      for (let b = 0; b < 42; b++) {
        const x = (b * 61 + 13) % s;
        const y = (b * 107 + 29) % s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 3, y - 8);
        ctx.moveTo(x, y);
        ctx.lineTo(x + 3, y - 7);
        ctx.stroke();
      }
    },
    repeatX,
    repeatY
  );
}
