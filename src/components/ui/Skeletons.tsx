export function CardSkeleton() {
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden animate-pulse">
      <div className="h-44 bg-slate-200 dark:bg-slate-800" />
      <div className="p-5 space-y-3">
        <div className="h-5 w-3/4 bg-slate-200 dark:bg-slate-800 rounded" />
        <div className="h-4 w-full bg-slate-100 dark:bg-slate-800/70 rounded" />
        <div className="h-4 w-2/3 bg-slate-100 dark:bg-slate-800/70 rounded" />
        <div className="pt-3 flex gap-3">
          <div className="h-10 flex-1 bg-slate-200 dark:bg-slate-800 rounded-xl" />
          <div className="h-10 w-24 bg-slate-100 dark:bg-slate-800/70 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="divide-y divide-slate-200 dark:divide-slate-800 animate-pulse">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-3.5">
          <div className="w-8 h-6 bg-slate-200 dark:bg-slate-800 rounded" />
          <div className="w-9 h-9 bg-slate-200 dark:bg-slate-800 rounded-full shrink-0" />
          <div className="h-4 flex-1 max-w-[200px] bg-slate-200 dark:bg-slate-800 rounded" />
          <div className="h-4 w-16 bg-slate-100 dark:bg-slate-800/70 rounded" />
          <div className="h-4 w-14 bg-slate-100 dark:bg-slate-800/70 rounded hidden sm:block" />
        </div>
      ))}
    </div>
  );
}
