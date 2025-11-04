import * as vscode from 'vscode';
import type { ShortcutItem } from './types';

export class ShortcutTreeItem extends vscode.TreeItem {
  constructor(public readonly shortcut: ShortcutItem, public readonly index: number) {
    super(shortcut.label || `快捷方式 ${index + 1}`);
    const isMulti = !!(shortcut.commands && shortcut.commands.length);
    if (isMulti) {
      const count = shortcut.commands!.length;
      const hasShell = shortcut.commands!.some(s => s.type === 'shell');
      const hasCode = shortcut.commands!.some(s => s.type === 'vscode');
      this.description = `多命令 (${count} 步)`;
      const summaryLines = shortcut.commands!.map((s, i) => `${i + 1}. ${s.type}: ${s.command}${s.type === 'shell' && s.useNewTerminal ? ' (新终端)' : ''}`);
      this.tooltip = summaryLines.join('\n');
      this.iconPath = new vscode.ThemeIcon(hasShell && hasCode ? 'list-ordered' : (hasShell ? 'terminal' : 'symbol-event'));
    } else {
      this.description = shortcut.type;
      this.tooltip = `${shortcut.type}: ${shortcut.command}`;
      this.iconPath = new vscode.ThemeIcon(shortcut.type === 'vscode' ? 'symbol-event' : 'terminal');
    }
    // 移除默认点击执行，改为通过悬停显示的内联按钮进行执行或编辑
    this.contextValue = 'shortcutItem';
  }
}

export class ShortcutsProvider implements vscode.TreeDataProvider<ShortcutTreeItem> {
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
    const { getShortcuts } = require('./utils') as typeof import('./utils');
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
    // 保持 index 为原始列表中的下标，避免在筛选时编辑/删除错位
    return Promise.resolve(filtered.map((s) => new ShortcutTreeItem(s, shortcuts.indexOf(s))));
  }

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  setFilter(text?: string) {
    this.filterText = text?.trim() ? text.trim() : undefined;
    this.refresh();
  }
}