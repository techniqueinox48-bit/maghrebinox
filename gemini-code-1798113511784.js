/**
 * ============================================================================
 * SARL MAGHREB INOX — API Google Apps Script (Complet + STOCK BOBINE + HISTORIQUE)
 * ============================================================================
 * التثبيت السريع:
 * 1. افتح جدول Google Sheets ← Extensions ← Apps Script.
 * 2. امسح أي كود قديم في Code.gs والصق هذا الملف كاملاً ثم احفظ (Ctrl + S).
 * 3. اضغط Déployer ← Gérer les déploiements ← أيقونة القلم (تعديل)
 *    ← اختر Nouvelle version ← Déployer (ليستمر العمل على نفس رابط /exec).
 *    (أو Nouveau déploiement ← Application Web ← Moi / Tout le monde).
 */

// (اختياري) ضع رمزاً سرياً مطابقاً لما في إعدادات GS بالتطبيق، أو اتركه فارغاً
const SECRET_TOKEN = '';

// أسماء الأوراق الفعلية في جدول Google Sheets
const SHEETS = {
  bob: 'STOCK BOBINE',
  tub: 'TUBE',
  tpol: 'tube polissé',
  tol: 'TOLE ',
  tnc: 'TOLE NON CONFORME',
  bref: 'BOBINE REFENDUES',
  cmd: 'SUIVI DES COMMANDES ',
  hist: 'HISTORIQUE'
};

// ============================================================================
// أدوات مساعدة
// ============================================================================
function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function checkToken(tok) {
  if (!SECRET_TOKEN) return true;
  return String(tok || '') === String(SECRET_TOKEN);
}

function toNum(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  var s = String(v == null ? '' : v)
    .replace(/\u00a0/g, '')
    .replace(/kg|mm|pcs|F/gi, '')
    .replace(/\s+/g, '')
    .replace(',', '.');
  var m = s.match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
}

function nNu(v) {
  return String(v == null ? '' : v)
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace('304L', '304')
    .replace('316L', '316');
}

function nDim(v) {
  return String(v == null ? '' : v)
    .toLowerCase()
    .replace(/ø|φ|mm|\s+/g, '')
    .replace(/×|\*/g, 'x')
    .replace(/,/g, '.');
}

function isSpecialRow(s) {
  var t = String(s || '').toLowerCase();
  return !t || t.includes('epaisseur') || t.includes('épaisseur') || t.startsWith('total') || t.includes('stock toles');
}

function findSheet(ss, targetName) {
  var sh = ss.getSheetByName(targetName);
  if (sh) return sh;
  var clean = String(targetName || '').trim().toLowerCase();
  var all = ss.getSheets();
  for (var i = 0; i < all.length; i++) {
    if (all[i].getName().trim().toLowerCase() === clean) return all[i];
  }
  return null;
}

// ============================================================================
// تسجيل حركات المخزون تلقائياً في ورقة HISTORIQUE
// ============================================================================
function logHistorique(user, tabName, action, ref, oldVal, newVal, note) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEETS.hist);
  if (!sh) {
    sh = ss.insertSheet(SHEETS.hist);
    sh.appendRow([
      'Date & Heure',
      'Utilisateur',
      'Onglet / Section',
      'Action',
      'Référence / Désignation',
      'Ancienne Qté',
      'Nouvelle Qté',
      'Différence',
      'Observation / Cause'
    ]);
    sh.getRange(1, 1, 1, 9)
      .setFontWeight('bold')
      .setBackground('#0A0D14')
      .setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
    sh.setColumnWidths(1, 1, 145);
    sh.setColumnWidths(2, 1, 140);
    sh.setColumnWidths(3, 1, 145);
    sh.setColumnWidths(4, 1, 130);
    sh.setColumnWidths(5, 1, 210);
    sh.setColumnWidths(9, 1, 200);
  }

  var o = Number(oldVal);
  var n = Number(newVal);
  var diff = (oldVal !== '' && newVal !== '' && !isNaN(o) && !isNaN(n)) ? (n - o) : '';
  var now = Utilities.formatDate(
    new Date(),
    Session.getScriptTimeZone() || 'Africa/Algiers',
    'yyyy-MM-dd HH:mm:ss'
  );

  sh.appendRow([
    now,
    user || 'App',
    tabName || '',
    action || 'MODIFICATION',
    ref || '',
    oldVal !== undefined ? oldVal : '',
    newVal !== undefined ? newVal : '',
    diff,
    note || ''
  ]);
}

