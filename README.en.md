<h1 align="center">斩渊：断刃关 · Slash the Abyss: Broken Blade Pass</h1>

<p align="center"><strong>A playable 3D Wuxia action game in pure Three.js — featuring an AI Martial Master who studies your footwork across chapters to counter your habits, and a live compiler that turns poetic intent into 3D sword arts.</strong></p>

<p align="center"><a href="README.md" lang="zh-CN">简体中文</a> · <strong>English</strong></p>

<p align="center">
  <a href="https://www.modelscope.cn/studios/QiaoRan2979/slash-the-abyss"><img src="https://img.shields.io/badge/ModelScope_Studio-Play_online-866125?style=flat&amp;labelColor=252B2D" alt="Play online on ModelScope Studio"></a>
  <img src="https://img.shields.io/badge/Runtime_AI-Qwen3--32B-375C56?style=flat&amp;labelColor=252B2D" alt="Runtime AI: Qwen3-32B">
  <img src="https://img.shields.io/badge/Three.js_WebGL2-60_FPS-405368?style=flat&amp;labelColor=252B2D" alt="Three.js WebGL2 · 60 FPS">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-5C4D40?style=flat&amp;labelColor=252B2D" alt="License: MIT"></a>
</p>

<p align="center"><a href="https://www.modelscope.cn/studios/QiaoRan2979/slash-the-abyss"><img src="docs/media/demo-preview.gif" width="760" alt="Six seconds of the duel at the temple gate. Crimson blade waves and chain lightning give way to eight falling swords."></a></p>

<p align="center"><strong><a href="https://www.modelscope.cn/studios/QiaoRan2979/slash-the-abyss">Play Broken Blade Pass in your browser →</a></strong><br><sub>Choose 「踏入山门」 in the Chinese-language game. Play with a keyboard and mouse or the touch controls.</sub></p>

## The road to the pass

Ten years ago, your master lost a leg defending this gate. Now you want to leave through it. Bronze sentinels hold the old road. Two senior disciples guard the broken bridge. Only when you reach the temple does the old man pull the broken blade from his crutch. Built for the ModelScope × Qoder × Shengqu Games AI+∞ game jam.

<table>
<tr>
<td width="42%" valign="middle">
<a href="docs/media/cover-keyart.jpg"><img src="docs/media/cover-keyart.jpg" alt="The title artwork. A lone swordsman faces a lantern-lit gate in the snow." width="100%"></a>
<p align="center"><sub>Chen Duan at the foot of the pass</sub></p>
</td>
<td valign="top">
<p><strong>A blade with weight</strong><br>A 24-joint rig carries the saber through a sprint. Draw on frame zero, resheathe over the shoulder after 2.2 s of slow movement, or lean 31° into a mist step.</p>
<p><strong>An opponent who knows you</strong><br>The Master counters old habits. You write your own sword arts. On the bridge, parry one brother and the other breaks formation to cover him.</p>
<p><strong>A readable battlefield</strong><br>The overhead camera frames sixteen comet-trailing celestial swords, counter-rotating Bagua star rings, six shader-driven blade arts and snow on wet stone. Pine boughs fade when they hide your fighter.</p>
<p><strong>Four films with a score</strong><br>Four 2.35:1 films carry synchronized voices and foley. In combat, the Chinese orchestral score dips under dialogue.</p>
</td>
</tr>
</table>

<table>
<tr>
<td width="33%" align="center"><a href="docs/media/showcase-sheathe-sprint.jpg"><img src="docs/media/showcase-sheathe-sprint.jpg" alt="Banking into a sprint with the sword on the back, then reaching over the shoulder to sheath it." width="100%"></a></td>
<td width="33%" align="center"><a href="docs/media/showcase-mist-dash.jpg"><img src="docs/media/showcase-mist-dash.jpg" alt="Three sampled frames of a mist step. The enemy cuts through the last pose." width="100%"></a></td>
<td width="33%" align="center"><a href="docs/media/showcase-ult-swords.jpg"><img src="docs/media/showcase-ult-swords.jpg" alt="Sixteen bronze-gold swords streak diagonally with comet tails into a glowing double-octagram Bagua formation." width="100%"></a></td>
</tr>
<tr>
<td align="center"><strong>The run and the return</strong></td>
<td align="center"><strong>A blade through the afterimage</strong></td>
<td align="center"><strong>Sixteen celestial swords</strong></td>
</tr>
</table>

The first prototype fit on a stone disc. We stretched it into a mountain road and gave players lanterns to steer by. The third pass paired a brother who holds the center with one who flanks. The fourth was about what happens after the fight. Each man takes a knee, rests his weight on his blade and leaves the middle of the bridge open.

