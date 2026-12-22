import * as THREE from 'three';
import type { Manifest } from './manifest';
import { FULL_DECK } from '../../../shared/cards';
import { WHEEL_ORDER, rouletteColor } from '../../../shared/games/roulette';
import { cardBackTexture, cardFaceTexture, CHIP_NAMES, CHIP_VALUES, chipFaceTexture, chipSideTexture, COLORS, dieFaceTexture, feltTexture, labelTexture, symbolTexture } from './textures';

/**
 * Piezas de reemplazo: mismos nombres de nodo, medidas y ejes que exige CONTRATO.md.
 * Cuando llega el .glb real, la web lo usa en lugar de esto sin cambiar código.
 */
const std = (color: string, rough = 0.6, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

function shadows<T extends THREE.Object3D>(o: T, cast = true, receive = true): T {
  o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = cast; c.receiveShadow = receive; } });
  return o;
}

// ---------- cards.glb ----------
export function buildCards(m: Manifest): THREE.Group {
  const root = new THREE.Group();
  const { width: w, length: l, thickness: t } = m.cards;
  const faceGeo = new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).translate(0, t / 2 + 0.00001, 0);
  const backGeo = new THREE.PlaneGeometry(w, l).rotateX(Math.PI / 2).translate(0, -t / 2 - 0.00001, 0);
  const edgeGeo = new THREE.BoxGeometry(w * 0.995, t, l * 0.995);
  const edgeMat = std(COLORS.ivory, 0.7);
  const backMat = new THREE.MeshStandardMaterial({ map: cardBackTexture(), roughness: 0.55 });
  for (const code of FULL_DECK) {
    const g = new THREE.Group();
    g.name = `Card_${code}`;
    let faceMat: THREE.MeshStandardMaterial | null = null;
    const face = new THREE.Mesh(faceGeo, new THREE.MeshStandardMaterial({ color: COLORS.ivory, roughness: 0.5 }));
    // La textura de la cara se dibuja recién cuando la carta se usa por primera vez.
    face.onBeforeRender = () => {
      if (faceMat) return;
      faceMat = face.material as THREE.MeshStandardMaterial;
      faceMat.map = cardFaceTexture(code);
      faceMat.color.set('#ffffff');
      faceMat.needsUpdate = true;
    };
    g.add(face, new THREE.Mesh(backGeo, backMat), new THREE.Mesh(edgeGeo, edgeMat));
    root.add(shadows(g, true, false));
  }
  return root;
}

// ---------- chips.glb ----------
export function buildChips(m: Manifest): THREE.Group {
  const root = new THREE.Group();
  const r = m.chips.diameter / 2, h = m.chips.height;
  const geo = new THREE.CylinderGeometry(r, r, h, 48).translate(0, h / 2, 0); // origen en el centro de la base
  for (const v of CHIP_VALUES) {
    const side = new THREE.MeshStandardMaterial({ map: chipSideTexture(v), roughness: 0.45 });
    (side.map as THREE.Texture).wrapS = THREE.RepeatWrapping;
    const top = new THREE.MeshStandardMaterial({ map: chipFaceTexture(v, 'logo'), roughness: 0.4 });
    const bottom = new THREE.MeshStandardMaterial({ map: chipFaceTexture(v, 'value'), roughness: 0.4 });
    const mesh = new THREE.Mesh(geo, [side, top, bottom]);
    mesh.name = CHIP_NAMES[v];
    root.add(shadows(mesh));
  }
  return root;
}

// ---------- roulette_wheel.glb ----------
export function pocketAngle(n: number): number {
  // Orden europeo en sentido horario visto desde arriba (+Y): de +X hacia +Z.
  return (WHEEL_ORDER.indexOf(n) * Math.PI * 2) / 37;
}

