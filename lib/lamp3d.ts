import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type LampRenderer = {
  renderSprite: (yawDeg: number) => string;
  usedModel: boolean;
  dispose: () => void;
};

const LAMP_HEIGHT_M = 0.32;
const RENDER_W = 640;
const RENDER_H = 1024;

function proceduralLamp(): THREE.Group {
  const g = new THREE.Group();

  const ceramic = new THREE.MeshStandardMaterial({
    color: 0xf1e9db,
    roughness: 0.42,
    metalness: 0.0,
  });

  const profile = [
    new THREE.Vector2(0.0001, 0.0),
    new THREE.Vector2(0.035, 0.006),
    new THREE.Vector2(0.06, 0.03),
    new THREE.Vector2(0.068, 0.07),
    new THREE.Vector2(0.06, 0.12),
    new THREE.Vector2(0.04, 0.16),
    new THREE.Vector2(0.02, 0.18),
    new THREE.Vector2(0.016, 0.185),
  ];
  g.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 64), ceramic));

  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.012, 0.014, 0.03, 24),
    new THREE.MeshStandardMaterial({ color: 0xd9cbb5, roughness: 0.5, metalness: 0.35 }),
  );
  neck.position.y = 0.2;
  g.add(neck);

  const shade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.075, 0.11, 64, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0xf7f0e3,
      roughness: 0.9,
      metalness: 0.0,
      emissive: 0xf0d9b5,
      emissiveIntensity: 0.22,
      side: THREE.DoubleSide,
    }),
  );
  shade.position.y = 0.265;
  g.add(shade);

  const glow = new THREE.PointLight(0xffd9a0, 0.35, 1.2, 2);
  glow.position.set(0, 0.265, 0);
  g.add(glow);

  return g;
}

function fitToSize(obj: THREE.Object3D, heightM: number): void {
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  box.getSize(size);
  if (size.y <= 0) return;
  obj.scale.setScalar(heightM / size.y);
  const box2 = new THREE.Box3().setFromObject(obj);
  const center = new THREE.Vector3();
  box2.getCenter(center);
  obj.position.x -= center.x;
  obj.position.z -= center.z;
  obj.position.y -= box2.min.y;
}

export async function createLampRenderer(
  glbUrl = "/products/lamp.glb",
  heightM = LAMP_HEIGHT_M,
): Promise<LampRenderer> {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(RENDER_W, RENDER_H);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, RENDER_W / RENDER_H, 0.01, 20);
  camera.position.set(0, 0.2, 0.8);
  camera.lookAt(0, 0.16, 0);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8073, 0.9));
  const key = new THREE.DirectionalLight(0xfff2dd, 2.2);
  key.position.set(-0.5, 1.0, 0.7);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 0.6);
  rim.position.set(0.6, 0.5, -0.6);
  scene.add(rim);

  let group: THREE.Object3D;
  let usedModel = false;
  try {
    const gltf = await new GLTFLoader().loadAsync(glbUrl);
    group = gltf.scene;
    fitToSize(group, heightM);
    group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (mat instanceof THREE.MeshStandardMaterial) mat.envMapIntensity = 0.6;
        }
      }
    });
    usedModel = true;
  } catch {
    group = proceduralLamp();
  }

  const pivot = new THREE.Group();
  pivot.add(group);
  scene.add(pivot);

  const tmp = document.createElement("canvas");
  tmp.width = RENDER_W;
  tmp.height = RENDER_H;
  const tctx = tmp.getContext("2d")!;

  function renderSprite(yawDeg: number): string {
    pivot.rotation.y = THREE.MathUtils.degToRad(yawDeg);
    renderer.render(scene, camera);

    tctx.clearRect(0, 0, RENDER_W, RENDER_H);
    tctx.drawImage(renderer.domElement, 0, 0);
    const data = tctx.getImageData(0, 0, RENDER_W, RENDER_H).data;

    let minX = RENDER_W;
    let minY = RENDER_H;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < RENDER_H; y += 2) {
      for (let x = 0; x < RENDER_W; x += 2) {
        if (data[(y * RENDER_W + x) * 4 + 3] > 10) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return renderer.domElement.toDataURL("image/png");

    const pad = 6;
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(RENDER_W - 1, maxX + pad);
    maxY = Math.min(RENDER_H - 1, maxY + pad);
    const cw = maxX - minX + 1;
    const ch = maxY - minY + 1;

    const out = document.createElement("canvas");
    out.width = cw;
    out.height = ch;
    out.getContext("2d")!.drawImage(tmp, minX, minY, cw, ch, 0, 0, cw, ch);
    return out.toDataURL("image/png");
  }

  return {
    renderSprite,
    get usedModel() {
      return usedModel;
    },
    dispose: () => renderer.dispose(),
  };
}
