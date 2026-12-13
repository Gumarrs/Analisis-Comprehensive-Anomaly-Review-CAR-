// Kamus Konversi Kemasan & Porsi Resep (Variance - Usage)
const ITEM_META = {
  'pisang frozen':    { pack: 40,   portion: [10],         tol: 2,    processed: false },
  'roti sari roti':   { pack: 17,   portion: [2],          tol: 1,    processed: false },
  'otak otak':        { pack: 10,   portion: [8, 4],       tol: 1,    processed: false },
  'singkong':         { pack: 700,  portion: [175, 87.5],  tol: 15,   processed: false },
  'cireng':           { pack: 20,   portion: [8, 4],       tol: 2,    processed: false },
  'kentang goreng':   { pack: 2000, portion: [200],        tol: 25,   processed: false },
  'combro pedas':     { pack: 10,   portion: [5, 1],       tol: 1,    processed: false },
  'sosis solo':       { pack: 6,    portion: [3, 1],       tol: 1,    processed: false },
  'risol mayo':       { pack: 10,   portion: [3, 1],       tol: 1,    processed: false },
  'kulit kebab 22cm': { pack: 20,   portion: [1],          tol: 1,    processed: false },
  'pempek':           { pack: 10,   portion: [5, 4, 3, 1], tol: 1,    processed: false },
  'kurma':            { pack: 500,  portion: [1],          tol: 10,   processed: true  },
  'air kelapa':       { pack: 1000, portion: [60],         tol: 50,   processed: false },
  'daging kelapa':    { pack: 0.5,  portion: [0.05],       tol: 0.05, processed: false },
  'bakmie':           { pack: 10,   portion: [1],          tol: 1,    processed: false },
  'bakso':            { pack: 50,   portion: [5, 2],       tol: 2,    processed: false },
  'tahu walik':       { pack: 18,   portion: [9, 6, 3],    tol: 1,    processed: false }
};

// Daftar kata kunci item frozen yang dikecualikan dari pengecekan UOM standar
const FROZEN_UOM_EXEMPTIONS = [
  "sirsak", "strawberry", "raspberry", "blackberry", 
  "mix berry", "durian", "markisa", "mangga frozen", "daging kelapa"
];

// ============================================================
// GOOGLE DRIVE (dinamis)
// Struktur: ROOT > 2026 > "2026 - Desember" > "DATA ANALYSIS - NAMA STORE"
// Tahun, bulan, dan nama store dibaca otomatis dari isi folder.
// ============================================================

// Folder root di Google Drive (berisi folder tahun: 2025, 2026, 2027, ...)
const ROOT_FOLDER_ID = '1d6SIwk4rwlt5YeaQO-AVJEeni0y6Z3YB';

// Prefix nama file di dalam folder bulan: "DATA ANALYSIS - NAMA STORE"
const FILE_PREFIX = 'DATA ANALYSIS';