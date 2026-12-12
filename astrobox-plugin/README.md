# SuperBox Companion — AstroBox V4 插件

本目录为 **SuperBox** 配套的 **AstroBox API Level 4 (`wasi_version: 3`, `api_level: 4`)** 互联插件源码与打包脚本，依据 [AstroBox V4 Python 插件开发文档](https://abox.run/docs/plugin-development/v4/getstarted/python) 构建，编译产物可直接导入手机/桌面端 **AstroBox** 运行。

## 已打包好的插件包
- [`SuperBox-Companion-1.0.2.abp`](./SuperBox-Companion-1.0.2.abp)（包含编译后的 WASI Preview 3 组件 `plugin.wasm`、`manifest.json` 与 `icon.png`）

## 支持能力
- **设备自动发现与握手**：调用 `astrobox:psys-host-v4/device` 与 `register-interconnect-recv` 自动订阅手表快应用包名 `com.lrc.superbox`，支持多设备切换、断线重连自动重新注册与 Ping 握手。
- **便签双向同步**：手机一键推送便签至手表，手表端导出便签后也会自动回传展示。
- **歌词 / 长文分片传输**：自动按 900 字符有序分片发送 (`op: "chunk"`)，手表端实时展示 `正在同步 XX% -> 同步成功 100%`。
- **快捷生码推送**：推送 QR 二维码与 Code128 条形码内容。
- **动态口令 TOTP 导入**：支持直接粘贴 `otpauth://totp/...` 链接或 Base32 密钥。
- **目标日推送**：推送倒数日 / 纪念日到手表目标日页面。
- **实时资讯中转（WASI HTTP 0.3.0）**：通过 AstroBox V4 内置 `wasi:http/client@0.3.0` 异步发起真实 HTTPS 请求，实时拉取 Open-Meteo 天气与 3 日预报、今日头条实时热榜新闻、东方财富实时行情（支持自定义城市与自选股代码），零假数据直推至手表；手表点“拉取最新”也会自动触发同步。
- **远程翻页 / 媒体 / 快门控制**：监听手表「手机翻页」工具发出的 `prev` / `next` / `play_pause` / `vol_up` / `vol_down` / `shutter` 指令，通过真实 HTTP POST 转发至自定义 Webhook 或配套电脑桥接脚本 `node astrobox-plugin/pc-bridge.mjs`，并回传 `remote_ack` 给手表。

## 从源码重新构建 `.abp`

```bash
python3 -m venv .venv
# Linux / macOS: . .venv/bin/activate
# Windows PowerShell: .venv\Scripts\Activate.ps1
pip install componentize-py==0.25.1
python scripts/build_dist.py --package
```

构建完成后会在当前目录生成 `SuperBox-Companion-1.0.2.abp`（`dist/` 目录同时保留解包后的 `plugin.wasm`、`manifest.json`、`icon.png`）。
