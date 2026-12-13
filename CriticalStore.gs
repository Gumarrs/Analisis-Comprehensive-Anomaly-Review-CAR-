function checkCriticalRowBased(ss, sheetName, targetDate, missing) {
  var sheet = ss.getSheetByName(sheetName);
  if (sheet) {
    var data = sheet.getDataRange().getValues();
    var hasData = false;
    for (var r = 1; r < data.length; r++) {
      if (isDateMatch(data[r][0], targetDate)) {
        var isRowEmpty = true;
        for (var c = 1; c < Math.min(data[r].length, 6); c++) {
          if (data[r][c] && data[r][c].toString().trim() !== "") {
            isRowEmpty = false;
            break;
          }
        }
        if (!isRowEmpty) {
          hasData = true;
          break;
        }
      }
    }
    if (!hasData) missing.push(sheetName);
  } else {
    missing.push(sheetName + ' (Sheet Tidak Ada)');
  }
}

function checkCriticalStore(url, targetDate) {
  try {
    var matches = url.match(/[-\w]{25,}/);
    if (!matches) throw new Error("Invalid URL");
    var ss = SpreadsheetApp.openById(matches[0]);
    var missing = [];

    // 1. Cek Daily - SO
    var sheetSO = ss.getSheetByName('Daily - SO');
    if (sheetSO) {
      var dataSO = sheetSO.getDataRange().getValues();
      var hasDataSO = false;
      var baseCol = 10 + ((targetDate - 1) * 3);
      for (var i = 2; i < dataSO.length; i++) {
        if (baseCol < dataSO[i].length) {
          var utuh = parseFloat(dataSO[i][baseCol]) || 0;
          var potong = parseFloat(dataSO[i][baseCol + 1]) || 0;
          if (utuh > 0 || potong > 0) {
            hasDataSO = true;
            break;
          }
        }
      }
      if (!hasDataSO) missing.push('Daily SO');
    } else {
      missing.push('Daily SO (Sheet Tidak Ada)');
    }

    // 2. Cek Kitchen Supplies - SO
    var sheetKS = ss.getSheetByName('Kitchen Supplies - SO');
    if (sheetKS) {
      var dataKS = sheetKS.getDataRange().getValues();
      var hasDataKS = false;
      var dateColIndexes = [];

      for (var r = 0; r < Math.min(dataKS.length, 3); r++) {
        for (var c = 0; c < dataKS[r].length; c++) {
          var cellVal = dataKS[r][c];
          if (cellVal) {
            var cellStr = cellVal.toString().trim();
            var numMatch = cellStr.match(/\d+/);
            if (numMatch && parseInt(numMatch[0], 10) === parseInt(targetDate, 10)) {
              dateColIndexes.push(c);
              dateColIndexes.push(c + 1);
            } else if (cellVal instanceof Date && cellVal.getDate() == targetDate) {
              dateColIndexes.push(c);
              dateColIndexes.push(c + 1);
            }
          }
        }
      }

      if (dateColIndexes.length > 0) {
        for (var i = 4; i < dataKS.length; i++) {
          for (var idx = 0; idx < dateColIndexes.length; idx++) {
            var cCol = dateColIndexes[idx];
            if (cCol < dataKS[i].length) {
              var val = parseFloat(dataKS[i][cCol]);
              if (!isNaN(val) && val > 0) {
                hasDataKS = true;
                break;
              }
            }
          }
          if (hasDataKS) break;
        }
      } else {
        for (var r = 1; r < dataKS.length; r++) {
          if (isDateMatch(dataKS[r][0], targetDate)) {
            for (var c = 1; c < Math.min(dataKS[r].length, 6); c++) {
              if (dataKS[r][c] !== "") {
                hasDataKS = true;
                break;
              }
            }
          }
          if (hasDataKS) break;
        }
      }

      if (!hasDataKS) missing.push('Kitchen Supplies - SO');
    } else {
      missing.push('Kitchen Supplies - SO (Sheet Tidak Ada)');
    }

    // 3. Cek In, TITO
    checkCriticalRowBased(ss, 'In, TITO', targetDate, missing);

    // 4. Cek Waste Management / Penyusutan
    var sheetWM = ss.getSheetByName('Waste Management') || ss.getSheetByName('Waste - Management');
    if (sheetWM) {
      checkCriticalRowBased(ss, sheetWM.getName(), targetDate, missing);
    } else {
      var sheetPen = ss.getSheetByName('Penyusutan');
      if (sheetPen) {
        var dataPen = sheetPen.getDataRange().getValues();
        var hasPen = false;
        var penBaseCol = 4 + ((targetDate - 1) * 5);
        for (var i = 2; i < dataPen.length; i++) {
          if (penBaseCol < dataPen[i].length) {
            var qtySys = parseFloat(dataPen[i][penBaseCol]) || 0;
            var qtyAct = parseFloat(dataPen[i][penBaseCol + 1]) || 0;
            if (qtySys > 0 || qtyAct > 0) {
              hasPen = true;
              break;
            }
          }
        }
        if (!hasPen) missing.push('Waste Management / Penyusutan');
      } else {
        missing.push('Waste Management (Sheet Tidak Ada)');
      }
    }

    // 5. Cek Process Management
    checkCriticalRowBased(ss, 'Process - Management', targetDate, missing);

    return { success: true, missing: missing };
  } catch (e) {
    return { success: false, error: e.message };
  }
}