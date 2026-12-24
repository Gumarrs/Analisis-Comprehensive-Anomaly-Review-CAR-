function extractSpreadsheetId(url) {
  var matches = url.match(/[-\w]{25,}/);
  if (!matches) throw new Error("URL Spreadsheet tidak valid.");
  return matches[0];
}

function getDayNumber(val) {
  if (val === null || val === undefined || val === "") return "";
  if (typeof val === 'number') return Math.round(val).toString();
  if (val instanceof Date) return val.getDate().toString();
  
  var str = val.toString().trim();
  var match = str.match(/\b\d{1,2}\b/);
  if (match) return parseInt(match[0], 10).toString();
  
  return str;
}

function cleanItemName(val) {
  if (!val) return "";
  var str = val.toString().toLowerCase();
  str = str.replace(/[\u200B-\u200D\uFEFF]/g, '');
  str = str.replace(/\(.*?\)/g, '');
  str = str.replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
  return str;
}

function simplifyUOM(u) {
  if (!u) return "";
  var s = u.toString().toLowerCase().trim();
  if (s === 'ball') return 'bal';
  if (s === 'botol') return 'btl';
  if (s === 'kaleng' || s === 'klg') return 'klg';
  if (s === 'gr' || s === 'gram') return 'gram';
  if (s === 'ltr' || s === 'liter') return 'liter';
  return s;
}

function formatRupiah(num) {
  if (num === null || num === undefined || isNaN(num)) return "Rp 0";
  var rounded = Math.round(num);
  var sign = rounded < 0 ? "-" : "";
  var absStr = Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return sign + "Rp " + absStr;
}

function buildPriceMap(dataInTito) {
  var priceMap = {};
  for (var r = 1; r < dataInTito.length; r++) {
    var rawName = dataInTito[r][9];   // Kolom J: COGS
    var rawPrice = dataInTito[r][10]; // Kolom K: PRICE
    var rawUom = dataInTito[r][11];   // Kolom L: UOM.1
    if (!rawName) continue;

    var priceVal = parseFloat(rawPrice);
    if (isNaN(priceVal) || priceVal <= 0) continue;

    var cleanKey = cleanItemName(rawName);
    if (cleanKey) {
      priceMap[cleanKey] = {
        origName: rawName.toString().trim(),
        price: priceVal,
        uom: simplifyUOM(rawUom),
        rawUom: rawUom ? rawUom.toString().trim() : ""
      };
    }
  }
  return priceMap;
}

function lookupItemPrice(itemName, category, priceMap) {
  var cleanBase = cleanItemName(itemName);
  var catUpper = (category || "").toString().toUpperCase().trim();

  // 1. Jika kategori BUAH POTONG, prioritaskan harga versi "... potong"
  if (catUpper === "BUAH POTONG") {
    var potongKey = cleanBase + " potong";
    if (priceMap[potongKey]) return priceMap[potongKey];
  }

  // 2. Pencocokan nama persis
  if (priceMap[cleanBase]) return priceMap[cleanBase];

  // 3. Pencocokan parsial (misal "kulit kebab 22cm" -> "kulit kebab")
  var words = cleanBase.split(" ");
  for (var k in priceMap) {
    if (k.indexOf(cleanBase) === 0 || cleanBase.indexOf(k) === 0) {
      return priceMap[k];
    }
    var allMatch = words.length > 0;
    for (var w = 0; w < words.length; w++) {
      if (words[w] && k.indexOf(words[w]) === -1) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) return priceMap[k];
  }
  return null;
}

function convertQtyToPriceUom(qty, fromUom, toUom, meta) {
  var f = simplifyUOM(fromUom);
  var t = simplifyUOM(toUom);
  if (!t || f === t) {
    return { qty: qty, converted: false };
  }

  // Konversi berat (Gram <-> Kg)
  if (f === 'gram' && t === 'kg') return { qty: qty / 1000, converted: true };
  if (f === 'kg' && t === 'gram') return { qty: qty * 1000, converted: true };

  // Konversi volume (Ml <-> Liter)
  if (f === 'ml' && t === 'liter') return { qty: qty / 1000, converted: true };
  if (f === 'liter' && t === 'ml') return { qty: qty * 1000, converted: true };

  // Konversi kemasan berdasarkan ITEM_META (Pack, Pouch, Btl, Klg, Dus, Bal, dll.)
  var containerUoms = ['pack', 'pouch', 'btl', 'klg', 'dus', 'bal', 'galon', 'roll', 'drijen'];
  if (meta && meta.pack > 0) {
    if (containerUoms.indexOf(t) > -1 && containerUoms.indexOf(f) === -1) {
      return { qty: qty / meta.pack, converted: true };
    }
    if (containerUoms.indexOf(f) > -1 && containerUoms.indexOf(t) === -1) {
      return { qty: qty * meta.pack, converted: true };
    }
  }

  return { qty: qty, converted: false };
}

