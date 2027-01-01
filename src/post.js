import * as THREE from 'three';

/**
 * Cinematic HDR post pipeline (no external addons):
 *   scene -> MSAA half-float target (+ depth)
 *         -> soft-knee bloom pyramid
 *         -> miniature-lens depth of field, vignette, filmic tone map, grade, grain -> canvas
 */

const BLOOM_LEVELS = 5;

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

function passMaterial(fragmentShader, uniforms, extra = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    ...extra,
  });
}

const PREFILTER_FRAG = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 uTexel;
  uniform float uThreshold;
  uniform float uKnee;
  varying vec2 vUv;

  vec3 knee(vec3 c) {
    // Never let a stray NaN/inf texel spread through the blur pyramid
    if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
    c = min(c, vec3(40.0));
    float br = max(c.r, max(c.g, c.b));
    float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = soft * soft / (4.0 * uKnee + 1e-4);
    return c * max(soft, br - uThreshold) / max(br, 1e-4);
  }

  void main() {
    // 4-tap box with luma weighting so single hot pixels cannot flicker
    vec3 a = knee(texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb);
    vec3 b = knee(texture2D(tSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb);
    vec3 c = knee(texture2D(tSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb);
    vec3 d = knee(texture2D(tSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb);
    float wa = 1.0 / (1.0 + max(a.r, max(a.g, a.b)));
    float wb = 1.0 / (1.0 + max(b.r, max(b.g, b.b)));
    float wc = 1.0 / (1.0 + max(c.r, max(c.g, c.b)));
    float wd = 1.0 / (1.0 + max(d.r, max(d.g, d.b)));
    gl_FragColor = vec4((a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd), 1.0);
  }
`;

const DOWN_FRAG = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    vec3 sum = texture2D(tSrc, vUv).rgb * 4.0;
    sum += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
    sum += texture2D(tSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb;
    sum += texture2D(tSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb;
    sum += texture2D(tSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
    gl_FragColor = vec4(sum / 8.0, 1.0);
  }
`;

const UP_FRAG = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    vec3 sum = texture2D(tSrc, vUv + uTexel * vec2(-2.0, 0.0)).rgb;
    sum += texture2D(tSrc, vUv + uTexel * vec2( 2.0, 0.0)).rgb;
    sum += texture2D(tSrc, vUv + uTexel * vec2(0.0, -2.0)).rgb;
    sum += texture2D(tSrc, vUv + uTexel * vec2(0.0,  2.0)).rgb;
    sum += texture2D(tSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb * 2.0;
    sum += texture2D(tSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb * 2.0;
    sum += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb * 2.0;
    sum += texture2D(tSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb * 2.0;
    // 0.5 keeps the summed pyramid from gaining energy at every level
    gl_FragColor = vec4(sum / 12.0 * 0.5, 1.0);
  }
`;

const COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tDepth;
  uniform sampler2D tBloom;
  uniform vec2 uTexel;
  uniform float uNear;
  uniform float uFar;
  uniform float uFocus;
  uniform float uFocusRange;
  uniform float uFocusFalloff;
  uniform float uMaxBlur;
  uniform float uBloomStrength;
  uniform float uExposure;
  uniform float uVignette;
  uniform float uHazeStrength;
  uniform vec3 uHazeColor;
  uniform vec3 uWarmTint;
  uniform float uTime;
  varying vec2 vUv;

  float viewDist(vec2 uv) {
    float d = texture2D(tDepth, uv).x;
    return (uNear * uFar) / (uFar - d * (uFar - uNear));
  }

  // Circle of confusion in pixels. Empty backdrop stays only gently soft so stars survive.
  float cocAt(vec2 uv) {
    float dist = viewDist(uv);
    float c = clamp((abs(dist - uFocus) - uFocusRange) / uFocusFalloff, 0.0, 1.0);
    if (dist > uFar * 0.9) c = 0.25;
    return c * c * (3.0 - 2.0 * c) * uMaxBlur;
  }

  vec3 acesFilm(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    float centerDist = viewDist(vUv);
    float coc = cocAt(vUv);
    vec3 col = texture2D(tScene, vUv).rgb;

    if (uMaxBlur > 0.01) {
      // Golden-angle disc gather; a tap only counts if its own blur disc reaches this pixel,
      // which keeps in-focus silhouettes from smearing into the soft background.
      float total = 1.0;
      float spin = hash12(gl_FragCoord.xy) * 6.2831;
      float gatherR = max(coc, uMaxBlur * 0.35);
      for (int i = 1; i <= 18; i++) {
        float fi = float(i);
        float r = sqrt(fi / 18.0) * gatherR;
        float a = fi * 2.39996 + spin;
        vec2 uv = vUv + vec2(cos(a), sin(a)) * r * uTexel;
        float w = smoothstep(r - 1.0, r + 0.5, cocAt(uv));
        col += texture2D(tScene, uv).rgb * w;
        total += w;
      }
      col /= total;
    }

    // Subtle screen-space contact crease shading around near/midground silhouettes (ships, docks, cliffs)
    if (centerDist < uFocus * 1.45) {
      vec2 dStep = uTexel * 1.5;
      float dL = viewDist(vUv - vec2(dStep.x, 0.0));
      float dR = viewDist(vUv + vec2(dStep.x, 0.0));
      float dU = viewDist(vUv + vec2(0.0, dStep.y));
      float dD = viewDist(vUv - vec2(0.0, dStep.y));
      float minNbr = min(min(dL, dR), min(dU, dD));
      float occ = clamp((centerDist - minNbr) / max(2.2, centerDist * 0.025), 0.0, 1.0);
      float nearFade = 1.0 - smoothstep(uFocus * 0.9, uFocus * 1.45, centerDist);
      col *= 1.0 - occ * nearFade * 0.14;
    }

    // Depth-based atmospheric sea mist / aerial perspective (skips starry sky backdrop)
    if (centerDist < uFar * 0.84 && uHazeStrength > 0.001) {
      float haze = smoothstep(uFocus * 1.08, uFocus * 2.15, centerDist);
      haze = haze * haze * uHazeStrength;
      col = mix(col, uHazeColor, clamp(haze, 0.0, 0.48));
    }

    col += texture2D(tBloom, vUv).rgb * uBloomStrength;

    // Gentle cinematic lens vignette
    vec2 q = vUv - 0.5;
    col *= 1.0 - uVignette * smoothstep(0.30, 1.05, dot(q, q) * 2.1);

    col = acesFilm(col * uExposure);

    // Filmic storybook Nintendo grade: clean saturated colors, azure-teal shadows, sun-kissed highlights
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, 1.22);
    col += vec3(-0.008, 0.008, 0.024) * (1.0 - smoothstep(0.0, 0.42, luma));
    col *= mix(vec3(1.0), uWarmTint, smoothstep(0.45, 1.0, luma));
    col = clamp(col, 0.0, 1.0);

    // Linear -> sRGB
    col = mix(col * 12.92, 1.055 * pow(col, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));

    // Subtle dither to prevent gradient banding with zero gritty grain
    col += (hash12(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * 0.0032;

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createPostPipeline(renderer) {
  const gl = renderer.getContext();
  const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0);

  const sceneTarget = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    samples,
    depthBuffer: true,
  });
  sceneTarget.depthTexture = new THREE.DepthTexture(4, 4);

  const bloomTargets = [];
  for (let i = 0; i < BLOOM_LEVELS; i++) {
    bloomTargets.push(
      new THREE.WebGLRenderTarget(2, 2, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
      })
    );
  }

  const prefilterMat = passMaterial(PREFILTER_FRAG, {
    tSrc: { value: sceneTarget.texture },
    uTexel: { value: new THREE.Vector2() },
    uThreshold: { value: 1.12 },
    uKnee: { value: 0.36 },
  });
  const downMat = passMaterial(DOWN_FRAG, {
    tSrc: { value: null },
    uTexel: { value: new THREE.Vector2() },
  });
  const upMat = passMaterial(
    UP_FRAG,
    {
      tSrc: { value: null },
      uTexel: { value: new THREE.Vector2() },
    },
    { blending: THREE.AdditiveBlending, transparent: true }
  );
  const compositeMat = passMaterial(COMPOSITE_FRAG, {
    tScene: { value: sceneTarget.texture },
    tDepth: { value: sceneTarget.depthTexture },
    tBloom: { value: bloomTargets[0].texture },
    uTexel: { value: new THREE.Vector2() },
    uNear: { value: 1 },
    uFar: { value: 1000 },
    uFocus: { value: 200 },
    uFocusRange: { value: 30 },
    uFocusFalloff: { value: 60 },
    uMaxBlur: { value: 5 },
    uBloomStrength: { value: 0.58 },
    uExposure: { value: 0.86 },
    uVignette: { value: 0.28 },
    uHazeStrength: { value: 0.34 },
    uHazeColor: { value: new THREE.Color(0x286f86) },
    uWarmTint: { value: new THREE.Color(1.045, 1.005, 0.95) },
    uTime: { value: 0 },
  });

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), prefilterMat);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const bufSize = new THREE.Vector2();

  function setSize() {
    renderer.getDrawingBufferSize(bufSize);
    const w = Math.max(2, Math.floor(bufSize.x));
    const h = Math.max(2, Math.floor(bufSize.y));
    sceneTarget.setSize(w, h);
    let bw = w;
    let bh = h;
    for (const rt of bloomTargets) {
      bw = Math.max(2, Math.floor(bw / 2));
      bh = Math.max(2, Math.floor(bh / 2));
      rt.setSize(bw, bh);
    }
    compositeMat.uniforms.uTexel.value.set(1 / w, 1 / h);
  }
  setSize();

  function drawPass(material, target) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  }

  const settings = {
    bloomStrength: 0.56,
    exposure: 0.94,
    vignette: 0.14,
    hazeStrength: 0.24,
    // Depth of field, expressed relative to the focus distance so it tracks camera zoom
    focusRange: 0.25,
    focusFalloff: 0.42,
    maxBlur: 0.0044, // fraction of screen height
  };

  const POST_MOODS = {
    skirmish: { haze: 0x5cc4e6, hazeStrength: 0.24, exposure: 0.89, warm: [1.04, 1.01, 0.955], bloomStrength: 0.5, vignette: 0.14 },
    solo: { haze: 0x54bce0, hazeStrength: 0.25, exposure: 0.88, warm: [1.04, 1.01, 0.955], bloomStrength: 0.5, vignette: 0.14 },
    bomber: { haze: 0x66cde4, hazeStrength: 0.2, exposure: 0.9, warm: [1.055, 1.015, 0.94], bloomStrength: 0.54, vignette: 0.13 },
    uber: { haze: 0x60cae4, hazeStrength: 0.24, exposure: 0.9, warm: [1.05, 1.015, 0.945], bloomStrength: 0.52, vignette: 0.14 },
    crazy: { haze: 0x68d4ee, hazeStrength: 0.24, exposure: 0.91, warm: [1.045, 1.018, 0.95], bloomStrength: 0.52, vignette: 0.13 },
    neon: { haze: 0x0d1338, hazeStrength: 0.28, exposure: 0.94, warm: [0.98, 0.97, 1.08], bloomStrength: 0.82, vignette: 0.24 },
    wake: { haze: 0x1d3850, hazeStrength: 0.34, exposure: 0.8, warm: [0.96, 0.99, 1.04], bloomStrength: 0.56, vignette: 0.22 },
  };

  const _wakeHazeA = new THREE.Color(0x1d3850);
  const _wakeHazeB = new THREE.Color(0x6cd6f0);

  return {
    settings,
    setSize,
    setVisualMood(modeId = 'skirmish') {
      const m = POST_MOODS[modeId] || POST_MOODS.skirmish;
      compositeMat.uniforms.uHazeColor.value.setHex(m.haze);
      compositeMat.uniforms.uWarmTint.value.setRGB(m.warm[0], m.warm[1], m.warm[2]);
      settings.hazeStrength = m.hazeStrength;
      settings.exposure = m.exposure;
      settings.bloomStrength = m.bloomStrength ?? 0.54;
      settings.vignette = m.vignette ?? 0.14;
    },
    setWakeSunlight(progress01 = 0) {
      const t = Math.max(0, Math.min(1, Number(progress01) || 0));
      settings.exposure = 0.8 + (0.96 - 0.8) * t;
      settings.hazeStrength = 0.34 + (0.2 - 0.34) * t;
      settings.vignette = 0.22 + (0.12 - 0.22) * t;
      compositeMat.uniforms.uHazeColor.value.copy(_wakeHazeA).lerp(_wakeHazeB, t);
      compositeMat.uniforms.uWarmTint.value.setRGB(
        0.96 + (1.06 - 0.96) * t,
        0.99 + (1.025 - 0.99) * t,
        1.04 + (0.945 - 1.04) * t
      );
    },
    render(scene, camera, focusDistance, time) {
      const prevAutoClear = renderer.autoClear;
      renderer.autoClear = true;

      renderer.setRenderTarget(sceneTarget);
      renderer.render(scene, camera);

      // Bloom: threshold -> downsample chain -> additive tent upsample back up the chain
      prefilterMat.uniforms.uTexel.value.set(0.5 / bloomTargets[0].width, 0.5 / bloomTargets[0].height);
      drawPass(prefilterMat, bloomTargets[0]);
      for (let i = 1; i < BLOOM_LEVELS; i++) {
        const src = bloomTargets[i - 1];
        downMat.uniforms.tSrc.value = src.texture;
        downMat.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        drawPass(downMat, bloomTargets[i]);
      }
      renderer.autoClear = false;
      for (let i = BLOOM_LEVELS - 1; i > 0; i--) {
        const src = bloomTargets[i];
        upMat.uniforms.tSrc.value = src.texture;
        upMat.uniforms.uTexel.value.set(0.5 / src.width, 0.5 / src.height);
        drawPass(upMat, bloomTargets[i - 1]);
      }
      renderer.autoClear = true;

      const u = compositeMat.uniforms;
      u.uNear.value = camera.near;
      u.uFar.value = camera.far;
      u.uFocus.value = focusDistance;
      u.uFocusRange.value = focusDistance * settings.focusRange;
      u.uFocusFalloff.value = focusDistance * settings.focusFalloff;
      u.uMaxBlur.value = settings.maxBlur * sceneTarget.height;
      u.uBloomStrength.value = settings.bloomStrength;
      u.uExposure.value = settings.exposure;
      u.uVignette.value = settings.vignette;
      u.uHazeStrength.value = settings.hazeStrength;
      u.uTime.value = time;
      drawPass(compositeMat, null);

      renderer.autoClear = prevAutoClear;
    },
  };
}
