import * as vscode from 'vscode';

type ShortcutStep = {
  type: 'vscode' | 'shell';
  command: string;
  args?: any[];
  useNewTerminal?: boolean;
};

type ShortcutItem = {
  label: string;
  // 单命令字段（兼容旧配置）
  type?: 'vscode' | 'shell';
  command?: string;
  args?: any[];
  useNewTerminal?: boolean;
  // 多命令序列
  commands?: ShortcutStep[];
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

function quotePath(p: string): string {
  // 使用双引号包裹路径，处理空格与特殊字符；Windows 下保留反斜杠
  if (!p) return p;
  if (p.startsWith('"') && p.endsWith('"')) return p;
  return `"${p}"`;
}

async function executeShortcut(item: ShortcutItem) {
  if (!item) {
    vscode.window.showWarningMessage('未找到对应的快捷方式，请在设置中配置 shortcutKey.shortcuts');
    return;
  }
  // 多命令序列：按顺序执行
  if (item.commands && item.commands.length) {
    for (const step of item.commands) {
      if (step.type === 'vscode') {
        try {
          await vscode.commands.executeCommand(step.command, ...(step.args ?? []));
        } catch (err: any) {
          vscode.window.showErrorMessage(`执行 VS Code 命令失败: ${step.command} \n${err?.message ?? err}`);
          return; // 中断后续命令
        }
      } else if (step.type === 'shell') {
        const term = step.useNewTerminal ? vscode.window.createTerminal({ name: 'ShortcutKey' }) : getOrCreateTerminal();
        term.show(true);
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
        const cmd = step.command.replace(/\$\{workspaceFolder\}/g, workspaceFolder);
        term.sendText(cmd, true);
      } else {
        vscode.window.showErrorMessage(`未知类型: ${(step as any).type}`);
      }
    }
    return;
  }

  // 单命令执行（兼容旧配置）
  if (item.type === 'vscode') {
    if (!item.command) {
      vscode.window.showErrorMessage('该快捷方式缺少命令（command），请编辑后重试');
      return;
    }
    try {
      await vscode.commands.executeCommand(item.command, ...(item.args ?? []));
    } catch (err: any) {
      vscode.window.showErrorMessage(`执行 VS Code 命令失败: ${item.command} \n${err?.message ?? err}`);
    }
  } else if (item.type === 'shell') {
    if (!item.command) {
      vscode.window.showErrorMessage('该快捷方式缺少命令（command），请编辑后重试');
      return;
    }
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
      await openFormPanel(provider, 'add');
    })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand('shortcutKey.editShortcut', async (item?: ShortcutTreeItem) => {
      if (!item) return;
      await openFormPanel(provider, 'edit', item.shortcut, item.index);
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
        shortcuts.map((s, i) => ({ label: s.label || `快捷方式 ${i + 1}`, description: s.type, index: i })),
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
        const parsed = JSON.parse(Buffer.from(data).toString('utf8')) as ShortcutItem[];
        if (!Array.isArray(parsed)) throw new Error('文件内容必须为数组');
        // 简单校验
        const valid = parsed.every(s => (
          (typeof s.label === 'string' && s.label.length > 0) &&
          ((s.commands && Array.isArray(s.commands)) || (typeof s.command === 'string'))
        ));
        if (!valid) throw new Error('数组元素结构不符合要求');
        const current = getShortcuts();
        const next = mode === '追加' ? [...current, ...parsed] : parsed;
        await setShortcuts(next);
        provider.setFilter(undefined);
        provider.refresh();
        vscode.window.showInformationMessage(`已${mode}导入 ${parsed.length} 条快捷方式`);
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
}

export function deactivate() {}

class ShortcutTreeItem extends vscode.TreeItem {
  constructor(public readonly shortcut: ShortcutItem, public readonly index: number) {
    super(shortcut.label || `快捷方式 ${index + 1}`);
    const isMulti = !!(shortcut.commands && shortcut.commands.length);
    this.description = isMulti ? '多命令' : shortcut.type;
    if (isMulti) {
      const summary = shortcut.commands
        ?.map(s => `${s.type}:${s.command}`)
        .join(' -> ');
      this.tooltip = summary || '多命令';
      this.iconPath = new vscode.ThemeIcon('list-ordered');
    } else {
      this.tooltip = `${shortcut.type}: ${shortcut.command}`;
      this.iconPath = new vscode.ThemeIcon(shortcut.type === 'vscode' ? 'symbol-event' : 'terminal');
    }
    // 移除默认点击执行，改为通过悬停显示的内联按钮进行执行或编辑
    this.contextValue = 'shortcutItem';
  }
}

class ShortcutsProvider implements vscode.TreeDataProvider<ShortcutTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<ShortcutTreeItem | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;
  private filterText: string | undefined;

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
    const filtered = this.filterText
      ? shortcuts.filter(s => {
          const keyword = this.filterText!.toLowerCase();
          const labelHit = (s.label || '').toLowerCase().includes(keyword);
          if (labelHit) return true;
          if (s.commands && s.commands.length) {
            return s.commands.some(step => `${step.type}:${step.command}`.toLowerCase().includes(keyword));
          }
          const single = `${s.type}:${s.command}`;
          return (single || '').toLowerCase().includes(keyword);
        })
      : shortcuts;
    return Promise.resolve(filtered.map((s, i) => new ShortcutTreeItem(s, i)));
  }

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  setFilter(text?: string) {
    this.filterText = text?.trim() ? text.trim() : undefined;
    this.refresh();
  }
}

