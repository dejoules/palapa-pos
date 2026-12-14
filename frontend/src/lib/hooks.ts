import { useQuery } from "@tanstack/react-query";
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
