# 星游日历桌面轻量客户端（Tauri 2）

基于 Tauri 2（Rust + 系统原生 WebView）构建的跨平台桌面客户端，支持 **macOS（Apple Silicon / Intel）** 与 **Windows 10/11**。

## 特性
- **极轻量体积**：macOS `.dmg` 约 3 MB，`.app` 约 5 MB；复用 `public/` 原生前端。
- **在线同步 + 离线缓存**：通过 Rust 后端定时同步 `https://yifaup.cn/` 最新活动、兑换码、版本规划与通知（支持 `ETag` 304 省流量），数据自动落盘缓存，断网也可正常查看。
- **托盘 / 菜单栏常驻**：macOS 顶部菜单栏自适应模板图标，Windows 右下角系统托盘图标；默认点关闭隐藏到托盘，左键托盘图标快速显示/隐藏。
- **桌面迷你挂件 & 置顶模式**：一键切换 `430×740` 迷你侧边小窗与窗口始终置顶。
- **后台原生系统通知**：每 20 分钟检查即将结束（≤24h）的活动与新兑换码并推送系统提醒（可开关、不重复打扰）。
- **全局快捷键 & 开机自启**：默认 `⌥⇧X`（macOS）/ `Alt+Shift+X`（Windows）随时呼出或隐藏；支持静默开机自启（`--minimized`）。

## 本地开发与打包

前置依赖：Node.js 20+、Rust stable（`rustup`）。

```bash
# 安装依赖
npm install

# 重新生成应用与托盘图标（改过 public/img/mark.svg 后需要）
npm run desktop:icons

# 开发热运行
npm run desktop:dev

# 运行桌面桥接层 Playwright 自动化测试
npm run desktop:test

# 打包当前系统安装包
# macOS 输出: desktop/src-tauri/target/release/bundle/{macos,dmg}/
# Windows 输出: desktop/src-tauri/target/release/bundle/nsis/
npm run desktop:build
```

## Windows & macOS 双端自动构建

仓库已提供 Actions 模板 [desktop/ci/desktop-release.yml](./ci/desktop-release.yml)（如需启用自动 CI，复制到 `.github/workflows/desktop-release.yml` 即可）：
- 手动在 GitHub Actions 中触发 **Build Desktop Client (Windows & macOS)**，即可同时构建并下载：
  - `macOS-arm64`（M 系列 `.dmg`）
  - `macOS-x64`（Intel `.dmg`）
  - `Windows-x64`（NSIS 中文安装程序 `.exe`）
- 推送 `desktop-v*` 或 `v*` 标签时会自动创建 GitHub Release 草稿并附上双端安装包。
