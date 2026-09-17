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
//
// 膝から下を隠す仕組み（股関節が大きく後ろへ振れたとき）:
// SplatEdit/SDF で空間的に切る方式を試したが、SplatEditSdf の行列がうまく噛み合わず
// 原因を追いきれなかった。代わりに、確実に動作しているボーン姿勢制御をそのまま使う
// ——「膝ボーン（bone 1 = 膝から下のウェイト）を大きくオフセットした位置へ飛ばす」。
// スキニングは重み付き合成なので、膝から下の重みを持つスプラットはそのぶん大きく
// 動いて画面外へ消える。
//
// 「どこからどこまでが膝から下（＝隠れる範囲）か」は見た目で決めるしかないので、
// setSplit() で境界（kneeFrac）とぼかし幅（blend）を後から変更でき、
// setPreview() で角度に関係なく常に隠した状態にして範囲を確認できる。
//
// pose() は左右の脚それぞれに独立したインスタンス（buildLegRig の呼び出しごとの
// クロージャ）として使われる。walker.js の animate() が脚ごとに符号の異なる
// swing（180°ずれた位相）を渡すので、後ろへ振れている側だけが自然に隠れる設計。
// setPreview/setTestSwing は walker.js 側で「両脚に同じ値」をセットする関数なので、
// デバッグ目的でどちらかを有効にしている間は両脚が同時に固定・隠れる（意図どおり）。

import * as THREE from "three";
import { SplatSkinning } from "@sparkjsdev/spark";

const smoothstep = (edge0, edge1, x) => {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const IDENTITY = new THREE.Quaternion();
const HIDE_OFFSET_Y = 1000; // 十分遠くへ飛ばして見えなくする（モデル座標系の単位）

// mesh.initialized 完了後に呼ぶこと（forEachSplat がスプラット座標を読めるようになるため）。
export function buildLegRig(mesh, { kneeFrac = 0.5, blend = 0.01, hideStartDeg = 5 } = {}) {
  let maxY = 0;
  mesh.forEachSplat((_, center) => {
    if (center.y > maxY) maxY = center.y;
  });

  const skinning = new SplatSkinning({ mesh, numBones: 2 });
  const boneIdx = new THREE.Vector4(0, 1, 0, 0);
  const w = new THREE.Vector4();

  let kneeY = 0;
  let half = 0;
  let hidden = false; // 直前フレームで膝から下を隠していたか（applySplit からも参照する）

  // 境界（股関節寄り0〜足首寄り1）とぼかし幅を決めて、全スプラットのウェイトを
  // 塗り直す。見た目で範囲を追い込むためのもので、何度呼んでもよい。
  function applySplit(frac, blendFrac) {
    kneeY = maxY * frac;
    half = (maxY * blendFrac) / 2;
    mesh.forEachSplat((index, center) => {
      const t = smoothstep(kneeY - half, kneeY + half, center.y); // 0=股関節寄り, 1=膝から下
      w.set(1 - t, t, 0, 0);
      skinning.setSplatBones(index, boneIdx, w);
    });
    skinning.skinTexture.needsUpdate = true;
    skinning.setRestQuatPos(0, IDENTITY, new THREE.Vector3(0, 0, 0));
    skinning.setRestQuatPos(1, IDENTITY, new THREE.Vector3(0, kneeY, 0));
    // 境界を動かしている最中に脚が隠れていたら、隠れたままの位置を保つ
    // （そうしないと一瞬だけ見えてしまう）。
    knee.position.set(0, kneeY + (hidden ? HIDE_OFFSET_Y : 0), 0);
  }

  mesh.skinning = skinning;
  mesh.updateGenerator();

  // 実際の姿勢計算は THREE.Bone の親子階層に任せる（回転の合成を手で書かずに済む）。
  const hip = new THREE.Bone();
  const knee = new THREE.Bone();
  hip.add(knee);
  applySplit(kneeFrac, blend);

  let hideStart = THREE.MathUtils.degToRad(hideStartDeg);
  let preview = false; // true の間は角度に関係なく常に隠す（範囲確認用）
  let testSwingDeg = null; // null 以外の間、歩行に関係なくこの角度で静止させる（動作確認用）

  return {
    // swing: 股関節の振り（rad、前後）。hip はローカル+X＝ワールド前方向（flipGroup の
    // 180°X軸回転はX成分を変えないため）。hip.rotation.z による回転は
    // x' = -y·sin(swing) なので、swing>0 で x'<0＝後ろへ、swing<0 で前へ振れる
    // （直感とは逆の符号になる）。bend: 膝の曲げ（rad、0 以上）。
    pose(swing, bend) {
      if (testSwingDeg != null) {
        swing = THREE.MathUtils.degToRad(testSwingDeg); // 正=後ろ振り。膝を曲げず静止させる
        bend = 0;
      }
      hip.rotation.set(0, 0, swing);
      knee.rotation.set(0, 0, bend);

      const back = Math.max(0, swing);
      hidden = preview || back > hideStart;
      knee.position.set(0, kneeY + (hidden ? HIDE_OFFSET_Y : 0), 0);

      hip.updateMatrixWorld(true);
      hip.matrixWorld.decompose(_pos, _quat, _scale);
      skinning.setBoneQuatPos(0, _quat, _pos);
      knee.matrixWorld.decompose(_pos, _quat, _scale);
      skinning.setBoneQuatPos(1, _quat, _pos);
      skinning.updateBones();
    },
    setFadeThreshold(startDeg) {
      hideStart = THREE.MathUtils.degToRad(startDeg);
    },
    // 範囲確認用: true にすると、角度に関係なく常に膝から下を隠した状態になる。
    setPreview(on) {
      preview = on;
    },
    // 動作確認用: deg を渡すと、歩行に関係なくその後ろ振り角度で静止させる
    // （どの角度で消え始めるかを一瞬の動きに頼らず確認できる）。null で解除。
    setTestSwing(deg) {
      testSwingDeg = deg;
    },
    // 境界（股関節寄り0〜足首寄り1）とぼかし幅を変更する。
    setSplit(frac, blendFrac) {
      applySplit(frac, blendFrac);
    },
    dispose() {
      skinning.skinTexture.dispose();
      skinning.boneTexture.dispose();
    },
  };
}
