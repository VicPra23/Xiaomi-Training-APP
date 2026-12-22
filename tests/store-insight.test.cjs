const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const engine = require('../src/services/storeInsightEngine.js');

test('reimporting the same W51 batch is idempotent and produces zero duplicates', () => {
    const csv = fs.readFileSync(path.join(__dirname, '..', 'data', 'store_insight_pilot_synthetic.csv'), 'utf8');
    const rows = engine.parseSalesCsv(csv);

    const first = engine.importSalesBatch({ snapshots: [] }, { sourceSheet: 'SO', rows });
    assert.equal(first.status, 'ok');
    assert.equal(first.audit.inserted, rows.length);
    assert.equal(first.audit.updated, 0);

    const second = engine.importSalesBatch(first, { sourceSheet: 'SO', rows });
    assert.equal(second.status, 'ok');
    assert.equal(second.snapshots.length, first.snapshots.length);
    assert.equal(second.audit.inserted, 0);
    assert.equal(second.audit.updated, rows.length);
});

test('importSalesBatch rejects AM - WEEKLY, filters subtotals/errors, and rolls back on malformed batch', () => {
    const base = engine.importSalesBatch({ snapshots: [] }, {
        sourceSheet: 'SO',
        rows: [{ storeCode: 'demo-mm-01', chain: 'MM', storeName: 'MM Demo Sur A', region: 'Center', isoYear: 2026, isoWeek: 51, gama: 'ALL_MODELS', target: 100, sellOut: 90 }]
    });
    assert.equal(base.status, 'ok');
    assert.equal(base.snapshots[0].storeCode, 'DEMO-MM-01');

    const blocked = engine.importSalesBatch(base, {
        sourceSheet: 'AM - WEEKLY',
        rows: [{ storeCode: 'DEMO-MM-01', isoYear: 2026, isoWeek: 51, gama: 'ALL_MODELS', target: '#REF!', sellOut: 0 }]
    });
    assert.equal(blocked.status, 'rollback');
    assert.equal(blocked.reason, 'BLOCKED_SHEET_AM_WEEKLY');
    assert.equal(blocked.snapshots.length, 1);

    const cleaned = engine.importSalesBatch({ snapshots: [] }, {
        sourceSheet: 'SO',
        rows: [
            { storeCode: '', storeName: 'TOTAL MM', isoYear: 2026, isoWeek: 51, target: 1000, sellOut: 900 },
            { storeCode: 'DEMO-MM-02', chain: 'MM', storeName: 'MM Demo Sur B', isoYear: 2026, isoWeek: 51, gama: 'X18_SERIES', target: 0, sellOut: '#DIV/0!' },
            { storeCode: 'DEMO-ECI-01', chain: 'ECI', storeName: 'ECI Demo', isoYear: 2026, isoWeek: 51, gama: 'X18_SERIES', target: 10, sellOut: '' }
        ]
    });
    assert.equal(cleaned.audit.skippedSubtotals, 1);
    assert.equal(cleaned.audit.formulaErrors, 1);
    assert.equal(cleaned.audit.zeroTargets, 1);
    assert.equal(cleaned.snapshots.find(s => s.storeCode === 'DEMO-ECI-01').sellOut, null);
});

test('parseRevenueHeaderBlocks reads week blocks by label regardless of column order', () => {
    const blocks = engine.parseRevenueHeaderBlocks(['Store Code', 'RETAILER', 'TOTAL ACC', 'W51', 'W49', 'W50']);
    assert.deepEqual(blocks.map(b => b.label), ['W51', 'W49', 'W50']);
    assert.equal(blocks[1].colIndex, 4);
});

