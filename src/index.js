const path = require('path');
const { bukaStore } = require('./store');
const { bukaRantai } = require('./chain');
const { isiAwal, SANDI_DEMO } = require('./seed');
const { buatApp } = require('./app');

async function mulai({ dataDir, port, host, baseUrl, portRantai, env }) {
  const store = bukaStore(dataDir);
  isiAwal(store);
  const rantai = await bukaRantai({ dataDir, store, env, portRantai, alamatPemberi: store.data.pengguna.find((p) => p.peran === 'pemberi').alamat });
  const { app, sinkronkan } = buatApp({ store, rantai, baseUrl });
  await sinkronkan();
  const server = await new Promise((ok, gagal) => { const s = app.listen(port, host, () => ok(s)); s.on('error', gagal); });
  return { store, rantai, server, async tutup() { server.closeAllConnections(); await new Promise((r) => server.close(r)); await rantai.tutup(); } };
}

if (require.main === module) {
  try { process.loadEnvFile(path.join(__dirname, '..', '.env')); } catch { /* .env bersifat opsional */ }
  const env = process.env;
  const port = Number(env.PORT || 3000);
  const baseUrl = (env.BASE_URL || `http://localhost:${port}`).replace(/\/$/, '');
  mulai({ dataDir: path.join(__dirname, '..', 'data'), port, host: env.HOST || '127.0.0.1', baseUrl, portRantai: Number(env.CHAIN_PORT || 8545), env })
    .then((a) => {
      console.log(`\nSAHIH siap di ${baseUrl}`);
      console.log(`Kontrak   : ${a.rantai.info.alamat} (chain ${a.rantai.info.chainId})`);
      console.log(`Akun demo : admin, pemberi, dekan, wadek, pemeriksa, staf, staf.ti, auditor (sandi awal: ${SANDI_DEMO})\n`);
      const henti = () => a.tutup().finally(() => process.exit(0));
      process.on('SIGINT', henti);
      process.on('SIGTERM', henti);
    })
    .catch((e) => { console.error(`Gagal memulai: ${e.message}`); process.exit(1); });
}

module.exports = { mulai };
