import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Lock } from "lucide-react";
import { apiGet, apiPost, errMsg, qs } from "@/lib/api";
import { useCabang } from "@/lib/session";
import { PageHeader, Pill, Stat } from "@/components/common";
import { angka, parseAngka, rupiah, tglWIB } from "@/lib/format";
import type { Kas, Libur, Ringkasan, TutupBuku as TB } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

function Row({ label, value, minus, bold, testId }: { label: string; value: number; minus?: boolean; bold?: boolean; testId?: string }) {
  return (
    <div className={cn("flex justify-between border-b py-2 text-sm last:border-0", bold && "text-base font-semibold")}>
      <span className={cn(minus && "pl-3 text-muted-foreground")}>{minus ? "− " : ""}{label}</span>
      <span className="tnum" data-testid={testId}>{rupiah(value)}</span>
    </div>
  );
}

export default function TutupBuku() {
  const { cabangId, cabang, can, isOwner } = useCabang();
  const qc = useQueryClient();
  const [kas, setKas] = useState({ jenis: "PO" as "PO" | "CI", nominal: "", ket: "" });
  const [fisik, setFisik] = useState("");
  const [catatan, setCatatan] = useState("");
  const [libur, setLibur] = useState({ mulai: "", selesai: "", ket: "", semua: false });
  const r = useQuery({ queryKey: ["ringkasan", cabangId], queryFn: () => apiGet<Ringkasan>(`/tutup-buku/ringkasan${qs({ cabang_id: cabangId })}`), enabled: !!cabangId });
  const kasList = useQuery({ queryKey: ["kas", cabangId], queryFn: () => apiGet<Kas[]>(`/kas${qs({ cabang_id: cabangId })}`), enabled: !!cabangId });
  const hist = useQuery({ queryKey: ["tb-hist", cabangId], queryFn: () => apiGet<TB[]>(`/tutup-buku/riwayat${qs({ cabang_id: cabangId })}`), enabled: !!cabangId });
  const liburList = useQuery({ queryKey: ["libur"], queryFn: () => apiGet<Libur[]>("/libur") });
  const inv = () => ["ringkasan", "kas", "tb-hist"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

  const addKas = useMutation({
    mutationFn: () => apiPost("/kas", { cabang_id: cabangId, jenis: kas.jenis, nominal: parseAngka(kas.nominal), keterangan: kas.ket }),
    onSuccess: () => { toast.success(`${kas.jenis} tercatat`); setKas({ ...kas, nominal: "", ket: "" }); inv(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const tutup = useMutation({
    mutationFn: () => apiPost<{ selisih: number; status: string }>("/tutup-buku", { cabang_id: cabangId, ra_fisik: parseAngka(fisik), catatan: catatan || null }),
    onSuccess: (x) => { toast.success(`Tutup buku: ${x.status}${x.selisih ? ` (${rupiah(x.selisih)})` : ""}`); inv(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const addLibur = useMutation({
    mutationFn: () => apiPost("/libur", { cabang_id: libur.semua ? null : cabangId, tgl_mulai: libur.mulai, tgl_selesai: libur.selesai || libur.mulai, keterangan: libur.ket || null }),
    onSuccess: () => { toast.success("Toko libur dicatat"); qc.invalidateQueries({ queryKey: ["libur"] }); inv(); },
    onError: (e) => toast.error(errMsg(e)),
  });

  const d = r.data;
  const sel = d && fisik ? parseAngka(fisik) - d.ra_seharusnya : null;
  return (
    <div>
      <PageHeader title="Tutup Buku Harian" desc={`${cabang?.nama_cabang ?? ""} · ${d ? tglWIB(d.tanggal) : ""} · Rumus Palapa: RA, CI, PO`} />
      {r.isError && <p className="mb-3 text-sm text-destructive">{errMsg(r.error)}</p>}
      {d?.toko_libur && <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-800" data-testid="toko-libur-banner">TOKO LIBUR — seluruh transaksi & kas terkunci hari ini.</div>}
      <div className="grid gap-5 xl:grid-cols-[1.2fr_1fr]">
        <section className="rounded-lg border bg-card p-4">
          {d && <>
            <Row label={`RA Awal ${d.ra_awal_dari ? `(dari ${tglWIB(d.ra_awal_dari)})` : "(belum ada tutup buku sebelumnya)"}`} value={d.ra_awal} testId="tb-ra-awal" />
            <Row label="Total Transaksi Lunas Hari Ini" value={d.total_transaksi} testId="tb-total" />
            {d.non_tunai.map((n) => <Row key={n.metode} label={n.metode} value={n.nominal} minus />)}
            <Row label="Potongan DP Sebelumnya" value={d.potongan_dp} minus />
            <Row label="PO (Pay Out)" value={d.po} minus testId="tb-po" />
            <Row label="CI (Cash In)" value={d.ci} minus testId="tb-ci" />
            <Row label="Refund Tunai" value={d.refund} minus />
            <Row label="RA Seharusnya" value={d.ra_seharusnya} bold testId="tb-ra-seharusnya" />
            {d.sudah_ditutup ? (
              <div className="mt-4 flex items-center justify-between rounded-md bg-muted/50 p-3 text-sm" data-testid="tb-closed">
                <span>Sudah ditutup · RA fisik {rupiah(d.ra_fisik)} · selisih {rupiah(d.selisih)}</span><Pill>{d.status ?? ""}</Pill>
              </div>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <div className="space-y-1"><Label>RA Fisik Aktual (uang di laci)</Label><Input value={fisik} onChange={(e) => setFisik(angka(parseAngka(e.target.value)))} className="tnum text-right" data-testid="tb-ra-fisik" /></div>
                <div className="space-y-1"><Label>Catatan</Label><Input value={catatan} onChange={(e) => setCatatan(e.target.value)} data-testid="tb-catatan" /></div>
                <Button disabled={!fisik || tutup.isPending || d.toko_libur} onClick={() => tutup.mutate()} data-testid="tb-submit"><Lock className="size-4" /> Tutup Buku</Button>
                {sel !== null && <div className="sm:col-span-3"><Pill tone={sel === 0 ? "PAS" : "SELISIH"} testId="tb-preview-status">{sel === 0 ? "PAS" : `SELISIH ${rupiah(sel)}`}</Pill></div>}
              </div>
            )}
          </>}
          <div className="mt-5 grid grid-cols-2 gap-3">
            <Stat label="Saldo Amplop DP Tunai" value={rupiah(0)} testId="tb-amplop-dp" />
            <Stat label="COD Belum Disetor Driver" value={rupiah(0)} testId="tb-cod" />
          </div>
        </section>
        <section className="space-y-4">
          {can("kas") && !d?.sudah_ditutup && (
            <div className="space-y-3 rounded-lg border bg-card p-4">
              <div className="flex gap-1">{(["PO", "CI"] as const).map((j) => <Button key={j} size="sm" variant={kas.jenis === j ? "default" : "outline"} onClick={() => setKas({ ...kas, jenis: j })} data-testid={`kas-jenis-${j}`}>{j === "PO" ? "PO (Pay Out)" : "CI (Cash In)"}</Button>)}</div>
              <div className="grid grid-cols-[1fr_1.5fr] gap-2">
                <Input value={kas.nominal} onChange={(e) => setKas({ ...kas, nominal: angka(parseAngka(e.target.value)) })} placeholder="Nominal" className="tnum text-right" data-testid="kas-nominal" />
                <Input value={kas.ket} onChange={(e) => setKas({ ...kas, ket: e.target.value })} placeholder="Keterangan singkat" data-testid="kas-keterangan" />
              </div>
              <Button className="w-full" disabled={!kas.nominal || !kas.ket.trim() || addKas.isPending} onClick={() => addKas.mutate()} data-testid="kas-submit">Catat {kas.jenis}</Button>
            </div>
          )}
          <div className="rounded-lg border bg-card">
            <div className="border-b px-4 py-2 text-sm font-semibold">PO & CI hari ini</div>
            <div className="divide-y" data-testid="kas-list">
              {!kasList.data?.length && <div className="p-4 text-sm text-muted-foreground">Belum ada.</div>}
              {kasList.data?.map((k) => <div key={k.id} className="flex justify-between px-4 py-2 text-sm"><span><Pill tone={k.jenis === "PO" ? "SELISIH" : "Dialokasikan"}>{k.jenis}</Pill> {k.keterangan}</span><span className="tnum">{rupiah(k.nominal)}</span></div>)}
            </div>
          </div>
          {can("master_data") && (
            <div className="space-y-2 rounded-lg border bg-card p-4">
              <div className="text-sm font-semibold">Tandai Toko Libur</div>
              <div className="grid grid-cols-2 gap-2">
                <Input type="date" value={libur.mulai} onChange={(e) => setLibur({ ...libur, mulai: e.target.value })} data-testid="libur-mulai" />
                <Input type="date" value={libur.selesai} onChange={(e) => setLibur({ ...libur, selesai: e.target.value })} data-testid="libur-selesai" />
              </div>
              <Input value={libur.ket} onChange={(e) => setLibur({ ...libur, ket: e.target.value })} placeholder="Keterangan (Lebaran, dll.)" data-testid="libur-ket" />
              <div className="flex items-center justify-between">
                {isOwner && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={libur.semua} onChange={(e) => setLibur({ ...libur, semua: e.target.checked })} data-testid="libur-semua" /> Semua cabang</label>}
                <Button size="sm" variant="outline" disabled={!libur.mulai || addLibur.isPending} onClick={() => addLibur.mutate()} data-testid="libur-submit">Simpan Libur</Button>
              </div>
              <div className="text-xs text-muted-foreground">{liburList.data?.slice(0, 5).map((l) => <div key={l.id}>{tglWIB(l.tgl_mulai)} – {tglWIB(l.tgl_selesai)} · {l.keterangan} {l.cabang_id ? "" : "(semua)"}</div>)}</div>
            </div>
          )}
        </section>
      </div>
      <div className="mt-6 rounded-lg border bg-card">
        <div className="border-b px-4 py-2 text-sm font-semibold">Kalender Tutup Buku</div>
        <Table>
          <TableHeader><TableRow><TableHead>Tanggal</TableHead><TableHead className="text-right">RA Awal</TableHead><TableHead className="text-right">Transaksi</TableHead><TableHead className="text-right">RA Seharusnya</TableHead><TableHead className="text-right">RA Fisik</TableHead><TableHead className="text-right">Selisih</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody data-testid="tb-history">
            {hist.data?.map((h) => <TableRow key={h.id}><TableCell>{tglWIB(h.tanggal)}</TableCell><TableCell className="tnum text-right">{rupiah(h.ra_awal)}</TableCell><TableCell className="tnum text-right">{rupiah(h.total_transaksi)}</TableCell><TableCell className="tnum text-right">{rupiah(h.ra_seharusnya)}</TableCell><TableCell className="tnum text-right">{rupiah(h.ra_fisik)}</TableCell><TableCell className="tnum text-right">{rupiah(h.selisih)}</TableCell><TableCell><Pill>{h.status}</Pill></TableCell></TableRow>)}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
