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
    assert.ok(route.drafts.every(d => d.tentative === true && d.approved === false && (d.travelMinutes === null || Number.isFinite(d.travelMinutes))));
    assert.ok(route.drafts.some(d => d.calendarDeepLink.includes('action=draft')));
});

test('security: no real W51 store codes anywhere and no private spreadsheet ID in public frontend files', () => {
    const csv = fs.readFileSync(path.join(__dirname, '..', 'data', 'store_insight_pilot_synthetic.csv'), 'utf8');
    const js = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'storeInsightEngine.js'), 'utf8');
    const gs = fs.readFileSync(path.join(__dirname, '..', 'backend', 'Code.gs'), 'utf8');
    const dash = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Dashboard.js'), 'utf8');
    const stores = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Stores.js'), 'utf8');
    const apiJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'api.js'), 'utf8');
    const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const swJs = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
    const privateSheetId = ['1jyFVtRZdBR', '_VcQGRwunktGy', 'EtILNsCSaLX_AOdEhqQM'].join('');

    for (const forbiddenCode of ['MIESD', 'MIESS', 'MIESP', 'MIESO', 'PSES0031045']) {
        assert.equal(csv.includes(forbiddenCode), false, `Forbidden real token in CSV`);
        assert.equal(js.includes(forbiddenCode), false, `Forbidden real token in engine`);
        assert.equal(gs.includes(forbiddenCode), false, `Forbidden real token in Code.gs`);
        assert.equal(dash.includes(forbiddenCode), false, `Forbidden real token in Dashboard.js`);
        assert.equal(stores.includes(forbiddenCode), false, `Forbidden real token in Stores.js`);
    }
    for (const pubFile of [csv, js, dash, stores, apiJs, html, swJs]) {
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

    // Verify exact deep-link parses in Calendario Xiaomi/app.js (portable across OSes)
    const calAppPath = path.resolve(__dirname, '..', '..', 'Calendario Xiaomi', 'app.js');
    if (fs.existsSync(calAppPath)) {
        const calAppCode = fs.readFileSync(calAppPath, 'utf8');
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
    }
    const deepParams = new URL(routeBlocked.drafts[0].calendarDeepLink).searchParams;
    assert.equal(deepParams.get('action'), 'draft');
    assert.equal(deepParams.get('date'), '2027-01-19');
    assert.equal(deepParams.get('storeCode'), null, 'Privacy: storeCode must NOT travel in calendar URL');
    assert.equal(deepParams.get('reason'), null, 'Privacy: internal reason must NOT travel in calendar URL');
    assert.match(routeBlocked.drafts[0].privateBrief, /\[STORE_CODE:DEMO-ECI-01\]/);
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
    const storesCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Stores.js'), 'utf8');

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
            window: { StoreInsightEngine: engine, escapeHTML: s => String(s ?? ''), location: { hash: '#tiendas' }, addEventListener: () => {} },
            document: {
                getElementById: (id) => getEl(id),
                createElement: () => makeEl('dyn')
            },
            getSessionData: () => sessionObj,
            fetch: async () => ({ ok: false }),
            console, setTimeout, clearTimeout, URLSearchParams, Date, Array, Object, Set, Map, Number, String, Boolean, JSON, Math
        };
        vm.createContext(sandbox);
        vm.runInContext(storesCode, sandbox);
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

    const storesCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Stores.js'), 'utf8');
    assert.ok(storesCode.includes("mode: 'loading'"), 'Must start in loading mode instead of synthetic demo');
    assert.ok(storesCode.includes('siRegionFilter'), 'Must expose region filter');
    assert.ok(storesCode.includes('siOnlyUnderperforming'), 'Must expose underperforming filter');
    assert.ok(storesCode.includes('siErrorBanner'), 'Must show explicit error banner instead of silent demo fallback');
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

    const storesCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Stores.js'), 'utf8');
    assert.ok(storesCode.includes('loadPrivateState(true, true)'), 'Retry button must force refresh');
    assert.ok(storesCode.includes('forceRefresh ? { refresh: true } : {}'), 'loadPrivateState must forward refresh flag');
    assert.ok(storesCode.includes('siState.errorMessage = errMsg;'), 'Sync button must update siState.errorMessage on error');
});

