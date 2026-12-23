import * as THREE from 'three';

const isDebug = new URLSearchParams(window.location.search).get('debug') === 'true';

// Asset dimensions (confirmed 1272 x 1896)
const ASSET_W = 1272;
const ASSET_H = 1896;
const CARD_H = 4.8;
const CARD_W = CARD_H * (ASSET_W / ASSET_H); // ~3.2203
const CARD_RADIUS = 0.14;
const FRAME_THICKNESS = 0.0375; // Outer width = CARD_W + 0.075
const FRAME_DEPTH = 0.08; // z = -0.04 to +0.04
const BASE_CAM_Z = 9.4;
const BASE_OVERSCAN = 1.09;

// Live-tunable parameters (exposed in lil-gui when ?debug=true)
const params = {
  // Layer Z-depths
  skyZ: -1.4,
  auroraZ: -1.01,
  pinesZ: -0.69,
  treeZ: -0.3,
  charactersZ: -0.06,
  snowGroundZ: 0.01,
  snowfallZ: -0.185,

  // Parallax & motion
  parallaxIntensity: 1,
  returnSpeed: 3.4,
  idleFloat: 0.035,

  // Aurora shader
  shimmerSpeed: 2.05,
  waveAmplitude: 1.55,
  auroraBrightness: 1.1,

  // Tree light twinkles & star glow
  glowBrightness: 0.8,
  twinkleSpeed: 2.15,
  glowSize: 0.7,

  // Holographic foil sheen
  foilIntensity: 0.3,

  // Coordinate picker (debug only)
  logCoordinates: false,
  pickLayer: 'tree',
};

// ---------------------------------------------------------------------------
// Renderer, Scene, Camera
// ---------------------------------------------------------------------------
const canvas = document.getElementById('card-canvas');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  stencil: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  36,
  window.innerWidth / window.innerHeight,
  0.1,
  50
);
camera.position.set(0, 0, BASE_CAM_Z);

