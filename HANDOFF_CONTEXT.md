# 鹤诗的短视频剪辑工作台 · 全量开发上下文交接手册（V2.0）

> 本文档完整沉淀了 **「鹤诗的短视频剪辑工作台」** 从零搭建、V2.0 升级、桌面 AI 接管桥、自适应硬件改造到 GitHub Pages 发布的全量架构、用户核心定制铁律、技术避坑记录与换设备续接指南。换新设备后，只需把本文件（或所在仓库）交给 AI 助手阅读，即可无缝恢复全部记忆继续优化。

---

## 一、项目身份与在线入口

- **项目名称**：鹤诗的短视频剪辑工作台（`heshi-video-studio`）
- **GitHub 仓库**：https://github.com/heshi112233/heshiDJJ （分支：`main`）
- **GitHub Pages 线上预览**：https://heshi112233.github.io/heshiDJJ/ （通过 `.github/workflows/deploy-pages.yml` 自动构建部署）
- **运行端口规范**：
  - 本地视频处理引擎后端：`http://127.0.0.1:3179`
  - 前端可视化工作台：`http://127.0.0.1:5179`（开发代理 `/api` 与 `/mcp` 至 `3179`）
- **当前技术栈**：
  - **前端**：React 18 + TypeScript + Vite 6 + TailwindCSS 3 + Lucide React
  - **后端**：Node.js ESM + Express 4 + Multer + FFmpeg/FFprobe 子进程调度 + SSE 实时事件流 + 标准 MCP (Stdio & HTTP JSON-RPC 2.0)

---

## 二、用户已确认的核心原则与定制铁律（续接必守）

1. **沟通与修改工作规范**：
   - 全程使用**简体中文**思考、沟通、编写文档与代码注释（代码标识符、命令、路径、专有名词除外）；
   - 多文件重构或较大规模改动前，必须先列出清晰修改计划与文件清单，待用户确认后再动代码；
   - 执行批量删除、覆盖重要数据、强推等高危不可逆操作前必须先确认。
2. **不预设 IP 胶囊标文字**：
   - 默认 `showIpBadge: false` 且 `ipBadgeText: ''`；
   - 严禁未经用户明确给出 IP 名称就在精剪包装或导出中预设任何 IP 胶囊标文本。
3. **工作区所见即所得点击拖拽改位置与大小**：
   - 预览舞台（[CenterStage.tsx](./src/components/CenterStage.tsx)）上的所有包装元素（`title` 顶部大标题、`hook` 开场 3s Hook 卡、`subtitle` 动态字幕区、`ipBadge` 可选 IP 胶囊、`progressBar` 底部动态进度条、`brollPip` 画中画窗）均支持**鼠标点击选中、拖动位置（带水平 50% 居中磁吸线）、拖动右下角手柄调整缩放/宽高**；
   - 所有百分比坐标与缩放倍率必须 100% 同步到后端 [assGenerator.mjs](./server/utils/assGenerator.mjs) 与 [ffmpegPipeline.mjs](./server/utils/ffmpegPipeline.mjs)，保证预览与导出一模一样。
4. **桌面 AI 接管默认采用「桌面端 AI 云端算力主导（`desktop_cloud`）」**：
   - 默认算力分工：由接管的桌面端 AI（Antigravity / ChatGPT Desktop / Claude Desktop / Cursor / Codex）使用**自身云端多模态推理与生图/联网找图算力**完成看片听片、NG 审修、提炼 Hook/标题/关键词与生成高级感 B-roll；
   - 本地工作台专注作为**确定性多轨时间轴引擎 + 硬件渲染器**，用户无需在工作台内重复填写 API Key（仍保留可切回 `studio_api` 工作台内置四角色多模型编排的开关）。
5. **跨平台自适应主机显卡与硬件编码（严禁写死显卡型号）**：
   - 严禁硬编码任何具体显卡型号（如 `RTX 3060`）或写死单一硬件编码器；
   - 通过 [ffprobe.mjs](./server/utils/ffprobe.mjs) 启动探测当前主机真实 GPU（Windows WMI / macOS `system_profiler` / Linux `lspci`）与 FFmpeg 可用编码器，自动匹配 `h264_nvenc` / `h264_videotoolbox` / `h264_amf` / `h264_qsv` / `libx264`，并在硬件编码异常时无缝回退 `libx264`。
