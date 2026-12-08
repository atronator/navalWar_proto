import * as THREE from 'three';
import { BASE_PLANET_RADIUS, BASE_SHIP_STATS } from './config.js';

export const BASE_BOARD_HALF = 54;

let currentTopology = 'sphere'; // 'sphere' | 'board'

export function setWorldTopology(mode) {
  currentTopology = mode === 'board' ? 'board' : 'sphere';
}

export function isBoardMode() {
  return currentTopology === 'board';
}

export function getPlanetRadius() {
  return BASE_PLANET_RADIUS * (BASE_SHIP_STATS.worldScale || 1.0);
}

export function getBoardHalfSize() {
  return BASE_BOARD_HALF * (BASE_SHIP_STATS.worldScale || 1.0);
}

/**
 * Great-circle surface distance between two unit direction vectors on the sphere.
 */
export function surfaceDistance(dirA, dirB, radius = getPlanetRadius()) {
  const dot = Math.max(-1, Math.min(1, dirA.dot(dirB)));
  return Math.acos(dot) * radius;
}

/**
 * Unified surface distance between two 3D sea-level positions `posA` and `posB`
 * (works in both flat Isometric Board mode and Spherical Planet mode!).
 */
const _dA = new THREE.Vector3();
const _dB = new THREE.Vector3();

export function worldSurfaceDistance(posA, posB) {
  if (currentTopology === 'board') {
    return Math.hypot(posA.x - posB.x, posA.z - posB.z);
  }
  const R = getPlanetRadius();
  _dA.copy(posA).normalize();
  _dB.copy(posB).normalize();
  return surfaceDistance(_dA, _dB, R);
}

/**
 * Compute tangent unit vector at `fromDir` pointing along shortest geodesic toward `toDir` (sphere).
 */
export function tangentDirection(fromDir, toDir, out = new THREE.Vector3()) {
  out.copy(toDir).addScaledVector(fromDir, -toDir.dot(fromDir));
  const len = out.length();
  if (len < 1e-5) return null;
  return out.divideScalar(len);
}

/**
 * Unified tangent unit vector from `fromPos` (with normal `fromUp`) toward `toPos`.
 */
export function worldTangentDirection(fromPos, fromUp, toPos, out = new THREE.Vector3()) {
  if (currentTopology === 'board') {
    out.set(toPos.x - fromPos.x, 0, toPos.z - fromPos.z);
    const len = out.length();
    if (len < 1e-5) return null;
    return out.divideScalar(len);
  }
  _dB.copy(toPos).normalize();
  return tangentDirection(fromUp, _dB, out);
}

/**
 * Build a clean orthonormal tangent frame:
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
  if (currentTopology === 'board' && up.y > 0.99) {
    return out.set(0, 0, 1);
  }
  const ref = Math.abs(up.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  out.crossVectors(ref, up).normalize();
  return out;
}

/**
 * Advance a point `up` and tangent `forward` along the great circle by `arcDist` (sphere).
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
 * Unified advance for `(pos, up, forward)` by `dist` across either the Isometric Board or Sphere!
 * In Board mode, `bounceMargin > 0` optionally reflects `forward` when hitting board walls (great for turtles/icebergs!).
 */
export function advanceWorldPose(pos, up, forward, dist, margin = 3.2, bounceWalls = false) {
  if (currentTopology === 'board') {
    const half = getBoardHalfSize();
    const maxB = half - margin;
    // Two back edges (-X, -Z) have rocky cliff boulders jutting ~5 units into the board
    const minB = -half + Math.max(margin, 7.6);
    pos.x += forward.x * dist;
    pos.z += forward.z * dist;
    pos.y = 0;
    up.set(0, 1, 0);

    if (pos.x > maxB) {
      pos.x = maxB;
      if (bounceWalls) forward.x = -Math.abs(forward.x);
    } else if (pos.x < minB) {
      pos.x = minB;
      if (bounceWalls) forward.x = Math.abs(forward.x);
    }
    if (pos.z > maxB) {
      pos.z = maxB;
      if (bounceWalls) forward.z = -Math.abs(forward.z);
    } else if (pos.z < minB) {
      pos.z = minB;
      if (bounceWalls) forward.z = Math.abs(forward.z);
    }
    forward.y = 0;
    if (forward.lengthSq() < 1e-5) forward.set(0, 0, 1);
    else forward.normalize();
    return;
  }

  const R = getPlanetRadius();
  advanceOnSphere(up, forward, dist, R);
  pos.copy(up).multiplyScalar(R);
}

