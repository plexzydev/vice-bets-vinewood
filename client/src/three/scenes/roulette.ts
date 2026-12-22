import * as THREE from 'three';
import { Stage, tween, ease } from '../engine';
import { cloneNode, getManifest, loadModel, node } from '../assets';
import type { Manifest, Rect } from '../manifest';
import { CHIP_NAMES, CHIP_VALUES } from '../textures';
import { pocketAngle } from '../placeholders';
import { ROULETTE_INSIDE } from '../../../../shared/games/roulette';

/** Descompone un monto en fichas (de mayor a menor). */
/** Las fichas sobre el paño se ven un poco más grandes que en la vida real (siguen entrando en la casilla), así se lee cada pila. */
const TABLE_CHIP_SCALE = 1.0;

export function chipsFor(amount: number): number[] {
  const out: number[] = [];
  let left = amount;
  for (const v of [...CHIP_VALUES].reverse()) while (left >= v && out.length < 14) { out.push(v); left -= v; }
  return out;
}

export class RouletteScene {
  private constructor(
    readonly stage: Stage,
    private m: Manifest,
    private tableRoot: THREE.Object3D,
    private wheelRoot: THREE.Object3D,
    private rotor: THREE.Object3D,
    private ball: THREE.Object3D,
    private chips: THREE.Object3D,
  ) {}

  private stacks = new Map<string, THREE.Object3D[]>();
  private allAreas: Record<string, Rect> | null = null;
  private stackValues = new Map<string, number[]>();
  private hover: THREE.Mesh[] = [];
  private wins: THREE.Mesh[] = [];
  private rotorSpeed = 0.35; // giro lento en reposo (rad/s)
  private spinning = false;
  /** secondary: clic derecho (saca una ficha de esa casilla). */
  onCell?: (key: string, secondary: boolean) => void;
  onHoverCell?: (key: string | null) => void;
  private offFrame: (() => void) | null = null;

  static async create(container: HTMLElement): Promise<RouletteScene> {
    const m = await getManifest();
    const [table, wheel, chips] = await Promise.all([loadModel('roulette_table'), loadModel('roulette_wheel'), loadModel('chips')]);
    // lente un poco más abierta: la cámara queda más cerca y el paño toma perspectiva (las filas de adelante se ven más grandes)
    const stage = new Stage(container, { fov: 50 });
    const tableRoot = table.clone(true);
    const wheelRoot = wheel.clone(true);
    stage.scene.add(tableRoot);
    // La rueda va en el vacío Wheel_Mount del paño
    tableRoot.updateMatrixWorld(true);
    const mount = node(tableRoot, 'Wheel_Mount');
    mount.getWorldPosition(wheelRoot.position);
    stage.scene.add(wheelRoot);
    const rotor = node(wheelRoot, 'Wheel_Rotor');
    const ball = node(wheelRoot, 'Ball');
    const s = new RouletteScene(stage, m, tableRoot, wheelRoot, rotor, ball, chips);
    s.placeBallOnTrack(0);
    s.frameCamera();
    stage.onResize = () => s.frameCamera();
    s.offFrame = stage.onFrame((dt) => {
      if (!s.spinning) s.rotor.rotation.y += s.rotorSpeed * dt;
    });
    s.bindPointer();
    return s;
  }

  /**
   * Dos vistas: para apostar, el paño desde arriba (zoom a las casillas, con fichas y números a buen tamaño);
   * mientras gira, la cámara viaja a la rueda y después vuelve al paño.
   */
  private view(mode: 'all' | 'wheel') {
    const narrow = this.stage.camera.aspect < 1.1;
    if (mode === 'wheel') {
      const box = new THREE.Box3().setFromObject(this.wheelRoot);
      return this.stage.fitView(box, 60, 0, 0.86);
    }
    // Rectángulo que cubre todas las casillas (del manifest), en coordenadas del mundo.
    const box = new THREE.Box3();
    this.tableRoot.updateMatrixWorld(true);
    for (const r of Object.values(this.areas())) {
      box.expandByPoint(new THREE.Vector3(r.x - r.w / 2, 0, r.z - r.d / 2).applyMatrix4(this.tableRoot.matrixWorld));
      // alto de una pila de ~5 fichas: alcanza para que se vean las pilas sin achicar el paño en pantalla
      box.expandByPoint(new THREE.Vector3(r.x + r.w / 2, this.m.chips.height * TABLE_CHIP_SCALE * 5, r.z + r.d / 2).applyMatrix4(this.tableRoot.matrixWorld));
    }
    // Inclinada (no cenital) para que se note el alto de cada pila y el valor de cada ficha
    return this.stage.fitView(box, narrow ? 60 : 50, 0, 1);
  }