export function buildRouletteWheel(m: Manifest): THREE.Group {
  const R = m.roulette;
  const root = new THREE.Group();
  // Bowl: madera, pista de la bola y rombos
  const profile = [
    new THREE.Vector2(R.rotorRadius + 0.004, 0.02), new THREE.Vector2(R.rotorRadius + 0.006, R.ballTrackHeight - 0.03),
    new THREE.Vector2(R.ballTrackRadius - 0.01, R.ballTrackHeight - R.ballRadius - 0.004), new THREE.Vector2(R.ballTrackRadius + R.ballRadius + 0.004, R.ballTrackHeight - R.ballRadius),
    new THREE.Vector2(R.bowlRadius - 0.012, R.ballTrackHeight + 0.03), new THREE.Vector2(R.bowlRadius, R.ballTrackHeight + 0.035),
    new THREE.Vector2(R.bowlRadius + 0.02, R.ballTrackHeight + 0.035), new THREE.Vector2(R.bowlRadius + 0.025, 0), new THREE.Vector2(R.rotorRadius + 0.004, 0),
  ];
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(profile, 96), std('#3b2416', 0.45));
  bowl.name = 'Wheel_Bowl';
  const track = new THREE.Mesh(new THREE.RingGeometry(R.rotorRadius + 0.01, R.ballTrackRadius + R.ballRadius, 96).rotateX(-Math.PI / 2).translate(0, R.ballTrackHeight - R.ballRadius - 0.0035, 0), std('#20140c', 0.35));
  bowl.add(track);
  for (let i = 0; i < 8; i++) {
    const d = new THREE.Mesh(new THREE.OctahedronGeometry(0.008), std(COLORS.gold, 0.25, 0.9));
    const a = (i / 8) * Math.PI * 2;
    const rr = (R.rotorRadius + R.ballTrackRadius) / 2;
    d.position.set(Math.cos(a) * rr, R.ballTrackHeight - 0.02, Math.sin(a) * rr);
    d.scale.set(1, 0.5, 1.8);
    d.rotation.y = -a;
    bowl.add(d);
  }
  root.add(shadows(bowl));

  // Rotor: casilleros con números, separadores, cono y cruz
  const rotor = new THREE.Group();
  rotor.name = 'Wheel_Rotor';
  const floorY = R.pocketHeight - R.ballRadius;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(R.rotorRadius, R.rotorRadius, floorY, 96).translate(0, floorY / 2, 0), std('#2a1a10', 0.5));
  rotor.add(base);
  const half = Math.PI / 37;
  const inner = R.pocketRadius - 0.035, outer = R.rotorRadius - 0.004, numIn = R.pocketRadius + 0.028;
  const mats = { red: std(ROU.red, 0.42), black: std(ROU.black, 0.42), green: std(ROU.green, 0.42) };
  const numMats = { red: std(ROU.redHi, 0.5), black: std(ROU.blackHi, 0.5), green: std(ROU.greenHi, 0.5) };
  const fretMat = std('#c9a24c', 0.22, 1);
  const numTex = (n: number) => labelTexture(String(n), { w: 128, h: 160, size: 74, fg: ROU.ivory, weight: 600 });
  for (let n = 0; n <= 36; n++) {
    const th = pocketAngle(n);
    const col = rouletteColor(n);
    // Casillero (donde cae la bola) y franja de números, cada uno con su tono
    const sector = new THREE.Mesh(new THREE.RingGeometry(inner, numIn, 3, 1, -th - half, half * 2).rotateX(-Math.PI / 2).translate(0, floorY + 0.0004, 0), mats[col]);
    const band = new THREE.Mesh(new THREE.RingGeometry(numIn, outer, 3, 1, -th - half, half * 2).rotateX(-Math.PI / 2).translate(0, floorY + 0.0045, 0), numMats[col]);
    rotor.add(sector, band);
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.024, 0.03).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: numTex(n), transparent: true, depthWrite: false }));
    const lr = (numIn + outer) / 2;
    lab.position.set(Math.cos(th) * lr, floorY + 0.005, Math.sin(th) * lr);
    lab.rotation.y = -Math.PI / 2 - th;
    rotor.add(lab);
    // separador entre casilleros (en el borde de cada sector)
    const fret = new THREE.Mesh(new THREE.BoxGeometry(numIn - inner, 0.012, 0.0025), fretMat);
    const fa = th + half, fr = (inner + numIn) / 2;
    fret.position.set(Math.cos(fa) * fr, floorY + 0.006, Math.sin(fa) * fr);
    fret.rotation.y = -fa;
    rotor.add(fret);
    const p = new THREE.Object3D();
    p.name = `Pocket_${n}`;
    p.position.set(Math.cos(th) * R.pocketRadius, R.pocketHeight, Math.sin(th) * R.pocketRadius);
    rotor.add(p);
  }
  const ringMat = std('#c9a24c', 0.3, 0.9);
  // Filetes dorados finos: borde de casilleros, franja de números y borde exterior
  for (const [rad, y] of [[inner, 0.002], [numIn, 0.005], [outer, 0.005]] as const) rotor.add(new THREE.Mesh(new THREE.TorusGeometry(rad, 0.0014, 6, 128).rotateX(Math.PI / 2).translate(0, floorY + y, 0), ringMat));
  // Separadores finos también en la franja de números
  for (let n = 0; n <= 36; n++) {
    const fa = pocketAngle(n) + half;
    const line = new THREE.Mesh(new THREE.BoxGeometry(outer - numIn, 0.0008, 0.0012), ringMat);
    line.position.set(Math.cos(fa) * (numIn + outer) / 2, floorY + 0.0049, Math.sin(fa) * (numIn + outer) / 2);
    line.rotation.y = -fa;
    rotor.add(line);
  }
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.03, inner, 0.06, 64).translate(0, floorY + 0.03, 0), std('#3b2416', 0.4));
  rotor.add(cone);
  const chrome = std('#d8d8d8', 0.2, 1);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.07, 24).translate(0, floorY + 0.09, 0), chrome);
  rotor.add(post);
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.11, 12).rotateZ(Math.PI / 2).translate(0.055, floorY + 0.1, 0), chrome);
    arm.rotation.y = (i * Math.PI) / 2;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.008, 16, 12).translate(0.11, floorY + 0.1, 0), chrome);
    knob.rotation.y = (i * Math.PI) / 2;
    rotor.add(arm, knob);
  }
  root.add(shadows(rotor));

  const ball = new THREE.Mesh(new THREE.SphereGeometry(R.ballRadius, 32, 24), new THREE.MeshStandardMaterial({ color: '#f7f7f4', roughness: 0.15, metalness: 0 }));
  ball.name = 'Ball';
  ball.position.set(R.ballTrackRadius, R.ballTrackHeight, 0);
  root.add(shadows(ball));
  return root;
}

