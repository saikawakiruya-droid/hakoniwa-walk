// 箱庭（Blender で作った部屋／glTF メッシュ）の中を kiruya（3DGS）が歩く。
//
// 部屋はメッシュ、アバターはスプラットという混在。Spark の SplatMesh は深度テストを
// するので、壁の向こうに回ったアバターはちゃんと隠れる。
//
// 部屋の差し替え方は 3 通り:
//   1. public/room/hakoniwa.glb に置く（起動時に自動で読む）
//   2. ページに .glb をドラッグ&ドロップ（Blender で書き出し直すたびにこれが一番速い）
//   3. ?room=<URL> で指定
// どれも無ければ仮の部屋（src/room.js）が出る。Blender 側の約束事は docs/BLENDER_EXPORT.md。

import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { SparkRenderer } from "@sparkjsdev/spark";
import { loadRoom, colliderHelper } from "./room.js";
import { buildPlaceholderRoom } from "./placeholder-room.js";
import { Walker } from "./walker.js";
import { FollowCamera } from "./follow-camera.js";
import { floorAt } from "./collision.js";
import { moveOnFloor } from "./locomotion.js";

const BASE = import.meta.env.BASE_URL.replace(/\/+$/, "");
const asset = (p) => BASE + p;
const DEFAULT_ROOM = asset("/room/hakoniwa.glb");

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const noteEl = $("room-note");
const params = new URLSearchParams(location.search);

// --- 描画まわり ---------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color("#10151b");
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.02, 500);

// PBR マテリアルは環境光が無いと真っ黒になる。HDRI を配るのは大げさなので three 同梱の
// RoomEnvironment を焼いて環境マップにする（外部ファイル不要）。
const pmrem = new THREE.PMREMGenerator(renderer);
const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = envMap;

const hemi = new THREE.HemisphereLight("#dfeaf5", "#4a4136", 1.1);
const sun = new THREE.DirectionalLight("#ffeccf", 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0008;
scene.add(hemi, sun, sun.target);

const spark = new SparkRenderer({ renderer, preUpdate: false, minSortIntervalMs: 33 });
scene.add(spark);

const follow = new FollowCamera(camera, renderer.domElement);

addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// --- 部屋 ----------------------------------------------------------------------
let room = null;
let roomLabel = "仮の部屋";
let helper = null;

function disposeRoom() {
  if (!room) return;
  scene.remove(room.root);
  room.root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry?.dispose();
    const m = o.material;
    (Array.isArray(m) ? m : [m]).forEach((x) => x?.dispose?.());
  });
  if (helper) {
    scene.remove(helper);
    helper = null;
  }
  room = null;
}

// 部屋の大きさに合わせて、日ざしの向き・影の範囲・カメラの引ける幅を決める。
function fitToRoom(r) {
  const size = r.bounds.getSize(new THREE.Vector3());
  const center = r.bounds.getCenter(new THREE.Vector3());
  const span = Math.max(size.x, size.z, 1);

  sun.position.set(center.x + span * 0.8, r.bounds.max.y + span * 0.9, center.z + span * 0.5);
  sun.target.position.copy(center);
  sun.target.updateMatrixWorld();
  const cam = sun.shadow.camera;
  cam.left = -span; cam.right = span; cam.top = span; cam.bottom = -span;
  cam.near = 0.1; cam.far = span * 4;
  cam.updateProjectionMatrix();

  follow.maxDist = Math.max(8, span * 2.5);
  PRESET_DIST_DIORAMA = span * 1.6; // 箱庭モードで部屋全体が入る引き
  if ($("view").value === "diorama") follow.wantDist = Math.min(PRESET_DIST_DIORAMA, follow.maxDist);
}
let PRESET_DIST_DIORAMA = 8;

// 箱庭（見下ろし）では部屋の中が見えないと困るので、天井・屋根は隠す。
// Blender 側は天井オブジェクトの名前を Ceiling / Roof / 天井 / 屋根 で始める約束。
const CEILING_NAME = /^(ceiling|roof|天井|屋根)/i;
function applyCeiling() {
  if (!room) return;
  const hide = $("view").value === "diorama";
  room.root.traverse((o) => {
    if (o.isMesh && CEILING_NAME.test(o.name) && !o.userData.colliderOnly) o.visible = !hide;
  });
}

function useRoom(r) {
  disposeRoom();
  room = r;
  scene.add(r.root);
  fitToRoom(r);
  applyColliderHelper();
  applyCeiling();
  applyAvatarOnly();
  respawn();
  noteEl.textContent = r.placeholder ? "仮の部屋を表示中 — Blender の .glb をドロップすると差し替わります" : "";
}

async function loadRoomFrom(source, label) {
  statusEl.textContent = `部屋を読み込み中… (${label})`;
  try {
    const r = await loadRoom(source);
    useRoom(r);
    roomLabel = label;
  } catch (e) {
    statusEl.textContent = `${label} を読めませんでした: ${e.message}`;
    if (!room) useRoom(buildPlaceholderRoom());
  }
}

