import type * as THREE from 'three';
import {
  SPACE_FLIGHT_DURATION,
  SpaceThemeState,
  clamp,
  getDocumentSpaceTheme,
  lerp,
  spaceLoop,
  subscribeSpaceTheme
} from './SpaceScene';

export type RocketScene3DMode = 'hero' | 'mini';

export type RocketScene3DFallbackReason =
  | 'webgl-unavailable'
  | 'three-import-failed'
  | 'renderer-error'
  | 'context-lost';

export interface RocketScene3DOptions {
  onFallback?: (reason: RocketScene3DFallbackReason) => void;
  loadThree?: () => Promise<typeof THREE>;
  pauseWhenHeroCovers?: boolean;
}

export interface RocketScene3DMotionState {
  k: number;
  e: number;
  rx: number;
  ry: number;
  rz: number;
  hoverY: number;
  scaleFactor: number;
  spd: number;
}

export interface RocketScene3DInstance {
  readonly mode: RocketScene3DMode;
  active: boolean;
  t: number;
  boost: number;
  calm: number;
  fin: number;
  reset: () => void;
  resize: () => void;
  setTheme: (theme?: SpaceThemeState) => void;
  update: (dt: number) => void;
  dispose: () => void;
  isDisposed: () => boolean;
}

export const ROCKET3D_HERO_DURATION = SPACE_FLIGHT_DURATION;
export const ROCKET3D_MINI_DURATION = 1.4;

const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

export function computeRocket3DMotionState(
  t: number,
  mode: RocketScene3DMode,
  fin: number,
  calm: number
): RocketScene3DMotionState {
  const mini = mode === 'mini';
  const duration = mini ? ROCKET3D_MINI_DURATION : ROCKET3D_HERO_DURATION;
  const k = clamp(t / duration);
  const e = easeOutCubic(k);
  const finSq = fin * fin;
  const rx = lerp(mini ? -3 : -4.5, 0, e);
  const ry = lerp(mini ? -6 : -7, 0, e);
  const rz = lerp(mini ? -3 : -6, 0, e);
  const hoverY = Math.sin(t * 1.6) * 0.14 * e + finSq * 16;
  const baseScale = mini ? 0.55 : 0.62;
  const scaleFactor = baseScale * lerp(0.4, 1, e);
  const spd = (1 + (1 - e) * 3.2 + finSq * 6) * (1 - clamp(calm, 0, 1) * 0.75);

  return { k, e, rx, ry, rz, hoverY, scaleFactor, spd };
}

export function isWebGLAvailable(targetCanvas?: HTMLCanvasElement | null): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const probeCanvas = targetCanvas ?? document.createElement('canvas');
    if (typeof probeCanvas.getContext !== 'function') return false;
    const gl =
      probeCanvas.getContext('webgl2', { alpha: true, antialias: true }) ||
      probeCanvas.getContext('webgl', { alpha: true, antialias: true }) ||
      probeCanvas.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

function disposeMaterialAndTextures(material: THREE.Material, disposedTextures: Set<THREE.Texture>): void {
  const candidate = material as unknown as Record<string, unknown>;
  const textureKeys = [
    'map',
    'alphaMap',
    'aoMap',
    'bumpMap',
    'displacementMap',
    'emissiveMap',
    'envMap',
    'lightMap',
    'metalnessMap',
    'normalMap',
    'roughnessMap',
    'specularMap'
  ];
  for (const key of textureKeys) {
    const tex = candidate[key];
    if (tex && typeof (tex as THREE.Texture).dispose === 'function') {
      const texture = tex as THREE.Texture;
      if (!disposedTextures.has(texture)) {
        disposedTextures.add(texture);
        texture.dispose();
      }
    }
  }
  material.dispose();
}

function disposeSceneResources(
  root: THREE.Object3D,
  extraTextures: THREE.Texture[] = [],
  extraGeometries: THREE.BufferGeometry[] = [],
  extraMaterials: THREE.Material[] = []
): void {
  const geometries = new Set<THREE.BufferGeometry>(extraGeometries);
  const materials = new Set<THREE.Material>(extraMaterials);
  const textures = new Set<THREE.Texture>(extraTextures);

  root.traverse(obj => {
    const meshLike = obj as unknown as {
      geometry?: THREE.BufferGeometry;
      material?: THREE.Material | THREE.Material[];
    };
    if (meshLike.geometry && typeof meshLike.geometry.dispose === 'function') {
      geometries.add(meshLike.geometry);
    }
    if (meshLike.material) {
      if (Array.isArray(meshLike.material)) {
        for (const m of meshLike.material) {
          if (m && typeof m.dispose === 'function') materials.add(m);
        }
      } else if (typeof meshLike.material.dispose === 'function') {
        materials.add(meshLike.material);
      }
    }
  });

  for (const mat of materials) {
    disposeMaterialAndTextures(mat, textures);
  }
  for (const geo of geometries) {
    geo.dispose();
  }
  for (const tex of textures) {
    tex.dispose();
  }
}