test('resolveStoreIdentity matches by Store Code or approved alias and blocks ambiguous entries', () => {
    const eq = [
        { storeCode: 'DEMO-MM-01', chain: 'MM', excelName: 'MM Demo Sur A', appAlias: 'MediaMarkt Demo Sur A', status: 'approved' },
        { storeCode: 'DEMO-AMB-01', chain: 'MM', excelName: 'Media Demo Ambigua', appAlias: 'Media Demo', status: 'ambiguous' }
    ];
    assert.equal(engine.resolveStoreIdentity({ storeCode: 'demo-mm-01' }, eq).storeCode, 'DEMO-MM-01');
    assert.equal(engine.resolveStoreIdentity({ cuenta: 'MM', distribuidor: 'MediaMarkt Demo Sur A' }, eq).storeCode, 'DEMO-MM-01');
    assert.equal(engine.resolveStoreIdentity({ cuenta: 'MM', distribuidor: 'Media Demo' }, eq).matched, false);
});

test('classifyTrainingRecords keeps realizada, planificada, borrador, and cancelada strictly separate', () => {
    const res = engine.classifyTrainingRecords(
        [{ storeCode: 'DEMO-MM-01', fecha: '2026-12-10' }],
        [
            { storeCode: 'DEMO-MM-01', date: '2026-12-22', tentative: false },
            { storeCode: 'DEMO-MM-02', date: '2026-12-23', tentative: true },
            { storeCode: 'DEMO-ECI-01', date: '2026-12-24', status: 'cancelled' }
        ]
    );
    assert.equal(res.realizada.length, 1);
    assert.equal(res.planificada.length, 1);
    assert.equal(res.borrador.length, 1);
    assert.equal(res.cancelada.length, 1);
});

test('computeExpectedTarget calibrates MM vs ECI daily pace and returns Ritmo no calibrado when history is missing', () => {
    const mmThu = engine.computeExpectedTarget(100, 'MM', 4, true);
    const eciThu = engine.computeExpectedTarget(100, 'ECI', 4, true);
    assert.equal(mmThu.expectedTarget, 61);
    assert.equal(eciThu.expectedTarget, 48.2);

    const uncal = engine.computeExpectedTarget(100, 'MM', 4, false);
    assert.equal(uncal.paceCalibrated, false);
    assert.equal(uncal.paceLabel, 'Ritmo no calibrado');
});

test('evaluateStoreInsights handles channel-wide drop, Scenarios A/B/C, single case, and observable closure', () => {
    const csv = fs.readFileSync(path.join(__dirname, '..', 'data', 'store_insight_pilot_synthetic.csv'), 'utf8');
    const batch = engine.importSalesBatch({ snapshots: [] }, { sourceSheet: 'SO', rows: engine.parseSalesCsv(csv) });

    let cases = [];
    cases = engine.upsertInsightCase(cases, { storeCode: 'DEMO-ECI-01', gama: 'X18_SERIES', status: 'Acción formativa', contextCheck: 'training_confirmed', actionTaken: 'Microformación 25m' });
    cases = engine.upsertInsightCase(cases, { storeCode: 'DEMO-MM-01', gama: 'X18_SERIES', status: 'Escalado stock', contextCheck: 'stock_issue', actionTaken: 'Sin stock/demo' });

    // Closing without observable behavior must fail
    assert.throws(() => engine.upsertInsightCase(cases, { storeCode: 'DEMO-ECI-01', gama: 'X18_SERIES', status: 'Cerrado', observableBehavior: '' }), /OBSERVABLE_BEHAVIOR_REQUIRED_TO_CLOSE/);

    const evalRes = engine.evaluateStoreInsights({
        snapshots: batch.snapshots,
        cases,
        completedReports: [{ storeCode: 'DEMO-ECI-01', fecha: '2026-11-12', contenidos: 'X18' }],
        calendarEvents: [{ storeCode: 'DEMO-ECI-02', date: '2026-12-28', title: 'Visita ECI Demo Este', tentative: false }]
    });

    assert.ok(evalRes.channelReviews.length >= 1, 'Channel-wide review should trigger when >=60% drop on X18_SERIES');
    const sA = evalRes.rows.find(r => r.storeCode === 'DEMO-ECI-01');
    const sB = evalRes.rows.find(r => r.storeCode === 'DEMO-MM-01');
    const sC = evalRes.rows.find(r => r.storeCode === 'DEMO-ECI-04');
    assert.equal(sA.status, 'Acción formativa');
    assert.equal(sB.status, 'Escalado stock');
    assert.equal(sC.status, 'Validar con tienda');

    const route = engine.buildWeeklyRouteProposal({
        inboxRows: evalRes.rows,
        existingAgenda: [{ storeCode: 'DEMO-ECI-02', date: '2026-12-28', title: 'Visita ECI Demo Este' }]
    });
    assert.ok(route.drafts.every(d => d.tentative === true && d.approved === false && d.travelMinutes === null));
    assert.ok(route.drafts.some(d => d.calendarDeepLink.includes('action=draft')));
});

