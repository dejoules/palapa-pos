import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import type { Cabang, Me } from "@/lib/types";

export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: () => apiGet<Me>("/me"), staleTime: 30_000 });
}

interface CabangCtx {
  me: Me;
  cabangId: string;
  cabang: Cabang | undefined;
  setCabangId: (id: string) => void;
  can: (perm: string) => boolean;
  isOwner: boolean;
  isKasir: boolean;
  canHpp: boolean;
}

const Ctx = createContext<CabangCtx | null>(null);
const KEY = "palapa.cabang";

export function CabangProvider({ me, children }: { me: Me; children: React.ReactNode }) {
  const [cabangId, setCabangIdState] = useState<string>(() => localStorage.getItem(KEY) ?? "");
  const valid = me.cabang.some((c) => c.id === cabangId);
  const effective = valid ? cabangId : (me.cabang.find((c) => c.id === me.user.cabang_asal_id)?.id ?? me.cabang[0]?.id ?? "");
  useEffect(() => {
    if (effective && effective !== cabangId) localStorage.setItem(KEY, effective);
  }, [effective, cabangId]);
  const value = useMemo<CabangCtx>(
    () => ({
      me,
      cabangId: effective,
      cabang: me.cabang.find((c) => c.id === effective),
      setCabangId: (id) => {
        localStorage.setItem(KEY, id);
        setCabangIdState(id);
      },
      can: (p) => !!me.perms[p],
      isOwner: me.user.role === "Owner",
      isKasir: me.user.role === "Kasir / Sales",
      canHpp: me.user.role === "Owner" || me.user.can_view_hpp,
    }),
    [me, effective],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCabang() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useCabang outside CabangProvider");
  return v;
}
