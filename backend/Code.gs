// ==================================================
// XIAOMI TRAINER INTRANET - Backend V4.9 (SENIOR REFACTOR)
// ==================================================

const CONFIG = {
  REPORTES_SS_ID: "117UB1wEqZg7D_vdmp2lZ-RN3BQHnQZk7HP49YP-0MPo",
  USUARIOS_SS_ID: "1K0vGOPwteG6ZjNVT7cDaEwIeb3ONcjmNec3-FGlH10g",
  DRIVE_FOLDER_ID: "14LBhHOVqdGJf2x-02GTrZREuZYxM_GV_",
  REPORTES_SHEET_NAME: "DATOS",
  USUARIOS_SHEET_NAME: "USUARIOS",
  VACACIONES_SHEET_NAME: "VACACIONES",
  FESTIVOS_SHEET_NAME: "FESTIVOS",
  DIAS_EXTRAS_SHEET_NAME: "DIAS EXTRAS",
  MENSAJES_SHEET_NAME: "MENSAJES",
  PLANIFICACION_SHEET_NAME: "PLANIFICACION",
  MATERIALES_SHEET_NAME: "MATERIALES",
  STORE_MAP_SHEET_NAME: "STORE_MASTER_MAP",
  SALES_SNAPSHOTS_SHEET_NAME: "SALES_SNAPSHOTS",
  INSIGHT_CASES_SHEET_NAME: "INSIGHT_CASES",
  INSIGHT_AUDIT_SHEET_NAME: "INSIGHT_IMPORT_LOG",
  SALES_SOURCE_SS_ID: "1jyFVtRZdBR_VcQGRwunktGyEtILNsCSaLX_AOdEhqQM",
  CALENDARIO_WEBAPP_URL: "https://script.google.com/macros/s/AKfycbzBlkQgHjuAWBxDGj5Pb9vmFV-9rZSa121HD0CSX5rpGslarqXfg5C8lFzyDJKDaylz/exec",
  CALENDARIO_WEB_URL: "https://vicpra23.github.io/Calendario-Xiaomi/",
  VERSION: "V55.6",
  ADMINS: ["Training Manager", "Training Coordinator", "Training Creator"]
};

function _isAdminUser(user) {
  const norm = String(user || "").trim().toLowerCase();
  if (!norm) return false;
  return CONFIG.ADMINS.some(function(a) { return String(a || "").trim().toLowerCase() === norm; });
}

// CONFIGURACIÓN DE COLUMNAS DINÁMICAS (V5.5)
function _getColMap(sheet) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const map = {};
  headers.forEach((h, i) => {
    const clean = h.toString().trim().toUpperCase();
    if (clean === "FECHA") map.FECHA = i;
    else if (clean.includes("FECHA") && map.FECHA === undefined) map.FECHA = i;
    else if (clean.includes("CUENTA")) map.CUENTA = i;
    else if (clean.includes("DISTRIBUIDOR")) map.DISTRIBUIDOR = i;
    else if (clean.includes("METODOLOG")) map.METODOLOGIA = i;
    else if (clean.includes("SESION")) map.SESIONES = i;
    else if (clean.includes("PERFIL")) map.PERFIL = i; // Perfil tiene prioridad sobre la palabra "Alumno"
    else if (clean === "ALUMNOS" || clean.includes("Nº ALUM") || clean.includes("CANT. ALUM")) map.ALUMNOS = i;
    else if (clean.includes("HORA") || clean.includes("DURAC")) map.HORAS = i;
    else if (clean.includes("TIENDA") && !clean.includes("DISTRIBUIDOR")) map.TIENDAS = i;
    else if (clean.includes("CIUDAD") || clean.includes("POBLAC") || clean.includes("MUNICIPIO")) map.CIUDAD = i;
    else if (clean.includes("PROVINCIA")) map.PROVINCIA = i;
    else if (clean.includes("CONTENIDO")) map.CONTENIDOS = i;
    else if (clean.includes("DISPOSITIVO") && !clean.includes("NO")) map.DISP_MOVIL = i;
    else if (clean.includes("ECOSISTEMA") || clean.includes("NO M")) map.DISP_ECO = i;
    else if (clean.includes("COMENTARIO")) map.COMENTARIOS = i;
    else if (clean.includes("FOTO") || clean.includes("URL")) map.FOTOS = i;
    else if (clean === "STORE CODE" || clean === "STORE_CODE" || clean.includes("CODIGO TIENDA")) map.STORE_CODE = i;
    else if (clean.includes("TRAINER") || clean.includes("USUARIO") || clean.includes("NOMBRE")) map.TRAINER = i;
  });
  return map;
}

const CACHE_EXPIRATION = 300; // 5 minutos en segundos
const CACHE_CHUNK_SIZE = 75000;

function _dataCacheKey(ssId, sheetName) {
  return "SHEET_" + _digest(ssId + "|" + sheetName).slice(0, 32);
}

function _removeCachedChunks(cache, baseKey) {
  const rawMeta = cache.get(baseKey + "_META");
  let chunkCount = 0;
  if (rawMeta) {
    try { chunkCount = parseInt(JSON.parse(rawMeta).chunks, 10) || 0; } catch (error) {}
  }
  const keys = [baseKey + "_META"];
  for (let i = 0; i < chunkCount; i++) keys.push(baseKey + "_" + i);
  cache.removeAll(keys);
}

function _readCachedSheet(cache, baseKey) {
  const rawMeta = cache.get(baseKey + "_META");
  if (!rawMeta) return null;
  try {
    const meta = JSON.parse(rawMeta);
    const keys = [];
    for (let i = 0; i < meta.chunks; i++) keys.push(baseKey + "_" + i);
    const parts = cache.getAll(keys);
    let serialized = "";
    for (let i = 0; i < keys.length; i++) {
      if (typeof parts[keys[i]] !== "string") return null;
      serialized += parts[keys[i]];
    }
    return JSON.parse(serialized);
  } catch (error) {
    _removeCachedChunks(cache, baseKey);
    return null;
  }
}

function _writeCachedSheet(cache, baseKey, data) {
  try {
    const serialized = JSON.stringify(data);
    const entries = {};
    let chunkCount = 0;
    for (let offset = 0; offset < serialized.length; offset += CACHE_CHUNK_SIZE) {
      entries[baseKey + "_" + chunkCount] = serialized.slice(offset, offset + CACHE_CHUNK_SIZE);
      chunkCount++;
    }
    if (chunkCount === 0 || chunkCount > 80) return;
    _removeCachedChunks(cache, baseKey);
    cache.putAll(entries, CACHE_EXPIRATION);
    cache.put(baseKey + "_META", JSON.stringify({ chunks: chunkCount }), CACHE_EXPIRATION);
  } catch (cacheError) {
    _removeCachedChunks(cache, baseKey);
  }
}

// MEJORA SENIOR: Super-calculadora de duraciones (V5.6)
function _parseDur(val) {
  if (val === undefined || val === null || val === "") return 0;
  
  // 1. Si Google Sheets lo envía como un objeto Date nativo (formato Duración)
  if (val instanceof Date) {
    const baseDate = new Date(1899, 11, 30);
    let diff = (val.getTime() - baseDate.getTime()) / (1000 * 60 * 60);
    if (diff > 100000) return Math.abs(val.getHours() + (val.getMinutes() / 60) + (val.getSeconds() / 3600));
    return Math.abs(diff);
  }

  let s = val.toString().trim().replace(',', '.');

  // 2. Si viene en formato hora "HH:MM" o "T14:30" (común en móviles)
  if (s.includes(':')) {
    let timePart = s.includes('T') ? s.split('T')[1] : s;
    let parts = timePart.split(':');
    let hh = parseFloat(parts[0]) || 0;
    let mm = parseFloat(parts[1]) || 0;
    let ss = parseFloat(parts[2]) || 0;
    return Math.abs(hh + (mm / 60) + (ss / 3600));
  }
  
  // 3. Si viene como número o texto decimal ("2.5")
  const num = parseFloat(s.replace(/[^0-9.-]/g, '')) || 0;
  return Math.abs(num);
}

// 🛠️ FIX 2: CACHÉ REAL DE APPS SCRIPT CON SOPORTE PARA REFRESH FORZADO
function _getValuesCached(ssId, sheetName, forceRefresh = false) {
  const cache = CacheService.getScriptCache();
  const key = _dataCacheKey(ssId, sheetName);
  
  if (!forceRefresh) {
    const cachedData = _readCachedSheet(cache, key);
    if (cachedData) return cachedData;
  } else {
    _removeCachedChunks(cache, key);
  }
  
  try {
    const ss = SpreadsheetApp.openById(ssId);
    const s = ss.getSheetByName(sheetName);
    if (!s) return [];
    const d = s.getDataRange().getValues();
    _writeCachedSheet(cache, key, d);
    return d;
  } catch (e) {
    const readError = new Error("Error al leer la hoja " + sheetName + ": " + (e && e.message ? e.message : String(e)));
    readError.code = "SHEETS_READ_ERROR";
    throw readError;
  }
}

function _invalidateCache(ssId, sheetName) {
  const cache = CacheService.getScriptCache();
  _removeCachedChunks(cache, _dataCacheKey(ssId, sheetName));
}

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function _digest(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(value))
    .map(function(byte) { return ("0" + (byte & 255).toString(16)).slice(-2); })
    .join("");
}

function _createSession(user, role) {
  _cleanupExpiredSessions();
  const token = Utilities.getUuid() + Utilities.getUuid();
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const session = { user: user, role: role, expiresAt: expiresAt };
  const key = "SESSION_" + _digest(token);
  PropertiesService.getScriptProperties().setProperty(key, JSON.stringify(session));
  CacheService.getScriptCache().put(key, JSON.stringify(session), 21600);
  return { token: token, expiresAt: expiresAt };
}

function _cleanupExpiredSessions() {
  const props = PropertiesService.getScriptProperties();
  const all = props.getProperties();
  Object.keys(all).forEach(function(key) {
    if (key.indexOf("SESSION_") !== 0) return;
    try {
      const session = JSON.parse(all[key]);
      if (!session.expiresAt || Date.now() >= session.expiresAt) props.deleteProperty(key);
    } catch (error) {
      props.deleteProperty(key);
    }
  });
}

function _getSession(token) {
  if (!token) return null;
  const key = "SESSION_" + _digest(token);
  const cache = CacheService.getScriptCache();
  const props = PropertiesService.getScriptProperties();
  const raw = cache.get(key) || props.getProperty(key);
  if (!raw) return null;
  try {
    const session = JSON.parse(raw);
    if (!session.expiresAt || Date.now() >= session.expiresAt) {
      cache.remove(key);
      props.deleteProperty(key);
      return null;
    }
    cache.put(key, raw, Math.min(21600, Math.max(60, Math.floor((session.expiresAt - Date.now()) / 1000))));
    return session;
  } catch (error) {
    return null;
  }
}

function _destroySession(token) {
  if (!token) return;
  const key = "SESSION_" + _digest(token);
  CacheService.getScriptCache().remove(key);
  PropertiesService.getScriptProperties().deleteProperty(key);
}

function _requireSession(req, adminOnly) {
  const session = _getSession(req && req.token);
  if (!session) {
    const authError = new Error("Tu sesión ha caducado. Vuelve a iniciar sesión.");
    authError.code = "AUTH_REQUIRED";
    throw authError;
  }
  if (adminOnly && session.role !== "Admin") {
    const permissionError = new Error("No tienes permiso para realizar esta acción.");
    permissionError.code = "FORBIDDEN";
    throw permissionError;
  }
  return session;
}

function _errorResponse(error) {
  return {
    status: "error",
    code: error && error.code ? error.code : "SERVER_ERROR",
    message: error && error.message ? error.message : String(error)
  };
}

function _getIdempotentResult(key) {
  if (!key) return null;
  try {
    const raw = CacheService.getScriptCache().get("IDEMP_" + _digest(key));
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function _setIdempotentResult(key, payload) {
  if (!key || !payload) return;
  try {
    CacheService.getScriptCache().put("IDEMP_" + _digest(key), JSON.stringify(payload), 21600);
  } catch (e) {}
}

function _dispatchAuthenticatedRead(action, p, session) {
  const params = p || {};
  const forceRefresh = params.refresh === "true" || params.refresh === true;
  if (session.role !== "Admin") params.targetUser = session.user;
  if (action === "getUsersList")      return getUsersList();
  if (action === "getVacationData")   return getVacationData(session.role === "Admin" && params.user ? params.user : session.user, forceRefresh);
  if (action === "getAdminData")      return getAdminData(forceRefresh);
  if (action === "getDashboardStats") return getDashboardStats(params, session);
  if (action === "getReportsHistory") return getReportsHistory(params);
  if (action === "getCitiesList")     return getCitiesList();
  if (action === "getFilterMetadata") return getFilterMetadata();
  if (action === "getMaterials")      return getMaterialsCatalog();
  if (action === "getMessages")       return getMessages({ targetUser: session.user });
  if (action === "getWeekly")         return _matrixGetWeekly(params, session);
  if (action === "getStoreInsightState") return getStoreInsightState(params, session);
  return { status: "error", message: "Accion [" + action + "] no encontrada" };
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  const action = (p.action || "").toString().trim();

  if (action === "calendarFeed" || action === "getCalendarFeed") {
    return _generateCalendarFeed(p);
  }
  let res;
  try {
    if (action === "getLoginUsers") {
      res = getLoginUsers();
    } else {
      res = { status: "error", code: "METHOD_NOT_ALLOWED", message: "Usa POST para acciones autenticadas." };
    }
  } catch (err) {
    res = _errorResponse(err);
  }
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    const action = (req && req.action || "").toString().trim();
    if (action === "getLoginUsers") {
      return ContentService.createTextOutput(JSON.stringify(getLoginUsers())).setMimeType(ContentService.MimeType.JSON);
    }
    if (action === "login") {
      return ContentService.createTextOutput(JSON.stringify(attemptLogin(req.user, req.pass))).setMimeType(ContentService.MimeType.JSON);
    }
    if (action === "logout") {
      _destroySession(req.token);
      return ContentService.createTextOutput(JSON.stringify({ status: "success" })).setMimeType(ContentService.MimeType.JSON);
    }
    const adminActions = ["getAdminData", "updateRequest", "modifyExtra", "modifyBase", "adminProcessSelection", "importSalesSnapshot", "saveStoreEquivalence", "syncSalesFromGoogleSheet"];
    const session = _requireSession(req, adminActions.indexOf(action) !== -1);
    const readActions = ["getUsersList", "getVacationData", "getAdminData", "getDashboardStats", "getReportsHistory", "getCitiesList", "getFilterMetadata", "getMaterials", "getMessages", "getWeekly", "getStoreInsightState"];
    let res = { status: "error", message: "Accion no encontrada" };
    if (readActions.indexOf(action) !== -1) {
      res = _dispatchAuthenticatedRead(action, req, session);
    } else if (action === "saveReport") {
      if (session.role !== "Admin") req.data.trainer = session.user;
      res = handleSaveReport(req.data, req.photos, req.requestId);
    } else if (action === "updateReport")    res = updateReport(req, session);
    else if (action === "deleteReport")      res = deleteReport(req, session);
    else if (action === "requestVacation") {
      req.user = session.user;
      res = handleRequestVacation(req);
    }
    else if (action === "updateRequest")   res = updateRequestStatus(req.id, req.status);
    else if (action === "modifyExtra")     res = modifyExtraDays(req.user, req.delta);
    else if (action === "modifyBase")      res = modifyBaseDays(req.user, req.delta);
    else if (action === "markMessageRead") res = handleMarkMessageRead(req, session);
    else if (action === "markAllMessagesRead") {
      req.user = session.user;
      res = handleMarkAllMessagesRead(req);
    }
    else if (action === "saveAssignment" || action === "saveMatrixAssignment") {
      if (session.role !== "Admin") req.user = session.user;
      req.modifiedBy = session.user;
      res = _matrixSaveAssignment(req, session);
    }
    else if (action === "transferAssignment") res = _matrixTransfer(req, session);
    else if (action === "adminProcessSelection") res = adminProcessSelection(req);
    else if (action === "importSalesSnapshot")   res = importSalesSnapshot(req, session);
    else if (action === "saveStoreEquivalence")  res = saveStoreEquivalence(req, session);
    else if (action === "upsertInsightCase")     res = upsertInsightCase(req, session);
    else if (action === "syncSalesFromGoogleSheet") res = syncSalesFromGoogleSheet(req, session);
    else if (action === "exportCustomPDF") {
      if (session.role !== "Admin") req.targetUser = session.user;
      res = generateCustomPDF(req);
    }
    return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
  } catch(err) { return ContentService.createTextOutput(JSON.stringify(_errorResponse(err))).setMimeType(ContentService.MimeType.JSON); }
}

function getMaterialsCatalog() {
  try {
    const rows = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.MATERIALES_SHEET_NAME);
    if (!rows || rows.length < 2) return { status: "success", data: [] };
    const headers = rows[0].map(function(value) { return String(value || "").trim().toLowerCase(); });
    const col = function(names) {
      for (let i = 0; i < names.length; i++) {
        const idx = headers.indexOf(names[i]);
        if (idx !== -1) return idx;
      }
      return -1;
    };
    const indexes = {
      categoryId: col(["categoria id", "category id", "id categoria"]),
      category: col(["categoria", "category"]),
      icon: col(["icono", "icon"]),
      subcategory: col(["subcategoria", "subcategory"]),
      name: col(["nombre", "material", "name"]),
      link: col(["enlace", "link", "url"]),
      newUntil: col(["nuevo hasta", "new until"])
    };
    if (indexes.category === -1 || indexes.name === -1 || indexes.link === -1) {
      return { status: "error", message: "La hoja MATERIALES necesita las columnas Categoria, Nombre y Enlace." };
    }
    const categoryMap = {};
    rows.slice(1).forEach(function(row) {
      const title = String(row[indexes.category] || "").trim();
      const name = String(row[indexes.name] || "").trim();
      const link = String(row[indexes.link] || "").trim();
      if (!title || !name || !/^https:\/\//i.test(link)) return;
      const id = indexes.categoryId >= 0 && row[indexes.categoryId]
        ? String(row[indexes.categoryId]).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-")
        : title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      if (!categoryMap[id]) categoryMap[id] = {
        id: id,
        title: title,
        icon: indexes.icon >= 0 && row[indexes.icon] ? String(row[indexes.icon]).trim() : "folder",
        subcategories: []
      };
      const subName = indexes.subcategory >= 0 && row[indexes.subcategory] ? String(row[indexes.subcategory]).trim() : "General";
      let sub = categoryMap[id].subcategories.filter(function(item) { return item.name === subName; })[0];
      if (!sub) {
        sub = { name: subName, items: [] };
        categoryMap[id].subcategories.push(sub);
      }
      let isNew = false;
      if (indexes.newUntil >= 0 && row[indexes.newUntil]) {
        const until = parseDateStable(row[indexes.newUntil]);
        isNew = Boolean(until && until.getTime() >= new Date().setHours(0, 0, 0, 0));
      }
      sub.items.push({ name: name, link: link, isNew: isNew });
    });
    return { status: "success", data: Object.keys(categoryMap).map(function(key) { return categoryMap[key]; }) };
  } catch (error) {
    return { status: "error", message: error.toString() };
  }
}

// --- ADMIN FEATURES ---
function getAdminData(forceRefresh = false) {
  try {
    try { _ensureVacationPeriodRollover(); } catch (rollErr) {}
    const activePeriodYear = _getCurrentVacationPeriodStartYear(new Date());
    const activeStartIso = activePeriodYear + "-02-01";
    const nextStartIso = (activePeriodYear + 1) + "-02-01";
    const dU = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.USUARIOS_SHEET_NAME, forceRefresh);
    const dE = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.DIAS_EXTRAS_SHEET_NAME, forceRefresh);
    const dF = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.FESTIVOS_SHEET_NAME, forceRefresh);
    const extraMap = {}; 
    for(let i=1; i<dE.length; i++) {
       if (!dE[i][0]) continue;
       const uKey = dE[i][0].toString().trim().toLowerCase();
       if(uKey) extraMap[uKey] = parseFloat(dE[i][1]) || 0;
    }

    const festivosByUser = {};
    const festivosSetByUser = {};
    for (let i = 1; i < dF.length; i++) {
      if (!dF[i][0]) continue;
      const uKey = dF[i][0].toString().trim().toLowerCase();
      if (!festivosByUser[uKey]) { festivosByUser[uKey] = []; festivosSetByUser[uKey] = new Set(); }
      for (let col = 3; col < dF[i].length; col++) {
        const dO = parseDateStable(dF[i][col]);
        if (dO) {
          const dStr = dO.getFullYear() + "-" + ("0" + (dO.getMonth() + 1)).slice(-2) + "-" + ("0" + dO.getDate()).slice(-2);
          festivosByUser[uKey].push(dStr);
          festivosSetByUser[uKey].add(dStr);
        }
      }
    }
    
    const dV = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.VACACIONES_SHEET_NAME, forceRefresh);
    const consumedMap = {}; 
    const seenDatesMap = {};
    for(let i=1; i<dV.length; i++) {
        if (!dV[i][1]) continue; 
        const u = dV[i][1].toString().trim().toLowerCase();
        if(dV[i][5] !== 'Rechazado') {
            if(!consumedMap[u]) consumedMap[u] = {base:0, extra:0};
            if(!seenDatesMap[u]) seenDatesMap[u] = {base: new Set(), extra: new Set()};
            
            const rangeStr = dV[i][2] ? dV[i][2].toString() : "";
            const storedCount = parseFloat(dV[i][6]) || 0;
            let count = storedCount;
            const isBase = dV[i][4] === 'Vacaciones';
            const userSeen = isBase ? seenDatesMap[u].base : seenDatesMap[u].extra;
            const userFestivos = festivosSetByUser[u] || new Set();
            
            const parsedDates = _parseVacationRangeDates(rangeStr);
            if (parsedDates.length > 0) {
                let newUniqueDays = 0;
                parsedDates.forEach(item => {
                    if (item.iso < activeStartIso || item.iso >= nextStartIso) return;
                    if (item.dow !== 0 && item.dow !== 6 && !userFestivos.has(item.iso) && !userSeen.has(item.iso)) {
                        userSeen.add(item.iso);
                        newUniqueDays++;
                    }
                });
                count = (storedCount > 0 && newUniqueDays > 0) ? Math.min(storedCount, newUniqueDays) : newUniqueDays;
            }
            
            if(isBase) consumedMap[u].base += count;
            else consumedMap[u].extra += count;
        }
    }

    const allUsers = dU.slice(1).map(r => {
        const u = r[0].toString().trim().toLowerCase();
        const cons = consumedMap[u] || {base:0, extra:0};
        const totalExtra = extraMap[u] || 0;
        const totalBase = parseFloat(r[6]) || 23; 
        return { 
          user: r[0], 
          name: r[1], 
          sede: r[2], 
          baseTotal: totalBase,
          baseAvail: Math.max(0, totalBase - cons.base), 
          extraTotal: totalExtra,
          extraAvail: Math.max(0, totalExtra - cons.extra)
        };
    });

    const pending = dV.slice(1).filter(r => r[5] === 'Pendiente').map(r => ({ id: r[7], date: r[0], user: r[1], fechas: r[2], month: r[3], type: r[4], count: r[6] }));
    const approved = dV.slice(1).filter(r => r[5] === 'Aprobado').map(r => ({ id: r[7], date: r[0], user: r[1], fechas: r[2], month: r[3], type: r[4], count: r[6] }));

    return { status: "success", allUsers: allUsers, pendingRequests: pending, approvedRequests: approved, festivosByUser: festivosByUser };
  } catch(e) { return { status: "error", message: e.toString() }; }
}

function getUsersList() {
  try {
    const d = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.USUARIOS_SHEET_NAME);
    const users = d.slice(1).map(r => ({ user: r[0], name: r[1] }));
    return { status: "success", data: users };
  } catch(e) { return { status: "error", message: e.toString() }; }
}

function getLoginUsers() {
  try {
    const d = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.USUARIOS_SHEET_NAME);
    const users = d.slice(1)
      .filter(function(row) { return String(row[0] || "").trim(); })
      .map(function(row) {
        const user = String(row[0] || "").trim();
        return { user: user, name: String(row[1] || user).trim() };
      })
      .sort(function(a, b) {
        return (a.name || a.user).localeCompare(b.name || b.user, "es", { sensitivity: "base" });
      });
    return { status: "success", data: users };
  } catch(e) { return { status: "error", message: e.toString() }; }
}

function updateRequestStatus(id, status) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const ss = SpreadsheetApp.openById(CONFIG.USUARIOS_SS_ID);
    const s = ss.getSheetByName(CONFIG.VACACIONES_SHEET_NAME);
    const d = s.getDataRange().getValues();
    for (let i = 1; i < d.length; i++) {
        if (d[i][7] === id) { 
            s.getRange(i + 1, 6).setValue(status);
            notifyUser(d[i][1], "Tu solicitud de " + (d[i][4]||"Vacaciones") + " (" + d[i][2] + ") ha sido " + (status === "Aprobado" ? "APROBADA ✅" : "RECHAZADA ❌") + ".");
            _invalidateCache(CONFIG.USUARIOS_SS_ID, CONFIG.VACACIONES_SHEET_NAME);
            return { status: "success" }; 
        }
    }
    return { status: "error", message: "ID no encontrado" };
  } catch(e) { return { status: "error", message: e.toString() }; } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}

function modifyBaseDays(user, delta) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const ss = SpreadsheetApp.openById(CONFIG.USUARIOS_SS_ID);
    let s = ss.getSheetByName(CONFIG.USUARIOS_SHEET_NAME);
    const d = s.getDataRange().getValues();
    for (let i = 1; i < d.length; i++) {
      if (d[i][0].toString().toLowerCase() === user.toLowerCase()) {
        const current = (parseFloat(d[i][6]) || 23);
        const newVal = Math.max(0, current + delta);
        s.getRange(i + 1, 7).setValue(newVal);
        if(newVal !== current) notifyUser(user, "Se han actualizado tus días de vacaciones.");
        _invalidateCache(CONFIG.USUARIOS_SS_ID, CONFIG.USUARIOS_SHEET_NAME);
        return { status: "success", newVal: newVal };
      }
    }
    return { status: "error", message: "Usuario no encontrado" };
  } catch(e) { return { status: "error", message: e.toString() }; } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}

function modifyExtraDays(user, delta) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const ss = SpreadsheetApp.openById(CONFIG.USUARIOS_SS_ID);
    let s = ss.getSheetByName(CONFIG.DIAS_EXTRAS_SHEET_NAME);
    if (!s) s = ss.insertSheet(CONFIG.DIAS_EXTRAS_SHEET_NAME);
    if (s.getLastRow() === 0) s.appendRow(["Usuario", "Días Extras"]);
    const d = s.getDataRange().getValues();
    const startIdx = _getExtraDaysStartIndex(d);
    for (let i = startIdx; i < d.length; i++) {
      if (d[i][0].toString().trim().toLowerCase() === user.trim().toLowerCase()) {
        const current = (parseFloat(d[i][1]) || 0);
        const newVal = Math.max(0, current + delta);
        s.getRange(i + 1, 2).setValue(newVal);
        notifyUser(user, "Se han actualizado tus días de vacaciones.");
        _invalidateCache(CONFIG.USUARIOS_SS_ID, CONFIG.DIAS_EXTRAS_SHEET_NAME);
        return { status: "success", newVal: newVal };
      }
    }
    s.appendRow([user, Math.max(0, delta)]);
    _invalidateCache(CONFIG.USUARIOS_SS_ID, CONFIG.DIAS_EXTRAS_SHEET_NAME);
    return { status: "success" };
  } catch(e) { return { status: "error", message: e.toString() }; } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}

// --- VACATION PERIOD ROLLOVER (FEB 1 -> JAN 31) ---
function _getCurrentVacationPeriodStartYear(refDate) {
  const d = refDate ? new Date(refDate) : new Date();
  return d.getMonth() >= 1 ? d.getFullYear() : d.getFullYear() - 1;
}

function _getExtraDaysStartIndex(dE) {
  if (!dE || dE.length === 0 || !dE[0]) return 1;
  const colA = String(dE[0][0] || "").trim().toLowerCase();
  const colB = String(dE[0][1] || "").trim();
  if (!colA || colA === "usuario" || colA === "user" || colA === "nombre" || colB === "" || isNaN(Number(colB))) {
    return 1;
  }
  return 0;
}

function _parseVacationRangeDates(rangeStr) {
  const dates = [];
  if (!rangeStr) return dates;
  const str = rangeStr.toString();
  const matches = str.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/g);
  if (!matches) return dates;
  const parseDate = function(s) {
    const parts = s.split("/");
    let y = parseInt(parts[2], 10);
    if (y < 100) y += 2000;
    return new Date(y, parseInt(parts[1], 10) - 1, parseInt(parts[0], 10), 12, 0, 0, 0);
  };
  const isRangeLabel = /\bal\b/i.test(str) && !/^D[ií]as:/i.test(str.trim());
  const seen = new Set();
  if (isRangeLabel && matches.length > 1) {
    const start = parseDate(matches[0]);
    const end = parseDate(matches[matches.length - 1]);
    const cur = new Date(start);
    let guard = 0;
    while (cur <= end && guard++ < 400) {
      const iso = cur.getFullYear() + "-" + ("0" + (cur.getMonth() + 1)).slice(-2) + "-" + ("0" + cur.getDate()).slice(-2);
      if (!seen.has(iso)) {
        seen.add(iso);
        dates.push({ iso: iso, dow: cur.getDay() });
      }
      cur.setDate(cur.getDate() + 1);
    }
  } else {
    matches.forEach(function(mStr) {
      const cur = parseDate(mStr);
      const iso = cur.getFullYear() + "-" + ("0" + (cur.getMonth() + 1)).slice(-2) + "-" + ("0" + cur.getDate()).slice(-2);
      if (!seen.has(iso)) {
        seen.add(iso);
        dates.push({ iso: iso, dow: cur.getDay() });
      }
    });
  }
  return dates;
}

function _formatIsoListAsVacationLabel(isoList) {
  const parts = isoList.map(function(iso) {
    const seg = iso.split("-");
    return seg[2] + "/" + seg[1] + "/" + seg[0];
  });
  return "Días: " + parts.join(", ");
}

function _buildFestivosMapByUser(dF) {
  const festivosByUser = {};
  if (!dF) return festivosByUser;
  for (let i = 1; i < dF.length; i++) {
    const uRaw = dF[i][0] ? dF[i][0].toString().trim().toLowerCase() : "";
    if (!uRaw) continue;
    const set = new Set();
    for (let col = 3; col < dF[i].length; col++) {
      const dO = parseDateStable(dF[i][col]);
      if (dO) {
        const dStr = dO.getFullYear() + "-" + ("0" + (dO.getMonth() + 1)).slice(-2) + "-" + ("0" + dO.getDate()).slice(-2);
        set.add(dStr);
      }
    }
    festivosByUser[uRaw] = set;
  }
  return festivosByUser;
}

function _initVacationRolloverStateIfNeeded() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty("VACATION_LAST_ROLLOVER_YEAR") === null) {
    const currentYear = _getCurrentVacationPeriodStartYear(new Date());
    props.setProperty("VACATION_LAST_ROLLOVER_YEAR", String(currentYear));
    return currentYear;
  }
  return parseInt(props.getProperty("VACATION_LAST_ROLLOVER_YEAR"), 10);
}

function _ensureVacationPeriodRollover(skipLock = false) {
  const currentPeriodYear = _getCurrentVacationPeriodStartYear(new Date());
  const props = PropertiesService.getScriptProperties();
  const rawLast = props.getProperty("VACATION_LAST_ROLLOVER_YEAR");
  const parsedLast = parseInt(rawLast, 10);
  if (rawLast !== null && !isNaN(parsedLast) && parsedLast >= currentPeriodYear) {
    return { status: "ok", periodYear: currentPeriodYear, rolledOver: false };
  }

  let lock = null;
  if (!skipLock) {
    lock = LockService.getScriptLock();
    lock.waitLock(15000);
  }
  try {
    const freshRaw = props.getProperty("VACATION_LAST_ROLLOVER_YEAR");
    if (freshRaw === null || freshRaw === "") {
      props.setProperty("VACATION_LAST_ROLLOVER_YEAR", String(currentPeriodYear));
      return { status: "initialized", periodYear: currentPeriodYear, rolledOver: false };
    }
    const freshLast = parseInt(freshRaw, 10);
    if (isNaN(freshLast)) {
      props.setProperty("VACATION_LAST_ROLLOVER_YEAR", String(currentPeriodYear));
      return { status: "initialized", periodYear: currentPeriodYear, rolledOver: false };
    }
    if (freshLast >= currentPeriodYear) {
      return { status: "ok", periodYear: currentPeriodYear, rolledOver: false };
    }
    let lastResult = null;
    for (let y = freshLast + 1; y <= currentPeriodYear; y++) {
      lastResult = runVacationPeriodRollover(y, false, true);
    }
    return { status: "ok", periodYear: currentPeriodYear, rolledOver: true, detail: lastResult };
  } finally {
    if (lock) lock.releaseLock();
  }
}