<p align="center"><a href="docs/media/showcase-evolution.jpg"><img src="docs/media/showcase-evolution.jpg" alt="Four gameplay views from the lava prototype, the snow road, a rescue at the bridge and the brothers yielding." width="760"></a></p>

## Two decisions you can test in your next fight

**Teach the Master a bad habit.** Dodge left on the old road. The game counts those dodges and the hits you take while squeezing in another cut. Between chapters the Master reads your stats, the last two chapter records and his previous assessment. His verdict can narrow the bridge with fog or punish a third strike with recoil. By the temple he has picked an intercept side and an attack tempo. Try dodging the other way. [Appraisal rules](shared/rules.mjs) · [Combat simulation](src/combat.ts)

**Write your parry a new ending.** Paste `弹反时让连锁雷霆穿过刀影` into the forge between chapters (“on parry, send chain lightning through the blades”). The offline compiler returns `thunder_chain` with `on_parry`. Inscribe it and land a parry in the next fight to see lightning jump between enemies. The forge takes up to 160 characters, chooses from six forms and four triggers, and bounds the radius, pull, knockback and color. [Playable prompt fixtures](tests/fixtures/forge-intents.json) · [Model adapter](server/api.mjs)

## How five production disciplines feed the game

[![Five production inputs feed the game. At runtime the Master and the forge turn combat telemetry or a line of text into validated rules and playable sword arts using Qwen3-32B or deterministic local rules.](docs/media/ai-pipeline-architecture.svg)](docs/media/ai-pipeline-architecture.svg)

| Part of the build | What actually ships |
| --- | --- |
| **Qoder · AI-assisted coding** | Combat advances at a fixed 60 Hz, independently of the renderer. Hit-stop freezes the two fighters in contact. A single input slot holds the next strike. Across a 360-frame replay of the 24-joint rig, the largest rotation from one frame to the next was **15.33°**. [Motion regression test](tests/v8-inertial-locomotion.test.ts) |
| **Meshy · characters, weapons and motion** | Concept art became rigged characters. The motion delivery includes a 60 fps FBX. The web build interpolates 30 Hz keys. Stripping duplicate geometry and textures left the hero's 20 clips at **873 KB** in all, about 44 KB per clip. Across **1,392** sampled standing, walking and sprinting poses, the blade cleared the skinned back by **4.2–6.0 cm** with zero intersections in the sample. [Animation packer](scripts/glb.mjs) · [Blade clearance test](tests/v8-sheathe-and-mocap.test.ts) |
| **Pavo · four widescreen films** | A looping title scene and four 1080p cutscenes use a 2.35:1 composition. The H.264 files use `+faststart` so playback can begin during download. If a film fails to decode, its still artwork, parallax and recorded lines carry the scene. [Cutscene player](src/cutscenes.ts) |
| **Gemini Lyria · score and voice mix** | Four cues cover exploration, sentinels, brothers and master. Each loop enters about a third of the way into its master track. Eighteen lines from four characters have their own reverb mix. Dialogue ducks the score. The production build checks the hashes of 27 media files. [Audio mixer](src/sound.ts) · [Release manifest](scripts/release-media.json) |
| **ModelScope · runtime inference** | Between fights, `Qwen/Qwen3-32B` reads combat telemetry JSON or a player's sword intent. One call returns encounter rules and an intercept side. The other returns a bounded 3D move. The server validates both. Missing keys, timeouts and unusable answers fall back to deterministic rules. [Request handling](server/api.mjs) · [Rules and validation](shared/rules.mjs) |

The draw begins on frame zero of the input. Damage lands on the move's contact frame. Sheathing has two timings too. Move slowly without attacking for **2.2 seconds** and the hand starts its reach over the shoulder. The flourish itself takes about **0.24 seconds**. A sustained sprint brings it forward. [Weapon handoff](src/animator.ts)

## Run locally

Use Node.js 22.12 or later. From the repository root, run

```sh
npm ci && npm run dev
```

