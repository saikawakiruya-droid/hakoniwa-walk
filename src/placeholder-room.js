// 部屋がまだ無いあいだの代役。
//
// Blender の書き出しが来るまで、歩行・当たり判定・カメラの調整を先に進めるための
// 仮の部屋。寸法は実寸（メートル）で、本番の .glb を置けばまるごと差し替わる。
// glTF ローダに依存しないので、Node からそのまま読み込んでテストにも使える
// （npm test → scripts/test-walk.mjs）。

import * as THREE from "three";

export function buildPlaceholderRoom() {
  const root = new THREE.Group();
  root.name = "room-placeholder";
  const W = 5.0; // 東西
  const D = 4.0; // 南北
  const H = 2.6; // 天井高
  const T = 0.12; // 壁厚

  const mat = (color, rough = 0.85, metal = 0.0) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

  const parts = [];
  const box = (name, w, h, d, x, y, z, material) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.name = name;
    m.position.set(x, y + h / 2, z);
    root.add(m);
    parts.push(m);
    return m;
  };

  const woodFloor = mat("#b08454");
  const wall = mat("#e7ded2");
  const trim = mat("#8a6a4a");

  box("floor", W, T, D, 0, -T, 0, woodFloor);

  // 北壁は窓の抜けを作るため 3 枚に割る。西壁は入口ぶんだけ空ける。
  box("wall_north_l", (W - 1.6) / 2, H, T, -(W + 1.6) / 4, 0, -D / 2, wall);
  box("wall_north_r", (W - 1.6) / 2, H, T, (W + 1.6) / 4, 0, -D / 2, wall);
  box("wall_north_sill", 1.6, 0.9, T, 0, 0, -D / 2, wall);
  box("wall_north_head", 1.6, 0.6, T, 0, H - 0.6, -D / 2, wall);
  box("wall_south", W, H, T, 0, 0, D / 2, wall);
  box("wall_east", T, H, D, W / 2, 0, 0, wall);
  box("wall_west_n", T, H, (D - 1.0) / 2, -W / 2, 0, -(D + 1.0) / 4, wall);
  box("wall_west_s", T, H, (D - 1.0) / 2, -W / 2, 0, (D + 1.0) / 4, wall);
  box("wall_west_head", T, 0.6, 1.0, -W / 2, H - 0.6, 0, wall);

  // 家具。歩いていて「部屋の中にいる」と分かる程度の最小限。
  box("rug", 2.2, 0.02, 1.6, -0.4, 0, 0.5, mat("#9aa7a0"));
  const tableTop = box("table_top", 1.2, 0.06, 0.7, -0.4, 0.68, 0.5, trim);
  for (const [dx, dz] of [[-0.52, -0.28], [0.52, -0.28], [-0.52, 0.28], [0.52, 0.28]]) {
    box("table_leg", 0.06, 0.68, 0.06, -0.4 + dx, 0, 0.5 + dz, trim);
  }
  box("chair_seat", 0.42, 0.05, 0.42, 0.7, 0.44, 0.5, trim);
  box("chair_back", 0.42, 0.5, 0.05, 0.7, 0.49, 0.69, trim);
  for (const [dx, dz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) {
    box("chair_leg", 0.05, 0.44, 0.05, 0.7 + dx, 0, 0.5 + dz, trim);
  }
  box("bed", 1.0, 0.45, 2.0, 1.8, 0, -0.6, mat("#cdb4a0"));
  box("shelf", 0.35, 1.8, 1.2, -2.2, 0, -1.0, trim);
  box("box_a", 0.5, 0.3, 0.5, -1.6, 0, 1.4, mat("#c9a26b")); // 30cm＝乗れる高さ
  box("box_b", 0.3, 0.25, 0.3, -1.6, 0.3, 1.4, mat("#a8845a"));
  box("step", 0.9, 0.25, 0.9, 0.9, 0, -1.2, mat("#c3b49a")); // 25cm の小上がり（段差の確認用）
  box("plant_pot", 0.3, 0.3, 0.3, 2.0, 0, 1.5, mat("#8d6e5a"));
  box("plant_leaf", 0.5, 0.7, 0.5, 2.0, 0.3, 1.5, mat("#6f8f5f"));

  for (const m of parts) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  tableTop.castShadow = true;

  const bounds = new THREE.Box3().setFromObject(root);
  return {
    root,
    colliders: parts,
    spawn: { position: new THREE.Vector3(0.9, 0, -0.2), heading: -Math.PI / 2 }, // 南（入口側）を向いて立つ
    bounds,
    placeholder: true,
    notes: ["仮の部屋（Blender の .glb を置けば差し替わります）"],
  };
}
