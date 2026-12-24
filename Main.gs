function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Checker Anomali Store')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function checkSheetAnomaly(sheetUrl, optYear, optMonth) {
  try {
    var ssId = extractSpreadsheetId(sheetUrl);
    var ss = SpreadsheetApp.openById(ssId);

    var fileName = ss.getName();
    var storeName = fileName;
    if (fileName.indexOf("-") > -1) {
      var parts = fileName.split("-");
      storeName = parts[parts.length - 1].trim();
    }

    // Ambil semua sheet yang dibutuhkan
    var sheetSO = ss.getSheetByName('Daily - SO');
    var sheetInTito = ss.getSheetByName('In, TITO');
    var sheetVar = ss.getSheetByName('Variance - Usage');
    var sheetPen = ss.getSheetByName('Penyusutan');
    var sheetCD = ss.getSheetByName('Cost Drivers');
    var sheetPM = ss.getSheetByName('Process - Management');
    var sheetWM = ss.getSheetByName('Waste - Management') || ss.getSheetByName('Waste Management');

    if (!sheetSO || !sheetInTito || !sheetVar || !sheetPen || !sheetCD) {
      throw new Error("Gagal menemukan salah satu sheet utama.");
    }

    var dataSO = sheetSO.getDataRange().getValues();
    var dataInTito = sheetInTito.getDataRange().getValues();
    var dataVar = sheetVar.getDataRange().getValues();
    var dataPen = sheetPen.getDataRange().getValues();
    var dataCD = sheetCD.getDataRange().getValues();
    var dataPM = sheetPM ? sheetPM.getDataRange().getValues() : [];
    var dataWM = sheetWM ? sheetWM.getDataRange().getValues() : [];

    // Batas tanggal Variance Usage hanya sampai H-1 (now - 1)
    var periodMeta = computeMaxVarianceDay(fileName, optYear, optMonth);

    // 1. Persiapan data referensi lintas-sheet & tabel harga COGS
    var prepRecords = prepareWasteAndProcessRecords(dataWM, dataPM);
    var masterUOM = buildMasterUOM(dataSO);
    var priceMap = buildPriceMap(dataInTito);

    // 2. Analisa tiap modul sheet
    var inTitoResult = analyzeInTito(sheetInTito, dataInTito, masterUOM);
    var anomaliesSO = analyzeDailySO(dataSO, inTitoResult.inRecords);
    var varResult = analyzeVarianceUsage(dataVar, {
      ssId: ssId,
      maxDay: periodMeta.maxDay,
      inDetailByDayItem: inTitoResult.inDetailByDayItem,
      inDupCounter: inTitoResult.inDupCounter,
      wmRecords: prepRecords.wmRecords,
      pmRecords: prepRecords.pmRecords,
      priceMap: priceMap
    });
    var penResult = analyzePenyusutan(dataPen);
    var anomaliesPen = penResult.list;
    var anomaliesCD = analyzeCostDrivers(dataCD, dataSO, dataPM, inTitoResult.inRecords);
    var anomaliesPM = analyzeProcessManagement(dataPM);

    // 3. Urutkan hasil berdasarkan tanggal (1 - 31)
    anomaliesSO.sort(sortByDateAsc);
    varResult.list.sort(sortByDateAsc);
    anomaliesPen.sort(sortByDateAsc);
    inTitoResult.anomaliesInTito.sort(sortByDateAsc);

    return {
      success: true,
      ssId: ssId,
      storeName: storeName,
      anomaliesSO: anomaliesSO,
      anomaliesVar: varResult.list,
      varianceMeta: periodMeta,
      varianceSummaryRp: {
        overuseRp: formatRupiah(varResult.totalOveruseRp),
        underuseRp: formatRupiah(varResult.totalUnderuseRp),
        totalRp: formatRupiah(varResult.totalAllRp)
      },
      anomaliesPen: anomaliesPen,
      newArrivalsPen: penResult.newArrivals,
      anomaliesInTito: inTitoResult.anomaliesInTito,
      anomaliesCD: anomaliesCD,
      anomaliesPM: anomaliesPM
    };
  } catch (e) {
    return { success: false, error: e.message };
  }
}