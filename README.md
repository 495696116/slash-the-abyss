# 斩渊 · 断刃关

魔搭 × Qoder × 盛趣游戏「AI+∞ 第三期」参赛原创作品。弟子沿风雪古道登山。独腿师父先在关隘旁看徒弟出刀，再请两位师兄于断桥试刀。镇渊殿前，师父将铁拐掷入青石，拔出一直藏在拐里的断刃。

## 在本机入关

使用 Node.js 22.12 或更新版本。在仓库根目录启动生产服务。浏览器打开[断刃关](http://127.0.0.1:4399/)。

```sh
npm ci
npm run build
node server/index.mjs
```

开发服务同时提供热更新、游戏资源和宗师接口，端口可通过 `PORT` 修改。发行版使用 `npm run build` 构建，由 `npm start` 提供服务。也可以单独部署 `dist/` 到静态站点，评刀和铸魂会由浏览器中的本地引擎完成。

## 部署到魔搭创空间

新建创空间时选择 Docker SDK，以本仓库根目录的 Dockerfile 构建。容器用 Node.js 同时提供游戏与两个推演接口，监听 `0.0.0.0:7860`。需要云端评刀时，在创空间运行环境配置 `MODELSCOPE_API_KEY`。容器支持用 `PORT` 覆盖监听端口，直接运行 Node 的本机默认端口为 4399。[魔搭 Docker 创空间文档](https://modelscope.cn/docs/studios/docker)

可在本机复现容器启动。

```sh
docker build -t zhanyuan:3.2 .
docker run --rm -p 127.0.0.1:7860:7860 zhanyuan:3.2
```

## 刀谱

| 操作 | 键鼠 |
| --- | --- |
| 移动 | WASD 或方向键 |
| 连斩、重劈 | J 或轻点左键连斩。U 或按住左键 0.26 秒自动重劈 |
| 锁敌 | 中键或 Tab 锁定最近对手，再按解除。滚轮切换目标 |
| 架刀、弹反 | K 或鼠标右键，起手 0.24 秒内接招触发完美弹反 |
| 一闪处决 | 弹反后在敌人金环持续的 0.85 秒内按轻击 |
| 闪避 | 空格或 Shift。翻滚中至收身后 0.38 秒内轻击可滑步回旋追斩。在刀锋前 0.18 秒内闪避可留下残影 |
| 两道铭刻刀魂 | Q、F |
| 八卦镇魂刀阵 | V，召下八柄镇魂巨剑 |
| 饮药 | E 或 R |
| 暂停、静音、调试 | Esc、M、F3 |

触屏可使用摇杆和招式按钮。首境由斩锋、守阙和断岳三名镇关铜傀持古青铜环首刀守路。普通招式可以从刀肩起势辨认，危险重击有刃上猩红寒芒与短钟声。捡起葫芦增加饮药次数，魂玉为刀阵充能。清场后到残剑雾障前听师父评刀，再将刀魂铭入兵刃。

寒松断桥上，沈重山持镇岳阔刀正面压阵，陆惊鸿持惊鸿唐刀绕侧突刺。陆惊鸿被弹反时，七米内的沈重山会赶来掩护。两人败退，各守一侧桥栏。沈重山以右膝着地拄住阔刀，陆惊鸿左膝半跪，以唐刀稳住呼吸。两位师兄各赠一段嘱托。越过石桥，走进前殿，师父才拔出断刃。师徒决斗落幕，殿后石阶上的黑金双门打开，出关诏书落款。

## 宗师与铸魂

服务依次读取 `MODELSCOPE_API_KEY`、`DASHSCOPE_API_KEY`、`OPENAI_API_KEY`。每家均可用同前缀的 `_BASE_URL` 和 `_MODEL` 指定接口与模型。响应的 `provider` 区分远端推演适配器（`modelscope-qwen`）和离线推演（`zhanyuan-semantic-engine`）。远端响应的 `source` 与 `model` 标明实际服务和模型。离线铸魂依照多词根与动作、方位计分，从玩家意象取名、题铭并调配粒子副色。未配置密钥或上游不可用时，宗师根据出刀时机、架势、闪避习惯和前次评语推演下一阵。师父对往次出关的记忆保存在当前浏览器。

两张幕间刀谱显示本局留存的出刀习惯、护犊执念与出关认可。第一境可看见断桥雾障或三刀反震的决定，第二境显示师父起手时长的变化与截击方向。继续入关后，断桥活动范围、反震判定和师父的实际起手帧数读取同一份规则。

铸魂区分流派否定、施法条件和受保护目标，分别给招式与触发方式计分。组合意象取首个实词的首字和末个实词的尾字，用全文 FNV-1a 选取本流派十二种题铭词尾之一。战斗栏 Q、F 显示四字短铭，悬停可看全名。连锁雷霆的流派字段为 `school: "chain_lightning"`，既有回放和战斗执行使用 `shape: "thunder_chain"`。

服务端 `ORACLE_TIMEOUT_MS` 默认 6500 毫秒，可设为 500 至 8000 毫秒，网页为两种请求统一预留 10500 毫秒。上游提供具体模型版本时，响应的 `model` 使用该版本。上游未提供可采用的文段时，返回本地推演与 `fallbackReason: "empty_upstream_content"`。

| 接口 | 请求 | 结果 |
| --- | --- | --- |
| `/api/master-judge`、`/api/master-review` | `stage, stats, history, mind, brothers` | 弱点点评、师徒关系、下一阵规则、宗师战术与出关封号 |
| `/api/forge-soul`、`/api/forge-skill` | `intent`，最多 160 字 | 刀魂名、形态、触发条件与战斗参数 |

## 美术、动捕与音频

`public/assets/models/` 收录 C01-v2 弟子、独腿师父、双师兄和铜傀，以及 W01～W06 六把兵器。新兵刃的握柄截面和刀尖从实际网格取样，跟随角色右手骨。C01-v2、双师兄、铜傀、三把专属兵器和镇渊门柱在发布前把内嵌贴图处理为 WebP。颜色图优先保留 2048 像素，法线和材质图保留 1024 像素，单件模型控制在 5 MB 以内。P07 双扇镇渊门各高 20.6 米，以两侧石阙内缘为轴开合。门楣托起 P02 的双层屋冠，门后八米、十八米、三十五米各有一层劫云与断崖。`public/assets/v2/` 保留场景、掉落、原有动捕、地表材质、特效与书法资源。`public/assets/audio/` 收录四人十八段对白、四首按战局切换的音乐和四段重音效。对白时配乐自动降低。

```sh
npm run sync-models -- /path/to/meshy-delivery/v1
npm run sync-v2-assets -- /path/to/meshy-delivery/v2
npm run sync-v2-assets -- --cast /path/to/meshy-delivery/v2
npm run sync-v3-assets -- /path/to/meshy-delivery/v2
npm run build
```

V2 同步读取交接单和清单，核验所需资源与动作名，将八个模型的颜色贴图收至 1024 像素、法线与材质图收至 512 像素。动捕包仅保留动画轨及其节点层级。同步通过校验后整体替换游戏素材目录。`CharacterAnimator` 在模型空间锁定根骨水平位移，由游戏胶囊体控制角色位置。项目原创源码按 [MIT 许可证](LICENSE) 发布。

第二次同步仅更新已经绑骨的 C01-v2、C04、C05。也可用 `npm run sync-v2-assets -- --hero /path/to/C01-v2` 单独同步弟子与十种语义动捕。标准身体交付位置为 `selected/rigged.glb`。合并动作包可附 `mocap/mocap-manifest.json`，逐条交付可放 `clips/<semantic_key>.glb`。谷底场景和其他角色的动作沿用现有素材。

V6.0 随附 Pavo 山门循环与四幕 1080p 成片。视频按自身时间轴播放同期对白、拟音和字幕。首页探索、铜傀、双师兄与师父各用一首 Gemini Lyria 配乐，从母带三分之一处剪入并循环。

实战与画卷共用十八条逐句配音，其中九条使用乔冉交付的精切角色母带。陆惊鸿的三条战斗对白和另外六条画卷对白使用对应角色的独立声线，经过齿音控制与山谷早期反射处理。素材源目录的 `audio-qc.json` 记录每句台词、解码采样数与响度。同步工具对照 `scripts/release-media.json` 识别旧音源，生产构建用同一清单核验全部二十七个音画文件的 SHA-256。

四幕过场支持把 `01.mp4`～`04.mp4` 放入 `public/assets/cutscenes/`，也接受 `01-intro.mp4`、`02-bridge-brothers.mp4`、`03-draw-blade.mp4`、`04-gate-open.mp4`。缺片或解码失败时，播放器使用对应的 1600 像素 WebP 原画、分层视差、天气粒子、录制对白和逐句字幕。M 或右上角音量键可随时切换画卷的配音和配乐。键盘焦点停在音量键时，空格开关声音。焦点在画面或跳过键上时，空格结束过场，画面在 0.4 秒内叠化回实机。服务运行时按场次刷新清单，静态发行版在构建时生成资源索引。

## 实机验收与回放

先保持开发或发行服务运行，再执行验收。

```sh
npm test
npm run test:review
npm run test:pace
npm run test:cutscenes
npm run test:movies
npm run test:voices
npm run test:stance
npm run test:duel
npm run test:seal
```

`test:review` 以可复现的 60 Hz 战斗输入推进全部三境，验证两次铸魂、宗师半血、殿门和出关诏书，并从真实 WebGL 画面截取十张 1280 × 720 的鉴赏图。验收还会从实际网格读取师徒握柄位置，检查弟子、铜傀、两位师兄和师父的持刀姿势、刀尖方向、让桥站位及门轴开角，并测量草海净空及诏书左下湿石高光。八方向导航检查使用游戏本身的胶囊半径、场景障碍和剑意雾障。`test:pace` 在真实动画帧中通过浏览器键盘事件完成三境，输出每境帧率、P95 帧耗、实机 GPU 与声音请求。`test:seal` 检查真实短按、援护与震退、双膝站位、血条对齐、幕间焦点、中文输入法及音轨静音与停表，也在四档视口验证刀魂短铭间距、幕间三栏和延迟回包。macOS 默认使用本机 Chrome 和 Metal，其他环境可先运行 `npx playwright install chromium`。使用 `PREVIEW_URL` 可指定验收地址，`REVIEW_DIR` 可修改审图目录。

`test:duel` 通过浏览器鼠标事件验证轻重击分界、左右键并按、架刀锁存和滚轮锁敌。它还会复演极限闪避与追斩，检查六种刀魂、拍摄寒松像素遮罩，并在连续六轮自由试炼通关后核对 DOM、监听器和 WebGL 资源。M5 Pro Metal 上的 `test:pace` 额外校验整关战斗帧间隔的 P95 不超过 17.5 毫秒。

调试入口为 `window.__ZHANYUAN_DEBUG__`。可用 `getState()` 查看当前战局，`scanWalkableGrid()` 检查导航，`exportReplayBundle()` 导出输入与宗师判定，`loadReplayBundle(bundle)` 离线复演。旧版回放沿用记录时的战斗规则。
