import * as vscode from 'vscode';
import type { ShortcutItem } from './types';
import { ShortcutsProvider, ShortcutTreeItem } from './provider';
import { executeShortcut } from './executor';
import { getShortcuts, setShortcuts, getLogChannel } from './utils';
import { WebViewPanel } from './panel';

export function activate(context: vscode.ExtensionContext) {
  console.log('context.extensionUri', context.extensionUri);
  const webviewPanel = new WebViewPanel(context.extensionUri);
  // 侧边栏视图：命令列表
  const provider = new ShortcutsProvider();
  console.log('provider', provider);
  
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
      await webviewPanel.openFormPanel(provider, 'add');
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('shortcutKey.editShortcut', async (item?: ShortcutTreeItem) => {
      if (!item) return;
      await webviewPanel.openFormPanel(provider, 'edit', item.shortcut, item.index);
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
      provider.setFilter(undefined); // 保证删除后刷新列表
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
        shortcuts.map((s, i) => ({ label: s.label || `快捷方式 ${i + 1}`, description: (s.commands && s.commands.length) ? '多命令' : s.type, index: i })),
        { placeHolder: '选择要执行的快捷方式' }
      );
      if (pick) {
        await executeShortcut(shortcuts[pick.index]);
      }
    })
  );

  // 筛选
  context.subscriptions.push(
    vscode.commands.registerCommand('shortcutKey.setFilter', async () => {
      const text = await vscode.window.showInputBox({ title: '筛选快捷方式', placeHolder: '按照名称或命令匹配（大小写不敏感）' });
      provider.setFilter(text);
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('shortcutKey.clearFilter', () => provider.setFilter(undefined))
  );

  // 导入 / 导出
  context.subscriptions.push(
    vscode.commands.registerCommand('shortcutKey.exportShortcuts', async () => {
      const shortcuts = getShortcuts();
      const uri = await vscode.window.showSaveDialog({
        title: '导出快捷方式为 JSON',
        filters: { 'JSON': ['json'] },
        defaultUri: vscode.Uri.file((vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || '') + '/shortcutkey-export.json')
      });
      if (!uri) return;
      const json = Buffer.from(JSON.stringify(shortcuts, null, 2), 'utf8');
      await vscode.workspace.fs.writeFile(uri, json);
      vscode.window.showInformationMessage(`已导出快捷方式到：${uri.fsPath}`);
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('shortcutKey.importShortcuts', async () => {
      const mode = await vscode.window.showQuickPick(['追加', '替换'], { title: '导入模式' });
      if (!mode) return;
      const files = await vscode.window.showOpenDialog({
        title: '选择要导入的 JSON 文件',
        canSelectFolders: false,
        canSelectMany: false,
        filters: { 'JSON': ['json'] }
      });
      if (!files || !files[0]) return;
      const data = await vscode.workspace.fs.readFile(files[0]);
      try {
        const parsed = JSON.parse(Buffer.from(data).toString('utf8')) as any;
        if (!Array.isArray(parsed)) throw new Error('文件内容必须为数组');
        // 严格校验
        const errors: string[] = [];
        const valids: ShortcutItem[] = [];
        parsed.forEach((s: any, idx: number) => {
          const prefix = `第 ${idx + 1} 条：`;
          if (!s || typeof s !== 'object') { errors.push(prefix + '不是对象'); return; }
          const labelOk = typeof s.label === 'string' && s.label.trim().length > 0;
          if (!labelOk) { errors.push(prefix + 'label 不能为空'); return; }
          if (Array.isArray(s.commands) && s.commands.length) {
            const stepsOk = s.commands.every((st: any, j: number) => {
              const tOk = st && (st.type === 'vscode' || st.type === 'shell');
              const cOk = typeof st.command === 'string' && st.command.trim().length > 0;
              const aOk = st.type === 'vscode' ? (st.args === undefined || Array.isArray(st.args)) : (st.args === undefined);
              const nOk = st.useNewTerminal === undefined || typeof st.useNewTerminal === 'boolean';
              if (!(tOk && cOk && aOk && nOk)) {
                errors.push(prefix + `第 ${j + 1} 步字段不合法`);
                return false;
              }
              return true;
            });
            if (stepsOk) {
              valids.push({ label: s.label.trim(), commands: s.commands });
            }
          } else if (typeof s.type === 'string' && typeof s.command === 'string') {
            // 兼容旧单命令
            if (!(s.type === 'vscode' || s.type === 'shell')) { errors.push(prefix + 'type 必须为 vscode 或 shell'); return; }
            if (s.type === 'vscode' && s.args !== undefined && !Array.isArray(s.args)) { errors.push(prefix + 'args 必须为数组'); return; }
            if (s.useNewTerminal !== undefined && typeof s.useNewTerminal !== 'boolean') { errors.push(prefix + 'useNewTerminal 必须为布尔值'); return; }
            valids.push({ label: s.label.trim(), commands: [{ type: s.type, command: s.command, args: s.args, useNewTerminal: s.useNewTerminal }] });
          } else {
            errors.push(prefix + '缺少 commands 数组或单命令字段');
          }
        });
        if (errors.length) {
          const details = errors.slice(0, 5).join('\n');
          vscode.window.showErrorMessage(`导入失败：发现 ${errors.length} 处问题。\n${details}${errors.length > 5 ? '\n...' : ''}`);
          return;
        }
        const current = getShortcuts();
        const next = mode === '追加' ? [...current, ...valids] : valids;
        await setShortcuts(next);
        provider.setFilter(undefined);
        provider.refresh();
        vscode.window.showInformationMessage(`已${mode}导入 ${valids.length} 条快捷方式`);
      } catch (e: any) {
        vscode.window.showErrorMessage(`导入失败：${e.message ?? e}`);
      }
    })
  );

  // 当设置被外部修改时自动刷新视图
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('shortcutKey.shortcuts')) {
        provider.refresh();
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

  // 显示执行日志面板
  context.subscriptions.push(
    vscode.commands.registerCommand('shortcutKey.showLog', () => {
      const ch = getLogChannel();
      ch.show(true);
    })
  );
}

export function deactivate() {}