6. **内置粗剪流铁律（复刻 `/short-video-rough-cut`）**：
   - 自动过滤 macOS `._*`、`.DS_Store`、`Thumbs.db` 等系统隐藏文件；
   - 逐条串行审修口误/NG，遵循“删旧留新，保守保留有效互动与刻意修辞”；
   - **先剪完（`trim` + 切口 `12ms` 防爆音 `afade` + `concat`）→ 再整轨人声降噪净化（`highpass + afftdn + agate + loudnorm`）**，防止片段遗漏或接缝咔哒声；
   - 支持「首条最短片试导验收」+「全量分批导出」+ 落盘 `ffprobe` 二次校验对照表。

---

## 三、完整技术架构与核心文件地图

### 1. 构建与启动脚本
- [start-studio.bat](./start-studio.bat)：Windows 一键双击启动脚本（UTF-8 `chcp 65001`、Windows CRLF + 纯 `goto` 结构，按需 `npm install` 后拉起前后端）
- [scripts/dev.mjs](./scripts/dev.mjs)：跨平台统一拉起 `server/index.mjs`（3179）与 `vite`（5179），就绪后自动打开浏览器
- [vite.config.ts](./vite.config.ts)：配置 `base: './'`（适配 GitHub Pages 子路径 `/heshiDJJ/`）及 `/api`、`/mcp` 代理
- [.github/workflows/deploy-pages.yml](./.github/workflows/deploy-pages.yml)：推送 `main` 分支自动构建 `./dist` 部署 GitHub Pages

### 2. 本地引擎与 AI 接管后端（`server/`）
- [server/index.mjs](./server/index.mjs)：Express 服务主入口，提供 `/api/health`（动态硬件探测）、`/api/jobs/:id/events`（SSE 渲染进度）并挂载所有路由与 `/mcp`
- [server/mcp.mjs](./server/mcp.mjs)：标准 Stdio MCP Server 入口（若 `127.0.0.1:3179` 工作台在线则实时转发同步浏览器 UI；离线时可本地无头剪辑）
- [server/utils/ffprobe.mjs](./server/utils/ffprobe.mjs)：目录扫描与隐藏文件过滤、视频元数据探测、跨平台 GPU 与编码器自适应探测（含内存缓存）
- [server/utils/silence.mjs](./server/utils/silence.mjs)：FFmpeg `silencedetect` 静音检测与保留片段计算（默认 `>0.35s` 压至 `0.25s` 呼吸间隔）
- [server/utils/timelineThumbnails.mjs](./server/utils/timelineThumbnails.mjs)：抽取连续关键帧 JPEG 缩略图与 140 点归一化音频 PCM 波形数组（带磁盘缓存）
- [server/utils/assGenerator.mjs](./server/utils/assGenerator.mjs)：复刻 VideoLingo 5～12 字单行断句、6 套爆款花字预设、数字/关键词 `1.3×` 放大高亮，及基于拖拽坐标生成的 ASS 矢量 HUD（标题、Hook、可选 IP 胶囊、动态进度条）
- [server/utils/brollGenerator.mjs](./server/utils/brollGenerator.mjs)：多协议 AI 生图客户端（OpenAI / 火山方舟即梦 / 硅基流动 FLUX / Gemini 原生图像）+ 零 Python/C++ 依赖的 FFmpeg+libass 高定信息视觉卡片本地兜底生成
- [server/utils/ffmpegPipeline.mjs](./server/utils/ffmpegPipeline.mjs)：粗剪管线 + 多轨非线性精剪管线（V1 多段切分/删段/局部 `atempo` 变速、三层夹心重构图、AutoBroll 呼吸感景别推拉跳切、V2 多条 B-roll 独立叠加与 Ken Burns 平滑微推进动效、A1 BGM `sidechaincompress` 自动闪避、`auto` 编码器解析与 `libx264` 回退）
- [server/utils/aiClient.mjs](./server/utils/aiClient.mjs)：四工位（ASR / 剪辑总导演 / 生图 / 字幕精修）多模型分工客户端及离线启发式兜底
- [server/utils/workspaceStore.mjs](./server/utils/workspaceStore.mjs)：全局状态总线、SSE 双向同步广播、`computeMode`（默认 `desktop_cloud`）、接管开关/密钥控制及 3 套内置接管口令生成器
- [server/utils/agentExecutor.mjs](./server/utils/agentExecutor.mjs)：开放给外部桌面 AI 的 **16 项统一接管动作路由器** + OpenAI Tools Schema + OpenAPI 3.1 描述生成器
- 路由层：[server/routes/media.mjs](./server/routes/media.mjs)、[server/routes/roughCut.mjs](./server/routes/roughCut.mjs)、[server/routes/fineCut.mjs](./server/routes/fineCut.mjs)、[server/routes/agent.mjs](./server/routes/agent.mjs)