// تسجيل أي تعديل يدوي يتم مباشرة داخل جدول Google Sheets
function onEdit(e) {
  try {
    if (!e || !e.range) return;
    var sh = e.range.getSheet();
    var name = sh.getName();
    if (name.trim().toUpperCase() === SHEETS.hist) return;

    var row = e.range.getRow();
    var col = e.range.getColumn();
    if (row <= 1) return;

    var c1 = String(sh.getRange(row, 1).getValue() || '').trim();
    var c2 = String(sh.getRange(row, 2).getValue() || '').trim();
    var ref = (c1 + ' ' + c2).trim();
    var user = (e.user && e.user.getEmail()) ? e.user.getEmail() : 'Google Sheets';

    logHistorique(user, name, 'EDITION_MANUELLE', ref, e.oldValue, e.value, 'Cellule L' + row + 'C' + col);
  } catch (err) {
    // تجاهل الأخطاء الصامتة للحفاظ على سلاسة التحرير اليدوي
  }
}

// ============================================================================
// قراءة جميع الأوراق (GET ?action=pull)
// ============================================================================
function doGet(e) {
  var p = (e && e.parameter) ? e.parameter : {};
  if (!checkToken(p.token)) return jsonOut({ ok: false, error: 'Token invalide' });

  var action = String(p.action || 'pull');
  if (action === 'pull') {
    try {
      return jsonOut({ ok: true, tabs: readAllTabs() });
    } catch (err) {
      return jsonOut({ ok: false, error: String(err.message || err) });
    }
  }
  return jsonOut({ ok: true, message: 'Maghreb Inox API active' });
}

