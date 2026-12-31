// Google Apps Script v2.1 — Maghreb Inox (Bidirectionnel 2-sens : App <-> Google Sheets + Liaison Directe Utilisateurs)
// Installation : Google Sheet -> Extensions -> Apps Script -> Coller ce code -> Enregistrer
// Puis : Déployer -> Nouveau déploiement -> Application Web -> Exécuter en tant que : Moi / Qui a accès : Tout le monde
// Copiez l'URL se terminant par /exec et collez-la dans l'application (bouton GS).

const TOKEN = ''; // Optionnel : identique au champ "Token secret" dans l'app

const TAB_DEFS = {
  bob:  { name: 'STOCK BOBINE',       headers: ['CODE', 'N° BOBINE', 'POIDS (kg)', 'EP (mm)', 'LARG (mm)', 'NUANCE', 'LONG (m)', 'Ø EXT', 'Ø INT'] },
  bref: { name: 'BOBINE REFENDUES',   headers: ['NUANCE', 'DIMENSION', 'EP (mm)', 'POIDS (kg)', 'OBSERVATION'] },
  tub:  { name: 'TUBE',               headers: ['NUANCE', 'DIMENSION', 'EP (mm)', 'QTE', 'SURFACE (B/N)', 'PU (kg)', 'POIDS NET (kg)', 'OBSERVATION'] },
  tpol: { name: 'tube polissé',       headers: ['CODE', 'EMPLACEMENT', 'TYPE', 'NUANCE', 'DIM', 'EP', 'SURF', 'INIT', 'ENTREE', 'SORTIE', 'QTE', 'KG/M', 'PU', 'POIDS NET'] },
  tol:  { name: 'TOLE',               headers: ['LONGUEUR', 'LARGEUR', 'NUANCE', 'EP', 'QTE', 'PU', 'POIDS NET', 'OBSERVATION'] },
  tnc:  { name: 'TOLE NON CONFORME',  headers: ['LONGUEUR', 'LARGEUR', 'NUANCE', 'EP', 'QTE', 'PU', 'POIDS NET', 'CAUSE'] },
  con:  { name: 'CONSOMMABLE',        headers: ['REF', 'CAT', 'DESIGNATION', 'UNITE', 'QTE', 'SEUIL MIN'] },
  pdr:  { name: 'PIECES DE RECHANGE', headers: ['REF', 'DESIGNATION', 'MACHINE', 'EMPLACEMENT', 'UNITE', 'QTE', 'SEUIL MIN', 'OBSERVATION'] },
  out:  { name: 'OUTILLAGE',          headers: ['REF', 'DESIGNATION', 'UNITE', 'QTE', 'SEUIL MIN', 'EMPLACEMENT', 'OBSERVATION'] },
  hul:  { name: 'LES HUILES',         headers: ['REF', 'DESIGNATION', 'UNITE', 'QTE', 'SEUIL MIN', 'EMPLACEMENT', 'OBSERVATION'] },
  cmd:  { name: 'SUIVI DES COMMANDES',headers: ['N° BL', 'DATE CMD', 'QTE', 'CLIENT', 'DESIGNATION', 'POIDS', 'DATE LIV', 'STATUT'] },
  usr:  { name: 'UTILISATEURS',       headers: ['ID', 'NOM COMPLET', 'IDENTIFIANT', 'ROLE', 'FONCTION', 'DIRECTIONS', 'PERMISSIONS', 'ACTIF', 'MOT DE PASSE / HASH', 'ALIAS', 'DERNIERE MAJ'] }
};

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    if (TOKEN && p.token !== TOKEN) return jsonOut({ ok: false, error: 'Token invalide' });
    if (p.action === 'ping') {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const usrTab = findUsersTab();
      return jsonOut({
        ok: true,
        status: 'Maghreb Inox Apps Script v2.1 actif',
        sheetName: ss.getName(),
        sheetId: ss.getId(),
        tabs: ss.getSheets().map(s => s.getName()),
        userTab: usrTab ? usrTab.getName() : null,
        userCount: usrTab ? readUsersTab().length : 0
      });
    }
    if (p.action === 'pull') return jsonOut({ ok: true, tabs: readAllTabs() });
    if (p.action === 'pullUsers') return jsonOut({ ok: true, usr: readUsersTab() });
    return jsonOut({ ok: true, status: 'Maghreb Inox Apps Script v2.1 actif' });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (TOKEN && body.token !== TOKEN) return jsonOut({ ok: false, error: 'Token invalide' });
    if (body.action === 'initSheets') {
      const created = initAllTabs(body.users || []);
      return jsonOut({ ok: true, created, tabs: SpreadsheetApp.getActiveSpreadsheet().getSheets().map(s => s.getName()) });
    }
    if (body.action === 'syncUsers' && Array.isArray(body.users)) {
      const count = writeUsersTab(body.users);
      return jsonOut({ ok: true, count, tabName: 'UTILISATEURS', usr: readUsersTab() });
    }
    if (body.action === 'batch' && Array.isArray(body.ops)) {
      const results = body.ops.map(op => {
        try { return handleOp(op); }
        catch (err) { return { ok: false, error: String(err) }; }
      });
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

function normStr(s) {
  return String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
}

function getTab(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name) || ss.getSheetByName(String(name || '').trim());
  if (sh) return sh;
  const target = normStr(name);
  const all = ss.getSheets();
  for (let i = 0; i < all.length; i++) {
    if (normStr(all[i].getName()) === target) return all[i];
  }
  return null;
}

