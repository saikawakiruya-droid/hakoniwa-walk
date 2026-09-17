// 脚が服（胴体パーツの裾）の後ろへ突き抜けて見えるのを防ぐ。
//
// Spark の SplatEdit / SplatEditSdf は、SDF形状（平面・球・箱など）で区切った領域の
// スプラットに不透明度や色を掛け合わせられる機能。ここでは「服の背面」を表す平面を
// 置き、その向こう側に来た脚スプラットの不透明度を 0 にする。
//
// 平面は固定の数値ではなく、実際の胴体パーツの点群から自動で求める。手作業で数値を
// 決めていたときは、股関節から膝あたりまでの裾の広がり（実測すると股関節付近で
// X=-0.08、膝あたりでX=-0.15 とテーパー状に後ろへ広がっていた）を無視した垂直な
// 平面になってしまい、置いた場所によっては服がまったく削れなかった。
// ここでは高さ帯ごとに「胴体パーツの最も後ろの点」を拾って直線フィットし、
// その傾き（テーパー）ごと平面に反映する。
//
// この判定はスキニング後（実際に曲がった脚の姿勢）に対して行われるので、歩行中に
// 脚が大きく後ろへ振れたときだけ動的に隠れる。平面自体は胴体（flipGroup）に固定
// されていて脚のアニメーションには追従しないので、常に「服の背面」を表す不動の
// 基準面になる。

import * as THREE from "three";
import {
  SplatEdit,
  SplatEditSdf,
  SplatEditSdfType,
  SplatEditRgbaBlendMode,
} from "@sparkjsdev/spark";

const SOFT_EDGE = 0.03; // 境界をぼかす幅（急に消えるとチラつくため）
const MARGIN = 0.015; // フィットした面からさらに少し後ろへ余裕を持たせる量
const NUM_BANDS = 8; // 高さ方向のビン数

// +X が正面（Walker.forward() の向き）。bodyMesh の点群のうち、股関節(hipY)〜
// 脚の付け根〜膝あたり(hipY + legLength)の高さ帯だけを見て、各ビンで最も後ろ
// （X最小）の点を集め、直線 X = a*Y + b にフィットする。
function fitBackPlane(bodyMesh, hipY, legLength) {
  const yMin = hipY - 0.02;
  const yMax = hipY + legLength;
  const bandMinX = new Array(NUM_BANDS).fill(Infinity);

  bodyMesh.forEachSplat((_, center) => {
    if (center.y < yMin || center.y > yMax) return;
    const t = (center.y - yMin) / (yMax - yMin);
    const band = Math.min(NUM_BANDS - 1, Math.max(0, Math.floor(t * NUM_BANDS)));
    if (center.x < bandMinX[band]) bandMinX[band] = center.x;
  });

  const pts = [];
  for (let i = 0; i < NUM_BANDS; i++) {
    if (!Number.isFinite(bandMinX[i])) continue;
    const y = yMin + ((i + 0.5) / NUM_BANDS) * (yMax - yMin);
    pts.push([y, bandMinX[i]]);
  }
  if (pts.length < 2) {
    // 点が拾えなければ諦めて、股関節の高さで垂直な平面にする。
    return { normal: new THREE.Vector3(1, 0, 0), point: new THREE.Vector3(0, hipY, 0) };
  }

  // 最小二乗法で X = a*Y + b。
  let sy = 0, sx = 0, syy = 0, sxy = 0;
  for (const [y, x] of pts) { sy += y; sx += x; syy += y * y; sxy += x * y; }
  const n = pts.length;
  const denom = n * syy - sy * sy;
  const a = denom !== 0 ? (n * sxy - sy * sx) / denom : 0;
  const b = (sx - a * sy) / n;

  // 平面 X - a*Y - b = 0 の法線（未正規化 (1, -a, 0)）を正規化。
  const normal = new THREE.Vector3(1, -a, 0).normalize();
  const point = new THREE.Vector3(a * hipY + b, hipY, 0);
  return { normal, point };
}

// flipGroup: Walker 内の胴体・脚が入れ子になっている固定フレーム。
// bodyMesh: 胴体の SplatMesh（フィット対象の点群）。
// legMeshes: SplatSkinning を持つ脚の SplatMesh の配列。
// hipY: 股関節の高さ（モデル座標系、pivot[1] と同じ）。
export function buildBackClip(flipGroup, bodyMesh, legMeshes, hipY) {
  // 脚の長さ（股関節=ローカル原点 〜 足首）を脚パーツの点群から測る。
  // buildLegRig の膝位置決めと同じ考え方（leg-rig.js 参照）。
  let legLength = 0;
  for (const leg of legMeshes) {
    leg.forEachSplat((_, center) => { if (center.y > legLength) legLength = center.y; });
  }

  const { normal, point } = fitBackPlane(bodyMesh, hipY, legLength);
  const dist = normal.dot(point) - MARGIN; // 少し後ろ(体の外側)へ余裕を持たせる

  const sdf = new SplatEditSdf({
    type: SplatEditSdfType.PLANE,
    opacity: 0,
    color: new THREE.Color(1, 1, 1),
  });
  sdf.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  sdf.position.copy(normal).multiplyScalar(dist);

  const edit = new SplatEdit({
    rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY,
    softEdge: SOFT_EDGE,
  });
  edit.addSdf(sdf);
  flipGroup.add(edit);

  for (const mesh of legMeshes) mesh.edits = [edit];

  return {
    sdf, // .invert / .color / .opacity を直接いじって見た目を調整できる
    edit, // .softEdge / .invert
    // 自動フィットした面から、さらに前後にオフセットする（+で前、-で後ろへ余裕）。
    // UI のスライダーから毎フレーム呼んでも軽い（プロパティ代入のみ）。
    setOffset(extra) {
      sdf.position.copy(normal).multiplyScalar(dist + extra);
    },
    dispose() {
      flipGroup.remove(edit);
      for (const mesh of legMeshes) {
        mesh.rgbaDisplaceEdits?.sdfTexture?.dispose();
        mesh.edits = null;
      }
    },
  };
}
