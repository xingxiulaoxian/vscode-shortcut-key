import * as vscode from 'vscode';

type ShortcutItem = {
  label: string;
  type: 'vscode' | 'shell';
  command: string;
  args?: any[];
  useNewTerminal?: boolean;
};

function getShortcuts(): ShortcutItem[] {
  const cfg = vscode.workspace.getConfiguration('shortcutKey');
  const items = cfg.get<ShortcutItem[]>('shortcuts', []);
  return items;
}

async function setShortcuts(items: ShortcutItem[]) {
  const cfg = vscode.workspace.getConfiguration('shortcutKey');
  await cfg.update('shortcuts', items, vscode.ConfigurationTarget.Workspace);
}

function getOrCreateTerminal(name = 'ShortcutKey'): vscode.Terminal {
  const existing = vscode.window.terminals.find(t => t.name === name);
  if (existing) return existing;
  return vscode.window.createTerminal({ name });
}

async function executeShortcut(item: ShortcutItem) {
  if (!item) {
    vscode.window.showWarningMessage('未找到对应的快捷方式，请在设置中配置 shortcutKey.shortcuts');
    return;
  }
  if (item.type === 'vscode') {
    try {
      await vscode.commands.executeCommand(item.command, ...(item.args ?? []));
    } catch (err: any) {
      vscode.window.showErrorMessage(`执行 VS Code 命令失败: ${item.command} \n${err?.message ?? err}`);
    }
  } else if (item.type === 'shell') {
    const term = item.useNewTerminal ? vscode.window.createTerminal({ name: 'ShortcutKey' }) : getOrCreateTerminal();
    term.show(true);
    // 支持将工作区路径作为变量
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
    const cmd = item.command.replace(/\$\{workspaceFolder\}/g, workspaceFolder);
    term.sendText(cmd, true);
  } else {
    vscode.window.showErrorMessage(`未知类型: ${(item as any).type}`);
  }
}

