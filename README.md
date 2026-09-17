# 箱庭を歩く — kiruya

Blender で作った箱庭の部屋（glTF メッシュ）の中を、kiruya（3D Gaussian Splatting）が
歩く。部屋はメッシュ、アバターはスプラットという混在で、壁の向こうに回った
アバターはちゃんと隠れる（Spark の SplatMesh が深度テストをする）。

`splats/viewer`（形式比較ビューア）から、**この目的に必要なものだけ**を持ってきた
リポジトリ。大きな検証用アセット（shrine / ShibuyaSQ など）は入っていない。

## 別の PC で動かす

```bash
git clone <このリポジトリ>
cd hakoniwa
npm install     # three / spark / vite ＋ Draco デコーダの配置まで
npm run dev     # → http://localhost:5173/
```

アバターのスプラット（約 17MB）はリポジトリに入っているので、追加の
アセット取得は要らない。**Blender の部屋だけ**を各自で用意する。

## 操作

| キー / 操作 | 動き |
|---|---|
| `W` / `S` | 前進 / 後退 |
| `A` / `D` | 左右に旋回 |
| `Q` / `E` | 左右に横歩き |
| `Shift` | 速歩（2 倍） |
| `V` | 視点切替（箱庭 ⇄ 肩越し） |
| `R` | 初期位置に戻す |
| ドラッグ | カメラを回す |
| ホイール | 寄り引き |

キーボードはアバター専用、マウスはカメラ専用で、混ざらない。

## 部屋を差し替える

いずれか。**制作中は 2 が速い。**

1. `public/room/hakoniwa.glb` に置く（起動時に自動で読む）
2. 起動中のページに **.glb をドラッグ&ドロップ**
3. `?room=<URL>` で指定

Blender 側の約束事（命名・単位・当たり判定・書き出し設定）は
**[docs/BLENDER_EXPORT.md](docs/BLENDER_EXPORT.md)** にまとめてある。
部屋がまだ無いあいだは仮の部屋（5×4m・家具つき）が出るので、
歩き心地やカメラの調整は先に進められる。

## 歩行の確認

```bash
npm test
```

ブラウザを開かずに、仮の部屋に対して当たり判定を検査する（`tests/test-walk.mjs`、
詳細は [tests/README.md](tests/README.md)）。壁のすり抜け・床の縁からの落下・
机の天板のすり抜け・段差の昇降・壁ぎわの滑りを数字で確認する。ビューア本体と
同じ `src/locomotion.js` を呼んでいるので、歩行ロジックを触ったらまずこれを通す。
見た目の調整だけは目で見るしかない。

## 構成

```
src/
  main.js            組み立て（描画・UI・ループ）
  room.js            .glb の読み込み、COL_/Spawn/Ceiling の解釈
  placeholder-room.js  部屋が無いあいだの仮の部屋（Node からも読めるのでテストの舞台）
  walker.js          kiruya の歩行リグ（胴体＋脚を股関節で振る）
  locomotion.js      1 ステップぶんの移動＝壁を滑り、床の上だけを歩く
  collision.js       raycast による床の高さと壁の法線
  follow-camera.js   アバターを追うカメラ（壁で寄る／箱庭プリセット）
public/
  avatar/            kiruya の分割パーツ（body + 脚L + 脚R）と parts_meta.json
  room/              ここに hakoniwa.glb を置く（.glb は .gitignore 済み）
tests/               歩行の当たり判定テスト（プロジェクト本体から独立。詳細は tests/README.md）
docs/BLENDER_EXPORT.md
```

アバターの分割パーツは `splats/split_parts.py` が作ったもの。スプラットはボーンを
持てないので、関節のところで PLY を割り、three.js の親子関係で脚を振っている。

## 分かっている制限

- 斜面には未対応（床の高さは拾うが、傾きに合わせてアバターは傾かない）。
- アバターは影を落とさない（スプラットはシャドウマップに描けない）。
  胴体パーツに接地影のスプラットが焼き込んであるので、その代わりになっている。
- glTF の KTX2 圧縮テクスチャは未対応。PNG / JPG で書き出すこと。
- 当たり判定は毎フレームの raycast。判定メッシュを細かくしすぎると重くなる。
