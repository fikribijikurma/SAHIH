// Membuat berkas PDF final: isi surat, daftar lampiran beserta hash-nya, dan QR verifikasi.
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');

const tanggal = (ms) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' }).format(ms);

async function buatPdf({ instansi, unit, jenis, surat, lampiran, pejabat, kewenanganId, url, waktu }) {
  const qr = await QRCode.toBuffer(url, { margin: 0, width: 360, errorCorrectionLevel: 'M' });
  const doc = new PDFDocument({ size: 'A4', margins: { top: 60, bottom: 60, left: 72, right: 72 }, info: { Title: `${jenis} ${surat.nomor}`, Author: instansi } });
  const potongan = [];
  doc.on('data', (d) => potongan.push(d));
  const selesai = new Promise((ok, gagal) => { doc.on('end', () => ok(Buffer.concat(potongan))); doc.on('error', gagal); });

  const kiri = 72;
  const lebar = doc.page.width - 144;
  const sisa = (t) => { if (doc.y + t > doc.page.height - 60) doc.addPage(); };

  doc.font('Times-Bold').fontSize(16).text(instansi, kiri, 60, { width: lebar, align: 'center' });
  doc.font('Times-Roman').fontSize(12).text(unit, { width: lebar, align: 'center' });
  doc.moveDown(0.6);
  doc.moveTo(kiri, doc.y).lineTo(kiri + lebar, doc.y).lineWidth(1.5).stroke();
  doc.moveDown(1.2);

  doc.font('Times-Bold').fontSize(13).text(jenis, { width: lebar, align: 'center' });
  doc.moveDown(1);
  doc.fontSize(11.5);
  const baris = [['Nomor', surat.nomor], ['Tanggal', tanggal(waktu)], ['Perihal', surat.perihal], ['Lampiran', lampiran.length ? `${lampiran.length} berkas` : '-'], ['Kepada', surat.penerima]];
  for (const [k, v] of baris) {
    const y = doc.y;
    doc.font('Times-Roman').text(k, kiri, y, { width: 70 });
    doc.text(`: ${v}`, kiri + 72, y, { width: lebar - 72 });
    doc.moveDown(0.2);
  }
  doc.moveDown(1);
  doc.text(surat.isi, kiri, doc.y, { width: lebar, lineGap: 3 });

  sisa(175);
  doc.moveDown(2);
  const y = doc.y;
  doc.image(qr, kiri, y, { width: 88 });
  doc.fontSize(8.5).text('Pindai untuk memeriksa status surat. Untuk memeriksa keutuhan, unggah berkas PDF asli di halaman verifikasi.', kiri, y + 94, { width: 170 });
  const kanan = kiri + lebar - 215;
  doc.fontSize(11.5).text(pejabat.jabatan, kanan, y, { width: 215 });
  doc.fontSize(9).fillColor('#444').text(`Ditandatangani secara digital\nKewenangan nomor ${kewenanganId}`, kanan, doc.y + 14, { width: 215 });
  doc.fillColor('#000').font('Times-Bold').fontSize(11.5).text(pejabat.nama, kanan, doc.y + 14, { width: 215 });
  doc.y = Math.max(doc.y, y + 135);

  if (lampiran.length) {
    sisa(60);
    doc.moveDown(1);
    doc.font('Times-Bold').fontSize(10.5).text('Lampiran yang ikut disahkan', kiri, doc.y, { width: lebar });
    lampiran.forEach((l, i) => {
      sisa(36);
      doc.font('Times-Roman').fontSize(10).text(`${i + 1}. ${l.nama}`, kiri, doc.y + 4, { width: lebar });
      doc.font('Courier').fontSize(7.5).text(`SHA-256 ${l.hash.slice(2)}`, { width: lebar });
    });
  }
  doc.end();
  return selesai;
}

module.exports = { buatPdf, tanggal };
