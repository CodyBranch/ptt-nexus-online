/** Shown the moment a record set is picked, while the server reads its records. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="animate-pulse">
        <div className="h-7 w-72 rounded bg-gray-800 mb-3" />
        <div className="h-3 w-96 max-w-full rounded bg-gray-800 mb-2" />
        <div className="h-3 w-64 rounded bg-gray-800 mb-6" />
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="flex items-center gap-4 px-4 py-3 border-b border-gray-800/60 last:border-0">
              <div className="h-3 w-24 rounded bg-gray-800" />
              <div className="h-3 w-16 rounded bg-gray-800" />
              <div className="h-3 rounded bg-gray-800" style={{ width: `${20 + ((i * 37) % 30)}%` }} />
            </div>
          ))}
        </div>
      </div>
      <p className="text-sm text-gray-500 mt-3">Loading the record set…</p>
    </div>
  );
}