function readAllTabs() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tabs = {};

  // 1) STOCK BOBINE (جديد)
  var shBob = findSheet(ss, SHEETS.bob);
  if (shBob) {
    var rBob = shBob.getDataRange().getDisplayValues();
    var bob = [];
    for (var bb = 2; bb < rBob.length; bb++) {
      var xbb = rBob[bb];
      var code = toNum(xbb[0]);
      if (isNaN(code) || !xbb[1]) continue;
      var fin = String(xbb[5] || '304').trim();
      bob.push({
        _row: bb + 1,
        c: code,
        num: String(xbb[1]).trim(),
        kg: toNum(xbb[2]) || 0,
        ep: toNum(xbb[3]) || 0,
        l: toNum(xbb[4]) || 0,
        nf: fin,
        nu: fin.includes('430') ? '430' : (fin.includes('316') ? '316' : '304'),
        m: toNum(xbb[6]) || 0,
        de: toNum(xbb[7]) || 0,
        di: toNum(xbb[8]) || 508,
        ap: /apiram/i.test(String(xbb[1]))
      });
    }
    tabs.bob = bob;
  }

  // 2) TUBE
  var shT = findSheet(ss, SHEETS.tub);
  if (shT) {
    var rT = shT.getDataRange().getDisplayValues();
    var tub = [];
    for (var i = 1; i < rT.length; i++) {
      var x = rT[i], ep = toNum(x[2]);
      if (!x[0] || !x[1] || isNaN(ep) || isSpecialRow(x[0])) continue;
      tub.push({
        _row: i + 1,
        nuRaw: String(x[0]).trim(),
        nu: nNu(x[0]),
        d: String(x[1]).trim(),
        ep: ep,
        q: toNum(x[3]) || 0,
        s: String(x[4] || 'N').trim().toUpperCase().startsWith('B') ? 'blanc' : 'noir',
        pu: toNum(x[5]) || 0,
        pn: toNum(x[6]) || 0,
        obs: String(x[7] || '').trim()
      });
    }
    tabs.tub = tub;
  }

  // 3) tube polissé
  var shP = findSheet(ss, SHEETS.tpol);
  if (shP) {
    var rP = shP.getDataRange().getDisplayValues();
    var tp = [];
    for (var j = 1; j < rP.length; j++) {
      var xp = rP[j];
      if (!xp[0] || isSpecialRow(xp[0]) || String(xp[0]).toLowerCase().includes('code article')) continue;
      tp.push({
        _row: j + 1,
        code: String(xp[0]).trim(),
        emp: xp[1] || '',
        type: xp[2] || 'Tube poli',
        nu: xp[3] || '',
        d: xp[4] || '',
        ep: toNum(xp[5]) || 0,
        s: String(xp[6] || 'N').trim().charAt(0),
        init: toNum(xp[7]) || 0,
        ent: toNum(xp[8]) || 0,
        sor: toNum(xp[9]) || 0,
        q: toNum(xp[10]) || 0,
        kgm: toNum(xp[11]) || 0,
        pu: toNum(xp[12]) || 0,
        pn: toNum(xp[13]) || 0
      });
    }
    tabs.tpol = tp;
  }

  // 4) TOLE
  var shO = findSheet(ss, SHEETS.tol);
  if (shO) {
    var rO = shO.getDataRange().getDisplayValues();
    var tl = [];
    for (var k = 1; k < rO.length; k++) {
      var xo = rO[k], L = toNum(xo[0]), W = toNum(xo[1]);
      if (isNaN(L) || isNaN(W) || L <= 0 || isSpecialRow(xo[0])) continue;
      var nuO = String(xo[2] || '304').trim(), epO = toNum(xo[3]) || 0, qO = toNum(xo[4]) || 0;
      var dnO = nNu(nuO) === '430' ? 7.71 : (nNu(nuO) === '316' ? 7.98 : 7.93);
      var puO = toNum(xo[5]) || (L / 1000) * (W / 1000) * epO * dnO;
      tl.push({
        _row: k + 1,
        L: L, W: W, d: L + '×' + W,
        nu: nuO, ep: epO, q: qO,
        pu: +puO.toFixed(2),
        pn: +(toNum(xo[6]) || qO * puO).toFixed(2),
        obs: String(xo[7] || '').trim()
      });
    }
    tabs.tol = tl;
  }

  // 5) TOLE NON CONFORME
  var shN = findSheet(ss, SHEETS.tnc);
  if (shN) {
    var rN = shN.getDataRange().getDisplayValues();
    var tn = [];
    for (var m = 1; m < rN.length; m++) {
      var xn = rN[m], LN = toNum(xn[0]), WN = toNum(xn[1]);
      if (isNaN(LN) || isNaN(WN) || LN <= 0 || isSpecialRow(xn[0])) continue;
      var nuN = String(xn[2] || '304').trim(), epN = toNum(xn[3]) || 0, qN = toNum(xn[4]) || 0;
      var dnN = nNu(nuN) === '430' ? 7.71 : (nNu(nuN) === '316' ? 7.98 : 7.93);
      var puN = toNum(xn[5]) || (LN / 1000) * (WN / 1000) * epN * dnN;
      tn.push({
        _row: m + 1,
        L: LN, W: WN, d: LN + '×' + WN,
        nu: nuN, ep: epN, q: qN,
        pu: +puN.toFixed(2),
        pn: +(toNum(xn[6]) || qN * puN).toFixed(2),
        cause: String(xn[7] || '').trim()
      });
    }
    tabs.tnc = tn;
  }

  // 6) BOBINE REFENDUES
  var shB = findSheet(ss, SHEETS.bref);
  if (shB) {
    var rB = shB.getDataRange().getDisplayValues();
    var br = [];
    for (var b = 2; b < rB.length; b++) {
      var xb = rB[b];
      if ((!xb[0] && !xb[1]) || isSpecialRow(xb[0])) continue;
      br.push({
        _row: b + 1,
        nu: String(xb[0] || '').trim(),
        d: String(xb[1] || '').trim(),
        ep: toNum(xb[2]) || 0,
        kg: toNum(xb[3]) || 0,
        obs: String(xb[4] || '').trim()
      });
    }
    tabs.bref = br;
  }

  // 7) SUIVI DES COMMANDES
  var shC = findSheet(ss, SHEETS.cmd);
  if (shC) {
    var rC = shC.getDataRange().getDisplayValues();
    var cm = [];
    for (var c = 4; c < rC.length; c++) {
      var xc = rC[c];
      if (!xc.join('').trim() || String(xc[0] || '').toLowerCase().includes('pièce')) continue;
      cm.push({
        _row: c + 1,
        bl: xc[0] || '',
        dtCmd: xc[1] || '',
        qte: xc[2] || '',
        client: xc[3] || '',
        des: xc[4] || '',
        kg: xc[5] || '',
        dtLiv: xc[6] || '',
        st: xc[7] || ''
      });
    }
    tabs.cmd = cm;
  }

  // 8) HISTORIQUE (آخر 200 حركة لعرضها عند الحاجة)
  var shH = findSheet(ss, SHEETS.hist);
  if (shH) {
    var rH = shH.getDataRange().getDisplayValues();
    var hist = [];
    for (var h = rH.length - 1; h >= 1 && hist.length < 200; h--) {
      var xh = rH[h];
      if (!xh[0] && !xh[4]) continue;
      hist.push({
        dt: xh[0] || '',
        user: xh[1] || '',
        tab: xh[2] || '',
        action: xh[3] || '',
        ref: xh[4] || '',
        oldV: xh[5] || '',
        newV: xh[6] || '',
        diff: xh[7] || '',
        note: xh[8] || ''
      });
    }
    tabs.hist = hist;
  }

  return tabs;
}