export function activate(context: vscode.ExtensionContext) {
  // 侧边栏视图：命令列表
  const provider = new ShortcutsProvider();
  const treeView = vscode.window.createTreeView('shortcutKey.shortcutsView', {
    treeDataProvider: provider,
  });
  context.subscriptions.push(treeView);
  context.subscriptions.push(
    vscode.commands.registerCommand('shortcutKey.refreshView', () => provider.refresh())
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('shortcutKey.executeFromView', (item?: ShortcutItem | ShortcutTreeItem) => {
      const s: ShortcutItem | undefined = (item && (item as any).shortcut) || (item as any);
      if (s) {
        executeShortcut(s);
      }
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('shortcutKey.addShortcut', async () => {
      const created = await promptCreateShortcut();
      if (!created) return;
      const list = getShortcuts();
      list.push(created);
      await setShortcuts(list);
      provider.refresh();
      vscode.window.showInformationMessage('已新增快捷方式');
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('shortcutKey.editShortcut', async (item?: ShortcutTreeItem) => {
      if (!item) return;
      const list = getShortcuts();
      const idx = item.index;
      const edited = await promptEditShortcut(list[idx]);
      if (!edited) return;
      list[idx] = edited;
      await setShortcuts(list);
      provider.refresh();
      vscode.window.showInformationMessage('已更新快捷方式');
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('shortcutKey.deleteShortcut', async (item?: ShortcutTreeItem) => {
      if (!item) return;
      const pick = await vscode.window.showWarningMessage(
        `确认删除快捷方式：${item.shortcut.label || `快捷方式 ${item.index + 1}`}`,
        { modal: true },
        '删除',
        '取消'
      );
      if (pick !== '删除') return;
      const list = getShortcuts();
      list.splice(item.index, 1);
      await setShortcuts(list);
      provider.refresh();
      vscode.window.showInformationMessage('已删除快捷方式');
    })
  );
  // QuickPick 入口
  context.subscriptions.push(
    vscode.commands.registerCommand('shortcutKey.runQuickPick', async () => {
      const shortcuts = getShortcuts();
      if (!shortcuts.length) {
        vscode.window.showInformationMessage('尚未配置快捷方式。前往 设置 > ShortcutKey > shortcuts 添加。');
        return;
      }
      const pick = await vscode.window.showQuickPick(
        shortcuts.map((s, i) => ({ label: s.label || `快捷方式 ${i + 1}`, description: s.type, index: i })),
        { placeHolder: '选择要执行的快捷方式' }
      );
      if (pick) {
        await executeShortcut(shortcuts[pick.index]);
      }
    })
  );

  // 预注册 1~10 号快捷方式命令，便于键位绑定
  for (let i = 1; i <= 10; i++) {
    const cmdId = `shortcutKey.runShortcut${i}`;
    context.subscriptions.push(
      vscode.commands.registerCommand(cmdId, async () => {
        const shortcuts = getShortcuts();
        const item = shortcuts[i - 1];
        await executeShortcut(item);
      })
    );
  }
}

export function deactivate() {}

class ShortcutTreeItem extends vscode.TreeItem {
  constructor(public readonly shortcut: ShortcutItem, public readonly index: number) {
    super(shortcut.label || `快捷方式 ${index + 1}`);
    this.description = shortcut.type;
    this.tooltip = `${shortcut.type}: ${shortcut.command}`;
    this.iconPath = new vscode.ThemeIcon(shortcut.type === 'vscode' ? 'symbol-event' : 'terminal');
    this.command = {
      command: 'shortcutKey.executeFromView',
      title: '执行快捷方式',
      arguments: [this],
    };
    this.contextValue = 'shortcutItem';
  }
}

class ShortcutsProvider implements vscode.TreeDataProvider<ShortcutTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<ShortcutTreeItem | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  getTreeItem(element: ShortcutTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: ShortcutTreeItem): Thenable<ShortcutTreeItem[]> {
    if (element) {
      return Promise.resolve([]);
    }
    const shortcuts = getShortcuts();
    if (!shortcuts.length) {
      return Promise.resolve([]);
    }
    return Promise.resolve(shortcuts.map((s, i) => new ShortcutTreeItem(s, i)));
  }

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }
}

async function promptCreateShortcut(): Promise<ShortcutItem | undefined> {
  const label = await vscode.window.showInputBox({ title: '名称', placeHolder: '例如：打开终端' });
  if (!label) return;
  const type = await vscode.window.showQuickPick(['vscode', 'shell'], { title: '类型', placeHolder: '选择类型' });
  if (!type) return;
  const command = await vscode.window.showInputBox({ title: '命令', placeHolder: type === 'vscode' ? 'VS Code 命令 ID' : 'Shell 命令（可使用 ${workspaceFolder}）' });
  if (!command) return;

  if (type === 'vscode') {
    const argsText = await vscode.window.showInputBox({ title: '参数（可选）', placeHolder: 'JSON 数组，如 ["arg1", 123]', value: '' });
    let args: any[] | undefined = undefined;
    if (argsText && argsText.trim()) {
      try {
        const parsed = JSON.parse(argsText);
        if (Array.isArray(parsed)) args = parsed;
        else throw new Error('必须是 JSON 数组');
      } catch (e: any) {
        vscode.window.showErrorMessage(`参数解析失败：${e.message ?? e}`);
        return;
      }
    }
    return { label, type: 'vscode', command, args };
  } else {
    const useNew = await vscode.window.showQuickPick(['否', '是'], { title: '在新终端中执行？', placeHolder: '默认否' });
    const useNewTerminal = useNew === '是';
    return { label, type: 'shell', command, useNewTerminal };
  }
}

async function promptEditShortcut(orig: ShortcutItem): Promise<ShortcutItem | undefined> {
  const label = await vscode.window.showInputBox({ title: '名称', value: orig.label });
  if (!label) return;
  const type = await vscode.window.showQuickPick(['vscode', 'shell'], { title: '类型', canPickMany: false, placeHolder: '', ignoreFocusOut: true });
  const finalType = type || orig.type;
  const command = await vscode.window.showInputBox({ title: '命令', value: orig.command });
  if (!command) return;

  if (finalType === 'vscode') {
    const argsInit = orig.args ? JSON.stringify(orig.args) : '';
    const argsText = await vscode.window.showInputBox({ title: '参数（可选）', value: argsInit, placeHolder: 'JSON 数组，如 ["arg1", 123]' });
    let args: any[] | undefined = undefined;
    if (argsText && argsText.trim()) {
      try {
        const parsed = JSON.parse(argsText);
        if (Array.isArray(parsed)) args = parsed;
        else throw new Error('必须是 JSON 数组');
      } catch (e: any) {
        vscode.window.showErrorMessage(`参数解析失败：${e.message ?? e}`);
        return;
      }
    }
    return { label, type: 'vscode', command, args };
  } else {
    const useNewInit = orig.useNewTerminal ? '是' : '否';
    const useNew = await vscode.window.showQuickPick(['否', '是'], { title: '在新终端中执行？', placeHolder: '默认否', canPickMany: false });
    const useNewTerminal = (useNew || useNewInit) === '是';
    return { label, type: 'shell', command, useNewTerminal };
  }
}