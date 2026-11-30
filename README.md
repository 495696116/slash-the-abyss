<h1 align="center">斩渊：断刃关 · Slash the Abyss: Broken Blade Pass</h1>

<p align="center"><strong>纯 Three.js 打造的暗黑武侠 3D 动作游戏——师父会记住你的每一次闪避与贪刀并在终局变阵截杀你，而你写下的任意一句刀意都会实时编译成可释放的 3D 剑招。</strong></p>

<p align="center"><strong>简体中文</strong> · <a href="README.en.md" lang="en">English</a></p>

<p align="center">
  <a href="https://www.modelscope.cn/studios/QiaoRan2979/slash-the-abyss"><img src="https://img.shields.io/badge/ModelScope_Studio-%E5%9C%A8%E7%BA%BF%E8%AF%95%E7%8E%A9-866125?style=flat&amp;labelColor=252B2D" alt="ModelScope Studio 在线试玩"></a>
  <img src="https://img.shields.io/badge/Runtime_AI-Qwen3--32B-375C56?style=flat&amp;labelColor=252B2D" alt="Runtime AI: Qwen3-32B">
  <img src="https://img.shields.io/badge/Three.js_WebGL2-60_FPS-405368?style=flat&amp;labelColor=252B2D" alt="Three.js WebGL2 · 60 FPS">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-5C4D40?style=flat&amp;labelColor=252B2D" alt="License: MIT"></a>
</p>

<p align="center"><a href="https://www.modelscope.cn/studios/QiaoRan2979/slash-the-abyss"><img src="docs/media/demo-preview.gif" width="760" alt="镇渊殿前六秒实机。绯红刀浪贴地掠过，雷击过后，八柄镇魂剑落阵。"></a></p>

<p align="center"><strong><a href="https://www.modelscope.cn/studios/QiaoRan2979/slash-the-abyss">在浏览器里闯断刃关 →</a></strong><br><sub>点「踏入山门」开始。键鼠和触屏均可操作，试玩无需自备模型密钥。</sub></p>

## 三劫出关

十年前，师父断了一条腿，守住了这座山门。十年后，你要从这里出去。先过古道铜傀，再闯两位师兄把守的断桥。走到镇渊殿前，师父才从铁拐里抽出那把断刃。《斩渊》是魔搭 × Qoder × 盛趣游戏「AI+∞ 第三期」的原创参赛作品。

<table>
<tr>
<td width="42%" valign="middle">
<a href="docs/media/cover-keyart.jpg"><img src="docs/media/cover-keyart.jpg" alt="山门封面，弟子持刀立在雪阶与灯火前。" width="100%"></a>
<p align="center"><sub>陈断 · 山门雪阶</sub></p>
</td>
<td valign="top">
<p><strong>背刀疾跑，踏雾瞬步</strong><br>24 骨骼的四元数阻尼让斜背长刀随步起伏。按下攻击当帧居合，慢行停刀 2.2 秒后越肩归背。瞬步时前压约 31°，刃下留一道寒雾定影。</p>
<p><strong>师父记招，师兄护短</strong><br>师父跨劫观招变阵，你可以用一句话铸刀魂。断桥上弹开陆惊鸿，沈重山若在七米之内，会立刻离开自己的位置来救人。</p>
<p><strong>八卦镇魂天剑阵</strong><br>高斜俯镜头下，十六柄镇魂天剑拖着彗星尾焰斜贯青石，中心冲天光柱与双八芒星罗盘交错旋转。GPU 着色器绘出六类刀魂，寒松挡住人物时枝叶变淡。</p>
<p><strong>四幕有声宽银幕</strong><br>2.35:1 过场沿镜头时间轴同步对白、拟音和字幕。进战后，国风交响随对手换曲，人物开口时配乐让出人声。</p>
</td>
</tr>
</table>

<table>
<tr>
<td width="33%" align="center"><a href="docs/media/showcase-sheathe-sprint.jpg"><img src="docs/media/showcase-sheathe-sprint.jpg" alt="背刀疾跑侧倾，随后右手越肩将刀交回背后。" width="100%"></a></td>
<td width="33%" align="center"><a href="docs/media/showcase-mist-dash.jpg"><img src="docs/media/showcase-mist-dash.jpg" alt="三个实机时刻。铜傀一刀斩过，弟子已踏雾移开。" width="100%"></a></td>
<td width="33%" align="center"><a href="docs/media/showcase-ult-swords.jpg"><img src="docs/media/showcase-ult-swords.jpg" alt="镇渊殿前，双八芒星八卦金阵展开，冲天剑柱立在阵眼，十六柄青铜天剑拖着赤金彗星尾焰斜贯大地。" width="100%"></a></td>
</tr>
<tr>
<td align="center"><strong>背刀疾跑与越肩归背</strong></td>
<td align="center"><strong>踏雾留影极限闪避</strong></td>
<td align="center"><strong>十六天剑 · 八卦镇魂刀阵</strong></td>
</tr>
</table>

