import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/** Escena básica: renderer, cámara, luces, tamaño automático y bucle de dibujo. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private frames = new Set<(dt: number, t: number) => void>();
  private raf = 0;
  private last = performance.now();
  private ro: ResizeObserver;
  private disposed = false;
  readonly key: THREE.DirectionalLight;

  constructor(readonly container: HTMLElement, opts: { fov?: number; shadows?: boolean } = {}) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = opts.shadows !== false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(opts.fov ?? 38, 1, 0.01, 50);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environmentIntensity = 0.55;

    this.scene.add(new THREE.HemisphereLight(0xeaf4ef, 0x0b1d16, 0.55));
    this.key = new THREE.DirectionalLight(0xfff4e0, 2.1);
    this.key.position.set(0.6, 2.2, 1.2);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.002;
    const sc = this.key.shadow.camera as THREE.OrthographicCamera;
    sc.left = -1.2; sc.right = 1.2; sc.top = 1.2; sc.bottom = -1.2; sc.near = 0.1; sc.far = 6;
    this.scene.add(this.key);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    const loop = () => {
      if (this.disposed) return;
      const now = performance.now();
      const dt = Math.min((now - this.last) / 1000, 0.05);
      this.last = now;
      this.frames.forEach((f) => f(dt, now / 1000));
      if (this.render) this.render(); else this.renderer.render(this.scene, this.camera);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.onResize?.(w, h);
  }
  onResize?: (w: number, h: number) => void;
  /** Dibujo propio (por ejemplo con posprocesado). Si no está, se dibuja la escena tal cual. */
  render?: () => void;

  onFrame(f: (dt: number, t: number) => void) {
    this.frames.add(f);
    return () => this.frames.delete(f);
  }

  /** Encuadra un punto con la cámara a cierta distancia, inclinada hacia abajo (mirando desde +Z). */
  frame(target: THREE.Vector3, distance: number, pitchDeg: number, yawDeg = 0) {
    const p = THREE.MathUtils.degToRad(pitchDeg), y = THREE.MathUtils.degToRad(yawDeg);
    this.camera.position.set(target.x + Math.sin(y) * Math.cos(p) * distance, target.y + Math.sin(p) * distance, target.z + Math.cos(y) * Math.cos(p) * distance);
    this.camera.lookAt(target);
  }

  /**
   * Calcula dónde poner la cámara para que una caja entre completa en pantalla (proyectando sus 8 esquinas),
   * centrada y con un margen. No mueve la cámara: devuelve posición y objetivo.
   */
  fitView(box: THREE.Box3, pitchDeg: number, yawDeg = 0, margin = 0.9): { pos: THREE.Vector3; target: THREE.Vector3 } {
    const cam = this.camera.clone();
    const target = box.getCenter(new THREE.Vector3());
    const corners: THREE.Vector3[] = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z));
    let dist = box.getSize(new THREE.Vector3()).length() * 1.2;
    const p = THREE.MathUtils.degToRad(pitchDeg), yw = THREE.MathUtils.degToRad(yawDeg);
    const dir = new THREE.Vector3(Math.sin(yw) * Math.cos(p), Math.sin(p), Math.cos(yw) * Math.cos(p));
    const place = () => {
      cam.position.copy(target).addScaledVector(dir, dist);
      cam.lookAt(target);
      cam.updateMatrixWorld(true);
    };
    for (let i = 0; i < 10; i++) {
      place();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const c of corners) {
        const q = c.clone().project(cam);
        x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
      }
      // Re-centrar: mover el objetivo en el plano de la cámara según el desvío en pantalla
      const halfH = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * dist, halfW = halfH * cam.aspect;
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      target.addScaledVector(right, ((x0 + x1) / 2) * halfW).addScaledVector(up, ((y0 + y1) / 2) * halfH);
      const span = Math.max((x1 - x0) / 2, (y1 - y0) / 2);
      dist *= span / margin;
    }
    place();
    return { pos: cam.position.clone(), target };
  }

  /** Lleva la cámara a una vista (con transición si ms > 0). */
  async moveCamera(view: { pos: THREE.Vector3; target: THREE.Vector3 }, ms = 0) {
    if (ms <= 0 || !this.lookTarget) {
      this.camera.position.copy(view.pos);
      this.lookTarget = view.target.clone();
      this.camera.lookAt(this.lookTarget);
      return;
    }
    const p0 = this.camera.position.clone(), t0 = this.lookTarget.clone();
    await tween(ms, (k) => {
      this.camera.position.lerpVectors(p0, view.pos, k);
      this.lookTarget!.lerpVectors(t0, view.target, k);
      this.camera.lookAt(this.lookTarget!);
    }, ease.inOut);
  }
  private lookTarget: THREE.Vector3 | null = null;

  /** Rayo desde el puntero (para clics en la escena). */
  pointerRay(ev: PointerEvent | MouseEvent): THREE.Raycaster {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    this.camera.updateMatrixWorld();
    ray.setFromCamera(ndc, this.camera);
    return ray;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        mat.dispose();
      }
    });
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

// ---------- Animaciones ----------
export const ease = {
  linear: (t: number) => t,
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  out: (t: number) => 1 - (1 - t) ** 3,
  outQuart: (t: number) => 1 - (1 - t) ** 4,
  outBack: (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2,
  in: (t: number) => t * t * t,
};

/** Interpola de 0 a 1 en `ms` milisegundos. Devuelve una promesa que se cumple al terminar. */
export function tween(ms: number, fn: (k: number) => void, easing: (t: number) => number = ease.inOut): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min((now - start) / ms, 1);
      fn(easing(t));
      if (t < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
