import * as vscode from 'vscode';
import { getOrCreateTerminal, getLogChannel } from './utils';
import type { ShortcutItem, ShortcutStep } from './types';

function normalize(item: ShortcutItem): ShortcutStep[] {
  if (item.commands && item.commands.length) return item.commands;
  if (item.type && item.command) {
    return [{ type: item.type, command: item.command, args: item.args, useNewTerminal: item.useNewTerminal }];
  }
  return [];
}

export async function executeShortcut(item: ShortcutItem) {
  if (!item) {
    vscode.window.showWarningMessage('未找到对应的快捷方式，请在设置中配置 shortcutKey.shortcuts');
    return;
  }
  const steps = normalize(item);
  if (!steps.length) {
    vscode.window.showErrorMessage('该快捷方式未配置命令，请编辑后重试');
    return;
  }
  const log = getLogChannel();
  const start = new Date();
  log.appendLine(`[${start.toLocaleString()}] 运行快捷方式: ${item.label || '(未命名)'}，共 ${steps.length} 步`);
  for (const step of steps) {
    if (step.type === 'vscode') {
      log.appendLine(`→ VS Code 命令: ${step.command}${step.args ? `，参数: ${JSON.stringify(step.args)}` : ''}`);
      try {
        await vscode.commands.executeCommand(step.command, ...(step.args ?? []));
        log.appendLine(`✔ 完成 VS Code 命令: ${step.command}`);
      } catch (err: any) {
        vscode.window.showErrorMessage(`执行 VS Code 命令失败: ${step.command} \n${err?.message ?? err}`);
        log.appendLine(`✖ 失败 VS Code 命令: ${step.command}，错误：${err?.message ?? err}`);
        return; // 中断后续命令
      }
    } else if (step.type === 'shell') {
      const term = step.useNewTerminal ? vscode.window.createTerminal({ name: 'ShortcutKey' }) : getOrCreateTerminal();
      term.show(true);
      const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
      const cmd = step.command.replace(/\$\{workspaceFolder\}/g, workspaceFolder);
      log.appendLine(`→ Shell 命令${step.useNewTerminal ? '（新终端）' : ''}: ${cmd}`);
      term.sendText(cmd, true);
    } else {
      vscode.window.showErrorMessage(`未知类型: ${(step as any).type}`);
      log.appendLine(`✖ 未知类型，跳过: ${(step as any).type}`);
    }
  }
  const end = new Date();
  log.appendLine(`[${end.toLocaleString()}] 完成: ${item.label || '(未命名)'}\n`);
}