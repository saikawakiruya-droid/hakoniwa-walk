// 脚 SplatMesh に「股関節（振り）＋ 膝（曲げ）」の 2 ボーンスキニングを組む。
//
// Spark の SplatSkinning は glTF と同じ「最大4ボーン・ウェイト付き」のGPUスキニングを
// スプラット単位で行える（@sparkjsdev/spark の SplatMesh#skinning）。ここでは Blender の
// アーマチュア付きプロキシメッシュがまだ無いので、脚パーツの点群の Y 分布（股関節=ローカル
// 原点 〜 足首）から膝の高さを推定し、なめらかにウェイトを割り振る簡易オートリグにしている。
// Blender 側でリグができたら、ウェイトの決め方（buildLegRig の中身）だけをそちらのスキン
// ウェイト転写に差し替えれば、pose() 呼び出し側（walker.js）は変えずに済む。
//
// 前提: 脚 PLY は split_parts.py が股関節 P を引いた座標で書き出しているので、
// 股関節はこの SplatMesh のローカル原点 (0,0,0) にある。

import * as THREE from "three";
import { SplatSkinning } from "@sparkjsdev/spark";
import { buildKneeFade } from "./leg-clip.js";

const smoothstep = (edge0, edge1, x) => {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const IDENTITY = new THREE.Quaternion();

// mesh.initialized 完了後に呼ぶこと（forEachSplat がスプラット座標を読めるようになるため）。
export function buildLegRig(mesh, { kneeFrac = 0.5, blend = 0.16 } = {}) {
  let maxY = 0;
  mesh.forEachSplat((_, center) => {
    if (center.y > maxY) maxY = center.y;
  });
  const kneeY = maxY * kneeFrac;
  const half = (maxY * blend) / 2;

  const skinning = new SplatSkinning({ mesh, numBones: 2 });
  const boneIdx = new THREE.Vector4(0, 1, 0, 0);
  const w = new THREE.Vector4();
  mesh.forEachSplat((index, center) => {
    const t = smoothstep(kneeY - half, kneeY + half, center.y); // 0=股関節寄り, 1=膝から下
    w.set(1 - t, t, 0, 0);
    skinning.setSplatBones(index, boneIdx, w);
  });

  skinning.setRestQuatPos(0, IDENTITY, new THREE.Vector3(0, 0, 0));
  skinning.setRestQuatPos(1, IDENTITY, new THREE.Vector3(0, kneeY, 0));

  mesh.skinning = skinning;
  mesh.updateGenerator();

  // 実際の姿勢計算は THREE.Bone の親子階層に任せる（回転の合成を手で書かずに済む）。
  const hip = new THREE.Bone();
  const knee = new THREE.Bone();
  knee.position.set(0, kneeY, 0);
  hip.add(knee);

  // 股関節が大きく後ろへ振れたときに膝から下を隠す（leg-clip.js）。
  const fade = buildKneeFade(mesh, knee);

  return {
    // swing: 股関節の振り（rad、前後）。bend: 膝の曲げ（rad、0 以上）。
    pose(swing, bend) {
      hip.rotation.set(0, 0, swing);
      knee.rotation.set(0, 0, bend);
      hip.updateMatrixWorld(true);

      hip.matrixWorld.decompose(_pos, _quat, _scale);
      skinning.setBoneQuatPos(0, _quat, _pos);
      knee.matrixWorld.decompose(_pos, _quat, _scale);
      skinning.setBoneQuatPos(1, _quat, _pos);
      skinning.updateBones();

      fade.update(swing);
    },
    setFadeThreshold(startDeg, widthDeg) {
      fade.setThreshold(startDeg, widthDeg);
    },
    dispose() {
      skinning.skinTexture.dispose();
      skinning.boneTexture.dispose();
      fade.dispose();
    },
  };
}