function runVacationPeriodRollover(targetPeriodStartYear, force = false, skipLock = false) {
  const targetYear = parseInt(targetPeriodStartYear, 10) || _getCurrentVacationPeriodStartYear(new Date());
  const prevYear = targetYear - 1;
  const cutoffIso = targetYear + "-02-01";
  const notifications = [];
  let lock = null;
  if (!skipLock) {
    lock = LockService.getScriptLock();
    lock.waitLock(15000);
  }
  let result = null;
  try {
    const props = PropertiesService.getScriptProperties();
    const lastYear = parseInt(props.getProperty("VACATION_LAST_ROLLOVER_YEAR"), 10);
    if (!force && !isNaN(lastYear) && lastYear >= targetYear) {
      return { status: "skipped", reason: "already_rolled_over", lastYear: lastYear };
    }

    const ss = SpreadsheetApp.openById(CONFIG.USUARIOS_SS_ID);
    const sU = ss.getSheetByName(CONFIG.USUARIOS_SHEET_NAME);
    let sE = ss.getSheetByName(CONFIG.DIAS_EXTRAS_SHEET_NAME);
    const sF = ss.getSheetByName(CONFIG.FESTIVOS_SHEET_NAME);
    let sV = ss.getSheetByName(CONFIG.VACACIONES_SHEET_NAME);

    const dU = sU ? sU.getDataRange().getValues() : [];
    const dE = sE ? sE.getDataRange().getValues() : [];
    const dF = sF ? sF.getDataRange().getValues() : [];
    const dV = sV ? sV.getDataRange().getValues() : [];

    const usersList = [];
    for (let i = 1; i < dU.length; i++) {
      const uName = dU[i][0] ? dU[i][0].toString().trim() : "";
      if (!uName) continue;
      usersList.push({
        key: uName.toLowerCase(),
        user: uName,
        baseTotal: parseFloat(dU[i][6]) || 23
      });
    }

    const extraMap = {};
    const extraStart = _getExtraDaysStartIndex(dE);
    for (let i = extraStart; i < dE.length; i++) {
      const uKey = dE[i][0] ? dE[i][0].toString().trim().toLowerCase() : "";
      if (!uKey || extraMap[uKey] !== undefined) continue;
      extraMap[uKey] = parseFloat(dE[i][1]) || 0;
    }

    const festivosByUser = _buildFestivosMapByUser(dF);
    const usedBase = {};
    const usedExtra = {};
    const seenBaseByUser = {};
    const seenExtraByUser = {};
    const vDefaultHeader = ["Fecha Solicitud", "Usuario", "Fechas", "Mes", "Tipo", "Estado", "Días", "ID"];
    const vHeader = (dV.length > 0 && dV[0] && dV[0].length >= 8) ? dV[0].slice(0, 8) : vDefaultHeader;
    const archiveRows = [];
    const keptRows = [];

    for (let i = 1; i < dV.length; i++) {
      const row = dV[i];
      if (!row || row.every(function(c) { return c === "" || c === null || c === undefined; })) continue;
      const paddedRow = vHeader.map(function(_, idx) { return row[idx] !== undefined ? row[idx] : ""; });
      const uRaw = paddedRow[1] ? paddedRow[1].toString().trim() : "";
      const uKey = uRaw.toLowerCase();
      const rangeStr = paddedRow[2] ? paddedRow[2].toString() : "";
      const type = paddedRow[4];
      const status = paddedRow[5];
      const storedCount = parseFloat(paddedRow[6]) || 0;
      const parsedDates = _parseVacationRangeDates(rangeStr);
      const beforeDates = parsedDates.filter(function(item) { return item.iso < cutoffIso; });
      const afterDates = parsedDates.filter(function(item) { return item.iso >= cutoffIso; });
      const userFestivos = festivosByUser[uKey] || new Set();

      if (uKey && status !== "Rechazado" && beforeDates.length > 0) {
        const isBase = type === "Vacaciones";
        const seenMap = isBase ? seenBaseByUser : seenExtraByUser;
        if (!seenMap[uKey]) seenMap[uKey] = new Set();
        let newUniqueBefore = 0;
        beforeDates.forEach(function(item) {
          if (item.dow !== 0 && item.dow !== 6 && !userFestivos.has(item.iso) && !seenMap[uKey].has(item.iso)) {
            seenMap[uKey].add(item.iso);
            newUniqueBefore++;
          }
        });
        const oldCount = afterDates.length === 0
          ? ((storedCount > 0 && newUniqueBefore > 0) ? Math.min(storedCount, newUniqueBefore) : newUniqueBefore)
          : newUniqueBefore;
        if (isBase) usedBase[uKey] = (usedBase[uKey] || 0) + oldCount;
        else usedExtra[uKey] = (usedExtra[uKey] || 0) + oldCount;
      }

      if (parsedDates.length > 0 && afterDates.length === 0) {
        archiveRows.push(paddedRow);
      } else if (parsedDates.length > 0 && beforeDates.length === 0) {
        keptRows.push(paddedRow);
      } else if (beforeDates.length > 0 && afterDates.length > 0) {
        const beforeWorkdays = beforeDates.filter(function(item) {
          return item.dow !== 0 && item.dow !== 6 && !userFestivos.has(item.iso);
        }).map(function(item) { return item.iso; });
        const afterWorkdays = afterDates.filter(function(item) {
          return item.dow !== 0 && item.dow !== 6 && !userFestivos.has(item.iso);
        }).map(function(item) { return item.iso; });
        const oldIsos = beforeWorkdays.length > 0 ? beforeWorkdays : beforeDates.map(function(item) { return item.iso; });
        const newIsos = afterWorkdays.length > 0 ? afterWorkdays : afterDates.map(function(item) { return item.iso; });
        const archRow = paddedRow.slice();
        archRow[2] = _formatIsoListAsVacationLabel(oldIsos);
        archRow[6] = beforeWorkdays.length;
        archiveRows.push(archRow);
        const keepRow = paddedRow.slice();
        keepRow[2] = _formatIsoListAsVacationLabel(newIsos);
        keepRow[6] = afterWorkdays.length;
        keptRows.push(keepRow);
      } else {
        const ts = parseDateStable(paddedRow[0]);
        if (ts) {
          const tsIso = ts.getFullYear() + "-" + ("0" + (ts.getMonth() + 1)).slice(-2) + "-" + ("0" + ts.getDate()).slice(-2);
          if (tsIso < cutoffIso) archiveRows.push(paddedRow);
          else keptRows.push(paddedRow);
        } else {
          keptRows.push(paddedRow);
        }
      }
    }

    const newExtraRows = [];
    const userSummary = [];
    usersList.forEach(function(u) {
      const baseAvail = Math.max(0, u.baseTotal - (usedBase[u.key] || 0));
      const extraAvail = Math.max(0, (extraMap[u.key] || 0) - (usedExtra[u.key] || 0));
      const newExtraTotal = Math.max(0, Math.round((baseAvail + extraAvail) * 100) / 100);
      newExtraRows.push([u.user, newExtraTotal]);
      userSummary.push({ user: u.user, availBase: baseAvail, availExtra: extraAvail, newExtra: newExtraTotal });
      if (newExtraTotal > 0) {
        notifications.push({
          user: u.user,
          text: "Cierre del período " + prevYear + "-" + targetYear + ": tus días pendientes (" + baseAvail + " de vacaciones + " + extraAvail + " extras) pasan a ser " + newExtraTotal + " Días Extras para el período " + targetYear + "-" + (targetYear + 1) + "."
        });
      }
    });

    if (archiveRows.length > 0) {
      const archiveSheetName = CONFIG.VACACIONES_SHEET_NAME + "_" + prevYear + "_" + targetYear;
      let sArch = ss.getSheetByName(archiveSheetName);
      if (!sArch) sArch = ss.insertSheet(archiveSheetName);
      if (sArch.getLastRow() === 0) sArch.appendRow(vHeader);
      const archStart = sArch.getLastRow() + 1;
      sArch.getRange(archStart, 1, archiveRows.length, vHeader.length).setValues(archiveRows);
    }

    if (sV) {
      sV.clearContents();
      const vAll = [vHeader].concat(keptRows);
      sV.getRange(1, 1, vAll.length, vHeader.length).setValues(vAll);
    }

    if (!sE) sE = ss.insertSheet(CONFIG.DIAS_EXTRAS_SHEET_NAME);
    sE.clearContents();
    const eAll = [["Usuario", "Días Extras"]].concat(newExtraRows);
    sE.getRange(1, 1, eAll.length, 2).setValues(eAll);

    SpreadsheetApp.flush();
    props.setProperty("VACATION_LAST_ROLLOVER_YEAR", String(targetYear));

    _invalidateCache(CONFIG.USUARIOS_SS_ID, CONFIG.DIAS_EXTRAS_SHEET_NAME);
    _invalidateCache(CONFIG.USUARIOS_SS_ID, CONFIG.VACACIONES_SHEET_NAME);
    _invalidateCache(CONFIG.USUARIOS_SS_ID, CONFIG.USUARIOS_SHEET_NAME);

    result = {
      status: "success",
      rolledPeriod: prevYear + "-" + targetYear,
      newPeriod: targetYear + "-" + (targetYear + 1),
      archivedCount: archiveRows.length,
      keptCount: keptRows.length,
      users: userSummary
    };
  } finally {
    if (lock) lock.releaseLock();
  }

  try {
    if (notifications.length > 0) {
      const baseTs = Date.now();
      const notifRows = notifications.map(function(item, idx) {
        return [baseTs + (idx * 10) + Math.floor(Math.random() * 10), new Date(), item.user, "System", item.text, "FALSE"];
      });
      _appendMessagesBatch(notifRows);
    }
    if (result && result.status === "success") {
      const carriedUsers = result.users.filter(function(u) { return u.newExtra > 0; }).length;
      notifyAdmins("Cierre automático de vacaciones " + result.rolledPeriod + " completado. " + carriedUsers + " usuarios con días traspasados a Días Extras y " + result.archivedCount + " solicitudes archivadas.");
    }
  } catch (notifErr) {}

  return result;
}

// --- CORE VACATION LOGIC ---
function getVacationData(user, forceRefresh = false, skipLock = false) {
  if (!user) return { status: "error", message: "Usuario no especificado" };
  try {
  try { _ensureVacationPeriodRollover(skipLock); } catch (rollErr) {}
  const activePeriodYear = _getCurrentVacationPeriodStartYear(new Date());
  const activeStartIso = activePeriodYear + "-02-01";
  const nextStartIso = (activePeriodYear + 1) + "-02-01";
  let festivos = [], userSede = "Genérica", baseTotal = 23;
  
  const dU = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.USUARIOS_SHEET_NAME, forceRefresh);
  for (let i = 1; i < dU.length; i++) {
    if (dU[i][0].toString().trim().toLowerCase() === user.trim().toLowerCase()) {
      baseTotal = parseFloat(dU[i][6]) || 23;
      break;
    }
  }

  const dF = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.FESTIVOS_SHEET_NAME, forceRefresh);
  for (let i = 1; i < dF.length; i++) {
    if (dF[i][0].toString().trim().toLowerCase() === user.trim().toLowerCase()) {
      userSede = (dF[i][2] || "Genérica").toString();
      for (let col = 3; col < dF[i].length; col++) {
        const dO = parseDateStable(dF[i][col]);
        if (dO) {
          const dStr = dO.getFullYear() + "-" + ("0" + (dO.getMonth() + 1)).slice(-2) + "-" + ("0" + dO.getDate()).slice(-2);
          festivos.push(dStr);
        }
      }
      break;
    }
  }

  let extra = 0;
  const dE = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.DIAS_EXTRAS_SHEET_NAME, forceRefresh);
  const extraStart = _getExtraDaysStartIndex(dE);
  for (let i = extraStart; i < dE.length; i++) {
    if (dE[i][0].toString().trim().toLowerCase() === user.trim().toLowerCase()) {
      extra = parseFloat(dE[i][1]) || 0;
      break;
    }
  }

  let uB = 0, uE = 0, history = [];
  const festivosSet = new Set(festivos);
  const seenBase = new Set();
  const seenExtra = new Set();
  const dV = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.VACACIONES_SHEET_NAME, forceRefresh);
  for (let i = 1; i < dV.length; i++) {
    if (!dV[i][1]) continue;
    const rowUser = dV[i][1].toString().trim().toLowerCase();
    if (rowUser === user.trim().toLowerCase()) {
      const status = dV[i][5], storedCount = parseFloat(dV[i][6]) || 0, type = dV[i][4];
      let count = storedCount;
      const rangeStr = dV[i][2] ? dV[i][2].toString() : "";
      const parsedDates = _parseVacationRangeDates(rangeStr);
      const periodDates = parsedDates.filter(function(item) {
        return item.iso >= activeStartIso && item.iso < nextStartIso;
      });
      if (parsedDates.length > 0 && periodDates.length === 0) continue;
      if (status !== "Rechazado") {
        const isBase = type === "Vacaciones";
        const seenSet = isBase ? seenBase : seenExtra;
        if (periodDates.length > 0) {
          let newUniqueDays = 0;
          periodDates.forEach(function(item) {
            if (item.dow !== 0 && item.dow !== 6 && !festivosSet.has(item.iso) && !seenSet.has(item.iso)) {
              seenSet.add(item.iso);
              newUniqueDays++;
            }
          });
          count = (storedCount > 0 && newUniqueDays > 0) ? Math.min(storedCount, newUniqueDays) : newUniqueDays;
        }
        if (isBase) uB += count; else uE += count;
      }
      history.push({ id: dV[i][7], user: rowUser, date: dV[i][0], fechas: dV[i][2], month: dV[i][3], type: type, status: status, count: count });
    }
  }
  const occupiedDates = Array.from(new Set([...seenBase, ...seenExtra])).sort();
  return { status: "success", stats: { baseTotal: baseTotal, extraTotal: extra, usedBase: uB, usedExtra: uE, sede: userSede }, festivos: festivos, occupiedDates: occupiedDates, history: history };
  } catch (e) {
    return _errorResponse(e);
  }
}

function handleRequestVacation(req) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    if (!req.user || !Array.isArray(req.dates) || req.dates.length < 1 || req.dates.length > 60) {
      return { status: "error", message: "La solicitud no contiene un rango de fechas válido." };
    }
    if (["Vacaciones", "Dias Extras"].indexOf(req.type) === -1) {
      return { status: "error", message: "Tipo de solicitud no válido." };
    }
    const uniqueDates = Array.from(new Set(req.dates.map(function(value) { return String(value || "").trim(); }))).sort();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const vacationData = getVacationData(req.user, true, true);
    if (vacationData.status !== "success") return vacationData;
    const holidays = vacationData.festivos || [];
    const occupiedSet = new Set(vacationData.occupiedDates || []);
    for (let i = 0; i < uniqueDates.length; i++) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(uniqueDates[i])) return { status: "error", message: "Fecha no válida." };
      const date = parseDateStable(uniqueDates[i]);
      if (!date || date <= today || date.getDay() === 0 || date.getDay() === 6 || holidays.indexOf(uniqueDates[i]) !== -1) {
        return { status: "error", message: "La solicitud contiene días pasados, festivos o fines de semana." };
      }
      if (occupiedSet.has(uniqueDates[i])) {
        return { status: "error", message: "Ya existe una solicitud pendiente o aprobada para el día " + formatDateS(uniqueDates[i]) + "." };
      }
    }
    const available = req.type === "Vacaciones"
      ? vacationData.stats.baseTotal - vacationData.stats.usedBase
      : vacationData.stats.extraTotal - vacationData.stats.usedExtra;
    if (uniqueDates.length > available) {
      return { status: "error", message: "Saldo insuficiente para solicitar " + uniqueDates.length + " días." };
    }
    req.dates = uniqueDates;
    const ss = SpreadsheetApp.openById(CONFIG.USUARIOS_SS_ID);
    let sV = ss.getSheetByName(CONFIG.VACACIONES_SHEET_NAME) || ss.insertSheet(CONFIG.VACACIONES_SHEET_NAME);
    const groups = {};
    req.dates.forEach(dStr => {
      const d = parseDateStable(dStr) || new Date(dStr);
      const mLabel = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"][d.getMonth()] + " " + d.getFullYear();
      if (!groups[mLabel]) groups[mLabel] = []; groups[mLabel].push(dStr);
    });
    const holidaySet = new Set(holidays);
    const isContiguousWorkdays = function(sortedDates) {
      if (sortedDates.length <= 1) return false;
      const set = new Set(sortedDates);
      const cur = parseDateStable(sortedDates[0]);
      const end = parseDateStable(sortedDates[sortedDates.length - 1]);
      while (cur <= end) {
        const dow = cur.getDay();
        const iso = cur.getFullYear() + "-" + ("0" + (cur.getMonth() + 1)).slice(-2) + "-" + ("0" + cur.getDate()).slice(-2);
        if (dow !== 0 && dow !== 6 && !holidaySet.has(iso) && !set.has(iso)) return false;
        cur.setDate(cur.getDate() + 1);
      }
      return true;
    };
    for (let m in groups) {
      const s = groups[m].sort();
      let label = "";
      if (s.length === 1) {
        label = "Día " + formatDateS(s[0]);
      } else if (isContiguousWorkdays(s)) {
        label = "Del " + formatDateS(s[0]) + " al " + formatDateS(s[s.length - 1]);
      } else {
        label = "Días: " + s.map(formatDateS).join(", ");
      }
      const uniqueId = "REQ_" + Date.now() + "_" + Math.floor(Math.random() * 1000);
      sV.appendRow([ new Date(), req.user, label, m, req.type, "Pendiente", s.length, uniqueId ]);
      notifyAdmins("Nueva solicitud de " + req.user + " (" + req.type + "): " + label, req.user);
    }
    _invalidateCache(CONFIG.USUARIOS_SS_ID, CONFIG.VACACIONES_SHEET_NAME);
    return { status: "success" };
  } catch(e) { return { status: "error", message: e.toString() }; } finally { lock.releaseLock(); }
}

function formatDateS(iso) { 
    if (!iso) return "";
    const p = iso.toString().split("-").map(Number);
    return Utilities.formatDate(new Date(p[0], p[1]-1, p[2]), Session.getScriptTimeZone(), "dd/MM/yy"); 
}

// --- DASHBOARD / LOGIN ---
function _hashPassword(password, salt, rounds) {
  let value = String(password || "") + ":" + String(salt || "");
  for (let i = 0; i < rounds; i++) value = _digest(value + ":" + salt);
  return value;
}

function _verifyPassword(stored, supplied) {
  const value = String(stored || "");
  if (value.indexOf("sha256$") !== 0) return value === String(supplied || "").trim();
  const parts = value.split("$");
  const rounds = parseInt(parts[1], 10) || 800;
  return _hashPassword(supplied, parts[2], rounds) === parts[3];
}

function attemptLogin(u, p) {
  try {
    const d = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.USUARIOS_SHEET_NAME);
    const up = (p || "").toString().trim();
    const normalizedUser = (u || "").toString().trim().toLowerCase();
    for (let i = 1; i < d.length; i++) {
      const storedPassword = (d[i][3] || "").toString().trim();
      if ((d[i][0] || "").toString().trim().toLowerCase() === normalizedUser && _verifyPassword(storedPassword, up)) {
        const isAdmin = _isAdminUser(d[i][0]);
        if (storedPassword.indexOf("sha256$") !== 0) {
          const rounds = 800;
          const salt = Utilities.getUuid().replace(/-/g, "");
          const upgraded = "sha256$" + rounds + "$" + salt + "$" + _hashPassword(up, salt, rounds);
          SpreadsheetApp.openById(CONFIG.USUARIOS_SS_ID).getSheetByName(CONFIG.USUARIOS_SHEET_NAME).getRange(i + 1, 4).setValue(upgraded);
          _invalidateCache(CONFIG.USUARIOS_SS_ID, CONFIG.USUARIOS_SHEET_NAME);
        }
        const role = isAdmin ? "Admin" : "User";
        const auth = _createSession(d[i][0], role);
        return {
          status: "success",
          user: d[i][0],
          name: d[i][1],
          sede: d[i][2],
          role: role,
          token: auth.token,
          expiresAt: auth.expiresAt
        };
      }
    }
    return { status: "error", message: "Credenciales incorrectas" };
  } catch (e) {
    return _errorResponse(e);
  }
}

