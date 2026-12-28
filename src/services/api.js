const API_URL = "https://script.google.com/macros/s/AKfycbxuvpK6IWqoYsYaw0KS9w1vPHef1aD2iZsRglif5ZETpCfA2Lm9Nr1Kk_Ee0HiRwh4lDw/exec";


// Sistema de Caché de Metadatos para Optimización (V1.1)
const _metadataCache = new Map();
const _inflight = new Map();
let _cacheEpoch = 0;
const CACHE_TTL = 5 * 60 * 1000;
const CACHEABLE_ACTIONS = new Set(['getUsersList', 'getCitiesList', 'getFilterMetadata', 'getMaterials', 'getDashboardStats', 'getReportsHistory', 'getWeekly', 'getStoreInsightState']);
function invalidateReadCache() {
    ++_cacheEpoch;
    _metadataCache.clear();
    _inflight.clear();
}
const OFFLINE_CACHE_KEY = "xiaomiOfflineReadCacheV1";

function getOfflineCacheRecord(action, params) {
    try {
        const session = getSessionData();
        const all = JSON.parse(localStorage.getItem(OFFLINE_CACHE_KEY) || "{}");
        const key = `${session?.user || "anon"}:${action}:${JSON.stringify(params)}`;
        return all[key] || null;
    } catch (error) {
        return null;
    }
}

function getOfflineCacheEntry(action, params) {
    return getOfflineCacheRecord(action, params)?.data || null;
}

function setOfflineCacheEntry(action, params, data) {
    if (!data || data.status !== "success") return;
    try {
        const session = getSessionData();
        const all = JSON.parse(localStorage.getItem(OFFLINE_CACHE_KEY) || "{}");
        const key = `${session?.user || "anon"}:${action}:${JSON.stringify(params)}`;
        all[key] = { data, savedAt: Date.now() };
        const entries = Object.entries(all).sort((a, b) => b[1].savedAt - a[1].savedAt).slice(0, 25);
        localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
    } catch (error) {
        console.warn("No se pudo actualizar la lectura offline.", error);
    }
}

function _parseJsonSafe(text) {
    try {
        return JSON.parse(text);
    } catch (e) {
        throw new Error("El servidor devolvió una respuesta no válida. Reintenta en unos segundos.");
    }
}

/**
 * Motor de comunicación de lecturas (POST JSON sin token en URL)
 */
function sendGet(action, params = {}, useCache = false, _retried = false) {
    useCache = CACHEABLE_ACTIONS.has(action) && !params.refresh;
    const session = getSessionData();
    const epoch = _cacheEpoch;
    const sessionMatches = () => session?.token === getSessionData()?.token;
    const authKeyParams = session?.token && action !== "getLoginUsers" ? { ...params, token: session.token } : params;
    const cacheKey = action + JSON.stringify(authKeyParams);
    const cachedEntry = _metadataCache.get(cacheKey);
    if (useCache && cachedEntry && Date.now() - cachedEntry.savedAt < CACHE_TTL) return Promise.resolve(cachedEntry.data);
    if (!_retried && !params.refresh && _inflight.has(cacheKey)) return _inflight.get(cacheKey);

    const isSlowRead = action === 'getWeekly' || action === 'getDashboardStats' || action === 'getStoreInsightState';
    const timeoutMs = isSlowRead ? 90000 : 30000;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    const payload = JSON.stringify({
        action,
        ...params,
        ...(session?.token && action !== "getLoginUsers" ? { token: session.token } : {})
    });

    const promise = fetch(API_URL, {
        method: 'POST',
        body: payload,
        signal: controller.signal,
        headers: {
            'Content-Type': 'text/plain;charset=utf-8'
        }
    }).then(async res => {
        if (!res.ok) throw new Error(`HTTP Error: ${res.status}`);
        const data = _parseJsonSafe(await res.text());
        if (!sessionMatches()) return { status: 'stale' };
        if (handleAuthFailure(data)) {
            throw new Error(data.message || "Tu sesión ha caducado.");
        }
        if (epoch !== _cacheEpoch) {
            if (_inflight.get(cacheKey) === promise) _inflight.delete(cacheKey);
            if (!_retried) return sendGet(action, params, false, true);
            return { status: 'stale' };
        }
        setOfflineCacheEntry(action, params, data);
        if (useCache && data.status === 'success') _metadataCache.set(cacheKey, { data, savedAt: Date.now() });
        return data;
    }).catch(e => {
        if (!sessionMatches()) return { status: 'stale' };
        if (epoch !== _cacheEpoch && !_retried) {
            if (_inflight.get(cacheKey) === promise) _inflight.delete(cacheKey);
            return sendGet(action, params, false, true);
        }
        if (e.name === 'AbortError' || e instanceof TypeError) {
            const cachedRecord = getOfflineCacheRecord(action, params);
            if (cachedRecord?.data && (action !== 'getWeekly' || (cachedRecord.data.schedule && Object.keys(cachedRecord.data.schedule).length > 0))) {
                return { ...cachedRecord.data, offline: true, cachedAt: cachedRecord.savedAt || null };
            }
            if (e.name === 'AbortError') {
                throw new Error("Timeout: El servidor de Google ha tardado en responder. Pulsa Reintentar.");
            }
            throw new Error("Error de red o conexión bloqueada al consultar datos.");
        }
        throw e;
    }).finally(() => {
        clearTimeout(timeout);
        if (_inflight.get(cacheKey) === promise) _inflight.delete(cacheKey);
    });
    if (!_retried && epoch === _cacheEpoch) _inflight.set(cacheKey, promise);
    return promise;
}

