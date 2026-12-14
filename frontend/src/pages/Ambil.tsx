import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Lock, PackageCheck, Plus, XCircle } from "lucide-react";
import { apiGet, apiPost, errMsg, qs } from "@/lib/api";
import { useCabang } from "@/lib/session";
import { openPrint, useMaster } from "@/lib/hooks";
import { PageHeader, Pill } from "@/components/common";
import { newUuid, tglWIB } from "@/lib/format";
import type { Ambil as AmbilDoc, AmbilTerimaResp, KandidatResp, Tipe } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface DraftUnit { id: string; no_stok: string; nama: string; gudang: string; booked: boolean }
interface DraftQty { id: string; nama: string; gudang: string; qty: number; max: number }

function DocCard({ d }: { d: AmbilDoc }) {
  const qc = useQueryClient();
  const [cek, setCek] = useState<string[]>([]);
  const open = d.items.filter((i) => i.status === "Dialokasikan");
  const groups = d.items.reduce<Record<string, typeof d.items>>((acc, i) => { const g = i.gudang?.nama_lokasi ?? "-"; (acc[g] ??= []).push(i); return acc; }, {});
  const act = useMutation({
    mutationFn: (mode: "terima" | "batal") => apiPost<AmbilTerimaResp>(`/ambil/${d.id}/terima`, mode === "terima" ? { terima_ids: cek } : { batal_ids: cek }),
    onSuccess: (r, mode) => {
      toast.success(`${d.no_dokumen}: ${r.status}`);
      setCek([]);
      qc.invalidateQueries({ queryKey: ["ambil"] });
      qc.invalidateQueries({ queryKey: ["stok"] });
      if (mode === "terima") {
        const perm = r.labels.filter((l) => !l.booked && l.status_cetak !== "Sudah Dicetak").map((l) => l.id);
        if (perm.length) openPrint(`/cetak/label?ids=${perm.join(",")}`);
        r.labels.filter((l) => l.booked).forEach((l) => toast.info(`Pasang label sementara "BOOKED - ${l.booked_nama ?? ""}" untuk ${l.no_stok}`));
      }
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <div className="rounded-lg border bg-card" data-testid={`ambil-doc-${d.no_dokumen}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div>
          <div className="font-mono text-sm font-semibold">{d.no_dokumen}</div>
          <div className="text-xs text-muted-foreground">{d.jenis} · {tglWIB(d.created_at, true)} · {d.dibuat_nama}</div>
        </div>
        <Pill testId={`ambil-status-${d.no_dokumen}`}>{d.status}</Pill>
      </div>
      <div className="divide-y">
        {Object.entries(groups).map(([g, items]) => (
          <div key={g} className="px-4 py-2">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g}</div>
            {items.map((i) => (
              <label key={i.id} className="flex items-center gap-3 py-1.5 text-sm">
                <Checkbox disabled={i.status !== "Dialokasikan"} checked={cek.includes(i.id)} onCheckedChange={() => setCek((c) => (c.includes(i.id) ? c.filter((x) => x !== i.id) : [...c, i.id]))} data-testid={`ambil-item-check-${i.no_stok ?? i.id}`} />
                <span className="flex-1">{i.nama_item} {i.no_stok ? <span className="font-mono text-xs text-muted-foreground">{i.no_stok}</span> : <span className="tnum text-xs">× {i.qty}</span>}</span>
                {i.booked && <Pill tone="Booked / DP">Booked</Pill>}
                <Pill>{i.status}</Pill>
              </label>
            ))}
          </div>
        ))}
      </div>
      {open.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t px-4 py-3">
          <Button size="sm" variant="outline" onClick={() => setCek(open.map((i) => i.id))} data-testid={`ambil-check-all-${d.no_dokumen}`}>Centang semua</Button>
          <Button size="sm" disabled={!cek.length || act.isPending} onClick={() => act.mutate("terima")} data-testid={`ambil-receive-${d.no_dokumen}`}><PackageCheck className="size-4" /> Diterima di Toko</Button>
          <Button size="sm" variant="ghost" disabled={!cek.length || act.isPending} onClick={() => act.mutate("batal")} data-testid={`ambil-cancel-${d.no_dokumen}`}><XCircle className="size-4" /> Batalkan / Lepas Kunci</Button>
        </div>
      )}
    </div>
  );
}

export default function Ambil() {
  const { cabangId } = useCabang();
  const qc = useQueryClient();
  const tipe = (useMaster<Tipe>("tipe").data ?? []).filter((t) => t.mode_pelacakan !== "Tidak Dilacak");
  const [tipeId, setTipeId] = useState("");
  const [jumlah, setJumlah] = useState("1");
  const [kand, setKand] = useState<KandidatResp | null>(null);
  const [pick, setPick] = useState<string[]>([]);
  const [pickQty, setPickQty] = useState<Record<string, number>>({});
  const [units, setUnits] = useState<DraftUnit[]>([]);
  const [qtys, setQtys] = useState<DraftQty[]>([]);
  const [jenis, setJenis] = useState<"Terjadwal" | "Mendadak">("Terjadwal");
  const [catatan, setCatatan] = useState("");
  const [uuid, setUuid] = useState(newUuid);
  const docs = useQuery({ queryKey: ["ambil", cabangId], queryFn: () => apiGet<AmbilDoc[]>(`/ambil${qs({ cabang_id: cabangId })}`), enabled: !!cabangId });

  const cari = async () => {
    try {
      const r = await apiGet<KandidatResp>(`/ambil/kandidat${qs({ cabang_id: cabangId, tipe_id: tipeId, jumlah })}`);
      const taken = new Set(units.map((u) => u.id));
      r.fifo = r.fifo.filter((u) => !taken.has(u.id));
      setKand(r);
      setPick(r.fifo.filter((u) => u.saran).map((u) => u.id));
      setPickQty(Object.fromEntries(r.qty.map((q) => [q.id, 0])));
    } catch (e) { toast.error(errMsg(e)); }
  };
  const tambah = () => {
    if (!kand) return;
    const all = [...kand.fifo, ...kand.booked];
    setUnits((u) => [...u, ...all.filter((x) => pick.includes(x.id)).map((x) => ({ id: x.id, no_stok: x.no_stok, nama: `${x.merk_nama ?? ""} ${x.seri_barang}`, gudang: x.lokasi.nama_lokasi, booked: x.status_stok === "Booked / DP" }))]);
    setQtys((q) => [...q, ...kand.qty.filter((x) => (pickQty[x.id] ?? 0) > 0).map((x) => ({ id: x.id, nama: `${x.tipe?.seri_barang ?? ""}`, gudang: x.lokasi.nama_lokasi, qty: pickQty[x.id], max: x.qty_bisa }))]);
    setKand(null); setPick([]);
  };
  const kunci = useMutation({
    mutationFn: () => apiPost<{ no_dokumen: string }>("/ambil", { transaction_uuid: uuid, cabang_id: cabangId, jenis, catatan: catatan || null, unit_ids: units.map((u) => u.id), qtys: qtys.map((q) => ({ stok_qty_id: q.id, qty: q.qty })) }),
    onSuccess: (r) => {
      toast.success(`${r.no_dokumen} dikunci (Dialokasikan)`);
      setUnits([]); setQtys([]); setCatatan(""); setUuid(newUuid());
      qc.invalidateQueries({ queryKey: ["ambil"] }); qc.invalidateQueries({ queryKey: ["stok"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  return (
    <div>
      <PageHeader title="Daftar Ambil Barang" desc="Langkah 1: pilih & kunci barang gudang · Langkah 2: centang yang tiba di Toko" />
      <div className="grid gap-5 xl:grid-cols-[1fr_1.1fr]">
        <section className="space-y-4 rounded-lg border bg-card p-4">
          <div className="flex gap-1">
            {(["Terjadwal", "Mendadak"] as const).map((j) => <Button key={j} size="sm" variant={jenis === j ? "default" : "outline"} onClick={() => setJenis(j)} data-testid={`ambil-jenis-${j}`}>{j}</Button>)}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-64 flex-1 space-y-1"><Label>Tipe barang</Label>
              <Select value={tipeId} onValueChange={(v: string) => { setTipeId(v); setKand(null); }}>
                <SelectTrigger className="w-full" data-testid="ambil-tipe-select"><SelectValue>{(v) => { const t = tipe.find((x) => x.id === v); return t ? `${t.merk?.nama_merk ?? ""} ${t.seri_barang} (${t.mode_pelacakan})` : "Pilih tipe"; }}</SelectValue></SelectTrigger>
                <SelectContent>{tipe.map((t) => <SelectItem key={t.id} value={t.id}>{t.merk?.nama_merk} {t.seri_barang} ({t.mode_pelacakan})</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="w-24 space-y-1"><Label>Jumlah</Label><Input type="number" min={1} value={jumlah} onChange={(e) => setJumlah(e.target.value)} data-testid="ambil-jumlah" /></div>
            <Button variant="outline" disabled={!tipeId} onClick={cari} data-testid="ambil-cari-kandidat">Saran FIFO</Button>
          </div>
          {kand && (
            <div className="space-y-2 rounded-md border bg-muted/30 p-3" data-testid="ambil-kandidat">
              {!kand.fifo.length && !kand.booked.length && !kand.qty.length && <p className="text-sm text-muted-foreground">Tidak ada stok gudang tersedia untuk tipe ini.</p>}
              {[...kand.fifo, ...kand.booked].map((u) => (
                <label key={u.id} className="flex items-center gap-3 text-sm">
                  <Checkbox checked={pick.includes(u.id)} onCheckedChange={() => setPick((p) => (p.includes(u.id) ? p.filter((x) => x !== u.id) : [...p, u.id]))} data-testid={`ambil-kandidat-${u.no_stok}`} />
                  <span className="font-mono text-xs">{u.no_stok}</span><span className="text-xs text-muted-foreground">{u.lokasi.nama_lokasi} · masuk {tglWIB(u.tgl_masuk)}</span>
                  {u.status_stok === "Booked / DP" && <Pill tone="Booked / DP">Booked {u.booked_nama}</Pill>}
                </label>
              ))}
              {kand.qty.map((q) => (
                <div key={q.id} className="flex items-center gap-3 text-sm">
                  <span className="flex-1">{q.lokasi.nama_lokasi}: bisa {q.qty_bisa} {q.satuan}</span>
                  <Input type="number" min={0} max={q.qty_bisa} value={pickQty[q.id] ?? 0} onChange={(e) => setPickQty((p) => ({ ...p, [q.id]: Math.min(Number(e.target.value) || 0, q.qty_bisa) }))} className="h-8 w-20" data-testid={`ambil-kandidat-qty-${q.id}`} />
                </div>
              ))}
              <Button size="sm" onClick={tambah} data-testid="ambil-tambah-ke-daftar"><Plus className="size-4" /> Tambah ke daftar</Button>
            </div>
          )}
          <div>
            <div className="mb-1 text-sm font-semibold">Daftar ({units.length + qtys.length} item)</div>
            <div className="divide-y rounded-md border" data-testid="ambil-draft">
              {!units.length && !qtys.length && <div className="p-3 text-sm text-muted-foreground">Belum ada item.</div>}
              {units.map((u) => <div key={u.id} className="flex items-center justify-between px-3 py-2 text-sm"><span>{u.nama} <span className="font-mono text-xs text-muted-foreground">{u.no_stok}</span></span><span className="flex items-center gap-2 text-xs text-muted-foreground">{u.gudang}<Button size="icon-xs" variant="ghost" onClick={() => setUnits((x) => x.filter((y) => y.id !== u.id))} aria-label="Hapus"><XCircle className="size-3.5" /></Button></span></div>)}
              {qtys.map((q) => <div key={q.id} className="flex items-center justify-between px-3 py-2 text-sm"><span>{q.nama} × {q.qty}</span><span className="flex items-center gap-2 text-xs text-muted-foreground">{q.gudang}<Button size="icon-xs" variant="ghost" onClick={() => setQtys((x) => x.filter((y) => y.id !== q.id))} aria-label="Hapus"><XCircle className="size-3.5" /></Button></span></div>)}
            </div>
          </div>
          <Textarea rows={2} placeholder="Catatan (opsional)" value={catatan} onChange={(e) => setCatatan(e.target.value)} data-testid="ambil-catatan" />
          <Button className="w-full" disabled={(!units.length && !qtys.length) || kunci.isPending} onClick={() => kunci.mutate()} data-testid="ambil-kunci-button"><Lock className="size-4" /> Kunci Daftar (Dialokasikan)</Button>
        </section>
        <section className="space-y-3">
          {docs.isError && <p className="text-sm text-destructive">{errMsg(docs.error)}</p>}
          {!docs.data?.length && !docs.isLoading && <p className="text-sm text-muted-foreground">Belum ada dokumen ambil barang.</p>}
          {docs.data?.map((d) => <DocCard key={d.id} d={d} />)}
        </section>
      </div>
    </div>
  );
}