function _reportNormalize(value) {
  return String(value == null ? '' : value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function _reportDevices(value) {
  if (Array.isArray(value)) return value.map(function(v) { return _reportNormalize(v && v.modelo ? v.modelo : v); }).filter(Boolean);
  const text = String(value || '').trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return _reportDevices(parsed);
  } catch (error) {}
  return text.split(/[,;\n]+/).map(_reportNormalize).filter(Boolean);
}

function _reportDeviceMatches(target, fields) {
  const name = _reportNormalize(target);
  if (!name || name === 'todos') return true;
  return fields.some(function(field) {
    return _reportDevices(field).indexOf(name) !== -1;
  });
}

function _reportISO(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const year = d.getUTCFullYear();
  const week = Math.ceil((((d - new Date(Date.UTC(year, 0, 1))) / 86400000) + 1) / 7);
  return { year: year, week: week, key: year + '-W' + String(week).padStart(2, '0') };
}

function _isoWeekMonday(isoYear, isoWeek) {
  const jan4 = new Date(Date.UTC(isoYear, 0, 4, 12, 0, 0));
  const dow = jan4.getUTCDay() || 7;
  const week1Mon = new Date(jan4.getTime() - ((dow - 1) * 86400000));
  return new Date(week1Mon.getTime() + ((isoWeek - 1) * 7 * 86400000));
}

function getDashboardStats(p, session) {
  try {
  const force = p.refresh === 'true' || p.refresh === true;
  const now = new Date();
  const d = _getValuesCached(CONFIG.REPORTES_SS_ID, CONFIG.REPORTES_SHEET_NAME, force);
  
  const ss = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
  const sRef = ss.getSheetByName(CONFIG.REPORTES_SHEET_NAME);
  const colMap = _getColMap(sRef);
  
  const isStandardUser = session && session.role !== "Admin";
  const mNames = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
  // Seguridad: el usuario estándar solo puede consultar sus propios datos
  const target = (isStandardUser ? session.user : (p.targetUser || "Total")).toString().trim();
  const targetWeeksStr = (p.weeks !== undefined && p.weeks !== null ? p.weeks : (p.week !== undefined && p.week !== null ? p.week : "")).toString().trim();
  const targetMonth = (p.month || "Todos").toString().trim();
  const targetYear = (p.year || "Todos").toString().trim();
  const targetDevice = (p.device || "todos").toString().trim().toLowerCase();
  const targetMethodology = (p.methodology || "Todos").toString().trim().toLowerCase();
  const targetContent = (p.content || "Todos").toString().trim().toLowerCase();

  // 1️⃣ Leer Rango de Fechas
  const startDateStr = (p.startDate || "").toString().trim();
  const endDateStr = (p.endDate || "").toString().trim();
  let startD = startDateStr ? parseDateStable(startDateStr) : null;
  let endD = endDateStr ? parseDateStable(endDateStr) : null;
  if (startD) startD.setHours(0, 0, 0, 0);
  if (endD) endD.setHours(23, 59, 59, 999);
  const isRange = Boolean(startD || endD);

  let selectedWeeks = [];
  if (targetWeeksStr && targetWeeksStr !== "todos" && targetWeeksStr !== "Todos") {
    const matches = targetWeeksStr.match(/\d+/g);
    if (matches) selectedWeeks = matches.map(Number);
  }

  // 2️⃣ Soporte para Múltiples Meses (Ej: "Mayo,Junio")
  let selectedMonths = [];
  if (targetMonth.toLowerCase() !== "todos" && targetMonth !== "") {
      selectedMonths = targetMonth.split(',').map(m => m.trim());
  }

  let selectedMethodologies = [];
  if (targetMethodology !== "todos" && targetMethodology !== "") {
      selectedMethodologies = targetMethodology.split(',').map(m => m.trim());
  }
  let selectedContents = [];
  if (targetContent !== "todos" && targetContent !== "") {
      selectedContents = targetContent.split(',').map(m => m.trim());
  }

  let tS=0, tA=0, tH=0, count=0; 
  let mS={}; 
  let monthlyWS = {}; 
  let statsByAccount = {}; 
  let statsByTrainer = {};
  let availableWeeks = new Set();

  const targetYearNum = (targetYear.toLowerCase() !== "todos" && targetYear !== "") ? parseInt(targetYear, 10) : null;
  const isWeekMode = !isRange && selectedMonths.length === 0 && selectedWeeks.length > 0;
  let trendWeekKeys = null;

  if (isRange && startD && endD) {
    const diffDays = (endD.getTime() - startD.getTime()) / 86400000;
    if (diffDays >= 0 && diffDays <= 180) {
      const startIso = _reportISO(startD);
      const cursor = _isoWeekMonday(startIso.year, startIso.week);
      const endMs = endD.getTime();
      const isoEntries = [];
      while (cursor.getTime() <= endMs) {
        isoEntries.push(_reportISO(cursor));
        cursor.setDate(cursor.getDate() + 7);
      }
      const spansYears = startD.getFullYear() !== endD.getFullYear() || new Set(isoEntries.map(function(e) { return e.year; })).size > 1;
      isoEntries.forEach(function(entry) {
        if (!monthlyWS[entry.key]) {
          monthlyWS[entry.key] = {
            label: spansYears ? ("Sem " + entry.week + " (" + entry.year + ")") : ("Sem " + entry.week),
            sesiones: 0,
            alumnos: 0
          };
        }
      });
    }
  } else if (isWeekMode && targetYearNum) {
    trendWeekKeys = new Set();
    const isoEntries = [];
    if (selectedWeeks.length === 1) {
      const targetMonday = _isoWeekMonday(targetYearNum, selectedWeeks[0]);
      for (let offset = -4; offset <= 0; offset++) {
        isoEntries.push(_reportISO(new Date(targetMonday.getTime() + (offset * 7 * 86400000))));
      }
    } else {
      selectedWeeks.slice().sort(function(a, b) { return a - b; }).forEach(function(wNum) {
        isoEntries.push(_reportISO(_isoWeekMonday(targetYearNum, wNum)));
      });
    }
    const spansYears = new Set(isoEntries.map(function(e) { return e.year; })).size > 1;
    isoEntries.forEach(function(entry) {
      trendWeekKeys.add(entry.key);
      if (!monthlyWS[entry.key]) {
        monthlyWS[entry.key] = {
          label: spansYears ? ("Sem " + entry.week + " (" + entry.year + ")") : ("Sem " + entry.week),
          sesiones: 0,
          alumnos: 0
        };
      }
    });
  } else if (!isRange && selectedMonths.length > 0 && (selectedWeeks.length > 0 || selectedMonths.length <= 3) && targetYearNum) {
    // Rellenar con 0 únicamente las semanas del mes/meses que cumplen el filtro de semanas
    const monthIsoMap = {};
    const monthIsoEntries = [];
    selectedMonths.forEach(function(mName) {
      const mIdx = mNames.indexOf(mName);
      if (mIdx !== -1) {
        const cursor = new Date(targetYearNum, mIdx, 1, 12, 0, 0);
        const lastDay = new Date(targetYearNum, mIdx + 1, 0, 12, 0, 0).getDate();
        for (let day = 1; day <= lastDay; day++) {
          cursor.setDate(day);
          const iso = _reportISO(cursor);
          if (selectedWeeks.length > 0 && !selectedWeeks.includes(iso.week)) continue;
          if (!monthIsoMap[iso.key]) {
            monthIsoMap[iso.key] = true;
            monthIsoEntries.push(iso);
          }
        }
      }
    });
    const spansYears = new Set(monthIsoEntries.map(function(e) { return e.year; })).size > 1;
    monthIsoEntries.forEach(function(entry) {
      if (!monthlyWS[entry.key]) {
        monthlyWS[entry.key] = {
          label: spansYears ? ("Sem " + entry.week + " (" + entry.year + ")") : ("Sem " + entry.week),
          sesiones: 0,
          alumnos: 0
        };
      }
    });
  }

  for (var i=1; i<d.length; i++) {
    var fVal = colMap.FECHA !== undefined ? d[i][colMap.FECHA] : d[i][2];
    var tVal = colMap.TRAINER !== undefined ? d[i][colMap.TRAINER] : d[i][1];
    if (!fVal || !tVal) continue; 

    var dO = parseDateStable(fVal); if (!dO) continue;
    var rowYear = dO.getFullYear();
    var rowMonth = dO.getMonth();
    var rowIso = _reportISO(dO);
    var rowWeek = rowIso.week;

    if (targetDevice !== "todos") {
        const mobiles = colMap.DISP_MOVIL !== undefined ? d[i][colMap.DISP_MOVIL] : d[i][11];
        const eco = colMap.DISP_ECO !== undefined ? d[i][colMap.DISP_ECO] : d[i][12];
        if (!_reportDeviceMatches(targetDevice, [mobiles, eco])) continue;
    }
    
    if (selectedMethodologies.length > 0 && !selectedMethodologies.includes("todos")) {
        const rowMethodology = (colMap.METODOLOGIA !== undefined ? d[i][colMap.METODOLOGIA] : "").toString().trim().toLowerCase();
        let match = false;
        for (let j = 0; j < selectedMethodologies.length; j++) {
            if (rowMethodology === selectedMethodologies[j] || (selectedMethodologies[j] === "reunión interna" && rowMethodology.indexOf("reuni") !== -1)) {
                match = true;
                break;
            }
        }
        if (!match) continue;
    }

    if (selectedContents.length > 0 && !selectedContents.includes("todos")) {
        const rowContent = (colMap.CONTENIDOS !== undefined ? d[i][colMap.CONTENIDOS] : "").toString().trim().toLowerCase();
        let match = false;
        for (let j = 0; j < selectedContents.length; j++) {
            if (rowContent === selectedContents[j]) {
                match = true;
                break;
            }
        }
        if (!match) continue;
    }

    let inSelectedWeek = false;
    let inChart = false;
    if (isRange) {
      if ((startD && dO.getTime() < startD.getTime()) || (endD && dO.getTime() > endD.getTime())) continue;
      availableWeeks.add(rowWeek);
      inSelectedWeek = true;
      inChart = true;
    } else if (isWeekMode) {
      const inKpiYear = !targetYearNum || rowIso.year === targetYearNum;
      if (inKpiYear) availableWeeks.add(rowWeek);
      inSelectedWeek = inKpiYear && selectedWeeks.includes(rowWeek);
      inChart = trendWeekKeys ? trendWeekKeys.has(rowIso.key) : inSelectedWeek;
      if (!inSelectedWeek && !inChart) continue;
    } else {
      if (targetYearNum && rowYear !== targetYearNum) continue;
      if (selectedMonths.length > 0 && !selectedMonths.includes(mNames[rowMonth])) continue;
      availableWeeks.add(rowWeek);
      inSelectedWeek = selectedWeeks.length === 0 || selectedWeeks.includes(rowWeek);
      inChart = inSelectedWeek;
    }

    const rowTrainer = (d[i][colMap.TRAINER]||d[i][1]||"").toString().trim().toLowerCase();
    const targetLower = target.toLowerCase();
    const matchesUser = (target === "Total" || rowTrainer === targetLower);
    
    var sVal = colMap.SESIONES !== undefined ? d[i][colMap.SESIONES] : d[i][6];
    var aVal = colMap.ALUMNOS !== undefined ? d[i][colMap.ALUMNOS] : d[i][8];
    var hVal = colMap.HORAS !== undefined ? d[i][colMap.HORAS] : d[i][9];
    var ses=parseFloat(sVal)||0, alu=parseFloat(aVal)||0, hor=_parseDur(hVal);
    var trainer = (d[i][colMap.TRAINER]||d[i][1]||"Desconocido").toString().trim();
    var cuenta = (d[i][colMap.CUENTA]||"Otros").toString().trim();

    if (inSelectedWeek && matchesUser) {
      tS+=ses; tA+=alu; tH+=hor; count++;
      var met=(colMap.METODOLOGIA !== undefined ? d[i][colMap.METODOLOGIA] : (d[i][3]||"Otros")).toString().trim(); 
      mS[met]=(mS[met]||0)+hor;
      if(!statsByAccount[cuenta]) statsByAccount[cuenta] = { sesiones:0, alumnos:0 };
      statsByAccount[cuenta].sesiones += ses; statsByAccount[cuenta].alumnos += alu;
      if(!statsByTrainer[trainer]) statsByTrainer[trainer] = { sesiones:0, alumnos:0 };
      statsByTrainer[trainer].sesiones += ses; statsByTrainer[trainer].alumnos += alu;
    }

    // Acumular para el gráfico de barras semanal (separando por año ISO)
    if (matchesUser && inChart) {
      const showYear = !targetYearNum && !(isRange && startD && endD && startD.getFullYear() === endD.getFullYear());
      const lbl = showYear ? ("Sem " + rowIso.week + " (" + rowIso.year + ")") : ("Sem " + rowIso.week);
      if(!monthlyWS[rowIso.key]) monthlyWS[rowIso.key] = { label: lbl, sesiones:0, alumnos:0 };
      monthlyWS[rowIso.key].sesiones += ses; monthlyWS[rowIso.key].alumnos += alu;
    }
  }
  
  var sW = Object.keys(monthlyWS).sort();
  return { 
    status:"success", totalSesiones:tS, totalAlumnos:tA, totalHoras:tH.toFixed(1), 
    currentWeekData:{count:count, week: selectedWeeks.join(',')}, 
    chartLabels:sW.length > 0 ? sW.map(k=>monthlyWS[k].label) : ["Sin Datos"], 
    chartSesiones:sW.length > 0 ? sW.map(k=>monthlyWS[k].sesiones) : [0], 
    chartAlumnos:sW.length > 0 ? sW.map(k=>monthlyWS[k].alumnos) : [0], 
    pieLabels:Object.keys(mS), pieData:Object.values(mS),
    adminStats: { byAccount: statsByAccount, byTrainer: statsByTrainer },
    availableWeeks: Array.from(availableWeeks).sort((a,b) => a-b)
  };
  } catch (e) {
    return _errorResponse(e);
  }
}

function getReportsHistory(p) {
  try {
    const force = p.refresh === 'true' || p.refresh === true;
    const target = (p.targetUser || "").toString().trim();
    const limit = Math.min(Math.max(parseInt(p.limit, 10) || 100, 1), 500);
    const weekFilter = p.week ? parseInt(p.week) : null;
    const monthFilter = (p.month || "").toString().trim();
    const yearFilter = (p.year || "").toString().trim();
    const accountFilter = (p.account || "").toString().trim();
    const deviceFilter = (p.device || "").toString().trim().toLowerCase();
    const methodologyFilter = (p.methodology || "").toString().trim();
    const methodologyFilters = methodologyFilter.split(',').map(function(value) {
      return value.trim().toLowerCase();
    }).filter(Boolean);
    const contentFilters = (p.content || "").toString().split(',').map(function(value) {
      return value.trim().toLowerCase();
    }).filter(Boolean);
    const startDate = p.startDate ? parseDateStable(p.startDate) : null;
    const endDate = p.endDate ? parseDateStable(p.endDate) : null;
    if (startDate) startDate.setHours(0, 0, 0, 0);
    if (endDate) endDate.setHours(23, 59, 59, 999);
    const query = (p.q || "").toString().trim().toLowerCase();
    
    const d = _getValuesCached(CONFIG.REPORTES_SS_ID, CONFIG.REPORTES_SHEET_NAME, force);
    const ss = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
    const sRef = ss.getSheetByName(CONFIG.REPORTES_SHEET_NAME);
    const colMap = _getColMap(sRef);

    const result = [];
    const mNames = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
    const availableFilters = { years: new Set(), weeks: new Set(), months: new Set(), accounts: new Set(), methods: new Set(), devices: new Set() };

    const targetLower = target.toLowerCase();

    for (var j=1; j<d.length; j++) {
        var tVal = colMap.TRAINER !== undefined ? d[j][colMap.TRAINER] : d[j][1];
        var fVal = colMap.FECHA !== undefined ? d[j][colMap.FECHA] : d[j][2];
        if (!fVal || !tVal) continue;

        const rowTrainer = tVal.toString().trim().toLowerCase();
        const matchesUser = (target === "Total" || !target || rowTrainer === targetLower);
        
        if (matchesUser) {
            const dO = parseDateStable(fVal);
            if (dO) {
                const rowYear = dO.getFullYear().toString();
                const rowMonth = mNames[dO.getMonth()];
                const rowWeek = getWeekNumber(dO);
                availableFilters.years.add(rowYear);
                availableFilters.accounts.add((d[j][colMap.CUENTA]||"Otros").toString().trim());
                availableFilters.methods.add((d[j][colMap.METODOLOGIA]||"Otros").toString().trim());
                if (monthFilter === "Todos" || rowMonth === monthFilter) availableFilters.weeks.add(rowWeek);
                if (weekFilter === null || rowWeek == weekFilter) availableFilters.months.add(rowMonth);
                const devs = ((d[j][colMap.DISP_MOVIL]||"") + ", " + (d[j][colMap.DISP_ECO]||"")).split(",");
                devs.forEach(dev => {
                    const clean = dev.trim();
                    if(clean && clean !== "-" && clean !== "0") availableFilters.devices.add(clean);
                });
            }
        }
    }

  
    for (let i = d.length - 1; i >= 1; i--) {
      var tVal = colMap.TRAINER !== undefined ? d[i][colMap.TRAINER] : d[i][1];
      var fVal = colMap.FECHA !== undefined ? d[i][colMap.FECHA] : d[i][2];
      if (!fVal || !tVal) continue;

      const rowTrainer = tVal.toString().trim().toLowerCase();
      const matchesUser = (target === "Total" || !target || rowTrainer === targetLower);
      
      if (!matchesUser) continue;
      const dO = parseDateStable(fVal);
      if (!dO) continue;
      
      if (startDate && dO.getTime() < startDate.getTime()) continue;
      if (endDate && dO.getTime() > endDate.getTime()) continue;
      if (yearFilter && yearFilter.toLowerCase() !== "todos" && dO.getFullYear().toString() !== yearFilter) continue;
      if (weekFilter && weekFilter !== "Todos" && getWeekNumber(dO) != weekFilter) continue;
      if (monthFilter && monthFilter !== "Todos" && mNames[dO.getMonth()] !== monthFilter) continue;
      if (accountFilter && accountFilter !== "Todos" && (d[i][colMap.CUENTA]||"").toString().trim() !== accountFilter) continue;
      if (methodologyFilters.length > 0 && methodologyFilters.indexOf("todos") === -1) {
        const rowMethodology = (d[i][colMap.METODOLOGIA] || "").toString().trim().toLowerCase();
        if (methodologyFilters.indexOf(rowMethodology) === -1) continue;
      }
      if (contentFilters.length > 0 && contentFilters.indexOf("todos") === -1) {
        const rowContent = (d[i][colMap.CONTENIDOS] || "").toString().trim().toLowerCase();
        if (contentFilters.indexOf(rowContent) === -1) continue;
      }
      
      if (deviceFilter && deviceFilter !== "todos") {
        const mobiles = colMap.DISP_MOVIL !== undefined ? d[i][colMap.DISP_MOVIL] : d[i][11];
        const eco = colMap.DISP_ECO !== undefined ? d[i][colMap.DISP_ECO] : d[i][12];
        if (!_reportDeviceMatches(deviceFilter, [mobiles, eco])) continue;
      }

      if (query) {
        const rowStr = [Utilities.formatDate(dO, Session.getScriptTimeZone(), "dd/MM/yyyy"), d[i][colMap.CUENTA], d[i][colMap.TIENDAS], d[i][colMap.DISP_MOVIL], d[i][colMap.DISP_ECO]].join(" ").toLowerCase();
        if (rowStr.indexOf(query) === -1) continue;
      }
      
      const dVal = d[i][0];
      let rowTimestamp = 0;
      if (dVal) {
          const parsed = (dVal instanceof Date) ? dVal : new Date(dVal);
          rowTimestamp = isNaN(parsed.getTime()) ? 0 : parsed.getTime();
      }
      const uniqueId = "RID_" + rowTimestamp + "_" + i;

      result.push({
        rowIdx: i + 1,
        id: uniqueId,
        timestamp: d[i][0], 
        trainer: (d[i][colMap.TRAINER] || d[i][1] || "").toString(), 
        fecha: (() => {
          let val = d[i][colMap.FECHA];
          if (!val) return "";
          let dO2 = (val instanceof Date) ? val : parseDateStable(val);
          if (!dO2) return val.toString();
          return dO2.getFullYear() + "-" + ("0" + (dO2.getMonth() + 1)).slice(-2) + "-" + ("0" + dO2.getDate()).slice(-2);
        })(),
        cuenta: (d[i][colMap.CUENTA] || "").toString(), 
        distribuidor: (d[i][colMap.DISTRIBUIDOR] || d[i][4] || "").toString(), 
        metodologia: (d[i][colMap.METODOLOGIA] || "").toString(),
        sesiones: d[i][colMap.SESIONES], 
        alumnos: d[i][colMap.ALUMNOS], 
        provincia: (d[i][colMap.PROVINCIA] || d[i][8] || "").toString(), 
        duracion: d[i][colMap.HORAS], 
        tiendas: d[i][colMap.TIENDAS], 
        perfil: (d[i][colMap.PERFIL] || "").toString(), 
        ciudad: (d[i][colMap.CIUDAD] || "").toString(), 
        contenidos: (d[i][colMap.CONTENIDOS] || "").toString(), 
        dispositivos: (d[i][colMap.DISP_MOVIL] || "").toString(), 
        dispositivos_no_movil: (d[i][colMap.DISP_ECO] || "").toString(), 
        comentarios: (d[i][colMap.COMENTARIOS] || "").toString(),
        photoLinks: (d[i][colMap.FOTOS] || "").toString()
      });
      if (result.length >= limit) break;
    }
    
    return { 
      status: "success", data: result,
      availableFilters: {
          years: Array.from(availableFilters.years).sort().reverse(),
          weeks: Array.from(availableFilters.weeks).sort((a,b) => b-a),
          months: Array.from(availableFilters.months).sort((a,b) => mNames.indexOf(a) - mNames.indexOf(b)),
          accounts: Array.from(availableFilters.accounts).sort(),
          methods: Array.from(availableFilters.methods).sort(),
          devices: Array.from(availableFilters.devices).sort()
      }
    };
  } catch(e) { return { status: "error", message: e.toString() }; }
}

function _findReportRowIndex(s, reqIdRaw, fallbackRowIdx) {
  const reqId = (reqIdRaw || "").toString().trim();
  let rowIdx = -1;
  if (reqId) {
    const allData = s.getDataRange().getValues();
    const idParts = reqId.match(/^RID_(\d+)_(\d+)$/);
    const expectedTs = idParts ? Number(idParts[1]) : 0;
    const tsMatches = [];
    for (let i = allData.length - 1; i >= 1; i--) {
      const dVal = allData[i][0];
      let rowTs = 0;
      if (dVal) {
        const parsed = (dVal instanceof Date) ? dVal : new Date(dVal);
        rowTs = isNaN(parsed.getTime()) ? 0 : parsed.getTime();
      }
      if ("RID_" + rowTs + "_" + i === reqId) {
        rowIdx = i + 1;
        break;
      }
      if (expectedTs > 0 && rowTs === expectedTs) {
        tsMatches.push(i + 1);
      }
    }
    if (rowIdx === -1 && tsMatches.length === 1) {
      rowIdx = tsMatches[0];
    }
  }
  if (rowIdx === -1 && fallbackRowIdx !== undefined) {
    const parsedRowIdx = parseInt(fallbackRowIdx, 10);
    if (parsedRowIdx >= 2 && parsedRowIdx <= s.getLastRow()) {
      rowIdx = parsedRowIdx;
    }
  }
  return rowIdx;
}

function updateReport(p, session) {
  let notifyTrainerTarget = null;
  let result = null;
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    let data = p.data;
    if (typeof data === 'string') data = JSON.parse(data);
    data = _validateReportData(data);

    const reqKey = p.requestId ? ("update:" + String(p.requestId).trim()) : "";
    if (reqKey) {
      const cached = _getIdempotentResult(reqKey);
      if (cached) return Object.assign({}, cached, { deduplicated: true });
    }

    const sessionUser = (session && session.user || "").toString().trim().toLowerCase();
    const isAdmin = Boolean(session && session.role === "Admin");

    // Pre-verificación fuera del lock para no subir fotos huérfanas sin permiso o fila válida
    const ssPre = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
    const sPre = ssPre.getSheetByName(CONFIG.REPORTES_SHEET_NAME);
    const colMapPre = _getColMap(sPre);
    const preRowIdx = _findReportRowIndex(sPre, p.id, p.rowIdx);
    if (preRowIdx < 2) {
      return { status: "error", message: "Error: No se ha encontrado un identificador o fila válida para actualizar el reporte." };
    }
    const preRow = sPre.getRange(preRowIdx, 1, 1, sPre.getLastColumn()).getValues()[0];
    const preTrainer = (preRow[colMapPre.TRAINER] || preRow[1] || "").toString().trim().toLowerCase();
    if (!isAdmin && preTrainer !== sessionUser) {
      return { status: "error", message: "No tienes permiso para editar." };
    }

    // Subida a Drive ANTES de adquirir ScriptLock
    const photoUpload = _uploadPhotosDetailed(p.photos, data);
    const newPhotoUrls = photoUpload.urls;
    const keptPhotos = (data.existingPhotos || "").toString().trim();
    let finalPhotos = keptPhotos;
    if (newPhotoUrls.length > 0) {
      finalPhotos = keptPhotos ? (keptPhotos + "\n" + newPhotoUrls.join("\n")) : newPhotoUrls.join("\n");
    }

    lock.waitLock(10000);
    locked = true;

    if (reqKey) {
      const cachedInside = _getIdempotentResult(reqKey);
      if (cachedInside) return Object.assign({}, cachedInside, { deduplicated: true });
    }

    const ss = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
    const s = ss.getSheetByName(CONFIG.REPORTES_SHEET_NAME);
    const colMap = _getColMap(s);
    const rowIdx = _findReportRowIndex(s, p.id, p.rowIdx);
    if (rowIdx < 2) {
      return { status: "error", message: "Error: No se ha encontrado un identificador o fila válida para actualizar el reporte." };
    }

    const currentRow = s.getRange(rowIdx, 1, 1, s.getLastColumn()).getValues()[0];
    const existingTrainer = (currentRow[colMap.TRAINER] || currentRow[1] || "").toString().trim().toLowerCase();
    let incomingTrainer = (data.trainer || "").toString().trim().toLowerCase();

    if (!isAdmin && existingTrainer !== sessionUser) {
      return { status: "error", message: "No tienes permiso para editar." };
    }
    if (!isAdmin) {
      data.trainer = currentRow[colMap.TRAINER] || currentRow[1];
      incomingTrainer = existingTrainer;
    }

    // Limpiar y convertir a número
    const cleanNum = (v) => {
      if (v === undefined || v === null || v === "") return 0;
      const str = v.toString().replace(',', '.').replace(/[^0-9.]/g, '');
      return parseFloat(str) || 0;
    };

    const rowData = [...currentRow];
    if (colMap.TRAINER !== undefined) rowData[colMap.TRAINER] = data.trainer;
    if (colMap.FECHA !== undefined) rowData[colMap.FECHA] = data.fecha;
    if (colMap.CUENTA !== undefined) rowData[colMap.CUENTA] = data.cuenta;
    if (colMap.DISTRIBUIDOR !== undefined) rowData[colMap.DISTRIBUIDOR] = data.distribuidor;
    if (colMap.METODOLOGIA !== undefined) rowData[colMap.METODOLOGIA] = data.metodologia;
    if (colMap.SESIONES !== undefined) rowData[colMap.SESIONES] = cleanNum(data.sesiones);
    if (colMap.ALUMNOS !== undefined) rowData[colMap.ALUMNOS] = cleanNum(data.alumnos);
    if (colMap.PROVINCIA !== undefined) rowData[colMap.PROVINCIA] = data.provincia;
    if (colMap.HORAS !== undefined) rowData[colMap.HORAS] = cleanNum(data.duracion);
    if (colMap.TIENDAS !== undefined) rowData[colMap.TIENDAS] = cleanNum(data.tiendas);
    if (colMap.PERFIL !== undefined) rowData[colMap.PERFIL] = data.perfil;
    if (colMap.CIUDAD !== undefined) rowData[colMap.CIUDAD] = data.ciudad;
    if (colMap.CONTENIDOS !== undefined) rowData[colMap.CONTENIDOS] = data.contenidos;
    if (colMap.DISP_MOVIL !== undefined) rowData[colMap.DISP_MOVIL] = data.dispositivos;
    if (colMap.DISP_ECO !== undefined) rowData[colMap.DISP_ECO] = data.dispositivos_no_movil;
    if (colMap.COMENTARIOS !== undefined) rowData[colMap.COMENTARIOS] = data.comentarios;
    if (colMap.FOTOS !== undefined) rowData[colMap.FOTOS] = finalPhotos;
    if (colMap.STORE_CODE !== undefined) rowData[colMap.STORE_CODE] = (data.storeCode || "").toString().trim().toUpperCase();

    s.getRange(rowIdx, 1, 1, rowData.length).setValues([rowData]);
    if (isAdmin && existingTrainer !== incomingTrainer) {
      notifyTrainerTarget = currentRow[1];
    }

    _invalidateCache(CONFIG.REPORTES_SS_ID, CONFIG.REPORTES_SHEET_NAME);
    result = { status: "success", message: "Reporte editado correctamente", uploadedPhotos: newPhotoUrls.length, failedPhotos: photoUpload.failed };
    if (reqKey) _setIdempotentResult(reqKey, result);
  } catch(e) {
    return { status: "error", message: e.toString() };
  } finally {
    if (locked) {
      try { SpreadsheetApp.flush(); } catch (flushErr) {}
      lock.releaseLock();
    }
  }

  if (notifyTrainerTarget) {
    try { notifyUser(notifyTrainerTarget, "Se ha actualizado un reporte. Revísalo en tu historial", "Admin"); } catch (notifErr) {}
  }
  return result;
}

function deleteReport(p, session) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const id = p.id;
    if (!id) throw new Error("ID de reporte no proporcionado.");
    
    const s = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID).getSheetByName(CONFIG.REPORTES_SHEET_NAME);
    const colMap = _getColMap(s);
    const d = s.getDataRange().getValues();
    
    let targetRow = -1;
    for (let i = d.length - 1; i >= 1; i--) {
      // FIX SENIOR: El timestamp debe ser consistente incluso si viene de caché (string) o de hoja (Date)
      const dVal = d[i][0];
      let rowTimestamp = 0;
      if (dVal) {
          const parsed = (dVal instanceof Date) ? dVal : new Date(dVal);
          rowTimestamp = isNaN(parsed.getTime()) ? 0 : parsed.getTime();
      }
      const currentUniqueId = "RID_" + rowTimestamp + "_" + i;
      
      if (currentUniqueId === id) {
        targetRow = i + 1;
        break;
      }
    }
    
    if (targetRow === -1) throw new Error("No se encontró el reporte.");

    const targetData = d[targetRow - 1];
    const targetTrainer = (targetData[colMap.TRAINER] || targetData[1] || "").toString().trim().toLowerCase();
    const sessionUser = (session && session.user || "").toString().trim().toLowerCase();
    if (!session || (session.role !== "Admin" && targetTrainer !== sessionUser)) {
      return { status: "error", code: "FORBIDDEN", message: "No tienes permiso para eliminar este reporte." };
    }
    
    s.deleteRow(targetRow);
    _invalidateCache(CONFIG.REPORTES_SS_ID, CONFIG.REPORTES_SHEET_NAME);
    return { status: "success", message: "Reporte eliminado" };
  } catch(e) { return { status: "error", message: e.toString() }; } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}

function getWeekNumber(d) {
  var d2 = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  d2.setUTCDate(d2.getUTCDate() + 4 - (d2.getUTCDay() || 7));
  return Math.ceil((((d2 - new Date(Date.UTC(d2.getUTCFullYear(), 0, 1))) / 86400000) + 1) / 7);
}

function getCitiesList() {
  try {
    const ss = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
    const s = ss.getSheetByName(CONFIG.REPORTES_SHEET_NAME);
    const colMap = _getColMap(s);
    const d = _getValuesCached(CONFIG.REPORTES_SS_ID, CONFIG.REPORTES_SHEET_NAME);
    return { status:"success", data:Array.from(new Set(d.slice(1).map(r=>(r[colMap.CIUDAD]||"").toString().trim()).filter(Boolean))) };
  } catch (e) {
    return _errorResponse(e);
  }
}

function getFilterMetadata() {
  try {
    const ss = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
    const s = ss.getSheetByName(CONFIG.REPORTES_SHEET_NAME);
    const colMap = _getColMap(s);
    const d = _getValuesCached(CONFIG.REPORTES_SS_ID, CONFIG.REPORTES_SHEET_NAME);
    
    var ys = new Set(), ms = new Set(), devs = new Set(), accounts = new Set(), methodologies = new Set(), contents = new Set();
    var mNames = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
    
    for (var i=1; i<d.length; i++) {
      var fVal = colMap.FECHA !== undefined ? d[i][colMap.FECHA] : d[i][2];
      if (!fVal) continue;
      var dO = parseDateStable(fVal);
      if(dO) { ys.add(dO.getFullYear().toString()); ms.add(mNames[dO.getMonth()]); }
      if(d[i][colMap.CUENTA]) accounts.add(d[i][colMap.CUENTA].toString().trim());
      if(d[i][colMap.METODOLOGIA]) methodologies.add(d[i][colMap.METODOLOGIA].toString().trim());
      if(d[i][colMap.CONTENIDOS]) contents.add(d[i][colMap.CONTENIDOS].toString().trim());
      
      var d1 = (d[i][colMap.DISP_MOVIL]||"").toString().split(',');
      var d2 = (d[i][colMap.DISP_ECO]||"").toString().split(',');
      d1.concat(d2).forEach(item => {
        var t = item.trim();
        if(t && t !== "0" && t !== "-") devs.add(t);
      });
    }
    return {
      status: "success", 
      data: {
        years: Array.from(ys).sort().reverse(),
        months: Array.from(ms),
        devices: Array.from(devs).sort(),
        accounts: Array.from(accounts).sort(),
        methodologies: Array.from(methodologies).sort(),
        contents: Array.from(contents).sort()
      }
    };
  } catch (e) {
    return _errorResponse(e);
  }
}

function _uploadPhotosDetailed(photos, data) {
  var photoUrls = [];
  var failed = [];
  if (photos && photos.length > 0) {
    try {
      var folder = DriveApp.getFolderById(CONFIG.DRIVE_FOLDER_ID);
      
      var cleanName = function(str) {
        if (!str) return "";
        return str.toString().trim()
          .replace(/[\/\?%\*:\x22<>\|]/g, '') // remove invalid filename chars
          .replace(/\s+/g, '_'); // replace spaces with underscores
      };
      
      var trainer = cleanName(data && data.trainer ? data.trainer : "usuario");
      var tienda = cleanName(data && data.cuenta ? data.cuenta : "tienda");
      var fecha = cleanName(data && data.fecha ? data.fecha : "fecha");
      
      for (var i=0; i<Math.min(photos.length, 20); i++) {
          var p = photos[i];
          var photoLabel = (p && p.name) ? String(p.name) : ("Foto " + (i + 1));
          if (p && p.base64Data) {
              try {
                var raw = p.base64Data;
                var mimeType = p.mimeType || "image/jpeg";
                var splitted = raw.split(',');
                if (splitted.length > 1) {
                  var header = splitted[0];
                  var mimeMatch = header.match(/data:([^;]+);base64/i);
                  if (mimeMatch) mimeType = mimeMatch[1];
                  raw = splitted[1];
                }
                var cleanBase64 = raw.replace(/\s/g, '');
                if (cleanBase64.length === 0) {
                  failed.push({ name: photoLabel, reason: "Archivo vacío" });
                  continue;
                }
                if (cleanBase64.length > 8000000) {
                  failed.push({ name: photoLabel, reason: "Supera el límite de tamaño" });
                  continue;
                }
                
                var ext = "jpg";
                if (mimeType.indexOf("/") !== -1) {
                  ext = mimeType.split("/")[1].toLowerCase().replace('jpeg', 'jpg');
                }
                var fileName = trainer + "_" + tienda + "_" + fecha + "_" + (i + 1) + "." + ext;
                var blob = Utilities.newBlob(Utilities.base64Decode(cleanBase64), mimeType, fileName);
                var file = folder.createFile(blob);
                file.setName(fileName);
                try {
                  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
                } catch(shareErr) {}
                photoUrls.push(file.getUrl());
              } catch(err) {
                console.error("Error individual photo [" + i + "]:", err);
                failed.push({ name: photoLabel, reason: err && err.message ? err.message : String(err) });
              }
          }
      }
    } catch(e) {
      console.error("Error uploading photos:", e);
      for (var j = 0; j < Math.min(photos.length, 20); j++) {
        var pj = photos[j];
        if (pj && pj.base64Data) {
          failed.push({ name: pj.name || ("Foto " + (j + 1)), reason: "No se pudo acceder a la carpeta de Drive" });
        }
      }
    }
  }
  return { urls: photoUrls, failed: failed };
}

function _uploadPhotos(photos, data) {
  return _uploadPhotosDetailed(photos, data).urls;
}

function _validateReportData(input) {
  const data = input || {};
  const text = function(value, max, allowFormulaPrefix) {
    let clean = String(value == null ? "" : value)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .trim();
    if (!allowFormulaPrefix && /^[=+\-@]/.test(clean)) {
      clean = "'" + clean;
    }
    return clean.slice(0, max);
  };
  const number = function(value, max) {
    const parsed = parseFloat(String(value == null ? "" : value).replace(",", ".").replace(/[^0-9.]/g, "")) || 0;
    return Math.min(max, Math.max(0, parsed));
  };
  const allowedMethods = ["Backoffice", "Classroom", "Evento", "Hospitality", "Live", "POS", "Reunión Interna", "Training Material", "Viaje", "Webinar"];
  const result = {
    trainer: text(data.trainer, 100),
    fecha: text(data.fecha, 10, true),
    cuenta: text(data.cuenta, 120),
    distribuidor: text(data.distribuidor, 180),
    metodologia: text(data.metodologia, 50),
    sesiones: number(data.sesiones, 1000),
    alumnos: number(data.alumnos, 100000),
    provincia: text(data.provincia, 100),
    duracion: number(data.duracion, 1000),
    tiendas: number(data.tiendas, 10000),
    perfil: text(data.perfil, 100),
    ciudad: text(data.ciudad, 120),
    contenidos: text(data.contenidos, 120),
    dispositivos: text(data.dispositivos, 1000),
    dispositivos_no_movil: text(data.dispositivos_no_movil, 1000),
    comentarios: text(data.comentarios, 5000),
    existingPhotos: text(data.existingPhotos, 10000, true)
  };
  if (!result.trainer || !result.cuenta || !/^\d{4}-\d{2}-\d{2}$/.test(result.fecha) || allowedMethods.indexOf(result.metodologia) === -1) {
    const error = new Error("El reporte contiene campos obligatorios o valores no válidos.");
    error.code = "VALIDATION_ERROR";
    throw error;
  }
  return result;
}

function handleSaveReport(data, photos, requestId) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    data = _validateReportData(data);

    const reqKey = requestId ? ("save:" + String(requestId).trim()) : "";
    if (reqKey) {
      const cached = _getIdempotentResult(reqKey);
      if (cached) return Object.assign({}, cached, { deduplicated: true });
    }

    // Subida a Drive ANTES de adquirir ScriptLock
    var photoUpload = _uploadPhotosDetailed(photos, data);
    var urlsString = photoUpload.urls.join("\n");

    lock.waitLock(10000);
    locked = true;

    if (reqKey) {
      const cachedInside = _getIdempotentResult(reqKey);
      if (cachedInside) return Object.assign({}, cachedInside, { deduplicated: true });
    }

    const s = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID).getSheetByName(CONFIG.REPORTES_SHEET_NAME);
    const colMap = _getColMap(s);
    
    // Limpiar y convertir a número de forma segura
    const cleanNum = (v) => {
        if (v === undefined || v === null || v === "") return 0;
        const s = v.toString().replace(',', '.').replace(/[^0-9.]/g, '');
        return parseFloat(s) || 0;
    };
    
    // Obtenemos el número real de columnas de la hoja
    const totalCols = Math.max(s.getLastColumn(), 20); // Asegura al menos 20 huecos de memoria
    const rowData = new Array(totalCols).fill(""); 
    
    // Asignación segura basada en el colMap
    rowData[0] = new Date(); // Asumimos que la Col A (índice 0) es Timestamp
    
    if (colMap.TRAINER !== undefined) rowData[colMap.TRAINER] = data.trainer;
    if (colMap.FECHA !== undefined) rowData[colMap.FECHA] = data.fecha;
    if (colMap.CUENTA !== undefined) rowData[colMap.CUENTA] = data.cuenta;
    if (colMap.DISTRIBUIDOR !== undefined) rowData[colMap.DISTRIBUIDOR] = data.distribuidor;
    if (colMap.METODOLOGIA !== undefined) rowData[colMap.METODOLOGIA] = data.metodologia;
    if (colMap.SESIONES !== undefined) rowData[colMap.SESIONES] = cleanNum(data.sesiones);
    if (colMap.ALUMNOS !== undefined) rowData[colMap.ALUMNOS] = cleanNum(data.alumnos);
    if (colMap.PROVINCIA !== undefined) rowData[colMap.PROVINCIA] = data.provincia;
    if (colMap.HORAS !== undefined) rowData[colMap.HORAS] = cleanNum(data.duracion);
    if (colMap.TIENDAS !== undefined) rowData[colMap.TIENDAS] = cleanNum(data.tiendas);
    if (colMap.PERFIL !== undefined) rowData[colMap.PERFIL] = data.perfil;
    if (colMap.CIUDAD !== undefined) rowData[colMap.CIUDAD] = data.ciudad;
    if (colMap.CONTENIDOS !== undefined) rowData[colMap.CONTENIDOS] = data.contenidos;
    if (colMap.DISP_MOVIL !== undefined) rowData[colMap.DISP_MOVIL] = data.dispositivos;
    if (colMap.DISP_ECO !== undefined) rowData[colMap.DISP_ECO] = data.dispositivos_no_movil;
    if (colMap.COMENTARIOS !== undefined) rowData[colMap.COMENTARIOS] = data.comentarios;
    if (colMap.FOTOS !== undefined) rowData[colMap.FOTOS] = urlsString;
    if (colMap.STORE_CODE !== undefined) rowData[colMap.STORE_CODE] = (data.storeCode || "").toString().trim().toUpperCase();
    
    s.appendRow(rowData);
    _invalidateCache(CONFIG.REPORTES_SS_ID, CONFIG.REPORTES_SHEET_NAME);
    const res = { status:"success", uploadedPhotos: photoUpload.urls.length, failedPhotos: photoUpload.failed };
    if (reqKey) _setIdempotentResult(reqKey, res);
    return res;
  } catch(e) { return { status: "error", message: e.toString() }; } finally {
    if (locked) {
      try { SpreadsheetApp.flush(); } catch (flushErr) {}
      lock.releaseLock();
    }
  }
}

function getMessages(p) {
  try {
    const target = (p.targetUser || "").toString().trim().toLowerCase();
    const ss = SpreadsheetApp.openById(CONFIG.USUARIOS_SS_ID);
    const smsg = ss.getSheetByName(CONFIG.MENSAJES_SHEET_NAME) || ss.insertSheet(CONFIG.MENSAJES_SHEET_NAME);
    const d = smsg.getDataRange().getValues();
    const result = [];
    const isAdmin = _isAdminUser(target);
    for (let i = 1; i < d.length; i++) {
        const rowTo = (d[i][2] || "").toString().toLowerCase();
        if ((rowTo === target) || (isAdmin && rowTo === "admin")) {
            result.push({ id: d[i][0], date: d[i][1], to: d[i][2], from: d[i][3], text: d[i][4], read: d[i][5] === true || (d[i][5] && d[i][5].toString().toUpperCase() === "TRUE") });
        }
    }
    return { status: "success", data: result.reverse() };
  } catch(e) { return { status: "error", message: e.toString() }; }
}

function handleMarkMessageRead(p, session) {
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(10000);
      const ss = SpreadsheetApp.openById(CONFIG.USUARIOS_SS_ID);
      const smsg = ss.getSheetByName(CONFIG.MENSAJES_SHEET_NAME);
      if (!smsg) return { status: "error", message: "No sheet" };
      const d = smsg.getDataRange().getValues();
      for (let i = 1; i < d.length; i++) {
        if (d[i][0].toString() === p.msgId.toString()) {
          const recipient = (d[i][2] || "").toString().trim().toLowerCase();
          const sessionUser = (session && session.user || "").toString().trim().toLowerCase();
          if (!session || (session.role !== "Admin" && recipient !== sessionUser)) {
            return { status: "error", code: "FORBIDDEN", message: "No tienes permiso para modificar este mensaje." };
          }
          smsg.getRange(i+1, 6).setValue("TRUE");
          return { status: "success" };
        }
      }
      return { status: "error", message: "Not found ID" };
    } catch(e) { return { status: "error", message: e.toString() }; } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}

function _appendMessagesBatch(rows) {
    if (!rows || rows.length === 0) return;
    try {
        const ss = SpreadsheetApp.openById(CONFIG.USUARIOS_SS_ID);
        let smsg = ss.getSheetByName(CONFIG.MENSAJES_SHEET_NAME);
        if (!smsg) smsg = ss.insertSheet(CONFIG.MENSAJES_SHEET_NAME);
        if (smsg.getLastRow() === 0) smsg.appendRow(["ID", "Date", "ToUser", "FromUser", "Text", "Read"]);
        const startRow = smsg.getLastRow() + 1;
        smsg.getRange(startRow, 1, rows.length, 6).setValues(rows);
    } catch(e) {}
}