// ---------- Diseño del paño ----------
const ROU = {
  felt: '#0c3324', feltEdge: '#08261b',
  red: '#8c1d2a', redHi: '#a52a37', black: '#151917', blackHi: '#232826', green: '#1a5c40', greenHi: '#237050',
  ivory: '#efe7d3', gold: '#d9b45a', goldLine: 'rgba(217,180,90,0.9)', goldSoft: 'rgba(217,180,90,0.35)',
};
const SERIF_NUM = "'Inter Variable', Inter, 'Segoe UI', sans-serif";

function drawRouletteFelt(T: Manifest['rouletteTable']): THREE.CanvasTexture {
  const W = 3072, H = Math.round((W * T.size.d) / T.size.w);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  // Fondo: verde profundo con viñeta suave
  const bg = g.createRadialGradient(W / 2, H / 2, H * 0.1, W / 2, H / 2, W * 0.62);
  bg.addColorStop(0, ROU.felt);
  bg.addColorStop(1, ROU.feltEdge);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  const s = W / T.size.w;
  const px = (x: number) => ((x + T.size.w / 2) / T.size.w) * W;
  const pz = (z: number) => ((z + T.size.d / 2) / T.size.d) * H;
  const rectOf = (k: string) => {
    const r = T.betAreas[k];
    return { x: px(r.x - r.w / 2), y: pz(r.z - r.d / 2), w: r.w * s, h: r.d * s };
  };
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lw = Math.max(2, W / 1100);

  // Placa de color redondeada con brillo sutil y filete dorado interior
  const plate = (x: number, y: number, w: number, h: number, base: string, hi: string, inset: number) => {
    const ix = x + inset, iy = y + inset, iw = w - inset * 2, ih = h - inset * 2;
    const grad = g.createLinearGradient(0, iy, 0, iy + ih);
    grad.addColorStop(0, hi);
    grad.addColorStop(1, base);
    g.fillStyle = grad;
    g.beginPath(); g.roundRect(ix, iy, iw, ih, Math.min(iw, ih) * 0.14); g.fill();
    g.strokeStyle = ROU.goldSoft;
    g.lineWidth = lw * 0.8;
    g.stroke();
  };
  const caps = (text: string, x: number, y: number, size: number, color = ROU.ivory, spacing = 0.14) => {
    g.fillStyle = color;
    g.font = `600 ${Math.round(size)}px ${SERIF_NUM}`;
    (g as any).letterSpacing = `${Math.round(size * spacing)}px`;
    g.fillText(text, x, y);
    (g as any).letterSpacing = '0px';
  };

  // Números
  for (let n = 1; n <= 36; n++) {
    const { x, y, w, h } = rectOf(`n${n}`);
    const red = rouletteColor(n) === 'red';
    plate(x, y, w, h, red ? ROU.red : ROU.black, red ? ROU.redHi : ROU.blackHi, Math.min(w, h) * 0.13);
    g.fillStyle = ROU.ivory;
    g.font = `600 ${Math.round(h * 0.36)}px ${SERIF_NUM}`;
    (g as any).letterSpacing = '0px';
    g.fillText(String(n), x + w / 2, y + h / 2 + h * 0.02);
  }

  // Cero: casilla alta con punta hacia la izquierda
  {
    const { x, y, w, h } = rectOf('n0');
    const i = Math.min(w, h) * 0.13;
    g.beginPath();
    g.moveTo(x + w * 0.42, y + i);
    g.lineTo(x + w - i, y + i);
    g.lineTo(x + w - i, y + h - i);
    g.lineTo(x + w * 0.42, y + h - i);
    g.lineTo(x + i, y + h / 2);
    g.closePath();
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, ROU.greenHi);
    grad.addColorStop(1, ROU.green);
    g.fillStyle = grad;
    g.fill();
    g.strokeStyle = ROU.goldSoft;
    g.lineWidth = lw * 0.8;
    g.stroke();
    g.fillStyle = ROU.ivory;
    g.font = `600 ${Math.round(w * 0.42)}px ${SERIF_NUM}`;
    g.fillText('0', x + w * 0.58, y + h / 2);
  }

  // Columnas, docenas y apuestas sencillas
  for (const k of ['col1', 'col2', 'col3']) {
    const { x, y, w, h } = rectOf(k);
    caps('2:1', x + w / 2, y + h / 2, h * 0.26, ROU.gold, 0.08);
  }
  const dozens: Record<string, [string, string]> = { dozen1: ['1.ª', 'DOCENA'], dozen2: ['2.ª', 'DOCENA'], dozen3: ['3.ª', 'DOCENA'] };
  for (const [k, [a, b]] of Object.entries(dozens)) {
    const { x, y, w, h } = rectOf(k);
    caps(`${a}  ${b}`, x + w / 2, y + h / 2, h * 0.3, ROU.ivory, 0.18);
  }
  const simple: Record<string, string> = { low: '1 – 18', even: 'PAR', odd: 'IMPAR', high: '19 – 36' };
  for (const [k, t] of Object.entries(simple)) {
    const { x, y, w, h } = rectOf(k);
    caps(t, x + w / 2, y + h / 2, h * 0.3, ROU.ivory, k === 'low' || k === 'high' ? 0.04 : 0.2);
  }
  for (const k of ['red', 'black']) {
    const { x, y, w, h } = rectOf(k);
    const cx = x + w / 2, cy = y + h / 2, rw = Math.min(w * 0.3, h * 0.9), rh = h * 0.32;
    g.beginPath(); g.moveTo(cx, cy - rh); g.lineTo(cx + rw, cy); g.lineTo(cx, cy + rh); g.lineTo(cx - rw, cy); g.closePath();
    const grad = g.createLinearGradient(0, cy - rh, 0, cy + rh);
    grad.addColorStop(0, k === 'red' ? ROU.redHi : ROU.blackHi);
    grad.addColorStop(1, k === 'red' ? ROU.red : ROU.black);
    g.fillStyle = grad;
    g.fill();
    g.strokeStyle = ROU.goldLine;
    g.lineWidth = lw;
    g.stroke();
  }

  // Grilla: líneas finas doradas sobre todas las casillas, y doble filete alrededor del conjunto
  g.strokeStyle = ROU.goldLine;
  g.lineWidth = lw;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const k of Object.keys(T.betAreas)) {
    const { x, y, w, h } = rectOf(k);
    if (k !== 'n0') g.strokeRect(x, y, w, h);
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x + w); maxY = Math.max(maxY, y + h);
  }
  {
    const { x, y, w, h } = rectOf('n0');
    g.beginPath(); g.moveTo(x + w, y); g.lineTo(x + w * 0.32, y); g.lineTo(x, y + h / 2); g.lineTo(x + w * 0.32, y + h); g.lineTo(x + w, y + h); g.stroke();
  }
  const pad = W * 0.008;
  g.strokeStyle = ROU.goldSoft;
  g.lineWidth = lw * 0.8;
  g.strokeRect(minX - pad, minY - pad, maxX - minX + pad * 2, maxY - minY + pad * 2);

  // Marca discreta en el paño, lejos de las casillas
  const markY = (maxY + H) / 2;
  if (H - maxY > H * 0.12) caps('VICES  ·  RULETA EUROPEA', W / 2, markY, (H - maxY) * 0.16, ROU.goldSoft, 0.3);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

