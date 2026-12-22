import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { assets, loadAssetsInfo } from '../lib/store';
import { mergeManifest, type Manifest } from './manifest';
import { BUILDERS, type ModelName } from './placeholders';

/**
 * Carga de modelos: si assets/models/<nombre>.glb existe se usa ese; si no, una pieza de reemplazo
 * con los mismos nombres de nodo, medidas y ejes (y se avisa en consola).
 */
let manifestP: Promise<Manifest> | null = null;
export function getManifest(): Promise<Manifest> {
  manifestP ??= loadAssetsInfo().then(() => mergeManifest(assets.get().manifest));
  return manifestP;
}

// La geometría viene comprimida con EXT_meshopt_compression (contrato).
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/** Calidad SD (texturas más chicas) en celulares o equipos con poca memoria. */
function preferSd(): boolean {
  const mem = (navigator as { deviceMemory?: number }).deviceMemory;
  return matchMedia('(max-width: 768px)').matches || (typeof mem === 'number' && mem <= 4);
}
const cache = new Map<ModelName, Promise<THREE.Object3D>>();

export function loadModel(name: ModelName): Promise<THREE.Object3D> {
  let p = cache.get(name);
  if (!p) {
    p = (async () => {
      const m = await getManifest();
      const file = `${name}.glb`;
      if (assets.get().models.includes(file)) {
        const url = preferSd() && assets.get().sdModels.includes(file) ? `/assets/models/sd/${file}` : `/assets/models/${file}`;
        try {
          const gltf = await loader.loadAsync(url);
          gltf.scene.traverse((o) => {
            if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; }
          });
          return gltf.scene;
        } catch (e) {
          console.warn(`[3D] No se pudo leer ${name}.glb; se usa la pieza de reemplazo.`, e);
        }
      } else {
        console.warn(`[3D] Falta assets/models/${name}.glb; se usa una pieza de reemplazo con los mismos nombres y medidas.`);
      }
      return BUILDERS[name](m);
    })();
    cache.set(name, p);
  }
  return p;
}

/** Busca un nodo por nombre (nunca por índice, como pide el contrato). */
export function node(root: THREE.Object3D, name: string): THREE.Object3D {
  const o = root.getObjectByName(name);
  if (!o) throw new Error(`[3D] El modelo no tiene el nodo ${name}`);
  return o;
}

/**
 * Copia independiente de un nodo, en el origen. Se conserva su rotación y escala: algunos nodos
 * (por ejemplo Plinko_Peg) traen la orientación en el nodo y no en la geometría.
 */
export function cloneNode(root: THREE.Object3D, name: string): THREE.Object3D {
  const c = node(root, name).clone(true);
  c.position.set(0, 0, 0);
  return c;
}