/**
 * Offset a surface point `basePos` (with normal `baseUp`) by tangent vectors `t1 * dx + t2 * dz`
 * and snap cleanly onto either the flat board or sphere surface!
 */
export function offsetSurfacePoint(basePos, baseUp, t1, dx, t2, dz, outPos = new THREE.Vector3(), outUp = null) {
  if (currentTopology === 'board') {
    outPos.copy(basePos).addScaledVector(t1, dx).addScaledVector(t2, dz);
    outPos.y = 0;
    if (outUp) outUp.set(0, 1, 0);
    return outPos;
  }
  const R = getPlanetRadius();
  const d = Math.hypot(dx, dz);
  if (d < 1e-5) {
    outPos.copy(baseUp).multiplyScalar(R);
    if (outUp) outUp.copy(baseUp);
    return outPos;
  }
  const theta = d / R;
  const dir = _dA
    .copy(baseUp)
    .multiplyScalar(Math.cos(theta))
    .addScaledVector(t1, (dx / d) * Math.sin(theta))
    .addScaledVector(t2, (dz / d) * Math.sin(theta))
    .normalize();
  outPos.copy(dir).multiplyScalar(R);
  if (outUp) outUp.copy(dir);
  return outPos;
}

/**
 * Re-snap an existing entity `(pos, up)` when `worldScale` changes in Debug UI!
 * `boardNormalized` stores `(nx, nz)` in `[-1, 1]` for board mode so rescaling preserves relative board layout.
 */
export function resnapSurfacePose(pos, up, prevBoardHalf = null) {
  if (currentTopology === 'board') {
    const B = getBoardHalfSize();
    if (prevBoardHalf && prevBoardHalf > 1) {
      const ratio = B / prevBoardHalf;
      pos.x *= ratio;
      pos.z *= ratio;
    }
    const clampB = B - 2.5;
    pos.x = Math.max(-clampB, Math.min(clampB, pos.x));
    pos.z = Math.max(-clampB, Math.min(clampB, pos.z));
    pos.y = 0;
    up.set(0, 1, 0);
  } else {
    const R = getPlanetRadius();
    up.normalize();
    pos.copy(up).multiplyScalar(R);
  }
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

const _deflectTarget = new THREE.Vector3();

/**
 * Gradually turn a ship's `forward` heading toward the tangent of an obstacle whose outward
 * normal (obstacle -> ship) is `awayNormal`, without snapping in a single frame or slowing down.
 */
export function deflectForwardFromNormal(
  forward,
  up,
  awayNormal,
  turnHint = 0,
  dt = 0.016,
  turnSpeed = 3.4
) {
  forward.addScaledVector(up, -forward.dot(up));
  if (forward.lengthSq() < 1e-5) {
    arbitraryTangent(up, forward);
  } else {
    forward.normalize();
  }

  const into = forward.dot(awayNormal);
  if (into >= 0) return forward;

  _deflectTarget.copy(forward).addScaledVector(awayNormal, -into * 1.18);
  if (_deflectTarget.lengthSq() < 1e-4) {
    _port.crossVectors(up, awayNormal).normalize();
    _deflectTarget.copy(_port).multiplyScalar(turnHint < 0 ? -1 : 1);
    _deflectTarget.addScaledVector(awayNormal, 0.25);
  }
  _deflectTarget.addScaledVector(up, -_deflectTarget.dot(up)).normalize();

  _port.crossVectors(up, forward).normalize();
  const angleDiff = Math.atan2(_deflectTarget.dot(_port), _deflectTarget.dot(forward));
  const maxStep = Math.max(0.01, turnSpeed * dt);
  const step = Math.max(-maxStep, Math.min(maxStep, angleDiff));
  return rotateAroundUp(forward, up, step);
}

/**
 * Map a flat local XZ offset onto either the flat board `(x, lift, z)` or the curved sphere!
 */
export function projectLocalToSphere(x, z, lift, radius = getPlanetRadius(), out = new THREE.Vector3()) {
  if (currentTopology === 'board') {
    return out.set(x, lift, z);
  }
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
 * Compute radial explosion damage multiplier: closer to center = much higher damage (1.40x -> 0.25x).
 */
export function computeBlastFalloff(dist, blastRadius, entityRadius = 0) {
  const effectiveR = Math.max(0.5, blastRadius + entityRadius * 0.6);
  const norm = Math.max(0, Math.min(1, dist / effectiveR));
  return 0.25 + 1.15 * Math.pow(1 - norm, 1.35);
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