最早的圆台只够试刀。第二轮把路拉成山道，玩家能靠灯火认路。第三轮让两位师兄一人压正面、一人绕侧翼。第四轮专门留了几秒，让两位师兄在落败后各自拄刀屈膝，把桥中央让给你。

<p align="center"><a href="docs/media/showcase-evolution.jpg"><img src="docs/media/showcase-evolution.jpg" alt="熔岩圆台、风雪古道、断桥援护与双师兄让桥，四幅实机画面。" width="760"></a></p>

## 两个能在下一场验证的 AI 决定

**让师父猜错一次。** 第一劫多向左闪，在哪一刀上贪了追击也会算进去。幕间，师父读本劫统计、最近两段履历和师徒心境，定下断桥雾障是否收窄、三刀是否反震。第二次听完评刀，再去镇渊殿试试换边闪。师父的截击方向与起手节奏都从同一份已校验的战术里取。[评刀规则](shared/rules.mjs) · [战斗判定](src/combat.ts)

**给自己的弹反写一句刀意。** 在幕间输入「弹反时让连锁雷霆穿过刀影」。离线引擎会编译出 `thunder_chain` 和 `on_parry`，铭刻后，下一次成功弹反就能在敌人间引出雷链。编译器接受最多 160 字，在六种形态和四种触发里选取组合，再限定范围、牵引、击退和色相。这个例子可以原样复现。[可试玩的刀意样例](tests/fixtures/forge-intents.json) · [模型接口](server/api.mjs)

## 五模态 AI 造游管线

[![黑金架构图。创作期的代码、三维、电影、配乐、配音汇入游戏。运行期的评刀和铸魂经过 Qwen3-32B 或确定性本地引擎，输出下一劫规则和能释放的 3D 刀魂。](docs/media/ai-pipeline-architecture.svg)](docs/media/ai-pipeline-architecture.svg)

| 工程环节 | 可复核的制作决定 |
| --- | --- |
| **Qoder · AI 辅助编码** | 战斗每秒固定推进 60 步，画面独立渲染。命中时仅交锋双方顿帧，单槽缓冲只留一次后续输入。在 360 帧、24 骨骼的回放里，相邻帧最大转角为 **15.33°**。[惯性动画验收](tests/v8-inertial-locomotion.test.ts) |
| **Meshy · 角色、刀与动捕** | 设定图转为绑骨角色，动捕交付含 60 fps FBX，网页主角包的 20 段动作以 30 Hz 存关键帧，播放时插值。剥掉重复网格与贴图后只留骨架和关键帧。整包 **873 KB**，折合每段约 44 KB。刀鞘位置按真实蒙皮表面校准，站、走、跑共 **1,392 帧**，所测刀背间隙 **4.2–6.0 cm**，样本中未见相交。[动画打包](scripts/glb.mjs) · [背刀几何验收](tests/v8-sheathe-and-mocap.test.ts) |
| **Pavo · 宽银幕电影** | 山门循环与四幕 1080p 影片采用 2.35:1 画幅，发行母带用 H.264 和 `+faststart`，浏览器可边下边播。遇到解码失败，对应原画、视差和录音接着讲完这幕。[过场播放器](src/cutscenes.ts) |
| **Gemini Lyria · 配乐与配音母带** | 探索、铜傀、双师兄、宗师各有一首配乐，从母带约三分之一处切入高潮循环。四名角色的十八句对白单独混响，开口时压低乐队音量。生产构建逐件校验 27 份发行音画素材。[声音混合](src/sound.ts) · [母带清单](scripts/release-media.json) |
| **ModelScope · 运行期推演** | `Qwen/Qwen3-32B` 在幕间接收战斗遥测 JSON 或刀意。评刀落成场地法则与宗师截击方向，铸魂落成有界 3D 参数。服务端校验模型答卷，缺密钥、超时或结果无效时使用确定性推演。[请求与校验](server/api.mjs) · [裁定与铸魂](shared/rules.mjs) |

拔刀在输入帧开始，命中仍由招式的接触帧决定。收刀要等脚步和刀势都稳下来。低速移动且停止出刀 **2.2 秒**后启动越肩动作，约 **0.24 秒**收完，持续疾跑会提前触发。按住前进试一次，就能看见手和刀在肩后交接。[刀与手的交接](src/animator.ts)

## 本地运行

使用 Node.js 22.12 或更新版本。从仓库根目录启动开发服务。

```sh
npm ci && npm run dev
```