test('V55.8: fixes all 5 audited bugs and implements reliability, capacity, commercial priority, impact & privacy', () => {
    const today = '2026-12-22T12:00:00Z';

    // Bug 1: forcing a stock-blocked store NEVER creates a physical visit draft
    const stockRoute = engine.buildWeeklyRouteProposal({
        inboxRows: [{
            storeCode: 'DEMO-STK-01', chain: 'MM', storeName: 'MM Sin Stock', region: 'Center', cluster: 'Madrid',
            owner: 'TM1', reason: 'Rotura de stock', status: 'Escalado stock', supportType: 'blocked',
            latestIsoYear: 2026, latestIsoWeek: 51, latestDaysReported: 5, cutConfirmed: true
        }],
        forcedStoreCodes: ['DEMO-STK-01'],
        todayDate: today,
        agendaConnected: true
    });
    assert.equal(stockRoute.drafts.length, 0, 'Must never propose a visit for a stock-blocked store even when forced');
    assert.equal(stockRoute.blockedByStock.length, 1);

    // Bug 2: tentative events do NOT count as scheduled; match strictly by storeCode (not fuzzy storeName)
    const agendaRoute = engine.buildWeeklyRouteProposal({
        inboxRows: [{
            storeCode: 'DEMO-STR-01', chain: 'ECI', storeName: 'ECI Centro', region: 'Center', cluster: 'Madrid',
            owner: 'TM1', reason: 'Formación', status: 'Acción formativa', supportType: 'visit',
            latestIsoYear: 2026, latestIsoWeek: 51, latestDaysReported: 5, cutConfirmed: true
        }],
        existingAgenda: [
            { id: 't1', memberId: 'TM1', date: '2026-12-23', title: 'ECI Centro', storeCode: 'DEMO-STR-01', tentative: true },
            { id: 'f1', memberId: 'TM1', date: '2026-12-24', title: 'ECI Centro otra', storeCode: 'OTHER-99', tentative: false }
        ],
        todayDate: today,
        agendaConnected: true
    });
    assert.equal(agendaRoute.beforeSummary.scheduledVisits, 1, 'Tentative event must not count as confirmed scheduled visit');
    assert.equal(agendaRoute.beforeSummary.tentativeVisits, 1);
    assert.equal(agendaRoute.afterSummary.leveragedCount, 0, 'Must match strictly by storeCode, not fuzzy title');

    // Bug 3: Friday with 0 sales counts as 5 reported days; Code.gs does not default to W51; CSV missing daysReported -> null
    const daysZeroFri = engine.detectReportedDaysFromDailyMatrix([
        ['STORE CODE', 'STORE NAME', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'],
        ['DEMO-01', 'Tienda 1', 2, 1, 3, 1, 0, '', '']
    ]);
    assert.equal(daysZeroFri, 5, 'Numeric 0 on Friday must count as day 5 reported');
    const parsedNoDays = engine.parseSalesCsv('storeCode,isoWeek,target,sellOut\nDEMO-01,51,10,5');
    assert.equal(parsedNoDays[0].daysReported, null, 'Missing daysReported must stay null, never default to 7');
    const codeGs = fs.readFileSync(path.join(__dirname, '..', 'backend', 'Code.gs'), 'utf8');
    assert.equal(codeGs.includes('detectedWeek = 51'), false, 'Code.gs must never invent week 51');

    // Bug 4: 5 stores with empty agenda must spread across days respecting max 2 visits/day
    const fiveStores = [1, 2, 3, 4, 5].map(i => ({
        storeCode: `DEMO-CAP-${i}`, chain: 'MM', storeName: `MM Cap ${i}`, region: 'Center', cluster: 'Madrid',
        owner: 'TM1', reason: 'Demo X18', status: 'Acción formativa', supportType: 'visit',
        latestIsoYear: 2026, latestIsoWeek: 51, latestDaysReported: 5, cutConfirmed: true
    }));
    const capRoute = engine.buildWeeklyRouteProposal({
        inboxRows: fiveStores,
        existingAgenda: [],
        todayDate: today,
        maxVisitsPerDay: 2,
        agendaConnected: true
    });
    const countsByDate = capRoute.drafts.reduce((acc, d) => { acc[d.suggestedDate] = (acc[d.suggestedDate] || 0) + 1; return acc; }, {});
    assert.ok(Object.values(countsByDate).every(c => c <= 2), 'No day may exceed 2 visits');
    assert.ok(Object.keys(countsByDate).length >= 3, '5 visits must spread across at least 3 days');

    // Bug 5: stale store from October (W40) NEVER proposes a past date and blocks route approval
    const staleEval = engine.evaluateStoreInsights({
        snapshots: [
            { storeCode: 'DEMO-OLD', chain: 'MM', storeName: 'MM Antigua', region: 'Center', cluster: 'Madrid', isoYear: 2026, isoWeek: 40, gama: 'X18_SERIES', target: 20, sellOut: 2, daysReported: 7, owner: 'TM1' }
        ],
        config: { todayDate: today, maxDataAgeDays: 14 }
    });
    assert.equal(staleEval.rows[0].dataStale, true);
    assert.ok(staleEval.rows[0].dataAgeDays > 14);
    const staleRoute = engine.buildWeeklyRouteProposal({
        inboxRows: staleEval.rows,
        todayDate: today,
        agendaConnected: true
    });
    assert.equal(staleRoute.drafts.length, 0, 'Stale data must not generate past or active route drafts');
    assert.equal(staleRoute.canApproveRoutes, false);

    // Proposal 3: Commercial priority ranks losing 35 units above tiny store losing 3 units
    const prioEval = engine.evaluateStoreInsights({
        snapshots: [
            { storeCode: 'DEMO-TINY', chain: 'MM', storeName: 'MM Pequeña', region: 'Center', cluster: 'Madrid', isoYear: 2026, isoWeek: 51, gama: 'X18_SERIES', target: 6, sellOut: 3, daysReported: 7, owner: 'TM1' },
            { storeCode: 'DEMO-BIG', chain: 'MM', storeName: 'MM Grande', region: 'Center', cluster: 'Madrid', isoYear: 2026, isoWeek: 51, gama: 'X18_SERIES', target: 100, sellOut: 65, daysReported: 7, owner: 'TM1' }
        ],
        config: { todayDate: today }
    });
    assert.equal(prioEval.rows[0].storeCode, 'DEMO-BIG', 'Store losing 35 units must rank above tiny store losing 3 units');
    assert.match(prioEval.rows[0].commercialPriority.explanation, /Brecha -35 uds/);

    // Proposal 4: Measurable impact (Before / +7d / +14d) + workedTopic & behaviorImproved persistence
    let cases = engine.upsertInsightCase([], {
        storeCode: 'DEMO-IMP', gama: 'X18_SERIES', status: 'En seguimiento',
        actionTaken: 'Microformación', workedTopic: 'Objeción precio', behaviorImproved: 'yes', actionDate: '2026-12-08'
    });
    assert.equal(cases[0].workedTopic, 'Objeción precio');
    assert.equal(cases[0].behaviorImproved, 'yes');
    const impact = engine.computeCaseImpactSummary([
        { storeCode: 'DEMO-IMP', chain: 'MM', isoYear: 2026, isoWeek: 50, gama: 'X18_SERIES', target: 20, sellOut: 10, daysReported: 7 },
        { storeCode: 'DEMO-IMP', chain: 'MM', isoYear: 2026, isoWeek: 51, gama: 'X18_SERIES', target: 20, sellOut: 16, daysReported: 7 }
    ], cases[0], null, 'X18_SERIES', true);
    assert.equal(impact.before.pct, 50);
    assert.equal(impact.day7.pct, 80);
    assert.match(impact.attributionNote, /no atribuible automáticamente/i);

    // Proposal 5: Offline cache disables route approval & calendar URL hides private IDs/reasons
    const offlineRoute = engine.buildWeeklyRouteProposal({
        inboxRows: [{
            storeCode: 'DEMO-PRIV', chain: 'ECI', storeName: 'ECI Privada', region: 'Center', cluster: 'Madrid',
            owner: 'TM1', reason: 'Dato confidencial interno', status: 'Acción formativa', supportType: 'visit',
            latestIsoYear: 2026, latestIsoWeek: 51, latestDaysReported: 5, cutConfirmed: true
        }],
        todayDate: today,
        agendaConnected: true,
        isOfflineCache: true
    });
    assert.equal(offlineRoute.canApproveRoutes, false, 'Offline cache must block route approval');
    const privUrl = new URL(offlineRoute.drafts[0].calendarDeepLink);
    assert.equal(privUrl.searchParams.get('storeCode'), null);
    assert.equal(privUrl.searchParams.get('caseId'), null);
    assert.equal(privUrl.searchParams.get('reason'), null);
    assert.equal(privUrl.searchParams.get('objective'), null);
});

test('V55.9: fixes all 10 critical [Alta] audit findings across frontend, engine, sw.js, and Code.gs', () => {
    const dashCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Dashboard.js'), 'utf8');
    const reportCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'ReportForm.js'), 'utf8');
    const vacCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Vacations.js'), 'utf8');
    const swCode = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
    const codeGs = fs.readFileSync(path.join(__dirname, '..', 'backend', 'Code.gs'), 'utf8');

    // #1: No inline onerror XSS in photo thumbnails; strict fileId validation + delegated error listener
    assert.equal(dashCode.includes('onerror='), false, 'Dashboard.js must not use inline onerror attribute');
    assert.ok(dashCode.includes('data-fallback-thumb='), 'Dashboard.js must use data-fallback-thumb');
    assert.ok(dashCode.includes('/^[A-Za-z0-9_-]+$/.test(rawId)'), 'fileId must be strictly validated');

    // #2: RBAC in getStoreInsightState and upsertInsightCase + Admin-only auto-sync
    assert.ok(codeGs.includes('isAdminSession && effectiveSourceId'), 'Auto-sync must only run for Admin');
    assert.ok(codeGs.includes('AUTO_SYNC_GUARD_V1'), 'Auto-sync must be guarded against duplicate concurrent runs');
    assert.ok(codeGs.includes('No tienes permiso para modificar casos de otra zona/formador.'), 'upsertInsightCase must enforce RBAC');

    // #3: MediaMarkt <-> MM chain normalization + storeCode in _validateReportData / getReportsHistory / ReportForm
    assert.equal(engine.normalizeChainCode('MediaMarkt'), 'MM');
    assert.equal(engine.normalizeChainCode('El Corte Inglés'), 'ECI');
    const eq = [{ storeCode: 'DEMO-MM-01', chain: 'MM', excelName: 'MM Demo Sur A', appAlias: 'MM Demo Sur A', status: 'approved' }];
    assert.equal(engine.resolveStoreIdentity({ cuenta: 'MediaMarkt', distribuidor: 'MM Demo Sur A' }, eq).storeCode, 'DEMO-MM-01');
    assert.ok(codeGs.includes('storeCode: text(data.storeCode, 40).toUpperCase()'), '_validateReportData must preserve storeCode');
    assert.ok(codeGs.includes('storeCode: (colMap.STORE_CODE !== undefined'), 'getReportsHistory must return storeCode');
    assert.ok(reportCode.includes('ds.onchange = (ev) => syncApprovedStoreCode(ev.target.value)'), 'ReportForm must not accumulate change listeners');

    // #4: Empty strings ("") and formula errors must become null, never 0 or "5030"
    assert.equal(engine.computeExpectedTarget('', 'MM', 5, true).expectedTarget, null);
    const emptyEval = engine.evaluateStoreInsights({
        snapshots: [
            { storeCode: 'DEMO-EMP-1', chain: 'MM', storeName: 'MM Vacía', region: 'Center', cluster: 'Madrid', isoYear: 2026, isoWeek: 51, gama: 'ALL_MODELS', target: '', sellOut: '', daysReported: '', owner: 'TM1' },
            { storeCode: 'DEMO-EMP-2', chain: 'MM', storeName: 'MM Parcial', region: 'Center', cluster: 'Madrid', isoYear: 2026, isoWeek: 51, gama: 'ALL_MODELS', target: 50, sellOut: 30, daysReported: 7, owner: 'TM1' }
        ],
        config: { todayDate: '2026-12-22T12:00:00Z' }
    });
    assert.equal(emptyEval.rows.find(r => r.storeCode === 'DEMO-EMP-1').actualAllSellOut, null);
    assert.equal(emptyEval.rows.find(r => r.storeCode === 'DEMO-EMP-1').isUnderperforming, false);
    assert.equal(emptyEval.rows[0].peerGroup.includes('5030'), false, 'Peer group must never concatenate strings');

    // #5: All ScriptLock finally blocks in Code.gs must check if (locked)
    const releaseCount = (codeGs.match(/lock\.releaseLock\(\)/g) || []).length;
    const guardedFinallyCount = (codeGs.match(/if \(locked\) \{|if \(lock\) lock\.releaseLock/g) || []).length;
    assert.ok(guardedFinallyCount >= releaseCount, 'Every lock.releaseLock() must be guarded by if (locked)');

    // #6: adminProcessSelection handles non-contiguous "Días: ..." and Vacations.js renders #vacRetryBtn on error
    assert.ok(codeGs.includes('const isRangeLabel = /\\bal\\b/i.test(rangeStr)'), 'adminProcessSelection must distinguish Días: from Del...al');
    assert.ok(codeGs.includes('label = "Días: " + sDates.map'), 'adminProcessSelection must emit Días: for non-contiguous dates');
    assert.ok(vacCode.includes('id="vacRetryBtn"'), 'Vacations.js must offer retry button on load error');

    // #7: deleteReport uses _findReportRowIndex and fallbackRowIdx never overrides mismatched timestamp
    assert.ok(codeGs.includes('const targetRow = _findReportRowIndex(s, id, p.rowIdx);'), 'deleteReport must use _findReportRowIndex');
    assert.ok(codeGs.includes('if (rowIdx === -1 && !hasExpectedTs && fallbackRowIdx !== undefined)'), '_findReportRowIndex must not use fallbackRowIdx on timestamp mismatch');

    // #8: sw.js matches exact versioned request before offline ignoreSearch fallback
    assert.ok(swCode.includes('cache.match(request).then(cached =>'), 'sw.js must check exact versioned cache first');
    assert.ok(swCode.includes('.catch(() => cache.match(request, { ignoreSearch: true }))'), 'sw.js must only ignoreSearch on offline fallback');

    // #9: Stores.js rolls back optimistic state & Code.gs preserves detectedSignal/reviewDate
    const storesCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Stores.js'), 'utf8');
    assert.ok(storesCode.includes('item.status = prevStatus;'), 'Stores.js must roll back equivalence status on error');
    assert.ok(storesCode.includes('siState.cases = prevCases;'), 'Stores.js must roll back siState.cases on server error');
    assert.ok(codeGs.includes('req.detectedSignal !== undefined ? String(req.detectedSignal || "").trim() : existingDetectedSignal'), 'Code.gs must preserve detectedSignal');

    // #10: ReportForm photo compression has timeouts and try/catch
    assert.ok(reportCode.includes('heicTimeout'), 'heic2any must have a timeout');
    assert.ok(reportCode.includes("Contexto 2D no disponible"), 'img.onload fallback must handle missing 2D context inside try/catch');
});

