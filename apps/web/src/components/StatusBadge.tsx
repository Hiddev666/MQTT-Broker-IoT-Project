import type { ReactNode } from 'react';
import type { BadgeTone } from '../lib/status.ts';

interface StatusBadgeProps {
  tone: BadgeTone;
  children: ReactNode;
  title?: string;
}

export function StatusBadge({ tone, children, title }: StatusBadgeProps) {
  return (
    <span className={`badge badge-${tone}`} title={title}>
      {children}
    </span>
  );
}
