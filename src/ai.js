import * as THREE from 'three';
import { ISLANDS } from './config.js';
import { DEFAULT_SHIP_BEHAVIOR, getModeConfig } from './modes/modeConfigs.js';
import {
  getBoardHalfSize,
  getPlanetRadius,
  isBoardMode,
  worldSurfaceDistance,
  worldTangentDirection,
} from './planet.js';

const _toTarget = new THREE.Vector3();
const _steer = new THREE.Vector3();
const _tangentOrbit = new THREE.Vector3();
const _repel = new THREE.Vector3();
const _predPos = new THREE.Vector3();
const _obsPos = new THREE.Vector3();

/**
 * Data-driven ship AI controller.
 * Mode-specific tactics come from `modeCtx.shipBehavior` (from MODE_CONFIGS)
 * rather than hardcoded mode-name branches.
 */
export function updateShipAI(ship, dt, allShips, items, combat, coverManager = null, modeCtx = null) {
  if (!ship.alive || ship.isPlayer) return;
  if (ship.stunTimer > 0) {
    ship.turnInput = 0;
    ship.throttle = 0;
    return;
  }

  const behavior =
    modeCtx?.shipBehavior ||
    getModeConfig(modeCtx?.mode || 'skirmish').enemyBehavior?.ship ||
    DEFAULT_SHIP_BEHAVIOR;
  const islands = modeCtx?.islands || ISLANDS;
  const board = isBoardMode();
  const R = getPlanetRadius();
  ship.ai.retargetTimer -= dt;

  // Find nearest alive enemy ship (yellow enemies target blue ships; blue allies target yellow)
  let target = null;
  let bestDist = Infinity;
  for (const other of allShips) {
    if (!other.alive || other.team === ship.team) continue;
    const d = worldSurfaceDistance(ship.position, other.position);
    if (d < bestDist) {
      bestDist = d;
      target = other;
    }
  }

  // Opportunistic nearby buoy check driven by behavior profile
  let nearItem = null;
  let bestItemDist = behavior.buoyRange ?? 22;
  for (const it of items) {
    const d = worldSurfaceDistance(ship.position, it.pos);
    if (d < bestItemDist) {
      bestItemDist = d;
      nearItem = it;
    }
  }

  _steer.set(0, 0, 0);

  // 2-state disengage leash for cluster-owned enemies
  let leashedReturning = false;
  let outOfAggro = false;
  if (ship.homePos && ship.leashRadius > 0) {
    const homeDist = worldSurfaceDistance(ship.position, ship.homePos);
    if (ship.leashReturnTimer > 0) {
      ship.leashReturnTimer = Math.max(0, ship.leashReturnTimer - dt);
    }
    if (ship.leashState === 'returning') {
      if (homeDist <= ship.clusterRadius * 0.65 && ship.leashReturnTimer <= 0) {
        ship.leashState = 'engaged';
      } else {
        leashedReturning = true;
      }
    } else if (homeDist > ship.leashRadius) {
      ship.leashState = 'returning';
      ship.leashReturnTimer = 2.5;
      leashedReturning = true;
    }
    if (!leashedReturning && ship.aggroRange > 0 && target && bestDist > ship.aggroRange) {
      outOfAggro = true;
    }
  }

  const objectivePos = modeCtx?.objectivePos ?? modeCtx?.crazyTargetPos ?? null;
  const interceptAnchorPos = modeCtx?.interceptAnchorPos ?? modeCtx?.uberHarborPos ?? null;
  const interceptActive = Boolean(modeCtx?.interceptActive ?? (modeCtx?.uberTrainLen > 0));

  // Profile-driven steering behaviors
  if (leashedReturning || outOfAggro) {
    // Disengage and return / patrol calmly around cluster homePos
    const homeDist = worldSurfaceDistance(ship.position, ship.homePos);
    const toHome = worldTangentDirection(ship.position, ship.up, ship.homePos, _toTarget);
    if (toHome) {
      _tangentOrbit.crossVectors(ship.up, toHome).multiplyScalar(ship.ai.orbitDir).normalize();
      if (leashedReturning || homeDist > ship.clusterRadius * 0.65) {
        _steer.copy(toHome).addScaledVector(_tangentOrbit, 0.25);
        ship.throttle = leashedReturning ? 0.92 : 0.72;
      } else {
        _steer.copy(_tangentOrbit).addScaledVector(toHome, 0.2);
        ship.throttle = 0.55;
      }
    } else {
      _steer.copy(ship.forward);
      ship.throttle = 0.55;
    }
  } else if (
    behavior.interceptObjectiveRange > 0 &&
    ship.team === 'yellow' &&
    !ship.homePos &&
    objectivePos &&
    bestDist > behavior.interceptObjectiveRange
  ) {
    // Fallback for non-cluster roaming enemies: converge toward mode objective
    const dir = worldTangentDirection(ship.position, ship.up, objectivePos, _toTarget);
    if (dir) {
      _tangentOrbit.crossVectors(ship.up, dir).multiplyScalar(ship.ai.orbitDir).normalize();
      _steer.copy(dir).addScaledVector(_tangentOrbit, 0.35);
    }
    ship.throttle = 0.92;
  } else if (nearItem && (!target || bestDist > (behavior.ignoreBuoyEnemyDist ?? 16))) {
    const dir = worldTangentDirection(ship.position, ship.up, nearItem.pos, _toTarget);
    if (dir) _steer.copy(dir);
    ship.throttle = 0.85;
  } else if (target) {
    const dir = worldTangentDirection(ship.position, ship.up, target.position, _toTarget);
    if (dir) {
      let idealFrac = behavior.idealRangeFrac ?? 0.65;
      let minThrottle = behavior.minThrottle ?? 0.72;

      if (interceptActive && behavior.cargoInterceptRangeFrac) {
        idealFrac = behavior.cargoInterceptRangeFrac;
        if (behavior.cargoInterceptThrottle) minThrottle = behavior.cargoInterceptThrottle;
      }

      const idealDist = ship.getCannonRange() * idealFrac;

      // Tangent vector perpendicular to `ship.up` and `toTarget` to circle for broadside!
      _tangentOrbit.crossVectors(ship.up, dir).multiplyScalar(ship.ai.orbitDir).normalize();

      let radialWeight = 0;
      if (bestDist > idealDist + 6) radialWeight = 0.78;
      else if (bestDist < idealDist - 7) radialWeight = behavior.retreatWeight ?? -0.65;
      else radialWeight = 0.08;

      if (interceptActive && interceptAnchorPos && behavior.harborBiasWeight > 0 && bestDist > 24) {
        const toAnchor = worldTangentDirection(ship.position, ship.up, interceptAnchorPos, _predPos);
        if (toAnchor) {
          _steer
            .copy(_tangentOrbit)
            .addScaledVector(dir, radialWeight)
            .addScaledVector(toAnchor, behavior.harborBiasWeight);
        } else {
          _steer.copy(_tangentOrbit).addScaledVector(dir, radialWeight);
        }
      } else {
        _steer.copy(_tangentOrbit).addScaledVector(dir, radialWeight);
      }
      ship.throttle = bestDist > idealDist + 14 ? 1.0 : minThrottle;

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

  // Obstacle, island & blast-zone avoidance in tangent plane
  const addRepulsion = (obsPos, obsRadius, pad = 11, mult = 2.6) => {
    const dist = worldSurfaceDistance(ship.position, obsPos);
    const safeDist = obsRadius + pad;
    if (dist < safeDist && dist > 0.05) {
      const away = worldTangentDirection(obsPos, ship.up, ship.position, _repel);
      if (away) {
        away.addScaledVector(ship.up, -away.dot(ship.up));
        if (away.lengthSq() > 1e-5) {
          away.normalize();
          const strength = ((safeDist - dist) / safeDist) * mult;
          _steer.addScaledVector(away, strength);
        }
      }
    }
  };

  if (board) {
    const B = getBoardHalfSize();
    // Avoid top-corner harbor fortress bastion when no multi-island archipelago is active
    if (islands.length <= 1) {
      _obsPos.set(-B + 7.5, 0, -B + 7.5);
      addRepulsion(_obsPos, 14.5, 11, 3.0);
    } else {
      // Avoid archipelago islands on Flat Board topology too!
      for (const isl of islands) {
        const [fx, fz] = isl.boardFrac || [0, 0];
        _obsPos.set(fx * B, 0, fz * B);
        addRepulsion(_obsPos, isl.radius, 12, 2.8);
      }
    }

    // Smoothly curve away from the 4 cutaway board edges so AI ships maneuver cleanly inside the arena
    const wallPad = 14;
    if (ship.position.x > B - wallPad) {
      _steer.x -= ((ship.position.x - (B - wallPad)) / wallPad) * 2.4;
    } else if (ship.position.x < -B + wallPad) {
      _steer.x += ((-B + wallPad - ship.position.x) / wallPad) * 2.4;
    }
    if (ship.position.z > B - wallPad) {
      _steer.z -= ((ship.position.z - (B - wallPad)) / wallPad) * 2.4;
    } else if (ship.position.z < -B + wallPad) {
      _steer.z += ((-B + wallPad - ship.position.z) / wallPad) * 2.4;
    }
  } else {
    for (const isl of islands) {
      _obsPos.copy(isl.dir).multiplyScalar(R);
      addRepulsion(_obsPos, isl.radius, 14, 2.8);
    }
  }

  if (coverManager && coverManager.active) {
    for (const t of coverManager.turtles) addRepulsion(t.position, t.radius, 7, 2.4);
    for (const ice of coverManager.icebergs) {
      if (ice.alive) addRepulsion(ice.position, ice.radius, 6.5, 2.2);
    }
    for (const p of coverManager.pillars) addRepulsion(p.position, p.radius, 6.5, 2.4);
  }

  if (behavior.avoidBlastZones || (coverManager && coverManager.active)) {
    for (const z of combat.getActiveDangerZones()) {
      const d = worldSurfaceDistance(ship.position, z.pos);
      if (d < z.radius + 3) {
        addRepulsion(z.pos, z.radius, 4, 3.6);
        ship.throttle = 1.0;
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

  // Broadside firing check (do not fire while actively disengaging back to home cluster)
  if (leashedReturning) return;
  const maxR = ship.getCannonRange();
  const minR = Math.min(8.5, maxR * 0.25);
  const ballSpeed = ship.getBallSpeed();
  const portDir = ship.getPortDir();
  const stbdDir = ship.getStarboardDir();

  for (const enemy of allShips) {
    if (!enemy.alive || enemy.team === ship.team) continue;

    const rawDist = worldSurfaceDistance(ship.position, enemy.position);
    if (rawDist > maxR + 6 || rawDist < 4) continue;

    // Predict enemy position slightly along its forward vector
    const flightEst = rawDist / Math.max(1, ballSpeed);
    const leadArc = enemy.speed * flightEst * 0.7;
    if (board) {
      _predPos.set(
        enemy.position.x + enemy.forward.x * leadArc,
        0,
        enemy.position.z + enemy.forward.z * leadArc
      );
    } else {
      _predPos
        .copy(enemy.up)
        .addScaledVector(enemy.forward, leadArc / R)
        .normalize()
        .multiplyScalar(R);
    }

    const predDist = worldSurfaceDistance(ship.position, _predPos);
    if (predDist > maxR * 1.04 || predDist < 4) continue;

    const aimTan = worldTangentDirection(ship.position, ship.up, _predPos, _toTarget);
    if (!aimTan) continue;

    // Keep minimum safe firing distance when self-hit blasts are active!
    if ((ship.bomberMode || behavior.bomberSafeDist) && predDist < ship.getBlastRadius() + 2.5) continue;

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
