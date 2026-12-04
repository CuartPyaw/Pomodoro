# 番茄钟 (`ziqi.pomodoro`)

面向中文 Omarchy 用户的原生 Quickshell 番茄钟插件（`service` + `bar-widget`），跟随当前 Omarchy 主题配色、Hyprland 圆角和动效设置，不额外占用平铺窗口空间。

## 功能概览

- **顶栏常驻**：空闲时仅显示安静图标；运行/暂停时展示「图标 + 等宽倒计时」（专注跟随主题强调色 Accent，休息为次级色，暂停降透明度）。默认停靠在 `centerEnd`（时钟旁）。
- **轻量专注工作台**：专注（25 分钟）/ 短休（5 分钟）/ 长休（15 分钟，每 4 轮触发），支持可选一句话专注目标（输入时可清空，按 Enter 确认后锁定为不可更改的胶囊，本轮专注结束、跳过或重置时自动清空恢复输入）。
- **温和提醒**：阶段到点发送 Omarchy 原生桌面通知并播放系统柔和提示音（支持一键静音和自定义音频路径），不抢窗口焦点。
- **阶段衔接与边界**：默认手动确认进入下一阶段，可在面板内分别开启「自动开始休息 / 自动开始下一轮专注」；中途跳过专注不计入完成数；运行中改时长在下一轮生效。
- **持久化与统计**：基于墙钟时间戳计算，状态与历史保存在 `~/.local/state/omarchy/pomodoro/`（Shell 热重载不丢进度），按自然日 00:00 统计今日番茄数与时长，支持折叠查看今日记录与近 7 天汇总（本地保留最近 30 天）。

## 安装、测试与卸载

```bash
# 运行核心状态机单元测试
./bin/test

# 校验并安装启用到 ~/.config/omarchy/plugins/ziqi.pomodoro/
./bin/install

# 卸载插件（保留 ~/.local/state/omarchy/pomodoro/ 历史数据）
./bin/uninstall
```

> 修改仓库代码后重新运行 `./bin/install` 即可干净同步并触发 `omarchy-shell` 热重载（Omarchy 插件校验不允许软链接，因此采用文件拷贝同步）。

## 鼠标与面板快捷键

| 位置 | 操作 | 效果 |
| --- | --- | --- |
| 顶栏图标 | 左键 | 展开 / 收起面板 |
| 顶栏图标 | 中键 | 开始 / 暂停当前计时 |
| 顶栏图标 | 右键 | 空闲时直接开始；运行/暂停时跳过当前阶段 |
| 弹出面板 | `Space` / `Enter` | 开始 / 暂停 |
| 弹出面板 | `S` | 跳过当前阶段 |
| 弹出面板 | `R` | 重置当前阶段 |
| 弹出面板 | `Esc` | 返回计时视图 / 关闭面板 |

## IPC 命令与可选 Hyprland 快捷键

插件注册了 `omarchy-shell` IPC 目标 `ziqi.pomodoro`，可在终端或快捷键中直接调用：

```bash
omarchy-shell ziqi.pomodoro toggle       # 展开/收起面板
omarchy-shell ziqi.pomodoro toggleTimer  # 开始/暂停计时
omarchy-shell ziqi.pomodoro skip         # 跳过当前阶段
omarchy-shell ziqi.pomodoro reset        # 重置当前阶段
omarchy-shell ziqi.pomodoro status       # 输出当前 JSON 状态
```

如需全局快捷键，可按需将下面片段加入 `~/.config/hypr/bindings.lua`：

```lua
-- 番茄钟：呼出面板 / 快捷启停
bindd("SUPER SHIFT", "P", "Toggle Pomodoro panel", "exec", "omarchy-shell ziqi.pomodoro toggle")
bindd("SUPER ALT", "P", "Start/Pause Pomodoro", "exec", "omarchy-shell ziqi.pomodoro toggleTimer")
```

如需调整顶栏位置：

```bash
omarchy bar move ziqi.pomodoro --section right
```
