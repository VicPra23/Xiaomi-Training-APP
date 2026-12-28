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

    function normalizeChainCode(raw) {
        const s = String(raw || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
        if (!s) return '';
        if (s === 'MM' || s === 'MEDIAMARKT' || s === 'MEDIA MARKT') return 'MM';
        if (s === 'ECI' || s === 'EL CORTE INGLES' || s === 'CORTE INGLES') return 'ECI';
        return s;
    }

    function normalizeCalendarMemberId(raw) {
        const s = String(raw || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        if (!s) return '';
        const up = s.toUpperCase();
        if (up === 'TM' || up === 'TM1' || up === 'TOMAS') return 'TM1';
        if (up === 'TL' || up === 'TL1' || up.includes('FRANCISCO') || up.includes('JAVIER')) return 'TL1';
        if (up === 'TB' || up === 'TB1' || up.includes('CARLES')) return 'TB1';
        if (up === 'TS' || up === 'TS1' || up.includes('FABIO')) return 'TS1';
        if (up === 'TN' || up === 'TN1' || up.includes('HAMZA')) return 'TN1';
        if (up === 'DAVID') return 'David';
        if (up === 'COORD' || up === 'VICTOR' || up === 'TRAINING COORDINATOR' || up === 'TRAINING MANAGER') return 'COORD';
        return s;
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
        const cCutoff = idx('cutoffDate');
        if (cCode === -1 || cWeek === -1 || cTgt === -1 || cSo === -1) {
            throw new Error('INVALID_CSV_SCHEMA');
        }
        const rows = [];
        for (let i = 1; i < lines.length; i++) {
            const cols = splitCsvLine(lines[i]);
            const rawDays = cDays >= 0 ? cols[cDays] : '';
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
                daysReported: (rawDays !== '' && rawDays !== undefined && rawDays !== null) ? Number(rawDays) : null,
                owner: cOwner >= 0 ? cols[cOwner] : '',
                cutoffDate: cCutoff >= 0 ? cols[cCutoff] : ''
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

            const parsedDays = parseNullableNumber(raw.daysReported);
            const validDays = (parsedDays !== null && parsedDays >= 1 && parsedDays <= 7) ? Math.round(parsedDays) : null;
            const rawCutoff = String(raw.cutoffDate || '').trim().slice(0, 10);
            const validCutoff = /^\d{4}-\d{2}-\d{2}$/.test(rawCutoff) ? rawCutoff : '';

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
                daysReported: validDays,
                owner: String(raw.owner || '').trim(),
                cutoffDate: validCutoff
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
        const chain = normalizeChainCode(record?.chain || record?.cuenta || '');
        if (!alias || !Array.isArray(equivalenceTable)) {
            return { matched: false, storeCode: '', via: null, reason: 'AMBIGUOUS_OR_UNMAPPED' };
        }
        const match = equivalenceTable.find(e => {
            if (String(e.status || '').toLowerCase() !== 'approved') return false;
            const eChain = normalizeChainCode(e.chain || '');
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

    function isoWeekMondayUTC(isoYear, isoWeek) {
        const y = Number(isoYear);
        const w = Number(isoWeek);
        const jan4 = new Date(Date.UTC(y, 0, 4, 12, 0, 0));
        const dow = jan4.getUTCDay() || 7;
        const week1Mon = new Date(jan4.getTime() - ((dow - 1) * 86400000));
        return new Date(week1Mon.getTime() + ((w - 1) * 7 * 86400000));
    }

    function isoWeekSerial(isoYear, isoWeek) {
        return Math.round(isoWeekMondayUTC(isoYear, isoWeek).getTime() / 604800000);
    }

    function compareIsoCut(a, b) {
        return (Number(a.isoYear) - Number(b.isoYear)) || (Number(a.isoWeek) - Number(b.isoWeek));
    }

    function toIsoDateUTC(date) {
        return date.toISOString().slice(0, 10);
    }

    function detectReportedDaysFromDailyMatrix(matrix) {
        if (!Array.isArray(matrix) || matrix.length < 2) return null;
        let hdrIdx = -1;
        for (let i = 0; i < Math.min(matrix.length, 8); i++) {
            const rowUp = (matrix[i] || []).map(h => String(h || '').trim().toUpperCase());
            if (rowUp.indexOf('MONDAY') !== -1 && rowUp.indexOf('SUNDAY') !== -1) {
                hdrIdx = i;
                break;
            }
        }
        if (hdrIdx === -1) return null;
        const hdr = (matrix[hdrIdx] || []).map(h => String(h || '').trim().toUpperCase());
        const dayNames = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
        const dayCols = dayNames.map(dn => hdr.indexOf(dn));
        if (dayCols.some(c => c === -1)) return null;

        let activeDays = 0;
        for (let d = 0; d < dayCols.length; d++) {
            const colIdx = dayCols[d];
            let hasReportedCell = false;
            for (let r = hdrIdx + 1; r < matrix.length; r++) {
                const row = matrix[r];
                if (!row || isSubtotalRow({ storeCode: row[0], storeName: row[1] })) continue;
                const val = parseNullableNumber(row[colIdx]);
                if (val !== null) {
                    hasReportedCell = true;
                    break;
                }
            }
            if (hasReportedCell) activeDays = d + 1;
        }
        return activeDays > 0 ? activeDays : null;
    }

    function computeCutDate(isoYear, isoWeek, daysReported, explicitCutoffDate) {
        const exp = String(explicitCutoffDate || '').trim().slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(exp)) return exp;
        const rawDays = (daysReported === null || daysReported === undefined || daysReported === '') ? NaN : Number(daysReported);
        if (!Number.isFinite(rawDays) || rawDays < 1 || rawDays > 7) return null;
        if (!Number.isFinite(Number(isoYear)) || !Number.isFinite(Number(isoWeek))) return null;
        const mon = isoWeekMondayUTC(isoYear, isoWeek);
        const offset = Math.max(0, Math.min(6, Math.round(rawDays) - 1));
        return toIsoDateUTC(new Date(mon.getTime() + (offset * 86400000)));
    }

    function nextBusinessDate(baseDate, offsetDays, blockedDatesSet) {
        const d = new Date(baseDate.getTime() + (offsetDays * 86400000));
        for (let guard = 0; guard < 30; guard++) {
            const dow = d.getUTCDay();
            const iso = toIsoDateUTC(d);
            if (dow !== 0 && dow !== 6 && !(blockedDatesSet && blockedDatesSet.has(iso))) {
                return iso;
            }
            d.setUTCDate(d.getUTCDate() + 1);
        }
        return toIsoDateUTC(d);
    }

    function computeExpectedTarget(weeklyTarget, chain, daysReported, hasComparableHistory) {
        const parsedTgt = parseNullableNumber(weeklyTarget);
        if (parsedTgt === null) {
            return { expectedTarget: null, paceCalibrated: false, cutConfirmed: false, paceLabel: 'Sin objetivo' };
        }
        const tgt = parsedTgt;
        const parsedDays = parseNullableNumber(daysReported);
        const rawDays = parsedDays === null ? NaN : parsedDays;
        if (!Number.isFinite(rawDays) || rawDays < 1 || rawDays > 7) {
            return { expectedTarget: null, paceCalibrated: false, cutConfirmed: false, paceLabel: 'Corte sin confirmar' };
        }
        const days = Math.round(rawDays);
        if (days >= 7) {
            return { expectedTarget: tgt, paceCalibrated: true, cutConfirmed: true, paceLabel: 'Semana completa (100%)' };
        }
        const normChain = normalizeChainCode(chain);
        const weights = CHAIN_DAILY_WEIGHTS[normChain];
        if (!hasComparableHistory || !weights) {
            return { expectedTarget: null, paceCalibrated: false, cutConfirmed: true, paceLabel: 'Ritmo no calibrado' };
        }
        const share = weights.slice(0, days).reduce((acc, w) => acc + w, 0);
        return {
            expectedTarget: Math.round(tgt * share * 10) / 10,
            paceCalibrated: true,
            cutConfirmed: true,
            paceLabel: `Ritmo ${normChain} día ${days} (${Math.round(share * 100)}%)`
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
        const prev = idx >= 0 ? list[idx] : {};
        const nextActionTaken = input.actionTaken !== undefined ? input.actionTaken : (prev.actionTaken || '');
        const nextWorkedTopic = input.workedTopic !== undefined ? input.workedTopic : (prev.workedTopic || '');
        const nextBehaviorImproved = input.behaviorImproved !== undefined ? input.behaviorImproved : (prev.behaviorImproved || 'pending');
        const todayIso = toIsoDateUTC(new Date());
        const nextActionDate = input.actionDate !== undefined
            ? input.actionDate
            : (prev.actionDate || ((nextActionTaken || nextWorkedTopic) ? todayIso : ''));

        const nextCase = {
            caseId: (idx >= 0 ? prev.caseId : input.caseId) || `CASE-${code}-${gama}`,
            storeCode: code,
            gama,
            status,
            detectedSignal: input.detectedSignal !== undefined ? input.detectedSignal : (prev.detectedSignal || ''),
            contextCheck: input.contextCheck !== undefined ? input.contextCheck : (prev.contextCheck || 'pending'),
            actionTaken: nextActionTaken,
            workedTopic: nextWorkedTopic,
            behaviorImproved: nextBehaviorImproved,
            actionDate: nextActionDate,
            observableBehavior: behavior || (prev.observableBehavior || ''),
            reviewDate: input.reviewDate !== undefined ? input.reviewDate : (prev.reviewDate || ''),
            updatedAt: new Date().toISOString()
        };

        if (idx >= 0) {
            list[idx] = nextCase;
        } else {
            list.push(nextCase);
        }
        return list;
    }

    function computeCommercialPriority(opts) {
        const isStockBlocked = Boolean(opts?.isStockBlocked);
        const focusTgtNum = parseNullableNumber(opts?.focusTarget);
        const allTgtNum = parseNullableNumber(opts?.allTarget);
        const expFocusNum = parseNullableNumber(opts?.expectedFocusTarget);
        const expAllNum = parseNullableNumber(opts?.expectedAllTarget);
        const soFocusNum = parseNullableNumber(opts?.focusSellOut);
        const soAllNum = parseNullableNumber(opts?.allSellOut);

        const useFocus = expFocusNum !== null && (focusTgtNum ?? 0) > 0;
        const exp = useFocus ? expFocusNum : expAllNum;
        const so = useFocus ? soFocusNum : soAllNum;
        const potential = (useFocus ? (focusTgtNum ?? allTgtNum ?? 0) : (allTgtNum ?? 0)) || 0;
        const unitGap = (exp !== null && so !== null)
            ? Math.max(0, Math.round((exp - so) * 10) / 10)
            : 0;
        const launchWeight = (useFocus && unitGap > 0) ? 1.35 : 1.0;
        const daysSince = opts?.daysSinceLastTraining;
        const recencyBoost = (daysSince === null || daysSince === undefined || daysSince >= 45)
            ? 1.25
            : (daysSince >= 21 ? 1.1 : 1.0);
        const score = isStockBlocked
            ? 0
            : Math.round(((unitGap * 3 * launchWeight) + (potential * 0.25)) * recencyBoost * 10) / 10;

        const parts = [];
        parts.push(unitGap > 0 ? `Brecha -${unitGap} uds` : 'Sin brecha de uds');
        if (potential > 0) parts.push(`Potencial ${potential} uds/sem`);
        if (launchWeight > 1) parts.push(`Prioridad ${opts?.focusGama || 'X18'}`);
        if (daysSince === null || daysSince === undefined) parts.push('Sin formación previa');
        else if (daysSince >= 45) parts.push(`Últ. form. hace ${daysSince}d`);

        return {
            score,
            unitGap,
            salesPotential: potential,
            launchWeight,
            recencyBoost,
            explanation: parts.join(' · ')
        };
    }

    function computeCaseImpactSummary(storeSnapshots, activeCase, lastTraining, focusGama, hasComparableHistory) {
        const refRaw = String(activeCase?.actionDate || activeCase?.updatedAt || lastTraining?.fecha || '').trim().slice(0, 10);
        const baseNote = 'Seguimiento de sell-out (no atribuible automáticamente solo a formación)';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(refRaw) || !Array.isArray(storeSnapshots) || storeSnapshots.length === 0) {
            return { baselineDate: refRaw || null, before: null, day7: null, day14: null, attributionNote: baseNote };
        }
        const refDate = new Date(`${refRaw}T12:00:00Z`);
        if (isNaN(refDate.getTime())) {
            return { baselineDate: null, before: null, day7: null, day14: null, attributionNote: baseNote };
        }
        const d2 = new Date(Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth(), refDate.getUTCDate()));
        d2.setUTCDate(d2.getUTCDate() + 4 - (d2.getUTCDay() || 7));
        const refYear = d2.getUTCFullYear();
        const refWeek = Math.ceil((((d2 - new Date(Date.UTC(refYear, 0, 1))) / 86400000) + 1) / 7);
        const refSerial = isoWeekSerial(refYear, refWeek);

        const preferred = storeSnapshots.filter(r => r.gama === focusGama);
        const pool = preferred.length > 0 ? preferred : storeSnapshots.filter(r => r.gama === 'ALL_MODELS');
        const bySerial = new Map();
        pool.forEach(r => bySerial.set(isoWeekSerial(r.isoYear, r.isoWeek), r));

        const summarizeCut = (row) => {
            if (!row) return null;
            const pace = computeExpectedTarget(row.target, row.chain, row.daysReported, hasComparableHistory !== false);
            const pct = (pace.expectedTarget > 0 && row.sellOut !== null)
                ? Math.round((row.sellOut / pace.expectedTarget) * 100)
                : null;
            return {
                label: `W${row.isoWeek}`,
                sellOut: row.sellOut,
                expectedTarget: pace.expectedTarget,
                pct
            };
        };

        return {
            baselineDate: refRaw,
            before: summarizeCut(bySerial.get(refSerial) || bySerial.get(refSerial - 1) || null),
            day7: summarizeCut(bySerial.get(refSerial + 1) || null),
            day14: summarizeCut(bySerial.get(refSerial + 2) || null),
            attributionNote: baseNote
        };
    }

    function evaluateStoreInsights(opts) {
        const snapshots = (opts?.snapshots || []).map(s => {
            if (!s || typeof s !== 'object') return s;
            const parsedDays = parseNullableNumber(s.daysReported);
            return Object.assign({}, s, {
                chain: normalizeChainCode(s.chain) || String(s.chain || '').trim().toUpperCase(),
                isoYear: Number(s.isoYear),
                isoWeek: Number(s.isoWeek),
                gama: String(s.gama || 'ALL_MODELS').trim().toUpperCase(),
                target: parseNullableNumber(s.target),
                sellOut: parseNullableNumber(s.sellOut),
                daysReported: (parsedDays !== null && parsedDays >= 1 && parsedDays <= 7) ? Math.round(parsedDays) : null
            });
        });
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
            hasComparableHistory: true,
            todayDate: null,
            maxDataAgeDays: 14
        }, opts?.config || {});

        const todayObj = cfg.todayDate ? new Date(cfg.todayDate) : new Date();
        const todayNoon = new Date(Date.UTC(todayObj.getUTCFullYear(), todayObj.getUTCMonth(), todayObj.getUTCDate(), 12, 0, 0));
        const todayIso = toIsoDateUTC(todayNoon);

        // Index snapshots by storeCode -> gama -> week
        const byStore = new Map();
        snapshots.forEach(s => {
            const code = normalizeStoreCode(s.storeCode);
            if (!code) return;
            if (!byStore.has(code)) byStore.set(code, []);
            byStore.get(code).push(s);
        });

        // First pass: compute store metrics for focusGama + ALL_MODELS ordered by ISO year + week
        const countRecentBelowCuts = (cuts, minTarget, alertThreshold, maxGapWeeks) => {
            let streak = 0;
            let prevSerial = null;
            for (let i = cuts.length - 1; i >= 0; i--) {
                const entry = cuts[i];
                const serial = isoWeekSerial(entry.row.isoYear, entry.row.isoWeek);
                if (prevSerial !== null && (prevSerial - serial) > maxGapWeeks) break;
                const exp = entry.pace.expectedTarget;
                const comparable = entry.pace.cutConfirmed && entry.pace.paceCalibrated && exp !== null && exp > 0
                    && entry.row.target !== null && entry.row.target >= minTarget && entry.row.sellOut !== null;
                if (!comparable) break;
                if ((entry.row.sellOut / exp) < alertThreshold) {
                    streak++;
                    prevSerial = serial;
                } else {
                    break;
                }
            }
            return streak;
        };

        const rawEval = [];
        byStore.forEach((rows, code) => {
            const focusRows = rows.filter(r => r.gama === cfg.focusGama).sort(compareIsoCut);
            const allRows = rows.filter(r => r.gama === 'ALL_MODELS').sort(compareIsoCut);
            const latestFocus = focusRows[focusRows.length - 1] || null;
            const latestAll = allRows[allRows.length - 1] || null;
            const meta = latestFocus || latestAll;
            if (!meta) return;

            const enrichCuts = (list) => list.map((r, idx) => {
                const isLatest = idx === list.length - 1;
                const rowDays = (isLatest && cfg.daysReported !== null) ? cfg.daysReported : r.daysReported;
                const pace = computeExpectedTarget(r.target, r.chain || meta.chain, rowDays, cfg.hasComparableHistory);
                return { row: r, pace };
            });

            const focusCuts = enrichCuts(focusRows);
            const allCuts = enrichCuts(allRows);
            const latestFocusEntry = focusCuts[focusCuts.length - 1] || null;
            const latestAllEntry = allCuts[allCuts.length - 1] || null;

            const paceAll = latestAllEntry ? latestAllEntry.pace : { expectedTarget: null, paceCalibrated: false, cutConfirmed: false, paceLabel: 'Sin datos' };
            const paceFocus = latestFocusEntry ? latestFocusEntry.pace : { expectedTarget: null, paceCalibrated: false, cutConfirmed: false, paceLabel: 'Sin datos' };

            const allTrend = allCuts.map(c => (c.pace.expectedTarget && c.row.sellOut !== null)
                ? `${Math.round((c.row.sellOut / c.pace.expectedTarget) * 100)}%`
                : 'N/D').join(' → ');
            const focusBelowCuts = countRecentBelowCuts(focusCuts, cfg.minTarget, cfg.alertThreshold, 2);
            const allBelowCuts = countRecentBelowCuts(allCuts, cfg.minTarget, cfg.alertThreshold, 2);
            const focusOnTrack = Boolean(latestFocus && paceFocus.cutConfirmed && paceFocus.paceCalibrated && paceFocus.expectedTarget > 0 && latestFocus.sellOut !== null && (latestFocus.sellOut / paceFocus.expectedTarget) >= cfg.alertThreshold);
            const allOnTrack = Boolean(latestAll && paceAll.cutConfirmed && paceAll.paceCalibrated && paceAll.expectedTarget > 0 && latestAll.sellOut !== null && (latestAll.sellOut / paceAll.expectedTarget) >= cfg.alertThreshold);

            const activeCase = cases.find(c => normalizeStoreCode(c.storeCode) === code && String(c.gama || '').toUpperCase() === cfg.focusGama && c.status !== 'Cerrado')
                || cases.find(c => normalizeStoreCode(c.storeCode) === code && String(c.gama || '').toUpperCase() === cfg.focusGama)
                || null;

            const lastTraining = classified.realizada
                .filter(r => normalizeStoreCode(r.storeCode) === code)
                .sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')))[0] || null;
            const nextPlanned = classified.planificada
                .filter(ev => normalizeStoreCode(ev.storeCode) === code && (!ev.date || ev.date >= todayIso))
                .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))[0] || null;

            const latestDaysReported = (cfg.daysReported !== null ? cfg.daysReported : meta.daysReported);
            const cutoffDate = computeCutDate(meta.isoYear, meta.isoWeek, latestDaysReported, meta.cutoffDate);
            let dataAgeDays = null;
            let dataStale = false;
            if (cutoffDate) {
                const cutMs = new Date(`${cutoffDate}T12:00:00Z`).getTime();
                dataAgeDays = Math.max(0, Math.round((todayNoon.getTime() - cutMs) / 86400000));
                dataStale = dataAgeDays > cfg.maxDataAgeDays;
            }
            let daysSinceLastTraining = null;
            if (lastTraining?.fecha && /^\d{4}-\d{2}-\d{2}/.test(String(lastTraining.fecha))) {
                const trMs = new Date(`${String(lastTraining.fecha).slice(0, 10)}T12:00:00Z`).getTime();
                if (Number.isFinite(trMs)) {
                    daysSinceLastTraining = Math.max(0, Math.round((todayNoon.getTime() - trMs) / 86400000));
                }
            }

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
                focusOnTrack,
                allOnTrack,
                latestIsoYear: meta.isoYear,
                latestIsoWeek: meta.isoWeek,
                latestDaysReported,
                cutoffDate,
                dataAgeDays,
                dataStale,
                daysSinceLastTraining,
                storeSnapshots: rows,
                activeCase,
                lastTraining,
                nextPlanned
            });
        });

        // Compute comparable peer group stats by (chain, region) using the same accumulated expected target
        const peerStats = {};
        rawEval.forEach(item => {
            const pk = `${item.chain}|${item.region}`;
            if (!peerStats[pk]) peerStats[pk] = { allExp: 0, allSo: 0, focusEligible: 0, focusDropping: 0 };
            if (item.latestAll && item.paceAll.cutConfirmed && item.paceAll.expectedTarget !== null && item.latestAll.sellOut !== null) {
                peerStats[pk].allExp += item.paceAll.expectedTarget;
                peerStats[pk].allSo += item.latestAll.sellOut;
            }
            if (item.latestFocus && item.paceFocus.cutConfirmed && item.paceFocus.paceCalibrated && item.paceFocus.expectedTarget > 0 && item.latestFocus.target !== null && item.latestFocus.target >= cfg.minTarget && item.latestFocus.sellOut !== null) {
                peerStats[pk].focusEligible++;
                if ((item.latestFocus.sellOut / item.paceFocus.expectedTarget) < cfg.alertThreshold) {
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
            const peerPct = st && st.allExp > 0 ? Math.round((st.allSo / st.allExp) * 100) : null;
            const peerGroupLabel = peerPct !== null ? `${item.region} ${item.chain} (${peerPct}%)` : `${item.region} ${item.chain}`;

            const focusTgt = item.latestFocus?.target;
            const focusSo = item.latestFocus?.sellOut;
            const activeCase = item.activeCase;
            const activeCutPace = item.latestFocus ? item.paceFocus : item.paceAll;

            const allPct = (item.latestAll && item.paceAll.cutConfirmed && item.paceAll.expectedTarget > 0 && item.latestAll.sellOut !== null)
                ? Math.round((item.latestAll.sellOut / item.paceAll.expectedTarget) * 100)
                : null;
            const focusPct = (item.latestFocus && item.paceFocus.cutConfirmed && item.paceFocus.expectedTarget > 0 && focusSo !== null)
                ? Math.round((focusSo / item.paceFocus.expectedTarget) * 100)
                : null;
            const focusGap = (item.latestFocus && item.paceFocus.cutConfirmed && item.paceFocus.expectedTarget !== null && focusSo !== null)
                ? Math.round((focusSo - item.paceFocus.expectedTarget) * 10) / 10
                : null;
            const isUnderperforming = Boolean(
                activeCutPace.cutConfirmed && activeCutPace.paceCalibrated && (
                    (focusPct !== null && focusTgt >= cfg.minTarget && (focusSo / item.paceFocus.expectedTarget) < cfg.alertThreshold)
                    || (allPct !== null && item.latestAll?.target >= cfg.minTarget && (item.latestAll.sellOut / item.paceAll.expectedTarget) < cfg.alertThreshold)
                )
            );
            const activePct = focusPct !== null ? focusPct : allPct;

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
            } else if (!activeCutPace.cutConfirmed) {
                status = 'Validar con tienda';
                reason = 'Corte sin confirmar (no se puede verificar cuántos días incluye el corte).';
                nextAction = 'Confirmar días incluidos o esperar corte completo';
                supportType = 'remote';
                priorityRank = 3;
            } else if (!activeCutPace.paceCalibrated) {
                status = 'Validar con tienda';
                reason = 'Ritmo no calibrado para corte parcial sin histórico comparable.';
                nextAction = 'Esperar corte comparable o validar con tienda';
                supportType = 'remote';
                priorityRank = 3;
            } else if (item.latestFocus && (focusTgt === null || focusTgt === undefined || focusTgt < cfg.minTarget || focusSo === null)) {
                status = 'Validar con tienda';
                reason = `Base pequeña o dato ausente en ${cfg.focusGama} (TGT=${focusTgt ?? 'N/D'} < mínimo ${cfg.minTarget}).`;
                nextAction = 'No disparar alerta por %; validar solo si coincide en ruta';
                supportType = 'none';
                priorityRank = 4;
            } else if (item.latestFocus ? item.focusOnTrack : item.allOnTrack) {
                status = 'En seguimiento';
                reason = `En ritmo respecto al objetivo acumulado (${item.latestFocus ? `${focusSo}/${item.paceFocus.expectedTarget}` : `${item.latestAll?.sellOut}/${item.paceAll.expectedTarget}`}).`;
                nextAction = 'Sin desviación en el corte actual';
                supportType = 'none';
                priorityRank = 5;
            } else if (activeCase && activeCase.contextCheck === 'training_confirmed') {
                status = 'Acción formativa';
                reason = `${item.focusBelowCuts || 1} corte(s) bajo ritmo acumulado; stock/expo OK y objeción comercial confirmada.`;
                nextAction = item.nextPlanned ? `Aprovechar visita (${item.nextPlanned.date}) · demo X18` : 'Microformación / demo en ruta de zona';
                supportType = item.nextPlanned ? 'leverage' : 'visit';
                priorityRank = 1;
            } else if (item.focusBelowCuts >= cfg.requiredCuts || item.allBelowCuts >= cfg.requiredCuts) {
                status = 'Validar con tienda';
                reason = `${Math.max(item.focusBelowCuts, item.allBelowCuts)} cortes recientes bajo objetivo acumulado; comprobar stock/promo/exposición antes de formar.`;
                nextAction = 'Validar con tienda (10 min remoto)';
                supportType = 'remote';
                priorityRank = 2;
            } else if (activePct !== null && activePct < 70) {
                status = 'Validar con tienda';
                reason = `Desviación fuerte en el corte actual (${activePct}% del objetivo acumulado); comprobar stock, promo y exposición antes de formar.`;
                nextAction = 'Validar con tienda (10 min remoto)';
                supportType = 'remote';
                priorityRank = 2;
            } else {
                status = 'En seguimiento';
                reason = 'Desviación puntual sin persistencia de 2 cortes comparables.';
                nextAction = 'Seguimiento pasivo hasta próximo corte';
                supportType = 'none';
                priorityRank = 4;
            }

            const commercialPriority = computeCommercialPriority({
                focusTarget: focusTgt,
                expectedFocusTarget: item.paceFocus.expectedTarget,
                focusSellOut: focusSo,
                allTarget: item.latestAll?.target,
                expectedAllTarget: item.paceAll.expectedTarget,
                allSellOut: item.latestAll?.sellOut,
                daysSinceLastTraining: item.daysSinceLastTraining,
                isStockBlocked: supportType === 'blocked',
                focusGama: cfg.focusGama
            });
            const impactSummary = computeCaseImpactSummary(
                item.storeSnapshots,
                activeCase,
                item.lastTraining,
                cfg.focusGama,
                cfg.hasComparableHistory
            );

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
                expectedFocusTarget: item.paceFocus.expectedTarget,
                allPct,
                focusPct,
                focusGap,
                isUnderperforming,
                cutConfirmed: activeCutPace.cutConfirmed,
                paceLabel: activeCutPace.paceLabel,
                focusTarget: focusTgt ?? null,
                focusSellOut: focusSo ?? null,
                latestIsoYear: item.latestIsoYear,
                latestIsoWeek: item.latestIsoWeek,
                latestDaysReported: item.latestDaysReported,
                cutoffDate: item.cutoffDate,
                dataAgeDays: item.dataAgeDays,
                dataStale: item.dataStale,
                commercialPriority,
                impactSummary,
                peerGroup: peerGroupLabel,
                lastTraining: item.lastTraining ? `${item.lastTraining.fecha} (${item.lastTraining.contenidos || 'Sesión'})` : 'Sin registros',
                nextPlanned: item.nextPlanned ? `${item.nextPlanned.date} (${item.nextPlanned.title || 'Agendada'})` : 'Sin evento',
                status,
                nextAction,
                supportType,
                priorityRank,
                caseId: activeCase?.caseId || `CASE-${item.storeCode}-${cfg.focusGama}`,
                workedTopic: activeCase?.workedTopic || '',
                behaviorImproved: activeCase?.behaviorImproved || 'pending',
                actionDate: activeCase?.actionDate || '',
                observableBehavior: activeCase?.observableBehavior || ''
            };
        }).sort((a, b) =>
            a.priorityRank - b.priorityRank
            || ((b.commercialPriority?.score || 0) - (a.commercialPriority?.score || 0))
            || ((a.focusPct ?? a.allPct ?? 999) - (b.focusPct ?? b.allPct ?? 999))
            || a.storeName.localeCompare(b.storeName)
        );

        return { rows, channelReviews };
    }

    function buildWeeklyRouteProposal(opts) {
        const inboxRows = opts?.inboxRows || [];
        const existingAgenda = opts?.existingAgenda || [];
        const blockedDays = opts?.blockedDays || {};
        const calendarBaseUrl = opts?.calendarBaseUrl || 'https://vicpra23.github.io/Calendario-Xiaomi/';
        const trainerFilter = (opts?.trainerId && opts.trainerId !== 'ALL') ? normalizeCalendarMemberId(opts.trainerId) : '';
        const defaultTrainerId = trainerFilter || 'TM1';
        const agendaConnected = opts?.agendaConnected !== undefined ? Boolean(opts.agendaConnected) : true;
        const isOfflineCache = Boolean(opts?.isOfflineCache);
        const maxVisitsPerDay = Math.max(1, Number(opts?.maxVisitsPerDay) || 2);
        const maxDailyMinutes = Math.max(60, Number(opts?.maxDailyMinutes) || 240);
        const maxDataAgeDays = Math.max(1, Number(opts?.maxDataAgeDays) || 14);

        const todayRaw = opts?.todayDate ? new Date(opts.todayDate) : new Date();
        const todayNoon = new Date(Date.UTC(todayRaw.getUTCFullYear(), todayRaw.getUTCMonth(), todayRaw.getUTCDate(), 12, 0, 0));
        const todayIso = toIsoDateUTC(todayNoon);

        let cutAnchorDate = opts?.referenceDate ? new Date(opts.referenceDate) : null;
        if (!cutAnchorDate || isNaN(cutAnchorDate.getTime())) {
            const freshRow = inboxRows.find(r => !r.dataStale && r.cutConfirmed !== false && (r.cutoffDate || (r.latestIsoYear && r.latestIsoWeek)));
            const candidateRow = freshRow || inboxRows.find(r => r.cutoffDate || (r.latestIsoYear && r.latestIsoWeek));
            if (candidateRow) {
                const cutIso = computeCutDate(candidateRow.latestIsoYear, candidateRow.latestIsoWeek, candidateRow.latestDaysReported, candidateRow.cutoffDate);
                if (cutIso) cutAnchorDate = new Date(`${cutIso}T12:00:00Z`);
            }
        }
        const scheduleFloorDate = (cutAnchorDate && !isNaN(cutAnchorDate.getTime()) && cutAnchorDate.getTime() > todayNoon.getTime())
            ? cutAnchorDate
            : todayNoon;

        const blockedForMember = (memberId) => {
            const set = new Set();
            const normTarget = normalizeCalendarMemberId(memberId).toUpperCase();
            const rawTarget = String(memberId || '').trim().toUpperCase();
            Object.keys(blockedDays).forEach(k => {
                const parts = k.split('|');
                if (parts.length < 2) return;
                const kMember = parts[0].trim().toUpperCase();
                if (kMember === rawTarget || normalizeCalendarMemberId(kMember).toUpperCase() === normTarget) {
                    set.add(parts[1]);
                }
            });
            return set;
        };

        const parseEventDurationMin = (ev) => {
            const s = String(ev.startTime || '').match(/^(\d{1,2}):(\d{2})$/);
            const e = String(ev.endTime || '').match(/^(\d{1,2}):(\d{2})$/);
            if (s && e) {
                const diff = ((Number(e[1]) * 60) + Number(e[2])) - ((Number(s[1]) * 60) + Number(s[2]));
                if (diff > 0 && diff <= 480) return diff;
            }
            return 60;
        };

        const activeFutureEvents = existingAgenda.filter(ev => {
            const st = String(ev.status || '').trim().toLowerCase();
            if (st === 'cancelled' || st === 'cancelada') return false;
            if (!ev.date || ev.date < todayIso) return false;
            if (trainerFilter && normalizeCalendarMemberId(ev.memberId) !== trainerFilter) return false;
            return true;
        });

        const confirmedAgenda = activeFutureEvents
            .filter(ev => ev.tentative !== true)
            .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
        const tentativeAgenda = activeFutureEvents.filter(ev => ev.tentative === true);

        const assignedCountByMemberDay = {};
        const assignedMinutesByMemberDay = {};
        const assignedClustersByMemberDay = {};
        const seedDayState = (memberId, dateStr, minutes, clusterText) => {
            if (!dateStr) return;
            const k = `${memberId}|${dateStr}`;
            assignedCountByMemberDay[k] = (assignedCountByMemberDay[k] || 0) + 1;
            assignedMinutesByMemberDay[k] = (assignedMinutesByMemberDay[k] || 0) + minutes;
            if (clusterText) {
                if (!assignedClustersByMemberDay[k]) assignedClustersByMemberDay[k] = [];
                assignedClustersByMemberDay[k].push(clusterText.toLowerCase());
            }
        };

        confirmedAgenda.forEach(ev => {
            const mId = normalizeCalendarMemberId(ev.memberId || defaultTrainerId) || defaultTrainerId;
            seedDayState(mId, ev.date, parseEventDurationMin(ev), `${ev.title || ''} ${ev.location || ''}`);
        });

        const forcedSet = new Set((opts?.forcedStoreCodes || []).map(c => normalizeStoreCode(c)).filter(Boolean));
        const drafts = [];
        const blockedByStock = [];
        const skippedByDataQuality = [];
        let hasInvalidData = false;
        let remoteCount = 0;
        let leveragedCount = 0;
        let addedStopsCount = 0;

        inboxRows.forEach(row => {
            const memberId = normalizeCalendarMemberId(row.owner || defaultTrainerId) || defaultTrainerId;
            if (trainerFilter && memberId !== trainerFilter) return;

            // Never allow manual forcing to bypass a confirmed stock/exposure block
            if (row.supportType === 'blocked' || row.status === 'Escalado stock') {
                blockedByStock.push({
                    storeCode: row.storeCode,
                    storeName: row.storeName,
                    reason: 'Bloqueada por rotura de stock/exposición: no se puede proponer visita física.'
                });
                return;
            }

            const isForced = forcedSet.has(row.storeCode);
            if (!isForced && row.supportType === 'none') return;

            // Block stale or unconfirmed data from generating route proposals
            let rowStale = Boolean(row.dataStale);
            if (!rowStale && (row.cutoffDate || (row.latestIsoYear && row.latestIsoWeek))) {
                const cutIso = computeCutDate(row.latestIsoYear, row.latestIsoWeek, row.latestDaysReported ?? 7, row.cutoffDate);
                if (cutIso) {
                    const age = Math.round((todayNoon.getTime() - new Date(`${cutIso}T12:00:00Z`).getTime()) / 86400000);
                    if (age > maxDataAgeDays) rowStale = true;
                }
            }
            if (rowStale || row.cutConfirmed === false) {
                hasInvalidData = true;
                skippedByDataQuality.push({
                    storeCode: row.storeCode,
                    storeName: row.storeName,
                    reason: rowStale ? 'Datos antiguos (>14 días): actualiza el corte antes de proponer ruta.' : 'Corte sin confirmar: faltan días reportados válidos.'
                });
                return;
            }

            const memberBlocked = blockedForMember(memberId);
            const memberAgenda = confirmedAgenda.filter(ev => normalizeCalendarMemberId(ev.memberId) === memberId);

            // Strict join by Store Code only
            const existingForStore = memberAgenda.find(ev =>
                ev.storeCode && normalizeStoreCode(ev.storeCode) === row.storeCode
            );

            const canFitDay = (dateStr, durMin) => {
                if (!dateStr || dateStr < todayIso || memberBlocked.has(dateStr)) return false;
                const k = `${memberId}|${dateStr}`;
                const cnt = assignedCountByMemberDay[k] || 0;
                const mins = assignedMinutesByMemberDay[k] || 0;
                return cnt < maxVisitsPerDay && (mins + durMin) <= maxDailyMinutes;
            };

            const pickBestVisitDate = (durMin) => {
                const clusterToken = String(row.cluster || row.region || '').trim().toLowerCase();
                if (clusterToken) {
                    const candidateDays = Array.from(new Set(
                        Object.keys(assignedClustersByMemberDay)
                            .filter(k => k.startsWith(`${memberId}|`))
                            .filter(k => assignedClustersByMemberDay[k].some(txt => txt.includes(clusterToken)))
                            .map(k => k.split('|')[1])
                    )).sort();
                    const matchDay = candidateDays.find(d => canFitDay(d, durMin));
                    if (matchDay) return matchDay;
                }
                for (let offset = 1; offset <= 30; offset++) {
                    const candidate = nextBusinessDate(scheduleFloorDate, offset, memberBlocked);
                    if (canFitDay(candidate, durMin)) return candidate;
                }
                return nextBusinessDate(scheduleFloorDate, 1, memberBlocked);
            };

            let modality = 'Llamada / Remoto';
            let durationMin = 15;
            let suggestedDate = nextBusinessDate(scheduleFloorDate, 1, memberBlocked);

            if (row.supportType === 'remote' && !isForced) {
                remoteCount++;
                modality = 'Llamada / Remoto (primera opción)';
                durationMin = 15;
                seedDayState(memberId, suggestedDate, durationMin, '');
            } else if (existingForStore) {
                leveragedCount++;
                modality = `Aprovechar visita confirmada (${existingForStore.date})`;
                durationMin = 20;
                suggestedDate = existingForStore.date;
                seedDayState(memberId, suggestedDate, durationMin, row.cluster || row.region);
            } else {
                addedStopsCount++;
                durationMin = 45;
                suggestedDate = pickBestVisitDate(durationMin);
                modality = `Nueva parada agrupada (${row.cluster || row.region})`;
                seedDayState(memberId, suggestedDate, durationMin, row.cluster || row.region);
            }

            const objective = row.supportType === 'remote' && !isForced
                ? 'Validar stock, promo/exposición y resolver objeción puntual en remoto'
                : 'Demo práctica 3 pasos en tienda y manejo de objeciones con el equipo';
            const material = row.supportType === 'remote' && !isForced
                ? 'Checklist stock/exposición + ficha comparativa'
                : 'Unidad demo X18 Pro + guía de objeciones';
            const reviewDate = nextBusinessDate(new Date(`${suggestedDate}T12:00:00Z`), 7, memberBlocked);
            const channelId = row.chain === 'MM' ? 'media_markt' : (row.chain === 'ECI' ? 'eci' : 'otros');

            // Privacy-safe Calendar URL: only scheduling metadata, never storeCode/caseId/reason/internal briefs
            const params = new URLSearchParams({
                action: 'draft',
                member: memberId,
                channel: channelId,
                date: suggestedDate,
                duration: String(durationMin),
                title: `Apoyo en ruta · ${row.cluster || row.region || 'Zona'}`
            });

            const privateBrief = [
                `[STORE_CODE:${row.storeCode}]`,
                `Tienda: ${row.storeName} (${row.chain} · ${row.cluster || row.region})`,
                `Motivo: ${row.reason}`,
                `Objetivo: ${objective}`,
                `Material: ${material}`,
                `Revisita: ${reviewDate}`
            ].join(' | ');

            drafts.push({
                storeCode: row.storeCode,
                storeName: row.storeName,
                cluster: row.cluster || row.region,
                owner: memberId,
                modality,
                suggestedDate,
                durationMin,
                travelMinutes: null,
                travelNote: 'Agrupado por zona (sin coordenadas verificadas)',
                reason: row.reason,
                objective,
                material,
                reviewDate,
                commercialScore: row.commercialPriority?.score ?? 0,
                commercialExplanation: row.commercialPriority?.explanation || '',
                privateBrief,
                tentative: true,
                approved: false,
                calendarDeepLink: `${calendarBaseUrl}?${params.toString()}`
            });
        });

        return {
            agendaConnected,
            isOfflineCache,
            hasInvalidData,
            canApproveRoutes: Boolean(agendaConnected && !isOfflineCache && !hasInvalidData && drafts.length > 0),
            calendarBaseUrl,
            blockedByStock,
            skippedByDataQuality,
            dataFreshnessNote: hasInvalidData ? 'Existen cortes antiguos o sin confirmar: aprobación bloqueada.' : 'Corte vigente verificado.',
            beforeSummary: {
                scheduledVisits: confirmedAgenda.length,
                tentativeVisits: tentativeAgenda.length,
                priorityCoveredBefore: leveragedCount,
                trainerEvents: confirmedAgenda.slice(0, 12).map(ev => ({
                    date: ev.date || '',
                    startTime: ev.startTime || '',
                    endTime: ev.endTime || '',
                    title: ev.title || '',
                    memberId: normalizeCalendarMemberId(ev.memberId),
                    tentative: false
                }))
            },
            afterSummary: {
                totalDrafts: drafts.length,
                remoteCount,
                leveragedCount,
                addedStopsCount,
                extraMinutesKnown: false,
                travelNote: 'Agrupación por clúster de zona respetando tope diario sin inventar minutos'
            },
            drafts
        };
    }

    return {
        CHAIN_DAILY_WEIGHTS,
        BLOCKED_SHEETS,
        FORMULA_ERRORS,
        normalizeStoreCode,
        normalizeChainCode,
        normalizeCalendarMemberId,
        extractSpreadsheetId,
        isoWeekMondayUTC,
        isoWeekSerial,
        compareIsoCut,
        nextBusinessDate,
        detectReportedDaysFromDailyMatrix,
        computeCutDate,
        computeCommercialPriority,
        computeCaseImpactSummary,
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