function handleMarkAllMessagesRead(p) {
    const lock = LockService.getScriptLock();
    try {
        lock.waitLock(10000);
        const target = (p.user || "").toString().trim().toLowerCase();
        const ss = SpreadsheetApp.openById(CONFIG.USUARIOS_SS_ID);
        const smsg = ss.getSheetByName(CONFIG.MENSAJES_SHEET_NAME);
        if (!smsg) return { status: "success" };
        const d = smsg.getDataRange().getValues();
        const isAdmin = _isAdminUser(target);
        if (d.length > 1) {
            let changed = false;
            const colF = [];
            for (let i = 1; i < d.length; i++) {
                const rowTo = (d[i][2] || "").toString().toLowerCase();
                const matches = (rowTo === target) || (isAdmin && rowTo === "admin");
                let val = d[i][5];
                if (matches && val.toString().toUpperCase() !== "TRUE") {
                    val = "TRUE";
                    changed = true;
                }
                colF.push([val]);
            }
            if (changed) smsg.getRange(2, 6, colF.length, 1).setValues(colF);
        }
        return { status: "success" };
    } catch(e) { return { status: "error", message: e.toString() }; } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}

function notifyAdmins(text, fromUser) {
    try {
        const safeUser = (fromUser || "").toString();
        if (_isAdminUser(safeUser)) return;
        const ss = SpreadsheetApp.openById(CONFIG.USUARIOS_SS_ID);
        let smsg = ss.getSheetByName(CONFIG.MENSAJES_SHEET_NAME);
        if (!smsg) smsg = ss.insertSheet(CONFIG.MENSAJES_SHEET_NAME);
        if (smsg.getLastRow() === 0) smsg.appendRow(["ID", "Date", "ToUser", "FromUser", "Text", "Read"]);
        smsg.appendRow([ Date.now() + Math.floor(Math.random()*1000), new Date(), "Admin", safeUser, text, "FALSE" ]);
    } catch(e) {}
}

function notifyAllUsers(text) {
    try {
        const dU = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.USUARIOS_SHEET_NAME);
        const baseTs = Date.now();
        const rows = dU.slice(1)
            .filter(function(r) { return r && r[0]; })
            .map(function(r, idx) {
                return [baseTs + (idx * 10) + Math.floor(Math.random()*10), new Date(), r[0].toString(), "System", text, "FALSE"];
            });
        _appendMessagesBatch(rows);
    } catch(e) {}
}

function notifyUser(toUser, text, fromUser) {
    try {
        const ss = SpreadsheetApp.openById(CONFIG.USUARIOS_SS_ID);
        let smsg = ss.getSheetByName(CONFIG.MENSAJES_SHEET_NAME);
        if (!smsg) smsg = ss.insertSheet(CONFIG.MENSAJES_SHEET_NAME);
        smsg.appendRow([ Date.now() + Math.floor(Math.random()*1000), new Date(), toUser, fromUser || "System", text, "FALSE" ]);
    } catch(e) {}
}

function getWeeklySchedule(p) {
  try {
    const start = p.start, end = p.end;
    const dPlan = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.PLANIFICACION_SHEET_NAME);
    const dVacas = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.VACACIONES_SHEET_NAME);
    const dFest = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.FESTIVOS_SHEET_NAME);
    const users = getUsersList().data || [];

    const scheduleByDay = {};
    for (let i = 1; i < dPlan.length; i++) {
        const dO = parseDateStable(dPlan[i][2]);
        if (!dO) continue;
        const dStr = dO.getFullYear() + "-" + ("0" + (dO.getMonth() + 1)).slice(-2) + "-" + ("0" + dO.getDate()).slice(-2);
        if (dStr >= start && dStr <= end) {
            if (!scheduleByDay[dStr]) scheduleByDay[dStr] = {};
            const u = (dPlan[i][1]||"").toString();
            if (!u) continue;
            if (!scheduleByDay[dStr][u]) scheduleByDay[dStr][u] = [];
            scheduleByDay[dStr][u].push({ id: dPlan[i][0], text: dPlan[i][3], category: dPlan[i][4] });
        }
    }

    const blocks = {};
    const normalizedBlocks = {}; 
    users.forEach(u => {
      const data = { vacationInfo: [], festivos: [] };
      blocks[u.user] = data; 
      normalizedBlocks[(u.user || "").toString().trim().toLowerCase()] = data;
    });

    for (let i = 1; i < dFest.length; i++) {
        const uKey = (dFest[i][0]||"").toString().trim().toLowerCase();
        if (normalizedBlocks[uKey]) {
            for (let col = 3; col < dFest[i].length; col++) {
                const dO = parseDateStable(dFest[i][col]);
                if (dO) {
                    const fStr = dO.getFullYear() + "-" + ("0" + (dO.getMonth() + 1)).slice(-2) + "-" + ("0" + dO.getDate()).slice(-2);
                    if (fStr >= start && fStr <= end) {
                        normalizedBlocks[uKey].festivos.push(fStr);
                        normalizedBlocks[uKey][fStr] = "FESTIVO";
                    }
                }
            }
        }
    }

    for (let i = 1; i < dVacas.length; i++) {
        const uKey = (dVacas[i][1]||"").toString().trim().toLowerCase();
        const status = dVacas[i][5];
        if (normalizedBlocks[uKey] && (status === "Aprobado" || status === "Pendiente")) {
            normalizedBlocks[uKey].vacationInfo.push({ fechas: dVacas[i][2], status: status });
        }
    }
    return { status: "success", schedule: scheduleByDay, blocks: blocks };
  } catch(e) { return { status: "error", message: "getWeekly error: " + e.toString() }; }
}

function adminProcessSelection(req) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const action = req.opAction; 
    if (action === 'notify_materials') {
        const msg = req.mensajeNovedad ? req.mensajeNovedad : "Nuevos materiales disponibles en tu repositorio.";
        notifyAllUsers(msg);
        return { status: "success" };
    }

    const ss = SpreadsheetApp.openById(CONFIG.USUARIOS_SS_ID);
    const s = ss.getSheetByName(CONFIG.VACACIONES_SHEET_NAME);
    const userNorm = req.user.trim().toLowerCase();

    if (action === 'remove') {
      const d = s.getDataRange().getValues();
      const datesToRemove = req.dates; 
      const toISO = (dateObj) => dateObj.getFullYear() + "-" + String(dateObj.getMonth() + 1).padStart(2, '0') + "-" + String(dateObj.getDate()).padStart(2, '0');

      const dF = _getValuesCached(CONFIG.USUARIOS_SS_ID, CONFIG.FESTIVOS_SHEET_NAME);
      const userFestivos = new Set();
      for (let f = 1; f < dF.length; f++) {
        if (dF[f][0] && dF[f][0].toString().trim().toLowerCase() === userNorm) {
          for (let col = 3; col < dF[f].length; col++) {
            const dO = parseDateStable(dF[f][col]);
            if (dO) userFestivos.add(toISO(dO));
          }
          break;
        }
      }

      let newData = [d[0]]; 
      let newIndividualDays = [];

      for (let i = 1; i < d.length; i++) {
        if (d[i][1].toString().trim().toLowerCase() !== userNorm || d[i][5] === 'Rechazado') {
            newData.push(d[i]); 
            continue;
        }
        
        const rangeStr = d[i][2].toString();
        const type = d[i][4];
        const rowStatus = d[i][5] || "Aprobado";
        const matches = rangeStr.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/g);
        
        if (!matches) { newData.push(d[i]); continue; }
        
        const parseMatch = (str) => {
            const p = str.split('/');
            let y = parseInt(p[2]); if(y < 100) y += 2000;
            return new Date(y, parseInt(p[1]) - 1, parseInt(p[0]));
        };

        const startDate = parseMatch(matches[0]);
        const endDate = matches.length > 1 ? parseMatch(matches[matches.length - 1]) : startDate;
        
        let daysInRow = [];
        let cur = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
        let curEnd = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
        
        while(cur.getTime() <= curEnd.getTime()) {
           const dow = cur.getDay();
           const iso = toISO(cur);
           if (dow !== 0 && dow !== 6 && !userFestivos.has(iso)) {
               daysInRow.push(new Date(cur.getTime()));
           }
           cur.setDate(cur.getDate()+1);
        }

        let thisRowRemoved = false;
        let daysToKeep = [];

        daysInRow.forEach(day => {
            if (datesToRemove.includes(toISO(day))) { thisRowRemoved = true; }
            else daysToKeep.push(day);
        });

        if (thisRowRemoved) {
            daysToKeep.forEach(day => newIndividualDays.push({date: day, type: type, status: rowStatus, originalDateVal: d[i][0]}));
        } else {
            newData.push(d[i]); 
        }
      }

      const mNames = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
      newIndividualDays.forEach((obj, idx) => {
          const dObj = obj.date;
          const label = "Día " + Utilities.formatDate(dObj, Session.getScriptTimeZone(), "dd/MM/yy");
          const mLabel = mNames[dObj.getMonth()] + " " + dObj.getFullYear();
          const id = "ADM_" + Date.now() + "_" + Math.floor(Math.random()*1000) + "_" + idx;
          newData.push([obj.originalDateVal, req.user, label, mLabel, obj.type, obj.status || "Aprobado", 1, id]);
      });

      s.clearContents();
      if(newData.length > 0) s.getRange(1, 1, newData.length, newData[0].length).setValues(newData);

      const smsg = ss.getSheetByName(CONFIG.MENSAJES_SHEET_NAME);
      if (smsg) {
          const dMsg = smsg.getDataRange().getValues();
          if (dMsg.length > 1) {
              let msgChanged = false;
              const colF = [];
              for (let i = 1; i < dMsg.length; i++) {
                  let val = dMsg[i][5];
                  if (dMsg[i][2] === "Admin" && (dMsg[i][4]||"").toString().includes(req.user) && val.toString().toUpperCase() === "FALSE") {
                      val = "TRUE";
                      msgChanged = true;
                  }
                  colF.push([val]);
              }
              if (msgChanged) smsg.getRange(2, 6, colF.length, 1).setValues(colF);
          }
      }

      _invalidateCache(CONFIG.USUARIOS_SS_ID, CONFIG.VACACIONES_SHEET_NAME);
      notifyUser(req.user, `Admin ha ELIMINADO vacaciones/días extra de tu calendario para: ${req.dates.join(", ")}.`);
      return { status: "success", action: "removed" };
    } else {
      const type = (action === 'add_vacation') ? 'Vacaciones' : 'Dias Extras';
      const mNames = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
      const groups = {};
      
      req.dates.forEach(dStr => {
          const d = parseDateStable(dStr);
          if(d) {
              const mLabel = mNames[d.getMonth()] + " " + d.getFullYear();
              if(!groups[mLabel]) groups[mLabel] = [];
              groups[mLabel].push(dStr); 
          }
      });
      
      Object.keys(groups).forEach((m, idx) => {
          const sDates = groups[m].sort();
          let label = sDates.length > 1 
            ? "Del " + Utilities.formatDate(parseDateStable(sDates[0]), Session.getScriptTimeZone(), "dd/MM/yy") + " al " + Utilities.formatDate(parseDateStable(sDates[sDates.length - 1]), Session.getScriptTimeZone(), "dd/MM/yy")
            : "Día " + Utilities.formatDate(parseDateStable(sDates[0]), Session.getScriptTimeZone(), "dd/MM/yy");
          const id = "ADM_" + Date.now() + "_" + Math.floor(Math.random()*1000) + "_" + idx;
          s.appendRow([new Date(), req.user, label, m, type, "Aprobado", sDates.length, id]);
      });

      _invalidateCache(CONFIG.USUARIOS_SS_ID, CONFIG.VACACIONES_SHEET_NAME);
      notifyUser(req.user, `Admin ha ASIGNADO ${type} en tu calendario para: ${req.dates.join(", ")}.`);
      return { status: "success", action: "added" };
    }
  } catch(e) { return { status: "error", message: e.toString() }; } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}

function saveWeeklyAssignment(req) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const ss = SpreadsheetApp.openById(CONFIG.USUARIOS_SS_ID);
    const s = ss.getSheetByName(CONFIG.PLANIFICACION_SHEET_NAME);
    const d = s.getDataRange().getValues();
    
    const rowsToDelete = [];
    for (let i = 1; i < d.length; i++) {
        const pDate = parseDateStable(d[i][2]);
        if (!pDate) continue;
        
        const dStr = pDate.getFullYear() + "-" + ("0" + (pDate.getMonth() + 1)).slice(-2) + "-" + ("0" + pDate.getDate()).slice(-2);
        if (d[i][1] === req.user && dStr === req.date) rowsToDelete.push(i + 1);
    }
    rowsToDelete.sort(function(a, b) { return b - a; }).forEach(function(row) { s.deleteRow(row); });
    
    if (req.items && req.items.length > 0) {
      const rows = req.items
        .filter(function(it) { return it && String(it.text || "").trim(); })
        .slice(0, 20)
        .map(function(it) {
          return [Date.now(), req.user, req.date, String(it.text).trim().slice(0, 1000), String(it.category || "otros").slice(0, 50), req.modifiedBy || ""];
        });
      if (rows.length) s.getRange(s.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
    }
    
    _invalidateCache(CONFIG.USUARIOS_SS_ID, CONFIG.PLANIFICACION_SHEET_NAME);
    if (req.notify) {
        notifyUser(req.user, "Se ha actualizado tu planificación semanal.");
    }
    return { status: "success" };
  } catch(e) { return { status: "error", message: e.toString() }; } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
}

function parseDateStable(val) {
  if (!val) return null;
  
  // 1. Si es un objeto Date nativo de Google Sheets (lectura fresca)
  if (val instanceof Date && !isNaN(val.getTime())) {
    // Hack senior: sumamos 6 horas al UTC para evitar que el desfase 
    // de medianoche local tire la fecha al día anterior.
    const d = new Date(val.getTime() + (6 * 60 * 60 * 1000));
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12, 0, 0, 0);
  }
  
  try {
    const s = val.toString().trim();
    
    // 2. EL FIX DEL BUG DE LA CACHÉ: 
    // Si viene congelado de la caché en formato UTC (ej: "2026-04-30T22:00:00.000Z")
    if (s.includes('T') && s.endsWith('Z')) {
        const d = new Date(s);
        // Le sumamos 6 horas virtuales para que pase de las 22:00 a las 04:00 del día correcto
        d.setTime(d.getTime() + (6 * 60 * 60 * 1000));
        return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12, 0, 0, 0);
    }
    
    // 3. String puro (ej: "15/04/2026" o "2026-04-15") escrito a mano
    const p = s.split(/[-\/]/); 
    if (p.length === 3 && !s.includes('T')) {
      let dd, mm, yy;
      // Detectamos el orden según si el año va primero o último
      if (p[0].length === 4) { yy = parseInt(p[0]); mm = parseInt(p[1]); dd = parseInt(p[2]); }
      else { dd = parseInt(p[0]); mm = parseInt(p[1]); yy = parseInt(p[2]); }
      if (yy < 100) yy += 2000;
      // Fijamos a mediodía para tener margen por ambos lados
      return new Date(yy, mm - 1, dd, 12, 0, 0, 0); 
    }
    
    // 4. Fallback genérico
    const d = new Date(val);
    if (!isNaN(d.getTime())) { d.setHours(12, 0, 0, 0); return d; }
    return null;
  } catch(e) { return null; }
}

// --- AUTO-LIMPIEZA AL EDITAR EL EXCEL MANUALMENTE ---
function onManualSheetChange(e) {
  // Limpia la caché de los reportes automáticamente si alguien borra o edita una fila a mano
  _invalidateCache(CONFIG.REPORTES_SS_ID, CONFIG.REPORTES_SHEET_NAME);
}

// --- AUTOMATED PDF REPORTS ---
function setupAllTriggers() {
  const triggers = ScriptApp.getProjectTriggers();
  ["runWeekly", "runMonthly", "runQuarterly", "runAnnual", "generateWeeklyPDFReport", "runAnnualVacationRollover", "runFridayRouteSync"].forEach(fn => {
    triggers.forEach(t => { if (t.getHandlerFunction() === fn) ScriptApp.deleteTrigger(t); });
  });

  // Weekly: Mondays at 09:30
  ScriptApp.newTrigger("runWeekly")
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.MONDAY)
    .atHour(9).nearMinute(30).create();

  // Friday route sync: Fridays at 08:30
  ScriptApp.newTrigger("runFridayRouteSync")
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.FRIDAY)
    .atHour(8).nearMinute(30).create();

  // Monthly: 1st of every month at 08:30
  ScriptApp.newTrigger("runMonthly")
    .timeBased()
    .onMonthDay(1)
    .atHour(8).nearMinute(30).create();

  // Quarterly and Annual also run on the 1st of the month, but will abort inside if it's the wrong month
  ScriptApp.newTrigger("runQuarterly")
    .timeBased()
    .onMonthDay(1)
    .atHour(9).nearMinute(0).create();

  ScriptApp.newTrigger("runAnnual")
    .timeBased()
    .onMonthDay(1)
    .atHour(9).nearMinute(30).create();

  // Vacation period rollover: 1st of every month at 07:00 (executes on Feb 1st)
  ScriptApp.newTrigger("runAnnualVacationRollover")
    .timeBased()
    .onMonthDay(1)
    .atHour(7).nearMinute(0).create();

  _initVacationRolloverStateIfNeeded();
  const props = PropertiesService.getScriptProperties();
  if (CONFIG.SALES_SOURCE_SS_ID && !props.getProperty("SALES_SOURCE_SS_ID")) {
    props.setProperty("SALES_SOURCE_SS_ID", CONFIG.SALES_SOURCE_SS_ID);
  }
}

function runAnnualVacationRollover() {
  if (new Date().getMonth() === 1) {
    return _ensureVacationPeriodRollover(false);
  }
  return { status: "skipped", reason: "not_february" };
}

function runWeekly() { generatePDFReport("WEEKLY"); }
function generateWeeklyPDFReport() { runWeekly(); }
function runMonthly() { generatePDFReport("MONTHLY"); }
function runQuarterly() { 
  const m = new Date().getMonth();
  if ([0, 3, 6, 9].includes(m)) generatePDFReport("QUARTERLY"); 
}
function runAnnual() {
  if (new Date().getMonth() === 0) generatePDFReport("ANNUAL");
}

function generateCustomPDF(p) {
    const force = p.refresh === 'true' || p.refresh === true;
    const now = new Date();
    const d = _getValuesCached(CONFIG.REPORTES_SS_ID, CONFIG.REPORTES_SHEET_NAME, force);
    const ss = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
    const sRef = ss.getSheetByName(CONFIG.REPORTES_SHEET_NAME);
    const colMap = _getColMap(sRef);
    
    const target = (p.targetUser || "Total").toString().trim();
    const targetWeeksStr = (p.weeks || p.week || "").toString().trim();
    const targetMonth = (p.month || "Todos").toString().trim();
    const targetYear = (p.year || "Todos").toString().trim();
    const targetDevice = (p.device || "todos").toString().trim().toLowerCase();
    const targetMethodology = (p.methodology || "Todos").toString().trim().toLowerCase();
    const targetContent = (p.content || "Todos").toString().trim().toLowerCase();
    
    const startDateStr = (p.startDate || "").toString().trim();
    const endDateStr = (p.endDate || "").toString().trim();

    let startD = startDateStr ? parseDateStable(startDateStr) : null;
    let endD = endDateStr ? parseDateStable(endDateStr) : null;
    if (Boolean(startDateStr) !== Boolean(endDateStr)) {
        return { status: "error", message: "Selecciona tanto la fecha Desde como la fecha Hasta." };
    }
    if ((startDateStr && !startD) || (endDateStr && !endD)) {
        return { status: "error", message: "Alguna de las fechas seleccionadas no es válida." };
    }
    if (startD) { startD.setHours(0,0,0,0); }
    if (endD) { endD.setHours(23,59,59,999); }
    if (startD && endD && startD.getTime() > endD.getTime()) {
        return { status: "error", message: "La fecha Desde debe ser anterior o igual a Hasta." };
    }
    let isTimeFiltered = startD || endD || (targetMonth.toLowerCase() !== "todos" && targetMonth !== "") || (targetWeeksStr && targetWeeksStr.toLowerCase() !== "todos" && targetWeeksStr !== "") || (targetYear.toLowerCase() !== "todos" && targetYear !== "");

    let selectedWeeks = [];
    if (targetWeeksStr && targetWeeksStr.toLowerCase() !== "todos") {
      const matches = targetWeeksStr.match(/\d+/g);
      if (matches) selectedWeeks = matches.map(Number);
    }
    let selectedMonths = [];
    if (targetMonth.toLowerCase() !== "todos" && targetMonth !== "") {
        selectedMonths = targetMonth.split(',').map(m => m.trim().toLowerCase());
    }
    let selectedMethodologies = [];
    if (targetMethodology !== "todos" && targetMethodology !== "") {
        selectedMethodologies = targetMethodology.split(',').map(m => m.trim().toLowerCase());
    }
    let selectedContents = [];
    if (targetContent !== "todos" && targetContent !== "") {
        selectedContents = targetContent.split(',').map(m => m.trim().toLowerCase());
    }
    const parseDeviceList = function(value) {
        const raw = String(value || "").trim().toLowerCase();
        if (!raw) return [];
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                return parsed.map(function(item) { return String(item && item.modelo ? item.modelo : item).trim().toLowerCase(); }).filter(Boolean);
            }
        } catch (error) {}
        return raw.split(',').map(function(item) { return item.trim().toLowerCase(); }).filter(Boolean);
    };
    
    const mNames = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
    
    let previousDevice = null;
    let isModelComparison = false;

    if (targetDevice !== "todos" && targetDevice !== "") {
        const allDevices = new Set();
        for (let i = 1; i < d.length; i++) {
            const mStr = (colMap.DISP_MOVIL !== undefined ? d[i][colMap.DISP_MOVIL] : (d[i][11]||"")).toString();
            const eStr = (colMap.DISP_ECO !== undefined ? d[i][colMap.DISP_ECO] : (d[i][12]||"")).toString();
            parseDeviceList(mStr + ", " + eStr).forEach(function(device) { allDevices.add(device); });
        }
        
        let match = targetDevice.match(/(\d+)/);
        if (match) {
            let num = parseInt(match[1]);
            let baseNameBefore = targetDevice.substring(0, match.index);
            let baseNameAfter = targetDevice.substring(match.index + match[1].length);
            for (let i = num - 1; i >= Math.max(1, num - 5); i--) {
                let candidate = baseNameBefore + i + baseNameAfter;
                let found = false;
                for (let dev of allDevices) {
                    if (dev === candidate || dev.indexOf(candidate) !== -1 || candidate.indexOf(dev) !== -1) {
                        previousDevice = dev;
                        found = true;
                        break;
                    }
                }
                if (found) break;
            }
        }
        if (previousDevice) isModelComparison = true;
    }

    let cw = { sesiones: 0, alumnos: 0, horas: 0, byAccount: {}, byTrainer: {} };
    let pw = { sesiones: 0, alumnos: 0, horas: 0, byAccount: {} };  // mismo dispositivo, período anterior
    let ly = { sesiones: 0, alumnos: 0, horas: 0, byAccount: {} };  // mismo dispositivo, mismo período año anterior
    let lyModel = { sesiones: 0, alumnos: 0, horas: 0, byAccount: {} }; // modelo anterior, mismo período seleccionado
    let yt = { sesiones: 0, alumnos: 0, horas: 0 };

    for (let i = 1; i < d.length; i++) {
        var fVal = colMap.FECHA !== undefined ? d[i][colMap.FECHA] : d[i][2];
        var tVal = colMap.TRAINER !== undefined ? d[i][colMap.TRAINER] : d[i][1];
        if (!fVal || !tVal) continue; 
        
        var dO = parseDateStable(fVal); if (!dO) continue;
        var rowYear = dO.getFullYear();
        var rowMonth = dO.getMonth();
        var rowWeek = getWeekNumber(dO);
        const dTime = dO.getTime();

        const ses = parseFloat(colMap.SESIONES !== undefined ? d[i][colMap.SESIONES] : d[i][6]) || 0;
        const alu = parseFloat(colMap.ALUMNOS !== undefined ? d[i][colMap.ALUMNOS] : d[i][8]) || 0;
        const hor = _parseDur(colMap.HORAS !== undefined ? d[i][colMap.HORAS] : d[i][9]);
        const trainer = (colMap.TRAINER !== undefined ? d[i][colMap.TRAINER] : (d[i][1]||"Desconocido")).toString().trim();
        const account = (colMap.CUENTA !== undefined ? d[i][colMap.CUENTA] : (d[i][5]||"Otros")).toString().trim() || "Otros";
        const method = (colMap.METODOLOGIA !== undefined ? d[i][colMap.METODOLOGIA] : (d[i][3]||"Otros")).toString().trim() || "Otros";

        const rowTrainer = trainer.toLowerCase();
        const targetLower = target.toLowerCase();
        if (targetLower !== "total" && rowTrainer !== targetLower) continue;
        
        let methodMatch = true;
        if (selectedMethodologies.length > 0 && !selectedMethodologies.includes("todos")) {
            const rowMethodology = method.toLowerCase();
            let mFound = false;
            for (let j = 0; j < selectedMethodologies.length; j++) {
                if (rowMethodology === selectedMethodologies[j] || (selectedMethodologies[j] === "reunión interna" && rowMethodology.indexOf("reuni") !== -1)) {
                    mFound = true;
                    break;
                }
            }
            if (!mFound) methodMatch = false;
        }
        if (!methodMatch) continue;

        let contentMatch = true;
        if (selectedContents.length > 0 && !selectedContents.includes("todos")) {
            const rowContent = (colMap.CONTENIDOS !== undefined ? d[i][colMap.CONTENIDOS] : (d[i][4]||"Otros")).toString().trim().toLowerCase();
            let cFound = false;
            for (let j = 0; j < selectedContents.length; j++) {
                if (rowContent === selectedContents[j]) {
                    cFound = true;
                    break;
                }
            }
            if (!cFound) contentMatch = false;
        }
        if (!contentMatch) continue;

        // Dispositivos (Móvil y Ecosistema) con coincidencia exacta normalizada
        const devMovilRaw = colMap.DISP_MOVIL !== undefined ? d[i][colMap.DISP_MOVIL] : d[i][11];
        const devEcoRaw = colMap.DISP_ECO !== undefined ? d[i][colMap.DISP_ECO] : d[i][12];
        const devMatch = _reportDeviceMatches(targetDevice, [devMovilRaw, devEcoRaw]);
        const pastDevMatch = (isModelComparison && previousDevice)
            ? _reportDeviceMatches(previousDevice, [devMovilRaw, devEcoRaw])
            : devMatch;

        let matchesTime = true;
        let matchesPastTime = false;
        let matchesLYTime = false;  // mismo dispositivo, año anterior
        let matchesYTTime = false;

        if (startD || endD) {
            const currentStartTime = startD ? startD.getTime() : -Infinity;
            const currentEndTime = endD ? endD.getTime() : Infinity;
            matchesTime = dTime >= currentStartTime && dTime <= currentEndTime;
            if (startD && endD) {
                let dur = endD.getTime() - startD.getTime();
                let pEnd = startD.getTime() - 1;
                let pStart = pEnd - dur;
                matchesPastTime = (dTime >= pStart && dTime <= pEnd);
                let lyS = new Date(startD); lyS.setFullYear(lyS.getFullYear()-1);
                let lyE = new Date(endD); lyE.setFullYear(lyE.getFullYear()-1);
                matchesLYTime = (dTime >= lyS.getTime() && dTime <= lyE.getTime());
            } else {
                matchesLYTime = false;
            }
            const ytdEnd = endD || now;
            let ytS = new Date(ytdEnd.getFullYear(), 0, 1);
            matchesYTTime = dTime >= ytS.getTime() && dTime <= ytdEnd.getTime();
        } else {
            const pdfWeekMode = selectedMonths.length === 0 && selectedWeeks.length > 0;
            const rowIsoPdf = _reportISO(dO);
            if (pdfWeekMode) {
                const tYearNumPdf = (targetYear.toLowerCase() !== "todos" && targetYear !== "") ? parseInt(targetYear, 10) : null;
                if (tYearNumPdf && rowIsoPdf.year !== tYearNumPdf) matchesTime = false;
                if (!selectedWeeks.includes(rowIsoPdf.week)) matchesTime = false;
            } else {
                if (targetYear.toLowerCase() !== "todos" && targetYear !== "" && rowYear.toString() !== targetYear) matchesTime = false;
                if (selectedMonths.length > 0 && !selectedMonths.includes(mNames[rowMonth].toLowerCase())) matchesTime = false;
                if (selectedWeeks.length > 0 && !selectedWeeks.includes(rowIsoPdf.week)) matchesTime = false;
            }
            
            if (selectedMonths.length === 1 && selectedWeeks.length === 0) {
                let mIdx = -1;
                for (let k = 0; k < mNames.length; k++) {
                    if (mNames[k].toLowerCase() === selectedMonths[0]) { mIdx = k; break; }
                }
                if (mIdx !== -1) {
                    let pIdx = mIdx === 0 ? 11 : mIdx - 1;
                    let pYear = mIdx === 0 ? (targetYear.toLowerCase() !== "todos" && targetYear !== "" ? parseInt(targetYear)-1 : rowYear) : (targetYear.toLowerCase() !== "todos" && targetYear !== "" ? parseInt(targetYear) : rowYear);
                    matchesPastTime = (rowMonth === pIdx) && (rowYear === pYear);
                }
            } else if (selectedWeeks.length === 1) {
                const baseIsoYear = (targetYear.toLowerCase() !== "todos" && targetYear !== "") ? parseInt(targetYear, 10) : rowIsoPdf.year;
                const prevWeekIso = _reportISO(new Date(_isoWeekMonday(baseIsoYear, selectedWeeks[0]).getTime() - (7 * 86400000)));
                matchesPastTime = (rowIsoPdf.key === prevWeekIso.key);
            } else if (targetYear.toLowerCase() !== "todos" && targetYear !== "" && selectedMonths.length === 0 && selectedWeeks.length === 0) {
                matchesPastTime = rowYear === parseInt(targetYear) - 1;
            }
    
            if (targetYear.toLowerCase() !== "todos" && targetYear !== "") {
                matchesLYTime = (rowYear === parseInt(targetYear) - 1);
                if (selectedMonths.length > 0 && !selectedMonths.includes(mNames[rowMonth].toLowerCase())) matchesLYTime = false;
                if (selectedWeeks.length > 0 && !selectedWeeks.includes(rowWeek)) matchesLYTime = false;
            }
            if (targetYear.toLowerCase() !== "todos" && targetYear !== "") {
                matchesYTTime = (rowYear === parseInt(targetYear));
            } else {
                matchesYTTime = (rowYear === now.getFullYear());
            }
        }

        if (devMatch && matchesYTTime) { yt.sesiones += ses; yt.alumnos += alu; yt.horas += hor; }
        if (devMatch && matchesTime) {
            cw.sesiones += ses; cw.alumnos += alu; cw.horas += hor;
            if (!cw.byAccount[account]) cw.byAccount[account] = { sesiones: 0, alumnos: 0, horas: 0 };
            cw.byAccount[account].sesiones += ses; cw.byAccount[account].alumnos += alu; cw.byAccount[account].horas += hor;
            if (!cw.byTrainer[trainer]) cw.byTrainer[trainer] = { sesiones: 0, alumnos: 0, horas: 0, byMethod: {} };
            cw.byTrainer[trainer].sesiones += ses; cw.byTrainer[trainer].alumnos += alu; cw.byTrainer[trainer].horas += hor;
            if (!cw.byTrainer[trainer].byMethod[method]) cw.byTrainer[trainer].byMethod[method] = 0;
            cw.byTrainer[trainer].byMethod[method] += hor;
        }
        // Mismo dispositivo, período anterior
        if (devMatch && matchesPastTime) { 
            pw.sesiones += ses; pw.alumnos += alu; pw.horas += hor; 
            if (!pw.byAccount[account]) pw.byAccount[account] = { sesiones: 0, alumnos: 0, horas: 0 };
            pw.byAccount[account].sesiones += ses; pw.byAccount[account].alumnos += alu; pw.byAccount[account].horas += hor;
        }
        // Mismo dispositivo, mismo período, año anterior
        if (devMatch && matchesLYTime) { 
            ly.sesiones += ses; ly.alumnos += alu; ly.horas += hor; 
            if (!ly.byAccount[account]) ly.byAccount[account] = { sesiones: 0, alumnos: 0, horas: 0 };
            ly.byAccount[account].sesiones += ses; ly.byAccount[account].alumnos += alu; ly.byAccount[account].horas += hor;
        }
        // Modelo anterior, mismo período seleccionado
        if (isModelComparison && pastDevMatch && matchesTime) { 
            lyModel.sesiones += ses; lyModel.alumnos += alu; lyModel.horas += hor; 
            if (!lyModel.byAccount[account]) lyModel.byAccount[account] = { sesiones: 0, alumnos: 0, horas: 0 };
            lyModel.byAccount[account].sesiones += ses; lyModel.byAccount[account].alumnos += alu; lyModel.byAccount[account].horas += hor;
        }
    }

    let reportTitle = "REPORTE PERSONALIZADO";
    let periodString = "Filtros Personalizados";
    let currentLabel = "Periodo Analizado";
    let pastLabel = "Periodo Anterior";
    const formatD = (date) => Utilities.formatDate(date, Session.getScriptTimeZone(), "dd/MM/yy");

    let baseTimeLabel = "";
    if (isTimeFiltered) {
        if (startD && endD) {
            baseTimeLabel = `${formatD(startD)} - ${formatD(endD)}`;
        } else if (selectedMonths.length > 0 && selectedWeeks.length > 0) {
            baseTimeLabel = `${selectedMonths.join(', ')}, Semana ${selectedWeeks.join(', ')}`;
            if (targetYear !== "Todos") baseTimeLabel += ` del ${targetYear}`;
        } else if (selectedMonths.length > 0) {
            baseTimeLabel = `${selectedMonths.join(', ')}`;
            if (targetYear !== "Todos") baseTimeLabel += ` ${targetYear}`;
        } else if (selectedWeeks.length > 0) {
            baseTimeLabel = `Semana ${selectedWeeks.join(', ')}`;
            if (targetYear !== "Todos") baseTimeLabel += ` del ${targetYear}`;
        } else if (targetYear !== "Todos") {
            baseTimeLabel = `Año ${targetYear}`;
        }
    }

    let lyTitle = "Versus Año Anterior";
    let lyColLabel = "Mismo periodo (Año Pasado)";
    let lyModelTitle = null;
    let lyModelColLabel = null;

    if (isModelComparison) {
        reportTitle = "REPORTE DE DISPOSITIVO";
        periodString = baseTimeLabel ? `${baseTimeLabel} (${targetDevice.toUpperCase()})` : targetDevice.toUpperCase();
        currentLabel = baseTimeLabel ? `${baseTimeLabel} (${targetDevice.toUpperCase()})` : targetDevice.toUpperCase();
        // Both time comparisons remain active
        if (selectedMonths.length > 0 && selectedWeeks.length === 0) pastLabel = `Mes Anterior (${targetDevice.toUpperCase()})`;
        else if (selectedWeeks.length > 0) pastLabel = `Semana Anterior (${targetDevice.toUpperCase()})`;
        else if (targetYear !== "Todos") pastLabel = `Periodo Anterior (${targetDevice.toUpperCase()})`;
        else pastLabel = `Periodo Anterior (${targetDevice.toUpperCase()})`;
        // Model comparison labels
        lyModelTitle = `Versus Modelo Anterior — Mismo Período (${previousDevice.toUpperCase()} vs ${targetDevice.toUpperCase()})`;
        lyModelColLabel = previousDevice.toUpperCase();
        // lyTitle/lyColLabel still used for year-over-year
        lyTitle = `Versus Año Anterior (${targetDevice.toUpperCase()})`;
        lyColLabel = `${baseTimeLabel || "Periodo"} (Año Pasado)`;
    } else {
        if (baseTimeLabel) {
            if (targetDevice !== "todos" && targetDevice !== "") {
                periodString = `${baseTimeLabel} (${targetDevice.toUpperCase()})`;
                currentLabel = periodString;
                if (selectedMonths.length > 0 && selectedWeeks.length === 0) pastLabel = `Mes Anterior (${targetDevice.toUpperCase()})`;
                else if (selectedWeeks.length > 0) pastLabel = `Semana Anterior (${targetDevice.toUpperCase()})`;
                else pastLabel = `Periodo Anterior (${targetDevice.toUpperCase()})`;
            } else {
                periodString = baseTimeLabel;
                currentLabel = periodString;
                if (selectedMonths.length > 0 && selectedWeeks.length === 0) pastLabel = "Mes Anterior";
                else if (selectedWeeks.length > 0) pastLabel = "Semana Anterior";
                else pastLabel = "Periodo Anterior";
            }
        } else {
            periodString = "Todos los tiempos";
            if (targetDevice !== "todos" && targetDevice !== "") periodString += ` (${targetDevice.toUpperCase()})`;
            currentLabel = "Periodo Analizado";
            pastLabel = "Periodo Anterior";
        }
    }
    pw = pw; ly = ly; yt = yt;

    const htmlContent = _buildPDFHTML(reportTitle, periodString, currentLabel, pastLabel, cw, pw, ly, yt, lyTitle, lyColLabel, lyModel, lyModelTitle, lyModelColLabel);
    const blob = Utilities.newBlob(htmlContent, MimeType.HTML);
    const pdfBlob = blob.getAs(MimeType.PDF);
    
    return {
        status: "success",
        pdfBase64: Utilities.base64Encode(pdfBlob.getBytes()),
        filename: "Reporte_Personalizado_" + formatD(now).replace(/\//g,'-') + ".pdf"
    };
}

