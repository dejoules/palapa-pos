import { createContext, useCallback, useContext, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { KeyRound, Delete } from "lucide-react";
import { needsPin } from "@/lib/api";

type Req = (pesan: string, needAlasan?: boolean, initialAlasan?: string) => Promise<{ pin: string; alasan: string } | null>;
const PinCtx = createContext<Req | null>(null);

export function PinProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [pesan, setPesan] = useState("");
  const [needAlasan, setNeedAlasan] = useState(false);
  const [pin, setPin] = useState("");
  const [alasan, setAlasan] = useState("");
  const resolver = useRef<((v: { pin: string; alasan: string } | null) => void) | null>(null);

  const request = useCallback<Req>((p, na = false, initialAlasan = "") => {
    setPesan(p);
    setNeedAlasan(na);
    setPin("");
    setAlasan(initialAlasan);
    setOpen(true);
    return new Promise((res) => {
      resolver.current = res;
    });
  }, []);

  const close = (v: { pin: string; alasan: string } | null) => {
    setOpen(false);
    resolver.current?.(v);
    resolver.current = null;
  };
  const press = (d: string) => setPin((p) => (p.length < 6 ? p + d : p));
  const canSubmit = pin.length === 6 && (!needAlasan || alasan.trim().length > 0);

  return (
    <PinCtx.Provider value={request}>
      {children}
      <Dialog open={open} onOpenChange={(o) => !o && close(null)}>
        <DialogContent className="sm:max-w-sm" data-testid="owner-pin-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><KeyRound className="size-4 text-primary" /> PIN Rahasia Owner</DialogTitle>
            <DialogDescription data-testid="owner-pin-message">{pesan}</DialogDescription>
          </DialogHeader>
          {needAlasan && (
            <div className="space-y-1.5">
              <Label htmlFor="pin-alasan">Alasan</Label>
              <Input
                id="pin-alasan"
                name="alasan-otorisasi"
                autoComplete="off"
                data-lpignore="true"
                data-1p-ignore
                placeholder="Tulis alasan singkat..."
                data-testid="owner-pin-alasan"
                value={alasan}
                onChange={(e) => setAlasan(e.target.value)}
              />
            </div>
          )}
          <Input
            autoFocus
            type="text"
            name="pin-otorisasi-owner"
            autoComplete="off"
            inputMode="numeric"
            maxLength={6}
            value={pin}
            data-lpignore="true"
            data-1p-ignore
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            onKeyDown={(e) => e.key === "Enter" && canSubmit && close({ pin, alasan })}
            style={{ WebkitTextSecurity: "disc" } as unknown as React.CSSProperties}
            className="h-12 text-center font-mono text-2xl tracking-[0.5em]"
            data-testid="owner-pin-input"
            aria-label="PIN Owner"
          />
          <div className="grid grid-cols-3 gap-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
              <Button key={d} variant="outline" className="h-11 font-mono text-lg" onClick={() => press(d)} data-testid={`pin-key-${d}`}>{d}</Button>
            ))}
            <Button variant="ghost" className="h-11" onClick={() => setPin((p) => p.slice(0, -1))} aria-label="Hapus"><Delete className="size-4" /></Button>
            <Button variant="outline" className="h-11 font-mono text-lg" onClick={() => press("0")} data-testid="pin-key-0">0</Button>
            <Button className="h-11" disabled={!canSubmit} onClick={() => close({ pin, alasan })} data-testid="owner-pin-submit">OK</Button>
          </div>
        </DialogContent>
      </Dialog>
    </PinCtx.Provider>
  );
}

/** Run an API call; when the server answers "BUTUH_PIN_OWNER", ask for the PIN and retry with it. */
export function usePinRetry() {
  const request = useContext(PinCtx);
  return useCallback(
    async <T,>(fn: (pin?: string, alasan?: string) => Promise<T>, opts?: { needAlasan?: boolean }): Promise<T | null> => {
      let pin: string | undefined;
      let alasan: string | undefined;
      for (let i = 0; i < 6; i++) {
        try {
          return await fn(pin, alasan);
        } catch (e) {
          const msg = needsPin(e);
          if (!msg || !request) throw e;
          const r = await request(msg, opts?.needAlasan, alasan ?? "");
          if (!r) return null;
          pin = r.pin;
          alasan = r.alasan;
        }
      }
      return null;
    },
    [request],
  );
}
