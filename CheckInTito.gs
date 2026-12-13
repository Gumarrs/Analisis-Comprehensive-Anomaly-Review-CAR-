function prepareWasteAndProcessRecords(dataWM, dataPM) {
  var wmRecords = {};
  for (var w = 1; w < dataWM.length; w++) {
    var wDate = getDayNumber(dataWM[w][0]);
    var wItem = dataWM[w][2];
    var wQty = parseFloat(dataWM[w][4]) || 0;
    if (wDate && wItem && wQty > 0) {
      var cw = cleanItemName(wItem);
      if (cw.indexOf("pisang goreng") > -1) cw = "pisang frozen";
      else if (cw.indexOf("roti bakar") > -1) cw = "roti sari roti";
      else if (cw.indexOf("kebab") > -1) cw = "kulit kebab 22cm";
      else if (cw.indexOf("singkong") > -1) cw = "singkong";
      else if (cw.indexOf("cireng") > -1) cw = "cireng";
      else if (cw.indexOf("otak otak") > -1) cw = "otak otak";
      else if (cw.indexOf("kentang") > -1) cw = "kentang goreng";
      else if (cw.indexOf("combro") > -1) cw = "combro pedas";
      else if (cw.indexOf("sosis solo") > -1) cw = "sosis solo";
      else if (cw.indexOf("risol") > -1) cw = "risol mayo";
      else if (cw.indexOf("pempek") > -1) cw = "pempek";
      else if (cw.indexOf("tahu walik") > -1) cw = "tahu walik";
      else if (cw.indexOf("bakso") > -1) cw = "bakso";
      else if (cw.indexOf("mie ayam") > -1 || cw.indexOf("bakmie") > -1) cw = "bakmie";

      var wKey = wDate + "-" + cw;
      wmRecords[wKey] = (wmRecords[wKey] || 0) + wQty;
    }
  }

  var pmRecords = {};
  for (var pmIdx = 1; pmIdx < dataPM.length; pmIdx++) {
    var pmD = getDayNumber(dataPM[pmIdx][0]);
    var pmIt = dataPM[pmIdx][2];
    var pmQP = parseFloat(dataPM[pmIdx][4]) || 0;
    var pmQH = parseFloat(dataPM[pmIdx][6]) || 0;
    if (pmD && pmIt) {
      var cpm = cleanItemName(pmIt);
      var pmKey = pmD + "-" + cpm;
      pmRecords[pmKey] = (pmRecords[pmKey] || 0) + (pmQH > 0 ? pmQH : pmQP);
    }
  }

  return { wmRecords: wmRecords, pmRecords: pmRecords };
}

function buildMasterUOM(dataSO) {
  var masterUOM = {};
  for (var i = 2; i < dataSO.length; i++) {
    var itemCode = dataSO[i][1];
    var itemName = dataSO[i][2];
    var uomUtuh = dataSO[i][4] ? dataSO[i][4].toString().toLowerCase().trim() : "";
    
    if (itemCode && itemCode.toString().toUpperCase() !== "SKU" && itemName) {
      masterUOM[cleanItemName(itemName)] = uomUtuh;
    }
  }
  return masterUOM;
}

