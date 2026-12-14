export const rupiah = (n: number | null | undefined) =>
  n === null || n === undefined ? "-" : "Rp " + Math.round(Number(n)).toLocaleString("id-ID");

export const angka = (n: number | null | undefined) => (n === null || n === undefined ? "" : Math.round(Number(n)).toLocaleString("id-ID"));

export const tglWIB = (iso: string | null | undefined, withTime = false) => {
  if (!iso) return "-";
  const d = iso.length === 10 ? new Date(iso + "T00:00:00+07:00") : new Date(iso);
  return d.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }) + (withTime ? " WIB" : "");
};

export const newUuid = () => crypto.randomUUID();

export const parseAngka = (s: string) => Number(s.replace(/[^0-9]/g, "")) || 0;
