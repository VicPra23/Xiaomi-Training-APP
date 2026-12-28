window.adminAction = {
    updateStatus: async (id, status, button) => {
        if(!confirm(`¿Deseas ${status.toLowerCase()} esta solicitud?`)) return;
        const btn = button; if (!btn) return; btn.disabled = true; btn.innerText = '...';
        try {
            const res = await sendPost('updateRequest', { id, status });
            if(res && res.status === 'success') { if(window.refreshVacationsData) window.refreshVacationsData(); }
            else showToast('Error', (res && res.message) || 'No se pudo actualizar', '#vacations');
        } catch(e) {
            console.error(e);
            showToast('Error de conexión', e.message || 'No se pudo actualizar la solicitud.', '#vacations');
        }
        btn.disabled = false; btn.innerText = status === 'Aprobado' ? 'Ok' : 'No';
    },
    modifyExtra: async (user, delta) => {
        const el = document.getElementById(`extra-${user}`); if (!el) return;
        let current = parseFloat(el.innerText) || 0;
        if (current <= 0 && delta < 0) return;
        el.innerText = current + delta; // Optimistic
        try {
            const res = await sendPost('modifyExtra', { user: user, delta: delta });
            if (res && res.status === 'success') {
                if (window.refreshVacationsData) window.refreshVacationsData();
            } else {
                el.innerText = current;
                showToast('Error', (res && res.message) || 'No se pudo actualizar el saldo extra.', '#vacations');
            }
        } catch(e) {
            console.error(e);
            el.innerText = current;
            showToast('Error de conexión', e.message || 'No se pudo actualizar el saldo extra.', '#vacations');
        }
    },
    modifyBase: async (user, delta) => {
        const el = document.getElementById(`base-${user}`); if (!el) return;
        let current = parseFloat(el.innerText) || 0;
        if (current <= 0 && delta < 0) return;
        el.innerText = current + delta; // Optimistic
        try {
            const res = await sendPost('modifyBase', { user: user, delta: delta });
            if (res && res.status === 'success') {
                if (window.refreshVacationsData) window.refreshVacationsData();
            } else {
                el.innerText = current;
                showToast('Error', (res && res.message) || 'No se pudo actualizar el saldo base.', '#vacations');
            }
        } catch(e) {
            console.error(e);
            el.innerText = current;
            showToast('Error de conexión', e.message || 'No se pudo actualizar el saldo base.', '#vacations');
        }
    },
    processSelection: async (opAction, user, dates, button) => {
        if (!dates || dates.length === 0) return;
        const btn = button || null;
        const oldHtml = btn ? btn.innerHTML : '';
        if (btn) { btn.disabled = true; btn.innerText = '...'; }
        try {
            const res = await sendPost('adminProcessSelection', { opAction, user, dates });
            if (res && res.status === 'success') {
                showToast("✅ ¡Hecho!", "Calendario actualizado", "#vacations");
                if(window.refreshVacationsData) window.refreshVacationsData();
            } else { showToast("Error", (res && res.message) || "No se pudo actualizar el calendario.", "#vacations"); }
        } catch(e) {
            console.error(e);
            showToast("Error de conexión", e.message || "No se pudo procesar la selección.", "#vacations");
        }
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = oldHtml;
            if (typeof lucide !== 'undefined') lucide.createIcons();
        }
    }
};

