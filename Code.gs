// Google Apps Script — Maghreb Inox (Bidirectionnel 2-sens : App <-> Google Sheets)
// Coller dans Extensions -> Apps Script -> Déployer -> Application Web (Exécuter en tant que: Moi / Accès: Tout le monde)
const TOKEN = ''; // Optionnel : identique au champ "Token secret" dans l'app

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (TOKEN && p.token !== TOKEN) return jsonOut({ ok: false, error: 'Token invalide' });
  if (p.action === 'pull') return jsonOut({ ok: true, tabs: readAllTabs() });
  return jsonOut({ ok: true, status: 'Maghreb Inox Apps Script actif' });
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (TOKEN && body.token !== TOKEN) return jsonOut({ ok: false, error: 'Token invalide' });
    if (body.action === 'batch' && Array.isArray(body.ops)) {
      const results = body.ops.map(op => handleOp(op));
      return jsonOut({ ok: true, results });
    }
    return jsonOut(handleOp(body));
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function getTab(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(name) || ss.getSheetByName(name.trim());
}

function tabKeyToName(tab) {
  return {
    bob: 'STOCK BOBINE',
    bref: 'BOBINE REFENDUES',
    tub: 'TUBE',
    tpol: 'tube polissé',
    tol: 'TOLE',
    tnc: 'TOLE NON CONFORME',
    con: 'CONSOMMABLE',
    pdr: 'PIECES DE RECHANGE',
    out: 'OUTILLAGE',
    hul: 'LES HUILES',
    cmd: 'SUIVI DES COMMANDES'
  }[tab] || tab;
}

function handleOp(op) {
  const sh = getTab(tabKeyToName(op.tab));
  if (!sh) return { ok: false, error: 'Onglet introuvable: ' + op.tab };
  if (op.action === 'addRow') {
    sh.appendRow(op.values || []);
    return { ok: true, row: sh.getLastRow() };
  }
  if (op.action === 'updateCmd' && op.row > 1) {
    const d = op.data || {};
    sh.getRange(op.row, 1, 1, 8).setValues([[d.bl||'', d.dtCmd||'', d.qte||'', d.client||'', d.des||'', d.kg||'', d.dtLiv||'', d.st||'']]);
    return { ok: true, row: op.row };
  }
  if (op.action === 'adjustStock') {
    let row = +op.row || 0;
    const vals = sh.getDataRange().getValues();
    if (!row || row > vals.length) {
      for (let i = 1; i < vals.length; i++) {
        if (op.tab === 'bob' && op.code && Number(vals[i][0]) === Number(op.code)) { row = i + 1; break; }
        if (op.tab === 'tpol' && op.code && String(vals[i][0]).trim() === String(op.code).trim()) { row = i + 1; break; }
        if (op.tab === 'tub' && op.key && String(vals[i][0]).trim() === String(op.key.nu).trim() && String(vals[i][1]).trim() === String(op.key.d).trim() && Number(vals[i][2]) === Number(op.key.ep)) { row = i + 1; break; }
        if ((op.tab === 'con' || op.tab === 'pdr' || op.tab === 'out' || op.tab === 'hul') && op.ref && String(vals[i][0]).trim() === String(op.ref).trim()) { row = i + 1; break; }
      }
    }
    if (!row) return { ok: false, error: 'Ligne non trouvée pour ' + op.tab };
    if (op.tab === 'bob') {
      if (op.setQty !== undefined) sh.getRange(row, 3).setValue(op.setQty);
      if (op.m !== undefined) sh.getRange(row, 7).setValue(op.m);
      if (op.de !== undefined) sh.getRange(row, 8).setValue(op.de);
    } else if (op.tab === 'bref') {
      sh.getRange(row, 4).setValue(op.setQty);
      if (op.obs !== undefined) sh.getRange(row, 5).setValue(op.obs);
    } else if (op.tab === 'tub') {
      sh.getRange(row, 4).setValue(op.setQty);
      const pu = Number(sh.getRange(row, 6).getValue()) || 0;
      sh.getRange(row, 7).setValue(+(op.setQty * pu).toFixed(2));
      if (op.obs !== undefined) sh.getRange(row, 8).setValue(op.obs);
    } else if (op.tab === 'tpol') {
      sh.getRange(row, 11).setValue(op.setQty);
    } else if (op.tab === 'tol' || op.tab === 'tnc') {
      sh.getRange(row, 5).setValue(op.setQty);
      const pu = Number(sh.getRange(row, 6).getValue()) || 0;
      sh.getRange(row, 7).setValue(+(op.setQty * pu).toFixed(2));
      if (op.obs !== undefined) sh.getRange(row, 8).setValue(op.obs);
    } else if (op.tab === 'con') {
      sh.getRange(row, 5).setValue(op.setQty);
    } else if (op.tab === 'pdr') {
      sh.getRange(row, 6).setValue(op.setQty);
      if (op.obs !== undefined) sh.getRange(row, 8).setValue(op.obs);
    } else if (op.tab === 'out' || op.tab === 'hul') {
      sh.getRange(row, 4).setValue(op.setQty);
      if (op.obs !== undefined) sh.getRange(row, 7).setValue(op.obs);
    }
    return { ok: true, row };
  }
  return { ok: false, error: 'Action inconnue' };
}

