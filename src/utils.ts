import * as vscode from 'vscode';
import type { ShortcutItem } from './types';

export function getShortcuts(): ShortcutItem[] {
  const cfg = vscode.workspace.getConfiguration('shortcutKey');
  const items = cfg.get<ShortcutItem[]>('shortcuts', []);
  return items;
}

export async function setShortcuts(items: ShortcutItem[]) {
  const cfg = vscode.workspace.getConfiguration('shortcutKey');
  await cfg.update('shortcuts', items, vscode.ConfigurationTarget.Workspace);
}

export function getOrCreateTerminal(name = 'ShortcutKey'): vscode.Terminal {
  const existing = vscode.window.terminals.find(t => t.name === name);
  if (existing) return existing;
  return vscode.window.createTerminal({ name });
}

export function quotePath(p: string): string {
  if (!p) return p;
  if (p.startsWith('"') && p.endsWith('"')) return p;
  return `"${p}"`;
}

export function getNonce() {
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let text = '';
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}

let _logChannel: vscode.OutputChannel | undefined;
export function getLogChannel(): vscode.OutputChannel {
  if (!_logChannel) {
    _logChannel = vscode.window.createOutputChannel('ShortcutKey');
  }
  return _logChannel;
}