  private frameCamera() {
    this.stage.moveCamera(this.view(this.spinning ? 'wheel' : 'all'));
  }

  /** Casillas del paño: primero las apuestas entre números (líneas y esquinas), que tienen prioridad al tocar. */
  private areas(): Record<string, Rect> {
    return (this.allAreas ??= { ...insideAreas(this.m.rouletteTable.betAreas), ...this.m.rouletteTable.betAreas });
  }

  /** Punto del paño donde va la pila de una casilla. Las de los números traen su vacío Bet_<clave> en el modelo. */
  private anchorFor(key: string): THREE.Object3D {
    const named = this.tableRoot.getObjectByName(`Bet_${key}`);
    if (named) return named;
    const r = this.areas()[key];
    const ref = node(this.tableRoot, 'Bet_n1');
    const parent = ref.parent ?? this.tableRoot;
    const world = this.tableRoot.localToWorld(new THREE.Vector3(r.x, 0, r.z));
    world.y = ref.getWorldPosition(new THREE.Vector3()).y;
    const o = new THREE.Object3D();
    o.name = `Bet_${key}`;
    o.position.copy(parent.worldToLocal(world));
    parent.add(o);
    return o;
  }

  /** Casilla bajo el puntero (en coordenadas del paño). */
  private cellAt(ev: PointerEvent): string | null {
    const ray = this.stage.pointerRay(ev);
    const tbl = node(this.tableRoot, 'Roulette_Table');
    tbl.updateMatrixWorld(true);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0).applyQuaternion(tbl.getWorldQuaternion(new THREE.Quaternion())), 0);
    plane.constant = -tbl.getWorldPosition(new THREE.Vector3()).dot(plane.normal);
    const hit = ray.ray.intersectPlane(plane, new THREE.Vector3());
    if (!hit) return null;
    const local = this.tableRoot.worldToLocal(hit.clone());
    for (const [k, r] of Object.entries(this.areas())) {
      if (Math.abs(local.x - r.x) <= r.w / 2 && Math.abs(local.z - r.z) <= r.d / 2) return k;
    }
    return null;
  }

  private bindPointer() {
    const el = this.stage.renderer.domElement;
    const move = (ev: PointerEvent) => {
      if (this.spinning) return this.setHover(null);
      const k = this.cellAt(ev);
      el.style.cursor = k ? 'pointer' : 'default';
      this.setHover(k);
      this.onHoverCell?.(k);
    };
    const click = (ev: PointerEvent) => {
      if (this.spinning) return;
      const k = this.cellAt(ev);
      if (k) this.onCell?.(k, ev.button === 2);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', () => { this.setHover(null); this.onHoverCell?.(null); });
    el.addEventListener('pointerup', click);
    el.addEventListener('contextmenu', (ev) => ev.preventDefault());
  }

  private rectMesh(r: Rect, color: string, opacity: number): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r.w, r.d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    mesh.position.set(r.x, 0.0022, r.z);
    this.tableRoot.add(mesh);
    return mesh;
  }

  private setHover(k: string | null) {
    for (const h of this.hover) { this.tableRoot.remove(h); h.geometry.dispose(); }
    this.hover = [];
    if (!k) return;
    // en las apuestas entre números se iluminan los números que cubre, más la línea o esquina
    const nums = ROULETTE_INSIDE[k];
    if (nums) for (const n of nums) this.hover.push(this.rectMesh(this.areas()[`n${n}`], '#f4e7c3', 0.24));
    this.hover.push(this.rectMesh(this.areas()[k], '#f4e7c3', nums ? 0.5 : 0.24));
  }

  /**
   * Muestra en una casilla exactamente las fichas que puso el jugador, de abajo hacia arriba en el orden
   * en que las puso (cada una con su valor; no se juntan en un total). Si la pila nueva empieza igual que
   * la que ya está, solo se agregan o se sacan las de arriba.
   */
  setStack(key: string, values: number[]) {
    const cur = this.stacks.get(key) ?? [];
    const curVals = this.stackValues.get(key) ?? [];
    let keep = 0;
    while (keep < cur.length && keep < values.length && curVals[keep] === values[keep]) keep++;
    for (const c of cur.slice(keep)) c.removeFromParent();
    const objs = cur.slice(0, keep);
    if (values.length > keep) {
      const anchor = this.anchorFor(key);
      for (let i = keep; i < values.length; i++) {
        const c = cloneNode(this.chips, CHIP_NAMES[values[i]]);
        c.scale.setScalar(TABLE_CHIP_SCALE);
        c.position.set((Math.random() - 0.5) * 0.0012, i * this.m.chips.height * TABLE_CHIP_SCALE, (Math.random() - 0.5) * 0.0012);
        c.rotation.y = Math.random() * Math.PI * 2;
        anchor.add(c);
        objs.push(c);
        // la ficha nueva cae desde un poco más arriba
        const y = c.position.y;
        tween(160, (k) => (c.position.y = y + (1 - k) * 0.03), ease.out);
      }
    }
    if (objs.length) { this.stacks.set(key, objs); this.stackValues.set(key, values.slice()); }
    else { this.stacks.delete(key); this.stackValues.delete(key); }
  }

  clearChips() {
    for (const k of [...this.stacks.keys()]) this.setStack(k, []);
    this.clearWins();
  }

  clearWins() {
    for (const w of this.wins) { w.removeFromParent(); w.geometry.dispose(); }
    this.wins = [];
  }

  showWins(keys: string[]) {
    this.clearWins();
    for (const k of keys) this.wins.push(this.rectMesh(this.areas()[k], '#d9b45a', 0.28));
  }

  /** Saca las fichas perdedoras hacia la rueda. */
  async sweepLosers(winning: string[]) {
    const losers = [...this.stacks.entries()].filter(([k]) => !winning.includes(k));
    await tween(450, (k) => {
      for (const [, objs] of losers) for (const o of objs) { o.position.y += 0.0006; (o as any).visible = k < 0.98; o.scale.setScalar(TABLE_CHIP_SCALE * (1 - k * 0.6)); }
    }, ease.in);
    for (const [k] of losers) this.setStack(k, []);
  }

  private placeBallOnTrack(angle: number) {
    const R = this.m.roulette;
    if (this.ball.parent !== this.wheelRoot) this.wheelRoot.attach(this.ball);
    this.ball.position.set(Math.cos(angle) * R.ballTrackRadius, R.ballTrackHeight, Math.sin(angle) * R.ballTrackRadius);
  }

  /** Anima el giro hasta el número que ya decidió el servidor. La bola termina en Pocket_<n> y acompaña al rotor. */
  async spin(n: number): Promise<void> {
    const R = this.m.roulette;
    this.spinning = true;
    this.setHover(null);
    this.stage.moveCamera(this.view('wheel'), 900);
    const wpos = this.wheelRoot.worldToLocal(this.ball.getWorldPosition(new THREE.Vector3()));
    const startAng = Math.atan2(wpos.z, wpos.x);
    this.placeBallOnTrack(startAng);
    const pocket = node(this.rotor, `Pocket_${n}`);
    // Ángulo del casillero relativo al rotor (se lee del vacío, sirve igual con el modelo real)
    const pLocal = pocket.position.clone();
    const alpha = pLocal.lengthSq() > 0 ? Math.atan2(pLocal.z, pLocal.x) : pocketAngle(n);
    const pocketR = Math.hypot(pLocal.x, pLocal.z) || R.pocketRadius;
    const pocketY = pLocal.y || R.pocketHeight;
    const rho0 = this.rotor.rotation.y;
    const extraRotor = Math.PI * 2 * 2.2;
    const D = 7000;
    const rhoAt = (k: number) => rho0 + this.rotorSpeed * (k * D) / 1000 + extraRotor * ease.out(k);
    const worldAng = (rho: number) => alpha - rho; // ángulo del casillero visto en el marco de la rueda
    // El rotor gira con el ángulo decreciente (rotation.y crece); la bola, al revés (ángulo creciente).
    // theta(k) = ángulo del casillero − delta·(1 − avance): arranca en startAng, va en contra del rotor
    // mientras tiene velocidad y al frenar queda en el casillero y lo acompaña.
    let delta0 = worldAng(rho0) - startAng;
    delta0 = ((delta0 % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    delta0 += Math.PI * 2 * 7;
    const landAt = 0.82;
    await tween(D, (k) => {
      const rho = rhoAt(k);
      this.rotor.rotation.y = rho;
      const kb = Math.min(k / landAt, 1);
      const theta = worldAng(rho) - delta0 * (1 - ease.out(kb));
      // Radio: de la pista al casillero; altura con un par de rebotes al caer
      const drop = THREE.MathUtils.smoothstep(kb, 0.62, 0.92);
      const r = THREE.MathUtils.lerp(R.ballTrackRadius, pocketR, drop);
      const bounce = drop > 0 && drop < 1 ? Math.abs(Math.sin(drop * Math.PI * 3)) * (1 - drop) * 0.02 : 0;
      const y = THREE.MathUtils.lerp(R.ballTrackHeight, pocketY, drop) + bounce;
      this.ball.position.set(Math.cos(theta) * r, y, Math.sin(theta) * r);
    }, ease.linear);
    // Queda en el casillero y gira con el rotor
    pocket.updateMatrixWorld(true);
    const wp = pocket.getWorldPosition(new THREE.Vector3());
    this.ball.position.copy(this.wheelRoot.worldToLocal(wp));
    this.rotor.attach(this.ball);
    await new Promise((r) => setTimeout(r, 700));
    this.spinning = false;
    await this.stage.moveCamera(this.view('all'), 800);
  }

  dispose() {
    this.offFrame?.();
    this.stage.dispose();
  }
}

/**
 * Zonas para las apuestas entre números, armadas con las casillas de los números del manifest: los caballos
 * sobre la línea entre dos números, los cuadros en la esquina de cuatro, las transversales y seisenas en el
 * borde de la fila de abajo (el que da a las docenas) y las del 0 sobre la línea que lo separa del 1, 2 y 3.
 */
function insideAreas(cells: Record<string, Rect>): Record<string, Rect> {
  const c = (n: number) => cells[`n${n}`];
  if (!c(1) || !c(36)) return {};
  const line = Math.min(c(1).w, c(1).d) * 0.28; // ancho de la zona sobre una línea
  const right = (n: number) => c(n).x + c(n).w / 2;
  const left = (n: number) => c(n).x - c(n).w / 2;
  // borde entre los números n y n+1 (misma columna)
  const between = (n: number) => (c(n).z + c(n + 1).z) / 2;
  // borde de la fila del 1, 4, 7… que da a las docenas
  const edge = (n: number) => c(n).z + Math.sign(c(n).z - c(n + 1).z) * (c(n).d / 2);
  const out: Record<string, Rect> = {};
  for (const [key, nums] of Object.entries(ROULETTE_INSIDE)) {
    const a = nums[0], kind = key[0];
    let r: Rect | null = null;
    if (a === 0) {
      const b = nums[1];
      if (kind === 's') r = { x: left(b), z: c(b).z, w: line, d: c(b).d * 0.55 };
      else if (kind === 't') r = { x: left(b), z: between(b), w: line * 1.2, d: line * 1.2 };
      else r = { x: left(1), z: edge(1), w: line * 1.2, d: line * 1.2 };
    } else if (kind === 's' && nums[1] === a + 3) r = { x: right(a), z: c(a).z, w: line, d: c(a).d * 0.55 };
    else if (kind === 's') r = { x: c(a).x, z: between(a), w: c(a).w * 0.55, d: line };
    else if (kind === 'q') r = { x: right(a), z: between(a), w: line * 1.2, d: line * 1.2 };
    else if (kind === 't') r = { x: c(a).x, z: edge(a), w: c(a).w * 0.55, d: line };
    else if (kind === 'l') r = { x: right(a), z: edge(a), w: line * 1.2, d: line * 1.2 };
    if (r) out[key] = r;
  }
  return out;
}
