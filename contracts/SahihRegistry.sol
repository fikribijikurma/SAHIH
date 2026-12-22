// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title SahihRegistry
/// @notice Registri bukti kewenangan penandatangan dan penerbitan surat.
/// @dev Isi surat, nama, dan data pribadi TIDAK disimpan di sini; hanya hash, alamat, cakupan, dan waktu.
///      Semua aturan diperiksa di kontrak sehingga transaksi di luar website tunduk pada aturan yang sama.
contract SahihRegistry {
    struct Kewenangan {
        address pejabat;
        bytes32 unit;
        bytes32 jenis;
        uint64 mulai;
        uint64 selesai;
        uint64 dicatatPada;
        uint64 dicabutPada; // 0 = belum dicabut
        uint256 indukId; // 0 = kewenangan utama; selain itu = pelimpahan dari kewenangan indukId
        bytes32 hashDasar; // hash dokumen dasar penugasan
    }

    struct Surat {
        bytes32 ref;
        address penandatangan;
        uint256 kewenanganId;
        uint64 terbitPada;
        uint64 dibatalkanPada; // 0 = tidak dibatalkan
        bytes32 hashAlasan;
        bytes32 menggantikan; // hash dokumen lama
        bytes32 digantikanOleh; // hash dokumen baru
        bytes tandaTangan;
    }

    /// @notice Satu-satunya pihak yang boleh memberi dan mencabut kewenangan.
    address public immutable pemberi;
    uint256 public jumlahKewenangan;

    mapping(uint256 => Kewenangan) private _kewenangan;
    mapping(bytes32 => Surat) private _surat;
    mapping(bytes32 => bytes32) public hashDariRef;

    event KewenanganDiberikan(uint256 indexed id, address indexed pejabat, bytes32 unit, bytes32 jenis, uint64 mulai, uint64 selesai, uint256 indukId, bytes32 hashDasar);
    event KewenanganDicabut(uint256 indexed id, bytes32 hashAlasan);
    event SuratDiterbitkan(bytes32 indexed hashDokumen, bytes32 indexed ref, address indexed penandatangan, uint256 kewenanganId);
    event SuratDibatalkan(bytes32 indexed hashDokumen, address indexed oleh, bytes32 hashAlasan);
    event SuratDigantikan(bytes32 indexed hashLama, bytes32 indexed hashBaru);

    error BukanPemberiKewenangan();
    error PejabatTidakValid();
    error PeriodeTidakValid();
    error PelimpahanTidakValid();
    error KewenanganTidakDitemukan();
    error SudahDicabut();
    error KewenanganTidakBerlaku();
    error DiLuarCakupan();
    error HashKosong();
    error SuratSudahTercatat();
    error SuratTidakDitemukan();
    error SuratSudahDibatalkan();
    error SuratSudahDigantikan();
    error TandaTanganTidakValid();

    constructor(address pemberi_) {
        if (pemberi_ == address(0)) revert PejabatTidakValid();
        pemberi = pemberi_;
    }

    modifier hanyaPemberi() {
        if (msg.sender != pemberi) revert BukanPemberiKewenangan();
        _;
    }

    // ---------------------------------------------------------------- kewenangan

    /// @param indukId 0 untuk kewenangan utama, atau ID kewenangan yang dilimpahkan sementara.
    function berikanKewenangan(
        address pejabat,
        bytes32 unit,
        bytes32 jenis,
        uint64 mulai,
        uint64 selesai,
        uint256 indukId,
        bytes32 hashDasar
    ) external hanyaPemberi returns (uint256 id) {
        // Pemberi tidak dapat memberi kewenangan tanda tangan kepada dirinya sendiri.
        if (pejabat == address(0) || pejabat == pemberi) revert PejabatTidakValid();
        if (selesai <= mulai || selesai <= block.timestamp) revert PeriodeTidakValid();
        if (hashDasar == bytes32(0)) revert HashKosong();

        if (indukId != 0) {
            Kewenangan storage induk = _kewenangan[indukId];
            if (
                induk.pejabat == address(0) ||
                induk.indukId != 0 || // pelimpahan tidak dapat dilimpahkan kembali
                induk.dicabutPada != 0 ||
                induk.pejabat == pejabat ||
                induk.unit != unit ||
                induk.jenis != jenis ||
                mulai < induk.mulai ||
                selesai > induk.selesai
            ) revert PelimpahanTidakValid();
        }

        id = ++jumlahKewenangan;
        _kewenangan[id] = Kewenangan(pejabat, unit, jenis, mulai, selesai, uint64(block.timestamp), 0, indukId, hashDasar);
        emit KewenanganDiberikan(id, pejabat, unit, jenis, mulai, selesai, indukId, hashDasar);
    }

    /// @notice Pencabutan hanya mencegah penerbitan baru; surat yang sudah terbit tidak ikut batal.
    function cabutKewenangan(uint256 id, bytes32 hashAlasan) external hanyaPemberi {
        Kewenangan storage k = _kewenangan[id];
        if (k.pejabat == address(0)) revert KewenanganTidakDitemukan();
        if (k.dicabutPada != 0) revert SudahDicabut();
        if (hashAlasan == bytes32(0)) revert HashKosong();
        k.dicabutPada = uint64(block.timestamp);
        emit KewenanganDicabut(id, hashAlasan);
    }

    /// @notice Apakah kewenangan berlaku saat ini (pelimpahan ikut gugur bila induknya dicabut).
    function berlakuSekarang(uint256 id) public view returns (bool) {
        Kewenangan storage k = _kewenangan[id];
        if (k.pejabat == address(0) || k.dicabutPada != 0) return false;
        if (block.timestamp < k.mulai || block.timestamp > k.selesai) return false;
        return k.indukId == 0 || _kewenangan[k.indukId].dicabutPada == 0;
    }

    function kewenangan(uint256 id) external view returns (Kewenangan memory) {
        if (_kewenangan[id].pejabat == address(0)) revert KewenanganTidakDitemukan();
        return _kewenangan[id];
    }

    // --------------------------------------------------------------------- surat

    /// @notice Pesan yang ditandatangani pejabat; terikat pada jaringan, kontrak, surat, dan kewenangan.
    function pesanTandaTangan(bytes32 hashDokumen, bytes32 ref, uint256 kewenanganId) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), hashDokumen, ref, kewenanganId));
    }

    function terbitkanSurat(
        bytes32 hashDokumen,
        bytes32 ref,
        bytes32 unit,
        bytes32 jenis,
        uint256 kewenanganId,
        bytes32 menggantikan,
        bytes calldata tandaTangan
    ) external {
        if (hashDokumen == bytes32(0) || ref == bytes32(0)) revert HashKosong();
        if (_surat[hashDokumen].terbitPada != 0 || hashDariRef[ref] != bytes32(0)) revert SuratSudahTercatat();
        _wajibBerwenang(kewenanganId, unit, jenis);
        if (_pemulih(pesanTandaTangan(hashDokumen, ref, kewenanganId), tandaTangan) != msg.sender) revert TandaTanganTidakValid();

        if (menggantikan != bytes32(0)) {
            Surat storage lama = _surat[menggantikan];
            if (lama.terbitPada == 0) revert SuratTidakDitemukan();
            if (lama.digantikanOleh != bytes32(0)) revert SuratSudahDigantikan();
            Kewenangan storage k = _kewenangan[lama.kewenanganId];
            if (k.unit != unit || k.jenis != jenis) revert DiLuarCakupan();
            lama.digantikanOleh = hashDokumen;
            emit SuratDigantikan(menggantikan, hashDokumen);
        }

        Surat storage s = _surat[hashDokumen];
        s.ref = ref;
        s.penandatangan = msg.sender;
        s.kewenanganId = kewenanganId;
        s.terbitPada = uint64(block.timestamp);
        s.menggantikan = menggantikan;
        s.tandaTangan = tandaTangan;
        hashDariRef[ref] = hashDokumen;
        emit SuratDiterbitkan(hashDokumen, ref, msg.sender, kewenanganId);
    }

    /// @notice Dibatalkan oleh pejabat yang kini berwenang atas unit & jenis surat yang sama, atau oleh pemberi kewenangan.
    /// @param kewenanganId kewenangan pembatal; diabaikan bila pemanggil adalah pemberi kewenangan.
    function batalkanSurat(bytes32 hashDokumen, uint256 kewenanganId, bytes32 hashAlasan) external {
        Surat storage s = _surat[hashDokumen];
        if (s.terbitPada == 0) revert SuratTidakDitemukan();
        if (s.dibatalkanPada != 0) revert SuratSudahDibatalkan();
        if (hashAlasan == bytes32(0)) revert HashKosong();
        if (msg.sender != pemberi) {
            Kewenangan storage k = _kewenangan[s.kewenanganId];
            _wajibBerwenang(kewenanganId, k.unit, k.jenis);
        }
        s.dibatalkanPada = uint64(block.timestamp);
        s.hashAlasan = hashAlasan;
        emit SuratDibatalkan(hashDokumen, msg.sender, hashAlasan);
    }

    function surat(bytes32 hashDokumen) external view returns (Surat memory) {
        if (_surat[hashDokumen].terbitPada == 0) revert SuratTidakDitemukan();
        return _surat[hashDokumen];
    }

    /// @notice Memeriksa kewenangan pada waktu surat terbit, bukan pada waktu pemeriksaan.
    function berwenangSaatTerbit(bytes32 hashDokumen) external view returns (bool) {
        Surat storage s = _surat[hashDokumen];
        if (s.terbitPada == 0) revert SuratTidakDitemukan();
        Kewenangan storage k = _kewenangan[s.kewenanganId];
        uint64 t = s.terbitPada;
        if (k.pejabat != s.penandatangan || t < k.mulai || t > k.selesai) return false;
        if (k.dicabutPada != 0 && k.dicabutPada < t) return false;
        uint64 indukDicabut = k.indukId == 0 ? 0 : _kewenangan[k.indukId].dicabutPada;
        return indukDicabut == 0 || indukDicabut >= t;
    }

    // ------------------------------------------------------------------ internal

    function _wajibBerwenang(uint256 id, bytes32 unit, bytes32 jenis) private view {
        Kewenangan storage k = _kewenangan[id];
        if (k.pejabat != msg.sender || !berlakuSekarang(id)) revert KewenanganTidakBerlaku();
        if (k.unit != unit || k.jenis != jenis) revert DiLuarCakupan();
    }

    function _pemulih(bytes32 pesan, bytes calldata ttd) private pure returns (address) {
        if (ttd.length != 65) return address(0);
        bytes32 r = bytes32(ttd[0:32]);
        bytes32 s = bytes32(ttd[32:64]);
        // Tolak bentuk tanda tangan ganda (malleable).
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) return address(0);
        bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", pesan));
        return ecrecover(digest, uint8(ttd[64]), r, s);
    }
}