function updateCameraDistance() {
  const aspect = window.innerWidth / window.innerHeight;
  const vFovRad = THREE.MathUtils.degToRad(camera.fov);
  const cardH = CARD_H + FRAME_THICKNESS * 2;
  const cardW = CARD_W + FRAME_THICKNESS * 2;
  const distForH = (cardH * 1.24) / (2 * Math.tan(vFovRad / 2));
  const distForW = (cardW * 1.28) / (2 * Math.tan(vFovRad / 2) * aspect);
  camera.aspect = aspect;
  camera.position.z = Math.max(BASE_CAM_Z, distForH, distForW);
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
updateCameraDistance();

// Soft rim lighting exclusively for the metallic outer frame border
// (diorama interior layers use MeshBasicMaterial / ShaderMaterial so they remain faithful to the art)
const ambientLight = new THREE.AmbientLight(0x9fb8d8, 0.75);
scene.add(ambientLight);

const keyRimLight = new THREE.DirectionalLight(0xeef5ff, 1.9);
keyRimLight.position.set(3.5, 4.5, 6.0);
scene.add(keyRimLight);

const coolRimLight = new THREE.DirectionalLight(0x6da4e8, 1.2);
coolRimLight.position.set(-4.5, -2.5, 3.5);
scene.add(coolRimLight);

// ---------------------------------------------------------------------------
// Helpers: Rounded Rectangle Shapes & Stencil Portal Mask
// ---------------------------------------------------------------------------
function createRoundedRectShape(width, height, radius) {
  const s = new THREE.Shape();
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(radius, hw, hh);
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

function createRoundedRectPath(width, height, radius) {
  const p = new THREE.Path();
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(radius, hw, hh);
  p.moveTo(-hw + r, -hh);
  p.lineTo(hw - r, -hh);
  p.quadraticCurveTo(hw, -hh, hw, -hh + r);
  p.lineTo(hw, hh - r);
  p.quadraticCurveTo(hw, hh, hw - r, hh);
  p.lineTo(-hw + r, hh);
  p.quadraticCurveTo(-hw, hh, -hw, hh - r);
  p.lineTo(-hw, -hh + r);
  p.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return p;
}

function applyStencil(material) {
  material.stencilWrite = true;
  material.stencilRef = 1;
  material.stencilFunc = THREE.EqualStencilFunc;
  material.stencilFail = THREE.KeepStencilOp;
  material.stencilZFail = THREE.KeepStencilOp;
  material.stencilZPass = THREE.KeepStencilOp;
  return material;
}

// Perspective-compensated scaling so layers align straight-on while overscanning cleanly when tilted
function perspectiveScale(z, overscan = BASE_OVERSCAN) {
  return ((BASE_CAM_Z - z) / BASE_CAM_Z) * overscan;
}

// ---------------------------------------------------------------------------
// Card Root Group, Stencil Mask, Thin Dark-Metallic Frame, Parchment Back
// ---------------------------------------------------------------------------
const cardGroup = new THREE.Group();
scene.add(cardGroup);

const dioramaGroup = new THREE.Group();
cardGroup.add(dioramaGroup);

// Front rounded-rect stencil mask
const maskGeo = new THREE.ShapeGeometry(
  createRoundedRectShape(CARD_W, CARD_H, CARD_RADIUS),
  32
);
const maskMat = new THREE.MeshBasicMaterial({
  colorWrite: false,
  depthWrite: false,
  side: THREE.FrontSide,
  stencilWrite: true,
  stencilRef: 1,
  stencilFunc: THREE.AlwaysStencilFunc,
  stencilZPass: THREE.ReplaceStencilOp,
});
const stencilMask = new THREE.Mesh(maskGeo, maskMat);
stencilMask.position.z = FRAME_DEPTH / 2;
stencilMask.renderOrder = 1;
dioramaGroup.add(stencilMask);

// Thin dark-metallic outer edge border
const outerW = CARD_W + FRAME_THICKNESS * 2;
const outerH = CARD_H + FRAME_THICKNESS * 2;
const outerR = CARD_RADIUS + FRAME_THICKNESS;
const frameShape = createRoundedRectShape(outerW, outerH, outerR);
frameShape.holes.push(createRoundedRectPath(CARD_W, CARD_H, CARD_RADIUS));

const frameGeo = new THREE.ExtrudeGeometry(frameShape, {
  depth: FRAME_DEPTH,
  bevelEnabled: true,
  bevelThickness: 0.008,
  bevelSize: 0.006,
  bevelSegments: 2,
  curveSegments: 28,
});
frameGeo.translate(0, 0, -FRAME_DEPTH / 2);

const frameMat = new THREE.MeshStandardMaterial({
  color: 0x1e2736,
  metalness: 0.78,
  roughness: 0.30,
});
const frameMesh = new THREE.Mesh(frameGeo, frameMat);
frameMesh.renderOrder = 20;
cardGroup.add(frameMesh);

// Ultra-thin frosted hairline along the inner front edge
const hairlineShape = createRoundedRectShape(CARD_W + 0.012, CARD_H + 0.012, CARD_RADIUS + 0.006);
hairlineShape.holes.push(createRoundedRectPath(CARD_W - 0.006, CARD_H - 0.006, CARD_RADIUS - 0.003));
const hairlineGeo = new THREE.ShapeGeometry(hairlineShape, 32);
const hairlineMat = new THREE.MeshBasicMaterial({
  color: 0x9ab8d9,
  transparent: true,
  opacity: 0.34,
  depthWrite: false,
  side: THREE.FrontSide,
});
const hairlineMesh = new THREE.Mesh(hairlineGeo, hairlineMat);
hairlineMesh.position.z = FRAME_DEPTH / 2 + 0.009;
hairlineMesh.renderOrder = 21;
dioramaGroup.add(hairlineMesh);

// Clean Parchment-Style Back Panel
function createParchmentTexture() {
  const w = 1024;
  const h = 1526;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // Warm cream parchment gradient
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#f8f2e4');
  grad.addColorStop(0.5, '#f2e9d6');
  grad.addColorStop(1, '#eae0c8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle radial vignette for paper depth
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.48, w * 0.18, w * 0.5, h * 0.5, h * 0.65);
  vig.addColorStop(0, 'rgba(255, 252, 244, 0.25)');
  vig.addColorStop(1, 'rgba(155, 132, 96, 0.16)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // Fine procedural paper grain
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < data.length; i += 4) {
    const n = (rand() - 0.5) * 9;
    data[i] = Math.max(0, Math.min(255, data[i] + n));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + n));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + n - 1));
  }
  ctx.putImageData(imgData, 0, 0);

  // Delicate double-line gold border
  const gold = '#a88952';
  const goldSoft = 'rgba(168, 137, 82, 0.55)';
  ctx.strokeStyle = gold;
  ctx.lineWidth = 3;
  ctx.strokeRect(58, 58, w - 116, h - 116);

  ctx.strokeStyle = goldSoft;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(72, 72, w - 144, h - 144);

  // Subtle corner diamond ornaments
  const corners = [
    [72, 72],
    [w - 72, 72],
    [72, h - 72],
    [w - 72, h - 72],
  ];
  ctx.fillStyle = gold;
  for (const [cx, cy] of corners) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-5, -5, 10, 10);
    ctx.restore();
  }

  // Detect browser language (Spanish if 'es*', otherwise fallback to English)
  const rawLang =
    (Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages[0]
      : navigator.language) || 'en';
  const isSpanish = rawLang.toLowerCase().startsWith('es');

  const copy = isSpanish
    ? {
        poem: [
          'El sol se ha ido,',
          'llueve sin parar,',
          'y esta postal',
          'se ha puesto a brillar.',
          'Hecha a mano,',
          'con arte y color,',
          'más un poco de código',
          'para el resplandor.',
        ],
        greeting: '¡Feliz Navidad!',
        signature: '~Lore 2026',
      }
    : {
        poem: [
          'The sun has quit,',
          'The rain is loud,',
          'This card is glowing,',
          'Fierce, and proud.',
          'Paint and spite and',
          'Some more code,',
          'Stand back!',
          'It might just explode.',
        ],
        greeting: 'Merry Christmas!',
        signature: '~Lore 2026',
      };

  // Large, phone-readable typography centered inside the gold border
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Decorative top star
  ctx.fillStyle = gold;
  ctx.font = '34px Georgia, serif';
  ctx.fillText('✦', w / 2, 190);

  // Poem body
  ctx.fillStyle = '#4a3b26';
  ctx.font = 'italic 56px Georgia, "Times New Roman", serif';
  const lineHeight = 88;
  const poemStartY = 310;
  copy.poem.forEach((line, idx) => {
    ctx.fillText(line, w / 2, poemStartY + idx * lineHeight);
  });

  // Divider rule
  const dividerY = poemStartY + (copy.poem.length - 1) * lineHeight + 92;
  ctx.strokeStyle = 'rgba(168, 137, 82, 0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 170, dividerY);
  ctx.lineTo(w / 2 + 170, dividerY);
  ctx.stroke();

  // Holiday greeting
  ctx.fillStyle = '#3d2e1b';
  ctx.font = 'italic bold 68px Georgia, "Times New Roman", serif';
  ctx.fillText(copy.greeting, w / 2, dividerY + 110);

  // Signature
  ctx.fillStyle = '#6b5638';
  ctx.font = '500 46px Georgia, "Times New Roman", serif';
  ctx.fillText(copy.signature, w / 2, dividerY + 205);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

