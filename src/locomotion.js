// 「壁をすり抜けず、床の上だけを歩く」1 ステップぶんの移動。
//
// 描画と切り離してあるので Node からも呼べる（npm test が実際にこれを回している）。
// 方針:
//   - 壁にぶつかったぶんだけ移動量を削る（slideMove）＝ 壁ぎわは沿って滑る
//   - 移動先の足元に床が無ければ動かさない ＝ 箱庭の縁や穴から落ちない
//   - 段差は stepUp まで登り、それを超える高さは壁として扱う
//
// 「床」は頭の高さから下に向かって探す。足元から探すと、机の天板のように probe の
// 高さの合間にある水平な面をすり抜けてしまう（テーブルの中を歩けてしまった）。

import { floorAt, slideMove } from "./collision.js";

// 身長から当たり判定の寸法を決める。walker.js とテストで同じ値を使うため、ここに置く。
//   radius        体の太さ（1.6m で約 22cm）
//   stepUp        またげる段差。これ以下の高さのものには乗る
//   stepDown      踏み出せる落差。これより深い段差の先へは進まない
//   probeHeights  壁を探す ray の高さ。stepUp より下では飛ばさない
//                 （低い段差を壁と誤認して乗れなくなるため）
export function avatarMetrics(height) {
  const stepUp = height * 0.22;
  return {
    height,
    radius: height * 0.14,
    stepUp,
    stepDown: height * 0.4,
    probeHeights: [stepUp + 0.02, height * 0.45, height * 0.7, height * 0.9],
  };
}

export function moveOnFloor(colliders, pos, delta, { radius, probeHeights, stepUp, stepDown, height = 1.6 }) {
  if (!colliders.length) {
    pos.x += delta.x;
    pos.z += delta.z;
    return true;
  }
  const slid = slideMove(colliders, pos, delta, radius, probeHeights);
  const nx = pos.x + slid.x;
  const nz = pos.z + slid.z;
  if (Math.abs(nx - pos.x) < 1e-9 && Math.abs(nz - pos.z) < 1e-9) return false;

  const headroom = height * 0.9;
  const y = floorAt(colliders, nx, nz, pos.y + headroom, headroom + stepDown);
  if (y === null) return false; // 床の外

  // 体の中心だけでなく、進行方向の前面（半径ぶん先）も見る。中心しか見ないと、
  // 机やカウンターの縁に体半分めり込んだ位置まで進めてしまう。
  const len = Math.hypot(delta.x, delta.z) || 1;
  const fx = delta.x / len;
  const fz = delta.z / len;
  for (const a of [0, 0.6, -0.6]) {
    const sx = nx + (fx * Math.cos(a) - fz * Math.sin(a)) * radius;
    const sz = nz + (fx * Math.sin(a) + fz * Math.cos(a)) * radius;
    const yf = floorAt(colliders, sx, sz, pos.y + headroom, headroom + stepDown);
    if (yf === null) {
      if (a === 0) return false; // 正面の床が切れている＝縁。体が半分はみ出す前に止める
      continue; // 斜め前が欠けている程度（角や敷居）は通す
    }
    if (yf - pos.y > stepUp) return false; // 前方に登れない高さのもの
  }
  if (y - pos.y > stepUp) return false;
  pos.set(nx, y, nz);
  return true;
}
