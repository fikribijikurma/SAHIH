// Penghubung ke blockchain. Tanpa RPC_URL, aplikasi menjalankan jaringan Ethereum lokal (Ganache)
// yang datanya tersimpan di data/chain sehingga riwayat tetap ada setelah aplikasi dimatikan.
const fs = require('fs');
const path = require('path');
const ethers = require('ethers');

const PESAN = {
  BukanPemberiKewenangan: 'Hanya pemberi kewenangan yang dapat melakukan tindakan ini.',
  PejabatTidakValid: 'Pejabat penerima kewenangan tidak valid.',
  PeriodeTidakValid: 'Periode kewenangan tidak valid atau sudah lewat.',
  PelimpahanTidakValid: 'Pelimpahan ditolak: cakupan dan periodenya harus berada di dalam kewenangan utama yang masih aktif, dan pelimpahan tidak dapat dilimpahkan kembali.',
  KewenanganTidakDitemukan: 'Kewenangan tidak ditemukan di blockchain.',
  SudahDicabut: 'Kewenangan sudah dicabut.',
  KewenanganTidakBerlaku: 'Kewenangan tidak berlaku: belum mulai, sudah berakhir, atau sudah dicabut.',
  DiLuarCakupan: 'Unit atau jenis surat berada di luar cakupan kewenangan.',
  HashKosong: 'Bukti yang dikirim ke blockchain tidak lengkap.',
  SuratSudahTercatat: 'Surat sudah tercatat di blockchain.',
  SuratTidakDitemukan: 'Surat tidak ditemukan di blockchain.',
  SuratSudahDibatalkan: 'Surat sudah dibatalkan.',
  SuratSudahDigantikan: 'Surat sudah memiliki pengganti.',
  TandaTanganTidakValid: 'Tanda tangan digital tidak cocok dengan pejabat.',
};

class KontrakMenolak extends Error {
  constructor(nama) {
    super(PESAN[nama] || `Kontrak menolak transaksi (${nama}).`);
    this.nama = nama;
    this.status = 409;
  }
}
class RantaiTidakTersedia extends Error {
  constructor(sebab) {
    super('Blockchain tidak dapat diakses. Coba lagi setelah jaringan tersedia.');
    this.status = 503;
    this.sebab = sebab;
  }
}

const kunci = (teks) => ethers.id(teks);