function testGeneratePDF() {
  generatePDFReport("WEEKLY");
}

function generatePDFReport(periodType) {
  const ss = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
  const s = ss.getSheetByName(CONFIG.REPORTES_SHEET_NAME);
  const colMap = _getColMap(s);
  const data = s.getDataRange().getValues();

  const today = new Date();
  let currentStart, currentEnd, pastStart, pastEnd;
  let reportTitle = "";
  let currentLabel = "";
  let pastLabel = "";

  if (periodType === "WEEKLY") {
    reportTitle = "REPORTE SEMANAL";
    currentLabel = "Semana Analizada";
    pastLabel = "Semana Anterior";
    const dayOfWeek = today.getDay() === 0 ? 7 : today.getDay();
    currentEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate() - dayOfWeek);
    currentEnd.setHours(23, 59, 59, 999);
    currentStart = new Date(currentEnd);
    currentStart.setDate(currentEnd.getDate() - 6);
    currentStart.setHours(0, 0, 0, 0);

    pastStart = new Date(currentStart); pastStart.setDate(currentStart.getDate() - 7);
    pastEnd = new Date(currentEnd); pastEnd.setDate(currentEnd.getDate() - 7);
    pastEnd.setHours(23, 59, 59, 999);
  } else if (periodType === "MONTHLY") {
    reportTitle = "REPORTE MENSUAL";
    currentLabel = "Mes Analizado";
    pastLabel = "Mes Anterior";
    currentEnd = new Date(today.getFullYear(), today.getMonth(), 0, 23, 59, 59, 999);
    currentStart = new Date(today.getFullYear(), today.getMonth() - 1, 1, 0, 0, 0, 0);

    pastEnd = new Date(today.getFullYear(), today.getMonth() - 1, 0, 23, 59, 59, 999);
    pastStart = new Date(today.getFullYear(), today.getMonth() - 2, 1, 0, 0, 0, 0);
  } else if (periodType === "QUARTERLY") {
    reportTitle = "REPORTE TRIMESTRAL";
    currentLabel = "Trimestre Analizado";
    pastLabel = "Trimestre Anterior";
    // 0=Jan, 3=Apr, 6=Jul, 9=Oct
    const currentQ = Math.floor(today.getMonth() / 3);
    const prevQMonthEnd = currentQ * 3; // e.g., if today is Apr (3), prevQMonthEnd is Mar (3) -- wait, Date(y, 3, 0) is Mar 31.
    currentEnd = new Date(today.getFullYear(), prevQMonthEnd, 0, 23, 59, 59, 999);
    currentStart = new Date(today.getFullYear(), prevQMonthEnd - 3, 1, 0, 0, 0, 0);

    pastEnd = new Date(today.getFullYear(), prevQMonthEnd - 3, 0, 23, 59, 59, 999);
    pastStart = new Date(today.getFullYear(), prevQMonthEnd - 6, 1, 0, 0, 0, 0);
  } else if (periodType === "ANNUAL") {
    reportTitle = "REPORTE ANUAL";
    currentLabel = "Año Analizado";
    pastLabel = "Año Anterior";
    currentEnd = new Date(today.getFullYear() - 1, 11, 31, 23, 59, 59, 999);
    currentStart = new Date(today.getFullYear() - 1, 0, 1, 0, 0, 0, 0);

    pastEnd = new Date(today.getFullYear() - 2, 11, 31, 23, 59, 59, 999);
    pastStart = new Date(today.getFullYear() - 2, 0, 1, 0, 0, 0, 0);
  }

  // YTD (Year to date up to currentEnd)
  const ytdStart = new Date(currentEnd.getFullYear(), 0, 1);
  ytdStart.setHours(0, 0, 0, 0);

  // Last Year same period (YoY)
  const lastYearStart = new Date(currentStart); lastYearStart.setFullYear(currentStart.getFullYear() - 1);
  const lastYearEnd = new Date(currentEnd); lastYearEnd.setFullYear(currentEnd.getFullYear() - 1);

  let cw = { sesiones: 0, alumnos: 0, horas: 0, byAccount: {}, byTrainer: {} };
  let pw = { sesiones: 0, alumnos: 0, horas: 0, byAccount: {} };
  let ly = { sesiones: 0, alumnos: 0, horas: 0, byAccount: {} };
  let yt = { sesiones: 0, alumnos: 0, horas: 0 };

  for (let i = 1; i < data.length; i++) {
    const fVal = colMap.FECHA !== undefined ? data[i][colMap.FECHA] : data[i][2];
    const tVal = colMap.TRAINER !== undefined ? data[i][colMap.TRAINER] : data[i][1];
    if (!fVal || !tVal) continue;
    const dO = parseDateStable(fVal);
    if (!dO) continue;
    
    const dTime = dO.getTime();
    const ses = parseFloat(colMap.SESIONES !== undefined ? data[i][colMap.SESIONES] : data[i][6]) || 0;
    const alu = parseFloat(colMap.ALUMNOS !== undefined ? data[i][colMap.ALUMNOS] : data[i][8]) || 0;
    const hor = _parseDur(colMap.HORAS !== undefined ? data[i][colMap.HORAS] : data[i][9]);
    const trainer = tVal.toString().trim();
    const account = (colMap.CUENTA !== undefined ? data[i][colMap.CUENTA] : (data[i][5] || "Otros")).toString().trim() || "Otros";
    const method = (colMap.METODOLOGIA !== undefined ? data[i][colMap.METODOLOGIA] : (data[i][3] || "Otros")).toString().trim() || "Otros";

    // YTD
    if (dTime >= ytdStart.getTime() && dTime <= currentEnd.getTime()) {
      yt.sesiones += ses; yt.alumnos += alu; yt.horas += hor;
    }
    // Current Period
    if (dTime >= currentStart.getTime() && dTime <= currentEnd.getTime()) {
      cw.sesiones += ses; cw.alumnos += alu; cw.horas += hor;
      if (!cw.byAccount[account]) cw.byAccount[account] = { sesiones: 0, alumnos: 0, horas: 0 };
      cw.byAccount[account].sesiones += ses; cw.byAccount[account].alumnos += alu; cw.byAccount[account].horas += hor;
      if (!cw.byTrainer[trainer]) cw.byTrainer[trainer] = { sesiones: 0, alumnos: 0, horas: 0, byMethod: {} };
      cw.byTrainer[trainer].sesiones += ses; cw.byTrainer[trainer].alumnos += alu; cw.byTrainer[trainer].horas += hor;
      if (!cw.byTrainer[trainer].byMethod[method]) cw.byTrainer[trainer].byMethod[method] = 0;
      cw.byTrainer[trainer].byMethod[method] += hor;
    }
    // Past Period (WoW / MoM / QoQ)
    if (dTime >= pastStart.getTime() && dTime <= pastEnd.getTime()) {
      pw.sesiones += ses; pw.alumnos += alu; pw.horas += hor;
    }
    // Last Year same period (YoY)
    if (dTime >= lastYearStart.getTime() && dTime <= lastYearEnd.getTime()) {
      ly.sesiones += ses; ly.alumnos += alu; ly.horas += hor;
    }
  }

  const formatD = (d) => Utilities.formatDate(d, Session.getScriptTimeZone(), "dd/MM/yy");
  let periodString = `${formatD(currentStart)} - ${formatD(currentEnd)}`;
  if (periodType === "WEEKLY") periodString = `Semana ${Utilities.formatDate(currentStart, Session.getScriptTimeZone(), "w")} (${periodString})`;
  
  const htmlContent = _buildPDFHTML(reportTitle, periodString, currentLabel, pastLabel, cw, pw, ly, yt);

  // Create PDF
  const blob = Utilities.newBlob(htmlContent, MimeType.HTML);
  const pdfBlob = blob.getAs(MimeType.PDF);
  const pdfName = "Reporte_" + periodType + "_" + formatD(currentStart).replace(/\//g,'-') + ".pdf";
  pdfBlob.setName(pdfName);
  
  const folder = DriveApp.getFolderById(CONFIG.DRIVE_FOLDER_ID);
  const pdfFile = folder.createFile(pdfBlob);

  const link = pdfFile.getUrl();
  const msgText = "📊 ¡El " + reportTitle.toLowerCase() + " (" + periodString + ") ya está listo! Visualízalo y descárgalo aquí: " + link;
  
  // Specific users required (all admins)
  notifyUser("Admin", msgText, "System");
}

function _buildPDFHTML(reportTitle, periodString, currentLabel, pastLabel, cw, pw, ly, yt, lyTitle = "Versus Año Anterior", lyColLabel = "Mismo periodo (Año Pasado)", lyModel = null, lyModelTitle = null, lyModelColLabel = null) {
  const esc = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, function(char) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char];
  });
  function createVersusChart(title, currentLabel, currentSes, currentAlu, pastLabel, pastSes, pastAlu) {
      const dataTable = Charts.newDataTable()
          .addColumn(Charts.ColumnType.STRING, "Periodo")
          .addColumn(Charts.ColumnType.NUMBER, "Sesiones")
          .addColumn(Charts.ColumnType.NUMBER, "Alumnos")
          .addRow([pastLabel + "\n(Ses: " + pastSes + " | Alu: " + pastAlu + ")", pastSes, pastAlu])
          .addRow([currentLabel + "\n(Ses: " + currentSes + " | Alu: " + currentAlu + ")", currentSes, currentAlu])
          .build();
      const chart = Charts.newColumnChart()
          .setDataTable(dataTable)
          .setTitle(title)
          .setDimensions(400, 250)
          .setColors(['#ff6700', '#2196F3'])
          .setLegendPosition(Charts.Position.BOTTOM)
          .build();
      return Utilities.base64Encode(chart.getAs('image/png').getBytes());
  }

  function createTrainersImpactChart(title, cwData) {
      const dataTable = Charts.newDataTable()
          .addColumn(Charts.ColumnType.STRING, "Formador")
          .addColumn(Charts.ColumnType.NUMBER, "Personas Impactadas");
      
      let added = false;
      for (const t in cwData.byTrainer) {
          if (cwData.byTrainer[t].sesiones === 0 && cwData.byTrainer[t].alumnos === 0) continue;
          dataTable.addRow([t + " (" + cwData.byTrainer[t].alumnos + ")", cwData.byTrainer[t].alumnos]);
          added = true;
      }
      if (!added) dataTable.addRow(["Sin datos", 0]);

      const chart = Charts.newColumnChart()
          .setDataTable(dataTable.build())
          .setTitle(title)
          .setDimensions(500, 250)
          .setColors(['#4CAF50'])
          .setLegendPosition(Charts.Position.NONE)
          .build();
      return Utilities.base64Encode(chart.getAs('image/png').getBytes());
  }

  function createPieChart(title, dataObj) {
      const dataTable = Charts.newDataTable()
          .addColumn(Charts.ColumnType.STRING, "Categoría")
          .addColumn(Charts.ColumnType.NUMBER, "Horas");
      let added = false;
      for (let key in dataObj) { dataTable.addRow([key, dataObj[key]]); added = true; }
      if (!added) dataTable.addRow(["Sin datos", 1]);
      const chart = Charts.newPieChart()
          .setDataTable(dataTable.build())
          .setTitle(title)
          .setDimensions(400, 300)
          .set3D()
          .build();
      return Utilities.base64Encode(chart.getAs('image/png').getBytes());
  }

  const td = (val) => `<td style="padding: 10px; border: 1px solid #e0e0e0; text-align: center; color: #555;">${val}</td>`;
  const th = (val) => `<th style="padding: 12px; border: 1px solid #ff6700; background-color: #ff6700; color: white; text-align: center; font-weight: bold;">${val}</th>`;
  const getTrend = (current, past) => {
      if (past === 0) return current > 0 ? "<span style='color: #64748b;'>— (Sin base)</span>" : "<span style='color: #888;'>➖ 0%</span>";
      const diff = ((current - past) / past) * 100;
      if (diff > 0) return "<span style='color: #4CAF50;'>📈 +" + diff.toFixed(1) + "%</span>";
      if (diff < 0) return "<span style='color: #F44336;'>📉 " + diff.toFixed(1) + "%</span>";
      return "<span style='color: #888;'>➖ 0%</span>";
  };

  let accountHtml = "";
  let sortedAccounts = Object.keys(cw.byAccount).sort();
  for (let i = 0; i < sortedAccounts.length; i++) {
      let acc = sortedAccounts[i];
      accountHtml += `<tr>
        <td style="padding: 10px; border: 1px solid #e0e0e0; font-weight: 600; color: #333;">${esc(acc)}</td>
        ${td(cw.byAccount[acc].sesiones)}
        ${td(cw.byAccount[acc].alumnos)}
      </tr>`;
  }
  if (!accountHtml) accountHtml = "<tr><td colspan='3' style='text-align: center; padding: 20px; color: #888;'>Sin datos reportados.</td></tr>";

  const renderByAccountTable = (dataObj, label, colLabel) => {
      let accHtml = "";
      let sortedAcc = Object.keys(dataObj.byAccount || {}).sort();
      for (let i = 0; i < sortedAcc.length; i++) {
          let acc = sortedAcc[i];
          accHtml += `<tr>
            <td style="padding: 10px; border: 1px solid #e0e0e0; font-weight: 600; color: #333;">${esc(acc)}</td>
            ${td(dataObj.byAccount[acc].sesiones)}
            ${td(dataObj.byAccount[acc].alumnos)}
          </tr>`;
      }
      if (!accHtml) return "";
      return `
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; box-shadow: 0 2px 8px rgba(0,0,0,0.05);">
        <tr>
            <th colspan="3" style="padding: 12px; border: 1px solid #ddd; background-color: #eaeaea; color: #333; text-align: left;">Desglose por Cuenta (${esc(colLabel)})</th>
        </tr>
        <tr>
            <th style="padding: 12px; border: 1px solid #ddd; background-color: #f5f5f5; color: #333; text-align: left;">Cuenta</th>
            ${th("Formaciones")}${th("Impactados")}
        </tr>
        ${accHtml}
      </table>`;
  };

  let trainerHtml = "";
  for (const t in cw.byTrainer) {
      if (cw.byTrainer[t].sesiones === 0 && cw.byTrainer[t].alumnos === 0) continue;
      trainerHtml += `<tr>
        <td style="padding: 10px; border: 1px solid #e0e0e0; font-weight: 600; color: #333;">${esc(t)}</td>
        ${td(cw.byTrainer[t].sesiones)}
        ${td(cw.byTrainer[t].alumnos)}
        ${td(cw.byTrainer[t].horas.toFixed(1))}
      </tr>`;
  }
  if (!trainerHtml) trainerHtml = "<tr><td colspan='4' style='text-align: center; padding: 20px; color: #888;'>Sin formadores reportados.</td></tr>";

  let trainerPagesHtml = "";
  for (const t in cw.byTrainer) {
      const d = cw.byTrainer[t];
      if (d.sesiones === 0 && d.alumnos === 0) continue;
      const pieB64 = createPieChart("Horas por Metodología", d.byMethod);
      trainerPagesHtml += `
      <div style="page-break-before: always;"></div>
      <div style="padding-top: 40px;">
          <h2 style="color: #ff6700; border-bottom: 2px solid #ff6700; padding-bottom: 10px; font-size: 26px;">Informe Individual: <span style="color: #333;">${esc(t)}</span></h2>
          <p style="color: #888;">Periodo Analizado: <strong>${esc(periodString)}</strong></p>
          
          <table style="width: 100%; border-collapse: collapse; margin-top: 30px; box-shadow: 0 2px 8px rgba(0,0,0,0.05);">
            <tr>
              ${th("Formaciones Dadas")}
              ${th("Personas Impactadas")}
              ${th("Horas Trabajadas")}
            </tr>
            <tr>
              ${td(d.sesiones)}
              ${td(d.alumnos)}
              ${td(d.horas.toFixed(1))}
            </tr>
          </table>

          <div style="text-align: center; margin-top: 60px;">
              <h3 style="color: #444; font-size: 20px;">Desglose de Horas por Metodología</h3>
              <img src="data:image/png;base64,${pieB64}" style="width: 450px; height: auto;" />
          </div>
      </div>
      `;
  }

  let htmlContent = `
    <div style="font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; max-width: 800px; margin: 0 auto; background: white; padding: 30px;">
      
      <div style="text-align: center; border-bottom: 3px solid #ff6700; padding-bottom: 20px; margin-bottom: 30px;">
        <h1 style="color: #ff6700; margin: 0; font-size: 34px;">${esc(reportTitle)}</h1>
        <h2 style="color: #333; margin: 5px 0 0 0; font-size: 20px;">XIAOMI TRAINER INTRANET</h2>
        <p style="color: #888; margin: 10px 0 0 0; font-size: 16px;">Periodo Analizado: <strong>${esc(periodString)}</strong></p>
      </div>
      
      <table style="width: 100%; text-align: center; margin-bottom: 40px; border-spacing: 15px 0;">
        <tr>
            <td style="padding: 20px 10px; background-color: #fff8f2; border-radius: 12px; border: 2px solid #ffccaa; width: 33%;">
                <h3 style="margin: 0; color: #ff6700; font-size: 42px;">${cw.sesiones}</h3>
                <p style="margin: 5px 0 0 0; color: #555; font-weight: bold; font-size: 14px; text-transform: uppercase;">Sesiones</p>
            </td>
            <td style="padding: 20px 10px; background-color: #fff8f2; border-radius: 12px; border: 2px solid #ffccaa; width: 33%;">
                <h3 style="margin: 0; color: #ff6700; font-size: 42px;">${cw.alumnos}</h3>
                <p style="margin: 5px 0 0 0; color: #555; font-weight: bold; font-size: 14px; text-transform: uppercase;">Impactados</p>
            </td>
            <td style="padding: 20px 10px; background-color: #fff8f2; border-radius: 12px; border: 2px solid #ffccaa; width: 33%;">
                <h3 style="margin: 0; color: #ff6700; font-size: 42px;">${cw.horas.toFixed(1)}</h3>
                <p style="margin: 5px 0 0 0; color: #555; font-weight: bold; font-size: 14px; text-transform: uppercase;">Horas</p>
            </td>
        </tr>
      </table>

      <h3 style="color: #444; border-left: 4px solid #ff6700; padding-left: 10px; margin-bottom: 15px; font-size: 20px;">1. Desglose por Cuenta (${esc(currentLabel)})</h3>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 50px; box-shadow: 0 2px 8px rgba(0,0,0,0.05);">
        <tr>
            <th style="padding: 12px; border: 1px solid #ddd; background-color: #f5f5f5; color: #333; text-align: left;">Cuenta</th>
            ${th("Formaciones")}${th("Impactados")}
        </tr>
        ${accountHtml}
      </table>
  `;

  let sectionCounter = 2;

  if (ly) {
      const chartYoY_Ses = createVersusChart(`Sesiones y Alumnos vs ${lyColLabel}`, currentLabel, cw.sesiones, cw.alumnos, lyColLabel, ly.sesiones, ly.alumnos);
      htmlContent += `
      <h3 style="color: #444; border-left: 4px solid #ff6700; padding-left: 10px; margin-bottom: 15px; font-size: 20px;">${sectionCounter++}. ${esc(lyTitle)}</h3>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; box-shadow: 0 2px 8px rgba(0,0,0,0.05);">
        <tr>
            <th style="padding: 12px; border: 1px solid #ddd; background-color: #f5f5f5; color: #333; text-align: left;">Métrica</th>
            <th style="padding: 12px; border: 1px solid #ddd; background-color: #f5f5f5; color: #333; text-align: center;">${esc(currentLabel)}</th>
            <th style="padding: 12px; border: 1px solid #ddd; background-color: #f5f5f5; color: #333; text-align: center;">${esc(lyColLabel)}</th>
            <th style="padding: 12px; border: 1px solid #ddd; background-color: #333; color: white; text-align: center;">Tendencia</th>
        </tr>
        <tr>
            <td style="padding: 10px; border: 1px solid #e0e0e0; font-weight: bold; color: #444;">Formaciones</td>
            ${td(cw.sesiones)}${td(ly.sesiones)}<td style="padding: 10px; border: 1px solid #e0e0e0; text-align: center; font-weight: bold;">${getTrend(cw.sesiones, ly.sesiones)}</td>
        </tr>
        <tr>
            <td style="padding: 10px; border: 1px solid #e0e0e0; font-weight: bold; color: #444;">Impactados</td>
            ${td(cw.alumnos)}${td(ly.alumnos)}<td style="padding: 10px; border: 1px solid #e0e0e0; text-align: center; font-weight: bold;">${getTrend(cw.alumnos, ly.alumnos)}</td>
        </tr>
        <tr>
            <td style="padding: 10px; border: 1px solid #e0e0e0; font-weight: bold; color: #444;">Horas Impartidas</td>
            ${td(cw.horas.toFixed(1))}${td(ly.horas.toFixed(1))}<td style="padding: 10px; border: 1px solid #e0e0e0; text-align: center; font-weight: bold;">${getTrend(cw.horas, ly.horas)}</td>
        </tr>
      </table>
      ${renderByAccountTable(ly, lyTitle, lyColLabel)}
      <div style="text-align: center; margin-bottom: 50px;">
          <img src="data:image/png;base64,${chartYoY_Ses}" style="width: 400px; height: auto;" />
      </div>`;
  }

  if (pw) {
      const chartWoW_Ses = createVersusChart("Sesiones y Alumnos vs " + pastLabel, currentLabel, cw.sesiones, cw.alumnos, pastLabel, pw.sesiones, pw.alumnos);
      htmlContent += `
      <h3 style="color: #444; border-left: 4px solid #ff6700; padding-left: 10px; margin-bottom: 15px; font-size: 20px;">${sectionCounter++}. Versus ${esc(pastLabel)}</h3>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; box-shadow: 0 2px 8px rgba(0,0,0,0.05);">
        <tr>
            <th style="padding: 12px; border: 1px solid #ddd; background-color: #f5f5f5; color: #333; text-align: left;">Métrica</th>
            <th style="padding: 12px; border: 1px solid #ddd; background-color: #f5f5f5; color: #333; text-align: center;">${esc(currentLabel)}</th>
            <th style="padding: 12px; border: 1px solid #ddd; background-color: #f5f5f5; color: #333; text-align: center;">${esc(pastLabel)}</th>
            <th style="padding: 12px; border: 1px solid #ddd; background-color: #333; color: white; text-align: center;">Tendencia</th>
        </tr>
        <tr>
            <td style="padding: 10px; border: 1px solid #e0e0e0; font-weight: bold; color: #444;">Formaciones</td>
            ${td(cw.sesiones)}${td(pw.sesiones)}<td style="padding: 10px; border: 1px solid #e0e0e0; text-align: center; font-weight: bold;">${getTrend(cw.sesiones, pw.sesiones)}</td>
        </tr>
        <tr>
            <td style="padding: 10px; border: 1px solid #e0e0e0; font-weight: bold; color: #444;">Impactados</td>
            ${td(cw.alumnos)}${td(pw.alumnos)}<td style="padding: 10px; border: 1px solid #e0e0e0; text-align: center; font-weight: bold;">${getTrend(cw.alumnos, pw.alumnos)}</td>
        </tr>
        <tr>
            <td style="padding: 10px; border: 1px solid #e0e0e0; font-weight: bold; color: #444;">Horas Impartidas</td>
            ${td(cw.horas.toFixed(1))}${td(pw.horas.toFixed(1))}<td style="padding: 10px; border: 1px solid #e0e0e0; text-align: center; font-weight: bold;">${getTrend(cw.horas, pw.horas)}</td>
        </tr>
      </table>
      ${renderByAccountTable(pw, `Versus ${pastLabel}`, pastLabel)}
      <div style="text-align: center; margin-bottom: 50px;">
          <img src="data:image/png;base64,${chartWoW_Ses}" style="width: 400px; height: auto;" />
      </div>`;
  }

  if (yt) {
      htmlContent += `
      <h3 style="color: #444; border-left: 4px solid #ff6700; padding-left: 10px; margin-bottom: 15px; font-size: 20px;">${sectionCounter++}. Resumen Anual Acumulado (YTD)</h3>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 50px; box-shadow: 0 2px 8px rgba(0,0,0,0.05);">
        <tr>${th("Formaciones Acumuladas")}${th("Alumnos Acumulados")}${th("Horas Acumuladas")}</tr>
        <tr>${td(yt.sesiones)}${td(yt.alumnos)}${td(yt.horas.toFixed(1))}</tr>
      </table>`;
  }

  const chartTrainersImpact = createTrainersImpactChart("Impacto por Formador", cw);
  htmlContent += `
      <h3 style="color: #444; border-left: 4px solid #ff6700; padding-left: 10px; margin-bottom: 15px; font-size: 20px;">${sectionCounter++}. Desglose Global por Formador</h3>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 50px; box-shadow: 0 2px 8px rgba(0,0,0,0.05);">
        <tr>
            <th style="padding: 12px; border: 1px solid #ddd; background-color: #f5f5f5; color: #333; text-align: left;">Formador</th>
            ${th("Formaciones")}${th("Alumnos")}${th("Horas")}
        </tr>
        ${trainerHtml}
      </table>
      <div style="text-align: center; margin-bottom: 50px;">
          <img src="data:image/png;base64,${chartTrainersImpact}" style="width: 500px; height: auto;" />
      </div>
      
      ${trainerPagesHtml}
    </div>
  `;

  return htmlContent;
}

