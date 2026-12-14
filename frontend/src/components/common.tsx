import { cn } from "@/lib/utils";

export function Logo({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)} data-testid="brand-logo">
      <div className="flex gap-1" aria-hidden>
        <span className="size-2.5 rounded-full bg-red-500" />
        <span className="size-2.5 rounded-full bg-amber-400" />
        <span className="size-2.5 rounded-full bg-sky-500" />
      </div>
      <div className="leading-tight">
        <div className="text-sm font-bold tracking-wide">PALAPA</div>
        {!compact && <div className="text-[10px] font-medium tracking-[0.18em] text-muted-foreground">ELEKTRONIK SALATIGA</div>}
      </div>
    </div>
  );
}

const STATUS_STYLE: Record<string, string> = {
  Ready: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  "Di Gudang / Belum Siap Jual": "bg-sky-50 text-sky-800 ring-sky-200",
  "Booked / DP": "bg-amber-50 text-amber-800 ring-amber-200",
  Terjual: "bg-slate-100 text-slate-700 ring-slate-200",
  "Retur - Service": "bg-rose-50 text-rose-800 ring-rose-200",
  "Retur - Potong Nota": "bg-rose-50 text-rose-800 ring-rose-200",
  "Dalam Pengambilan": "bg-violet-50 text-violet-800 ring-violet-200",
  Dialokasikan: "bg-sky-50 text-sky-800 ring-sky-200",
  "Diterima Sebagian": "bg-amber-50 text-amber-800 ring-amber-200",
  Selesai: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  Diterima: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  Dibatalkan: "bg-slate-100 text-slate-600 ring-slate-200",
  Lunas: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  PAS: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  SELISIH: "bg-rose-50 text-rose-800 ring-rose-200",
  ANTAR: "bg-amber-50 text-amber-800 ring-amber-200",
  BS: "bg-slate-100 text-slate-700 ring-slate-200",
  Unit: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  Qty: "bg-sky-50 text-sky-800 ring-sky-200",
  "Tidak Dilacak": "bg-slate-100 text-slate-700 ring-slate-200",
  Jasa: "bg-violet-50 text-violet-800 ring-violet-200",
};

export function Pill({ children, tone, className, testId }: { children: React.ReactNode; tone?: string; className?: string; testId?: string }) {
  const key = tone ?? String(children);
  return (
    <span data-testid={testId} className={cn("inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
      STATUS_STYLE[key] ?? "bg-slate-100 text-slate-700 ring-slate-200", className)}>
      {children}
    </span>
  );
}

export function PageHeader({ title, desc, children }: { title: string; desc?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight" data-testid="page-title">{title}</h1>
        {desc && <p className="mt-1 text-sm text-muted-foreground">{desc}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

export function Stat({ label, value, tone, testId }: { label: string; value: React.ReactNode; tone?: "pos" | "neg"; testId?: string }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div data-testid={testId} className={cn("tnum mt-1 text-lg font-semibold", tone === "neg" && "text-destructive", tone === "pos" && "text-primary")}>{value}</div>
    </div>
  );
}
