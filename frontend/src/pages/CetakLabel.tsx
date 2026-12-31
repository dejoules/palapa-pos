import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import JsBarcode from "jsbarcode";
import { Toaster, toast } from "sonner";
import { Printer } from "lucide-react";
import { apiPost, errMsg } from "@/lib/api";
import { emitStokSync } from "@/lib/hooks";
import { usePinRetry } from "@/components/PinDialog";
import { rupiah } from "@/lib/format";
import type { LabelRow } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function Barcode128({ value }: { value: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (ref.current) JsBarcode(ref.current, value, { format: "CODE128", displayValue: false, height: 34, width: 1.1, margin: 0 });
  }, [value]);
  return <svg ref={ref} className="h-[34px] w-full" />;
}

export default function CetakLabel() {
  const [sp] = useSearchParams();
  const ids = (sp.get("ids") ?? "").split(",").filter(Boolean);
  const withPin = usePinRetry();
  const [labels, setLabels] = useState<LabelRow[]>([]);
  const [temp, setTemp] = useState("DISPLAY");
  const [tempCount, setTempCount] = useState(1);
  const [tempMode, setTempMode] = useState(ids.length === 0);

  const m = useMutation({
    mutationFn: () => withPin((pin, alasan) => apiPost<LabelRow[]>("/stok/label", { ids, owner_pin: pin, alasan }), { needAlasan: true }),
    onSuccess: (r) => { if (r) { setLabels(r); emitStokSync("labels-printed", r.map((x) => x.id)); setTimeout(() => window.print(), 300); } },
    onError: (e) => toast.error(errMsg(e)),
  });

  return (
    <div className="min-h-screen bg-white p-4 text-black">
      <style>{`@media print { @page { size: 50mm 30mm; margin: 0; } .label { page-break-after: always; border: none !important; } }`}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2 rounded-lg border p-3">
        <Button variant={!tempMode ? "default" : "outline"} size="sm" onClick={() => setTempMode(false)} disabled={!ids.length} data-testid="label-mode-permanen">Label Utama Permanen ({ids.length})</Button>
        <Button variant={tempMode ? "default" : "outline"} size="sm" onClick={() => setTempMode(true)} data-testid="label-mode-sementara">Label Tambahan Sementara</Button>
        {!tempMode ? (
          <Button size="sm" onClick={() => m.mutate()} disabled={m.isPending || !ids.length} data-testid="label-print-button"><Printer className="size-4" /> Proses & Cetak</Button>
        ) : (
          <>
            <Input value={temp} onChange={(e) => setTemp(e.target.value)} className="h-8 w-64" placeholder='DISPLAY / BOOKED - Nama' data-testid="label-temp-text" />
            <Input type="number" min={1} value={tempCount} onChange={(e) => setTempCount(Number(e.target.value) || 1)} className="h-8 w-20" data-testid="label-temp-count" />
            <Button size="sm" onClick={() => window.print()} data-testid="label-temp-print"><Printer className="size-4" /> Cetak</Button>
          </>
        )}
        <span className="text-xs text-muted-foreground">Ukuran stiker 50×30 mm. Reprint label permanen wajib alasan + PIN Owner.</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {!tempMode && labels.map((l) => (
          <div key={l.id} className="label flex h-[30mm] w-[50mm] flex-col justify-between border border-dashed p-[1.5mm]" data-testid={`label-${l.no_stok}`}>
            <div className="truncate text-[8pt] font-bold leading-tight">{l.merk_nama} {l.seri_barang} {l.warna}</div>
            <Barcode128 value={l.no_stok} />
            <div className="font-mono text-[6.5pt] leading-tight">{l.no_stok}</div>
            <div className="flex justify-between font-mono text-[7pt] font-bold"><span>{l.supplier_kode}</span><span>{(l as LabelRow & { kode_modal_pl_cetak?: string | null }).kode_modal_pl_cetak ? `${l.kode_modal_unit}/${(l as LabelRow & { kode_modal_pl_cetak?: string | null }).kode_modal_pl_cetak}` : l.kode_modal_unit}</span>{l.harga_jual ? <span>{rupiah(l.harga_jual)}</span> : null}</div>
          </div>
        ))}
        {tempMode && Array.from({ length: tempCount }).map((_, i) => (
          <div key={i} className="label grid h-[30mm] w-[50mm] place-items-center border border-dashed p-[2mm] text-center text-[13pt] font-extrabold uppercase" data-testid="label-temp">{temp}</div>
        ))}
      </div>
      <Toaster richColors />
    </div>
  );
}