test('security: no real W51 store codes anywhere and no private spreadsheet ID in public frontend files', () => {
    const csv = fs.readFileSync(path.join(__dirname, '..', 'data', 'store_insight_pilot_synthetic.csv'), 'utf8');
    const js = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'storeInsightEngine.js'), 'utf8');
    const gs = fs.readFileSync(path.join(__dirname, '..', 'backend', 'Code.gs'), 'utf8');
    const dash = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Dashboard.js'), 'utf8');
    const apiJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'api.js'), 'utf8');
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const swJs = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
    const privateSheetId = ['1jyFVtRZdBR', '_VcQGRwunktGy', 'EtILNsCSaLX_AOdEhqQM'].join('');

    for (const forbiddenCode of ['MIESD', 'MIESS', 'MIESP', 'MIESO', 'PSES0031045']) {
        assert.equal(csv.includes(forbiddenCode), false, `Forbidden real token in CSV`);
        assert.equal(js.includes(forbiddenCode), false, `Forbidden real token in engine`);
        assert.equal(gs.includes(forbiddenCode), false, `Forbidden real token in Code.gs`);
        assert.equal(dash.includes(forbiddenCode), false, `Forbidden real token in Dashboard.js`);
    }
    for (const pubFile of [csv, js, dash, apiJs, html, swJs]) {
        assert.equal(pubFile.includes(privateSheetId), false, 'Private Spreadsheet ID must never be in public frontend files');
    }
});

test('extractSpreadsheetId parses Google Sheets URLs and Friday 5-day pacing calibrates MM vs ECI', () => {
    assert.equal(
        engine.extractSpreadsheetId('https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/edit?usp=drivesdk'),
        '1AbCdEfGhIjKlMnOpQrStUvWxYz123456'
    );
    assert.equal(engine.extractSpreadsheetId('1AbCdEfGhIjKlMnOpQrStUvWxYz123456'), '1AbCdEfGhIjKlMnOpQrStUvWxYz123456');
    assert.equal(engine.extractSpreadsheetId('not-a-valid-id'), '');

    const mmFri = engine.computeExpectedTarget(100, 'MM', 5, true);
    const eciFri = engine.computeExpectedTarget(100, 'ECI', 5, true);
    assert.equal(mmFri.expectedTarget, 73.2);
    assert.equal(eciFri.expectedTarget, 62);
    assert.match(mmFri.paceLabel, /día 5 \(73%\)/);
    assert.match(eciFri.paceLabel, /día 5 \(62%\)/);

    // AUTO mode (daysReported: null) respects each snapshot's own daysReported
    const evalAuto = engine.evaluateStoreInsights({
        snapshots: [
            { storeCode: 'DEMO-MM-01', chain: 'MM', storeName: 'MM Demo', region: 'Center', cluster: 'Madrid Sur', isoYear: 2026, isoWeek: 51, gama: 'ALL_MODELS', target: 100, sellOut: 75, daysReported: 5, owner: 'TM1' }
        ],
        config: { daysReported: null, hasComparableHistory: true }
    });
    assert.equal(evalAuto.rows[0].expectedAllTarget, 73.2);
});