async function bukaRantai({ dataDir, store, alamatPemberi, env = process.env, portRantai = 8545 }) {
  const { abi, bytecode } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'build', 'SahihRegistry.json'), 'utf8'));
  const iface = new ethers.Interface(abi);
  const lokal = !env.RPC_URL;
  let server = null;
  let url = env.RPC_URL;
  let kunciDeployer = env.DEPLOYER_PRIVATE_KEY;

  if (lokal) {
    const kPath = path.join(dataDir, 'deployer.key');
    if (!fs.existsSync(kPath)) fs.writeFileSync(kPath, ethers.Wallet.createRandom().privateKey, { mode: 0o600 });
    kunciDeployer = fs.readFileSync(kPath, 'utf8').trim();
    const dbPath = path.join(dataDir, 'chain');
    fs.mkdirSync(dbPath, { recursive: true });
    server = require('ganache').server({
      logging: { quiet: true },
      chain: { chainId: 1337, networkId: 1337, hardfork: 'merge' },
      database: { dbPath },
      wallet: { accounts: [{ secretKey: kunciDeployer, balance: `0x${ethers.parseEther('1000000').toString(16)}` }] },
    });
    await server.listen(portRantai, '127.0.0.1');
    url = `http://127.0.0.1:${portRantai}`;
  } else if (!kunciDeployer) {
    throw new Error('DEPLOYER_PRIVATE_KEY wajib diisi bila RPC_URL digunakan.');
  }

  const provider = new ethers.JsonRpcProvider(url, undefined, { cacheTimeout: -1, batchMaxCount: 1 });
  provider.pollingInterval = lokal ? 100 : 3000;
  const konfirmasi = Number(env.CONFIRMATIONS || 1);
  const modal = ethers.parseEther(env.FUND_ETH || (lokal ? '1' : '0.01'));
  const deployer = new ethers.Wallet(kunciDeployer, provider);

  /** Menerjemahkan galat ethers menjadi penolakan kontrak atau gangguan jaringan. */
  const terjemahkan = (e) => {
    if (e instanceof KontrakMenolak || e instanceof RantaiTidakTersedia) return e;
    if (e.revert?.name) return new KontrakMenolak(e.revert.name);
    const d = [e.data, e.info?.error?.data?.result, e.info?.error?.data, e.error?.data].find((x) => typeof x === 'string' && x.length >= 10);
    if (d) {
      try { return new KontrakMenolak(iface.parseError(d).name); } catch { /* bukan galat kontrak ini */ }
    }
    if (e.code === 'CALL_EXCEPTION') return new KontrakMenolak('tanpa keterangan');
    return new RantaiTidakTersedia(e);
  };
  const batasWaktu = (janji, ms) => {
    let t;
    return Promise.race([janji, new Promise((_, tolak) => { t = setTimeout(() => tolak(new Error('waktu habis')), ms); })]).finally(() => clearTimeout(t));
  };
  const jalankan = async (fn, ms = 10000) => {
    try { return await batasWaktu(fn(), ms); } catch (e) { throw terjemahkan(e); }
  };

  const { chainId } = await jalankan(() => provider.getNetwork(), 15000);
  let info = store.data.rantai;
  if (info && ((await provider.getCode(info.alamat)) === '0x' || info.chainId !== Number(chainId))) {
    throw new Error('Kontrak pada data/db.json tidak ada di jaringan ini. Kembalikan RPC_URL semula, atau jalankan "npm run reset" untuk memulai dari awal.');
  }
  if (!info) {
    const c = await new ethers.ContractFactory(abi, bytecode, deployer).deploy(alamatPemberi);
    const r = await c.deploymentTransaction().wait(konfirmasi);
    info = { alamat: r.contractAddress, chainId: Number(chainId), blokAwal: r.blockNumber };
    store.data.rantai = info;
    store.simpan();
  }
  const kontrak = new ethers.Contract(info.alamat, abi, provider);

  // Transaksi dikirim satu per satu agar nonce tidak bertabrakan.
  let antrean = Promise.resolve();
  const bergilir = (fn) => {
    const p = antrean.then(fn);
    antrean = p.catch(() => {});
    return p;
  };

  return {
    info: { ...info, lokal, url: lokal ? url : null },
    jalankan,
    kontrak,

    /** Menguji transaksi lebih dulu, lalu mengirim. onKirim dipanggil dengan hash transaksi sebelum menunggu konfirmasi. */
    kirim: (dompet, metode, args, onKirim = () => {}) => bergilir(async () => {
      try {
        const w = dompet.connect(provider);
        await batasWaktu(kontrak.connect(w)[metode].staticCall(...args), 10000);
        if ((await provider.getBalance(w.address)) < modal / 2n) {
          await batasWaktu((await deployer.sendTransaction({ to: w.address, value: modal })).wait(), 120000);
        }
        const tx = await kontrak.connect(w)[metode](...args);
        onKirim(tx.hash);
        const r = await batasWaktu(tx.wait(konfirmasi), 120000);
        return { txHash: r.hash, blok: r.blockNumber };
      } catch (e) {
        throw terjemahkan(e);
      }
    }),

    /** Menolak pengiriman ulang selama transaksi sebelumnya masih menunggu di jaringan. */
    async pastikanTidakMenggantung(txHash) {
      if (!txHash) return;
      const tx = await jalankan(() => provider.getTransaction(txHash));
      if (tx && !tx.blockNumber) {
        const e = new Error('Transaksi sebelumnya masih menunggu konfirmasi. Coba lagi beberapa saat lagi.');
        e.status = 409;
        throw e;
      }
    },

    async ambilSurat(hash) {
      try {
        return (await jalankan(() => kontrak.surat(hash))).toObject();
      } catch (e) {
        if (e.nama === 'SuratTidakDitemukan') return null;
        throw e;
      }
    },
    ambilKewenangan: async (id) => (await jalankan(() => kontrak.kewenangan(id))).toObject(),
    berlaku: (id) => jalankan(() => kontrak.berlakuSekarang(id)),
    pesan: (hash, ref, id) => jalankan(() => kontrak.pesanTandaTangan(hash, ref, id)),

    async peristiwa() {
      const log = await jalankan(() => kontrak.queryFilter('*', info.blokAwal), 30000);
      const waktu = new Map();
      for (const b of new Set(log.map((l) => l.blockNumber))) {
        waktu.set(b, (await jalankan(() => provider.getBlock(b))).timestamp * 1000);
      }
      return log.map((l) => ({
        nama: l.fragment.name,
        args: Object.fromEntries(l.fragment.inputs.map((i, n) => [i.name, String(l.args[n])])),
        blok: l.blockNumber, txHash: l.transactionHash, waktu: waktu.get(l.blockNumber),
      }));
    },

    async tutup() {
      provider.destroy();
      if (server) await server.close();
    },
  };
}

module.exports = { bukaRantai, kunci, KontrakMenolak, RantaiTidakTersedia };
