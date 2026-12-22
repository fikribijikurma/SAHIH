// Kata sandi, sesi, dan penyimpanan kunci tanda tangan.
// scrypt menghasilkan 64 byte: separuh pertama untuk memeriksa sandi, separuh kedua untuk
// mengenkripsi kunci privat (AES-256-GCM). Server tidak dapat menandatangani tanpa sandi pejabat.
const crypto = require('crypto');
const { Wallet } = require('ethers');

const turunkan = (sandi, garam) => {
  const k = crypto.scryptSync(sandi, Buffer.from(garam, 'hex'), 64);
  return { cek: crypto.createHash('sha256').update(k.subarray(0, 32)).digest(), kunci: k.subarray(32) };
};

function kunciRahasia(sandi, kunciPrivat) {
  const garam = crypto.randomBytes(16).toString('hex');
  const { cek, kunci } = turunkan(sandi, garam);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', kunci, iv);
  const isi = Buffer.concat([c.update(kunciPrivat, 'utf8'), c.final()]);
  return { garam, cek: cek.toString('hex'), iv: iv.toString('hex'), isi: isi.toString('hex'), tag: c.getAuthTag().toString('hex') };
}

function buatKredensial(sandi) {
  const w = Wallet.createRandom();
  return { alamat: w.address, rahasia: kunciRahasia(sandi, w.privateKey) };
}

/** Mengembalikan Wallet bila sandi benar, atau null. */
function bukaKunci(rahasia, sandi) {
  const { cek, kunci } = turunkan(String(sandi || ''), rahasia.garam);
  if (!crypto.timingSafeEqual(cek, Buffer.from(rahasia.cek, 'hex'))) return null;
  const d = crypto.createDecipheriv('aes-256-gcm', kunci, Buffer.from(rahasia.iv, 'hex'));
  d.setAuthTag(Buffer.from(rahasia.tag, 'hex'));
  return new Wallet(Buffer.concat([d.update(Buffer.from(rahasia.isi, 'hex')), d.final()]).toString('utf8'));
}

function buatSesi(umurMs = 8 * 3600e3) {
  const sesi = new Map();
  return {
    buka(penggunaId) {
      const token = crypto.randomBytes(32).toString('hex');
      sesi.set(token, { penggunaId, sampai: Date.now() + umurMs });
      return token;
    },
    cari(token) {
      const s = sesi.get(token);
      if (s && s.sampai > Date.now()) return s.penggunaId;
      sesi.delete(token);
      return null;
    },
    tutup: (token) => sesi.delete(token),
    tutupMilik(penggunaId, kecuali) {
      for (const [t, s] of sesi) if (s.penggunaId === penggunaId && t !== kecuali) sesi.delete(t);
    },
  };
}

/** Pembatas percobaan sandi: 10 kegagalan per 15 menit untuk tiap akun. */
function buatPembatas(maks = 10, jendela = 15 * 60e3) {
  const gagal = new Map();
  return {
    boleh(k) {
      const g = gagal.get(k);
      if (g && g.sampai < Date.now()) gagal.delete(k);
      return (gagal.get(k)?.n || 0) < maks;
    },
    gagal(k) {
      const g = gagal.get(k) || { n: 0, sampai: Date.now() + jendela };
      g.n += 1;
      gagal.set(k, g);
    },
    reset: (k) => gagal.delete(k),
  };
}

module.exports = { buatKredensial, kunciRahasia, bukaKunci, buatSesi, buatPembatas };
