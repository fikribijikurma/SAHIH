// Data awal untuk demo. Nama akun bersifat contoh; ganti kata sandi sebelum dipakai di luar demo.
const { buatKredensial } = require('./auth');

const SANDI_DEMO = 'sahih123';

function isiAwal(store) {
  const d = store.data;
  if (d.pengguna.length) return;
  if (process.env.INSTANSI) d.instansi = process.env.INSTANSI;
  d.unit.push({ id: 'FAK', nama: 'Fakultas', utama: true }, { id: 'TI', nama: 'Program Studi Teknologi Informasi' });
  d.jenis.push({ id: 'SK', nama: 'Surat Keterangan' }, { id: 'ST', nama: 'Surat Tugas' }, { id: 'UND', nama: 'Surat Undangan' });
  const akun = [
    ['admin', 'Admin Sistem', 'admin', 'Administrator Instansi', 'FAK'],
    ['pemberi', 'Pemberi Kewenangan Demo', 'pemberi', 'Pejabat Pemberi Kewenangan', 'FAK'],
    ['dekan', 'Dekan Demo', 'pejabat', 'Dekan', 'FAK'],
    ['wadek', 'Wakil Dekan Demo', 'pejabat', 'Wakil Dekan', 'FAK'],
    ['pemeriksa', 'Pemeriksa Demo', 'pemeriksa', 'Kepala Bagian Tata Usaha', 'FAK'],
    ['staf', 'Staf Administrasi Demo', 'staf', 'Staf Administrasi', 'FAK'],
    ['staf.ti', 'Staf Prodi Demo', 'staf', 'Staf Program Studi', 'TI'],
    ['auditor', 'Auditor Demo', 'auditor', 'Auditor Internal', 'FAK'],
  ];
  for (const [username, nama, peran, jabatan, unitId] of akun) {
    d.pengguna.push({ id: `usr_${username}`, username, nama, peran, jabatan, unitId, aktif: true, ...buatKredensial(SANDI_DEMO) });
  }
  store.simpan();
}

module.exports = { isiAwal, SANDI_DEMO };