export async function createRocketScene3D(
  canvas: HTMLCanvasElement,
  mode: RocketScene3DMode,
  options: RocketScene3DOptions = {}
): Promise<RocketScene3DInstance | null> {
  if (!isWebGLAvailable(canvas)) {
    options.onFallback?.('webgl-unavailable');
    return null;
  }

  let T: typeof THREE;
  try {
    T = await (options.loadThree ? options.loadThree() : import('three'));
  } catch {
    options.onFallback?.('three-import-failed');
    return null;
  }

  const mini = mode === 'mini';
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
  } catch {
    options.onFallback?.('renderer-error');
    return null;
  }

  renderer.setPixelRatio(Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(32, 1, 0.1, 120);
  let baseZ = mini ? 11 : 13;

  // Tilted space flight container matching MoraRocketMark heading (~-0.5 rad)
  const flightGroup = new T.Group();
  flightGroup.rotation.z = -0.5;
  scene.add(flightGroup);

  const rocketGroup = new T.Group();
  const bodyGroup = new T.Group();
  const modelGroup = new T.Group();
  flightGroup.add(rocketGroup);
  rocketGroup.add(bodyGroup);
  bodyGroup.add(modelGroup);
  modelGroup.position.y = -1.6;

  const baseRocketScale = mini ? 0.55 : 0.62;
  rocketGroup.scale.setScalar(baseRocketScale);

  // Calibrated lighting for Three.js modern physical units
  const ambientLight = new T.AmbientLight(0xb9a8ff, 1.1);
  scene.add(ambientLight);
  const keyLight = new T.DirectionalLight(0xffffff, 3.1);
  keyLight.position.set(4, 6, 8);
  scene.add(keyLight);
  const rimLight = new T.DirectionalLight(0x38bdf8, 1.9);
  rimLight.position.set(-6, 2, -4);
  scene.add(rimLight);

  // Soft radial glow CanvasTexture shared by flame sprites, arc tips & exhaust particles
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 64;
  glowCanvas.height = 64;
  const gCtx = glowCanvas.getContext('2d');
  if (gCtx) {
    const grad = gCtx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    gCtx.fillStyle = grad;
    gCtx.fillRect(0, 0, 64, 64);
  }
  const glowTexture = new T.CanvasTexture(glowCanvas);
  glowTexture.colorSpace = T.SRGBColorSpace;

  const makePhysical = (
    color: number,
    overrides: Partial<THREE.MeshPhysicalMaterialParameters> = {}
  ) =>
    new T.MeshPhysicalMaterial({
      color,
      metalness: 0.2,
      roughness: 0.3,
      clearcoat: 0.8,
      clearcoatRoughness: 0.2,
      ...overrides
    });

  const hullMat = makePhysical(0xf3ebff);
  const violetMat = makePhysical(0x7135b5, { metalness: 0.4, roughness: 0.35 });
  const deepMat = makePhysical(0x261442, {
    metalness: 0.55,
    roughness: 0.4,
    side: T.DoubleSide
  });
  const portholeRimMat = makePhysical(0xa380fe, { metalness: 0.5 });
  const portholeGlassMat = new T.MeshStandardMaterial({
    color: 0xe9d5ff,
    emissive: 0x8b5cf6,
    emissiveIntensity: 1.05,
    roughness: 0.1
  });

  const buildLatheProfile = (pairs: ReadonlyArray<[number, number]>) =>
    new T.SplineCurve(pairs.map(([x, y]) => new T.Vector2(x, y))).getPoints(42);

  // Fuselage hull, nose cone, and nozzle collar
  modelGroup.add(
    new T.Mesh(
      new T.LatheGeometry(
        buildLatheProfile([
          [0, 0],
          [0.56, 0],
          [0.64, 0.25],
          [0.69, 0.8],
          [0.7, 1.4],
          [0.66, 1.95],
          [0.6, 2.25]
        ]),
        64
      ),
      hullMat
    )
  );

  modelGroup.add(
    new T.Mesh(
      new T.LatheGeometry(
        buildLatheProfile([
          [0.6, 2.25],
          [0.52, 2.6],
          [0.38, 2.98],
          [0.19, 3.32],
          [0, 3.6]
        ]),
        64
      ),
      violetMat
    )
  );

  modelGroup.add(
    new T.Mesh(
      new T.LatheGeometry(
        buildLatheProfile([
          [0.3, 0.02],
          [0.36, -0.2],
          [0.46, -0.5],
          [0.52, -0.55],
          [0.46, -0.54],
          [0.38, -0.3],
          [0.26, -0.04]
        ]),
        48
      ),
      deepMat
    )
  );

  const addTorusRing = (
    radius: number,
    tube: number,
    yPos: number,
    mat: THREE.Material
  ) => {
    const mesh = new T.Mesh(new T.TorusGeometry(radius, tube, 14, 72), mat);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.y = yPos;
    modelGroup.add(mesh);
  };
  addTorusRing(0.7, 0.028, 1.12, violetMat);
  addTorusRing(0.59, 0.05, 0.04, deepMat);

  // Three beveled stabilizer fins matching MoraRocketMark wings
  const finShape = new T.Shape();
  finShape.moveTo(0, 1.15);
  finShape.lineTo(0.62, 0.35);
  finShape.lineTo(0.62, -0.38);
  finShape.lineTo(0, 0.08);
  finShape.closePath();

  const finGeo = new T.ExtrudeGeometry(finShape, {
    depth: 0.07,
    bevelEnabled: true,
    bevelSize: 0.03,
    bevelThickness: 0.03,
    bevelSegments: 2
  });
  finGeo.translate(0.55, 0, -0.035);
  for (let i = 0; i < 3; i++) {
    const finMesh = new T.Mesh(finGeo, violetMat);
    finMesh.rotation.y = (i * Math.PI * 2) / 3 + Math.PI / 2;
    modelGroup.add(finMesh);
  }

  // Luminous lilac porthole
  const porthole = new T.Group();
  porthole.position.set(0, 1.85, 0.64);
  modelGroup.add(porthole);

  const portholeBack = new T.Mesh(new T.CircleGeometry(0.27, 32), deepMat);
  portholeBack.position.z = 0.02;
  porthole.add(portholeBack);

  const portholeRim = new T.Mesh(new T.TorusGeometry(0.28, 0.05, 14, 40), portholeRimMat);
  portholeRim.position.z = 0.03;
  porthole.add(portholeRim);

  const portholeGlass = new T.Mesh(new T.SphereGeometry(0.22, 24, 16), portholeGlassMat);
  portholeGlass.scale.z = 0.45;
  portholeGlass.position.z = 0.05;
  porthole.add(portholeGlass);

  // Flame plume + sprites + flickering thruster light
  const flameGroup = new T.Group();
  flameGroup.position.y = -0.5;
  modelGroup.add(flameGroup);

  const makeFlameMat = (color: number) =>
    new T.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      side: T.DoubleSide
    });

  const addFlameCone = (radius: number, height: number, mat: THREE.MeshBasicMaterial) => {
    const mesh = new T.Mesh(new T.ConeGeometry(radius, height, 28, 1, true), mat);
    mesh.rotation.x = Math.PI;
    mesh.position.y = -height / 2;
    flameGroup.add(mesh);
    return mat;
  };

  const flameMats: THREE.MeshBasicMaterial[] = [
    addFlameCone(0.44, 2.3, makeFlameMat(0xf97316)),
    addFlameCone(0.25, 1.5, makeFlameMat(0xfde047)),
    addFlameCone(0.11, 0.8, makeFlameMat(0xffffff))
  ];

  const addFlameSprite = (color: number, scale: number, opacity: number) => {
    const mat = new T.SpriteMaterial({
      map: glowTexture,
      color,
      transparent: true,
      opacity,
      depthWrite: false
    });
    const sprite = new T.Sprite(mat);
    sprite.scale.setScalar(scale);
    sprite.position.y = -0.35;
    flameGroup.add(sprite);
    return mat;
  };

  const spriteMats: THREE.SpriteMaterial[] = [
    addFlameSprite(0xffa04a, 2.6, 0.9),
    addFlameSprite(0x8b5cf6, 5, 0.5)
  ];

  // Explicit decay=1 keeps thruster point light warm at model distances in modern Three.js
  const thrusterLight = new T.PointLight(0xff8a3d, 3.2, 8, 1);
  thrusterLight.position.set(0, -0.9, 0.6);
  modelGroup.add(thrusterLight);

  // Rotating purple & lilac fiber optic orbital arcs
  interface ArcHandle {
    group: THREE.Group;
    mat: THREE.MeshBasicMaterial;
    headMat: THREE.SpriteMaterial;
    speed: number;
  }
  const arcs: ArcHandle[] = [];
  const arcSpecs: ReadonlyArray<[number, number, number, number, number]> = [
    [1.95, 0.6, 0xa380fe, 1.2, -0.4],
    [2.2, 0.5, 0xe9d5ff, -0.9, 0.5]
  ];
  arcSpecs.forEach(([radius, arcFrac, color, rotX, rotZ], i) => {
    const group = new T.Group();
    group.rotation.set(rotX, 0, rotZ);
    rocketGroup.add(group);

    const mat = new T.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.8
    });
    const sweep = Math.PI * (1 + arcFrac);
    const arcMesh = new T.Mesh(new T.TorusGeometry(radius, 0.014, 8, 90, sweep), mat);
    group.add(arcMesh);

    const headMat = new T.SpriteMaterial({
      map: glowTexture,
      color,
      transparent: true,
      depthWrite: false
    });
    const headSprite = new T.Sprite(headMat);
    headSprite.scale.setScalar(0.45);
    headSprite.position.set(radius * Math.cos(sweep), radius * Math.sin(sweep), 0);
    group.add(headSprite);

    arcs.push({ group, mat, headMat, speed: (i ? -1 : 1) * (0.7 + i * 0.3) });
  });

  const isMobileViewport =
    typeof window !== 'undefined' ? window.innerWidth < 768 : false;

  // Exhaust particle cloud (reduced count on mobile)
  const particleCount = isMobileViewport ? (mini ? 45 : 90) : mini ? 70 : 150;
  const particlePos = new Float32Array(particleCount * 3);
  const particleCol = new Float32Array(particleCount * 3);
  const particleLife = new Float32Array(particleCount);
  const particleVel = new Float32Array(particleCount * 2);

  for (let i = 0; i < particleCount; i++) {
    particleLife[i] = -Math.random();
    particlePos[i * 3 + 1] = -999;
  }

  const exhaustGeo = new T.BufferGeometry();
  const exhaustPosAttr = new T.BufferAttribute(particlePos, 3);
  const exhaustColAttr = new T.BufferAttribute(particleCol, 3);
  exhaustGeo.setAttribute('position', exhaustPosAttr);
  exhaustGeo.setAttribute('color', exhaustColAttr);

  const exhaustMat = new T.PointsMaterial({
    map: glowTexture,
    size: mini ? 0.55 : 0.7,
    vertexColors: true,
    transparent: true,
    depthWrite: false
  });
  const exhaustPoints = new T.Points(exhaustGeo, exhaustMat);
  exhaustPoints.frustumCulled = false;
  flightGroup.add(exhaustPoints);

  // Slanted star streak lines (reduced count on mobile)
  const starCount = isMobileViewport ? (mini ? 55 : 150) : mini ? 90 : 280;
  const starCoords = new Float32Array(starCount * 3);
  const starSpeeds = new Float32Array(starCount);
  const starLines = new Float32Array(starCount * 6);
  const starColors = new Float32Array(starCount * 6);
  const xRange = mini ? 18 : 26;
  const yRange = mini ? 16 : 22;

  const starGeo = new T.BufferGeometry();
  const starPosAttr = new T.BufferAttribute(starLines, 3);
  const starColAttr = new T.BufferAttribute(starColors, 3);
  starGeo.setAttribute('position', starPosAttr);
  starGeo.setAttribute('color', starColAttr);

  const starMat = new T.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    depthWrite: false
  });
  const streakLines = new T.LineSegments(starGeo, starMat);
  streakLines.frustumCulled = false;
  flightGroup.add(streakLines);

  let isDarkTheme = getDocumentSpaceTheme().isDark;
  let disposed = false;
  let contextLost = false;

  const seedStars = () => {
    const palette: ReadonlyArray<[number, number, number]> = isDarkTheme
      ? [
          [0.49, 0.83, 0.99],
          [0.85, 0.71, 1],
          [1, 1, 1]
        ]
      : [
          [0.45, 0.3, 0.9],
          [0.3, 0.35, 0.8],
          [0.55, 0.35, 0.95]
        ];
    for (let i = 0; i < starCount; i++) {
      starCoords[i * 3] = (Math.random() * 2 - 1) * xRange;
      starCoords[i * 3 + 1] = (Math.random() * 2 - 1) * yRange;
      starCoords[i * 3 + 2] = -2 - Math.random() * 20;
      starSpeeds[i] = 3 + Math.random() * 9;
      const c = palette[i % 3];
      const k = 0.35 + Math.random() * 0.65;
      for (let v = 0; v < 2; v++) {
        const o = i * 6 + v * 3;
        const mul = v ? 0.1 : k;
        starColors[o] = c[0] * mul;
        starColors[o + 1] = c[1] * mul;
        starColors[o + 2] = c[2] * mul;
      }
    }
    starColAttr.needsUpdate = true;
  };

  const applyTheme = (theme: SpaceThemeState = getDocumentSpaceTheme()) => {
    if (disposed) return;
    isDarkTheme = theme.isDark;
    const blending: THREE.Blending = isDarkTheme ? T.AdditiveBlending : T.NormalBlending;

    for (const mat of flameMats) {
      mat.blending = blending;
      mat.needsUpdate = true;
    }
    for (const mat of spriteMats) {
      mat.blending = blending;
      mat.needsUpdate = true;
    }
    exhaustMat.blending = blending;
    exhaustMat.needsUpdate = true;
    starMat.blending = blending;
    starMat.needsUpdate = true;

    for (const arc of arcs) {
      arc.mat.blending = blending;
      arc.mat.needsUpdate = true;
      arc.headMat.blending = blending;
      arc.headMat.needsUpdate = true;
    }

    ambientLight.intensity = isDarkTheme ? 1.1 : 1.35;
    keyLight.intensity = isDarkTheme ? 3.1 : 2.6;
    rimLight.intensity = isDarkTheme ? 1.9 : 1.15;
    thrusterLight.intensity = isDarkTheme ? 3.2 : 1.75;
    seedStars();
  };

  const instance: RocketScene3DInstance = {
    mode,
    active: false,
    t: 0,
    boost: 0,
    calm: 0,
    fin: 0,
    reset() {
      instance.t = 0;
      instance.boost = 0;
      instance.fin = 0;
      instance.calm = 0;
    },
    resize() {
      if (disposed) return;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      renderer.setPixelRatio(
        Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2)
      );
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      baseZ = mini ? 11 : w / h < 0.8 ? 17 : 13;
      camera.updateProjectionMatrix();
    },
    setTheme(theme?: SpaceThemeState) {
      applyTheme(theme);
    },
    update(dt: number) {
      if (disposed || contextLost || !instance.active) return;

      // Pause mini refresh scene render while opaque hero loading overlay covers viewport
      if (
        mini &&
        options.pauseWhenHeroCovers !== false &&
        typeof document !== 'undefined' &&
        document.body.classList.contains('mj-g-open') &&
        !canvas.closest('.mj-global-refresh.banner')
      ) {
        return;
      }

      instance.t += dt;
      const t = instance.t;
      instance.fin = lerp(instance.fin, instance.boost, 1 - Math.exp(-dt * 3));
      const motion = computeRocket3DMotionState(t, mode, instance.fin, instance.calm);

      rocketGroup.position.set(motion.rx, motion.ry + motion.hoverY, motion.rz);
      rocketGroup.scale.setScalar(motion.scaleFactor);
      bodyGroup.rotation.y = t * 0.85;
      bodyGroup.rotation.z = Math.sin(t * 0.9) * 0.05;

      camera.position.set(Math.sin(t * 0.4) * 0.5, Math.cos(t * 0.33) * 0.25, baseZ);
      camera.lookAt(0, 0, 0);

      // Flame flicker & thruster light pulse
      const fk = 1 + Math.sin(t * 38) * 0.07 + Math.sin(t * 23) * 0.06;
      flameGroup.scale.set(
        1 + Math.sin(t * 31) * 0.05,
        fk * (0.9 + Math.min(motion.spd, 3) * 0.18),
        1
      );
      thrusterLight.intensity =
        (isDarkTheme ? 3.2 : 1.75) * (0.85 + Math.sin(t * 40) * 0.15);

      const finSq = instance.fin * instance.fin;
      arcs.forEach((arc, i) => {
        arc.group.rotation.z += dt * arc.speed;
        const opacity = (0.55 + Math.sin(t * 2 + i) * 0.25) * (1 - finSq);
        arc.mat.opacity = opacity;
        arc.headMat.opacity = opacity;
      });

      // Exhaust particles
      const nz = -2.1 * rocketGroup.scale.x;
      const bgR = isDarkTheme ? 0 : 0.92;
      const bgG = isDarkTheme ? 0 : 0.89;
      const bgB = isDarkTheme ? 0 : 1;

      for (let i = 0; i < particleCount; i++) {
        if (particleLife[i] < 0) {
          particleLife[i] += dt;
          if (particleLife[i] >= 0) {
            particleLife[i] = 0;
            particlePos[i * 3] = rocketGroup.position.x + (Math.random() - 0.5) * 0.3 * baseRocketScale;
            particlePos[i * 3 + 1] = rocketGroup.position.y + nz;
            particlePos[i * 3 + 2] =
              rocketGroup.position.z + (Math.random() - 0.5) * 0.3 * baseRocketScale;
            particleVel[i * 2] = (Math.random() - 0.5) * 0.9;
            particleVel[i * 2 + 1] = -(3 + Math.random() * 3);
          }
          continue;
        }

        particleLife[i] += dt * (0.85 + Math.random() * 0.2);
        if (particleLife[i] >= 1) {
          particleLife[i] = -Math.random() * 0.15;
          particlePos[i * 3 + 1] = -999;
          continue;
        }

        particlePos[i * 3] += particleVel[i * 2] * dt;
        particlePos[i * 3 + 1] += particleVel[i * 2 + 1] * dt * motion.spd * 0.7;

        const life = particleLife[i];
        const f = Math.pow(1 - life, 1.4);
        const r0 = lerp(1, 0.55, life);
        const g0 = lerp(0.75, 0.36, life);
        const b0 = lerp(0.3, 0.96, life);
        particleCol[i * 3] = lerp(bgR, r0, f);
        particleCol[i * 3 + 1] = lerp(bgG, g0, f);
        particleCol[i * 3 + 2] = lerp(bgB, b0, f);
      }
      exhaustPosAttr.needsUpdate = true;
      exhaustColAttr.needsUpdate = true;

      // Star streak lines
      for (let i = 0; i < starCount; i++) {
        let y = starCoords[i * 3 + 1] - starSpeeds[i] * dt * motion.spd;
        if (y < -yRange) {
          y = yRange;
          starCoords[i * 3] = (Math.random() * 2 - 1) * xRange;
        }
        starCoords[i * 3 + 1] = y;
        const x = starCoords[i * 3];
        const z = starCoords[i * 3 + 2];
        const len = 0.05 + starSpeeds[i] * motion.spd * 0.055;
        const o = i * 6;
        starLines[o] = x;
        starLines[o + 1] = y;
        starLines[o + 2] = z;
        starLines[o + 3] = x;
        starLines[o + 4] = y + len;
        starLines[o + 5] = z;
      }
      starPosAttr.needsUpdate = true;

      renderer.render(scene, camera);
    },
    isDisposed() {
      return disposed;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      instance.active = false;
      resizeObserver?.disconnect();
      resizeObserver = null;
      unsubTheme();
      unsubTick();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      disposeSceneResources(scene, [glowTexture], [finGeo, exhaustGeo, starGeo], [
        hullMat,
        violetMat,
        deepMat,
        portholeRimMat,
        portholeGlassMat,
        exhaustMat,
        starMat,
        ...flameMats,
        ...spriteMats,
        ...arcs.map(a => a.mat),
        ...arcs.map(a => a.headMat)
      ]);
      renderer.dispose();
    }
  };

  const handleContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
    options.onFallback?.('context-lost');
  };

  const handleContextRestored = () => {
    if (disposed) return;
    contextLost = false;
    instance.resize();
    instance.setTheme();
  };

  canvas.addEventListener('webglcontextlost', handleContextLost);
  canvas.addEventListener('webglcontextrestored', handleContextRestored);

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => instance.resize());
    resizeObserver.observe(canvas);
  }

  const unsubTheme = subscribeSpaceTheme(theme => {
    instance.setTheme(theme);
  });

  // Subscribe to single shared spaceLoop controller (tab visibility & reduced-motion handled centrally)
  const unsubTick = spaceLoop.subscribeTick(dt => {
    instance.update(dt);
  });

  instance.resize();
  instance.setTheme();

  return instance;
}
