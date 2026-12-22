// Mengompilasi contracts/SahihRegistry.sol menjadi build/SahihRegistry.json (abi + bytecode).
const fs = require('fs');
const path = require('path');
const solc = require('solc');

const root = path.join(__dirname, '..');
const nama = 'SahihRegistry';
const content = fs.readFileSync(path.join(root, 'contracts', `${nama}.sol`), 'utf8');

const out = JSON.parse(solc.compile(JSON.stringify({
  language: 'Solidity',
  sources: { [`${nama}.sol`]: { content } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: 'paris',
    viaIR: true,
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
  },
})));

const pesan = out.errors || [];
pesan.forEach((e) => console.error(e.formattedMessage));
if (pesan.some((e) => e.severity === 'error')) process.exit(1);

const c = out.contracts[`${nama}.sol`][nama];
fs.mkdirSync(path.join(root, 'build'), { recursive: true });
fs.writeFileSync(path.join(root, 'build', `${nama}.json`), JSON.stringify({ abi: c.abi, bytecode: `0x${c.evm.bytecode.object}` }, null, 2));
console.log(`Kontrak ${nama} dikompilasi.`);