test('V56.0: dedicated #tiendas view with 5-column table, channel review filter, zone routes & CSV export', () => {
    const mainCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
    const swCode = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
    const dashCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Dashboard.js'), 'utf8');
    const storesCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Stores.js'), 'utf8');

    assert.match(mainCode, /'#tiendas': \{ src: 'src\/views\/Stores\.js\?v=56\.\d+', global: 'renderStores' \}/, 'Router must register #tiendas');
    assert.ok(mainCode.includes("case '#tiendas': renderStores(app); break;"), 'Router must renderStores for #tiendas');
    assert.ok(swCode.includes("'./src/views/Stores.js'"), 'sw.js APP_SHELL must cache Stores.js');
    assert.equal(dashCode.includes('storeInsightSection'), false, 'Dashboard.js must not embed Store Insight');
    assert.ok(dashCode.includes("window.location.hash = '#tiendas'"), 'Dashboard jump button must navigate to #tiendas');

    assert.equal(storesCode.includes('siChannelBanner'), false, 'Stores.js must NOT render red siChannelBanner');
    assert.ok(storesCode.includes('siMoreFiltersPanel'), 'Stores.js must have collapsible #siMoreFiltersPanel');
    assert.ok(storesCode.includes('siChannelReviewFilter'), 'Channel review must be a filter inside #siMoreFiltersPanel');
    assert.ok(storesCode.includes('colspan="5"'), 'Desktop table must use compact 5-column layout');
    assert.ok(storesCode.includes('si-zone-card') && storesCode.includes('si-export-zone-btn'), 'Routes must group by Zone with per-zone CSV export');
    assert.ok(storesCode.includes('siExportRoutesCsvBtn') && storesCode.includes('siExportInboxCsvBtn'), 'Must expose CSV exports for routes and stores');
    assert.ok(storesCode.includes("if (/^[=+\\-@]/.test(s)) s = `'${s}`;"), 'CSV export must sanitize formula prefixes');
});

