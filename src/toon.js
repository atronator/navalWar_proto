import * as THREE from 'three';

let sharedGradientMap = null;

export function getToonGradientMap() {
  if (sharedGradientMap) return sharedGradientMap;
  // Crisp 3-step cel-shading ramp for cozy illustrated look
  const colors = new Uint8Array([
    135, 135, 135, 255,
    205, 205, 205, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(colors, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedGradientMap = tex;
  return tex;
}

export function toonMat(color, opts = {}) {
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: getToonGradientMap(),
    ...opts,
  });
}

const INK_LINE_MAT = new THREE.LineBasicMaterial({
  color: 0x263234,
  transparent: true,
  opacity: 0.65,
});

export function addInkEdges(mesh, thresholdAngle = 24) {
  const edges = new THREE.EdgesGeometry(mesh.geometry, thresholdAngle);
  const line = new THREE.LineSegments(edges, INK_LINE_MAT);
  line.raycast = () => {};
  mesh.add(line);
  return line;
}
