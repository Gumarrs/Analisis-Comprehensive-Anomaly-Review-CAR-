/**
 * ============================================================================
 * 1. ANALISIS MENDALAM: VARIANCE - USAGE (DENGAN VALUASI RUPIAH)
 * ============================================================================
 */
function analyzeVarianceUsage(dataVar, context) {
  var anomaliesVar = [];
  var inDetailByDayItem = context.inDetailByDayItem || {};
  var inDupCounter = context.inDupCounter || {};
  var wmRecords = context.wmRecords || {};
  var pmRecords = context.pmRecords || {};
  var priceMap = context.priceMap || {};

  var totalOveruseRp = 0;   // Rugi pemakaian berlebih (Actual > System)
  var totalUnderuseRp = 0;  // Selisih tidak sesuai sistem (Actual < System)

  var currentCategory = "";

  for (var v = 2; v < dataVar.length; v++) {
    var rowTextV = dataVar[v].join(" ").toLowerCase();
    if (rowTextV.indexOf("adjust by cc") > -1) continue;

    var vSku = dataVar[v][0] ? dataVar[v][0].toString().trim().toUpperCase() : "";
    var vItem = dataVar[v][1];
    var vUom = dataVar[v][2] ? dataVar[v][2].toString().trim() : "";

    // Deteksi baris header kategori (Baris yang kolom A-nya bertuliskan "SKU")
    if (vSku === "SKU") {
      currentCategory = vItem ? vItem.toString().trim().toUpperCase() : "";
      continue;
    }

    if (!vSku || !vItem || typeof vItem !== "string") continue;

    var cleanVItem = cleanItemName(vItem);
    var meta = (typeof ITEM_META !== "undefined" && ITEM_META[cleanVItem])
      ? ITEM_META[cleanVItem]
      : { pack: 1, portion: [], tol: 0.1, processed: true };

    var priceInfo = lookupItemPrice(vItem, currentCategory, priceMap);

    // Pre-kalkulasi selisih harian (Tgl 1-31) untuk deteksi efek carryover antar-hari
    var dailySel = {};
    for (var dayIdx = 1; dayIdx <= 31; dayIdx++) {
      var colCheck = 4 + ((dayIdx - 1) * 5);
      if (colCheck + 1 < dataVar[v].length) {
        var sVal = parseFloat(dataVar[v][colCheck]) || 0;
        var aVal = parseFloat(dataVar[v][colCheck + 1]) || 0;
        dailySel[dayIdx] = sVal - aVal;
      }
    }

    for (var day = 1; day <= 31; day++) {
      var baseVCol = 4 + ((day - 1) * 5);
      if (baseVCol + 4 >= dataVar[v].length) continue;

      var lamp = dataVar[v][baseVCol + 4];
      var isRed = !!lamp && lamp.toString().indexOf("🔴") > -1;

      var sys = parseFloat(dataVar[v][baseVCol]) || 0;
      var act = parseFloat(dataVar[v][baseVCol + 1]) || 0;
      var pctRaw = parseFloat(dataVar[v][baseVCol + 3]);
      var pctStr = !isNaN(pctRaw) ? (pctRaw * 100).toFixed(1) + "%" : "-";

      var sel = sys - act;
      var absSel = Math.abs(sel);

      // Syarat masuk temuan per kategori (lihat varianceQualifies)
      if (!varianceQualifies(currentCategory, cleanVItem, Math.round(absSel * 1e6) / 1e6, isRed)) continue;

      var arahLabel = (sel < 0) ? "LEBIH PAKAI" : "KURANG PAKAI";

      // 1. Konversi otomatis ke satuan Pack atau Porsi resep
      var equivNote = "";
      var packSz = meta.pack;
      var tol = meta.tol;
      var nPacks = (packSz > 1) ? Math.round(absSel / packSz) : 0;
      var isPackMultiple = (packSz > 1 && nPacks >= 1 && Math.abs(absSel - (nPacks * packSz)) <= tol);

      if (isPackMultiple) {
        equivNote = " (≈ " + nPacks + " Pack)";
      } else if (meta.portion && meta.portion.length > 0) {
        for (var pIdx = 0; pIdx < meta.portion.length; pIdx++) {
          var pSz = meta.portion[pIdx];
          if (pSz > 1 && absSel >= pSz && Math.abs(absSel % pSz) <= (tol / 2)) {
            var nPorsi = Math.round(absSel / pSz);
            equivNote = " (≈ " + nPorsi + " Porsi)";
            break;
          }
        }
      }

      // 2. Kalkulasi Nilai Kerugian / Selisih dalam Rupiah (Konversi sesuai UOM Harga)
      var itemLossRp = 0;
      var rupiahHtml = "";
      if (priceInfo) {
        var conv = convertQtyToPriceUom(absSel, vUom, priceInfo.uom, meta);
        itemLossRp = Math.round(conv.qty * priceInfo.price);

        if (sel < 0) {
          totalOveruseRp += itemLossRp;
        } else {
          totalUnderuseRp += itemLossRp;
        }

        var convDetail = conv.converted
          ? " (" + conv.qty.toFixed(2) + " " + priceInfo.rawUom + " × " + formatRupiah(priceInfo.price) + ")"
          : " (@ " + formatRupiah(priceInfo.price) + "/" + priceInfo.rawUom + ")";

        var lossLabel = (sel < 0) ? "Potensi Rugi" : "Nilai Selisih";
        var lossBg = (sel < 0) ? "#fef2f2" : "#fffbeb";
        var lossBorder = (sel < 0) ? "#fecaca" : "#fde68a";
        var lossTxtColor = (sel < 0) ? "#b91c1c" : "#b45309";

        rupiahHtml = "<div style='margin-top:4px; padding:3px 6px; background:" + lossBg + "; border:1px solid " + lossBorder + "; border-radius:4px; font-size:11.5px; color:" + lossTxtColor + ";'>" +
                     "<strong>" + lossLabel + ": " + formatRupiah(itemLossRp) + "</strong>" +
                     "<span style='color:#6b7280;'>" + convDetail + "</span></div>";
      } else {
        rupiahHtml = "<div style='margin-top:3px; font-size:11px; color:#9ca3af;'>Harga COGS tidak ditemukan di In, TITO</div>";
      }

      // 3. Analisis Lintas-Sheet (In, TITO | Daily - SO | Process - Mgmt | Waste - Mgmt)
      var causes = [];
      var dItemKey = day.toString() + "-" + cleanVItem;
      var prevItemKey = (day - 1).toString() + "-" + cleanVItem;
      var inTodayList = inDetailByDayItem[dItemKey] || [];
      var inPrevList = inDetailByDayItem[prevItemKey] || [];
      var wmQty = wmRecords[dItemKey] || 0;
      var pmQty = pmRecords[dItemKey] || 0;

      // A. Cek Double Input di In, TITO
      var isDupIn = false;
      for (var xIdx = 0; xIdx < inTodayList.length; xIdx++) {
        var dupCheckKey = day.toString() + "-" + inTodayList[xIdx].kat.toUpperCase() + "-" + cleanVItem;
        if (inDupCounter[dupCheckKey] > 1) {
          isDupIn = true;
          break;
        }
      }
      if (isDupIn) {
        causes.push("[In, TITO] Terdeteksi DOUBLE INPUT pada tanggal ini");
      }

      // B. Cek Efek Carryover / Cermin SO dari H-1
      if (day > 1 && dailySel[day - 1] !== undefined && (dailySel[day - 1] * sel < 0) && Math.abs(dailySel[day - 1]) > 0.01) {
        var prevArah = (dailySel[day - 1] < 0) ? "Lebih Pakai" : "Kurang Pakai";
        causes.push("[Daily SO] Efek Carryover: Tgl " + (day - 1) + " tercatat " + prevArah + " " + Math.abs(dailySel[day - 1]).toFixed(2) + " " + vUom + " (indikasi salah input stok akhir H-1)");
      }

      // C. Cek Kesesuaian Kemasan Utuh vs Olahan / Waste
      if (isPackMultiple) {
        if (sel > 0) {
          if (inTodayList.length > 0 || inPrevList.length > 0) {
            causes.push("[In, TITO / SO] Cek double input IN (" + nPacks + " Pack) atau stok Utuh Daily SO kelebihan " + nPacks + " Pack");
          } else {
            causes.push("[Daily SO] Stok Utuh kemungkinan kelebihan " + nPacks + " Pack (atau stok kemarin kurang " + nPacks + " Pack)");
          }
        } else {
          causes.push("[In, TITO / SO] Kemungkinan belum input IN/TI (" + nPacks + " Pack), Transfer OUT (" + nPacks + " Pack) belum dicatat, atau stok Utuh Daily SO kurang " + nPacks + " Pack");
        }
      } else {
        if (sel < 0) {
          if (meta.processed && pmQty === 0) {
            causes.push("[Process Mgmt] Belum ada input hasil proses pada tgl ini (cek hasil proses atau stok Potong di Daily SO)");
          } else if (wmQty === 0) {
            causes.push("[Waste Mgmt] Waste belum terinput (produk gagal/gosong/tester) atau salah hitung stok Potong/Open di Daily SO");
          } else {
            causes.push("[Waste / SO] Waste tercatat (" + wmQty + " " + vUom + "), namun masih selisih — cek stok Potong/Open di Daily SO");
          }
        } else {
          if (meta.processed && pmQty > 0) {
            causes.push("[Process Mgmt] Cek kelebihan input hasil timbangan proses atau stok Potong Daily SO kelebihan");
          } else {
            causes.push("[Daily SO] Cek stok Potong/Open di Daily SO (terinput lebih besar dari fisik aktual)");
          }
        }
      }

      var badgeColor = (sel < 0) ? "#dc2626" : "#d97706";
      var summaryHtml = "<span style='color:" + badgeColor + "; font-weight:700;'>" + arahLabel + " " + absSel.toFixed(2) + " " + vUom + equivNote + "</span>" +
                        "<div style='font-size:12px; color:#4b5563; margin-top:2px;'>Sys: " + sys.toFixed(2) + " | Act: " + act.toFixed(2) + " (" + pctStr + ")</div>" +
                        rupiahHtml;

      var analysisHtml = "<div style='font-size:12.5px; color:#1f2937; line-height:1.45;'>" +
                         causes.map(function(c) { return "• " + c; }).join("<br>") +
                         "</div>";

      anomaliesVar.push({
        item: vItem,
        category: currentCategory,
        date: day,
        lossRp: itemLossRp,
        isOveruse: (sel < 0),
        summary: summaryHtml,
        issue: analysisHtml
      });
    }
  }

  return {
    list: anomaliesVar,
    totalOveruseRp: totalOveruseRp,
    totalUnderuseRp: totalUnderuseRp,
    totalAllRp: totalOveruseRp + totalUnderuseRp
  };
}

