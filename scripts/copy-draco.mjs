// Blender の glTF エクスポートは「圧縮 (Draco)」を既定で勧めてくるので、
// デコーダを同梱しておく。CDN に取りに行かせるとオフラインや社内網で詰まるため、
// npm install 後に three のディストリビューションからコピーして public/draco/ に置く。
import { mkdir, copyFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const src = path.resolve("node_modules/three/examples/jsm/libs/draco/gltf");
const dst = path.resolve("public/draco");

if (!existsSync(src)) {
  console.warn("[copy-draco] three の draco デコーダが見つかりません。Draco 圧縮なしの .glb のみ読めます。");
  process.exit(0);
}
await mkdir(dst, { recursive: true });
for (const f of await readdir(src)) {
  await copyFile(path.join(src, f), path.join(dst, f));
}
console.log(`[copy-draco] ${dst} にデコーダを配置しました`);
