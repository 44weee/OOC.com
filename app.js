(function () {
    'use strict';

    const API_URL = 'http://localhost:3000/api';
    const CONSENT_KEY = 'oil_telemetry_consent';

    const $ = (s, r = document) => r.querySelector(s);
    const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

    // ===== Preloader =====
    const preloader = $('#preloader');
    let preloaderHidden = false, initDone = false;
    function hidePreloader() {
        if (preloaderHidden) return;
        preloaderHidden = true;
        if (preloader) {
            preloader.classList.add('hidden');
            setTimeout(() => { preloader.remove(); runInit(); }, 550);
        } else runInit();
    }
    function runInit() { if (initDone) return; initDone = true; initAfterLoad(); }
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

    // ===== Toast =====
    function toast(msg, type = 'info') {
        const c = $('#toastContainer');
        if (!c) return;
        const el = document.createElement('div');
        el.className = 'toast' + (type === 'success' ? ' toast-success' : type === 'error' ? ' toast-error' : '');
        el.textContent = String(msg);
        c.appendChild(el);
        requestAnimationFrame(() => el.classList.add('show'));
        setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 350); }, 3200);
    }

    // ===== Auth state =====
    let authToken = sessionStorage.getItem('auth_token');
    let authUser = (() => { try { return JSON.parse(sessionStorage.getItem('auth_user') || 'null'); } catch { return null; } })();
    const modal = $('#authModal'), authBtn = $('#authBtn');

    function isAdmin() { return authUser && authUser.role === 'admin'; }

    function getAdminDeviceId() {
        let id = localStorage.getItem('admin_device_id');
        if (!id) {
            id = (crypto.randomBytes ? crypto.randomBytes(24).toString('hex') : '') ||
                 Math.random().toString(36).slice(2) + Date.now().toString(36);
            localStorage.setItem('admin_device_id', id);
        }
        return id;
    }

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
        if (admin && !adminLoaded) {
            adminLoaded = true;
            loadUsers();
            loadVisits();
        }
        if (!admin) adminLoaded = false;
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

    authBtn.addEventListener('click', async () => {
        if (authToken) {
            if (isAdmin()) {
                try {
                    await fetch(`${API_URL}/admin/logout`, { method: 'POST', credentials: 'include' });
                } catch {}
            }
            authToken = null; authUser = null;
            sessionStorage.removeItem('auth_token');
            sessionStorage.removeItem('auth_user');
            updateAuthBtn();
            toast('Вы вышли', 'info');
            if (adminTimer) { clearInterval(adminTimer); adminTimer = null; }
            const autoEl = $('#usersAuto'); if (autoEl) autoEl.checked = false;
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

    // ===== Password strength =====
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

    // ===== Consent =====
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
    function hasConsent() { return localStorage.getItem(CONSENT_KEY) === 'granted'; }

    async function collectBrowserTelemetry() {
        return {
            userAgent: navigator.userAgent,
            platform: navigator.platform || 'неизвестно',
            language: navigator.language || 'неизвестно',
            screen: screen.width + 'x' + screen.height,
            cores: navigator.hardwareConcurrency || 'неизвестно',
            memory: navigator.deviceMemory ? navigator.deviceMemory + ' GB' : 'неизвестно',
            timestamp: new Date().toISOString()
        };
    }

    async function sendTelemetry() {
        try {
            const deviceData = await collectBrowserTelemetry();
            const headers = { 'Content-Type': 'application/json' };
            if (authToken && !isAdmin()) headers['Authorization'] = 'Bearer ' + authToken;
            await fetch(`${API_URL}/analyze`, {
                method: 'POST',
                headers,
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

    // ===== Register =====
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
        if (!fd.get('consent')) return err('Нужно согласие с политикой конфиденциальности');

        const btn = $('#registerSubmit'); btn.disabled = true;
        try {
            const res = await fetch(`${API_URL}/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, email, password })
            });
            const r = await res.json().catch(() => ({}));
            if (res.ok) {
                msg.textContent = 'Аккаунт создан. Теперь войдите.';
                msg.className = 'form-message success';
                toast('Регистрация успешна', 'success');
                e.target.reset();
                setTimeout(() => document.querySelector('[data-tab="login"]').click(), 800);
            } else {
                err(r.error || 'Ошибка регистрации');
            }
        } catch { err('Сервер недоступен. Попробуйте позже.'); }
        finally { btn.disabled = false; }
    });

    // ===== Login =====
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
            // Админ: логин не email
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(login.toLowerCase())) {
                const deviceId = getAdminDeviceId();
                const res = await fetch(`${API_URL}/admin/login`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify({ login, password, device_id: deviceId })
                });
                const r = await res.json().catch(() => ({}));
                if (res.ok && r.admin) {
                    authUser = { role: 'admin', login: r.admin.login };
                    authToken = 'cookie';
                    sessionStorage.setItem('auth_token', 'cookie');
                    sessionStorage.setItem('auth_user', JSON.stringify(authUser));
                    updateAuthBtn();
                    e.target.reset(); closeModal();
                    toast('Добро пожаловать, администратор', 'success');
                    return;
                }
                return err(r.error || 'Неверный логин или пароль');
            }

            if (!hasConsent()) {
                err('Для входа необходимо согласие на обработку телеметрии.');
                openConsent();
                return;
            }

            const email = login.toLowerCase();
            const res = await fetch(`${API_URL}/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password })
            });
            const r = await res.json().catch(() => ({}));
            if (res.ok && r.token) {
                authToken = r.token; authUser = r.user;
                sessionStorage.setItem('auth_token', authToken);
                sessionStorage.setItem('auth_user', JSON.stringify(authUser));
                updateAuthBtn();
                e.target.reset(); closeModal();
                toast('Добро пожаловать, ' + (authUser.name || authUser.email), 'success');
                initChat();
                sendTelemetry();
            } else {
                err(r.error || 'Неверный email или пароль');
            }
        } catch { err('Сервер недоступен. Попробуйте позже.'); }
        finally { btn.disabled = false; }
    });

    // ===== Chat (скриптованный помощник) =====
    const chatW = $('#chatWidget'), chatP = $('#chatPanel'), chatM = $('#chatMessages'), chatF = $('#chatForm'), chatI = $('#chatInput');
    const SCRIPTED = [
        { keys: ['цена', 'стоим', 'сколько'], a: 'Стоимость зависит от объёма и типа масла. Оставьте заявку — перезвоним в течение 15 минут.' },
        { keys: ['вывоз', 'забрать', 'забор', 'приехать'], a: 'Вывоз осуществляется нашим транспортом. Минимальный объём — от 100 литров. Выезд в день обращения.' },
        { keys: ['лиценз', 'разреш'], a: 'Мы работаем по лицензиям I–IV классов опасности. Все разрешения указаны в разделе «Лицензии».' },
        { keys: ['оплат', 'деньг', 'деньги'], a: 'Оплата по безналичному расчёту или наличными при приёме. Все документы предоставляем.' },
        { keys: ['контакт', 'телефон', 'почта', 'email', 'адрес'], a: 'Телефон: +7 (495) 123-45-67, email: info@ooo-oil.example. Работаем пн–пт 9:00–18:00.' },
        { keys: ['привет', 'здравств', 'hello'], a: 'Здравствуйте! Чем могу помочь? Спросите о цене, вывозе, лицензиях, оплате или контактах.' },
        { keys: ['спасибо', 'благодар'], a: 'Всегда рады помочь! Если остались вопросы — звоните.' }
    ];

    function appendChatMsg(text, isUser) {
        const d = document.createElement('div');
        d.className = 'chat-msg ' + (isUser ? 'chat-msg-user' : 'chat-msg-admin');
        d.textContent = text;
        chatM.appendChild(d);
        chatM.scrollTop = chatM.scrollHeight;
    }

    function renderChat() {
        chatM.innerHTML = '';
        appendChatMsg('Здравствуйте! Я помощник ООО «Омега Оил Сервис». Спросите о цене, вывозе, лицензиях, оплате или контактах.', false);
    }

    function initChat() { if (!authToken || isAdmin()) return; chatW.hidden = false; renderChat(); }
    function updateChatVisibility() {
        if (isAdmin()) { chatW.hidden = true; chatP.hidden = true; return; }
        chatW.hidden = !authToken;
        if (!authToken) chatP.hidden = true; else initChat();
    }

    $('#chatToggle').addEventListener('click', () => {
        chatP.hidden = false;
        renderChat();
        setTimeout(() => chatI.focus(), 80);
    });
    $('#chatClose').addEventListener('click', () => { chatP.hidden = true; });
    chatF.addEventListener('submit', e => {
        e.preventDefault();
        const text = chatI.value.trim(); if (!text) return;
        appendChatMsg(text, true);
        chatI.value = '';
        const lower = text.toLowerCase();
        const found = SCRIPTED.find(s => s.keys.some(k => lower.includes(k)));
        setTimeout(() => {
            appendChatMsg(
                found ? found.a : 'Уточните вопрос: цена, вывоз, лицензия, оплата, контакты. Или позвоните нам: +7 (495) 123-45-67.',
                false
            );
        }, 500);
    });

    // ===== Admin panel =====
    let adminLoaded = false;
    let adminTimer = null;

    // Табы внутри админки
    $$('.admin-tab').forEach(btn => btn.addEventListener('click', () => {
        $$('.admin-tab').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const tab = btn.dataset.adminTab;
        $('#panelUsers').hidden = tab !== 'users';
        $('#panelVisits').hidden = tab !== 'visits';
    }));

    // --- Пользователи ---
    async function loadUsers(silent = false) {
        if (!isAdmin()) return;
        const status = $('#usersStatus');
        const list = $('#usersList');
        if (!silent) { status.textContent = 'Загрузка…'; status.className = 'monitor-status'; }
        try {
            const res = await fetch(`${API_URL}/admin/users`, {
                credentials: 'include',
                headers: { 'X-Device-Id': getAdminDeviceId() }
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            renderUsers(data.users || []);
            status.textContent = 'Обновлено: ' + new Date().toLocaleTimeString('ru-RU') + ' • пользователей: ' + (data.users || []).length;
            status.className = 'monitor-status monitor-status-ok';
            updateStats(data.users || [], null);
        } catch (err) {
            status.textContent = 'Ошибка: ' + err.message;
            status.className = 'monitor-status monitor-status-err';
            if (!silent && !list.children.length) {
                list.innerHTML = '<div class="monitor-error"><div class="monitor-error-title">Не удалось загрузить пользователей</div><div class="monitor-error-text">' + String(err.message) + '</div></div>';
            }
        }
    }

    function renderUsers(users) {
        const list = $('#usersList');
        list.innerHTML = '';
        if (!users.length) {
            const e = document.createElement('div');
            e.className = 'monitor-empty';
            e.textContent = 'Пользователей пока нет';
            list.appendChild(e);
            return;
        }
        users.forEach(u => {
            const row = document.createElement('button');
            row.type = 'button';
            row.className = 'user-row';
            row.dataset.userId = u.id;

            const name = document.createElement('div');
            name.className = 'user-row-name';
            name.textContent = u.company_name;

            const email = document.createElement('div');
            email.className = 'user-row-email';
            email.textContent = u.email;

            const meta = document.createElement('div');
            meta.className = 'user-row-meta';
            const created = u.created_at ? new Date(u.created_at).toLocaleDateString('ru-RU') : '—';
            meta.textContent = 'Рег.: ' + created + ' • Визитов: ' + (u.visits_count || 0);

            const badge = document.createElement('span');
            badge.className = 'user-row-badge' + (u.is_blocked ? ' is-blocked' : '');
            badge.textContent = u.is_blocked ? 'Заблокирован' : 'Активен';

            const left = document.createElement('div');
            left.className = 'user-row-left';
            left.append(name, email, meta);

            row.append(left, badge);
            row.addEventListener('click', () => openUserDetails(u.id));
            list.appendChild(row);
        });
    }

    // --- Детали пользователя ---
    async function openUserDetails(userId) {
        const modalEl = $('#userDetailsModal');
        const body = $('#userDetailsBody');
        body.innerHTML = '<div class="monitor-loading">Загрузка…</div>';
        modalEl.classList.add('active');
        modalEl.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';

        try {
            const res = await fetch(`${API_URL}/admin/users/${userId}`, {
                credentials: 'include',
                headers: { 'X-Device-Id': getAdminDeviceId() }
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            renderUserDetails(data.user, data.visits || []);
        } catch (err) {
            body.innerHTML = '<div class="monitor-error"><div class="monitor-error-title">Не удалось загрузить</div><div class="monitor-error-text">' + String(err.message) + '</div></div>';
        }
    }

    function renderUserDetails(user, visits) {
        const body = $('#userDetailsBody');
        body.innerHTML = '';

        const h = document.createElement('h2');
        h.className = 'user-details-title';
        h.textContent = user.company_name;
        body.appendChild(h);

        const sub = document.createElement('div');
        sub.className = 'user-details-sub';
        sub.textContent = user.email;
        body.appendChild(sub);

        const info = document.createElement('dl');
        info.className = 'fleet-specs';
        [
            ['ID', user.id],
            ['Зарегистрирован', user.created_at ? new Date(user.created_at).toLocaleString('ru-RU') : '—'],
            ['Последний вход', user.last_login_at ? new Date(user.last_login_at).toLocaleString('ru-RU') : '—'],
            ['Статус', user.is_blocked ? 'Заблокирован' : 'Активен'],
            ['Визитов', visits.length]
        ].forEach(([k, v]) => {
            const div = document.createElement('div');
            const dt = document.createElement('dt'); dt.textContent = k;
            const dd = document.createElement('dd'); dd.textContent = String(v);
            div.append(dt, dd); info.appendChild(div);
        });
        body.appendChild(info);

        const actions = document.createElement('div');
        actions.className = 'user-actions';
        if (user.is_blocked) {
            const btn = document.createElement('button');
            btn.className = 'submit-btn';
            btn.textContent = 'Разблокировать';
            btn.addEventListener('click', () => userAction(user.id, 'unblock'));
            actions.appendChild(btn);
        } else {
            const btn = document.createElement('button');
            btn.className = 'btn-consent-decline';
            btn.textContent = 'Заблокировать';
            btn.addEventListener('click', () => userAction(user.id, 'block'));
            actions.appendChild(btn);
        }
        const del = document.createElement('button');
        del.className = 'btn-danger';
        del.textContent = 'Удалить пользователя';
        del.addEventListener('click', () => {
            if (confirm('Удалить пользователя «' + user.company_name + '»? Это действие необратимо.')) {
                userAction(user.id, 'delete');
            }
        });
        actions.appendChild(del);
        body.appendChild(actions);

        if (visits.length) {
            const visitsTitle = document.createElement('h3');
            visitsTitle.className = 'user-details-subtitle';
            visitsTitle.textContent = 'Последние визиты';
            body.appendChild(visitsTitle);

            const vlist = document.createElement('div');
            vlist.className = 'visits-mini';
            visits.forEach(v => {
                const item = document.createElement('div');
                item.className = 'visit-mini';
                const t = document.createElement('div');
                t.className = 'visit-mini-time';
                t.textContent = v.created_at ? new Date(v.created_at).toLocaleString('ru-RU') : '—';
                const i = document.createElement('div');
                i.className = 'visit-mini-info';
                i.textContent = 'IP: ' + (v.ip || '—') + ' • ' + (v.geo_country || '—') + ', ' + (v.geo_city || '—') +
                                (v.is_bot ? ' • Бот' : '');
                item.append(t, i);
                vlist.appendChild(item);
            });
            body.appendChild(vlist);
        }
    }

    async function userAction(userId, action) {
        try {
            let res;
            if (action === 'block') {
                res = await fetch(`${API_URL}/admin/users/${userId}/block`, { method: 'POST', credentials: 'include', headers: { 'X-Device-Id': getAdminDeviceId() } });
            } else if (action === 'unblock') {
                res = await fetch(`${API_URL}/admin/users/${userId}/unblock`, { method: 'POST', credentials: 'include', headers: { 'X-Device-Id': getAdminDeviceId() } });
            } else if (action === 'delete') {
                res = await fetch(`${API_URL}/admin/users/${userId}`, { method: 'DELETE', credentials: 'include', headers: { 'X-Device-Id': getAdminDeviceId() } });
            }
            if (!res.ok) throw new Error('HTTP ' + res.status);
            toast(
                action === 'block' ? 'Пользователь заблокирован' :
                action === 'unblock' ? 'Пользователь разблокирован' :
                'Пользователь удалён',
                'success'
            );
            $('#userDetailsModal').classList.remove('active');
            $('#userDetailsModal').setAttribute('aria-hidden', 'true');
            document.body.style.overflow = '';
            loadUsers();
            loadVisits();
        } catch (err) {
            toast('Ошибка: ' + err.message, 'error');
        }
    }

    $('#userDetailsClose').addEventListener('click', () => {
        $('#userDetailsModal').classList.remove('active');
        $('#userDetailsModal').setAttribute('aria-hidden', 'true');
        document.body.style.overflow = '';
    });
    $('#userDetailsModal').addEventListener('click', e => {
        if (e.target === $('#userDetailsModal')) {
            $('#userDetailsModal').classList.remove('active');
            $('#userDetailsModal').setAttribute('aria-hidden', 'true');
            document.body.style.overflow = '';
        }
    });

    // --- Логи посещений ---
    async function loadVisits(silent = false) {
        if (!isAdmin()) return;
        const status = $('#visitsStatus');
        const list = $('#visitorsList');
        if (!silent) { status.textContent = 'Загрузка…'; status.className = 'monitor-status'; }
        try {
            const res = await fetch(`${API_URL}/admin/visits`, {
                credentials: 'include',
                headers: { 'X-Device-Id': getAdminDeviceId() }
            });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            renderVisits(data.visits || []);
            status.textContent = 'Обновлено: ' + new Date().toLocaleTimeString('ru-RU') + ' • записей: ' + (data.visits || []).length;
            status.className = 'monitor-status monitor-status-ok';
            updateStats(null, data.visits || []);
        } catch (err) {
            status.textContent = 'Ошибка: ' + err.message;
            status.className = 'monitor-status monitor-status-err';
        }
    }

    function renderVisits(visits) {
        const list = $('#visitorsList');
        list.innerHTML = '';
        if (!visits.length) {
            const e = document.createElement('div');
            e.className = 'monitor-empty';
            e.textContent = 'Пока нет посещений';
            list.appendChild(e);
            return;
        }
        visits.forEach(v => {
            const card = document.createElement('div');
            card.className = 'visitor-card';
            const head = document.createElement('div');
            head.className = 'visitor-head';
            const time = document.createElement('div');
            time.className = 'visitor-time';
            time.textContent = v.created_at ? new Date(v.created_at).toLocaleString('ru-RU') : '—';
            const badge = document.createElement('span');
            badge.className = 'visitor-badge' + (v.is_bot ? ' is-bot' : '');
            badge.textContent = v.is_bot ? 'Бот' : 'Норма';
            head.append(time, badge);
            card.appendChild(head);

            const grid = document.createElement('div');
            grid.className = 'monitor-grid';
            [
                ['Пользователь', v.company_name || '— (гость)'],
                ['Email', v.email || '—'],
                ['IP', v.ip],
                ['Страна', v.geo_country],
                ['Город', v.geo_city],
                ['Провайдер', v.geo_isp],
                ['Прокси/VPN', v.geo_proxy ? 'Да' : 'Нет'],
                ['Браузер', v.user_agent],
                ['Платформа', v.platform],
                ['Язык', v.language],
                ['Экран', v.screen],
                ['Ядра', v.cores],
                ['ОЗУ', v.memory]
            ].forEach(([k, val]) => {
                const div = document.createElement('div');
                div.className = 'monitor-card';
                const l = document.createElement('div');
                l.className = 'monitor-label'; l.textContent = k;
                const vv = document.createElement('div');
                vv.className = 'monitor-value';
                vv.textContent = (val === undefined || val === null || val === '') ? '—' : String(val);
                div.append(l, vv); grid.appendChild(div);
            });
            card.appendChild(grid);
            list.appendChild(card);
        });
    }

    function updateStats(users, visits) {
        const statsBox = $('#monitorStats');
        if (statsBox) statsBox.hidden = false;
        if (users) $('#statUsers').textContent = users.length;
        if (visits) {
            $('#statVisits').textContent = visits.length;
            $('#statBots').textContent = visits.filter(v => v.is_bot).length;
        }
    }

    // Кнопка обновления и автообновление — обновляют и пользователей, и визиты
    $('#usersRefresh')?.addEventListener('click', () => { loadUsers(); loadVisits(); });
    $('#usersAuto')?.addEventListener('change', e => {
        if (e.target.checked) {
            loadUsers(true); loadVisits(true);
            adminTimer = setInterval(() => { loadUsers(true); loadVisits(true); }, 10000);
        } else if (adminTimer) {
            clearInterval(adminTimer); adminTimer = null;
        }
    });

    // ===== Announcement =====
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

    // ===== Mobile menu =====
    const hamb = $('#hamburger'), navL = $('#navLinks');
    const closeMenu = () => { navL.classList.remove('open'); hamb.setAttribute('aria-expanded', 'false'); };
    hamb.addEventListener('click', () => { const open = navL.classList.toggle('open'); hamb.setAttribute('aria-expanded', String(open)); });
    navL.addEventListener('click', e => { if (e.target.closest('a')) closeMenu(); });
    document.addEventListener('click', e => {
        if (navL.classList.contains('open') && !e.target.closest('#navLinks') && !e.target.closest('#hamburger')) closeMenu();
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            closeMenu();
            if (modal.classList.contains('active')) closeModal();
            if (consentModal.classList.contains('active')) closeConsent();
            const ud = $('#userDetailsModal');
            if (ud && ud.classList.contains('active')) {
                ud.classList.remove('active'); ud.setAttribute('aria-hidden', 'true'); document.body.style.overflow = '';
            }
        }
    });
    window.addEventListener('scroll', () => { if (navL.classList.contains('open')) closeMenu(); }, { passive: true });

    // ===== Scroll =====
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
    window.addEventListener('scroll', () => { if (!ticking) { requestAnimationFrame(onScroll); ticking = true; } }, { passive: true });
    btt.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

    // ===== Licenses =====
    const licBody = $('#licenseBody'), licSearch = $('#licenseSearch'), licCount = $('#licenseCount');
    const allRows = Array.from(licBody.querySelectorAll('tr'));
    let sortState = { idx: null, dir: 1 };
    function filterRows() {
        const q = (licSearch.value || '').trim().toLowerCase();
        let visible = 0;
        allRows.forEach(row => {
            const m = !q || row.textContent.toLowerCase().includes(q);
            row.classList.toggle('hidden-row', !m);
            if (m) visible++;
        });
        updateCount(visible);
    }
    function updateCount(n) {
        const word = (n % 10 === 1 && n % 100 !== 11) ? 'запись' : ([2,3,4].includes(n % 10) && ![12,13,14].includes(n % 100)) ? 'записи' : 'записей';
        licCount.textContent = n + ' ' + word;
    }
    licSearch.addEventListener('input', filterRows);
    $$('.excel-table thead th[data-sort]').forEach(th => {
        th.addEventListener('click', () => {
            const idx = Array.from(th.parentElement.children).indexOf(th);
            if (sortState.idx === idx) sortState.dir *= -1;
            else { sortState.idx = idx; sortState.dir = 1; }
            $$('.excel-table thead th').forEach(t => {
                t.classList.remove('sort-asc', 'sort-desc');
                const ind = t.querySelector('.sort-ind');
                if (ind) ind.textContent = '↕';
            });
            th.classList.add(sortState.dir === 1 ? 'sort-asc' : 'sort-desc');
            const ind = th.querySelector('.sort-ind');
            if (ind) ind.textContent = sortState.dir === 1 ? '↑' : '↓';
            const sorted = allRows.slice().sort((a, b) => {
                const av = a.children[idx].textContent.trim();
                const bv = b.children[idx].textContent.trim();
                return av.localeCompare(bv, 'ru') * sortState.dir;
            });
            sorted.forEach(r => licBody.appendChild(r));
            filterRows();
        });
    });
    updateCount(allRows.length);

    // ===== Init =====
    function initAfterLoad() {
        showAnnouncement();
        maybeAskConsent();

        const revealEls = $$('.reveal'), statEls = $$('.stat-number');
        const all = [...revealEls, ...statEls];
        if ('IntersectionObserver' in window) {
            const io = new IntersectionObserver(entries => {
                entries.forEach(en => {
                    if (!en.isIntersecting) return;
                    const el = en.target;
                    if (el.classList.contains('stat-number')) {
                        const target = parseFloat(el.dataset.target || '0'), suf = el.dataset.suffix || '';
                        const start = performance.now();
                        (function tick(now) {
                            const p = Math.min((now - start) / 1200, 1);
                            const v = Math.floor(target * (1 - Math.pow(1 - p, 3)));
                            el.textContent = v.toLocaleString('ru-RU') + suf;
                            if (p < 1) requestAnimationFrame(tick);
                        })(start);
                    } else el.classList.add('revealed');
                    io.unobserve(el);
                });
            }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
            all.forEach(el => io.observe(el));
        } else {
            revealEls.forEach(el => el.classList.add('revealed'));
            statEls.forEach(el => el.textContent = (el.dataset.target || '0') + (el.dataset.suffix || ''));
        }
    }

    // Применяем состояние
    updateAuthBtn();

})();
