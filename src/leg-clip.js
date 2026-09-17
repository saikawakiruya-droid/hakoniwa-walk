// 脚が体の後ろ側へ振り出されすぎたとき、飛び出た部分を見えなくする。
//
// Spark の SplatEdit / SplatEditSdf は、SDF形状（平面・球・箱など）で区切った領域の
// スプラットに不透明度や色を掛け合わせられる機能。ここでは「胴体の背中面」を表す
// 無限平面を置き、その向こう側（背中を越えた側）に来たスプラットの不透明度を 0 にする。
//
// この判定はスキニング後（実際に曲がった脚の姿勢）に対して行われるので、歩行中に
// 脚が大きく後ろへ振れたときだけ動的に隠れる。平面自体は胴体（flipGroup）に固定
// されていて脚のアニメーションには追従しないので、常に「胴体の背中の位置」を表す
// 不動の基準面になる。

import * as THREE from "three";
import {
  SplatEdit,
  SplatEditSdf,
  SplatEditSdfType,
  SplatEditRgbaBlendMode,
} from "@sparkjsdev/spark";

// モデル座標系（flipGroup の子空間、身長スケール前）での「背中の面」の前後位置。
// +X が正面（Walker.forward() の向き）。body パーツの実測範囲は X: -0.291〜0.236
// なので、実際の背中の輪郭よりわずかに手前に置き、少し後ろへ振れた程度では
// 隠れないようにしている。見た目がおかしければここを調整する。
const BACK_X = -0.2;
const SOFT_EDGE = 0.03; // 境界をぼかす幅（急に消えるとチラつくため）

// flipGroup: Walker 内の胴体・脚が入れ子になっている固定フレーム。
// legMeshes: SplatSkinning を持つ脚の SplatMesh の配列。
export function buildBackClip(flipGroup, legMeshes) {
  const sdf = new SplatEditSdf({
    type: SplatEditSdfType.PLANE,
    opacity: 0,
    color: new THREE.Color(1, 1, 1),
  });
  sdf.position.set(BACK_X, 0, 0);
  sdf.rotation.set(0, Math.PI / 2, 0); // ローカル +Z を胴体の正面方向(+X)へ向ける

  const edit = new SplatEdit({
    rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY,
    softEdge: SOFT_EDGE,
  });
  edit.addSdf(sdf);
  flipGroup.add(edit);

  for (const mesh of legMeshes) mesh.edits = [edit];

  return {
    dispose() {
      flipGroup.remove(edit);
      for (const mesh of legMeshes) {
        mesh.rgbaDisplaceEdits?.sdfTexture?.dispose();
        mesh.edits = null;
      }
    },
  };
}