// --- アバター -------------------------------------------------------------------
// 17MB のスプラットなので、読み終わるまで待たずに部屋だけ先に描き始める。
let walker = null;

async function loadWalker() {
  const meta = await fetch(asset("/avatar/parts_meta.json")).then((r) => r.json());
  const w = new Walker({
    body: asset("/avatar/part_body.ply"),
    legs: [asset("/avatar/part_legL.ply"), asset("/avatar/part_legR.ply")],
    pivot: meta.P,
    footY: meta.foot_ellipse.y,
    height: Number($("height").value),
  });
  scene.add(w.moveRoot);
  walker = w; // 位置決めのため、読み込み完了を待たずに参照を立てる
  applyHeight();
  respawn();
  await w.load();
  return w;
}

// --- 移動 -----------------------------------------------------------------------
const KEYS = new Set(["w", "a", "s", "d", "q", "e"]);
const keys = {};
let shiftDown = false;

addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (KEYS.has(k)) { keys[k] = true; e.preventDefault(); }
  if (e.key === "Shift") shiftDown = true;
  if (k === "v") toggleView();
  if (k === "r") respawn();
});
addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  if (KEYS.has(k)) keys[k] = false;
  if (e.key === "Shift") shiftDown = false;
});
addEventListener("blur", () => { for (const k of KEYS) keys[k] = false; shiftDown = false; });

// アバターをスポーン地点へ戻し、カメラもその背後へ回す。
// アバター（17MB）の読み込み前でも呼ばれる ― そのときもカメラだけは正しい場所を
// 向かせておく（でないと読み込み中ずっと壁を見せられる）。
function respawn() {
  const s = room?.spawn;
  const x = s ? s.position.x : 0;
  const z = s ? s.position.z : 0;
  const heading = s ? s.heading : 0;
  const y = floorAt(room?.colliders ?? [], x, z, (s ? s.position.y : 0) + 2.0, 8) ?? 0;
  const eye = (walker?.height ?? Number($("height").value)) * 0.75;
  walker?.place(x, y, z, heading);
  follow.faceBehind(heading);
  follow.setTarget(x, y + eye, z);
}

const TURN_SPEED = 2.4; // rad/s
const _delta = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

function step(dt) {
  if (!walker) return;
  const colliders = room?.colliders ?? [];
  if (keys.a) walker.heading += TURN_SPEED * dt;
  if (keys.d) walker.heading -= TURN_SPEED * dt;

  const speed = Number($("speed").value) * (shiftDown ? 2 : 1);
  walker.forward(_fwd);
  walker.right(_right);
  _delta.set(0, 0, 0);
  if (keys.w) _delta.addScaledVector(_fwd, speed * dt);
  if (keys.s) _delta.addScaledVector(_fwd, -speed * dt);
  if (keys.e) _delta.addScaledVector(_right, speed * dt);
  if (keys.q) _delta.addScaledVector(_right, -speed * dt);

  const moving = _delta.lengthSq() > 1e-10;
  if (moving) {
    moveOnFloor(colliders, walker.position, _delta, walker);
  }

  walker.animate(dt, moving || keys.a || keys.d, {
    speed: Number($("speed").value) * 1.7,
    amp: Number($("amp").value),
    bob: Number($("bob").value),
    sway: Number($("sway").value),
  });

  follow.setTarget(walker.position.x, walker.lookY, walker.position.z);
  follow.update(dt, colliders);
}

// --- UI ------------------------------------------------------------------------
function bindNumber(id) {
  const el = $(id), out = $(`${id}-v`);
  const show = () => { if (out) out.textContent = el.value; };
  el.addEventListener("input", show);
  show();
}
["height", "speed", "amp", "bob", "sway", "clip-start", "clip-split", "clip-blend", "clip-test-deg"].forEach(bindNumber);

function applyHeight() {
  const h = Number($("height").value);
  if (walker) walker.setHeight(h);
  follow.minDist = h * 0.8; // これ以上は寄らない（壁際でも顔に貼りつかない）
}
$("height").addEventListener("input", applyHeight);

function applyView() {
  const v = $("view").value;
  follow.setPreset(v);
  if (v === "diorama") follow.wantDist = Math.min(PRESET_DIST_DIORAMA, follow.maxDist);
  applyCeiling();
}
function toggleView() {
  $("view").value = $("view").value === "walk" ? "diorama" : "walk";
  applyView();
}
$("view").addEventListener("change", applyView);
$("respawn").addEventListener("click", respawn);
$("shadows").addEventListener("change", () => {
  renderer.shadowMap.enabled = $("shadows").checked;
  scene.traverse((o) => { if (o.isMesh && o.material) o.material.needsUpdate = true; });
});
$("lighting").addEventListener("change", () => {
  // Blender でライティングを焼き込んだテクスチャを使うなら、こちらのライトは邪魔になる。
  const baked = $("lighting").value === "baked";
  hemi.intensity = baked ? 0 : 1.1;
  sun.intensity = baked ? 0 : 2.2;
  scene.environment = baked ? null : envMap;
});

