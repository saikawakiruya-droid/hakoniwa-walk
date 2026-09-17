// 部屋のメッシュに対する当たり判定。
//
// 箱庭ひと部屋ぶんの規模（数十メッシュ）なので、物理エンジンも BVH も使わず
// three.js の Raycaster だけで済ませている。やることは 2 つだけ:
//   1. 足元の床の高さを知る（downward ray）
//   2. 壁にめり込まないよう、移動ベクトルを壁に沿わせる（horizontal rays + slide）
// アバターは半径 r・高さ h の円柱とみなす。

import * as THREE from "three";

const DOWN = new THREE.Vector3(0, -1, 0);
const _ray = new THREE.Raycaster();
const _origin = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _perp = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _normalMat = new THREE.Matrix3();

// (x, z) の真下にある床の高さ。fromY から下向きに maxDrop まで探す。
// 見つからなければ null（＝そこは床の外）。
export function floorAt(colliders, x, z, fromY, maxDrop = 6) {
  if (!colliders.length) return null;
  _origin.set(x, fromY, z);
  _ray.set(_origin, DOWN);
  _ray.near = 0;
  _ray.far = maxDrop;
  const hits = _ray.intersectObjects(colliders, false);
  if (!hits.length) return null;
  // 上向きの面だけを床とみなす（壁の側面や天井の裏を床にしない）。
  for (const h of hits) {
    if (!h.face) return h.point.y; // 面法線が無いジオメトリは素直に採用
    _normalMat.getNormalMatrix(h.object.matrixWorld);
    _normal.copy(h.face.normal).applyMatrix3(_normalMat).normalize();
    if (_normal.y > 0.5) return h.point.y;
  }
  return null;
}

// 進行方向に壁があれば、その法線を返す（水平成分のみ・正規化済み）。
// 円柱の前面をなぞるように、高さ違い × 左右オフセットで数本飛ばす。
function wallNormal(colliders, pos, delta, radius, heights, out) {
  const len = Math.hypot(delta.x, delta.z);
  if (len < 1e-6) return null;
  _dir.set(delta.x / len, 0, delta.z / len);
  _perp.set(-_dir.z, 0, _dir.x);
  const far = radius + len;

  let best = null;
  let bestDist = Infinity;
  for (const h of heights) {
    for (const off of [-radius * 0.8, 0, radius * 0.8]) {
      _origin.set(pos.x + _perp.x * off, pos.y + h, pos.z + _perp.z * off);
      _ray.set(_origin, _dir);
      _ray.near = 0;
      _ray.far = far;
      const hits = _ray.intersectObjects(colliders, false);
      for (const hit of hits) {
        if (!hit.face) continue;
        _normalMat.getNormalMatrix(hit.object.matrixWorld);
        _normal.copy(hit.face.normal).applyMatrix3(_normalMat);
        _normal.y = 0;
        if (_normal.lengthSq() < 1e-8) continue; // 水平な床/天井は壁ではない
        _normal.normalize();
        if (_normal.dot(_dir) > 0) _normal.negate(); // 裏面を踏んだときの向き直し
        if (hit.distance < bestDist) {
          bestDist = hit.distance;
          best = out.copy(_normal);
        }
        break; // この ray は最寄りの壁だけ見ればよい
      }
    }
  }
  return best;
}

// 壁にぶつかったぶんだけ移動量を削り、壁に沿って滑らせる。
// 角で 2 面に挟まれる場合があるので数回まわす。
export function slideMove(colliders, pos, delta, radius, heights) {
  const d = delta.clone();
  if (!colliders.length) return d;
  const n = new THREE.Vector3();
  for (let i = 0; i < 3; i++) {
    if (d.lengthSq() < 1e-10) break;
    if (!wallNormal(colliders, pos, d, radius, heights, n)) break;
    const into = d.dot(n); // 法線は進行方向と逆向きなので into < 0 が「めり込み」
    if (into >= 0) break;
    d.addScaledVector(n, -into);
  }
  return d;
}