test('V56.1: distributes remote and physical stops across days using real report times, distances, and islands', () => {
    const today = '2026-12-28T12:00:00Z';

    // 1. 10 remote stores must spread across multiple days (max 4/day), never all on day 1
    const tenRemotes = Array.from({ length: 10 }, (_, idx) => ({
        storeCode: `DEMO-REM-${idx + 1}`, chain: 'MM', storeName: `MM Remota ${idx + 1}`,
        region: 'East', cluster: 'Alicante', owner: 'TL1', reason: 'Validar contexto',
        status: 'Validar con tienda', supportType: 'remote',
        latestIsoYear: 2026, latestIsoWeek: 51, latestDaysReported: 7, cutConfirmed: true
    }));
    const remRoute = engine.buildWeeklyRouteProposal({ inboxRows: tenRemotes, todayDate: today, maxRemotePerDay: 4, agendaConnected: true });
    const remByDay = remRoute.drafts.reduce((acc, d) => { acc[d.suggestedDate] = (acc[d.suggestedDate] || 0) + 1; return acc; }, {});
    assert.ok(Object.keys(remByDay).length >= 3, '10 remote stops must spread across at least 3 days');
    assert.ok(Object.values(remByDay).every(c => c <= 4), 'No day may exceed 4 remote stops');

    // 2. Alicante vs Valencia (166 km) must go on different days; two Alicante stores share the same day
    const distRoute = engine.buildWeeklyRouteProposal({
        inboxRows: [
            { storeCode: 'DEMO-ALC-1', chain: 'MM', storeName: 'Media Alicante', region: 'East', cluster: 'Alicante', owner: 'TL1', reason: 'Demo', status: 'Acción formativa', supportType: 'visit', latestIsoYear: 2026, latestIsoWeek: 51, latestDaysReported: 7, cutConfirmed: true },
            { storeCode: 'DEMO-VLC-1', chain: 'MM', storeName: 'Media Valencia', region: 'East', cluster: 'Valencia', owner: 'TL1', reason: 'Demo', status: 'Acción formativa', supportType: 'visit', latestIsoYear: 2026, latestIsoWeek: 51, latestDaysReported: 7, cutConfirmed: true },
            { storeCode: 'DEMO-ALC-2', chain: 'ECI', storeName: 'ECI Alicante', region: 'East', cluster: 'Alicante', owner: 'TL1', reason: 'Demo', status: 'Acción formativa', supportType: 'visit', latestIsoYear: 2026, latestIsoWeek: 51, latestDaysReported: 7, cutConfirmed: true }
        ],
        trainerProfiles: { TL1: { avgOnsiteVisitMin: 90, avgRemoteSessionMin: 30, avgDailyCapacityMin: 240, avgStoresPerDay: 2, homeProvince: 'Alicante', sampleReports: 12 } },
        todayDate: today,
        agendaConnected: true
    });
    const dAlc1 = distRoute.drafts.find(d => d.storeCode === 'DEMO-ALC-1');
    const dVlc1 = distRoute.drafts.find(d => d.storeCode === 'DEMO-VLC-1');
    const dAlc2 = distRoute.drafts.find(d => d.storeCode === 'DEMO-ALC-2');
    assert.equal(dAlc1.suggestedDate, dAlc2.suggestedDate, 'Same-city Alicante stores should group on same day');
    assert.notEqual(dAlc1.suggestedDate, dVlc1.suggestedDate, 'Alicante and Valencia (166 km) must be on separate days');
    assert.equal(dAlc1.durationMin, 90, 'Must use trainer real avgOnsiteVisitMin from reports');
    assert.equal(dAlc2.travelMinutes, 20, 'Intra-city travel must be ~20 min');

    // 3. Island separation (Gran Canaria vs Tenerife)
    const islRoute = engine.buildWeeklyRouteProposal({
        inboxRows: [
            { storeCode: 'DEMO-GC-1', chain: 'MM', storeName: 'MM Las Palmas', region: 'Canary Islands', cluster: 'Canarias', owner: 'TS1', reason: 'Demo', status: 'Acción formativa', supportType: 'visit', latestIsoYear: 2026, latestIsoWeek: 51, latestDaysReported: 7, cutConfirmed: true },
            { storeCode: 'DEMO-TF-1', chain: 'ECI', storeName: 'ECI Santa Cruz de Tenerife', region: 'Canary Islands', cluster: 'Canarias', owner: 'TS1', reason: 'Demo', status: 'Acción formativa', supportType: 'visit', latestIsoYear: 2026, latestIsoWeek: 51, latestDaysReported: 7, cutConfirmed: true }
        ],
        todayDate: today,
        agendaConnected: true
    });
    assert.notEqual(islRoute.drafts[0].suggestedDate, islRoute.drafts[1].suggestedDate, 'Different islands must never share the same day');

    // 4. Unknown location keeps travelMinutes === null
    const unkRoute = engine.buildWeeklyRouteProposal({
        inboxRows: [{ storeCode: 'DEMO-UNK-1', chain: 'MM', storeName: 'Tienda Piloto X', region: 'Zona Z', cluster: 'Zona Z', owner: 'TM1', reason: 'Demo', status: 'Acción formativa', supportType: 'visit', latestIsoYear: 2026, latestIsoWeek: 51, latestDaysReported: 7, cutConfirmed: true }],
        todayDate: today,
        agendaConnected: true
    });
    assert.equal(unkRoute.drafts[0].travelMinutes, null, 'Unknown location must not invent travel minutes');

    // 5. Code.gs & Stores.js wiring
    const codeGs = fs.readFileSync(path.join(__dirname, '..', 'backend', 'Code.gs'), 'utf8');
    const storesCode = fs.readFileSync(path.join(__dirname, '..', 'src', 'views', 'Stores.js'), 'utf8');
    assert.ok(codeGs.includes('trainerProfiles: outTrainerProfiles') && codeGs.includes('provinceOwners: outProvinceOwners'), 'Code.gs must return trainerProfiles and provinceOwners');
    assert.ok(storesCode.includes('trainerProfiles: siState.trainerProfiles') && storesCode.includes('Desplazamiento (min)'), 'Stores.js must pass trainerProfiles and export travel columns');
});

