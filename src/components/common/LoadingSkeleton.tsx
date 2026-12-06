import React from 'react';

export interface LoadingSkeletonProps {
  rows?: number;
  variant?: 'table' | 'cards' | 'kpi';
  className?: string;
}

const skStyle = (delayIndex: number): React.CSSProperties =>
  ({ '--i': delayIndex } as React.CSSProperties);

export const LoadingSkeleton: React.FC<LoadingSkeletonProps> = ({
  rows = 5,
  variant = 'table',
  className = ''
}) => {
  if (variant === 'kpi') {
    return (
      <div
        className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 ${className}`}
        aria-busy="true"
        aria-label="Memuat ringkasan metrik"
      >
        {Array.from({ length: Math.max(2, rows) }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white/88 backdrop-blur-md dark:backdrop-blur-none dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] rounded-2xl p-4 space-y-2.5"
          >
            <i className="mj-sk h-3 w-3/5" style={skStyle(idx)} />
            <i className="mj-sk h-6 w-2/5 rounded-lg" style={skStyle(idx + 1)} />
            <i className="mj-sk h-2.5 w-3/4" style={skStyle(idx + 2)} />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'cards') {
    return (
      <div
        className={`grid grid-cols-1 md:grid-cols-2 gap-3 ${className}`}
        aria-busy="true"
        aria-label="Memuat daftar kartu"
      >
        {Array.from({ length: rows }).map((_, idx) => (
          <div
            key={idx}
            className="bg-white/88 backdrop-blur-md dark:backdrop-blur-none dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] rounded-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-3">
              <i className="mj-sk h-4 w-32" style={skStyle(idx)} />
              <i className="mj-sk h-5 w-20 rounded-full" style={skStyle(idx + 1)} />
            </div>
            <i className="mj-sk h-3.5 w-3/4" style={skStyle(idx + 1)} />
            <div className="grid grid-cols-2 gap-2 pt-1">
              <i className="mj-sk h-3 w-full" style={skStyle(idx + 2)} />
              <i className="mj-sk h-3 w-full" style={skStyle(idx + 3)} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className={`mj-sk-tbl bg-white/88 backdrop-blur-md dark:backdrop-blur-none dark:bg-[#1E1238] border border-[var(--theme-border)] dark:border-[#35105E] rounded-2xl overflow-hidden ${className}`}
      aria-busy="true"
      aria-label="Memuat tabel data"
    >
      <div className="h-10 bg-[var(--theme-bg-secondary)] dark:bg-[#251545] border-b border-[var(--theme-border)] dark:border-[#35105E] px-4 flex items-center gap-4">
        <i className="mj-sk h-3 w-20" style={skStyle(0)} />
        <i className="mj-sk h-3 w-32" style={skStyle(1)} />
        <i className="mj-sk h-3 w-24 hidden sm:block" style={skStyle(2)} />
      </div>
      <div className="divide-y divide-[var(--theme-border)]/70 dark:divide-[#35105E]">
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="px-4 py-3.5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <i className="mj-sk h-3.5 w-20 sm:w-24 shrink-0" style={skStyle(idx)} />
              <i
                className="mj-sk h-3.5 flex-1 max-w-[180px]"
                style={skStyle(idx + 1)}
              />
            </div>
            <i className="mj-sk h-5 w-16 sm:w-20 rounded-full shrink-0" style={skStyle(idx + 2)} />
          </div>
        ))}
      </div>
    </div>
  );
};
