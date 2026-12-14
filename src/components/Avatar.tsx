import React from 'react';

export function Avatar({
  name,
  color = '#0f766e',
  size = 'md',
}: {
  name: string;
  color?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const initials = (name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const sizeClass =
    size === 'sm'
      ? 'h-8 w-8 text-xs'
      : size === 'lg'
        ? 'h-12 w-12 text-base'
        : 'h-10 w-10 text-sm';

  return (
    <div
      className={`${sizeClass} shrink-0 rounded-full flex items-center justify-center font-semibold text-white shadow-xs`}
      style={{ backgroundColor: color }}
      title={name}
    >
      {initials || '?'}
    </div>
  );
}
