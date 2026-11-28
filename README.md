# 斩渊：断刃关（Slash the Abyss: Broken Blade Gate）

魔搭 × Qoder × 盛趣游戏「AI+∞ 第三期」参赛原创作品。黑曜石镜台上有三阵杀劫。宗师读招变阵，弟子以中文刀意铸魂，最后面对亲自守关的独腿师父。

## 在本机入关

使用 Node.js 22.12 或更新版本。在仓库根目录运行以下命令，打开 [断刃关本地预览](http://127.0.0.1:4399/)。

```sh
npm ci
npm run build
npm start
```

`npm run dev` 在同一端口提供热更新和后端接口，`PORT` 可指定其他端口。浏览器使用本地打包的 Three.js、模型和系统字体。声音在第一次交互后由 Web Audio 合成。用普通 HTTP 服务打开 `dist/` 时，铸魂与评招会直接使用本地引擎。

## 第一刀

WASD 移动。J 或点击左键连斩，U 或长按左键重劈。K 或右键架刀，起手 0.24 秒内接招可完美弹反。敌人脚下出现金环后，0.85 秒内轻击可瞬步处决。空格或 Shift 闪避，Q、E 释放两道铭刻刀魂。Esc 查看招式谱并暂停，M 静音，F3 显示状态与输入探针。触屏可以使用画面中的方向和招式按钮。

第一劫后，宗师根据轻重击、贪刀、闪避、弹反、背刺、用时与余血调整第二劫。第二劫后，前两阵的记录决定宗师的佯攻、拦截方向和压迫节奏。带有弹反、连招或闪避条件的刀魂也会随对应动作触发。第三劫师父半血时点燃断刃，连续三次瞬步突刺后放出环形剑气。可以侧闪、迎刃弹反，或穿过剑波保住架势。落败后可重试当劫。

## 宗师与铸魂

后端从启动进程环境读取 `MODELSCOPE_API_KEY`。可选的 `MODELSCOPE_BASE_URL` 默认取 `https://api-inference.modelscope.cn/v1`，`MODELSCOPE_MODEL` 默认取 `Qwen/Qwen3-32B`。

| 本地 POST 路径 | 请求内容 | 返回内容 |
| --- | --- | --- |
| `/api/master-judge` | `stage, stats, history, mind` | 数据点评、师徒关系与记忆、下一阵规则、宗师战术权重、出关封号 |
| `/api/forge-soul` | `intent`（最多 160 字） | 四字名、六种形态之一、触发条件、色相、作用半径、击退和吸附量 |

远端结果经枚举、长度与数值边界校验。缺少密钥、上游失败、超时或返回无效 JSON 时，本地宗师根据相同指纹与历史给出结果。`source` 记录 `modelscope` 或 `local`。铸魂客户端预算为 790 毫秒，评招为 2750 毫秒。请求在幕间异步处理。

## 人物与武器

三名 Meshy 角色保留项目交付的 24 关节骨架、PBR 材质及独立行走、跑步动作。三把武器各有独立握把原点。游戏以世界矩阵同步手骨挂点，消除厘米骨架的缩放影响。主角在首页将长刀斜背于 Spine，入关后移至右手。上身扭转分配给三节脊骨，双臂和站定的双腿使用双段 IK，宗师左膝下的三角形按骨骼权重裁切。

```sh
npm run sync-models
npm run sync-models -- /path/to/meshy-delivery/v1
```

同步脚本优先选择各角色的 `selected/rigged.glb`，再选择 `selected/model.glb`，也支持直接投放编号为 C01、C02、C03、W01、W02、W03 的 GLB。编辑用 GLB 将内嵌贴图缩至最长边 1024 像素，以无损 WebP 保存。构建会另行压缩发行副本的贴图，保留顶点、蒙皮、骨架与动画。替换 `public/assets/models/` 下的自包含 GLB 后刷新即可加载。没有对应文件时，游戏使用程序化黑金装甲、双段 IK 和内置武器。原创代码依 [MIT 许可证](LICENSE) 发布。

## 验收与回放

```sh
npm test
# 保持 npm start 运行，在另一个终端执行
npm run test:review
npm run test:pace
```

验收脚本在 macOS 上优先使用已安装的 Chrome，其他环境可先运行 `npx playwright install chromium`。`PREVIEW_URL` 和 `REVIEW_DIR` 可指定服务与七张 640 像素审图的保存位置。实时节奏验收通过键盘正常通关，同时记录墙钟、局内时长和帧耗。三劫的目标时长分别为 35–45、45–55、50–70 秒。固定步进验收采用同一组按键决策。真实输入回放保存在 [tests/fixtures/sample-replay.json](tests/fixtures/sample-replay.json)。

`window.__ZHANYUAN_DEBUG__` 使用与实时游戏相同的 60 Hz 固定步长。

```js
const d = window.__ZHANYUAN_DEBUG__
d.reset({ seed: 38971, stage: 1 })
d.step(30, { x: -1 })
d.step(1, { guard: true })
d.step(12, { light: true })
d.getState()
d.scanWalkableGrid()
d.setCameraPreset('master')
const bundle = d.exportReplayBundle()
d.loadReplayBundle(bundle)
d.setCameraPreset('auto')
d.resume()
```

`reset` 接受可选的 `initialState`。手动推进支持移动轴 `x/z`、世界瞄点 `aimX/aimZ` 和 `light/heavy/guard/dodge/q/e`。移动和格挡持续整个步进段，攻击、闪避和命令仅在第一帧按下。回放保存初始世界、种子、输入段和 AI 的实际结果，离线重放可还原最终战局。V1.0 回放继续按原战斗数值运行。机位支持 1–6 或 `overview/student/master/gate/combat/duel`。帧耗统计来自浏览器真实动画帧，八方向扫描使用实际胶囊半径、边界、掩体和当前雷池半径。
