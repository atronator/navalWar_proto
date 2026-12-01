import * as THREE from 'three';
import { ISLANDS } from './config.js';
import { getPlanetRadius, surfaceDistance, tangentDirection } from './planet.js';

const _toTarget = new THREE.Vector3();
const _steer = new THREE.Vector3();
const _tangentOrbit = new THREE.Vector3();
const _repel = new THREE.Vector3();
const _predDir = new THREE.Vector3();

export function updateShipAI(ship, dt, allShips, items, combat) {
  if (!ship.alive || ship.isPlayer) return;

  const R = getPlanetRadius();
  ship.ai.retargetTimer -= dt;

  // Find nearest alive enemy ship along spherical surface distance
  let target = null;
  let bestDist = Infinity;
  for (const other of allShips) {
    if (!other.alive || other.team === ship.team) continue;
    const d = surfaceDistance(ship.up, other.up, R);
    if (d < bestDist) {
      bestDist = d;
      target = other;
    }
  }

  // Opportunistic nearby buoy check
  let nearItem = null;
  let bestItemDist = 22;
  for (const it of items) {
    const d = surfaceDistance(ship.up, it.dir, R);
    if (d < bestItemDist) {
      bestItemDist = d;
      nearItem = it;
    }
  }

  _steer.set(0, 0, 0);

  if (nearItem && (!target || bestDist > 16)) {
    const dir = tangentDirection(ship.up, nearItem.dir, _toTarget);
    if (dir) _steer.copy(dir);
    ship.throttle = 0.85;
  } else if (target) {
    const dir = tangentDirection(ship.up, target.up, _toTarget);
    if (dir) {
      const idealDist = ship.getCannonRange() * 0.65;
      // Tangent vector perpendicular to `ship.up` and `toTarget` to circle for broadside!
      _tangentOrbit.crossVectors(ship.up, dir).multiplyScalar(ship.ai.orbitDir).normalize();

      let radialWeight = 0;
      if (bestDist > idealDist + 6) radialWeight = 0.75;
      else if (bestDist < idealDist - 7) radialWeight = -0.65;
      else radialWeight = 0.08;

      _steer.copy(_tangentOrbit).addScaledVector(dir, radialWeight);
      ship.throttle = bestDist > idealDist + 14 ? 1.0 : 0.72;

      if (ship.ai.retargetTimer <= 0) {
        ship.ai.retargetTimer = 5 + Math.random() * 5;
        if (Math.random() < 0.25) ship.ai.orbitDir *= -1;
      }
    }
  } else {
    _steer.copy(ship.forward);
    ship.throttle = 0.55;
  }

  if (_steer.lengthSq() > 1e-5) {
    _steer.normalize();
  } else {
    _steer.copy(ship.forward);
  }

  // Island avoidance repulsion in tangent plane
  for (const isl of ISLANDS) {
    const dist = surfaceDistance(ship.up, isl.dir, R);
    const safeDist = isl.radius + 14;
    if (dist < safeDist && dist > 0.05) {
      const away = tangentDirection(isl.dir, ship.up, _repel);
      if (away) {
        // Project `away` onto ship's tangent plane
        away.addScaledVector(ship.up, -away.dot(ship.up));
        if (away.lengthSq() > 1e-5) {
          away.normalize();
          const strength = ((safeDist - dist) / safeDist) * 2.8;
          _steer.addScaledVector(away, strength);
        }
      }
    }
  }

  // Project final steering vector onto ship tangent plane and convert to rudder input
  _steer.addScaledVector(ship.up, -_steer.dot(ship.up));
  if (_steer.lengthSq() > 1e-5) {
    _steer.normalize();
    const portDir = ship.getPortDir();
    const fwdComp = _steer.dot(ship.forward);
    const portComp = _steer.dot(portDir);
    const angleDiff = Math.atan2(portComp, fwdComp);
    ship.turnInput = Math.max(-1, Math.min(1, angleDiff * 2.2));
  } else {
    ship.turnInput = 0;
  }

  // Broadside firing check on the sphere
  const maxR = ship.getCannonRange();
  const minR = Math.min(8.5, maxR * 0.25);
  const ballSpeed = ship.getBallSpeed();
  const portDir = ship.getPortDir();
  const stbdDir = ship.getStarboardDir();

  for (const enemy of allShips) {
    if (!enemy.alive || enemy.team === ship.team) continue;

    const rawDist = surfaceDistance(ship.up, enemy.up, R);
    if (rawDist > maxR + 6 || rawDist < 4) continue;

    // Predict enemy position slightly along its forward tangent
    const flightEst = rawDist / Math.max(1, ballSpeed);
    const leadArc = enemy.speed * flightEst * 0.7;
    _predDir.copy(enemy.up).addScaledVector(enemy.forward, leadArc / R).normalize();

    const predDist = surfaceDistance(ship.up, _predDir, R);
    if (predDist > maxR * 1.04 || predDist < 4) continue;

    const aimTan = tangentDirection(ship.up, _predDir, _toTarget);
    if (!aimTan) continue;

    const aiPower = Math.max(0, Math.min(1, (predDist - minR) / Math.max(1, maxR - minR)));

    const portDot = aimTan.dot(portDir);
    if (portDot > 0.94 && ship.canFire('port')) {
      combat.fireBroadside(ship, 'port', aiPower);
      break;
    }

    const stbdDot = aimTan.dot(stbdDir);
    if (stbdDot > 0.94 && ship.canFire('starboard')) {
      combat.fireBroadside(ship, 'starboard', aiPower);
      break;
    }
  }
}
