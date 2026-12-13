# Contributing to SparkBox

感谢你愿意参与 **SparkBox（方寸之间）** 开源生态共建！为了保证在小米手环标准版等低内存设备上依然极度稳定、零崩溃，请遵循以下开发约定：

## 1. 如何新增一个工具（3 步完成）

1. **编写纯逻辑引擎（可选）**：复杂计算或离线数据放入 `src/common/engines/` 或 `src/common/data/`，保持纯 JS 零平台耦合，并在 `tests/superbox.test.mjs` 中补充单元测试。
2. **创建语义化页面文件**：在 `src/pages/<tool-name>/<tool-name>.ux` 创建页面（禁止统一命名为 `index.ux`，请使用语义化名称，如 `calendar/calendar.ux`），并在 `src/manifest.json` 的 `router.pages` 中注册。
3. **注册到工具清单**：在 `src/common/registry.js` 的 `TOOLS` 数组中加入一条元信息，即可自动出现在分类页、置顶编辑与功能配置中。

## 2. Xiaomi Vela 稳定性与内存铁律

- **勿将静态大词表放入 `private`/`data`**：避免 QuickJS 为大对象创建无意义的响应式代理。
- **生命周期资源释放**：所有 `setInterval` / `setTimeout`、`@system.sensor` 订阅、`@system.vibrator`、`@system.brightness` 常亮与提亮，必须在 `onHide()` 和 `onDestroy()` 中严格清理并恢复原状。
- **多屏自适应**：
  - 使用 `designWidth: "device-width"` + `@media screen and (shape: pill-shaped | circle)` 适配三类形态（胶囊屏 / 矩形屏 / 圆形屏）。
  - 禁止使用 Vela 不支持的 CSS 属性（如 `gap`），使用 `margin-*` 与 Flexbox 布局。
- **构建与测试门禁**：提交 PR 前请确保 `npm test` 与 `npm run build` 均为 **0 Error、Warning 不多于50个**。
