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
