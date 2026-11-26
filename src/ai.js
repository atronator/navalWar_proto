import { ARENA_RADIUS, ISLANDS } from './config.js';

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function updateShipAI(ship, dt, allShips, items, combat) {
  if (!ship.alive || ship.isPlayer) return;

  ship.ai.retargetTimer -= dt;

  // Find nearest alive enemy ship
  let target = null;
  let bestDist = Infinity;
  for (const other of allShips) {
    if (!other.alive || other.team === ship.team) continue;
    const d = Math.hypot(other.position.x - ship.position.x, other.position.z - ship.position.z);
    if (d < bestDist) {
      bestDist = d;
      target = other;
    }
  }

  // Look for a nearby upgrade crate to scoop up opportunistically
  let nearItem = null;
  let bestItemDist = 22;
  for (const it of items) {
    const d = Math.hypot(it.x - ship.position.x, it.z - ship.position.z);
    if (d < bestItemDist) {
      bestItemDist = d;
      nearItem = it;
    }
  }

  // Desired steering vector in XZ plane
  let steerX = 0;
  let steerZ = 0;

  if (nearItem && (!target || bestDist > 16)) {
    // Steer toward the nearby floating crate
    steerX = nearItem.x - ship.position.x;
    steerZ = nearItem.z - ship.position.z;
    ship.throttle = 0.85;
  } else if (target) {
    const dx = target.position.x - ship.position.x;
    const dz = target.position.z - ship.position.z;
    const dist = Math.max(0.001, Math.hypot(dx, dz));
    const nx = dx / dist;
    const nz = dz / dist;

    // Ideal broadside combat distance (~65% of cannon range)
    const idealDist = ship.getCannonRange() * 0.65;

    // Tangent vector to circle target and present broadside!
    const tx = -nz * ship.ai.orbitDir;
    const tz = nx * ship.ai.orbitDir;

    // Radial correction to stay near ideal broadside distance
    let radialWeight = 0;
    if (dist > idealDist + 6) radialWeight = 0.72;
    else if (dist < idealDist - 7) radialWeight = -0.65;
    else radialWeight = 0.08;

    steerX = tx + nx * radialWeight;
    steerZ = tz + nz * radialWeight;
    ship.throttle = dist > idealDist + 14 ? 1.0 : 0.72;

    // Occasionally flip orbit direction so naval engagements stay lively
    if (ship.ai.retargetTimer <= 0) {
      ship.ai.retargetTimer = 5 + Math.random() * 5;
      if (Math.random() < 0.25) ship.ai.orbitDir *= -1;
    }
  } else {
    // Patrol gently
    ship.ai.wanderAngle += (Math.random() - 0.5) * dt * 0.6;
    steerX = Math.sin(ship.ai.wanderAngle);
    steerZ = Math.cos(ship.ai.wanderAngle);
    ship.throttle = 0.55;
  }

  // Normalize desired tactical direction
  const sLen = Math.hypot(steerX, steerZ);
  if (sLen > 0.001) {
    steerX /= sLen;
    steerZ /= sLen;
  }

  // Island avoidance repulsion
  for (const isl of ISLANDS) {
    const dx = ship.position.x - isl.x;
    const dz = ship.position.z - isl.z;
    const dist = Math.hypot(dx, dz);
    const safeDist = isl.radius + 16;
    if (dist < safeDist && dist > 0.01) {
      const strength = ((safeDist - dist) / safeDist) * 2.8;
      steerX += (dx / dist) * strength;
      steerZ += (dz / dist) * strength;
    }
  }

  // Arena boundary pull back toward center
  const centerDist = Math.hypot(ship.position.x, ship.position.z);
  if (centerDist > ARENA_RADIUS - 22) {
    const pull = ((centerDist - (ARENA_RADIUS - 22)) / 22) * 2.4;
    steerX -= (ship.position.x / centerDist) * pull;
    steerZ -= (ship.position.z / centerDist) * pull;
  }

  // Convert desired vector to heading & rudder input
  const desiredHeading = Math.atan2(steerX, steerZ);
  const angleDiff = wrapAngle(desiredHeading - ship.heading);
  ship.turnInput = Math.max(-1, Math.min(1, angleDiff * 2.2));

  // Broadside firing check: only fire if an enemy is aligned with Port or Starboard flank!
  const range = ship.getCannonRange() * 1.05;
  const ballSpeed = ship.getBallSpeed();
  const portDir = ship.getPortDir();
  const stbdDir = ship.getStarboardDir();

  for (const enemy of allShips) {
    if (!enemy.alive || enemy.team === ship.team) continue;

    // Predict enemy position slightly for slow cannonballs
    const rawDist = Math.hypot(enemy.position.x - ship.position.x, enemy.position.z - ship.position.z);
    if (rawDist > range + 6) continue;

    const flightEst = rawDist / Math.max(1, ballSpeed);
    const enemyFwd = enemy.getForwardDir();
    // Imperfect lead (0.7x) so player can dodge slow arcing shots
    const predX = enemy.position.x + enemyFwd.x * enemy.speed * flightEst * 0.7;
    const predZ = enemy.position.z + enemyFwd.z * enemy.speed * flightEst * 0.7;

    const vx = predX - ship.position.x;
    const vz = predZ - ship.position.z;
    const predDist = Math.hypot(vx, vz);
    if (predDist > range || predDist < 4) continue;

    const ux = vx / predDist;
    const uz = vz / predDist;

    const minR = Math.min(8.5, ship.getCannonRange() * 0.25);
    const maxR = ship.getCannonRange();
    const aiPower = Math.max(0, Math.min(1, (predDist - minR) / Math.max(1, maxR - minR)));

    // Alignment with Port (+right) or Starboard (-right) broadside (cos(18 deg) ~ 0.95)
    const portDot = ux * portDir.x + uz * portDir.z;
    if (portDot > 0.94 && ship.canFire('port')) {
      combat.fireBroadside(ship, 'port', aiPower);
      break;
    }

    const stbdDot = ux * stbdDir.x + uz * stbdDir.z;
    if (stbdDot > 0.94 && ship.canFire('starboard')) {
      combat.fireBroadside(ship, 'starboard', aiPower);
      break;
    }
  }
}