// ---------- roulette_table.glb ----------
export function buildRouletteTable(m: Manifest): THREE.Group {
  const T = m.rouletteTable;
  const root = new THREE.Group();
  const table = new THREE.Group();
  table.name = 'Roulette_Table';
  // Paño dibujado con las casillas del manifest (superficie en y = 0)
  const tex = drawRouletteFelt(T);
  const felt = new THREE.Mesh(new THREE.PlaneGeometry(T.size.w, T.size.d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
  felt.receiveShadow = true;
  table.add(felt);
  // Baranda de madera y base
  const wood = std('#3b2416', 0.45);
  const rail = 0.05;
  const shape = new THREE.Shape();
  const hw = T.size.w / 2 + rail, hd = T.size.d / 2 + rail;
  shape.moveTo(-hw, -hd); shape.lineTo(hw, -hd); shape.lineTo(hw, hd); shape.lineTo(-hw, hd); shape.lineTo(-hw, -hd);
  const hole = new THREE.Path();
  hole.moveTo(-T.size.w / 2, -T.size.d / 2); hole.lineTo(-T.size.w / 2, T.size.d / 2); hole.lineTo(T.size.w / 2, T.size.d / 2); hole.lineTo(T.size.w / 2, -T.size.d / 2); hole.lineTo(-T.size.w / 2, -T.size.d / 2);
  shape.holes.push(hole);
  const railMesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 3 }).rotateX(-Math.PI / 2), wood);
  railMesh.position.y = -0.005;
  table.add(shadows(railMesh));
  const body = new THREE.Mesh(new THREE.BoxGeometry(T.size.w + rail * 2, 0.06, T.size.d + rail * 2).translate(0, -0.035, 0), std('#24150d', 0.6));
  table.add(shadows(body));
  root.add(table);
  for (const [k, r] of Object.entries(T.betAreas)) {
    const e = new THREE.Object3D();
    e.name = `Bet_${k}`;
    e.position.set(r.x, 0, r.z);
    root.add(e);
  }
  const mount = new THREE.Object3D();
  mount.name = 'Wheel_Mount';
  mount.position.set(-T.size.w / 2 - m.roulette.bowlRadius - 0.12, 0, 0);
  root.add(mount);
  return root;
}