function sortByDateAsc(a, b) {
  var dateA = parseInt(a.date, 10) || 0;
  var dateB = parseInt(b.date, 10) || 0;
  return dateA - dateB;
}

function isDateMatch(val, tDay) {
  if (val === null || val === undefined || val === "") return false;
  if (val instanceof Date) return val.getDate() == tDay;
  return val.toString().trim() == tDay.toString();
}

function hasInTitoRecord(dayNum, cleanName, inRecords) {
  var searchKey = dayNum.toString() + "-" + cleanName;
  if (inRecords[searchKey] !== undefined && inRecords[searchKey] > 0) return true;

  var prefixKey = dayNum.toString() + "-";
  var words = cleanName.split(" ");
  for (var k in inRecords) {
    if (k.indexOf(prefixKey) === 0 && inRecords[k] > 0) {
      var recName = k.replace(prefixKey, "");
      var matchCount = 0;
      for (var w = 0; w < words.length; w++) {
        if (words[w] && recName.indexOf(words[w]) > -1) matchCount++;
      }
      if (matchCount >= words.length && words.length > 0) return true;
    }
  }
  return false;
}

function colLetterToIndex(letters) {
  var s = (letters || "").toString().toUpperCase().replace(/\$/g, "");
  var idx = 0;
  for (var i = 0; i < s.length; i++) {
    idx = idx * 26 + (s.charCodeAt(i) - 64);
  }
  return idx; // 1-based
}

function colIndexToLetter(index) {
  var n = parseInt(index, 10);
  if (isNaN(n) || n <= 0) return "";
  var out = "";
  while (n > 0) {
    var rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function toA1Address(row1, col1) {
  return colIndexToLetter(col1) + row1;
}

function parseSheetPeriod(fileName) {
  var name = (fileName || "").toString();
  var ym = name.match(/(?:19|20)\d{2}/);
  var year = ym ? parseInt(ym[0], 10) : 0;
  var month = (typeof parseMonthFolder_ === "function") ? parseMonthFolder_(name) : 0;
  return { year: year, month: month };
}

function computeMaxVarianceDay(fileName, optYear, optMonth) {
  var todayStr = Utilities.formatDate(new Date(), "Asia/Jakarta", "yyyy-MM-dd");
  var parts = todayStr.split("-");
  var nowY = parseInt(parts[0], 10);
  var nowM = parseInt(parts[1], 10);
  var nowD = parseInt(parts[2], 10);

  var parsed = parseSheetPeriod(fileName);
  var sheetY = parseInt(optYear, 10) || parsed.year || 0;
  var sheetM = parseInt(optMonth, 10) || parsed.month || 0;

  var maxDay = Math.max(0, nowD - 1);
  var mode = "current";

  if (sheetY > 0 && sheetM > 0) {
    if (sheetY > nowY || (sheetY === nowY && sheetM > nowM)) {
      maxDay = 0;
      mode = "future";
    } else if (sheetY < nowY || (sheetY === nowY && sheetM < nowM)) {
      maxDay = 31;
      mode = "past";
    } else {
      maxDay = Math.max(0, nowD - 1);
      mode = "current";
    }
  }

  return {
    maxDay: maxDay,
    mode: mode,
    todayStr: todayStr,
    todayDay: nowD,
    sheetYear: sheetY,
    sheetMonth: sheetM
  };
}

function formatNumID(num, dec) {
  if (num === null || num === undefined || isNaN(num)) return "0";
  var d = (dec === undefined) ? 2 : dec;
  var n = Number(num);
  if (Math.abs(n) < 1e-10) n = 0;
  return n.toFixed(d);
}