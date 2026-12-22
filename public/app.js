// Antarmuka SAHIH. Semua nilai yang ditampilkan lewat h`` otomatis di-escape.
class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const jadi = (v) => (v == null || v === false ? '' : Array.isArray(v) ? v.map(jadi).join('') : v instanceof Html ? v.s : esc(v));
const h = (s, ...v) => new Html(s.reduce((a, b, i) => a + jadi(v[i - 1]) + b));

const $ = (q, el = document) => el.querySelector(q);
const root = $('#app');
let A = null; // data awal: saya, unit, jenis, pengguna

const TZ = { timeZone: 'Asia/Jakarta' };
const tgl = (v) => (v ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', ...TZ }).format(typeof v === 'string' ? new Date(`${v}T12:00:00+07:00`) : v) : '-');
const jam = (v) => (v ? `${new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', ...TZ }).format(v)} WIB` : '-');
const hari = (n = 0) => new Date(Date.now() + 7 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);

const PERAN = { admin: 'Administrator', pemberi: 'Pemberi kewenangan', pejabat: 'Pejabat', pemeriksa: 'Pemeriksa', staf: 'Staf administrasi', auditor: 'Auditor' };
const STATUS = {
  DRAF: ['Draf', 'netral'], DIPERIKSA: ['Menunggu pemeriksaan', 'tunggu'], REVISI: ['Perlu revisi', 'buruk'], SIAP_TTD: ['Menunggu tanda tangan', 'tunggu'],
  TERTUNDA: ['Pencatatan tertunda', 'tunggu'], TERBIT: ['Terbit', 'baik'], DIBATALKAN: ['Dibatalkan', 'buruk'], DIGANTI: ['Digantikan', 'netral'],
  BARU: ['Baru', 'tunggu'], DIPROSES: ['Diproses', 'tunggu'], DIKERJAKAN: ['Dikerjakan', 'tunggu'], SELESAI: ['Selesai', 'baik'],
  DIAJUKAN: ['Menunggu pengesahan', 'tunggu'], AKTIF: ['Berlaku', 'baik'], BELUM_MULAI: ['Belum mulai', 'netral'], BERAKHIR: ['Berakhir', 'netral'], DICABUT: ['Dicabut', 'buruk'], DITOLAK: ['Ditolak', 'buruk'],
};
const st = (k) => h`<span class="status s-${STATUS[k][1]}">${STATUS[k][0]}</span>`;

async function api(jalur, isi) {
  let r;
  try {
    r = await fetch(`/api${jalur}`, isi === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(isi) });
  } catch { throw new Error('Server tidak dapat dihubungi. Pastikan aplikasi masih berjalan.'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && A) { A = null; location.hash = ''; depan(); }
    throw Object.assign(new Error(data.pesan || 'Permintaan gagal.'), { status: r.status });
  }
  return data;
}
let timer;
function kabar(pesan, galat = false) {
  const k = $('#kabar');
  k.textContent = pesan; k.className = galat ? 'galat' : '';
  clearTimeout(timer); timer = setTimeout(() => { k.textContent = ''; }, 6000);
}
const bacaBerkas = (f) => new Promise((ok, gagal) => {
  const r = new FileReader();
  r.onload = () => ok({ nama: f.name, isi: r.result.split(',')[1] || '' }); r.onerror = () => gagal(new Error('Berkas tidak dapat dibaca.'));
  r.readAsDataURL(f);
});

/** Menghubungkan formulir: mengumpulkan nilai + berkas, mencegah klik ganda, menampilkan galat di tempatnya. */
function formulir(form, kirim) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const tombol = [...form.querySelectorAll('button')];
    const galat = $('.galat-form', form);
    galat.textContent = ''; tombol.forEach((b) => { b.disabled = true; });
    try {
      const n = {};
      for (const el of form.elements) {
        if (!el.name) continue;
        if (el.type === 'file') {
          const f = await Promise.all([...el.files].map(bacaBerkas));
          n[el.name] = el.multiple ? f : f[0];
        } else if (el.type === 'checkbox') { (n[el.name] ||= []); if (el.checked) n[el.name].push(el.value); } else n[el.name] = el.value;
      }
      await kirim(n);
    } catch (err) { galat.textContent = err.message; } finally { tombol.forEach((b) => { b.disabled = false; }); }
  });
}
function dialog({ judul, isi = '', kolom, tombol, bahaya }, kirim) {
  const d = $('#dialog');
  d.innerHTML = h`<h2>${judul}</h2>${isi && h`<p>${isi}</p>`}<form>${kolom}<p class="galat-form" role="alert"></p>
    <div class="baris"><button class="${bahaya ? 'bahaya' : ''}">${tombol}</button><button type="button" class="kedua" data-tutup>Kembali</button></div></form>`;
  $('[data-tutup]', d).onclick = () => d.close();
  formulir($('form', d), async (n) => { await kirim(n); d.close(); });
  d.showModal();
}
const kSandi = h`<label>Kata sandi Anda<small>Membuka kunci tanda tangan untuk tindakan ini saja.</small><input type="password" name="sandi" required autocomplete="current-password"></label>`;
const kTeks = (nama, label, x = '') => h`<label>${label}<textarea name="${nama}" required maxlength="1000">${x}</textarea></label>`;
const kIsian = (nama, label, x = {}) => h`<label>${label}${x.ket && h`<small>${x.ket}</small>`}<input name="${nama}" type="${x.tipe || 'text'}" value="${x.nilai || ''}" ${x.opsional ? '' : 'required'} maxlength="${x.maks || 200}" autocomplete="${x.auto || 'off'}"></label>`;
const kPilih = (nama, label, daftar, nilai, x = {}) => h`<label>${label}${x.ket && h`<small>${x.ket}</small>`}<select name="${nama}" ${x.opsional ? '' : 'required'}>${daftar.map(([v, t]) => h`<option value="${v}" ${v === nilai ? new Html('selected') : ''}>${t}</option>`)}</select></label>`;
const kBerkas = (nama, label, x = {}) => h`<label>${label}<small>PDF, PNG, JPG, DOCX, atau XLSX. Maksimal 5 MB per berkas.</small><input type="file" name="${nama}" accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx" ${x.wajib ? 'required' : ''} ${x.banyak ? 'multiple' : ''}></label>`;
const kSifat = (v) => kPilih('sifat', 'Sifat surat', [['biasa', 'Biasa'], ['rahasia', 'Rahasia, hanya untuk pihak yang menangani']], v);
const opsi = (d) => d.map((x) => [x.id, x.nama]);
const tautan = (b) => h`<a href="/api/berkas/${b.id}" target="_blank" rel="noopener">${b.nama}</a> <span class="pudar kecil">${Math.max(1, Math.round(b.ukuran / 1024))} KB</span>`;
const tabel = (kepala, baris, kosong) => (baris.length ? h`<div class="gulir"><table><thead><tr>${kepala.map((k) => h`<th scope="col">${k}</th>`)}</tr></thead><tbody>${baris}</tbody></table></div>` : h`<p class="kosong">${kosong}</p>`);
const riwayat = (r) => h`<ol class="riwayat">${[...r].reverse().map((x) => h`<li><strong>${x.aksi}</strong><br><span class="pudar kecil">${x.oleh}, ${jam(x.waktu)}</span>${x.catatan && h`<br>${x.catatan}`}</li>`)}</ol>`;

