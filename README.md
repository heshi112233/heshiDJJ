# 鹤诗的短视频剪辑工作台 (V2.0)

本地优先、零水印、自适应本机显卡与硬件加速（NVIDIA NVENC / AMD AMF / Intel QSV / Apple VideoToolbox / CPU libx264 自动匹配）、剪映式多轨时间轴、API 多模型分工编排与桌面 AI 统一接管的短视频粗剪 + AI 精剪全栈工作台。

- **GitHub 仓库**：`https://github.com/heshi112233/heshiDJJ`
- **GitHub Pages 在线工作台预览**：`https://heshi112233.github.io/heshiDJJ/`

> 说明：GitHub Pages 提供完整前端工作台界面交互体验（多轨时间轴、画布拖拽排版、多模型配置、复制接管口令）；若需调用本机 FFmpeg / NVENC 进行真实视频剪辑渲染与 B-roll 落盘，请克隆仓库并在本地双击 `start-studio.bat` 启动引擎。

## 一键启动（本地完整视频引擎）
双击目录内的 `start-studio.bat`（或执行 `node scripts/dev.mjs`）：
- **本地视频引擎后端**：`http://127.0.0.1:3179`
- **可视化剪辑前端**：`http://127.0.0.1:5179`

## 核心特性
1. **自动化批量粗剪（内置 `/short-video-rough-cut`）**
   - 自动过滤 `._*`、`.DS_Store`、`Thumbs.db`；
   - 支持「去气口 + 清 NG」与「仅去气口」双模式，严格遵循 **先剪完 → 后降噪 → 再平滑防爆音**；
   - 首条试导验收 + 分批并发导出 + `ffprobe` 二次落盘校验，成品一键送入精剪时间轴。
2. **剪映专业版风格多轨非线性时间轴**
   - 四层轨道：`T1 字幕轨` / `V2 多条 B-roll 轨` / `V1 主视频轨（真实抽帧缩略图 + 音频波形）` / `A1 BGM 轨`；
   - 常用快捷键：`Ctrl+B` 在播放头分割、`Ctrl+Z` 撤销、`Ctrl+Y` 重做、`Delete` 删除选中片段；支持局部 `0.8×～1.5×` 变速。
3. **四角色 API 多模型分工编排 & 自动生成高级感 B-roll**
   - 右上角「多模型编排」可分别配置 ASR、剪辑总导演 LLM、视觉生图模型、字幕精修 LLM（支持共享网关 Key）；
   - 点击「一键 AI 导演策划并生成 B-roll」，自动结合口播文案生成高清 B-roll 大片或高定信息卡片并铺上 V2 轨（支持 Ken Burns 微推进动效与单张重绘）。
4. **所见即所得交互画布与严格隐私定制**
   - 在预览舞台直接点击包装元素或 B-roll 画中画，拖拽改位置、拖角标改大小；
   - 不预设任何 IP 胶囊标文字，默认关闭，按需自主开启填写。
5. **桌面 AI 统一接管（默认：桌面 AI 云端算力主导）**
   - 接管后默认以桌面 AI（Antigravity / ChatGPT Desktop / Claude Desktop / Cursor / Codex）自身的云端算力为主导：先调用 `studio_prepare_cloud_context` 获取轻量 16kHz 音轨与关键帧截图，由桌面 AI 在云端完成审片、分镜与生图/找图，再调用 `studio_apply_cloud_plan`（支持 `localPath` / `imageUrl` / `imageBase64`）原子化同步到时间轴，零消耗工作台内部 API Key，最后由本地自动匹配最优显卡或 CPU 渲染出片；
   - 点击工作台右上角 **「复制接管口令」** 或 **「云端AI接管就绪」**，即可一键复制接管口令或 Stdio/HTTP MCP 配置（共开放 16 项统一剪辑动作）。