### 3. 前端可视化工作台（`src/`）
- [src/App.tsx](./src/App.tsx)：全局状态、多轨时间轴撤销/重做栈（30 步）、全局快捷键（`Ctrl+B` 分割 / `Ctrl+Z` 撤销 / `Ctrl+Y` 重做 / `Delete` 删除）、SSE 接管实时双向同步（仅在本地引擎在线时连接，兼容 GitHub Pages 静态模式）
- [src/components/TopBar.tsx](./src/components/TopBar.tsx)：工作流切换、画幅切换、安全区开关、自适应硬件加速徽标、AI 接管状态胶囊与一键「复制接管口令」、多模型编排入口
- [src/components/LeftMediaPanel.tsx](./src/components/LeftMediaPanel.tsx)：文件夹扫描/拖拽导入队列、跳过勾选、粗剪成品一键送入精剪、3 套复刻 GitHub 高星精剪流预设（AutoClip / OpenShorts / VideoLingo / AutoBroll / HyperFrames）
- [src/components/CenterStage.tsx](./src/components/CenterStage.tsx)：实时播放映射多轨 V1/V2、平台安全区遮罩、可视化拖拽位置与角标缩放画布、底部「多轨时间轴 / 逐字稿与高光」双标签面板
- [src/components/TimelineWorkspace.tsx](./src/components/TimelineWorkspace.tsx)：剪映专业版风格四层非线性时间轴（工具栏、刻度尺、白色播放头、T1 字幕、V2 多条 B-roll、V1 真实抽帧+波形+局部变速、A1 BGM 轨、轨道锁/隐/静音）
- [src/components/TranscriptEditor.tsx](./src/components/TranscriptEditor.tsx)：粗剪串行口误/NG 审修器 + 精剪台词编辑、关键词标签与 AutoClip 高光评分卡
- [src/components/RoughCutPanel.tsx](./src/components/RoughCutPanel.tsx)：粗剪深度、气口参数、先剪后降噪防爆音控制、首条试导与分批队列导出及对照表
- [src/components/FineCutPanel.tsx](./src/components/FineCutPanel.tsx)：4 套视觉风格、一键 AI 导演策划生成 B-roll、V2 B-roll 清单管理（重绘/切换 PiP 或全屏/画布调位置）、6 套字幕预设、HyperFrames HUD 控制与多轨渲染导出
- [src/components/SettingsModal.tsx](./src/components/SettingsModal.tsx)：四角色多模型分工编排中心（含共享网关、主流国内/国际厂商模板、连通测试、自适应硬件编码器选择）
- [src/components/AgentBridgeModal.tsx](./src/components/AgentBridgeModal.tsx)：桌面 AI 统一接管中心（置顶 3 套场景接管口令一键复制、算力主导模式切换、接管开关、Stdio/HTTP MCP 与 REST/OpenAPI 端点、可选密钥与操作审计日志）

---

## 四、开放的 16 项桌面 AI 接管工具速查

| 类别 | 工具名 | 核心用途 |
| :--- | :--- | :--- |
| **云端主导核心** | `studio_prepare_cloud_context` | 提取轻量化 16kHz MP3 音轨 + 均匀关键帧截图 + 静音气口区间供桌面 AI 看片听片 |
| **云端主导核心** | `studio_apply_cloud_plan` | 原子化一次性落盘逐字稿、V1 切分变速、V2 云端 B-roll（`localPath`/`imageUrl`/`imageBase64`）、HUD 与画布排版 |
| **状态与导航** | `studio_get_state` / `studio_import_media` / `studio_set_mode` / `studio_set_playhead` | 读取状态、扫描导入/切换视频、切换模式画幅与风格、定位播放头 |
| **粗剪与逐字稿** | `studio_run_rough_cut_analyze` / `studio_edit_transcript` | 静音分析并同步 V1、写入/导入 SRT/ASR 转写/标红或切换 NG |
| **多轨编辑** | `studio_timeline_split` / `studio_timeline_edit_v1` / `studio_timeline_edit_broll` | 播放头分割 V1、局部变速(0.8~1.5×)/静音/裁剪/删段、V2 B-roll 增删改与云图直传 |
| **导演与画布** | `studio_ai_director_broll` / `studio_set_overlay_layout` / `studio_update_fine_config` | 应用 `cloudPlan` 或导演生成 B-roll、精准调节画布元素坐标大小、更新包装配置 |
| **渲染出片** | `studio_export_rough` / `studio_export_fine` | 执行粗剪或全多轨精剪渲染导出，返回成品 `.mp4` 与 `.srt` 路径 |