const backGeo = new THREE.ShapeGeometry(
  createRoundedRectShape(CARD_W + 0.01, CARD_H + 0.01, CARD_RADIUS),
  32
);
// Normalize UVs on ShapeGeometry from [−w/2..w/2] to [0..1]
{
  const pos = backGeo.attributes.position;
  const uv = backGeo.attributes.uv;
  const bw = CARD_W + 0.01;
  const bh = CARD_H + 0.01;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, pos.getX(i) / bw + 0.5, pos.getY(i) / bh + 0.5);
  }
  uv.needsUpdate = true;
}

const backMat = new THREE.MeshBasicMaterial({
  map: createParchmentTexture(),
  side: THREE.FrontSide,
});
const backMesh = new THREE.Mesh(backGeo, backMat);
backMesh.position.z = -FRAME_DEPTH / 2 - 0.001;
backMesh.rotation.y = Math.PI;
backMesh.renderOrder = 19;
cardGroup.add(backMesh);

// ---------------------------------------------------------------------------
// 1. Procedural Sky Backdrop (no image file)
// ---------------------------------------------------------------------------
const skyGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
const skyMat = applyStencil(
  new THREE.ShaderMaterial({
    side: THREE.FrontSide,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uTopColor: { value: new THREE.Color('#041838') },
      uMidColor: { value: new THREE.Color('#194978') },
      uBotColor: { value: new THREE.Color('#7398ba') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uBotColor;
      varying vec2 vUv;

      // Subtle screen-space dither to eliminate 8-bit gradient banding
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453123);
      }

      void main() {
        float y = clamp(vUv.y, 0.0, 1.0);
        vec3 col = mix(uBotColor, uMidColor, smoothstep(0.0, 0.52, y));
        col = mix(col, uTopColor, smoothstep(0.45, 1.0, y));
        col += (hash(gl_FragCoord.xy) - 0.5) * (1.0 / 255.0);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  })
);
const skyMesh = new THREE.Mesh(skyGeo, skyMat);
skyMesh.renderOrder = 2;
dioramaGroup.add(skyMesh);

// ---------------------------------------------------------------------------
// 2 & 3. Load Layered Transparent PNGs + Custom Aurora Shader
// ---------------------------------------------------------------------------
const maxAniso = renderer.capabilities.getMaxAnisotropy();
const textureLoader = new THREE.TextureLoader();

