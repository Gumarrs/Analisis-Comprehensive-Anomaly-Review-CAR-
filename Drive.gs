var MONTH_LABELS_ = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
                     'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
var MONTH_PREFIX_ = { jan:1, feb:2, mar:3, apr:4, mei:5, may:5, jun:6, jul:7,
                      agu:8, aug:8, sep:9, okt:10, oct:10, nov:11, des:12, dec:12 };

// Baca nomor bulan dari nama folder. Contoh yang dikenali:
// "2026 - Januari", "2026 -Juli", "Desember 2026", "1. Januari - 2026"
function parseMonthFolder_(name) {
  var words = (name || '').toLowerCase().match(/[a-z]{3,}/g) || [];
  for (var i = 0; i < words.length; i++) {
    var n = MONTH_PREFIX_[words[i].substring(0, 3)];
    if (n) return n;
  }
  var lead = (name || '').match(/^\s*(\d{1,2})\s*[.\-)]/);
  if (lead) {
    var v = parseInt(lead[1], 10);
    if (v >= 1 && v <= 12) return v;
  }
  return 0;
}

// Ambil seluruh pohon: Tahun > Bulan (otomatis ikut bertambah jika ada folder baru)
function getDriveTree(forceRefresh) {
  var cache = CacheService.getScriptCache();
  if (!forceRefresh) {
    var cached = cache.get('drive_tree_v3');
    if (cached) return JSON.parse(cached);
  }

  var tree = [];
  var years = DriveApp.getFolderById(ROOT_FOLDER_ID).getFolders();
  while (years.hasNext()) {
    var y = years.next();
    var ym = y.getName().match(/(?:19|20)\d{2}/);
    if (!ym) continue;

    var months = [];
    var mf = y.getFolders();
    while (mf.hasNext()) {
      var m = mf.next();
      var num = parseMonthFolder_(m.getName());
      if (!num) continue;
      months.push({ id: m.getId(), num: num, label: MONTH_LABELS_[num - 1], folder: m.getName() });
    }
    months.sort(function (a, b) { return a.num - b.num; });
    tree.push({ year: parseInt(ym[0], 10), id: y.getId(), months: months });
  }

  tree.sort(function (a, b) { return b.year - a.year; });
  try { cache.put('drive_tree_v3', JSON.stringify(tree), 300); } catch (e) {}
  return tree;
}

// Ambil file "DATA ANALYSIS - NAMA STORE" di dalam folder bulan.
// Nama store diambil langsung dari nama file di Drive.
function getStores(monthFolderId) {
  var folder = DriveApp.getFolderById(monthFolderId);
  var files = folder.getFiles();
  var re = new RegExp(FILE_PREFIX.trim().replace(/\s+/g, '\\s*') + '\\s*[-\u2013\u2014]\\s*(.+)$', 'i');

  var stores = [], total = 0, sample = [];
  while (files.hasNext()) {
    var f = files.next();
    total++;
    var fname = f.getName().trim();
    if (sample.length < 5) sample.push(fname);

    var m = fname.replace(/\.(xlsx|xls|gsheet)$/i, '').match(re);
    if (!m) continue;

    var id = f.getId();
    var mime = f.getMimeType();
    var ok = true, note = '';

    // Dukung shortcut ke Google Sheets
    if (mime === 'application/vnd.google-apps.shortcut') {
      try {
        id = f.getTargetId();
        mime = f.getTargetMimeType();
      } catch (e) { ok = false; note = 'shortcut tidak bisa dibuka'; }
    }
    if (ok && mime !== MimeType.GOOGLE_SHEETS) {
      ok = false;
      note = 'bukan Google Sheets';
    }

    stores.push({ id: id, name: m[1].replace(/\s+/g, ' ').trim(), ok: ok, note: note });
  }

  stores.sort(function (a, b) { return a.name.localeCompare(b.name); });
  return { stores: stores, total: total, sample: sample };
}