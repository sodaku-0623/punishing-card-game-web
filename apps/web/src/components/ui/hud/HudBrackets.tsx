import React from 'react';

export interface HudBracketsProps {
  color?: 'steel' | 'white' | 'crimson' | 'teal';
  size?: 'sm' | 'md';
  interactive?: boolean;
  className?: string;
}

/**
 * V2.0 已彻底废除旧版四角 L 型战术框，保留空导出以保证兼容。
 */
export function HudBrackets(_props: HudBracketsProps) {
  void _props;
  return null;
}