function findUsersTab() {
  const names = ['UTILISATEURS', 'UTILISATEUR', 'EMPLOYEES', 'EMPLOYES', 'USERS', 'LISTE UTILISATEURS', 'EQUIPE'];
  for (let i = 0; i < names.length; i++) {
    const sh = getTab(names[i]);
    if (sh) return sh;
  }
  return null;
}

function ensureTab(tabKey) {
  if (tabKey === 'usr') {
    const ex = findUsersTab();
    if (ex) return ex;
  }
  const def = TAB_DEFS[tabKey];
  const name = def ? def.name : tabKey;
  let sh = getTab(name);
  if (!sh && def) {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    sh = ss.insertSheet(def.name);
    sh.getRange(1, 1, 1, def.headers.length).setValues([def.headers])
      .setFontWeight('bold').setBackground('#004C83').setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
  }
  return sh;
}

function initAllTabs(users) {
  const created = [];
  Object.keys(TAB_DEFS).forEach(k => {
    const existed = k === 'usr' ? !!findUsersTab() : !!getTab(TAB_DEFS[k].name);
    ensureTab(k);
    if (!existed) created.push(TAB_DEFS[k].name);
  });
  if (Array.isArray(users) && users.length) {
    const sh = ensureTab('usr');
    if (sh.getLastRow() <= 1 || readUsersTab().length === 0) writeUsersTab(users);
  }
  return created;
}

function tabKeyToName(tab) {
  return (TAB_DEFS[tab] && TAB_DEFS[tab].name) || tab;
}

function writeUsersTab(users) {
  const sh = ensureTab('usr');
  const headers = TAB_DEFS.usr.headers;
  const rows = [headers];
  (users || []).forEach(u => {
    if (!u || !u.p) return;
    rows.push([
      String(u.p || ''),
      String(u.n || ''),
      String(u.uname || u.p || ''),
      String(u.r || 'op'),
      String(u.l || ''),
      Array.isArray(u.depts) ? u.depts.join(',') : '',
      Array.isArray(u.perms) ? u.perms.join(',') : '',
      u.active === false ? 'NON' : 'OUI',
      String(u.pwHash || ''),
      Array.isArray(u.aliases) ? u.aliases.join(',') : '',
      String(u._upd || new Date().toISOString())
    ]);
  });
  sh.clearContents();
  sh.getRange(1, 1, rows.length, headers.length).setValues(rows);
  sh.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#004C83').setFontColor('#FFFFFF');
  sh.setFrozenRows(1);
  return rows.length - 1;
}

