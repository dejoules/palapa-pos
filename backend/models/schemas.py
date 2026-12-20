"""Request bodies (Pydantic v2). Mirrored by frontend/src/lib/types.ts."""
from typing import Literal, Optional

from pydantic import BaseModel, Field


class SetupIn(BaseModel):
    token: str
    nama: str = Field(min_length=2)
    pin: str = Field(pattern=r"^[0-9]{6}$")


class UserUpdateIn(BaseModel):
    nama: Optional[str] = None
    role: Optional[Literal["Owner", "Admin", "Kasir / Sales", "Menunggu"]] = None
    cabang_asal_id: Optional[str] = None
    akses_cabang: Optional[list[str]] = None
    izin: Optional[dict[str, bool]] = None
    can_view_hpp: Optional[bool] = None
    aktif: Optional[bool] = None


class PinUbahIn(BaseModel):
    pin_lama: Optional[str] = None
    pin_baru: str = Field(pattern=r"^[0-9]{6}$")


class KodeModalIn(BaseModel):
    huruf: str = Field(pattern=r"^[A-Z]{10}$")


class CetakIn(BaseModel):
    nama_toko: Optional[str] = None
    logo_data_url: Optional[str] = None
    perhatian_nota_besar: Optional[str] = None
    perhatian_nota_kecil: Optional[str] = None
    catatan_invoice: Optional[str] = None
    klausul_dp: Optional[str] = None
    rekening: Optional[list[dict]] = None


class StokMasukIn(BaseModel):
    transaction_uuid: str
    cabang_id: str
    tipe_id: str
    lokasi_id: str
    supplier_id: Optional[str] = None
    jumlah: int = Field(ge=1, le=500)
    hpp_beli: Optional[float] = None
    harga_jual: Optional[float] = None
    warna: Optional[str] = None
    is_display: bool = False
    tgl_masuk: str | None = None


class BukaSegelIn(BaseModel):
    transaction_uuid: str
    stok_qty_id: str
    jumlah: int = Field(default=1, ge=1)


class LabelIn(BaseModel):
    ids: list[str]
    owner_pin: Optional[str] = None
    alasan: Optional[str] = None


class PindahGudangIn(BaseModel):
    unit_ids: list[str]
    lokasi_tujuan_id: str
    owner_pin: str | None = None
    alasan: str | None = None


class AmbilQtyIn(BaseModel):
    stok_qty_id: str
    qty: int = Field(ge=1)


class AmbilBuatIn(BaseModel):
    transaction_uuid: str
    cabang_id: str
    jenis: Literal["Terjadwal", "Mendadak"] = "Terjadwal"
    catatan: Optional[str] = None
    unit_ids: list[str] = []
    qtys: list[AmbilQtyIn] = []


class AmbilTerimaIn(BaseModel):
    terima_ids: list[str] = []
    batal_ids: list[str] = []


class CartItemIn(BaseModel):
    jenis_item: Literal["Unit", "Qty", "Tidak Dilacak", "Jasa"]
    stok_unit_id: Optional[str] = None
    stok_qty_id: Optional[str] = None
    tipe_id: Optional[str] = None
    jasa_id: Optional[str] = None
    nama_item: Optional[str] = None
    qty: float = 1
    harga_deal: float
    dari_gudang: bool = False
    no_seri_garansi: Optional[str] = None


class PaymentIn(BaseModel):
    metode_id: str
    nominal: float


class PenjualanIn(BaseModel):
    transaction_uuid: str
    cabang_id: str
    pelanggan_id: Optional[str] = None
    nama_pembeli: Optional[str] = None
    hp_pembeli: Optional[str] = None
    alamat_pembeli: Optional[str] = None
    sales1: Optional[str] = None
    sales2: Optional[str] = None
    pengiriman: Literal["ANTAR", "BS"] = "BS"
    catatan: Optional[str] = None
    format_nota: Literal["Nota Besar", "Nota Kecil", "Tanpa Cetak"] = "Nota Kecil"
    perjanjian_retur: Optional[str] = None
    tunai_diserahkan: Optional[float] = None
    items: list[CartItemIn]
    payments: list[PaymentIn]
    owner_pin: Optional[str] = None


class NsIn(BaseModel):
    no_seri_garansi: str = Field(min_length=1)
    owner_pin: Optional[str] = None


class KartuGaransiIn(BaseModel):
    status: Literal["Belum Dipotong", "Sudah Dipotong", "Sudah Diklaim"]


class KasIn(BaseModel):
    cabang_id: str
    jenis: Literal["PO", "CI"]
    nominal: float = Field(gt=0)
    keterangan: str = Field(min_length=1)


class TutupBukuIn(BaseModel):
    cabang_id: str
    tanggal: Optional[str] = None
    ra_fisik: float = Field(ge=0)
    catatan: Optional[str] = None


class LiburIn(BaseModel):
    cabang_id: Optional[str] = None
    tgl_mulai: str
    tgl_selesai: str
    keterangan: Optional[str] = None


class MigrasiModeIn(BaseModel):
    mode: Literal["Unit", "Qty", "Tidak Dilacak"]
    owner_pin: str