function analyzeInTito(sheetInTito, dataInTito, masterUOM) {
  var anomaliesInTito = [];
  var inRecords = {};
  var toRecords = {};
  var inDetailByDayItem = {};
  var inDupCounter = {};
  var inDupReported = {};

  // Baca sel merge untuk kolom Surat Jalan (kolom ke-7)
  var sjRange = sheetInTito.getRange(1, 7, dataInTito.length, 1);
  var merges = sjRange.getMergedRanges();
  var effectiveSJ = [];
  
  for (var r = 0; r < dataInTito.length; r++) {
    effectiveSJ[r] = dataInTito[r][6];
  }
  for (var m = 0; m < merges.length; m++) {
    var merge = merges[m];
    var startRow = merge.getRow() - 1;
    var numRows = merge.getNumRows();
    var mergedVal = dataInTito[startRow][6];
    for (var r = startRow; r < startRow + numRows; r++) {
      effectiveSJ[r] = mergedVal;
    }
  }

  // Pass 1: Kumpulkan kamus IN/TO & hitung frekuensi double input
  for (var j1 = 1; j1 < dataInTito.length; j1++) {
    var d1 = getDayNumber(dataInTito[j1][0]);
    var k1 = dataInTito[j1][1] ? dataInTito[j1][1].toString().trim() : "";
    var st1 = dataInTito[j1][2] ? dataInTito[j1][2].toString().trim().toUpperCase() : "";
    var it1 = dataInTito[j1][3];
    var qty1 = parseFloat(dataInTito[j1][5]) || 0;
    var col1 = dataInTito[j1][7] ? dataInTito[j1][7].toString().trim().toUpperCase() : "";

    if (d1 && it1) {
      var cIt1 = cleanItemName(it1);
      var kUp1 = k1.toUpperCase();

      if (kUp1 === "IN" || (kUp1.indexOf("IN") > -1 && kUp1.indexOf("OUT") === -1)) {
        var keyIn1 = d1 + "-" + cIt1;
        inRecords[keyIn1] = (inRecords[keyIn1] || 0) + qty1;
      } else if (kUp1.indexOf("OUT") > -1) {
        var keyTo1 = d1 + "-" + cIt1;
        toRecords[keyTo1] = (toRecords[keyTo1] || 0) + qty1;
      }

      var dayItemKey = d1 + "-" + cIt1;
      if (!inDetailByDayItem[dayItemKey]) inDetailByDayItem[dayItemKey] = [];
      inDetailByDayItem[dayItemKey].push({ kat: k1, store: st1, qty: qty1, status: col1 });

      // Kunci duplikat: Tanggal + Kategori + Store + Item + QTY
      var dupKey = d1 + "-" + kUp1 + "-" + st1 + "-" + cIt1 + "-" + qty1;
      inDupCounter[dupKey] = (inDupCounter[dupKey] || 0) + 1;
    }
  }

  // Pass 2: Validasi anomali
  for (var j = 1; j < dataInTito.length; j++) {
    var inDateNum = getDayNumber(dataInTito[j][0]);
    var inKategori = dataInTito[j][1] ? dataInTito[j][1].toString().trim() : "";
    var inStore = dataInTito[j][2] ? dataInTito[j][2].toString().trim().toUpperCase() : "";
    var inItem = dataInTito[j][3];
    var inUOM = dataInTito[j][4] ? dataInTito[j][4].toString().toLowerCase().trim() : "";
    var inQtyRaw = dataInTito[j][5];
    var inQtyVal = parseFloat(inQtyRaw);
    var qtyForKey = isNaN(inQtyVal) ? 0 : inQtyVal;
    var inUpload = effectiveSJ[j];
    var inColor = dataInTito[j][7] ? dataInTito[j][7].toString().trim().toUpperCase() : "";

    if (inDateNum && inItem) {
      var cleanItemIn = cleanItemName(inItem);
      var katUpper = inKategori.toUpperCase();

      var dKey = inDateNum + "-" + katUpper + "-" + inStore + "-" + cleanItemIn + "-" + qtyForKey;
      if (inDupCounter[dKey] > 1 && !inDupReported[dKey]) {
        inDupReported[dKey] = true;
        anomaliesInTito.push({
          date: inDateNum,
          item: inItem,
          kategori: inKategori,
          issue: "Indikasi DOUBLE INPUT (terinput " + inDupCounter[dKey] + "x dengan Store & QTY sama: " + qtyForKey + ")."
        });
      }

      if (inColor.indexOf("ADJUST BY CC") > -1) continue;

      if (inQtyRaw === "" || inQtyRaw === null || inQtyRaw === undefined || isNaN(inQtyVal) || inQtyVal <= 0) {
        anomaliesInTito.push({ date: inDateNum, item: inItem, kategori: inKategori, issue: "QTY belum diisi / bernilai 0." });
      }

      var matchedMasterUOM = masterUOM[cleanItemIn] || "";
      if (matchedMasterUOM) {
        var u1 = simplifyUOM(inUOM);
        var u2 = simplifyUOM(matchedMasterUOM);
        var isFrozen = FROZEN_UOM_EXEMPTIONS.some(function(kw) { return cleanItemIn.indexOf(kw) > -1; });
        
        if (!isFrozen && u1 !== u2 && u1 !== "" && u2 !== "") {
          anomaliesInTito.push({ 
            date: inDateNum, 
            item: inItem, 
            kategori: inKategori, 
            issue: "Salah UOM. Diinput: " + inUOM + ", Seharusnya: " + matchedMasterUOM + "." 
          });
        }
      }

      if (katUpper === "IN" && (!inUpload || inUpload.toString().trim() === "")) {
        anomaliesInTito.push({ date: inDateNum, item: inItem, kategori: inKategori, issue: "Barang IN tapi Surat Jalan belum di-upload (Kosong)." });
      }

      if (inColor === "TO BE CONFIRM") {
        anomaliesInTito.push({ date: inDateNum, item: inItem, kategori: inKategori, issue: "Status belum CLEAR (" + inColor + ")." });
      }
    }
  }

  return {
    anomaliesInTito: anomaliesInTito,
    inRecords: inRecords,
    toRecords: toRecords,
    inDetailByDayItem: inDetailByDayItem,
    inDupCounter: inDupCounter
  };
}