function getNonce() {
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let text = '';
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}

function openFormPanel(provider: ShortcutsProvider, mode: 'add' | 'edit', existing?: ShortcutItem, index?: number) {
  const panel = vscode.window.createWebviewPanel(
    'shortcutKey.form',
    mode === 'add' ? '新增快捷方式' : '编辑快捷方式',
    vscode.ViewColumn.Active,
    {
      enableScripts: true,
    }
  );

  const nonce = getNonce();
  panel.webview.html = getFormHtml(panel.webview, nonce, mode, existing);

  const disposables: vscode.Disposable[] = [];
  disposables.push(
    panel.webview.onDidReceiveMessage(async (msg) => {
      if (msg?.type === 'submit') {
        const data = msg.data as ShortcutItem;
        // 基础校验
        if (!data || typeof data.label !== 'string' || !data.label.trim()) {
          vscode.window.showErrorMessage('名称不能为空');
          return;
        }
        // 归一化数据结构
        let normalized: ShortcutItem | undefined;
        if (data.commands && Array.isArray(data.commands) && data.commands.length) {
          // 多命令（或单命令以数组形式提交）
          normalized = {
            label: data.label.trim(),
            commands: data.commands.map(s => ({
              type: s.type,
              command: s.command,
              args: s.args,
              useNewTerminal: s.useNewTerminal,
            }))
          };
        } else if (data.type && data.command) {
          // 兼容旧的单命令提交：归一化为多命令结构
          normalized = {
            label: data.label.trim(),
            commands: [{
              type: data.type,
              command: data.command,
              args: data.args,
              useNewTerminal: data.useNewTerminal,
            }]
          };
        } else {
          vscode.window.showErrorMessage('未配置命令，请完善表单后提交');
          return;
        }

        const list = getShortcuts();
        if (mode === 'add') {
          list.push(normalized);
        } else if (mode === 'edit' && typeof index === 'number') {
          list[index] = normalized;
        }
        await setShortcuts(list);
        provider.setFilter(undefined);
        provider.refresh();
        vscode.window.showInformationMessage(mode === 'add' ? '已新增快捷方式' : '已更新快捷方式');
        panel.dispose();
      } else if (msg?.type === 'choosePath') {
        const kind: 'file' | 'folder' = msg.kind;
        const forSingle: boolean = !!msg.forSingle;
        const stepIndex: number | undefined = msg.stepIndex;
        const files = await vscode.window.showOpenDialog({
          title: kind === 'file' ? '选择文件' : '选择文件夹',
          canSelectFiles: kind === 'file',
          canSelectFolders: kind === 'folder',
          canSelectMany: false,
        });
        if (files && files[0]) {
          const pathQuoted = quotePath(files[0].fsPath);
          panel.webview.postMessage({ type: 'pathSelected', path: pathQuoted, forSingle, stepIndex });
        }
      }
    })
  );

  panel.onDidDispose(() => {
    disposables.forEach(d => d.dispose());
  });
}