function findUserHeaderInfo(vals) {
  const maxScan = Math.min(vals.length, 8);
  const stockWords = ['bobine', 'epaisseur', 'nuance', 'poids net', 'longueur', 'largeur', 'diametre', 'designation', 'seuil min'];
  for (let r = 0; r < maxScan; r++) {
    const hdr = vals[r].map(h => normStr(h));
    const joined = hdr.join('|');
    if (stockWords.some(w => joined.indexOf(w) !== -1)) return null;
    const idxPrenom = hdr.findIndex(h => h === 'prenom' || h.indexOf('prenom') === 0);
    const idxNom = hdr.findIndex(h => h === 'nom');
    const idxFull = hdr.findIndex(h => h === 'nom complet' || h === 'nom et prenom' || h === 'employe' || h === 'utilisateur');
    const idxUname = hdr.findIndex(h => h === 'identifiant' || h === 'username' || h === 'login' || h === 'uname');
    const idxRole = hdr.findIndex(h => h === 'role' || h === 'profil');
    const idxFn = hdr.findIndex(h => h === 'fonction' || h === 'poste' || h === 'departement');
    const idxPw = hdr.findIndex(h => h.indexOf('mot de passe') !== -1 || h === 'password' || h === 'mdp' || h.indexOf('hash') !== -1);
    if (idxPrenom !== -1 && idxNom !== -1) {
      return { rowIdx: r, mode: 'simple', idxPrenom, idxNom, idxFn, idxPw };
    }
    const score = (idxFull !== -1 ? 1 : 0) + (idxUname !== -1 ? 1 : 0) + (idxRole !== -1 ? 1 : 0) + (idxFn !== -1 ? 1 : 0) + (idxPw !== -1 ? 1 : 0);
    if (score >= 2) {
      return {
        rowIdx: r,
        mode: 'full',
        idxId: hdr.findIndex(h => h === 'id' || h === 'code' || h === 'matricule'),
        idxFull: idxFull !== -1 ? idxFull : idxNom,
        idxUname,
        idxRole,
        idxFn,
        idxDepts: hdr.findIndex(h => h.indexOf('direction') !== -1),
        idxPerms: hdr.findIndex(h => h.indexOf('permission') !== -1 || h.indexOf('droit') !== -1),
        idxAct: hdr.findIndex(h => h === 'actif' || h === 'statut' || h === 'active'),
        idxPw,
        idxAlias: hdr.findIndex(h => h.indexOf('alias') !== -1),
        idxUpd: hdr.findIndex(h => h.indexOf('maj') !== -1 || h.indexOf('upd') !== -1)
      };
    }
  }
  return null;
}

function readUsersTab() {
  const sh = findUsersTab();
  if (!sh) return [];
  const vals = sh.getDataRange().getValues();
  const info = findUserHeaderInfo(vals);
  if (!info) return [];
  const out = [];
  for (let i = info.rowIdx + 1; i < vals.length; i++) {
    const x = vals[i];
    if (!x || !x.join('').trim()) continue;
    if (info.mode === 'simple') {
      const prenom = String(x[info.idxPrenom] || '').trim();
      const nom = String(x[info.idxNom] || '').trim();
      const fn = info.idxFn !== -1 ? String(x[info.idxFn] || '').trim() : '';
      const pw = info.idxPw !== -1 ? String(x[info.idxPw] || '').trim() : '';
      const full = (prenom && nom && prenom.toUpperCase() !== nom.toUpperCase()) ? (prenom + ' ' + nom) : (prenom || nom);
      if (!full) continue;
      const uname = full.toLowerCase().replace(/\s+/g, '.');
      const uid = 'SH-' + uname.replace(/[^a-z0-9]/g, '').slice(0, 14) + '-' + (out.length + 1);
      out.push({ _row: i + 1, p: uid, n: full, uname, r: '', l: fn, depts: null, perms: null, active: true, pwRawOrHash: pw, aliases: [full.toLowerCase(), (nom && prenom ? (nom + ' ' + prenom).toLowerCase() : '')].filter(Boolean), _upd: '' });
    } else {
      const get = idx => idx !== -1 ? String(x[idx] || '').trim() : '';
      const p = get(info.idxId);
      const n = get(info.idxFull);
      const uname = get(info.idxUname) || p;
      if (!p && !n && !uname) continue;
      const r = get(info.idxRole).toLowerCase();
      const l = get(info.idxFn);
      const deptsStr = get(info.idxDepts);
      const permsStr = get(info.idxPerms);
      const actRaw = normStr(get(info.idxAct) || 'oui');
      const active = !(actRaw === 'non' || actRaw === 'false' || actRaw === '0' || actRaw === 'inactif');
      const pwRawOrHash = get(info.idxPw);
      const aliasStr = get(info.idxAlias);
      const _upd = get(info.idxUpd);
      out.push({
        _row: i + 1,
        p: p || ('USR-' + (out.length + 1)),
        n: n || uname,
        uname: uname || p,
        r,
        l,
        depts: deptsStr ? deptsStr.split(',').map(s => s.trim()).filter(Boolean) : null,
        perms: permsStr ? permsStr.split(',').map(s => s.trim()).filter(Boolean) : null,
        active,
        pwRawOrHash,
        aliases: aliasStr ? aliasStr.split(',').map(s => s.trim()).filter(Boolean) : [],
        _upd
      });
    }
  }
  return out;
}

