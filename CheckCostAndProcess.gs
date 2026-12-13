function analyzeCostDrivers(dataCD, dataSO, dataPM, inRecords) {
  var anomaliesCD = [];

  for (var c = 2; c < dataCD.length; c++) {
    var rowText = dataCD[c].join(" ").toLowerCase();
    if (rowText.indexOf("adjust by cc") > -1) continue;

    var cdItem = dataCD[c][1];
    var cdActual = dataCD[c][13];

    if (cdItem && cdActual !== "" && !isNaN(cdActual)) {
      var valActual = parseFloat(cdActual);

      if (valActual < 0) {
        var cleanCDItem = cleanItemName(cdItem);
        var detailAnomaliHarian = [];

        for (var day = 1; day <= 31; day++) {
          var keyIn = day.toString() + "-" + cleanCDItem;
          var qtyInTito = inRecords[keyIn] || 0;

          if (qtyInTito === 0) {
            var prefixKeyCD = day.toString() + "-";
            var wordsCD = cleanCDItem.split(" ");
            for (var k in inRecords) {
              if (k.indexOf(prefixKeyCD) === 0) {
                var recNameCD = k.replace(prefixKeyCD, "");
                var matchCountCD = 0;
                for (var w = 0; w < wordsCD.length; w++) {
                  if (wordsCD[w] && recNameCD.indexOf(wordsCD[w]) > -1) matchCountCD++;
                }
                if (matchCountCD >= wordsCD.length && wordsCD.length > 0) {
                  qtyInTito = inRecords[k];
                  break;
                }
              }
            }
          }

          if (cleanCDItem.indexOf("potong") > -1 || cleanCDItem.indexOf("daging") > -1) {
            var baseName = cleanCDItem.replace("potong", "").replace("daging", "").trim();
            var hasProcessOutput = false;

            for (var p = 1; p < dataPM.length; p++) {
              var pDate = getDayNumber(dataPM[p][0]);
              var pItem = cleanItemName(dataPM[p][2]);
              if (pDate == day.toString() && pItem.indexOf(baseName) > -1) {
                var qtyHasil = parseFloat(dataPM[p][6]) || 0;
                if (qtyHasil > 0) hasProcessOutput = true;
              }
            }

            for (var s = 2; s < dataSO.length; s++) {
              if (cleanItemName(dataSO[s][2]).indexOf(baseName) > -1) {
                var baseCol = 10 + ((day - 1) * 3);
                var potongToday = parseFloat(dataSO[s][baseCol + 1]) || 0;
                var potongKmrn = (day > 1) ? (parseFloat(dataSO[s][baseCol - 2]) || 0) : 0;
                if (potongToday > potongKmrn && !hasProcessOutput) {
                  detailAnomaliHarian.push("<b>Tgl " + day + "</b>: Stok Potong naik (+" + (potongToday - potongKmrn).toFixed(2) + "), tapi tidak ada record di Process Management.");
                }
              }
            }
          } else {
            for (var s = 2; s < dataSO.length; s++) {
              if (cleanItemName(dataSO[s][2]) === cleanCDItem) {
                var baseCol = 10 + ((day - 1) * 3);
                var utuhToday = parseFloat(dataSO[s][baseCol]) || 0;
                var utuhKmrn = (day > 1) ? (parseFloat(dataSO[s][baseCol - 3]) || 0) : 0;
                var isExceptionBR = false;

                if (cleanCDItem.indexOf("bumbu rujak") > -1) {
                  isExceptionBR = hasInTitoRecord(day, "cireng", inRecords);
                }

                if (utuhToday > utuhKmrn + 0.1 && qtyInTito === 0 && !isExceptionBR) {
                  if (cleanCDItem.indexOf("bumbu rujak") > -1) {
                    detailAnomaliHarian.push("<b>Tgl " + day + "</b>: Stok SO naik (+" + (utuhToday - utuhKmrn).toFixed(2) + "), tapi tidak ada penerimaan Cireng di In TITO.");
                  } else {
                    detailAnomaliHarian.push("<b>Tgl " + day + "</b>: Stok SO naik (+" + (utuhToday - utuhKmrn).toFixed(2) + "), namun di In TITO belum di-input / salah UOM.");
                  }
                }
              }
            }
          }
        }

        var deskripsi = "Minus (" + valActual.toFixed(2) + ").<br>";
        if (detailAnomaliHarian.length > 0) {
          deskripsi += "<div style='margin-top:4px; font-size:12px; color:#991b1b;'>" + detailAnomaliHarian.join("<br>") + "</div>";
        } else {
          deskripsi += "<span style='font-size:12px; color:#6b7280;'>Penyebab: Selisih akumulasi pemakaian harian vs stok akhir SO. Periksa rekap MTD In TITO & SO.</span>";
        }

        anomaliesCD.push({ item: cdItem, issue: deskripsi });
      }
    }
  }

  return anomaliesCD;
}

