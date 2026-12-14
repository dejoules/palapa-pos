import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { UserButton } from "@clerk/react";
import { toast, Toaster } from "sonner";
import { apiPost, errMsg } from "@/lib/api";
import { Logo } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function Setup() {
  const qc = useQueryClient();
  const [token, setToken] = useState("");
  const [nama, setNama] = useState("");
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const m = useMutation({
    mutationFn: () => apiPost("/setup", { token, nama, pin }),
    onSuccess: () => {
      toast.success("Owner berhasil dibuat");
      qc.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const valid = token.trim() && nama.trim().length >= 2 && /^\d{6}$/.test(pin) && pin === pin2;
  return (
    <div className="grid min-h-screen place-items-center bg-background p-4">
      <div className="w-full max-w-md rounded-xl border bg-card p-8" data-testid="setup-page">
        <div className="mb-6 flex items-center justify-between"><Logo /><UserButton /></div>
        <h1 className="text-xl font-semibold">Konfigurasi Pertama</h1>
        <p className="mt-1 text-sm text-muted-foreground">Belum ada Owner. Masukkan token setup sekali pakai untuk menjadikan akun ini Owner, lalu atur PIN Rahasia Owner (6 digit).</p>
        <form className="mt-6 space-y-4" onSubmit={(e) => { e.preventDefault(); if (valid) m.mutate(); }}>
          <div className="space-y-1.5"><Label htmlFor="st">Token setup</Label><Input id="st" value={token} onChange={(e) => setToken(e.target.value)} className="font-mono" data-testid="setup-token-input" /></div>
          <div className="space-y-1.5"><Label htmlFor="sn">Nama Owner</Label><Input id="sn" value={nama} onChange={(e) => setNama(e.target.value)} data-testid="setup-name-input" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="sp">PIN Owner</Label><Input id="sp" type="password" inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} className="font-mono" data-testid="setup-pin-input" /></div>
            <div className="space-y-1.5"><Label htmlFor="sp2">Ulangi PIN</Label><Input id="sp2" type="password" inputMode="numeric" maxLength={6} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ""))} className="font-mono" data-testid="setup-pin-confirm-input" /></div>
          </div>
          {pin2 && pin !== pin2 && <p className="text-xs text-destructive">PIN tidak sama</p>}
          <Button type="submit" className="w-full" disabled={!valid || m.isPending} data-testid="setup-submit-button">{m.isPending ? "Menyimpan..." : "Jadikan Saya Owner"}</Button>
        </form>
      </div>
      <Toaster richColors />
    </div>
  );
}
