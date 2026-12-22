import * as THREE from 'three';
import { Stage } from '../engine';
import { cloneNode, getManifest, loadModel } from '../assets';

/** Paño de mesa con grano y la leyenda del blackjack impresa en dorado. */
function feltTexture(): THREE.CanvasTexture {
  const S = 2048;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0f3a28';
  g.fillRect(0, 0, S, S);
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 16;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // Arco y leyenda, como en una mesa de verdad
  g.strokeStyle = 'rgba(217,180,90,0.55)';
  g.lineWidth = 4;
  for (const r of [0.36, 0.345]) { g.beginPath(); g.arc(S / 2, S * 0.08, S * r, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke(); }
  g.fillStyle = 'rgba(232,222,196,0.5)';
  g.font = "600 44px 'Inter Variable', Inter, sans-serif";
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const text = 'BLACKJACK PAGA 3 A 2';
  const R = S * 0.3, cx = S / 2, cy = S * 0.08;
  const span = 0.36 * Math.PI, start = Math.PI / 2 + span / 2;
  [...text].forEach((ch, i) => {
    const a = start - (i / (text.length - 1)) * span;
    g.save();
    g.translate(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    g.rotate(a - Math.PI / 2);
    g.fillText(ch, 0, 0);
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Bodegón para la portada: una mano de cartas abierta en abanico y pilas de fichas sobre el paño, bajo la luz de la mesa. */
export class HeroCards {
  private constructor(readonly stage: Stage) {}

  static async create(container: HTMLElement): Promise<HeroCards> {
    const stage = new Stage(container, { fov: 32 });
    const m = await getManifest();
    const [cards, chips] = await Promise.all([loadModel('cards'), loadModel('chips')]);
    const s = stage.scene;
    s.background = new THREE.Color('#06120d');
    s.environmentIntensity = 0.1;
    s.traverse((o) => { if ((o as THREE.HemisphereLight).isHemisphereLight) (o as THREE.HemisphereLight).intensity = 0.05; });

    // Paño
    const felt = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: feltTexture(), roughness: 0.96 }));
    felt.position.set(0, 0, -0.32);
    felt.receiveShadow = true;
    s.add(felt);

    const T = m.cards.thickness || 0.0004, L = m.cards.length || 0.088;
    const shadowy = (o: THREE.Object3D) => o.traverse((x) => { if ((x as THREE.Mesh).isMesh) { x.castShadow = true; x.receiveShadow = true; } });

    // Escalera real de picas en abanico
    const hand = new THREE.Group();
    ['10S', 'JS', 'QS', 'KS', 'AS'].forEach((code, i) => {
      const card = cloneNode(cards, `Card_${code}`);
      const a = (i - 2) * 0.2;
      const pivot = L * 0.42;
      card.position.set(Math.sin(a) * pivot, 0.0004 + i * T * 2.2, -Math.cos(a) * pivot + pivot);
      card.rotation.set(0, -a, 0);
      shadowy(card);
      hand.add(card);
    });
    hand.position.set(-0.03, 0, 0.02);
    hand.rotation.y = 0.22;
    s.add(hand);

    // Dos cartas tapadas al costado
    for (const [x, z, ry] of [[0.115, -0.07, 0.5], [0.122, -0.064, 0.62]] as const) {
      const c = cloneNode(cards, 'Card_2C');
      c.position.set(x, 0.0004 + (ry > 0.55 ? T * 2 : 0), z);
      c.rotation.set(0, ry, Math.PI);
      shadowy(c);
      s.add(c);
    }

    // Pilas de fichas
    const H = m.chips.height || 0.0034;
    const stack = (x: number, z: number, n: number, name: string, wobble = 0.0012) => {
      for (let i = 0; i < n; i++) {
        const c = cloneNode(chips, name);
        c.position.set(x + (Math.random() - 0.5) * wobble, i * H, z + (Math.random() - 0.5) * wobble);
        c.rotation.y = Math.random() * Math.PI * 2;
        shadowy(c);
        s.add(c);
      }
    };
    stack(0.11, 0.04, 14, 'Chip_1K');
    stack(0.152, 0.03, 9, 'Chip_5K');
    stack(0.132, 0.074, 18, 'Chip_25K');
    stack(0.176, 0.07, 6, 'Chip_100K');
    stack(-0.14, -0.06, 11, 'Chip_50K');
    stack(-0.118, -0.098, 7, 'Chip_10K');
    // Fichas sueltas, una apoyada contra la pila
    const loose = cloneNode(chips, 'Chip_500');
    loose.position.set(-0.09, 0.0017, 0.07);
    loose.rotation.set(0, 1.1, 0);
    shadowy(loose);
    s.add(loose);
    const lean = cloneNode(chips, 'Chip_100');
    lean.position.set(-0.165, 0.012, -0.043);
    lean.rotation.set(0.0, 0.4, 1.15);
    shadowy(lean);
    s.add(lean);

    // Luz de la lámpara de la mesa: un círculo cálido y el resto en penumbra
    stage.key.intensity = 0.12;
    stage.key.castShadow = false;
    const lamp = new THREE.SpotLight('#ffe6b8', 16, 2.6, 0.32, 0.75, 1.4);
    lamp.position.set(0.05, 1.05, 0.15);
    lamp.target.position.set(0.02, 0, 0);
    lamp.castShadow = true;
    lamp.shadow.mapSize.set(2048, 2048);
    lamp.shadow.bias = -0.00005;
    lamp.shadow.normalBias = 0.002;
    lamp.shadow.camera.near = 0.3;
    lamp.shadow.camera.far = 2;
    s.add(lamp, lamp.target);
    const rim = new THREE.DirectionalLight('#9fd8bc', 0.5);
    rim.position.set(-1, 0.4, -1);
    s.add(rim);

    // Cámara baja, cerca, con un vaivén muy lento
    let t = 0;
    const place = () => {
      const asp = stage.camera.aspect;
      // Que entre todo el grupo (unos 26 cm a cada lado) según el ancho del cuadro.
      const half = Math.tan(THREE.MathUtils.degToRad(16));
      const d = THREE.MathUtils.clamp(0.27 / (half * Math.min(asp, 1.6)), 0.55, 1.3);
      const yaw = 0.12 + Math.sin(t * 0.12) * 0.06;
      const pitch = THREE.MathUtils.degToRad(asp < 0.9 ? 55 : 46);
      const tx = asp < 0.9 ? 0.0 : 0.03;
      stage.camera.position.set(tx + Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d);
      stage.camera.lookAt(tx, 0, -0.005);
    };
    stage.onResize = place;
    stage.onFrame((dt) => { t += dt; place(); });
    place();
    return new HeroCards(stage);
  }

  dispose() {
    this.stage.dispose();
  }
}