function renderVacations(container) {
    const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const sessionData = getSessionData();
    const currentUser = sessionData ? sessionData.user : 'Desconocido';
    const isAdmin = sessionData && sessionData.role && (sessionData.role.toLowerCase() === 'admin');
    
    let targetUser = currentUser;
    let allTrainers = [];
    let holidayDates = [];
    let adminData = null;
    let vacationStats = { baseTotal: 23, extraTotal: 0, usedBase: 0, usedExtra: 0, pendingBase: 0, pendingExtra: 0, history: [] };
    let selection = { start: null, end: null };
    const monthNames = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

    window.refreshVacationsData = () => { selection = {start:null,end:null}; loadData(); setTimeout(() => { location.reload(); }, 1000); };

    function updateLegend(otherUsersColors = {}, userPositionMap = {}) {
        const legendEl = document.getElementById('vacaLegend');
        if (!legendEl) return;
        let legendHTML = `
            <div class="legend-item"><div class="legend-box lb-a"></div> Vac</div>
            <div class="legend-item"><div class="legend-box lb-p"></div> Sol</div>
            <div class="legend-item"><div class="legend-box lb-e"></div> Ext</div>
            <div class="legend-item"><div class="legend-box lb-s"></div> Sel</div>
        `;
        Object.entries(otherUsersColors).forEach(([user, color]) => {
            const position = userPositionMap[user.toLowerCase()] || user;
            legendHTML += `<div class="legend-item" title="Vacaciones aprobadas de ${esc(user)}"><div class="legend-box" style="background:${color.bg}; border:1px solid ${color.border};"></div> ${esc(position)}</div>`;
        });
        legendEl.innerHTML = legendHTML;
    }

    const html = `
        <div class="vaca-module fade-in">
            <header class="vaca-header">
                <span class="page-eyebrow">Disponibilidad del equipo</span>
                <h2><i data-lucide="umbrella"></i>Vacaciones</h2>
                <p>Consulta tu saldo, selecciona las fechas y envía la solicitud.</p>
            </header>

            <section class="stats-grid vacation-balance-strip" aria-label="Resumen de vacaciones">
                <div class="stat-card">
                    <div class="stat-badge"><i data-lucide="calendar-check"></i><span>Disponibles</span></div>
                    <div class="stat-content">
                        <h2 id="statBase">--</h2>
                    </div>
                </div>
                <div class="stat-card">
                    <div class="stat-badge sb-blue"><i data-lucide="award"></i><span>Extras</span></div>
                    <div class="stat-content">
                        <h2 id="statExtra">--</h2>
                    </div>
                </div>
                <div class="stat-card">
                    <div class="stat-badge sb-amber"><i data-lucide="clock"></i><span>Pendientes</span></div>
                    <div class="stat-content">
                        <h2 id="statPending">--</h2>
                    </div>
                </div>
                <div class="stat-card">
                    <div class="stat-badge sb-green"><i data-lucide="check-circle"></i><span>Aprobadas</span></div>
                    <div class="stat-content">
                        <h2 id="statAccepted">--</h2>
                    </div>
                </div>
                <div class="stat-card">
                    <div class="stat-badge sb-purple"><i data-lucide="star"></i><span>Ex. Aprob.</span></div>
                    <div class="stat-content">
                        <h2 id="statExtraAcc">--</h2>
                    </div>
                </div>
            </section>

            <div id="adminGlobalPanel" class="admin-panel" style="display: none; background: var(--bg-card); border: 1px solid var(--border-main); border-radius: 32px; box-shadow: var(--shadow-lg); margin-bottom: 3rem; overflow: hidden;">
                <h4 id="adminTitle" style="padding: 2rem; margin:0; color: var(--text-main); display: flex; align-items: center; gap: 12px; border-bottom: 1px solid var(--border-main); font-size: 1.1rem;"><i data-lucide="inbox" style="color: var(--xiaomi-orange);"></i> Peticiones del equipo</h4>
                <div style="overflow-x: auto;">
                    <table class="admin-table">
                        <thead style="background: var(--bg-main);">
                            <tr>
                                <th style="padding:12px; color:var(--text-muted);">Usuario</th>
                                <th style="padding:12px; color:var(--text-muted);">Tipo</th>
                                <th style="padding:12px; text-align:center; color:var(--text-muted);">Días</th>
                                <th style="padding:12px; text-align:center; color:var(--text-muted);">Acciones</th>
                            </tr>
                        </thead>
                        <tbody id="globalPendingTable"></tbody>
                    </table>
                </div>
            </div>

            <div class="main-layout">
                <div class="sidebar-left">
                    <div id="adminUsersPanel" class="sidebar-panel" style="display: none; border-top: 4px solid var(--xiaomi-orange);">
                        <h5 style="margin-bottom: 1rem; display: flex; align-items: center; gap: 8px;"><i data-lucide="users" style="width:16px;"></i> Gestión de Usuarios</h5>
                        <div id="adminUserTableContainer"></div>
                    </div>

                    <div class="sidebar-panel">
                        <h5 style="margin-bottom: 1rem; display: flex; align-items: center; gap: 8px;"><i data-lucide="history" style="width:16px;"></i> Historial de Solicitudes</h5>
                        <div id="myHistory" style="font-size: 0.85rem;">Cargando...</div>
                    </div>
                </div>

                <div class="calendar-wrapper">
                    <div class="calendar-header" style="flex-wrap:wrap; gap:15px;">
                        <div id="calendarTitleContainer" style="display:flex; align-items:center; gap:10px;">
                            <div class="calendar-title" id="vSedeTitle" style="margin:0;">Cargando...</div>
                            <div id="userSelectorContainer"></div>
                        </div>
                        <div class="legend" id="vacaLegend">
                            <div class="legend-item"><div class="legend-box lb-a"></div> Vac</div>
                            <div class="legend-item"><div class="legend-box lb-p"></div> Sol</div>
                            <div class="legend-item"><div class="legend-box lb-e"></div> Ext</div>
                            <div class="legend-item"><div class="legend-box lb-s"></div> Sel</div>
                        </div>
                    </div>
                    <div id="yearGrid" class="year-grid"></div>
                </div>

                <div class="sidebar-right">
                    <div class="sidebar-panel" style="position: sticky; top: 100px;" id="requestPanel">
                        <div id="userRequestUI">
                            <h4 style="margin-bottom: 1.2rem; padding-bottom: 10px; border-bottom: 2px solid #edf2f7;">Solicitar Días</h4>
                            <div class="radio-group" id="t-group">
                                <label class="radio-label">
                                    <input type="radio" name="vSelector" value="Vacaciones" checked> <span><i data-lucide="sun" style="width:14px; vertical-align:middle;"></i> Vacaciones</span>
                                </label>
                                <label class="radio-label">
                                    <input type="radio" name="vSelector" value="Dias Extras"> <span><i data-lucide="star" style="width:14px; vertical-align:middle;"></i> Días extras</span>
                                </label>
                            </div>
                            <div id="r-summary" style="background: var(--xiaomi-orange-light); border-radius: var(--border-radius-sm); padding: 15px; margin-bottom: 1.5rem; text-align: center;">
                                <div id="c-text" style="color: var(--graphite-light); font-weight: 700; font-size: 0.95rem;">Clic inicio... clic fin</div>
                                <div id="s-text" style="font-size: 0.8rem; color: var(--graphite-medium); margin-top: 5px;">Selecciona en el calendario</div>
                            </div>
                            <button id="btnSub" class="btn-primary" style="width:100%; height:50px; border-radius: 12px; font-size:1.05rem;" disabled>Enviar Petición</button>
                        </div>

                        <div id="adminRequestUI" style="display:none;">
                            <h4 style="margin-bottom: 1.2rem; padding-bottom: 10px; border-bottom: 2px solid var(--xiaomi-orange); color:var(--text-main); display: flex; align-items: center; gap: 10px;"><i data-lucide="shield-check"></i> Validar Selección</h4>
                            <div id="admin-summary" style="background: var(--xiaomi-orange-light); border-radius: 12px; padding: 15px; margin-bottom: 1.5rem; text-align: center;">
                                <div id="admin-c-text" style="color: var(--xiaomi-orange); font-weight: 700; font-size: 0.9rem;">Selecciona días...</div>
                                <div id="admin-s-text" style="font-size: 0.75rem; color: var(--text-medium); margin-top: 5px;">Gestionando a <b id="targetLabel"></b></div>
                            </div>
                            <div style="display:flex; flex-direction:column; gap:10px;">
                                <button id="btnAdminVac" class="btn-primary" style="background:#10b981;" disabled><i data-lucide="check-circle"></i> Validar Vacaciones</button>
                                <button id="btnAdminExt" class="btn-primary" style="background:#3b82f6;" disabled><i data-lucide="star"></i> Validar Días Extras</button>
                                <button id="btnAdminDel" class="btn-primary" style="background:#ef4444;" disabled><i data-lucide="trash-2"></i> Eliminar Selección</button>
                                <hr style="margin:5px 0; border:none; border-top:1px solid var(--border-main);">
                                <button class="btn-secondary" style="width:100%; font-size:0.75rem;" onclick="location.reload()">Volver a mi vista</button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;

    container.innerHTML = html;
    container.onclick = event => {
        const button = event.target.closest('[data-vac-action]');
        if (!button || !container.contains(button) || button.disabled) return;
        const action = button.dataset.vacAction;
        if (action === 'updateStatus') window.adminAction.updateStatus(button.dataset.requestId, button.dataset.status, button);
        else if (action === 'modifyBase' || action === 'modifyExtra') window.adminAction[action](button.dataset.user, Number(button.dataset.delta));
    };
    
    // Listeners para cambio de tipo de día (Vacaciones / Extras)
    document.querySelectorAll('input[name="vSelector"]').forEach(input => {
        input.addEventListener('change', updateSummary);
    });

    loadData();

    function computeConsumedDays(items, targetType, userHolidays = [], sharedSeenSet = null) {
        const seenDates = sharedSeenSet || new Set();
        const holidaySet = new Set(userHolidays || []);
        let totalConsumed = 0;
        const filtered = (items || []).filter(h =>
            h.status !== 'Rechazado' &&
            (targetType === 'Vacaciones' ? h.type === 'Vacaciones' : h.type !== 'Vacaciones')
        );
        filtered.forEach(h => {
            const rangeStr = String(h.fechas || '');
            const storedCount = parseFloat(h.count) || 0;
            const matches = rangeStr.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/g);
            if (matches) {
                const parseLocal = (s) => {
                    const p = s.split("/");
                    let y = parseInt(p[2], 10); if (y < 100) y += 2000;
                    return new Date(y, parseInt(p[1], 10) - 1, parseInt(p[0], 10));
                };
                const isRangeLabel = /\bal\b/i.test(rangeStr) && !/^D[ií]as:/i.test(rangeStr.trim());
                let newUniqueInRow = 0;
                if (isRangeLabel && matches.length > 1) {
                    const start = parseLocal(matches[0]);
                    const end = parseLocal(matches[matches.length - 1]);
                    let cur = new Date(start);
                    while (cur <= end) {
                        const iso = cur.getFullYear() + "-" + String(cur.getMonth() + 1).padStart(2, '0') + "-" + String(cur.getDate()).padStart(2, '0');
                        if (cur.getDay() !== 0 && cur.getDay() !== 6 && !holidaySet.has(iso)) {
                            if (!seenDates.has(iso)) {
                                seenDates.add(iso);
                                newUniqueInRow++;
                            }
                        }
                        cur.setDate(cur.getDate() + 1);
                    }
                } else {
                    matches.forEach(mStr => {
                        const cur = parseLocal(mStr);
                        const iso = cur.getFullYear() + "-" + String(cur.getMonth() + 1).padStart(2, '0') + "-" + String(cur.getDate()).padStart(2, '0');
                        if (cur.getDay() !== 0 && cur.getDay() !== 6 && !holidaySet.has(iso)) {
                            if (!seenDates.has(iso)) {
                                seenDates.add(iso);
                                newUniqueInRow++;
                            }
                        }
                    });
                }
                // Si storedCount es menor que newUniqueInRow (porque el rango incluye algún festivo de la sede
                // del usuario ya descontado al crear la solicitud, o días sueltos del mismo mes), respetamos storedCount.
                totalConsumed += (storedCount > 0 ? Math.min(storedCount, newUniqueInRow) : newUniqueInRow);
            } else if (storedCount > 0) {
                totalConsumed += storedCount;
            }
        });
        return totalConsumed;
    }

    function renderLoadError(msg) {
        const sedeTitle = document.getElementById('vSedeTitle');
        if (sedeTitle) sedeTitle.innerText = 'Error al cargar';
        const histEl = document.getElementById('myHistory');
        if (histEl) {
            histEl.innerHTML = `<div style="padding:12px; border-radius:10px; border:1px solid #ef4444; background:rgba(239,68,68,0.08); color:var(--text-main);">
                <div style="font-weight:700; margin-bottom:6px;">No se pudieron cargar tus vacaciones</div>
                <div style="font-size:0.8rem; color:var(--text-muted); margin-bottom:10px;">${esc(msg || 'Error de conexión con el servidor.')}</div>
                <button type="button" id="vacRetryBtn" class="btn-primary" style="font-size:0.8rem; padding:6px 12px;">Reintentar</button>
            </div>`;
            document.getElementById('vacRetryBtn')?.addEventListener('click', () => loadData());
        }
        showToast("Error de carga", msg || "No se pudo sincronizar con el servidor.");
    }

    async function loadData() {
        try {
            const [uRes, aRes] = await Promise.all([
                api.getVacationData(targetUser),
                isAdmin ? api.getAdminData() : Promise.resolve({ status: 'skip' })
            ]);

            if (uRes?.status === 'stale' || aRes?.status === 'stale') return;
            if (uRes && uRes.status === 'success') {
                holidayDates = uRes.festivos || [];
            }

            let userColorMap = {};
            let userPositionMap = {};
            if (isAdmin && aRes && aRes.status === 'success') { 
                adminData = aRes; 
                if (adminData.allUsers) {
                    const allActiveReqs = [
                        ...(adminData.approvedRequests || []),
                        ...(adminData.pendingRequests || [])
                    ];
                    const hasReqsArrays = Array.isArray(adminData.approvedRequests) || Array.isArray(adminData.pendingRequests);

                    adminData.allUsers.forEach(u => {
                        const uNorm = String(u.user || '').trim().toLowerCase();
                        userPositionMap[uNorm] = u.user;

                        if (hasReqsArrays) {
                            const userReqs = allActiveReqs.filter(r => String(r.user || '').trim().toLowerCase() === uNorm);
                            const uHolidays = (adminData.festivosByUser && adminData.festivosByUser[uNorm])
                                ? adminData.festivosByUser[uNorm]
                                : (uNorm === targetUser.toLowerCase() ? holidayDates : []);
                            const usedB = computeConsumedDays(userReqs, 'Vacaciones', uHolidays);
                            const usedE = computeConsumedDays(userReqs, 'Extra', uHolidays);
                            const bTot = parseFloat(u.baseTotal) || 23;
                            const eTot = parseFloat(u.extraTotal) || 0;
                            u.baseAvail = Math.max(0, bTot - usedB);
                            u.extraAvail = Math.max(0, eTot - usedE);
                        } else {
                            u.baseAvail = Math.max(0, parseFloat(u.baseAvail) || 0);
                            u.extraAvail = Math.max(0, parseFloat(u.extraAvail) || 0);
                        }
                    });
                }
                if (adminData.approvedRequests) {
                    const warmColors = [
                        { bg: '#fee2e2', text: '#b91c1c', border: '#fca5a5' }, // Rojo Vivo
                        { bg: '#ffedd5', text: '#c2410c', border: '#fdba74' }, // Naranja
                        { bg: '#fef3c7', text: '#b45309', border: '#fcd34d' }, // Ambar
                        { bg: '#fae8ff', text: '#a21caf', border: '#f0abfc' }, // Fucsia
                        { bg: '#f3e8ff', text: '#7e22ce', border: '#d8b4fe' }, // Morado
                        { bg: '#ffe4e6', text: '#be123c', border: '#fda4af' }, // Rosa Fuerte
                        { bg: '#fcebe6', text: '#b33c00', border: '#f7c3b3' }, // Teja/Terracota
                        { bg: '#fae6fa', text: '#990099', border: '#f0b3f0' }  // Magenta Oscuro
                    ];
                    
                    // Ordenamos a los usuarios alfabéticamente para que el color de cada uno sea fijo siempre
                    const sortedUsers = [...adminData.allUsers]
                        .map(u => u.user.toString().trim().toLowerCase())
                        .sort((a,b) => a.localeCompare(b));
                    
                    sortedUsers.forEach((u, i) => {
                        userColorMap[u] = warmColors[i % warmColors.length];
                    });
                } else {
                    // Si el usuario no ha vuelto a desplegar, alertamos amigablemente
                    showToast("ℹ️ Aviso Backend", "Recuerda volver a desplegar tu script de Google Apps Script para activar la visualización del calendario del admin.", "#vacations");
                }
                
                // Pasamos al legend solo los colores de los demas usuarios (el nuestro usa los estilos base)
                let legendColorMap = { ...userColorMap };
                delete legendColorMap[targetUser.toLowerCase()];
                updateLegend(legendColorMap, userPositionMap);
                renderAdminUI(); 
                
                // Mover aquí la población del selector para asegurar que adminData existe
                if (!document.getElementById('userSelect')) {
                    allTrainers = adminData.allUsers;
                    renderUserSelector();
                }

                const rUI = document.getElementById('adminRequestUI'); if(rUI) rUI.style.display = 'block';
                const uUI = document.getElementById('userRequestUI'); if(uUI) uUI.style.display = 'none';
                const tLB = document.getElementById('targetLabel'); if(tLB) tLB.innerText = targetUser;
            } else {
                updateLegend({}, {});
            }

            if (uRes && uRes.status === 'success') {
                holidayDates = uRes.festivos || [];
                const sedeTitle = document.getElementById('vSedeTitle');
                if (sedeTitle) sedeTitle.innerText = "Calendario de";
                
                const hist = (uRes.history || []).filter(h => h.user.toLowerCase() === targetUser.toLowerCase());
                
                const seenBaseDates = new Set();
                const seenExtraDates = new Set();
                const approvedHist = hist.filter(h => h.status === 'Aprobado');
                const pendingHist = hist.filter(h => h.status === 'Pendiente');

                const uB_A = computeConsumedDays(approvedHist, 'Vacaciones', holidayDates, seenBaseDates);
                const uE_A = computeConsumedDays(approvedHist, 'Extra', holidayDates, seenExtraDates);
                const pB = computeConsumedDays(pendingHist, 'Vacaciones', holidayDates, seenBaseDates);
                const pE = computeConsumedDays(pendingHist, 'Extra', holidayDates, seenExtraDates);

                vacationStats = { 
                    baseTotal: (uRes.stats && uRes.stats.baseTotal) || 23, 
                    extraTotal: (uRes.stats && uRes.stats.extraTotal) || 0, 
                    usedBase: uB_A, 
                    usedExtra: uE_A,
                    pendingBase: pB, 
                    pendingExtra: pE,
                    history: hist
                };
                updateStatsUI();
                renderHistory(hist);
                buildCalendar(userColorMap);
                updateSummary();
            } else {
                renderLoadError(uRes?.message || "No se pudo cargar el historial de vacaciones.");
            }
        } catch (e) { 
            console.error("Shielding error in loadData:", e); 
            renderLoadError(e?.message || "No se pudo sincronizar con el servidor.");
        }
    }

    function renderUserSelector() {
        const cont = document.getElementById('userSelectorContainer'); if(!cont) return;
        cont.innerHTML = `<select id="userSelect" class="form-control" style="font-weight:bold; color:var(--xiaomi-orange); border-color:var(--xiaomi-orange); padding:2px 10px;">
            ${allTrainers.map(u => `<option value="${esc(u.user)}" ${u.user === targetUser ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}
        </select>`;
        document.getElementById('userSelect').onchange = (e) => {
            targetUser = e.target.value;
            selection = {start:null,end:null};
            loadData();
        };
    }

    function updateStatsUI() {
        const sB = document.getElementById('statBase'); if(!sB) return;
        const sE = document.getElementById('statExtra'); if(!sE) return;
        const sEA = document.getElementById('statExtraAcc'); if(!sEA) return;
        const sP = document.getElementById('statPending'); if(!sP) return;
        const sA = document.getElementById('statAccepted'); if(!sA) return;

        const availBase = Math.max(0, vacationStats.baseTotal - (vacationStats.usedBase + vacationStats.pendingBase));
        const availExtra = Math.max(0, vacationStats.extraTotal - (vacationStats.usedExtra + vacationStats.pendingExtra));

        sB.innerText = availBase;
        sE.innerText = availExtra;
        sEA.innerText = Math.round(vacationStats.usedExtra);
        sP.innerText = Math.round(vacationStats.pendingBase + vacationStats.pendingExtra);
        sA.innerText = Math.round(vacationStats.usedBase);

        const adminBaseEl = document.getElementById(`base-${targetUser}`);
        if (adminBaseEl) adminBaseEl.innerText = availBase;
        const adminExtraEl = document.getElementById(`extra-${targetUser}`);
        if (adminExtraEl) adminExtraEl.innerText = availExtra;
    }

    function buildCalendar(colorMap) {
        const grid = document.getElementById('yearGrid'); if (!grid) return;
        grid.innerHTML = "";
        const now = new Date();
        const periodStartYear = now.getMonth() >= 1 ? now.getFullYear() : now.getFullYear() - 1;
        let start = new Date(periodStartYear, 1, 1);
        for(let i=0; i<12; i++) {
            const mDate = new Date(start.getFullYear(), start.getMonth() + i, 1);
            grid.appendChild(createMonthCard(mDate.getFullYear(), mDate.getMonth(), colorMap));
        }
    }

    function createMonthCard(y, m, colorMap) {
        const card = document.createElement('div'); card.className = "month-card";
        const title = document.createElement('div'); title.className = "month-title";
        title.innerText = monthNames[m] + " " + y;
        card.appendChild(title);

        const dGrid = document.createElement('div'); dGrid.className = "days-grid";
        ["L","M","M","J","V","S","D"].forEach(d => {
            const h = document.createElement('div'); h.className = "day-head"; h.innerText = d; dGrid.appendChild(h);
        });

        const first = new Date(y, m, 1);
        const last = new Date(y, m + 1, 0);
        let offset = first.getDay() === 0 ? 6 : first.getDay() - 1;
        for(let i=0; i<offset; i++) { const e = document.createElement('div'); e.className = "day-cell empty"; dGrid.appendChild(e); }
        
        for(let d=1; d<=last.getDate(); d++) {
            const date = new Date(y, m, d);
            const iso = y + "-" + String(m+1).padStart(2,'0') + "-" + String(d).padStart(2,'0');
            const cell = document.createElement('div');
            cell.className = "day-cell"; cell.innerText = d; cell.dataset.date = iso;
            
            const today = new Date();
            const todayIso = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2,'0') + "-" + String(today.getDate()).padStart(2,'0');
            
            if (iso <= todayIso) {
                cell.classList.add("day-past");
            } else {
                if(date.getDay() === 0 || date.getDay() === 6) cell.classList.add("day-wknd", "day-blocked");
                if(holidayDates.includes(iso)) cell.classList.add("day-holiday", "day-blocked");
            }
            
            // Pintar solo si es día laborable
            const isWorkingDay = (date.getDay() !== 0 && date.getDay() !== 6 && !holidayDates.includes(iso));
            
            vacationStats.history.forEach(h => {
                if (h.status !== 'Rechazado' && isInHistoryRange(date, h.fechas)) {
                   cell.classList.add('day-blocked');
                   if (isWorkingDay) {
                       if(h.status === 'Aprobado') cell.classList.add(h.type === 'Vacaciones' ? 'day-approved' : 'day-extra-ap');
                       else if(h.status === 'Pendiente') cell.classList.add('day-pending');
                   }
                }
            });

            // Pintar las vacaciones de otros usuarios aprobadas si somos Admin
            if (isAdmin && typeof adminData !== 'undefined' && adminData && adminData.approvedRequests && colorMap) {
                const otherApproved = adminData.approvedRequests.filter(r => 
                    r.user && r.user.toString().trim().toLowerCase() !== targetUser.toLowerCase() && isInHistoryRange(date, r.fechas)
                );
                if (otherApproved.length > 0) {
                    const uniqueUsers = Array.from(new Set(otherApproved.map(r => r.user.toString().trim())));
                    
                    let existingTitle = cell.title ? cell.title + " | " : "";
                    cell.title = existingTitle + `Otras vacaciones: ${uniqueUsers.join(', ')}`;

                    if (!cell.classList.contains('day-approved') && !cell.classList.contains('day-extra-ap') && !cell.classList.contains('day-pending')) {
                        const colors = uniqueUsers.map(u => colorMap[u.toLowerCase()]).filter(Boolean);
                        
                        if (colors.length === 1) {
                            cell.style.background = colors[0].bg;
                            cell.style.color = colors[0].text;
                            cell.style.border = `1px solid ${colors[0].border}`;
                        } else if (colors.length > 1) {
                            let gradientStops = [];
                            let step = 100 / colors.length;
                            for (let i = 0; i < colors.length; i++) {
                                let start = i * step;
                                let end = (i + 1) * step;
                                gradientStops.push(`${colors[i].bg} ${start}% ${end}%`);
                            }
                            cell.style.background = `linear-gradient(135deg, ${gradientStops.join(', ')})`;
                            cell.style.color = 'var(--text-main)';
                            cell.style.border = `1px solid var(--border-main)`;
                        }
                        cell.style.fontWeight = '600';
                    }
                }
            }

            cell.onclick = () => handleDayClick(iso);
            dGrid.appendChild(cell);
        }
        card.appendChild(dGrid);
        return card;
    }

    function handleDayClick(iso) {
        const cell = document.querySelector(`.day-cell[data-date="${iso}"]`);
        const isPast = cell.classList.contains('day-past');
        const isWknd = cell.classList.contains('day-wknd');
        const isHoli = cell.classList.contains('day-holiday');
        
        // Bloqueo estricto de fines de semana y festivos para TODOS (evitar errores de bulto)
        if (isWknd || isHoli) return;

        // Si NO es Admin, bloqueamos pasado y ocupados
        if (!isAdmin) {
            if (isPast || cell.classList.contains('day-blocked')) return;
        }
        // Si es Admin, permitimos pulsar todo (para poder limpiar/corregir cualquier error)

        if (!selection.start || (selection.start && selection.end)) { 
            selection.start = iso; selection.end = null; 
        } else {
            const s = new Date(selection.start.split('-').join('/'));
            const c = new Date(iso.split('-').join('/'));
            if (c < s) { selection.start = iso; } else { selection.end = iso; }
        }
        updateCalendarSelection();
        updateSummary();
    }

    function updateCalendarSelection() {
        document.querySelectorAll('.day-cell').forEach(c => {
            c.classList.remove('day-selected', 'day-range');
            const iso = c.dataset.date; if(!iso) return;
            if (iso === selection.start || iso === selection.end) c.classList.add('day-selected');
            else if (selection.start && selection.end && iso > selection.start && iso < selection.end) {
                const d = new Date(iso.split('-').join('/'));
                // No marcar rango en días bloqueados por calendario base (fines de semana/festivos)
                if (d.getDay()!==0 && d.getDay()!==6 && !holidayDates.includes(iso)) c.classList.add('day-range');
            }
        });
    }

    function updateSummary() {
        const isInAdminMode = isAdmin;
        const cEl = document.getElementById(isInAdminMode ? 'admin-c-text' : 'c-text');
        const sEl = document.getElementById(isInAdminMode ? 'admin-s-text' : 's-text');
        const btnMain = document.getElementById('btnSub');
        
        if (!selection.start) {
            if (isInAdminMode) { 
                cEl.innerText = "Selecciona días..."; 
                sEl.innerText = `Gestionando a ${targetUser}`; 
                document.getElementById('btnAdminVac').disabled = true;
                document.getElementById('btnAdminExt').disabled = true;
                document.getElementById('btnAdminDel').disabled = true;
            } else { 
                cEl.innerText = "Clic inicio... clic fin"; 
                sEl.innerText = "Selecciona en el calendario"; 
                btnMain.disabled = true; 
                btnMain.innerText = 'Enviar Petición';
            }
            return;
        }

        let selectedDates = []; // Laborables libres para Contar/Añadir
        let allPossibleDates = []; // Absolutamente todos para Borrar
        let s = new Date(selection.start.split('-').join('/')), e = selection.end ? new Date(selection.end.split('-').join('/')) : s;
        let cur = new Date(s);
        while(cur <= e) {
            const iso = cur.getFullYear() + "-" + String(cur.getMonth()+1).padStart(2,'0') + "-" + String(cur.getDate()).padStart(2,'0');
            allPossibleDates.push(iso);
            const alreadyBooked = vacationStats.history.some(h => h.status !== 'Rechazado' && isInHistoryRange(cur, h.fechas));
            if(cur.getDay()!==0 && cur.getDay()!==6 && !holidayDates.includes(iso) && !alreadyBooked) selectedDates.push(iso);
            cur.setDate(cur.getDate()+1);
        }

        if (isInAdminMode) {
            const count = selectedDates.length;
            cEl.innerText = `${count} días seleccionados`;
            sEl.innerText = selection.end ? `Del ${s.toLocaleDateString()} al ${e.toLocaleDateString()}` : `Día ${s.toLocaleDateString()}`;
            
            // ANALISIS DE CONTENIDO PARA BOTONES
            const availBase = Math.max(0, vacationStats.baseTotal - (vacationStats.usedBase + vacationStats.pendingBase));
            const availExtra = Math.max(0, vacationStats.extraTotal - (vacationStats.usedExtra + vacationStats.pendingExtra));
            
            // ¿Algún día de la selección ya tiene algo registrado? (Miramos en todos los días)
            let hasExisting = false;
            allPossibleDates.forEach(iso => {
                const d = new Date(iso.split('-').join('/'));
                if (vacationStats.history.some(h => h.status !== 'Rechazado' && isInHistoryRange(d, h.fechas))) hasExisting = true;
            });

            const btnVac = document.getElementById('btnAdminVac');
            const btnExt = document.getElementById('btnAdminExt');
            const btnDel = document.getElementById('btnAdminDel');

            btnVac.disabled = (count === 0 || count > availBase);
            btnExt.disabled = (count === 0 || count > availExtra);
            btnDel.disabled = (allPossibleDates.length === 0 || !hasExisting);

            // Block adding if selection contains ANY day-past
            let hasPast = Array.from(document.querySelectorAll('.day-selected, .day-range')).some(c => c.classList.contains('day-past'));
            btnVac.disabled = (count === 0 || count > availBase || hasPast);
            btnExt.disabled = (count === 0 || count > availExtra || hasPast);

            // Feedback visual de error si el saldo es insuficiente o fecha bloqueada
            if (hasPast) {
                btnVac.title = "No se puede adjudicar hoy o en fechas pasadas.";
                btnVac.style.opacity = "0.5";
                btnExt.title = "No se puede adjudicar hoy o en fechas pasadas.";
                btnExt.style.opacity = "0.5";
            } else {
                if (count > availBase) {
                    btnVac.title = "Saldo insuficiente de vacaciones";
                    btnVac.style.opacity = "0.5";
                } else {
                    btnVac.title = "";
                    btnVac.style.opacity = "1";
                }
                if (count > availExtra) {
                    btnExt.title = "Saldo insuficiente de días extras";
                    btnExt.style.opacity = "0.5";
                } else {
                    btnExt.title = "";
                    btnExt.style.opacity = "1";
                }
            }
            
            btnVac.onclick = () => window.adminAction.processSelection('add_vacation', targetUser, selectedDates, btnVac);
            btnExt.onclick = () => window.adminAction.processSelection('add_extra', targetUser, selectedDates, btnExt);
            btnDel.onclick = () => window.adminAction.processSelection('remove', targetUser, allPossibleDates, btnDel);
            
        } else {
            const count = selectedDates.length;
            cEl.innerText = `${count} días seleccionados`;
            sEl.innerText = selection.end ? `Del ${s.toLocaleDateString()} al ${e.toLocaleDateString()}` : `Día ${s.toLocaleDateString()}`;
            
            const type = document.querySelector('input[name="vSelector"]:checked').value;
            const availBase = Math.max(0, vacationStats.baseTotal - (vacationStats.usedBase + vacationStats.pendingBase));
            const availExtra = Math.max(0, vacationStats.extraTotal - (vacationStats.usedExtra + vacationStats.pendingExtra));
            
            const isOverBase = (type === 'Vacaciones' && count > availBase);
            const isOverExtra = (type === 'Dias Extras' && count > availExtra);

            if (isOverBase || isOverExtra) {
                btnMain.disabled = true;
                btnMain.style.opacity = "0.5";
                const limit = type === 'Vacaciones' ? availBase : availExtra;
                sEl.innerHTML = `<span style="color:#ef4444; font-weight:bold;">Saldo insuficiente (${limit} disp.)</span>`;
            } else {
                btnMain.disabled = count === 0;
                btnMain.innerText = 'Enviar Petición';
                btnMain.style.opacity = "1";
            }
        }
    }

    function isInHistoryRange(d, rangeStr) {
        if (!rangeStr) return false;
        try {
            const dCheck = new Date(d.getFullYear(), d.getMonth(), d.getDate());
            const targetTime = dCheck.getTime();
            
            const matches = rangeStr.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/g);
            if (!matches) return false;
            
            const parseDate = (s) => {
                const parts = s.split("/");
                let y = parseInt(parts[2]);
                if (y < 100) y += 2000;
                return new Date(y, parseInt(parts[1]) - 1, parseInt(parts[0])).getTime();
            };
            
            const isRangeLabel = /\bal\b/i.test(rangeStr) && !/^D[ií]as:/i.test(rangeStr.trim());
            if (isRangeLabel && matches.length > 1) {
                const start = parseDate(matches[0]);
                const end = parseDate(matches[matches.length - 1]);
                return targetTime >= start && targetTime <= end;
            }
            return matches.some(m => parseDate(m) === targetTime);
        } catch(e) { return false; }
    }

    function renderHistory(hist) {
        const hEl = document.getElementById('myHistory'); if(!hEl) return;
        if(!hist || hist.length === 0) { hEl.innerHTML = "<div style='color:var(--text-muted); padding:15px; text-align:center;'>Sin solicitudes.</div>"; return; }
        hEl.innerHTML = hist.slice().reverse().map(req => `
            <div class="history-item">
                <div>
                    <div style="font-weight:700; font-size:0.85rem; color:var(--text-main);">${esc(req.fechas)}</div>
                    <div style="font-size:0.7rem; color:var(--text-muted);">${esc(req.type)} (${esc(req.count)}d)</div>
                </div>
                <span class="badge ${req.status==='Aprobado'?'badge-approved':(req.status==='Rechazado'?'badge-rejected':'badge-pending')}">${esc(req.status.slice(0,4))}</span>
            </div>
        `).join('');
    }

    function renderAdminUI() {
        document.getElementById('adminGlobalPanel').style.display = 'block';
        document.getElementById('adminUsersPanel').style.display = 'block';
        const pendingCount = adminData.pendingRequests.length;
        document.getElementById('adminTitle').innerHTML = `📥 Peticiones del equipo ${pendingCount > 0 ? '<span class="badge badge-pending" style="margin-left:10px;">' + pendingCount + ' Pendientes</span>' : ''}`;
        
        const gTable = document.getElementById('globalPendingTable');
        gTable.innerHTML = pendingCount === 0 ? "<tr><td colspan='4' style='text-align:center; padding:20px; color:var(--text-muted); font-weight:600;'>No hay peticiones pendientes</td></tr>" : 
            adminData.pendingRequests.map(req => `
                <tr style="border-bottom: 1px solid var(--border-main);">
                    <td data-label="Usuario"><strong style="color:var(--text-main);">${esc(req.user)}</strong></td>
                    <td data-label="Tipo"><span class="badge ${req.type==='Vacaciones'?'badge-pending':'badge-extra'}">${esc(req.type.slice(0,3))}</span></td>
                    <td data-label="Días" style="text-align:center;"><b style="color:var(--text-main);">${esc(req.count)}</b></td>
                    <td data-label="Acciones" style="text-align:center;">
                        <div style="display:flex; gap:5px; justify-content:center;">
                            <button class="btn-primary btn-compact" style="background:#10b981;" data-vac-action="updateStatus" data-request-id="${esc(req.id)}" data-status="Aprobado">OK</button>
                            <button class="btn-primary btn-compact" style="background:#f44336;" data-vac-action="updateStatus" data-request-id="${esc(req.id)}" data-status="Rechazado">NO</button>
                        </div>
                    </td>
                </tr>`).join('');
            
        const uContainer = document.getElementById('adminUserTableContainer');
        uContainer.innerHTML = adminData.allUsers.map(u => `
            <div class="glass-card" style="padding: 0.8rem; margin-bottom: 0.6rem; border-radius: 12px; border: 1px solid var(--border-main); display: flex; flex-direction: column; gap: 10px;">
                <div style="font-weight:700; font-size:0.95rem; color:var(--text-main); border-bottom: 1px solid var(--border-main); padding-bottom: 4px;">${esc(u.name)}</div>
                
                <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
                    <div style="font-size:0.8rem; color:var(--text-muted); font-weight:600; width: 45px;">VAC:</div>
                    <b id="base-${esc(u.user)}" style="color:var(--xiaomi-orange); font-size:1.1rem; width: 25px; text-align: center;">${esc(u.baseAvail)}</b>
                    <div style="display:flex; gap:4px;">
                        <button class="btn-secondary btn-compact" style="width:30px; height:30px; font-size:1rem; display:flex; align-items:center; justify-content:center; padding:0; border-radius:6px;" data-vac-action="modifyBase" data-user="${esc(u.user)}" data-delta="-1">-</button>
                        <button class="btn-secondary btn-compact" style="width:30px; height:30px; font-size:1rem; display:flex; align-items:center; justify-content:center; padding:0; border-radius:6px;" data-vac-action="modifyBase" data-user="${esc(u.user)}" data-delta="1">+</button>
                    </div>
                </div>

                <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
                    <div style="font-size:0.8rem; color:var(--text-muted); font-weight:600; width: 45px;">EXT:</div>
                    <b id="extra-${esc(u.user)}" style="color:#2196f3; font-size:1.1rem; width: 25px; text-align: center;">${esc(u.extraAvail)}</b>
                    <div style="display:flex; gap:4px;">
                        <button class="btn-secondary btn-compact" style="width:30px; height:30px; font-size:1rem; display:flex; align-items:center; justify-content:center; padding:0; border-radius:6px;" data-vac-action="modifyExtra" data-user="${esc(u.user)}" data-delta="-1">-</button>
                        <button class="btn-secondary btn-compact" style="width:30px; height:30px; font-size:1rem; display:flex; align-items:center; justify-content:center; padding:0; border-radius:6px;" data-vac-action="modifyExtra" data-user="${esc(u.user)}" data-delta="1">+</button>
                    </div>
                </div>
            </div>
        `).join('');
    }

    document.getElementById('btnSub').onclick = async () => {
        const btn = document.getElementById('btnSub'); btn.disabled = true; btn.innerText = 'Enviando...';
        const laborables = [];
        let s = new Date(selection.start.split('-').join('/')), e = selection.end ? new Date(selection.end.split('-').join('/')) : s;
        let cur = new Date(s);
        while(cur <= e) {
            const iso = cur.getFullYear() + "-" + String(cur.getMonth() + 1).padStart(2,'0') + "-" + String(cur.getDate()).padStart(2,'0');
            const alreadyBooked = vacationStats.history.some(h => h.status !== 'Rechazado' && isInHistoryRange(cur, h.fechas));
            if(cur.getDay()!==0 && cur.getDay()!==6 && !holidayDates.includes(iso) && !alreadyBooked) laborables.push(iso);
            cur.setDate(cur.getDate()+1);
        }
        try {
            const res = await sendPost('requestVacation', { user: currentUser, type: document.querySelector('input[name="vSelector"]:checked').value, dates: laborables });
            if (res && res.status === 'success') {
                showToast("✅ ¡Enviado!", "Tu solicitud ha sido registrada correctamente.", "#vacations");
                selection = { start: null, end: null };
                updateSummary();
                await loadData();
            } else {
                showToast("No se pudo enviar", (res && res.message) || "Revisa las fechas e inténtalo de nuevo.");
                btn.disabled = false;
                btn.innerText = 'Enviar Petición';
            }
        } catch(e) {
            console.error(e);
            showToast("Error de conexión", e.message || "No se pudo enviar la solicitud.");
            btn.disabled = false;
            btn.innerText = 'Enviar Petición';
        }
    };
}
window.renderVacations = renderVacations;
