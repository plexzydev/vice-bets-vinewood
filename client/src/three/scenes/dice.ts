import * as THREE from 'three';
import { Stage, tween, ease } from '../engine';
import { cloneNode, getManifest, loadModel } from '../assets';
import { feltPlane } from '../placeholders';

// Normal de cada cara según el contrato: +Y = 1, −Y = 6, +X = 3, −X = 4, +Z = 2, −Z = 5
const FACE_NORMAL: Record<number, THREE.Vector3> = {
  1: new THREE.Vector3(0, 1, 0), 6: new THREE.Vector3(0, -1, 0), 3: new THREE.Vector3(1, 0, 0),
  4: new THREE.Vector3(-1, 0, 0), 2: new THREE.Vector3(0, 0, 1), 5: new THREE.Vector3(0, 0, -1),
};

/** Orientación que deja la cara `n` hacia arriba, con un giro horizontal al azar. */
export function orientationFor(n: number, yaw: number): THREE.Quaternion {
  const up = new THREE.Quaternion().setFromUnitVectors(FACE_NORMAL[n], new THREE.Vector3(0, 1, 0));
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(up);
}

export class DiceScene {
  private dice: THREE.Object3D[] = [];
  private edge = 0.016;
  private constructor(readonly stage: Stage) {}

  static async create(container: HTMLElement): Promise<DiceScene> {
    const s = new DiceScene(new Stage(container, { fov: 32 }));
    const m = await getManifest();
    s.edge = m.dice.edge;
    const model = await loadModel('dice');
    s.stage.scene.add(feltPlane(0.9, 0.6));
    // Borde de la mesa
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.03, 0.02).translate(0, 0.015, -0.3), new THREE.MeshStandardMaterial({ color: '#2d1b10', roughness: 0.5 }));
    wall.castShadow = true;
    s.stage.scene.add(wall);
    for (let i = 0; i < 2; i++) {
      const d = cloneNode(model, 'Die');
      d.position.set(i === 0 ? -0.026 : 0.026, s.edge / 2, -0.01);
      d.quaternion.copy(orientationFor(i === 0 ? 5 : 2, 0.3 - i * 0.5));
      s.stage.scene.add(d);
      s.dice.push(d);
    }
    const fit = () => s.stage.frame(new THREE.Vector3(0, 0, -0.01), s.stage.camera.aspect < 1 ? 0.3 : 0.2, 64);
    s.stage.onResize = fit;
    fit();
    return s;
  }

  /** Tira los dos dados hasta mostrar los valores que decidió el servidor. */
  async roll(values: [number, number]): Promise<void> {
    const e = this.edge;
    await Promise.all(this.dice.map((d, i) => {
      const from = new THREE.Vector3((i === 0 ? -0.05 : 0.05) + (Math.random() - 0.5) * 0.02, e / 2 + 0.07, 0.1);
      const to = new THREE.Vector3((i === 0 ? -0.026 : 0.026) + (Math.random() - 0.5) * 0.016, e / 2, -0.02 + (Math.random() - 0.5) * 0.03);
      const qStart = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
      const qEnd = orientationFor(values[i], (Math.random() - 0.5) * 1.2);
      const axis = new THREE.Vector3(1, 0.3 * (i ? 1 : -1), 0.2).normalize();
      const turns = 3 + Math.random();
      return tween(1500 + i * 120, (k) => {
        const p = ease.outQuart(k);
        d.position.lerpVectors(from, to, p);
        // tres rebotes que se van achicando
        const b = k < 0.45 ? Math.sin((k / 0.45) * Math.PI) * 0.06 : k < 0.75 ? Math.sin(((k - 0.45) / 0.3) * Math.PI) * 0.018 : Math.sin(((k - 0.75) / 0.25) * Math.PI) * 0.004;
        d.position.y = e / 2 + b + (1 - k) * 0.01;
        const spin = new THREE.Quaternion().setFromAxisAngle(axis, (1 - p) * turns * Math.PI * 2);
        d.quaternion.slerpQuaternions(qStart, qEnd, p).premultiply(spin);
      }, ease.linear).then(() => d.quaternion.copy(qEnd));
    }));
  }

  dispose() {
    this.stage.dispose();
  }
}
