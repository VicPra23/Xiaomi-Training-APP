function renderStores(container) {
    const esc = value => window.escapeHTML ? window.escapeHTML(value) : String(value ?? '');
    const session = typeof getSessionData === 'function' ? getSessionData() : null;
    const role = session ? session.role : 'User';
    const currentUser = session ? session.user : 'Desconocido';
    const isAdmin = role === 'Admin';

    container.innerHTML = `
        <div class="dashboard-wrapper fade-in">
            <section id="storeInsightSection" class="workspace-panel" aria-label="Tiendas y Rutas por Zona">
                <style>
                    .si-header { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:12px; margin-bottom:12px; }
                    .si-header-actions { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
                    .si-kpi-strip { display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:10px; margin-bottom:12px; }
                    .si-kpi-card { text-align:left; padding:10px 12px; border-radius:12px; border:1px solid var(--border-main); background:var(--bg-main); cursor:pointer; transition:border-color 0.15s ease; }
                    .si-kpi-card:hover { border-color:var(--xiaomi-orange); }
                    .si-kpi-label { font-size:0.7rem; color:var(--text-muted); text-transform:uppercase; font-weight:700; display:block; }
                    .si-kpi-val { font-size:1.25rem; font-weight:800; color:var(--text-main); line-height:1.2; }
                    .si-filter-row { display:flex; flex-wrap:wrap; gap:10px; align-items:flex-end; margin-bottom:10px; }
                    .si-filter-row .form-group { margin:0; min-width:130px; flex:1 1 130px; }
                    .si-filter-row .form-label { font-size:0.7rem; margin-bottom:4px; }
                    .si-filter-row .form-control { height:34px; font-size:0.8rem; }
                    .si-more-panel { padding:12px; border-radius:12px; border:1px solid var(--border-main); background:var(--bg-main); margin-bottom:12px; display:flex; flex-wrap:wrap; gap:12px; align-items:flex-end; }
                    .si-more-panel[hidden], .si-settings-panel[hidden] { display:none !important; }
                    .si-settings-panel { padding:12px; border-radius:12px; border:1px solid var(--border-main); background:var(--bg-main); margin-bottom:12px; display:flex; flex-direction:column; gap:10px; }
                    .si-desktop-table { display:block; overflow-x:auto; }
                    .si-mobile-cards { display:none; }
                    .si-table th { padding:8px 10px; font-size:0.72rem; text-transform:uppercase; color:var(--text-muted); white-space:nowrap; }
                    .si-table td { padding:9px 10px; vertical-align:middle; font-size:0.8rem; }
                    .si-actions-row { display:inline-flex; gap:6px; align-items:center; flex-wrap:nowrap; }
                    .si-zone-card { border:1px solid var(--border-main); border-radius:14px; padding:12px; background:var(--bg-main); display:flex; flex-direction:column; gap:8px; }
                    .si-zone-head { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; padding-bottom:6px; border-bottom:1px solid var(--border-main); }
                    @media (max-width: 820px) {
                        .si-desktop-table { display:none; }
                        .si-mobile-cards { display:flex; flex-direction:column; gap:10px; }
                    }
                </style>

                <div class="si-header">
                    <div>
                        <span class="page-eyebrow">Store Insight · Tiendas y rutas por zona</span>
                        <h2 style="margin:0; font-size:1.35rem;">Tiendas y Rutas</h2>
                        <div id="siSyncMeta" style="font-size:0.75rem; color:var(--text-muted); margin-top:2px;">Conectado automáticamente · sync cada viernes 08:30</div>
                    </div>
                    <div class="si-header-actions">
                        <span id="siModeBadge" style="font-size:0.74rem; padding:4px 10px; border-radius:999px; border:1px solid var(--border-main); background:var(--bg-main); font-weight:700;">Cargando…</span>
                        ${isAdmin ? `<button type="button" id="siSyncSheetBtn" class="btn-secondary" style="font-size:0.76rem; padding:6px 10px;">Sincronizar</button>` : ''}
                        <button type="button" id="siFridayPrepBtn" class="btn-primary" style="font-size:0.76rem; padding:6px 10px; display:inline-flex; align-items:center; gap:6px;">
                            <i data-lucide="route" style="width:14px;"></i> Preparar ruta del viernes
                        </button>
                        <button type="button" id="siSettingsToggleBtn" class="btn-secondary" aria-expanded="false" style="font-size:0.76rem; padding:6px 10px; display:inline-flex; align-items:center; gap:6px;">
                            <i data-lucide="settings" style="width:14px;"></i> Fuente y ajustes
                        </button>
                    </div>
                </div>

                <div id="siSettingsPanel" class="si-settings-panel" hidden>
                    ${isAdmin ? `
                    <div id="siGoogleSheetBar" style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
                        <input id="siGoogleSheetUrl" type="url" class="form-control" placeholder="Opcional: pegar otro enlace de Google Sheet solo si cambia el archivo" style="flex:1 1 260px; height:34px; font-size:0.8rem; margin:0;">
                        <button type="button" id="siSyncSheetUrlBtn" class="btn-primary" style="height:34px; font-size:0.75rem; padding:0 12px; white-space:nowrap;">Sincronizar enlace</button>
                    </div>` : ''}
                    <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
                        <button type="button" id="siToggleDemoBtn" class="btn-secondary" hidden style="font-size:0.75rem; padding:6px 10px;">Ver demo sintética</button>
                        <label for="siCsvUpload" class="btn-secondary" style="font-size:0.75rem; padding:6px 10px; cursor:pointer; margin:0; display:inline-flex; align-items:center; gap:6px;">
                            <i data-lucide="upload" style="width:14px;"></i> Cargar CSV local
                        </label>
                        <input id="siCsvUpload" type="file" accept=".csv" style="display:none;">
                    </div>
                    <details>
                        <summary style="cursor:pointer; font-size:0.8rem; font-weight:700;">Calidad de datos y tabla de equivalencias</summary>
                        <div id="siQualitySummary" style="margin:8px 0; padding:8px 10px; border-radius:8px; border:1px solid var(--border-main); font-size:0.78rem;"></div>
                        <div style="overflow-x:auto; max-height:240px;">
                            <table class="report-table" style="width:100%; border-collapse:collapse; font-size:0.78rem;">
                                <thead>
                                    <tr>
                                        <th style="padding:6px; text-align:left;">Store Code</th>
                                        <th style="padding:6px; text-align:left;">Nombre Excel</th>
                                        <th style="padding:6px; text-align:left;">Alias APP</th>
                                        <th style="padding:6px; text-align:left;">Estado</th>
                                        <th style="padding:6px; text-align:right;">Revisión</th>
                                    </tr>
                                </thead>
                                <tbody id="siEquivBody"></tbody>
                            </table>
                        </div>
                    </details>
                </div>

                <div id="siKpiStrip" class="si-kpi-strip">
                    <button type="button" class="si-kpi-card" data-kpi-filter="underperforming">
                        <span class="si-kpi-label">Bajo objetivo</span>
                        <span class="si-kpi-val" id="siKpiUnder">0</span>
                    </button>
                    <button type="button" class="si-kpi-card" data-kpi-filter="training">
                        <span class="si-kpi-label">Acción formativa</span>
                        <span class="si-kpi-val" id="siKpiTraining">0</span>
                    </button>
                    <button type="button" class="si-kpi-card" data-kpi-filter="validate">
                        <span class="si-kpi-label">Por validar</span>
                        <span class="si-kpi-val" id="siKpiValidate">0</span>
                    </button>
                    <button type="button" class="si-kpi-card" data-kpi-filter="route">
                        <span class="si-kpi-label">Borradores en ruta</span>
                        <span class="si-kpi-val" id="siKpiDrafts">0</span>
                    </button>
                </div>

                <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; margin-bottom:12px; border-bottom:1px solid var(--border-main); padding-bottom:10px;" role="tablist">
                    <div style="display:flex; flex-wrap:wrap; gap:8px;">
                        <button type="button" class="btn-primary si-tab-btn" data-si-tab="inbox" style="font-size:0.8rem; padding:6px 12px;">1. Tiendas a revisar</button>
                        <button type="button" class="btn-secondary si-tab-btn" data-si-tab="route" style="font-size:0.8rem; padding:6px 12px;">2. Rutas por Zona (Borrador)</button>
                    </div>
                    <button type="button" id="siExportInboxCsvBtn" class="btn-secondary" style="font-size:0.75rem; padding:6px 10px; display:inline-flex; align-items:center; gap:6px;">
                        <i data-lucide="download" style="width:14px;"></i> Exportar tiendas (CSV)
                    </button>
                </div>

                <div id="siTab-inbox" class="si-tab-panel">
                    <div class="si-filter-row">
                        <div class="form-group">
                            <label class="form-label" for="siRegionFilter">Zona</label>
                            <select id="siRegionFilter" class="form-control">
                                <option value="ALL">Todas las zonas</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label class="form-label" for="siTrainerFilter">Formador</label>
                            <select id="siTrainerFilter" class="form-control">
                                <option value="ALL">Todos</option>
                                <option value="TM1">TM1 (Centro)</option>
                                <option value="TL1">TL1 (Levante)</option>
                                <option value="TB1">TB1 (Noreste)</option>
                                <option value="TS1">TS1 (Sur/Canarias)</option>
                                <option value="TN1">TN1 (Norte)</option>
                                <option value="David">David</option>
                                <option value="COORD">COORD</option>
                            </select>
                        </div>
                        <div class="form-group" style="max-width:160px;">
                            <label class="form-label" for="siChainFilter">Cadena</label>
                            <select id="siChainFilter" class="form-control">
                                <option value="ALL">Todas</option>
                                <option value="MM">MediaMarkt (MM)</option>
                                <option value="ECI">El Corte Inglés (ECI)</option>
                            </select>
                        </div>
                        <div class="form-group" style="min-width:170px;">
                            <label class="form-label" for="siSearchInput">Buscar tienda</label>
                            <input id="siSearchInput" type="search" class="form-control" placeholder="Nombre o código…">
                        </div>
                        <label style="display:inline-flex; align-items:center; gap:6px; font-size:0.8rem; cursor:pointer; height:34px; padding:0 4px; white-space:nowrap;">
                            <input type="checkbox" id="siOnlyUnderperforming" checked>
                            <span>Solo bajo objetivo</span>
                        </label>
                        <button type="button" id="siMoreFiltersBtn" class="btn-secondary" aria-expanded="false" style="height:34px; font-size:0.76rem; padding:0 10px; white-space:nowrap;">Más filtros ▾</button>
                    </div>

                    <div id="siMoreFiltersPanel" class="si-more-panel" hidden>
                        <div class="form-group" style="margin:0; min-width:220px; flex:1 1 220px;">
                            <label class="form-label" for="siChannelReviewFilter" style="font-size:0.7rem;">Revisión de canal</label>
                            <select id="siChannelReviewFilter" class="form-control" style="height:34px; font-size:0.8rem;">
                                <option value="ALL">Todas las señales</option>
                            </select>
                        </div>
                        <div class="form-group" style="margin:0; min-width:160px; flex:1 1 160px;">
                            <label class="form-label" for="siStatusFilter" style="font-size:0.7rem;">Estado del caso</label>
                            <select id="siStatusFilter" class="form-control" style="height:34px; font-size:0.8rem;">
                                <option value="ALL">Todos</option>
                                <option value="Acción formativa">Acción formativa</option>
                                <option value="Validar con tienda">Validar con tienda</option>
                                <option value="En seguimiento">En seguimiento</option>
                                <option value="Escalado stock">Escalado stock</option>
                                <option value="Cerrado">Cerrado</option>
                            </select>
                        </div>
                        <div class="form-group" style="margin:0; min-width:220px; flex:1 1 220px;">
                            <label class="form-label" for="siCutoffSelect" style="font-size:0.7rem;">Corte de ritmo comparable</label>
                            <select id="siCutoffSelect" class="form-control" style="height:34px; font-size:0.8rem;">
                                <option value="AUTO" selected>Automático según corte del Sheet</option>
                                <option value="FRI">Corte Viernes — 5 días (MM 73% / ECI 62%)</option>
                                <option value="THU">Corte Jueves — 4 días (MM 61% / ECI 48%)</option>
                                <option value="FULL">Semana completa (L–D 100%)</option>
                                <option value="UNCAL">Sin histórico (Ritmo no calibrado)</option>
                            </select>
                        </div>
                    </div>

                    <div id="siErrorBanner" hidden style="margin-bottom:12px; padding:12px 14px; border-radius:12px; border:1px solid #d97706; background:rgba(217,119,6,0.10); font-size:0.8rem;"></div>

                    <div class="si-desktop-table">
                        <table class="report-table si-table" style="width:100%; border-collapse:collapse;">
                            <thead style="background:var(--bg-main);">
                                <tr>
                                    <th style="text-align:left;">Tienda</th>
                                    <th style="text-align:left;">Rendimiento</th>
                                    <th style="text-align:left;">Motivo y prioridad</th>
                                    <th style="text-align:left;">Estado y agenda</th>
                                    <th style="text-align:right;">Acciones</th>
                                </tr>
                            </thead>
                            <tbody id="siInboxBody"></tbody>
                        </table>
                    </div>
                    <div id="siInboxMobileCards" class="si-mobile-cards" aria-label="Vista compacta móvil de tiendas a revisar"></div>
                </div>

                <div id="siTab-route" class="si-tab-panel" hidden>
                    <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; margin-bottom:12px;">
                        <div style="font-size:0.82rem; color:var(--text-muted);">Propuesta agrupada por zona respetando capacidad diaria y bloqueos de stock.</div>
                        <div style="display:flex; flex-wrap:wrap; gap:8px;">
                            <button type="button" id="siCopyRoutesSummaryBtn" class="btn-secondary" style="font-size:0.76rem; padding:6px 10px;">Copiar resumen por zona</button>
                            <button type="button" id="siExportRoutesCsvBtn" class="btn-primary" style="font-size:0.76rem; padding:6px 12px; display:inline-flex; align-items:center; gap:6px;">
                                <i data-lucide="download" style="width:14px;"></i> Exportar rutas por zona (CSV)
                            </button>
                        </div>
                    </div>
                    <div id="siAgendaWarning" hidden style="margin-bottom:12px; padding:10px 14px; border-radius:12px; border:1px solid #d97706; background:rgba(217,119,6,0.10); font-size:0.8rem;"></div>
                    <div id="siRouteComparison" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:12px; margin-bottom:14px;"></div>
                    <div id="siDraftRoutes" style="display:flex; flex-direction:column; gap:12px;"></div>
                </div>
            </section>

            <div id="siCaseModal" hidden style="position:fixed; inset:0; z-index:1200; background:rgba(0,0,0,0.55); display:none; align-items:center; justify-content:center; padding:16px;">
                <div class="glass-card" style="max-width:480px; width:100%; padding:20px; border-radius:16px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                        <h4 id="siCaseModalTitle" style="margin:0;">Gestionar caso</h4>
                        <button type="button" id="siCaseCloseBtn" class="btn-secondary" style="padding:4px 10px;">Cerrar</button>
                    </div>
                    <div style="display:flex; flex-direction:column; gap:10px; font-size:0.85rem;">
                        <div id="siCaseSignalInfo" style="padding:10px; border-radius:10px; background:var(--bg-main); white-space:pre-line;"></div>
                        <label class="form-label" for="siCaseCheck">Comprobación previa en tienda (stock / promo / exposición)</label>
                        <select id="siCaseCheck" class="form-control">
                            <option value="pending">Pendiente de validar con tienda</option>
                            <option value="training_confirmed">Stock y exposición OK → Necesidad formativa confirmada</option>
                            <option value="stock_issue">Rotura de stock / sin demo → Bloquear formación (escalar stock)</option>
                        </select>
                        <label class="form-label" for="siCaseAction">Acción realizada / planificada</label>
                        <input id="siCaseAction" type="text" class="form-control" placeholder="Ej: Microformación 25m objeción precio X18">
                        <label class="form-label" for="siCaseWorkedTopic">Objeción / demo trabajada</label>
                        <input id="siCaseWorkedTopic" type="text" class="form-control" placeholder="Ej: Objeción precio vs competencia y demo cámara">
                        <label class="form-label" for="siCaseBehavior">Conducta observable en revisita (obligatoria para cerrar)</label>
                        <input id="siCaseBehavior" type="text" class="form-control" placeholder="Ej: El equipo hace la demo sin ayuda">
                        <label class="form-label" for="siCaseBehaviorImproved">¿Mejoró la conducta comercial en revisita?</label>
                        <select id="siCaseBehaviorImproved" class="form-control">
                            <option value="pending">Pendiente de evaluar en revisita</option>
                            <option value="yes">Sí, conducta comercial mejorada</option>
                            <option value="partial">Mejora parcial (requiere seguimiento)</option>
                            <option value="no">Sin mejora observable</option>
                        </select>
                        <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:8px;">
                            <button type="button" id="siCaseSaveFollowBtn" class="btn-secondary">Guardar «En seguimiento»</button>
                            <button type="button" id="siCaseCloseCaseBtn" class="btn-primary">Cerrar caso</button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;

    initStoreInsightPanel({ isAdmin, currentUser });
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

function initStoreInsightPanel(ctx = {}) {
    const section = document.getElementById('storeInsightSection');
    const engine = window.StoreInsightEngine;
    if (!section || !engine) return;

    const sess = typeof getSessionData === 'function' ? getSessionData() : null;
    const isAdmin = ctx.isAdmin !== undefined ? Boolean(ctx.isAdmin) : (sess?.role === 'Admin');
    const currentUser = ctx.currentUser !== undefined ? ctx.currentUser : (sess?.user || '');
    const esc = value => window.escapeHTML ? window.escapeHTML(value) : String(value ?? '');

    const csvCell = (val) => {
        let s = String(val ?? '').replace(/\r?\n/g, ' ').trim();
        if (/^[=+\-@]/.test(s)) s = `'${s}`;
        return `"${s.replace(/"/g, '""')}"`;
    };

    const downloadCsvFile = (filename, headers, rows) => {
        const lines = [headers.map(csvCell).join(';'), ...rows.map(r => r.map(csvCell).join(';'))];
        const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const regionLabelEs = (reg) => {
        const r = String(reg || '').trim();
        const low = r.toLowerCase();
        if (low === 'center') return 'Centro';
        if (low === 'east') return 'Levante';
        if (low === 'northeast') return 'Noreste';
        if (low === 'south') return 'Sur';
        if (low === 'north') return 'Norte';
        if (low === 'canary islands') return 'Canarias';
        return r || 'Sin zona';
    };

    const shortReasonTag = (r) => {
        if (r.status === 'Escalado stock') return 'Rotura de stock / demo';
        if (r.status === 'Acción formativa') return 'Acción formativa confirmada';
        if (r.status === 'Cerrado') return 'Caso cerrado';
        if (!r.cutConfirmed) return 'Corte sin confirmar';
        if (/2 cortes recientes/i.test(r.reason)) return '2 cortes bajo objetivo';
        if (/Desviación fuerte/i.test(r.reason)) return `Desviación fuerte (${r.focusPct ?? r.allPct ?? 0}%)`;
        if (/En ritmo/i.test(r.reason)) return 'En ritmo';
        if (/Base pequeña/i.test(r.reason)) return 'Base pequeña / N/D';
        return 'Validar con tienda';
    };

    const buildDemoSeed = () => ({
        storeMap: [
            { storeCode: 'DEMO-ECI-01', chain: 'ECI', excelName: 'ECI Centro Demo Norte', appAlias: 'ECI Centro Demo Norte', status: 'approved' },
            { storeCode: 'DEMO-MM-01', chain: 'MM', excelName: 'MM Demo Sur A', appAlias: 'MM Demo Sur A', status: 'approved' },
            { storeCode: 'DEMO-AMB-01', chain: 'MM', excelName: 'Media Demo Ambigua', appAlias: 'Pendiente revisión', status: 'ambiguous' }
        ],
        cases: [
            { caseId: 'CASE-DEMO-ECI-01-X18_SERIES', storeCode: 'DEMO-ECI-01', gama: 'X18_SERIES', status: 'Acción formativa', contextCheck: 'training_confirmed', actionTaken: 'Microformación 25m objeción precio', observableBehavior: '' },
            { caseId: 'CASE-DEMO-ECI-02-X18_SERIES', storeCode: 'DEMO-ECI-02', gama: 'X18_SERIES', status: 'En seguimiento', contextCheck: 'training_confirmed', actionTaken: 'Sesión impartida 12/12', observableBehavior: 'Pendiente verificar demo en revisita' },
            { caseId: 'CASE-DEMO-MM-01-X18_SERIES', storeCode: 'DEMO-MM-01', gama: 'X18_SERIES', status: 'Escalado stock', contextCheck: 'stock_issue', actionTaken: 'Bloqueada visita por falta de stock/demo', observableBehavior: '' },
            { caseId: 'CASE-DEMO-MM-02-X18_SERIES', storeCode: 'DEMO-MM-02', gama: 'X18_SERIES', status: 'Cerrado', contextCheck: 'training_confirmed', actionTaken: 'Refuerzo demo X18', observableBehavior: 'El equipo hace la demo sin ayuda' }
        ],
        completedReports: [
            { storeCode: 'DEMO-ECI-01', fecha: '2026-11-12', contenidos: 'X18' },
            { storeCode: 'DEMO-ECI-03', fecha: '2026-11-18', contenidos: 'X18' }
        ],
        calendarEvents: [
            { id: 'demo-ev-1', storeCode: 'DEMO-ECI-02', memberId: 'TM1', title: 'Visita ECI Demo Norte', date: '2026-12-23', startTime: '10:00', endTime: '11:30', tentative: false }
        ],
        blockedDays: {}
    });

    const initialMember = !isAdmin ? engine.normalizeCalendarMemberId(currentUser) : '';
    const trainerSelectEl = document.getElementById('siTrainerFilter');
    if (trainerSelectEl && !isAdmin && initialMember) {
        const hasOpt = Array.from(trainerSelectEl.options).some(o => o.value === initialMember);
        if (!hasOpt) {
            const opt = document.createElement('option');
            opt.value = initialMember;
            opt.textContent = initialMember;
            trainerSelectEl.appendChild(opt);
        }
        trainerSelectEl.value = initialMember;
    }

    let privateSnapshotCache = null;
    let siState = {
        mode: 'loading',
        isOfflineCache: false,
        cachedAt: null,
        errorMessage: '',
        agendaConnected: false,
        calendarWebUrl: 'https://vicpra23.github.io/Calendario-Xiaomi/',
        snapshots: [],
        storeMap: [],
        cases: [],
        completedReports: [],
        calendarEvents: [],
        blockedDays: {},
        trainerProfiles: {},
        provinceOwners: {},
        forcedStoreCodes: [],
        lastAudit: null,
        selectedStoreCode: null,
        lastEvaluatedRows: [],
        lastFilteredRows: [],
        lastRoutePlan: null,
        expandedCodes: new Set()
    };

    const populateRegionOptions = (snapshots) => {
        const regSel = document.getElementById('siRegionFilter');
        if (!regSel) return;
        const prev = regSel.value || 'ALL';
        const regions = Array.from(new Set((snapshots || []).map(s => String(s.region || '').trim()).filter(Boolean))).sort();
        regSel.innerHTML = '<option value="ALL">Todas las zonas</option>' + regions.map(r => `<option value="${esc(r)}">${esc(regionLabelEs(r))}</option>`).join('');
        regSel.value = regions.includes(prev) ? prev : 'ALL';
    };

    const populateChannelReviewFilter = (channelReviews) => {
        const sel = document.getElementById('siChannelReviewFilter');
        if (!sel) return;
        const prev = sel.value || 'ALL';
        const list = Array.isArray(channelReviews) ? channelReviews : [];
        const opts = [
            `<option value="ALL">Todas las señales</option>`,
            `<option value="CHANNEL_DROP">En caída de canal (${list.length} grupos)</option>`,
            `<option value="INDIVIDUAL_ONLY">Solo desviación individual</option>`,
            ...list.map(cr => `<option value="${esc(cr.chain)}|${esc(cr.region)}">${esc(cr.chain)} · ${esc(regionLabelEs(cr.region))} (${cr.affectedStores}/${cr.totalComparable})</option>`)
        ];
        sel.innerHTML = opts.join('');
        const validVals = Array.from(sel.options).map(o => o.value);
        sel.value = validVals.includes(prev) ? prev : 'ALL';
    };

    const applyPrivatePayload = (remote, auditOverride) => {
        privateSnapshotCache = remote;
        siState.mode = 'private';
        siState.isOfflineCache = Boolean(remote.offline);
        siState.cachedAt = remote.cachedAt || null;
        siState.errorMessage = '';
        siState.snapshots = Array.isArray(remote.snapshots) ? remote.snapshots : [];
        populateRegionOptions(siState.snapshots);
        siState.storeMap = Array.isArray(remote.storeMap) ? remote.storeMap : [];
        siState.cases = Array.isArray(remote.cases) ? remote.cases : [];
        siState.completedReports = Array.isArray(remote.completedReports) ? remote.completedReports : [];
        siState.calendarEvents = Array.isArray(remote.calendarEvents) ? remote.calendarEvents : [];
        siState.blockedDays = remote.blockedDays && typeof remote.blockedDays === 'object' ? remote.blockedDays : {};
        siState.trainerProfiles = remote.trainerProfiles && typeof remote.trainerProfiles === 'object' ? remote.trainerProfiles : {};
        siState.provinceOwners = remote.provinceOwners && typeof remote.provinceOwners === 'object' ? remote.provinceOwners : {};
        siState.agendaConnected = Boolean(remote.agendaConnected);
        if (remote.calendarWebUrl) siState.calendarWebUrl = remote.calendarWebUrl;
        if (Array.isArray(remote.calendarTeam) && remote.calendarTeam.length > 0) {
            const sel = document.getElementById('siTrainerFilter');
            if (sel) {
                const existingVals = new Set(Array.from(sel.options).map(o => o.value));
                remote.calendarTeam.forEach(m => {
                    if (m.id && !existingVals.has(m.id)) {
                        const opt = document.createElement('option');
                        opt.value = m.id;
                        opt.textContent = m.name || m.id;
                        sel.appendChild(opt);
                    }
                });
            }
        }
        if (auditOverride) siState.lastAudit = auditOverride;
    };

    const buildZoneRoutesCsv = (drafts) => {
        const headers = ['Zona', 'Provincia/Ciudad', 'Formador', 'Store Code', 'Tienda', 'Fecha propuesta', 'Modalidad', 'Duración (min)', 'Base duración', 'Desplazamiento (min)', 'Km estimados', 'Revisita', 'Motivo', 'Objetivo', 'Material'];
        const rows = (drafts || []).map(d => [
            regionLabelEs(d.region || d.cluster),
            d.locationLabel || d.cluster || '',
            d.owner,
            d.storeCode,
            d.storeName,
            d.suggestedDate,
            d.modality,
            d.durationMin,
            d.durationSource || '',
            d.travelMinutes ?? '',
            d.distanceKm ?? '',
            d.reviewDate,
            d.reason,
            d.objective,
            d.material
        ]);
        return { headers, rows };
    };

    const buildStoresCsv = (rows) => {
        const headers = ['Zona', 'Formador', 'Cadena', 'Store Code', 'Tienda', 'X18 SO', 'X18 Obj Acum', 'X18 %', 'Brecha uds', 'All SO', 'All Obj Acum', 'Tendencia', 'Estado', 'Próxima acción', 'Corte'];
        const data = (rows || []).map(r => [
            regionLabelEs(r.region),
            r.owner || '',
            r.chain,
            r.storeCode,
            r.storeName,
            r.focusSellOut ?? '',
            r.expectedFocusTarget ?? r.focusTarget ?? '',
            r.focusPct ?? '',
            r.commercialPriority?.unitGap ?? '',
            r.actualAllSellOut ?? '',
            r.expectedAllTarget ?? '',
            r.trend,
            r.status,
            r.nextAction,
            r.cutoffDate || ''
        ]);
        return { headers, rows: data };
    };

    const renderAll = () => {
        const modeBadge = document.getElementById('siModeBadge');
        if (modeBadge) {
            if (siState.mode === 'private') {
                const cacheTime = siState.cachedAt ? ` · ${new Date(siState.cachedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
                modeBadge.textContent = siState.isOfflineCache ? `Caché sin conexión (solo lectura${cacheTime})` : 'Datos reales (Google Sheet)';
            } else {
                modeBadge.textContent = siState.mode === 'loading' ? 'Cargando datos reales…' : (siState.mode === 'error' ? 'Sin datos reales' : 'Demo sintética · CSV');
            }
        }
        const toggleDemoBtn = document.getElementById('siToggleDemoBtn');
        if (toggleDemoBtn) {
            toggleDemoBtn.hidden = siState.mode === 'loading';
            toggleDemoBtn.textContent = siState.mode === 'synthetic'
                ? (privateSnapshotCache ? 'Volver a datos reales' : 'Reintentar datos reales')
                : 'Ver demo sintética';
        }
        const errBanner = document.getElementById('siErrorBanner');
        if (errBanner) {
            if (siState.mode === 'error') {
                errBanner.hidden = false;
                errBanner.innerHTML = `<strong>No se pudieron cargar los datos reales del Google Sheet:</strong> ${esc(siState.errorMessage || 'Sin filas devueltas por el backend.')}<br><div style="margin-top:8px; display:flex; gap:8px; flex-wrap:wrap;"><button type="button" id="siRetryRealBtn" class="btn-primary" style="font-size:0.75rem; padding:4px 10px;">Reintentar carga real</button><button type="button" id="siFallbackDemoBtn" class="btn-secondary" style="font-size:0.75rem; padding:4px 10px;">Abrir demo sintética</button></div>`;
                document.getElementById('siRetryRealBtn')?.addEventListener('click', () => loadPrivateState(true, true));
                document.getElementById('siFallbackDemoBtn')?.addEventListener('click', () => loadSyntheticDemo());
            } else {
                errBanner.hidden = true;
                errBanner.innerHTML = '';
            }
        }

        const regionFilter = document.getElementById('siRegionFilter')?.value || 'ALL';
        const trainerFilter = document.getElementById('siTrainerFilter')?.value || 'ALL';
        const cutoff = document.getElementById('siCutoffSelect')?.value || 'AUTO';
        const chainFilter = document.getElementById('siChainFilter')?.value || 'ALL';
        const statusFilter = document.getElementById('siStatusFilter')?.value || 'ALL';
        const channelReviewFilter = document.getElementById('siChannelReviewFilter')?.value || 'ALL';
        const searchQuery = (document.getElementById('siSearchInput')?.value || '').trim().toLowerCase();
        const onlyUnderperforming = document.getElementById('siOnlyUnderperforming')?.checked !== false;

        const moreBtn = document.getElementById('siMoreFiltersBtn');
        if (moreBtn) {
            const activeExtra = [channelReviewFilter !== 'ALL', statusFilter !== 'ALL', cutoff !== 'AUTO'].filter(Boolean).length;
            moreBtn.textContent = activeExtra > 0 ? `Más filtros (${activeExtra}) ▾` : 'Más filtros ▾';
        }

        const evalCfg = {
            focusGama: 'X18_SERIES',
            daysReported: cutoff === 'AUTO' ? null : (cutoff === 'FULL' ? 7 : (cutoff === 'FRI' ? 5 : 4)),
            hasComparableHistory: cutoff !== 'UNCAL'
        };
        const result = engine.evaluateStoreInsights({
            snapshots: siState.snapshots,
            storeMap: siState.storeMap,
            cases: siState.cases,
            completedReports: siState.completedReports,
            calendarEvents: siState.calendarEvents,
            config: evalCfg
        });
        siState.lastEvaluatedRows = result.rows;
        window._approvedStoreEquivalences = siState.storeMap.filter(m => m.status === 'approved');

        populateChannelReviewFilter(result.channelReviews);
        const channelDropKeys = new Set((result.channelReviews || []).map(cr => `${cr.chain}|${cr.region}`));

        const filteredRows = result.rows.filter(r => {
            if (regionFilter !== 'ALL' && String(r.region || '').trim() !== regionFilter) return false;
            if (trainerFilter !== 'ALL' && engine.normalizeCalendarMemberId(r.owner) !== trainerFilter) return false;
            if (chainFilter !== 'ALL' && r.chain !== chainFilter) return false;
            if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
            if (onlyUnderperforming && !(r.isUnderperforming || r.status === 'Acción formativa' || r.status === 'Validar con tienda' || r.status === 'Escalado stock')) return false;
            if (searchQuery) {
                const hay = `${r.storeName || ''} ${r.storeCode || ''} ${r.cluster || ''}`.toLowerCase();
                if (!hay.includes(searchQuery)) return false;
            }
            const crKey = `${r.chain}|${r.region}`;
            if (channelReviewFilter === 'CHANNEL_DROP' && !channelDropKeys.has(crKey)) return false;
            if (channelReviewFilter === 'INDIVIDUAL_ONLY' && channelDropKeys.has(crKey)) return false;
            if (channelReviewFilter !== 'ALL' && channelReviewFilter !== 'CHANNEL_DROP' && channelReviewFilter !== 'INDIVIDUAL_ONLY' && crKey !== channelReviewFilter) return false;
            return true;
        });
        siState.lastFilteredRows = filteredRows;

        const routePlan = engine.buildWeeklyRouteProposal({
            inboxRows: filteredRows,
            existingAgenda: siState.calendarEvents,
            blockedDays: siState.blockedDays,
            storeMap: siState.storeMap,
            trainerProfiles: siState.trainerProfiles,
            provinceOwners: siState.provinceOwners,
            trainerId: trainerFilter,
            forcedStoreCodes: siState.forcedStoreCodes,
            calendarBaseUrl: siState.calendarWebUrl,
            agendaConnected: siState.agendaConnected,
            isOfflineCache: siState.isOfflineCache
        });
        siState.lastRoutePlan = routePlan;

        const kpiUnder = document.getElementById('siKpiUnder');
        const kpiTraining = document.getElementById('siKpiTraining');
        const kpiValidate = document.getElementById('siKpiValidate');
        const kpiDrafts = document.getElementById('siKpiDrafts');
        if (kpiUnder) kpiUnder.textContent = String(filteredRows.filter(r => r.isUnderperforming).length);
        if (kpiTraining) kpiTraining.textContent = String(filteredRows.filter(r => r.status === 'Acción formativa').length);
        if (kpiValidate) kpiValidate.textContent = String(filteredRows.filter(r => r.status === 'Validar con tienda').length);
        if (kpiDrafts) kpiDrafts.textContent = String(routePlan.drafts.length);

        const tbody = document.getElementById('siInboxBody');
        if (tbody) {
            if (siState.mode === 'loading') {
                tbody.innerHTML = '<tr><td colspan="5" style="padding:16px; text-align:center; color:var(--text-muted);">Cargando datos reales del Google Sheet semanal…</td></tr>';
            } else if (filteredRows.length === 0) {
                tbody.innerHTML = '<tr><td colspan="5" style="padding:16px; text-align:center; color:var(--text-muted);">Sin tiendas que coincidan con el filtro actual.</td></tr>';
            } else {
                tbody.innerHTML = filteredRows.map(r => {
                    const isExpanded = siState.expandedCodes.has(r.storeCode);
                    const focusGapTxt = (r.focusGap !== null && r.focusGap !== undefined) ? ` (${r.focusGap >= 0 ? '+' : ''}${r.focusGap})` : '';
                    const fmtCut = (c, lbl) => c ? `${lbl}: ${c.sellOut ?? 'N/D'}/${c.expectedTarget ?? 'N/D'} (${c.pct ?? 'N/D'}%)` : `${lbl}: N/D`;
                    const imp = r.impactSummary;
                    const impHtml = (imp && imp.baselineDate)
                        ? `<div><strong>Impacto (${esc(imp.baselineDate)}):</strong> ${esc(fmtCut(imp.before, 'Antes'))} · ${esc(fmtCut(imp.day7, '+7d'))} · ${esc(fmtCut(imp.day14, '+14d'))} <em style="color:var(--text-muted);">(${esc(imp.attributionNote)})</em></div>`
                        : '';
                    return `
                    <tr style="border-bottom:1px solid var(--border-main);">
                        <td>
                            <strong>${esc(r.storeName)}</strong>
                            <div style="font-size:0.72rem; color:var(--text-muted);">${esc(r.chain)} · ${esc(regionLabelEs(r.region))} · ${esc(r.owner || 'Sin asignar')}</div>
                        </td>
                        <td style="white-space:nowrap;">
                            <div><strong>X18: ${esc(r.focusSellOut ?? 'N/D')}/${esc(r.expectedFocusTarget ?? r.focusTarget ?? 'N/D')}</strong> (${r.focusPct ?? 'N/D'}%)${esc(focusGapTxt)}</div>
                            <div style="font-size:0.72rem; color:var(--text-muted);">All: ${esc(r.actualAllSellOut ?? 'N/D')}/${esc(r.expectedAllTarget ?? 'N/D')} · ${esc(r.trend)}</div>
                        </td>
                        <td>
                            <div style="font-weight:700;">${esc(shortReasonTag(r))}${r.dataStale ? ' · <span style="color:#b45309;">Antiguo</span>' : ''}</div>
                            <div style="font-size:0.72rem; color:var(--text-muted);">${esc(r.commercialPriority?.explanation || r.paceLabel)}</div>
                        </td>
                        <td>
                            <span style="display:inline-block; padding:2px 8px; border-radius:999px; font-weight:700; font-size:0.7rem; border:1px solid var(--border-main);">${esc(r.status)}</span>
                            <div style="font-size:0.72rem; color:var(--text-muted); margin-top:2px;">${esc(r.nextAction)}</div>
                        </td>
                        <td style="text-align:right; white-space:nowrap;">
                            <div class="si-actions-row">
                                <button type="button" class="btn-secondary si-manage-btn" data-code="${esc(r.storeCode)}" style="font-size:0.74rem; padding:4px 8px;">Caso</button>
                                ${r.supportType === 'blocked'
                                    ? `<button type="button" disabled class="btn-secondary" style="font-size:0.74rem; padding:4px 8px; opacity:0.55; cursor:not-allowed;" title="Bloqueada por rotura de stock/exposición">Bloqueada</button>`
                                    : `<button type="button" class="btn-primary si-route-btn" data-code="${esc(r.storeCode)}" style="font-size:0.74rem; padding:4px 8px;">+ Ruta</button>`}
                                <button type="button" class="btn-secondary si-expand-btn" data-code="${esc(r.storeCode)}" aria-expanded="${isExpanded ? 'true' : 'false'}" style="font-size:0.74rem; padding:4px 8px;" title="Ver detalle">${isExpanded ? '▴' : '▾'}</button>
                            </div>
                        </td>
                    </tr>
                    <tr class="si-detail-row" ${isExpanded ? '' : 'hidden'} style="background:var(--bg-main); border-bottom:1px solid var(--border-main);">
                        <td colspan="5" style="padding:10px 14px; font-size:0.76rem; color:var(--text-muted);">
                            <div><strong>Código:</strong> ${esc(r.storeCode)} · <strong>Grupo comparable:</strong> ${esc(r.peerGroup)} · <strong>Ritmo:</strong> ${esc(r.paceLabel)}${r.cutoffDate ? ` · Corte ${esc(r.cutoffDate)} (hace ${r.dataAgeDays ?? 0}d)` : ''}</div>
                            <div style="margin-top:4px;"><strong>Detalle:</strong> ${esc(r.reason)} · <strong>Últ. form.:</strong> ${esc(r.lastTraining)} · <strong>Próx. evento:</strong> ${esc(r.nextPlanned)}</div>
                            ${impHtml}
                        </td>
                    </tr>`;
                }).join('');
            }
        }

        const mobileCards = document.getElementById('siInboxMobileCards');
        if (mobileCards) {
            mobileCards.innerHTML = siState.mode === 'loading'
                ? '<div style="padding:14px; text-align:center; color:var(--text-muted); font-size:0.8rem;">Cargando datos reales del Google Sheet semanal…</div>'
                : (filteredRows.length === 0
                ? '<div style="padding:14px; text-align:center; color:var(--text-muted); font-size:0.8rem;">Sin tiendas que coincidan con el filtro actual.</div>'
                : filteredRows.map(r => `
                    <article style="padding:12px; border-radius:12px; border:1px solid var(--border-main); background:var(--bg-main); font-size:0.82rem; display:flex; flex-direction:column; gap:8px;">
                        <div style="display:flex; justify-content:space-between; gap:8px; align-items:flex-start;">
                            <div>
                                <strong>${esc(r.storeName)}</strong>
                                <div style="font-size:0.72rem; color:var(--text-muted);">${esc(r.chain)} · ${esc(regionLabelEs(r.region))} · ${esc(r.owner || 'Sin asignar')}</div>
                            </div>
                            <span style="padding:2px 8px; border-radius:999px; font-weight:700; font-size:0.7rem; border:1px solid var(--border-main); white-space:nowrap;">${esc(r.status)}</span>
                        </div>
                        <div>
                            <div style="font-weight:700;">${esc(shortReasonTag(r))} · X18 ${esc(r.focusSellOut ?? 'N/D')}/${esc(r.expectedFocusTarget ?? r.focusTarget ?? 'N/D')} (${r.focusPct ?? 'N/D'}%)</div>
                            <div style="font-size:0.74rem; color:var(--text-muted); margin-top:2px;">${esc(r.nextAction)}</div>
                        </div>
                        <details style="font-size:0.74rem; color:var(--text-muted);">
                            <summary style="cursor:pointer;">Ver detalle completo</summary>
                            <div style="margin-top:4px;">${esc(r.reason)}<br>Tendencia: ${esc(r.trend)} · Grupo: ${esc(r.peerGroup)}<br>Últ. form.: ${esc(r.lastTraining)} · Próx. evento: ${esc(r.nextPlanned)}</div>
                        </details>
                        <div style="display:flex; gap:8px; flex-wrap:wrap;">
                            <button type="button" class="btn-secondary si-manage-btn" data-code="${esc(r.storeCode)}" style="font-size:0.75rem; padding:6px 10px; flex:1 1 auto;">Caso</button>
                            ${r.supportType === 'blocked'
                                ? `<button type="button" disabled class="btn-secondary" style="font-size:0.75rem; padding:6px 10px; flex:1 1 auto; opacity:0.55; cursor:not-allowed;">Bloqueada</button>`
                                : `<button type="button" class="btn-primary si-route-btn" data-code="${esc(r.storeCode)}" style="font-size:0.75rem; padding:6px 10px; flex:1 1 auto;">+ Ruta</button>`}
                        </div>
                    </article>
                `).join(''));
        }

        const agendaWarn = document.getElementById('siAgendaWarning');
        if (agendaWarn) {
            const warnMsgs = [];
            if (siState.isOfflineCache) warnMsgs.push('<strong>Mostrando caché sin conexión:</strong> la aprobación de rutas queda bloqueada hasta recuperar datos reales.');
            if (routePlan.skippedByDataQuality?.length > 0) warnMsgs.push(`<strong>Datos antiguos o corte sin confirmar (${routePlan.skippedByDataQuality.length} tienda/s):</strong> se bloquea la propuesta hasta actualizar el Google Sheet.`);
            if (siState.mode === 'private' && !routePlan.agendaConnected) warnMsgs.push('<strong>Agenda real de Calendario Xiaomi no conectada todavía:</strong> despliega <code>Calendario Xiaomi/apps-script/Code.gs</code> (v74) para cruzar la agenda real antes de aprobar rutas.');
            agendaWarn.hidden = warnMsgs.length === 0;
            agendaWarn.innerHTML = warnMsgs.join('<br>');
        }

        const compEl = document.getElementById('siRouteComparison');
        if (compEl) {
            const agendaListHtml = (routePlan.beforeSummary.trainerEvents || []).length > 0
                ? `<ul style="margin:6px 0 0; padding-left:16px; font-size:0.74rem; color:var(--text-muted);">${routePlan.beforeSummary.trainerEvents.slice(0, 6).map(ev => `<li><strong>${esc(ev.date)}</strong> ${ev.startTime ? esc(ev.startTime) : ''} · [${esc(ev.memberId)}] ${esc(ev.title)}</li>`).join('')}</ul>`
                : `<div style="margin-top:4px; font-size:0.74rem; color:var(--text-muted);">Sin eventos confirmados próximos en Calendario Xiaomi para este filtro.</div>`;
            compEl.innerHTML = `
                <div style="padding:12px; border-radius:12px; border:1px solid var(--border-main); background:var(--bg-main);">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                        <div style="font-size:0.7rem; color:var(--text-muted); text-transform:uppercase; font-weight:700;">Antes (Agenda en Calendario Xiaomi${routePlan.agendaConnected ? '' : ' · sin conexión'})</div>
                        <a href="${esc(siState.calendarWebUrl)}" target="_blank" rel="noopener noreferrer" class="btn-secondary" style="font-size:0.7rem; padding:3px 8px; text-decoration:none;">Abrir Calendario</a>
                    </div>
                    <div style="margin-top:6px; font-size:0.85rem;">Visitas confirmadas: <strong>${routePlan.beforeSummary.scheduledVisits}</strong> · Tentativas: <strong>${routePlan.beforeSummary.tentativeVisits || 0}</strong></div>
                    ${agendaListHtml}
                </div>
                <div style="padding:12px; border-radius:12px; border:1px solid var(--xiaomi-orange); background:var(--bg-main);">
                    <div style="font-size:0.7rem; color:var(--xiaomi-orange); text-transform:uppercase; font-weight:700;">Después (Borrador por zona)</div>
                    <div style="margin-top:6px; font-size:0.85rem;">Remoto: <strong>${routePlan.afterSummary.remoteCount}</strong> · Aprovechadas: <strong>${routePlan.afterSummary.leveragedCount}</strong> · Nuevas paradas: <strong>${routePlan.afterSummary.addedStopsCount}</strong></div>
                    <div style="font-size:0.75rem; color:var(--text-muted); margin-top:4px;">${esc(routePlan.afterSummary.travelNote)}</div>
                </div>
            `;
        }

        const draftsEl = document.getElementById('siDraftRoutes');
        if (draftsEl) {
            const canApprove = siState.mode === 'synthetic' || routePlan.canApproveRoutes;
            const stockNoteHtml = (routePlan.blockedByStock?.length > 0)
                ? `<div style="padding:10px 12px; border-radius:10px; border:1px solid #d97706; background:rgba(245,158,11,0.1); font-size:0.78rem;"><strong>Bloqueadas por stock (${routePlan.blockedByStock.length}):</strong> ${routePlan.blockedByStock.map(b => esc(b.storeName)).join(', ')}.</div>`
                : '';

            const byZone = new Map();
            const regionByCode = new Map(filteredRows.map(r => [r.storeCode, r.region || r.cluster || 'Sin zona']));
            routePlan.drafts.forEach(d => {
                const z = String(regionByCode.get(d.storeCode) || d.cluster || 'Sin zona').trim();
                d.region = z;
                if (!byZone.has(z)) byZone.set(z, []);
                byZone.get(z).push(d);
            });

            const zonesHtml = routePlan.drafts.length === 0
                ? '<div style="padding:12px; color:var(--text-muted);">No hay borradores propuestos para este filtro.</div>'
                : Array.from(byZone.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([zoneKey, items]) => {
                    const trainers = Array.from(new Set(items.map(i => i.owner).filter(Boolean)));
                    const profileBadges = trainers.map(t => {
                        const prof = siState.trainerProfiles?.[t];
                        if (!prof || !prof.sampleReports) return '';
                        return `${t}: ${prof.avgOnsiteVisitMin ?? 60}m pres. / ${prof.avgRemoteSessionMin ?? 20}m rem. · cupo ${prof.avgDailyCapacityMin ?? 360}m${prof.homeProvince ? ` · base ${prof.homeProvince}` : ''}`;
                    }).filter(Boolean).join(' | ');

                    const byDay = new Map();
                    items.forEach(d => {
                        if (!byDay.has(d.suggestedDate)) byDay.set(d.suggestedDate, []);
                        byDay.get(d.suggestedDate).push(d);
                    });

                    const daysHtml = Array.from(byDay.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([dayStr, dayItems]) => {
                        const firstOwner = dayItems[0]?.owner || '';
                        const ds = routePlan.daySummaries?.[`${firstOwner}|${dayStr}`];
                        const dayMeta = ds
                            ? `${ds.visitsCount} pres. / ${ds.remoteCount} rem. · ${ds.trainingMinutes}m form. + ${ds.travelMinutes}m desplaz. (${ds.totalKm} km) · ${ds.totalMinutes}/${ds.capacityMin}m`
                            : `${dayItems.length} paradas`;
                        return `
                        <div style="display:flex; flex-direction:column; gap:6px; margin-top:4px;">
                            <div style="font-size:0.74rem; font-weight:700; color:var(--text-muted); padding:2px 4px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
                                <span>Día ${esc(dayStr)}</span>
                                <span>${esc(dayMeta)}</span>
                            </div>
                            ${dayItems.map(d => `
                            <div style="padding:10px; border-radius:10px; border:1px solid var(--border-main); background:var(--bg-card, #fff); display:flex; flex-wrap:wrap; justify-content:space-between; gap:10px; align-items:center;">
                                <div style="font-size:0.8rem;">
                                    <div><span style="font-weight:700; color:var(--xiaomi-orange);">[BORRADOR]</span> <strong>${esc(d.storeName)}</strong> · ${esc(d.owner)}${d.locationLabel ? ` · ${esc(d.locationLabel)}` : ''}</div>
                                    <div style="margin-top:3px;"><strong>${esc(d.modality)}</strong> · ${esc(d.durationMin)} min <span style="color:var(--text-muted);">(${esc(d.durationSource || '')})</span> · ${esc(d.travelNote)} · Revisita: ${esc(d.reviewDate)}</div>
                                    <div style="color:var(--text-muted); font-size:0.74rem; margin-top:2px;">${esc(d.commercialExplanation || d.reason)}</div>
                                </div>
                                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                                    <button type="button" class="btn-secondary si-copy-brief-btn" data-brief="${esc(d.privateBrief || '')}" style="font-size:0.74rem; padding:5px 10px;">Copiar ficha privada</button>
                                    ${canApprove
                                        ? `<a href="${esc(d.calendarDeepLink)}" target="_blank" rel="noopener noreferrer" class="btn-primary" style="font-size:0.74rem; padding:5px 10px; text-decoration:none;">Confirmar en Calendario</a>`
                                        : `<button type="button" disabled class="btn-secondary" style="font-size:0.74rem; padding:5px 10px; opacity:0.6; cursor:not-allowed;">Pendiente de validación</button>`}
                                </div>
                            </div>`).join('')}
                        </div>`;
                    }).join('');

                    return `
                    <div class="si-zone-card">
                        <div class="si-zone-head">
                            <div>
                                <strong>Zona ${esc(regionLabelEs(zoneKey))}</strong>
                                <span style="font-size:0.75rem; color:var(--text-muted); margin-left:8px;">${items.length} paradas · ${byDay.size} día(s) · Formador: ${esc(trainers.join(', ') || 'Sin asignar')}</span>
                                ${profileBadges ? `<div style="font-size:0.71rem; color:var(--text-muted); margin-top:2px;">Media real reportes → ${esc(profileBadges)}</div>` : ''}
                            </div>
                            <button type="button" class="btn-secondary si-export-zone-btn" data-zone="${esc(zoneKey)}" style="font-size:0.74rem; padding:4px 10px;">Exportar zona (CSV)</button>
                        </div>
                        ${daysHtml}
                    </div>`;
                }).join('');

            draftsEl.innerHTML = stockNoteHtml + zonesHtml;
        }

        const qEl = document.getElementById('siQualitySummary');
        if (qEl) {
            const a = siState.lastAudit || { inserted: siState.snapshots.length, updated: 0, skippedSubtotals: 0, formulaErrors: 0 };
            qEl.innerHTML = `<strong>Último corte en memoria:</strong> ${siState.snapshots.length} registros · Insertados: ${a.inserted} · Actualizados: ${a.updated} · Subtotales filtrados: ${a.skippedSubtotals} · Errores bloqueados: ${a.formulaErrors}`;
        }
        const eqBody = document.getElementById('siEquivBody');
        if (eqBody) {
            eqBody.innerHTML = siState.storeMap.map((m, i) => `
                <tr style="border-bottom:1px solid var(--border-main);">
                    <td style="padding:6px;">${esc(m.storeCode)}</td>
                    <td style="padding:6px;">${esc(m.excelName)}</td>
                    <td style="padding:6px;">${esc(m.appAlias)}</td>
                    <td style="padding:6px;"><strong>${esc(m.status)}</strong></td>
                    <td style="padding:6px; text-align:right; white-space:nowrap;">
                        <button type="button" class="btn-secondary si-eq-btn" data-idx="${i}" data-status="approved" style="font-size:0.7rem; padding:2px 8px;">Aprobar</button>
                        <button type="button" class="btn-secondary si-eq-btn" data-idx="${i}" data-status="ambiguous" style="font-size:0.7rem; padding:2px 8px;">Bloquear</button>
                    </td>
                </tr>
            `).join('');
        }
    };

    const switchTab = (tab) => {
        section.querySelectorAll('.si-tab-panel').forEach(p => { p.hidden = true; });
        const targetPanel = document.getElementById('siTab-' + tab);
        if (targetPanel) targetPanel.hidden = false;
        section.querySelectorAll('.si-tab-btn').forEach(b => {
            b.className = b.dataset.siTab === tab ? 'btn-primary si-tab-btn' : 'btn-secondary si-tab-btn';
        });
    };

    section.querySelectorAll('.si-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.siTab));
    });

    document.getElementById('siSettingsToggleBtn')?.addEventListener('click', (e) => {
        const panel = document.getElementById('siSettingsPanel');
        if (!panel) return;
        panel.hidden = !panel.hidden;
        e.currentTarget.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true');
    });

    document.getElementById('siMoreFiltersBtn')?.addEventListener('click', (e) => {
        const panel = document.getElementById('siMoreFiltersPanel');
        if (!panel) return;
        panel.hidden = !panel.hidden;
        e.currentTarget.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true');
    });

    document.getElementById('siKpiStrip')?.addEventListener('click', (e) => {
        const card = e.target.closest('.si-kpi-card');
        if (!card) return;
        const f = card.dataset.kpiFilter;
        const statusSel = document.getElementById('siStatusFilter');
        const onlyChk = document.getElementById('siOnlyUnderperforming');
        if (f === 'route') {
            switchTab('route');
            return;
        }
        switchTab('inbox');
        if (f === 'underperforming' && onlyChk) {
            onlyChk.checked = true;
            if (statusSel) statusSel.value = 'ALL';
        } else if (f === 'training' && statusSel) {
            statusSel.value = 'Acción formativa';
        } else if (f === 'validate' && statusSel) {
            statusSel.value = 'Validar con tienda';
        }
        renderAll();
    });

    ['siRegionFilter', 'siTrainerFilter', 'siChainFilter', 'siCutoffSelect', 'siStatusFilter', 'siChannelReviewFilter', 'siOnlyUnderperforming'].forEach(id => {
        document.getElementById(id)?.addEventListener('change', renderAll);
    });
    document.getElementById('siSearchInput')?.addEventListener('input', renderAll);

    document.getElementById('siExportInboxCsvBtn')?.addEventListener('click', () => {
        const { headers, rows } = buildStoresCsv(siState.lastFilteredRows);
        downloadCsvFile(`tiendas_revisar_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
    });

    document.getElementById('siExportRoutesCsvBtn')?.addEventListener('click', () => {
        const drafts = siState.lastRoutePlan?.drafts || [];
        if (drafts.length === 0) {
            if (window.showToast) window.showToast('Sin borradores', 'No hay rutas propuestas para exportar.');
            return;
        }
        const { headers, rows } = buildZoneRoutesCsv(drafts);
        downloadCsvFile(`rutas_por_zona_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
    });

    document.getElementById('siCopyRoutesSummaryBtn')?.addEventListener('click', async () => {
        const drafts = siState.lastRoutePlan?.drafts || [];
        if (drafts.length === 0) {
            if (window.showToast) window.showToast('Sin borradores', 'No hay rutas propuestas para copiar.');
            return;
        }
        const lines = drafts.map(d => `[${regionLabelEs(d.region || d.cluster)}] ${d.suggestedDate} · ${d.owner} · ${d.storeName} (${d.modality}, ${d.durationMin}m)`);
        try { await navigator.clipboard?.writeText(lines.join('\n')); } catch (_) {}
        if (window.showToast) window.showToast('Resumen copiado', `${drafts.length} paradas copiadas al portapapeles.`);
    });

    section.addEventListener('click', async e => {
        const expandBtn = e.target.closest('.si-expand-btn');
        if (expandBtn) {
            const code = expandBtn.dataset.code;
            if (code) {
                if (siState.expandedCodes.has(code)) siState.expandedCodes.delete(code);
                else siState.expandedCodes.add(code);
                renderAll();
            }
            return;
        }
        const exportZoneBtn = e.target.closest('.si-export-zone-btn');
        if (exportZoneBtn) {
            const zone = exportZoneBtn.dataset.zone || '';
            const zoneDrafts = (siState.lastRoutePlan?.drafts || []).filter(d => String(d.region || d.cluster || 'Sin zona').trim() === zone);
            const { headers, rows } = buildZoneRoutesCsv(zoneDrafts);
            downloadCsvFile(`ruta_${zone.toLowerCase().replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
            return;
        }
        const manageBtn = e.target.closest('.si-manage-btn');
        if (manageBtn) {
            const code = manageBtn.dataset.code;
            siState.selectedStoreCode = code;
            const modal = document.getElementById('siCaseModal');
            const existing = siState.cases.find(c => c.storeCode === code && c.gama === 'X18_SERIES') || {};
            const rowMatch = (siState.lastEvaluatedRows || []).find(r => r.storeCode === code) || {};
            const imp = rowMatch.impactSummary;
            const fmtCut = (c, lbl) => c ? `${lbl} (${c.label}): ${c.sellOut ?? 'N/D'}/${c.expectedTarget ?? 'N/D'} (${c.pct ?? 'N/D'}%)` : `${lbl}: N/D`;
            const impLine = imp && imp.baselineDate
                ? `\nImpacto desde ${imp.baselineDate} → ${fmtCut(imp.before, 'Antes')} · ${fmtCut(imp.day7, '+7d')} · ${fmtCut(imp.day14, '+14d')}. ${imp.attributionNote}`
                : '';
            document.getElementById('siCaseModalTitle').textContent = `Caso único: ${code} (X18_SERIES)`;
            document.getElementById('siCaseSignalInfo').textContent = `Estado actual: ${existing.status || 'Validar con tienda'}${impLine}`;
            document.getElementById('siCaseCheck').value = existing.contextCheck || 'pending';
            document.getElementById('siCaseAction').value = existing.actionTaken || '';
            const topicEl = document.getElementById('siCaseWorkedTopic');
            if (topicEl) topicEl.value = existing.workedTopic || '';
            document.getElementById('siCaseBehavior').value = existing.observableBehavior || '';
            const impEl = document.getElementById('siCaseBehaviorImproved');
            if (impEl) impEl.value = existing.behaviorImproved || 'pending';
            if (modal) { modal.hidden = false; modal.style.display = 'flex'; }
            return;
        }
        const routeBtn = e.target.closest('.si-route-btn');
        if (routeBtn) {
            const code = routeBtn.dataset.code;
            const rowMatch = (siState.lastEvaluatedRows || []).find(r => r.storeCode === code);
            if (rowMatch && (rowMatch.supportType === 'blocked' || rowMatch.status === 'Escalado stock')) {
                if (window.showToast) window.showToast('Bloqueada por stock', 'No se puede forzar visita física en una tienda con rotura de stock/exposición.');
                return;
            }
            if (code && !siState.forcedStoreCodes.includes(code)) {
                siState.forcedStoreCodes.push(code);
                renderAll();
            }
            switchTab('route');
            return;
        }
        const copyBtn = e.target.closest('.si-copy-brief-btn');
        if (copyBtn) {
            const brief = copyBtn.dataset.brief || '';
            try { await navigator.clipboard?.writeText(brief); } catch (_) {}
            if (window.showToast) window.showToast('Ficha privada copiada', 'Incluye Store Code, motivo y material (fuera de la URL).');
            return;
        }
        const eqBtn = e.target.closest('.si-eq-btn');
        if (eqBtn) {
            const idx = Number(eqBtn.dataset.idx);
            const item = siState.storeMap[idx];
            if (item) {
                const prevStatus = item.status;
                item.status = eqBtn.dataset.status;
                renderAll();
                if (siState.mode === 'private' && window.api?.saveStoreEquivalence) {
                    try {
                        const res = await window.api.saveStoreEquivalence(item);
                        if (!res || res.status !== 'success') {
                            throw new Error(res?.message || 'No se pudo guardar la equivalencia.');
                        }
                    } catch (err) {
                        item.status = prevStatus;
                        renderAll();
                        if (window.showToast) window.showToast('Error al guardar equivalencia', err?.message || 'Se revirtió el cambio local.');
                    }
                }
            }
        }
    });

    const closeCaseModal = () => {
        const modal = document.getElementById('siCaseModal');
        if (modal) { modal.hidden = true; modal.style.display = 'none'; }
    };
    document.getElementById('siCaseCloseBtn')?.addEventListener('click', closeCaseModal);

    const saveCaseUpdate = async (targetStatus) => {
        const code = siState.selectedStoreCode;
        if (!code) return;
        const contextCheck = document.getElementById('siCaseCheck').value;
        const actionTaken = document.getElementById('siCaseAction').value.trim();
        const workedTopic = document.getElementById('siCaseWorkedTopic')?.value?.trim() || '';
        const observableBehavior = document.getElementById('siCaseBehavior').value.trim();
        const behaviorImproved = document.getElementById('siCaseBehaviorImproved')?.value || 'pending';
        const computedStatus = targetStatus === 'Cerrado'
            ? 'Cerrado'
            : (contextCheck === 'stock_issue' ? 'Escalado stock' : (contextCheck === 'training_confirmed' ? 'Acción formativa' : 'En seguimiento'));
        let nextCases;
        try {
            nextCases = engine.upsertInsightCase(siState.cases, {
                storeCode: code,
                gama: 'X18_SERIES',
                status: computedStatus,
                contextCheck,
                actionTaken,
                workedTopic,
                behaviorImproved,
                observableBehavior
            });
        } catch (err) {
            if (err?.message === 'OBSERVABLE_BEHAVIOR_REQUIRED_TO_CLOSE') {
                if (window.showToast) window.showToast('Revisita requerida', 'Para cerrar un caso registra una conducta observable (ej: el equipo hace la demo sin ayuda).');
            } else if (window.showToast) {
                window.showToast('Error de validación', err?.message || 'No se pudo actualizar el caso.');
            }
            return;
        }
        const prevCases = siState.cases;
        siState.cases = nextCases;
        try {
            if (siState.mode === 'private' && window.api?.upsertInsightCase) {
                const res = await window.api.upsertInsightCase({ storeCode: code, gama: 'X18_SERIES', status: computedStatus, contextCheck, actionTaken, workedTopic, behaviorImproved, observableBehavior });
                if (!res || res.status !== 'success') {
                    throw new Error(res?.message || 'No se pudo guardar el caso en el servidor.');
                }
            }
            closeCaseModal();
            renderAll();
        } catch (err) {
            siState.cases = prevCases;
            renderAll();
            if (window.showToast) window.showToast('Error al guardar caso', err?.message || 'No se pudo guardar el caso en el servidor.');
        }
    };
    document.getElementById('siCaseSaveFollowBtn')?.addEventListener('click', () => saveCaseUpdate('En seguimiento'));
    document.getElementById('siCaseCloseCaseBtn')?.addEventListener('click', () => saveCaseUpdate('Cerrado'));

    document.getElementById('siCsvUpload')?.addEventListener('change', async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            const rows = engine.parseSalesCsv(text);
            const baseSnapshots = siState.mode === 'private' ? siState.snapshots : [];
            const batch = engine.importSalesBatch({ snapshots: baseSnapshots }, { sourceSheet: file.name, rows });
            if (batch.status === 'ok') {
                if (siState.mode === 'synthetic') {
                    siState.storeMap = [];
                    siState.cases = [];
                    siState.completedReports = [];
                    siState.calendarEvents = [];
                    siState.blockedDays = {};
                    siState.agendaConnected = false;
                }
                siState.mode = 'private';
                siState.isOfflineCache = false;
                siState.snapshots = batch.snapshots;
                siState.lastAudit = batch.audit;
                populateRegionOptions(siState.snapshots);
                renderAll();
                if (window.showToast) window.showToast('CSV importado en memoria', `Insertados: ${batch.audit.inserted}, actualizados: ${batch.audit.updated}.`);
            }
        } catch (err) {
            if (window.showToast) window.showToast('Error CSV', 'El archivo no cumple el esquema esperado; se mantiene el último corte válido.');
        }
    });

    const loadSyntheticDemo = async () => {
        const demo = buildDemoSeed();
        siState.mode = 'synthetic';
        siState.isOfflineCache = false;
        siState.errorMessage = '';
        siState.agendaConnected = true;
        siState.storeMap = demo.storeMap;
        siState.cases = demo.cases;
        siState.completedReports = demo.completedReports;
        siState.calendarEvents = demo.calendarEvents;
        siState.blockedDays = demo.blockedDays;
        try {
            const res = await fetch('./data/store_insight_pilot_synthetic.csv', { cache: 'no-store' });
            if (res.ok) {
                const csv = await res.text();
                const batch = engine.importSalesBatch({ snapshots: [] }, { sourceSheet: 'DEMO_SYNTHETIC', rows: engine.parseSalesCsv(csv) });
                siState.snapshots = batch.snapshots;
                siState.lastAudit = batch.audit;
                populateRegionOptions(siState.snapshots);
            }
        } catch (_) {}
        renderAll();
    };

    const loadPrivateState = async (showErrors = true, forceRefresh = false) => {
        siState.mode = 'loading';
        siState.errorMessage = '';
        renderAll();
        try {
            if (!window.api?.getStoreInsightState) {
                throw new Error('Cliente API no disponible.');
            }
            const remote = await window.api.getStoreInsightState(forceRefresh ? { refresh: true } : {});
            const metaEl = document.getElementById('siSyncMeta');
            if (metaEl && remote?.lastSyncMeta) {
                metaEl.textContent = `Último corte: W${remote.lastSyncMeta.week} (${remote.lastSyncMeta.daysReported ?? 'sin confirmar'} días) · Auto viernes 08:30`;
            } else if (metaEl && remote?.sourceConfigured) {
                metaEl.textContent = 'Conectado automáticamente · sync cada viernes 08:30';
            }
            if (remote && remote.status === 'success' && Array.isArray(remote.snapshots) && remote.snapshots.length > 0) {
                applyPrivatePayload(remote);
                renderAll();
                return;
            }
            siState.mode = 'error';
            siState.errorMessage = remote?.syncError || remote?.message || 'El backend devolvió 0 filas de ventas. Comprueba permisos del Google Sheet semanal o que esté guardado en formato Google Sheets.';
        } catch (err) {
            siState.mode = 'error';
            siState.errorMessage = showErrors ? (err.message || 'Error al consultar datos reales.') : 'Error de conexión.';
        }
        renderAll();
    };

    document.getElementById('siToggleDemoBtn')?.addEventListener('click', () => {
        if (siState.mode !== 'synthetic') {
            loadSyntheticDemo();
        } else if (privateSnapshotCache) {
            applyPrivatePayload(privateSnapshotCache);
            renderAll();
        } else {
            loadPrivateState(true, true);
        }
    });

    document.getElementById('siFridayPrepBtn')?.addEventListener('click', () => {
        const cutoffSel = document.getElementById('siCutoffSelect');
        if (cutoffSel) cutoffSel.value = 'FRI';
        renderAll();
        switchTab('route');
    });

    const triggerSheetSync = async (sheetUrl = '') => {
        const btn = document.getElementById('siSyncSheetBtn');
        const urlBtn = document.getElementById('siSyncSheetUrlBtn');
        const urlInput = document.getElementById('siGoogleSheetUrl');
        const metaEl = document.getElementById('siSyncMeta');
        if (btn) { btn.disabled = true; btn.textContent = 'Sincronizando…'; }
        if (urlBtn) { urlBtn.disabled = true; }
        try {
            const res = await window.api.syncSalesFromGoogleSheet({ sheetUrl, saveAsDefault: true });
            if (res && res.status === 'success') {
                const remote = await window.api.getStoreInsightState({ refresh: true });
                if (remote && remote.status === 'success') {
                    applyPrivatePayload(remote, res.audit || null);
                }
                if (metaEl && res.meta) {
                    metaEl.textContent = `W${res.meta.week} (${res.meta.daysReported ?? 'sin confirmar'} días) · ${res.meta.rowsImported} filas`;
                }
                if (urlInput) urlInput.value = '';
                renderAll();
                if (window.showToast) window.showToast('Google Sheet sincronizado', `Corte W${res.meta?.week || ''} actualizado sin duplicados.`);
            } else {
                const errMsg = res?.message || 'Se mantiene el último corte válido.';
                if (siState.snapshots.length === 0) {
                    siState.mode = 'error';
                    siState.errorMessage = errMsg;
                    renderAll();
                }
                if (window.showToast) window.showToast('Error al sincronizar', errMsg);
            }
        } catch (err) {
            const errMsg = err?.message || 'No se pudo sincronizar el Google Sheet.';
            if (siState.snapshots.length === 0) {
                siState.mode = 'error';
                siState.errorMessage = errMsg;
                renderAll();
            }
            if (window.showToast) window.showToast('Error de conexión', errMsg);
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Sincronizar'; }
            if (urlBtn) { urlBtn.disabled = false; }
        }
    };

    document.getElementById('siSyncSheetBtn')?.addEventListener('click', () => triggerSheetSync(''));
    document.getElementById('siSyncSheetUrlBtn')?.addEventListener('click', () => {
        const sheetUrl = (document.getElementById('siGoogleSheetUrl')?.value || '').trim();
        triggerSheetSync(sheetUrl);
    });

    loadPrivateState(true);
}

window.renderStores = renderStores;
window.initStoreInsightPanel = initStoreInsightPanel;
