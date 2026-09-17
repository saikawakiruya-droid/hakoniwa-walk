// アバターを追う三人称カメラ。
//
// OrbitControls は注視点が動かない前提なので、ここは自前。やっていること:
//   - ドラッグで方位/仰角、ホイールで距離
//   - 注視点はアバターに遅れてついていく（カクつかせない）
//   - 壁がカメラとアバターのあいだに入ったら手前に引き寄せる（部屋の中では必須）
//   - 「箱庭モード」＝引き＋見下ろしのプリセットへ滑らかに移る

import * as THREE from "three";

export const PRESETS = {
  // collide: 壁にカメラを遮られたら手前に寄せるか。箱庭モードは「箱の外から見下ろす」
  // 見せ方なので、壁をすり抜けて引いたままにする（寄せると部屋の中に落ちてしまう）。
  walk: { dist: 2.2, pitch: 0.22, collide: true },     // 肩越しに部屋を歩く
  diorama: { dist: 8.0, pitch: 0.95, collide: false }, // 箱庭として上から眺める
};

export class FollowCamera {
  constructor(camera, dom, { minDist = 0.6, maxDist = 20 } = {}) {
    this.camera = camera;
    this.dom = dom;
    this.minDist = minDist;
    this.maxDist = maxDist;

    this.yaw = Math.PI * 0.25;
    this.pitch = PRESETS.walk.pitch;
    this.dist = PRESETS.walk.dist;
    this.wantDist = this.dist;
    this.wantPitch = this.pitch;
    this.collide = true;

    this.target = new THREE.Vector3();
    this.smoothTarget = new THREE.Vector3();
    this._seeded = false;
    this._ray = new THREE.Raycaster();
    this._v = new THREE.Vector3();

    this._dragging = false;
    this._last = { x: 0, y: 0 };
    dom.addEventListener("pointerdown", (e) => {
      this._dragging = true;
      this._last = { x: e.clientX, y: e.clientY };
      dom.setPointerCapture(e.pointerId);
    });
    dom.addEventListener("pointermove", (e) => {
      if (!this._dragging) return;
      this.yaw -= (e.clientX - this._last.x) * 0.006;
      this.pitch = THREE.MathUtils.clamp(this.pitch + (e.clientY - this._last.y) * 0.005, -0.25, 1.45);
      this.wantPitch = this.pitch;
      this._last = { x: e.clientX, y: e.clientY };
    });
    const end = (e) => {
      this._dragging = false;
      if (e.pointerId !== undefined && dom.hasPointerCapture?.(e.pointerId)) dom.releasePointerCapture(e.pointerId);
    };
    dom.addEventListener("pointerup", end);
    dom.addEventListener("pointercancel", end);
    dom.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.wantDist = THREE.MathUtils.clamp(this.wantDist * Math.exp(e.deltaY * 0.0012), minDist, maxDist);
    }, { passive: false });
  }

  // 'walk' / 'diorama' のプリセットへ（距離と仰角だけ動かし、方位は今の向きを保つ）。
  setPreset(name) {
    const p = PRESETS[name];
    if (!p) return;
    this.wantDist = THREE.MathUtils.clamp(p.dist, this.minDist, this.maxDist);
    this.wantPitch = p.pitch;
    this.collide = p.collide;
    this.preset = name;
  }

  // アバターの向き（heading）の真後ろに回り込む。
  // forward = (cos h, -sin h) なので、その反対を向く方位は atan2(-cos h, sin h)。
  faceBehind(heading) {
    this.yaw = Math.atan2(-Math.cos(heading), Math.sin(heading));
  }

  setTarget(x, y, z) {
    this.target.set(x, y, z);
    if (!this._seeded) {
      this.smoothTarget.copy(this.target);
      this._seeded = true;
    }
  }

  update(dt, colliders = []) {
    // 注視点の追従。dt 依存の指数平滑（フレームレートが変わっても同じ効き）。
    const k = 1 - Math.exp(-dt * 8);
    this.smoothTarget.lerp(this.target, k);
    this.dist += (this.wantDist - this.dist) * (1 - Math.exp(-dt * 6));
    this.pitch += (this.wantPitch - this.pitch) * (1 - Math.exp(-dt * 6));

    const cp = Math.cos(this.pitch);
    const dir = this._v.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp).normalize();

    // 壁越しにならないよう、注視点からカメラ方向に飛ばして最初に当たった手前まで。
    // 部屋は狭いので大抵どこかの壁に当たる。minDist を下回らせない（顔に貼りつくのを防ぐ）。
    let dist = this.dist;
    if (this.collide && colliders.length) {
      this._ray.set(this.smoothTarget, dir);
      this._ray.near = 0;
      this._ray.far = dist;
      const hit = this._ray.intersectObjects(colliders, false)[0];
      // minDist はホイールで寄れる限界であって、ここでの下限ではない。狭い部屋では
      // 壁のほうが近いことが普通にあり、minDist で止めるとカメラが壁にめり込む。
      // 壁の内側を映すくらいなら、アバターに貼りつくほうがまだ良い。
      if (hit) dist = Math.max(0.25, Math.min(dist, hit.distance - 0.15));
    }

    this.camera.position.copy(this.smoothTarget).addScaledVector(dir, dist);
    this.camera.lookAt(this.smoothTarget);
  }
}
