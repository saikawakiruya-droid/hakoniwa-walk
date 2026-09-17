// kiruya（3DGS スプラット）の歩行リグ。
//
// 分割パーツ（胴体・左脚・右脚）をそれぞれ SplatMesh として読む。胴体は剛体のまま、
// 脚は Spark の SplatSkinning（股関節＋膝の 2 ボーン）でスプラット単位に変形する
// （leg-rig.js）。パーツと pivot は public/avatar/ 同梱。
//
// 入れ子（外→内）:
//   moveRoot   位置(x,z)・足元の高さ(y)・向き(rotation.y)
//     scaleGroup   身長合わせ
//       liftGroup    反転後に足裏が y=0 に来るよう持ち上げ
//         swayGroup    歩行中の体重移動（ロール）・ひねり・上下バウンド
//           flipGroup    -Y 上のデータを +Y 上の世界に立たせる 180° 反転
//             body / hipL(股関節位置決め) / hipR(同)

import * as THREE from "three";
import { SplatMesh } from "@sparkjsdev/spark";
import { avatarMetrics } from "./locomotion.js";
import { buildLegRig } from "./leg-rig.js";

export const MODEL_HEIGHT = 0.9811; // パーツ座標系での頭〜足の高さ（実測）
const KNEE_BEND_MAX = (48 * Math.PI) / 180; // 膝の最大曲げ角。見た目基準で決めた値

export class Walker {
  constructor({ body, legs, pivot, footY, height = 1.6 }) {
    this.urls = { body, legs };
    this.pivot = pivot;
    this.footY = footY;

    this.moveRoot = new THREE.Group();
    this.scaleGroup = new THREE.Group();
    this.liftGroup = new THREE.Group();
    this.swayGroup = new THREE.Group();
    this.flipGroup = new THREE.Group();
    this.liftGroup.position.y = footY;
    this.flipGroup.rotation.x = Math.PI;
    this.moveRoot.add(this.scaleGroup);
    this.scaleGroup.add(this.liftGroup);
    this.liftGroup.add(this.swayGroup);
    this.swayGroup.add(this.flipGroup);

    this.meshes = [];
    this.legRigs = [];
    this.phase = 0;
    this.heading = 0;
    this.setHeight(height);
  }

  async load() {
    const body = new SplatMesh({ url: this.urls.body });
    this.flipGroup.add(body);
    this.meshes.push(body);

    const legs = [];
    for (const url of this.urls.legs) {
      const hip = new THREE.Group();
      hip.position.set(...this.pivot);
      const leg = new SplatMesh({ url });
      // 脚 PLY は分割時に股関節 P を引いてあるので、hip を P に置けば元の位置に戻る。
      hip.add(leg);
      this.flipGroup.add(hip);
      this.meshes.push(leg);
      legs.push(leg);
    }
    await Promise.all(this.meshes.map((m) => m.initialized));
    // 股関節の振りはボーン姿勢そのもので表現するので、hip グループ自体は回転させない
    // （位置決めのためだけに使う）。膝の曲げも含めた実際の変形は leg-rig.js の
    // SplatSkinning が担う。
    // 膝から下を隠すフェード（leg-clip.js）も legRigs の中で組まれる。
    this.legRigs = legs.map((leg) => buildLegRig(leg));
    return this;
  }

  // 膝から下を隠し始める角度（度）。leg-rig.js 参照。
  setFadeThreshold(startDeg) {
    for (const rig of this.legRigs) rig.setFadeThreshold(startDeg);
  }

  // 範囲確認用: true の間、角度に関係なく常に膝から下を隠した状態にする。
  setPreview(on) {
    for (const rig of this.legRigs) rig.setPreview(on);
  }

  // 膝から下の境界（股関節寄り0〜足首寄り1）とぼかし幅を変更する。
  setSplit(frac, blend) {
    for (const rig of this.legRigs) rig.setSplit(frac, blend);
  }

  // 動作確認用: deg を渡すと歩行に関係なくその後ろ振り角度で静止させる。null で解除。
  setTestSwing(deg) {
    for (const rig of this.legRigs) rig.setTestSwing(deg);
  }

  // 身長（メートル）を指定。当たり判定の寸法と目線の高さもこれに追従する。
  setHeight(h) {
    this.scaleGroup.scale.setScalar(h / MODEL_HEIGHT);
    Object.assign(this, avatarMetrics(h)); // height / radius / stepUp / stepDown / probeHeights
  }

  get position() {
    return this.moveRoot.position;
  }

  // カメラが見るべき高さ（胸〜頭のあいだ）。
  get lookY() {
    return this.moveRoot.position.y + this.height * 0.75;
  }

  place(x, y, z, heading = this.heading) {
    this.moveRoot.position.set(x, y, z);
    this.heading = heading;
    this.moveRoot.rotation.y = heading;
  }

  // heading 0 のときモデルの正面は +X。rotation.y = h で +X →(cos h, -sin h)。
  forward(out = new THREE.Vector3()) {
    return out.set(Math.cos(this.heading), 0, -Math.sin(this.heading));
  }

  right(out = new THREE.Vector3()) {
    return out.set(Math.sin(this.heading), 0, Math.cos(this.heading));
  }

  // 歩行サイクル。walking が false のときは静止ポーズに戻す。
  // 脚は股関節の振り＋膝の曲げの 2 ボーンで動かす（leg-rig.js）。膝は脚が前へ振り出される
  // 半サイクルだけ曲げ、接地して後ろへ流れる半サイクルは伸ばす（簡易な近似）。
  animate(dt, walking, { speed = 2.2, amp = 12, bob = 0.03, sway = 0.07 } = {}) {
    if (walking) this.phase += dt * speed * 3;
    const a = walking ? (amp * Math.PI) / 180 : 0;
    const s = walking ? sway : 0;
    const b = walking ? bob : 0;
    const p = this.phase;
    const kneeAmp = walking ? KNEE_BEND_MAX * (amp / 12) : 0;
    this.legRigs.forEach((rig, i) => {
      const ph = p + (i === 0 ? 0 : Math.PI);
      const swing = a * Math.sin(ph);
      const bend = kneeAmp * Math.max(0, Math.sin(ph)) ** 2;
      rig.pose(swing, bend);
    });
    this.swayGroup.rotation.x = s * Math.sin(p);
    this.swayGroup.rotation.y = s * 0.5 * Math.sin(p);
    this.swayGroup.position.y = b * Math.abs(Math.sin(p));
    this.moveRoot.rotation.y = this.heading;
  }

  dispose() {
    for (const m of this.meshes) m.dispose?.();
    for (const rig of this.legRigs) rig.dispose();
    this.moveRoot.removeFromParent();
    this.meshes = [];
    this.legRigs = [];
  }
}