Open [the local game](http://127.0.0.1:4399/). The dev server handles hot reload and both AI endpoints. For a production build, run `npm run build && npm start`. A static host can serve `dist/` and the browser will handle both decisions locally. Rendering targets 60 FPS. The simulation always steps at 60 Hz.

### Model configuration

Set variables in the server environment or in the Studio runtime settings. The first configured key in the table selects the provider. A base URL should end at the API root. The server appends `/chat/completions`.

| Provider | Server-side key | Optional overrides | Default model |
| --- | --- | --- | --- |
| ModelScope | `MODELSCOPE_API_KEY` | `MODELSCOPE_BASE_URL`, `MODELSCOPE_MODEL` | `Qwen/Qwen3-32B` |
| DashScope | `DASHSCOPE_API_KEY` | `DASHSCOPE_BASE_URL`, `DASHSCOPE_MODEL` | `qwen-plus` |
| OpenAI | `OPENAI_API_KEY` | `OPENAI_BASE_URL`, `OPENAI_MODEL` | `gpt-4.1-mini` |
| Offline | Leave all three unset | Local appraisal and forging, including on static hosts | `zhanyuan-semantic-engine` |

`ORACLE_TIMEOUT_MS` defaults to 6500 ms and accepts 500–8000. Model calls originate on the server. The interlude's inference drawer shows the actual source and duration of appraisal and forging, the combat input, and the applied rules. After a completed run, the browser stores the Master's state of mind and the last two chapter records.

Clear all three trials to sign the Hall of Passes. A game server stores its shared board in `/tmp/zhanyuan-hall-of-passes.json`. Set `LEADERBOARD_FILE` to a writable path on a persistent volume. Static hosts and unavailable board endpoints fall back to a board in the current browser.

### Docker and ModelScope Studio

Select the Docker SDK in Studio and use the included [Dockerfile](Dockerfile). To run the same image locally, use

```sh
docker build -t slash-the-abyss .
docker run --rm -p 127.0.0.1:7860:7860 slash-the-abyss
```

Open [the container build](http://127.0.0.1:7860/). To use a cloud model, export a key in your shell and add `-e MODELSCOPE_API_KEY` before the image name. The container listens on `0.0.0.0:7860`. Set `PORT` to change it.

#### Single NVIDIA DGX Spark / ASUS Ascent GX10

On the Linux GB10 machine, install a CUDA 13-compatible NVIDIA driver, Docker and NVIDIA Container Toolkit. Allow disk space for the model weights, cache and container images, then run this from the repository root.

```sh
./deploy/dgx-spark-sglang.sh
```

The script loads `Qwen/Qwen3-32B` in SGLang and waits for the server at `127.0.0.1:30000` before starting the game container. The game calls the OpenAI-compatible endpoint at `http://127.0.0.1:30000/v1`. Open `http://127.0.0.1:7860/` on the host to play. The first launch downloads the weights to a reusable Docker volume. Local inference has a 45-second timeout by default, configurable via `SGLANG_ORACLE_TIMEOUT_MS`. Run `./deploy/dgx-spark-sglang.sh stop` to stop both containers.

The hosted ModelScope Studio build defaults to ModelScope API-Inference. The script provides a single-machine deployment path. Inference latency and peak memory on the GB10 hardware are pending measurement. [NVIDIA SGLang deployment guide](https://build.nvidia.com/spark/sglang/instructions)

<details>
<summary><strong>Controls</strong></summary>

| Action | Keyboard and mouse |
| --- | --- |
| Move and lock on | WASD or arrow keys. Tab or middle-click to lock on, scroll to switch targets |
| Light and heavy cuts | J or tap left-click for a light cut. U or hold left-click for 0.26 s for a heavy cut |
| Guard, parry and execute | K or right-click to guard. Catch a hit in the first 0.24 s for a parry, then tap light within the 0.85 s gold-ring window to execute |
| Mist step | Space or Shift to dodge. A last-moment dodge leaves an afterimage. Tap light within 0.38 s of recovery for a follow-up |
| Blade arts, sword array and flask | Q and F cast the two inscribed arts. V calls down eight swords. E or R drinks a flask |
| Pause, mute and inspect | Esc, M and F3. Touchscreens have a virtual stick and action buttons |

</details>

<details>
<summary><strong>Developer tools, asset imports and offline replays</strong></summary>

```sh
npm test
node --experimental-strip-types --test tests/v9-docs-showcase.test.ts
npm run build
```

With the game server running, `npm run test:review` replays all three chapters, captures stills and checks weapon grips and gate hinges. `npm run test:pace` measures frame times under real keyboard input. Additional suites cover duels, cutscenes, movies, voices, stances and campaign completion. Set `PREVIEW_URL` to the server under test and `REVIEW_DIR` to the screenshot directory. [All commands](package.json)

`window.__ZHANYUAN_DEBUG__.exportReplayBundle()` exports inputs and the Master's decisions. Pass that bundle to `loadReplayBundle(bundle)` to replay it offline. For your own assets, see the importers for [character models](scripts/sync-models.mjs), [motion packs](scripts/sync-v2-assets.mjs) and [scenery](scripts/sync-v3-assets.mjs).

</details>

## License

The original source code is released under the [MIT License](LICENSE). Star the repo to keep the combat replays and forge examples handy. For clips and shot lists, see the [bilingual X launch kit](docs/x-launch-kit.md).