打开 [本地山门](http://127.0.0.1:4399/)。开发服务同时提供热更新和两个 AI 接口。发行版用 `npm run build && npm start`，只托管 `dist/` 也能用浏览器内置规则通关。60 FPS 是画面目标，模拟固定为 60 Hz。

### 模型配置

在启动服务的终端或创空间的运行环境中设置变量。按下表顺序，首个非空密钥决定服务商。`_BASE_URL` 填兼容接口的基础地址，服务端会追加 `/chat/completions`。

| 服务 | 密钥 | 可选覆盖 | 默认模型 |
| --- | --- | --- | --- |
| ModelScope | `MODELSCOPE_API_KEY` | `MODELSCOPE_BASE_URL`、`MODELSCOPE_MODEL` | `Qwen/Qwen3-32B` |
| DashScope | `DASHSCOPE_API_KEY` | `DASHSCOPE_BASE_URL`、`DASHSCOPE_MODEL` | `qwen-plus` |
| OpenAI | `OPENAI_API_KEY` | `OPENAI_BASE_URL`、`OPENAI_MODEL` | `gpt-4.1-mini` |
| 零密钥离线 | 三项均留空 | 本地评刀与铸魂，静态部署同样可用 | `zhanyuan-semantic-engine` |

`ORACLE_TIMEOUT_MS` 的默认值为 6500 毫秒，可设为 500–8000。模型请求在服务端发出。幕间展开「查验本劫 AI 推演原卷」可核对评刀与铸魂的推理来源、实测耗时、战斗遥测与实际生效的规则。通关后，师父的心境与最近两劫履历保存在当前浏览器里。

打完三劫后可在「破关名录」题名。共榜保存在单个服务实例的 `/tmp/zhanyuan-hall-of-passes.json`，可用 `LEADERBOARD_FILE` 指向可写的持久卷。纯静态部署或共榜接口不可用时，当前浏览器会保存本地石碑。

### Docker 与魔搭创空间

在创空间选择 Docker SDK，使用仓库根目录的 [Dockerfile](Dockerfile)。本机也可以用以下命令启动同一容器。

```sh
docker build -t slash-the-abyss .
docker run --rm -p 127.0.0.1:7860:7860 slash-the-abyss
```

打开 [容器山门](http://127.0.0.1:7860/)。要接入云端，可先在终端配置密钥，再在镜像名前加 `-e MODELSCOPE_API_KEY`。容器内监听 `0.0.0.0:7860`，可用 `PORT` 覆盖。

#### 单台 DGX Spark / 华硕 Ascent GX10

在 GB10 Linux 设备上安装支持 CUDA 13 的 NVIDIA 驱动、Docker 和 NVIDIA Container Toolkit。预留模型权重、缓存与容器镜像的磁盘空间，然后在仓库根目录运行

```sh
./deploy/dgx-spark-sglang.sh
```

脚本用 SGLang 加载 `Qwen/Qwen3-32B`，等 `127.0.0.1:30000` 就绪后再启动游戏容器。游戏通过 `http://127.0.0.1:30000/v1` 调用 OpenAI 兼容接口，本机打开 `http://127.0.0.1:7860/`。首次启动会下载权重，后续复用 Docker 缓存卷。单机推理默认等待 45 秒，可用 `SGLANG_ORACLE_TIMEOUT_MS` 调整。用 `./deploy/dgx-spark-sglang.sh stop` 停止两个容器。

线上创空间默认配置为魔搭 API-Inference。脚本提供单机部署方案，GB10 真机的推理延迟和内存峰值待实测。[NVIDIA SGLang 部署指南](https://build.nvidia.com/spark/sglang/instructions)

<details>
<summary><strong>刀谱 · 键鼠与触屏</strong></summary>

| 动作 | 按键 |
| --- | --- |
| 行走、锁敌 | WASD 或方向键。Tab 或鼠标中键锁敌，滚轮换敌 |
| 连斩、重劈 | J 或轻点左键。U 或按住左键 0.26 秒重劈 |
| 架刀、弹反、处决 | K 或右键架刀。起手 0.24 秒内接招可弹反，金环出现后 0.85 秒内轻击处决 |
| 踏雾瞬步 | 空格或 Shift 闪避，即将挨刀时触发留影。收身后 0.38 秒内轻击可追斩 |
| 刀魂、剑阵、饮药 | Q、F 释放铭刻刀魂。V 召下八剑。E 或 R 饮药 |
| 暂停、静音、调试 | Esc、M、F3。触屏使用屏上摇杆和招式按钮 |

</details>

<details>
<summary><strong>开发者入口 · 验收、素材与离线回放</strong></summary>

```sh
npm test
node --experimental-strip-types --test tests/v9-docs-showcase.test.ts
npm run build
```

先运行游戏服务，再用 `npm run test:review` 复演三境、截图并检查握柄与门轴，用 `npm run test:pace` 测量真实键盘输入下的帧间隔。另有 `test:duel`、`test:cutscenes`、`test:movies`、`test:voices`、`test:stance` 和 `test:seal`。`PREVIEW_URL` 指向待验服务，`REVIEW_DIR` 指定截图目录。[全部命令](package.json)

`window.__ZHANYUAN_DEBUG__.exportReplayBundle()` 导出输入和宗师判定。`loadReplayBundle(bundle)` 读回后可离线复演。制作自己的角色或动作包时，先看 [模型同步](scripts/sync-models.mjs)、[动捕同步](scripts/sync-v2-assets.mjs) 与 [场景同步](scripts/sync-v3-assets.mjs)。

</details>

## 开源许可

项目原创源码以 [MIT 许可证](LICENSE) 发布。想留着这些实机回放和铸魂样例做开发参考，可以给仓库点颗 Star。分享游戏时可直接取用 [X 双语文案与分镜](docs/x-launch-kit.md)。
