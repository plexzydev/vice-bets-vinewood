import * as THREE from 'three';
import { Stage, tween, ease, wait } from '../engine';
import { cloneNode, getManifest, loadModel } from '../assets';
import type { Manifest } from '../manifest';
import { COLORS } from '../textures';

/** Mesa de cartas compartida por blackjack, póker y baccarat. */
export type TableKind = 'blackjack' | 'poker' | 'baccarat';

export interface CardHandle {
  obj: THREE.Object3D;
  code: string | null;
  faceUp: boolean;
  target: THREE.Vector3;
}

function feltWithPrint(kind: TableKind, w: number, d: number): THREE.Mesh {
  const W = 2048, H = Math.round((W * d) / w);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const bg = g.createRadialGradient(W / 2, H * 0.55, H * 0.1, W / 2, H * 0.55, W * 0.6);
  bg.addColorStop(0, '#0f3a2a');
  bg.addColorStop(1, '#09271c');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(217,180,90,0.55)';
  g.fillStyle = 'rgba(239,231,211,0.55)';
  g.lineWidth = 3;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const font = (px: number, wgt = 600) => (g.font = `${wgt} ${px}px 'Inter Variable', Inter, sans-serif`);
  const spaced = (t: string, x: number, y: number, px: number, sp = 0.25) => { font(px); (g as any).letterSpacing = `${Math.round(px * sp)}px`; g.fillText(t, x, y); (g as any).letterSpacing = '0px'; };
  if (kind === 'blackjack') {
    g.beginPath(); g.ellipse(W / 2, H * 0.08, W * 0.42, H * 0.62, 0, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
    g.beginPath(); g.ellipse(W / 2, H * 0.08, W * 0.4, H * 0.6, 0, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
    spaced('BLACKJACK PAGA 3 A 2', W / 2, H * 0.6, 44);
    spaced('EL CRUPIER SE PLANTA CON 17', W / 2, H * 0.66, 26, 0.3);
  } else if (kind === 'baccarat') {
    for (const [x, t] of [[W * 0.3, 'PUNTO'], [W * 0.7, 'BANCA']] as const) {
      g.beginPath(); g.roundRect(x - W * 0.17, H * 0.3, W * 0.34, H * 0.36, 24); g.stroke();
      spaced(t, x, H * 0.72, 40, 0.4);
    }
    spaced('EMPATE PAGA 8 A 1', W / 2, H * 0.84, 26, 0.3);
  } else {
    g.beginPath(); g.roundRect(W * 0.16, H * 0.36, W * 0.68, H * 0.3, 24); g.stroke();
    spaced('JACKS OR BETTER', W / 2, H * 0.74, 40, 0.35);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
  mesh.receiveShadow = true;
  return mesh;
}

export class CardTable {
  private cardsModel!: THREE.Object3D;
  private m!: Manifest;
  private shoe = new THREE.Vector3(0.36, 0.03, -0.26);
  private live: CardHandle[] = [];
  private held = new Map<THREE.Object3D, THREE.Mesh>();
  onCardClick?: (h: CardHandle) => void;

  private constructor(readonly stage: Stage, readonly kind: TableKind) {}

  static async create(container: HTMLElement, kind: TableKind): Promise<CardTable> {
    const t = new CardTable(new Stage(container, { fov: 34 }), kind);
    t.m = await getManifest();
    t.cardsModel = await loadModel('cards');
    const s = t.stage;
    s.scene.add(feltWithPrint(kind, 1.3, 0.8));
    const rail = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.025, 12, 96, Math.PI).rotateX(-Math.PI / 2).translate(0, 0.0, -0.02), new THREE.MeshStandardMaterial({ color: '#2d1b10', roughness: 0.45 }));
    rail.scale.set(1, 1, 0.55);
    rail.rotation.y = Math.PI;
    rail.position.z = 0.36;
    s.scene.add(rail);
    // Zapato del crupier
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.13).translate(0, 0.025, 0), new THREE.MeshStandardMaterial({ color: COLORS.green, roughness: 0.4 }));
    shoe.position.set(t.shoe.x, 0, t.shoe.z - 0.01);
    shoe.rotation.y = -0.35;
    shoe.castShadow = true;
    s.scene.add(shoe);
    s.key.position.set(0.3, 1.8, 0.9);
    const fit = () => {
      const narrow = s.camera.aspect < 1;
      s.frame(new THREE.Vector3(0, 0, 0.02), narrow ? 0.95 : 0.66, narrow ? 64 : 56);
    };
    s.onResize = fit;
    fit();
    s.renderer.domElement.addEventListener('pointerup', (ev) => {
      if (!t.onCardClick) return;
      const ray = s.pointerRay(ev);
      const hits = ray.intersectObjects(t.live.map((h) => h.obj), true);
      if (!hits.length) return;
      let o: THREE.Object3D | null = hits[0].object;
      const h = t.live.find((x) => { let p: THREE.Object3D | null = o; while (p) { if (p === x.obj) return true; p = p.parent; } return false; });
      if (h) t.onCardClick(h);
      o = null;
    });
    return t;
  }

  get thickness() {
    return this.m.cards.thickness;
  }
  get cardWidth() {
    return this.m.cards.width;
  }

  /** Posición de la carta i de una fila de n cartas centrada en x0. */
  row(x0: number, z: number, i: number, n: number, gap = 0.012, overlap = false): THREE.Vector3 {
    const w = this.m.cards.width;
    const step = overlap ? w * 0.42 : w + gap;
    return new THREE.Vector3(x0 + (i - (n - 1) / 2) * step, 0, z);
  }

  /** Reparte una carta desde el zapato. code = null: carta tapada que todavía no viajó del servidor. */
  async deal(target: THREE.Vector3, code: string | null, faceUp: boolean, layer = 0): Promise<CardHandle> {
    const obj = cloneNode(this.cardsModel, `Card_${code ?? 'AS'}`);
    obj.position.copy(this.shoe);
    obj.rotation.set(0, -0.35, Math.PI); // sale boca abajo
    this.stage.scene.add(obj);
    const h: CardHandle = { obj, code, faceUp: false, target: target.clone() };
    this.live.push(h);
    const from = this.shoe.clone();
    const y = this.thickness / 2 + layer * this.thickness * 1.2;
    const jitter = (Math.random() - 0.5) * 0.05;
    await tween(420, (k) => {
      obj.position.lerpVectors(from, new THREE.Vector3(target.x, y, target.z), k);
      obj.position.y += Math.sin(k * Math.PI) * 0.035;
      obj.rotation.y = THREE.MathUtils.lerp(-0.35, jitter, k);
    }, ease.out);
    if (faceUp && code) await this.flip(h);
    return h;
  }

  /** Da vuelta una carta: 180° sobre su eje Z local, como pide el contrato. */
  async flip(h: CardHandle, code?: string) {
    if (code && code !== h.code) {
      // La carta tapada era genérica: se cambia por la real antes de darla vuelta
      const real = cloneNode(this.cardsModel, `Card_${code}`);
      real.position.copy(h.obj.position);
      real.rotation.copy(h.obj.rotation);
      this.stage.scene.add(real);
      h.obj.removeFromParent();
      h.obj = real;
      h.code = code;
    }
    const o = h.obj, y0 = o.position.y;
    await tween(300, (k) => {
      o.rotation.z = Math.PI * (1 - k);
      o.position.y = y0 + Math.sin(k * Math.PI) * 0.03;
    }, ease.inOut);
    h.faceUp = true;
  }

  setHeld(h: CardHandle, held: boolean) {
    const tag = this.held.get(h.obj);
    if (!held && tag) { tag.removeFromParent(); this.held.delete(h.obj); }
    if (held && !tag) {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 72;
      const g = c.getContext('2d')!;
      g.fillStyle = '#d9b45a'; g.beginPath(); g.roundRect(0, 0, 256, 72, 36); g.fill();
      g.fillStyle = '#1d1606'; g.font = "700 38px 'Inter Variable', Inter, sans-serif"; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('RETENIDA', 128, 38);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.014).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      m.position.set(h.target.x, 0.001, h.target.z + this.m.cards.length / 2 + 0.014);
      this.stage.scene.add(m);
      this.held.set(h.obj, m);
    }
    const o = h.obj;
    const z0 = o.position.z, z1 = h.target.z - (held ? 0.014 : 0);
    tween(140, (k) => (o.position.z = THREE.MathUtils.lerp(z0, z1, k)), ease.out);
  }

  /** Reemplaza una carta (póker): la vieja se va y entra la nueva desde el zapato. */
  async replace(h: CardHandle, code: string): Promise<CardHandle> {
    const o = h.obj;
    const start = o.position.clone();
    await tween(220, (k) => { o.position.set(start.x + k * 0.05, start.y + k * 0.02, start.z - k * 0.25); o.rotation.z = Math.PI * k; }, ease.in);
    o.removeFromParent();
    this.live = this.live.filter((x) => x !== h);
    return this.deal(h.target, code, true);
  }

  /** Junta todas las cartas y las saca de la mesa. */
  async clear() {
    const list = this.live.splice(0);
    for (const tag of this.held.values()) tag.removeFromParent();
    this.held.clear();
    if (!list.length) return;
    const starts = list.map((h) => h.obj.position.clone());
    await tween(320, (k) => list.forEach((h, i) => {
      h.obj.position.set(starts[i].x + (-0.4 - starts[i].x) * k, starts[i].y + k * 0.02, starts[i].z + (-0.3 - starts[i].z) * k);
      h.obj.rotation.z = h.faceUp ? Math.PI * k : Math.PI;
    }), ease.in);
    list.forEach((h) => h.obj.removeFromParent());
  }

  /** Mueve cartas a nuevas posiciones (por ejemplo, al dividir en blackjack). */
  async move(h: CardHandle, to: THREE.Vector3) {
    const from = h.obj.position.clone();
    h.target.copy(to);
    await tween(260, (k) => h.obj.position.set(THREE.MathUtils.lerp(from.x, to.x, k), from.y, THREE.MathUtils.lerp(from.z, to.z, k)), ease.inOut);
  }

  dispose() {
    this.stage.dispose();
  }
}

export { wait };