function getFormHtml(webview: vscode.Webview, nonce: string, mode: 'add' | 'edit', existing?: ShortcutItem) {
  // 将初始数据作为原生 JSON 注入，避免字符串转义导致无法回填
  const initialJson = existing ? JSON.stringify(existing).replace(/</g, '\\u003C') : 'null';
  const isEdit = mode === 'edit';
  return `<!DOCTYPE html>
  <html lang="zh-CN">
    <head>
      <meta charset="UTF-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} https:; script-src 'nonce-${nonce}'; style-src 'unsafe-inline';">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>${isEdit ? '编辑快捷方式' : '新增快捷方式'}</title>
      <style>
        body { font-family: var(--vscode-font-family); padding: 14px; color: var(--vscode-foreground); background: #ffffff; }
        .row { margin-bottom: 10px; }
        label { display: block; margin-bottom: 6px; font-weight: 500; }
        input[type=text], textarea, select { width: 100%; box-sizing: border-box; }
        .section { border: 1px solid var(--vscode-editorWidget-border); padding: 12px; margin-top: 12px; border-radius: 6px; background: var(--vscode-editor-background); }
        .step { border: 1px dashed var(--vscode-editorWidget-border); padding: 10px; margin-top: 8px; border-radius: 6px; background: var(--vscode-editorWidget-background); }
        .step .row { margin-bottom: 8px; }
        .actions { margin-top: 16px; }
        .inline { display: inline-block; margin-right: 8px; }
        button { padding: 4px 10px; }
      </style>
    </head>
    <body>
      <div class="row">
        <label>名称</label>
        <input id="label" type="text" placeholder="例如：构建项目" />
      </div>
      <div id="multiSection" class="section">
        <div class="row">
          <button id="addStep">添加步骤</button>
        </div>
        <div id="steps"></div>
      </div>

      <div class="actions">
        <button id="submit">提交</button>
      </div>

      <script nonce="${nonce}">
        const vscode = acquireVsCodeApi();
        let state = ${initialJson};

        const labelEl = document.getElementById('label');
        const multiSec = document.getElementById('multiSection');
        const stepsEl = document.getElementById('steps');

        function renderFromState() {
          if (!state) return;
          labelEl.value = state.label || '';
          stepsEl.innerHTML = '';
          if (state.commands && Array.isArray(state.commands)) {
            state.commands.forEach((s) => addStepRow(s.type, s.command, s.args, s.useNewTerminal));
          } else if (state.type && state.command) {
            // 兼容旧的单命令，回填为第一步
            addStepRow(state.type, state.command, state.args, state.useNewTerminal);
          }
        }

        function addStepRow(type='vscode', command='', args='', useNew=false) {
          const idx = stepsEl.children.length;
          const wrap = document.createElement('div');
          wrap.className = 'step';
          // 使用字符串拼接，避免在外层模板字符串中嵌套内层反引号导致 TS 解析错误
          wrap.innerHTML =
            '<div class="row">' +
              '<label>步骤 ' + (idx+1) + ' 类型</label>' +
              '<select class="step-type">' +
                '<option value="vscode"' + (type==='vscode'?' selected':'') + '>vscode</option>' +
                '<option value="shell"' + (type==='shell'?' selected':'') + '>shell</option>' +
              '</select>' +
            '</div>' +
            '<div class="row">' +
              '<label>步骤 ' + (idx+1) + ' 命令</label>' +
              '<input class="step-command" type="text" value="' + String(command).replace(/\"/g,'&quot;') + '" />' +
              '<div class="inline"><button class="pick-file">选择文件</button></div>' +
              '<div class="inline"><button class="pick-folder">选择文件夹</button></div>' +
            '</div>' +
            '<div class="row step-args-row" ' + (type==='vscode' ? '' : 'style="display:none;"') + '>' +
              '<label>参数（JSON 数组）</label>' +
              '<textarea class="step-args" rows="2">' + (Array.isArray(args)?JSON.stringify(args):'') + '</textarea>' +
            '</div>' +
            '<div class="row step-newterm-row" ' + (type==='shell' ? '' : 'style="display:none;"') + '>' +
              '<label><input type="checkbox" class="step-newterm"' + (useNew?' checked':'') + '> 在新终端中执行</label>' +
            '</div>' +
            '<div class="row"><button class="remove-step">删除该步骤</button></div>';
          stepsEl.appendChild(wrap);
          const typeSel = wrap.querySelector('.step-type');
          const argsRow = wrap.querySelector('.step-args-row');
          const newtermRow = wrap.querySelector('.step-newterm-row');
          typeSel.addEventListener('change', () => {
            const val = typeSel.value;
            argsRow.style.display = val==='vscode' ? 'block' : 'none';
            newtermRow.style.display = val==='shell' ? 'block' : 'none';
          });
          wrap.querySelector('.remove-step').addEventListener('click', () => {
            stepsEl.removeChild(wrap);
          });
          wrap.querySelector('.pick-file').addEventListener('click', () => {
            const pos = Array.from(stepsEl.children).indexOf(wrap);
            vscode.postMessage({ type: 'choosePath', kind: 'file', stepIndex: pos });
          });
          wrap.querySelector('.pick-folder').addEventListener('click', () => {
            const pos = Array.from(stepsEl.children).indexOf(wrap);
            vscode.postMessage({ type: 'choosePath', kind: 'folder', stepIndex: pos });
          });
        }

        document.getElementById('addStep').addEventListener('click', () => addStepRow());

        // 单命令模式已移除

        window.addEventListener('message', (e) => {
          const msg = e.data;
          if (msg && msg.type === 'pathSelected') {
            const p = msg.path || '';
            const i = msg.stepIndex;
            const wrap = stepsEl.children[i];
            if (wrap) {
              const input = wrap.querySelector('.step-command');
              const val = input.value || '';
              input.value = (val ? (val + ' ') : '') + p;
            }
          }
        });

        document.getElementById('submit').addEventListener('click', () => {
          const label = labelEl.value.trim();
          if (!label) { alert('名称不能为空'); return; }
          const arr = Array.from(stepsEl.children).map(wrap => {
            const type = (wrap.querySelector('.step-type')).value;
            const command = (wrap.querySelector('.step-command')).value.trim();
            const argsText = (wrap.querySelector('.step-args')).value.trim();
            const useNewTerminal = (wrap.querySelector('.step-newterm')).checked;
            let args = undefined;
            if (type === 'vscode' && argsText) { try { const parsed = JSON.parse(argsText); if (Array.isArray(parsed)) args = parsed; else throw new Error('必须是 JSON 数组'); } catch(e){ alert('参数解析失败：'+(e && e.message ? e.message : e)); throw e; } }
            if (!command) { throw new Error('存在未填写的命令'); }
            return { type, command, args, useNewTerminal };
          });
          if (!arr.length) { alert('请添加至少一个步骤'); return; }
          vscode.postMessage({ type: 'submit', data: { label, commands: arr } });
        });

        renderFromState();
      </script>
    </body>
  </html>`;
}