/**
 * Aturan masuk temuan Variance - Usage per kategori. q = |QTY selisih|.
 *  Buah Potong & Frozen : q > 2, atau q >= 1 dan 🔴
 *  Buah Peras           : q > 0,5, atau q >= 0,5 dan 🔴
 *  Cemilan Singkong     : q >= 87,5
 *  Cemilan Kentang Gor. : q >= 200
 *  Cemilan lainnya      : q != 0 dan 🔴
 *  NPD Kurma            : q >= 50 atau 🔴
 *  NPD Air Kelapa       : q >= 200 atau 🔴
 *  NPD Daging Kelapa    : q >= 0,1 atau 🔴
 *  NPD Bakmie/Bakso/Tahu Walik : q != 0 dan 🔴
 * Kategori/item di luar daftar: tetap aturan lama (hanya 🔴).
 */
function varianceQualifies(category, cleanName, q, isRed) {
  var cat = (category || "").toString().toUpperCase();
  var n = cleanName || "";

  var isFruitCut = cat.indexOf("POTONG") > -1 || cat.indexOf("FROZEN") > -1 || cat.indexOf("BEKU") > -1;
  var isPeras = cat.indexOf("PERAS") > -1;
  var isCemilan = cat.indexOf("CEMILAN") > -1;
  var isNpd = cat.indexOf("NPD") > -1;

  if (isFruitCut) return q > 2 || (q >= 1 && isRed);
  if (isPeras) return q > 0.5 || (q >= 0.5 && isRed);

  var byName = /singkong|kentang goreng|kurma|air kelapa|daging kelapa|bakmie|bakso|tahu walik/.test(n);
  if (isCemilan || isNpd || byName) {
    if (n.indexOf("singkong") > -1) return q >= 87.5;
    if (n.indexOf("kentang goreng") > -1) return q >= 200;
    if (n.indexOf("kurma") > -1) return q >= 50 || isRed;
    if (n.indexOf("daging kelapa") > -1) return q >= 0.1 || isRed;
    if (n.indexOf("air kelapa") > -1) return q >= 200 || isRed;
    if (n.indexOf("bakmie") > -1 || n.indexOf("bakso") > -1 || n.indexOf("tahu walik") > -1) return q > 0 && isRed;
    if (isCemilan) return q > 0 && isRed;
  }
  return isRed;
}