---

## 五、已踩过并解决的关键技术坑（避免换设备重复踩坑）

1. **FFmpeg 9.1 移除了 `-filter_complex_script`**：本机及新版本 FFmpeg（7.0+/8/9）已废弃 `-filter_complex_script`，必须使用 **`-/filter_complex <file>`**（已在 `ffmpegPipeline.mjs` 中全面采用）。
2. **Windows 中文路径与盘符冒号在 `ass=` 滤镜中的转义失败**：不要在 `ass=` 参数里写带 `C:\...` 的绝对路径，应为每个任务建独立临时目录并设 `cwd: jobDir`，脚本内直接引用相对文件名 **`ass='overlay.ass'`**。
3. **`start-studio.bat` UTF-8 解析错位**：Windows `cmd.exe` 在 `chcp 65001` 配合 Unix `LF` 换行及多行 `if (...)` 中文括号块时会发生字节偏移跳转崩溃；`start-studio.bat` 必须保持 **Windows CRLF (`\r\n`) + 纯 `goto` 标签结构**。
4. **Node 26 `spawn('npm.cmd', { shell: true })` 触发 `DEP0190` 警告**：`scripts/dev.mjs` 直接使用 `process.execPath` 拉起 `server/index.mjs` 与 `node_modules/vite/bin/vite.js`，不经过 shell，跨平台零警告且防中文路径转义坑。
5. **跨平台零 Python/C++ 原生模块依赖**：本地高定信息视觉卡片（`brollGenerator.mjs`）与波形抽帧（`timelineThumbnails.mjs`）全部直接基于 FFmpeg + libass 矢量绘图 `\p1` 实现，免去 `canvas` / `sharp` 编译难题。
6. **GitHub Pages 纯静态模式兼容**：前端仅在 `/api/health` 返回 `ok: true` 时才订阅 `/api/agent/events` 与同步状态，线上 Pages 访问无 404 重连噪音。

---

## 六、换新设备快速还原部署指南

1. **安装基础环境**：
   - Node.js `v18+`（建议 `v20+`）
   - FFmpeg 完整版（需包含 `libass`、`libfreetype`、`afftdn`、`loudnorm`、`sidechaincompress`；macOS 可用 `brew install ffmpeg` 或 `ffmpeg-full`，Windows 可用 `winget install Gyan.FFmpeg`）
2. **拉取代码并启动**：
   ```bash
   git clone https://github.com/heshi112233/heshiDJJ.git heshi-video-studio
   cd heshi-video-studio
   npm install
   # Windows 可直接双击 start-studio.bat；macOS/Linux 执行：
   npm run dev
   ```
3. **可选恢复配套 Skill 与参考动态背景**：
   - 若使用 Antigravity / 支持 Skill 的客户端，将交接包中的 `skills/heshi-video-studio/` 与 `skills/short-video-rough-cut/` 放回 `~/.gemini/config/skills/` 即可。
   - 若本机无内置 `背景素材1.mp4`，`ffmpegPipeline.mjs` 会自动无缝回退使用原片高斯模糊延伸铺底或纯黑底纹，不影响任何导出功能。

---

## 七、换设备后发给新 AI 的一键续接开场白（直接复制）

```text
请先阅读工作区里的 HANDOFF_CONTEXT.md 和 README.md，熟悉「鹤诗的短视频剪辑工作台（heshiDJJ）」的当前架构、核心铁律（简体中文、大改动前先出方案、不预设 IP 胶囊标文字、画布元素必须可点击拖拽改位置大小、桌面 AI 接管以云端算力为主导、显卡与编码器必须自适应主机配置、FFmpeg 9.1 用 -/filter_complex）以及已踩过的坑。阅读确认后，告诉我你已理解当前进度，我们继续在这个基础上做下一步优化！
```

---

## 八、下一阶段（V2.1+）可继续优化的方向建议

1. **波形可视化 Canvas 精细渲染 & 帧级缩略图滚动懒加载**：超长视频（30 分钟+）按可视视口分段抽帧，避免首屏等待；
2. **V2 B-roll 入场/出场转场与关键帧动画**：在时间轴上支持为 B-roll 选择淡入/缩放弹入/滑入动效及多条音轨音效卡点（`SFX` 轨）；
3. **工程草稿本地持久化（Save/Load Project JSON）**：支持一键保存/恢复整套时间轴与包装草稿到本地 `.heshi-project.json`；
4. **WebCodecs / MediaBunny 浏览器端轻预览加速**或本地 Whisper.cpp 可选一键包对接。