test('V55.3 audit: accumulated target consistency prevents false alert on MM 75 vs 73.2 and handles Corte sin confirmar', () => {
    const evalRes = engine.evaluateStoreInsights({
        snapshots: [
            { storeCode: 'DEMO-MM-OK', chain: 'MM', storeName: 'MM En Ritmo', region: 'Center', cluster: 'Madrid Sur', isoYear: 2026, isoWeek: 50, gama: 'X18_SERIES', target: 100, sellOut: 50, daysReported: 7, owner: 'TM1' },
            { storeCode: 'DEMO-MM-OK', chain: 'MM', storeName: 'MM En Ritmo', region: 'Center', cluster: 'Madrid Sur', isoYear: 2026, isoWeek: 51, gama: 'X18_SERIES', target: 100, sellOut: 75, daysReported: 5, owner: 'TM1' },
            { storeCode: 'DEMO-MM-OK', chain: 'MM', storeName: 'MM En Ritmo', region: 'Center', cluster: 'Madrid Sur', isoYear: 2026, isoWeek: 51, gama: 'ALL_MODELS', target: 100, sellOut: 75, daysReported: 5, owner: 'TM1' }
        ],
        config: { daysReported: null, hasComparableHistory: true }
    });
    const row = evalRes.rows[0];
    assert.equal(row.expectedAllTarget, 73.2);
    assert.equal(row.expectedFocusTarget, 73.2);
    assert.match(row.reason, /En ritmo respecto al objetivo acumulado/);
    assert.equal(evalRes.channelReviews.length, 0, 'Store above accumulated target must not trigger channel drop');

    const unconfirmed = engine.computeExpectedTarget(100, 'MM', null, true);
    assert.equal(unconfirmed.cutConfirmed, false);
    assert.equal(unconfirmed.expectedTarget, null);
    assert.equal(unconfirmed.paceLabel, 'Corte sin confirmar');
});

test('V55.3 audit: ISO year rollover orders 2026-W52 before 2027-W01 and ignores stale cuts', () => {
    const evalCross = engine.evaluateStoreInsights({
        snapshots: [
            { storeCode: 'DEMO-YR-01', chain: 'ECI', storeName: 'ECI Año', region: 'Center', cluster: 'Centro', isoYear: 2027, isoWeek: 1, gama: 'X18_SERIES', target: 10, sellOut: 2, daysReported: 7, owner: 'TM1' },
            { storeCode: 'DEMO-YR-01', chain: 'ECI', storeName: 'ECI Año', region: 'Center', cluster: 'Centro', isoYear: 2026, isoWeek: 52, gama: 'X18_SERIES', target: 10, sellOut: 3, daysReported: 7, owner: 'TM1' },
            { storeCode: 'DEMO-YR-01', chain: 'ECI', storeName: 'ECI Año', region: 'Center', cluster: 'Centro', isoYear: 2026, isoWeek: 52, gama: 'ALL_MODELS', target: 100, sellOut: 60, daysReported: 7, owner: 'TM1' },
            { storeCode: 'DEMO-YR-01', chain: 'ECI', storeName: 'ECI Año', region: 'Center', cluster: 'Centro', isoYear: 2027, isoWeek: 1, gama: 'ALL_MODELS', target: 100, sellOut: 50, daysReported: 7, owner: 'TM1' }
        ],
        config: { daysReported: null, hasComparableHistory: true }
    });
    assert.equal(evalCross.rows[0].latestIsoYear, 2027);
    assert.equal(evalCross.rows[0].latestIsoWeek, 1);
    assert.equal(evalCross.rows[0].trend, '60% → 50%');
    assert.match(evalCross.rows[0].reason, /2 cortes recientes bajo objetivo acumulado/);

    // Stale gap (>2 weeks) must NOT count as 2 consecutive recent cuts
    const evalStale = engine.evaluateStoreInsights({
        snapshots: [
            { storeCode: 'DEMO-STALE', chain: 'MM', storeName: 'MM Antiguo', region: 'Center', cluster: 'Sur', isoYear: 2026, isoWeek: 10, gama: 'X18_SERIES', target: 10, sellOut: 1, daysReported: 7, owner: 'TM1' },
            { storeCode: 'DEMO-STALE', chain: 'MM', storeName: 'MM Antiguo', region: 'Center', cluster: 'Sur', isoYear: 2026, isoWeek: 51, gama: 'X18_SERIES', target: 10, sellOut: 1, daysReported: 7, owner: 'TM1' }
        ],
        config: { daysReported: null, hasComparableHistory: true }
    });
    assert.doesNotMatch(evalStale.rows[0].reason, /2 cortes recientes/);
});