function loadLayerTexture(path) {
  const tex = textureLoader.load(
    path,
    undefined,
    undefined,
    (err) => console.error(`Failed to load texture: ${path}`, err)
  );
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

const auroraTex = loadLayerTexture('./assets/aurora.png');
const pinesTex = loadLayerTexture('./assets/pines.png');
const treeTex = loadLayerTexture('./assets/tree.png');
const charactersTex = loadLayerTexture('./assets/characters.png');
const snowGroundTex = loadLayerTexture('./assets/snow_ground.png');
const snowfallTex = loadLayerTexture('./assets/snowfall.png');

// Aurora with custom animated wave distortion, curtain shimmer, and slow hue/brightness pulse
const auroraGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
const auroraMat = applyStencil(
  new THREE.ShaderMaterial({
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    side: THREE.FrontSide,
    uniforms: {
      uTexture: { value: auroraTex },
      uTime: { value: 0 },
      uShimmerSpeed: { value: params.shimmerSpeed },
      uWaveAmp: { value: params.waveAmplitude },
      uBrightness: { value: params.auroraBrightness },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTexture;
      uniform float uTime;
      uniform float uShimmerSpeed;
      uniform float uWaveAmp;
      uniform float uBrightness;
      varying vec2 vUv;

      void main() {
        float t = uTime * uShimmerSpeed;
        vec2 uv = vUv;

        // Gentle horizontal wave distortion and vertical ripple
        float hWave = sin(uv.y * 9.0 + t * 0.65) * 0.011 * uWaveAmp;
        hWave += sin(uv.y * 17.0 - t * 0.42 + uv.x * 4.0) * 0.0045 * uWaveAmp;
        float vWave = cos(uv.x * 7.5 + t * 0.35) * 0.007 * uWaveAmp;

        vec2 sampleUv = clamp(vec2(uv.x + hWave, uv.y + vWave), 0.0, 1.0);
        vec4 texel = texture2D(uTexture, sampleUv);

        // Soft vertical curtain shimmer traveling across the ribbons
        float curtainA = 0.5 + 0.5 * sin(uv.x * 16.0 - t * 0.9 + sin(uv.y * 6.0 + t * 0.3) * 1.6);
        float curtainB = 0.5 + 0.5 * sin(uv.x * 29.0 + t * 0.65 + uv.y * 3.0);
        float shimmer = 0.80 + 0.24 * curtainA + 0.12 * curtainB;

        // Slow emerald-to-violet hue breathing
        float pulse = 0.5 + 0.5 * sin(t * 0.45 + uv.x * 2.2);
        vec3 emeraldTint = vec3(0.76, 1.08, 0.98);
        vec3 violetTint = vec3(1.06, 0.86, 1.16);
        vec3 hueShift = mix(emeraldTint, violetTint, pulse * 0.48);

        float alpha = texel.a;
        vec3 color = texel.rgb * hueShift * shimmer * uBrightness;

        // Premultiply by alpha and output linear additive energy (no gamma lift on soft tails)
        gl_FragColor = vec4(color * alpha, alpha);
      }
    `,
  })
);
const auroraMesh = new THREE.Mesh(auroraGeo, auroraMat);
auroraMesh.renderOrder = 3;
dioramaGroup.add(auroraMesh);

function createPlaneLayer(texture, renderOrder) {
  const geo = new THREE.PlaneGeometry(CARD_W, CARD_H);
  const mat = applyStencil(
    new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.FrontSide,
    })
  );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = renderOrder;
  dioramaGroup.add(mesh);
  return mesh;
}

const pinesMesh = createPlaneLayer(pinesTex, 4);
const treeMesh = createPlaneLayer(treeTex, 5);
const charactersMesh = createPlaneLayer(charactersTex, 7);
const snowGroundMesh = createPlaneLayer(snowGroundTex, 9);
const snowfallMesh = createPlaneLayer(snowfallTex, 10);
snowfallMesh.material.opacity = 0.55;

// Sync layer Z positions & perspective-compensated overscan
function syncLayerDepths() {
  skyMesh.position.z = params.skyZ;
  skyMesh.scale.setScalar(perspectiveScale(params.skyZ, 1.38));

  auroraMesh.position.z = params.auroraZ;
  auroraMesh.scale.setScalar(perspectiveScale(params.auroraZ, 1.22));

  pinesMesh.position.z = params.pinesZ;
  pinesMesh.scale.setScalar(perspectiveScale(params.pinesZ, 1.22));

  treeMesh.position.z = params.treeZ;
  treeMesh.scale.setScalar(perspectiveScale(params.treeZ, BASE_OVERSCAN));

  charactersMesh.position.z = params.charactersZ;
  charactersMesh.scale.setScalar(perspectiveScale(params.charactersZ, BASE_OVERSCAN));

  snowGroundMesh.position.z = params.snowGroundZ;
  snowGroundMesh.scale.setScalar(perspectiveScale(params.snowGroundZ, BASE_OVERSCAN));

  snowfallMesh.position.z = params.snowfallZ;
  snowfallMesh.scale.setScalar(perspectiveScale(params.snowfallZ, 1.18));
}
syncLayerDepths();

// ---------------------------------------------------------------------------
// 4. Warm Tree Light Twinkles & Character Star Glow
// ---------------------------------------------------------------------------
function createRadialGlowTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, 'rgba(255, 250, 230, 1.0)');
  grad.addColorStop(0.18, 'rgba(255, 232, 175, 0.82)');
  grad.addColorStop(0.45, 'rgba(255, 205, 115, 0.42)');
  grad.addColorStop(0.75, 'rgba(255, 178, 82, 0.12)');
  grad.addColorStop(1.0, 'rgba(255, 165, 65, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const glowTex = createRadialGlowTexture();
const glowSprites = [];

function addLightSprite(parent, uvX, uvY, { color, baseScale, baseOpacity, renderOrder, zOffset = 0.015 }) {
  const mat = applyStencil(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(color),
      transparent: true,
      opacity: baseOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })
  );
  const sprite = new THREE.Sprite(mat);
  sprite.position.set(
    (uvX - 0.5) * CARD_W,
    (uvY - 0.5) * CARD_H,
    zOffset
  );
  sprite.scale.set(baseScale, baseScale, 1);
  sprite.renderOrder = renderOrder;
  parent.add(sprite);

  glowSprites.push({
    sprite,
    baseScale,
    baseOpacity,
    phaseA: Math.random() * Math.PI * 2,
    phaseB: Math.random() * Math.PI * 2,
    speedA: 1.4 + Math.random() * 1.4,
    speedB: 2.9 + Math.random() * 2.1,
  });
}

// Warm gold string-light bulbs on tree.png
const warmGoldBulbs = [
  [0.635, 0.808],
  [0.768, 0.772],
  [0.755, 0.703],
  [0.835, 0.676],
  [0.512, 0.646],
  [0.684, 0.646],
  [0.830, 0.596],
  [0.648, 0.539],
  [0.516, 0.498],
  [0.467, 0.377],
  [0.865, 0.379],
];
for (const [u, v] of warmGoldBulbs) {
  addLightSprite(treeMesh, u, v, {
    color: 0xffd27a,
    baseScale: 0.30,
    baseOpacity: 0.78,
    renderOrder: 6,
  });
}

// Warm rose-pink garland bulbs on tree.png
const roseGarlandBulbs = [
  [0.556, 0.722],
  [0.626, 0.672],
  [0.810, 0.644],
  [0.494, 0.415],
  [0.885, 0.394],
];
for (const [u, v] of roseGarlandBulbs) {
  addLightSprite(treeMesh, u, v, {
    color: 0xffa8a0,
    baseScale: 0.25,
    baseOpacity: 0.65,
    renderOrder: 6,
  });
}

// Golden star held by the character on characters.png
addLightSprite(charactersMesh, 0.606, 0.543, {
  color: 0xffe296,
  baseScale: 0.66,
  baseOpacity: 0.88,
  renderOrder: 8,
});

// ---------------------------------------------------------------------------
// 5. 3D Falling Snow Particle System (THREE.Points)
// ---------------------------------------------------------------------------
const SNOW_COUNT = 260;
const snowPositions = new Float32Array(SNOW_COUNT * 3);
const snowSizes = new Float32Array(SNOW_COUNT);
const snowAlphas = new Float32Array(SNOW_COUNT);
const snowMeta = [];

const snowHalfW = CARD_W * 0.65;
const snowHalfH = CARD_H * 0.60;

for (let i = 0; i < SNOW_COUNT; i++) {
  const x = (Math.random() * 2 - 1) * snowHalfW;
  const y = (Math.random() * 2 - 1) * snowHalfH;
  const z = -0.55 + Math.random() * 0.58; // Behind characters, between tree & pines, and gently in front
  snowPositions[i * 3] = x;
  snowPositions[i * 3 + 1] = y;
  snowPositions[i * 3 + 2] = z;

  const depthFactor = THREE.MathUtils.mapLinear(z, -0.55, 0.03, 0.55, 1.35);
  snowSizes[i] = (4.5 + Math.random() * 7.5) * depthFactor;
  snowAlphas[i] = 0.35 + Math.random() * 0.55;

  snowMeta.push({
    baseX: x,
    speedY: 0.22 + Math.random() * 0.34 * depthFactor,
    driftAmp: 0.08 + Math.random() * 0.14,
    driftFreq: 0.45 + Math.random() * 0.65,
    phase: Math.random() * Math.PI * 2,
  });
}

const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
snowGeo.setAttribute('aSize', new THREE.BufferAttribute(snowSizes, 1));
snowGeo.setAttribute('aAlpha', new THREE.BufferAttribute(snowAlphas, 1));

const snowMat = applyStencil(
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uPixelRatio: { value: renderer.getPixelRatio() },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      uniform float uPixelRatio;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = max(aSize * uPixelRatio * (9.0 / max(-mvPosition.z, 0.5)), 2.5);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float dist = length(c);
        if (dist > 0.5) discard;
        float soft = smoothstep(0.5, 0.12, dist);
        gl_FragColor = vec4(vec3(0.96, 0.98, 1.0), soft * vAlpha);
      }
    `,
  })
);
const snowPoints = new THREE.Points(snowGeo, snowMat);
snowPoints.renderOrder = 11;
dioramaGroup.add(snowPoints);

// ---------------------------------------------------------------------------
// 6. Holographic Foil Sheen Overlay
// ---------------------------------------------------------------------------
const foilGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
const foilMat = applyStencil(
  new THREE.ShaderMaterial({
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    side: THREE.FrontSide,
    uniforms: {
      uTilt: { value: new THREE.Vector2(0, 0) },
      uTime: { value: 0 },
      uIntensity: { value: params.foilIntensity },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec2 uTilt;
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;

      // Pastel thin-film cosine palette (ice-cyan, lavender, champagne-gold)
      vec3 iriPalette(float t) {
        vec3 a = vec3(0.76, 0.78, 0.84);
        vec3 b = vec3(0.24, 0.22, 0.26);
        vec3 c = vec3(1.0, 1.0, 1.0);
        vec3 d = vec3(0.08, 0.36, 0.68);
        return a + b * cos(6.28318 * (c * t + d));
      }

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        vec2 uv = vUv;
        float diag = (uv.x * 0.72 + uv.y * 0.69);

        // Angle-dependent band position gliding across the card as it tilts
        float bandCenter = 0.72 + uTilt.x * 0.85 - uTilt.y * 0.55;
        float distA = diag - bandCenter;
        float bandPrimary = exp(-distA * distA * 24.0);

        float distB = diag - (bandCenter - 0.34);
        float bandSecondary = exp(-distB * distB * 55.0) * 0.45;

        float sheenMask = bandPrimary + bandSecondary;
        float colorPhase = diag * 1.45 + uTilt.x * 1.8 - uTilt.y * 1.1 + uTime * 0.04;
        vec3 iridescence = iriPalette(colorPhase);

        // Delicate foil micro-sparkles activated inside the sheen band
        vec2 cell = floor(uv * vec2(96.0, 142.0));
        float rnd = hash21(cell);
        float sparkle = step(0.985, rnd) * (0.4 + 0.6 * sin(uTime * 3.2 + rnd * 62.83));

        float tiltEnergy = clamp(length(uTilt) * 2.1 + 0.16, 0.16, 1.0);
        vec3 col = iridescence * (sheenMask * 0.92 + sparkle * sheenMask * 1.35) * uIntensity * tiltEnergy;

        // Subtle crisp white-silver specular core
        col += vec3(0.96, 0.98, 1.0) * exp(-distA * distA * 120.0) * uIntensity * 0.42 * tiltEnergy;

        // Output linear additive energy (no gamma lift so the midnight sky stays deep & rich)
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
);
const foilMesh = new THREE.Mesh(foilGeo, foilMat);
foilMesh.position.z = 0.035;
foilMesh.renderOrder = 12;
dioramaGroup.add(foilMesh);

// ---------------------------------------------------------------------------
// Interaction: Tilt, Touch Drag, Double-Click / Button Flip, Coordinate Picker
// ---------------------------------------------------------------------------
let targetTiltX = 0; // Pitch (rotation.x)
let targetTiltY = 0; // Yaw (rotation.y)
let currentTiltX = 0;
let currentTiltY = 0;
let isFlipped = false;
let targetFlipY = 0;
let currentFlipY = 0;

let isPointerDown = false;
let isDragging = false;
let pointerDownPos = { x: 0, y: 0 };
let lastPointerTime = 0;
let lastTouchDragTime = 0;

const flipBtn = document.getElementById('flip-btn');
const coordToast = document.getElementById('coord-toast');

function toggleFlip() {
  isFlipped = !isFlipped;
  targetFlipY = isFlipped ? Math.PI : 0;
  flipBtn.classList.toggle('is-flipped', isFlipped);
  flipBtn.querySelector('span').textContent = isFlipped ? 'Show Front' : 'Flip Card';
}

flipBtn.addEventListener('click', toggleFlip);

canvas.addEventListener('dblclick', () => {
  if (!params.logCoordinates) {
    toggleFlip();
  }
});

function setTiltFromClient(clientX, clientY, strength = 1.0) {
  const nx = (clientX / window.innerWidth) * 2 - 1;
  const ny = (clientY / window.innerHeight) * 2 - 1;
  const maxAngle = 0.36 * params.parallaxIntensity * strength;
  targetTiltY = THREE.MathUtils.clamp(nx * maxAngle, -0.55, 0.55);
  targetTiltX = THREE.MathUtils.clamp(ny * maxAngle * 0.85, -0.45, 0.45);
  lastPointerTime = performance.now();
}

canvas.addEventListener('pointerdown', (e) => {
  isPointerDown = true;
  isDragging = false;
  pointerDownPos = { x: e.clientX, y: e.clientY };
});

window.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') {
    setTiltFromClient(e.clientX, e.clientY, 1.0);
  } else if (isPointerDown) {
    const dx = e.clientX - pointerDownPos.x;
    const dy = e.clientY - pointerDownPos.y;
    if (Math.hypot(dx, dy) > 4) isDragging = true;
    lastTouchDragTime = performance.now();
    setTiltFromClient(e.clientX, e.clientY, 1.25);
  }
});

window.addEventListener('pointerup', () => {
  isPointerDown = false;
});

window.addEventListener('pointercancel', () => {
  isPointerDown = false;
});

window.addEventListener('pointerleave', () => {
  if (!gyroActive) {
    targetTiltX = 0;
    targetTiltY = 0;
  }
});

// Gyroscope / DeviceOrientation tilt by default with automatic fallback
const GYRO_FALLBACK_MS = 800;
const TOUCH_OVERRIDE_COOLDOWN_MS = 800;
let gyroActive = false;
let gyroFallbackTimer = null;
let gyroListening = false;
let gyroPermissionResolved = false;
let gyroPermissionInFlight = false;
let baseBeta = null;
let lastGyroTime = 0;

function getScreenAngle() {
  if (screen.orientation && typeof screen.orientation.angle === 'number') {
    return screen.orientation.angle;
  }
  return typeof window.orientation === 'number' ? window.orientation : 0;
}

function stopGyroscopeFallback() {
  if (gyroFallbackTimer !== null) {
    clearTimeout(gyroFallbackTimer);
    gyroFallbackTimer = null;
  }
  if (gyroListening && !gyroActive) {
    window.removeEventListener('deviceorientation', handleDeviceOrientation);
    gyroListening = false;
  }
}

function handleDeviceOrientation(e) {
  if (
    e.beta == null ||
    e.gamma == null ||
    !Number.isFinite(e.beta) ||
    !Number.isFinite(e.gamma)
  ) {
    return;
  }

  const now = performance.now();
  lastGyroTime = now;

  if (!gyroActive) {
    gyroActive = true;
    if (gyroFallbackTimer !== null) {
      clearTimeout(gyroFallbackTimer);
      gyroFallbackTimer = null;
    }
  }

  // Let touch-drag cleanly override the gyroscope while dragging and briefly after release
  if (isPointerDown || now - lastTouchDragTime < TOUCH_OVERRIDE_COOLDOWN_MS) {
    return;
  }

  // Normalize pitch/roll for portrait vs landscape screen orientations
  const angle = ((getScreenAngle() % 360) + 360) % 360;
  let pitch = e.beta;
  let roll = e.gamma;
  if (angle === 90) {
    pitch = -e.gamma;
    roll = e.beta;
  } else if (angle === 270) {
    pitch = e.gamma;
    roll = -e.beta;
  } else if (angle === 180) {
    pitch = -e.beta;
    roll = -e.gamma;
  }

  // Calibrate neutral hold pitch on first reading and gently adapt to posture shifts
  const clampedPitch = THREE.MathUtils.clamp(pitch, 10, 80);
  if (baseBeta === null) {
    baseBeta = clampedPitch;
  } else {
    baseBeta = THREE.MathUtils.lerp(baseBeta, clampedPitch, 0.0025);
  }

  const normY = THREE.MathUtils.clamp(roll / 28, -1, 1);
  const normX = THREE.MathUtils.clamp(-(pitch - baseBeta) / 28, -1, 1);

  targetTiltY = THREE.MathUtils.clamp(normY * 0.42 * params.parallaxIntensity, -0.55, 0.55);
  targetTiltX = THREE.MathUtils.clamp(normX * 0.36 * params.parallaxIntensity, -0.45, 0.45);
}

window.addEventListener('orientationchange', () => {
  baseBeta = null;
});

function startGyroscope() {
  if (gyroListening) return;
  gyroListening = true;
  window.addEventListener('deviceorientation', handleDeviceOrientation, { passive: true });
  gyroFallbackTimer = setTimeout(() => {
    if (!gyroActive) {
      stopGyroscopeFallback();
    }
  }, GYRO_FALLBACK_MS);
}

async function tryRequestGyroPermission() {
  if (gyroPermissionResolved || gyroPermissionInFlight || gyroActive) return;
  gyroPermissionInFlight = true;
  try {
    const res = await DeviceOrientationEvent.requestPermission();
    gyroPermissionResolved = true;
    if (res === 'granted') {
      startGyroscope();
    } else {
      stopGyroscopeFallback();
    }
  } catch {
    // Permission denied or requires a user gesture; stay on touch-drag / mouse-move silently
  } finally {
    gyroPermissionInFlight = false;
  }
}

const isTouchDevice = window.matchMedia('(pointer: coarse) and (hover: none)').matches;

if (isTouchDevice && typeof DeviceOrientationEvent !== 'undefined') {
  if (typeof DeviceOrientationEvent.requestPermission === 'function') {
    // iOS 13+ Safari: attempt once silently, and if needed retry on first user gesture
    tryRequestGyroPermission();
    const requestOnGesture = () => {
      if (!gyroPermissionResolved && !gyroActive) {
        tryRequestGyroPermission();
      }
    };
    window.addEventListener('touchend', requestOnGesture, { passive: true, once: true });
    window.addEventListener('click', requestOnGesture, { passive: true, once: true });
  } else {
    // Android Chrome / Firefox and other browsers without explicit permission gate
    startGyroscope();
  }
}

window.addEventListener('resize', () => {
  updateCameraDistance();
  snowMat.uniforms.uPixelRatio.value = renderer.getPixelRatio();
});

// ---------------------------------------------------------------------------
// Debug Panel & Coordinate Picker (enabled only with ?debug=true)
// ---------------------------------------------------------------------------
if (isDebug) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pickableLayers = {
    tree: treeMesh,
    characters: charactersMesh,
    pines: pinesMesh,
    aurora: auroraMesh,
    snowGround: snowGroundMesh,
  };

  canvas.addEventListener('click', (e) => {
    if (!params.logCoordinates || isDragging || isFlipped) return;

    const targetMesh = pickableLayers[params.pickLayer];
    if (!targetMesh) return;

    ndc.x = (e.clientX / window.innerWidth) * 2 - 1;
    ndc.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);

    const hits = raycaster.intersectObject(targetMesh, false);
    if (hits.length > 0) {
      const hit = hits[0];
      const localPt = targetMesh.worldToLocal(hit.point.clone());
      const info = {
        layer: params.pickLayer,
        uv: hit.uv
          ? { x: Number(hit.uv.x.toFixed(4)), y: Number(hit.uv.y.toFixed(4)) }
          : null,
        local: {
          x: Number(localPt.x.toFixed(4)),
          y: Number(localPt.y.toFixed(4)),
          z: Number(localPt.z.toFixed(4)),
        },
        world: {
          x: Number(hit.point.x.toFixed(4)),
          y: Number(hit.point.y.toFixed(4)),
          z: Number(hit.point.z.toFixed(4)),
        },
      };
      console.log('[Card Coordinate Picker]', info);
      coordToast.hidden = false;
      coordToast.textContent =
        `${info.layer}  |  UV (${info.uv.x}, ${info.uv.y})\n` +
        `local (${info.local.x}, ${info.local.y}, ${info.local.z})  ·  world (${info.world.x}, ${info.world.y}, ${info.world.z})`;
    }
  });

  import('lil-gui').then(({ default: GUI }) => {
    const gui = new GUI({ title: 'Card Controls' });

    const fDepth = gui.addFolder('Layer Z-Depths');
    fDepth.add(params, 'skyZ', -1.4, -0.3, 0.01).name('Sky Z').onChange(syncLayerDepths);
    fDepth.add(params, 'auroraZ', -1.2, -0.2, 0.01).name('Aurora Z').onChange(syncLayerDepths);
    fDepth.add(params, 'pinesZ', -0.9, -0.1, 0.01).name('Pines Z').onChange(syncLayerDepths);
    fDepth.add(params, 'treeZ', -0.6, 0.02, 0.01).name('Tree Z').onChange(syncLayerDepths);
    fDepth.add(params, 'charactersZ', -0.2, 0.035, 0.005).name('Characters Z').onChange(syncLayerDepths);
    fDepth.add(params, 'snowGroundZ', -0.15, 0.038, 0.005).name('Snow Sack Z').onChange(syncLayerDepths);
    fDepth.add(params, 'snowfallZ', -0.4, 0.035, 0.005).name('Snowfall PNG Z').onChange(syncLayerDepths);
    fDepth.close();

    const fMotion = gui.addFolder('Parallax & Motion');
    fMotion.add(params, 'parallaxIntensity', 0, 2.0, 0.05).name('Parallax');
    fMotion.add(params, 'returnSpeed', 0.5, 8.0, 0.1).name('Return Speed');
    fMotion.add(params, 'idleFloat', 0, 0.12, 0.005).name('Idle Float');

    const fAurora = gui.addFolder('Aurora');
    fAurora.add(params, 'shimmerSpeed', 0, 3.0, 0.05).name('Shimmer Speed').onChange((v) => {
      auroraMat.uniforms.uShimmerSpeed.value = v;
    });
    fAurora.add(params, 'waveAmplitude', 0, 2.5, 0.05).name('Wave Amp').onChange((v) => {
      auroraMat.uniforms.uWaveAmp.value = v;
    });
    fAurora.add(params, 'auroraBrightness', 0, 2.0, 0.05).name('Brightness').onChange((v) => {
      auroraMat.uniforms.uBrightness.value = v;
    });

    const fLights = gui.addFolder('Lights & Twinkle');
    fLights.add(params, 'glowBrightness', 0, 2.5, 0.05).name('Glow Brightness');
    fLights.add(params, 'twinkleSpeed', 0, 3.0, 0.05).name('Twinkle Speed');
    fLights.add(params, 'glowSize', 0.4, 2.0, 0.05).name('Glow Size');

    const fFoil = gui.addFolder('Holographic Foil');
    fFoil.add(params, 'foilIntensity', 0, 0.9, 0.02).name('Foil Intensity').onChange((v) => {
      foilMat.uniforms.uIntensity.value = v;
    });

    const fPick = gui.addFolder('Coordinate Picker');
    fPick.add(params, 'logCoordinates').name('Log UV / 3D Coords').onChange((enabled) => {
      canvas.classList.toggle('pick-mode', enabled);
      if (!enabled) {
        coordToast.hidden = true;
      } else {
        coordToast.hidden = false;
        coordToast.textContent = `Pick mode active — click on "${params.pickLayer}" layer to log UV & 3D coordinates.`;
      }
    });
    fPick.add(params, 'pickLayer', Object.keys(pickableLayers)).name('Target Layer').onChange((layer) => {
      if (params.logCoordinates) {
        coordToast.textContent = `Pick mode active — click on "${layer}" layer to log UV & 3D coordinates.`;
      }
    });

    let toastTimer = null;
    const guiActions = {
      async copySettingsJson() {
        const { logCoordinates, pickLayer, ...settings } = params;
        const json = JSON.stringify(settings, null, 2);
        let copied = false;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(json);
            copied = true;
          }
        } catch {
          copied = false;
        }
        if (!copied) {
          const ta = document.createElement('textarea');
          ta.value = json;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          try {
            copied = document.execCommand('copy');
          } catch {
            copied = false;
          }
          document.body.removeChild(ta);
        }
        console.log('[Card Settings JSON]\n' + json);
        coordToast.hidden = false;
        coordToast.textContent = copied
          ? 'Copied settings JSON to clipboard! (Also logged to console)'
          : 'Clipboard blocked — settings JSON logged to browser console.';
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
          if (params.logCoordinates) {
            coordToast.textContent = `Pick mode active — click on "${params.pickLayer}" layer to log UV & 3D coordinates.`;
          } else {
            coordToast.hidden = true;
          }
        }, 2600);
      },
    };
    gui.add(guiActions, 'copySettingsJson').name('Copy Settings JSON');

    if (window.innerWidth < 760) {
      gui.close();
    }
  });
}

