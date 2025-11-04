import * as vscode from 'vscode';
import { getNonce, quotePath, getShortcuts, setShortcuts } from './utils';
import type { ShortcutItem } from './types';

export function openFormPanel(provider: any, mode: 'add' | 'edit', existing?: ShortcutItem, index?: number) {
  const panel = vscode.window.createWebviewPanel(
    'shortcutKey.form',
    mode === 'add' ? '新增快捷方式' : '编辑快捷方式',
    vscode.ViewColumn.Active,
    {
      enableScripts: true,
    }
  );

  const nonce = getNonce();
  // 编辑模式下，如果旧配置没有 label，则使用“快捷方式 N”作为默认名称，避免表单为空导致保存失败
  const initial = existing ? { ...existing, label: existing.label || `快捷方式 ${(index ?? 0) + 1}` } : undefined;
  panel.webview.html = getFormHtml(panel.webview, nonce, mode, initial);

  const disposables: vscode.Disposable[] = [];
  disposables.push(
    panel.webview.onDidReceiveMessage(async (msg) => {
      if (msg?.type === 'submit') {
        const data = msg.data as ShortcutItem;
        if (!data || typeof data.label !== 'string' || !data.label.trim()) {
          vscode.window.showErrorMessage('名称不能为空');
          return;
        }
        let normalized: ShortcutItem | undefined;
        if (data.commands && Array.isArray(data.commands) && data.commands.length) {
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
        const stepIndex: number | undefined = msg.stepIndex;
        const files = await vscode.window.showOpenDialog({
          title: kind === 'file' ? '选择文件' : '选择文件夹',
          canSelectFiles: kind === 'file',
          canSelectFolders: kind === 'folder',
          canSelectMany: false,
        });
        if (files && files[0]) {
          const pathQuoted = quotePath(files[0].fsPath);
          panel.webview.postMessage({ type: 'pathSelected', path: pathQuoted, stepIndex });
        }
      }
    })
  );

  panel.onDidDispose(() => {
    disposables.forEach(d => d.dispose());
  });
}

export function getFormHtml(webview: vscode.Webview, nonce: string, mode: 'add' | 'edit', existing?: ShortcutItem) {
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
        body { font-family: var(--vscode-font-family); padding: 14px; color: var(--vscode-foreground); background: var(--vscode-editor-background); }
        .row { margin-bottom: 10px; }
        label { display: block; margin-bottom: 6px; font-weight: 500; }
        input[type=text], textarea, select { width: 100%; box-sizing: border-box; }
        .section { border: 1px solid var(--vscode-editorWidget-border); padding: 12px; margin-top: 12px; border-radius: 6px; background: var(--vscode-editorWidget-background); }
        .step { border: 1px dashed var(--vscode-editorWidget-border); padding: 10px; margin-top: 8px; border-radius: 6px; background: var(--vscode-editorWidget-background); }
        .step .row { margin-bottom: 8px; }
        .actions { margin-top: 16px; }
        .inline { display: inline-block; margin-right: 8px; }
        button { padding: 4px 10px; }
        .hint { color: var(--vscode-descriptionForeground); font-size: 12px; }
        .error { color: var(--vscode-errorForeground); margin-top: 8px; }
      </style>
    </head>
    <body>
      <div class="row hint">提示：Shell 命令可使用 ${'${workspaceFolder}'} 代表当前工作区路径；VS Code 步骤的参数需为 JSON 数组。</div>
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

      <script nonce="${nonce}">
        const vscode = acquireVsCodeApi();
        let state = ${initialJson};

        const labelEl = document.getElementById('label');
        const stepsEl = document.getElementById('steps');
        const stepsHint = document.getElementById('stepsHint');
        const errorEl = document.getElementById('error');

        function renderFromState() {
          stepsEl.innerHTML = '';
          if (!state) {
            // 新增模式：默认提供一个空步骤，提升可用性
            addStepRow('vscode', '', [], false);
            updateStepsHint();
            return;
          }
          labelEl.value = state.label || '';
          if (Array.isArray(state.commands) && state.commands.length > 0) {
            state.commands.forEach((s) => addStepRow(s.type, s.command, s.args, s.useNewTerminal));
          } else if (state.type && state.command) {
            addStepRow(state.type, state.command, state.args, state.useNewTerminal);
          } else {
            // 兼容异常结构：至少提供一个步骤
            addStepRow('vscode', '', [], false);
          }
          updateStepsHint();
        }

        function addStepRow(type='vscode', command='', args='', useNew=false) {
          const idx = stepsEl.children.length;
          const wrap = document.createElement('div');
          wrap.className = 'step';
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
              '<input class="step-command" type="text" value="' + String(command).replace(/\"/g,'&quot;') + '" placeholder="命令字符串（Shell 可使用 ' + ${'${workspaceFolder}'} + '）" />' +
              '<div class="inline"><button class="pick-file">选择文件</button></div>' +
              '<div class="inline"><button class="pick-folder">选择文件夹</button></div>' +
            '</div>' +
            '<div class="row step-args-row" ' + (type==='vscode' ? '' : 'style="display:none;"') + '>' +
              '<label>参数（JSON 数组）</label>' +
              '<textarea class="step-args" rows="2">' + (Array.isArray(args)?JSON.stringify(args):'') + '</textarea>' +
              '<div class="hint">示例：["arg1", 123]</div>' +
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
            updateStepsHint();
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

        document.getElementById('addStep').addEventListener('click', () => { addStepRow(); updateStepsHint(); });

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
          errorEl.textContent = '';
          if (!label) { errorEl.textContent = '名称不能为空'; return; }
          const arr: any[] = [];
          for (const wrap of Array.from(stepsEl.children)) {
            const type = (wrap.querySelector('.step-type')).value;
            const command = (wrap.querySelector('.step-command')).value.trim();
            const argsText = (wrap.querySelector('.step-args')).value.trim();
            const useNewTerminal = (wrap.querySelector('.step-newterm')).checked;
            let args = undefined;
            if (type === 'vscode' && argsText) {
              try {
                const parsed = JSON.parse(argsText);
                if (Array.isArray(parsed)) args = parsed; else { errorEl.textContent = '参数解析失败：必须是 JSON 数组'; return; }
              } catch(e) {
                errorEl.textContent = '参数解析失败：' + (e && e.message ? e.message : e);
                return;
              }
            }
            if (!command) { errorEl.textContent = '存在未填写的命令'; return; }
            arr.push({ type, command, args, useNewTerminal });
          }
          if (!arr.length) { errorEl.textContent = '请添加至少一个步骤'; return; }
          vscode.postMessage({ type: 'submit', data: { label, commands: arr } });
        });

        function updateStepsHint() {
          const count = stepsEl.children.length;
          stepsHint.textContent = count ? ('共 ' + count + ' 步') : '';
        }

        renderFromState();
      </script>
    </body>
  </html>`;
}