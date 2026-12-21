(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.StoreInsightEngine = factory();
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const CHAIN_DAILY_WEIGHTS = {
        MM: [0.227, 0.140, 0.125, 0.118, 0.122, 0.163, 0.105],
        ECI: [0.133, 0.112, 0.114, 0.123, 0.138, 0.206, 0.174]
    };

    const BLOCKED_SHEETS = ['AM - WEEKLY'];
    const FORMULA_ERRORS = ['#REF!', '#DIV/0!', '#N/A', '#VALUE!', '#NAME?', '#NUM!'];

    function normalizeStoreCode(raw) {
        if (raw === null || raw === undefined) return '';
        return String(raw).trim().toUpperCase();
    }

    function extractSpreadsheetId(input) {
        const s = String(input || '').trim();
        if (!s) return '';
        const urlMatch = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
        if (urlMatch) return urlMatch[1];
        if (/^[a-zA-Z0-9_-]{20,}$/.test(s)) return s;
        return '';
    }

    function isSubtotalRow(row) {
        const fields = [row?.storeCode, row?.storeName, row?.region, row?.chain];
        return fields.some(val => {
            const txt = String(val || '').trim().toUpperCase();
            return txt === 'TOTAL' || txt.startsWith('TOTAL ') || txt === 'SUBTOTAL' || txt.startsWith('SUBTOTAL ');
        });
    }

    function hasFormulaError(val) {
        if (typeof val !== 'string') return false;
        const t = val.trim().toUpperCase();
        return FORMULA_ERRORS.indexOf(t) !== -1;
    }

    function parseNullableNumber(val) {
        if (val === null || val === undefined || val === '') return null;
        if (typeof val === 'number') return Number.isFinite(val) ? val : null;
        const s = String(val).trim();
        if (!s || hasFormulaError(s)) return null;
        const n = Number(s.replace(',', '.'));
        return Number.isFinite(n) ? n : null;
    }

    function parseRevenueHeaderBlocks(headerRow) {
        const blocks = [];
        if (!Array.isArray(headerRow)) return blocks;
        for (let i = 0; i < headerRow.length; i++) {
            const label = String(headerRow[i] || '').trim().toUpperCase();
            const m = label.match(/^W(\d{1,2})$/);
            if (m) {
                blocks.push({ label, isoWeek: Number(m[1]), colIndex: i });
            }
        }
        return blocks;
    }

    function parseSalesCsv(csvText) {
        const lines = String(csvText || '')
            .replace(/^\uFEFF/, '')
            .split(/\r?\n/)
            .map(l => l.trim())
            .filter(Boolean);
        if (lines.length < 2) return [];
        const splitCsvLine = line => {
            const out = [];
            let cur = '';
            let inQuotes = false;
            for (let i = 0; i < line.length; i++) {
                const ch = line[i];
                if (ch === '"') {
                    inQuotes = !inQuotes;
                } else if (ch === ',' && !inQuotes) {
                    out.push(cur.trim());
                    cur = '';
                } else {
                    cur += ch;
                }
            }
            out.push(cur.trim());
            return out;
        };
        const headers = splitCsvLine(lines[0]);
        const idx = name => headers.findIndex(h => h.toLowerCase() === name.toLowerCase());
        const cCode = idx('storeCode');
        const cChain = idx('chain');
        const cName = idx('storeName');
        const cReg = idx('region');
        const cCluster = idx('cluster');
        const cYear = idx('isoYear');
        const cWeek = idx('isoWeek');
        const cGama = idx('gama');
        const cTgt = idx('target');
        const cSo = idx('sellOut');
        const cDays = idx('daysReported');
        const cOwner = idx('owner');
        if (cCode === -1 || cWeek === -1 || cTgt === -1 || cSo === -1) {
            throw new Error('INVALID_CSV_SCHEMA');
        }
        const rows = [];
        for (let i = 1; i < lines.length; i++) {
            const cols = splitCsvLine(lines[i]);
            rows.push({
                storeCode: cols[cCode],
                chain: cChain >= 0 ? cols[cChain] : '',
                storeName: cName >= 0 ? cols[cName] : '',
                region: cReg >= 0 ? cols[cReg] : '',
                cluster: cCluster >= 0 ? cols[cCluster] : '',
                isoYear: cYear >= 0 ? Number(cols[cYear]) : 2026,
                isoWeek: Number(cols[cWeek]),
                gama: cGama >= 0 ? cols[cGama] : 'ALL_MODELS',
                target: cols[cTgt],
                sellOut: cols[cSo],
                daysReported: cDays >= 0 ? Number(cols[cDays]) : 7,
                owner: cOwner >= 0 ? cols[cOwner] : ''
            });
        }
        return rows;
    }

    function snapshotKey(rec) {
        return `${normalizeStoreCode(rec.storeCode)}|${Number(rec.isoYear)}|${Number(rec.isoWeek)}|${String(rec.gama || 'ALL_MODELS').trim().toUpperCase()}`;
    }

    function importSalesBatch(existingState, incomingPayload) {
        const state = existingState || { snapshots: [], lastValidSnapshot: null, importLog: [] };
        const sourceSheet = String(incomingPayload?.sourceSheet || '').trim().toUpperCase();
        const rawRows = incomingPayload?.rows;

        const failRollback = (reason) => ({
            status: 'rollback',
            reason,
            snapshots: Array.isArray(state.snapshots) ? state.snapshots.slice() : [],
            lastValidSnapshot: state.lastValidSnapshot || null,
            importLog: (state.importLog || []).concat([{ at: new Date().toISOString(), status: 'rollback', reason }]),
            audit: { inserted: 0, updated: 0, skippedSubtotals: 0, formulaErrors: 0, zeroTargets: 0, negativeReturns: 0, duplicatesInBatch: 0 }
        });

        if (BLOCKED_SHEETS.some(b => b.toUpperCase() === sourceSheet)) {
            return failRollback('BLOCKED_SHEET_AM_WEEKLY');
        }
        if (!Array.isArray(rawRows) || rawRows.length === 0) {
            return failRollback('EMPTY_OR_INVALID_BATCH');
        }

        const map = new Map();
        (state.snapshots || []).forEach(r => map.set(snapshotKey(r), Object.assign({}, r)));

        const seenInBatch = new Set();
        const audit = {
            inserted: 0,
            updated: 0,
            skippedSubtotals: 0,
            formulaErrors: 0,
            zeroTargets: 0,
            negativeReturns: 0,
            duplicatesInBatch: 0,
            missingValues: 0
        };

        for (let i = 0; i < rawRows.length; i++) {
            const raw = rawRows[i];
            if (!raw || typeof raw !== 'object') return failRollback('MALFORMED_ROW');
            if (isSubtotalRow(raw)) {
                audit.skippedSubtotals++;
                continue;
            }
            const code = normalizeStoreCode(raw.storeCode);
            const isoYear = Number(raw.isoYear);
            const isoWeek = Number(raw.isoWeek);
            if (!code || !Number.isFinite(isoYear) || !Number.isFinite(isoWeek) || isoWeek < 1 || isoWeek > 53) {
                continue;
            }

            if (hasFormulaError(raw.target) || hasFormulaError(raw.sellOut)) {
                audit.formulaErrors++;
            }

            const target = parseNullableNumber(raw.target);
            const sellOut = parseNullableNumber(raw.sellOut);
            if (target === 0) audit.zeroTargets++;
            if (sellOut === null || target === null) audit.missingValues++;
            if (sellOut !== null && sellOut < 0) audit.negativeReturns++;

            const gama = String(raw.gama || 'ALL_MODELS').trim().toUpperCase();
            const key = `${code}|${isoYear}|${isoWeek}|${gama}`;
            if (seenInBatch.has(key)) {
                audit.duplicatesInBatch++;
            }
            seenInBatch.add(key);

            const normalized = {
                key,
                storeCode: code,
                chain: String(raw.chain || '').trim().toUpperCase(),
                storeName: String(raw.storeName || '').trim(),
                region: String(raw.region || '').trim(),
                cluster: String(raw.cluster || '').trim(),
                isoYear,
                isoWeek,
                gama,
                target,
                sellOut,
                daysReported: Number.isFinite(Number(raw.daysReported)) ? Number(raw.daysReported) : 7,
                owner: String(raw.owner || '').trim()
            };

            if (map.has(key)) {
                audit.updated++;
            } else {
                audit.inserted++;
            }
            map.set(key, normalized);
        }

        const nextSnapshots = Array.from(map.values());
        const snapshotMeta = { at: new Date().toISOString(), sourceSheet: sourceSheet || 'CSV', totalRows: nextSnapshots.length, audit };
        return {
            status: 'ok',
            snapshots: nextSnapshots,
            lastValidSnapshot: snapshotMeta,
            importLog: (state.importLog || []).concat([Object.assign({ status: 'ok' }, snapshotMeta)]),
            audit
        };
    }

    function resolveStoreIdentity(record, equivalenceTable) {
        const directCode = normalizeStoreCode(record?.storeCode);
        if (directCode) {
            return { matched: true, storeCode: directCode, via: 'storeCode' };
        }
        const alias = String(record?.distribuidor || record?.storeName || '').trim().toLowerCase();
        const chain = String(record?.chain || record?.cuenta || '').trim().toUpperCase();
        if (!alias || !Array.isArray(equivalenceTable)) {
            return { matched: false, storeCode: '', via: null, reason: 'AMBIGUOUS_OR_UNMAPPED' };
        }
        const match = equivalenceTable.find(e => {
            if (String(e.status || '').toLowerCase() !== 'approved') return false;
            const eChain = String(e.chain || '').trim().toUpperCase();
            if (chain && eChain && eChain !== chain) return false;
            return String(e.appAlias || '').trim().toLowerCase() === alias || String(e.excelName || '').trim().toLowerCase() === alias;
        });
        if (match && normalizeStoreCode(match.storeCode)) {
            return { matched: true, storeCode: normalizeStoreCode(match.storeCode), via: 'equivalence' };
        }
        return { matched: false, storeCode: '', via: null, reason: 'AMBIGUOUS_OR_UNMAPPED' };
    }

    function classifyTrainingRecords(completedReports, calendarEvents) {
        const realizada = [];
        const planificada = [];
        const borrador = [];
        const cancelada = [];

        (completedReports || []).forEach(r => {
            realizada.push(Object.assign({}, r, { recordState: 'realizada' }));
        });
        (calendarEvents || []).forEach(ev => {
            const st = String(ev.status || '').trim().toLowerCase();
            if (st === 'cancelled' || st === 'cancelada') {
                cancelada.push(Object.assign({}, ev, { recordState: 'cancelada' }));
            } else if (ev.tentative === true) {
                borrador.push(Object.assign({}, ev, { recordState: 'borrador' }));
            } else {
                planificada.push(Object.assign({}, ev, { recordState: 'planificada' }));
            }
        });
        return { realizada, planificada, borrador, cancelada };
    }

    function computeExpectedTarget(weeklyTarget, chain, daysReported, hasComparableHistory) {
        if (weeklyTarget === null || weeklyTarget === undefined || !Number.isFinite(Number(weeklyTarget))) {
            return { expectedTarget: null, paceCalibrated: false, paceLabel: 'Sin objetivo' };
        }
        const tgt = Number(weeklyTarget);
        const days = Number.isFinite(Number(daysReported)) ? Math.max(1, Math.min(7, Number(daysReported))) : 7;
        if (days >= 7) {
            return { expectedTarget: tgt, paceCalibrated: true, paceLabel: 'Semana completa (100%)' };
        }
        const weights = CHAIN_DAILY_WEIGHTS[String(chain || '').trim().toUpperCase()];
        if (!hasComparableHistory || !weights) {
            return { expectedTarget: null, paceCalibrated: false, paceLabel: 'Ritmo no calibrado' };
        }
        const share = weights.slice(0, days).reduce((acc, w) => acc + w, 0);
        return {
            expectedTarget: Math.round(tgt * share * 10) / 10,
            paceCalibrated: true,
            paceLabel: `Ritmo ${String(chain).toUpperCase()} día ${days} (${Math.round(share * 100)}%)`
        };
    }

    function upsertInsightCase(cases, input) {
        const list = Array.isArray(cases) ? cases.map(c => Object.assign({}, c)) : [];
        const code = normalizeStoreCode(input?.storeCode);
        const gama = String(input?.gama || 'X18_SERIES').trim().toUpperCase();
        if (!code) throw new Error('STORE_CODE_REQUIRED');

        const status = String(input?.status || 'Validar con tienda').trim();
        const behavior = String(input?.observableBehavior || '').trim();
        if (status === 'Cerrado' && !behavior) {
            throw new Error('OBSERVABLE_BEHAVIOR_REQUIRED_TO_CLOSE');
        }

        const idx = list.findIndex(c => normalizeStoreCode(c.storeCode) === code && String(c.gama || '').toUpperCase() === gama && c.status !== 'Cerrado');
        const nextCase = {
            caseId: (idx >= 0 ? list[idx].caseId : input.caseId) || `CASE-${code}-${gama}`,
            storeCode: code,
            gama,
            status,
            detectedSignal: input.detectedSignal !== undefined ? input.detectedSignal : (idx >= 0 ? list[idx].detectedSignal : ''),
            contextCheck: input.contextCheck !== undefined ? input.contextCheck : (idx >= 0 ? list[idx].contextCheck : 'pending'),
            actionTaken: input.actionTaken !== undefined ? input.actionTaken : (idx >= 0 ? list[idx].actionTaken : ''),
            observableBehavior: behavior || (idx >= 0 ? list[idx].observableBehavior : ''),
            reviewDate: input.reviewDate !== undefined ? input.reviewDate : (idx >= 0 ? list[idx].reviewDate : ''),
            updatedAt: new Date().toISOString()
        };

        if (idx >= 0) {
            list[idx] = nextCase;
        } else {
            list.push(nextCase);
        }
        return list;
    }

    function evaluateStoreInsights(opts) {
        const snapshots = opts?.snapshots || [];
        const cases = opts?.cases || [];
        const classified = classifyTrainingRecords(opts?.completedReports || [], opts?.calendarEvents || []);
        const cfg = Object.assign({
            minTarget: 5,
            requiredCuts: 2,
            alertThreshold: 0.80,
            channelWideRatio: 0.60,
            focusGama: 'X18_SERIES',
            currentWeek: 51,
            daysReported: null,
            hasComparableHistory: true
        }, opts?.config || {});

        // Index snapshots by storeCode -> gama -> week
        const byStore = new Map();
        snapshots.forEach(s => {
            const code = normalizeStoreCode(s.storeCode);
            if (!code) return;
            if (!byStore.has(code)) byStore.set(code, []);
            byStore.get(code).push(s);
        });

        // First pass: compute store metrics for focusGama + ALL_MODELS
        const rawEval = [];
        byStore.forEach((rows, code) => {
            const focusRows = rows.filter(r => r.gama === cfg.focusGama).sort((a, b) => a.isoWeek - b.isoWeek);
            const allRows = rows.filter(r => r.gama === 'ALL_MODELS').sort((a, b) => a.isoWeek - b.isoWeek);
            const latestFocus = focusRows[focusRows.length - 1] || null;
            const latestAll = allRows[allRows.length - 1] || null;
            const meta = latestFocus || latestAll;
            if (!meta) return;

            const days = cfg.daysReported !== null ? cfg.daysReported : (meta.daysReported || 7);
            const paceAll = latestAll ? computeExpectedTarget(latestAll.target, meta.chain, days, cfg.hasComparableHistory) : { expectedTarget: null, paceCalibrated: false, paceLabel: 'Sin datos' };
            const paceFocus = latestFocus ? computeExpectedTarget(latestFocus.target, meta.chain, days, cfg.hasComparableHistory) : { expectedTarget: null, paceCalibrated: false, paceLabel: 'Sin datos' };

            const allTrend = allRows.map(r => (r.target && r.sellOut !== null) ? `${Math.round((r.sellOut / r.target) * 100)}%` : 'N/D').join(' → ');
            const focusBelowCuts = focusRows.filter(r => r.target !== null && r.target >= cfg.minTarget && r.sellOut !== null && (r.sellOut / r.target) < cfg.alertThreshold).length;
            const allBelowCuts = allRows.filter(r => r.target !== null && r.target >= cfg.minTarget && r.sellOut !== null && (r.sellOut / r.target) < cfg.alertThreshold).length;

            const activeCase = cases.find(c => normalizeStoreCode(c.storeCode) === code && String(c.gama || '').toUpperCase() === cfg.focusGama && c.status !== 'Cerrado')
                || cases.find(c => normalizeStoreCode(c.storeCode) === code && String(c.gama || '').toUpperCase() === cfg.focusGama)
                || null;

            const lastTraining = classified.realizada
                .filter(r => normalizeStoreCode(r.storeCode) === code)
                .sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')))[0] || null;
            const nextPlanned = classified.planificada
                .filter(ev => normalizeStoreCode(ev.storeCode) === code)
                .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))[0] || null;

            rawEval.push({
                storeCode: code,
                chain: meta.chain,
                storeName: meta.storeName,
                region: meta.region,
                cluster: meta.cluster,
                owner: meta.owner,
                allTrend,
                latestAll,
                latestFocus,
                paceAll,
                paceFocus,
                focusBelowCuts,
                allBelowCuts,
                activeCase,
                lastTraining,
                nextPlanned
            });
        });

        // Compute comparable peer group stats by (chain, region)
        const peerStats = {};
        rawEval.forEach(item => {
            const pk = `${item.chain}|${item.region}`;
            if (!peerStats[pk]) peerStats[pk] = { allTgt: 0, allSo: 0, focusEligible: 0, focusDropping: 0 };
            if (item.latestAll && item.latestAll.target !== null && item.latestAll.sellOut !== null) {
                peerStats[pk].allTgt += item.latestAll.target;
                peerStats[pk].allSo += item.latestAll.sellOut;
            }
            if (item.latestFocus && item.latestFocus.target !== null && item.latestFocus.target >= cfg.minTarget && item.latestFocus.sellOut !== null) {
                peerStats[pk].focusEligible++;
                if ((item.latestFocus.sellOut / item.latestFocus.target) < cfg.alertThreshold) {
                    peerStats[pk].focusDropping++;
                }
            }
        });

        const channelReviews = [];
        Object.keys(peerStats).forEach(pk => {
            const st = peerStats[pk];
            if (st.focusEligible >= 2 && (st.focusDropping / st.focusEligible) >= cfg.channelWideRatio) {
                const [chain, region] = pk.split('|');
                channelReviews.push({
                    chain,
                    region,
                    gama: cfg.focusGama,
                    affectedStores: st.focusDropping,
                    totalComparable: st.focusEligible,
                    ratio: Math.round((st.focusDropping / st.focusEligible) * 100),
                    recommendation: `Revisión de canal (${chain} · ${region}): ${st.focusDropping}/${st.focusEligible} tiendas caen en ${cfg.focusGama}. Evitar visitas sueltas sin causa individual.`
                });
            }
        });

        const rows = rawEval.map(item => {
            const pk = `${item.chain}|${item.region}`;
            const st = peerStats[pk];
            const peerPct = st && st.allTgt > 0 ? Math.round((st.allSo / st.allTgt) * 100) : null;
            const peerGroupLabel = peerPct !== null ? `${item.region} ${item.chain} (${peerPct}%)` : `${item.region} ${item.chain}`;

            const focusTgt = item.latestFocus?.target;
            const focusSo = item.latestFocus?.sellOut;
            const activeCase = item.activeCase;

            let status = 'Validar con tienda';
            let reason = 'Falta validar contexto en tienda (stock, promo/precio, exposición).';
            let nextAction = 'Llamada rápida: validar stock y exposición';
            let supportType = 'remote';
            let priorityRank = 2;

            if (activeCase && activeCase.status === 'Cerrado') {
                status = 'Cerrado';
                reason = `Caso cerrado en revisita: ${activeCase.observableBehavior || 'conducta verificada'}.`;
                nextAction = 'Sin acción pendiente';
                supportType = 'none';
                priorityRank = 5;
            } else if (activeCase && activeCase.contextCheck === 'stock_issue') {
                status = 'Escalado stock';
                reason = 'Rotura de stock o unidad demo ausente confirmada en tienda.';
                nextAction = 'Bloqueada visita formativa · escalar stock/exposición';
                supportType = 'blocked';
                priorityRank = 4;
            } else if (activeCase && activeCase.status === 'En seguimiento') {
                status = 'En seguimiento';
                reason = `Acción ya en curso (${activeCase.actionTaken || 'seguimiento activo'}).`;
                nextAction = item.nextPlanned ? `Verificar conducta en visita (${item.nextPlanned.date})` : 'Revisita pendiente de conducta observable';
                supportType = item.nextPlanned ? 'leverage' : 'none';
                priorityRank = 3;
            } else if (!item.paceAll.paceCalibrated) {
                status = 'Validar con tienda';
                reason = 'Ritmo no calibrado para corte parcial sin histórico comparable.';
                nextAction = 'Esperar corte comparable o validar con tienda';
                supportType = 'remote';
                priorityRank = 3;
            } else if (focusTgt === null || focusTgt === undefined || focusTgt < cfg.minTarget || focusSo === null) {
                status = 'Validar con tienda';
                reason = `Base pequeña o dato ausente en ${cfg.focusGama} (TGT=${focusTgt ?? 'N/D'} < mínimo ${cfg.minTarget}).`;
                nextAction = 'No disparar alerta por %; validar solo si coincide en ruta';
                supportType = 'none';
                priorityRank = 4;
            } else if (activeCase && activeCase.contextCheck === 'training_confirmed') {
                status = 'Acción formativa';
                reason = `${item.focusBelowCuts} corte(s) bajo ritmo en ${cfg.focusGama}; stock/expo OK y objeción comercial confirmada.`;
                nextAction = item.nextPlanned ? `Aprovechar visita (${item.nextPlanned.date}) · demo X18` : 'Microformación / demo en ruta de zona';
                supportType = item.nextPlanned ? 'leverage' : 'visit';
                priorityRank = 1;
            } else if (item.focusBelowCuts >= cfg.requiredCuts || item.allBelowCuts >= cfg.requiredCuts) {
                status = 'Validar con tienda';
                reason = `${Math.max(item.focusBelowCuts, item.allBelowCuts)} cortes bajo objetivo; comprobar stock/promo/exposición antes de formar.`;
                nextAction = 'Validar con tienda (10 min remoto)';
                supportType = 'remote';
                priorityRank = 2;
            } else {
                status = 'En seguimiento';
                reason = 'Desviación puntual sin persistencia de 2 cortes completos.';
                nextAction = 'Seguimiento pasivo hasta próximo corte';
                supportType = 'none';
                priorityRank = 4;
            }

            return {
                storeCode: item.storeCode,
                chain: item.chain,
                storeName: item.storeName,
                region: item.region,
                cluster: item.cluster,
                owner: item.owner,
                reason,
                trend: item.allTrend || 'Sin histórico',
                expectedAllTarget: item.paceAll.expectedTarget,
                actualAllSellOut: item.latestAll?.sellOut ?? null,
                paceLabel: item.paceAll.paceLabel,
                focusTarget: focusTgt ?? null,
                focusSellOut: focusSo ?? null,
                peerGroup: peerGroupLabel,
                lastTraining: item.lastTraining ? `${item.lastTraining.fecha} (${item.lastTraining.contenidos || 'Sesión'})` : 'Sin registros',
                nextPlanned: item.nextPlanned ? `${item.nextPlanned.date} (${item.nextPlanned.title || 'Agendada'})` : 'Sin evento',
                status,
                nextAction,
                supportType,
                priorityRank,
                caseId: activeCase?.caseId || `CASE-${item.storeCode}-${cfg.focusGama}`,
                observableBehavior: activeCase?.observableBehavior || ''
            };
        }).sort((a, b) => a.priorityRank - b.priorityRank || a.storeName.localeCompare(b.storeName));

        return { rows, channelReviews };
    }

    function buildWeeklyRouteProposal(opts) {
        const inboxRows = opts?.inboxRows || [];
        const existingAgenda = opts?.existingAgenda || [];
        const calendarBaseUrl = opts?.calendarBaseUrl || 'https://vicpra23.github.io/Calendario-Xiaomi/';
        const trainerId = opts?.trainerId || 'TM1';

        const drafts = [];
        let remoteCount = 0;
        let leveragedCount = 0;
        let addedStopsCount = 0;

        inboxRows.forEach(row => {
            if (row.supportType === 'none' || row.supportType === 'blocked') return;

            const existingForStore = existingAgenda.find(ev => {
                const text = `${ev.title || ''} ${ev.notes || ''} ${ev.location || ''}`.toLowerCase();
                return (ev.storeCode && normalizeStoreCode(ev.storeCode) === row.storeCode)
                    || (row.storeName && text.includes(row.storeName.toLowerCase()));
            });

            let modality = 'Llamada / Remoto';
            let durationMin = 15;
            let suggestedDate = opts?.defaultReviewDate || '2026-12-29';

            if (row.supportType === 'remote') {
                remoteCount++;
                modality = 'Llamada / Remoto (primera opción)';
                durationMin = 15;
            } else if (existingForStore || row.supportType === 'leverage') {
                leveragedCount++;
                modality = `Aprovechar visita ya agendada (${existingForStore?.date || row.nextPlanned})`;
                durationMin = 20;
                suggestedDate = existingForStore?.date || suggestedDate;
            } else {
                addedStopsCount++;
                modality = `Nueva parada agrupada (${row.cluster || row.region})`;
                durationMin = 45;
            }

            const objective = row.supportType === 'remote'
                ? 'Validar stock, promo/exposición y resolver objeción puntual en remoto'
                : 'Demo práctica 3 pasos en tienda y manejo de objeciones con el equipo';
            const material = row.supportType === 'remote'
                ? 'Checklist stock/exposición + ficha comparativa'
                : 'Unidad demo X18 Pro + guía de objeciones';
            const reviewDate = opts?.revisitDate || '2027-01-05';
            const channelId = row.chain === 'MM' ? 'media_markt' : (row.chain === 'ECI' ? 'eci' : 'otros');

            const params = new URLSearchParams({
                action: 'draft',
                member: row.owner || trainerId,
                channel: channelId,
                date: suggestedDate,
                title: `${row.cluster || row.region} / ${row.storeName} / Apoyo X18`,
                storeCode: row.storeCode,
                caseId: row.caseId,
                reason: row.reason,
                objective,
                duration: String(durationMin),
                material,
                reviewDate,
                cluster: row.cluster || row.region
            });

            drafts.push({
                storeCode: row.storeCode,
                storeName: row.storeName,
                cluster: row.cluster || row.region,
                owner: row.owner || trainerId,
                modality,
                durationMin,
                travelMinutes: null,
                travelNote: 'Agrupado por zona (sin coordenadas verificadas)',
                reason: row.reason,
                objective,
                material,
                reviewDate,
                tentative: true,
                approved: false,
                calendarDeepLink: `${calendarBaseUrl}?${params.toString()}`
            });
        });

        return {
            beforeSummary: {
                scheduledVisits: existingAgenda.length,
                priorityCoveredBefore: leveragedCount
            },
            afterSummary: {
                totalDrafts: drafts.length,
                remoteCount,
                leveragedCount,
                addedStopsCount,
                extraMinutesKnown: false,
                travelNote: 'Agrupación por clúster de zona sin inventar minutos de desplazamiento'
            },
            drafts
        };
    }

    return {
        CHAIN_DAILY_WEIGHTS,
        BLOCKED_SHEETS,
        FORMULA_ERRORS,
        normalizeStoreCode,
        extractSpreadsheetId,
        isSubtotalRow,
        hasFormulaError,
        parseRevenueHeaderBlocks,
        parseSalesCsv,
        importSalesBatch,
        resolveStoreIdentity,
        classifyTrainingRecords,
        computeExpectedTarget,
        upsertInsightCase,
        evaluateStoreInsights,
        buildWeeklyRouteProposal
    };
});
