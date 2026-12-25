# SparkBox方寸之间同步器 — AstroBox 配套插件

本目录为 **SparkBox（方寸之间）**（`com.lrc.sparkbox`）配套的 **AstroBox** 插件，本项目部分功能需通过该 AstroBox 插件进行同步。当前版本 **`v1.0.32`**，由开发者 **LRC** 维护，遵循 **PolyForm Noncommercial 1.0.0** 协议（详见根目录 `LICENSE`）。

## 目录说明

- `src/app.py`：**实际编译运行的主插件源码**（Python 经 `componentize-py` 编译为 WASI `dist/plugin.wasm`）。
- `src/img_codec.py`：零依赖纯 Python 图片探针、缩放解码器与 Baseline JPEG 编码器（支持 JPG / PNG / BMP / GIF，含渐进 JPG 与 16 位 PNG，自动适配手环/手表分辨率与地图瓦片压缩）。
- `src/map_helper.py`：零依赖 Web Mercator 瓦片坐标、WGS-84 ↔ GCJ-02 火星坐标纠偏、大陆免 Key 瓦片 URL 构造与 GPX XML 解析 + Douglas-Peucker 轨迹抽稀模块。
- `wit/`：AstroBox 宿主与 WASI HTTP 0.3.0 WIT 接口定义。
- `manifest.json` / `icon.png`：插件元数据与图标。
- `scripts/build_dist.py`：编译 `dist/plugin.wasm` 并打包 `SparkBox方寸之间同步器-<version>.abp` 的构建脚本。
- `pc-bridge.mjs`：零依赖本地 HTTP 桥接脚本（默认监听 `0.0.0.0:8765`，支持手机局域网直连），用于接收插件转发的远程翻页/媒体/快门指令并触发系统按键。
- `src/index.js`、`src/protocol.js`、`src/feeds.js`：早期 JS 协议/解析参考实现（供根目录 `tests/superbox.test.mjs` 单元测试复用，**不会**被打包进 `.abp`）。

## 主要功能

- **设备管理与握手**：自动发现已连接设备、注册 `com.lrc.sparkbox` 互联监听、检测手环端版本与协议能力、支持多设备切换与一键拉起手环端应用。
- **AI 助手中转与 Skills**：支持多供应商 API 配置管理与从手表自动回读 API Key、联网 Web Search 搜索、解析导入最多 5 个自定义 Skills（支持 UTF-8 / GBK / ZIP），以及手表端 AI Agent 读写联动中转。
- **电子书同步**：支持本地导入 **TXT / EPUB / DOCX / MD / HTML**（自动识别 UTF-8 / GB18030 / GBK / Big5 / UTF-16 与章节目录），提供三档速度与多档分包选择。
- **相册图片导入（需手环端 `1.0.68+`）**：支持选取本地 **JPG / PNG / BMP / GIF** 图片，自动识别 EXIF 方向并按 `240px / 360px / 466px` 压缩适配（也支持小图无损/原图直传，超限自动压缩），通过高速防丢或稳速分片同步至手环「相册」，并在手环「设置 → 存储空间」统计与清理占用。
- **腕上地图与 GPX 轨迹（需手环端 `1.0.69+`）**：免 API Key 大陆直连高德标准/高德卫星与 OSM 国际图层，支持免费地名/经纬度搜索、3×3 / 5×5 离线区域瓦片包批量下载压缩同步、手表在线瓦片实时蓝牙中转、接收手表 GPS 坐标回传、收藏标点推送，以及本地 `.gpx` 轨迹解析抽稀与推送。
- **日常数据同步**：
  - 便签推送与手环端导出回传
  - 一键剪贴板快推（便签 / 长文 / 生码 / 票夹 / 待办）
  - 歌词与长文自动分片推送
  - 课程表解析推送、日常打卡、词卡/闪卡、票夹取件码、待办清单、跑马灯弹幕、目标纪念日
  - 快捷生码（QR / Code128）与动态口令 TOTP（支持 `otpauth://` 与 Base32 密钥）
- **实时资讯与汇率中转**：直连拉取 Open-Meteo 天气与多日预报、实时热点新闻、东方财富行情与汇率并推送至手环，响应手环端主动 `pull` 请求。
- **备份与恢复**：从手环分片导出本地数据保存为 JSON 备份文件，或选取本地备份 JSON 恢复回手环。
- **远程控制**：接收手环「手机翻页」发出的 `prev` / `next` / `play_pause` / `vol_up` / `vol_down` / `shutter` 指令，转发至 Webhook 或本地 `node astrobox-plugin/pc-bridge.mjs`。

## 从源码构建 `.abp`

```bash
cd astrobox-plugin
python3 -m venv .venv
# Linux / macOS: source .venv/bin/activate
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
pip install componentize-py==0.25.1
python scripts/build_dist.py --package
```

构建产物（已在 `.gitignore` 中排除，不提交到 Git 历史）：
- `dist/plugin.wasm`、`dist/manifest.json`、`dist/icon.png`
- `SparkBox方寸之间同步器-1.0.32.abp`（可直接导入手机/桌面端 AstroBox 安装）