// ---------- dice.glb ----------
export function buildDice(m: Manifest): THREE.Group {
  const e = m.dice.edge;
  // Orden de materiales de BoxGeometry: +X, −X, +Y, −Y, +Z, −Z → caras 3, 4, 1, 6, 2, 5 (contrato)
  const mats = [3, 4, 1, 6, 2, 5].map((n) => new THREE.MeshStandardMaterial({ map: dieFaceTexture(n), roughness: 0.35 }));
  const die = new THREE.Mesh(new THREE.BoxGeometry(e, e, e), mats);
  die.name = 'Die';
  const root = new THREE.Group();
  root.add(shadows(die));
  return root;
}

// ---------- plinko.glb ----------
export function buildPlinko(m: Manifest): THREE.Group {
  const P = m.plinko;
  const root = new THREE.Group();
  const w = (P.maxRows + 3) * P.pegSpacing, h = (P.maxRows - 1) * P.rowSpacing + P.bucketOffset + P.bucketHeight + P.rowSpacing * 2.5;
  const board = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.01).translate(0, -h / 2 + P.rowSpacing * 1.5, -0.008), std('#0c241b', 0.85));
  board.name = 'Plinko_Board';
  board.receiveShadow = true;
  root.add(board);
  const peg = new THREE.Mesh(new THREE.CylinderGeometry(P.pegRadius, P.pegRadius, 0.012, 16).rotateX(Math.PI / 2).translate(0, 0, 0.003), std('#e9e5da', 0.3, 0.2));
  peg.name = 'Plinko_Peg';
  root.add(peg);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(P.ballRadius, 24, 18), std(COLORS.gold, 0.25, 0.6));
  ball.name = 'Plinko_Ball';
  root.add(ball);
  const bucket = new THREE.Mesh(new THREE.BoxGeometry(P.bucketWidth, P.bucketHeight, 0.01), std('#163a2c', 0.6));
  bucket.name = 'Plinko_Bucket';
  root.add(bucket);
  return shadows(root, true, true);
}

