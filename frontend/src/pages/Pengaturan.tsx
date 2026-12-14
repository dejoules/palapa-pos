import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiGet, apiPost, apiPut, errMsg } from "@/lib/api";
import { PageHeader } from "@/components/common";
import type { PengaturanCetak } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

export default function Pengaturan() {
  const qc = useQueryClient();
  const km = useQuery({ queryKey: ["kode-modal"], queryFn: () => apiGet<{ huruf: string }>("/pengaturan/kode-modal") });
  const ct = useQuery({ queryKey: ["cetak"], queryFn: () => apiGet<PengaturanCetak>("/pengaturan/cetak") });
  const [huruf, setHuruf] = useState("");
  const [c, setC] = useState<PengaturanCetak | null>(null);
  const [rek, setRek] = useState("");
  const [pin, setPin] = useState({ lama: "", baru: "" });
  const [dl, setDl] = useState(false);
  useEffect(() => { if (km.data) setHuruf(km.data.huruf); }, [km.data]);
  useEffect(() => { if (ct.data) { setC(ct.data); setRek(ct.data.rekening.map((r) => `${r.bank} | ${r.nama} | ${r.nomor}`).join("\n")); } }, [ct.data]);

  const saveKm = useMutation({ mutationFn: () => apiPut("/pengaturan/kode-modal", { huruf }), onSuccess: () => { toast.success("Kode modal disimpan (unit lama tidak berubah)"); qc.invalidateQueries({ queryKey: ["kode-modal"] }); }, onError: (e) => toast.error(errMsg(e)) });
  const saveCt = useMutation({
    mutationFn: () => apiPut("/pengaturan/cetak", { ...c, rekening: rek.split("\n").filter((l) => l.trim()).map((l) => { const [bank, nama, nomor] = l.split("|").map((x) => x.trim()); return { bank, nama: nama ?? "", nomor: nomor ?? "" }; }) }),
    onSuccess: () => { toast.success("Template cetak disimpan"); qc.invalidateQueries({ queryKey: ["cetak"] }); }, onError: (e) => toast.error(errMsg(e)),
  });
  const savePin = useMutation({ mutationFn: () => apiPost("/pengaturan/pin", { pin_lama: pin.lama, pin_baru: pin.baru }), onSuccess: () => { toast.success("PIN Owner diubah"); setPin({ lama: "", baru: "" }); }, onError: (e) => toast.error(errMsg(e)) });

  const onLogo = (file: File | undefined) => {
    if (!file || !c) return;
    if (file.size > 500_000) return toast.error("Logo maks 500KB");
    const r = new FileReader();
    r.onload = () => setC({ ...c, logo_data_url: String(r.result) });
    r.readAsDataURL(file);
  };

  return (
    <div>
      <PageHeader title="Pengaturan" desc="Khusus Owner" />
      <div className="grid gap-5 xl:grid-cols-2">
        <section className="space-y-3 rounded-lg border bg-card p-4">
          <h2 className="font-semibold">Pengaturan Kode Modal</h2>
          <p className="text-xs text-muted-foreground">10 huruf berbeda untuk digit 1–0. Kode modal unit terkunci saat unit masuk.</p>
          <div className="grid grid-cols-10 gap-1">
            {DIGITS.map((d, i) => (
              <div key={d} className="text-center">
                <div className="text-xs text-muted-foreground">{d}</div>
                <Input maxLength={1} value={huruf[i] ?? ""} onChange={(e) => { const ch = e.target.value.toUpperCase().replace(/[^A-Z]/g, ""); const arr = huruf.padEnd(10, " ").split(""); arr[i] = ch || " "; setHuruf(arr.join("").trimEnd()); }}
                  className="h-10 px-0 text-center font-mono text-lg" data-testid={`kode-modal-${d}`} />
              </div>
            ))}
          </div>
          <Button onClick={() => saveKm.mutate()} disabled={huruf.length !== 10 || saveKm.isPending} data-testid="kode-modal-save">Simpan Kode Modal</Button>

          <h2 className="pt-4 font-semibold">Ubah PIN Owner</h2>
          <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
            <Input type="password" inputMode="numeric" maxLength={6} placeholder="PIN lama" value={pin.lama} onChange={(e) => setPin({ ...pin, lama: e.target.value.replace(/\D/g, "") })} data-testid="pin-lama" />
            <Input type="password" inputMode="numeric" maxLength={6} placeholder="PIN baru" value={pin.baru} onChange={(e) => setPin({ ...pin, baru: e.target.value.replace(/\D/g, "") })} data-testid="pin-baru" />
            <Button disabled={pin.lama.length !== 6 || pin.baru.length !== 6 || savePin.isPending} onClick={() => savePin.mutate()} data-testid="pin-save">Ubah</Button>
          </div>
        </section>
        {c && (
          <section className="space-y-3 rounded-lg border bg-card p-4">
            <h2 className="font-semibold">Template Cetak & Logo Toko</h2>
            <div className="flex items-center gap-3">
              {c.logo_data_url ? <img src={c.logo_data_url} alt="Logo toko" className="h-14 rounded border object-contain p-1" data-testid="logo-preview" /> : <div className="grid h-14 w-28 place-items-center rounded border text-xs text-muted-foreground">Logo teks</div>}
              <Input type="file" accept="image/*" onChange={(e) => onLogo(e.target.files?.[0])} className="max-w-xs" data-testid="logo-upload" />
              {c.logo_data_url && <Button size="sm" variant="ghost" onClick={() => setC({ ...c, logo_data_url: "" })}>Hapus</Button>}
            </div>
            <div className="space-y-1"><Label>Nama toko (kop)</Label><Input value={c.nama_toko} onChange={(e) => setC({ ...c, nama_toko: e.target.value })} data-testid="cetak-nama-toko" /></div>
            <div className="space-y-1"><Label>Kalimat perhatian Nota Besar</Label><Textarea rows={3} value={c.perhatian_nota_besar ?? ""} onChange={(e) => setC({ ...c, perhatian_nota_besar: e.target.value })} data-testid="cetak-perhatian-besar" /></div>
            <div className="space-y-1"><Label>Kalimat perhatian Nota Kecil</Label><Textarea rows={2} value={c.perhatian_nota_kecil ?? ""} onChange={(e) => setC({ ...c, perhatian_nota_kecil: e.target.value })} data-testid="cetak-perhatian-kecil" /></div>
            <div className="space-y-1"><Label>Catatan invoice (1 baris = 1 poin)</Label><Textarea rows={4} value={c.catatan_invoice ?? ""} onChange={(e) => setC({ ...c, catatan_invoice: e.target.value })} data-testid="cetak-catatan-invoice" /></div>
            <div className="space-y-1"><Label>Rekening tujuan transfer (Bank | Nama | Nomor per baris)</Label><Textarea rows={3} value={rek} onChange={(e) => setRek(e.target.value)} className="font-mono text-xs" data-testid="cetak-rekening" /></div>
            <Button onClick={() => saveCt.mutate()} disabled={saveCt.isPending} data-testid="cetak-save">Simpan Template</Button>
          </section>
        )}
      </div>
    </div>
  );
}
