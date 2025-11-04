# ShortcutKey

一个轻量的 VS Code 插件，用于配置快捷方式并通过快捷键执行命令。支持两类动作：
- VS Code 命令（如打开终端、格式化、调用其他扩展的命令）
- Shell 命令（在 VS Code 的集成终端中运行脚本/命令）

兼容 Trae：本扩展可以触发其它扩展暴露的命令，因此只需将 Trae 扩展的命令 ID 配置到快捷方式中，即可通过快捷键调用 Trae 功能。

## 安装与运行

1. 在 VS Code 中打开本项目目录。
2. 终端执行：
   - `yarn`
   - `yarn compile`
3. F5 启动调试（运行扩展开发主机）。

也可使用 `yarn package`（或 `npx vsce package`）打包生成 .vsix 并在 VS Code 中安装。

## 左侧菜单与命令列表视图

安装后，Activity Bar（左侧竖栏）会出现一个名为 “ShortcutKey” 的按钮，点击可打开“命令列表”视图：
- 该视图会列出你在 `shortcutKey.shortcuts` 中配置的所有快捷方式。
- 单击某一项可立即执行对应的 VS Code 命令或 Shell 命令。
- 视图标题栏提供“刷新”按钮，用于在修改设置后更新列表。

### 维护命令（新增 / 编辑 / 删除）

在“命令列表”视图中：
- 视图标题栏有“新增”按钮，可交互式创建快捷方式（选择类型、填写命令、参数等）。
- 右键列表项可“编辑”或“删除”快捷方式；编辑时支持修改名称、类型、命令及参数/终端选项。
- 所有更改会写入工作区设置的 `shortcutKey.shortcuts`，刷新后即可生效。

## 配置

在 VS Code 设置中搜索 `ShortcutKey`，配置 `shortcutKey.shortcuts`：

示例：
```json
{
  "shortcutKey.shortcuts": [
    { "label": "打开终端", "type": "vscode", "command": "workbench.action.terminal.toggleTerminal" },
    { "label": "Echo 示例", "type": "shell", "command": "echo Hello ShortcutKey" },
    { "label": "调用 Trae 搜索", "type": "vscode", "command": "trae.search" }
  ]
}
```

说明：
- `label`：显示名称。
- `type`：`vscode` 或 `shell`。
- `command`：
  - 当 `type=vscode`：填写命令 ID（可在命令面板中右键命令复制 ID，或使用开发者工具）。
  - 当 `type=shell`：填写要在终端执行的命令，支持 `${workspaceFolder}` 变量。
- `args`：当 `type=vscode` 时传递给命令的参数数组（可选）。
- `useNewTerminal`：当 `type=shell` 时是否在新终端中执行（默认 false）。

## 键位绑定

已内置以下默认键位（可在键盘快捷方式里修改）：
- 快速选择面板：`Ctrl+Alt+P`（macOS 为 `Cmd+Alt+P`）
- 1~10 号快捷方式：`Ctrl+Alt+1..0`（macOS 为 `Cmd+Alt+1..0`）

## 与 Trae 的兼容方式

- 如果已安装 Trae 的 VS Code 扩展或存在能响应命令的集成（例如命令 ID 为 `trae.search`、`trae.runTask` 等），将其命令 ID 填入 `shortcutKey.shortcuts` 中即可通过快捷键触发。
- 若 Trae 提供 CLI，可配置 `type=shell` 并在命令中调用对应的 CLI（例如 `trae cli 参数`），也可在命令中使用 `${workspaceFolder}` 注入当前工作区路径。

## 常见问题

- 执行 VS Code 命令失败：请确认命令 ID 正确且对应扩展已安装并启用。
- 终端命令未生效：在 Windows 上建议使用 PowerShell 语法，注意转义与路径分隔符；必要时启用 `useNewTerminal` 以避免终端状态影响。
- 安全提示：Shell 命令将直接在集成终端中执行，请谨慎配置来自不可信来源的命令。

## 许可

MIT