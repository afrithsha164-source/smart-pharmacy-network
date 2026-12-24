import { useState } from "react";
import { Info, X } from "lucide-react";

export function DemoBanner() {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  return (
    <div className="border-b border-slate-200 bg-[#0B2D5B] px-4 py-1.5 text-[11px] text-slate-200">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
        <div className="flex flex-1 items-center justify-center gap-2 text-center">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#10B981]/20 px-2 py-0.5 font-semibold text-[#10B981]">
            <Info className="h-3 w-3" />
            MedVox
          </span>
          <span className="truncate sm:whitespace-normal">
            Your Local Pharmacy, Always Near You. Pre-seeded sample data + live OpenStreetMap radar.
          </span>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss notice"
          className="rounded-md p-1 text-slate-300 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
