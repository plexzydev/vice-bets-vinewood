import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { cloneNode, getManifest, loadModel } from './assets';
import { CHIP_NAMES, CHIP_VALUES } from './textures';

/**
 * Imágenes de las fichas reales (chips.glb) para el selector: se renderizan una sola vez,
 * fuera de pantalla, vistas desde arriba y un poco inclinadas.
 */
let pending: Promise<Record<number, string>> | null = null;

export function chipIcons(): Promise<Record<number, string>> {
  pending ??= (async () => {
    const [m, model] = await Promise.all([getManifest(), loadModel('chips')]);
    const size = 160;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(size, size, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.7;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x223322, 0.8));
    const key = new THREE.DirectionalLight(0xfff4e0, 2.2);
    key.position.set(0.3, 1, 0.6);
    scene.add(key);
    const d = m.chips.diameter, h = m.chips.height;
    const cam = new THREE.PerspectiveCamera(24, 1, 0.01, 2);
    const pitch = THREE.MathUtils.degToRad(62);
    const dist = (d * 0.62) / Math.tan(THREE.MathUtils.degToRad(12));
    cam.position.set(0, h / 2 + Math.sin(pitch) * dist, Math.cos(pitch) * dist);
    cam.lookAt(0, h / 2, 0);
    const out: Record<number, string> = {};
    for (const v of CHIP_VALUES) {
      const chip = cloneNode(model, CHIP_NAMES[v]);
      chip.rotation.y = -0.35;
      scene.add(chip);
      renderer.render(scene, cam);
      out[v] = renderer.domElement.toDataURL('image/png');
      scene.remove(chip);
    }
    scene.environment?.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    return out;
  })();
  return pending;
}
