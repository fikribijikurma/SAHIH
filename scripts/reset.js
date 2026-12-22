// Menghapus seluruh data lokal (basis data, berkas, dan rantai lokal).
const fs = require('fs');
const path = require('path');
fs.rmSync(path.join(__dirname, '..', 'data'), { recursive: true, force: true });
console.log('Folder data dihapus. Jalankan "npm start" untuk memulai dari awal.');
