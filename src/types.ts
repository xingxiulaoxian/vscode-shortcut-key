import type * as vscode from 'vscode';

export type ShortcutStep = {
  type: 'vscode' | 'shell';
  command: string;
  args?: any[];
  useNewTerminal?: boolean;
};

export type ShortcutItem = {
  label: string;
  // 兼容旧配置的单命令字段（运行时将统一归一化为 commands 数组）
  type?: 'vscode' | 'shell';
  command?: string;
  args?: any[];
  useNewTerminal?: boolean;
  // 多命令序列
  commands?: ShortcutStep[];
};