/**
 * ============================================================================
 * 1. ANALISIS MENDALAM: VARIANCE - USAGE (DENGAN VALUASI RUPIAH)
 * ============================================================================
 */
/**
 * Bangun peta kolom hari (1..31 -> index 0-based kolom SYSTEM) dari baris 1 header Variance - Usage.
 * Fallback ke rumus standar 4 + ((day - 1) * 5) jika header tanggal tidak terdeteksi.
 */
function buildVarDayColMap(dataVar) {
  var map = {};
  var headerRow = dataVar && dataVar.length > 0 ? dataVar[0] : [];
  for (var c = 3; c < headerRow.length; c++) {
    var val = headerRow[c];
    if (val === null || val === undefined || val === "") continue;
    var dayNum = 0;
    if (typeof val === "number" && val >= 1 && val <= 31 && Math.floor(val) === val) {
      dayNum = val;
    } else if (val instanceof Date) {
      dayNum = val.getDate();
    } else {
      var s = val.toString().trim();
      var m = s.match(/^(\d{1,2})$/);
      if (m) {
        var parsed = parseInt(m[1], 10);
        if (parsed >= 1 && parsed <= 31) dayNum = parsed;
      }
    }
    if (dayNum >= 1 && dayNum <= 31 && map[dayNum] === undefined) {
      map[dayNum] = c;
    }
  }
  return map;
}