test('V56.2: Code.gs merges FESTIVOS with hidden FESTIVOS YYYY tabs without breaking rollover or Jan 2027', () => {
    const codeGs = fs.readFileSync(path.join(__dirname, '..', 'backend', 'Code.gs'), 'utf8');
    assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse cleanly');
    assert.ok(codeGs.includes('function _getAllFestivosRows('), 'Must define _getAllFestivosRows');
    assert.ok(codeGs.includes('function _getAllFestivosRowsFromSs('), 'Must define _getAllFestivosRowsFromSs');
    assert.ok(codeGs.includes('/^FESTIVOS\\s+\\d{4}$/i'), 'Must match hidden FESTIVOS YYYY sheets');
    assert.ok(codeGs.includes('_getAllFestivosRowsFromSs(ss)'), '_runVacationRollover must read all FESTIVOS tabs');
    const getAllCalls = (codeGs.match(/_getAllFestivosRows\(/g) || []).length;
    assert.ok(getAllCalls >= 5, 'All cached holiday readers (Admin, VacationData, Weekly, AdminProcessSelection) must use _getAllFestivosRows');
});

test('V56.3: Saturday holiday auto-grants +1 extra day and notifies everyone except Victor and Javier Rubio', () => {
    const vm = require('vm');
    const codeGs = fs.readFileSync(path.join(__dirname, '..', 'backend', 'Code.gs'), 'utf8');

    const sheetsData = {
        USUARIOS: [
            ['Usuario', 'Nombre', 'Sede', 'Pass', 'Email', 'Activo', 'Base'],
            ['TM', 'Tomás', 'Madrid', 'x', 'tomasrubiolo@salesland.net', 'Sí', 23],
            ['TS', 'Fabio', 'Málaga', 'x', 'fabiogarcia@salesland.net', 'Sí', 23],
            ['TN', 'Hamza', 'Gijón', 'x', 'hamzagaya@salesland.net', 'Sí', 23],
            ['TB', 'Carles', 'Barcelona', 'x', 'carleshinojosa@salesland.net', 'Sí', 23],
            ['TL', 'Francisco Javier', 'Alicante', 'x', 'franciscocerezo@salesland.net', 'Sí', 23],
            ['Training Creator', 'David', 'Sevilla', 'x', 'davidotero@salesland.net', 'Sí', 23],
            ['Training Coordinator', 'Victor', 'Madrid', 'x', 'victorprado@salesland.net', 'Sí', 23],
            ['Training Manager', 'Javier', 'Madrid', 'x', 'javierr@xiaomi.com', 'Sí', 23]
        ],
        FESTIVOS: [
            ['Usuario', 'Nombre', 'Sede', 'F1'],
            ['TM', 'Tomás', 'Madrid', '2027-05-01'],
            ['TS', 'Fabio', 'Málaga', '2027-05-01'],
            ['TN', 'Hamza', 'Gijón', '2027-05-01'],
            ['TB', 'Carles', 'Barcelona', '2027-05-01'],
            ['TL', 'Francisco Javier', 'Alicante', '2027-05-01'],
            ['Training Creator', 'David', 'Sevilla', '2027-05-01'],
            ['Training Coordinator', 'Victor', 'Madrid', '2027-05-01'],
            ['Training Manager', 'Javier', 'Madrid', '2027-05-01']
        ],
        'FESTIVOS 2026': [
            ['Usuario', 'Nombre', 'Sede', 'F1'],
            ['TM', 'Tomás', 'Madrid', '2026-12-25']
        ],
        'DIAS EXTRAS': [
            ['Usuarios', 'Días libres'],
            ['TM', 2],
            ['TL', 1],
            ['Training Coordinator', 5],
            ['Training Manager', 3]
        ],
        MENSAJES: [
            ['ID', 'Date', 'ToUser', 'FromUser', 'Text', 'Read']
        ]
    };

    const makeSheet = (name) => ({
        getName: () => name,
        getLastRow: () => sheetsData[name].length,
        getDataRange: () => ({
            getValues: () => sheetsData[name].map(r => r.slice())
        }),
        getRange: (r, c, numRows, numCols) => ({
            setValues: (vals) => {
                while (sheetsData[name].length < r - 1 + numRows) sheetsData[name].push([]);
                for (let i = 0; i < numRows; i++) {
                    for (let j = 0; j < numCols; j++) {
                        sheetsData[name][r - 1 + i][c - 1 + j] = vals[i][j];
                    }
                }
            }
        }),
        appendRow: (row) => {
            sheetsData[name].push(row.slice());
        }
    });

    const propsStore = {};
    const cacheStore = {};
    const createdTriggers = [];

    const sandbox = {
        console,
        Date,
        Math,
        JSON,
        Set,
        Map,
        Object,
        Array,
        String,
        Number,
        Boolean,
        RegExp,
        Error,
        Session: {
            getScriptTimeZone: () => 'Europe/Madrid'
        },
        Utilities: {
            formatDate: (d, tz, fmt) => {
                const dt = new Date(d);
                const y = dt.getUTCFullYear();
                const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
                const day = String(dt.getUTCDate()).padStart(2, '0');
                if (fmt === 'u') {
                    const dow = dt.getUTCDay();
                    return String(dow === 0 ? 7 : dow);
                }
                if (fmt === 'yyyy-MM-dd') return `${y}-${m}-${day}`;
                if (fmt === 'dd/MM/yyyy') return `${day}/${m}/${y}`;
                return `${y}-${m}-${day}`;
            },
            computeDigest: () => [1, 2, 3, 4],
            DigestAlgorithm: { SHA_256: 'SHA_256' }
        },
        PropertiesService: {
            getScriptProperties: () => ({
                getProperty: (k) => (Object.prototype.hasOwnProperty.call(propsStore, k) ? propsStore[k] : null),
                setProperty: (k, v) => { propsStore[k] = String(v); },
                getProperties: () => ({ ...propsStore }),
                deleteProperty: (k) => { delete propsStore[k]; }
            })
        },
        CacheService: {
            getScriptCache: () => ({
                get: (k) => (Object.prototype.hasOwnProperty.call(cacheStore, k) ? cacheStore[k] : null),
                put: (k, v) => { cacheStore[k] = v; },
                removeAll: (keys) => { keys.forEach(k => delete cacheStore[k]); }
            })
        },
        LockService: {
            getScriptLock: () => ({
                waitLock: () => true,
                releaseLock: () => {}
            })
        },
        SpreadsheetApp: {
            openById: () => ({
                getSheets: () => Object.keys(sheetsData).map(makeSheet),
                getSheetByName: (n) => (sheetsData[n] ? makeSheet(n) : null),
                insertSheet: (n) => { sheetsData[n] = []; return makeSheet(n); }
            }),
            flush: () => {}
        },
        ScriptApp: {
            WeekDay: { MONDAY: 'MONDAY', FRIDAY: 'FRIDAY', SATURDAY: 'SATURDAY' },
            getProjectTriggers: () => [],
            deleteTrigger: () => {},
            newTrigger: (fn) => {
                const builder = {
                    timeBased: () => builder,
                    onWeekDay: (wd) => { builder._wd = wd; return builder; },
                    onMonthDay: (md) => { builder._md = md; return builder; },
                    atHour: (h) => { builder._h = h; return builder; },
                    nearMinute: (m) => { builder._m = m; return builder; },
                    create: () => { createdTriggers.push({ fn, wd: builder._wd, md: builder._md, h: builder._h, m: builder._m }); }
                };
                return builder;
            }
        }
    };

    vm.createContext(sandbox);
    vm.runInContext(codeGs, sandbox);

    // 1. Multi-tab holiday merge in _buildFestivosMapByUser
    const mergedFestivos = sandbox._buildFestivosMapByUser([
        ['Usuario', 'Nombre', 'Sede', 'F1'],
        ['TM', 'Tomás', 'Madrid', '2027-05-01'],
        ['TM', 'Tomás', 'Madrid', '2026-12-25']
    ]);
    assert.ok(mergedFestivos['tm'].has('2027-05-01') && mergedFestivos['tm'].has('2026-12-25'), 'Must merge FESTIVOS and hidden FESTIVOS YYYY without overwriting');

    // 2. Exclusion helper: Victor & Javier Rubio excluded; TL (Francisco Javier) included
    assert.strictEqual(sandbox._isExcludedFromSaturdayHolidayExtra('Training Coordinator', 'Victor', 'victorprado@salesland.net'), true);
    assert.strictEqual(sandbox._isExcludedFromSaturdayHolidayExtra('Training Manager', 'Javier', 'javierr@xiaomi.com'), true);
    assert.strictEqual(sandbox._isExcludedFromSaturdayHolidayExtra('TL', 'Francisco Javier', 'franciscocerezo@salesland.net'), false);
    assert.strictEqual(sandbox._isExcludedFromSaturdayHolidayExtra('TM', 'Tomás', 'tomasrubiolo@salesland.net'), false);
    assert.strictEqual(sandbox._isExcludedFromSaturdayHolidayExtra('Training Creator', 'David', 'davidotero@salesland.net'), false);

    // 3. Friday (2027-04-30) skips immediately
    const fridayRes = sandbox._processSaturdayHolidayExtras(new Date('2027-04-30T10:00:00Z'), false);
    assert.strictEqual(fridayRes.status, 'skipped');
    assert.strictEqual(fridayRes.reason, 'not_saturday');

    // 4. Saturday holiday (2027-05-01) grants +1 and sends message to all except Victor & Javier Rubio
    const satRes = sandbox._processSaturdayHolidayExtras(new Date('2027-05-01T10:00:00Z'), false);
    assert.strictEqual(satRes.status, 'success');
    assert.deepStrictEqual(Array.from(satRes.grantedUsers), ['TM', 'TS', 'TN', 'TB', 'TL', 'Training Creator']);

    const extraByUser = {};
    sheetsData['DIAS EXTRAS'].slice(1).forEach(r => { extraByUser[r[0]] = r[1]; });
    assert.strictEqual(extraByUser['TM'], 3);
    assert.strictEqual(extraByUser['TL'], 2);
    assert.strictEqual(extraByUser['TS'], 1);
    assert.strictEqual(extraByUser['TN'], 1);
    assert.strictEqual(extraByUser['TB'], 1);
    assert.strictEqual(extraByUser['Training Creator'], 1);
    assert.strictEqual(extraByUser['Training Coordinator'], 5, 'Victor must remain unchanged');
    assert.strictEqual(extraByUser['Training Manager'], 3, 'Javier Rubio must remain unchanged');

    const sentMsgs = sheetsData.MENSAJES.slice(1);
    assert.strictEqual(sentMsgs.length, 6);
    assert.ok(sentMsgs.every(m => m[4].includes('día extra') && m[4].includes('festivo no disfrutado') && m[4].includes('01/05/2027')));
    assert.ok(!sentMsgs.some(m => m[2] === 'Training Coordinator' || m[2] === 'Training Manager'));

    // 5. Idempotency: second run on same Saturday skips
    const satSecondRes = sandbox._processSaturdayHolidayExtras(new Date('2027-05-01T16:00:00Z'), false);
    assert.strictEqual(satSecondRes.status, 'skipped');
    assert.strictEqual(satSecondRes.reason, 'already_checked_today');
    assert.strictEqual(sheetsData.MENSAJES.slice(1).length, 6);

    // 6. setupAllTriggers registers Saturday 08:30 trigger
    sandbox.setupAllTriggers();
    const satTrigger = createdTriggers.find(t => t.fn === 'runSaturdayHolidayExtraCheck');
    assert.ok(satTrigger, 'setupAllTriggers must register runSaturdayHolidayExtraCheck');
    assert.strictEqual(satTrigger.wd, 'SATURDAY');
    assert.strictEqual(satTrigger.h, 8);
    assert.strictEqual(satTrigger.m, 30);
});
