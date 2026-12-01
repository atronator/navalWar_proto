import * as THREE from 'three';
import { BASE_PLANET_RADIUS, BASE_SHIP_STATS } from './config.js';

export function getPlanetRadius() {
  return BASE_PLANET_RADIUS * (BASE_SHIP_STATS.worldScale || 1.0);
}

/**
 * Great-circle surface distance between two unit direction vectors on the sphere.
 */
export function surfaceDistance(dirA, dirB, radius = getPlanetRadius()) {
  const dot = Math.max(-1, Math.min(1, dirA.dot(dirB)));
  return Math.acos(dot) * radius;
}

/**
 * Compute tangent unit vector at `fromDir` pointing along the shortest geodesic toward `toDir`.
 * Returns false if vectors are collinear/antipodal.
 */
export function tangentDirection(fromDir, toDir, out = new THREE.Vector3()) {
  out.copy(toDir).addScaledVector(fromDir, -toDir.dot(fromDir));
  const len = out.length();
  if (len < 1e-5) return null;
  return out.divideScalar(len);
}

/**
 * Build a clean orthonormal tangent frame for any point on the sphere:
 * X = port = cross(up, forward), Y = up, Z = forward.
 */
const _mat = new THREE.Matrix4();
const _port = new THREE.Vector3();

export function setSurfaceQuaternion(up, forward, outQuat) {
  _port.crossVectors(up, forward).normalize();
  _mat.makeBasis(_port, up, forward);
  return outQuat.setFromRotationMatrix(_mat);
}

/**
 * Pick an arbitrary stable tangent unit vector perpendicular to `up`.
 */
export function arbitraryTangent(up, out = new THREE.Vector3()) {
  const ref = Math.abs(up.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  out.crossVectors(ref, up).normalize();
  return out;
}

/**
 * Advance a point `up` and tangent `forward` along the great circle by `arcDist`.
 */
export function advanceOnSphere(up, forward, arcDist, radius = getPlanetRadius()) {
  if (Math.abs(arcDist) < 1e-6) return;
  const theta = arcDist / radius;
  const c = Math.cos(theta);
  const s = Math.sin(theta);

  const ux = up.x, uy = up.y, uz = up.z;
  const fx = forward.x, fy = forward.y, fz = forward.z;

  up.set(ux * c + fx * s, uy * c + fy * s, uz * c + fz * s).normalize();
  forward.set(fx * c - ux * s, fy * c - uy * s, fz * c - uz * s);
  forward.addScaledVector(up, -forward.dot(up)).normalize();
}

/**
 * Rotate a tangent vector `vec` around `up` by `angle` radians (positive = turn Port / Left).
 */
export function rotateAroundUp(vec, up, angle) {
  if (Math.abs(angle) < 1e-6) return vec;
  vec.applyAxisAngle(up, angle);
  vec.addScaledVector(up, -vec.dot(up)).normalize();
  return vec;
}

/**
 * Map a flat local XZ offset (relative to an entity at `(0, R, 0)`) onto the curved sphere surface
 * at altitude `lift` above radius `R`.
 */
export function projectLocalToSphere(x, z, lift, radius = getPlanetRadius(), out = new THREE.Vector3()) {
  const d = Math.hypot(x, z);
  if (d < 1e-5) {
    return out.set(0, lift, 0);
  }
  const theta = d / radius;
  const r = radius + lift;
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  return out.set((x / d) * sinT * r, cosT * r - radius, (z / d) * sinT * r);
}

/**
 * Sample a uniform random unit vector on the sphere.
 */
export function randomSphereDir(out = new THREE.Vector3()) {
  const u = Math.random() * 2 - 1;
  const phi = Math.random() * Math.PI * 2;
  const s = Math.sqrt(Math.max(0, 1 - u * u));
  return out.set(s * Math.cos(phi), u, s * Math.sin(phi)).normalize();
}
