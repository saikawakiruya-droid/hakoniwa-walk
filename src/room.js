// 箱庭の部屋（Blender → glTF）の読み込みと、まだ部屋が無いあいだの代役。
//
// Blender 側の約束事は docs/BLENDER_EXPORT.md と同じ:
//   - 当たり判定にしたいメッシュは名前を COL_ で始める、または Collision コレクションに入れる
//     （どちらも非表示でレンダリングされ、判定だけに使われる）
//   - 当たり判定を 1 つも用意しなければ、見えているメッシュ全部が当たり判定になる
//   - Empty「Spawn」を置くと、そこがアバターの初期位置と向きになる
//   - 単位はメートル・スケール 1.0・+Y 上（glTF 標準）

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";

export { buildPlaceholderRoom } from "./placeholder-room.js";

const COLLIDER_PREFIX = /^col_/i;
const COLLISION_GROUP = /^collision$/i;
const SPAWN_NAME = /^spawn/i;

let gltfLoader = null;
function loader() {
  if (gltfLoader) return gltfLoader;
  gltfLoader = new GLTFLoader();
  // Blender の「圧縮」チェックを入れたまま書き出しても読めるように。
  // デコーダは npm install 時に public/draco/ へコピーされる（scripts/copy-draco.mjs）。
  const draco = new DRACOLoader();
  draco.setDecoderPath(`${import.meta.env.BASE_URL.replace(/\/+$/, "")}/draco/`);
  gltfLoader.setDRACOLoader(draco);
  return gltfLoader;
}

// glTF のシーングラフから、当たり判定・スポーン地点・見た目の範囲を拾い出す。
function digest(root) {
  const notes = [];
  const tagged = [];
  const allMeshes = [];
  let spawn = null;

  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (SPAWN_NAME.test(o.name) && !o.isMesh) {
      spawn = {
        position: o.getWorldPosition(new THREE.Vector3()),
        heading: new THREE.Euler().setFromQuaternion(o.getWorldQuaternion(new THREE.Quaternion()), "YXZ").y,
      };
    }
    if (!o.isMesh) return;
    allMeshes.push(o);
    let isCollider = COLLIDER_PREFIX.test(o.name);
    for (let p = o.parent; p && !isCollider; p = p.parent) {
      if (COLLISION_GROUP.test(p.name) || COLLIDER_PREFIX.test(p.name)) isCollider = true;
    }
    if (isCollider) tagged.push(o);
  });

  let colliders = tagged;
  if (tagged.length) {
    for (const m of tagged) {
      m.visible = false; // 判定専用メッシュは映さない
      m.userData.colliderOnly = true; // 天井の出し入れなどで誤って表示に戻さない目印
    }
    notes.push(`当たり判定 ${tagged.length} 個（COL_ / Collision）`);
  } else {
    colliders = allMeshes;
    notes.push(`当たり判定の指定が無いので表示メッシュ ${allMeshes.length} 個をそのまま判定に使用`);
  }

  // 見た目の範囲は、非表示にした判定メッシュを除いて測る。
  const box = new THREE.Box3();
  for (const m of allMeshes) {
    if (!m.visible) continue;
    box.expandByObject(m);
  }
  if (box.isEmpty()) box.setFromObject(root);

  for (const m of allMeshes) {
    if (!m.visible) continue;
    m.castShadow = true;
    m.receiveShadow = true;
  }

  return { colliders, spawn, bounds: box, notes };
}

// url から部屋を読む。ArrayBuffer（ドロップされた .glb）でも可。
export async function loadRoom(source) {
  const g =
    source instanceof ArrayBuffer
      ? await loader().parseAsync(source, "")
      : await loader().loadAsync(source);
  const root = g.scene;
  root.name = "room";
  return { root, placeholder: false, ...digest(root) };
}

// 当たり判定の形を目で確かめるためのワイヤーフレーム。
export function colliderHelper(colliders) {
  const group = new THREE.Group();
  group.name = "collider-helper";
  const material = new THREE.MeshBasicMaterial({ color: "#4ad6ff", wireframe: true, transparent: true, opacity: 0.6 });
  for (const m of colliders) {
    const clone = new THREE.Mesh(m.geometry, material);
    m.updateWorldMatrix(true, false);
    clone.matrixAutoUpdate = false;
    clone.matrix.copy(m.matrixWorld);
    group.add(clone);
  }
  return group;
}