test('V55.3 audit: dynamic route dates respect blockedDays, agendaConnected gate, and round-trip with Calendario Xiaomi', () => {
    const vm = require('node:vm');
    const routeBlocked = engine.buildWeeklyRouteProposal({
        inboxRows: [{
            storeCode: 'DEMO-ECI-01', chain: 'ECI', storeName: 'ECI Centro Demo', region: 'Center', cluster: 'Madrid Centro',
            owner: 'TM1', reason: '2 cortes bajo ritmo', supportType: 'visit', caseId: 'CASE-1',
            latestIsoYear: 2027, latestIsoWeek: 2, latestDaysReported: 5
        }],
        existingAgenda: [],
        blockedDays: { 'TM1|2027-01-18': { type: 'FESTIVO' } },
        agendaConnected: false
    });
    assert.equal(routeBlocked.canApproveRoutes, false);
    assert.equal(routeBlocked.drafts[0].suggestedDate, '2027-01-19', 'Must skip weekend and TM1 blocked day 2027-01-18');
    assert.notEqual(routeBlocked.drafts[0].suggestedDate, '2026-12-29');

    // Verify exact deep-link parses in Calendario Xiaomi/app.js
    const calAppCode = fs.readFileSync(path.join('C:', 'Users', 'victo', 'Documents', 'Calendario Xiaomi', 'app.js'), 'utf8');
    const match = calAppCode.match(/function buildDraftEventFromParams[\s\S]*?function parseDraftDeepLink[\s\S]*?\n\}/);
    assert.ok(match);
    const sandbox = { toIsoDate: () => '2027-01-15', URLSearchParams };
    vm.createContext(sandbox);
    vm.runInContext(match[0], sandbox);
    const urlObj = new URL(routeBlocked.drafts[0].calendarDeepLink);
    const parsedDraft = sandbox.parseDraftDeepLink(urlObj.search, [{ id: 'TM1', name: 'TM1' }]);
    assert.equal(parsedDraft.tentative, true);
    assert.equal(parsedDraft.syncGoogle, false);
    assert.equal(parsedDraft.date, '2027-01-19');
    assert.match(parsedDraft.notes, /\[STORE_CODE:DEMO-ECI-01\]/);
});