// Calendario bidireccional integrado: habilitar el servicio avanzado Google Sheets API.
// Enable the Advanced Google Sheets service before deploying. No triggers required.
const MATRIX_CALENDAR = {
  spreadsheetId: '1qNAt27vAvk5FAw4yga1imi1TEjtb11yKFf1tL2oXNhk',
  baseYear: 2026,
  accounts: { COORD: 'Victor', DAVID: 'David', TL: 'Francisco Javier', TM: 'Tomás', TB: 'Carles', TS: 'Fabio', TN: 'Hamza' },
  colors: { eci: '#b7b7b7', mm: '#b7b7b7', crf: '#4285f4', mistores: '#ff6d01', osp: '#ff9900', vdf: '#ff0000', mmy: '#ff00ff', tme: '#4a86e8', interno: '#ffff00', materiales: '#34a853', tentativa: '#e2e8f0', otros: '#ab0055' }
};
function _matrixError(code, message) { const error = new Error(message); error.code = code; throw error; }
function _matrixNorm(value) { return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase(); }
function _matrixAlias(value) { return String(value || '').trim().toUpperCase().replace(/^(TL|TM|TB|TS|TN)1$/, '$1'); }
function _matrixISO(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) _matrixError('INVALID_DATE', 'La fecha no es válida.');
  const date = new Date(value + 'T12:00:00Z');
  if (isNaN(date.getTime()) || date.toISOString().slice(0,10) !== value) _matrixError('INVALID_DATE', 'La fecha no existe.');
  return value;
}
function _matrixMonth(title) {
  const months = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  const index = months.indexOf(_matrixNorm(title).split(/\s+/)[0]);
  if (index < 0) return null;
  const year = String(title).match(/\b(20\d{2})\b/);
  return { month: index + 1, year: year ? Number(year[1]) : MATRIX_CALENDAR.baseYear };
}
function _matrixAccounts() {
  const res = getUsersList();
  if (res.status !== 'success') _matrixError('USER_MAPPING', 'No se pudo comprobar la lista de usuarios.');
  const map = {};
  const usersList = res.data || [];
  Object.keys(MATRIX_CALENDAR.accounts).forEach(alias => {
    const targetName = _matrixNorm(MATRIX_CALENDAR.accounts[alias]);
    const aliasNorm = _matrixNorm(alias);
    // 1. Coincidencia directa por código de usuario (TL, TM, TB, TS, TN, etc.)
    let candidate = usersList.find(u => _matrixNorm(u.user) === aliasNorm);
    // 2. Si no, por nombre o usuario asignado en accounts
    if (!candidate) {
      candidate = usersList.find(u => _matrixNorm(u.user) === targetName || _matrixNorm(u.name) === targetName);
    }
    // 3. Fallback específico para TL -> Francisco Javier
    if (!candidate && (aliasNorm === 'tl' || targetName.includes('javier'))) {
      candidate = usersList.find(u => _matrixNorm(u.name).includes('francisco') || _matrixNorm(u.user) === 'tl');
    }
    // 4. Asignar candidato o fallback seguro
    map[alias] = candidate || { user: alias, name: MATRIX_CALENDAR.accounts[alias] };
  });
  return map;
}
function _matrixHex(cell) {
  const format = cell.userEnteredFormat || {};
  const rgb = format.backgroundColorStyle?.rgbColor || format.backgroundColor || {red:1,green:1,blue:1};
  return '#' + ['red','green','blue'].map(key => Math.round((rgb[key] || 0) * 255).toString(16).padStart(2, '0')).join('');
}
function _matrixCategory(cell, text) {
  const marker = String(cell.note || '').match(/\[XIAOMI_CATEGORY:([a-z]+):([a-f0-9]+):(#[a-f0-9]{6})\]/);
  if (marker && MATRIX_CALENDAR.colors[marker[1]] && marker[2] === _matrixTextHash(String(cell.userEnteredValue?.stringValue ?? cell.formattedValue ?? '')) && marker[3] === _matrixHex(cell)) return marker[1];
  const s = _matrixNorm(text);
  const patterns = [['eci', /\beci\b/], ['mm', /\bmm\b|media\s?markt/], ['crf', /\bcrf\b|carrefour/], ['mistores', /xiaomi stores?|mi stores?/], ['osp', /\bosp\b|orange/], ['vdf', /\bvdf\b|vodafone/], ['mmy', /yoigo|mas movil/], ['tme', /telefonica|\btme\b/]];
  const match = patterns.find(pair => pair[1].test(s));
  if (match) return match[0];
  const color = _matrixHex(cell);
  return Object.keys(MATRIX_CALENDAR.colors).find(key => MATRIX_CALENDAR.colors[key] === color) || 'otros';
}
function _matrixTextHash(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text,Utilities.Charset.UTF_8).map(b=>(b & 255).toString(16).padStart(2,'0')).join('');
}
function _matrixText(cell) {
  let text = String(cell.userEnteredValue?.stringValue ?? cell.formattedValue ?? '').trim();
  const links = new Set([cell.hyperlink, ...(cell.textFormatRuns || []).map(run => run.format?.link?.uri)].filter(url => /^https?:\/\//i.test(url || '')));
  links.forEach(url => { if (text && !text.includes(url)) text += '\n' + url; });
  return text;
}
function _matrixVersion(day) {
  const source = day.slots.map(slot => slot.row + ':' + slot.col + ':' + _matrixText(slot.cell)).join('|');
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, source, Utilities.Charset.UTF_8).map(b => (b & 255).toString(16).padStart(2,'0')).join('');
}
function _matrixCacheKey(start, end) {
  return "MATRIX_WEEKLY_" + _digest(start + "|" + end);
}
function _matrixInvalidateWeeklyCache(dates) {
  const cache = CacheService.getScriptCache();
  const currentYear = (new Date()).getFullYear();
  const years = new Set([currentYear - 1, currentYear, currentYear + 1]);
  if (Array.isArray(dates)) {
    dates.forEach(function(d) {
      const m = String(d || '').match(/^(\d{4})-/);
      if (m) years.add(parseInt(m[1], 10));
    });
  }
  years.forEach(function(y) {
    _removeCachedChunks(cache, _matrixCacheKey(y + "-01-01", y + "-12-31"));
  });
}
function _matrixRead(start, end) {
  _matrixISO(start); _matrixISO(end);
  if (start > end) _matrixError('INVALID_DATE', 'El intervalo no es válido.');
  const accounts = _matrixAccounts();
  
  if (typeof Sheets !== 'undefined') {
    try {
      const meta = Sheets.Spreadsheets.get(MATRIX_CALENDAR.spreadsheetId, { fields: 'sheets(properties,merges)' });
      const selected = (meta.sheets || []).filter(sheet => {
        const m = _matrixMonth(sheet.properties.title);
        if (!m) return false;
        const monthStart = m.year + '-' + String(m.month).padStart(2,'0') + '-01';
        const monthEnd = m.year + '-' + String(m.month).padStart(2,'0') + '-' + new Date(Date.UTC(m.year,m.month,0)).getUTCDate();
        return monthStart <= end && monthEnd >= start;
      });
      const ranges = selected.map(sheet => {
        const maxRows = Math.min(180, sheet.properties.gridProperties?.rowCount || 180);
        return "'" + sheet.properties.title.replace(/'/g,"''") + "'!A1:H" + maxRows;
      });
      const data = Sheets.Spreadsheets.get(MATRIX_CALENDAR.spreadsheetId, {
        ranges: ranges,
        fields: 'sheets(properties,merges,data(startRow,startColumn,rowData(values(userEnteredValue,formattedValue,userEnteredFormat(backgroundColor,backgroundColorStyle),hyperlink,note))))'
      });
      const mergesBySheetId = {};
      (meta.sheets || []).forEach(s => { mergesBySheetId[s.properties.sheetId] = s.merges || []; });
      (data.sheets || []).forEach(s => {
        s.merges = mergesBySheetId[s.properties.sheetId] || s.merges || [];
      });
      return _matrixIndex(data.sheets || [], accounts, start, end);
    } catch(sheetsApiErr) {
      console.warn("Sheets API error, falling back to SpreadsheetApp:", sheetsApiErr);
    }
  }
  
  // Fallback seguro nativo con SpreadsheetApp (no requiere activar servicio avanzado)
  return _matrixReadWithSpreadsheetApp(start, end, accounts);
}

function _matrixReadWithSpreadsheetApp(start, end, accounts) {
  const ss = SpreadsheetApp.openById(MATRIX_CALENDAR.spreadsheetId);
  const allSheets = ss.getSheets();
  const sheetsData = [];
  
  allSheets.forEach(sheet => {
    const title = sheet.getName();
    const m = _matrixMonth(title);
    if (!m) return;
    const monthStart = m.year + '-' + String(m.month).padStart(2,'0') + '-01';
    const monthEnd = m.year + '-' + String(m.month).padStart(2,'0') + '-' + new Date(Date.UTC(m.year,m.month,0)).getUTCDate();
    if (monthStart > end || monthEnd < start) return;
    
    const maxRows = Math.min(180, sheet.getLastRow() || 180);
    const range = sheet.getRange(1, 1, maxRows, 8);
    const values = range.getValues();
    const backgrounds = range.getBackgrounds();
    const notes = range.getNotes();
    
    const rowData = [];
    for (let r = 0; r < maxRows; r++) {
      const rowValues = [];
      for (let c = 0; c < 8; c++) {
        const val = values[r] ? values[r][c] : '';
        const bg = (backgrounds[r] && backgrounds[r][c]) ? backgrounds[r][c] : '#ffffff';
        const note = (notes[r] && notes[r][c]) ? notes[r][c] : '';
        
        let red = 1, green = 1, blue = 1;
        if (typeof bg === 'string' && bg.startsWith('#') && bg.length === 7) {
          red = parseInt(bg.slice(1, 3), 16) / 255;
          green = parseInt(bg.slice(3, 5), 16) / 255;
          blue = parseInt(bg.slice(5, 7), 16) / 255;
        }
        
        rowValues.push({
          formattedValue: String(val == null ? '' : val),
          userEnteredValue: { stringValue: String(val == null ? '' : val) },
          userEnteredFormat: {
            backgroundColorStyle: { rgbColor: { red: red, green: green, blue: blue } },
            backgroundColor: { red: red, green: green, blue: blue }
          },
          note: note
        });
      }
      rowData.push({ values: rowValues });
    }
    
    const sheetMerges = [];
    try {
      const mergedRanges = sheet.getMergedRanges();
      mergedRanges.forEach(mr => {
        sheetMerges.push({
          startRowIndex: mr.getRow() - 1,
          endRowIndex: mr.getLastRow(),
          startColumnIndex: mr.getColumn() - 1,
          endColumnIndex: mr.getLastColumn()
        });
      });
    } catch(errMerge) {}
    
    sheetsData.push({
      properties: { title: title, sheetId: sheet.getSheetId() },
      merges: sheetMerges,
      data: [{ startRow: 0, startColumn: 0, rowData: rowData }]
    });
  });
  
  return _matrixIndex(sheetsData, accounts, start, end);
}
function _matrixIndex(sheets, accounts, start, end) {
  const days = {};
  sheets.forEach(sheet => {
    const month = _matrixMonth(sheet.properties.title);
    if (!month) return;
    const rows = sheet.data?.[0]?.rowData || [];
    const cell = (r,c) => rows[r]?.values?.[c] || {};
    const value = (r,c) => String(cell(r,c).formattedValue ?? cell(r,c).userEnteredValue?.stringValue ?? cell(r,c).userEnteredValue?.numberValue ?? '').trim();
    const headers = rows.map((_,r) => /\bW\s*\d{1,2}\b/i.test(value(r,1)) ? r : -1).filter(r => r >= 0);
    headers.forEach((header, h) => {
      const stop = headers[h + 1] ?? rows.length;

      // Dynamically locate dayRow between header + 1 and header + 3
      let dayRow = -1;
      for (let r = header + 1; r <= header + 3 && r < stop; r++) {
        const col0 = value(r, 0);
        if (_matrixAlias(col0) && accounts[_matrixAlias(col0)]) continue;
        const nums = Array.from({length: 7}, (_, c) => Number(value(r, c + 1))).filter(n => Number.isInteger(n) && n >= 1 && n <= 31);
        if (nums.length >= 1) {
          dayRow = r;
          break;
        }
      }
      if (dayRow === -1) return;

      const labels = [];
      for (let r = dayRow + 1; r < stop; r++) {
        const label = value(r, 0);
        if (!label) continue;
        const alias = _matrixAlias(label);
        if (!accounts[alias]) continue; // Ignore non-trainer labels safely
        labels.push({row: r, account: accounts[alias], label: label});
      }

      labels.forEach((label, i) => {
        let limit = labels[i + 1]?.row ?? stop;
        const nameMerge = (sheet.merges || []).find(m => m.startRowIndex === label.row && m.startColumnIndex === 0 && m.endColumnIndex === 1);
        if (nameMerge) limit = Math.min(limit, nameMerge.endRowIndex);
        else if (i === labels.length - 1) {
          while (limit > label.row + 1 && !Array.from({length: 7}, (_, c) => value(limit - 1, c + 1)).some(Boolean)) limit--;
        }

        for (let col = 1; col <= 7; col++) {
          const dayNumber = Number(value(dayRow, col));
          if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > new Date(Date.UTC(month.year, month.month, 0)).getUTCDate()) continue;
          const iso = month.year + '-' + String(month.month).padStart(2, '0') + '-' + String(dayNumber).padStart(2, '0');
          if (iso < start || iso > end) continue;
          const key = iso + ':' + label.account.user;
          if (days[key]) continue; // Prevent crash on accidental day duplicate

          const slots = [];
          for (let r = label.row; r < limit; r++) {
            const merge = (sheet.merges || []).find(m => r >= m.startRowIndex && r < m.endRowIndex && col >= m.startColumnIndex && col < m.endColumnIndex);
            if (merge && (r !== merge.startRowIndex || col !== merge.startColumnIndex)) continue;
            slots.push({sheetId: sheet.properties.sheetId, row: r, col: col, cell: cell(r, col), merged: Boolean(merge)});
          }
          const day = {date: iso, user: label.account.user, slots: slots};
          day.items = slots.filter(slot => _matrixText(slot.cell)).map(slot => ({text: _matrixText(slot.cell), category: _matrixCategory(slot.cell, _matrixText(slot.cell)), native: slot.cell}));
          day.version = _matrixVersion(day);
          days[key] = day;
        }
      });
    });
  });
  return { days: days, users: Object.values(accounts) };
}
function _getCalendarSecret() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty("CALENDAR_FEED_SECRET");
  if (!secret) {
    secret = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty("CALENDAR_FEED_SECRET", secret);
  }
  return secret;
}
function _calendarFeedToken(user) {
  return _digest(_getCalendarSecret() + "|" + String(user || '').trim().toLowerCase()).slice(0, 32);
}
function _attachFeedTokens(res, session) {
  if (!res || !session || !session.user) return res;
  const tokens = {};
  tokens[session.user] = _calendarFeedToken(session.user);
  if (session.role === "Admin") {
    tokens["ALL"] = _calendarFeedToken("ALL");
    (res.users || []).forEach(u => {
      if (u && u.user) tokens[u.user] = _calendarFeedToken(u.user);
    });
  }
  return Object.assign({}, res, { feedTokens: tokens });
}
function _matrixGetWeekly(p, session) {
  const forceRefresh = p.refresh === 'true' || p.refresh === true;
  const cacheKey = _matrixCacheKey(p.start || '', p.end || '');
  const cache = CacheService.getScriptCache();
  if (!forceRefresh) {
    const cached = _readCachedSheet(cache, cacheKey);
    if (cached) return _attachFeedTokens(cached, session);
  }
  const index = _matrixRead(p.start, p.end);
  const schedule = {}, versions = {}, capacities = {};
  Object.values(index.days).forEach(day => {
    if (!schedule[day.date]) schedule[day.date] = {};
    if (!versions[day.date]) versions[day.date] = {};
    if (!capacities[day.date]) capacities[day.date] = {};
    schedule[day.date][day.user] = day.items.map(item => ({ text: item.text, category: item.category }));
    versions[day.date][day.user] = _matrixVersion(day);
    capacities[day.date][day.user] = day.slots.length;
  });
  // Preserve existing absence data without treating the old flat schedule as master.
  let blocks = {};
  try {
    const legacy = getWeeklySchedule(p);
    if (legacy && legacy.status === 'success') {
      blocks = legacy.blocks || {};
    }
  } catch (errLegacy) {
    console.warn("No se pudieron cargar ausencias secundarias:", errLegacy);
  }
  Object.values(index.days).forEach(day => {
    if (!blocks[day.user]) blocks[day.user] = {};
    const block = blocks[day.user];
    if (day.items.some(item => /^FESTIVO\b/i.test(item.text))) block[day.date] = 'FESTIVO';
    if (day.items.some(item => /^VACACIONES\b/i.test(item.text))) {
      const parts = day.date.split('-');
      if (!block.vacationInfo) block.vacationInfo = [];
      block.vacationInfo.push({ fechas: parts[2] + '/' + parts[1] + '/' + parts[0], status: 'Aprobado' });
    }
  });
  const res = { status: 'success', source: 'matrix-v1', schedule: schedule, versions: versions, capacities: capacities, users: index.users, blocks: blocks, syncedAt: new Date().toISOString() };
  _writeCachedSheet(cache, cacheKey, res);
  return _attachFeedTokens(res, session);
}
function _matrixDay(index,date,user,expected,session) {
  _matrixISO(date);
  if (session.role !== 'Admin') {
    const sNorm = _matrixNorm(session.user);
    const uNorm = _matrixNorm(user);
    if (sNorm !== uNorm) {
      const accounts = _matrixAccounts();
      const sAcc = Object.values(accounts).find(a => _matrixNorm(a.user) === sNorm || _matrixNorm(a.name) === sNorm);
      const uAcc = Object.values(accounts).find(a => _matrixNorm(a.user) === uNorm || _matrixNorm(a.name) === uNorm);
      if (!sAcc || !uAcc || sAcc.user !== uAcc.user) {
        _matrixError('FORBIDDEN','Solo puedes modificar tu propia planificación.');
      }
    }
  }
  let day = index.days[date + ':' + user];
  if (!day) {
    const accounts = _matrixAccounts();
    const targetUser = Object.values(accounts).find(a => 
      _matrixNorm(a.user) === _matrixNorm(user) || 
      _matrixNorm(a.name) === _matrixNorm(user)
    );
    if (targetUser) {
      day = index.days[date + ':' + targetUser.user];
    }
  }
  if (!day) _matrixError('CALENDAR_NOT_FOUND','La fecha o el formador (' + user + ') no tiene un bloque en la hoja.');
  if (expected && day.version && String(expected) !== String(day.version)) {
    _matrixError('CALENDAR_CONFLICT', 'Este día ha sido modificado por otro usuario. Recarga el calendario para ver los cambios.');
  }
  if (session.role !== 'Admin') {
    const weekday = new Date(date+'T12:00:00Z').getUTCDay();
    if (weekday === 0 || weekday === 6) _matrixError('FORBIDDEN','No puedes editar fines de semana.');
  }
  let isAbsenceBlocked = day.items.some(i => /^VACACIONES\b/i.test(i.text.trim())) ||
    (session.role !== 'Admin' && day.items.some(i => /^FESTIVO\b/i.test(i.text.trim())));
  if (!isAbsenceBlocked) {
    try {
      const absence = getWeeklySchedule({start:date,end:date});
      if (absence && absence.status === 'success') {
        const b = absence.blocks?.[user] || absence.blocks?.[String(user).toLowerCase()] || {};
        const dayTime = new Date(date+'T12:00:00Z').getTime();
        const leave = (b.vacationInfo || []).some(v => {
          const matches = String(v.fechas || '').match(/\d{1,2}\/\d{1,2}\/\d{2,4}/g) || [];
          const parse = s => {const p=s.split('/').map(Number);return Date.UTC(p[2]<100?p[2]+2000:p[2],p[1]-1,p[0],12);};
          return matches.length && dayTime >= parse(matches[0]) && dayTime <= parse(matches[matches.length-1]);
        });
        if (leave || (session.role !== 'Admin' && b[date] === 'FESTIVO')) {
          isAbsenceBlocked = true;
        }
      }
    } catch(errAbs) {
      console.warn("Could not check absence block, proceeding:", errAbs);
    }
  }
  if (isAbsenceBlocked) {
    _matrixError('FORBIDDEN','El día está bloqueado por ausencia o festivo.');
  }
  return day;
}
function _matrixValidateItems(items,day,trustedNative = false) {
  if (!Array.isArray(items)) _matrixError('INVALID_ITEMS','Las actividades no son válidas.');
  if (items.length > day.slots.length) _matrixError('CAPACITY','Este bloque de la hoja admite ' + day.slots.length + ' actividades. No se ha guardado ni eliminado nada.');
  return items.map(item => {
    const text = String(item?.text || '').trim();
    if (!text || text.length > 10000) _matrixError('INVALID_ITEMS','Escribe una actividad válida de hasta 10.000 caracteres.');
    if (!Object.prototype.hasOwnProperty.call(MATRIX_CALENDAR.colors,item.category)) _matrixError('INVALID_ITEMS','Categoría no válida.');
    if (trustedNative && (item.native?.userEnteredValue?.formulaValue || item.native?.chipRuns?.length)) _matrixError('PROTECTED_STRUCTURE','No se copiarán fórmulas o chips automáticamente.');
    return {text:text,category:item.category,native:trustedNative ? item.native : undefined};
  });
}
function _matrixRequests(day,items) {
  const used = new Set();
  return day.slots.flatMap((slot,i) => {
    const item = items[i];
    const existing = _matrixText(slot.cell);
    if ((!item && !existing) || (item && item.text === existing && item.category === _matrixCategory(slot.cell,existing))) return [];
    if (slot.cell.userEnteredValue?.formulaValue) _matrixError('PROTECTED_STRUCTURE','Una celda contiene fórmula. No se modificará automáticamente.');
    // Reuse original native rich text when unchanged/reordered, including linked labels.
    const previous = day.items.find((p,n)=>!used.has(n) && p.text===item?.text && p.category===item?.category && (used.add(n),true));
    const native = item?.native || previous?.native;
    const value = item ? {userEnteredValue:native?.userEnteredValue || {stringValue:item.text},textFormatRuns:native?.textFormatRuns || []} : {};
    let fields = 'userEnteredValue,textFormatRuns,note';
    const oldNote = String(slot.cell.note || '').replace(/\n?\[XIAOMI_CATEGORY:[^\]]+\]/g,'');
    const background = item && (!existing || item.category !== _matrixCategory(slot.cell,existing)) ? MATRIX_CALENDAR.colors[item.category] : _matrixHex(slot.cell);
    const writtenText = value.userEnteredValue?.stringValue || '';
    value.note = oldNote + (item ? '\n[XIAOMI_CATEGORY:' + item.category + ':' + _matrixTextHash(writtenText) + ':' + background + ']' : '');
    if (item && (!existing || item.category !== _matrixCategory(slot.cell,existing))) {
      const hex = MATRIX_CALENDAR.colors[item.category];
      value.userEnteredFormat = {backgroundColorStyle:{rgbColor:{red:parseInt(hex.slice(1,3),16)/255,green:parseInt(hex.slice(3,5),16)/255,blue:parseInt(hex.slice(5,7),16)/255}}};
      fields += ',userEnteredFormat.backgroundColorStyle';
    }
    return [{updateCells:{range:{sheetId:slot.sheetId,startRowIndex:slot.row,endRowIndex:slot.row+1,startColumnIndex:slot.col,endColumnIndex:slot.col+1},rows:[{values:[value]}],fields:fields}}];
  });
}
function _matrixSaveAssignment(req,session) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const index = _matrixRead(req.date,req.date);
    const day = _matrixDay(index,req.date,req.user,req.expectedVersion,session);
    const items = _matrixValidateItems(req.items,day);
    const requests = _matrixRequests(day,items);
    if (requests.length) _matrixExecuteRequests(requests);
    _matrixInvalidateWeeklyCache([req.date]);
    return {status:'success',source:'matrix-v1'};
  } finally {lock.releaseLock();}
}
function _matrixTransfer(req,session) {
  if (req.mode !== 'copy' && req.mode !== 'move') _matrixError('INVALID_ITEMS','Acción no válida.');
  _matrixISO(req.sourceDate); _matrixISO(req.targetDate);
  if (req.sourceDate === req.targetDate && req.sourceUser === req.targetUser) _matrixError('INVALID_ITEMS','Origen y destino son el mismo día.');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const index = _matrixRead(req.sourceDate < req.targetDate ? req.sourceDate : req.targetDate, req.sourceDate > req.targetDate ? req.sourceDate : req.targetDate);
    const source = _matrixDay(index,req.sourceDate,req.sourceUser,req.sourceVersion,session);
    const target = _matrixDay(index,req.targetDate,req.targetUser,req.targetVersion,session);
    const itemIdx = Number(req.itemIndex);
    const selected = req.isFullDay ? source.items : source.items.filter((_,i)=>i===itemIdx);
    if (!selected.length) _matrixError('INVALID_ITEMS','La actividad de origen ya no existe.');
    const destination = _matrixValidateItems(target.items.concat(selected),target,true);
    const remainder = req.isFullDay ? [] : source.items.filter((_,i)=>i!==itemIdx);
    const requests = _matrixRequests(target,destination).concat(req.mode === 'move' ? _matrixRequests(source,remainder) : []);
    // One atomic Sheets batch: no independent deletion of the source.
    if (requests.length) _matrixExecuteRequests(requests);
    _matrixInvalidateWeeklyCache([req.sourceDate, req.targetDate]);
    return {status:'success',source:'matrix-v1'};
  } finally {lock.releaseLock();}
}
function _matrixExecuteRequests(requests) {
  if (!requests || !requests.length) return;
  if (typeof Sheets !== 'undefined') {
    try {
      Sheets.Spreadsheets.batchUpdate({requests:requests}, MATRIX_CALENDAR.spreadsheetId);
      return;
    } catch(errBatch) {
      console.warn("batchUpdate Sheets API failed, falling back to SpreadsheetApp:", errBatch);
    }
  }
  const ss = SpreadsheetApp.openById(MATRIX_CALENDAR.spreadsheetId);
  const sheetMap = {};
  ss.getSheets().forEach(s => { sheetMap[s.getSheetId()] = s; });
  requests.forEach(req => {
    const uc = req.updateCells;
    if (!uc || !uc.range) return;
    const sheet = sheetMap[uc.range.sheetId];
    if (!sheet) return;
    const row = uc.range.startRowIndex + 1;
    const col = uc.range.startColumnIndex + 1;
    const cell = sheet.getRange(row, col);
    const valObj = uc.rows?.[0]?.values?.[0] || {};
    const strVal = valObj.userEnteredValue?.stringValue ?? '';
    cell.setValue(strVal);
    if (valObj.note !== undefined) cell.setNote(valObj.note);
    if (valObj.userEnteredFormat?.backgroundColorStyle?.rgbColor) {
      const rgb = valObj.userEnteredFormat.backgroundColorStyle.rgbColor;
      const hex = '#' + [rgb.red||0, rgb.green||0, rgb.blue||0].map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('');
      cell.setBackground(hex);
    }
  });
  SpreadsheetApp.flush();
}

// Read-only deployment preflight: run manually after enabling the Sheets service.
function matrixCalendarPreflight() {
  const index = _matrixRead('2026-10-01','2026-10-31');
  const result = {users:index.users.map(u=>u.user),days:Object.keys(index.days).length};
  console.log(JSON.stringify(result));
  return result;
}

function _generateCalendarFeed(p) {
  const user = String(p.user || '').trim();
  if (!user) {
    return ContentService.createTextOutput("Error: Usuario no especificado").setMimeType(ContentService.MimeType.TEXT);
  }
  const feedKey = String(p.k || p.key || '').trim();
  if (!feedKey || feedKey !== _calendarFeedToken(user)) {
    return ContentService.createTextOutput("Acceso denegado: enlace de calendario no válido o revocado.").setMimeType(ContentService.MimeType.TEXT);
  }
  const year = parseInt(p.year || '', 10) || (new Date()).getFullYear();
  const start = year + "-01-01";
  const end = year + "-12-31";
  const isAll = user.toUpperCase() === 'ALL' || _isAdminUser(user);

  let targetUser = user;
  let targetName = isAll ? 'Equipo Completo' : user;
  const userNamesMap = {};
  try {
    const accounts = _matrixAccounts();
    Object.values(accounts).forEach(a => {
      userNamesMap[_matrixNorm(a.user)] = a.name || a.user;
    });
    if (!isAll) {
      const sNorm = _matrixNorm(user);
      const matched = Object.values(accounts).find(a => _matrixNorm(a.user) === sNorm || _matrixNorm(a.name) === sNorm);
      if (matched) {
        targetUser = matched.user;
        targetName = matched.name || matched.user;
      }
    }
  } catch(e) {}

  const weekly = _matrixGetWeekly({ start: start, end: end });
  const schedule = Object.assign({}, (weekly && weekly.schedule) ? weekly.schedule : {});
  if ((new Date()).getMonth() >= 10) {
    try {
      const nextWeekly = _matrixGetWeekly({ start: (year + 1) + "-01-01", end: (year + 1) + "-12-31" });
      if (nextWeekly && nextWeekly.schedule) {
        Object.keys(nextWeekly.schedule).forEach(d => {
          if (d.indexOf((year + 1) + "-01") === 0 || d.indexOf((year + 1) + "-02") === 0) {
            schedule[d] = nextWeekly.schedule[d];
          }
        });
      }
    } catch (nextErr) {}
  }
  const events = [];
  const nowStr = Utilities.formatDate(new Date(), "UTC", "yyyyMMdd'T'HHmmss'Z'");

  Object.keys(schedule).sort().forEach(date => {
    if (date.indexOf(String(year)) !== 0 && date.indexOf(String(year + 1)) !== 0) return;
    const daySchedule = schedule[date] || {};
    const parts = date.split('-');
    const dStart = parts[0] + parts[1] + parts[2];
    const nextDate = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]) + 1));
    const dEnd = Utilities.formatDate(nextDate, "UTC", "yyyyMMdd");

    Object.keys(daySchedule).forEach(dayUser => {
      if (!isAll && _matrixNorm(dayUser) !== _matrixNorm(targetUser)) return;
      const uDisplay = userNamesMap[_matrixNorm(dayUser)] || dayUser;
      (daySchedule[dayUser] || []).forEach((item, idx) => {
        const text = String(item.text || '').trim();
        if (!text || /^VACACIONES|^FESTIVO/i.test(text)) return;

        const uid = "xiaomi-" + date + "-" + idx + "-" + _matrixTextHash(dayUser + ":" + text).slice(0, 8) + "@xiaomitrainer";
        const rawSummary = isAll ? "[" + uDisplay + "] " + text : text;
        const cleanSummary = rawSummary.replace(/[\r\n]+/g, ' - ').replace(/,/g, '\\,').replace(/;/g, '\\;');
        const cat = String(item.category || 'otros').toUpperCase();

        events.push([
          "BEGIN:VEVENT",
          "UID:" + uid,
          "DTSTAMP:" + nowStr,
          "DTSTART;VALUE=DATE:" + dStart,
          "DTEND;VALUE=DATE:" + dEnd,
          "SUMMARY:" + cleanSummary,
          "DESCRIPTION:Formación Xiaomi (" + cat + ") - " + cleanSummary,
          "CATEGORIES:" + cat,
          "STATUS:CONFIRMED",
          "TRANSP:OPAQUE",
          "BEGIN:VALARM",
          "ACTION:DISPLAY",
          "DESCRIPTION:Recordatorio de formación: " + cleanSummary,
          "TRIGGER:-PT1H",
          "END:VALARM",
          "END:VEVENT"
        ].join("\r\n"));
      });
    });
  });

  const calName = "Xiaomi Formaciones - " + targetName;
  const icsLines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Xiaomi Trainer Platform//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:" + calName,
    "X-WR-TIMEZONE:Europe/Madrid"
  ];
  if (events.length > 0) icsLines.push(events.join("\r\n"));
  icsLines.push("END:VCALENDAR");

  return ContentService.createTextOutput(icsLines.join("\r\n"))
    .setMimeType(ContentService.MimeType.ICAL);
}

// ==================================================
// XIAOMI STORE INSIGHT (V55.0 - Almacenamiento Privado)
// ==================================================

function _getOrCreateInsightSheet(ss, sheetName, headers) {
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.appendRow(headers);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
  }
  return sheet;
}

function getStoreInsightState(p, session) {
  try {
    const ss = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
    const mapSheet = _getOrCreateInsightSheet(ss, CONFIG.STORE_MAP_SHEET_NAME, ["storeCode", "chain", "excelName", "appAlias", "region", "cluster", "owner", "status", "updatedBy", "updatedAt"]);
    const snapSheet = _getOrCreateInsightSheet(ss, CONFIG.SALES_SNAPSHOTS_SHEET_NAME, ["key", "storeCode", "chain", "storeName", "region", "cluster", "isoYear", "isoWeek", "gama", "target", "sellOut", "daysReported", "owner", "updatedAt"]);
    const caseSheet = _getOrCreateInsightSheet(ss, CONFIG.INSIGHT_CASES_SHEET_NAME, ["caseId", "storeCode", "gama", "status", "detectedSignal", "contextCheck", "actionTaken", "observableBehavior", "reviewDate", "updatedBy", "updatedAt"]);
    const logSheet = _getOrCreateInsightSheet(ss, CONFIG.INSIGHT_AUDIT_SHEET_NAME, ["at", "status", "sourceSheet", "inserted", "updated", "skippedSubtotals", "formulaErrors", "reason", "user"]);

    const toObjects = function(sheet) {
      const vals = sheet.getDataRange().getValues();
      if (!vals || vals.length <= 1) return [];
      const hdrs = vals[0].map(function(h) { return String(h || "").trim(); });
      const out = [];
      for (let i = 1; i < vals.length; i++) {
        if (!vals[i].some(function(c) { return c !== "" && c !== null; })) continue;
        const obj = {};
        hdrs.forEach(function(h, idx) { if (h) obj[h] = vals[i][idx]; });
        out.push(obj);
      }
      return out;
    };

    const props = PropertiesService.getScriptProperties();
    const effectiveSourceId = props.getProperty("SALES_SOURCE_SS_ID") || CONFIG.SALES_SOURCE_SS_ID || "";
    let lastSyncMeta = null;
    try {
      const rawMeta = props.getProperty("SALES_LAST_SYNC_META");
      if (rawMeta) lastSyncMeta = JSON.parse(rawMeta);
    } catch (metaErr) {}

    let snapshots = toObjects(snapSheet);
    let syncError = "";
    const todayIso = Utilities ? (function() { const d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); })() : "";
    const isFriday = (new Date()).getDay() === 5;
    const syncedToday = lastSyncMeta && String(lastSyncMeta.at || "").slice(0, 10) === todayIso;
    if (effectiveSourceId && (snapshots.length === 0 || (isFriday && !syncedToday))) {
      try {
        const autoRes = syncSalesFromGoogleSheet({ spreadsheetId: effectiveSourceId, saveAsDefault: true }, { user: snapshots.length === 0 ? "AUTO_INITIAL_SYNC" : "AUTO_FRIDAY_ON_READ", role: "Admin" });
        if (autoRes && autoRes.status === "success") {
          snapshots = toObjects(snapSheet);
          const rawMetaAfter = props.getProperty("SALES_LAST_SYNC_META");
          if (rawMetaAfter) lastSyncMeta = JSON.parse(rawMetaAfter);
        } else if (autoRes && autoRes.message) {
          syncError = autoRes.message;
        }
      } catch (autoErr) {
        syncError = autoErr.toString();
      }
    }

    const storeMap = toObjects(mapSheet);
    const aliasToCode = {};
    storeMap.forEach(function(m) {
      if (String(m.status || "").toLowerCase() === "approved" && m.storeCode) {
        if (m.appAlias) aliasToCode[String(m.appAlias).trim().toLowerCase()] = String(m.storeCode).trim().toUpperCase();
        if (m.excelName) aliasToCode[String(m.excelName).trim().toLowerCase()] = String(m.storeCode).trim().toUpperCase();
      }
    });

    const completedReports = [];
    try {
      const repSheet = ss.getSheetByName(CONFIG.REPORTES_SHEET_NAME);
      if (repSheet) {
        const repColMap = _getColMap(repSheet);
        const repVals = _getValuesCached(CONFIG.REPORTES_SS_ID, CONFIG.REPORTES_SHEET_NAME, false);
        for (let r = Math.max(1, repVals.length - 400); r < repVals.length; r++) {
          const row = repVals[r];
          const rawCode = repColMap.STORE_CODE !== undefined ? String(row[repColMap.STORE_CODE] || "").trim().toUpperCase() : "";
          const distName = repColMap.DISTRIBUIDOR !== undefined ? String(row[repColMap.DISTRIBUIDOR] || "").trim().toLowerCase() : "";
          const resolvedCode = rawCode || (distName ? (aliasToCode[distName] || "") : "");
          if (!resolvedCode) continue;
          const fVal = repColMap.FECHA !== undefined ? row[repColMap.FECHA] : "";
          const fDate = fVal instanceof Date ? fVal : parseDateStable(fVal);
          const fIso = fDate ? (fDate.getFullYear() + "-" + ("0" + (fDate.getMonth() + 1)).slice(-2) + "-" + ("0" + fDate.getDate()).slice(-2)) : String(fVal || "");
          completedReports.push({
            storeCode: resolvedCode,
            fecha: fIso,
            contenidos: repColMap.CONTENIDOS !== undefined ? String(row[repColMap.CONTENIDOS] || "") : ""
          });
        }
      }
    } catch (repErr) {}

    const calCtx = _fetchCalendarioWeeklyContext(storeMap);

    return {
      status: "success",
      sourceConfigured: Boolean(effectiveSourceId),
      syncError: syncError,
      lastSyncMeta: lastSyncMeta,
      agendaConnected: calCtx.agendaConnected,
      calendarEvents: calCtx.calendarEvents,
      blockedDays: calCtx.blockedDays,
      calendarTeam: calCtx.calendarTeam || [],
      calendarWebUrl: CONFIG.CALENDARIO_WEB_URL,
      storeMap: storeMap,
      snapshots: snapshots,
      cases: toObjects(caseSheet),
      completedReports: completedReports,
      importLog: toObjects(logSheet).slice(-20)
    };
  } catch (e) {
    return { status: "error", message: e.toString() };
  }
}

