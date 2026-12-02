import * as THREE from 'three';

/**
 * Stylized-realism surface materials.
 *
 * `toonMat` keeps its historical name (it is used everywhere), but it now builds a physically
 * based material with hand-painted procedural detail: mottled albedo, micro bump, roughness
 * breakup and a dark, glossy wet band just above the waterline.
 */

// Shared across every surface material; 1 on the flat board (waterline is world y = 0), 0 on the sphere.
const sharedSurfaceUniforms = {
  uWetLine: { value: 0 },
};

export function setSurfaceWetLine(enabled) {
  sharedSurfaceUniforms.uWetLine.value = enabled ? 1 : 0;
}

const SURFACE_PRESETS = {
  default: { roughness: 0.82, metalness: 0.0, mottle: 0.3, bump: 0.5, scale: 1.4 },
  stone: { roughness: 0.92, metalness: 0.0, mottle: 0.42, bump: 0.9, scale: 1.1 },
  wood: { roughness: 0.74, metalness: 0.0, mottle: 0.34, bump: 0.55, scale: 2.2 },
  cloth: { roughness: 0.95, metalness: 0.0, mottle: 0.12, bump: 0.18, scale: 3.0 },
  metal: { roughness: 0.42, metalness: 0.85, mottle: 0.3, bump: 0.35, scale: 2.4 },
  ice: { roughness: 0.2, metalness: 0.0, mottle: 0.2, bump: 0.45, scale: 0.9 },
  gem: { roughness: 0.12, metalness: 0.1, mottle: 0.05, bump: 0.0, scale: 1.0 },
  skin: { roughness: 0.5, metalness: 0.0, mottle: 0.26, bump: 0.3, scale: 1.8 },
};

function injectSurfaceDetail(shader) {
  shader.uniforms.uWetLine = sharedSurfaceUniforms.uWetLine;
  shader.uniforms.uDetail = this.userData.detailUniform;

  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec3 vDetailPos;
      varying float vDetailWorldY;`
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vDetailPos = position;
      vDetailWorldY = (modelMatrix * vec4(position, 1.0)).y;`
    );

  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec3 vDetailPos;
      varying float vDetailWorldY;
      uniform float uWetLine;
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
      // Hand-painted mottling: warm sun-bleached highs, cooler damp lows
      diffuseColor.rgb *= 1.0 + (sdBroad - 0.5) * uDetail.x * 1.5 + (sdFine - 0.5) * uDetail.x * 0.5;
      diffuseColor.rgb *= mix(vec3(0.95, 0.99, 1.05), vec3(1.05, 1.01, 0.94), sdBroad);
      // Wet tide band hugging the waterline
      float sdWet = uWetLine
        * smoothstep(-0.5, -0.05, vDetailWorldY)
        * (1.0 - smoothstep(0.25, 1.5, vDetailWorldY + (sdBroad - 0.5) * 1.1));
      diffuseColor.rgb *= mix(1.0, 0.58, sdWet);`
    )
    .replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor + (sdFine - 0.5) * 0.22, 0.05, 1.0);
      roughnessFactor = mix(roughnessFactor, 0.16, sdWet);`
    )
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      {
        float sdH = (sdBroad * 0.7 + sdFine * 0.3) * uDetail.y * 0.22;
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
  color: 0x10181a,
  transparent: true,
  opacity: 0.2,
});

// Formerly bold ink outlines; now a faint crease line that reads as edge occlusion.
export function addInkEdges(mesh, thresholdAngle = 24) {
  const edges = new THREE.EdgesGeometry(mesh.geometry, thresholdAngle);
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
