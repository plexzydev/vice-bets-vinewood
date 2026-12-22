import * as THREE from 'three';
import { Stage, tween, ease } from '../engine';
import { cloneNode, getManifest, loadModel, node } from '../assets';
import type { Manifest } from '../manifest';

/** Primera malla de un nodo (un nodo con varios materiales llega como Group con mallas adentro). */
function firstMesh(o: THREE.Object3D): THREE.Mesh {
  if ((o as THREE.Mesh).isMesh) return o as THREE.Mesh;
  const m = o.getObjectByProperty('isMesh', true) as THREE.Mesh | undefined;
  if (!m) throw new Error(`[3D] ${o.name} no tiene mallas`);
  return m;
}

/** Texto del multiplicador sobre fondo transparente (el color lo pone el casillero). */
function multTexture(text: string, dark: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = dark ? '#10201a' : '#eef3f0';
  g.font = `700 ${text.length > 5 ? 50 : 60}px 'Inter Variable', Inter, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Plinko: tablero en el plano XY mirando a +Z. Clavos con InstancedMesh según la fórmula del contrato.
 * Con menos filas que el máximo se agranda la separación (no el tamaño de las piezas) para llenar el tablero.
 */
export class PlinkoScene {
  private m!: Manifest;
  private model!: THREE.Object3D;
  private pegs: THREE.InstancedMesh | null = null;
  private buckets: THREE.Object3D[] = [];
  private labels: THREE.Mesh[] = [];
  private rows = 8;
  private k = 1; // factor de separación
  private field = new THREE.Group();
  private board!: THREE.Object3D;
  private constructor(readonly stage: Stage) {}

  static async create(container: HTMLElement): Promise<PlinkoScene> {
    const s = new PlinkoScene(new Stage(container, { fov: 30 }));
    s.m = await getManifest();
    s.model = await loadModel('plinko');
    s.stage.scene.add(s.field);
    s.board = cloneNode(s.model, 'Plinko_Board');
    s.field.add(s.board);
    s.stage.key.position.set(0.3, 0.8, 1.6);
    s.stage.onResize = () => s.fit();
    return s;
  }

  private get ps() { return this.m.plinko.pegSpacing * this.k; }
  private get rs() { return this.m.plinko.rowSpacing * this.k; }
  private bucketY(rows = this.rows) { return -(rows - 1) * this.rs - this.m.plinko.bucketOffset * this.k; }

  private pegPos(r: number, i: number) {
    return new THREE.Vector3((i - (r + 2) / 2) * this.ps, -r * this.rs, 0);
  }

  /** Arma clavos y casilleros para n filas, con los multiplicadores (centésimas) en cada casillero. */
  setup(rows: number, table: number[]) {
    const P = this.m.plinko;
    this.rows = rows;
    const maxR = P.maxRows;
    this.k = Math.max(1, Math.min((maxR - 1) / (rows - 1), (maxR + 2) / (rows + 2)));
    if (this.pegs) { this.field.remove(this.pegs); this.pegs.dispose(); }
    for (const b of this.buckets) b.removeFromParent();
    for (const l of this.labels) { l.removeFromParent(); (l.material as THREE.MeshBasicMaterial).map?.dispose(); }
    this.buckets = [];
    this.labels = [];

    const pegNode = node(this.model, 'Plinko_Peg');
    const pegMesh = firstMesh(pegNode);
    const count = Array.from({ length: rows }, (_, r) => r + 3).reduce((a, b) => a + b, 0);
    this.pegs = new THREE.InstancedMesh(pegMesh.geometry, pegMesh.material, count);
    this.pegs.castShadow = true;
    // La orientación del clavo viene en el nodo (eje a lo largo de Z): se respeta en cada instancia.
    const q = pegNode.quaternion.clone();
    if (pegMesh !== pegNode) q.multiply(pegMesh.quaternion);
    const one = new THREE.Vector3(1, 1, 1);
    const mtx = new THREE.Matrix4();
    let n = 0;
    for (let r = 0; r < rows; r++) for (let i = 0; i < r + 3; i++) this.pegs.setMatrixAt(n++, mtx.compose(this.pegPos(r, i), q, one));
    this.field.add(this.pegs);

    const by = this.bucketY();
    const maxM = Math.max(...table);
    table.forEach((m100, b) => {
      const x = (b - rows / 2) * this.ps;
      const bucket = cloneNode(this.model, 'Plinko_Bucket');
      bucket.position.set(x, by, 0);
      bucket.scale.x = Math.min(this.k, (this.ps * 0.92) / P.bucketWidth);
      // El casillero viene blanco: se tiñe de verde (centro) a dorado (puntas) según el multiplicador.
      const t = Math.max(0, Math.min(1, Math.log(Math.max(m100, 1)) / Math.log(Math.max(maxM, 2)))) ** 1.6;
      const color = new THREE.Color('#8fb8a2').lerp(new THREE.Color('#e0b850'), t);
      bucket.traverse((o) => {
        const mm = o as THREE.Mesh;
        if (mm.isMesh) {
          const mat = (mm.material as THREE.MeshStandardMaterial).clone();
          mat.color = color.clone();
          mm.material = mat;
        }
      });
      this.field.add(bucket);
      this.buckets.push(bucket);
      const text = (m100 >= 1000 ? String(Math.round(m100 / 100)) : (m100 / 100).toFixed(m100 % 100 === 0 ? 0 : 1).replace('.', ',')) + 'x';
      const w = Math.min(this.ps * 0.92, P.bucketWidth * this.k);
      const lab = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), new THREE.MeshBasicMaterial({ map: multTexture(text, true), transparent: true, depthWrite: false }));
      lab.position.set(x, by, P.bucketDepth + 0.0008); // el casillero va de z = 0 a z = profundidad
      this.field.add(lab);
      this.labels.push(lab);
    });
    this.fit();
  }

  private fit() {
    const box = new THREE.Box3().setFromObject(this.board);
    if (box.isEmpty()) return;
    this.stage.moveCamera(this.stage.fitView(box, 4, 0, 0.98));
  }

  /** Deja caer una bola por el camino que decidió el servidor (0 = izquierda, 1 = derecha). */
  async drop(path: number[]): Promise<number> {
    const P = this.m.plinko;
    const z = P.playZ;
    const ball = cloneNode(this.model, 'Plinko_Ball');
    this.field.add(ball);
    const lift = P.pegRadius + P.ballRadius;
    const pts: THREE.Vector3[] = [new THREE.Vector3((Math.random() - 0.5) * this.ps * 0.2, this.rs * 1.2, z)];
    let rights = 0;
    for (let r = 0; r < path.length; r++) {
      const p = this.pegPos(r, rights + 1);
      pts.push(new THREE.Vector3(p.x + (path[r] ? 1 : -1) * P.pegRadius * 0.6, p.y + lift, z));
      rights += path[r];
    }
    const bucket = rights;
    pts.push(new THREE.Vector3((bucket - path.length / 2) * this.ps, this.bucketY(path.length) + P.bucketHeight * 0.3, z));
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const hop = i === 0 ? 0 : this.rs * 0.35;
      await tween(i === 0 ? 180 : 115 + Math.random() * 25, (k) => {
        ball.position.set(THREE.MathUtils.lerp(a.x, b.x, k), THREE.MathUtils.lerp(a.y, b.y, k * k) + Math.sin(k * Math.PI) * hop, z);
      }, ease.linear);
    }
    const bk = this.buckets[bucket];
    const y0 = this.bucketY();
    if (bk) tween(220, (k) => (bk.position.y = y0 - Math.sin(k * Math.PI) * 0.006));
    await tween(160, (k) => ball.scale.setScalar(1 - k), ease.in);
    ball.removeFromParent();
    return bucket;
  }

  dispose() {
    this.stage.dispose();
  }
}
