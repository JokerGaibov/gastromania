// Состояние загрузки /menu: каркас в тех же размерах, что и готовая
// страница, чтобы при появлении данных ничего не прыгало.
export default function MenuLoading() {
  return (
    <main className="bg-[#F5F0E8] min-h-dvh pb-24" aria-busy="true" aria-live="polite">
      <div className="h-[72px] border-b border-[#0A0A0A]/8" />
      <div className="max-w-screen-xl mx-auto px-8 lg:px-16 pt-16 lg:pt-20">
        <div className="mb-10">
          <div className="h-3 w-24 rounded bg-[#8C7355]/20 mb-4" />
          <div className="h-12 w-48 rounded bg-[#0A0A0A]/8 mb-5" />
          <div className="h-4 w-full max-w-md rounded bg-[#0A0A0A]/6" />
        </div>
        <div className="flex gap-2 mb-10 overflow-hidden">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-11 w-28 shrink-0 rounded-full bg-[#0A0A0A]/6" />
          ))}
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="rounded-[18px] border border-[#0A0A0A]/8 bg-white overflow-hidden animate-pulse">
              <div className="aspect-[4/3] bg-[#0A0A0A]/6" />
              <div className="p-5 space-y-3">
                <div className="h-4 w-2/3 rounded bg-[#0A0A0A]/8" />
                <div className="h-3 w-full rounded bg-[#0A0A0A]/6" />
                <div className="h-3 w-4/5 rounded bg-[#0A0A0A]/6" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