function analyzeVarianceUsage(dataVar, context) {
  var anomaliesVar = [];
  var inDetailByDayItem = context.inDetailByDayItem || {};
  var inDupCounter = context.inDupCounter || {};
  var wmRecords = context.wmRecords || {};
  var pmRecords = context.pmRecords || {};
  var priceMap = context.priceMap || {};
  var ssId = context.ssId || "";
  var maxDay = (context.maxDay !== undefined && context.maxDay !== null) ? parseInt(context.maxDay, 10) : 31;
  if (isNaN(maxDay)) maxDay = 31;
  if (maxDay < 0) maxDay = 0;
  if (maxDay > 31) maxDay = 31;

  var dayColMap = buildVarDayColMap(dataVar);
  function getBaseVCol(d) {
    return dayColMap[d] !== undefined ? dayColMap[d] : (4 + ((d - 1) * 5));
  }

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

    // Pre-kalkulasi selisih harian (Tgl 1..maxDay) untuk deteksi efek carryover antar-hari
    var dailySel = {};
    for (var dayIdx = 1; dayIdx <= maxDay; dayIdx++) {
      var colCheck = getBaseVCol(dayIdx);
      if (colCheck + 1 < dataVar[v].length) {
        var sVal = parseFloat(dataVar[v][colCheck]) || 0;
        var aVal = parseFloat(dataVar[v][colCheck + 1]) || 0;
        dailySel[dayIdx] = sVal - aVal;
      }
    }

    for (var day = 1; day <= maxDay; day++) {
      var baseVCol = getBaseVCol(day);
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

      // A. Cek Actual Negatif (indikasi stok akhir Daily SO melonjak drastis / kurang input masuk)
      if (act < 0) {
        causes.push("[Actual Negatif] Pemakaian aktual " + act.toFixed(2) + " " + vUom + " (negatif) — cek stok akhir Daily SO vs Process/In");
      }

      // B. Cek Double Input di In, TITO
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

      // C. Cek Efek Carryover / Cermin SO dari H-1
      if (day > 1 && dailySel[day - 1] !== undefined && (dailySel[day - 1] * sel < 0) && Math.abs(dailySel[day - 1]) > 0.01) {
        var prevArah = (dailySel[day - 1] < 0) ? "Lebih Pakai" : "Kurang Pakai";
        causes.push("[Daily SO] Efek Carryover: Tgl " + (day - 1) + " tercatat " + prevArah + " " + Math.abs(dailySel[day - 1]).toFixed(2) + " " + vUom + " (indikasi salah input stok akhir H-1)");
      }

      // D. Cek Kesesuaian Kemasan Utuh vs Olahan / Waste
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

      var row1 = v + 1;
      var sysCol1 = baseVCol + 1;
      var actCol1 = baseVCol + 2;
      var diffCol1 = baseVCol + 3;
      var sysAddr = toA1Address(row1, sysCol1);
      var actAddr = toA1Address(row1, actCol1);
      var diffAddr = toA1Address(row1, diffCol1);

      var badgeColor = (sel < 0) ? "#dc2626" : "#d97706";
      var summaryHtml = "<span style='color:" + badgeColor + "; font-weight:700;'>" + arahLabel + " " + absSel.toFixed(2) + " " + vUom + equivNote + "</span>" +
                        "<div style='font-size:12px; color:#4b5563; margin-top:2px;'>Sys (" + sysAddr + "): <b>" + sys.toFixed(2) + "</b> | Act (" + actAddr + "): <b>" + act.toFixed(2) + "</b> (" + pctStr + ")</div>" +
                        rupiahHtml;

      var analysisHtml = "<div style='font-size:12.5px; color:#1f2937; line-height:1.45;'>" +
                         causes.map(function(c) { return "• " + c; }).join("<br>") +
                         "</div>";

      anomaliesVar.push({
        ssId: ssId,
        row: row1,
        sysCol: sysCol1,
        actCol: actCol1,
        diffCol: diffCol1,
        sysAddr: sysAddr,
        actAddr: actAddr,
        diffAddr: diffAddr,
        sku: vSku,
        item: vItem,
        uom: vUom,
        category: currentCategory,
        date: day,
        sys: Math.round(sys * 1e4) / 1e4,
        act: Math.round(act * 1e4) / 1e4,
        sel: Math.round(sel * 1e4) / 1e4,
        pctStr: pctStr,
        lossRp: itemLossRp,
        isOveruse: (sel < 0),
        equivNote: equivNote,
        summary: summaryHtml,
        issue: analysisHtml,
        causesList: causes,
        prevDaySel: (day > 1 && dailySel[day - 1] !== undefined) ? Math.round(dailySel[day - 1] * 1e4) / 1e4 : null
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
 * ============================================================================
 * 1B. PENELUSURAN RUMUS DINAMIS (MODAL DETAIL VARIANCE - USAGE)
 * ============================================================================
 * Membaca rumus live di sel SYSTEM (mis. T9) & ACTUAL (mis. U9) dari sheet
 * 'Variance - Usage', lalu menelusuri setiap referensi lintas-sheet secara dinamis
 * ('Recipe - Minuman', 'Recipe - Makanan', 'Sold - Item', 'Daily - SO',
 *  'In, TITO', 'Process - Management', 'Waste - Management', dsb.).
 */
function getVarianceFormulaDetail(ssId, row1, day, sysCol1, actCol1, extra) {
  try {
    extra = extra || {};
    if (!ssId) throw new Error("ID Spreadsheet kosong.");
    var ss = SpreadsheetApp.openById(ssId);
    var sheetVar = ss.getSheetByName('Variance - Usage');
    if (!sheetVar) throw new Error("Sheet 'Variance - Usage' tidak ditemukan.");

    var r = parseInt(row1, 10);
    var sc = parseInt(sysCol1, 10);
    var ac = parseInt(actCol1, 10);
    var dayNum = parseInt(day, 10) || 0;

    var sysAddr = toA1Address(r, sc);
    var actAddr = toA1Address(r, ac);
    var diffAddr = toA1Address(r, ac + 1);

    var rowMetaVals = sheetVar.getRange(r, 1, 1, 3).getValues()[0];
    var sku = rowMetaVals[0] ? rowMetaVals[0].toString().trim() : (extra.sku || "");
    var itemName = rowMetaVals[1] ? rowMetaVals[1].toString().trim() : (extra.item || "");
    var uom = rowMetaVals[2] ? rowMetaVals[2].toString().trim() : (extra.uom || "");

    var pairValues = sheetVar.getRange(r, sc, 1, 4).getValues()[0];
    var pairFormulas = sheetVar.getRange(r, sc, 1, 2).getFormulas()[0];

    var sheetSys = parseFloat(pairValues[0]);
    if (isNaN(sheetSys)) sheetSys = 0;
    var sheetAct = parseFloat(pairValues[1]);
    if (isNaN(sheetAct)) sheetAct = 0;
    var sheetDiffRaw = parseFloat(pairValues[2]);
    var sheetDiff = isNaN(sheetDiffRaw) ? (sheetSys - sheetAct) : sheetDiffRaw;
    var sheetPctRaw = parseFloat(pairValues[3]);
    var sheetPctStr = !isNaN(sheetPctRaw) ? (sheetPctRaw * 100).toFixed(2) + "%" : "-";

    var sysFormula = pairFormulas[0] || "";
    var actFormula = pairFormulas[1] || "";

    // Ambil data H-1 (untuk cek carryover di modal)
    var prevDayInfo = null;
    if (dayNum > 1 && sc >= 9) {
      var prevVals = sheetVar.getRange(r, sc - 5, 1, 3).getValues()[0];
      var pSys = parseFloat(prevVals[0]) || 0;
      var pAct = parseFloat(prevVals[1]) || 0;
      prevDayInfo = {
        day: dayNum - 1,
        sysAddr: toA1Address(r, sc - 5),
        actAddr: toA1Address(r, sc - 4),
        sys: roundVarNum_(pSys),
        act: roundVarNum_(pAct),
        sel: roundVarNum_(pSys - pAct)
      };
    }

    // Cache pembacaan sheet supaya 1 sheet hanya dibaca sekali
    var sheetCache = {};
    function getSheetData(name) {
      if (sheetCache[name] !== undefined) return sheetCache[name];
      var sh = ss.getSheetByName(name);
      if (!sh) {
        // Fallback nama alternatif Waste Management
        var alt = null;
        if (name === 'Waste - Management') alt = ss.getSheetByName('Waste Management');
        else if (name === 'Waste Management') alt = ss.getSheetByName('Waste - Management');
        sh = alt;
      }
      if (!sh) {
        sheetCache[name] = null;
        return null;
      }
      var lastR = sh.getLastRow();
      var lastC = sh.getLastColumn();
      if (lastR <= 0 || lastC <= 0) {
        sheetCache[name] = { sheet: sh, name: sh.getName(), values: [] };
        return sheetCache[name];
      }
      var vals = sh.getRange(1, 1, lastR, lastC).getValues();
      sheetCache[name] = { sheet: sh, name: sh.getName(), values: vals };
      return sheetCache[name];
    }

    var ctx = {
      defaultSheet: 'Variance - Usage',
      getSheetData: getSheetData
    };

    var sysTrace = traceFormulaCell_(sysFormula, sheetSys, 'SYSTEM', ctx);
    var actTrace = traceFormulaCell_(actFormula, sheetAct, 'ACTUAL', ctx);

    var insights = buildVarianceInsights_(sysTrace, actTrace, {
      sysAddr: sysAddr,
      actAddr: actAddr,
      sheetSys: sheetSys,
      sheetAct: sheetAct,
      sheetDiff: sheetDiff,
      uom: uom,
      itemName: itemName,
      day: dayNum,
      prevDayInfo: prevDayInfo
    });

    return {
      success: true,
      meta: {
        sku: sku,
        item: itemName,
        uom: uom,
        category: extra.category || "",
        day: dayNum,
        row: r,
        sysAddr: sysAddr,
        actAddr: actAddr,
        diffAddr: diffAddr,
        sheetSys: roundVarNum_(sheetSys),
        sheetAct: roundVarNum_(sheetAct),
        sheetDiff: roundVarNum_(sheetDiff),
        computedDiff: roundVarNum_(sheetSys - sheetAct),
        sheetPctStr: sheetPctStr,
        isOveruse: (sheetSys - sheetAct) < 0,
        lossRp: extra.lossRp || 0,
        equivNote: extra.equivNote || ""
      },
      prevDayInfo: prevDayInfo,
      system: sysTrace,
      actual: actTrace,
      insights: insights
    };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

function roundVarNum_(n) {
  if (n === null || n === undefined || isNaN(n)) return 0;
  var r = Math.round(Number(n) * 10000) / 10000;
  return Math.abs(r) < 1e-9 ? 0 : r;
}

function traceFormulaCell_(formula, sheetValue, role, ctx) {
  var raw = (formula || "").toString().trim();
  if (!raw || raw.charAt(0) !== "=") {
    return {
      role: role,
      formula: raw,
      sheetValue: roundVarNum_(sheetValue),
      computedTotal: roundVarNum_(sheetValue),
      reconciled: true,
      diffFromSheet: 0,
      items: [{
        type: 'literal',
        sign: sheetValue < 0 ? -1 : 1,
        label: raw ? ('Nilai langsung: ' + raw) : 'Nilai statis (tanpa rumus)',
        sheet: ctx.defaultSheet,
        value: roundVarNum_(sheetValue),
        factor: 1,
        contribution: roundVarNum_(sheetValue),
        note: 'Sel ini tidak memiliki rumus ='
      }],
      warnings: []
    };
  }

  var warnings = [];
  var items = [];
  var computed = 0;

  try {
    var tokens = tokenizeFormula_(raw.slice(1));
    var parser = { tokens: tokens, pos: 0 };
    var ast = parseFormulaExpr_(parser);
    var terms = [];
    flattenFormulaTerms_(ast, 1, 1, terms);

    for (var i = 0; i < terms.length; i++) {
      var resolved = resolveFormulaTerm_(terms[i], ctx);
      items.push(resolved);
      computed += resolved.contribution;
      if (resolved.typoWarning) warnings.push(resolved.typoWarning);
      if (resolved.parseWarning) warnings.push(resolved.parseWarning);
    }
  } catch (err) {
    warnings.push("Sebagian rumus tidak dapat diurai otomatis: " + err.message);
    return {
      role: role,
      formula: raw,
      sheetValue: roundVarNum_(sheetValue),
      computedTotal: roundVarNum_(sheetValue),
      reconciled: false,
      diffFromSheet: 0,
      items: [],
      warnings: warnings
    };
  }

  var delta = computed - sheetValue;
  return {
    role: role,
    formula: raw,
    sheetValue: roundVarNum_(sheetValue),
    computedTotal: roundVarNum_(computed),
    reconciled: Math.abs(delta) <= 0.02,
    diffFromSheet: roundVarNum_(delta),
    items: items,
    warnings: warnings
  };
}

/**
 * Tokenizer ekspresi rumus Google Sheets
 */
function tokenizeFormula_(expr) {
  var tokens = [];
  var i = 0;
  var len = expr.length;

  while (i < len) {
    var ch = expr.charAt(i);
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') { i++; continue; }

    // String literal "..." (Google Sheets escapes " as "")
    if (ch === '"') {
      var s = '';
      i++;
      while (i < len) {
        if (expr.charAt(i) === '"') {
          if (i + 1 < len && expr.charAt(i + 1) === '"') {
            s += '"'; i += 2; continue;
          }
          i++; break;
        }
        s += expr.charAt(i); i++;
      }
      tokens.push({ type: 'STRING', value: s });
      continue;
    }

    // Operator / delimiter
    if ('+-*/(),;:'.indexOf(ch) > -1) {
      if (ch === ':') {
        tokens.push({ type: 'OP', value: ':' });
      } else if (ch === '(') {
        tokens.push({ type: 'LPAREN', value: '(' });
      } else if (ch === ')') {
        tokens.push({ type: 'RPAREN', value: ')' });
      } else if (ch === ',' || ch === ';') {
        tokens.push({ type: 'COMMA', value: ch });
      } else {
        tokens.push({ type: 'OP', value: ch });
      }
      i++; continue;
    }

    // Comparison operators (if any inside IF)
    if (ch === '=' || ch === '<' || ch === '>') {
      var two = expr.substr(i, 2);
      if (two === '<=' || two === '>=' || two === '<>') {
        tokens.push({ type: 'CMP', value: two }); i += 2;
      } else {
        tokens.push({ type: 'CMP', value: ch }); i++;
      }
      continue;
    }

    // Number literal
    if ((ch >= '0' && ch <= '9') || (ch === '.' && i + 1 < len && expr.charAt(i + 1) >= '0' && expr.charAt(i + 1) <= '9')) {
      var numStr = '';
      while (i < len && ((expr.charAt(i) >= '0' && expr.charAt(i) <= '9') || expr.charAt(i) === '.')) {
        numStr += expr.charAt(i); i++;
      }
      if (i < len && expr.charAt(i) === '%') {
        i++;
        tokens.push({ type: 'NUMBER', value: parseFloat(numStr) / 100 });
      } else {
        tokens.push({ type: 'NUMBER', value: parseFloat(numStr) });
      }
      continue;
    }

    // Quoted sheet reference: 'Sheet Name'!$A$1 or 'Sheet Name'!$A:$A
    if (ch === "'") {
      var sheetName = '';
      i++;
      while (i < len) {
        if (expr.charAt(i) === "'") {
          if (i + 1 < len && expr.charAt(i + 1) === "'") {
            sheetName += "'"; i += 2; continue;
          }
          i++; break;
        }
        sheetName += expr.charAt(i); i++;
      }
      if (i < len && expr.charAt(i) === '!') {
        i++;
        var refPart = readRefToken_(expr, i);
        i = refPart.nextIdx;
        tokens.push({ type: 'REF', sheet: sheetName, ref: refPart.ref });
      } else {
        tokens.push({ type: 'STRING', value: sheetName });
      }
      continue;
    }

    // Identifier, unquoted Sheet!Ref, or local cell/range ref
    if (/[A-Za-z_$]/.test(ch)) {
      var start = i;
      while (i < len && /[A-Za-z0-9_.$]/.test(expr.charAt(i))) i++;
      var word = expr.slice(start, i);

      // Unquoted sheet ref: Sheet1!A1:B2
      if (i < len && expr.charAt(i) === '!') {
        i++;
        var uRef = readRefToken_(expr, i);
        i = uRef.nextIdx;
        tokens.push({ type: 'REF', sheet: word, ref: uRef.ref });
        continue;
      }

      // Range with colon directly after local ref (e.g. A1:B2 or $F:$F)
      if (i < len && expr.charAt(i) === ':') {
        i++;
        var endPart = '';
        while (i < len && /[A-Za-z0-9$]/.test(expr.charAt(i))) { endPart += expr.charAt(i); i++; }
        tokens.push({ type: 'REF', sheet: '', ref: word + ':' + endPart });
        continue;
      }

      // Function name (followed by '(')
      var peek = i;
      while (peek < len && expr.charAt(peek) === ' ') peek++;
      if (peek < len && expr.charAt(peek) === '(') {
        tokens.push({ type: 'FUNC', value: word.toUpperCase() });
        continue;
      }

      // Boolean literals
      if (word.toUpperCase() === 'TRUE' || word.toUpperCase() === 'FALSE') {
        tokens.push({ type: 'BOOL', value: word.toUpperCase() === 'TRUE' });
        continue;
      }

      // Plain local cell ref
      tokens.push({ type: 'REF', sheet: '', ref: word });
      continue;
    }

    i++;
  }
  return tokens;
}

function readRefToken_(expr, i) {
  var len = expr.length;
  var ref = '';
  while (i < len && /[A-Za-z0-9$:]/.test(expr.charAt(i))) {
    ref += expr.charAt(i);
    i++;
  }
  return { ref: ref, nextIdx: i };
}

function parseFormulaExpr_(p) {
  var left = parseFormulaTerm_(p);
  while (p.pos < p.tokens.length) {
    var tok = p.tokens[p.pos];
    if (tok.type === 'OP' && (tok.value === '+' || tok.value === '-')) {
      p.pos++;
      var right = parseFormulaTerm_(p);
      left = { type: 'BIN', op: tok.value, left: left, right: right };
    } else if (tok.type === 'CMP') {
      p.pos++;
      var cRight = parseFormulaTerm_(p);
      left = { type: 'BIN', op: tok.value, left: left, right: cRight };
    } else {
      break;
    }
  }
  return left;
}

function parseFormulaTerm_(p) {
  var left = parseFormulaUnary_(p);
  while (p.pos < p.tokens.length) {
    var tok = p.tokens[p.pos];
    if (tok.type === 'OP' && (tok.value === '*' || tok.value === '/')) {
      p.pos++;
      var right = parseFormulaUnary_(p);
      left = { type: 'BIN', op: tok.value, left: left, right: right };
    } else {
      break;
    }
  }
  return left;
}

function parseFormulaUnary_(p) {
  if (p.pos < p.tokens.length && p.tokens[p.pos].type === 'OP') {
    var op = p.tokens[p.pos].value;
    if (op === '+' || op === '-') {
      p.pos++;
      var operand = parseFormulaUnary_(p);
      return { type: 'UNARY', op: op, expr: operand };
    }
  }
  return parseFormulaPrimary_(p);
}

function parseFormulaPrimary_(p) {
  if (p.pos >= p.tokens.length) return { type: 'NUM', value: 0 };
  var tok = p.tokens[p.pos++];

  if (tok.type === 'NUMBER') return { type: 'NUM', value: tok.value };
  if (tok.type === 'STRING') return { type: 'STR', value: tok.value };
  if (tok.type === 'BOOL') return { type: 'NUM', value: tok.value ? 1 : 0 };
  if (tok.type === 'REF') return { type: 'REF', sheet: tok.sheet, ref: tok.ref };

  if (tok.type === 'FUNC') {
    var args = [];
    if (p.pos < p.tokens.length && p.tokens[p.pos].type === 'LPAREN') {
      p.pos++;
      if (p.pos < p.tokens.length && p.tokens[p.pos].type === 'RPAREN') {
        p.pos++;
      } else {
        while (p.pos < p.tokens.length) {
          args.push(parseFormulaExpr_(p));
          if (p.pos < p.tokens.length && p.tokens[p.pos].type === 'COMMA') {
            p.pos++;
          } else {
            break;
          }
        }
        if (p.pos < p.tokens.length && p.tokens[p.pos].type === 'RPAREN') p.pos++;
      }
    }
    return { type: 'FUNC', name: tok.value, args: args };
  }

  if (tok.type === 'LPAREN') {
    var inner = parseFormulaExpr_(p);
    if (p.pos < p.tokens.length && p.tokens[p.pos].type === 'RPAREN') p.pos++;
    return inner;
  }

  return { type: 'NUM', value: 0 };
}

/**
 * Ratakan pohon ekspresi menjadi daftar suku penjumlahan/pengurangan bertanda,
 * sambil mendistribusikan faktor pengali/pembagi konstan (seperti /1000 atau *0.15).
 */
function flattenFormulaTerms_(node, sign, scale, out) {
  if (!node) return;
  if (node.type === 'UNARY') {
    flattenFormulaTerms_(node.expr, node.op === '-' ? -sign : sign, scale, out);
    return;
  }
  if (node.type === 'BIN' && node.op === '+') {
    flattenFormulaTerms_(node.left, sign, scale, out);
    flattenFormulaTerms_(node.right, sign, scale, out);
    return;
  }
  if (node.type === 'BIN' && node.op === '-') {
    flattenFormulaTerms_(node.left, sign, scale, out);
    flattenFormulaTerms_(node.right, -sign, scale, out);
    return;
  }
  if (node.type === 'BIN' && node.op === '/') {
    if (node.right.type === 'NUM' && node.right.value !== 0) {
      flattenFormulaTerms_(node.left, sign, scale / node.right.value, out);
      return;
    }
  }
  if (node.type === 'BIN' && node.op === '*') {
    if (node.right.type === 'NUM') {
      flattenFormulaTerms_(node.left, sign, scale * node.right.value, out);
      return;
    }
    if (node.left.type === 'NUM') {
      flattenFormulaTerms_(node.right, sign, scale * node.left.value, out);
      return;
    }
  }
  if (node.type === 'FUNC' && node.name === 'SUM' && node.args.length > 0) {
    // Jika SUM(...) berisi beberapa argumen ekspresi terpisah, pecah
    if (node.args.length > 1) {
      for (var i = 0; i < node.args.length; i++) {
        flattenFormulaTerms_(node.args[i], sign, scale, out);
      }
      return;
    }
  }
  out.push({ node: node, sign: sign, scale: scale });
}

function evalSimpleNode_(node, ctx) {
  if (!node) return 0;
  if (node.type === 'NUM') return node.value;
  if (node.type === 'STR') return node.value;
  if (node.type === 'UNARY') return node.op === '-' ? -evalNum_(node.expr, ctx) : evalNum_(node.expr, ctx);
  if (node.type === 'REF') return readSingleCellValue_(node.sheet || ctx.defaultSheet, node.ref, ctx);
  if (node.type === 'BIN') {
    var l = evalNum_(node.left, ctx);
    var r = evalNum_(node.right, ctx);
    if (node.op === '+') return l + r;
    if (node.op === '-') return l - r;
    if (node.op === '*') return l * r;
    if (node.op === '/') return r === 0 ? 0 : l / r;
    if (node.op === '=') return l === r ? 1 : 0;
    if (node.op === '<>') return l !== r ? 1 : 0;
    if (node.op === '>') return l > r ? 1 : 0;
    if (node.op === '<') return l < r ? 1 : 0;
    if (node.op === '>=') return l >= r ? 1 : 0;
    if (node.op === '<=') return l <= r ? 1 : 0;
  }
  if (node.type === 'FUNC') {
    if (node.name === 'SUMIFS') return evalSumifs_(node.args, ctx).rawSum;
    if (node.name === 'SUMIF') return evalSumif_(node.args, ctx).rawSum;
    if (node.name === 'SUM') return evalSumRange_(node.args, ctx);
    if (node.name === 'IFERROR') {
      try {
        var v = evalNum_(node.args[0], ctx);
        return isFinite(v) ? v : evalNum_(node.args[1], ctx);
      } catch (e) { return evalNum_(node.args[1], ctx); }
    }
    if (node.name === 'ROUND') {
      var valR = evalNum_(node.args[0], ctx);
      var decR = node.args[1] ? evalNum_(node.args[1], ctx) : 0;
      var mult = Math.pow(10, decR);
      return Math.round(valR * mult) / mult;
    }
    if (node.name === 'ABS') return Math.abs(evalNum_(node.args[0], ctx));
    if (node.name === 'MAX') return Math.max(evalNum_(node.args[0], ctx), evalNum_(node.args[1], ctx));
    if (node.name === 'MIN') return Math.min(evalNum_(node.args[0], ctx), evalNum_(node.args[1], ctx));
    if (node.name === 'IF') {
      var cond = evalSimpleNode_(node.args[0], ctx);
      return cond ? evalNum_(node.args[1], ctx) : evalNum_(node.args[2], ctx);
    }
  }
  return 0;
}

function evalNum_(node, ctx) {
  var v = evalSimpleNode_(node, ctx);
  var n = parseFloat(v);
  return isNaN(n) ? 0 : n;
}

function parseCellOrRange_(refStr) {
  var s = (refStr || "").toString().trim().replace(/\$/g, "");
  var parts = s.split(":");
  function parseOne(p) {
    var m = p.match(/^([A-Za-z]+)(\d+)?$/);
    if (!m) return null;
    return {
      colLetters: m[1].toUpperCase(),
      col: colLetterToIndex(m[1]),
      row: m[2] ? parseInt(m[2], 10) : null
    };
  }
  var start = parseOne(parts[0]);
  var end = parts.length > 1 ? parseOne(parts[1]) : start;
  return { start: start, end: end, isRange: parts.length > 1 };
}

function readSingleCellValue_(sheetName, refStr, ctx) {
  var info = ctx.getSheetData(sheetName);
  if (!info || !info.values || !info.values.length) return 0;
  var pr = parseCellOrRange_(refStr);
  if (!pr.start || !pr.start.row || !pr.start.col) return 0;
  var rIdx = pr.start.row - 1;
  var cIdx = pr.start.col - 1;
  if (rIdx < 0 || rIdx >= info.values.length) return 0;
  var raw = info.values[rIdx][cIdx];
  var num = parseFloat(raw);
  return isNaN(num) ? 0 : num;
}

function readSingleCellRaw_(sheetName, row1, col1, ctx) {
  var info = ctx.getSheetData(sheetName);
  if (!info || !info.values || !info.values.length) return "";
  var rIdx = row1 - 1;
  var cIdx = col1 - 1;
  if (rIdx < 0 || rIdx >= info.values.length) return "";
  if (cIdx < 0 || cIdx >= info.values[rIdx].length) return "";
  return info.values[rIdx][cIdx];
}

function findDayHeaderLeft_(values, maxHeaderRows, col0) {
  for (var r = 0; r < Math.min(maxHeaderRows, values.length); r++) {
    for (var c = col0; c >= 0 && c >= col0 - 6; c--) {
      var v = values[r][c];
      if (v === null || v === undefined || v === "") continue;
      if (typeof v === "number" && v >= 1 && v <= 31 && Math.floor(v) === v) return v;
      if (v instanceof Date) return v.getDate();
      var s = v.toString().trim();
      var m = s.match(/^(\d{1,2})$/);
      if (m) {
        var n = parseInt(m[1], 10);
        if (n >= 1 && n <= 31) return n;
      }
    }
  }
  return null;
}

function findBestRowLabel_(values, row0, maxColSearch) {
  if (!values || row0 < 0 || row0 >= values.length) return "";
  var row = values[row0];
  var limit = Math.min(maxColSearch, row.length);
  var best = [];
  for (var c = 0; c < limit; c++) {
    var v = row[c];
    if (v === null || v === undefined) continue;
    var s = v.toString().trim();
    if (!s) continue;
    // Skip angka murni atau kode pendek tunggal
    if (/^[\d.,\-%]+$/.test(s)) continue;
    if (s.length <= 2) continue;
    best.push(s);
    if (best.length >= 2) break;
  }
  return best.join(" · ");
}

function describeCellRef_(sheetName, refStr, ctx) {
  var info = ctx.getSheetData(sheetName);
  var pr = parseCellOrRange_(refStr);
  var cleanRef = (refStr || "").toString().replace(/\$/g, "");
  var out = {
    sheet: sheetName,
    cell: cleanRef,
    label: "",
    meta: {}
  };
  if (!info || !info.values || !info.values.length || !pr.start || !pr.start.row || !pr.start.col) {
    out.label = sheetName + "!" + cleanRef;
    return out;
  }

  var vals = info.values;
  var r0 = pr.start.row - 1;
  var c0 = pr.start.col - 1;
  var shUp = sheetName.toUpperCase();

  if (shUp.indexOf("DAILY") > -1 && shUp.indexOf("SO") > -1) {
    var sku = (vals[r0] && vals[r0][1]) ? vals[r0][1].toString().trim() : "";
    var item = (vals[r0] && vals[r0][2]) ? vals[r0][2].toString().trim() : "";
    var area = (vals[2] && vals[2][c0]) ? vals[2][c0].toString().trim() : "";
    if (!area && vals[1] && vals[1][c0]) area = vals[1][c0].toString().trim();
    var dayHdr = findDayHeaderLeft_(vals, 3, c0);
    out.meta = { item: item, sku: sku, area: area, day: dayHdr };
    var parts = [];
    if (dayHdr !== null) parts.push("Tgl " + dayHdr);
    if (area) parts.push(area);
    if (item) parts.push(item);
    out.label = parts.join(" · ") || (sheetName + "!" + cleanRef);
    return out;
  }

  if (shUp.indexOf("SOLD") > -1) {
    var menuLabel = findBestRowLabel_(vals, r0, Math.min(c0, 6));
    var soldDay = findDayHeaderLeft_(vals, 4, c0);
    out.meta = { menu: menuLabel, day: soldDay };
    out.label = menuLabel || ("Baris " + pr.start.row);
    return out;
  }

  if (shUp.indexOf("RECIPE") > -1) {
    var recRowLabel = findBestRowLabel_(vals, r0, Math.min(c0 + 2, 8));
    var colHdr = "";
    for (var hr = 0; hr < Math.min(4, vals.length); hr++) {
      if (vals[hr] && vals[hr][c0] !== undefined && vals[hr][c0] !== "") {
        var hs = vals[hr][c0].toString().trim();
        if (hs && !/^[\d.,]+$/.test(hs)) colHdr = hs;
      }
    }
    // Cek teks di sebelah kanan jika col A..B kosong atau angka
    if (!recRowLabel) {
      recRowLabel = findBestRowLabel_(vals, r0, 10);
    }
    out.meta = { rowLabel: recRowLabel, colHeader: colHdr };
    out.label = recRowLabel || colHdr || ("Resep " + cleanRef);
    return out;
  }

  var genericLabel = findBestRowLabel_(vals, r0, Math.min(c0, 6));
  out.label = genericLabel || (sheetName + "!" + cleanRef);
  return out;
}

function criteriaMatch_(cellVal, critRaw, trimStrings) {
  var critStr = (critRaw === null || critRaw === undefined) ? "" : String(critRaw);
  if (trimStrings) critStr = critStr.trim();

  // Operator perbandingan di awal kriteria: >=, <=, <>, >, <, =
  var opMatch = critStr.match(/^(>=|<=|<>|>|<|=)(.*)$/);
  if (opMatch) {
    var op = opMatch[1];
    var targetStr = trimStrings ? opMatch[2].trim() : opMatch[2];
    var tNum = parseFloat(targetStr);
    var cNum = (cellVal instanceof Date) ? cellVal.getDate() : parseFloat(cellVal);
    if (!isNaN(tNum) && !isNaN(cNum)) {
      if (op === '>=') return cNum >= tNum;
      if (op === '<=') return cNum <= tNum;
      if (op === '>') return cNum > tNum;
      if (op === '<') return cNum < tNum;
      if (op === '<>') return cNum !== tNum;
      if (op === '=') return cNum === tNum;
    }
    var cs = (cellVal === null || cellVal === undefined) ? "" : String(cellVal);
    if (trimStrings) cs = cs.trim();
    if (op === '<>') return cs.toLowerCase() !== targetStr.toLowerCase();
    if (op === '=') return cs.toLowerCase() === targetStr.toLowerCase();
    return false;
  }

  // Kriteria angka (mis. "4")
  if (critStr !== "" && /^-?\d+(\.\d+)?$/.test(critStr.trim())) {
    var cTarget = parseFloat(critStr.trim());
    if (typeof cellVal === "number" && !isNaN(cellVal)) {
      return Math.abs(cellVal - cTarget) < 1e-9;
    }
    if (cellVal instanceof Date) {
      return cellVal.getDate() === Math.round(cTarget);
    }
    if (cellVal !== null && cellVal !== undefined && cellVal.toString().trim() !== "") {
      var parsedCell = parseFloat(cellVal.toString().trim());
      if (!isNaN(parsedCell) && Math.abs(parsedCell - cTarget) < 1e-9) return true;
    }
  }

  // Perbandingan teks case-insensitive (tanpa trim kecuali mode trimStrings untuk deteksi typo)
  var rawCellStr = (cellVal === null || cellVal === undefined) ? "" : String(cellVal);
  if (trimStrings) rawCellStr = rawCellStr.trim();

  if (critStr.indexOf('*') > -1 || critStr.indexOf('?') > -1) {
    var reStr = '^' + critStr.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$';
    return new RegExp(reStr, 'i').test(rawCellStr);
  }
  return rawCellStr.toLowerCase() === critStr.toLowerCase();
}

function evalSumifs_(args, ctx) {
  if (!args || args.length < 3 || args[0].type !== 'REF') {
    return { sheet: '', sumRange: '', criteria: [], rawSum: 0, matches: [], matchCount: 0, typoWarning: null, trimmedMatchesCount: 0, trimmedSum: 0 };
  }
  var sumSheet = args[0].sheet || ctx.defaultSheet;
  var sumRef = args[0].ref;
  var sumPR = parseCellOrRange_(sumRef);
  var info = ctx.getSheetData(sumSheet);

  var criteria = [];
  for (var i = 1; i + 1 < args.length; i += 2) {
    var cNode = args[i];
    var vNode = args[i + 1];
    var cVal = (vNode.type === 'STR' || vNode.type === 'NUM') ? vNode.value : evalSimpleNode_(vNode, ctx);
    criteria.push({
      sheet: (cNode.type === 'REF' ? (cNode.sheet || sumSheet) : sumSheet),
      ref: (cNode.type === 'REF' ? cNode.ref : ''),
      pr: (cNode.type === 'REF' ? parseCellOrRange_(cNode.ref) : null),
      rawValue: cVal,
      displayValue: String(cVal),
      hasOuterSpace: (typeof cVal === 'string' && cVal !== cVal.trim())
    });
  }

  var result = {
    sheet: info ? info.name : sumSheet,
    sumRange: sumRef.replace(/\$/g, ''),
    criteria: criteria.map(function(c) {
      return {
        col: c.ref.replace(/\$/g, ''),
        value: c.displayValue,
        hasOuterSpace: c.hasOuterSpace
      };
    }),
    rawSum: 0,
    matches: [],
    matchCount: 0,
    typoWarning: null,
    trimmedMatchesCount: 0,
    trimmedSum: 0
  };

  if (!info || !info.values || !info.values.length || !sumPR.start || !sumPR.start.col) {
    result.typoWarning = "Sheet '" + sumSheet + "' tidak ditemukan atau kosong.";
    return result;
  }

  var vals = info.values;
  var startR0 = sumPR.start.row ? Math.max(0, sumPR.start.row - 1) : 1;
  var endR0 = (sumPR.end && sumPR.end.row) ? Math.min(vals.length - 1, sumPR.end.row - 1) : (vals.length - 1);
  var sumC0 = sumPR.start.col - 1;

  var headerRow = vals[0] || [];
  var hasAnyOuterSpace = criteria.some(function(c) { return c.hasOuterSpace; });

  for (var r = startR0; r <= endR0; r++) {
    var row = vals[r];
    if (!row) continue;

    var okExact = true;
    var okTrim = true;
    for (var k = 0; k < criteria.length; k++) {
      var cr = criteria[k];
      if (!cr.pr || !cr.pr.start || !cr.pr.start.col) { okExact = false; okTrim = false; break; }
      var cInfo = ctx.getSheetData(cr.sheet);
      var cVals = (cInfo && cInfo.values) ? cInfo.values : vals;
      var cRowOffset = cr.pr.start.row ? (r - startR0 + (cr.pr.start.row - 1)) : r;
      var cCell = (cVals[cRowOffset] && cr.pr.start.col - 1 < cVals[cRowOffset].length)
        ? cVals[cRowOffset][cr.pr.start.col - 1] : "";

      if (okExact && !criteriaMatch_(cCell, cr.rawValue, false)) okExact = false;
      if (hasAnyOuterSpace && okTrim && !criteriaMatch_(cCell, cr.rawValue, true)) okTrim = false;
      if (!okExact && (!hasAnyOuterSpace || !okTrim)) break;
    }

    if (okExact) {
      var qtyNum = parseFloat(row[sumC0]);
      if (isNaN(qtyNum)) qtyNum = 0;
      result.rawSum += qtyNum;
      result.matchCount++;
      if (result.matches.length < 40) {
        var rowSummary = {};
        for (var hc = 0; hc < Math.min(row.length, 9); hc++) {
          var hName = (headerRow[hc] !== undefined && headerRow[hc] !== "") ? headerRow[hc].toString().trim() : colIndexToLetter(hc + 1);
          var cellVal = row[hc];
          if (cellVal instanceof Date) {
            rowSummary[hName] = Utilities.formatDate(cellVal, "Asia/Jakarta", "dd/MM/yyyy");
          } else {
            rowSummary[hName] = (cellVal === null || cellVal === undefined) ? "" : cellVal.toString().trim();
          }
        }
        result.matches.push({
          rowNum: r + 1,
          qty: roundVarNum_(qtyNum),
          preview: buildRowPreview_(row, headerRow, sumC0)
        });
      }
    } else if (hasAnyOuterSpace && okTrim) {
      var tQty = parseFloat(row[sumC0]);
      if (isNaN(tQty)) tQty = 0;
      result.trimmedSum += tQty;
      result.trimmedMatchesCount++;
    }
  }

  if (hasAnyOuterSpace) {
    var badCrits = criteria.filter(function(c) { return c.hasOuterSpace; }).map(function(c) {
      return '"' + c.displayValue + '"';
    });
    if (result.trimmedMatchesCount > 0) {
      result.typoWarning = 'Spasi berlebih pada kriteria rumus: ' + badCrits.join(', ') +
        '. Ditemukan ' + result.trimmedMatchesCount + ' baris (total qty ' + roundVarNum_(result.trimmedSum) +
        ') yang TERLEWAT karena spasi di awal/akhir!';
    } else {
      result.typoWarning = 'Perhatian spasi berlebih pada kriteria rumus: ' + badCrits.join(', ') +
        ' — pastikan ejaan sesuai dengan data di sheet "' + result.sheet + '".';
    }
  }

  result.rawSum = roundVarNum_(result.rawSum);
  result.trimmedSum = roundVarNum_(result.trimmedSum);
  return result;
}

function buildRowPreview_(row, headerRow, sumC0) {
  var parts = [];
  var dateStr = "";
  if (row[0] !== undefined && row[0] !== "") {
    dateStr = (row[0] instanceof Date) ? ("Tgl " + row[0].getDate()) : ("Tgl " + row[0].toString().trim());
  }
  if (dateStr) parts.push(dateStr);
  for (var c = 1; c < Math.min(row.length, 8); c++) {
    if (c === sumC0) continue;
    var val = row[c];
    if (val === null || val === undefined || val === "") continue;
    var s = val.toString().trim();
    if (!s) continue;
    // Skip URL panjang agar tampilan modal rapi
    if (/^https?:\/\//i.test(s)) continue;
    parts.push(s);
    if (parts.length >= 4) break;
  }
  return parts.join(" · ");
}

function evalSumif_(args, ctx) {
  // SUMIF(range, criteria, [sum_range]) -> ubah ke struktur SUMIFS
  if (!args || args.length < 2) {
    return { sheet: '', sumRange: '', criteria: [], rawSum: 0, matches: [], matchCount: 0, typoWarning: null, trimmedMatchesCount: 0, trimmedSum: 0 };
  }
  var sumRangeArg = args.length >= 3 ? args[2] : args[0];
  return evalSumifs_([sumRangeArg, args[0], args[1]], ctx);
}

function evalSumRange_(args, ctx) {
  var total = 0;
  for (var i = 0; i < args.length; i++) {
    var a = args[i];
    if (a.type === 'REF') {
      var pr = parseCellOrRange_(a.ref);
      var info = ctx.getSheetData(a.sheet || ctx.defaultSheet);
      if (info && info.values && pr.start && pr.end) {
        var r1 = pr.start.row ? Math.max(0, pr.start.row - 1) : 0;
        var r2 = pr.end.row ? Math.min(info.values.length - 1, pr.end.row - 1) : info.values.length - 1;
        var c1 = pr.start.col - 1;
        var c2 = pr.end.col - 1;
        for (var r = r1; r <= r2; r++) {
          for (var c = c1; c <= c2; c++) {
            var n = parseFloat(info.values[r] ? info.values[r][c] : 0);
            if (!isNaN(n)) total += n;
          }
        }
      }
    } else {
      total += evalNum_(a, ctx);
    }
  }
  return total;
}

/**
 * Ubah 1 suku rumus menjadi objek deskriptif yang siap dirender di Modal UI.
 */
function resolveFormulaTerm_(term, ctx) {
  var node = term.node;
  var sign = term.sign;
  var scale = term.scale;
  var effFactor = sign * scale;

  // 1. Perkalian 2 referensi sel (umumnya 'Recipe - Minuman'!$B$40 * 'Sold - Item'!$P$68)
  if (node.type === 'BIN' && node.op === '*' && node.left.type === 'REF' && node.right.type === 'REF') {
    var refA = node.left;
    var refB = node.right;
    var shA = refA.sheet || ctx.defaultSheet;
    var shB = refB.sheet || ctx.defaultSheet;

    var descA = describeCellRef_(shA, refA.ref, ctx);
    var descB = describeCellRef_(shB, refB.ref, ctx);
    var valA = evalNum_(refA, ctx);
    var valB = evalNum_(refB, ctx);

    // Pastikan sisi Recipe di kiri & sisi Sold di kanan agar tampilan tabel konsisten
    var isBRecipe = shB.toUpperCase().indexOf('RECIPE') > -1;
    var isASold = shA.toUpperCase().indexOf('SOLD') > -1;
    var recDesc = descA, recVal = valA, soldDesc = descB, soldVal = valB;
    if (isBRecipe || isASold) {
      recDesc = descB; recVal = valB;
      soldDesc = descA; soldVal = valA;
    }

    var rawProduct = valA * valB;
    return {
      type: 'recipe_sold',
      sign: sign,
      factor: roundVarNum_(scale),
      recipeSheet: recDesc.sheet,
      recipeCell: recDesc.cell,
      recipeLabel: recDesc.label,
      recipeValue: roundVarNum_(recVal),
      soldSheet: soldDesc.sheet,
      soldCell: soldDesc.cell,
      soldLabel: soldDesc.label,
      soldValue: roundVarNum_(soldVal),
      rawProduct: roundVarNum_(rawProduct),
      contribution: roundVarNum_(rawProduct * effFactor)
    };
  }

  // 2. SUMIFS / SUMIF
  if (node.type === 'FUNC' && (node.name === 'SUMIFS' || node.name === 'SUMIF')) {
    var res = (node.name === 'SUMIFS') ? evalSumifs_(node.args, ctx) : evalSumif_(node.args, ctx);
    return {
      type: 'sumifs',
      sign: sign,
      factor: roundVarNum_(scale),
      sheet: res.sheet,
      sumRange: res.sumRange,
      criteria: res.criteria,
      rawSum: res.rawSum,
      matchCount: res.matchCount,
      matches: res.matches,
      contribution: roundVarNum_(res.rawSum * effFactor),
      typoWarning: res.typoWarning,
      trimmedMatchesCount: res.trimmedMatchesCount,
      trimmedSum: res.trimmedSum
    };
  }

  // 3. Referensi sel tunggal (mis. 'Daily - SO'!R8 atau 'Daily - SO'!U8)
  if (node.type === 'REF' && node.ref.indexOf(':') === -1) {
    var sh = node.sheet || ctx.defaultSheet;
    var desc = describeCellRef_(sh, node.ref, ctx);
    var val = evalNum_(node, ctx);
    return {
      type: 'cell',
      sign: sign,
      factor: roundVarNum_(scale),
      sheet: desc.sheet,
      cell: desc.cell,
      label: desc.label,
      meta: desc.meta,
      value: roundVarNum_(val),
      contribution: roundVarNum_(val * effFactor)
    };
  }

  // 4. Fallback umum (angka konstan, fungsi IFERROR/ROUND/SUM/dll.)
  var genericVal = evalNum_(node, ctx);
  return {
    type: 'other',
    sign: sign,
    factor: roundVarNum_(scale),
    sheet: ctx.defaultSheet,
    label: node.type === 'NUM' ? 'Angka tetap' : (node.type === 'FUNC' ? node.name + '(...)' : 'Ekspresi lain'),
    value: roundVarNum_(genericVal),
    contribution: roundVarNum_(genericVal * effFactor)
  };
}

/**
 * Buat daftar poin "Kesimpulan Cepat" berdasarkan angka hasil penelusuran rumus.
 */
function buildVarianceInsights_(sysTrace, actTrace, info) {
  var insights = [];
  var uom = info.uom || "";
  var diff = info.sheetDiff;

  if (info.sheetAct < 0) {
    insights.push({
      level: 'bad',
      text: 'ACTUAL (' + info.actAddr + ') bernilai negatif (' + info.sheetAct.toFixed(2) + ' ' + uom + '). Artinya pengurang stok (Stok Akhir Daily SO / Waste) lebih besar dari stok awal + barang masuk.'
    });
  }

  // Bandingkan Daily SO pembuka (+sign) dan penutup (-sign)
  var soOpen = null, soClose = null;
  var procTotal = 0, procFound = false;
  var tiTotal = 0, toTotal = 0;
  var wasteDirect = 0, wasteProduct = 0;

  for (var i = 0; i < actTrace.items.length; i++) {
    var it = actTrace.items[i];
    if (it.type === 'cell' && it.sheet.toUpperCase().indexOf('DAILY') > -1) {
      if (it.sign > 0) soOpen = it;
      else soClose = it;
    } else if (it.type === 'sumifs') {
      var shUp = it.sheet.toUpperCase();
      if (shUp.indexOf('PROCESS') > -1) {
        procFound = true;
        procTotal += it.rawSum;
      } else if (shUp.indexOf('IN, TITO') > -1 || shUp.indexOf('TITO') > -1) {
        var isOut = it.criteria.some(function(c) { return c.value.toUpperCase().indexOf('OUT') > -1; });
        if (isOut) toTotal += it.rawSum;
        else tiTotal += it.rawSum;
      } else if (shUp.indexOf('WASTE') > -1) {
        if (Math.abs(it.factor - 1) > 1e-6) wasteProduct += Math.abs(it.contribution);
        else wasteDirect += Math.abs(it.contribution);
      }
    }
  }

  if (soOpen && soClose) {
    var deltaSO = soClose.value - soOpen.value;
    if (Math.abs(deltaSO) > 0.01) {
      var dirSO = deltaSO > 0 ? ('naik +' + deltaSO.toFixed(2)) : ('turun ' + deltaSO.toFixed(2));
      insights.push({
        level: (deltaSO > 0 && diff > 0) || (deltaSO < 0 && diff < 0) ? 'bad' : 'info',
        text: 'Daily SO (' + soOpen.cell + ' → ' + soClose.cell + ') ' + dirSO + ' ' + uom +
              ' (Tgl ' + (soOpen.meta.day || '?') + ': ' + soOpen.value.toFixed(2) + ' → Tgl ' + (soClose.meta.day || '?') + ': ' + soClose.value.toFixed(2) + '). ' +
              (deltaSO > 0 ? 'Kenaikan stok akhir tanpa Process/TI yang sepadan membuat pemakaian Actual turun/minus.' : 'Penurunan stok akhir besar membuat pemakaian Actual melonjak.')
      });
    }
  }

  if (procFound) {
    if (procTotal === 0) {
      insights.push({
        level: 'warn',
        text: 'Process - Management = 0 ' + uom + ' pada Tgl ' + info.day + '. Cek apakah hasil proses sudah diinput atau salah nama item.'
      });
    } else {
      insights.push({
        level: 'ok',
        text: 'Process - Management masuk sebesar +' + procTotal.toFixed(2) + ' ' + uom + ' pada Tgl ' + info.day + '.'
      });
    }
  }

  if (tiTotal > 0 || toTotal > 0) {
    insights.push({
      level: 'info',
      text: 'Mutasi In, TITO pada Tgl ' + info.day + ': Transfer IN +' + tiTotal.toFixed(2) + ' ' + uom + ' | Transfer OUT -' + toTotal.toFixed(2) + ' ' + uom + '.'
    });
  }

  if (wasteDirect > 0 || wasteProduct > 0) {
    insights.push({
      level: 'info',
      text: 'Pengurang Waste - Management: bahan baku -' + wasteDirect.toFixed(2) + ' ' + uom +
            (wasteProduct > 0 ? (', waste produk jadi -' + wasteProduct.toFixed(2) + ' ' + uom) : '') + '.'
    });
  }

  if (info.prevDayInfo && (info.prevDayInfo.sel * diff < 0) && Math.abs(info.prevDayInfo.sel) > 0.01) {
    insights.push({
      level: 'warn',
      text: 'Efek Carryover H-1: Tgl ' + info.prevDayInfo.day + ' selisih ' +
            (info.prevDayInfo.sel > 0 ? '+' : '') + info.prevDayInfo.sel.toFixed(2) + ' ' + uom +
            ' (arah berlawanan dengan hari ini). Cek kembali stok akhir Tgl ' + info.prevDayInfo.day + '.'
    });
  }

  // Tampilkan semua warning spasi/typo kriteria SUMIFS
  var allWarnings = (sysTrace.warnings || []).concat(actTrace.warnings || []);
  for (var w = 0; w < allWarnings.length; w++) {
    insights.push({ level: 'warn', text: allWarnings[w] });
  }

  if (sysTrace.reconciled && actTrace.reconciled) {
    insights.push({
      level: 'ok',
      text: 'Rekonsiliasi rumus cocok 100% dengan nilai di sheet (Sys: ' + sysTrace.computedTotal.toFixed(2) + ', Act: ' + actTrace.computedTotal.toFixed(2) + ').'
    });
  } else {
    insights.push({
      level: 'warn',
      text: 'Perhatikan selisih rekonsiliasi rumus vs nilai sheet (Sys: ' + sysTrace.computedTotal.toFixed(2) + ' vs ' + info.sheetSys.toFixed(2) +
            ' | Act: ' + actTrace.computedTotal.toFixed(2) + ' vs ' + info.sheetAct.toFixed(2) + '). Cek rumus asli di bawah.'
    });
  }

  return insights;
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