/**
 * ============================================================================
 * 2. ANALISIS KHUSUS: PENYUSUTAN (SHRINKAGE)
 * ============================================================================
 */
function analyzePenyusutan(dataPen) {
  var anomaliesPen = [];
  var newArrMap = {};
  var newArrOrder = [];
  var EPS = 1e-9;

  for (var pRow = 2; pRow < dataPen.length; pRow++) {
    var rowTextPen = dataPen[pRow].join(" ").toLowerCase();
    if (rowTextPen.indexOf("adjust by cc") > -1) continue;

    var pSku = dataPen[pRow][0] ? dataPen[pRow][0].toString().trim().toUpperCase() : "";
    var pItem = dataPen[pRow][1];
    var pUom = dataPen[pRow][2] ? dataPen[pRow][2].toString().trim() : "Kg";

    if (!pSku || pSku === "SKU" || !pItem || typeof pItem !== "string") continue;

    for (var dayP = 1; dayP <= 31; dayP++) {
      var basePCol = 4 + ((dayP - 1) * 5);
      if (basePCol + 4 >= dataPen[pRow].length) continue;

      var lampP = dataPen[pRow][basePCol + 4];
      var isRedP = !!lampP && lampP.toString().indexOf("🔴") > -1;

      var sysP = parseFloat(dataPen[pRow][basePCol]) || 0;
      var actP = parseFloat(dataPen[pRow][basePCol + 1]) || 0;
      var varQtyP = parseFloat(dataPen[pRow][basePCol + 2]);
      var varPctP = parseFloat(dataPen[pRow][basePCol + 3]);

      if (isNaN(varQtyP)) varQtyP = actP - sysP;
      var pctNum = !isNaN(varPctP) ? varPctP * 100 : NaN;   // dalam satuan persen
      var pctEmpty = isNaN(pctNum);
      var pctText = !pctEmpty ? pctNum.toFixed(2) + "%" : "-";

      var qtyPlus = varQtyP > EPS;
      var qtyZero = Math.abs(varQtyP) <= EPS;

      if (isRedP) {
        var pctZero = !pctEmpty && Math.abs(pctNum) <= EPS;

        // 🔴, QTY 0 dan % 0/kosong: barang baru datang (utuh) -> dicatat saja, bukan temuan
        if (qtyZero && (pctEmpty || pctZero)) {
          if (sysP !== 0 || actP !== 0) {
            if (!newArrMap[pItem]) { newArrMap[pItem] = []; newArrOrder.push(pItem); }
            newArrMap[pItem].push(dayP);
          }
          continue;
        }
        // 🔴 dan % tepat 0 -> bukan temuan
        if (pctZero) continue;
        // 🔴 dan % tepat 100 -> bukan temuan
        if (!pctEmpty && Math.abs(Math.abs(pctNum) - 100) <= 1e-6) continue;
      }

      var pctOver = isRedP && !pctEmpty && Math.abs(pctNum) > 6;
      if (!qtyPlus && !pctOver) continue;

      var notePenyusutan = qtyPlus
        ? "Surplus penyusutan +" + varQtyP.toFixed(2) + " " + pUom + " (" + pctText + ") — cek timbangan hasil potong vs utuh."
        : "Susut melebihi batas: " + varQtyP.toFixed(2) + " " + pUom + " (" + pctText + ").";

      anomaliesPen.push({
        item: pItem,
        date: dayP,
        sysAct: "Sys: " + sysP.toFixed(2) + " | Act: " + actP.toFixed(2),
        issue: "<span style='color:#dc2626; font-weight:600;'>" + notePenyusutan + "</span>"
      });
    }
  }

  var newArrivals = newArrOrder.map(function(name) { return { item: name, dates: newArrMap[name] }; });
  return { list: anomaliesPen, newArrivals: newArrivals };
}
