import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet, qs } from "@/lib/api";

export function useMaster<T>(entity: string, semua = false) {
  return useQuery({
    queryKey: ["master", entity, semua],
    queryFn: () => apiGet<T[]>(`/master/${entity}${qs({ semua: semua || undefined })}`),
    staleTime: 60_000,
  });
}

export function openPrint(path: string) {
  window.open(path, "_blank", "noopener=no,width=1000,height=800");
}

const STOK_SYNC_CHANNEL = "palapa-stok-sync";
const STOK_SYNC_STORAGE_KEY = "palapa:stok-sync";

export type StokSyncPayload = {
  type: "labels-printed" | "stok-changed";
  ids?: string[];
  nonce: string;
};

export function emitStokSync(type: StokSyncPayload["type"], ids?: string[]) {
  const payload: StokSyncPayload = {
    type,
    ids,
    nonce: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  };
  try {
    const ch = new BroadcastChannel(STOK_SYNC_CHANNEL);
    ch.postMessage(payload);
    ch.close();
  } catch {
    // Abaikan jika BroadcastChannel tidak didukung
  }
  try {
    localStorage.setItem(STOK_SYNC_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Abaikan jika localStorage diblokir
  }
}

export function useStokSync(onSync?: (payload: StokSyncPayload) => void) {
  const qc = useQueryClient();
  const cbRef = useRef(onSync);
  cbRef.current = onSync;

  useEffect(() => {
    let lastNonce = "";
    const handle = (payload: StokSyncPayload | null | undefined) => {
      if (!payload || !payload.type || !payload.nonce) return;
      if (payload.nonce === lastNonce) return;
      lastNonce = payload.nonce;
      cbRef.current?.(payload);
      qc.invalidateQueries({ queryKey: ["stok"] });
    };

    let ch: BroadcastChannel | null = null;
    try {
      ch = new BroadcastChannel(STOK_SYNC_CHANNEL);
      ch.onmessage = (e) => handle(e.data as StokSyncPayload);
    } catch {
      ch = null;
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key !== STOK_SYNC_STORAGE_KEY || !e.newValue) return;
      try {
        handle(JSON.parse(e.newValue) as StokSyncPayload);
      } catch {
        // Abaikan payload tidak valid
      }
    };

    const onFocus = () => {
      qc.invalidateQueries({ queryKey: ["stok", "unit"] });
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        qc.invalidateQueries({ queryKey: ["stok", "unit"] });
      }
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      ch?.close();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [qc]);
}