// ---------- slot_machine.glb ----------
export function buildSlot(m: Manifest): THREE.Group {
  const S = m.slot;
  const root = new THREE.Group();
  const lacquer = std('#0f2b21', 0.35, 0.1);
  const trim = std(COLORS.gold, 0.3, 0.9);
  const cab = new THREE.Group();
  cab.name = 'Slot_Cabinet';
  const reelY = 0.66, reelZ = 0.07;
  cab.add(new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.5, 0.38).translate(0, 0.25, 0), lacquer));
  cab.add(new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.06, 0.42).translate(0, 0.52, 0.02), std('#0b1f17', 0.5)));
  // Marco de la ventana de rodillos
  const frame = new THREE.Shape();
  frame.moveTo(-0.26, 0.48); frame.lineTo(0.26, 0.48); frame.lineTo(0.26, 0.86); frame.lineTo(-0.26, 0.86); frame.lineTo(-0.26, 0.48);
  const win = new THREE.Path();
  win.moveTo(-0.19, reelY - 0.075); win.lineTo(-0.19, reelY + 0.075); win.lineTo(0.19, reelY + 0.075); win.lineTo(0.19, reelY - 0.075); win.lineTo(-0.19, reelY - 0.075);
  frame.holes.push(win);
  cab.add(new THREE.Mesh(new THREE.ExtrudeGeometry(frame, { depth: 0.03, bevelEnabled: false }).translate(0, 0, 0.16), lacquer));
  cab.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.003, 0.004).translate(0, reelY, 0.191), trim));
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.38, 0.2).translate(0, 0.67, -0.07), std('#0b1f17', 0.6));
  cab.add(back);
  cab.add(new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.12, 0.36).translate(0, 0.92, 0), lacquer));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.07).translate(0, 0.92, 0.181), new THREE.MeshBasicMaterial({ map: labelTexture('VICES', { w: 512, h: 104, size: 64, fg: COLORS.gold, weight: 800 }), transparent: true }));
  cab.add(sign);
  root.add(shadows(cab));

  const step = (Math.PI * 2) / 12;
  const r = S.reelRadius, apothem = r * Math.cos(step / 2);
  const side = 2 * r * Math.sin(step / 2);
  const symCache = new Map<string, THREE.Material>();
  for (let i = 1; i <= 3; i++) {
    const reel = new THREE.Group();
    reel.name = `Reel_${i}`;
    reel.position.set((i - 2) * 0.118, reelY, reelZ);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.1, 12, 1, false, -step / 2).rotateZ(Math.PI / 2), std(COLORS.ivory, 0.6));
    reel.add(drum);
    S.reelStrip.forEach((sym, k) => {
      if (!symCache.has(sym)) symCache.set(sym, new THREE.MeshStandardMaterial({ map: symbolTexture(sym), roughness: 0.5 }));
      const phi = S.paylineAngles[k];
      const p = new THREE.Mesh(new THREE.PlaneGeometry(side * 0.98, side * 0.98), symCache.get(sym)!);
      p.position.set(0, Math.sin(phi) * (apothem + 0.0006), Math.cos(phi) * (apothem + 0.0006));
      p.rotation.x = -phi;
      reel.add(p);
    });
    root.add(reel);
  }
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.15), new THREE.MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.08, roughness: 0.05, metalness: 0, transmission: 0 }));
  glass.name = 'Slot_Glass';
  glass.position.set(0, reelY, 0.17);
  root.add(glass);

  const lever = new THREE.Group();
  lever.name = 'Slot_Lever';
  lever.position.set(0.3, 0.56, 0.02);
  lever.rotation.x = S.leverRestAngle;
  const chrome = std('#d6d6d6', 0.2, 1);
  lever.add(new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 24).rotateZ(Math.PI / 2), chrome));
  lever.add(new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, 0.26, 16).translate(0, 0.13, 0), chrome));
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.026, 24, 18).translate(0, 0.27, 0), std('#a3162a', 0.25, 0.1));
  knob.name = 'Slot_Lever_Knob';
  lever.add(knob);
  root.add(shadows(lever));
  return root;
}

export const BUILDERS = {
  cards: buildCards, chips: buildChips, roulette_wheel: buildRouletteWheel, roulette_table: buildRouletteTable,
  dice: buildDice, plinko: buildPlinko, slot_machine: buildSlot,
} as const;
export type ModelName = keyof typeof BUILDERS;

export function feltPlane(w: number, d: number): THREE.Mesh {
  const tex = feltTexture();
  tex.repeat.set(w * 2, d * 2);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
  mesh.receiveShadow = true;
  return mesh;
}