function handleOp(op) {
  if (!op || !op.action) return { ok: false, error: 'Opération vide' };
  if (op.action === 'syncUsers' && Array.isArray(op.users)) {
    return { ok: true, count: writeUsersTab(op.users) };
  }
  const sh = ensureTab(op.tab);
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
      row = 0;
      for (let i = 1; i < vals.length; i++) {
        if (op.tab === 'bob' && op.code && Number(vals[i][0]) === Number(op.code)) { row = i + 1; break; }
        if (op.tab === 'tpol' && op.code && String(vals[i][0]).trim() === String(op.code).trim()) { row = i + 1; break; }
        if (op.tab === 'tub' && op.key) {
          const nuOk = normStr(vals[i][0]).indexOf(normStr(op.key.nu)) !== -1;
          const dOk = normStr(vals[i][1]) === normStr(op.key.d);
          const epOk = Math.abs(Number(vals[i][2]) - Number(op.key.ep)) < 0.01;
          const sWant = op.key.s ? (String(op.key.s).toLowerCase().startsWith('b') ? 'b' : 'n') : '';
          const sCell = String(vals[i][4] || 'n').trim().toLowerCase().startsWith('b') ? 'b' : 'n';
          if (nuOk && dOk && epOk && (!sWant || sWant === sCell)) { row = i + 1; break; }
        }
        if (op.tab === 'bref' && op.key && normStr(vals[i][0]) === normStr(op.key.nu) && normStr(vals[i][1]) === normStr(op.key.d) && Math.abs(Number(vals[i][2]) - Number(op.key.ep)) < 0.01) { row = i + 1; break; }
        if ((op.tab === 'tol' || op.tab === 'tnc') && op.key && Number(vals[i][0]) === Number(op.key.L) && Number(vals[i][1]) === Number(op.key.W) && Math.abs(Number(vals[i][3]) - Number(op.key.ep)) < 0.01) { row = i + 1; break; }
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
  return { ok: false, error: 'Action inconnue: ' + op.action };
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
    tol.push({ _row: idx + 2, L, W, d: L + '×' + W, nu: String(x[2] || '304').trim(), ep: Number(x[3]) || 0, q: Number(x[4]) || 0, pu: Number(x[5]) || 0, pn: Number(x[6]) || 0, obs: String(x[7] || '').trim() });
  });
  if (tol.length) out.tol = tol;

  const tnc = [];
  rd('TOLE NON CONFORME').slice(1).forEach((x, idx) => {
    const L = Number(x[0]), W = Number(x[1]); if (!L || !W) return;
    tnc.push({ _row: idx + 2, L, W, d: L + '×' + W, nu: String(x[2] || '304').trim(), ep: Number(x[3]) || 0, q: Number(x[4]) || 0, pu: Number(x[5]) || 0, pn: Number(x[6]) || 0, cause: String(x[7] || '').trim() });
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

  const usr = readUsersTab();
  if (usr.length) out.usr = usr;

  return out;
}
