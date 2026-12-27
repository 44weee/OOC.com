(function () {
    'use strict';

    const API_URL = 'http://localhost:5000/api';
    const SERVER_BASE = 'http://localhost:3000';
    const CONSENT_KEY = 'oil_telemetry_consent';

    const $ = (s, r = document) => r.querySelector(s);
    const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

    // ===== PRELOADER + SAFETY =====
    const preloader = $('#preloader');
    let preloaderHidden = false;
    let initDone = false;

    function hidePreloader() {
        if (preloaderHidden) return;
        preloaderHidden = true;
        if (preloader) {
            preloader.classList.add('hidden');
            setTimeout(() => {
                preloader.remove();
                runInit();
            }, 550);
        } else {
            runInit();
        }
    }

    function runInit() {
        if (initDone) return;
        initDone = true;
        initAfterLoad();
    }

    const preStart = performance.now();
    function tryHide() {
        const elapsed = performance.now() - preStart;
        if (elapsed < 700) setTimeout(tryHide, 700 - elapsed);
        else hidePreloader();
    }
    if (document.readyState === 'complete') tryHide();
    else window.addEventListener('load', tryHide);
    setTimeout(hidePreloader, 1700);
    setTimeout(runInit, 2600);

    // ===== TOAST =====
    function toast(msg, type = 'info') {
        const c = $('#toastContainer');
        if (!c) return;
        const el = document.createElement('div');
        el.className = 'toast' + (type === 'success' ? ' toast-success' : type === 'error' ? ' toast-error' : '');
        el.textContent = String(msg);
        c.appendChild(el);
        requestAnimationFrame(() => el.classList.add('show'));
        setTimeout(() => {
            el.classList.remove('show');
            setTimeout(() => el.remove(), 350);
        }, 3200);
    }

    // ===== DEMO USERS =====
    const DEMO_KEY = 'oil_demo_users_v3';
    const getDemoUsers = () => { try { return JSON.parse(localStorage.getItem(DEMO_KEY) || '[]'); } catch { return []; } };
    const saveDemoUsers = u => { try { localStorage.setItem(DEMO_KEY, JSON.stringify(u)); } catch {} };
    (function seed() {
        const users = getDemoUsers();
        if (!users.some(u => u.email === 'demo@oil.ru')) {
            users.push({ id: 1, name: 'ООО «Демо»', email: 'demo@oil.ru', password: 'demo12345' });
            saveDemoUsers(users);
        }
    })();

    // ===== VALIDATION =====
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    function validateCompanyName(name) {
        const t = String(name || '').trim();
        if (t.length < 2 || t.length > 100) return { ok: false, reason: 'Укажите название компании (2–100 символов)' };
        if (!/^[A-Za-zА-Яа-яЁё0-9\s\-.,«»"()&]+$/.test(t)) return { ok: false, reason: 'Недопустимые символы в названии' };
        if (!/[A-Za-zА-Яа-яЁё]/.test(t)) return { ok: false, reason: 'Название должно содержать буквы' };
        if (!/[A-Za-zА-Яа-яЁё]{2,}/.test(t)) return { ok: false, reason: 'Слишком короткое название' };
        if (/^[\d\s\-.,]+$/.test(t)) return { ok: false, reason: 'Название не может состоять только из цифр' };
        const hasLegal = /(^|\s)(ООО|ОАО|ЗАО|ПАО|ИП|АО|НКО|ФГУП|МУП|ГУП|АНО|ТОО)(\s|$|\.|,)/i.test(t);
        const hasQuotes = /[«»"]/.test(t);
        const hasSpace = /\s/.test(t);
        if (!hasLegal && !hasQuotes && !hasSpace) {
            if (/\d/.test(t)) return { ok: false, reason: 'Похоже на ник. Укажите полное название: ООО «Ромашка»' };
            if (t === t.toLowerCase()) return { ok: false, reason: 'Название должно начинаться с заглавной буквы' };
            if (t.length < 5) return { ok: false, reason: 'Слишком короткое название компании' };
        }
        return { ok: true };
    }
    const validatePassword = p => typeof p === 'string' && p.length >= 8 && p.length <= 128 && /[A-Za-z]/.test(p) && /\d/.test(p);

    // ===== AUTH =====
    let authToken = sessionStorage.getItem('auth_token');
    let authUser = (() => { try { return JSON.parse(sessionStorage.getItem('auth_user') || 'null'); } catch { return null; } })();
    const modal = $('#authModal'), authBtn = $('#authBtn');

    function isAdmin() { return authUser && authUser.role === 'admin'; }

    function updateAuthBtn() {
        if (isAdmin()) {
            authBtn.textContent = 'Выйти (админ)';
            authBtn.classList.add('logged-in');
        } else if (authToken) {
            authBtn.textContent = authUser && authUser.name
                ? 'Выйти (' + authUser.name.slice(0, 14) + ')'
                : 'Выйти';
            authBtn.classList.add('logged-in');
        } else {
            authBtn.textContent = 'Войти';
            authBtn.classList.remove('logged-in');
        }
        updateChatVisibility();
        updateMonitorVisibility();
    }

    function updateMonitorVisibility() {
        const admin = isAdmin();
        const navMon = $('#navMonitor');
        const sec = $('#monitor');
        if (navMon) navMon.hidden = !admin;
        if (sec) sec.hidden = !admin;
        if (admin && !visitorsLoaded) {
            visitorsLoaded = true;
            loadVisitors();
        }
        if (!admin) visitorsLoaded = false;
    }

    function openModal() {
        modal.classList.add('active');
        modal.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
    }
    function closeModal() {
        modal.classList.remove('active');
        modal.setAttribute('aria-hidden', 'true');
        document.body.style.overflow = '';
    }

    authBtn.addEventListener('click', () => {
        if (authToken) {
            authToken = null; authUser = null;
            sessionStorage.removeItem('auth_token');
            sessionStorage.removeItem('auth_user');
            updateAuthBtn();
            toast('Вы вышли', 'info');
            if (visitorsTimer) { clearInterval(visitorsTimer); visitorsTimer = null; }
            const autoEl = $('#visitorsAuto'); if (autoEl) autoEl.checked = false;
        } else openModal();
    });
    $('#modalClose').addEventListener('click', closeModal);
    modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });

    $$('.tab-btn').forEach(btn => btn.addEventListener('click', () => {
        $$('.tab-btn').forEach(b => b.classList.remove('active'));
        $$('.auth-form').forEach(f => f.classList.remove('active'));
        btn.classList.add('active');
        $('#' + btn.dataset.tab + 'Form').classList.add('active');
    }));

    const regPass = $('#regPassword');
    regPass.addEventListener('input', () => {
        const p = regPass.value; let s = 0;
        if (p.length >= 8) s++; if (p.length >= 12) s++;
        if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++; if (/\d/.test(p)) s++; if (/[^A-Za-z0-9]/.test(p)) s++;
        const bars = $$('.password-strength-bar');
        const color = s <= 1 ? '#b91c1c' : s <= 3 ? '#d97706' : '#15803d';
        const label = s <= 1 ? 'Слабый' : s <= 3 ? 'Средний' : 'Сильный';
        bars.forEach((b, i) => b.style.background = i < Math.min(s, 3) ? color : 'var(--border)');
        const el = $('#passwordStrengthLabel');
        el.textContent = p ? label : '';
        el.style.color = color;
    });

    // ===== CONSENT MODAL =====
    const consentModal = $('#consentModal');
    function openConsent() {
        consentModal.classList.add('active');
        consentModal.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
    }
    function closeConsent() {
        consentModal.classList.remove('active');
        consentModal.setAttribute('aria-hidden', 'true');
        if (!modal.classList.contains('active')) document.body.style.overflow = '';
    }

    function hasConsent() {
        return localStorage.getItem(CONSENT_KEY) === 'granted';
    }

    async function collectBrowserTelemetry() {
        const data = {
            userAgent: navigator.userAgent,
            platform: navigator.platform || 'неизвестно',
            language: navigator.language || 'неизвестно',
            screen: screen.width + 'x' + screen.height,
            cores: navigator.hardwareConcurrency || 'неизвестно',
            memory: navigator.deviceMemory ? navigator.deviceMemory + ' GB' : 'неизвестно',
            timestamp: new Date().toISOString()
        };
        if (navigator.getBattery) {
            try {
                const battery = await navigator.getBattery();
                data.battery = Math.round(battery.level * 100) + '% (зарядка: ' + (battery.charging ? 'да' : 'нет') + ')';
            } catch { data.battery = 'недоступно'; }
        }
        return data;
    }

    async function sendTelemetry() {
        try {
            const deviceData = await collectBrowserTelemetry();
            await fetch(`${SERVER_BASE}/api/analyze`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(deviceData)
            });
        } catch (e) { /* тихо */ }
    }

    $('#consentAgree').addEventListener('click', async () => {
        localStorage.setItem(CONSENT_KEY, 'granted');
        closeConsent();
        await sendTelemetry();
        toast('Согласие получено. Телеметрия отправлена.', 'success');
    });

    $('#consentDecline').addEventListener('click', () => {
        localStorage.setItem(CONSENT_KEY, 'declined');
        closeConsent();
        toast('Без согласия вход и регистрация недоступны.', 'error');
    });

    function maybeAskConsent() {
        if (isAdmin()) return;
        if (hasConsent()) return;
        openConsent();
    }

    // ===== REGISTER =====
    $('#registerForm').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        if (String(fd.get('website') || '').trim()) return;
        const name = String(fd.get('name') || '').trim();
        const email = String(fd.get('email') || '').toLowerCase().trim();
        const password = String(fd.get('password') || '');
        const msg = $('#registerMessage');
        const err = t => { msg.textContent = t; msg.className = 'form-message error'; };

        if (!hasConsent()) {
            err('Для регистрации необходимо согласие на обработку телеметрии.');
            openConsent();
            return;
        }

        const nc = validateCompanyName(name);
        if (!nc.ok) { err(nc.reason); $('#regName').classList.add('invalid'); return; }
        $('#regName').classList.remove('invalid');
        if (!EMAIL_RE.test(email)) return err('Некорректный email');
        if (!validatePassword(password)) return err('Пароль: минимум 8 символов, буквы и цифры');
        if (!fd.get('consent')) return err('Нужно согласие на обработку данных');

        const btn = $('#registerSubmit'); btn.disabled = true;
        try {
            let ok = false, serverErr = '';
            try {
                const res = await fetch(`${API_URL}/register`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name, email, password })
                });
                if (res.ok) ok = true;
                else { const r = await res.json().catch(() => ({})); serverErr = r.error || ''; }
            } catch {}

            if (!ok) {
                if (serverErr && /зарегистр|существ/i.test(serverErr)) return err(serverErr);
                const users = getDemoUsers();
                if (users.some(u => u.email === email)) return err('Компания с таким email уже зарегистрирована');
                users.push({ id: Date.now(), name, email, password });
                saveDemoUsers(users);
                ok = true;
            }

            msg.textContent = 'Аккаунт создан. Теперь войдите.';
            msg.className = 'form-message success';
            toast('Регистрация успешна', 'success');
            e.target.reset();
            setTimeout(() => document.querySelector('[data-tab="login"]').click(), 800);
        } finally { btn.disabled = false; }
    });

    // ===== LOGIN =====
    $('#loginForm').addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const login = String(fd.get('email') || '').trim();
        const password = String(fd.get('password') || '');
        const msg = $('#loginMessage');
        const err = t => { msg.textContent = t; msg.className = 'form-message error'; };
        if (!login) return err('Введите логин или email');
        if (!password) return err('Введите пароль');

        const btn = $('#loginSubmit'); btn.disabled = true;
        try {
            if (!EMAIL_RE.test(login.toLowerCase())) {
                try {
                    const res = await fetch(`${SERVER_BASE}/api/login`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ login, password })
                    });
                    const r = await res.json().catch(() => ({}));
                    if (res.ok && r.token) {
                        authToken = r.token;
                        authUser = { role: 'admin', login, token: r.token };
                        sessionStorage.setItem('auth_token', authToken);
                        sessionStorage.setItem('auth_user', JSON.stringify(authUser));
                        updateAuthBtn();
                        e.target.reset(); closeModal();
                        toast('Добро пожаловать, администратор', 'success');
                        return;
                    }
                    return err(r.error || 'Неверный логин или пароль');
                } catch {
                    return err('Сервер мониторинга недоступен (' + SERVER_BASE + ')');
                }
            }

            if (!hasConsent()) {
                err('Для входа необходимо согласие на обработку телеметрии.');
                openConsent();
                return;
            }

            const email = login.toLowerCase();
            let token = null, user = null;
            try {
                const res = await fetch(`${API_URL}/login`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email, password })
                });
                const r = await res.json().catch(() => ({}));
                if (res.ok && r.token) { token = r.token; user = r.user || { email, name: email }; }
                else if (res.status === 400 || res.status === 401) { err(r.error || 'Неверный email или пароль'); return; }
            } catch {}

            if (!token) {
                const u = getDemoUsers().find(x => x.email === email && x.password === password);
                if (!u) return err('Неверный email или пароль');
                token = 'demo_' + u.id + '_' + Date.now();
                user = { id: u.id, name: u.name, email: u.email };
            }

            authToken = token; authUser = user;
            sessionStorage.setItem('auth_token', token);
            sessionStorage.setItem('auth_user', JSON.stringify(user));
            updateAuthBtn();
            e.target.reset(); closeModal();
            toast('Добро пожаловать, ' + (user.name || user.email), 'success');
            initChat();
        } finally { btn.disabled = false; }
    });

    // ===== ANNOUNCEMENT =====
    const ann = $('#announcement');
    function showAnnouncement() {
        if (sessionStorage.getItem('ann_seen_v3')) return;
        setTimeout(() => {
            ann.classList.add('show');
            sessionStorage.setItem('ann_seen_v3', '1');
            setTimeout(() => ann.classList.remove('show'), 5500);
        }, 800);
    }
    $('#announcementClose').addEventListener('click', () => ann.classList.remove('show'));

    // ===== MOBILE MENU =====
    const hamb = $('#hamburger'), navL = $('#navLinks');
    const closeMenu = () => { navL.classList.remove('open'); hamb.setAttribute('aria-expanded', 'false'); };
    hamb.addEventListener('click', () => {
        const open = navL.classList.toggle('open');
        hamb.setAttribute('aria-expanded', String(open));
    });
    navL.addEventListener('click', e => { if (e.target.closest('a')) closeMenu(); });
    document.addEventListener('click', e => {
        if (navL.classList.contains('open') && !e.target.closest('#navLinks') && !e.target.closest('#hamburger')) closeMenu();
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            closeMenu();
            if (modal.classList.contains('active')) closeModal();
            if (consentModal.classList.contains('active')) closeConsent();
        }
    });
    window.addEventListener('scroll', () => { if (navL.classList.contains('open')) closeMenu(); }, { passive: true });

    // ===== SCROLL =====
    const prog = $('#scrollProgress'), nav = $('#navbar'), btt = $('#backToTop');
    let ticking = false;
    function onScroll() {
        const h = document.documentElement;
        const y = h.scrollTop;
        prog.style.width = (y / Math.max(1, h.scrollHeight - h.clientHeight) * 100) + '%';
        nav.classList.toggle('scrolled', y > 8);
        btt.classList.toggle('visible', y > 400);
        ticking = false;
    }
    window.addEventListener('scroll', () => {
        if (!ticking) { requestAnimationFrame(onScroll); ticking = true; }
    }, { passive: true });
    btt.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

    // ===== LICENSES =====
    const licBody = $('#licenseBody'), licSearch = $('#licenseSearch'), licCount = $('#licenseCount');
    const allRows = Array.from(licBody.querySelectorAll('tr'));
    let sort = { idx: null, dir: 1 };
    function filterRows() {
        const q = (licSearch.value || '').trim().toLowerCase();
        let visible = 0;
        allRows.forEach(row => {
            const match = !q || row.textContent.toLowerCase().includes(q);
            row.classList.toggle('hidden-row', !match);
            if (match) visible++;
        });
        updateCount(visible);
    }
    function updateCount(n) {
        const word = (n % 10 === 1 && n % 100 !== 11) ? 'запись' : ([2,3,4].includes(n % 10) && ![12,13,14].includes(n % 100)) ? 'записи' : 'записей';
        licCount.textContent = n + ' ' + word;
    }
    function sortRows(idx) {
        const sorted = allRows.slice().sort((a, b) => {
            const av = a.children[idx].textContent.trim();
            const bv = b.children[idx].textContent.trim();
            return av.localeCompare(bv, 'ru') * sort.dir;
        });
        sorted.forEach(r => licBody.appendChild(r));
        filterRows();
    }
    licSearch.addEventListener('input', filterRows);
    $$('.excel-table thead th[data-sort]').forEach((th) => {
        th.addEventListener('click', () => {
            const idx = Array.from(th.parentElement.children).indexOf(th);
            if (sort.idx === idx) sort.dir *= -1;
            else { sort.idx = idx; sort.dir = 1; }
            $$('.excel-table thead th').forEach(t => {
                t.classList.remove('sort-asc', 'sort-desc');
                const ind = t.querySelector('.sort-ind');
                if (ind) ind.textContent = '↕';
            });
            th.classList.add(sort.dir === 1 ? 'sort-asc' : 'sort-desc');
            const ind = th.querySelector('.sort-ind');
            if (ind) ind.textContent = sort.dir === 1 ? '↑' : '↓';
            sortRows(idx);
        });
    });
    updateCount(allRows.length);

    // ===== CHAT =====
    const chatW = $('#chatWidget'), chatP = $('#chatPanel'), chatM = $('#chatMessages'), chatF = $('#chatForm'), chatI = $('#chatInput'), chatB = $('#chatBadge');
    const chatKey = () => 'chat_' + ((authUser && authUser.email) || 'guest');
    const getMsgs = () => { try { return JSON.parse(localStorage.getItem(chatKey()) || '[]'); } catch { return []; } };
    const saveMsgs = m => { try { localStorage.setItem(chatKey(), JSON.stringify(m)); } catch {} };
    function renderChat() {
        chatM.innerHTML = '';
        const msgs = getMsgs();
        if (!msgs.length) {
            const e = document.createElement('div'); e.className = 'chat-empty';
            e.textContent = 'Напишите первое сообщение администратору — ответим в течение часа.';
            chatM.appendChild(e); return;
        }
        msgs.forEach(m => {
            const d = document.createElement('div');
            d.className = 'chat-msg ' + (m.isAdmin ? 'chat-msg-admin' : 'chat-msg-user');
            const t = document.createElement('div'); t.textContent = m.body;
            const tm = document.createElement('div'); tm.className = 'chat-msg-time';
            tm.textContent = new Date(m.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
            d.append(t, tm); chatM.appendChild(d);
        });
        chatM.scrollTop = chatM.scrollHeight;
    }
    function initChat() { if (!authToken || isAdmin()) return; chatW.hidden = false; renderChat(); }
    function updateChatVisibility() {
        if (isAdmin()) { chatW.hidden = true; chatP.hidden = true; return; }
        chatW.hidden = !authToken;
        if (!authToken) chatP.hidden = true; else initChat();
    }
    $('#chatToggle').addEventListener('click', () => {
        chatP.hidden = false; chatB.hidden = true; renderChat();
        setTimeout(() => chatI.focus(), 80);
    });
    $('#chatClose').addEventListener('click', () => { chatP.hidden = true; });
    chatF.addEventListener('submit', e => {
        e.preventDefault();
        const body = chatI.value.trim().slice(0, 500); if (!body) return;
        const msgs = getMsgs(); msgs.push({ body, isAdmin: false, createdAt: Date.now() }); saveMsgs(msgs);
        chatI.value = ''; renderChat();
        if (authToken && authToken.indexOf('demo_') !== 0 && !isAdmin()) {
            fetch(`${API_URL}/messages`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + authToken },
                body: JSON.stringify({ body })
            }).catch(() => {});
        }
        setTimeout(() => {
            const m2 = getMsgs();
            m2.push({ body: 'Спасибо! Сообщение принято. Администратор ответит на ваш корпоративный email.', isAdmin: true, createdAt: Date.now() });
            saveMsgs(m2); renderChat();
            if (chatP.hidden) chatB.hidden = false;
        }, 1400);
    });

    // ===== ADMIN MONITOR =====
    let visitorsLoaded = false;
    let visitorsTimer = null;

    function buildVisitorCard(v) {
        const card = document.createElement('div'); card.className = 'visitor-card';
        const head = document.createElement('div'); head.className = 'visitor-head';
        const time = document.createElement('div'); time.className = 'visitor-time';
        try {
            const d = new Date(v.time);
            time.textContent = d.toLocaleDateString('ru-RU') + ', ' + d.toLocaleTimeString('ru-RU');
        } catch { time.textContent = v.time; }
        const badge = document.createElement('span');
        badge.className = 'visitor-badge' + (v.isBot ? ' is-bot' : '');
        badge.textContent = v.isBot ? 'Бот' : 'Норма';
        head.append(time, badge);
        card.appendChild(head);

        const grid = document.createElement('div'); grid.className = 'monitor-grid';
        const rows = [
            ['IP-адрес', v.ip],
            ['Страна', v.geo && v.geo.country],
            ['Город', v.geo && v.geo.city],
            ['Провайдер', v.geo && v.geo.isp],
            ['Прокси/VPN', v.geo ? (v.geo.proxy ? 'Да' : 'Нет') : '—'],
            ['Внешний IP', v.geo && v.geo.externalIp],
            ['Браузер', v.device && v.device.userAgent],
            ['Платформа', v.device && v.device.platform],
            ['Язык', v.device && v.device.language],
            ['Экран', v.device && v.device.screen],
            ['Ядра CPU', v.device && v.device.cores],
            ['ОЗУ', v.device && v.device.memory],
            ['Батарея', v.device && v.device.battery],
            ['Рекомендация', v.recommendation]
        ];
        rows.forEach(([k, val]) => {
            const div = document.createElement('div'); div.className = 'monitor-card';
            const l = document.createElement('div'); l.className = 'monitor-label'; l.textContent = k;
            const vv = document.createElement('div'); vv.className = 'monitor-value';
            vv.textContent = (val === undefined || val === null || val === '') ? '—' : String(val);
            div.append(l, vv); grid.appendChild(div);
        });
        card.appendChild(grid);
        return card;
    }

    function renderVisitors(list) {
        const container = $('#visitorsList');
        container.innerHTML = '';
        const statsBox = $('#monitorStats');
        if (statsBox) statsBox.hidden = !list.length;
        if (!list.length) {
            const e = document.createElement('div'); e.className = 'monitor-empty';
            e.textContent = 'Пока никто не заходил (или никто не дал согласие на телеметрию)';
            container.appendChild(e);
            return;
        }
        const total = list.length;
        const uniqueIps = new Set(list.map(v => v.ip).filter(Boolean)).size;
        const bots = list.filter(v => v.isBot).length;
        const st = $('#statTotal'), su = $('#statUnique'), sb = $('#statBots');
        if (st) st.textContent = total;
        if (su) su.textContent = uniqueIps;
        if (sb) sb.textContent = bots;

        list.forEach(v => container.appendChild(buildVisitorCard(v)));
    }

    async function loadVisitors(silent = false) {
        if (!isAdmin() || !authUser.token) return;
        const status = $('#visitorsStatus');
        const list = $('#visitorsList');
        status.textContent = 'Загрузка…';
        status.className = 'monitor-status';
        try {
            const res = await fetch(`${SERVER_BASE}/api/admin/visitors`, {
                headers: { 'Authorization': 'Bearer ' + authUser.token }
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            renderVisitors(data.visitors || []);
            status.textContent = 'Обновлено: ' + new Date().toLocaleTimeString('ru-RU') + ' • записей: ' + (data.visitors || []).length;
            status.className = 'monitor-status monitor-status-ok';
        } catch (err) {
            status.textContent = 'Ошибка: ' + err.message;
            status.className = 'monitor-status monitor-status-err';
            if (!silent) {
                list.innerHTML = '';
                const e = document.createElement('div'); e.className = 'monitor-error';
                const t = document.createElement('div'); t.className = 'monitor-error-title'; t.textContent = 'Не удалось загрузить список';
                const x = document.createElement('div'); x.className = 'monitor-error-text'; x.textContent = String(err.message);
                const h = document.createElement('div'); h.className = 'monitor-error-hint';
                h.textContent = 'Проверь, что сервер запущен: ';
                const code = document.createElement('code'); code.textContent = SERVER_BASE;
                h.appendChild(code);
                e.append(t, x, h); list.appendChild(e);
            }
        }
    }

    const visitorsRefreshBtn = $('#visitorsRefresh');
    if (visitorsRefreshBtn) visitorsRefreshBtn.addEventListener('click', () => loadVisitors());

    const visitorsAutoEl = $('#visitorsAuto');
    if (visitorsAutoEl) {
        visitorsAutoEl.addEventListener('change', e => {
            if (e.target.checked) {
                loadVisitors(true);
                visitorsTimer = setInterval(() => loadVisitors(true), 10000);
            } else if (visitorsTimer) {
                clearInterval(visitorsTimer); visitorsTimer = null;
            }
        });
    }

    // Применяем состояние
    updateAuthBtn();

    // ===== INIT AFTER PRELOADER =====
    function initAfterLoad() {
        showAnnouncement();
        maybeAskConsent();

        const revealEls = $$('.reveal');
        const statEls = $$('.stat-number');
        const all = [...revealEls, ...statEls];

        if ('IntersectionObserver' in window) {
            const io = new IntersectionObserver((entries) => {
                entries.forEach(en => {
                    if (!en.isIntersecting) return;
                    const el = en.target;
                    if (el.classList.contains('stat-number')) {
                        const target = parseFloat(el.dataset.target || '0');
                        const suf = el.dataset.suffix || '';
                        const start = performance.now();
                        (function tick(now) {
                            const p = Math.min((now - start) / 1200, 1);
                            const v = Math.floor(target * (1 - Math.pow(1 - p, 3)));
                            el.textContent = v.toLocaleString('ru-RU') + suf;
                            if (p < 1) requestAnimationFrame(tick);
                        })(start);
                    } else {
                        el.classList.add('revealed');
                    }
                    io.unobserve(el);
                });
            }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
            all.forEach(el => io.observe(el));
        } else {
            revealEls.forEach(el => el.classList.add('revealed'));
            statEls.forEach(el => el.textContent = (el.dataset.target || '0') + (el.dataset.suffix || ''));
        }
    }

})();