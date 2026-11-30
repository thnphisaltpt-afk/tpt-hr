export function Spinner({ size = 18, label }: { size?: number; label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2">
      <svg width={size} height={size} viewBox="0 0 24 24" className="animate-spin" aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
        <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      {label ? <span>{label}</span> : <span className="sr-only">กำลังโหลด</span>}
    </span>
  );
}

/** Route-level loading state (used by loading.tsx): a skeleton of the page header, filters and table rows. */
export function PageLoading() {
  return (
    <div role="status" aria-label="กำลังโหลดข้อมูล" className="animate-enter">
      <span className="sr-only">กำลังโหลดข้อมูล…</span>
      <div className="mb-6 flex items-center gap-3.5">
        <div className="skeleton h-11 w-11 rounded-lg" />
        <div className="space-y-2">
          <div className="skeleton h-6 w-56" />
          <div className="skeleton h-3.5 w-80 max-w-[60vw]" />
        </div>
      </div>
      <div className="mb-4 h-px bg-line" />
      <div className="card mb-4 grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-2">
            <div className="skeleton h-3 w-20" />
            <div className="skeleton h-10 w-full" />
          </div>
        ))}
      </div>
      <div className="card overflow-hidden">
        <div className="h-11 border-b border-line bg-surface" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex items-center gap-4 border-b border-line/70 px-5 py-3.5 last:border-0">
            <div className="skeleton h-9 w-9 rounded-md" />
            <div className="skeleton h-3.5 w-28" />
            <div className="skeleton h-3.5 flex-1" />
            <div className="skeleton hidden h-3.5 w-24 sm:block" />
            <div className="skeleton h-5 w-20 rounded-md" />
          </div>
        ))}
      </div>
    </div>
  );
}