// ---------------------------------------------------------------- verifikasi
const refUrl = () => (location.pathname.startsWith('/v/') ? decodeURIComponent(location.pathname.slice(3)) : '');
function hasilVerifikasi(v) {
  const p = v.pemeriksaan;
  const k = v.kewenangan;
  const [cap, kelas] = p.berkas === 'tidak' ? ['Berkas tidak cocok', 'buruk']
    : p.tandaTangan !== 'sesuai' || p.kewenangan !== 'sesuai' ? ['Tidak valid', 'buruk']
      : p.status === 'dibatalkan' ? ['Dibatalkan', 'buruk'] : p.status === 'diganti' ? ['Digantikan', 'tunggu'] : p.berkas === 'belum' ? ['Tercatat', ''] : ['Sahih', ''];
  const baris = (judul, kode, label, ket) => h`<li><strong>${judul}</strong><div><span class="status s-${kode}">${label}</span><p>${ket}</p></div></li>`;
  const belum = (judul) => baris(judul, 'netral', 'Belum dapat diperiksa', 'Tidak ada catatan yang cocok dengan berkas ini.');
  return h`<div class="hasil" tabindex="-1"><div class="hasil-atas"><div>${v.surat ? h`<h2>${v.surat.jenis} nomor ${v.surat.nomor}</h2><p>${v.surat.instansi}, ${v.surat.unit}<br>${v.surat.perihal || 'Perihal tidak ditampilkan karena surat bersifat rahasia'}</p>` : h`<h2>Berkas tidak ditemukan di blockchain</h2>`}</div><span class="cap ${kelas}">${cap}</span></div>
  ${v.refCocok === false && h`<p class="peringatan">Berkas ini tercatat, tetapi sebagai surat lain, bukan surat dari kode QR yang Anda buka.</p>`}
  <ul class="cek">
    ${p.berkas === 'belum' ? baris('Keutuhan berkas', 'tunggu', 'Belum diperiksa', 'Kode QR saja tidak membuktikan isi berkas masih asli. Unggah PDF asli yang Anda terima.')
    : p.berkas === 'sesuai' ? baris('Keutuhan berkas', 'baik', 'Sesuai', 'Berkas sama persis dengan berkas final yang tercatat.')
      : baris('Keutuhan berkas', 'buruk', 'Tidak cocok', 'Berkas berbeda dari yang tercatat. Hasil pindai atau penyimpanan ulang juga menghasilkan berkas berbeda, jadi ini belum tentu pemalsuan. Mintalah PDF asli kepada penerbit.')}
    ${p.tandaTangan === 'belum' ? belum('Tanda tangan digital') : p.tandaTangan === 'sesuai' ? baris('Tanda tangan digital', 'baik', 'Valid', `Ditandatangani oleh ${v.penandatangan.nama || 'pejabat'}${v.penandatangan.jabatan ? `, ${v.penandatangan.jabatan}` : ''}.`) : baris('Tanda tangan digital', 'buruk', 'Tidak valid', 'Tanda tangan tidak cocok dengan penandatangan yang tercatat.')}
    ${p.kewenangan === 'belum' ? belum('Kewenangan saat terbit') : p.kewenangan === 'sesuai' ? baris('Kewenangan saat terbit', 'baik', 'Berwenang', `Kewenangan nomor ${k.id}${k.pelimpahan ? ' (pelimpahan)' : ''}, berlaku ${tgl(k.mulai)} sampai ${tgl(k.selesai)}.${k.dicabutPada ? ` Dicabut ${jam(k.dicabutPada)}, setelah surat ini terbit, sehingga surat tidak ikut batal.` : ''}`) : baris('Kewenangan saat terbit', 'buruk', 'Tidak berwenang', 'Penandatangan tidak memiliki kewenangan yang berlaku ketika surat terbit.')}
    ${p.status === 'belum' ? belum('Status surat') : p.status === 'berlaku' ? baris('Status surat', 'baik', 'Berlaku', `Terbit ${jam(v.terbitPada)}. Tidak ada catatan pembatalan.`)
    : p.status === 'dibatalkan' ? baris('Status surat', 'buruk', 'Dibatalkan', `Dibatalkan ${jam(v.dibatalkanPada)}.${v.pengganti ? ` Digantikan oleh surat ${v.pengganti.nomor}.` : ''}`) : baris('Status surat', 'tunggu', 'Digantikan', v.pengganti ? `Digantikan oleh surat ${v.pengganti.nomor}.` : 'Sudah ada surat pengganti.')}
  </ul>
  ${v.pengganti && h`<p><a href="/v/${v.pengganti.ref}">Periksa surat pengganti</a></p>`}
  <details><summary>Bukti teknis</summary><dl class="hash">${v.hashBerkas && h`<dt>Hash berkas Anda</dt><dd>${v.hashBerkas}</dd>`}${v.bukti && h`<dt>Hash tercatat</dt><dd>${v.bukti.hash}</dd><dt>Alamat penandatangan</dt><dd>${v.penandatangan.alamat}</dd><dt>Kontrak</dt><dd>${v.bukti.kontrak} (chain ${v.bukti.jaringan})</dd>`}</dl></details></div>`;
}
function pasangUnggah(wadah) {
  const el = $('.unggah', wadah);
  const hasil = $('[data-hasil]', wadah);
  const periksa = async (f) => {
    if (!f) return;
    hasil.innerHTML = '<p>Memeriksa berkas…</p>';
    try {
      const r = await fetch(`/api/verifikasi?ref=${encodeURIComponent(refUrl())}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f });
      const d = await r.json();
      if (!r.ok) throw Object.assign(new Error(d.pesan), { status: r.status });
      hasil.innerHTML = hasilVerifikasi(d);
      $('.hasil', hasil).focus({ preventScroll: true });
      hasil.scrollIntoView({ block: 'nearest' });
    } catch (e) { hasil.innerHTML = h`<p class="peringatan">Verifikasi belum dapat diselesaikan. ${e.message}</p>`; }
  };
  $('input', el).onchange = (e) => { periksa(e.target.files[0]); e.target.value = ''; };
  el.ondragover = (e) => { e.preventDefault(); el.classList.add('seret'); };
  el.ondragleave = () => el.classList.remove('seret');
  el.ondrop = (e) => { e.preventDefault(); el.classList.remove('seret'); periksa(e.dataTransfer.files[0]); };
  return hasil;
}
const kotakUnggah = h`<label class="unggah">Pilih atau letakkan PDF asli di sini<span>Berkas hanya dihitung sidik jarinya dan tidak disimpan.</span><input type="file" accept="application/pdf,.pdf"></label><div data-hasil aria-live="polite"></div>`;

async function depan() {
  const ref = refUrl();
  document.title = 'Periksa surat - SAHIH';
  root.innerHTML = h`<div class="depan"><main class="periksa"><a class="merek" href="/">SAHIH</a>
    <h1>${ref ? 'Hasil pemeriksaan surat' : 'Periksa apakah surat Anda sahih'}</h1>
    <p>Pemeriksaan mencakup keutuhan berkas, tanda tangan digital, kewenangan pejabat saat surat terbit, dan status surat.</p>${kotakUnggah}</main>
    <aside class="masuk"><h2>Masuk untuk mengelola surat</h2><form>
      ${kIsian('username', 'Nama pengguna', { auto: 'username' })}${kIsian('sandi', 'Kata sandi', { tipe: 'password', auto: 'current-password' })}
      <p class="galat-form" role="alert"></p><div><button>Masuk</button></div></form></aside></div>`;
  formulir($('.masuk form'), async (n) => { await api('/masuk', n); history.replaceState(null, '', '/#/beranda'); await mulai(); });
  const hasil = pasangUnggah(root);
  if (ref) {
    try { hasil.innerHTML = hasilVerifikasi(await api(`/verifikasi/${encodeURIComponent(ref)}`)); } catch (e) {
      hasil.innerHTML = h`<p class="peringatan">${e.status === 404 ? '' : 'Verifikasi belum dapat diselesaikan. '}${e.message}</p>`;
    }
  }
}

// ------------------------------------------------------------------ halaman
const MENU = [
  ['beranda', 'Beranda', null], ['surat-masuk', 'Surat masuk', ['staf', 'pemeriksa', 'pejabat', 'auditor']], ['surat-keluar', 'Surat keluar', ['staf', 'pemeriksa', 'pejabat', 'pemberi', 'auditor']],
  ['kewenangan', 'Kewenangan', ['admin', 'pemberi', 'pejabat', 'auditor']], ['arsip', 'Arsip', ['staf', 'pemeriksa', 'pejabat', 'pemberi', 'auditor']],
  ['audit', 'Audit', ['auditor']], ['pengaturan', 'Pengaturan', ['admin']], ['verifikasi', 'Verifikasi', null],
];
const bisa = (m) => !m[2] || m[2].includes(A.saya.peran);
const adalah = (...p) => p.includes(A.saya.peran);
const kepala = (judul, kanan = '') => h`<header class="kepala"><h1>${judul}</h1><div class="baris">${kanan}</div></header>`;

const barisKeluar = (s) => h`<tr><td><a href="#/surat-keluar/${s.id}">${s.nomor}</a><br><span class="pudar kecil">${s.jenis}</span></td><td>${s.perihal}<br><span class="pudar kecil">Kepada ${s.penerima}</span></td><td>${s.unit}</td><td>${st(s.status)}</td></tr>`;
const barisMasuk = (s) => h`<tr><td><a href="#/surat-masuk/${s.id}">${s.nomor}</a><br><span class="pudar kecil">${tgl(s.tanggal)}</span></td><td>${s.perihal}<br><span class="pudar kecil">Dari ${s.pengirim}</span></td><td>${s.tujuan}</td><td>${st(s.status)}</td></tr>`;
const K_KELUAR = ['Nomor', 'Perihal', 'Unit kerja', 'Status'];
const K_MASUK = ['Nomor', 'Perihal', 'Tujuan', 'Status'];

const hal = {
  async beranda() {
    const { saya } = A;
    const keluar = bisa(MENU[2]) ? await api('/surat-keluar') : [];
    const masuk = bisa(MENU[1]) ? await api('/surat-masuk') : [];
    const kw = bisa(MENU[3]) ? await api('/kewenangan') : [];
    const tugasKeluar = keluar.filter((s) => ({ staf: ['DRAF', 'REVISI'].includes(s.status) && s.pembuatId === saya.id, pemeriksa: s.status === 'DIPERIKSA', pejabat: s.status === 'SIAP_TTD' || (s.status === 'TERTUNDA' && s.final.penandatanganId === saya.id) }[saya.peran]));
    const tugasMasuk = masuk.filter((s) => (s.tujuanId === saya.id && s.status === 'BARU') || s.disposisi.some((x) => x.kepadaId === saya.id && x.status !== 'SELESAI'));
    const tugasKw = saya.peran === 'pemberi' ? kw.filter((k) => k.status === 'DIAJUKAN') : [];
    const ada = tugasKeluar.length + tugasMasuk.length + tugasKw.length;
    return [h`${kepala(`Halo, ${saya.nama}`)}
      <p>${ada ? `Ada ${ada} hal yang menunggu tindakan Anda.` : 'Tidak ada yang menunggu tindakan Anda saat ini.'}</p>
      ${tugasKw.length > 0 && h`<section><h2>Permohonan kewenangan</h2>${tabelKewenangan(tugasKw)}</section>`}
      ${tugasKeluar.length > 0 && h`<section><h2>Surat keluar</h2>${tabel(K_KELUAR, tugasKeluar.map(barisKeluar))}</section>`}
      ${tugasMasuk.length > 0 && h`<section><h2>Surat masuk dan disposisi</h2>${tabel(K_MASUK, tugasMasuk.map(barisMasuk))}</section>`}
      <section><h2>Akun Anda</h2><dl><dt>Peran</dt><dd>${PERAN[saya.peran]}</dd><dt>Jabatan</dt><dd>${saya.jabatan}</dd><dt>Unit kerja</dt><dd>${A.unit.find((u) => u.id === saya.unitId).nama}</dd><dt>Alamat blockchain</dt><dd class="hash">${saya.alamat}</dd></dl></section>`, pasangKewenangan];
  },

  async 'surat-masuk'() {
    const d = await api('/surat-masuk');
    return [h`${kepala('Surat masuk', adalah('staf') && h`<a class="tombol" href="#/surat-masuk/baru">Catat surat masuk</a>`)}${tabel(K_MASUK, d.map(barisMasuk), adalah('staf') ? 'Belum ada surat masuk. Catat surat pertama yang diterima.' : 'Belum ada surat masuk untuk Anda.')}`];
  },
  async 'surat-masuk/baru'() {
    const pejabat = A.pengguna.filter((p) => p.peran === 'pejabat' && p.aktif);
    return [h`${kepala('Catat surat masuk')}<form><div class="dua">${kIsian('nomor', 'Nomor surat', { maks: 100 })}${kIsian('tanggal', 'Tanggal surat', { tipe: 'date', nilai: hari() })}</div>
      ${kIsian('pengirim', 'Pengirim', { maks: 150 })}${kIsian('perihal', 'Perihal', { maks: 250 })}<div class="dua">${kPilih('tujuanId', 'Teruskan kepada', pejabat.map((p) => [p.id, `${p.nama} (${p.jabatan})`]))}${kSifat()}</div>
      ${kBerkas('berkas', 'Berkas surat', { wajib: true })}<p class="pudar">Pencatatan ini tidak membuktikan keaslian surat dari luar.</p><p class="galat-form" role="alert"></p><div><button>Catat surat</button></div></form>`,
    () => formulir($('form', root), async (n) => { const r = await api('/surat-masuk', n); kabar('Surat masuk tercatat.'); location.hash = `#/surat-masuk/${r.id}`; })];
  },
  async 'surat-masuk/:id'(id) {
    const s = await api(`/surat-masuk/${id}`);
    const { saya } = A;
    const bolehDisposisi = saya.peran === 'pejabat' && s.akses === 'penuh';
    const dispo = (x) => h`<div class="disposisi"><div class="kepala"><h3>${x.dari} kepada ${x.kepada}</h3>${st(x.status)}</div>${x.instruksi && h`<p>${x.instruksi}</p>`}<p class="kecil ${x.status !== 'SELESAI' && x.tenggat < hari() ? 's-buruk' : 'pudar'}">Tenggat ${tgl(x.tenggat)}${x.status !== 'SELESAI' && x.tenggat < hari() ? ', sudah lewat' : ''}</p>
      ${x.tindakLanjut.length > 0 && h`<ul class="daftar">${x.tindakLanjut.map((t) => h`<li>${t.catatan} <span class="pudar kecil">${t.oleh}, ${jam(t.waktu)}</span>${t.berkas && h`<br>${tautan(t.berkas)}`}</li>`)}</ul>`}
      ${x.kepadaId === saya.id && x.status !== 'SELESAI' && h`<button data-lanjut="${x.id}">Perbarui tindak lanjut</button>`}</div>`;
    return [h`${kepala(s.perihal, st(s.status))}<div class="rinci"><div>
      <dl><dt>Nomor</dt><dd>${s.nomor}</dd><dt>Pengirim</dt><dd>${s.pengirim}</dd><dt>Tanggal surat</dt><dd>${tgl(s.tanggal)}</dd><dt>Tujuan</dt><dd>${s.tujuan}</dd><dt>Sifat</dt><dd>${s.sifat === 'rahasia' ? 'Rahasia' : 'Biasa'}</dd><dt>Berkas</dt><dd>${s.berkas ? tautan(s.berkas) : 'Tidak tersedia untuk peran Anda'}</dd></dl>
      <section><h2>Disposisi</h2>${s.disposisi.length ? s.disposisi.map(dispo) : h`<p class="kosong">Belum ada disposisi.</p>`}
      ${bolehDisposisi && h`<div class="baris"><button data-dispo>Beri disposisi</button>${s.status === 'BARU' && s.tujuanId === saya.id && h`<button class="kedua" data-selesai>Tutup tanpa disposisi</button>`}</div>`}</section></div>
      <section><h2>Riwayat</h2>${riwayat(s.riwayat)}</section></div>`,
    () => {
      klik('[data-dispo]', () => dialog({
        judul: 'Beri disposisi', tombol: 'Kirim disposisi',
        kolom: h`${kPilih('kepadaId', 'Penerima', A.pengguna.filter((p) => p.aktif && p.id !== saya.id && ['staf', 'pemeriksa', 'pejabat'].includes(p.peran)).map((p) => [p.id, `${p.nama} (${p.jabatan})`]))}${kTeks('instruksi', 'Instruksi')}${kIsian('tenggat', 'Tenggat', { tipe: 'date', nilai: hari(3) })}`,
      }, async (n) => { await api(`/surat-masuk/${id}/disposisi`, n); selesai('Disposisi terkirim.'); }));
      klik('[data-selesai]', async () => { await api(`/surat-masuk/${id}/selesai`, {}); selesai('Surat ditutup.'); });
      klik('[data-lanjut]', (b) => dialog({
        judul: 'Perbarui tindak lanjut', tombol: 'Simpan tindak lanjut',
        kolom: h`${kPilih('status', 'Status', [['DIKERJAKAN', 'Dikerjakan'], ['SELESAI', 'Selesai']])}${kTeks('catatan', 'Catatan')}${kBerkas('berkas', 'Hasil tindak lanjut (opsional)')}`,
      }, async (n) => { await api(`/surat-masuk/${id}/disposisi/${b.dataset.lanjut}`, n); selesai('Tindak lanjut tersimpan.'); }));
    }];
  },

  async 'surat-keluar'() {
    const d = await api('/surat-keluar');
    return [h`${kepala('Surat keluar', adalah('staf') && h`<a class="tombol" href="#/surat-keluar/baru">Buat draf</a>`)}${tabel(K_KELUAR, d.map(barisKeluar), { staf: 'Belum ada surat keluar. Buat draf pertama.', pejabat: 'Belum ada surat dalam cakupan kewenangan Anda.' }[A.saya.peran] || 'Belum ada surat keluar yang dapat Anda lihat.')}`];
  },
  'surat-keluar/baru': () => formSurat(null, null),
  'surat-keluar/:id/ubah': async (id) => formSurat(await api(`/surat-keluar/${id}`), null),
  'surat-keluar/:id/ganti': async (id) => formSurat(null, await api(`/surat-keluar/${id}`)),
  async 'surat-keluar/:id'(id) {
    const s = await api(`/surat-keluar/${id}`);
    const { saya } = A;
    const penuh = s.akses === 'penuh';
    const staf = saya.peran === 'staf' && penuh;
    const milikku = s.final?.penandatanganId === saya.id;
    const catatanRevisi = s.status === 'REVISI' && [...s.riwayat].reverse().find((r) => r.aksi.startsWith('Mengembalikan'));
    const url = (a) => `/surat-keluar/${id}/${a}`;
    let aksi = '';
    if (staf && ['DRAF', 'REVISI'].includes(s.status)) aksi = h`${catatanRevisi && h`<p><strong>Catatan revisi:</strong> ${catatanRevisi.catatan}</p>`}<div class="baris"><button data-a="ajukan">Ajukan pemeriksaan</button><a class="tombol kedua" href="#/surat-keluar/${id}/ubah">Ubah draf</a></div>`;
    else if (staf && s.status === 'SIAP_TTD') aksi = h`<p>Mengubah draf akan menggugurkan persetujuan, dan surat harus diperiksa kembali.</p><a class="tombol kedua" href="#/surat-keluar/${id}/ubah">Ubah draf</a>`;
    else if (saya.peran === 'pemeriksa' && s.status === 'DIPERIKSA') aksi = h`<p>Periksa isi, format, kelengkapan, dan tujuan surat versi ${s.versi}.</p><div class="baris"><button data-a="setuju">Setujui versi ${s.versi}</button><button class="kedua" data-a="revisi">Kembalikan untuk revisi</button></div>`;
    else if (saya.peran === 'pejabat' && s.status === 'SIAP_TTD') {
      aksi = s.rantaiGagal ? h`<p>${s.rantaiGagal}</p>` : h`${s.kewenanganSaya ? h`<p>Anda berwenang dengan kewenangan nomor ${s.kewenanganSaya.chainId}${s.kewenanganSaya.pelimpahan && ' (pelimpahan)'}, berlaku sampai ${tgl(s.kewenanganSaya.selesai)}.</p>` : h`<p>Kewenangan Anda untuk unit dan jenis surat ini tidak sedang berlaku, sehingga surat tidak dapat ditandatangani.</p>`}<div class="baris">${s.kewenanganSaya && h`<button data-a="ttd">Tanda tangani dan terbitkan</button>`}<button class="kedua" data-a="kembalikan">Kembalikan untuk revisi</button></div>`;
    } else if (s.status === 'TERTUNDA') aksi = h`<p><strong>Surat belum tercatat di blockchain dan belum boleh didistribusikan.</strong> ${s.final.galat}</p>${milikku && h`<div class="baris"><button data-a="ulang">Coba catat lagi</button><button class="kedua" data-a="tarik">Tarik tanda tangan</button></div>`}`;
    const bisaBatal = ['TERBIT', 'DIGANTI'].includes(s.status) && (saya.peran === 'pemberi' || (saya.peran === 'pejabat' && s.kewenanganSaya));
    const bisaGanti = staf && ['TERBIT', 'DIBATALKAN'].includes(s.status) && !s.digantikanOlehId;

    return [h`${kepala(s.perihal, st(s.status))}<div class="rinci"><div>${aksi && h`<div class="tindakan">${aksi}</div>`}
      <dl><dt>Nomor</dt><dd>${s.nomor}</dd><dt>Jenis surat</dt><dd>${s.jenis}</dd><dt>Unit kerja</dt><dd>${s.unit}</dd><dt>Kepada</dt><dd>${s.penerima}</dd><dt>Sifat</dt><dd>${s.sifat === 'rahasia' ? 'Rahasia' : 'Biasa'}</dd><dt>Penyusun</dt><dd>${s.pembuat}</dd>
        ${s.menggantikan && h`<dt>Menggantikan</dt><dd><a href="#/surat-keluar/${s.menggantikanId}">${s.menggantikan}</a></dd>`}${s.digantikanOleh && h`<dt>Digantikan oleh</dt><dd><a href="#/surat-keluar/${s.digantikanOlehId}">${s.digantikanOleh}</a></dd>`}
        ${s.lampiran?.length > 0 && h`<dt>Lampiran</dt><dd>${s.lampiran.map((b) => h`<div>${tautan(b)}</div>`)}</dd>`}</dl>
      ${penuh ? h`<div class="surat">${s.isi}</div>` : h`<p class="kosong">Peran Anda hanya melihat identitas dan riwayat surat, bukan isinya.</p>`}
      ${s.riwayatVersi?.length > 0 && h`<details><summary>${s.riwayatVersi.length} versi yang pernah diajukan</summary>${s.riwayatVersi.map((v) => h`<details><summary>Versi ${v.versi}, ${jam(v.waktu)}</summary><p>Kepada ${v.penerima}. Perihal: ${v.perihal}.</p><div class="surat">${v.isi}</div></details>`)}</details>`}
      ${s.final?.txHash && s.status !== 'TERTUNDA' && h`<section><h2>Bukti penerbitan</h2><dl><dt>Penandatangan</dt><dd>${s.final.penandatangan}, ${s.final.jabatanPejabat}</dd><dt>Kewenangan</dt><dd>Nomor ${s.final.kewenanganId}</dd><dt>Hash berkas</dt><dd class="hash">${s.final.hash}</dd><dt>Transaksi</dt><dd class="hash">${s.final.txHash}</dd></dl><br>
        <div class="baris">${penuh && h`<a class="tombol" href="/api/berkas/${s.final.berkasId}?unduh">Unduh PDF final</a>`}<a class="tombol kedua" href="/v/${s.ref}" target="_blank">Buka halaman verifikasi</a>${bisaGanti && h`<a class="tombol kedua" href="#/surat-keluar/${id}/ganti">Buat surat pengganti</a>`}${bisaBatal && h`<button class="bahaya" data-a="batal">Batalkan surat</button>`}</div></section>`}
      </div><section><h2>Riwayat</h2>${riwayat(s.riwayat)}</section></div>`,
    () => {
      const hasil = (r, pesan) => { selesai(r.status === 'TERBIT' ? pesan : r.pesan || 'Status surat diperbarui.', r.status === 'TERTUNDA'); };
      const A_ = {
        ajukan: async () => { await api(url('ajukan'), {}); selesai('Surat diajukan ke pemeriksa.'); },
        setuju: async () => { await api(url('periksa'), { versi: s.versi, setuju: true }); selesai(`Versi ${s.versi} disetujui.`); },
        revisi: () => dialog({ judul: 'Kembalikan untuk revisi', kolom: kTeks('catatan', 'Catatan revisi'), tombol: 'Kembalikan surat' }, async (n) => { await api(url('periksa'), { ...n, versi: s.versi, setuju: false }); selesai('Surat dikembalikan ke staf.'); }),
        kembalikan: () => dialog({ judul: 'Kembalikan untuk revisi', kolom: kTeks('catatan', 'Catatan revisi'), tombol: 'Kembalikan surat' }, async (n) => { await api(url('kembalikan'), n); selesai('Surat dikembalikan ke staf.'); }),
        ttd: () => dialog({ judul: 'Tanda tangani dan terbitkan', isi: `Surat ${s.nomor} versi ${s.versi} akan dikunci dan buktinya dicatat permanen di blockchain.`, kolom: kSandi, tombol: 'Tanda tangani' }, async (n) => hasil(await api(url('tandatangani'), { ...n, versi: s.disetujuiVersi }), 'Surat terbit dan tercatat di blockchain.')),
        ulang: () => dialog({ judul: 'Coba catat lagi', kolom: kSandi, tombol: 'Catat ke blockchain' }, async (n) => hasil(await api(url('catat-ulang'), n), 'Surat terbit dan tercatat di blockchain.')),
        tarik: async () => { const r = await api(url('tarik'), {}); selesai(r.pesan || 'Tanda tangan ditarik.'); },
        batal: () => dialog({ judul: 'Batalkan surat', isi: 'Pembatalan dicatat permanen. Bukti penerbitan sebelumnya tetap tersimpan.', bahaya: true, tombol: 'Batalkan surat', kolom: h`${kTeks('alasan', 'Alasan')}${kIsian('dasar', 'Dasar keputusan')}${kSandi}` }, async (n) => { await api(url('batalkan'), n); selesai('Surat dibatalkan.'); }),
      };
      klik('[data-a]', (b) => A_[b.dataset.a]());
    }];
  },

  async kewenangan() {
    const d = await api('/kewenangan');
    return [h`${kepala('Kewenangan tanda tangan', adalah('admin') && h`<a class="tombol" href="#/kewenangan/baru">Ajukan kewenangan</a>`)}
      <p>Kewenangan berlaku untuk satu unit kerja, satu jenis surat, dan satu periode. Pencabutan hanya mencegah penerbitan baru.</p>${tabelKewenangan(d)}`, pasangKewenangan];
  },
  async 'kewenangan/baru'() {
    const utama = (await api('/kewenangan')).filter((k) => !k.indukId && ['AKTIF', 'BELUM_MULAI'].includes(k.status));
    const pejabat = A.pengguna.filter((p) => p.peran === 'pejabat' && p.aktif);
    return [h`${kepala('Ajukan kewenangan')}<form>
      ${kPilih('indukId', 'Bentuk kewenangan', [['', 'Kewenangan utama'], ...utama.map((k) => [k.id, `Pelimpahan dari ${k.pejabat}: ${k.jenis}, ${k.unit}, sampai ${tgl(k.selesai)}`])], '', { opsional: true })}
      ${kPilih('pejabatId', 'Pejabat penerima', pejabat.map((p) => [p.id, `${p.nama} (${p.jabatan})`]))}
      <div class="dua" data-cakupan>${kPilih('unitId', 'Unit kerja', opsi(A.unit))}${kPilih('jenisId', 'Jenis surat', opsi(A.jenis))}</div>
      <div class="dua">${kIsian('mulai', 'Berlaku mulai', { tipe: 'date', nilai: hari() })}${kIsian('selesai', 'Berlaku sampai', { tipe: 'date', nilai: hari(180) })}</div>
      ${kIsian('dasar', 'Dokumen dasar penugasan', { ket: 'Contoh: SK Rektor nomor 01/2026' })}${kBerkas('berkas', 'Berkas dasar penugasan (opsional)')}
      <p class="galat-form" role="alert"></p><div><button>Ajukan kewenangan</button></div></form>`,
    () => {
      const f = $('form', root);
      f.indukId.onchange = () => { $('[data-cakupan]').hidden = Boolean(f.indukId.value); const k = utama.find((x) => x.id === f.indukId.value); if (k) f.selesai.value = new Date(k.selesai + 7 * 3600e3).toISOString().slice(0, 10); };
      formulir(f, async (n) => { await api('/kewenangan', n); kabar('Permohonan dikirim ke pemberi kewenangan.'); location.hash = '#/kewenangan'; });
    }];
  },

  async arsip(_, q) {
    const d = await api(`/arsip?${q}`);
    const st_ = ['DRAF', 'DIPERIKSA', 'REVISI', 'SIAP_TTD', 'TERTUNDA', 'TERBIT', 'DIBATALKAN', 'DIGANTI', 'BARU', 'DIPROSES', 'SELESAI'].map((k) => [k, STATUS[k][0]]);
    return [h`${kepala('Arsip')}<form class="saring">${kIsian('q', 'Nomor, perihal, atau pihak', { opsional: true, nilai: q.get('q') })}${kPilih('unitId', 'Unit kerja', [['', 'Semua'], ...opsi(A.unit)], q.get('unitId'), { opsional: true })}${kPilih('status', 'Status', [['', 'Semua'], ...st_], q.get('status'), { opsional: true })}
      ${kIsian('dari', 'Dari tanggal', { tipe: 'date', opsional: true, nilai: q.get('dari') })}${kIsian('sampai', 'Sampai tanggal', { tipe: 'date', opsional: true, nilai: q.get('sampai') })}<button>Cari</button><p class="galat-form" role="alert"></p></form>
      ${tabel(['Tanggal', 'Nomor', 'Perihal', 'Pihak', 'Status'], d.map((s) => h`<tr><td class="rapat">${tgl(s.tanggal)}</td><td><a href="#/surat-${s.arah}/${s.id}">${s.nomor}</a><br><span class="pudar kecil">Surat ${s.arah}</span></td><td>${s.perihal}</td><td>${s.pihak}</td><td>${st(s.status)}</td></tr>`), 'Tidak ada surat yang cocok. Kurangi saringan pencarian.')}`,
    () => formulir($('form', root), async (n) => { location.hash = `#/arsip?${new URLSearchParams(Object.entries(n).filter(([, v]) => v))}`; })];
  },

  async audit() {
    const d = await api('/audit');
    const N = { KewenanganDiberikan: 'Kewenangan diberikan', KewenanganDicabut: 'Kewenangan dicabut', SuratDiterbitkan: 'Surat diterbitkan', SuratDibatalkan: 'Surat dibatalkan', SuratDigantikan: 'Surat digantikan' };
    return [h`${kepala('Audit')}<section><h2>Bukti di blockchain</h2><p>Dibaca langsung dari kontrak. Catatan ini tidak dapat diubah lewat aplikasi.</p>${d.galat ? h`<p class="peringatan">${d.galat}</p>` : tabel(['Waktu', 'Peristiwa', 'Objek', 'Pihak', 'Transaksi'], d.bukti.map((e) => h`<tr><td class="rapat">${jam(e.waktu)}</td><td>${N[e.nama]}</td><td>${e.objek}</td><td>${e.pihak}</td><td class="hash" title="${e.txHash}">Blok ${e.blok}, ${e.txHash.slice(0, 12)}…</td></tr>`), 'Belum ada peristiwa.')}</section>
      <section><h2>Log operasional</h2><p>Tersimpan di basis data aplikasi dan tidak dijamin oleh blockchain. Menampilkan paling banyak 500 catatan terakhir.</p>${tabel(['Waktu', 'Pengguna', 'Aksi', 'Objek', 'Keterangan'], d.log.map((l) => h`<tr><td class="rapat">${jam(l.waktu)}</td><td>${l.pengguna}</td><td>${l.aksi}</td><td>${l.objek}</td><td>${l.keterangan}</td></tr>`), 'Belum ada catatan.')}</section>`];
  },

  async pengaturan() {
    const kodeNama = h`${kIsian('kode', 'Kode', { maks: 10 })}${kIsian('nama', 'Nama', { maks: 100 })}`;
    const daftar = (judul, d, k) => h`<section><div class="kepala"><h2>${judul}</h2><button class="kedua" data-tambah="${k}">Tambah ${judul.toLowerCase()}</button></div>${tabel(['Kode', 'Nama'], d.map((x) => h`<tr><td>${x.id}</td><td>${x.nama}</td></tr>`))}</section>`;
    return [h`${kepala('Pengaturan')}<section><div class="kepala"><h2>Pengguna</h2><button data-tambah="pengguna">Tambah pengguna</button></div>
      ${tabel(['Nama', 'Peran', 'Unit kerja', 'Status', ''], A.pengguna.map((p) => h`<tr><td><strong>${p.nama}</strong><br><span class="pudar kecil">${p.username}, ${p.jabatan}</span></td><td>${PERAN[p.peran]}</td><td>${A.unit.find((u) => u.id === p.unitId).nama}</td><td>${p.aktif ? h`<span class="status s-baik">Aktif</span>` : h`<span class="status s-netral">Nonaktif</span>`}</td><td>${p.id !== A.saya.id && p.peran !== 'pemberi' && h`<button class="teks" data-aktif="${p.id}" data-ke="${p.aktif ? '' : '1'}">${p.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button>`}</td></tr>`))}</section>
      ${daftar('Unit kerja', A.unit, 'unit')}${daftar('Jenis surat', A.jenis, 'jenis')}`,
    () => {
      const segarkan = async (pesan) => { A = await api('/awal'); selesai(pesan); };
      klik('[data-tambah]', (b) => {
        const k = b.dataset.tambah;
        dialog({
          judul: b.textContent, tombol: 'Simpan',
          kolom: k !== 'pengguna' ? kodeNama : h`${kIsian('nama', 'Nama', { maks: 100 })}${kIsian('username', 'Nama pengguna', { maks: 40 })}${kIsian('jabatan', 'Jabatan', { maks: 100 })}<div class="dua">${kPilih('peran', 'Peran', Object.entries(PERAN).filter(([p]) => p !== 'pemberi'), 'staf')}${kPilih('unitId', 'Unit kerja', opsi(A.unit))}</div>${kIsian('sandi', 'Kata sandi awal', { tipe: 'password', auto: 'new-password', ket: 'Minimal 8 karakter' })}`,
        }, async (n) => { await api(`/${k}`, n); await segarkan('Data tersimpan.'); });
      });
      klik('[data-aktif]', async (b) => { await api(`/pengguna/${b.dataset.aktif}/aktif`, { aktif: Boolean(b.dataset.ke) }); await segarkan('Status pengguna diperbarui.'); });
    }];
  },
  verifikasi: async () => [h`${kepala('Verifikasi surat')}<p>Unggah PDF asli untuk memeriksa keutuhan berkas, tanda tangan, kewenangan, dan statusnya.</p>${kotakUnggah}`, () => pasangUnggah(root)],
};

function formSurat(s, lama) {
  const x = s || lama || {};
  return [h`${kepala(s ? `Ubah draf ${s.nomor}` : lama ? 'Buat surat pengganti' : 'Buat draf surat')}
    ${lama && h`<p class="peringatan">Surat ini menggantikan ${lama.nomor}. Surat lama tetap tersimpan dan ditandai digantikan setelah surat baru terbit.</p>`}
    <form>${!s && !lama && h`<div class="dua">${kPilih('unitId', 'Unit kerja', opsi(A.unit), A.saya.unitId)}${kPilih('jenisId', 'Jenis surat', opsi(A.jenis))}</div>`}
    ${kIsian('penerima', 'Kepada', { nilai: x.penerima, maks: 250 })}${kIsian('perihal', 'Perihal', { nilai: x.perihal, maks: 250 })}${kSifat(x.sifat)}
    <label>Isi surat<textarea class="isi" name="isi" required maxlength="20000">${x.isi}</textarea></label>
    ${s?.lampiran.length > 0 && h`<div><strong>Lampiran saat ini</strong>${s.lampiran.map((b) => h`<label class="pilih"><input type="checkbox" name="lampiranLama" value="${b.id}" checked>${b.nama}</label>`)}</div>`}
    ${kBerkas('lampiranBaru', 'Tambah lampiran (opsional)', { banyak: true })}<p class="galat-form" role="alert"></p><div><button>Simpan draf</button></div></form>`,
  () => formulir($('form', root), async (n) => {
    const r = s ? (await api(`/surat-keluar/${s.id}/ubah`, n), s) : await api('/surat-keluar', { ...n, menggantikanId: lama?.id });
    kabar('Draf tersimpan.'); location.hash = `#/surat-keluar/${r.id}`;
  })];
}

function tabelKewenangan(d) {
  return tabel(['Nomor', 'Pejabat', 'Cakupan', 'Periode', 'Status', ''], d.map((k) => h`<tr><td>${k.chainId || '-'}</td><td><strong>${k.pejabat}</strong>${k.indukId && h`<br><span class="pudar kecil">Pelimpahan dari nomor ${k.indukChainId}</span>`}</td><td>${k.jenis}<br><span class="pudar kecil">${k.unit}</span></td>
    <td>${tgl(k.mulai)} sampai ${tgl(k.selesai)}<br><span class="pudar kecil">Dasar: ${k.dasar}</span>${k.berkas && h`<br>${tautan(k.berkas)}`}</td><td>${st(k.status)}${k.alasan && h`<br><span class="pudar kecil">${k.alasan}</span>`}</td>
    <td>${adalah('pemberi') && h`<div class="baris">${k.status === 'DIAJUKAN' && h`<button data-kw="setujui" data-id="${k.id}">Sahkan</button><button class="kedua" data-kw="tolak" data-id="${k.id}">Tolak</button>`}${['AKTIF', 'BELUM_MULAI'].includes(k.status) && h`<button class="bahaya" data-kw="cabut" data-id="${k.id}">Cabut</button>`}</div>`}</td></tr>`), adalah('admin') ? 'Belum ada kewenangan. Ajukan kewenangan agar pejabat dapat menandatangani surat.' : 'Belum ada kewenangan.');
}
function pasangKewenangan() {
  const D = {
    setujui: { judul: 'Sahkan kewenangan', isi: 'Kewenangan akan dicatat permanen di blockchain atas nama Anda.', kolom: kSandi, tombol: 'Sahkan', pesan: 'Kewenangan tercatat di blockchain.' },
    tolak: { judul: 'Tolak permohonan', kolom: kTeks('alasan', 'Alasan'), tombol: 'Tolak permohonan', bahaya: true, pesan: 'Permohonan ditolak.' },
    cabut: { judul: 'Cabut kewenangan', isi: 'Pejabat tidak dapat menerbitkan surat baru dengan kewenangan ini, termasuk melalui pelimpahannya. Surat yang sudah terbit tidak ikut batal.', kolom: h`${kTeks('alasan', 'Alasan')}${kSandi}`, tombol: 'Cabut kewenangan', bahaya: true, pesan: 'Kewenangan dicabut.' },
  };
  klik('[data-kw]', (b) => { const x = D[b.dataset.kw]; dialog(x, async (n) => { await api(`/kewenangan/${b.dataset.id}/${b.dataset.kw}`, n); selesai(x.pesan); }); });
}

// -------------------------------------------------------------------- kerangka
function klik(q, fn) {
  root.querySelectorAll(q).forEach((b) => {
    b.onclick = async () => { b.disabled = true; try { await fn(b); } catch (e) { kabar(e.message, true); } finally { b.disabled = false; } };
  });
}
const selesai = (pesan, galat) => { kabar(pesan, galat); tampil(); };

let urutan = 0;
async function tampil() {
  if (!A) return;
  const giliran = ++urutan;
  const [jalur, query = ''] = (location.hash.slice(2) || 'beranda').split('?');
  const bagian = jalur.split('/');
  const menu = MENU.find((m) => m[0] === bagian[0] && bisa(m)) || MENU[0];
  let kunciHal = jalur; let id;
  if (!Object.hasOwn(hal, jalur)) { id = bagian[1]; kunciHal = [bagian[0], ':id', ...bagian.slice(2)].join('/'); }
  if (bagian[0] !== menu[0] || !Object.hasOwn(hal, kunciHal)) kunciHal = 'beranda';
  let isi; let pasang;
  try { [isi, pasang] = await hal[kunciHal](id, new URLSearchParams(query)); } catch (e) {
    if (!A) return;
    isi = h`${kepala('Halaman tidak dapat dibuka')}<p class="peringatan">${e.message}</p><a href="#/beranda">Kembali ke beranda</a>`;
  }
  if (giliran !== urutan) return;
  document.title = `${menu[1]} - SAHIH`;
  root.innerHTML = h`<div class="kerangka"><div class="sisi"><div class="sisi-isi"><a class="merek" href="#/beranda">SAHIH</a><p class="instansi">${A.instansi}</p>
    <nav aria-label="Menu utama">${MENU.filter(bisa).map((m) => h`<a href="#/${m[0]}" ${m === menu ? new Html('aria-current="page"') : ''}>${m[1]}</a>`)}</nav>
    <div class="akun"><strong>${A.saya.nama}</strong>${PERAN[A.saya.peran]}<div class="baris"><button class="teks" data-sandi>Ubah sandi</button><button class="teks" data-keluar>Keluar</button></div></div></div></div><main class="lembar">${isi}</main></div>`;
  klik('[data-keluar]', async () => { await api('/keluar', {}); A = null; history.replaceState(null, '', '/'); depan(); });
  klik('[data-sandi]', () => dialog({ judul: 'Ubah kata sandi', tombol: 'Simpan kata sandi', kolom: h`${kIsian('lama', 'Kata sandi sekarang', { tipe: 'password', auto: 'current-password' })}${kIsian('baru', 'Kata sandi baru', { tipe: 'password', auto: 'new-password', ket: 'Minimal 8 karakter. Sandi yang hilang tidak dapat dipulihkan karena melindungi kunci tanda tangan.' })}` }, async (n) => { await api('/sandi', n); kabar('Kata sandi diperbarui.'); }));
  pasang?.();
}
async function mulai() {
  if (refUrl()) { depan(); return; }
  try { A = await api('/awal'); } catch { depan(); return; }
  tampil();
}
addEventListener('hashchange', () => { scrollTo(0, 0); tampil(); });
mulai();
