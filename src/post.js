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

    col += texture2D(tBloom, vUv).rgb * uBloomStrength;

    // Lens vignette
    vec2 q = vUv - 0.5;
    col *= 1.0 - uVignette * smoothstep(0.25, 0.95, dot(q, q) * 2.2);

    col = acesFilm(col * uExposure);

    // Grade: cool teal lift in the shadows, warm gold in the highlights, a touch more chroma
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, 1.14);
    col += vec3(-0.012, 0.004, 0.016) * (1.0 - smoothstep(0.0, 0.45, luma));
    col *= mix(vec3(1.0), vec3(1.03, 1.0, 0.96), smoothstep(0.5, 1.0, luma));
    col = clamp(col, 0.0, 1.0);

    // Linear -> sRGB
    col = mix(col * 12.92, 1.055 * pow(col, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));

    // Fine film grain doubles as dither against gradient banding
    col += (hash12(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * 0.022;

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
    uThreshold: { value: 1.2 },
    uKnee: { value: 0.3 },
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
    uBloomStrength: { value: 0.55 },
    uExposure: { value: 1.0 },
    uVignette: { value: 0.42 },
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
    bloomStrength: 0.6,
    exposure: 0.74,
    vignette: 0.42,
    // Depth of field, expressed relative to the focus distance so it tracks camera zoom
    focusRange: 0.2,
    focusFalloff: 0.38,
    maxBlur: 0.0042, // fraction of screen height
  };

  return {
    settings,
    setSize,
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
      u.uTime.value = time;
      drawPass(compositeMat, null);

      renderer.autoClear = prevAutoClear;
    },
  };
}
