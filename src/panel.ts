import * as vscode from 'vscode';
import { getNonce, quotePath, getShortcuts, setShortcuts, getLogChannel } from './utils';
import type { ShortcutItem } from './types';

export class WebViewPanel {
  private readonly _extensionUri: vscode.Uri;
  constructor(extensionUri: vscode.Uri) {
    this._extensionUri = extensionUri;
  }

  public openFormPanel(provider: any, mode: 'add' | 'edit', existing?: ShortcutItem, index?: number) {
    const panel = vscode.window.createWebviewPanel(
      'shortcutKey.form',
      mode === 'add' ? '新增快捷方式' : '编辑快捷方式',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        localResourceRoots: [vscode.Uri.joinPath(this._extensionUri, 'media')],
      }
    );

    const nonce = getNonce();
    // 编辑模式下，如果旧配置没有 label，则使用“快捷方式 N”作为默认名称，避免表单为空导致保存失败
    const initial = existing ? { ...existing, label: existing.label || `快捷方式 ${(index ?? 0) + 1}` } : undefined;
    panel.webview.html = this.getFormHtml(panel.webview, nonce, mode, initial);

    const disposables: vscode.Disposable[] = [];
    // disposables.push(
    //   panel.webview.onDidReceiveMessage(async (msg) => {
    //     const log = getLogChannel();
    //     if (msg?.type === 'submit') {
    //       log.appendLine('[Webview] 收到提交数据');
    //       log.appendLine(JSON.stringify(msg.data, null, 2));
    //       const data = msg.data as ShortcutItem;
    //       if (!data || typeof data.label !== 'string' || !data.label.trim()) {
    //         vscode.window.showErrorMessage('名称不能为空');
    //         return;
    //       }
    //       let normalized: ShortcutItem | undefined;
    //       if (data.commands && Array.isArray(data.commands) && data.commands.length) {
    //         normalized = {
    //           label: data.label.trim(),
    //           commands: data.commands.map(s => ({
    //             type: s.type,
    //             command: s.command,
    //             args: s.args,
    //             useNewTerminal: s.useNewTerminal,
    //           }))
    //         };
    //       } else if (data.type && data.command) {
    //         normalized = {
    //           label: data.label.trim(),
    //           commands: [{
    //             type: data.type,
    //             command: data.command,
    //             args: data.args,
    //             useNewTerminal: data.useNewTerminal,
    //           }]
    //         };
    //       } else {
    //         vscode.window.showErrorMessage('未配置命令，请完善表单后提交');
    //         return;
    //       }

    //       const list = getShortcuts();
    //       if (mode === 'add') {
    //         list.push(normalized);
    //       } else if (mode === 'edit' && typeof index === 'number') {
    //         list[index] = normalized;
    //       }
    //       await setShortcuts(list);
    //       provider.setFilter(undefined);
    //       provider.refresh();
    //       vscode.window.showInformationMessage(mode === 'add' ? '已新增快捷方式' : '已更新快捷方式');
    //       panel.dispose();
    //     } else if (msg?.type === 'ready') {
    //       log.appendLine('[Webview] 表单已加载，初始状态如下：');
    //       log.appendLine(JSON.stringify(msg.state ?? null, null, 2));
    //     } else if (msg?.type === 'choosePath') {
    //       const kind: 'file' | 'folder' = msg.kind;
    //       const stepIndex: number | undefined = msg.stepIndex;
    //       const files = await vscode.window.showOpenDialog({
    //         title: kind === 'file' ? '选择文件' : '选择文件夹',
    //         canSelectFiles: kind === 'file',
    //         canSelectFolders: kind === 'folder',
    //         canSelectMany: false,
    //       });
    //       if (files && files[0]) {
    //         const pathQuoted = quotePath(files[0].fsPath);
    //         panel.webview.postMessage({ type: 'pathSelected', path: pathQuoted, stepIndex });
    //       }
    //     }
    //   })
    // );

    panel.onDidDispose(() => {
      disposables.forEach(d => d.dispose());
    });
  }

  private getFormHtml(webview: vscode.Webview, nonce: string, mode: 'add' | 'edit', existing?: ShortcutItem) {
		const scriptPath = vscode.Uri.joinPath(this._extensionUri, 'media', 'main.js');
		const scriptUri = webview.asWebviewUri(scriptPath);

    const stylePath = vscode.Uri.joinPath(this._extensionUri, 'media', 'main.css');
		const stylesUri = webview.asWebviewUri(stylePath);


    const initialJson = existing ? JSON.stringify(existing).replace(/</g, '\\u003C') : 'null';
    const isEdit = mode === 'edit';

    return `<!DOCTYPE html>
    <html lang="zh-CN">
			<head>
				<meta charset="UTF-8">
				<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource} https:; script-src 'nonce-${nonce}';">
				<meta name="viewport" content="width=device-width, initial-scale=1.0">
				<link href="${stylesUri}" rel="stylesheet">
				<title>${isEdit ? '编辑' : '新增'}快捷方式</title>
			</head>
     
      <body>
        <div>
          http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} https:; script-src 'nonce-${nonce}'; style-src 'unsafe-inline';"
        <div>
        <div>${scriptPath}</div>
        <div>${scriptUri}</div>
        <div>${stylePath}</div>
        <div>${stylesUri}</div>
        <div class="row hint">提示：Shell 命令可使用 \${workspaceFolder} 代表当前工作区路径；VS Code 步骤的参数需为 JSON 数组。</div>
        <div class="row">
          <label>名称</label>
          <input id="label" type="text" placeholder="例如：构建项目" />
        </div>
        <div id="multiSection" class="section">
          <div class="row">
            <button id="addStep">添加步骤</button>
            <span class="hint" id="stepsHint"></span>
          </div>
          <div id="steps"></div>
        </div>

        <div class="actions">
          <button id="submit">提交</button>
          <div id="error" class="error"></div>
        </div>

        <script nonce="${nonce}" src="${scriptUri}"></script>
      </body>
    </html>`;
  }
}