function applyColliderHelper() {
  if (helper) { scene.remove(helper); helper = null; }
  if ($("show-col").checked && room) {
    helper = colliderHelper(room.colliders);
    helper.visible = !$("avatar-only").checked;
    scene.add(helper);
  }
}
$("show-col").addEventListener("change", applyColliderHelper);

// リグ調整用: 部屋（当たり判定ワイヤーフレームも含む）を消してアバターだけ見せる。
function applyAvatarOnly() {
  const hide = $("avatar-only").checked;
  if (room) room.root.visible = !hide;
  if (helper) helper.visible = !hide;
}
$("avatar-only").addEventListener("change", applyAvatarOnly);

// ① 消す範囲（境界・ぼかし幅）と常時プレビュー。
function applySplit() {
  walker?.setSplit(Number($("clip-split").value), Number($("clip-blend").value));
}
$("clip-split").addEventListener("input", applySplit);
$("clip-blend").addEventListener("input", applySplit);
$("clip-preview").addEventListener("change", () => {
  walker?.setPreview($("clip-preview").checked);
});

// ② いつ隠すか（股関節がどれだけ後ろへ振れたら隠れ始めるか）。
function applyFadeThreshold() {
  walker?.setFadeThreshold(Number($("clip-start").value));
}
$("clip-start").addEventListener("input", applyFadeThreshold);

// テスト角度で静止させる（一瞬で見えづらい自動フェードの代わりに、手で角度を
// 固定してじっくり確認する）。チェックが入っている間だけ有効。
function applyTestSwing() {
  const on = $("clip-test-on").checked;
  walker?.setTestSwing(on ? Number($("clip-test-deg").value) : null);
}
$("clip-test-on").addEventListener("change", applyTestSwing);
$("clip-test-deg").addEventListener("input", applyTestSwing);

// --- .glb ドロップで部屋を差し替え ------------------------------------------------
addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("dragging"); });
addEventListener("dragleave", (e) => { if (e.relatedTarget === null) document.body.classList.remove("dragging"); });
addEventListener("drop", async (e) => {
  e.preventDefault();
  document.body.classList.remove("dragging");
  const file = e.dataTransfer.files[0];
  if (!file) return;
  if (!/\.(glb|gltf)$/i.test(file.name)) {
    statusEl.textContent = `${file.name} は未対応です（.glb / .gltf をドロップしてください）`;
    return;
  }
  await loadRoomFrom(await file.arrayBuffer(), file.name);
});

// --- 起動 -----------------------------------------------------------------------
if (params.get("view") === "walk") $("view").value = "walk";
applyHeight();
useRoom(buildPlaceholderRoom()); // まず仮の部屋。本物があればあとで差し替わる
applyView();

let last = 0;
let frameMs = 0;
let statusAt = 0;
renderer.setAnimationLoop((t) => {
  const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
  last = t;
  if (dt) step(dt);
  renderer.render(scene, camera);

  if (dt) frameMs = frameMs ? frameMs * 0.92 + dt * 1000 * 0.08 : dt * 1000;
  if (t - statusAt > 500) {
    statusAt = t;
    const fps = frameMs ? (1000 / frameMs).toFixed(0) : "–";
    const load = walker ? (walker.ready ? "" : "\nアバター読み込み中…") : "\nアバター読み込み中…";
    statusEl.textContent = `${roomLabel} — ${fps} fps\n${(room?.notes ?? []).join("\n")}${load}`;
  }
});

loadWalker()
  .then((w) => {
    w.ready = true;
    applySplit();
    applyFadeThreshold();
    walker?.setPreview($("clip-preview").checked);
    applyTestSwing();
  })
  .catch((e) => { statusEl.textContent = `アバターを読めませんでした: ${e.message}`; });

(async () => {
  const url = params.get("room") || DEFAULT_ROOM;
  if (!params.get("room")) {
    // 既定パスは「まだ無い」のが普通。仮の部屋のままにする。
    // Vite の dev サーバは存在しないパスにも index.html を 200 で返すので、
    // ステータスだけでは判定できない。content-type が HTML なら「無い」とみなす。
    const head = await fetch(url, { method: "HEAD" }).catch(() => null);
    if (!head || !head.ok) return;
    if ((head.headers.get("content-type") || "").includes("html")) return;
  }
  await loadRoomFrom(url, url.split("/").pop());
})();

Object.assign(window, { __scene: scene, __camera: camera, __follow: follow, __room: () => room, __walker: () => walker });
