# 豆包 × 小红书图文/视频笔记分析 MCP：正文、图内 OCR、评论区与视频口播

> 本地 **STDIO MCP 连接器 + 豆包技能**：真实读取公开小红书图文/视频笔记，输出可追溯的正文、图内 OCR、评论区实际可见内容与视频口播初筛转写，让豆包据证据总结，而不是靠标题猜。

[English TL;DR] Local MCP server + Doubao skill for evidence-grounded analysis of public Xiaohongshu notes. It renders public pages in an isolated headless Edge profile, extracts the author's text, runs local OCR on actual images, reports only comments/replies actually visible anonymously, and optionally transcribes video audio locally. **OCR reads text in images, not general visual semantics.** Windows-first reference implementation.

## 功能与证据口径

- **正文**：标题、作者、发布时间、话题/标签、公开互动快照、页面正文原文；整理成摘要时标为“作者说法”而非已核实事实。
- **图片文字**：下载真实 WebP/JPEG 等图片，本地 RapidOCR（ONNXRuntime CPU）逐张识别；最终报告默认阈值 `XHS_OCR_MIN_SCORE=0.90`，低置信候选不引用但保留丢弃计数。支持图文多图；Live Photo 仅静态封面。装饰字、手写、英文招牌等仍可能误读，高置信不是正确率保证。**不描述人物、风景、穿搭、动作、表情、构图。**
- **评论区**：匿名独立浏览器渲染，逐条保存作者/是否作者回复/时间/属地/赞/页面回复数/可见文字，并核对页面标称总数、实际总数、缺口与未展开入口。登录墙后的评论、未展开回复、纯表情/图片留言不会补造。报告≠完整数据库。
- **视频笔记**：尝试下载可用视频流、ffmpeg 抽音轨，复用 `doubao-douyin-mcp/runtime` 的 faster-whisper small 本地转写；封面也按 OCR 处理。机器转写可能同音/术语误识别，“通过初步筛查”≠逐字准确，不声称看过视频动作或验证其建议正确性。
- **隐私**：只处理公开页面；不读私信、通知、订单等账号私密信息，不接触用户默认 Edge profile/cookie，不绕过登录/验证码。报告中的签名媒体 URL 不落盘、不写日志。

## 实测案例（开发时真实样本，仅作透明记录）

- 15 图环球影城攻略：15/15 下载并 OCR；正文879字符含7话题。评论页面标称22，匿名实际读18（10主评+8回复，其中6条作者回复），缺4并标不完整；OCR对装饰招牌有明显噪声，阈值过滤后只保留“盗墓笔记”“注意！CAUTION!”等有限文字，不能凭此描述海报画面。
- 真实暖气视频：约135秒，本地转写32段；口播出现“灰水”“329”“绿绿它”等疑似同音误识，报告/技能明示不可当逐字原话，温度改善是视频作者自述非工具验证。抓取时标称评论10、实读9（5主评+4回复，其中3条作者回复），缺1；互动数会随时间变，缓存是历史快照。
- 真实豆包「工作」模式自然口吻自动调用连接器：一次总结正文/OCR/评论，一次总结视频评论/作者回复/ASR边界，答复明确缺失与误识别。**默认只返回文字报告和OCR，不返回图片附件**；曾试验的 MCP image blocks 在本机大结果下导致客户端不稳定，已保持默认关闭，不应把本工具宣传成视觉模型。想亲眼看图可让用户在普通对话直接上传图片（那是客户端能力）。

## 仓库结构

| 路径 | 作用 |
|---|---|
| `server.mjs` | MCP STDIO 服务：`xiaohongshu_analyze_note`、`xiaohongshu_get_analysis`；异步 job+轮询+缓存；stdout仅JSON-RPC。 |
| `lib/browser.mjs` | 独立无头 Edge+CDP；匿名页面 DOM/JS状态取评论并等待实际渲染；每次临时profile用后清理。 |
| `lib/analyze.mjs` | 输入解析、公开页面读取、媒体下载、OCR过滤、视频转写编排、JSON/Markdown报告。 |
| `runtime/ocr.py` | RapidOCR CPU逐张识别并输出原文本/坐标/模型分数。 |
| `selftest.mjs` | 真实stdio JSON-RPC烟测：握手、工具、非法输入、pending轮询、缓存及证据断言。 |
| `skill/xiaohongshu-analyst/SKILL.md` | 豆包技能：触发条件、轮询、四类证据与禁止脑补规则。 |

## 从源码安装

1. 准备 Windows、Microsoft Edge（或 Chromium 兼容）、Node.js 22+、Python 3.11+、ffmpeg。克隆本仓库为 `doubao-xiaohongshu-mcp`，并在**同一父目录**克隆配套 [doubao-douyin-mcp](https://github.com/sena-no2/doubao-douyin-mcp)（默认目录名 `doubao-douyin-mcp`）。视频转写会优先从 `../doubao-douyin-mcp/runtime` 读取 ffmpeg/转写脚本/模型，并兼容已有检出目录名 `../doubao-douyin/runtime`；仅使用图文 OCR 的路径不需要 ffmpeg/whisper。
2. `pip install -r runtime/requirements.txt -t runtime/ocr-libs`（RapidOCR CPU 依赖；需要与所用的 Python/平台兼容的 ONNXRuntime wheels）。设置 `XHS_PYTHON` 指向安装好依赖的 Python。代码默认从 `runtime/ocr-libs` 加载。
3. 按 doubao-douyin-mcp 的说明准备共享 runtime：`ffmpeg.exe`、`transcribe.py`、faster-whisper 依赖/模型；设 `DOUYIN_WHISPER_MODEL`（默认small）、`HF_ENDPOINT` 等。可选 `XHS_OCR_MIN_SCORE`、`XHS_OCR_TIMEOUT_MS`、`XHS_TRANSCRIBE_TIMEOUT_MS`。
4. 在豆包自定义连接器选 STDIO，命令=node、参数=本仓库 `server.mjs` 绝对路径；示例 [examples/mcp.example.json](examples/mcp.example.json)。上传 [skill/xiaohongshu-analyst/SKILL.md](skill/xiaohongshu-analyst/SKILL.md) 为技能。在「豆包工作」模式使用；普通聊天不保证调用工具。修改服务代码后彻底重启客户端以加载新进程。

> 仓库仅源码与技能：不包含 node.exe、281MB OCR 依赖、ffmpeg、模型、下载的笔记/用户头像/评论数据、运行日志或豆包登录态。Windows参考实现未做 macOS/Linux 交叉测试；欢迎移植 PR。

## 自测

```sh
node selftest.mjs --video-cache   # 需要预置报告或联网冷跑；会访问公开页面并写入被忽略的 data/state
```

## 明确未验证/不保证

- 不保证任意笔记/地区/时段都能匿名完整读取；登录墙、风控、页面版本会导致缺评论或失败。本机曾尝试展开折叠回复未成功，报告按实际可见少报。
- 分享短链解析在代码中支持但开发验收主要使用完整 explore 链接；裸24位ID可能因缺少签名token打不开，优先传App原件。
- OCR/ASR未做人工逐字校对；不提供视觉描述、情绪比例、真实性鉴定或绕过平台限制。请仅用于你有权访问的公开内容，遵守网站条款与当地法律。

## 许可

[MIT](LICENSE)。OCR引擎、Edge、faster-whisper、ffmpeg及模型遵循各自许可，不随本仓库分发。