async function promptCreateShortcut(): Promise<ShortcutItem | undefined> {
  const label = await vscode.window.showInputBox({ title: '名称', placeHolder: '例如：打开终端' });
  if (!label) return;
  const isMulti = await vscode.window.showQuickPick(['否', '是'], { title: '是否为多命令快捷方式？', placeHolder: '选择后继续配置' });
  if (isMulti === '是') {
    const steps: ShortcutStep[] = [];
    while (true) {
      const type = await vscode.window.showQuickPick(['vscode', 'shell'], { title: `步骤 ${steps.length + 1} 类型` });
      if (!type) break;
      const command = await vscode.window.showInputBox({ title: `步骤 ${steps.length + 1} 命令`, placeHolder: type === 'vscode' ? 'VS Code 命令 ID' : 'Shell 命令（可使用 ${workspaceFolder}）' });
      if (!command) break;
      if (type === 'vscode') {
        const argsText = await vscode.window.showInputBox({ title: `步骤 ${steps.length + 1} 参数（可选）`, placeHolder: 'JSON 数组，如 ["arg1", 123]' });
        let args: any[] | undefined = undefined;
        if (argsText && argsText.trim()) {
          try {
            const parsed = JSON.parse(argsText);
            if (Array.isArray(parsed)) args = parsed; else throw new Error('必须是 JSON 数组');
          } catch (e: any) {
            vscode.window.showErrorMessage(`参数解析失败：${e.message ?? e}`);
            continue;
          }
        }
        steps.push({ type: 'vscode', command, args });
      } else {
        const insertPath = await vscode.window.showQuickPick(['不插入', '选择文件', '选择文件夹'], { title: `步骤 ${steps.length + 1} 路径插入（可选）` });
        let finalCmd = command;
        if (insertPath === '选择文件') {
          const file = await vscode.window.showOpenDialog({ title: '选择文件', canSelectFiles: true, canSelectFolders: false, canSelectMany: false });
          if (file && file[0]) {
            finalCmd = `${command} ${quotePath(file[0].fsPath)}`;
          }
        } else if (insertPath === '选择文件夹') {
          const folder = await vscode.window.showOpenDialog({ title: '选择文件夹', canSelectFiles: false, canSelectFolders: true, canSelectMany: false });
          if (folder && folder[0]) {
            finalCmd = `${command} ${quotePath(folder[0].fsPath)}`;
          }
        }
        const useNew = await vscode.window.showQuickPick(['否', '是'], { title: `步骤 ${steps.length + 1} 是否在新终端执行？` });
        const useNewTerminal = useNew === '是';
        steps.push({ type: 'shell', command: finalCmd, useNewTerminal });
      }
      const next = await vscode.window.showQuickPick(['继续添加', '完成'], { title: '添加更多步骤？' });
      if (next !== '继续添加') break;
    }
    if (!steps.length) return;
    return { label, commands: steps };
  } else {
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
          if (Array.isArray(parsed)) args = parsed; else throw new Error('必须是 JSON 数组');
        } catch (e: any) {
          vscode.window.showErrorMessage(`参数解析失败：${e.message ?? e}`);
          return;
        }
      }
      return { label, type: 'vscode', command, args };
    } else {
      const insertPath = await vscode.window.showQuickPick(['不插入', '选择文件', '选择文件夹'], { title: '路径插入（可选）' });
      let finalCmd = command;
      if (insertPath === '选择文件') {
        const file = await vscode.window.showOpenDialog({ title: '选择文件', canSelectFiles: true, canSelectFolders: false, canSelectMany: false });
        if (file && file[0]) {
          finalCmd = `${command} ${quotePath(file[0].fsPath)}`;
        }
      } else if (insertPath === '选择文件夹') {
        const folder = await vscode.window.showOpenDialog({ title: '选择文件夹', canSelectFiles: false, canSelectFolders: true, canSelectMany: false });
        if (folder && folder[0]) {
          finalCmd = `${command} ${quotePath(folder[0].fsPath)}`;
        }
      }
      const useNew = await vscode.window.showQuickPick(['否', '是'], { title: '在新终端中执行？', placeHolder: '默认否' });
      const useNewTerminal = useNew === '是';
      return { label, type: 'shell', command: finalCmd, useNewTerminal };
    }
  }
}

