// Jalankan fungsi cekSetup() dari editor Apps Script (pilih cekSetup > Run),
// lalu lihat hasilnya di "Execution log" di bagian bawah.
function cekSetup() {
  var wajib = [
    'doGet', 'include', 'checkSheetAnomaly', 'checkCriticalStore',
    'getDriveTree', 'getStores',
    'extractSpreadsheetId', 'cleanItemName', 'getDayNumber', 'formatRupiah',
    'buildPriceMap', 'sortByDateAsc', 'isDateMatch', 'hasInTitoRecord',
    'prepareWasteAndProcessRecords', 'buildMasterUOM', 'analyzeInTito',
    'analyzeDailySO', 'analyzeVarianceUsage', 'getVarianceFormulaDetail',
    'computeMaxVarianceDay', 'analyzePenyusutan',
    'analyzeCostDrivers', 'analyzeProcessManagement'
  ];
  var hilang = [];
  wajib.forEach(function (nama) {
    var ada = false;
    try { ada = (typeof this[nama] === 'function') || (eval('typeof ' + nama) === 'function'); } catch (e) {}
    Logger.log((ada ? 'OK      ' : 'HILANG  ') + nama);
    if (!ada) hilang.push(nama);
  });
  Logger.log('');
  Logger.log(hilang.length ? ('FUNGSI HILANG: ' + hilang.join(', ')) : 'Semua fungsi lengkap.');
}