/**
 * Motor de comunicación POST para subida de reportes y fotos
 */
async function sendPost(action, data = {}) {
    const session = getSessionData();
    const payload = JSON.stringify({ action, ...data, ...(session?.token && action !== "login" ? { token: session.token } : {}) });
    
    const isPhotoOrReport = action === 'saveReport' || action === 'updateReport' || action === 'exportCustomPDF' || action === 'syncSalesFromGoogleSheet';
    const timeoutMs = isPhotoOrReport ? 120000 : 35000;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(API_URL, { 
            method: 'POST', 
            body: payload, 
            signal: controller.signal,
            headers: {
                'Content-Type': 'text/plain;charset=utf-8' // Obligatorio para evitar preflight
            }
        });
        
        if (!res.ok) throw new Error(`HTTP Error: ${res.status}`);
        const result = _parseJsonSafe(await res.text());
        if (action !== 'login' && session?.token !== getSessionData()?.token) return {status: 'stale'};
        if (handleAuthFailure(result)) throw new Error(result.message || "Tu sesión ha caducado.");
        
        if (result.status === 'success' && action !== 'exportCustomPDF') {
            invalidateReadCache();
            try { localStorage.removeItem(OFFLINE_CACHE_KEY); } catch (error) { /* Storage can be blocked. */ }
        }
        return result;
    } catch (e) {
        console.error(`[API] fetch error:`, e);
        if (e.name === 'AbortError') throw new Error("La operación ha tardado demasiado tiempo. Revisa la conexión y vuelve a intentarlo.");
        if (e instanceof TypeError) throw new Error("Error de red o conexión bloqueada al enviar datos.");
        throw e;
    } finally {
        clearTimeout(timeout);
    }
}

function setSessionData(data) { 
    invalidateReadCache();
    try { localStorage.setItem('userSession', JSON.stringify({ ...data, expiresAt: data.expiresAt || Date.now() + (30 * 24 * 60 * 60 * 1000) })); }
    catch(e) { console.warn("LocalStorage bloqueado:", e); }
}

function getSessionData() { 
    try {
        const session = JSON.parse(localStorage.getItem('userSession'));
        if (!session?.token || (session.expiresAt && Date.now() >= session.expiresAt)) {
            localStorage.removeItem('userSession');
            return null;
        }
        return session;
    }
    catch(e) { return null; }
}

function clearSessionData() { 
    invalidateReadCache();
    try {
        localStorage.removeItem('userSession'); 
        localStorage.removeItem(OFFLINE_CACHE_KEY);
        _metadataCache.clear();
    } catch(e) {}
}

function handleAuthFailure(result) {
    if (result && (result.code === "AUTH_REQUIRED" || result.code === "SESSION_EXPIRED")) {
        clearSessionData();
        if (window.location.hash !== "#") window.location.hash = "#";
        return true;
    }
    return false;
}

const CONFIG = {
    VERSION: "56.1"
};

const api = {
    login: (user, pass) => sendPost("login", { user, pass }),
    logout: () => sendPost("logout"),
    getLoginUsers: () => sendGet("getLoginUsers"),
    getUsersList: () => sendGet("getUsersList", {}, true),
    getVacationData: (user) => sendGet("getVacationData", { user }),
    getAdminData: () => sendGet("getAdminData"),
    getDashboardStats: (params) => sendGet("getDashboardStats", params),
    getCustomPDF: (params) => sendPost("exportCustomPDF", params),
    getReportsHistory: (params) => sendGet("getReportsHistory", params),
    getCitiesList: () => sendGet("getCitiesList", {}, true),
    getFilterMetadata: () => sendGet("getFilterMetadata", {}, true),
    getMaterials: () => sendGet("getMaterials", {}, true),
    getMessages: (params) => sendGet("getMessages", params),
    getWeekly: (params) => sendGet("getWeekly", params),
    getStoreInsightState: (params = {}) => sendGet("getStoreInsightState", params, true),
    
    saveReport: (data, photos, requestId) => sendPost("saveReport", { data, photos, requestId }),
    updateReport: (req) => sendPost("updateReport", req),
    requestVacation: (req) => sendPost("requestVacation", req),
    updateRequest: (id, status) => sendPost("updateRequest", { id, status }),
    modifyExtra: (user, delta) => sendPost("modifyExtra", { user, delta }),
    modifyBase: (user, delta) => sendPost("modifyBase", { user, delta }),
    markMessageRead: (msgId) => sendPost("markMessageRead", { msgId }),
    markAllMessagesRead: (user) => sendPost("markAllMessagesRead", { user }),
    transferAssignment: (req) => sendPost("transferAssignment",req),
    saveCalendarAssignment: (req) => sendPost("saveMatrixAssignment",req),
    saveAssignment: (req) => sendPost("saveAssignment", req),
    adminProcessSelection: (req) => sendPost("adminProcessSelection", req),
    importSalesSnapshot: (req) => sendPost("importSalesSnapshot", req),
    syncSalesFromGoogleSheet: (req) => sendPost("syncSalesFromGoogleSheet", req),
    saveStoreEquivalence: (req) => sendPost("saveStoreEquivalence", req),
    upsertInsightCase: (req) => sendPost("upsertInsightCase", req),
    deleteReport: (id) => sendPost("deleteReport", { id })
};

window.setSessionData = setSessionData;
window.getSessionData = getSessionData;
window.clearSessionData = clearSessionData;
window.sendJSONP = sendGet; // Compatibilidad
window.sendPost = sendPost;
window.api = api;