async function promptEditShortcut(orig: ShortcutItem): Promise<ShortcutItem | undefined> {
  const label = await vscode.window.showInputBox({ title: '名称', value: orig.label });
  if (!label) return;
  const isMulti = await vscode.window.showQuickPick(['保持当前', '改为多命令', '改为单命令'], { title: '编辑模式' });
  if (isMulti === '改为单命令') {
    const type = await vscode.window.showQuickPick(['vscode', 'shell'], { title: '类型' });
    if (!type) return;
    const command = await vscode.window.showInputBox({ title: '命令', value: orig.command || '' });
    if (!command) return;
    if (type === 'vscode') {
      const argsInit = orig.args ? JSON.stringify(orig.args) : '';
      const argsText = await vscode.window.showInputBox({ title: '参数（可选）', value: argsInit, placeHolder: 'JSON 数组，如 ["arg1", 123]' });
      let args: any[] | undefined = undefined;
      if (argsText && argsText.trim()) {
        try {
          const parsed = JSON.parse(argsText);
          if (Array.isArray(parsed)) args = parsed; else throw new Error('必须是 JSON 数组');
        } catch (e: any) {
          vscode.window.showErrorMessage(`参数解析失败：${e.message ?? e}`);
          return;
        }
      }
      return { label, type: 'vscode', command, args };
    } else {
      const insertPath = await vscode.window.showQuickPick(['不插入', '选择文件', '选择文件夹'], { title: '路径插入（可选）' });
      let finalCmd = command;
      if (insertPath === '选择文件') {
        const file = await vscode.window.showOpenDialog({ title: '选择文件', canSelectFiles: true, canSelectFolders: false, canSelectMany: false });
        if (file && file[0]) {
          finalCmd = `${command} ${quotePath(file[0].fsPath)}`;
        }
      } else if (insertPath === '选择文件夹') {
        const folder = await vscode.window.showOpenDialog({ title: '选择文件夹', canSelectFiles: false, canSelectFolders: true, canSelectMany: false });
        if (folder && folder[0]) {
          finalCmd = `${command} ${quotePath(folder[0].fsPath)}`;
        }
      }
      const useNewInit = orig.useNewTerminal ? '是' : '否';
      const useNew = await vscode.window.showQuickPick(['否', '是'], { title: '在新终端中执行？', placeHolder: '默认否' });
      const useNewTerminal = (useNew || useNewInit) === '是';
      return { label, type: 'shell', command: finalCmd, useNewTerminal };
    }
  } else {
    // 保持当前结构：统一使用向导式编辑，确保与新增一致
    if (orig.commands && orig.commands.length) {
      const steps: ShortcutStep[] = [];
      while (true) {
        const type = await vscode.window.showQuickPick(['vscode', 'shell'], { title: `步骤 ${steps.length + 1} 类型` });
        if (!type) break;
        const command = await vscode.window.showInputBox({ title: `步骤 ${steps.length + 1} 命令`, placeHolder: type === 'vscode' ? 'VS Code 命令 ID' : 'Shell 命令（可使用 ${workspaceFolder}）' });
        if (!command) break;
        if (type === 'vscode') {
          const argsText = await vscode.window.showInputBox({ title: `步骤 ${steps.length + 1} 参数（可选）`, placeHolder: 'JSON 数组，如 ["arg1", 123]' });
          let args: any[] | undefined = undefined;
          if (argsText && argsText.trim()) {
            try {
              const parsed = JSON.parse(argsText);
              if (Array.isArray(parsed)) args = parsed; else throw new Error('必须是 JSON 数组');
            } catch (e: any) {
              vscode.window.showErrorMessage(`参数解析失败：${e.message ?? e}`);
              continue;
            }
          }
          steps.push({ type: 'vscode', command, args });
        } else {
          const insertPath = await vscode.window.showQuickPick(['不插入', '选择文件', '选择文件夹'], { title: `步骤 ${steps.length + 1} 路径插入（可选）` });
          let finalCmd = command;
          if (insertPath === '选择文件') {
            const file = await vscode.window.showOpenDialog({ title: '选择文件', canSelectFiles: true, canSelectFolders: false, canSelectMany: false });
            if (file && file[0]) {
              finalCmd = `${command} ${quotePath(file[0].fsPath)}`;
            }
          } else if (insertPath === '选择文件夹') {
            const folder = await vscode.window.showOpenDialog({ title: '选择文件夹', canSelectFiles: false, canSelectFolders: true, canSelectMany: false });
            if (folder && folder[0]) {
              finalCmd = `${command} ${quotePath(folder[0].fsPath)}`;
            }
          }
          const useNew = await vscode.window.showQuickPick(['否', '是'], { title: `步骤 ${steps.length + 1} 是否在新终端执行？` });
          const useNewTerminal = useNew === '是';
          steps.push({ type: 'shell', command: finalCmd, useNewTerminal });
        }
        const next = await vscode.window.showQuickPick(['继续添加', '完成'], { title: '添加更多步骤？' });
        if (next !== '继续添加') break;
      }
      if (!steps.length) return;
      return { label, commands: steps };
    } else {
      const type = await vscode.window.showQuickPick(['vscode', 'shell'], { title: '类型', canPickMany: false, placeHolder: '', ignoreFocusOut: true });
      const finalType = type || orig.type;
      const command = await vscode.window.showInputBox({ title: '命令', value: orig.command });
      if (!command || !finalType) return;
      if (finalType === 'vscode') {
        const argsInit = orig.args ? JSON.stringify(orig.args) : '';
        const argsText = await vscode.window.showInputBox({ title: '参数（可选）', value: argsInit, placeHolder: 'JSON 数组，如 ["arg1", 123]' });
        let args: any[] | undefined = undefined;
        if (argsText && argsText.trim()) {
          try {
            const parsed = JSON.parse(argsText);
            if (Array.isArray(parsed)) args = parsed; else throw new Error('必须是 JSON 数组');
          } catch (e: any) {
            vscode.window.showErrorMessage(`参数解析失败：${e.message ?? e}`);
            return;
          }
        }
        return { label, type: 'vscode', command, args };
      } else {
        const insertPath = await vscode.window.showQuickPick(['不插入', '选择文件', '选择文件夹'], { title: '路径插入（可选）' });
        let finalCmd = command;
        if (insertPath === '选择文件') {
          const file = await vscode.window.showOpenDialog({ title: '选择文件', canSelectFiles: true, canSelectFolders: false, canSelectMany: false });
          if (file && file[0]) {
            finalCmd = `${command} ${quotePath(file[0].fsPath)}`;
          }
        } else if (insertPath === '选择文件夹') {
          const folder = await vscode.window.showOpenDialog({ title: '选择文件夹', canSelectFiles: false, canSelectFolders: true, canSelectMany: false });
          if (folder && folder[0]) {
            finalCmd = `${command} ${quotePath(folder[0].fsPath)}`;
          }
        }
        const useNewInit = orig.useNewTerminal ? '是' : '否';
        const useNew = await vscode.window.showQuickPick(['否', '是'], { title: '在新终端中执行？', placeHolder: '默认否', canPickMany: false });
        const useNewTerminal = (useNew || useNewInit) === '是';
        return { label, type: 'shell', command: finalCmd, useNewTerminal };
      }
    }
  }
}