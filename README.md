# harness-gui

DeepSeek Harness 桌面控制台 —— 一个基于 Electron 的整合桌面应用：

- ▶ **一键启动 / 停止 Harness**（自动检测 DSH CLI，无需手动开服务）
- 🖥️ **内嵌完整 Harness Web 界面**（聊天、会话、设置等全部功能，无需浏览器）
- 📊 **Token 用量统计**：输入/输出/推理 Token、缓存命中率、按天/小时趋势、模型分布

## 🖼️ 截图

**用量统计页面** —— Token 用量、缓存命中率、模型分布等图表：

![用量统计](docs/screenshot.png)

**Harness 界面** —— 应用内直接使用完整的 DeepSeek Harness Web GUI：

![Harness 界面](docs/screenshot-web.png)

## ✨ 功能

| 功能 | 说明 |
|---|---|
| Harness 一键启停 | 检测端口 3080 是否运行，未运行则自动拉起，可随时停止 |
| 内嵌 Web 界面 | 应用内直接使用完整的 DeepSeek Harness Web GUI |
| 用量统计 | 读取本地会话日志（`~/.dsh`），展示 token 用量与缓存命中率 |
| 统计图表 | 环形图（构成占比）、折线图（命中率趋势）、柱状图（请求量） |
| 手动刷新 | 数据按需刷新，不占用后台资源 |

## 📦 安装

### 前置要求
- [Node.js](https://nodejs.org/) ≥ 18
- [DeepSeek Harness](https://github.com/deepseek-ai/dsh)（本工具是其配套桌面端）
- 可选：`npm root -g` 能定位到 `@deepseek-ai/dsh`（否则需设置 `DSH_BIN` 环境变量）

### 运行
```bash
git clone https://github.com/yourname/harness-gui.git
cd harness-gui
npm install
npm start
```

### 打包发布（Windows）
```bash
npm run dist          # 生成安装包（NSIS）到 release/ 目录
npm run dist:portable # 或生成便携版（免安装单文件）
```
产物在 `release/` 目录：`harness-gui Setup x.x.x.exe`（安装版）和 `harness-gui x.x.x.exe`（便携版）。

> **国内网络打包提示**：electron-builder 需要下载 NSIS 等工具，默认源可能超时，建议先设置镜像：
> ```bash
> # Windows PowerShell
> $env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
> npm run dist
> ```

### 环境变量（可选）
| 变量 | 说明 | 默认值 |
|---|---|---|
| `DSH_BIN` | DSH CLI 入口的完整路径 | 自动检测 npm 全局安装 |
| `DSH_WEB_URL` | Harness Web 界面地址 | `http://127.0.0.1:3080` |
| `DSH_CWD` | 启动 Harness 时的工作目录 | 用户主目录 |
| `DSH_NODE` | Node.js 可执行文件路径 | `node` |

## 📁 项目结构
```
harness-gui/
├── main.js          # Electron 主进程（窗口、视图、Harness 进程管理）
├── preload.js       # IPC 安全桥接
├── reader.js        # 会话日志解析（zstd 解压 + 统计聚合）
├── renderer/        # 前端界面（工具栏 + 统计图表）
├── icon.png / .ico  # 应用图标（取自 DSH 官方 favicon）
└── package.json
```

## 🔒 隐私说明
- 所有数据**仅存于本地**（读取 `~/.dsh` 下的会话日志），无任何网络上报
- 应用不做任何遥测

## 📄 License
MIT
