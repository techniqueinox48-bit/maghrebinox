// ============================================================================
// SARL MAGHREB INOX — Pont Bidirectionnel Google Sheets <-> Application PWA
// Feuille cible : STOCK TUBES ET TOLES ACTUEL 2026
// Déploiement : Extensions > Apps Script > Coller ce code > Enregistrer
//   Puis : Déployer > Nouveau déploiement > Application Web
//   - Exécuter en tant que : Moi (propriétaire de la feuille)
//   - Qui a accès : Tout le monde (Anyone)
// ============================================================================

const SHEET_ID = '16cO5pGf2mZ2JPDzys6e0jQWcwd6hxy8uvZQkVFd9Ah0';
// Optionnel : définissez un code secret (identique dans l'app, ex: 'MI2026')
const SECRET_TOKEN = '';

const TAB_DEFS = {
  tub:  { names: ['TUBE'],                                    keyWord: 'nuance',       defaultHeader: 2 },
  tpol: { names: ['tube polissé', 'tube polisse'],            keyWord: 'code article', defaultHeader: 2 },
  tol:  { names: ['TOLE', 'TOLE '],                           keyWord: 'longueur',     defaultHeader: 2 },
  tnc:  { names: ['TOLE NON CONFORME'],                       keyWord: 'longueur',     defaultHeader: 2 },
  bref: { names: ['BOBINE REFENDUES'],                        keyWord: 'nuance',       defaultHeader: 3 },
  cmd:  { names: ['SUIVI DES COMMANDES', 'SUIVI DES COMMANDES '], keyWord: 'client',   defaultHeader: 5 }
};

function getSS() {
  try {
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (active && (!SHEET_ID || active.getId() === SHEET_ID)) return active;
  } catch (e) {}
  return SpreadsheetApp.openById(SHEET_ID);
}

function getTab(ss, tabKey) {
  const def = TAB_DEFS[tabKey];
  const targets = def ? def.names.map(n => n.trim().toLowerCase()) : [String(tabKey || '').trim().toLowerCase()];
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    if (targets.indexOf(sheets[i].getName().trim().toLowerCase()) !== -1) return sheets[i];
  }
  return null;
}

function toNum(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  const s = String(v == null ? '' : v).replace(/\u00a0/g, '').replace(/kg|mm|pcs|F/gi, '').replace(/\s+/g, '').replace(',', '.');
  const m = s.match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
}

function normNu(v) {
  return String(v == null ? '' : v).toUpperCase().replace(/[^0-9A-Z]/g, '').replace('304L', '304').replace('316L', '316');
}

function normDim(v) {
  return String(v == null ? '' : v).toLowerCase().replace(/ø|φ|mm|\s+/g, '').replace(/×|\*/g, 'x').replace(/,/g, '.');
}

function normDateCell(v) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, Session.getScriptTimeZone() || 'Africa/Algiers', 'dd/MM/yyyy');
  }
  return String(v == null ? '' : v).trim();
}

function findHeaderRow(vals, keyword, fallbackRow) {
  const kw = keyword.toLowerCase();
  const limit = Math.min(vals.length, 8);
  for (let r = 0; r < limit; r++) {
    const line = vals[r].map(c => String(c == null ? '' : c).toLowerCase()).join(' | ');
    if (line.indexOf(kw) !== -1) return r + 1;
  }
  return fallbackRow;
}

function isSpacerRow(txt) {
  const t = String(txt || '').toLowerCase().trim();
  return !t || t.indexOf('epaisseur') !== -1 || t.indexOf('épaisseur') !== -1 || t.indexOf('total') === 0 || t.indexOf('stock toles') !== -1;
}

