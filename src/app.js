// Aturan alur persuratan dan API. Bukti kewenangan & penerbitan selalu dibaca dari blockchain.
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const ethers = require('ethers');
const { sha256, idBaru } = require('./store');
const { kunci } = require('./chain');
const { buatPdf } = require('./pdf');
const { buatKredensial, kunciRahasia, bukaKunci, buatSesi, buatPembatas } = require('./auth');

const PERAN = ['admin', 'pemberi', 'pejabat', 'pemeriksa', 'staf', 'auditor'];
const MIME = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

class Galat extends Error {
  constructor(status, pesan) { super(pesan); this.status = status; }
}
const wajib = (syarat, status, pesan) => { if (!syarat) throw new Galat(status, pesan); };
const teks = (v, label, maks = 200, opsional = false) => {
  const s = typeof v === 'string' ? v.trim().replace(/\r\n/g, '\n') : '';
  wajib(opsional || s, 400, `${label} wajib diisi.`);
  wajib(s.length <= maks, 400, `${label} maksimal ${maks} karakter.`);
  return s;
};
const tgl = (v, label) => {
  wajib(typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)), 400, `${label} tidak valid.`);
  return v;
};

function buatApp({ store, rantai, baseUrl }) {
  const d = store.data;
  const app = express();
  const api = express.Router();
  const sesi = buatSesi();
  const pembatas = buatPembatas();
  const cookieAman = baseUrl.startsWith('https:') ? '; Secure' : '';

  // ------------------------------------------------------------------ pembantu
  const cari = (daftar, id, label) => {
    const x = d[daftar].find((i) => i.id === id);
    wajib(x, 404, `${label} tidak ditemukan.`);
    return x;
  };
  const nama = (id) => d.pengguna.find((p) => p.id === id)?.nama || null;
  const unit = (id) => cari('unit', id, 'Unit kerja');
  const jenis = (id) => cari('jenis', id, 'Jenis surat');
  const riwayat = (s, u, aksi, catatan = '') => {
    s.riwayat.push({ waktu: Date.now(), oleh: u ? u.nama : 'Sistem', aksi, catatan });
    store.catat(u, aksi, s.nomor, catatan);
  };
  const lingkup = (u, unitId) => u.unitId === unitId || Boolean(d.unit.find((x) => x.id === u.unitId)?.utama);

  /** Kunci per objek: mencegah dua proses mengubah surat atau kewenangan yang sama sekaligus. */
  const terkunci = new Set();
  const eksklusif = async (id, fn) => {
    wajib(!terkunci.has(id), 409, 'Data sedang diproses. Tunggu sebentar, lalu coba lagi.');
    terkunci.add(id);
    try { return await fn(); } finally { terkunci.delete(id); }
  };

  const terimaBerkas = (b) => {
    if (!b) return null;
    const namaBerkas = teks(b.nama, 'Nama berkas', 150).replace(/[\\/\x00-\x1f"]/g, '_');
    const mime = MIME[namaBerkas.split('.').pop().toLowerCase()];
    wajib(mime, 400, 'Berkas harus berupa PDF, PNG, JPG, DOCX, atau XLSX.');
    const isi = Buffer.from(String(b.isi || ''), 'base64');
    wajib(isi.length > 0 && isi.length <= 5 * 1024 * 1024, 400, 'Ukuran berkas harus antara 1 byte dan 5 MB.');
    return store.simpanBerkas(namaBerkas, mime, isi);
  };
  const infoBerkas = (id) => { const b = d.berkas.find((x) => x.id === id); return b && { id: b.id, nama: b.nama, ukuran: b.ukuran, hash: b.hash }; };

  const bukaDompet = (u, sandi) => {
    wajib(pembatas.boleh(u.id), 429, 'Terlalu banyak percobaan. Coba lagi 15 menit lagi.');
    const w = bukaKunci(u.rahasia, sandi);
    if (!w) { pembatas.gagal(u.id); throw new Galat(403, 'Kata sandi salah.'); }
    pembatas.reset(u.id);
    return w;
  };

  // ---------------------------------------------------------------- hak akses
  const punyaKewenangan = (u, s) => d.kewenangan.some((k) => k.chainId && k.pejabatId === u.id && k.unitId === s.unitId && k.jenisId === s.jenisId);

  /** 'penuh' = boleh membuka isi, 'metadata' = hanya identitas & riwayat, null = tidak boleh. */
  const aksesKeluar = (u, s) => {
    if (s.pembuatId === u.id || s.final?.penandatanganId === u.id) return 'penuh';
    if (u.peran === 'staf' && s.sifat === 'biasa' && lingkup(u, s.unitId)) return 'penuh';
    if (u.peran === 'pemeriksa' && lingkup(u, s.unitId) && s.versi > 0) return 'penuh';
    if (u.peran === 'pejabat' && s.disetujuiVersi && punyaKewenangan(u, s)) return 'penuh';
    if (u.peran === 'auditor') return 'metadata';
    if (u.peran === 'pemberi' && s.final?.txHash) return 'metadata';
    return null;
  };
  const aksesMasuk = (u, s) => {
    if ([s.pembuatId, s.tujuanId].includes(u.id) || s.disposisi.some((x) => x.kepadaId === u.id)) return 'penuh';
    if (s.sifat === 'biasa' && ['staf', 'pemeriksa'].includes(u.peran) && lingkup(u, s.unitId)) return 'penuh';
    return u.peran === 'auditor' ? 'metadata' : null;
  };

  const tampilKeluar = (u, s, rinci) => {
    const akses = aksesKeluar(u, s);
    const { isi, lampiran, riwayatVersi, final, ...x } = s;
    const h = {
      ...x, akses, pembuat: nama(s.pembuatId), unit: unit(s.unitId).nama, jenis: jenis(s.jenisId).nama,
      menggantikan: d.suratKeluar.find((y) => y.id === s.menggantikanId)?.nomor || null,
      digantikanOleh: d.suratKeluar.find((y) => y.id === s.digantikanOlehId)?.nomor || null,
      final: final && { ...final, tandaTangan: undefined, penandatangan: final.namaPejabat },
    };
    if (!rinci) { delete h.riwayat; return h; }
    if (akses === 'penuh') Object.assign(h, { isi, lampiran: lampiran.map(infoBerkas), riwayatVersi: riwayatVersi.map((v) => ({ ...v, lampiran: v.lampiran.map(infoBerkas) })) });
    else if (h.final) delete h.final.berkasId;
    return h;
  };
  const tampilMasuk = (u, s, rinci) => {
    const akses = aksesMasuk(u, s);
    const h = { ...s, akses, pembuat: nama(s.pembuatId), tujuan: nama(s.tujuanId), berkas: akses === 'penuh' ? infoBerkas(s.berkasId) : null };
    h.disposisi = s.disposisi.map((x) => ({
      ...x, dari: nama(x.dariId), kepada: nama(x.kepadaId),
      instruksi: akses === 'penuh' ? x.instruksi : null,
      tindakLanjut: akses === 'penuh' ? x.tindakLanjut.map((t) => ({ ...t, berkas: infoBerkas(t.berkasId) })) : [],
    }));
    if (akses !== 'penuh') delete h.berkasId;
    if (!rinci) delete h.riwayat;
    return h;
  };

  // --------------------------------------------------------------- middleware
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    });
    next();
  });
  const tangani = (fn) => (req, res, next) => Promise.resolve().then(() => fn(req, res)).then((h) => { if (!res.headersSent) res.json(h === undefined ? { ok: true } : h); }).catch(next);
  const ambilToken = (req) => /(?:^|;\s*)sahih=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
  const untuk = (...peran) => (req, res, next) => (peran.includes(req.u.peran) ? next() : next(new Galat(403, 'Peran Anda tidak memiliki akses ke tindakan ini.')));

  api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  // ------------------------------------------------- verifikasi publik (tanpa login)
  const verifikasi = async (hash, ref, berkas) => {
    const c = await rantai.ambilSurat(hash);
    if (!c) return null;
    const k = await rantai.ambilKewenangan(c.kewenanganId);
    const induk = k.indukId ? await rantai.ambilKewenangan(k.indukId) : null;
    const berwenang = await rantai.jalankan(() => rantai.kontrak.berwenangSaatTerbit(hash));
    const pesan = await rantai.pesan(hash, c.ref, c.kewenanganId);
    let ttd = false;
    try { ttd = ethers.verifyMessage(ethers.getBytes(pesan), c.tandaTangan) === c.penandatangan; } catch { /* tanda tangan rusak */ }
    const s = d.suratKeluar.find((x) => kunci(x.ref) === c.ref);
    const pengganti = c.digantikanOleh !== ethers.ZeroHash && d.suratKeluar.find((x) => x.final?.hash === c.digantikanOleh);
    const ms = (x) => Number(x) * 1000;
    return {
      pemeriksaan: {
        berkas, tandaTangan: ttd ? 'sesuai' : 'tidak', kewenangan: berwenang ? 'sesuai' : 'tidak',
        status: c.dibatalkanPada ? 'dibatalkan' : c.digantikanOleh !== ethers.ZeroHash ? 'diganti' : 'berlaku',
      },
      // Hanya informasi yang diperlukan untuk pemeriksaan; perihal surat rahasia tidak ditampilkan.
      surat: s ? { nomor: s.nomor, jenis: jenis(s.jenisId).nama, unit: unit(s.unitId).nama, perihal: s.sifat === 'rahasia' ? null : s.perihal, instansi: d.instansi } : null,
      penandatangan: { nama: s?.final?.namaPejabat || null, jabatan: s?.final?.jabatanPejabat || null, alamat: c.penandatangan },
      terbitPada: ms(c.terbitPada), dibatalkanPada: c.dibatalkanPada ? ms(c.dibatalkanPada) : null,
      pengganti: pengganti ? { nomor: pengganti.nomor, ref: pengganti.ref } : null,
      kewenangan: {
        id: Number(c.kewenanganId), mulai: ms(k.mulai), selesai: ms(k.selesai), pelimpahan: k.indukId > 0n,
        dicabutPada: k.dicabutPada ? ms(k.dicabutPada) : induk?.dicabutPada ? ms(induk.dicabutPada) : null,
      },
      bukti: { hash, kontrak: rantai.info.alamat, jaringan: rantai.info.chainId },
      refCocok: !ref || kunci(ref) === c.ref,
    };
  };

  api.get('/verifikasi/:ref', tangani(async (req) => {
    const hash = await rantai.jalankan(() => rantai.kontrak.hashDariRef(kunci(req.params.ref)));
    const h = hash === ethers.ZeroHash ? null : await verifikasi(hash, req.params.ref, 'belum');
    wajib(h, 404, 'Tidak ada surat terbit dengan kode ini di blockchain.');
    return h;
  }));

  // Berkas hanya dihitung hash-nya di memori, tidak disimpan.
  api.post('/verifikasi', express.raw({ type: () => true, limit: '15mb' }), tangani(async (req) => {
    wajib(Buffer.isBuffer(req.body) && req.body.length, 400, 'Pilih berkas PDF yang akan diperiksa.');
    const ref = typeof req.query.ref === 'string' ? req.query.ref : '';
    const hash = sha256(req.body);
    const cocok = await verifikasi(hash, ref, 'sesuai');
    if (cocok) return { hashBerkas: hash, ...cocok };
    const asli = ref && await rantai.jalankan(() => rantai.kontrak.hashDariRef(kunci(ref)));
    if (asli && asli !== ethers.ZeroHash) return { hashBerkas: hash, ...(await verifikasi(asli, ref, 'tidak')) };
    return { hashBerkas: hash, pemeriksaan: { berkas: 'tidak', tandaTangan: 'belum', kewenangan: 'belum', status: 'belum' }, surat: null };
  }));

  // ------------------------------------------------------------- masuk & sesi
  api.use(express.json({ limit: '25mb' }));
  // SameSite=Strict + kewajiban JSON mencegah permintaan lintas situs.
  api.use((req, res, next) => (req.method === 'GET' || req.is('application/json') ? next() : next(new Galat(415, 'Permintaan harus berupa JSON.'))));

  api.post('/masuk', tangani((req, res) => {
    const username = teks(req.body.username, 'Nama pengguna').toLowerCase();
    wajib(pembatas.boleh(username), 429, 'Terlalu banyak percobaan. Coba lagi 15 menit lagi.');
    const u = d.pengguna.find((x) => x.username === username && x.aktif);
    if (!u || !bukaKunci(u.rahasia, req.body.sandi)) {
      pembatas.gagal(username);
      throw new Galat(401, 'Nama pengguna atau kata sandi salah.');
    }
    pembatas.reset(username);
    res.set('Set-Cookie', `sahih=${sesi.buka(u.id)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${cookieAman}`);
  }));

  api.use((req, res, next) => {
    const token = ambilToken(req);
    const id = token && sesi.cari(token);
    req.u = id && d.pengguna.find((x) => x.id === id && x.aktif);
    req.token = token;
    next(req.u ? undefined : new Galat(401, 'Sesi berakhir. Silakan masuk kembali.'));
  });

  api.post('/keluar', tangani((req, res) => {
    sesi.tutup(req.token);
    res.set('Set-Cookie', 'sahih=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  }));

  api.post('/sandi', tangani((req) => {
    const w = bukaDompet(req.u, req.body.lama);
    wajib(typeof req.body.baru === 'string' && req.body.baru.length >= 8, 400, 'Kata sandi baru minimal 8 karakter.');
    req.u.rahasia = kunciRahasia(req.body.baru, w.privateKey);
    sesi.tutupMilik(req.u.id, req.token);
    store.catat(req.u, 'Mengubah kata sandi', req.u.username);
    store.simpan();
  }));

  const orang = (p) => ({ id: p.id, nama: p.nama, peran: p.peran, jabatan: p.jabatan, unitId: p.unitId, aktif: p.aktif });
  api.get('/awal', tangani((req) => ({
    saya: { ...orang(req.u), username: req.u.username, alamat: req.u.alamat },
    instansi: d.instansi, unit: d.unit, jenis: d.jenis,
    pengguna: d.pengguna.map((p) => (req.u.peran === 'admin' ? { ...orang(p), username: p.username, alamat: p.alamat } : orang(p))),
    rantai: rantai.info,
  })));

  // -------------------------------------------------------------- administrasi
  api.post('/pengguna', untuk('admin'), tangani((req) => {
    const username = teks(req.body.username, 'Nama pengguna', 40).toLowerCase();
    wajib(/^[a-z0-9._-]+$/.test(username), 400, 'Nama pengguna hanya boleh berisi huruf kecil, angka, titik, garis bawah, dan tanda hubung.');
    wajib(!d.pengguna.some((p) => p.username === username), 409, 'Nama pengguna sudah dipakai.');
    // Pemberi kewenangan ditetapkan sekali saat kontrak dibuat, bukan oleh administrator.
    wajib(PERAN.includes(req.body.peran) && req.body.peran !== 'pemberi', 400, 'Peran tidak valid.');
    wajib(typeof req.body.sandi === 'string' && req.body.sandi.length >= 8, 400, 'Kata sandi minimal 8 karakter.');
    d.pengguna.push({
      id: idBaru('usr'), username, nama: teks(req.body.nama, 'Nama', 100), peran: req.body.peran,
      jabatan: teks(req.body.jabatan, 'Jabatan', 100), unitId: unit(req.body.unitId).id, aktif: true, ...buatKredensial(req.body.sandi),
    });
    store.catat(req.u, 'Menambah pengguna', username);
    store.simpan();
  }));
  api.post('/pengguna/:id/aktif', untuk('admin'), tangani((req) => {
    const p = cari('pengguna', req.params.id, 'Pengguna');
    wajib(p.id !== req.u.id && p.peran !== 'pemberi', 400, 'Akun ini tidak dapat dinonaktifkan.');
    p.aktif = Boolean(req.body.aktif);
    if (!p.aktif) sesi.tutupMilik(p.id);
    store.catat(req.u, p.aktif ? 'Mengaktifkan pengguna' : 'Menonaktifkan pengguna', p.username);
    store.simpan();
  }));
  for (const [rute, label] of [['unit', 'Unit kerja'], ['jenis', 'Jenis surat']]) {
    api.post(`/${rute}`, untuk('admin'), tangani((req) => {
      const id = teks(req.body.kode, 'Kode', 10).toUpperCase();
      wajib(/^[A-Z0-9]+$/.test(id), 400, 'Kode hanya boleh berisi huruf dan angka.');
      wajib(!d[rute].some((x) => x.id === id), 409, 'Kode sudah dipakai.');
      d[rute].push({ id, nama: teks(req.body.nama, 'Nama', 100) });
      store.catat(req.u, `Menambah ${label.toLowerCase()}`, id);
      store.simpan();
    }));
  }

  // --------------------------------------------------------------- kewenangan
  const waktuKini = () => Date.now();
  const statusKewenangan = (k) => {
    if (k.status !== 'AKTIF') return k.status;
    const induk = k.indukId && d.kewenangan.find((x) => x.id === k.indukId);
    if (induk?.status === 'DICABUT') return 'DICABUT';
    if (waktuKini() < k.mulai) return 'BELUM_MULAI';
    return waktuKini() > k.selesai ? 'BERAKHIR' : 'AKTIF';
  };
  const tampilKewenangan = (k) => ({
    ...k, status: statusKewenangan(k), pejabat: nama(k.pejabatId), unit: unit(k.unitId).nama, jenis: jenis(k.jenisId).nama,
    pengaju: nama(k.pengajuId), berkas: infoBerkas(k.berkasId), indukChainId: d.kewenangan.find((x) => x.id === k.indukId)?.chainId || null,
  });

  /** Bila transaksi berhasil tetapi aplikasi terhenti sebelum menyimpan, hasilnya dipulihkan dari peristiwa kontrak. */
  const pulihkanKewenangan = async (k) => {
    const e = (await rantai.peristiwa()).find((x) => x.nama === 'KewenanganDiberikan' && x.args.hashDasar === k.hashDasar);
    if (!e) return false;
    Object.assign(k, { status: 'AKTIF', chainId: Number(e.args.id), txHash: e.txHash });
    store.simpan();
    return true;
  };

  api.get('/kewenangan', untuk('admin', 'pemberi', 'pejabat', 'auditor'), tangani((req) => d.kewenangan
    .filter((k) => req.u.peran !== 'pejabat' || k.pejabatId === req.u.id || d.kewenangan.find((x) => x.id === k.indukId)?.pejabatId === req.u.id)
    .map(tampilKewenangan).reverse()));

  api.post('/kewenangan', untuk('admin'), tangani((req) => {
    const b = req.body;
    const p = cari('pengguna', b.pejabatId, 'Pejabat');
    wajib(p.peran === 'pejabat' && p.aktif, 400, 'Kewenangan tanda tangan hanya untuk akun pejabat yang aktif.');
    const mulai = Date.parse(`${tgl(b.mulai, 'Tanggal mulai')}T00:00:00+07:00`);
    const selesai = Date.parse(`${tgl(b.selesai, 'Tanggal selesai')}T23:59:59+07:00`);
    wajib(selesai > mulai && selesai > Date.now(), 400, 'Tanggal selesai harus setelah tanggal mulai dan belum lewat.');
    const induk = b.indukId ? cari('kewenangan', b.indukId, 'Kewenangan utama') : null;
    const unitId = induk ? induk.unitId : unit(b.unitId).id;
    const jenisId = induk ? induk.jenisId : jenis(b.jenisId).id;
    if (induk) {
      wajib(induk.chainId && !induk.indukId && ['AKTIF', 'BELUM_MULAI'].includes(statusKewenangan(induk)), 400, 'Hanya kewenangan utama yang masih aktif yang dapat dilimpahkan.');
      wajib(induk.pejabatId !== p.id, 400, 'Penerima pelimpahan harus berbeda dari pemilik kewenangan.');
      wajib(mulai >= induk.mulai && selesai <= induk.selesai, 400, 'Periode pelimpahan harus berada di dalam periode kewenangan utama.');
    }
    const dasar = teks(b.dasar, 'Dokumen dasar penugasan');
    const berkas = terimaBerkas(b.berkas);
    const id = idBaru('kwn');
    d.kewenangan.push({
      id, pejabatId: p.id, unitId, jenisId, mulai, selesai, indukId: induk?.id || null, dasar, berkasId: berkas?.id || null,
      hashDasar: sha256(JSON.stringify([id, dasar, berkas?.hash || null])),
      pengajuId: req.u.id, diajukanPada: Date.now(), status: 'DIAJUKAN', chainId: null, txHash: null,
    });
    store.catat(req.u, induk ? 'Mengajukan pelimpahan kewenangan' : 'Mengajukan kewenangan', p.nama, dasar);
    store.simpan();
  }));

  api.post('/kewenangan/:id/setujui', untuk('pemberi'), tangani((req) => eksklusif(req.params.id, async () => {
    const k = cari('kewenangan', req.params.id, 'Kewenangan');
    wajib(k.status === 'DIAJUKAN', 409, 'Permohonan ini sudah diproses.');
    const w = bukaDompet(req.u, req.body.sandi);
    await rantai.pastikanTidakMenggantung(k.txHash);
    if (!(k.txHash && await pulihkanKewenangan(k))) {
      const induk = k.indukId && cari('kewenangan', k.indukId, 'Kewenangan utama');
      const args = [cari('pengguna', k.pejabatId, 'Pejabat').alamat, kunci(k.unitId), kunci(k.jenisId), Math.floor(k.mulai / 1000), Math.floor(k.selesai / 1000), induk ? induk.chainId : 0, k.hashDasar];
      const r = await rantai.kirim(w, 'berikanKewenangan', args, (h) => { k.txHash = h; store.simpan(); });
      const e = (await rantai.peristiwa()).find((x) => x.txHash === r.txHash && x.nama === 'KewenanganDiberikan');
      Object.assign(k, { status: 'AKTIF', chainId: Number(e.args.id), txHash: r.txHash });
    }
    store.catat(req.u, 'Mengesahkan kewenangan', `Kewenangan ${k.chainId}`, nama(k.pejabatId));
    store.simpan();
  })));

  api.post('/kewenangan/:id/tolak', untuk('pemberi'), tangani((req) => eksklusif(req.params.id, async () => {
    const k = cari('kewenangan', req.params.id, 'Kewenangan');
    wajib(k.status === 'DIAJUKAN' && !k.txHash, 409, 'Permohonan ini sudah diproses.');
    Object.assign(k, { status: 'DITOLAK', alasan: teks(req.body.alasan, 'Alasan', 500) });
    store.catat(req.u, 'Menolak kewenangan', nama(k.pejabatId), k.alasan);
    store.simpan();
  })));

  api.post('/kewenangan/:id/cabut', untuk('pemberi'), tangani((req) => eksklusif(req.params.id, async () => {
    const k = cari('kewenangan', req.params.id, 'Kewenangan');
    wajib(k.status === 'AKTIF', 409, 'Kewenangan ini tidak dapat dicabut.');
    const alasan = teks(req.body.alasan, 'Alasan', 500);
    const w = bukaDompet(req.u, req.body.sandi);
    const c = await rantai.ambilKewenangan(k.chainId);
    if (!c.dicabutPada) await rantai.kirim(w, 'cabutKewenangan', [k.chainId, sha256(JSON.stringify([k.id, alasan]))]);
    Object.assign(k, { status: 'DICABUT', alasan });
    store.catat(req.u, 'Mencabut kewenangan', `Kewenangan ${k.chainId}`, alasan);
    store.simpan();
  })));

  // -------------------------------------------------------------- surat masuk
  api.get('/surat-masuk', tangani((req) => d.suratMasuk.filter((s) => aksesMasuk(req.u, s)).map((s) => tampilMasuk(req.u, s)).reverse()));
  const bukaMasuk = (req, penuh = true) => {
    const s = cari('suratMasuk', req.params.id, 'Surat');
    const a = aksesMasuk(req.u, s);
    wajib(a && (!penuh || a === 'penuh'), 404, 'Surat tidak ditemukan.');
    return s;
  };
  api.get('/surat-masuk/:id', tangani((req) => tampilMasuk(req.u, bukaMasuk(req, false), true)));

  api.post('/surat-masuk', untuk('staf'), tangani((req) => {
    const b = req.body;
    const tujuan = cari('pengguna', b.tujuanId, 'Pejabat tujuan');
    wajib(tujuan.peran === 'pejabat' && tujuan.aktif, 400, 'Surat masuk harus ditujukan kepada pejabat yang aktif.');
    const s = {
      id: idBaru('msk'), nomor: teks(b.nomor, 'Nomor surat', 100), pengirim: teks(b.pengirim, 'Pengirim', 150), tanggal: tgl(b.tanggal, 'Tanggal surat'),
      perihal: teks(b.perihal, 'Perihal', 250), sifat: b.sifat === 'rahasia' ? 'rahasia' : 'biasa', tujuanId: tujuan.id, unitId: req.u.unitId, pembuatId: req.u.id,
      dibuatPada: Date.now(), status: 'BARU', disposisi: [], riwayat: [],
    };
    wajib(b.berkas, 400, 'Berkas surat wajib dilampirkan.');
    s.berkasId = terimaBerkas(b.berkas).id;
    d.suratMasuk.push(s);
    riwayat(s, req.u, 'Mencatat surat masuk', `Diteruskan kepada ${tujuan.nama}`);
    store.simpan();
    return { id: s.id };
  }));

  api.post('/surat-masuk/:id/disposisi', untuk('pejabat'), tangani((req) => {
    const s = bukaMasuk(req);
    const kepada = cari('pengguna', req.body.kepadaId, 'Penerima disposisi');
    wajib(kepada.aktif && ['staf', 'pemeriksa', 'pejabat'].includes(kepada.peran) && kepada.id !== req.u.id, 400, 'Penerima disposisi tidak valid.');
    s.disposisi.push({
      id: idBaru('dsp'), dariId: req.u.id, kepadaId: kepada.id, instruksi: teks(req.body.instruksi, 'Instruksi', 1000), tenggat: tgl(req.body.tenggat, 'Tenggat'),
      dibuatPada: Date.now(), status: 'BARU', tindakLanjut: [],
    });
    s.status = 'DIPROSES';
    riwayat(s, req.u, 'Memberi disposisi', `Kepada ${kepada.nama}`);
    store.simpan();
  }));

  api.post('/surat-masuk/:id/disposisi/:did', tangani((req) => {
    const s = bukaMasuk(req);
    const x = s.disposisi.find((y) => y.id === req.params.did);
    wajib(x && x.kepadaId === req.u.id, 403, 'Hanya penerima disposisi yang dapat memperbarui tindak lanjut.');
    wajib(x.status !== 'SELESAI', 409, 'Disposisi ini sudah selesai.');
    wajib(['DIKERJAKAN', 'SELESAI'].includes(req.body.status), 400, 'Status tidak valid.');
    const catatan = teks(req.body.catatan, 'Catatan', 1000);
    x.tindakLanjut.push({ waktu: Date.now(), oleh: req.u.nama, status: req.body.status, catatan, berkasId: terimaBerkas(req.body.berkas)?.id || null });
    x.status = req.body.status;
    if (s.disposisi.every((y) => y.status === 'SELESAI')) s.status = 'SELESAI';
    riwayat(s, req.u, x.status === 'SELESAI' ? 'Menyelesaikan disposisi' : 'Memperbarui tindak lanjut');
    store.simpan();
  }));

  api.post('/surat-masuk/:id/selesai', untuk('pejabat'), tangani((req) => {
    const s = bukaMasuk(req);
    wajib(s.tujuanId === req.u.id && s.status === 'BARU', 409, 'Surat ini tidak dapat ditutup.');
    s.status = 'SELESAI';
    riwayat(s, req.u, 'Menutup surat tanpa disposisi');
    store.simpan();
  }));

  // ------------------------------------------------------------- surat keluar
  const bukaKeluar = (req, penuh = true) => {
    const s = cari('suratKeluar', req.params.id, 'Surat');
    const a = aksesKeluar(req.u, s);
    wajib(a && (!penuh || a === 'penuh'), 404, 'Surat tidak ditemukan.');
    return s;
  };
  const hashIsi = (s) => sha256(JSON.stringify([s.nomor, s.unitId, s.jenisId, s.sifat, s.penerima, s.perihal, s.isi, s.lampiran.map((i) => infoBerkas(i).hash)]));
  const kewenanganCocok = async (u, s) => {
    for (const k of d.kewenangan) {
      if (k.chainId && k.pejabatId === u.id && k.unitId === s.unitId && k.jenisId === s.jenisId && await rantai.berlaku(k.chainId)) return k;
    }
    return null;
  };
  const isiDraf = (s, b) => {
    const lama = Array.isArray(b.lampiranLama) ? s.lampiran.filter((i) => b.lampiranLama.includes(i)) : [];
    const baru = Array.isArray(b.lampiranBaru) ? b.lampiranBaru : [];
    wajib(lama.length + baru.length <= 5, 400, 'Lampiran maksimal 5 berkas.');
    const isi = {
      penerima: teks(b.penerima, 'Penerima', 250), perihal: teks(b.perihal, 'Perihal', 250), isi: teks(b.isi, 'Isi surat', 20000),
      sifat: b.sifat === 'rahasia' ? 'rahasia' : 'biasa',
    };
    Object.assign(s, isi, { lampiran: [...lama, ...baru.map((x) => terimaBerkas(x).id)] });
  };

  api.get('/surat-keluar', tangani((req) => d.suratKeluar.filter((s) => aksesKeluar(req.u, s)).map((s) => tampilKeluar(req.u, s)).reverse()));
  api.get('/surat-keluar/:id', tangani(async (req) => {
    const s = bukaKeluar(req, false);
    const h = tampilKeluar(req.u, s, true);
    if (req.u.peran === 'pejabat' && ['SIAP_TTD', 'TERTUNDA', 'TERBIT'].includes(s.status)) {
      try {
        const k = await kewenanganCocok(req.u, s);
        h.kewenanganSaya = k && { chainId: k.chainId, selesai: k.selesai, pelimpahan: Boolean(k.indukId) };
      } catch (e) { h.rantaiGagal = e.message; }
    }
    return h;
  }));

  api.post('/surat-keluar', untuk('staf'), tangani((req) => {
    const b = req.body;
    const lama = b.menggantikanId ? cari('suratKeluar', b.menggantikanId, 'Surat yang diganti') : null;
    if (lama) {
      wajib(aksesKeluar(req.u, lama) === 'penuh', 404, 'Surat yang diganti tidak ditemukan.');
      wajib(['TERBIT', 'DIBATALKAN'].includes(lama.status) && !lama.digantikanOlehId, 409, 'Surat ini tidak dapat diganti.');
      wajib(!d.suratKeluar.some((x) => x.menggantikanId === lama.id), 409, 'Surat pengganti untuk surat ini sudah disiapkan.');
    }
    const unitId = lama ? lama.unitId : unit(b.unitId).id;
    const jenisId = lama ? lama.jenisId : jenis(b.jenisId).id;
    wajib(lingkup(req.u, unitId), 403, 'Unit kerja di luar tugas Anda.');
    const s = {
      id: idBaru('klr'), ref: crypto.randomBytes(10).toString('hex'), nomor: '', unitId, jenisId, lampiran: [], pembuatId: req.u.id, dibuatPada: Date.now(),
      status: 'DRAF', versi: 0, disetujuiVersi: null, hashDisetujui: null, riwayatVersi: [], final: null, menggantikanId: lama?.id || null, digantikanOlehId: null, riwayat: [],
    };
    isiDraf(s, b);
    const [thn, bln] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit' }).format(new Date()).split('-');
    const kNo = `${unitId}/${jenisId}/${thn}`;
    d.nomorUrut[kNo] = (d.nomorUrut[kNo] || 0) + 1;
    s.nomor = `${String(d.nomorUrut[kNo]).padStart(3, '0')}/${unitId}/${jenisId}/${ROMAWI[bln - 1]}/${thn}`;
    d.suratKeluar.push(s);
    riwayat(s, req.u, 'Membuat draf', lama ? `Pengganti surat ${lama.nomor}` : '');
    store.simpan();
    return { id: s.id };
  }));

  api.post('/surat-keluar/:id/ubah', untuk('staf'), tangani((req) => eksklusif(req.params.id, async () => {
    const s = bukaKeluar(req);
    wajib(['DRAF', 'REVISI', 'SIAP_TTD'].includes(s.status), 409, 'Surat pada tahap ini tidak dapat diubah.');
    const disetujui = s.status === 'SIAP_TTD';
    isiDraf(s, req.body);
    Object.assign(s, { status: disetujui ? 'DRAF' : s.status, disetujuiVersi: null, hashDisetujui: null });
    riwayat(s, req.u, 'Mengubah draf', disetujui ? 'Persetujuan sebelumnya gugur; surat harus diperiksa kembali' : '');
    store.simpan();
  })));

  api.post('/surat-keluar/:id/ajukan', untuk('staf'), tangani((req) => eksklusif(req.params.id, async () => {
    const s = bukaKeluar(req);
    wajib(['DRAF', 'REVISI'].includes(s.status), 409, 'Surat ini tidak dapat diajukan.');
    s.versi += 1;
    s.status = 'DIPERIKSA';
    s.riwayatVersi.push({ versi: s.versi, waktu: Date.now(), penerima: s.penerima, perihal: s.perihal, isi: s.isi, lampiran: [...s.lampiran], hash: hashIsi(s) });
    riwayat(s, req.u, 'Mengajukan pemeriksaan', `Versi ${s.versi}`);
    store.simpan();
  })));

  api.post('/surat-keluar/:id/periksa', untuk('pemeriksa'), tangani((req) => eksklusif(req.params.id, async () => {
    const s = bukaKeluar(req);
    wajib(s.status === 'DIPERIKSA' && s.versi === req.body.versi, 409, 'Versi ini tidak sedang menunggu pemeriksaan. Muat ulang halaman.');
    const setuju = req.body.setuju === true;
    const catatan = teks(req.body.catatan, 'Catatan revisi', 1000, setuju);
    Object.assign(s, setuju ? { status: 'SIAP_TTD', disetujuiVersi: s.versi, hashDisetujui: hashIsi(s) } : { status: 'REVISI' });
    riwayat(s, req.u, setuju ? `Menyetujui versi ${s.versi}` : `Mengembalikan versi ${s.versi}`, catatan);
    store.simpan();
  })));

  api.post('/surat-keluar/:id/kembalikan', untuk('pejabat'), tangani((req) => eksklusif(req.params.id, async () => {
    const s = bukaKeluar(req);
    wajib(s.status === 'SIAP_TTD', 409, 'Surat ini tidak sedang menunggu tanda tangan.');
    const catatan = teks(req.body.catatan, 'Catatan revisi', 1000);
    Object.assign(s, { status: 'REVISI', disetujuiVersi: null, hashDisetujui: null });
    riwayat(s, req.u, 'Mengembalikan surat sebelum tanda tangan', catatan);
    store.simpan();
  })));

  const tandaiTerbit = (s, u, txHash) => {
    s.status = 'TERBIT';
    if (txHash) s.final.txHash = txHash;
    const lama = s.menggantikanId && d.suratKeluar.find((x) => x.id === s.menggantikanId);
    if (lama) {
      lama.digantikanOlehId = s.id;
      if (lama.status === 'TERBIT') lama.status = 'DIGANTI';
      riwayat(lama, u, 'Digantikan', `Oleh surat ${s.nomor}`);
    }
    riwayat(s, u, 'Terbit', 'Bukti tercatat di blockchain');
    store.simpan();
  };

  const catatPenerbitan = async (s, u, dompet) => {
    const f = s.final;
    await rantai.pastikanTidakMenggantung(f.txHash);
    if (await rantai.ambilSurat(f.hash)) return tandaiTerbit(s, u);
    const lama = s.menggantikanId ? cari('suratKeluar', s.menggantikanId, 'Surat lama').final.hash : ethers.ZeroHash;
    const r = await rantai.kirim(dompet, 'terbitkanSurat', [f.hash, kunci(s.ref), kunci(s.unitId), kunci(s.jenisId), f.kewenanganId, lama, f.tandaTangan], (h) => { f.txHash = h; store.simpan(); });
    return tandaiTerbit(s, u, r.txHash);
  };
  /** Surat baru berstatus terbit setelah transaksi terkonfirmasi. Bila gagal, tetap tertunda dan dapat dicoba lagi. */
  const cobaCatat = async (s, u, dompet) => {
    try {
      await catatPenerbitan(s, u, dompet);
      return { status: s.status };
    } catch (e) {
      s.final.galat = e.message;
      riwayat(s, u, 'Pencatatan tertunda', e.message);
      store.simpan();
      return { status: s.status, pesan: e.message };
    }
  };

  api.post('/surat-keluar/:id/tandatangani', untuk('pejabat'), tangani((req) => eksklusif(req.params.id, async () => {
    const s = bukaKeluar(req);
    wajib(s.status === 'SIAP_TTD', 409, 'Surat ini tidak sedang menunggu tanda tangan.');
    wajib(s.disetujuiVersi === req.body.versi && s.hashDisetujui === hashIsi(s), 409, 'Isi surat berbeda dari versi yang disetujui. Muat ulang halaman.');
    const w = bukaDompet(req.u, req.body.sandi);
    const k = await kewenanganCocok(req.u, s);
    wajib(k, 403, 'Anda tidak memiliki kewenangan yang berlaku untuk unit dan jenis surat ini.');
    const waktu = Date.now();
    const pdf = await buatPdf({
      instansi: d.instansi, unit: unit(s.unitId).nama, jenis: jenis(s.jenisId).nama, surat: s, lampiran: s.lampiran.map(infoBerkas),
      pejabat: req.u, kewenanganId: k.chainId, url: `${baseUrl}/v/${s.ref}`, waktu,
    });
    const hash = sha256(pdf);
    const tandaTangan = await w.signMessage(ethers.getBytes(await rantai.pesan(hash, kunci(s.ref), k.chainId)));
    const berkas = store.simpanBerkas(`${s.nomor.replace(/\//g, '-')}.pdf`, 'application/pdf', pdf);
    s.final = { berkasId: berkas.id, hash, tandaTangan, kewenanganId: k.chainId, penandatanganId: req.u.id, namaPejabat: req.u.nama, jabatanPejabat: req.u.jabatan, waktu, txHash: null, galat: null };
    s.status = 'TERTUNDA';
    riwayat(s, req.u, 'Menandatangani', `Dengan kewenangan nomor ${k.chainId}`);
    store.simpan();
    return cobaCatat(s, req.u, w);
  })));

  const tertundaMilik = (req) => {
    const s = bukaKeluar(req);
    wajib(s.status === 'TERTUNDA' && s.final.penandatanganId === req.u.id, 409, 'Surat ini tidak sedang tertunda atas nama Anda.');
    return s;
  };
  api.post('/surat-keluar/:id/catat-ulang', untuk('pejabat'), tangani((req) => eksklusif(req.params.id, async () => {
    const s = tertundaMilik(req);
    return cobaCatat(s, req.u, bukaDompet(req.u, req.body.sandi));
  })));
  api.post('/surat-keluar/:id/tarik', untuk('pejabat'), tangani((req) => eksklusif(req.params.id, async () => {
    const s = tertundaMilik(req);
    await rantai.pastikanTidakMenggantung(s.final.txHash);
    if (await rantai.ambilSurat(s.final.hash)) { tandaiTerbit(s, req.u); return { status: s.status, pesan: 'Surat ternyata sudah tercatat di blockchain.' }; }
    Object.assign(s, { status: 'SIAP_TTD', final: null });
    riwayat(s, req.u, 'Menarik tanda tangan yang belum tercatat');
    store.simpan();
    return { status: s.status };
  })));

  api.post('/surat-keluar/:id/batalkan', untuk('pejabat', 'pemberi'), tangani((req) => eksklusif(req.params.id, async () => {
    const s = bukaKeluar(req, req.u.peran === 'pejabat');
    wajib(['TERBIT', 'DIGANTI'].includes(s.status), 409, 'Hanya surat yang sudah terbit yang dapat dibatalkan.');
    const alasan = teks(req.body.alasan, 'Alasan pembatalan', 500);
    const dasar = teks(req.body.dasar, 'Dasar keputusan');
    const w = bukaDompet(req.u, req.body.sandi);
    const c = await rantai.ambilSurat(s.final.hash);
    if (!c.dibatalkanPada) {
      const k = req.u.peran === 'pejabat' ? await kewenanganCocok(req.u, s) : null;
      wajib(k || req.u.peran === 'pemberi', 403, 'Anda tidak memiliki kewenangan yang berlaku untuk membatalkan surat ini.');
      await rantai.kirim(w, 'batalkanSurat', [s.final.hash, k ? k.chainId : 0, sha256(JSON.stringify([s.ref, dasar, alasan]))]);
    }
    Object.assign(s, { status: 'DIBATALKAN', pembatalan: { oleh: req.u.nama, waktu: Date.now(), alasan, dasar } });
    riwayat(s, req.u, 'Membatalkan surat', `${alasan} (dasar: ${dasar})`);
    store.simpan();
  })));

  // --------------------------------------------------------- berkas, arsip, audit
  api.get('/berkas/:id', tangani((req, res) => {
    const id = req.params.id;
    const b = cari('berkas', id, 'Berkas');
    const boleh = d.suratKeluar.some((s) => (s.final?.berkasId === id || s.lampiran.includes(id) || s.riwayatVersi.some((v) => v.lampiran.includes(id))) && aksesKeluar(req.u, s) === 'penuh')
      || d.suratMasuk.some((s) => (s.berkasId === id || s.disposisi.some((x) => x.tindakLanjut.some((t) => t.berkasId === id))) && aksesMasuk(req.u, s) === 'penuh')
      || d.kewenangan.some((k) => k.berkasId === id && (['admin', 'pemberi', 'auditor'].includes(req.u.peran) || k.pejabatId === req.u.id));
    wajib(boleh, 404, 'Berkas tidak ditemukan.');
    const inline = !('unduh' in req.query) && /pdf|image/.test(b.mime);
    res.set({ 'Content-Type': b.mime, 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(b.nama)}` });
    res.send(store.bacaBerkas(id));
  }));

  api.get('/arsip', tangani((req) => {
    const { q = '', unitId = '', status = '', dari = '', sampai = '' } = req.query;
    const kata = String(q).toLowerCase();
    const hari = (ms) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);
    const baris = [
      ...d.suratKeluar.filter((s) => aksesKeluar(req.u, s)).map((s) => ({ arah: 'keluar', id: s.id, nomor: s.nomor, perihal: s.perihal, pihak: s.penerima, unitId: s.unitId, status: s.status, tanggal: hari(s.final?.waktu || s.dibuatPada) })),
      ...d.suratMasuk.filter((s) => aksesMasuk(req.u, s)).map((s) => ({ arah: 'masuk', id: s.id, nomor: s.nomor, perihal: s.perihal, pihak: s.pengirim, unitId: s.unitId, status: s.status, tanggal: s.tanggal })),
    ];
    return baris.filter((b) => (!kata || `${b.nomor} ${b.perihal} ${b.pihak}`.toLowerCase().includes(kata)) && (!unitId || b.unitId === unitId)
      && (!status || b.status === status) && (!dari || b.tanggal >= dari) && (!sampai || b.tanggal <= sampai)).sort((a, b) => b.tanggal.localeCompare(a.tanggal));
  }));

  api.get('/audit', untuk('auditor'), tangani(async () => {
    let bukti = null;
    let galat = null;
    try {
      const surat = new Map(d.suratKeluar.filter((s) => s.final).map((s) => [s.final.hash, s.nomor]));
      const orangDari = new Map(d.pengguna.map((p) => [p.alamat, p.nama]));
      bukti = (await rantai.peristiwa()).reverse().map((e) => ({
        ...e, objek: surat.get(e.args.hashDokumen || e.args.hashLama) || (e.args.id ? `Kewenangan ${e.args.id}` : 'Tidak dikenal aplikasi'),
        pihak: orangDari.get(e.args.penandatangan || e.args.oleh || e.args.pejabat) || (e.nama === 'SuratDigantikan' ? `Pengganti: ${surat.get(e.args.hashBaru) || '-'}` : ''),
      }));
    } catch (e) { galat = e.message; }
    return { bukti, galat, log: d.log.slice(-500).reverse() };
  }));

  api.use((req, res, next) => next(new Galat(404, 'Alamat tidak ditemukan.')));
  api.use((e, req, res, next) => { // eslint-disable-line no-unused-vars
    const status = e.status || 500;
    if (status === 500) console.error(e);
    res.status(status).json({ pesan: e.type === 'entity.too.large' ? 'Berkas terlalu besar.' : status === 500 ? 'Terjadi kesalahan pada server.' : e.message });
  });

  app.use('/api', api);
  app.use('/fonts', express.static(path.join(__dirname, '..', 'node_modules', '@fontsource-variable', 'archivo', 'files')));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.get(['/', '/v', '/v/:ref'], (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

  /** Menyamakan status aplikasi dengan bukti di blockchain saat aplikasi dinyalakan. */
  const sinkronkan = async () => {
    for (const k of d.kewenangan) {
      if (k.status === 'DIAJUKAN' && k.txHash) await pulihkanKewenangan(k);
      if (k.status === 'AKTIF' && (await rantai.ambilKewenangan(k.chainId)).dicabutPada) k.status = 'DICABUT';
    }
    for (const s of d.suratKeluar) {
      if (!s.final) continue;
      const c = await rantai.ambilSurat(s.final.hash);
      if (c && s.status === 'TERTUNDA') tandaiTerbit(s, null);
      if (c?.dibatalkanPada && s.status !== 'DIBATALKAN') { s.status = 'DIBATALKAN'; riwayat(s, null, 'Status disesuaikan dengan blockchain', 'Dibatalkan'); }
    }
    store.simpan();
  };

  return { app, sinkronkan };
}

module.exports = { buatApp };
