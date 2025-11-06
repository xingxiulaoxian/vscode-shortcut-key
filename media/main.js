(function () {
  const vscode = acquireVsCodeApi();

  const logWrap = document.getElementById('log');

  const labelEl = document.getElementById('label');
  const stepsEl = document.getElementById('steps');
  const stepsHint = document.getElementById('stepsHint');
  const errorEl = document.getElementById('error');

  function renderFromState(state) {
    stepsEl.innerHTML = '';

    if (state && Array.isArray(state.commands) && state.commands.length > 0) {
      labelEl.value = state.label || '';
      state.commands.forEach((s) => addStepRow(s.type, s.command, s.args, s.useNewTerminal));
      return
    }

    addStepRow('vscode', '', [], false);
    updateStepsHint();
  }

  function addStepRow(type = 'vscode', command = '', args = '', useNew = false) {
    const idx = stepsEl.children.length;
    const wrap = document.createElement('div');
    wrap.className = 'step';
    wrap.innerHTML = `
      <div class="step-card">
        <div class="row">
          <label>类型</label>
          <select class="step-type">
            <option value="vscode" ${type === 'vscode' ? 'selected' : ''}>vscode</option>
            <option value="shell" ${type === 'shell' ? 'selected' : ''}>shell</option>
          </select>
        </div>

        <div class="row">
          <label>步骤 ${idx + 1} 命令</label>
          <input class="step-command" type="text" value="${String(command).replace(/\"/g, '&quot;')}" placeholder="请输入命令" />
          <div class="inline"><button class="pick-file">选择文件</button></div>
          <div class="inline"><button class="pick-folder">选择文件夹</button></div>
        </div>
        <div class="row step-args-row" ${type === 'vscode' ? '' : 'style="display:none;"'}>
          <label>参数（JSON 数组）</label>
          <textarea class="step-args" rows="2">${Array.isArray(args) ? JSON.stringify(args) : ''}</textarea>
          <div class="hint">示例：["arg1", 123]</div>
        </div>
        <div class="row step-newterm-row" ${type === 'shell' ? '' : 'style="display:none"'}>
          <label><input type="checkbox" class="step-newterm" ${useNew ? 'checked' : ''}> 在新终端中执行</label>
        </div>
        <div class="row">
          <button class="remove-step">删除该步骤</button>
        </div>
      </div>
    `;
    stepsEl.appendChild(wrap);

    const typeSel = wrap.querySelector('.step-type');
    const argsRow = wrap.querySelector('.step-args-row');
    const newtermRow = wrap.querySelector('.step-newterm-row');
    typeSel.addEventListener('change', () => {
      const val = typeSel.value;
      argsRow.style.display = val === 'vscode' ? 'block' : 'none';
      newtermRow.style.display = val === 'shell' ? 'block' : 'none';
    });
  }

  function updateStepsHint() {
    const count = stepsEl.children.length;
    stepsHint.textContent = count ? ('共 ' + count + ' 步') : '';
  }

  function bindEvent() {
    document.getElementById('addStep').addEventListener('click', () => {
      addStepRow();
      updateStepsHint();
    });

    document.getElementById('steps').addEventListener('click', (e) => {
      if (e.target.classList.contains('remove-step')) {
        e.target.parentElement.parentElement.parentElement.remove();
        updateStepsHint();
        return;
      }
      if (e.target.classList.contains('pick-file')) {
        const pos = Array.from(stepsEl.children).indexOf(wrap);
        vscode.postMessage({ type: 'choosePath', kind: 'file', stepIndex: pos });
      } else if (e.target.classList.contains('pick-folder')) {
        const pos = Array.from(stepsEl.children).indexOf(wrap);
        vscode.postMessage({ type: 'choosePath', kind: 'folder', stepIndex: pos });
      }
    });

    document.getElementById('submit').addEventListener('click', () => {
      const label = labelEl.value.trim();
      errorEl.textContent = '';
      if (!label) { errorEl.textContent = '名称不能为空'; return; }
      const arr = [];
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
          } catch (e) {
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
        return
      }

      if (msg.type === 'init') {
        logWrap.innerHTML = JSON.stringify(msg.content);
        renderFromState(msg.content);
      }
    });


  }

  bindEvent();

  vscode.postMessage({ type: 'ready' });
}());