function checkAuth(token) {
  if (!SECRET_TOKEN) return true;
  return String(token || '').trim() === SECRET_TOKEN;
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function getLastEditIso() {
  return PropertiesService.getScriptProperties().getProperty('MI_LAST_EDIT') || '';
}

function touchEdit(user) {
  const now = new Date().toISOString();
  PropertiesService.getScriptProperties().setProperty('MI_LAST_EDIT', now);
  if (user) PropertiesService.getScriptProperties().setProperty('MI_LAST_USER', String(user));
  return now;
}

// Déclencheur simple : enregistre la date à chaque modification directe dans Google Sheets
function onEdit(e) {
  try { touchEdit('Google Sheets'); } catch (err) {}
}

// ==================== LECTURE (Google Sheets -> App) ====================
function pullAll(ss) {
  const out = {
    ok: true,
    sheetName: ss.getName(),
    ts: new Date().toISOString(),
    lastEdit: getLastEditIso(),
    tabs: { tub: [], tpol: [], tol: [], tnc: [], bref: [], cmd: [] }
  };

  // 1. TUBE (A:Nuance, B:Dimension, C:Ep, D:Nb tube, E:Soudur, F:Poids u, G:Poids NET, H:Obs)
  const shTub = getTab(ss, 'tub');
  if (shTub) {
    const vals = shTub.getDataRange().getValues();
    const hdr = findHeaderRow(vals, 'nuance', 2);
    for (let r = hdr; r < vals.length; r++) {
      const row = vals[r];
      const nu = String(row[0] || '').trim();
      const dim = String(row[1] || '').trim();
      const ep = toNum(row[2]);
      if (!nu || !dim || isNaN(ep) || isSpacerRow(nu)) continue;
      const q = toNum(row[3]), pu = toNum(row[5]), pn = toNum(row[6]);
      const soud = String(row[4] || 'N').trim().toUpperCase().charAt(0) === 'B' ? 'B' : 'N';
      out.tabs.tub.push({
        _row: r + 1, nuRaw: nu, nu: normNu(nu), d: dim, ep: ep,
        q: isNaN(q) ? 0 : q, s: soud === 'B' ? 'blanc' : 'noir',
        pu: isNaN(pu) ? 0 : Math.round(pu * 1000) / 1000,
        pn: isNaN(pn) ? 0 : Math.round(pn * 100) / 100,
        obs: String(row[7] || '').trim()
      });
    }
  }

  // 2. tube polissé (A..N)
  const shPol = getTab(ss, 'tpol');
  if (shPol) {
    const vals = shPol.getDataRange().getValues();
    const hdr = findHeaderRow(vals, 'code article', 2);
    for (let r = hdr; r < vals.length; r++) {
      const row = vals[r];
      const code = String(row[0] || '').trim();
      if (!code || isSpacerRow(code)) continue;
      out.tabs.tpol.push({
        _row: r + 1, code: code, emp: String(row[1] || '').trim(),
        type: String(row[2] || 'Tube poli').trim(), nu: String(row[3] || '').trim(),
        d: String(row[4] || '').trim(), ep: toNum(row[5]) || 0,
        s: String(row[6] || 'N').trim().toUpperCase().charAt(0) || 'N',
        init: toNum(row[7]) || 0, ent: toNum(row[8]) || 0, sor: toNum(row[9]) || 0,
        q: toNum(row[10]) || 0, kgm: toNum(row[11]) || 0,
        pu: toNum(row[12]) || 0, pn: toNum(row[13]) || 0
      });
    }
  }

  // 3. TOLE (A:Longueur, B:Largeur, C:Nuance, D:Ep, E:Nb Feuilles, F:Poids U, G:Poids NET, H:obs)
  const shTol = getTab(ss, 'tol');
  if (shTol) {
    const vals = shTol.getDataRange().getValues();
    const hdr = findHeaderRow(vals, 'longueur', 2);
    for (let r = hdr; r < vals.length; r++) {
      const row = vals[r];
      const L = toNum(row[0]), W = toNum(row[1]);
      if (isNaN(L) || isNaN(W) || L <= 0 || W <= 0 || isSpacerRow(row[0])) continue;
      const nu = String(row[2] || '304').trim(), ep = toNum(row[3]) || 0, q = toNum(row[4]) || 0;
      const dens = normNu(nu) === '430' ? 7.71 : (normNu(nu) === '316' ? 7.98 : 7.93);
      const calcU = (L / 1000) * (W / 1000) * ep * dens;
      const pu = toNum(row[5]), pn = toNum(row[6]);
      const puVal = (!isNaN(pu) && pu > 0) ? pu : calcU;
      out.tabs.tol.push({
        _row: r + 1, L: L, W: W, d: L + '×' + W, nu: nu, ep: ep, q: q,
        pu: Math.round(puVal * 100) / 100,
        pn: Math.round((!isNaN(pn) && pn > 0 ? pn : q * puVal) * 100) / 100,
        obs: String(row[7] || '').trim()
      });
    }
  }

  // 4. TOLE NON CONFORME
  const shTnc = getTab(ss, 'tnc');
  if (shTnc) {
    const vals = shTnc.getDataRange().getValues();
    const hdr = findHeaderRow(vals, 'longueur', 2);
    for (let r = hdr; r < vals.length; r++) {
      const row = vals[r];
      const L = toNum(row[0]), W = toNum(row[1]);
      if (isNaN(L) || isNaN(W) || L <= 0 || W <= 0 || isSpacerRow(row[0])) continue;
      const nu = String(row[2] || '304').trim(), ep = toNum(row[3]) || 0, q = toNum(row[4]) || 0;
      const dens = normNu(nu) === '430' ? 7.71 : (normNu(nu) === '316' ? 7.98 : 7.93);
      const calcU = (L / 1000) * (W / 1000) * ep * dens;
      const pu = toNum(row[5]), pn = toNum(row[6]);
      const puVal = (!isNaN(pu) && pu > 0) ? pu : calcU;
      out.tabs.tnc.push({
        _row: r + 1, L: L, W: W, d: L + '×' + W, nu: nu, ep: ep, q: q,
        pu: Math.round(puVal * 100) / 100,
        pn: Math.round((!isNaN(pn) && pn > 0 ? pn : q * puVal) * 100) / 100,
        cause: String(row[7] || '').trim()
      });
    }
  }

  // 5. BOBINE REFENDUES (A:Nuance, B:Dimension, C:Ep, D:Poids, E:Observations)
  const shBr = getTab(ss, 'bref');
  if (shBr) {
    const vals = shBr.getDataRange().getValues();
    const hdr = findHeaderRow(vals, 'nuance', 3);
    for (let r = hdr; r < vals.length; r++) {
      const row = vals[r];
      const nu = String(row[0] || '').trim(), dim = String(row[1] || '').trim();
      if ((!nu && !dim) || isSpacerRow(nu)) continue;
      out.tabs.bref.push({
        _row: r + 1, nu: nu, d: dim, ep: toNum(row[2]) || 0,
        kg: toNum(row[3]) || 0, obs: String(row[4] || '').trim()
      });
    }
  }

  // 6. SUIVI DES COMMANDES (A:BL, B:Date Cmd, C:Qté, D:Client, E:Désignation, F:Poids, G:Date Liv, H:Statut)
  const shCmd = getTab(ss, 'cmd');
  if (shCmd) {
    const vals = shCmd.getDataRange().getValues();
    const hdr = findHeaderRow(vals, 'client', 5);
    for (let r = hdr; r < vals.length; r++) {
      const row = vals[r];
      if (!row.map(c => String(c || '').trim()).join('')) continue;
      out.tabs.cmd.push({
        _row: r + 1, bl: String(row[0] || '').trim(), dtCmd: normDateCell(row[1]),
        qte: String(row[2] || '').trim(), client: String(row[3] || '').trim(),
        des: String(row[4] || '').trim(), kg: String(row[5] || '').trim(),
        dtLiv: normDateCell(row[6]), st: String(row[7] || '').trim()
      });
    }
  }

  return out;
}

// ==================== ÉCRITURE (App -> Google Sheets) ====================
function findTubeRow(sh, rowHint, key) {
  const vals = sh.getDataRange().getValues();
  const hdr = findHeaderRow(vals, 'nuance', 2);
  if (rowHint && rowHint > hdr && rowHint <= vals.length) {
    const r = vals[rowHint - 1];
    if (!key || (normDim(r[1]) === normDim(key.d) && Math.abs((toNum(r[2]) || 0) - (toNum(key.ep) || 0)) < 0.05)) {
      return rowHint;
    }
  }
  if (key) {
    const tNu = normNu(key.nu), tDim = normDim(key.d), tEp = toNum(key.ep) || 0;
    const tS = String(key.s || '').toUpperCase().charAt(0);
    for (let r = hdr; r < vals.length; r++) {
      const row = vals[r];
      if (normNu(row[0]) === tNu && normDim(row[1]) === tDim && Math.abs((toNum(row[2]) || 0) - tEp) < 0.05) {
        if (!tS || String(row[4] || 'N').toUpperCase().charAt(0) === tS) return r + 1;
      }
    }
  }
  return -1;
}

function setIfNoFormula(cell, value) {
  if (!cell.getFormula()) cell.setValue(value);
}

function handleAction(ss, p) {
  const act = p.action;
  if (act === 'pull') return pullAll(ss);

  if (act === 'adjustStock') {
    const tabKey = p.tab, sh = getTab(ss, tabKey);
    if (!sh) return { ok: false, error: 'Onglet introuvable: ' + tabKey };

    if (tabKey === 'tub') {
      const rIdx = findTubeRow(sh, Number(p.row || 0), p.key);
      if (rIdx < 1) return { ok: false, error: 'Ligne TUBE introuvable pour ' + JSON.stringify(p.key || {}) };
      const qCell = sh.getRange(rIdx, 4), curQ = toNum(qCell.getValue()) || 0;
      const newQ = p.setQty != null ? Math.max(0, Number(p.setQty)) : Math.max(0, curQ + Number(p.delta || 0));
      qCell.setValue(newQ);
      const pu = toNum(sh.getRange(rIdx, 6).getValue()) || 0;
      if (pu > 0) setIfNoFormula(sh.getRange(rIdx, 7), Math.round(newQ * pu * 100) / 100);
      if (p.obs !== undefined) sh.getRange(rIdx, 8).setValue(String(p.obs));
      touchEdit(p.user);
      return { ok: true, tab: 'tub', row: rIdx, q: newQ, ts: getLastEditIso() };
    }

    if (tabKey === 'tpol') {
      let rIdx = Number(p.row || 0);
      if (rIdx < 3 && p.code) {
        const vals = sh.getDataRange().getValues();
        for (let r = 1; r < vals.length; r++) {
          if (String(vals[r][0] || '').trim() === String(p.code).trim()) { rIdx = r + 1; break; }
        }
      }
      if (rIdx < 2) return { ok: false, error: 'Ligne tube polissé introuvable' };
      const curCell = sh.getRange(rIdx, 11), curQ = toNum(curCell.getValue()) || 0;
      const newQ = p.setQty != null ? Math.max(0, Number(p.setQty)) : Math.max(0, curQ + Number(p.delta || 0));
      const diff = newQ - curQ;
      if (curCell.getFormula()) {
        // Préserver la formule Stock Actuel = Init + Entrées - Sorties
        if (diff > 0) { const ec = sh.getRange(rIdx, 9); ec.setValue((toNum(ec.getValue()) || 0) + diff); }
        else if (diff < 0) { const sc = sh.getRange(rIdx, 10); sc.setValue((toNum(sc.getValue()) || 0) + Math.abs(diff)); }
      } else {
        curCell.setValue(newQ);
      }
      const pu = toNum(sh.getRange(rIdx, 13).getValue()) || 0;
      if (pu > 0) setIfNoFormula(sh.getRange(rIdx, 14), Math.round(newQ * pu * 100) / 100);
      touchEdit(p.user);
      return { ok: true, tab: 'tpol', row: rIdx, q: newQ, ts: getLastEditIso() };
    }

    if (tabKey === 'tol' || tabKey === 'tnc') {
      const rIdx = Number(p.row || 0);
      if (rIdx < 2) return { ok: false, error: 'Numéro de ligne invalide' };
      const qCell = sh.getRange(rIdx, 5), curQ = toNum(qCell.getValue()) || 0;
      const newQ = p.setQty != null ? Math.max(0, Number(p.setQty)) : Math.max(0, curQ + Number(p.delta || 0));
      qCell.setValue(newQ);
      const L = toNum(sh.getRange(rIdx, 1).getValue()) || 0, W = toNum(sh.getRange(rIdx, 2).getValue()) || 0;
      const nu = normNu(sh.getRange(rIdx, 3).getValue()), ep = toNum(sh.getRange(rIdx, 4).getValue()) || 0;
      const dens = nu === '430' ? 7.71 : (nu === '316' ? 7.98 : 7.93);
      const puSheet = toNum(sh.getRange(rIdx, 6).getValue());
      const pu = (!isNaN(puSheet) && puSheet > 0) ? puSheet : (L / 1000) * (W / 1000) * ep * dens;
      setIfNoFormula(sh.getRange(rIdx, 7), Math.round(newQ * pu * 100) / 100);
      if (p.obs !== undefined) sh.getRange(rIdx, 8).setValue(String(p.obs));
      touchEdit(p.user);
      return { ok: true, tab: tabKey, row: rIdx, q: newQ, ts: getLastEditIso() };
    }

    if (tabKey === 'bref') {
      const rIdx = Number(p.row || 0);
      if (rIdx < 3) return { ok: false, error: 'Numéro de ligne invalide' };
      const kgCell = sh.getRange(rIdx, 4), curKg = toNum(kgCell.getValue()) || 0;
      const newKg = p.setQty != null ? Math.max(0, Number(p.setQty)) : Math.max(0, curKg + Number(p.delta || 0));
      kgCell.setValue(newKg);
      if (p.obs !== undefined) sh.getRange(rIdx, 5).setValue(String(p.obs));
      touchEdit(p.user);
      return { ok: true, tab: 'bref', row: rIdx, kg: newKg, ts: getLastEditIso() };
    }
  }

  if (act === 'updateCmd') {
    const sh = getTab(ss, 'cmd');
    if (!sh) return { ok: false, error: 'Onglet SUIVI DES COMMANDES introuvable' };
    const rIdx = Number(p.row || 0);
    if (rIdx < 5) return { ok: false, error: 'Ligne commande invalide' };
    const d = p.data || {};
    sh.getRange(rIdx, 1, 1, 8).setValues([[
      d.bl || '', d.dtCmd || '', d.qte || '', d.client || '',
      d.des || '', d.kg || '', d.dtLiv || '', d.st || ''
    ]]);
    touchEdit(p.user);
    return { ok: true, tab: 'cmd', row: rIdx, ts: getLastEditIso() };
  }

  if (act === 'addRow') {
    const sh = getTab(ss, p.tab);
    if (!sh) return { ok: false, error: 'Onglet introuvable: ' + p.tab };
    sh.appendRow(p.values || []);
    touchEdit(p.user);
    return { ok: true, tab: p.tab, row: sh.getLastRow(), ts: getLastEditIso() };
  }

  if (act === 'deleteRow') {
    const sh = getTab(ss, p.tab);
    if (!sh) return { ok: false, error: 'Onglet introuvable' };
    const rIdx = Number(p.row || 0);
    if (rIdx < 3) return { ok: false, error: 'Suppression refusée sur les en-têtes' };
    sh.deleteRow(rIdx);
    touchEdit(p.user);
    return { ok: true, tab: p.tab, deleted: rIdx, ts: getLastEditIso() };
  }

  if (act === 'batch') {
    const ops = p.ops || [], results = [];
    for (let i = 0; i < ops.length; i++) results.push(handleAction(ss, ops[i]));
    return { ok: results.every(r => r.ok !== false), results: results, ts: getLastEditIso() };
  }

  return { ok: false, error: 'Action inconnue: ' + act };
}

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    if (!checkAuth(p.token)) return jsonOut({ ok: false, error: 'Token invalide (401)' });
    const ss = getSS();
    if (p.action === 'ping') {
      return jsonOut({ ok: true, sheetName: ss.getName(), lastEdit: getLastEditIso(), ts: new Date().toISOString() });
    }
    return jsonOut(pullAll(ss));
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(12000);
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const p = JSON.parse(raw);
    if (!checkAuth(p.token)) return jsonOut({ ok: false, error: 'Token invalide (401)' });
    const ss = getSS();
    return jsonOut(handleAction(ss, p));
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}
