// 歩行の当たり判定を、ブラウザ抜きで確かめる。
//
// 見た目の調整は目で見るしかないが、「壁をすり抜けた」「床から落ちた」「机の中を
// 歩けた」の類は数字で分かる。別の PC に持って行ったら、まず `npm test` を通せば
// 歩行まわりが壊れていないことだけは確認できる。
// 舞台は仮の部屋（src/placeholder-room.js）。実寸は同ファイル参照。

import * as THREE from "three";
import { buildPlaceholderRoom } from "../src/placeholder-room.js";
import { floorAt } from "../src/collision.js";
import { moveOnFloor, avatarMetrics } from "../src/locomotion.js";
// tests/ は独立フォルダだが、判定対象の実装は src/ のものをそのまま読む
// （二重実装を避けるため。モックは使わない ― ビューア本体と同じロジックを検証する）。

const C = buildPlaceholderRoom().colliders;
const AVATAR = avatarMetrics(1.6);

let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "  ok" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
  if (!ok) failed++;
};
const near = (a, b, eps = 0.02) => Math.abs(a - b) < eps;

// --- 床の高さ ---------------------------------------------------------------
check("何も置いていない床は y=0", near(floorAt(C, 2.2, 1.0, 2) ?? NaN, 0), `y=${floorAt(C, 2.2, 1.0, 2)}`);
check("ラグの上は y=0.02", near(floorAt(C, 0, 0, 2) ?? NaN, 0.02), `y=${floorAt(C, 0, 0, 2)}`);
check("机の天板は y=0.74", near(floorAt(C, -0.4, 0.5, 2) ?? NaN, 0.74), `y=${floorAt(C, -0.4, 0.5, 2)}`);
check("部屋の外に床は無い", floorAt(C, 10, 10, 2) === null);

// --- 歩いてみる -------------------------------------------------------------
// 1/60 秒・1.3 m/s で steps 回（既定 600 歩 ＝ 押しっぱなしで約 13m ぶん）。
function walk(from, dir, steps = 600, speed = 1.3) {
  const pos = new THREE.Vector3(from[0], floorAt(C, from[0], from[1], 2) ?? 0, from[1]);
  const d = new THREE.Vector3(dir[0], 0, dir[1]).normalize().multiplyScalar(speed / 60);
  for (let i = 0; i < steps; i++) moveOnFloor(C, pos, d, AVATAR);
  return pos;
}

const WALL_INNER = 2.0 - 0.12 / 2; // 南壁の内側の面
const FLOOR_EDGE = 2.5; // 床の端（x）

const south = walk([1.1, 0.6], [0, 1]);
check("南の壁を抜けない", south.z < WALL_INNER, `z=${south.z.toFixed(3)}`);
check("南の壁の手前で止まる", south.z > WALL_INNER - AVATAR.radius - 0.15, `z=${south.z.toFixed(3)}`);

const west = walk([-1.0, 0.0], [-1, 0]); // 西壁には入口の抜けがある
check("入口から床の外へ出ない", west.x > -FLOOR_EDGE, `x=${west.x.toFixed(3)}`);
check("縁で体がはみ出す前に止まる", west.x > -FLOOR_EDGE + AVATAR.radius - 0.02, `x=${west.x.toFixed(3)}`);

const table = walk([-0.6, -0.9], [0, 1]); // 机(天板 0.74m)へ正面から
check("机の天板をすり抜けない", table.z < 0.15 - AVATAR.radius + 0.15, `z=${table.z.toFixed(3)}`);
check("机には登らない", table.y < 0.05, `y=${table.y.toFixed(3)}`);

const bed = walk([1.8, 1.2], [0, -1]); // ベッド(0.45m)は stepUp(0.35m)より高い
check("ベッドには登れない", bed.y < 0.05, `y=${bed.y.toFixed(3)}`);
check("ベッドの手前で止まる", bed.z > 0.4, `z=${bed.z.toFixed(3)}`);

const step = walk([0.9, -0.2], [0, -1], 60); // 小上がり(0.25m)は stepUp 以下
check("25cm の小上がりには乗れる", near(step.y, 0.25), `y=${step.y.toFixed(3)}`);

// 斜めに壁へ突っ込んだら、壁に沿って横へ流れること（角に貼りついて止まらない）。
const slide = walk([-1.0, -1.2], [1, -0.8]);
check("壁ぎわは沿って滑る", slide.x > 0.3, `x=${slide.x.toFixed(3)} z=${slide.z.toFixed(3)}`);

console.log(failed ? `\n${failed} 件失敗` : "\nすべて通過");
process.exit(failed ? 1 : 0);