// ---------------------------------------------------------------------------
// Animation Loop
// ---------------------------------------------------------------------------
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  // Gently ease tilt back toward center when idle (unless gyroscope is actively driving tilt)
  const now = performance.now();
  const idleMs = now - lastPointerTime;
  const gyroStreaming = gyroActive && now - lastGyroTime < 2000;
  if (idleMs > 1800 && !isPointerDown && !gyroStreaming) {
    targetTiltX = THREE.MathUtils.lerp(targetTiltX, 0, dt * params.returnSpeed * 0.45);
    targetTiltY = THREE.MathUtils.lerp(targetTiltY, 0, dt * params.returnSpeed * 0.45);
  }

  const damp = 1 - Math.exp(-params.returnSpeed * 1.45 * dt);
  currentTiltX = THREE.MathUtils.lerp(currentTiltX, targetTiltX, damp);
  currentTiltY = THREE.MathUtils.lerp(currentTiltY, targetTiltY, damp);

  // Smooth 180° flip easing
  const flipDamp = 1 - Math.exp(-6.2 * dt);
  currentFlipY = THREE.MathUtils.lerp(currentFlipY, targetFlipY, flipDamp);

  // Gentle ambient breathing motion
  const floatX = Math.sin(elapsed * 0.72) * params.idleFloat * 0.6;
  const floatY = Math.cos(elapsed * 0.56) * params.idleFloat;

  cardGroup.rotation.x = currentTiltX + floatX;
  cardGroup.rotation.y = currentTiltY + floatY + currentFlipY;
  cardGroup.position.y = Math.sin(elapsed * 0.9) * 0.04;

  // Hide front diorama when flipped past 90° so nothing bleeds through the parchment back
  dioramaGroup.visible = Math.cos(currentFlipY) > 0.0;

  // Aurora shader uniforms
  auroraMat.uniforms.uTime.value = elapsed;

  // Holographic foil sheen tracks card tilt
  foilMat.uniforms.uTime.value = elapsed;
  foilMat.uniforms.uTilt.value.set(currentTiltY + floatY, currentTiltX + floatX);

  // Subtle parallax drift on background snowfall PNG
  snowfallMesh.position.y = Math.sin(elapsed * 0.18) * 0.04;
  snowfallMesh.position.x = Math.cos(elapsed * 0.14) * 0.03;

  // Twinkle tree string lights & character star
  const twT = elapsed * params.twinkleSpeed;
  for (let i = 0; i < glowSprites.length; i++) {
    const g = glowSprites[i];
    const wave =
      0.65 +
      0.23 * Math.sin(twT * g.speedA + g.phaseA) +
      0.12 * Math.sin(twT * g.speedB + g.phaseB);
    g.sprite.material.opacity = THREE.MathUtils.clamp(
      g.baseOpacity * wave * params.glowBrightness,
      0,
      1
    );
    const s = g.baseScale * (0.9 + 0.16 * wave) * params.glowSize;
    g.sprite.scale.set(s, s, 1);
  }

  // Update 3D falling snow particles
  const posAttr = snowGeo.attributes.position;
  const arr = posAttr.array;
  for (let i = 0; i < SNOW_COUNT; i++) {
    const m = snowMeta[i];
    let y = arr[i * 3 + 1] - m.speedY * dt;
    if (y < -snowHalfH) {
      y += snowHalfH * 2;
    }
    const x = m.baseX + Math.sin(elapsed * m.driftFreq + m.phase) * m.driftAmp;
    arr[i * 3] = x;
    arr[i * 3 + 1] = y;
  }
  posAttr.needsUpdate = true;

  renderer.render(scene, camera);
}

animate();