function analyzeProcessManagement(dataPM) {
  var anomaliesPM = [];
  var comboTracker = {};

  for (var p = 1; p < dataPM.length; p++) {
    var rowPM = dataPM[p];
    var rowText = rowPM.join(" ").toLowerCase();
    if (rowText.indexOf("adjust by cc") > -1) continue;

    var pmDate = rowPM[0];
    var pmKategori = rowPM[1] ? rowPM[1].toString().trim() : "";
    var pmItem = rowPM[2] ? rowPM[2].toString().trim() : "";
    var pmUomIn = rowPM[3] ? rowPM[3].toString().trim() : "";
    var pmQtyProc = parseFloat(rowPM[4]) || 0;
    var pmUomOut = rowPM[5] ? rowPM[5].toString().trim() : "";
    var pmQtyHasil = parseFloat(rowPM[6]) || 0;
    var pmColor = rowPM[7] ? rowPM[7].toString().trim().toUpperCase() : "";

    if (!pmKategori || !pmItem || pmKategori.toUpperCase() === "KATEGORI") continue;

    var katUpper = pmKategori.toUpperCase();
    var itemLower = pmItem.toLowerCase();
    var uomInLower = pmUomIn.toLowerCase();
    var uomOutLower = pmUomOut.toLowerCase();
    var dateLabel = pmDate ? "Tgl " + pmDate : "Row " + (p + 1);

    if (pmColor && pmColor !== "CLEAR") {
      anomaliesPM.push({ process: pmKategori + " (" + dateLabel + ")", item: pmItem, issue: "Status belum CLEAR (" + pmColor + ")." });
    }

    // Kategori campuran 2 bahan menjadi 1 hasil (Chia Puding & Aloe Vera + Selasih)
    var isChia = katUpper.indexOf("CHIA") > -1;
    var isAloe = katUpper.indexOf("ALOE") > -1;
    var isComboMix = (isChia || isAloe);

    var isExemptEmpty = (
      itemLower.indexOf("pisang") > -1 ||
      isComboMix ||
      katUpper.indexOf("SELASIH") > -1
    );

    if (pmQtyProc > 0 && pmQtyHasil === 0 && !isExemptEmpty) {
      anomaliesPM.push({ process: pmKategori + " (" + dateLabel + ")", item: pmItem, issue: "Process QTY diisi (" + pmQtyProc + ") tapi HASIL QTY kosong/0." });
    }

    // Catat status gabungan per tanggal untuk campuran 2 bahan
    if (isComboMix) {
      var comboKey = (isChia ? "CHIA" : "ALOE") + "|" + dateLabel;
      var comboLabel = (isChia ? "Chia Puding" : "Aloe Vera + Selasih") + " (" + dateLabel + ")";
      if (!comboTracker[comboKey]) {
        comboTracker[comboKey] = { label: comboLabel, hasQtyOut: false, hasKgOut: false };
      }
      if (pmQtyHasil > 0) comboTracker[comboKey].hasQtyOut = true;
      if (uomOutLower === "kg") comboTracker[comboKey].hasKgOut = true;
    }

    if (katUpper.indexOf("AIR TEH") > -1) {
      if (itemLower.indexOf("(gram)") === -1) anomaliesPM.push({ process: "Air Teh (" + dateLabel + ")", item: pmItem, issue: "Salah Item Bahan Baku. Diinput '" + pmItem + "', Seharusnya 'Teh (Gram)'." });
      if (uomInLower !== "gram") anomaliesPM.push({ process: "Air Teh (" + dateLabel + ")", item: pmItem, issue: "Salah UOM Input. Diinput '" + pmUomIn + "', Seharusnya 'Gram'." });
      if (uomOutLower !== "liter") anomaliesPM.push({ process: "Air Teh (" + dateLabel + ")", item: pmItem, issue: "Salah UOM Hasil. Diinput '" + pmUomOut + "', Seharusnya 'Liter'." });
    } 
    else if (katUpper.indexOf("GULA CAIR") > -1) {
      if (itemLower.indexOf("gula kuning") > -1 && itemLower.indexOf("(kg)") === -1) anomaliesPM.push({ process: "Gula Cair (" + dateLabel + ")", item: pmItem, issue: "Salah Item Bahan Baku. Diinput '" + pmItem + "', Seharusnya 'Gula kuning (Kg)'." });
      if (uomInLower !== "kg") anomaliesPM.push({ process: "Gula Cair (" + dateLabel + ")", item: pmItem, issue: "Salah UOM Input. Diinput '" + pmUomIn + "', Seharusnya 'Kg'." });
      if (uomOutLower !== "liter") anomaliesPM.push({ process: "Gula Cair (" + dateLabel + ")", item: pmItem, issue: "Salah UOM Hasil. Diinput '" + pmUomOut + "', Seharusnya 'Liter'." });
    } 
    else if (katUpper.indexOf("BUAH PERAS") > -1) {
      var isLemon = itemLower.indexOf("lemon") > -1;
      if (itemLower.indexOf("potong") > -1 && !isLemon) {
        anomaliesPM.push({ process: "Buah Peras (" + dateLabel + ")", item: pmItem, issue: "Bahan baku proses tidak boleh berupa buah (Potong). Harus (Utuh)." });
      }
      if (isLemon && (itemLower.indexOf("potong") > -1 || itemLower.indexOf("daging") > -1)) {
        if (uomOutLower !== "kg") anomaliesPM.push({ process: "Buah Peras (" + dateLabel + ")", item: pmItem, issue: "Salah UOM Hasil. Diinput '" + pmUomOut + "', Seharusnya 'Kg'." });
      } else {
        if (uomOutLower !== "liter") anomaliesPM.push({ process: "Buah Peras (" + dateLabel + ")", item: pmItem, issue: "Salah UOM Hasil. Diinput '" + pmUomOut + "', Seharusnya 'Liter'." });
      }
    } 
    else if (katUpper.indexOf("BUAH POTONG") > -1) {
      var isLemonBP = itemLower.indexOf("lemon") > -1;
      if (itemLower.indexOf("potong") > -1 && !isLemonBP) {
        anomaliesPM.push({ process: "Buah Potong (" + dateLabel + ")", item: pmItem, issue: "Bahan baku proses tidak boleh berupa buah (Potong). Harus (Utuh)." });
      }
      if (uomOutLower !== "kg" && itemLower.indexOf("pisang") === -1 && itemLower.indexOf("kurma") === -1) {
        anomaliesPM.push({ process: "Buah Potong (" + dateLabel + ")", item: pmItem, issue: "Salah UOM Hasil. Diinput '" + pmUomOut + "', Seharusnya 'Kg'." });
      }
    } 
    else if (isChia) {
      if (itemLower.indexOf("chia") > -1 && (itemLower.indexOf("(gram)") === -1 || uomInLower !== "gram")) anomaliesPM.push({ process: "Chia Puding (" + dateLabel + ")", item: pmItem, issue: "Chia Seed harus '(Gram)' dengan UOM Input 'Gram'." });
      if (itemLower.indexOf("uht") > -1 && (itemLower.indexOf("(ml)") === -1 || uomInLower !== "ml")) anomaliesPM.push({ process: "Chia Puding (" + dateLabel + ")", item: pmItem, issue: "UHT harus '(Ml)' dengan UOM Input 'Ml'." });
      if (uomOutLower !== "" && uomOutLower !== "kg") anomaliesPM.push({ process: "Chia Puding (" + dateLabel + ")", item: pmItem, issue: "Salah UOM Hasil. Diinput '" + pmUomOut + "', Seharusnya 'Kg'." });
    } 
    else if (katUpper.indexOf("SELASIH") > -1 && !isAloe) {
      if (itemLower.indexOf("selasih") > -1 && (itemLower.indexOf("(gram)") === -1 || uomInLower !== "gram")) anomaliesPM.push({ process: "Selasih (" + dateLabel + ")", item: pmItem, issue: "Selasih harus '(Gram)' dengan UOM Input 'Gram'." });
      if (uomOutLower !== "gram") anomaliesPM.push({ process: "Selasih (" + dateLabel + ")", item: pmItem, issue: "Salah UOM Hasil. Seharusnya 'Gram'." });
    } 
    else if (isAloe) {
      if (itemLower.indexOf("aloe vera") > -1 && (itemLower.indexOf("(kg)") === -1 || uomInLower !== "kg")) anomaliesPM.push({ process: "Aloe Vera + Selasih (" + dateLabel + ")", item: pmItem, issue: "Aloe Vera harus '(Kg)' dengan UOM Input 'Kg'." });
      if (itemLower.indexOf("selasih") > -1 && (itemLower.indexOf("(gram)") === -1 || uomInLower !== "gram")) anomaliesPM.push({ process: "Aloe Vera + Selasih (" + dateLabel + ")", item: pmItem, issue: "Selasih harus '(Gram)' dengan UOM Input 'Gram'." });
      if (uomOutLower !== "" && uomOutLower !== "kg") anomaliesPM.push({ process: "Aloe Vera + Selasih (" + dateLabel + ")", item: pmItem, issue: "Salah UOM Hasil. Diinput '" + pmUomOut + "', Seharusnya 'Kg'." });
    } 
    else if (katUpper.indexOf("CREAMER") > -1) {
      if (itemLower.indexOf("creamer") > -1 && (itemLower.indexOf("(gram)") === -1 || uomInLower !== "gram")) anomaliesPM.push({ process: "Creamer Cair (" + dateLabel + ")", item: pmItem, issue: "Creamer harus '(Gram)' dengan UOM Input 'Gram'." });
      if (uomOutLower !== "liter") anomaliesPM.push({ process: "Creamer Cair (" + dateLabel + ")", item: pmItem, issue: "Salah UOM Hasil. Seharusnya 'Liter'." });
    } 
    else if (katUpper.indexOf("SALAD") > -1) {
      if (itemLower.indexOf("yoghurt") > -1 && (itemLower.indexOf("(pack)") === -1 || uomInLower !== "pack")) anomaliesPM.push({ process: "Saus Salad Buah (" + dateLabel + ")", item: pmItem, issue: "Saus Yoghurt harus '(Pack)' dengan UOM Input 'Pack'." });
      if (itemLower.indexOf("skm") > -1 && (itemLower.indexOf("(ml)") === -1 || uomInLower !== "ml")) anomaliesPM.push({ process: "Saus Salad Buah (" + dateLabel + ")", item: pmItem, issue: "SKM harus '(Ml)' dengan UOM Input 'Ml'." });
      if (uomOutLower !== "gram") anomaliesPM.push({ process: "Saus Salad Buah (" + dateLabel + ")", item: pmItem, issue: "Salah UOM Hasil. Seharusnya 'Gram'." });
    }
  }

  // Pastikan minimal salah satu dari 2 bahan campuran punya HASIL QTY & UOM Kg
  for (var cKey in comboTracker) {
    var combo = comboTracker[cKey];
    if (!combo.hasQtyOut) {
      anomaliesPM.push({ process: combo.label, item: "Campuran 2 Bahan", issue: "Kedua bahan campuran memiliki HASIL QTY kosong/0." });
    } else if (!combo.hasKgOut) {
      anomaliesPM.push({ process: combo.label, item: "Campuran 2 Bahan", issue: "Salah satu bahan campuran harus memiliki UOM Hasil 'Kg'." });
    }
  }

  return anomaliesPM;
}