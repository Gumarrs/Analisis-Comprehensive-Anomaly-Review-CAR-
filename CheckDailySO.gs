function analyzeDailySO(dataSO, inRecords) {
  var anomaliesSO = [];
  var currentKategori = "";
  var lastItemCode = "";
  var lastUomUtuh = "";
  var lastUomPotong = "";

  for (var i = 2; i < dataSO.length; i++) {
    var row = dataSO[i];
    var rowText = row.join(" ").toLowerCase();
    if (rowText.indexOf("adjust by cc") > -1) continue;

    var itemCode = row[1];
    var itemName = row[2];
    var uomUtuh = row[4] ? row[4].toString().toLowerCase().trim() : "";
    var uomPotong = row[5] ? row[5].toString().toLowerCase().trim() : "";

    if (itemCode && itemCode.toString().toUpperCase() === "SKU") {
      if (itemName && typeof itemName === 'string') {
        currentKategori = itemName.toString().trim().toUpperCase();
      }
      lastItemCode = "";
      lastUomUtuh = "";
      lastUomPotong = "";
      continue;
    }

    var isMergedSubRow = false;
    if (!itemCode) {
      // Baris sub-item hasil merge vertikal pada BUAH PERAS (mis. Lemon (Potong))
      if (
        itemName &&
        lastItemCode &&
        currentKategori.indexOf("BUAH PERAS") > -1 &&
        itemName.toString().toLowerCase().indexOf("potong") > -1
      ) {
        isMergedSubRow = true;
        itemCode = lastItemCode;
        uomUtuh = lastUomUtuh;
        uomPotong = lastUomPotong;
      } else {
        continue;
      }
    } else {
      lastItemCode = itemCode;
      lastUomUtuh = uomUtuh;
      lastUomPotong = uomPotong;
    }

    var isBuahFresh = currentKategori.indexOf("BUAH FRESH") > -1;
    var isBuahFrozen = currentKategori.indexOf("BUAH FROZEN") > -1;
    var isBuahPeras = currentKategori.indexOf("BUAH PERAS") > -1;
    var isCemilan = currentKategori.indexOf("CEMILAN") > -1;

    var isTargetCategory = (
      currentKategori.indexOf("PEMANIS") > -1 ||
      currentKategori.indexOf("BAHAN BAKU") > -1 ||
      currentKategori.indexOf("PROSES") > -1 ||
      currentKategori.indexOf("PENUNJANG") > -1 ||
      isBuahFresh ||
      isBuahFrozen ||
      isBuahPeras ||
      isCemilan
    );
    if (!isTargetCategory) continue;

    var cleanItemSO = cleanItemName(itemName);
    var dailyStock = [];

    for (var day = 1; day <= 31; day++) {
      var baseCol = 10 + ((day - 1) * 3);
      if (baseCol + 1 < row.length) {
        var utuh = isMergedSubRow ? 0 : (parseFloat(row[baseCol]) || 0);
        var potong = parseFloat(row[baseCol + 1]) || 0;
        var total = utuh + potong;
        dailyStock.push({ utuh: utuh, potong: potong, total: total });

        if (!isMergedSubRow && uomUtuh === "gram" && utuh > 0 && utuh < 5) {
          anomaliesSO.push({ category: currentKategori, item: itemName, date: day, area: "Utuh", issue: "UOM Gram tapi QTY sangat kecil (" + utuh + ")." });
        }
        if (uomPotong === "gram" && potong > 0 && potong < 5) {
          anomaliesSO.push({ category: currentKategori, item: itemName, date: day, area: "Potong", issue: "UOM Gram tapi QTY sangat kecil (" + potong + ")." });
        }

        if (cleanItemSO.indexOf("gula") === -1) {
          // Stok Utuh BUAH FRESH (Kg) wajar > 100 Kg, jadi dikecualikan
          if (!isMergedSubRow && !isBuahFresh && (uomUtuh === "kg" || uomUtuh === "liter") && utuh > 100) {
            anomaliesSO.push({ category: currentKategori, item: itemName, date: day, area: "Utuh", issue: "UOM " + uomUtuh.toUpperCase() + " tapi QTY sangat besar (" + utuh + ")." });
          }
          if ((uomPotong === "kg" || uomPotong === "liter") && potong > 100) {
            anomaliesSO.push({ category: currentKategori, item: itemName, date: day, area: "Potong", issue: "UOM " + uomPotong.toUpperCase() + " tapi QTY sangat besar (" + potong + ")." });
          }
        }

        if (!isMergedSubRow && isBuahFresh && uomUtuh === "pcs" && utuh > 0 && utuh % 1 !== 0) {
          anomaliesSO.push({ category: currentKategori, item: itemName, date: day, area: "Utuh", issue: "Stok Utuh desimal (" + utuh + ")." });
        }
        if (uomPotong === "pcs" && potong > 0 && potong % 1 !== 0) {
          anomaliesSO.push({ category: currentKategori, item: itemName, date: day, area: "Potong", issue: "Stok Potong desimal (" + potong + ")." });
        }
        if ((currentKategori.indexOf("PEMANIS") > -1 || isBuahFrozen) && uomPotong === "ml" && potong > 0 && potong < 10) {
          anomaliesSO.push({ category: currentKategori, item: itemName, date: day, area: "Potong", issue: "Terinput " + potong + " ml (Diduga salah kiranya Liter)." });
        }
        if (currentKategori.indexOf("PENUNJANG") > -1 && cleanItemSO.indexOf("kertas roti") > -1 && utuh > 10) {
          anomaliesSO.push({ category: currentKategori, item: itemName, date: day, area: "Utuh", issue: "Stok Utuh (" + utuh + " Pack) melebihi batas kewajaran." });
        }
      } else {
        dailyStock.push({ utuh: 0, potong: 0, total: 0 });
      }
    }

    // Lewati cek lintas hari Utuh untuk sub-baris merged (Utuh ikut baris induknya)
    if (isMergedSubRow) continue;

    for (var d = 1; d < dailyStock.length; d++) {
      var kmrn = dailyStock[d - 1];
      var hrIni = dailyStock[d];
      var tanggalHariIni = d + 1;

      if (d > 1 && dailyStock[d - 2].total > 0 && kmrn.total === 0 && hrIni.total > 0) {
        var adaBarangMasuk = hasInTitoRecord(tanggalHariIni, cleanItemSO, inRecords);
        if (!adaBarangMasuk) {
          var letakLupa = (hrIni.utuh > 0 && hrIni.potong > 0) ? "Utuh & Potong" : (hrIni.utuh > 0 ? "Utuh" : "Potong");
          anomaliesSO.push({ category: currentKategori, item: itemName, date: tanggalHariIni - 1, area: letakLupa, issue: "Stok drop ke 0, namun naik lagi tanpa IN." });
        }
      }

      if (hrIni.utuh > kmrn.utuh + 0.1) {
        var isFoundInTito = hasInTitoRecord(tanggalHariIni, cleanItemSO, inRecords);
        if (!isFoundInTito && cleanItemSO.indexOf("bumbu rujak") > -1) {
          isFoundInTito = hasInTitoRecord(tanggalHariIni, "cireng", inRecords);
        }
        if (!isFoundInTito && cleanItemSO.indexOf("kertas roti") === -1) {
          var selisihNaik = hrIni.utuh - kmrn.utuh;
          anomaliesSO.push({ category: currentKategori, item: itemName, date: tanggalHariIni, area: "Utuh", issue: "Stok Utuh naik +" + selisihNaik.toFixed(2) + " tanpa In, TITO." });
        }
      }
    }
  }

  return anomaliesSO;
}