test('V55.4: normalizeCalendarMemberId maps trainer aliases and isolates each trainer agenda', () => {
    assert.equal(engine.normalizeCalendarMemberId('TM'), 'TM1');
    assert.equal(engine.normalizeCalendarMemberId('Tomás'), 'TM1');
    assert.equal(engine.normalizeCalendarMemberId('Francisco Javier'), 'TL1');
    assert.equal(engine.normalizeCalendarMemberId('Training Coordinator'), 'COORD');

    const route = engine.buildWeeklyRouteProposal({
        inboxRows: [
            {
                storeCode: 'DEMO-ECI-01', chain: 'ECI', storeName: 'ECI Centro', region: 'Center', cluster: 'Madrid Sur',
                owner: 'TM', reason: '2 cortes bajo ritmo', supportType: 'visit', caseId: 'CASE-TM',
                latestIsoYear: 2027, latestIsoWeek: 2, latestDaysReported: 5
            },
            {
                storeCode: 'DEMO-MM-LEV', chain: 'MM', storeName: 'MM Levante', region: 'East', cluster: 'Valencia',
                owner: 'TL1', reason: '2 cortes bajo ritmo', supportType: 'visit', caseId: 'CASE-TL',
                latestIsoYear: 2027, latestIsoWeek: 2, latestDaysReported: 5
            }
        ],
        existingAgenda: [
            { id: 'e1', memberId: 'TL1', date: '2027-01-19', startTime: '10:00', title: 'Madrid Sur / Otra tienda', tentative: false },
            { id: 'e2', memberId: 'TM1', date: '2027-01-20', startTime: '09:30', title: 'Madrid Sur / Visita existente', tentative: false }
        ],
        trainerId: 'TM1',
        agendaConnected: true
    });

    assert.equal(route.drafts.length, 1, 'Filtering by TM1 must exclude TL1 stores');
    assert.equal(route.drafts[0].owner, 'TM1');
    assert.equal(route.drafts[0].suggestedDate, '2027-01-20', 'Should group new Madrid Sur stop on TM1 existing Madrid Sur day');
    assert.equal(route.beforeSummary.scheduledVisits, 1, 'Must only count TM1 events, not TL1 events');
    assert.equal(route.beforeSummary.trainerEvents[0].memberId, 'TM1');
});

test('V55.5: initStoreInsightPanel mounts without ReferenceError for Admin and Trainer sessions', () => {
    const vm = require('node:vm');
    const dashCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Dashboard.js'), 'utf8');

    // Verify esc is declared before try { in renderDashboard
    const tryIdx = dashCode.indexOf('try {');
    const escIdx = dashCode.indexOf('const esc = value =>');
    assert.ok(escIdx > 0 && escIdx < tryIdx, 'esc must be declared outside try block in renderDashboard');

    const makeEl = (id) => ({
        id,
        value: id === 'siCutoffSelect' ? 'AUTO' : 'ALL',
        hidden: false,
        innerHTML: '',
        textContent: '',
        style: {},
        options: [{ value: 'ALL', text: 'Todos' }, { value: 'TM1', text: 'TM1' }],
        dataset: {},
        listeners: {},
        addEventListener(ev, fn) { this.listeners[ev] = fn; },
        appendChild(opt) { this.options.push(opt); },
        querySelectorAll() { return []; },
        querySelector() { return null; },
        scrollIntoView() {}
    });

    const runMount = (sessionObj, ctxArg) => {
        const els = new Map();
        const getEl = (id) => {
            if (!els.has(id)) els.set(id, makeEl(id));
            return els.get(id);
        };
        const sandbox = {
            window: { StoreInsightEngine: engine, escapeHTML: s => String(s ?? ''), location: { hash: '#dashboard' }, addEventListener: () => {} },
            document: {
                getElementById: (id) => getEl(id),
                createElement: () => makeEl('dyn')
            },
            getSessionData: () => sessionObj,
            fetch: async () => ({ ok: false }),
            console, setTimeout, clearTimeout, URLSearchParams, Date, Array, Object, Set, Map, Number, String, Boolean, JSON, Math
        };
        vm.createContext(sandbox);
        vm.runInContext(dashCode, sandbox);
        sandbox.initStoreInsightPanel(ctxArg);
        return els;
    };

    const adminEls = runMount({ user: 'Training Manager', role: 'Admin' }, { isAdmin: true, currentUser: 'Training Manager' });
    assert.equal(adminEls.get('siTrainerFilter').value, 'ALL');

    const trainerEls = runMount({ user: 'TM', role: 'User' }, { isAdmin: false, currentUser: 'TM' });
    assert.equal(trainerEls.get('siTrainerFilter').value, 'TM1');
});

