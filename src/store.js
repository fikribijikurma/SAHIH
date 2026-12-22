// Basis data aplikasi: satu berkas JSON (data/db.json) + folder data/files untuk dokumen.
// Penulisan atomik (tulis ke berkas sementara lalu rename) agar data tidak rusak bila proses terhenti.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const sha256 = (isi) => `0x${crypto.createHash('sha256').update(isi).digest('hex')}`;
const idBaru = (awalan) => `${awalan}_${crypto.randomBytes(8).toString('hex')}`;

function bukaStore(dataDir) {
  const dbPath = path.join(dataDir, 'db.json');
  const filesDir = path.join(dataDir, 'files');
  fs.mkdirSync(filesDir, { recursive: true });

  const data = fs.existsSync(dbPath)
    ? JSON.parse(fs.readFileSync(dbPath, 'utf8'))
    : {
        instansi: 'Universitas Contoh', rantai: null, nomorUrut: {},
        unit: [], jenis: [], pengguna: [], kewenangan: [],
        suratMasuk: [], suratKeluar: [], berkas: [], log: [],
      };

  const simpan = () => {
    const tmp = `${dbPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, dbPath);
  };

  return {
    data,
    simpan,
    catat(pengguna, aksi, objek, keterangan = '') {
      data.log.push({ waktu: Date.now(), pengguna: pengguna ? pengguna.nama : 'Sistem', aksi, objek, keterangan });
    },
    simpanBerkas(nama, mime, isi) {
      const b = { id: idBaru('bks'), nama, mime, ukuran: isi.length, hash: sha256(isi) };
      fs.writeFileSync(path.join(filesDir, b.id), isi, { mode: 0o600 });
      data.berkas.push(b);
      return b;
    },
    bacaBerkas: (id) => fs.readFileSync(path.join(filesDir, id)),
  };
}

module.exports = { bukaStore, sha256, idBaru };
