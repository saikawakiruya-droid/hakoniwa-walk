// 股関節が一定角度より後ろへ振れたとき、膝から下をフェードアウトして隠す。
//
// SplatEdit/SplatEditSdf（Spark、PLANE SDF）で「膝の高さで脚と垂直に切る面」を作り、
// leg-rig.js の膝ボーン（knee）の行列をそのまま毎フレーム流し込む。knee は股関節の
// 振り・膝の曲げをすでに反映した行列なので、面は常に「今のポーズでの膝の位置」に
// 追従する。面自体は動かさず、SplatEditSdf.opacity を 0〜1 でアニメーションさせて
// 「隠す強さ」だけを股関節の振り角に応じて滑らかに変える。
//
// SplatEdit は leg SplatMesh の子として追加するので、mesh.edits を明示的に
// セットしなくても自動的に拾われる（Spark 側の traverseVisible による）。

import * as THREE from "three";
import {
  SplatEdit,
  SplatEditSdf,
  SplatEditSdfType,
  SplatEditRgbaBlendMode,
} from "@sparkjsdev/spark";

const deg2rad = (d) => (d * Math.PI) / 180;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// SDF のローカル+Z軸を膝ボーンのローカル-Y軸（＝股関節側／上）へ向ける。
// これで「膝より下（+Y側）」が distance<0 側＝隠す対象になる。
const AXIS_FIX = new THREE.Matrix4().makeRotationX(Math.PI / 2);

// mesh: 脚の SplatMesh。kneeBone: leg-rig.js の knee（THREE.Bone、mesh のオブジェクト
// 空間で毎フレーム更新される）。startDeg/widthDeg: 股関節の後ろ振れがこの角度を
// 超えたらフェードが始まり、widthDeg 分でフェード完了する。
export function buildKneeFade(mesh, kneeBone, { startDeg = 5, widthDeg = 8 } = {}) {
  let start = deg2rad(startDeg);
  let end = start + deg2rad(widthDeg);

  const sdf = new SplatEditSdf({
    type: SplatEditSdfType.PLANE,
    opacity: 1,
    color: new THREE.Color(1, 1, 1),
  });
  sdf.matrixAutoUpdate = false;

  const edit = new SplatEdit({
    rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY,
    softEdge: 0.02,
  });
  edit.addSdf(sdf);
  mesh.add(edit);

  return {
    setThreshold(startDegNew, widthDegNew) {
      start = deg2rad(startDegNew);
      end = start + deg2rad(Math.max(1, widthDegNew));
    },
    // swing: 股関節の振り角（rad）。正=前、負=後ろ。毎フレーム pose() から呼ぶ。
    update(swing) {
      sdf.matrix.multiplyMatrices(kneeBone.matrixWorld, AXIS_FIX);
      const back = Math.max(0, -swing);
      const t = clamp((back - start) / (end - start), 0, 1);
      sdf.opacity = 1 - t; // 1=隠さない, 0=完全に隠す
    },
    dispose() {
      mesh.remove(edit);
      mesh.rgbaDisplaceEdits?.sdfTexture?.dispose();
    },
  };
}