// ============================================================================
// الكتابة والتعديل من التطبيق (POST)
// ============================================================================
function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var data = JSON.parse(raw);
    if (!checkToken(data.token)) return jsonOut({ ok: false, error: 'Token invalide' });

    if (data.action === 'batch' && Array.isArray(data.ops)) {
      var res = [];
      for (var i = 0; i < data.ops.length; i++) {
        var op = data.ops[i];
        op.user = op.user || data.user || 'App';
        res.push(processOp(op));
      }
      return jsonOut({ ok: true, results: res });
    }

    return jsonOut(processOp(data));
  } catch (err) {
    return jsonOut({ ok: false, error: String(err.message || err) });
  }
}

function processOp(data) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var user = data.user || 'App';
  var action = data.action;

  // --- 1) تعديل كمية في المخزون ---
  if (action === 'adjustStock') {
    var tabKey = data.tab;
    var sh = findSheet(ss, SHEETS[tabKey] || tabKey);
    if (!sh) return { ok: false, error: 'Onglet introuvable: ' + tabKey };

    var row = Number(data.row) || 0;
    var newQty = Number(data.setQty);
    if (isNaN(newQty)) return { ok: false, error: 'Quantité invalide' };

    var oldQty = 0;
    var refLabel = '';

    // STOCK BOBINE (جديد)
    if (tabKey === 'bob') {
      if (row <= 2 && data.code !== undefined) {
        var valsB = sh.getDataRange().getDisplayValues();
        for (var bi = 2; bi < valsB.length; bi++) {
          if (toNum(valsB[bi][0]) === Number(data.code)) { row = bi + 1; break; }
        }
      }
      if (row <= 2) return { ok: false, error: 'Ligne STOCK BOBINE introuvable' };

      oldQty = toNum(sh.getRange(row, 3).getValue()) || 0;
      sh.getRange(row, 3).setValue(newQty);
      if (data.m !== undefined) sh.getRange(row, 7).setValue(data.m);
      if (data.de !== undefined) sh.getRange(row, 8).setValue(data.de);

      refLabel = 'Bobine #' + sh.getRange(row, 1).getValue() + ' - ' + sh.getRange(row, 2).getValue();
      logHistorique(user, sh.getName(), 'AJUSTEMENT_STOCK', refLabel, oldQty, newQty, data.obs || '');
      return { ok: true, row: row };
    }

    // TUBE
    if (tabKey === 'tub') {
      if (row <= 1 && data.key) {
        var vals = sh.getDataRange().getDisplayValues();
        for (var i = 1; i < vals.length; i++) {
          var nuOk = nNu(vals[i][0]) === nNu(data.key.nu);
          var dOk = nDim(vals[i][1]) === nDim(data.key.d);
          var epOk = Math.abs((toNum(vals[i][2]) || 0) - Number(data.key.ep)) < 0.05;
          var sOk = (String(vals[i][4] || 'N').trim().toUpperCase().startsWith('B') ? 'blanc' : 'noir') === data.key.s;
          if (nuOk && dOk && epOk && sOk) { row = i + 1; break; }
        }
      }
      if (row <= 1) return { ok: false, error: 'Ligne TUBE introuvable' };

      oldQty = toNum(sh.getRange(row, 4).getValue()) || 0;
      var pu = toNum(sh.getRange(row, 6).getValue()) || 0;
      sh.getRange(row, 4).setValue(newQty);
      if (pu > 0) sh.getRange(row, 7).setValue(+(newQty * pu).toFixed(2));
      if (data.obs !== undefined) sh.getRange(row, 8).setValue(data.obs);

      refLabel = String(sh.getRange(row, 1).getValue()) + ' ' + String(sh.getRange(row, 2).getValue()) + ' ×' + String(sh.getRange(row, 3).getValue());
      logHistorique(user, sh.getName(), 'AJUSTEMENT_STOCK', refLabel, oldQty, newQty, data.obs || '');
      return { ok: true, row: row };
    }

    // tube polissé
    if (tabKey === 'tpol') {
      if (row <= 1 && data.code) {
        var valsP = sh.getDataRange().getDisplayValues();
        for (var j = 1; j < valsP.length; j++) {
          if (String(valsP[j][0]).trim() === String(data.code).trim()) { row = j + 1; break; }
        }
      }
      if (row <= 1) return { ok: false, error: 'Ligne tube polissé introuvable' };

      oldQty = toNum(sh.getRange(row, 11).getValue()) || 0;
      var diff = newQty - oldQty;
      if (diff > 0) sh.getRange(row, 9).setValue((toNum(sh.getRange(row, 9).getValue()) || 0) + diff);
      else if (diff < 0) sh.getRange(row, 10).setValue((toNum(sh.getRange(row, 10).getValue()) || 0) + Math.abs(diff));
      sh.getRange(row, 11).setValue(newQty);
      var puP = toNum(sh.getRange(row, 13).getValue()) || 0;
      if (puP > 0) sh.getRange(row, 14).setValue(+(newQty * puP).toFixed(2));

      refLabel = String(sh.getRange(row, 1).getValue());
      logHistorique(user, sh.getName(), 'AJUSTEMENT_STOCK', refLabel, oldQty, newQty, data.obs || '');
      return { ok: true, row: row };
    }

    // TOLE & TOLE NON CONFORME
    if (tabKey === 'tol' || tabKey === 'tnc') {
      if (row <= 1) return { ok: false, error: 'Ligne introuvable' };
      oldQty = toNum(sh.getRange(row, 5).getValue()) || 0;
      var puT = toNum(sh.getRange(row, 6).getValue()) || 0;
      sh.getRange(row, 5).setValue(newQty);
      if (puT > 0) sh.getRange(row, 7).setValue(+(newQty * puT).toFixed(2));
      if (data.obs !== undefined) sh.getRange(row, 8).setValue(data.obs);

      refLabel = 'Tôle ' + sh.getRange(row, 1).getValue() + '×' + sh.getRange(row, 2).getValue() + ' (' + sh.getRange(row, 3).getValue() + ' ep.' + sh.getRange(row, 4).getValue() + ')';
      logHistorique(user, sh.getName(), 'AJUSTEMENT_STOCK', refLabel, oldQty, newQty, data.obs || '');
      return { ok: true, row: row };
    }

    // BOBINE REFENDUES
    if (tabKey === 'bref') {
      if (row <= 1) return { ok: false, error: 'Ligne introuvable' };
      oldQty = toNum(sh.getRange(row, 4).getValue()) || 0;
      sh.getRange(row, 4).setValue(newQty);
      if (data.obs !== undefined) sh.getRange(row, 5).setValue(data.obs);

      refLabel = 'Refendue ' + sh.getRange(row, 1).getValue() + ' ' + sh.getRange(row, 2).getValue() + ' ×' + sh.getRange(row, 3).getValue();
      logHistorique(user, sh.getName(), 'AJUSTEMENT_STOCK', refLabel, oldQty, newQty, data.obs || '');
      return { ok: true, row: row };
    }

    return { ok: false, error: 'Type non supporté: ' + tabKey };
  }

  // --- 2) إضافة صف جديد ---
  if (action === 'addRow') {
    var tabAdd = data.tab;
    var shAdd = findSheet(ss, SHEETS[tabAdd] || tabAdd);
    if (!shAdd) return { ok: false, error: 'Onglet introuvable: ' + tabAdd };

    var values = Array.isArray(data.values) ? data.values : [];
    shAdd.appendRow(values);
    var newRow = shAdd.getLastRow();
    var refAdd = values.slice(0, 3).join(' - ');
    var qtyAdd = tabAdd === 'bob' ? (values[2] || '') : (tabAdd === 'bref' ? (values[3] || '') : (values[4] || ''));
    var noteAdd = tabAdd === 'bref' ? (values[4] || '') : (values[7] || '');

    logHistorique(user, shAdd.getName(), 'AJOUT_LIGNE', refAdd, 0, qtyAdd, noteAdd);
    return { ok: true, row: newRow };
  }

  // --- 3) تحديث طلبية عميل (BL) ---
  if (action === 'updateCmd') {
    var shCmd = findSheet(ss, SHEETS.cmd);
    if (!shCmd) return { ok: false, error: 'Onglet SUIVI DES COMMANDES introuvable' };

    var rCmd = Number(data.row) || 0;
    if (rCmd <= 1 || !data.data) return { ok: false, error: 'Données commande invalides' };

    var oldSt = String(shCmd.getRange(rCmd, 8).getValue() || '');
    var d = data.data;
    shCmd.getRange(rCmd, 1, 1, 8).setValues([[
      d.bl || '',
      d.dtCmd || '',
      d.qte || '',
      d.client || '',
      d.des || '',
      d.kg || '',
      d.dtLiv || '',
      d.st || ''
    ]]);

    logHistorique(user, shCmd.getName(), 'MAJ_COMMANDE', (d.bl ? 'BL ' + d.bl + ' - ' : '') + (d.client || ''), oldSt, d.st || '', d.des || '');
    return { ok: true, row: rCmd };
  }

  return { ok: false, error: 'Action inconnue: ' + action };
}