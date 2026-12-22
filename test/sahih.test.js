const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ethers = require('ethers');
const { mulai } = require('../src/index');
const { bukaKunci } = require('../src/auth');
const { kunci } = require('../src/chain');

const PORT = 3987;
const URL_ = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sahih-'));
const opsi = { dataDir, port: PORT, host: '127.0.0.1', baseUrl: URL_, portRantai: 8987, env: {} };
const hari = (n) => new Date(Date.now() + 7 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const sandi = 'sahih123';
const pdf = { nama: 'contoh.pdf', isi: Buffer.from('%PDF-1.4 contoh').toString('base64') };

let a;
const cookie = {};
async function api(siapa, metode, jalur, isi) {
  const r = await fetch(`${URL_}/api${jalur}`, {
    method: metode, headers: { ...(isi ? { 'Content-Type': 'application/json' } : {}), ...(cookie[siapa] ? { Cookie: cookie[siapa] } : {}) }, body: isi ? JSON.stringify(isi) : undefined,
  });
  if (jalur === '/masuk' && r.ok) cookie[siapa] = r.headers.get('set-cookie').split(';')[0];
  const tipe = r.headers.get('content-type') || '';
  return { status: r.status, data: tipe.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
const ok = async (...x) => { const r = await api(...x); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
const gagal = async (status, ...x) => { const r = await api(...x); assert.equal(r.status, status, JSON.stringify(r.data)); return r.data; };
const periksaBerkas = async (isi, ref = '') => (await fetch(`${URL_}/api/verifikasi?ref=${ref}`, { method: 'POST', body: isi, headers: { 'Content-Type': 'application/pdf' } })).json();
const dompet = (u) => bukaKunci(a.store.data.pengguna.find((p) => p.username === u).rahasia, sandi);
const masukSemua = async () => { for (const u of ['admin', 'pemberi', 'dekan', 'wadek', 'pemeriksa', 'staf', 'staf.ti', 'auditor']) await ok(u, 'POST', '/masuk', { username: u, sandi }); };

const draf = { unitId: 'FAK', jenisId: 'ST', penerima: 'Panitia Seminar', perihal: 'Penugasan panitia', isi: 'Dengan ini menugaskan panitia.', sifat: 'biasa' };
async function siapkan(ubahan = {}) {
  const { id } = await ok('staf', 'POST', '/surat-keluar', { ...draf, ...ubahan });
  await ok('staf', 'POST', `/surat-keluar/${id}/ajukan`, {});
  await ok('pemeriksa', 'POST', `/surat-keluar/${id}/periksa`, { versi: 1, setuju: true });
  return id;
}
async function beri(pejabatId, x = {}) {
  await ok('admin', 'POST', '/kewenangan', { pejabatId, unitId: 'FAK', jenisId: 'ST', mulai: hari(0), selesai: hari(30), dasar: 'SK 01/2026', ...x });
  const k = (await ok('pemberi', 'GET', '/kewenangan'))[0];
  await ok('pemberi', 'POST', `/kewenangan/${k.id}/setujui`, { sandi });
  return (await ok('pemberi', 'GET', '/kewenangan'))[0];
}

test('SAHIH', async (t) => {
  a = await mulai(opsi);
  t.after(async () => { await a.tutup(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  await masukSemua();
  let utama; let limpahan; let terbit; let berkasTerbit;

  await t.test('login salah dan akses tanpa peran ditolak', async () => {
    await gagal(401, 'x', 'POST', '/masuk', { username: 'staf', sandi: 'salah' });
    await gagal(401, 'tamu', 'GET', '/awal');
    await gagal(403, 'staf', 'POST', '/kewenangan', {});
    await gagal(403, 'admin', 'POST', '/kewenangan/x/setujui', { sandi });
  });

  await t.test('pejabat tanpa kewenangan tidak dapat membuka atau menandatangani surat', async () => {
    const id = await siapkan();
    await gagal(404, 'dekan', 'POST', `/surat-keluar/${id}/tandatangani`, { versi: 1, sandi });
  });

  await t.test('kewenangan diajukan admin lalu disahkan pemberi', async () => {
    utama = await beri('usr_dekan');
    assert.equal(utama.status, 'AKTIF');
    assert.equal(utama.chainId, 1);
  });

  await t.test('kontrak menegakkan aturan di luar website', async () => {
    const m = Math.floor(Date.now() / 1000);
    const beriArgs = (alamat, induk = 0, jenis = 'ST', selesai = m + 86400) => [alamat, kunci('FAK'), kunci(jenis), m, selesai, induk, ethers.id('dasar')];
    const tolak = (nama, u, metode, args) => assert.rejects(a.rantai.kirim(dompet(u), metode, args), (e) => e.nama === nama, nama);
    await tolak('BukanPemberiKewenangan', 'admin', 'berikanKewenangan', beriArgs(dompet('wadek').address));
    await tolak('PejabatTidakValid', 'pemberi', 'berikanKewenangan', beriArgs(dompet('pemberi').address));
    await tolak('PelimpahanTidakValid', 'pemberi', 'berikanKewenangan', beriArgs(dompet('wadek').address, 1, 'SK'));
    await tolak('PelimpahanTidakValid', 'pemberi', 'berikanKewenangan', beriArgs(dompet('wadek').address, 1, 'ST', m + 90 * 86400));
    await tolak('BukanPemberiKewenangan', 'dekan', 'cabutKewenangan', [1, ethers.id('x')]);
    const h = ethers.id('dok'); const ref = ethers.id('ref');
    const ttd = async (u) => dompet(u).signMessage(ethers.getBytes(await a.rantai.pesan(h, ref, 1)));
    await tolak('KewenanganTidakBerlaku', 'wadek', 'terbitkanSurat', [h, ref, kunci('FAK'), kunci('ST'), 1, ethers.ZeroHash, await ttd('wadek')]);
    await tolak('DiLuarCakupan', 'dekan', 'terbitkanSurat', [h, ref, kunci('FAK'), kunci('SK'), 1, ethers.ZeroHash, await ttd('dekan')]);
    await tolak('TandaTanganTidakValid', 'dekan', 'terbitkanSurat', [h, ref, kunci('FAK'), kunci('ST'), 1, ethers.ZeroHash, await ttd('wadek')]);
  });

  await t.test('perubahan setelah persetujuan mengharuskan pemeriksaan ulang', async () => {
    const id = await siapkan();
    await ok('staf', 'POST', `/surat-keluar/${id}/ubah`, { ...draf, isi: 'Isi diubah' });
    assert.equal((await ok('staf', 'GET', `/surat-keluar/${id}`)).status, 'DRAF');
    await gagal(404, 'dekan', 'POST', `/surat-keluar/${id}/tandatangani`, { versi: 1, sandi });
    await ok('staf', 'POST', `/surat-keluar/${id}/ajukan`, {});
    await gagal(400, 'pemeriksa', 'POST', `/surat-keluar/${id}/periksa`, { versi: 2, setuju: false });
    await ok('pemeriksa', 'POST', `/surat-keluar/${id}/periksa`, { versi: 2, setuju: false, catatan: 'Perbaiki' });
    const s = await ok('staf', 'GET', `/surat-keluar/${id}`);
    assert.equal(s.status, 'REVISI');
    assert.equal(s.riwayatVersi.length, 2);
  });

  await t.test('tanda tangan, penerbitan, dan verifikasi berkas', async () => {
    const id = await siapkan({ lampiranBaru: [pdf] });
    await gagal(403, 'dekan', 'POST', `/surat-keluar/${id}/tandatangani`, { versi: 1, sandi: 'salah' });
    assert.deepEqual(await ok('dekan', 'POST', `/surat-keluar/${id}/tandatangani`, { versi: 1, sandi }), { status: 'TERBIT' });
    terbit = await ok('staf', 'GET', `/surat-keluar/${id}`);
    await gagal(409, 'staf', 'POST', `/surat-keluar/${id}/ubah`, draf);
    berkasTerbit = await ok('staf', 'GET', `/berkas/${terbit.final.berkasId}`);

    const v = await periksaBerkas(berkasTerbit, terbit.ref);
    assert.deepEqual(v.pemeriksaan, { berkas: 'sesuai', tandaTangan: 'sesuai', kewenangan: 'sesuai', status: 'berlaku' });
    const ubah = Buffer.concat([berkasTerbit, Buffer.from(' ')]);
    assert.equal((await periksaBerkas(ubah, terbit.ref)).pemeriksaan.berkas, 'tidak');
    assert.equal((await periksaBerkas(ubah)).pemeriksaan.tandaTangan, 'belum');
    const qr = await ok('tamu', 'GET', `/verifikasi/${terbit.ref}`);
    assert.equal(qr.pemeriksaan.berkas, 'belum');
    assert.ok(!JSON.stringify(qr).includes(draf.isi));
    await gagal(404, 'tamu', 'GET', '/verifikasi/tidakada');
  });

  await t.test('pelimpahan berlaku, dan gugur saat kewenangan utama dicabut', async () => {
    limpahan = await beri('usr_wadek', { indukId: utama.id, selesai: hari(5) });
    await gagal(400, 'admin', 'POST', '/kewenangan', { pejabatId: 'usr_dekan', indukId: limpahan.id, mulai: hari(0), selesai: hari(2), dasar: 'x' });
    const id = await siapkan();
    assert.equal((await ok('wadek', 'POST', `/surat-keluar/${id}/tandatangani`, { versi: 1, sandi })).status, 'TERBIT');
    const id2 = await siapkan();
    await ok('pemberi', 'POST', `/kewenangan/${utama.id}/cabut`, { alasan: 'Pergantian jabatan', sandi });
    await gagal(403, 'dekan', 'POST', `/surat-keluar/${id2}/tandatangani`, { versi: 1, sandi });
    await gagal(403, 'wadek', 'POST', `/surat-keluar/${id2}/tandatangani`, { versi: 1, sandi });
  });

  await t.test('pencabutan tidak membatalkan surat lama', async () => {
    const v = await periksaBerkas(berkasTerbit, terbit.ref);
    assert.equal(v.pemeriksaan.kewenangan, 'sesuai');
    assert.equal(v.pemeriksaan.status, 'berlaku');
    assert.ok(v.kewenangan.dicabutPada);
  });

  await t.test('surat pengganti dan pembatalan', async () => {
    await beri('usr_dekan');
    const id = await siapkan({ menggantikanId: terbit.id });
    await ok('dekan', 'POST', `/surat-keluar/${id}/tandatangani`, { versi: 1, sandi });
    const lama = await periksaBerkas(berkasTerbit, terbit.ref);
    assert.equal(lama.pemeriksaan.status, 'diganti');
    const baru = await ok('staf', 'GET', `/surat-keluar/${id}`);
    assert.equal(lama.pengganti.nomor, baru.nomor);
    await gagal(403, 'staf', 'POST', `/surat-keluar/${id}/batalkan`, { alasan: 'x', dasar: 'y', sandi });
    await ok('pemberi', 'POST', `/surat-keluar/${id}/batalkan`, { alasan: 'Keliru', dasar: 'Nota 1', sandi });
    assert.equal((await ok('tamu', 'GET', `/verifikasi/${baru.ref}`)).pemeriksaan.status, 'dibatalkan');
  });

  await t.test('surat masuk rahasia, disposisi, dan hak akses', async () => {
    const { id } = await ok('staf', 'POST', '/surat-masuk', { nomor: 'A/1', pengirim: 'Dinas', tanggal: hari(0), perihal: 'Undangan', sifat: 'rahasia', tujuanId: 'usr_dekan', berkas: pdf });
    const s = await ok('dekan', 'GET', `/surat-masuk/${id}`);
    await gagal(404, 'pemeriksa', 'GET', `/surat-masuk/${id}`);
    await gagal(404, 'pemeriksa', 'GET', `/berkas/${s.berkas.id}`);
    await gagal(404, 'auditor', 'GET', `/berkas/${s.berkas.id}`);
    await ok('dekan', 'POST', `/surat-masuk/${id}/disposisi`, { kepadaId: 'usr_pemeriksa', instruksi: 'Siapkan', tenggat: hari(2) });
    const x = (await ok('pemeriksa', 'GET', `/surat-masuk/${id}`)).disposisi[0];
    await gagal(403, 'staf', 'POST', `/surat-masuk/${id}/disposisi/${x.id}`, { status: 'SELESAI', catatan: 'x' });
    await ok('pemeriksa', 'POST', `/surat-masuk/${id}/disposisi/${x.id}`, { status: 'SELESAI', catatan: 'Beres', berkas: pdf });
    assert.equal((await ok('staf', 'GET', `/surat-masuk/${id}`)).status, 'SELESAI');
  });

  await t.test('arsip dan audit', async () => {
    assert.ok((await ok('staf', 'GET', '/arsip?status=TERBIT')).every((x) => x.status === 'TERBIT'));
    assert.equal((await ok('staf.ti', 'GET', '/arsip')).length, 0);
    const au = await ok('auditor', 'GET', '/audit');
    for (const n of ['KewenanganDiberikan', 'KewenanganDicabut', 'SuratDiterbitkan', 'SuratDibatalkan', 'SuratDigantikan']) assert.ok(au.bukti.some((e) => e.nama === n), n);
    assert.ok(au.log.length);
    assert.equal((await ok('auditor', 'GET', `/surat-keluar/${terbit.id}`)).isi, undefined);
  });

  await t.test('blockchain mati: surat tertunda, verifikasi tidak mengklaim berhasil, lalu pulih', async () => {
    const id = await siapkan();
    const asli = a.rantai.kirim;
    a.rantai.kirim = async () => { throw Object.assign(new Error('Blockchain tidak dapat diakses.'), { status: 503 }); };
    assert.equal((await ok('dekan', 'POST', `/surat-keluar/${id}/tandatangani`, { versi: 1, sandi })).status, 'TERTUNDA');
    a.rantai.kirim = asli;
    const s = await ok('staf', 'GET', `/surat-keluar/${id}`);
    await gagal(404, 'tamu', 'GET', `/verifikasi/${s.ref}`);
    assert.equal((await ok('dekan', 'POST', `/surat-keluar/${id}/catat-ulang`, { sandi })).status, 'TERBIT');

    await a.rantai.tutup();
    await gagal(503, 'tamu', 'GET', `/verifikasi/${s.ref}`);
    a.server.closeAllConnections();
    await new Promise((r) => a.server.close(r));
  });

  await t.test('riwayat blockchain tetap ada setelah aplikasi dinyalakan ulang', async () => {
    a = await mulai(opsi);
    assert.equal((await periksaBerkas(berkasTerbit, terbit.ref)).pemeriksaan.berkas, 'sesuai');
  });
});
