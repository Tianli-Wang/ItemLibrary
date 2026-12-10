/* ==========================================================================
   Item Library WebUI — Application Controller
   ========================================================================== */
(() => {
    'use strict';

    /* ==================== SVG 图标片段 ==================== */
    const ICONS = {
        locate: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"></path><path d="M9 18h6"></path><path d="M10 22h4"></path></svg>',
        swap: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="m16 3 4 4-4 4"></path><path d="M20 7H4"></path><path d="m8 21-4-4 4-4"></path><path d="M4 17h16"></path></svg>',
        del: '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M3 6h18"></path><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path></svg>',
        pin: '<svg class="icon" viewBox="0 0 24 24"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"></path><circle cx="12" cy="10" r="3"></circle></svg>',
        alert: '<svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"></circle><path d="M12 8v4"></path><path d="M12 16h.01"></path></svg>'
    };

    /* ==================== DOM 引用 ==================== */
    const listEl = document.getElementById('component-list');
    const tableWrap = document.getElementById('component-table-wrap');
    const tableBody = document.getElementById('component-table-body');
    const listContainer = document.getElementById('list-container');

    const form = document.getElementById('add-form');
    const compNameInput = document.getElementById('comp_name');
    const boxIdInput = document.getElementById('box_id');
    const ledIdInput = document.getElementById('led_id');
    const paramInput = document.getElementById('parameter');
    const footprintInput = document.getElementById('footprint');
    const voltageInput = document.getElementById('voltage');
    const noteInput = document.getElementById('note');

    const formModeBadge = document.getElementById('form-mode-badge');
    const formTitle = document.getElementById('form-title');
    const formSubtitle = document.getElementById('form-subtitle');
    const exitEditBtn = document.getElementById('exit-edit-btn');
    const addBtn = document.getElementById('add-btn');
    const updateBtn = document.getElementById('update-btn');
    const slotHintEl = document.getElementById('slot-hint');
    const slotHintMsg = document.getElementById('slot-hint-msg');
    const fillEmptySlotBtn = document.getElementById('fill-empty-slot-btn');

    const navItems = document.querySelectorAll('.nav-item');
    const pagePanels = document.querySelectorAll('.page-panel');
    const bomFrame = document.getElementById('bom-frame');
    const sidebarToggle = document.getElementById('sidebar-toggle');
    const managementPanel = document.getElementById('management-panel');
    const formToggle = document.getElementById('form-toggle');

    const gToast = document.getElementById('g-toast');
    const actionToasts = document.getElementById('action-toasts');

    /* ==================== 全局状态 ==================== */
    let currentRepoId = localStorage.getItem('ui-current-repo') || 'electronics';
    let repos = [];

    let allComponents = {};
    let slotMap = new Map();       // "box:led" -> [key, ...]
    let conflictKeys = new Set();  // keys sharing a slot
    let boxStats = [];             // [{ boxId, count, occupiedCount, conflictCount, items }]

    let editingKey = null;
    let lastFetchedData = null;
    let lastAutoBoxId = null;

    let currentViewMode = localStorage.getItem('ui-view-mode') === 'table' ? 'table' : 'cards';
    let currentSortCriteria = 'parameter';
    let currentSortDirection = 'asc';
    let quickBoxFilter = 'all';    // 'all' | 'conflict' | String(boxId)
    let swapPendingKey = null;

    const searchFilters = { query: '', parameter: '', voltage: '', footprint: '', boxid: '', note: '', min: '', max: '' };
    const searchFilterLabels = {
        query: '关键词', parameter: '参数', voltage: '电压', footprint: '封装',
        boxid: '料盒/位置', note: '备注', min: '最小值', max: '最大值'
    };
    let filterTimer = null;
    let componentsRequestSeq = 0;
    let filteredComponents = [];
    let renderedComponentCount = 0;
    const COMPONENT_BATCH_SIZE = 72;

    // 料盒视图状态
    let activeBoxId = null;
    let selectedSlot = null;       // { boxId, ledId }
    let boxmapQuery = '';

    // BOM 状态
    let lastBomSelection = null;

    // 串口状态
    let itemlibSerialPort = null;
    let itemlibSerialWriter = null;
    let itemlibSerialConnected = false;
    let itemlibSerialConnecting = false;

    /* ==================== 基础工具 ==================== */
    function escapeHtml(s) {
        return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    }

    /* ---------- 仓库：给所有 API 请求附加 repo 参数 ---------- */
    function apiUrl(path) {
        const u = new URL(path, window.location.origin);
        u.searchParams.set('repo', currentRepoId);
        return u.pathname + u.search;
    }

    function repoName(id) {
        const r = repos.find(x => x.id === id);
        return r ? r.name : id;
    }

    async function loadRepos() {
        try {
            repos = await fetch('/api/repos').then(res => res.json());
            if (!Array.isArray(repos) || !repos.length) repos = [{ id: 'electronics', name: '电子元件' }];
        } catch (err) {
            console.error('加载仓库列表失败:', err);
            repos = [{ id: currentRepoId, name: currentRepoId }];
        }
        // 记住的仓库若已不存在，回退到第一个
        if (!repos.some(r => r.id === currentRepoId)) {
            currentRepoId = repos[0].id;
            localStorage.setItem('ui-current-repo', currentRepoId);
        }
        renderRepoSelect();
    }

    function renderRepoSelect() {
        const sel = document.getElementById('repo-select');
        if (!sel) return;
        sel.innerHTML = repos.map(r =>
            `<option value="${escapeHtml(r.id)}"${r.id === currentRepoId ? ' selected' : ''}>${escapeHtml(r.name)}</option>`
        ).join('');
    }

    async function switchRepo(newId) {
        if (!newId || newId === currentRepoId) return;
        currentRepoId = newId;
        localStorage.setItem('ui-current-repo', newId);
        editingKey = null;
        setFormModeUi(false);
        quickBoxFilter = 'all';
        activeBoxId = null;
        selectedSlot = null;
        await loadComponents();
        if (document.getElementById('boxmap-panel').classList.contains('active')) renderBoxMap();
        showActionToast(`已切换到仓库「${repoName(newId)}」`, 'success');
    }

    function generateRandomID() {
        return Math.floor(Math.random() * 0x100000).toString(16).toUpperCase().padStart(5, '0');
    }

    function persistUiState(key, value) {
        setTimeout(() => {
            try { localStorage.setItem(key, value); } catch (_) {}
        }, 0);
    }

    /* ==================== 主题切换 ==================== */
    function getEffectiveTheme() {
        return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    }

    function applyTheme(theme) {
        document.documentElement.dataset.theme = theme;
        const isDark = theme === 'dark';
        const sun = document.getElementById('theme-icon-sun');
        const moon = document.getElementById('theme-icon-moon');
        const lbl = document.getElementById('theme-toggle-label');
        if (sun) sun.hidden = isDark;
        if (moon) moon.hidden = !isDark;
        if (lbl) lbl.textContent = isDark ? '浅色' : '深色';
        persistUiState('ui-theme', theme);
    }

    document.getElementById('theme-toggle-btn').addEventListener('click', () => {
        applyTheme(getEffectiveTheme() === 'dark' ? 'light' : 'dark');
    });
    applyTheme(getEffectiveTheme());

    /* ==================== 通知与确认弹窗 ==================== */
    function showActionToast(message, type = 'info', duration = 2800) {
        const el = document.createElement('div');
        el.className = `action-toast ${type}`;
        el.textContent = message;
        actionToasts.appendChild(el);
        setTimeout(() => {
            el.style.opacity = '0';
            el.style.transform = 'translateY(6px)';
            el.style.transition = 'opacity .18s, transform .18s';
            setTimeout(() => el.remove(), 200);
        }, duration);
    }

    let gToastTimer = null;
    gToast.addEventListener('click', () => gToast.classList.remove('show'));

    function showGlobalToast(found, name, sub, box, pos) {
        gToast.className = found ? 'ok' : 'warn';
        gToast.innerHTML = `
            <div class="gt-ic">${found ? ICONS.pin : ICONS.alert}</div>
            <div class="gt-main">
                <div class="gt-title">${escapeHtml(name)}</div>
                ${sub ? `<div class="gt-sub">${escapeHtml(sub)}</div>` : ''}
            </div>
            ${found ? `
                <div class="gt-loc">
                    <div class="gt-chip"><b>${escapeHtml(box)}</b><span>料盒 BOX</span></div>
                    <div class="gt-chip"><b>${escapeHtml(pos)}</b><span>位置 POS</span></div>
                </div>
            ` : ''}
        `;
        void gToast.offsetWidth;
        gToast.classList.add('show');
        clearTimeout(gToastTimer);
        gToastTimer = setTimeout(() => gToast.classList.remove('show'), found ? 5000 : 3200);
    }

    function showConfirm({ title = '确认操作', message = '', detail = '', confirmText = '确认', cancelText = '取消', danger = false }) {
        const modal = document.getElementById('confirm-modal');
        const titleEl = document.getElementById('confirm-title');
        const msgEl = document.getElementById('confirm-message');
        const detailEl = document.getElementById('confirm-detail');
        const okBtn = document.getElementById('confirm-ok-btn');
        const cancelBtn = document.getElementById('confirm-cancel-btn');

        titleEl.textContent = title;
        msgEl.textContent = message;
        if (detail) {
            detailEl.textContent = detail;
            detailEl.hidden = false;
        } else {
            detailEl.textContent = '';
            detailEl.hidden = true;
        }
        okBtn.textContent = confirmText;
        cancelBtn.textContent = cancelText;
        okBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';
        modal.hidden = false;
        okBtn.focus();

        return new Promise(resolve => {
            function cleanup(result) {
                modal.hidden = true;
                okBtn.removeEventListener('click', onOk);
                cancelBtn.removeEventListener('click', onCancel);
                modal.removeEventListener('click', onBackdrop);
                document.removeEventListener('keydown', onKey);
                resolve(result);
            }
            function onOk() { cleanup(true); }
            function onCancel() { cleanup(false); }
            function onBackdrop(e) { if (e.target === modal) cleanup(false); }
            function onKey(e) {
                if (e.key === 'Escape') { e.preventDefault(); cleanup(false); }
            }
            okBtn.addEventListener('click', onOk);
            cancelBtn.addEventListener('click', onCancel);
            modal.addEventListener('click', onBackdrop);
            document.addEventListener('keydown', onKey);
        });
    }

    /* ==================== 视图切换 & 折叠 & 拖拽 ==================== */
    function switchView(target) {
        navItems.forEach(ni => ni.classList.toggle('active', ni.dataset.target === target));
        pagePanels.forEach(p => p.classList.toggle('active', p.id === target));
        if (target === 'bom-panel') {
            if (bomFrame.src === 'about:blank' || bomFrame.src === '') {
                bomFrame.src = '/bom_view';
            }
            refreshBomInfo();
        } else if (target === 'boxmap-panel') {
            renderBoxMap();
        }
    }

    navItems.forEach(item => item.addEventListener('click', () => switchView(item.dataset.target)));

    function setSidebarCollapsed(collapsed) {
        document.body.classList.toggle('sidebar-collapsed', collapsed);
        sidebarToggle.title = collapsed ? '展开导航' : '收起导航';
        sidebarToggle.setAttribute('aria-label', sidebarToggle.title);
        persistUiState('ui-sidebar-collapsed', collapsed ? '1' : '0');
    }

    function setFormCollapsed(collapsed) {
        managementPanel.classList.toggle('form-collapsed', collapsed);
        formToggle.title = collapsed ? '展开录入面板' : '收起录入面板';
        formToggle.setAttribute('aria-label', formToggle.title);
        persistUiState('ui-form-collapsed', collapsed ? '1' : '0');
    }

    sidebarToggle.addEventListener('click', () => setSidebarCollapsed(!document.body.classList.contains('sidebar-collapsed')));
    formToggle.addEventListener('click', () => setFormCollapsed(!managementPanel.classList.contains('form-collapsed')));
    document.getElementById('form-rail-label').addEventListener('click', () => setFormCollapsed(false));

    function initResizer(resizerId, targetId, isSidebar) {
        const resizer = document.getElementById(resizerId);
        const target = document.getElementById(targetId);
        let startX, startWidth;
        resizer.addEventListener('mousedown', e => {
            startX = e.clientX;
            startWidth = target.offsetWidth;
            document.body.classList.add('is-resizing');
            resizer.classList.add('resizing');
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        });
        function onMove(e) {
            let w = startWidth + (e.clientX - startX);
            if (isSidebar) {
                w = Math.max(190, Math.min(340, w));
                document.documentElement.style.setProperty('--sidebar-width', w + 'px');
            } else {
                w = Math.max(320, Math.min(580, w));
                target.style.width = w + 'px';
            }
        }
        function onUp() {
            document.body.classList.remove('is-resizing');
            resizer.classList.remove('resizing');
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
            persistUiState(
                'rz-' + resizerId,
                isSidebar ? getComputedStyle(document.documentElement).getPropertyValue('--sidebar-width') : target.style.width
            );
        }
    }
    initResizer('sidebar-resizer', 'sidebar', true);
    initResizer('form-resizer', 'form-section', false);

    /* ==================== 搜索归一化逻辑（完整保留） ==================== */
    function normalizeSearchText(value) {
        return (value ?? '').toString().normalize('NFKC').trim().toLowerCase();
    }

    function normalizePartNumber(value) {
        return (value ?? '').toString().normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');
    }

    function isEquivalentPartNumber(left, right) {
        const a = normalizePartNumber(left), b = normalizePartNumber(right);
        if (!a || !b) return false;
        if (a === b) return true;

        let prefixLength = 0;
        const shorterLength = Math.min(a.length, b.length);
        while (prefixLength < shorterLength && a[prefixLength] === b[prefixLength]) prefixLength++;

        if (prefixLength < shorterLength && /\d/.test(a[prefixLength]) && /\d/.test(b[prefixLength])) return false;
        return prefixLength >= 6 && prefixLength / shorterLength >= 2 / 3;
    }

    function unitMultiplier(unit) {
        const units = {
            '': 1, r: 1, R: 1, p: 1e-12, P: 1e-12, n: 1e-9, N: 1e-9,
            u: 1e-6, U: 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, g: 1e9, G: 1e9
        };
        return Object.prototype.hasOwnProperty.call(units, unit) ? units[unit] : null;
    }

    function parseElectronicValue(str) {
        if (str == null || str === '') return null;
        let s = str.toString().normalize('NFKC').trim()
            .replace(/µ|μ/g, 'u')
            .replace(/\s+/g, '')
            .replace(/ohms?/gi, 'Ω')
            .replace(/farads?/gi, 'F');

        const valuePrefix = s.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[rRkKmMgGuUnNpP]\d*)?(?:[ΩFfHhVv])?)(?=$|[±+\-@/,;，；（(])/);
        if (valuePrefix) s = valuePrefix[1];

        const inline = s.match(/^([+-]?\d+)([rRkKmMgGuUnNpP])(\d+)(?:[ΩFfHhVv])?$/);
        if (inline) {
            const multiplier = unitMultiplier(inline[2]);
            return multiplier == null ? null : parseFloat(`${inline[1]}.${inline[3]}`) * multiplier;
        }

        if (/^\d{3}$/.test(s)) {
            return parseInt(s.slice(0, 2), 10) * Math.pow(10, parseInt(s[2], 10)) * 1e-12;
        }

        const regular = s.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))([pPnNuUmMkKgGrR]?)(?:[ΩFfHhVv])?$/);
        if (!regular) return null;
        const multiplier = unitMultiplier(regular[2]);
        return multiplier == null ? null : parseFloat(regular[1]) * multiplier;
    }

    function isElectronicMatch(dataVal, searchVal) {
        if (!searchVal || !searchVal.trim()) return true;
        if (dataVal == null || dataVal === '') return false;
        const a = parseElectronicValue(dataVal), b = parseElectronicValue(searchVal);
        if (b !== null) {
            if (a === null) return false;
            const mx = Math.max(a, b);
            return mx === 0 ? a === b : Math.abs(a - b) / mx < 0.001;
        }
        return normalizeSearchText(dataVal).includes(normalizeSearchText(searchVal));
    }

    function isResistanceValue(value) {
        const s = (value ?? '').toString().normalize('NFKC').trim();
        return /(?:\d\s*(?:[rR](?:\d|\b)|[kKmMgG](?:\d|\b)|Ω)|ohms?)/i.test(s);
    }

    function matchesLocation(d, value) {
        const query = normalizeSearchText(value);
        if (!query) return true;
        const [box, pos] = query.split(/[\/,:-]/, 2).map(x => x.trim());
        const boxText = normalizeSearchText(d.box_id);
        const posText = normalizeSearchText(d.led_id);
        if (pos !== undefined) return (!box || boxText === box) && (!pos || posText === pos);
        return boxText.includes(query) || posText.includes(query);
    }

    function matchesGlobalQuery(key, d, query) {
        const tokens = normalizeSearchText(query).split(/\s+/).filter(Boolean);
        if (!tokens.length) return true;
        const textFields = [
            key, d.parameter, d.voltage, d.footprint, d.note, d.type,
            d.category, d.brand, d.model, d.out_voltage, d.out_current,
            `box:${d.box_id}`, `pos:${d.led_id}`, `${d.box_id}/${d.led_id}`
        ].map(normalizeSearchText);
        const partNumberFields = [key, d.parameter, d.model];

        return tokens.every(token => {
            const prefix = token.match(/^(box|pos|fp|v):(.+)$/);
            if (prefix) {
                const [, kind, value] = prefix;
                if (kind === 'box') return normalizeSearchText(d.box_id) === value;
                if (kind === 'pos') return normalizeSearchText(d.led_id) === value;
                if (kind === 'fp') return normalizeSearchText(d.footprint).includes(value);
                if (kind === 'v') return isElectronicMatch(d.voltage, value);
            }
            if (/^(?:r|ω|Ω|ohms?)$/i.test(token)) return isResistanceValue(d.parameter);
            return textFields.some(field => field.includes(token))
                || partNumberFields.some(field => isEquivalentPartNumber(field, token))
                || isElectronicMatch(d.parameter, token)
                || isElectronicMatch(d.voltage, token);
        });
    }

    /* ==================== 索引构建与统计 ==================== */
    function slotKey(boxId, ledId) {
        return `${boxId}:${ledId}`;
    }

    function rebuildIndexes() {
        slotMap = new Map();
        conflictKeys = new Set();
        const boxGroup = new Map();

        for (const [key, d] of Object.entries(allComponents)) {
            const box = Number(d.box_id);
            const led = Number(d.led_id);
            const sk = slotKey(box, led);
            if (!slotMap.has(sk)) slotMap.set(sk, []);
            slotMap.get(sk).push(key);

            if (!Number.isNaN(box)) {
                if (!boxGroup.has(box)) boxGroup.set(box, []);
                boxGroup.get(box).push({ key, d });
            }
        }

        for (const keys of slotMap.values()) {
            if (keys.length > 1) {
                keys.forEach(k => conflictKeys.add(k));
            }
        }

        const sortedBoxes = Array.from(boxGroup.keys()).sort((a, b) => a - b);
        boxStats = sortedBoxes.map(boxId => {
            const items = boxGroup.get(boxId);
            const occupiedSet = new Set();
            let boxConflicts = 0;
            for (const { key, d } of items) {
                const led = Number(d.led_id);
                if (led >= 1 && led <= 81) occupiedSet.add(led);
                if (conflictKeys.has(key)) boxConflicts++;
            }
            return {
                boxId,
                count: items.length,
                occupiedCount: occupiedSet.size,
                conflictCount: boxConflicts,
                items
            };
        });

        const total = Object.keys(allComponents).length;
        document.getElementById('stat-count').textContent = total;
        document.getElementById('nav-count-badge').textContent = total;
        document.getElementById('stat-boxes').textContent = boxStats.length;

        const conflictPill = document.getElementById('stat-conflict-pill');
        const conflictNum = document.getElementById('stat-conflicts');
        conflictNum.textContent = conflictKeys.size;
        conflictPill.hidden = conflictKeys.size === 0;

        if (quickBoxFilter !== 'all' && quickBoxFilter !== 'conflict') {
            const exists = boxStats.some(b => String(b.boxId) === quickBoxFilter);
            if (!exists) quickBoxFilter = 'all';
        }
        if (quickBoxFilter === 'conflict' && conflictKeys.size === 0) {
            quickBoxFilter = 'all';
        }

        renderQuickBoxPills();
        updateSlotHint();
    }

    function renderQuickBoxPills() {
        const container = document.getElementById('box-pills-row');
        const total = Object.keys(allComponents).length;
        let html = `<button type="button" class="box-pill ${quickBoxFilter === 'all' ? 'active' : ''}" data-box-pill="all">全部 <span class="pill-cnt">${total}</span></button>`;

        if (conflictKeys.size > 0) {
            html += `<button type="button" class="box-pill conflict ${quickBoxFilter === 'conflict' ? 'active' : ''}" data-box-pill="conflict">冲突 <span class="pill-cnt">${conflictKeys.size}</span></button>`;
        }

        for (const b of boxStats) {
            const idStr = String(b.boxId);
            const active = quickBoxFilter === idStr ? 'active' : '';
            html += `<button type="button" class="box-pill ${active}" data-box-pill="${escapeHtml(idStr)}">Box ${escapeHtml(idStr)} <span class="pill-cnt">${b.count}</span></button>`;
        }
        container.innerHTML = html;
    }

    document.getElementById('box-pills-row').addEventListener('click', e => {
        const btn = e.target.closest('[data-box-pill]');
        if (!btn) return;
        quickBoxFilter = btn.dataset.boxPill;
        renderQuickBoxPills();
        applyFilters();
    });

    document.getElementById('stat-conflict-pill').addEventListener('click', () => {
        switchView('management-panel');
        quickBoxFilter = quickBoxFilter === 'conflict' ? 'all' : 'conflict';
        renderQuickBoxPills();
        applyFilters();
    });

    /* ==================== 加载 & 筛选 & 渲染 ==================== */
    async function loadComponents(options = {}) {
        const requestSeq = ++componentsRequestSeq;
        try {
            const res = await fetch(apiUrl('/api/components'));
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.json();
            if (requestSeq !== componentsRequestSeq) return;
            allComponents = data;
            rebuildIndexes();
            applyFilters({ preserveScroll: Boolean(options.preserveScroll) });
            if (document.getElementById('boxmap-panel').classList.contains('active')) {
                renderBoxMap();
            }
        } catch (error) {
            if (requestSeq !== componentsRequestSeq) return;
            listEl.innerHTML = '<div class="empty">元件数据加载失败，请刷新页面重试</div>';
            document.getElementById('result-summary').textContent = '加载失败';
            console.error('加载元件失败:', error);
        }
    }

    function refreshLocalViews(preserveScroll = true) {
        rebuildIndexes();
        applyFilters({ preserveScroll });
        if (document.getElementById('boxmap-panel').classList.contains('active')) {
            renderBoxMap();
        }
    }

    function applyFilters(options = {}) {
        const prevScroll = options.preserveScroll ? listContainer.scrollTop : 0;

        let arr = Object.keys(allComponents).map(k => ({ key: k, d: allComponents[k] }));
        if (quickBoxFilter === 'conflict') {
            arr = arr.filter(({ key }) => conflictKeys.has(key));
        } else if (quickBoxFilter !== 'all') {
            arr = arr.filter(({ d }) => String(d.box_id) === quickBoxFilter);
        }

        const f = searchFilters;
        const has = Object.values(f).some(v => v.trim() !== '');
        const minVal = parseElectronicValue(f.min), maxVal = parseElectronicValue(f.max);
        const minInvalid = f.min.trim() !== '' && minVal === null;
        const maxInvalid = f.max.trim() !== '' && maxVal === null;
        const reversedRange = minVal !== null && maxVal !== null && minVal > maxVal;
        const invalidRange = minInvalid || maxInvalid || reversedRange;

        const rangeHint = document.getElementById('range-hint');
        rangeHint.classList.toggle('error', invalidRange);
        rangeHint.textContent = minInvalid || maxInvalid
            ? '请输入有效数值与单位'
            : reversedRange ? '最小值不能大于最大值' : '支持 R/K/M、p/n/u 等单位';

        if (has && !invalidRange) {
            arr = arr.filter(({ key, d }) => {
                if (!matchesGlobalQuery(key, d, f.query)) return false;
                if (!isElectronicMatch(d.parameter, f.parameter)) return false;
                if (!isElectronicMatch(d.voltage, f.voltage)) return false;
                if (f.footprint.trim() && !normalizeSearchText(d.footprint).includes(normalizeSearchText(f.footprint))) return false;
                if (!matchesLocation(d, f.boxid)) return false;
                if (f.note.trim() && !normalizeSearchText(d.note).includes(normalizeSearchText(f.note))) return false;
                if (minVal !== null || maxVal !== null) {
                    const v = parseElectronicValue(d.parameter);
                    if (v === null) return false;
                    if (minVal !== null && v < minVal) return false;
                    if (maxVal !== null && v > maxVal) return false;
                }
                return true;
            });
        } else if (invalidRange) {
            arr = [];
        }

        arr.sort((a, b) => {
            let r = 0;
            switch (currentSortCriteria) {
                case 'parameter': {
                    const av = parseElectronicValue(a.d.parameter), bv = parseElectronicValue(b.d.parameter);
                    if (av === null && bv === null) r = normalizeSearchText(a.d.parameter).localeCompare(normalizeSearchText(b.d.parameter), undefined, { numeric: true });
                    else if (av === null) r = 1;
                    else if (bv === null) r = -1;
                    else r = av - bv;
                    if (r === 0) r = normalizeSearchText(a.d.footprint).localeCompare(normalizeSearchText(b.d.footprint), undefined, { numeric: true });
                    break;
                }
                case 'box':
                    r = (Number(a.d.box_id) - Number(b.d.box_id)) || (Number(a.d.led_id) - Number(b.d.led_id));
                    break;
                case 'led':
                    r = (Number(a.d.led_id) - Number(b.d.led_id)) || (Number(a.d.box_id) - Number(b.d.box_id));
                    break;
                case 'key':
                    r = a.key.localeCompare(b.key, undefined, { numeric: true });
                    break;
            }
            return currentSortDirection === 'asc' ? r : -r;
        });

        syncSearchUi(arr.length);
        filteredComponents = arr;
        renderedComponentCount = 0;
        listEl.innerHTML = '';
        tableBody.innerHTML = '';

        const isTable = currentViewMode === 'table';
        listEl.hidden = isTable;
        tableWrap.hidden = !isTable || arr.length === 0;

        if (!arr.length) {
            listEl.hidden = false;
            tableWrap.hidden = true;
            listEl.innerHTML = `<div class="empty">${invalidRange ? '请修正参数范围' : '没有匹配的元件，请尝试减少筛选条件'}</div>`;
            listContainer.scrollTop = 0;
            return;
        }

        const targetBatch = options.preserveScroll
            ? Math.max(COMPONENT_BATCH_SIZE, Math.ceil(prevScroll / 40) + COMPONENT_BATCH_SIZE)
            : COMPONENT_BATCH_SIZE;
        renderNextComponentBatch(targetBatch);
        listContainer.scrollTop = options.preserveScroll ? prevScroll : 0;
    }

    function buildBadgesHtml(d) {
        let badges = '';
        if (d.type && d.type !== 'N/A') badges += `<span class="badge type">${escapeHtml(d.type)}</span>`;
        if (d.voltage && String(d.voltage).trim()) badges += `<span class="badge volt">${escapeHtml(d.voltage)}</span>`;
        if (d.out_voltage && d.out_voltage !== 'N/A') badges += `<span class="badge volt">OUT ${escapeHtml(d.out_voltage)}</span>`;
        if (d.out_current && d.out_current !== 'N/A') badges += `<span class="badge cur">${escapeHtml(d.out_current)}</span>`;
        if (d.category && d.category !== 'N/A') badges += `<span class="badge cat">${escapeHtml(d.category)}</span>`;
        return badges;
    }

    function renderCard(key, d) {
        const li = document.createElement('li');
        const isConflict = conflictKeys.has(key);
        const isEditing = editingKey === key;
        const isSwapPending = swapPendingKey === key;

        li.className = 'comp-card' + (isConflict ? ' has-conflict' : '') + (isEditing ? ' is-editing' : '');
        li.dataset.key = key;

        const badges = buildBadgesHtml(d);
        const note = (d.note && d.note.trim())
            ? `<div class="comp-note collapsed" data-note>${escapeHtml(d.note)}</div>`
            : '';

        li.innerHTML = `
            <div class="comp-top">
                <div class="comp-title-wrap">
                    <div class="comp-title">${escapeHtml(d.parameter || '—')}${d.footprint ? ` <span class="fp">· ${escapeHtml(d.footprint)}</span>` : ''}</div>
                    <div class="comp-meta-row">
                        <span class="comp-id">${escapeHtml(key)}</span>
                        ${isConflict ? '<span class="conflict-tag">货位冲突</span>' : ''}
                    </div>
                </div>
                <div class="comp-actions">
                    <button type="button" class="icon-btn locate" data-locate title="定位 / 点灯">${ICONS.locate}</button>
                    <button type="button" class="icon-btn swap ${isSwapPending ? 'pending' : ''}" data-swap title="与其他元件交换位置">${ICONS.swap}</button>
                    <button type="button" class="icon-btn del" data-del title="删除">${ICONS.del}</button>
                </div>
            </div>
            <div class="comp-loc">
                <div class="loc-box"><span class="lbl">BOX</span><input type="number" data-edit="box" value="${escapeHtml(d.box_id)}"></div>
                <div class="loc-box"><span class="lbl">POS</span><input type="number" data-edit="led" value="${escapeHtml(d.led_id)}"></div>
            </div>
            ${badges ? `<div class="badges">${badges}</div>` : ''}
            ${note}
        `;
        return li;
    }

    function renderTableRow(key, d) {
        const tr = document.createElement('tr');
        const isConflict = conflictKeys.has(key);
        const isEditing = editingKey === key;
        const isSwapPending = swapPendingKey === key;

        tr.className = (isConflict ? 'has-conflict ' : '') + (isEditing ? 'is-editing' : '');
        tr.dataset.key = key;

        const badges = buildBadgesHtml(d);
        const notePreview = (d.note && d.note.trim()) ? d.note.trim().replace(/\s+/g, ' ') : '';

        tr.innerHTML = `
            <td class="td-param">${escapeHtml(d.parameter || '—')}</td>
            <td>${escapeHtml(d.footprint || '—')}</td>
            <td class="td-id">${escapeHtml(key)}${isConflict ? ' <span class="conflict-tag">冲突</span>' : ''}</td>
            <td class="td-loc">
                <span class="loc-inline">
                    <input type="number" data-edit="box" value="${escapeHtml(d.box_id)}" title="料盒 box_id">
                    <span>/</span>
                    <input type="number" data-edit="led" value="${escapeHtml(d.led_id)}" title="位置 pos_id">
                </span>
            </td>
            <td><div class="badges">${badges}</div></td>
            <td class="td-note" title="${escapeHtml(d.note || '')}">${escapeHtml(notePreview)}</td>
            <td style="text-align:right;white-space:nowrap;">
                <div class="comp-actions" style="justify-content:flex-end;">
                    <button type="button" class="icon-btn locate" data-locate title="定位 / 点灯">${ICONS.locate}</button>
                    <button type="button" class="icon-btn swap ${isSwapPending ? 'pending' : ''}" data-swap title="与其他元件交换位置">${ICONS.swap}</button>
                    <button type="button" class="icon-btn del" data-del title="删除">${ICONS.del}</button>
                </div>
            </td>
        `;
        return tr;
    }

    function renderNextComponentBatch(batchSize = COMPONENT_BATCH_SIZE) {
        if (renderedComponentCount >= filteredComponents.length) return;
        const end = Math.min(renderedComponentCount + batchSize, filteredComponents.length);
        const fragment = document.createDocumentFragment();
        const isTable = currentViewMode === 'table';

        for (let i = renderedComponentCount; i < end; i++) {
            const { key, d } = filteredComponents[i];
            fragment.appendChild(isTable ? renderTableRow(key, d) : renderCard(key, d));
        }

        if (isTable) tableBody.appendChild(fragment);
        else listEl.appendChild(fragment);
        renderedComponentCount = end;
    }

    function syncSearchUi(resultCount = null) {
        const total = Object.keys(allComponents).length;
        const activeEntries = Object.entries(searchFilters).filter(([, value]) => value.trim() !== '');
        const advancedCount = activeEntries.filter(([field]) => field !== 'query').length;

        document.getElementById('global-search-wrap').classList.toggle('has-value', searchFilters.query.trim() !== '');
        const countBadge = document.getElementById('filter-count');
        countBadge.textContent = advancedCount ? String(advancedCount) : '';
        countBadge.dataset.count = String(advancedCount);
        document.getElementById('filter-toggle').classList.toggle('active', advancedCount > 0);
        document.getElementById('clear-search-btn').disabled = activeEntries.length === 0 && quickBoxFilter === 'all';
        document.getElementById('result-summary').innerHTML = resultCount == null
            ? '正在筛选…'
            : `显示 <b>${resultCount}</b> / ${total} 个元件`;

        const chipWrap = document.getElementById('active-filters');
        chipWrap.innerHTML = '';
        if (quickBoxFilter !== 'all') {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'active-filter';
            chip.dataset.clearQuick = '1';
            chip.textContent = quickBoxFilter === 'conflict' ? '筛选：货位冲突 ×' : `料盒：Box ${quickBoxFilter} ×`;
            chipWrap.appendChild(chip);
        }
        for (const [field, value] of activeEntries) {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'active-filter';
            chip.dataset.filter = field;
            chip.title = `清除${searchFilterLabels[field]}`;
            chip.textContent = `${searchFilterLabels[field]}：${value} ×`;
            chipWrap.appendChild(chip);
        }
    }

    listContainer.addEventListener('scroll', () => {
        const remaining = listContainer.scrollHeight - listContainer.scrollTop - listContainer.clientHeight;
        if (remaining < 700) renderNextComponentBatch();
    }, { passive: true });

    // 视图切换（卡片 / 表格）
    function setViewMode(mode) {
        currentViewMode = mode === 'table' ? 'table' : 'cards';
        document.querySelectorAll('.view-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.view === currentViewMode);
        });
        persistUiState('ui-view-mode', currentViewMode);
        applyFilters({ preserveScroll: true });
    }
    document.querySelectorAll('.view-btn').forEach(btn => {
        btn.addEventListener('click', () => setViewMode(btn.dataset.view));
    });
    document.querySelectorAll('.view-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.view === currentViewMode);
    });

    /* ==================== 点灯 / 定位 ==================== */
    async function locateSlot(boxId, ledId, title, sub = '') {
        const box = Number(boxId);
        const led = Number(ledId);
        if (!Number.isInteger(box) || !Number.isInteger(led)) {
            showActionToast('货位编号无效，无法定位', 'warning');
            return;
        }
        showGlobalToast(true, title || `Box ${box} / Pos ${led}`, sub, box, led);
        if (itemlibSerialConnected) {
            try {
                await sendItemlibLightCommand(box, led);
            } catch (error) {
                showActionToast(`点灯命令发送失败: ${error.message}`, 'error');
            }
        }
    }

    function locateComponent(key) {
        const d = allComponents[key];
        if (!d) return;
        const sub = [d.footprint, d.voltage, key].filter(Boolean).join(' · ');
        locateSlot(d.box_id, d.led_id, d.parameter || key, sub);
    }

    /* ==================== 列表交互（快速改位 / 点灯 / 交换 / 删除 / 编辑） ==================== */
    function updateSwapBanner() {
        const banner = document.getElementById('swap-banner');
        const text = document.getElementById('swap-banner-text');
        if (!swapPendingKey || !allComponents[swapPendingKey]) {
            swapPendingKey = null;
            banner.hidden = true;
            return;
        }
        const d = allComponents[swapPendingKey];
        text.textContent = `交换模式：已选中 "${d.parameter || swapPendingKey}" (Box ${d.box_id} / Pos ${d.led_id})，请点击另一元件的交换按钮完成互换`;
        banner.hidden = false;
    }

    function cancelSwapMode() {
        swapPendingKey = null;
        updateSwapBanner();
        applyFilters({ preserveScroll: true });
    }

    document.getElementById('cancel-swap-btn').addEventListener('click', cancelSwapMode);

    async function handleInlineSlotChange(e) {
        const inp = e.target.closest('[data-edit]');
        if (!inp) return;
        const row = inp.closest('[data-key]');
        if (!row) return;
        const key = row.dataset.key;
        const val = parseInt(inp.value, 10);
        if (Number.isNaN(val)) {
            inp.value = inp.dataset.edit === 'box' ? allComponents[key].box_id : allComponents[key].led_id;
            return;
        }
        const details = inp.dataset.edit === 'box' ? { box_id: val } : { led_id: val };
        try {
            const r = await fetch(apiUrl('/api/update'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ component_name: key, details })
            }).then(res => res.json());

            if (r.success) {
                allComponents[key] = { ...allComponents[key], ...details };
                refreshLocalViews(true);
                showActionToast(`已更新 ${key} 货位为 Box ${allComponents[key].box_id} / Pos ${allComponents[key].led_id}`, 'success');
            } else {
                showActionToast('更新失败: ' + r.error, 'error');
                await loadComponents({ preserveScroll: true });
            }
        } catch (err) {
            showActionToast('网络错误: ' + err.message, 'error');
            await loadComponents({ preserveScroll: true });
        }
    }
    listContainer.addEventListener('change', handleInlineSlotChange);

    async function handleDeleteComponent(key) {
        const d = allComponents[key];
        const ok = await showConfirm({
            title: '删除元件',
            message: `确定从元件库中永久删除 "${d?.parameter || key}" 吗？`,
            detail: `ID: ${key}\n货位: Box ${d?.box_id ?? '-'} / Pos ${d?.led_id ?? '-'}${d?.footprint ? '\n封装: ' + d.footprint : ''}`,
            confirmText: '确认删除',
            danger: true
        });
        if (!ok) return;

        try {
            const r = await fetch(apiUrl('/api/delete'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ component_name: key })
            }).then(res => res.json());

            if (r.success) {
                delete allComponents[key];
                if (editingKey === key) exitEditMode();
                if (swapPendingKey === key) cancelSwapMode();
                refreshLocalViews(true);
                findNextLedId(false);
                showActionToast(`已删除元件 ${key}`, 'success');
            } else {
                showActionToast('删除失败: ' + r.error, 'error');
            }
        } catch (err) {
            showActionToast('网络错误: ' + err.message, 'error');
        }
    }

    async function handleSwapClick(key) {
        if (!swapPendingKey) {
            swapPendingKey = key;
            updateSwapBanner();
            applyFilters({ preserveScroll: true });
            return;
        }
        if (swapPendingKey === key) {
            cancelSwapMode();
            return;
        }
        const n1 = swapPendingKey;
        const n2 = key;
        const d1 = allComponents[n1];
        const d2 = allComponents[n2];
        const ok = await showConfirm({
            title: '交换货位',
            message: '确定互换这两个元件的物理存放位置吗？',
            detail: `${d1?.parameter || n1} (${n1})  Box ${d1?.box_id} / Pos ${d1?.led_id}\n⇄\n${d2?.parameter || n2} (${n2})  Box ${d2?.box_id} / Pos ${d2?.led_id}`,
            confirmText: '确认交换'
        });
        if (ok) {
            try {
                const r = await fetch(apiUrl('/api/swap_components'), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name1: n1, name2: n2 })
                }).then(res => res.json());
                if (r.success) {
                    const b1 = d1.box_id, l1 = d1.led_id;
                    d1.box_id = d2.box_id; d1.led_id = d2.led_id;
                    d2.box_id = b1; d2.led_id = l1;
                    showActionToast(`已交换 ${n1} 与 ${n2} 的货位`, 'success');
                } else {
                    showActionToast('交换失败: ' + r.error, 'error');
                }
            } catch (err) {
                showActionToast('网络错误: ' + err.message, 'error');
            }
        }
        swapPendingKey = null;
        updateSwapBanner();
        refreshLocalViews(true);
    }

    listContainer.addEventListener('click', async e => {
        const row = e.target.closest('[data-key]');
        if (!row) return;
        const key = row.dataset.key;

        if (e.target.closest('[data-locate]')) {
            locateComponent(key);
            return;
        }
        if (e.target.closest('[data-del]')) {
            await handleDeleteComponent(key);
            return;
        }
        if (e.target.closest('[data-swap]')) {
            await handleSwapClick(key);
            return;
        }
        if (e.target.closest('[data-edit]')) return;
        if (e.target.closest('[data-note]')) {
            const noteEl = e.target.closest('[data-note]');
            noteEl.classList.toggle('collapsed');
            noteEl.classList.toggle('expanded');
            return;
        }

        enterEditMode(key);
        row.classList.add('flash');
        setTimeout(() => row.classList.remove('flash'), 1200);
    });

    /* ==================== 表单模式（新增 / 编辑） & 货位检测 ==================== */
    function setFormModeUi(isEditing) {
        formModeBadge.textContent = isEditing ? `编辑中 · ${editingKey}` : '新增模式';
        formModeBadge.classList.toggle('editing', isEditing);
        formTitle.textContent = isEditing ? '编辑元件信息' : '录入新元件';
        formSubtitle.textContent = isEditing
            ? '修改后点击“保存修改”，或退出编辑回到新增'
            : '每个元件对应一个 料盒(box_id) 与 位置(pos_id)';
        exitEditBtn.hidden = !isEditing;

        if (isEditing) {
            updateBtn.hidden = false;
            addBtn.textContent = '＋ 另存为新元件';
            addBtn.className = 'btn btn-ghost';
            updateBtn.className = 'btn btn-amber';
        } else {
            updateBtn.hidden = true;
            addBtn.textContent = '＋ 添加为新元件';
            addBtn.className = 'btn btn-primary';
        }
    }

    function enterEditMode(key) {
        const d = allComponents[key];
        if (!d) return;
        editingKey = key;
        setFormCollapsed(false);
        setFormModeUi(true);

        compNameInput.value = key;
        boxIdInput.value = d.box_id ?? '';
        ledIdInput.value = d.led_id ?? '';
        paramInput.value = d.parameter || '';
        voltageInput.value = d.voltage || '';
        footprintInput.value = d.footprint || '';
        noteInput.value = d.note || '';
        lastFetchedData = null;
        document.getElementById('lcsc-result').style.display = 'none';

        syncUnitChipHighlight();
        updateSlotHint();
        applyFilters({ preserveScroll: true });
    }

    function exitEditMode(keepLocation = false) {
        const prevBox = boxIdInput.value;
        const prevFp = footprintInput.value;
        editingKey = null;
        lastFetchedData = null;
        setFormModeUi(false);

        compNameInput.value = generateRandomID();
        if (!keepLocation) {
            paramInput.value = '';
            voltageInput.value = '';
            noteInput.value = '';
        } else {
            boxIdInput.value = prevBox;
            footprintInput.value = prevFp;
        }
        document.getElementById('lcsc-result').style.display = 'none';
        syncUnitChipHighlight();
        updateSlotHint();
        applyFilters({ preserveScroll: true });
    }

    function enterAddModeWithPrefill(prefill = {}) {
        switchView('management-panel');
        setFormCollapsed(false);
        editingKey = null;
        lastFetchedData = null;
        setFormModeUi(false);

        compNameInput.value = generateRandomID();
        paramInput.value = prefill.parameter ?? '';
        footprintInput.value = prefill.footprint ?? '';
        voltageInput.value = prefill.voltage ?? '';
        noteInput.value = prefill.note ?? '';
        if (prefill.box_id !== undefined && prefill.box_id !== null) {
            boxIdInput.value = prefill.box_id;
        }
        if (prefill.led_id !== undefined && prefill.led_id !== null) {
            ledIdInput.value = prefill.led_id;
            lastAutoBoxId = Number(prefill.box_id);
        } else if (boxIdInput.value) {
            findNextLedId(true);
        }

        document.getElementById('lcsc-result').style.display = 'none';
        syncUnitChipHighlight();
        updateSlotHint();
        applyFilters({ preserveScroll: true });

        if (!paramInput.value) paramInput.focus();
        else boxIdInput.focus();
    }

    exitEditBtn.addEventListener('click', () => exitEditMode(false));
    document.getElementById('regen-id-btn').addEventListener('click', () => {
        compNameInput.value = generateRandomID();
    });

    function findFirstEmptySlot(boxId) {
        const box = Number(boxId);
        if (Number.isNaN(box)) return 1;
        const used = new Set();
        let max = 0;
        for (const d of Object.values(allComponents)) {
            if (Number(d.box_id) === box) {
                const pos = Number(d.led_id);
                if (Number.isInteger(pos) && pos > 0) {
                    used.add(pos);
                    if (pos > max) max = pos;
                }
            }
        }
        for (let i = 1; i <= 81; i++) {
            if (!used.has(i)) return i;
        }
        return max + 1;
    }

    function findNextLedId(force) {
        const box = parseInt(boxIdInput.value, 10);
        if (Number.isNaN(box)) return;
        if (!force && box === lastAutoBoxId && ledIdInput.value !== '') return;
        ledIdInput.value = findFirstEmptySlot(box);
        lastAutoBoxId = box;
        updateSlotHint();
    }

    function updateSlotHint() {
        const box = parseInt(boxIdInput.value, 10);
        const led = parseInt(ledIdInput.value, 10);
        if (Number.isNaN(box) || Number.isNaN(led)) {
            slotHintEl.className = 'slot-hint';
            slotHintMsg.textContent = '输入料盒与位置编号后自动检查空位';
            fillEmptySlotBtn.hidden = true;
            return;
        }

        const occupants = (slotMap.get(slotKey(box, led)) || []).filter(k => k !== editingKey);
        if (occupants.length === 0) {
            slotHintEl.className = 'slot-hint ok';
            slotHintMsg.textContent = `Box ${box} / Pos ${led} 当前空闲可用`;
            fillEmptySlotBtn.hidden = true;
        } else {
            const first = allComponents[occupants[0]];
            const preview = first?.parameter || occupants[0];
            slotHintEl.className = 'slot-hint warn';
            slotHintMsg.textContent = `货位已占用 (${occupants.length})：${preview}${occupants.length > 1 ? ' 等' : ''}`;
            fillEmptySlotBtn.hidden = false;
        }
    }

    boxIdInput.addEventListener('input', () => {
        if (!editingKey) findNextLedId(false);
        updateSlotHint();
    });
    ledIdInput.addEventListener('input', updateSlotHint);
    fillEmptySlotBtn.addEventListener('click', () => {
        const box = parseInt(boxIdInput.value, 10);
        if (Number.isNaN(box)) {
            boxIdInput.value = 1;
        }
        ledIdInput.value = findFirstEmptySlot(parseInt(boxIdInput.value, 10));
        updateSlotHint();
    });

    /* ==================== 表单提交（新增 / 保存修改） ==================== */
    function collectDetails(existing) {
        const fetched = lastFetchedData || {};
        return {
            box_id: parseInt(boxIdInput.value, 10),
            led_id: parseInt(ledIdInput.value, 10),
            parameter: paramInput.value.trim(),
            voltage: voltageInput.value.trim(),
            footprint: footprintInput.value.trim(),
            note: noteInput.value.trim(),
            type: fetched.功能类型 || (existing && existing.type) || 'N/A',
            work_voltage: fetched.工作电压 || (existing && existing.work_voltage) || 'N/A',
            out_voltage: fetched.输出电压 || (existing && existing.out_voltage) || 'N/A',
            out_current: fetched.输出电流 || (existing && existing.out_current) || 'N/A',
            category: fetched.类目 || (existing && existing.category) || 'N/A'
        };
    }

    async function addNewComponent() {
        let name = compNameInput.value.trim();
        if (!name) {
            name = generateRandomID();
            compNameInput.value = name;
        }
        if (editingKey && name === editingKey) {
            // 另存为新元件时避免和原 ID 冲突
            name = generateRandomID();
            compNameInput.value = name;
        }

        const details = collectDetails();
        if (Number.isNaN(details.box_id) || Number.isNaN(details.led_id)) {
            showActionToast('请填写有效的料盒与位置编号', 'warning');
            return;
        }

        const dup = Object.entries(allComponents).filter(([, c]) =>
            (c.parameter || '').toLowerCase() === details.parameter.toLowerCase() &&
            (c.voltage || '').toLowerCase() === (details.voltage || '').toLowerCase() &&
            (c.footprint || '').toLowerCase() === details.footprint.toLowerCase()
        );
        if (dup.length) {
            const lines = dup.slice(0, 6).map(([k, c]) =>
                `${c.parameter} | ${c.footprint || '-'}${c.voltage ? ' | ' + c.voltage : ''} → Box ${c.box_id}, Pos ${c.led_id} (${k})`
            ).join('\n');
            const ok = await showConfirm({
                title: '发现相同规格元件',
                message: `库中已存在 ${dup.length} 条相同参数/封装/电压的记录，是否仍要新增？`,
                detail: lines,
                confirmText: '继续添加'
            });
            if (!ok) return;
        }

        try {
            const r = await fetch(apiUrl('/api/add'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ component_name: name, details })
            }).then(res => res.json());

            if (r.success) {
                allComponents[name] = details;
                const box = details.box_id;
                const fp = details.footprint;
                editingKey = null;
                setFormModeUi(false);

                form.reset();
                boxIdInput.value = box;
                footprintInput.value = fp;
                compNameInput.value = generateRandomID();
                lastFetchedData = null;
                lastAutoBoxId = box;
                document.getElementById('lcsc-result').style.display = 'none';

                refreshLocalViews(true);
                findNextLedId(true);
                syncUnitChipHighlight();
                showActionToast(`已添加元件 ${details.parameter || name} (Box ${box} / Pos ${details.led_id})`, 'success');
            } else {
                showActionToast('添加失败: ' + r.error, 'error');
                if (r.error && r.error.includes('已存在')) compNameInput.value = generateRandomID();
            }
        } catch (err) {
            showActionToast('网络错误: ' + err.message, 'error');
        }
    }

    async function saveEditComponent() {
        const targetKey = editingKey || compNameInput.value.trim();
        if (!targetKey) {
            showActionToast('请先选择要更新的元件', 'warning');
            return;
        }
        if (!allComponents[targetKey]) {
            showActionToast(`元件库中不存在 "${targetKey}"`, 'warning');
            return;
        }
        const details = collectDetails(allComponents[targetKey]);
        if (Number.isNaN(details.box_id) || Number.isNaN(details.led_id)) {
            showActionToast('请填写有效的料盒与位置编号', 'warning');
            return;
        }

        try {
            const r = await fetch(apiUrl('/api/update'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ component_name: targetKey, details })
            }).then(res => res.json());

            if (r.success) {
                allComponents[targetKey] = { ...allComponents[targetKey], ...details };
                refreshLocalViews(true);
                showActionToast(`已保存对 ${details.parameter || targetKey} 的修改`, 'success');
            } else {
                showActionToast('更新失败: ' + r.error, 'error');
            }
        } catch (err) {
            showActionToast('网络错误: ' + err.message, 'error');
        }
    }

    form.addEventListener('submit', async e => {
        e.preventDefault();
        if (editingKey) await saveEditComponent();
        else await addNewComponent();
    });

    addBtn.addEventListener('click', e => {
        if (editingKey) {
            e.preventDefault();
            addNewComponent();
        }
    });

    updateBtn.addEventListener('click', saveEditComponent);

    /* ==================== 快捷单位 / 封装 / 电压芯片 ==================== */
    const UNIT_SUFFIX_RE = /(pF|nF|uF|nH|uH|[RKMΩ])$/i;

    function syncUnitChipHighlight() {
        const val = paramInput.value.trim();
        const m = val.match(UNIT_SUFFIX_RE);
        const currentUnit = m ? m[1].toLowerCase() : '';
        document.querySelectorAll('.chip-btn[data-unit]').forEach(btn => {
            btn.classList.toggle('selected', currentUnit !== '' && btn.dataset.unit.toLowerCase() === currentUnit);
        });
    }

    document.querySelectorAll('.chip-btn[data-unit]').forEach(btn => {
        btn.addEventListener('click', () => {
            const unit = btn.dataset.unit;
            const raw = paramInput.value.trim();
            const m = raw.match(UNIT_SUFFIX_RE);
            if (m) {
                if (m[1].toLowerCase() === unit.toLowerCase()) {
                    paramInput.value = raw.slice(0, -m[1].length);
                } else {
                    paramInput.value = raw.slice(0, -m[1].length) + unit;
                }
            } else {
                paramInput.value = raw + unit;
            }
            syncUnitChipHighlight();
            paramInput.focus();
        });
    });

    paramInput.addEventListener('input', syncUnitChipHighlight);

    document.querySelectorAll('.chip-btn[data-fp]').forEach(btn => {
        btn.addEventListener('click', () => { footprintInput.value = btn.dataset.fp; });
    });

    document.querySelectorAll('.chip-btn[data-volt]').forEach(btn => {
        btn.addEventListener('click', () => { voltageInput.value = btn.dataset.volt; });
    });

    voltageInput.addEventListener('blur', () => {
        const v = voltageInput.value.trim().replace(/V/gi, '').trim();
        if (v === '') {
            voltageInput.value = '';
        } else if (!Number.isNaN(Number(v))) {
            voltageInput.value = v + 'V';
        }
    });

    /* ==================== 排序 & 搜索控制 ==================== */
    document.getElementById('sort-selector').addEventListener('click', e => {
        const b = e.target.closest('.sort-badge');
        if (!b) return;
        document.querySelectorAll('.sort-badge').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
        currentSortCriteria = b.dataset.criteria;
        applyFilters();
    });

    document.getElementById('dir-toggle-btn').addEventListener('click', () => {
        currentSortDirection = currentSortDirection === 'asc' ? 'desc' : 'asc';
        document.getElementById('dir-icon').textContent = currentSortDirection === 'asc' ? '↑' : '↓';
        document.getElementById('dir-text').textContent = currentSortDirection === 'asc' ? '正序' : '倒序';
        applyFilters();
    });

    function scheduleFilter() {
        clearTimeout(filterTimer);
        syncSearchUi();
        filterTimer = setTimeout(() => applyFilters(), 150);
    }

    function setFilterValue(field, value, shouldApply = true) {
        searchFilters[field] = value;
        const input = document.getElementById(field === 'query' ? 'search-query' : `search-${field}`);
        if (input && input.value !== value) input.value = value;
        if (shouldApply) {
            clearTimeout(filterTimer);
            applyFilters();
        }
    }

    const bindFilter = (id, field) => document.getElementById(id).addEventListener('input', e => {
        searchFilters[field] = e.target.value;
        scheduleFilter();
    });

    bindFilter('search-query', 'query');
    bindFilter('search-parameter', 'parameter');
    bindFilter('search-voltage', 'voltage');
    bindFilter('search-footprint', 'footprint');
    bindFilter('search-boxid', 'boxid');
    bindFilter('search-note', 'note');
    bindFilter('search-min', 'min');
    bindFilter('search-max', 'max');

    document.getElementById('filter-toggle').addEventListener('click', () => {
        const panel = document.getElementById('advanced-search');
        const willOpen = panel.hidden;
        panel.hidden = !willOpen;
        document.getElementById('filter-toggle').setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        document.getElementById('filter-chevron').textContent = willOpen ? '⌃' : '⌄';
        persistUiState('ui-advanced-search-open', willOpen ? '1' : '0');
    });

    document.getElementById('clear-query-btn').addEventListener('click', () => {
        setFilterValue('query', '');
        document.getElementById('search-query').focus();
    });

    document.getElementById('clear-search-btn').addEventListener('click', () => {
        clearTimeout(filterTimer);
        for (const field of Object.keys(searchFilters)) setFilterValue(field, '', false);
        quickBoxFilter = 'all';
        renderQuickBoxPills();
        applyFilters();
        document.getElementById('search-query').focus();
    });

    document.getElementById('active-filters').addEventListener('click', e => {
        if (e.target.closest('[data-clear-quick]')) {
            quickBoxFilter = 'all';
            renderQuickBoxPills();
            applyFilters();
            return;
        }
        const chip = e.target.closest('[data-filter]');
        if (!chip) return;
        setFilterValue(chip.dataset.filter, '');
    });

    document.getElementById('search-query').addEventListener('keydown', e => {
        if (e.key === 'Escape' && searchFilters.query) {
            e.preventDefault();
            setFilterValue('query', '');
        }
    });

    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && swapPendingKey) {
            cancelSwapMode();
            return;
        }
        const target = e.target;
        const isTyping = /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable;
        if (e.key === '/' && !isTyping && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            switchView('management-panel');
            document.getElementById('search-query').focus();
        }
    });

    /* ==================== 立创商城参数抓取 ==================== */
    const lcscBtn = document.getElementById('search-lcsc-btn');
    lcscBtn.addEventListener('click', async () => {
        const kw = paramInput.value.trim();
        if (!kw) {
            showActionToast('请先在参数框输入 立创编号(Cxxxx) / 型号 / 商品链接', 'warning');
            paramInput.focus();
            return;
        }
        lcscBtn.disabled = true;
        lcscBtn.textContent = '搜索中…';
        try {
            const r = await fetch('/api/crawl_lcsc?keyword=' + encodeURIComponent(kw)).then(res => res.json());
            if (r.success) {
                lastFetchedData = r;
                if (r.footprint && !footprintInput.value.trim()) footprintInput.value = r.footprint;
                if (r.工作电压 && r.工作电压 !== 'N/A' && !voltageInput.value.trim()) voltageInput.value = r.工作电压;
                renderLcsc(r);
                noteInput.value = buildNote(r);
                showActionToast(`已获取 ${r.lcsc_code || kw} 规格参数`, 'success');
            } else {
                renderLcscError(r.error || '未找到');
            }
        } catch (err) {
            renderLcscError('网络错误: ' + err.message);
        } finally {
            lcscBtn.disabled = false;
            lcscBtn.textContent = '搜索立创';
        }
    });

    function buildNote(r) {
        let n = `【${r.lcsc_code || ''} ${r.product_name || ''}】${r.brand ? ' · ' + r.brand : ''}\n`;
        n += `【类目】${r.类目 || r.catalog || ''}\n`;
        const ps = Object.entries(r.params || {}).slice(0, 12).map(([k, v]) => `• ${k}: ${v}`);
        if (ps.length) n += `【参数】\n${ps.join('\n')}\n`;
        if (r.description && r.description !== 'N/A') n += `【描述】${r.description}`;
        return n;
    }

    function renderLcsc(r) {
        const box = document.getElementById('lcsc-result');
        const params = Object.entries(r.params || {})
            .map(([k, v]) => `<span class="lcsc-param"><b>${escapeHtml(k)}</b>: ${escapeHtml(v)}</span>`)
            .join('');
        box.innerHTML = `<div class="lcsc-card">
            <div class="lcsc-top">
                ${r.image ? `<img src="${escapeHtml(r.image)}" alt="" onerror="this.style.display='none'">` : ''}
                <div>
                    <div class="lcsc-title">${escapeHtml(r.product_name || '')}</div>
                    <div class="lcsc-meta">${escapeHtml(r.lcsc_code || '')} · ${escapeHtml(r.brand || '')} · ${escapeHtml(r.catalog || '')}</div>
                </div>
            </div>
            ${params ? `<div class="lcsc-params">${params}</div>` : ''}
            <div class="lcsc-links">
                ${r.product_url ? `<a href="${escapeHtml(r.product_url)}" target="_blank" rel="noopener">商品页 ↗</a>` : ''}
                ${r.datasheet ? `<a href="${escapeHtml(r.datasheet)}" target="_blank" rel="noopener">数据手册 ↗</a>` : ''}
                ${r.stock != null ? `<span style="color:var(--text-muted)">库存 ${escapeHtml(r.stock)}</span>` : ''}
            </div>
        </div>`;
        box.style.display = 'block';
    }

    function renderLcscError(msg) {
        const box = document.getElementById('lcsc-result');
        box.innerHTML = `<div class="lcsc-card error">
            <div style="font-weight:700;color:var(--red);font-size:12.5px;">立创抓取未成功</div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:4px;white-space:pre-wrap;">${escapeHtml(msg)}</div>
        </div>`;
        box.style.display = 'block';
    }

    /* ==================== 9x9 料盒物理货位可视化 ==================== */
    const boxmapSearchInput = document.getElementById('boxmap-search-input');
    boxmapSearchInput.addEventListener('input', e => {
        boxmapQuery = e.target.value.trim();
        renderBoxMap();
    });

    function itemMatchesBoxSearch(key, d, query) {
        if (!query) return false;
        return matchesGlobalQuery(key, d, query);
    }

    function renderBoxMap() {
        const tabsEl = document.getElementById('boxmap-tabs');
        const gridEl = document.getElementById('slot-grid');
        const extraWrap = document.getElementById('extra-slots-wrap');
        const extraGrid = document.getElementById('extra-slot-grid');
        const summaryEl = document.getElementById('boxmap-summary');

        const boxes = boxStats.length ? boxStats : [{ boxId: 1, count: 0, occupiedCount: 0, conflictCount: 0, items: [] }];
        if (activeBoxId === null || !boxes.some(b => b.boxId === activeBoxId)) {
            activeBoxId = boxes[0].boxId;
        }

        // 渲染料盒 Tab
        tabsEl.innerHTML = boxes.map(b => {
            const matchCount = boxmapQuery
                ? b.items.filter(({ key, d }) => itemMatchesBoxSearch(key, d, boxmapQuery)).length
                : 0;
            return `<button type="button" class="box-tab ${b.boxId === activeBoxId ? 'active' : ''}" data-box-tab="${escapeHtml(b.boxId)}">
                <span>Box ${escapeHtml(b.boxId)}</span>
                <span class="tab-ratio">${b.occupiedCount}/81</span>
                ${b.conflictCount > 0 ? '<span class="tab-dot" title="存在货位冲突"></span>' : ''}
                ${matchCount > 0 ? `<span class="tab-match">${matchCount}</span>` : ''}
            </button>`;
        }).join('');

        const currentBox = boxes.find(b => b.boxId === activeBoxId) || boxes[0];
        const bySlot = new Map();
        const extraSlots = new Map();

        for (const item of currentBox.items) {
            const led = Number(item.d.led_id);
            if (Number.isInteger(led) && led >= 1 && led <= 81) {
                if (!bySlot.has(led)) bySlot.set(led, []);
                bySlot.get(led).push(item);
            } else {
                const k = String(item.d.led_id ?? '?');
                if (!extraSlots.has(k)) extraSlots.set(k, []);
                extraSlots.get(k).push(item);
            }
        }

        summaryEl.textContent = `Box ${currentBox.boxId} · 已用 ${currentBox.occupiedCount}/81 · 共 ${currentBox.count} 条记录`;

        const hasQuery = Boolean(boxmapQuery);
        let gridHtml = '';
        for (let pos = 1; pos <= 81; pos++) {
            const items = bySlot.get(pos) || [];
            const isSelected = selectedSlot && selectedSlot.boxId === currentBox.boxId && selectedSlot.ledId === pos;
            const isMatched = hasQuery && items.some(({ key, d }) => itemMatchesBoxSearch(key, d, boxmapQuery));
            const isDimmed = hasQuery && !isMatched;

            if (!items.length) {
                gridHtml += `<button type="button" class="slot-cell empty ${isSelected ? 'selected' : ''} ${isDimmed ? 'dimmed' : ''}" data-slot-pos="${pos}">
                    <div class="slot-cell-head"><span class="slot-num">#${pos}</span></div>
                    <div class="slot-add-hint">＋ 录入</div>
                </button>`;
            } else {
                const first = items[0].d;
                const isConflict = items.length > 1;
                gridHtml += `<button type="button" class="slot-cell filled ${isConflict ? 'conflict' : ''} ${isSelected ? 'selected' : ''} ${isMatched ? 'matched' : ''} ${isDimmed ? 'dimmed' : ''}" data-slot-pos="${pos}">
                    <div class="slot-cell-head">
                        <span class="slot-num">#${pos}</span>
                        ${isConflict ? `<span class="slot-dup">×${items.length}</span>` : ''}
                    </div>
                    <div class="slot-param" title="${escapeHtml(first.parameter || '')}">${escapeHtml(first.parameter || items[0].key)}</div>
                    <div class="slot-fp">${escapeHtml(first.footprint || items[0].key)}</div>
                </button>`;
            }
        }
        gridEl.innerHTML = gridHtml;

        if (extraSlots.size > 0) {
            extraWrap.hidden = false;
            let extraHtml = '';
            for (const [posStr, items] of extraSlots.entries()) {
                const first = items[0].d;
                const isConflict = items.length > 1;
                extraHtml += `<button type="button" class="slot-cell filled ${isConflict ? 'conflict' : ''}" data-slot-pos="${escapeHtml(posStr)}">
                    <div class="slot-cell-head"><span class="slot-num">#${escapeHtml(posStr)}</span></div>
                    <div class="slot-param">${escapeHtml(first.parameter || items[0].key)}</div>
                    <div class="slot-fp">${escapeHtml(first.footprint || '')}</div>
                </button>`;
            }
            extraGrid.innerHTML = extraHtml;
        } else {
            extraWrap.hidden = true;
            extraGrid.innerHTML = '';
        }

        renderSlotInspector();
    }

    function renderSlotInspector() {
        const titleEl = document.getElementById('inspector-title');
        const subEl = document.getElementById('inspector-subtitle');
        const bodyEl = document.getElementById('inspector-body');
        const locateBtn = document.getElementById('inspector-locate-btn');

        if (!selectedSlot) {
            titleEl.textContent = '货位详情';
            subEl.textContent = '点击左侧任意格子查看详情或录入';
            locateBtn.hidden = true;
            bodyEl.innerHTML = '<div class="inspector-empty">从左侧 9×9 网格选择一个货位</div>';
            return;
        }

        const { boxId, ledId } = selectedSlot;
        const keys = slotMap.get(slotKey(boxId, ledId)) || [];
        titleEl.textContent = `Box ${boxId} / Pos ${ledId}`;

        if (!keys.length) {
            subEl.textContent = '该货位当前空闲';
            locateBtn.hidden = true;
            bodyEl.innerHTML = `
                <div class="inspector-empty">
                    <div style="margin-bottom:12px;">Box ${escapeHtml(boxId)} · Pos ${escapeHtml(ledId)} 暂无元件</div>
                    <button type="button" class="btn btn-primary" id="inspector-add-here-btn">＋ 在此货位录入元件</button>
                </div>
            `;
            return;
        }

        subEl.textContent = keys.length > 1 ? `注意：该货位存在 ${keys.length} 条冲突记录` : '已存放 1 个元件';
        locateBtn.hidden = false;

        bodyEl.innerHTML = keys.map(key => {
            const d = allComponents[key];
            if (!d) return '';
            const badges = buildBadgesHtml(d);
            return `<div class="inspector-item" data-inspector-key="${escapeHtml(key)}">
                <div>
                    <div class="inspector-item-title">${escapeHtml(d.parameter || '—')}${d.footprint ? ` · ${escapeHtml(d.footprint)}` : ''}</div>
                    <div class="inspector-item-sub">ID: ${escapeHtml(key)}</div>
                </div>
                ${badges ? `<div class="badges">${badges}</div>` : ''}
                ${d.note && d.note.trim() ? `<div class="inspector-note">${escapeHtml(d.note)}</div>` : ''}
                <div class="btn-row">
                    <button type="button" class="btn btn-sm btn-ghost" data-ins-edit="${escapeHtml(key)}">编辑</button>
                    <button type="button" class="btn btn-sm btn-ghost" data-ins-swap="${escapeHtml(key)}">交换</button>
                    <button type="button" class="btn btn-sm btn-danger" data-ins-del="${escapeHtml(key)}">删除</button>
                </div>
            </div>`;
        }).join('');
    }

    document.getElementById('boxmap-tabs').addEventListener('click', e => {
        const tab = e.target.closest('[data-box-tab]');
        if (!tab) return;
        activeBoxId = Number(tab.dataset.boxTab);
        selectedSlot = null;
        renderBoxMap();
    });

    document.getElementById('boxmap-panel').addEventListener('click', e => {
        const cell = e.target.closest('[data-slot-pos]');
        if (!cell) return;
        const pos = Number(cell.dataset.slotPos);
        const boxId = activeBoxId;
        const keys = slotMap.get(slotKey(boxId, pos)) || [];

        if (!keys.length) {
            enterAddModeWithPrefill({ box_id: boxId, led_id: pos });
            return;
        }

        selectedSlot = { boxId, ledId: pos };
        renderBoxMap();

        if (document.getElementById('boxmap-auto-light').checked) {
            const firstKey = keys[0];
            const first = allComponents[firstKey];
            const sub = [first?.footprint, first?.voltage, firstKey].filter(Boolean).join(' · ');
            locateSlot(boxId, pos, first?.parameter || firstKey, sub);
        }
    });

    document.getElementById('inspector-locate-btn').addEventListener('click', () => {
        if (!selectedSlot) return;
        const { boxId, ledId } = selectedSlot;
        const keys = slotMap.get(slotKey(boxId, ledId)) || [];
        if (!keys.length) return;
        locateComponent(keys[0]);
    });

    document.getElementById('inspector-body').addEventListener('click', async e => {
        if (e.target.id === 'inspector-add-here-btn' && selectedSlot) {
            enterAddModeWithPrefill({ box_id: selectedSlot.boxId, led_id: selectedSlot.ledId });
            return;
        }
        const editBtn = e.target.closest('[data-ins-edit]');
        if (editBtn) {
            const key = editBtn.dataset.insEdit;
            switchView('management-panel');
            enterEditMode(key);
            return;
        }
        const swapBtn = e.target.closest('[data-ins-swap]');
        if (swapBtn) {
            const key = swapBtn.dataset.insSwap;
            switchView('management-panel');
            await handleSwapClick(key);
            return;
        }
        const delBtn = e.target.closest('[data-ins-del]');
        if (delBtn) {
            await handleDeleteComponent(delBtn.dataset.insDel);
            renderBoxMap();
        }
    });

    /* ==================== BOM 上传与元信息 ==================== */
    const bomUploadInput = document.getElementById('bom-upload-input');
    document.getElementById('sidebar-import-bom-btn').addEventListener('click', () => bomUploadInput.click());
    document.getElementById('bom-topbar-import-btn').addEventListener('click', () => bomUploadInput.click());
    document.getElementById('bom-topbar-refresh-btn').addEventListener('click', () => {
        bomFrame.src = '/bom_view?' + Date.now();
        refreshBomInfo();
    });

    async function refreshBomInfo() {
        try {
            const info = await fetch('/api/bom_info').then(res => res.json());
            const nameEl = document.getElementById('bom-file-name');
            const sizeEl = document.getElementById('bom-file-size');
            if (info.exists) {
                nameEl.textContent = info.filename || 'InteractiveBOM.html';
                sizeEl.textContent = `${info.size_kb} KB`;
            } else {
                nameEl.textContent = '未导入 BOM 文件';
                sizeEl.textContent = '0 KB';
            }
        } catch (_) {}
    }

    bomUploadInput.addEventListener('change', async event => {
        const file = event.target.files[0];
        if (!file) return;
        const st = document.getElementById('bom-status-text');
        st.textContent = '正在上传…';
        const fd = new FormData();
        fd.append('file', file);
        try {
            const r = await fetch('/api/upload_bom', { method: 'POST', body: fd }).then(res => res.json());
            if (r.success) {
                st.textContent = `已更新: ${r.filename || file.filename}`;
                bomFrame.src = '/bom_view?' + Date.now();
                await refreshBomInfo();
                showActionToast(`BOM 已更新: ${r.filename || file.filename}`, 'success');
            } else {
                st.textContent = '上传失败: ' + r.error;
                showActionToast('BOM 上传失败: ' + r.error, 'error');
            }
        } catch (err) {
            st.textContent = '网络错误';
            showActionToast('BOM 上传网络错误: ' + err.message, 'error');
        } finally {
            bomUploadInput.value = '';
        }
    });

    function renderBomLastMatch(m) {
        lastBomSelection = m;
        const wrap = document.getElementById('bom-last-match');
        if (!m) return;
        if (m.found) {
            wrap.innerHTML = `
                <div class="bom-match-pill ok">
                    <span class="bom-match-text">${escapeHtml(m.name)} → Box ${escapeHtml(m.box_id)} / Pos ${escapeHtml(m.pos_id)}</span>
                </div>
                <button type="button" class="btn btn-sm btn-primary" id="bom-relocate-btn">再点亮</button>
            `;
        } else {
            wrap.innerHTML = `
                <div class="bom-match-pill warn">
                    <span class="bom-match-text">未入库：${escapeHtml(m.name || m.param || '未知器件')}</span>
                </div>
                <button type="button" class="btn btn-sm btn-amber" id="bom-quick-add-btn">＋ 去录入</button>
            `;
        }
    }

    document.getElementById('bom-last-match').addEventListener('click', () => {
        if (!lastBomSelection) return;
        if (lastBomSelection.found) {
            const sub = [lastBomSelection.designators, lastBomSelection.param, lastBomSelection.footprint].filter(Boolean).join(' · ');
            locateSlot(lastBomSelection.box_id, lastBomSelection.pos_id, lastBomSelection.name, sub);
        }
    });

    document.getElementById('bom-panel').addEventListener('click', e => {
        if (e.target.id === 'bom-quick-add-btn' && lastBomSelection) {
            const m = lastBomSelection;
            const paramPrefill = m.lcsc_code || m.param || m.name || '';
            const noteLines = [
                m.name ? `器件型号: ${m.name}` : '',
                m.param ? `规格参数: ${m.param}` : '',
                m.lcsc_code ? `立创编号: ${m.lcsc_code}` : '',
                m.designators ? `BOM 位号: ${m.designators}` : ''
            ].filter(Boolean).join('\n');
            enterAddModeWithPrefill({
                parameter: paramPrefill,
                footprint: m.footprint || '',
                note: noteLines
            });
            showActionToast('已从 BOM 预填信息，可直接搜索立创或选择货位后添加', 'info', 3500);
        }
    });

    /* ==================== JSON 备份导出 ==================== */
    document.getElementById('export-json-btn').addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(allComponents, null, 4)], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const d = new Date();
        const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
        const a = document.createElement('a');
        a.href = url;
        a.download = `components_backup_${stamp}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showActionToast(`已导出 ${Object.keys(allComponents).length} 条元件备份`, 'success');
    });

    /* ==================== Web Serial 点灯主控 ==================== */
    function updateItemlibSerialButton(state) {
        const card = document.getElementById('serial-card');
        const statusText = document.getElementById('serial-status-text');
        const subText = document.getElementById('serial-sub-text');
        const button = document.getElementById('itemlib-serial-button');
        const label = button.querySelector('.btn-label');

        card.classList.toggle('connected', state === 'connected');
        card.classList.toggle('connecting', state === 'connecting');
        button.disabled = state === 'connecting';

        if (state === 'connected') {
            statusText.textContent = '主控已连接';
            subText.textContent = '点击器件自动触发串口点灯';
            if (label) label.textContent = '断开点灯主控';
        } else if (state === 'connecting') {
            statusText.textContent = '正在连接…';
            subText.textContent = '请在浏览器窗口选择串口';
            if (label) label.textContent = '正在连接…';
        } else {
            statusText.textContent = '主控未连接';
            subText.textContent = 'Web Serial · 115200';
            if (label) label.textContent = '连接点灯主控';
        }
    }

    function clearItemlibSerialState() {
        if (itemlibSerialWriter) {
            try { itemlibSerialWriter.releaseLock(); } catch (_) {}
        }
        itemlibSerialWriter = null;
        itemlibSerialPort = null;
        itemlibSerialConnected = false;
        itemlibSerialConnecting = false;
        updateItemlibSerialButton('disconnected');
    }

    async function disconnectItemlibMaster() {
        const port = itemlibSerialPort;
        clearItemlibSerialState();
        if (!port) return;
        try {
            await port.close();
        } catch (error) {
            console.warn('关闭点灯主控串口失败:', error);
        }
    }

    async function connectItemlibMaster() {
        if (itemlibSerialConnected) {
            await disconnectItemlibMaster();
            showActionToast('已断开点灯主控串口', 'info');
            return;
        }
        if (itemlibSerialConnecting) return;
        if (!('serial' in navigator)) {
            showActionToast('当前浏览器不支持 Web Serial，请使用最新版 Chrome 或 Edge', 'warning', 4000);
            return;
        }

        itemlibSerialConnecting = true;
        updateItemlibSerialButton('connecting');
        let port = null;
        try {
            port = await navigator.serial.requestPort();
            await port.open({
                baudRate: 115200,
                dataBits: 8,
                stopBits: 1,
                parity: 'none',
                flowControl: 'none'
            });
            itemlibSerialPort = port;
            itemlibSerialWriter = port.writable.getWriter();
            itemlibSerialConnected = true;
            itemlibSerialConnecting = false;
            updateItemlibSerialButton('connected');
            showActionToast('点灯主控串口连接成功', 'success');
        } catch (error) {
            console.error('连接主控串口失败:', error);
            if (port?.readable || port?.writable) {
                try { await port.close(); } catch (_) {}
            }
            clearItemlibSerialState();
            if (error.name !== 'NotFoundError') {
                showActionToast(`连接点灯主控失败: ${error.message}`, 'error', 4000);
            }
        }
    }

    async function sendItemlibLightCommand(boxId, ledId) {
        if (!itemlibSerialWriter) return;
        const box = Number(boxId);
        const led = Number(ledId);
        if (!Number.isInteger(box) || !Number.isInteger(led)) return;

        const command = `box_id:${box},led_id:${led}\n`;
        try {
            await itemlibSerialWriter.write(new TextEncoder().encode(command));
        } catch (error) {
            await disconnectItemlibMaster();
            throw error;
        }
    }

    document.getElementById('itemlib-serial-button').addEventListener('click', connectItemlibMaster);

    if ('serial' in navigator) {
        navigator.serial.addEventListener('disconnect', event => {
            if (event.target === itemlibSerialPort) {
                clearItemlibSerialState();
                showActionToast('点灯主控串口已断开', 'warning');
            }
        });
    }

    /* ==================== BOM 桥接消息监听 ==================== */
    window.addEventListener('message', e => {
        const m = e.data;
        if (!m || m.source !== 'il-bom-bridge' || m.type !== 'selection') return;
        const sub = [m.designators, m.param, m.footprint].filter(Boolean).join(' · ');
        renderBomLastMatch(m);
        if (m.found) {
            showGlobalToast(true, m.name, sub, m.box_id, m.pos_id);
            sendItemlibLightCommand(m.box_id, m.pos_id).catch(error => {
                console.error('发送点灯命令失败:', error);
            });
        } else {
            showGlobalToast(false, '未找到货位: ' + m.name, sub);
        }
    });

    /* ==================== 仓库切换事件 ==================== */
    const repoSelect = document.getElementById('repo-select');
    const repoAddBtn = document.getElementById('repo-add-btn');

    repoSelect.addEventListener('change', () => switchRepo(repoSelect.value));

    repoAddBtn.addEventListener('click', async () => {
        const name = window.prompt('新仓库名称（例如：螺丝库 / 电容库）：');
        if (!name || !name.trim()) return;
        try {
            const r = await fetch('/api/repos', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: name.trim() })
            }).then(res => res.json());
            if (!r.success) throw new Error(r.error || '创建失败');
            await loadRepos();
            await switchRepo(r.repo.id);
            showActionToast(`已创建并切换到仓库「${r.repo.name}」`, 'success');
        } catch (err) {
            showActionToast('新建仓库失败: ' + err.message, 'error');
        }
    });

    /* ==================== 初始化 ==================== */
    document.addEventListener('DOMContentLoaded', async () => {
        try {
            const sw = localStorage.getItem('rz-sidebar-resizer');
            if (sw) document.documentElement.style.setProperty('--sidebar-width', sw);
            const fw = localStorage.getItem('rz-form-resizer');
            if (fw) document.getElementById('form-section').style.width = fw;
            setSidebarCollapsed(localStorage.getItem('ui-sidebar-collapsed') === '1');
            setFormCollapsed(localStorage.getItem('ui-form-collapsed') === '1');
            if (localStorage.getItem('ui-advanced-search-open') === '1') {
                document.getElementById('filter-toggle').click();
            }
        } catch (_) {}

        setFormModeUi(false);
        compNameInput.value = generateRandomID();
        // 先加载仓库列表（其间会确定 currentRepoId），再拉元件与 BOM 信息
        await loadRepos();
        await Promise.all([loadComponents(), refreshBomInfo()]);
    });
})();