function readAllTabs() {
  const out = {};
  const rd = n => { const s = getTab(n); return s ? s.getDataRange().getValues() : []; };
  const bob = [];
  rd('STOCK BOBINE').slice(1).forEach((x, idx) => {
    const c = Number(x[0]); if (!c || !x[1]) return;
    const nf = String(x[5] || '304').trim();
    bob.push({ _row: idx + 2, c, num: String(x[1]).trim(), kg: Number(x[2]) || 0, ep: Number(x[3]) || 0, l: Number(x[4]) || 0, nf, nu: nf.includes('430') ? '430' : (nf.includes('316') ? '316' : '304'), m: Number(x[6]) || 0, de: Number(x[7]) || 0, di: Number(x[8]) || 508, ap: /apiram/i.test(String(x[1])) });
  });
  if (bob.length) out.bob = bob;

  const bref = [];
  rd('BOBINE REFENDUES').slice(1).forEach((x, idx) => {
    if (!x[0] && !x[1]) return;
    bref.push({ _row: idx + 2, nu: String(x[0] || '').trim(), d: String(x[1] || '').trim(), ep: Number(x[2]) || 0, kg: Number(x[3]) || 0, obs: String(x[4] || '').trim() });
  });
  out.bref = bref;

  const tub = [];
  rd('TUBE').slice(1).forEach((x, idx) => {
    const ep = Number(x[2]); if (!x[0] || !x[1] || isNaN(ep)) return;
    tub.push({ _row: idx + 2, nuRaw: String(x[0]).trim(), nu: String(x[0]).trim(), d: String(x[1]).trim(), ep, q: Number(x[3]) || 0, s: String(x[4] || 'N').trim().toUpperCase().startsWith('B') ? 'blanc' : 'noir', pu: Number(x[5]) || 0, pn: Number(x[6]) || 0, obs: String(x[7] || '').trim() });
  });
  if (tub.length) out.tub = tub;

  const tpol = [];
  rd('tube polissé').slice(1).forEach((x, idx) => {
    if (!x[0]) return;
    tpol.push({ _row: idx + 2, code: String(x[0]).trim(), emp: String(x[1] || ''), type: String(x[2] || 'Tube poli'), nu: String(x[3] || ''), d: String(x[4] || ''), ep: Number(x[5]) || 0, s: String(x[6] || 'N').trim().charAt(0), init: Number(x[7]) || 0, ent: Number(x[8]) || 0, sor: Number(x[9]) || 0, q: Number(x[10]) || 0, kgm: Number(x[11]) || 0, pu: Number(x[12]) || 0, pn: Number(x[13]) || 0 });
  });
  if (tpol.length) out.tpol = tpol;

  const tol = [];
  rd('TOLE').slice(1).forEach((x, idx) => {
    const L = Number(x[0]), W = Number(x[1]); if (!L || !W) return;
    tol.push({ _row: idx + 2, L, W, d: `${L}×${W}`, nu: String(x[2] || '304').trim(), ep: Number(x[3]) || 0, q: Number(x[4]) || 0, pu: Number(x[5]) || 0, pn: Number(x[6]) || 0, obs: String(x[7] || '').trim() });
  });
  if (tol.length) out.tol = tol;

  const tnc = [];
  rd('TOLE NON CONFORME').slice(1).forEach((x, idx) => {
    const L = Number(x[0]), W = Number(x[1]); if (!L || !W) return;
    tnc.push({ _row: idx + 2, L, W, d: `${L}×${W}`, nu: String(x[2] || '304').trim(), ep: Number(x[3]) || 0, q: Number(x[4]) || 0, pu: Number(x[5]) || 0, pn: Number(x[6]) || 0, cause: String(x[7] || '').trim() });
  });
  out.tnc = tnc;

  const con = [];
  rd('CONSOMMABLE').slice(1).forEach((x, idx) => {
    if (!x[2]) return;
    con.push({ id: idx + 1, _row: idx + 2, ref: String(x[0] || '').trim(), cat: String(x[1] || 'csm').trim(), n: String(x[2]).trim(), u: String(x[3] || 'pcs').trim(), q: Number(x[4]) || 0, min: Number(x[5]) || 5 });
  });
  if (con.length) out.con = con;

  const pdr = [];
  rd('PIECES DE RECHANGE').slice(1).forEach((x, idx) => {
    if (!x[1]) return;
    pdr.push({ id: idx + 1, _row: idx + 2, ref: String(x[0] || '').trim(), n: String(x[1]).trim(), m: String(x[2] || 'Général').trim(), emp: String(x[3] || '').trim(), u: String(x[4] || 'pcs').trim(), q: Number(x[5]) || 0, min: Number(x[6]) || 1, obs: String(x[7] || '').trim() });
  });
  if (pdr.length) out.pdr = pdr;

  const outArr = [];
  rd('OUTILLAGE').slice(1).forEach((x, idx) => {
    if (!x[1]) return;
    outArr.push({ id: idx + 1, _row: idx + 2, ref: String(x[0] || '').trim(), n: String(x[1]).trim(), u: String(x[2] || 'pcs').trim(), q: Number(x[3]) || 0, min: Number(x[4]) || 1, emp: String(x[5] || '').trim(), obs: String(x[6] || '').trim() });
  });
  if (outArr.length) out.out = outArr;

  const hul = [];
  rd('LES HUILES').slice(1).forEach((x, idx) => {
    if (!x[1]) return;
    hul.push({ id: idx + 1, _row: idx + 2, ref: String(x[0] || '').trim(), n: String(x[1]).trim(), u: String(x[2] || 'L').trim(), q: Number(x[3]) || 0, min: Number(x[4]) || 5, emp: String(x[5] || '').trim(), obs: String(x[6] || '').trim() });
  });
  if (hul.length) out.hul = hul;

  const cmd = [];
  rd('SUIVI DES COMMANDES').slice(1).forEach((x, idx) => {
    if (!x.join('').trim()) return;
    cmd.push({ _row: idx + 2, bl: x[0] || '', dtCmd: x[1] || '', qte: x[2] || '', client: x[3] || '', des: x[4] || '', kg: x[5] || '', dtLiv: x[6] || '', st: x[7] || '' });
  });
  out.cmd = cmd;
  return out;
}
