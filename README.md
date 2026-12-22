# sgmodule

Surge 模块集合。

| 模块 | 说明 | 安装 |
| --- | --- | --- |
| 流媒体与 AI 解锁检测 | 检测 ChatGPT、Claude、Gemini、Grok、Copilot、Perplexity、Poe、Meta AI、Muse、Netflix、YouTube Premium 的解锁状态与出口地区，区分地区受限与 IP 风控 | [ai-unlock.sgmodule](https://raw.githubusercontent.com/wellyang008/sgmodule/main/module/ai-unlock.sgmodule) |
| YouTube 去广告 | 去除 YouTube App 与网页的首页赞助、片头广告和 Shorts 广告（需 HTTPS 解密） | [YouTube-BanAD.sgmodule](https://raw.githubusercontent.com/wellyang008/sgmodule/main/module/YouTube-BanAD.sgmodule) |
| Reddit 去广告 | 去除 Reddit iOS App 与网页的推广帖和评论区广告（需 HTTPS 解密） | [Reddit-BanAD.sgmodule](https://raw.githubusercontent.com/wellyang008/sgmodule/main/module/Reddit-BanAD.sgmodule) |
| Siri 大模型 | 把 Siri 问答/画图/写作工具/视觉智能改成自备大模型 API（Fork 自 SirilLM/siri-llm v1.7.0，脚本已审计并固定在本仓库，key 只发往所选服务商） | [Siri.LLM.sgmodule](https://raw.githubusercontent.com/wellyang008/sgmodule/main/siri-llm/Siri.LLM.sgmodule) |

## 解锁检测判定方式

面板每小时自动刷新，也可点击手动刷新。每个探针走对应域名在 Surge 里的实际分流：

- **ChatGPT**：`chatgpt.com` 的 Cloudflare trace 地区对照 OpenAI 官方支持名单，再用 compliance 接口和 iOS 客户端探针区分地区受限 / IP 风控。
- **Claude**：`claude.ai` trace 地区对照 Anthropic 官方支持名单；首页人机验证单独报「地区可用 · 人机验证」，不误报受限或可用。
- **Gemini**：页面内嵌的三字地区码（Google 自己的定位）对照 Google 官方支持名单（香港、澳门在支持名单内）。
- **Grok / Copilot / Perplexity / Poe**：自有域名 Cloudflare trace 地区对照已知受限名单。
- **Meta AI / Muse**：无公开地区接口，只测可达性并标注「可达」，不冒充地区可用。
- **Netflix**：授权剧 + 自制剧双样本，区分完整解锁 / 仅自制剧 / IP 被封禁，并显示片库地区。
- **YouTube Premium**：页面 GL 地区码 + 官方「Premium is not available」文案。

✅ 表示地区与入口通过，不代表账号权限（登录态、订阅、DRM 播放无法匿名验证）。

## 测试

```bash
node test/ai_unlock.test.js
node test/YouTube-BanAD.test.js
node test/Reddit-BanAD.test.js
```
