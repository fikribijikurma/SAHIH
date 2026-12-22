# SAHIH

**Sistem Administrasi, Hak Akses, Identitas, dan Histori Berbasis Blockchain**

## Anggota kelompok

Kelompok 4

| No. | NIM | Nama |
| --- | --- | --- |
| 1 | 20230140063 | Auliya Fikri Rahmadani |
| 2 | ISI_NIM | Tri Wulan Lestari |
| 3 | 20230140064 | R. Muhammad Fakhri Wirdiyan |
| 4 | 20230140229 | Muhammad Abdullah Faqih |
| 5 | 20230140174 | Gibran Fathoni Belva |
| 6 | ISI_NIM | Rama Sandhy Muhammad |

## Deskripsi singkat

SAHIH adalah aplikasi web persuratan dan disposisi elektronik. Setiap surat yang terbit dihubungkan dengan kewenangan pejabat yang menandatanganinya, dan buktinya dicatat di blockchain. Penerima surat dapat memeriksa empat hal secara terpisah: keutuhan berkas, tanda tangan digital, kewenangan pejabat **saat surat terbit**, dan status surat.

Blockchain hanya menyimpan bukti: hash dokumen, alamat penandatangan, cakupan dan masa kewenangan, pencabutan, serta pembatalan. Isi surat dan data pribadi tetap berada di penyimpanan aplikasi.

![Halaman verifikasi surat](docs/verifikasi.png)

## Fitur utama

1. **Kewenangan penandatangan.** Admin mengajukan, pemberi kewenangan mengesahkan. Kewenangan dibatasi unit kerja, jenis surat, dan periode.
2. **Pelimpahan dan pencabutan.** Pelimpahan tidak dapat melebihi kewenangan utama dan tidak dapat dilimpahkan kembali. Pencabutan tidak membatalkan surat yang sudah terbit.
3. **Surat masuk.** Pencatatan surat beserta berkas dan tingkat kerahasiaannya.
4. **Disposisi.** Instruksi, tenggat, status pekerjaan, dan hasil tindak lanjut.
5. **Surat keluar.** Draf, pemeriksaan, revisi, dan riwayat versi. Perubahan setelah persetujuan wajib diperiksa ulang.
6. **Tanda tangan digital dan penerbitan.** PDF final ber-QR ditandatangani, lalu hash-nya dicatat di blockchain. Surat berstatus tertunda sampai transaksi berhasil.
7. **Verifikasi publik.** Melalui QR atau unggah PDF, tanpa perlu masuk.
8. **Pembatalan dan surat pengganti.** Surat lama tidak ditimpa dan tetap dapat ditelusuri.
9. **Arsip dan audit.** Pencarian surat, bukti dari blockchain, dan log operasional yang ditampilkan terpisah.

## Teknologi

| Bagian | Teknologi |
| --- | --- |
| Smart contract | Solidity 0.8.28 |
| Blockchain | Jaringan Ethereum lokal (Ganache), dihubungkan dengan ethers.js |
| Server | Node.js dan Express |
| Tampilan | HTML, CSS, dan JavaScript |
| Penyimpanan aplikasi | Berkas JSON dan folder dokumen di `data/` |
| Dokumen | PDFKit dan qrcode |

## Cara menjalankan

Diperlukan [Node.js](https://nodejs.org) versi 20.12 atau lebih baru (diuji pada versi 22).

```bash
npm ci
npm start
```

Buka <http://localhost:3000>. Jaringan blockchain lokal, kontrak, dan akun demo dibuat otomatis saat pertama kali dijalankan. Pesan mengenai `µWS` dari Ganache dapat diabaikan.

| Perintah | Kegunaan |
| --- | --- |
| `npm test` | Menguji kontrak dan seluruh alur aplikasi |
| `npm run reset` | Menghapus semua data lokal (hentikan aplikasi lebih dulu) |

### Akun demo

Semua akun memakai kata sandi awal `sahih123`.

| Nama pengguna | Peran |
| --- | --- |
| `admin` | Mengelola pengguna, unit, jenis surat, dan mengajukan kewenangan |
| `pemberi` | Mengesahkan dan mencabut kewenangan |
| `dekan`, `wadek` | Pejabat: memberi disposisi dan menandatangani surat |
| `pemeriksa` | Memeriksa draf surat |
| `staf`, `staf.ti` | Mencatat surat masuk dan menyusun surat keluar |
| `auditor` | Menelusuri arsip dan bukti blockchain |

### Alur demo

1. `admin`: Kewenangan > Ajukan kewenangan untuk Dekan, unit Fakultas, jenis Surat Tugas.
2. `pemberi`: sahkan permohonan di Beranda.
3. `staf`: Surat keluar > Buat draf Surat Tugas untuk unit Fakultas, lalu ajukan pemeriksaan.
4. `pemeriksa`: setujui surat.
5. `dekan`: tanda tangani dan terbitkan, lalu unduh PDF final.
6. Keluar, lalu unggah PDF tersebut di halaman depan. Hasilnya **Sahih**.
7. Ubah atau simpan ulang PDF, lalu unggah kembali. Hasilnya **Berkas tidak cocok**.

### Memindai QR dari ponsel

Salin `.env.example` menjadi `.env`, isi `HOST=0.0.0.0` dan `BASE_URL=http://ALAMAT-IP-KOMPUTER:3000`, lalu jalankan ulang. QR pada surat yang sudah terbit tidak ikut berubah.

## Struktur project

```text
contracts/SahihRegistry.sol   Smart contract kewenangan dan penerbitan surat
src/app.js                    API, hak akses, dan alur persuratan
src/chain.js                  Penghubung ke blockchain
src/auth.js                   Kata sandi, sesi, dan enkripsi kunci tanda tangan
src/pdf.js                    Pembuatan PDF final dan QR
src/store.js                  Penyimpanan data aplikasi
public/                       Tampilan website
test/                         Pengujian otomatis
```

## Batasan

- Aplikasi ini adalah prototipe pembelajaran. Tanda tangannya tidak setara dengan tanda tangan elektronik tersertifikasi.
- Jaringan lokal dikelola satu pihak, sehingga manfaat kepercayaannya terbatas. Manfaat penuh memerlukan jaringan yang dikelola beberapa pihak.
- Blockchain tidak membuktikan bahwa isi surat atau dokumen dasar penugasan benar.
- Kunci tanda tangan disimpan di server dalam keadaan terenkripsi dengan kata sandi pengguna. Kata sandi yang hilang tidak dapat dipulihkan.
- Alamat pemberi kewenangan ditetapkan sekali saat kontrak dibuat dan tidak dapat diganti.