test('V55.6: single-cut severe deviation flags underperforming stores worst-first, supports forcedStoreCodes, and Dashboard avoids silent demo fallback', () => {
    const evalRes = engine.evaluateStoreInsights({
        snapshots: [
            { storeCode: 'DEMO-GOOD', chain: 'MM', storeName: 'MM Bien', region: 'Center', cluster: 'Madrid', isoYear: 2026, isoWeek: 51, gama: 'X18_SERIES', target: 10, sellOut: 9, daysReported: 7, owner: 'TM1' },
            { storeCode: 'DEMO-BAD', chain: 'ECI', storeName: 'ECI Mal', region: 'Center', cluster: 'Madrid', isoYear: 2026, isoWeek: 51, gama: 'X18_SERIES', target: 10, sellOut: 1, daysReported: 7, owner: 'TM1' }
        ]
    });
    assert.equal(evalRes.rows[0].storeCode, 'DEMO-BAD', 'Worst store must sort first');
    assert.equal(evalRes.rows[0].isUnderperforming, true);
    assert.equal(evalRes.rows[0].status, 'Validar con tienda');
    assert.equal(evalRes.rows[1].isUnderperforming, false);

    const routeForced = engine.buildWeeklyRouteProposal({
        inboxRows: evalRes.rows,
        forcedStoreCodes: ['DEMO-GOOD'],
        agendaConnected: true
    });
    assert.ok(routeForced.drafts.some(d => d.storeCode === 'DEMO-GOOD'), 'forcedStoreCodes must allow adding any chosen store to route');

    const dashCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Dashboard.js'), 'utf8');
    assert.ok(dashCode.includes("mode: 'loading'"), 'Must start in loading mode instead of synthetic demo');
    assert.ok(dashCode.includes('siRegionFilter'), 'Must expose region filter');
    assert.ok(dashCode.includes('siOnlyUnderperforming'), 'Must expose underperforming filter');
    assert.ok(dashCode.includes('siErrorBanner'), 'Must show explicit error banner instead of silent demo fallback');
});

test('V55.7: Code.gs deduplicated, fast permission guidance, and frontend cache/error resilience', () => {
    const codeGs = fs.readFileSync(path.join(__dirname, '..', 'backend', 'Code.gs'), 'utf8');
    assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse cleanly');
    const syncMatches = codeGs.match(/function syncSalesFromGoogleSheet\b/g) || [];
    const calMatches = codeGs.match(/function _fetchCalendarioWeeklyContext\b/g) || [];
    assert.equal(syncMatches.length, 1, 'syncSalesFromGoogleSheet must appear exactly once');
    assert.equal(calMatches.length, 1, '_fetchCalendarioWeeklyContext must appear exactly once');
    assert.ok(codeGs.includes('snapshots.length > 0'), 'getStoreInsightState must skip Calendario fetch when snapshots are empty');
    assert.ok(codeGs.includes('Comparte el documento como Lector'), 'Must provide actionable permission guidance');

    const apiCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'api.js'), 'utf8');
    assert.ok(apiCode.includes("'getStoreInsightState'"), 'CACHEABLE_ACTIONS must include getStoreInsightState');
    assert.ok(apiCode.includes('getStoreInsightState: (params = {}) => sendGet("getStoreInsightState", params, true)'), 'getStoreInsightState must forward params and allow caching');

    const dashCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Dashboard.js'), 'utf8');
    assert.ok(dashCode.includes('loadPrivateState(true, true)'), 'Retry button must force refresh');
    assert.ok(dashCode.includes('forceRefresh ? { refresh: true } : {}'), 'loadPrivateState must forward refresh flag');
    assert.ok(dashCode.includes('siState.errorMessage = errMsg;'), 'Sync button must update siState.errorMessage on error');
});
