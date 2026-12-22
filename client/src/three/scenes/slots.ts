import * as THREE from 'three';
import { Stage, tween, ease } from '../engine';
import { getManifest, loadModel, node } from '../assets';
import type { Manifest } from '../manifest';

/** Tragamonedas: tres rodillos que giran sobre su eje X local y una palanca que se baja con el mouse. */
/** Copia de la geometría sin los triángulos cuyo centro cae dentro de la caja (coordenadas locales del mueble). */
function withoutTriangles(g: THREE.BufferGeometry, box: THREE.Box3): THREE.BufferGeometry {
  const out = g.clone();
  const pos = out.getAttribute('position');
  const idx = out.getIndex();
  if (!idx) return out;
  const keep: number[] = [];
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let t = 0; t < idx.count; t += 3) {
    c.set(0, 0, 0);
    for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(pos, idx.getX(t + k)));
    c.divideScalar(3);
    if (!box.containsPoint(c)) keep.push(idx.getX(t), idx.getX(t + 1), idx.getX(t + 2));
  }
  out.setIndex(keep);
  return out;
}

export class SlotScene {
  private m!: Manifest;
  private root!: THREE.Object3D;
  private reels: THREE.Object3D[] = [];
  private lever!: THREE.Object3D;
  private rest = 0;
  private pulled = 1.2;
  private speeds = [0, 0, 0];
  private spinning = false;
  private dragging: { y: number; p: number } | null = null;
  onPull?: () => void;
  canPull: () => boolean = () => true;

  private constructor(readonly stage: Stage) {}

  static async create(container: HTMLElement): Promise<SlotScene> {
    const s = new SlotScene(new Stage(container, { fov: 30 }));
    s.m = await getManifest();
    s.root = (await loadModel('slot_machine')).clone(true);
    s.stage.scene.add(s.root);
    s.reels = [1, 2, 3].map((i) => node(s.root, `Reel_${i}`));
    // La palanca del modelo tiene el pivote en el medio de la vara: se cuelga de un pivote nuevo en el buje
    // del costado para que la vara salga de ahí hacia arriba, como en una máquina real.
    const rod = node(s.root, 'Slot_Lever');
    const pivot = new THREE.Group();
    pivot.position.copy(rod.position);
    rod.parent!.add(pivot);
    pivot.add(rod);
    rod.position.set(0, 0.16, 0);
    s.lever = pivot;
    s.rest = s.m.slot.leverRestAngle;
    // Bajada = la punta viene hacia el jugador (+Z). Con la vara hacia +Y eso es un giro positivo en X.
    s.pulled = s.rest + Math.abs(s.m.slot.leverPulledAngle - s.m.slot.leverRestAngle);
    s.lever.rotation.x = s.rest;
    // Los botones del mueble no hacen nada en la web: se ocultan, junto con sus marcos y luces.
    const buttons = new THREE.Box3(new THREE.Vector3(-0.26, 0.895, 0.29), new THREE.Vector3(0.23, 0.965, 0.45));
    s.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = (mesh.material as THREE.Material).name;
      if (/^(Button|SpinButton)$/.test(name)) mesh.visible = false;
      else if (/^(Brass|LED)$/.test(name) && mesh.parent?.name === 'Slot_Cabinet') mesh.geometry = withoutTriangles(mesh.geometry, buttons);
    });
    s.reels.forEach((r, i) => (r.rotation.x = s.m.slot.paylineAngles[(i * 4) % 12]));
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.2, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#081a13', roughness: 1 }));
    floor.receiveShadow = true;
    s.stage.scene.add(floor);
    s.stage.key.position.set(0.8, 2, 1.6);
    const fit = () => {
      // Se encuadra la parte de arriba del mueble: cartel, rodillos y palanca.
      const box = new THREE.Box3().setFromObject(s.root);
      box.min.y = Math.max(box.min.y, box.max.y * 0.42);
      s.stage.moveCamera(s.stage.fitView(box, 8, 10, 0.9));
    };
    s.stage.onResize = fit;
    fit();
    s.stage.onFrame((dt) => s.reels.forEach((r, i) => (r.rotation.x += s.speeds[i] * dt)));
    s.bindLever();
    return s;
  }

  private bindLever() {
    const el = this.stage.renderer.domElement;
    const { rest, pulled } = this;
    const hitsLever = (ev: PointerEvent) => this.stage.pointerRay(ev).intersectObject(this.lever, true).length > 0;
    el.addEventListener('pointermove', (ev) => {
      if (this.dragging) {
        const p = THREE.MathUtils.clamp((ev.clientY - this.dragging.y) / 140, 0, 1);
        this.dragging.p = p;
        this.lever.rotation.x = THREE.MathUtils.lerp(rest, pulled, p);
      } else el.style.cursor = !this.spinning && this.canPull() && hitsLever(ev) ? 'grab' : 'default';
    });
    el.addEventListener('pointerdown', (ev) => {
      if (this.spinning || !this.canPull() || !hitsLever(ev)) return;
      el.setPointerCapture(ev.pointerId);
      el.style.cursor = 'grabbing';
      this.dragging = { y: ev.clientY, p: 0 };
    });
    const release = () => {
      if (!this.dragging) return;
      const p = this.dragging.p;
      this.dragging = null;
      el.style.cursor = 'default';
      this.springBack(p);
      if (p > 0.7) this.onPull?.();
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
  }

  private springBack(from: number) {
    const { rest, pulled } = this;
    tween(420, (k) => (this.lever.rotation.x = THREE.MathUtils.lerp(rest, pulled, from * (1 - k))), ease.outBack);
  }

  /** Animación de la palanca cuando se juega con el botón. */
  async pullAnimation() {
    const { rest, pulled } = this;
    await tween(180, (k) => (this.lever.rotation.x = THREE.MathUtils.lerp(rest, pulled, k)), ease.in);
    this.springBack(1);
  }

  /** Empieza a girar mientras se espera la respuesta del servidor. */
  start() {
    this.spinning = true;
    this.reels.forEach((_, i) => tween(250 + i * 60, (k) => (this.speeds[i] = k * 22), ease.in));
  }

  /** Frena cada rodillo en el símbolo que decidió el servidor (ángulo de la línea de pago según manifest). */
  async stop(stops: [number, number, number]) {
    const TWO = Math.PI * 2;
    await Promise.all(this.reels.map(async (r, i) => {
      await new Promise((res) => setTimeout(res, 350 + i * 380));
      const target0 = this.m.slot.paylineAngles[stops[i]];
      const cur = r.rotation.x;
      let target = target0 + Math.ceil((cur - target0) / TWO) * TWO + TWO * 2;
      if (target - cur < TWO * 1.5) target += TWO;
      this.speeds[i] = 0;
      const from = r.rotation.x;
      await tween(900, (k) => (r.rotation.x = THREE.MathUtils.lerp(from, target, k)), ease.outBack);
      r.rotation.x = target0 + Math.round((target - target0) / TWO) * TWO;
    }));
    this.spinning = false;
  }

  dispose() {
    this.stage.dispose();
  }
}