function importSalesSnapshot(req, session) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const sourceSheet = String(req.sourceSheet || "").trim().toUpperCase();
    const rows = req.rows;
    const ss = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
    const snapHeaders = ["key", "storeCode", "chain", "storeName", "region", "cluster", "isoYear", "isoWeek", "gama", "target", "sellOut", "daysReported", "owner", "updatedAt"];
    const logHeaders = ["at", "status", "sourceSheet", "inserted", "updated", "skippedSubtotals", "formulaErrors", "reason", "user"];

    lock.waitLock(10000);
    locked = true;

    const snapSheet = _getOrCreateInsightSheet(ss, CONFIG.SALES_SNAPSHOTS_SHEET_NAME, snapHeaders);
    const logSheet = _getOrCreateInsightSheet(ss, CONFIG.INSIGHT_AUDIT_SHEET_NAME, logHeaders);
    const nowIso = new Date().toISOString();

    if (sourceSheet === "AM - WEEKLY" || !Array.isArray(rows) || rows.length === 0) {
      const reason = sourceSheet === "AM - WEEKLY" ? "BLOCKED_SHEET_AM_WEEKLY" : "EMPTY_OR_INVALID_BATCH";
      logSheet.appendRow([nowIso, "rollback", sourceSheet || "UNKNOWN", 0, 0, 0, 0, reason, session.user]);
      return { status: "error", code: "IMPORT_ROLLBACK", message: "Importación abortada (" + reason + "). Se mantiene el último corte válido." };
    }

    const existing = snapSheet.getDataRange().getValues();
    const keyToIdx = {};
    for (let i = 1; i < existing.length; i++) {
      const k = String(existing[i][0] || "").trim();
      if (k) keyToIdx[k] = i;
    }

    let inserted = 0, updated = 0, skippedSubtotals = 0, formulaErrors = 0;
    const errTokens = ["#REF!", "#DIV/0!", "#N/A", "#VALUE!", "#NAME?", "#NUM!"];
    const toNumOrEmpty = function(v) {
      if (v === null || v === undefined || v === "") return "";
      const s = String(v).trim().toUpperCase();
      if (errTokens.indexOf(s) !== -1) { formulaErrors++; return ""; }
      const n = Number(s.replace(",", "."));
      return isNaN(n) ? "" : n;
    };

    rows.forEach(function(r) {
      if (!r || typeof r !== "object") return;
      const code = String(r.storeCode || "").trim().toUpperCase();
      const sName = String(r.storeName || "").trim();
      const upperName = sName.toUpperCase();
      if (upperName === "TOTAL" || upperName.indexOf("TOTAL ") === 0 || code === "TOTAL") {
        skippedSubtotals++;
        return;
      }
      const isoYear = Number(r.isoYear);
      const isoWeek = Number(r.isoWeek);
      if (!code || isNaN(isoYear) || isNaN(isoWeek)) return;
      const gama = String(r.gama || "ALL_MODELS").trim().toUpperCase();
      const key = code + "|" + isoYear + "|" + isoWeek + "|" + gama;
      const rowArr = [
        key, code, String(r.chain || "").trim().toUpperCase(), sName,
        String(r.region || "").trim(), String(r.cluster || "").trim(),
        isoYear, isoWeek, gama, toNumOrEmpty(r.target), toNumOrEmpty(r.sellOut),
        (r.daysReported === null || r.daysReported === undefined || r.daysReported === "") ? "" : Number(r.daysReported),
        String(r.owner || "").trim(), nowIso
      ];
      if (Object.prototype.hasOwnProperty.call(keyToIdx, key)) {
        existing[keyToIdx[key]] = rowArr;
        updated++;
      } else {
        keyToIdx[key] = existing.length;
        existing.push(rowArr);
        inserted++;
      }
    });

    if (existing.length > 1) {
      snapSheet.getRange(1, 1, existing.length, snapHeaders.length).setValues(existing);
    }
    logSheet.appendRow([nowIso, "ok", sourceSheet || "CSV", inserted, updated, skippedSubtotals, formulaErrors, "", session.user]);
    return { status: "success", audit: { inserted: inserted, updated: updated, skippedSubtotals: skippedSubtotals, formulaErrors: formulaErrors } };
  } catch (e) {
    return { status: "error", message: e.toString() };
  } finally {
    if (locked) {
      try { SpreadsheetApp.flush(); } catch (err) {}
      lock.releaseLock();
    }
  }
}

function _extractSpreadsheetId(input) {
  const s = String(input || "").trim();
  if (!s) return "";
  const urlMatch = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
  if (urlMatch) return urlMatch[1];
  if (/^[a-zA-Z0-9_-]{20,}$/.test(s)) return s;
  return "";
}

function configureWeeklySalesSheet(urlOrId) {
  const ssId = _extractSpreadsheetId(urlOrId);
  if (!ssId) throw new Error("ID o enlace de Google Sheet no válido.");
  PropertiesService.getScriptProperties().setProperty("SALES_SOURCE_SS_ID", ssId);
  return { status: "success", spreadsheetId: ssId };
}

function _defaultTrainerForRegion(region) {
  const r = String(region || "").trim().toLowerCase();
  if (r === "center" || r === "centro") return "TM1";
  if (r === "east" || r === "este" || r === "levante") return "TL1";
  if (r === "northeast" || r === "noreste" || r === "cataluña") return "TB1";
  if (r === "south" || r === "sur" || r === "canary islands" || r === "canarias") return "TS1";
  if (r === "north" || r === "norte") return "TN1";
  return "";
}

function _detectReportedDaysFromDailySheet(dailySheet) {
  if (!dailySheet) return null;
  try {
    const vals = dailySheet.getDataRange().getValues();
    if (!vals || vals.length < 3) return null;
    let hdrIdx = -1;
    for (let i = 0; i < Math.min(vals.length, 8); i++) {
      const rowUp = vals[i].map(function(h) { return String(h || "").trim().toUpperCase(); });
      if (rowUp.indexOf("MONDAY") !== -1 && rowUp.indexOf("SUNDAY") !== -1) { hdrIdx = i; break; }
    }
    if (hdrIdx === -1) return null;
    const hdr = vals[hdrIdx].map(function(h) { return String(h || "").trim().toUpperCase(); });
    const dayNames = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
    const dayCols = dayNames.map(function(dn) { return hdr.indexOf(dn); });
    if (dayCols.some(function(c) { return c === -1; })) return null;

    let activeDays = 0;
    for (let d = 0; d < dayCols.length; d++) {
      const colIdx = dayCols[d];
      let hasSales = false;
      for (let r = hdrIdx + 1; r < Math.min(vals.length, hdrIdx + 25); r++) {
        const val = Number(vals[r][colIdx]);
        if (!isNaN(val) && val > 0) { hasSales = true; break; }
      }
      if (hasSales) activeDays = d + 1;
    }
    return activeDays > 0 ? activeDays : null;
  } catch (e) {
    return null;
  }
}

function _fetchCalendarioWeeklyContext(storeMap) {
  const props = PropertiesService.getScriptProperties();
  const baseUrl = props.getProperty("CALENDARIO_WEBAPP_URL") || CONFIG.CALENDARIO_WEBAPP_URL || "";
  if (!baseUrl || typeof UrlFetchApp === "undefined") {
    return { agendaConnected: false, calendarEvents: [], blockedDays: {}, calendarTeam: [] };
  }
  const cache = CacheService.getScriptCache();
  try {
    const cachedRaw = cache.get("CAL_WEEKLY_CTX_V1");
    if (cachedRaw) {
      const cachedParsed = JSON.parse(cachedRaw);
      if (cachedParsed && cachedParsed.agendaConnected) return cachedParsed;
    }
  } catch (cacheReadErr) {}
  try {
    const sep = baseUrl.indexOf("?") !== -1 ? "&" : "?";
    const resp = UrlFetchApp.fetch(baseUrl + sep + "action=weeklyContext", { muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) {
      return { agendaConnected: false, calendarEvents: [], blockedDays: {}, calendarTeam: [] };
    }
    const parsed = JSON.parse(resp.getContentText() || "{}");
    if (!parsed || parsed.ok !== true || !Array.isArray(parsed.events)) {
      return { agendaConnected: false, calendarEvents: [], blockedDays: {}, calendarTeam: [] };
    }
    const approvedMap = (storeMap || []).filter(function(m) {
      return String(m.status || "").toLowerCase() === "approved" && m.storeCode;
    });
    const now = new Date();
    const minIso = (function() { const d = new Date(now.getTime() - 14 * 86400000); return d.toISOString().slice(0, 10); })();
    const maxIso = (function() { const d = new Date(now.getTime() + 35 * 86400000); return d.toISOString().slice(0, 10); })();

    const events = parsed.events.filter(function(ev) {
      const ds = String(ev.date || "");
      return !ds || (ds >= minIso && ds <= maxIso);
    }).map(function(ev) {
      let resolvedCode = "";
      const noteMatch = String(ev.notes || "").match(/\[STORE_CODE:([A-Z0-9_-]+)\]/i);
      if (noteMatch) {
        resolvedCode = noteMatch[1].toUpperCase();
      } else {
        const hay = (String(ev.title || "") + " " + String(ev.location || "")).toLowerCase();
        const found = approvedMap.find(function(m) {
          const a = String(m.appAlias || "").trim().toLowerCase();
          const e = String(m.excelName || "").trim().toLowerCase();
          return (a && hay.indexOf(a) !== -1) || (e && hay.indexOf(e) !== -1);
        });
        if (found) resolvedCode = String(found.storeCode).trim().toUpperCase();
      }
      return {
        id: String(ev.id || ""),
        title: String(ev.title || ""),
        memberId: String(ev.memberId || "COORD"),
        channelId: String(ev.channelId || ""),
        date: String(ev.date || ""),
        startTime: String(ev.startTime || ""),
        endTime: String(ev.endTime || ""),
        allDay: Boolean(ev.allDay),
        location: String(ev.location || ""),
        tentative: Boolean(ev.tentative),
        storeCode: resolvedCode
      };
    });

    const calendarTeam = Array.isArray(parsed.team)
      ? parsed.team.map(function(t) { return { id: String(t.id || ""), name: String(t.name || t.id || "") }; }).filter(function(t) { return Boolean(t.id); })
      : [];

    const out = { agendaConnected: true, calendarEvents: events, blockedDays: parsed.blockedDays || {}, calendarTeam: calendarTeam };
    try { cache.put("CAL_WEEKLY_CTX_V1", JSON.stringify(out), 300); } catch (cacheWriteErr) {}
    return out;
  } catch (e) {
    return { agendaConnected: false, calendarEvents: [], blockedDays: {}, calendarTeam: [] };
  }
}

function _extractRowsFromSalesSpreadsheet(sourceSs) {
  const title = String(sourceSs.getName() || "");
  const yearMatch = title.match(/\b(20\d{2})\b/);
  const weekMatch = title.match(/\bW(\d{1,2})\b/i);
  const detectedYear = yearMatch ? Number(yearMatch[1]) : (new Date()).getFullYear();

  const revSheet = sourceSs.getSheetByName("REVENUE");
  const soSheet = sourceSs.getSheetByName("SO");
  const dailySheet = sourceSs.getSheetByName("Daily-ALL MODELS");
  if (!soSheet) throw new Error("Falta la pestaña obligatoria 'SO' en el Google Sheet.");

  const hasTitleWeek = Boolean(weekMatch);
  let detectedWeek = hasTitleWeek ? Number(weekMatch[1]) : 0;
  const revBlocks = [];
  let revVals = null;
  let revSubIdx = -1;
  if (revSheet) {
    revVals = revSheet.getDataRange().getValues();
    for (let i = 0; i < Math.min(revVals.length, 6); i++) {
      const rowUp = revVals[i].map(function(h) { return String(h || "").trim().toUpperCase(); });
      if (rowUp.indexOf("STORE CODE") !== -1 && rowUp.indexOf("REVENUE") !== -1) { revSubIdx = i; break; }
    }
    if (revSubIdx >= 1) {
      const wRow = revVals[revSubIdx - 1];
      for (let c = 0; c < wRow.length; c++) {
        const lbl = String(wRow[c] || "").trim().toUpperCase();
        const wm = lbl.match(/^W(\d{1,2})$/);
        if (wm) {
          const wNum = Number(wm[1]);
          if (!hasTitleWeek && wNum > detectedWeek) detectedWeek = wNum;
          revBlocks.push({ label: lbl, isoWeek: wNum, startCol: c });
        }
      }
    }
  }
  if (!detectedWeek) detectedWeek = 51;
  const daysReported = _detectReportedDaysFromDailySheet(dailySheet);

  const errTokens = ["#REF!", "#DIV/0!", "#N/A", "#VALUE!", "#NAME?", "#NUM!"];
  const cleanCell = function(v) {
    if (v === null || v === undefined || v === "") return "";
    if (typeof v === "string" && errTokens.indexOf(v.trim().toUpperCase()) !== -1) return v.trim().toUpperCase();
    return v;
  };
  const isSubtotal = function(code, name) {
    const c = String(code || "").trim().toUpperCase();
    const n = String(name || "").trim().toUpperCase();
    return c === "TOTAL" || n === "TOTAL" || n.indexOf("TOTAL ") === 0 || n === "SUBTOTAL";
  };

  const rows = [];
  const storesMeta = {};

  // 1. Parse current week from SO by header labels (auto-detect header row)
  const soVals = soSheet.getDataRange().getValues();
  if (soVals.length < 3) throw new Error("La pestaña 'SO' no contiene filas suficientes.");
  let soHdrIdx = -1;
  for (let i = 0; i < Math.min(soVals.length, 8); i++) {
    const rowUp = soVals[i].map(function(h) { return String(h || "").trim().toUpperCase(); });
    if (rowUp.indexOf("STORE CODE") !== -1 && (rowUp.indexOf("RETAILER") !== -1 || rowUp.some(function(h) { return h.indexOf("TGT ALL MODELS") !== -1; }))) {
      soHdrIdx = i;
      break;
    }
  }
  if (soHdrIdx === -1) throw new Error("No se encontró la fila de cabeceras en la pestaña 'SO'.");
  const soHdr = soVals[soHdrIdx].map(function(h) { return String(h || "").trim().toUpperCase(); });
  const cCode = soHdr.indexOf("STORE CODE");
  const cRet = soHdr.indexOf("RETAILER");
  const cName = soHdr.findIndex(function(h) { return h === "STORE NAME"; });
  const cReg = soHdr.indexOf("REGION");
  const cTgtAll = soHdr.findIndex(function(h) { return h.indexOf("TGT ALL MODELS") !== -1; });
  const cSoAll = soHdr.findIndex(function(h) { return h === "SO AL MODELS" || h === "SO ALL MODELS"; });
  const cTgtX18 = soHdr.findIndex(function(h) { return h.indexOf("TTL TGT X18") !== -1; });
  const cSoX18 = soHdr.findIndex(function(h) { return h === "SI XIAOMI 18 SERIES" || h === "SO XIAOMI 18 SERIES"; });

  if (cCode === -1 || cTgtAll === -1 || cSoAll === -1) {
    throw new Error("Columnas obligatorias no encontradas en la pestaña 'SO'.");
  }

  for (let r = soHdrIdx + 1; r < soVals.length; r++) {
    const row = soVals[r];
    const code = String(row[cCode] || "").trim().toUpperCase();
    const sName = cName !== -1 ? String(row[cName] || "").trim() : "";
    if (!code && !sName) continue;
    if (isSubtotal(code, sName) || !code) continue;
    const chain = cRet !== -1 ? String(row[cRet] || "").trim().toUpperCase() : "";
    const region = cReg !== -1 ? String(row[cReg] || "").trim() : "";
    const owner = _defaultTrainerForRegion(region);

    storesMeta[code] = { storeCode: code, chain: chain, excelName: sName, region: region, cluster: region, owner: owner };

    rows.push({
      storeCode: code, chain: chain, storeName: sName, region: region, cluster: region,
      isoYear: detectedYear, isoWeek: detectedWeek, gama: "ALL_MODELS",
      target: cleanCell(row[cTgtAll]), sellOut: cleanCell(row[cSoAll]),
      daysReported: daysReported, owner: owner
    });

    if (cTgtX18 !== -1 && cSoX18 !== -1) {
      rows.push({
        storeCode: code, chain: chain, storeName: sName, region: region, cluster: region,
        isoYear: detectedYear, isoWeek: detectedWeek, gama: "X18_SERIES",
        target: cleanCell(row[cTgtX18]), sellOut: cleanCell(row[cSoX18]),
        daysReported: daysReported, owner: owner
      });
    }
  }

  // 2. Parse prior weeks from REVENUE strictly by week label (e.g. W49, W50)
  if (revSheet && revVals && revSubIdx !== -1 && revBlocks.length > 0) {
    const revSub = revVals[revSubIdx].map(function(h) { return String(h || "").trim().toUpperCase(); });
    const rCodeCol = revSub.indexOf("STORE CODE");
    const rRetCol = revSub.indexOf("RETAILER");
    const rNameCol = revSub.findIndex(function(h) { return h === "STORE NAME"; });
    const rRegCol = revSub.indexOf("REGION");

    if (rCodeCol !== -1) {
      for (let r = revSubIdx + 1; r < revVals.length; r++) {
        const row = revVals[r];
        const code = String(row[rCodeCol] || "").trim().toUpperCase();
        const sName = rNameCol !== -1 ? String(row[rNameCol] || "").trim() : "";
        if (!code || isSubtotal(code, sName)) continue;
        const chain = rRetCol !== -1 ? String(row[rRetCol] || "").trim().toUpperCase() : "";
        const region = rRegCol !== -1 ? String(row[rRegCol] || "").trim() : "";
        const owner = _defaultTrainerForRegion(region);

        revBlocks.forEach(function(blk) {
          if (blk.isoWeek === detectedWeek) return;
          let blkYear = detectedYear;
          if (blk.isoWeek >= 48 && detectedWeek <= 5) blkYear = detectedYear - 1;
          else if (blk.isoWeek <= 5 && detectedWeek >= 48) blkYear = detectedYear + 1;
          const sc = blk.startCol;
          rows.push({
            storeCode: code, chain: chain, storeName: sName, region: region, cluster: region,
            isoYear: blkYear, isoWeek: blk.isoWeek, gama: "ALL_MODELS",
            target: cleanCell(row[sc + 1]), sellOut: cleanCell(row[sc + 2]),
            daysReported: 7, owner: owner
          });
        });
      }
    }
  }

  return { rows: rows, detectedYear: detectedYear, detectedWeek: detectedWeek, daysReported: daysReported, storesMeta: storesMeta };
}

function syncSalesFromGoogleSheet(req, session) {
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const providedId = _extractSpreadsheetId((req && (req.sheetUrl || req.spreadsheetId)) || "");
    const ssId = providedId || props.getProperty("SALES_SOURCE_SS_ID") || CONFIG.SALES_SOURCE_SS_ID || "";
    if (!ssId) {
      return { status: "error", message: "No hay Google Sheet semanal configurado. Pega el enlace primero." };
    }
    if (providedId && (!req || req.saveAsDefault !== false)) {
      props.setProperty("SALES_SOURCE_SS_ID", providedId);
    }

    let sourceSs;
    try {
      sourceSs = SpreadsheetApp.openById(ssId);
    } catch (openErr) {
      if (typeof DriveApp !== "undefined") {
        try {
          const f = DriveApp.getFileById(ssId);
          const mime = f.getMimeType();
          if (mime && mime !== "application/vnd.google-apps.spreadsheet") {
            throw new Error("El archivo en Drive es un Excel (.xlsx) sin convertir (" + mime + "). Ábrelo en Google Drive y pulsa 'Archivo → Guardar como Hoja de cálculo de Google'.");
          }
        } catch (drvErr) {
          if (String(drvErr.message || "").indexOf("Guardar como Hoja de cálculo") !== -1) throw drvErr;
        }
      }
      throw openErr;
    }
    const extracted = _extractRowsFromSalesSpreadsheet(sourceSs);
    if (!extracted.rows || extracted.rows.length === 0) {
      throw new Error("No se extrajeron filas válidas del Google Sheet.");
    }

    const importRes = importSalesSnapshot({
      sourceSheet: "GOOGLE_SHEET_W" + extracted.detectedWeek,
      rows: extracted.rows
    }, session);
    if (importRes.status !== "success") return importRes;

    // Seed pending entries in STORE_MASTER_MAP only for brand-new store codes
    const targetSs = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
    const mapHeaders = ["storeCode", "chain", "excelName", "appAlias", "region", "cluster", "owner", "status", "updatedBy", "updatedAt"];
    lock.waitLock(10000);
    locked = true;
    const mapSheet = _getOrCreateInsightSheet(targetSs, CONFIG.STORE_MAP_SHEET_NAME, mapHeaders);
    const existingMap = mapSheet.getDataRange().getValues();
    const knownCodes = {};
    for (let i = 1; i < existingMap.length; i++) {
      const k = String(existingMap[i][0] || "").trim().toUpperCase();
      if (k) knownCodes[k] = true;
    }
    const nowIso = new Date().toISOString();
    const newMapRows = [];
    Object.keys(extracted.storesMeta).forEach(function(code) {
      if (!knownCodes[code]) {
        const m = extracted.storesMeta[code];
        newMapRows.push([code, m.chain, m.excelName, "", m.region, m.cluster, m.owner, "pending", session.user, nowIso]);
      }
    });
    if (newMapRows.length > 0) {
      mapSheet.getRange(mapSheet.getLastRow() + 1, 1, newMapRows.length, mapHeaders.length).setValues(newMapRows);
    }

    const meta = {
      at: nowIso,
      year: extracted.detectedYear,
      week: extracted.detectedWeek,
      daysReported: extracted.daysReported,
      rowsImported: extracted.rows.length,
      newPendingStores: newMapRows.length
    };
    props.setProperty("SALES_LAST_SYNC_META", JSON.stringify(meta));
    return { status: "success", audit: importRes.audit, meta: meta };
  } catch (e) {
    try {
      const targetSs = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
      const logSheet = _getOrCreateInsightSheet(targetSs, CONFIG.INSIGHT_AUDIT_SHEET_NAME, ["at", "status", "sourceSheet", "inserted", "updated", "skippedSubtotals", "formulaErrors", "reason", "user"]);
      logSheet.appendRow([new Date().toISOString(), "rollback", "GOOGLE_SHEET_SYNC", 0, 0, 0, 0, e.toString(), (session && session.user) || "SYSTEM"]);
    } catch (logErr) {}
    return { status: "error", code: "SYNC_ROLLBACK", message: "Sincronización cancelada; se conserva el último corte válido. Detalle: " + e.toString() };
  } finally {
    if (locked) {
      try { SpreadsheetApp.flush(); } catch (err) {}
      lock.releaseLock();
    }
  }
}

function runFridayRouteSync() {
  const ssId = PropertiesService.getScriptProperties().getProperty("SALES_SOURCE_SS_ID") || CONFIG.SALES_SOURCE_SS_ID || "";
  if (!ssId) return { status: "skipped", reason: "NO_SALES_SOURCE_CONFIGURED" };
  return syncSalesFromGoogleSheet({ spreadsheetId: ssId }, { user: "AUTO_FRIDAY_TRIGGER", role: "Admin" });
}

function saveStoreEquivalence(req, session) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const code = String(req.storeCode || "").trim().toUpperCase();
    if (!code) return { status: "error", message: "storeCode obligatorio" };
    const ss = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
    const headers = ["storeCode", "chain", "excelName", "appAlias", "region", "cluster", "owner", "status", "updatedBy", "updatedAt"];
    lock.waitLock(10000);
    locked = true;
    const sheet = _getOrCreateInsightSheet(ss, CONFIG.STORE_MAP_SHEET_NAME, headers);
    const vals = sheet.getDataRange().getValues();
    const nowIso = new Date().toISOString();
    const rowArr = [
      code, String(req.chain || "").trim().toUpperCase(), String(req.excelName || "").trim(),
      String(req.appAlias || "").trim(), String(req.region || "").trim(), String(req.cluster || "").trim(),
      String(req.owner || "").trim(), String(req.status || "pending").trim(), session.user, nowIso
    ];
    let foundIdx = -1;
    for (let i = 1; i < vals.length; i++) {
      if (String(vals[i][0] || "").trim().toUpperCase() === code) { foundIdx = i + 1; break; }
    }
    if (foundIdx >= 2) {
      sheet.getRange(foundIdx, 1, 1, headers.length).setValues([rowArr]);
    } else {
      sheet.appendRow(rowArr);
    }
    return { status: "success", storeCode: code };
  } catch (e) {
    return { status: "error", message: e.toString() };
  } finally {
    if (locked) {
      try { SpreadsheetApp.flush(); } catch (err) {}
      lock.releaseLock();
    }
  }
}

function _extractSpreadsheetId(input) {
  const s = String(input || "").trim();
  if (!s) return "";
  const urlMatch = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
  if (urlMatch) return urlMatch[1];
  if (/^[a-zA-Z0-9_-]{20,}$/.test(s)) return s;
  return "";
}

function configureWeeklySalesSheet(urlOrId) {
  const ssId = _extractSpreadsheetId(urlOrId);
  if (!ssId) throw new Error("ID o enlace de Google Sheet no válido.");
  PropertiesService.getScriptProperties().setProperty("SALES_SOURCE_SS_ID", ssId);
  return { status: "success", spreadsheetId: ssId };
}

function _defaultTrainerForRegion(region) {
  const r = String(region || "").trim().toLowerCase();
  if (r === "center" || r === "centro") return "TM1";
  if (r === "east" || r === "este" || r === "levante") return "TL1";
  if (r === "northeast" || r === "noreste" || r === "cataluña") return "TB1";
  if (r === "south" || r === "sur" || r === "canary islands" || r === "canarias") return "TS1";
  if (r === "north" || r === "norte") return "TN1";
  return "";
}

function _detectReportedDaysFromDailySheet(dailySheet) {
  if (!dailySheet) return null;
  try {
    const vals = dailySheet.getDataRange().getValues();
    if (!vals || vals.length < 3) return null;
    let hdrIdx = -1;
    for (let i = 0; i < Math.min(vals.length, 8); i++) {
      const rowUp = vals[i].map(function(h) { return String(h || "").trim().toUpperCase(); });
      if (rowUp.indexOf("MONDAY") !== -1 && rowUp.indexOf("SUNDAY") !== -1) { hdrIdx = i; break; }
    }
    if (hdrIdx === -1) return null;
    const hdr = vals[hdrIdx].map(function(h) { return String(h || "").trim().toUpperCase(); });
    const dayNames = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
    const dayCols = dayNames.map(function(dn) { return hdr.indexOf(dn); });
    if (dayCols.some(function(c) { return c === -1; })) return null;

    let activeDays = 0;
    for (let d = 0; d < dayCols.length; d++) {
      const colIdx = dayCols[d];
      let hasSales = false;
      for (let r = hdrIdx + 1; r < Math.min(vals.length, hdrIdx + 25); r++) {
        const val = Number(vals[r][colIdx]);
        if (!isNaN(val) && val > 0) { hasSales = true; break; }
      }
      if (hasSales) activeDays = d + 1;
    }
    return activeDays > 0 ? activeDays : null;
  } catch (e) {
    return null;
  }
}

