import * as THREE from 'three';

export const UP_Y = new THREE.Vector3(0, 1, 0);
export const _tmpTan = new THREE.Vector3();
export const _tmpRepel = new THREE.Vector3();
export const _bastionPos = new THREE.Vector3();

export const WARN_RING_GEO = new THREE.RingGeometry(0.84, 1.0, 28);
WARN_RING_GEO.rotateX(-Math.PI / 2);
export const SLAM_FILL_GEO = new THREE.CircleGeometry(1.0, 28);
SLAM_FILL_GEO.rotateX(-Math.PI / 2);

export function makeHealthBarSprite(width = 3.2) {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 14;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sprite.scale.set(width, 0.55, 1);
  return { sprite, canvas, ctx, tex };
}

export function drawHealthBar(bar, ratio, color = '#f87171') {
  if (!bar) return;
  const { ctx, canvas, tex } = bar;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(10, 20, 28, 0.78)';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(2, 2, Math.max(0, (w - 4) * ratio), h - 4);
  ctx.strokeStyle = 'rgba(245, 239, 224, 0.5)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);
  tex.needsUpdate = true;
}

export function createCreatureStunRing(y = 2.6, radius = 1.15) {
  const g = new THREE.Group();
  g.position.set(0, y, 0);
  g.visible = false;

  const ringGeo = new THREE.TorusGeometry(radius, 0.07, 6, 20);
  ringGeo.rotateX(Math.PI / 2);
  g.add(
    new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0x38f8ff,
        transparent: true,
        opacity: 0.85,
        toneMapped: false,
      })
    )
  );

  const starGeo = new THREE.OctahedronGeometry(0.28, 0);
  const starMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, toneMapped: false });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const star = new THREE.Mesh(starGeo, starMat);
    star.position.set(Math.cos(a) * radius, 0.08, Math.sin(a) * radius);
    g.add(star);
  }
  return g;
}

/**
 * Shared underwater bubble -> breach emergence controller (matching SawShark's pop-up feel).
 */
export function createSurfaceEmergence(
  radiusScale = 1.0,
  { bubbleDur = 0.85, riseDur = 0.42, startDepth = -4.2, overshoot = 0.85 } = {}
) {
  const group = new THREE.Group();
  group.position.y = 0.16;

  const ring1Mat = new THREE.MeshBasicMaterial({
    color: 0xe0f8ff,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring1 = new THREE.Mesh(WARN_RING_GEO, ring1Mat);
  group.add(ring1);

  const ring2Mat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring2 = new THREE.Mesh(WARN_RING_GEO, ring2Mat);
  ring2.position.y = 0.03;
  group.add(ring2);

  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x062030,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(SLAM_FILL_GEO, shadowMat);
  shadow.position.y = -0.02;
  group.add(shadow);

  return {
    group,
    ring1,
    ring1Mat,
    ring2,
    ring2Mat,
    shadow,
    shadowMat,
    radiusScale,
    bubbleDur,
    riseDur,
    startDepth,
    overshoot,
    state: 'bubbling', // 'bubbling' | 'rising' | 'done'
    timer: bubbleDur,
    depthOffset: startDepth,
    splashed: false,
  };
}

export function stepSurfaceEmergence(em, dt, onBreach = null) {
  if (!em || em.state === 'done') return 'done';

  em.timer -= dt;
  const rs = em.radiusScale || 1.0;

  if (em.state === 'bubbling') {
    const t = 1 - Math.max(0, em.timer / Math.max(0.05, em.bubbleDur));
    const p1 = (t * 2.4) % 1;
    const p2 = (t * 2.4 + 0.5) % 1;
    em.group.visible = true;
    em.ring1.visible = true;
    em.ring1.scale.setScalar((0.8 + p1 * 2.4) * rs);
    em.ring1Mat.opacity = (1 - p1) * (0.45 + 0.4 * t);

    em.ring2.visible = true;
    em.ring2.scale.setScalar((0.55 + p2 * 2.0) * rs);
    em.ring2Mat.opacity = (1 - p2) * (0.38 + 0.35 * t);

    em.shadow.visible = true;
    em.shadow.scale.setScalar((0.65 + t * 0.75) * rs);
    em.shadowMat.opacity = 0.14 + t * 0.34;
    em.depthOffset = em.startDepth;

    if (em.timer <= 0) {
      em.state = 'rising';
      em.timer = em.riseDur;
      em.shadow.visible = false;
      em.splashed = false;
    }
    return em.state;
  }

  // 'rising'
  const t = 1 - Math.max(0, em.timer / Math.max(0.05, em.riseDur));
  if (t < 0.55) {
    const u = t / 0.55;
    const easeOut = 1 - Math.pow(1 - u, 2.5);
    em.depthOffset = em.startDepth + easeOut * (em.overshoot - em.startDepth);
  } else {
    const u = (t - 0.55) / 0.45;
    em.depthOffset = em.overshoot * Math.cos(u * Math.PI * 0.5);
  }

  em.ring1.visible = true;
  em.ring1.scale.setScalar((1.6 + t * 3.1) * rs);
  em.ring1Mat.opacity = (1 - t) * 0.85;

  em.ring2.visible = true;
  em.ring2.scale.setScalar((1.1 + t * 2.2) * rs);
  em.ring2Mat.opacity = (1 - t) * 0.62;
  em.shadow.visible = false;

  if (!em.splashed && t >= 0.22) {
    em.splashed = true;
    onBreach?.();
  }

  if (em.timer <= 0) {
    em.state = 'done';
    em.depthOffset = 0;
    em.group.visible = false;
  }
  return em.state;
}

export function disposeSurfaceEmergence(em) {
  if (!em) return;
  em.ring1Mat?.dispose();
  em.ring2Mat?.dispose();
  em.shadowMat?.dispose();
}