function _fetchCalendarioWeeklyContext(storeMap) {
  const props = PropertiesService.getScriptProperties();
  const baseUrl = props.getProperty("CALENDARIO_WEBAPP_URL") || CONFIG.CALENDARIO_WEBAPP_URL || "";
  if (!baseUrl || typeof UrlFetchApp === "undefined") {
    return { agendaConnected: false, calendarEvents: [], blockedDays: {}, calendarTeam: [] };
  }
  const cache = CacheService.getScriptCache();
  try {
    const cachedRaw = cache.get("CAL_WEEKLY_CTX_V1");
    if (cachedRaw) {
      const cachedParsed = JSON.parse(cachedRaw);
      if (cachedParsed && cachedParsed.agendaConnected) return cachedParsed;
    }
  } catch (cacheReadErr) {}
  try {
    const sep = baseUrl.indexOf("?") !== -1 ? "&" : "?";
    const resp = UrlFetchApp.fetch(baseUrl + sep + "action=weeklyContext", { muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) {
      return { agendaConnected: false, calendarEvents: [], blockedDays: {}, calendarTeam: [] };
    }
    const parsed = JSON.parse(resp.getContentText() || "{}");
    if (!parsed || parsed.ok !== true || !Array.isArray(parsed.events)) {
      return { agendaConnected: false, calendarEvents: [], blockedDays: {}, calendarTeam: [] };
    }
    const approvedMap = (storeMap || []).filter(function(m) {
      return String(m.status || "").toLowerCase() === "approved" && m.storeCode;
    });
    const now = new Date();
    const minIso = (function() { const d = new Date(now.getTime() - 14 * 86400000); return d.toISOString().slice(0, 10); })();
    const maxIso = (function() { const d = new Date(now.getTime() + 35 * 86400000); return d.toISOString().slice(0, 10); })();

    const events = parsed.events.filter(function(ev) {
      const ds = String(ev.date || "");
      return !ds || (ds >= minIso && ds <= maxIso);
    }).map(function(ev) {
      let resolvedCode = "";
      const noteMatch = String(ev.notes || "").match(/\[STORE_CODE:([A-Z0-9_-]+)\]/i);
      if (noteMatch) {
        resolvedCode = noteMatch[1].toUpperCase();
      } else {
        const hay = (String(ev.title || "") + " " + String(ev.location || "")).toLowerCase();
        const found = approvedMap.find(function(m) {
          const a = String(m.appAlias || "").trim().toLowerCase();
          const e = String(m.excelName || "").trim().toLowerCase();
          return (a && hay.indexOf(a) !== -1) || (e && hay.indexOf(e) !== -1);
        });
        if (found) resolvedCode = String(found.storeCode).trim().toUpperCase();
      }
      return {
        id: String(ev.id || ""),
        title: String(ev.title || ""),
        memberId: String(ev.memberId || "COORD"),
        channelId: String(ev.channelId || ""),
        date: String(ev.date || ""),
        startTime: String(ev.startTime || ""),
        endTime: String(ev.endTime || ""),
        allDay: Boolean(ev.allDay),
        location: String(ev.location || ""),
        tentative: Boolean(ev.tentative),
        storeCode: resolvedCode
      };
    });

    const calendarTeam = Array.isArray(parsed.team)
      ? parsed.team.map(function(t) { return { id: String(t.id || ""), name: String(t.name || t.id || "") }; }).filter(function(t) { return Boolean(t.id); })
      : [];

    const out = { agendaConnected: true, calendarEvents: events, blockedDays: parsed.blockedDays || {}, calendarTeam: calendarTeam };
    try { cache.put("CAL_WEEKLY_CTX_V1", JSON.stringify(out), 300); } catch (cacheWriteErr) {}
    return out;
  } catch (e) {
    return { agendaConnected: false, calendarEvents: [], blockedDays: {}, calendarTeam: [] };
  }
}

function _extractRowsFromSalesSpreadsheet(sourceSs) {
  const title = String(sourceSs.getName() || "");
  const yearMatch = title.match(/\b(20\d{2})\b/);
  const weekMatch = title.match(/\bW(\d{1,2})\b/i);
  const detectedYear = yearMatch ? Number(yearMatch[1]) : (new Date()).getFullYear();

  const revSheet = sourceSs.getSheetByName("REVENUE");
  const soSheet = sourceSs.getSheetByName("SO");
  const dailySheet = sourceSs.getSheetByName("Daily-ALL MODELS");
  if (!soSheet) throw new Error("Falta la pestaña obligatoria 'SO' en el Google Sheet.");

  const hasTitleWeek = Boolean(weekMatch);
  let detectedWeek = hasTitleWeek ? Number(weekMatch[1]) : 0;
  const revBlocks = [];
  let revVals = null;
  let revSubIdx = -1;
  if (revSheet) {
    revVals = revSheet.getDataRange().getValues();
    for (let i = 0; i < Math.min(revVals.length, 6); i++) {
      const rowUp = revVals[i].map(function(h) { return String(h || "").trim().toUpperCase(); });
      if (rowUp.indexOf("STORE CODE") !== -1 && rowUp.indexOf("REVENUE") !== -1) { revSubIdx = i; break; }
    }
    if (revSubIdx >= 1) {
      const wRow = revVals[revSubIdx - 1];
      for (let c = 0; c < wRow.length; c++) {
        const lbl = String(wRow[c] || "").trim().toUpperCase();
        const wm = lbl.match(/^W(\d{1,2})$/);
        if (wm) {
          const wNum = Number(wm[1]);
          if (!hasTitleWeek && wNum > detectedWeek) detectedWeek = wNum;
          revBlocks.push({ label: lbl, isoWeek: wNum, startCol: c });
        }
      }
    }
  }
  if (!detectedWeek) detectedWeek = 51;
  const daysReported = _detectReportedDaysFromDailySheet(dailySheet);

  const errTokens = ["#REF!", "#DIV/0!", "#N/A", "#VALUE!", "#NAME?", "#NUM!"];
  const cleanCell = function(v) {
    if (v === null || v === undefined || v === "") return "";
    if (typeof v === "string" && errTokens.indexOf(v.trim().toUpperCase()) !== -1) return v.trim().toUpperCase();
    return v;
  };
  const isSubtotal = function(code, name) {
    const c = String(code || "").trim().toUpperCase();
    const n = String(name || "").trim().toUpperCase();
    return c === "TOTAL" || n === "TOTAL" || n.indexOf("TOTAL ") === 0 || n === "SUBTOTAL";
  };

  const rows = [];
  const storesMeta = {};

  // 1. Parse current week from SO by header labels (auto-detect header row)
  const soVals = soSheet.getDataRange().getValues();
  if (soVals.length < 3) throw new Error("La pestaña 'SO' no contiene filas suficientes.");
  let soHdrIdx = -1;
  for (let i = 0; i < Math.min(soVals.length, 8); i++) {
    const rowUp = soVals[i].map(function(h) { return String(h || "").trim().toUpperCase(); });
    if (rowUp.indexOf("STORE CODE") !== -1 && (rowUp.indexOf("RETAILER") !== -1 || rowUp.some(function(h) { return h.indexOf("TGT ALL MODELS") !== -1; }))) {
      soHdrIdx = i;
      break;
    }
  }
  if (soHdrIdx === -1) throw new Error("No se encontró la fila de cabeceras en la pestaña 'SO'.");
  const soHdr = soVals[soHdrIdx].map(function(h) { return String(h || "").trim().toUpperCase(); });
  const cCode = soHdr.indexOf("STORE CODE");
  const cRet = soHdr.indexOf("RETAILER");
  const cName = soHdr.findIndex(function(h) { return h === "STORE NAME"; });
  const cReg = soHdr.indexOf("REGION");
  const cTgtAll = soHdr.findIndex(function(h) { return h.indexOf("TGT ALL MODELS") !== -1; });
  const cSoAll = soHdr.findIndex(function(h) { return h === "SO AL MODELS" || h === "SO ALL MODELS"; });
  const cTgtX18 = soHdr.findIndex(function(h) { return h.indexOf("TTL TGT X18") !== -1; });
  const cSoX18 = soHdr.findIndex(function(h) { return h === "SI XIAOMI 18 SERIES" || h === "SO XIAOMI 18 SERIES"; });

  if (cCode === -1 || cTgtAll === -1 || cSoAll === -1) {
    throw new Error("Columnas obligatorias no encontradas en la pestaña 'SO'.");
  }

  for (let r = soHdrIdx + 1; r < soVals.length; r++) {
    const row = soVals[r];
    const code = String(row[cCode] || "").trim().toUpperCase();
    const sName = cName !== -1 ? String(row[cName] || "").trim() : "";
    if (!code && !sName) continue;
    if (isSubtotal(code, sName) || !code) continue;
    const chain = cRet !== -1 ? String(row[cRet] || "").trim().toUpperCase() : "";
    const region = cReg !== -1 ? String(row[cReg] || "").trim() : "";
    const owner = _defaultTrainerForRegion(region);

    storesMeta[code] = { storeCode: code, chain: chain, excelName: sName, region: region, cluster: region, owner: owner };

    rows.push({
      storeCode: code, chain: chain, storeName: sName, region: region, cluster: region,
      isoYear: detectedYear, isoWeek: detectedWeek, gama: "ALL_MODELS",
      target: cleanCell(row[cTgtAll]), sellOut: cleanCell(row[cSoAll]),
      daysReported: daysReported, owner: owner
    });

    if (cTgtX18 !== -1 && cSoX18 !== -1) {
      rows.push({
        storeCode: code, chain: chain, storeName: sName, region: region, cluster: region,
        isoYear: detectedYear, isoWeek: detectedWeek, gama: "X18_SERIES",
        target: cleanCell(row[cTgtX18]), sellOut: cleanCell(row[cSoX18]),
        daysReported: daysReported, owner: owner
      });
    }
  }

  // 2. Parse prior weeks from REVENUE strictly by week label (e.g. W49, W50)
  if (revSheet && revVals && revSubIdx !== -1 && revBlocks.length > 0) {
    const revSub = revVals[revSubIdx].map(function(h) { return String(h || "").trim().toUpperCase(); });
    const rCodeCol = revSub.indexOf("STORE CODE");
    const rRetCol = revSub.indexOf("RETAILER");
    const rNameCol = revSub.findIndex(function(h) { return h === "STORE NAME"; });
    const rRegCol = revSub.indexOf("REGION");

    if (rCodeCol !== -1) {
      for (let r = revSubIdx + 1; r < revVals.length; r++) {
        const row = revVals[r];
        const code = String(row[rCodeCol] || "").trim().toUpperCase();
        const sName = rNameCol !== -1 ? String(row[rNameCol] || "").trim() : "";
        if (!code || isSubtotal(code, sName)) continue;
        const chain = rRetCol !== -1 ? String(row[rRetCol] || "").trim().toUpperCase() : "";
        const region = rRegCol !== -1 ? String(row[rRegCol] || "").trim() : "";
        const owner = _defaultTrainerForRegion(region);

        revBlocks.forEach(function(blk) {
          if (blk.isoWeek === detectedWeek) return;
          let blkYear = detectedYear;
          if (blk.isoWeek >= 48 && detectedWeek <= 5) blkYear = detectedYear - 1;
          else if (blk.isoWeek <= 5 && detectedWeek >= 48) blkYear = detectedYear + 1;
          const sc = blk.startCol;
          rows.push({
            storeCode: code, chain: chain, storeName: sName, region: region, cluster: region,
            isoYear: blkYear, isoWeek: blk.isoWeek, gama: "ALL_MODELS",
            target: cleanCell(row[sc + 1]), sellOut: cleanCell(row[sc + 2]),
            daysReported: 7, owner: owner
          });
        });
      }
    }
  }

  return { rows: rows, detectedYear: detectedYear, detectedWeek: detectedWeek, daysReported: daysReported, storesMeta: storesMeta };
}

function syncSalesFromGoogleSheet(req, session) {
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const providedId = _extractSpreadsheetId((req && (req.sheetUrl || req.spreadsheetId)) || "");
    const ssId = providedId || props.getProperty("SALES_SOURCE_SS_ID") || CONFIG.SALES_SOURCE_SS_ID || "";
    if (!ssId) {
      return { status: "error", message: "No hay Google Sheet semanal configurado. Pega el enlace primero." };
    }
    if (providedId && (!req || req.saveAsDefault !== false)) {
      props.setProperty("SALES_SOURCE_SS_ID", providedId);
    }

    let sourceSs;
    try {
      sourceSs = SpreadsheetApp.openById(ssId);
    } catch (openErr) {
      if (typeof DriveApp !== "undefined") {
        try {
          const f = DriveApp.getFileById(ssId);
          const mime = f.getMimeType();
          if (mime && mime !== "application/vnd.google-apps.spreadsheet") {
            throw new Error("El archivo en Drive es un Excel (.xlsx) sin convertir (" + mime + "). Ábrelo en Google Drive y pulsa 'Archivo → Guardar como Hoja de cálculo de Google'.");
          }
        } catch (drvErr) {
          if (String(drvErr.message || "").indexOf("Guardar como Hoja de cálculo") !== -1) throw drvErr;
        }
      }
      throw openErr;
    }
    const extracted = _extractRowsFromSalesSpreadsheet(sourceSs);
    if (!extracted.rows || extracted.rows.length === 0) {
      throw new Error("No se extrajeron filas válidas del Google Sheet.");
    }

    const importRes = importSalesSnapshot({
      sourceSheet: "GOOGLE_SHEET_W" + extracted.detectedWeek,
      rows: extracted.rows
    }, session);
    if (importRes.status !== "success") return importRes;

    // Seed pending entries in STORE_MASTER_MAP only for brand-new store codes
    const targetSs = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
    const mapHeaders = ["storeCode", "chain", "excelName", "appAlias", "region", "cluster", "owner", "status", "updatedBy", "updatedAt"];
    lock.waitLock(10000);
    locked = true;
    const mapSheet = _getOrCreateInsightSheet(targetSs, CONFIG.STORE_MAP_SHEET_NAME, mapHeaders);
    const existingMap = mapSheet.getDataRange().getValues();
    const knownCodes = {};
    for (let i = 1; i < existingMap.length; i++) {
      const k = String(existingMap[i][0] || "").trim().toUpperCase();
      if (k) knownCodes[k] = true;
    }
    const nowIso = new Date().toISOString();
    const newMapRows = [];
    Object.keys(extracted.storesMeta).forEach(function(code) {
      if (!knownCodes[code]) {
        const m = extracted.storesMeta[code];
        newMapRows.push([code, m.chain, m.excelName, "", m.region, m.cluster, m.owner, "pending", session.user, nowIso]);
      }
    });
    if (newMapRows.length > 0) {
      mapSheet.getRange(mapSheet.getLastRow() + 1, 1, newMapRows.length, mapHeaders.length).setValues(newMapRows);
    }

    const meta = {
      at: nowIso,
      year: extracted.detectedYear,
      week: extracted.detectedWeek,
      daysReported: extracted.daysReported,
      rowsImported: extracted.rows.length,
      newPendingStores: newMapRows.length
    };
    props.setProperty("SALES_LAST_SYNC_META", JSON.stringify(meta));
    return { status: "success", audit: importRes.audit, meta: meta };
  } catch (e) {
    try {
      const targetSs = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
      const logSheet = _getOrCreateInsightSheet(targetSs, CONFIG.INSIGHT_AUDIT_SHEET_NAME, ["at", "status", "sourceSheet", "inserted", "updated", "skippedSubtotals", "formulaErrors", "reason", "user"]);
      logSheet.appendRow([new Date().toISOString(), "rollback", "GOOGLE_SHEET_SYNC", 0, 0, 0, 0, e.toString(), (session && session.user) || "SYSTEM"]);
    } catch (logErr) {}
    return { status: "error", code: "SYNC_ROLLBACK", message: "Sincronización cancelada; se conserva el último corte válido. Detalle: " + e.toString() };
  } finally {
    if (locked) {
      try { SpreadsheetApp.flush(); } catch (err) {}
      lock.releaseLock();
    }
  }
}

function runFridayRouteSync() {
  const ssId = PropertiesService.getScriptProperties().getProperty("SALES_SOURCE_SS_ID") || CONFIG.SALES_SOURCE_SS_ID || "";
  if (!ssId) return { status: "skipped", reason: "NO_SALES_SOURCE_CONFIGURED" };
  return syncSalesFromGoogleSheet({ spreadsheetId: ssId }, { user: "AUTO_FRIDAY_TRIGGER", role: "Admin" });
}

function upsertInsightCase(req, session) {
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const code = String(req.storeCode || "").trim().toUpperCase();
    const gama = String(req.gama || "X18_SERIES").trim().toUpperCase();
    const status = String(req.status || "Validar con tienda").trim();
    const behavior = String(req.observableBehavior || "").trim();
    if (!code) return { status: "error", message: "storeCode obligatorio" };
    if (status === "Cerrado" && !behavior) {
      return { status: "error", message: "Para cerrar el caso registra una conducta observable en revisita." };
    }
    const ss = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
    const headers = ["caseId", "storeCode", "gama", "status", "detectedSignal", "contextCheck", "actionTaken", "observableBehavior", "reviewDate", "updatedBy", "updatedAt"];
    lock.waitLock(10000);
    locked = true;
    const sheet = _getOrCreateInsightSheet(ss, CONFIG.INSIGHT_CASES_SHEET_NAME, headers);
    const vals = sheet.getDataRange().getValues();
    const nowIso = new Date().toISOString();
    let foundIdx = -1;
    let existingId = "";
    for (let i = 1; i < vals.length; i++) {
      if (String(vals[i][1] || "").trim().toUpperCase() === code && String(vals[i][2] || "").trim().toUpperCase() === gama && String(vals[i][3] || "") !== "Cerrado") {
        foundIdx = i + 1;
        existingId = String(vals[i][0] || "");
        break;
      }
    }
    const caseId = existingId || String(req.caseId || ("CASE-" + code + "-" + gama));
    const rowArr = [
      caseId, code, gama, status, String(req.detectedSignal || "").trim(),
      String(req.contextCheck || "pending").trim(), String(req.actionTaken || "").trim(),
      behavior, String(req.reviewDate || "").trim(), session.user, nowIso
    ];
    if (foundIdx >= 2) {
      sheet.getRange(foundIdx, 1, 1, headers.length).setValues([rowArr]);
    } else {
      sheet.appendRow(rowArr);
    }
    return { status: "success", caseId: caseId };
  } catch (e) {
    return { status: "error", message: e.toString() };
  } finally {
    if (locked) {
      try { SpreadsheetApp.flush(); } catch (err) {}
      lock.releaseLock();
    }
  }
}

function _extractSpreadsheetId(input) {
  const s = String(input || "").trim();
  if (!s) return "";
  const urlMatch = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
  if (urlMatch) return urlMatch[1];
  if (/^[a-zA-Z0-9_-]{20,}$/.test(s)) return s;
  return "";
}

function configureWeeklySalesSheet(urlOrId) {
  const ssId = _extractSpreadsheetId(urlOrId);
  if (!ssId) throw new Error("ID o enlace de Google Sheet no válido.");
  PropertiesService.getScriptProperties().setProperty("SALES_SOURCE_SS_ID", ssId);
  return { status: "success", spreadsheetId: ssId };
}

function _defaultTrainerForRegion(region) {
  const r = String(region || "").trim().toLowerCase();
  if (r === "center" || r === "centro") return "TM1";
  if (r === "east" || r === "este" || r === "levante") return "TL1";
  if (r === "northeast" || r === "noreste" || r === "cataluña") return "TB1";
  if (r === "south" || r === "sur" || r === "canary islands" || r === "canarias") return "TS1";
  if (r === "north" || r === "norte") return "TN1";
  return "";
}

function _detectReportedDaysFromDailySheet(dailySheet) {
  if (!dailySheet) return null;
  try {
    const vals = dailySheet.getDataRange().getValues();
    if (!vals || vals.length < 3) return null;
    let hdrIdx = -1;
    for (let i = 0; i < Math.min(vals.length, 8); i++) {
      const rowUp = vals[i].map(function(h) { return String(h || "").trim().toUpperCase(); });
      if (rowUp.indexOf("MONDAY") !== -1 && rowUp.indexOf("SUNDAY") !== -1) { hdrIdx = i; break; }
    }
    if (hdrIdx === -1) return null;
    const hdr = vals[hdrIdx].map(function(h) { return String(h || "").trim().toUpperCase(); });
    const dayNames = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
    const dayCols = dayNames.map(function(dn) { return hdr.indexOf(dn); });
    if (dayCols.some(function(c) { return c === -1; })) return null;

    let activeDays = 0;
    for (let d = 0; d < dayCols.length; d++) {
      const colIdx = dayCols[d];
      let hasSales = false;
      for (let r = hdrIdx + 1; r < Math.min(vals.length, hdrIdx + 25); r++) {
        const val = Number(vals[r][colIdx]);
        if (!isNaN(val) && val > 0) { hasSales = true; break; }
      }
      if (hasSales) activeDays = d + 1;
    }
    return activeDays > 0 ? activeDays : null;
  } catch (e) {
    return null;
  }
}

function _fetchCalendarioWeeklyContext(storeMap) {
  const props = PropertiesService.getScriptProperties();
  const baseUrl = props.getProperty("CALENDARIO_WEBAPP_URL") || CONFIG.CALENDARIO_WEBAPP_URL || "";
  if (!baseUrl || typeof UrlFetchApp === "undefined") {
    return { agendaConnected: false, calendarEvents: [], blockedDays: {}, calendarTeam: [] };
  }
  const cache = CacheService.getScriptCache();
  try {
    const cachedRaw = cache.get("CAL_WEEKLY_CTX_V1");
    if (cachedRaw) {
      const cachedParsed = JSON.parse(cachedRaw);
      if (cachedParsed && cachedParsed.agendaConnected) return cachedParsed;
    }
  } catch (cacheReadErr) {}
  try {
    const sep = baseUrl.indexOf("?") !== -1 ? "&" : "?";
    const resp = UrlFetchApp.fetch(baseUrl + sep + "action=weeklyContext", { muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) {
      return { agendaConnected: false, calendarEvents: [], blockedDays: {}, calendarTeam: [] };
    }
    const parsed = JSON.parse(resp.getContentText() || "{}");
    if (!parsed || parsed.ok !== true || !Array.isArray(parsed.events)) {
      return { agendaConnected: false, calendarEvents: [], blockedDays: {}, calendarTeam: [] };
    }
    const approvedMap = (storeMap || []).filter(function(m) {
      return String(m.status || "").toLowerCase() === "approved" && m.storeCode;
    });
    const now = new Date();
    const minIso = (function() { const d = new Date(now.getTime() - 14 * 86400000); return d.toISOString().slice(0, 10); })();
    const maxIso = (function() { const d = new Date(now.getTime() + 35 * 86400000); return d.toISOString().slice(0, 10); })();

    const events = parsed.events.filter(function(ev) {
      const ds = String(ev.date || "");
      return !ds || (ds >= minIso && ds <= maxIso);
    }).map(function(ev) {
      let resolvedCode = "";
      const noteMatch = String(ev.notes || "").match(/\[STORE_CODE:([A-Z0-9_-]+)\]/i);
      if (noteMatch) {
        resolvedCode = noteMatch[1].toUpperCase();
      } else {
        const hay = (String(ev.title || "") + " " + String(ev.location || "")).toLowerCase();
        const found = approvedMap.find(function(m) {
          const a = String(m.appAlias || "").trim().toLowerCase();
          const e = String(m.excelName || "").trim().toLowerCase();
          return (a && hay.indexOf(a) !== -1) || (e && hay.indexOf(e) !== -1);
        });
        if (found) resolvedCode = String(found.storeCode).trim().toUpperCase();
      }
      return {
        id: String(ev.id || ""),
        title: String(ev.title || ""),
        memberId: String(ev.memberId || "COORD"),
        channelId: String(ev.channelId || ""),
        date: String(ev.date || ""),
        startTime: String(ev.startTime || ""),
        endTime: String(ev.endTime || ""),
        allDay: Boolean(ev.allDay),
        location: String(ev.location || ""),
        tentative: Boolean(ev.tentative),
        storeCode: resolvedCode
      };
    });

    const calendarTeam = Array.isArray(parsed.team)
      ? parsed.team.map(function(t) { return { id: String(t.id || ""), name: String(t.name || t.id || "") }; }).filter(function(t) { return Boolean(t.id); })
      : [];

    const out = { agendaConnected: true, calendarEvents: events, blockedDays: parsed.blockedDays || {}, calendarTeam: calendarTeam };
    try { cache.put("CAL_WEEKLY_CTX_V1", JSON.stringify(out), 300); } catch (cacheWriteErr) {}
    return out;
  } catch (e) {
    return { agendaConnected: false, calendarEvents: [], blockedDays: {}, calendarTeam: [] };
  }
}

function _extractRowsFromSalesSpreadsheet(sourceSs) {
  const title = String(sourceSs.getName() || "");
  const yearMatch = title.match(/\b(20\d{2})\b/);
  const weekMatch = title.match(/\bW(\d{1,2})\b/i);
  const detectedYear = yearMatch ? Number(yearMatch[1]) : (new Date()).getFullYear();

  const revSheet = sourceSs.getSheetByName("REVENUE");
  const soSheet = sourceSs.getSheetByName("SO");
  const dailySheet = sourceSs.getSheetByName("Daily-ALL MODELS");
  if (!soSheet) throw new Error("Falta la pestaña obligatoria 'SO' en el Google Sheet.");

  const hasTitleWeek = Boolean(weekMatch);
  let detectedWeek = hasTitleWeek ? Number(weekMatch[1]) : 0;
  const revBlocks = [];
  let revVals = null;
  let revSubIdx = -1;
  if (revSheet) {
    revVals = revSheet.getDataRange().getValues();
    for (let i = 0; i < Math.min(revVals.length, 6); i++) {
      const rowUp = revVals[i].map(function(h) { return String(h || "").trim().toUpperCase(); });
      if (rowUp.indexOf("STORE CODE") !== -1 && rowUp.indexOf("REVENUE") !== -1) { revSubIdx = i; break; }
    }
    if (revSubIdx >= 1) {
      const wRow = revVals[revSubIdx - 1];
      for (let c = 0; c < wRow.length; c++) {
        const lbl = String(wRow[c] || "").trim().toUpperCase();
        const wm = lbl.match(/^W(\d{1,2})$/);
        if (wm) {
          const wNum = Number(wm[1]);
          if (!hasTitleWeek && wNum > detectedWeek) detectedWeek = wNum;
          revBlocks.push({ label: lbl, isoWeek: wNum, startCol: c });
        }
      }
    }
  }
  if (!detectedWeek) detectedWeek = 51;
  const daysReported = _detectReportedDaysFromDailySheet(dailySheet);

  const errTokens = ["#REF!", "#DIV/0!", "#N/A", "#VALUE!", "#NAME?", "#NUM!"];
  const cleanCell = function(v) {
    if (v === null || v === undefined || v === "") return "";
    if (typeof v === "string" && errTokens.indexOf(v.trim().toUpperCase()) !== -1) return v.trim().toUpperCase();
    return v;
  };
  const isSubtotal = function(code, name) {
    const c = String(code || "").trim().toUpperCase();
    const n = String(name || "").trim().toUpperCase();
    return c === "TOTAL" || n === "TOTAL" || n.indexOf("TOTAL ") === 0 || n === "SUBTOTAL";
  };

  const rows = [];
  const storesMeta = {};

  // 1. Parse current week from SO by header labels (auto-detect header row)
  const soVals = soSheet.getDataRange().getValues();
  if (soVals.length < 3) throw new Error("La pestaña 'SO' no contiene filas suficientes.");
  let soHdrIdx = -1;
  for (let i = 0; i < Math.min(soVals.length, 8); i++) {
    const rowUp = soVals[i].map(function(h) { return String(h || "").trim().toUpperCase(); });
    if (rowUp.indexOf("STORE CODE") !== -1 && (rowUp.indexOf("RETAILER") !== -1 || rowUp.some(function(h) { return h.indexOf("TGT ALL MODELS") !== -1; }))) {
      soHdrIdx = i;
      break;
    }
  }
  if (soHdrIdx === -1) throw new Error("No se encontró la fila de cabeceras en la pestaña 'SO'.");
  const soHdr = soVals[soHdrIdx].map(function(h) { return String(h || "").trim().toUpperCase(); });
  const cCode = soHdr.indexOf("STORE CODE");
  const cRet = soHdr.indexOf("RETAILER");
  const cName = soHdr.findIndex(function(h) { return h === "STORE NAME"; });
  const cReg = soHdr.indexOf("REGION");
  const cTgtAll = soHdr.findIndex(function(h) { return h.indexOf("TGT ALL MODELS") !== -1; });
  const cSoAll = soHdr.findIndex(function(h) { return h === "SO AL MODELS" || h === "SO ALL MODELS"; });
  const cTgtX18 = soHdr.findIndex(function(h) { return h.indexOf("TTL TGT X18") !== -1; });
  const cSoX18 = soHdr.findIndex(function(h) { return h === "SI XIAOMI 18 SERIES" || h === "SO XIAOMI 18 SERIES"; });

  if (cCode === -1 || cTgtAll === -1 || cSoAll === -1) {
    throw new Error("Columnas obligatorias no encontradas en la pestaña 'SO'.");
  }

  for (let r = soHdrIdx + 1; r < soVals.length; r++) {
    const row = soVals[r];
    const code = String(row[cCode] || "").trim().toUpperCase();
    const sName = cName !== -1 ? String(row[cName] || "").trim() : "";
    if (!code && !sName) continue;
    if (isSubtotal(code, sName) || !code) continue;
    const chain = cRet !== -1 ? String(row[cRet] || "").trim().toUpperCase() : "";
    const region = cReg !== -1 ? String(row[cReg] || "").trim() : "";
    const owner = _defaultTrainerForRegion(region);

    storesMeta[code] = { storeCode: code, chain: chain, excelName: sName, region: region, cluster: region, owner: owner };

    rows.push({
      storeCode: code, chain: chain, storeName: sName, region: region, cluster: region,
      isoYear: detectedYear, isoWeek: detectedWeek, gama: "ALL_MODELS",
      target: cleanCell(row[cTgtAll]), sellOut: cleanCell(row[cSoAll]),
      daysReported: daysReported, owner: owner
    });

    if (cTgtX18 !== -1 && cSoX18 !== -1) {
      rows.push({
        storeCode: code, chain: chain, storeName: sName, region: region, cluster: region,
        isoYear: detectedYear, isoWeek: detectedWeek, gama: "X18_SERIES",
        target: cleanCell(row[cTgtX18]), sellOut: cleanCell(row[cSoX18]),
        daysReported: daysReported, owner: owner
      });
    }
  }

  // 2. Parse prior weeks from REVENUE strictly by week label (e.g. W49, W50)
  if (revSheet && revVals && revSubIdx !== -1 && revBlocks.length > 0) {
    const revSub = revVals[revSubIdx].map(function(h) { return String(h || "").trim().toUpperCase(); });
    const rCodeCol = revSub.indexOf("STORE CODE");
    const rRetCol = revSub.indexOf("RETAILER");
    const rNameCol = revSub.findIndex(function(h) { return h === "STORE NAME"; });
    const rRegCol = revSub.indexOf("REGION");

    if (rCodeCol !== -1) {
      for (let r = revSubIdx + 1; r < revVals.length; r++) {
        const row = revVals[r];
        const code = String(row[rCodeCol] || "").trim().toUpperCase();
        const sName = rNameCol !== -1 ? String(row[rNameCol] || "").trim() : "";
        if (!code || isSubtotal(code, sName)) continue;
        const chain = rRetCol !== -1 ? String(row[rRetCol] || "").trim().toUpperCase() : "";
        const region = rRegCol !== -1 ? String(row[rRegCol] || "").trim() : "";
        const owner = _defaultTrainerForRegion(region);

        revBlocks.forEach(function(blk) {
          if (blk.isoWeek === detectedWeek) return;
          let blkYear = detectedYear;
          if (blk.isoWeek >= 48 && detectedWeek <= 5) blkYear = detectedYear - 1;
          else if (blk.isoWeek <= 5 && detectedWeek >= 48) blkYear = detectedYear + 1;
          const sc = blk.startCol;
          rows.push({
            storeCode: code, chain: chain, storeName: sName, region: region, cluster: region,
            isoYear: blkYear, isoWeek: blk.isoWeek, gama: "ALL_MODELS",
            target: cleanCell(row[sc + 1]), sellOut: cleanCell(row[sc + 2]),
            daysReported: 7, owner: owner
          });
        });
      }
    }
  }

  return { rows: rows, detectedYear: detectedYear, detectedWeek: detectedWeek, daysReported: daysReported, storesMeta: storesMeta };
}

function syncSalesFromGoogleSheet(req, session) {
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    const providedId = _extractSpreadsheetId((req && (req.sheetUrl || req.spreadsheetId)) || "");
    const ssId = providedId || props.getProperty("SALES_SOURCE_SS_ID") || CONFIG.SALES_SOURCE_SS_ID || "";
    if (!ssId) {
      return { status: "error", message: "No hay Google Sheet semanal configurado. Pega el enlace primero." };
    }
    if (providedId && (!req || req.saveAsDefault !== false)) {
      props.setProperty("SALES_SOURCE_SS_ID", providedId);
    }

    let sourceSs;
    try {
      sourceSs = SpreadsheetApp.openById(ssId);
    } catch (openErr) {
      if (typeof DriveApp !== "undefined") {
        try {
          const f = DriveApp.getFileById(ssId);
          const mime = f.getMimeType();
          if (mime && mime !== "application/vnd.google-apps.spreadsheet") {
            throw new Error("El archivo en Drive es un Excel (.xlsx) sin convertir (" + mime + "). Ábrelo en Google Drive y pulsa 'Archivo → Guardar como Hoja de cálculo de Google'.");
          }
        } catch (drvErr) {
          if (String(drvErr.message || "").indexOf("Guardar como Hoja de cálculo") !== -1) throw drvErr;
        }
      }
      throw openErr;
    }
    const extracted = _extractRowsFromSalesSpreadsheet(sourceSs);
    if (!extracted.rows || extracted.rows.length === 0) {
      throw new Error("No se extrajeron filas válidas del Google Sheet.");
    }

    const importRes = importSalesSnapshot({
      sourceSheet: "GOOGLE_SHEET_W" + extracted.detectedWeek,
      rows: extracted.rows
    }, session);
    if (importRes.status !== "success") return importRes;

    // Seed pending entries in STORE_MASTER_MAP only for brand-new store codes
    const targetSs = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
    const mapHeaders = ["storeCode", "chain", "excelName", "appAlias", "region", "cluster", "owner", "status", "updatedBy", "updatedAt"];
    lock.waitLock(10000);
    locked = true;
    const mapSheet = _getOrCreateInsightSheet(targetSs, CONFIG.STORE_MAP_SHEET_NAME, mapHeaders);
    const existingMap = mapSheet.getDataRange().getValues();
    const knownCodes = {};
    for (let i = 1; i < existingMap.length; i++) {
      const k = String(existingMap[i][0] || "").trim().toUpperCase();
      if (k) knownCodes[k] = true;
    }
    const nowIso = new Date().toISOString();
    const newMapRows = [];
    Object.keys(extracted.storesMeta).forEach(function(code) {
      if (!knownCodes[code]) {
        const m = extracted.storesMeta[code];
        newMapRows.push([code, m.chain, m.excelName, "", m.region, m.cluster, m.owner, "pending", session.user, nowIso]);
      }
    });
    if (newMapRows.length > 0) {
      mapSheet.getRange(mapSheet.getLastRow() + 1, 1, newMapRows.length, mapHeaders.length).setValues(newMapRows);
    }

    const meta = {
      at: nowIso,
      year: extracted.detectedYear,
      week: extracted.detectedWeek,
      daysReported: extracted.daysReported,
      rowsImported: extracted.rows.length,
      newPendingStores: newMapRows.length
    };
    props.setProperty("SALES_LAST_SYNC_META", JSON.stringify(meta));
    return { status: "success", audit: importRes.audit, meta: meta };
  } catch (e) {
    try {
      const targetSs = SpreadsheetApp.openById(CONFIG.REPORTES_SS_ID);
      const logSheet = _getOrCreateInsightSheet(targetSs, CONFIG.INSIGHT_AUDIT_SHEET_NAME, ["at", "status", "sourceSheet", "inserted", "updated", "skippedSubtotals", "formulaErrors", "reason", "user"]);
      logSheet.appendRow([new Date().toISOString(), "rollback", "GOOGLE_SHEET_SYNC", 0, 0, 0, 0, e.toString(), (session && session.user) || "SYSTEM"]);
    } catch (logErr) {}
    return { status: "error", code: "SYNC_ROLLBACK", message: "Sincronización cancelada; se conserva el último corte válido. Detalle: " + e.toString() };
  } finally {
    if (locked) {
      try { SpreadsheetApp.flush(); } catch (err) {}
      lock.releaseLock();
    }
  }
}

function runFridayRouteSync() {
  const ssId = PropertiesService.getScriptProperties().getProperty("SALES_SOURCE_SS_ID") || CONFIG.SALES_SOURCE_SS_ID || "";
  if (!ssId) return { status: "skipped", reason: "NO_SALES_SOURCE_CONFIGURED" };
  return syncSalesFromGoogleSheet({ spreadsheetId: ssId }, { user: "AUTO_FRIDAY_TRIGGER", role: "Admin" });
}

