// ============================================================
// public/js/admin-affiliate-control.js
// Admin affiliate controls and URL-based promotional materials.
// Does not use Firebase Storage.
// ============================================================

(function () {
    'use strict';

    const MATERIALS_COLLECTION = 'affiliateMaterials';

    const state = {
        affiliates: [],
        materials: [],
        clicksByAffiliate: {},
        pendingAffiliateWithdrawals: 0
    };

    const escapeHtml = typeof window.esc === 'function'
        ? window.esc
        : value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[ch]);

    function notify(message, type = 'info') {
        if (typeof window.showToast === 'function') {
            window.showToast(message, type);
        } else {
            alert(message);
        }
    }

    function money(value) {
        return '৳' + (Number(value) || 0).toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
    }

    function formatDate(value) {
        const timestamp = Number(value);
        return timestamp ? new Date(timestamp).toLocaleString() : '—';
    }

    async function requireAdmin() {
        const user = firebase.auth().currentUser;
        if (!user) throw new Error('Please sign in as an admin.');

        const snap = await db.collection('users').doc(user.uid).get();
        if (!snap.exists || snap.data().role !== 'admin') {
            throw new Error('Admin access is required.');
        }

        return user;
    }

    function statusClass(status) {
        if (status === 'active') return 'good';
        if (status === 'pending') return 'pending';
        if (status === 'rejected' || status === 'suspended') return 'bad';
        return '';
    }

    function publicHttpsUrl(value) {
        try {
            const url = new URL(String(value || '').trim());
            if (url.protocol !== 'https:') return null;
            return url.href;
        } catch (_) {
            return null;
        }
    }

    function safePreviewHtml(url, type) {
        const safeUrl = publicHttpsUrl(url);
        if (!safeUrl) return '';

        const escapedUrl = escapeHtml(safeUrl);
        const lower = safeUrl.toLowerCase();

        if (type === 'banner' || type === 'image' || type === 'gif'
            || /\.(png|jpe?g|gif|webp|svg)(\?.*)?$/i.test(lower)) {
            return `<img src="${escapedUrl}" alt="Promotional material preview" loading="lazy">`;
        }

        if (type === 'video' || /\.(mp4|webm|ogg)(\?.*)?$/i.test(lower)) {
            return `<video src="${escapedUrl}" controls playsinline preload="metadata"></video>`;
        }

        const embedUrl = getVideoEmbedUrl(safeUrl);
        if (embedUrl) {
            return `<iframe src="${escapeHtml(embedUrl)}"
                title="Promotional video preview"
                loading="lazy"
                referrerpolicy="strict-origin-when-cross-origin"
                allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
                allowfullscreen></iframe>`;
        }

        return `<a href="${escapedUrl}" target="_blank" rel="noopener noreferrer">Open promotional link</a>`;
    }

    function getVideoEmbedUrl(value) {
        try {
            const url = new URL(value);
            const host = url.hostname.toLowerCase();

            if (host === 'youtu.be') {
                const id = url.pathname.split('/').filter(Boolean)[0];
                return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` : null;
            }

            if (host.endsWith('youtube.com')) {
                const videoId = url.searchParams.get('v');
                if (videoId) {
                    return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}`;
                }

                const match = url.pathname.match(/^\/embed\/([^/]+)/);
                if (match) {
                    return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(match[1])}`;
                }
            }

            if (host.endsWith('vimeo.com')) {
                const id = url.pathname.split('/').filter(Boolean).pop();
                if (id && /^\d+$/.test(id)) {
                    return `https://player.vimeo.com/video/${id}`;
                }
            }
        } catch (_) {
            return null;
        }

        return null;
    }

    async function loadAffiliateControl() {
        const affiliateList = document.getElementById('acAffiliateList');
        const materialList = document.getElementById('acMaterialList');

        if (affiliateList) affiliateList.innerHTML = '<div class="empty-state">Loading affiliates…</div>';
        if (materialList) materialList.innerHTML = '<div class="empty-state">Loading materials…</div>';

        try {
            await requireAdmin();

            const [affiliateSnap, materialSnap, clickSnap, withdrawalSnap, settingsSnap] =
                await Promise.all([
                    db.collection('affiliates').get(),
                    db.collection(MATERIALS_COLLECTION).get(),
                    db.collection('affiliateClicks').get(),
                    db.collection('affiliateWithdrawals')
                        .where('status', '==', 'pending')
                        .get(),
                    db.collection('settings').doc('global').get()
                ]);

            state.affiliates = affiliateSnap.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            state.materials = materialSnap.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            })).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

            state.clicksByAffiliate = {};
            clickSnap.docs.forEach(doc => {
                const uid = doc.data().affiliateUid;
                if (uid) {
                    state.clicksByAffiliate[uid] = (state.clicksByAffiliate[uid] || 0) + 1;
                }
            });

            state.pendingAffiliateWithdrawals = withdrawalSnap.size;

            const settings = settingsSnap.exists ? settingsSnap.data() : {};
            const first = document.getElementById('acFirstDepositPct');
            const recurring = document.getElementById('acRecurringDepositPct');

            if (first) first.value = settings.affiliateFirstDepositPercent ?? 50;
            if (recurring) recurring.value = settings.affiliateRecurringDepositPercent ?? 20;

            renderStats();
            renderAffiliateList();
            renderMaterials();
        } catch (error) {
            console.error('[affiliate control]', error);
            if (affiliateList) {
                affiliateList.innerHTML =
                    `<div class="empty-state">Could not load affiliates: ${escapeHtml(error.message)}</div>`;
            }
            if (materialList) {
                materialList.innerHTML =
                    `<div class="empty-state">Could not load materials: ${escapeHtml(error.message)}</div>`;
            }
            notify('Could not load affiliate control: ' + error.message, 'error');
        }
    }

    function renderStats() {
        const el = document.getElementById('affiliateControlStats');
        if (!el) return;

        const active = state.affiliates.filter(a => a.status === 'active').length;
        const pending = state.affiliates.filter(a => a.status === 'pending').length;
        const clicks = Object.values(state.clicksByAffiliate)
            .reduce((sum, count) => sum + count, 0);
        const earnings = state.affiliates
            .reduce((sum, a) => sum + (Number(a.totalEarnings) || 0), 0);

        el.innerHTML = `
            <div class="stat-card"><div class="number">${state.affiliates.length}</div><div class="label">Total affiliates</div></div>
            <div class="stat-card"><div class="number">${active}</div><div class="label">Active affiliates</div></div>
            <div class="stat-card"><div class="number">${pending}</div><div class="label">Pending applications</div></div>
            <div class="stat-card"><div class="number">${clicks}</div><div class="label">Tracked clicks</div></div>
            <div class="stat-card"><div class="number">${money(earnings)}</div><div class="label">Total earnings</div></div>
            <div class="stat-card"><div class="number">${state.pendingAffiliateWithdrawals}</div><div class="label">Pending withdrawals</div></div>
        `;
    }

    function filteredAffiliates() {
        const query = (document.getElementById('acAffiliateSearch')?.value || '')
            .trim().toLowerCase();
        const status = document.getElementById('acAffiliateStatus')?.value || 'all';

        return state.affiliates
            .filter(a => status === 'all' || a.status === status)
            .filter(a => !query || [
                a.id, a.uid, a.name, a.email, a.referralCode
            ].some(v => String(v || '').toLowerCase().includes(query)))
            .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
    }

    function renderAffiliateList() {
        const el = document.getElementById('acAffiliateList');
        if (!el) return;

        const affiliates = filteredAffiliates();
        if (!affiliates.length) {
            el.innerHTML = '<div class="empty-state">No affiliates match this filter.</div>';
            return;
        }

        const users = typeof adminState !== 'undefined' ? adminState.users || [] : [];

        el.innerHTML = affiliates.map(affiliate => {
            const uid = affiliate.id;
            const code = affiliate.referralCode || '';
            const link = `${location.origin}/register?ref=${encodeURIComponent(code)}`;
            const players = users.filter(user => user.referredBy === uid).length;
            const status = affiliate.status || 'unknown';

            let statusActions = '';
            if (status === 'pending') {
                statusActions = `
                    <button class="btn-sm success" data-affiliate-action="approve" data-uid="${escapeHtml(uid)}">Approve</button>
                    <button class="btn-sm danger" data-affiliate-action="reject" data-uid="${escapeHtml(uid)}">Reject</button>`;
            } else if (status === 'active') {
                statusActions = `<button class="btn-sm danger" data-affiliate-action="suspend" data-uid="${escapeHtml(uid)}">Suspend</button>`;
            } else {
                statusActions = `<button class="btn-sm success" data-affiliate-action="activate" data-uid="${escapeHtml(uid)}">Activate</button>`;
            }

            return `
                <article class="affiliate-admin-card">
                    <div class="affiliate-admin-card-top">
                        <div>
                            <strong>${escapeHtml(affiliate.name || 'Affiliate')}</strong>
                            <div class="affiliate-help">${escapeHtml(affiliate.email || 'No email')}</div>
                        </div>
                        <span class="affiliate-status ${statusClass(status)}">${escapeHtml(status)}</span>
                    </div>

                    <div class="affiliate-admin-metrics">
                        <span><b>UID</b>${escapeHtml(uid)}</span>
                        <span><b>Referral code</b>${escapeHtml(code || '—')}</span>
                        <span><b>Players</b>${players}</span>
                        <span><b>Clicks</b>${state.clicksByAffiliate[uid] || 0}</span>
                        <span><b>Total earnings</b>${money(affiliate.totalEarnings)}</span>
                        <span><b>Available balance</b>${money(affiliate.availableBalance)}</span>
                        <span><b>Applied</b>${formatDate(affiliate.createdAt)}</span>
                    </div>

                    <div class="affiliate-link-row">
                        <code>${escapeHtml(link)}</code>
                        <button class="btn-sm" data-affiliate-action="copy" data-link="${escapeHtml(link)}">Copy link</button>
                    </div>

                    <div class="affiliate-admin-actions">
                        ${statusActions}
                        <button class="btn-sm" data-affiliate-action="portal">Open affiliate portal</button>
                        <button class="btn-sm" data-affiliate-action="withdrawals">Affiliate withdrawals</button>
                    </div>
                </article>
            `;
        }).join('');
    }

    function renderMaterials() {
        const el = document.getElementById('acMaterialList');
        if (!el) return;

        if (!state.materials.length) {
            el.innerHTML = '<div class="empty-state">No promotional links published yet.</div>';
            return;
        }

        el.innerHTML = state.materials.map(material => {
            const active = material.active !== false;
            const url = publicHttpsUrl(material.url);
            const preview = url ? safePreviewHtml(url, material.type) : '';

            return `
                <article class="affiliate-material-row">
                    <div class="affiliate-material-info">
                        <strong>${escapeHtml(material.title || 'Promotional material')}</strong>
                        <div class="affiliate-help">
                            ${escapeHtml(material.type || 'other')}
                            · ${escapeHtml(material.url || 'No URL')}
                            · ${formatDate(material.createdAt)}
                        </div>
                        ${material.description
                            ? `<div class="affiliate-material-description">${escapeHtml(material.description)}</div>`
                            : ''}
                        ${preview ? `<div class="affiliate-admin-preview">${preview}</div>` : ''}
                    </div>
                    <div class="affiliate-admin-actions">
                        <span class="affiliate-status ${active ? 'good' : 'bad'}">${active ? 'published' : 'hidden'}</span>
                        <button class="btn-sm" data-material-action="toggle" data-id="${escapeHtml(material.id)}">
                            ${active ? 'Hide' : 'Publish'}
                        </button>
                        <button class="btn-sm danger" data-material-action="delete" data-id="${escapeHtml(material.id)}">Delete</button>
                    </div>
                </article>
            `;
        }).join('');
    }

    async function saveCommissionRates() {
        const first = Number(document.getElementById('acFirstDepositPct')?.value);
        const recurring = Number(document.getElementById('acRecurringDepositPct')?.value);
        const status = document.getElementById('acRatesStatus');

        if (!Number.isFinite(first) || first < 0 || first > 100
            || !Number.isFinite(recurring) || recurring < 0 || recurring > 100) {
            notify('Commission rates must be from 0 to 100.', 'error');
            return;
        }

        try {
            await requireAdmin();
            await db.collection('settings').doc('global').set({
                affiliateFirstDepositPercent: first,
                affiliateRecurringDepositPercent: recurring,
                updatedAt: Date.now()
            }, { merge: true });

            if (status) {
                status.textContent = 'Commission rates saved.';
                status.style.color = 'var(--green)';
            }

            if (typeof window.logAdminAction === 'function') {
                await window.logAdminAction(
                    `Updated affiliate commission rates: first ${first}%, recurring ${recurring}%`
                );
            }

            notify('Affiliate commission rates saved.', 'success');
        } catch (error) {
            if (status) {
                status.textContent = error.message;
                status.style.color = 'var(--red)';
            }
            notify('Could not save commission rates: ' + error.message, 'error');
        }
    }

    async function publishMaterial() {
        const title = (document.getElementById('acMaterialTitle')?.value || '').trim();
        const type = document.getElementById('acMaterialType')?.value || 'other';
        const description = (document.getElementById('acMaterialDescription')?.value || '').trim();
        const url = publicHttpsUrl(document.getElementById('acMaterialUrl')?.value);
        const status = document.getElementById('acUploadStatus');

        if (!title) {
            notify('Enter a title.', 'error');
            return;
        }
        if (!url) {
            notify('Enter a valid public HTTPS URL.', 'error');
            return;
        }

        try {
            const user = await requireAdmin();
            const material = {
                title: title.slice(0, 100),
                type,
                description: description.slice(0, 500),
                url,
                active: true,
                createdAt: Date.now(),
                updatedAt: Date.now(),
                createdBy: user.uid
            };

            const doc = await db.collection(MATERIALS_COLLECTION).add(material);
            state.materials.unshift({ id: doc.id, ...material });

            document.getElementById('acMaterialTitle').value = '';
            document.getElementById('acMaterialDescription').value = '';
            document.getElementById('acMaterialUrl').value = '';
            document.getElementById('acMaterialPreview').innerHTML = '';

            if (status) {
                status.textContent = 'Promotional link published.';
                status.style.color = 'var(--green)';
            }

            renderMaterials();

            if (typeof window.logAdminAction === 'function') {
                await window.logAdminAction(`Published affiliate material "${title}"`);
            }

            notify('Promotional material published.', 'success');
        } catch (error) {
            console.error(error);
            if (status) {
                status.textContent = error.message;
                status.style.color = 'var(--red)';
            }
            notify('Could not publish material: ' + error.message, 'error');
        }
    }

    async function setAffiliateStatus(uid, status) {
        await requireAdmin();
        await db.collection('affiliates').doc(uid).update({
            status,
            updatedAt: Date.now()
        });

        if (typeof window.logAdminAction === 'function') {
            await window.logAdminAction(`Set affiliate ${uid} status to ${status}`);
        }

        await loadAffiliateControl();
    }

    async function handleAffiliateAction(button) {
        const action = button.dataset.affiliateAction;
        const uid = button.dataset.uid;

        if (action === 'copy') {
            try {
                await navigator.clipboard.writeText(button.dataset.link || '');
                notify('Referral link copied.', 'success');
            } catch (_) {
                prompt('Copy referral link:', button.dataset.link || '');
            }
            return;
        }

        if (action === 'portal') {
            window.open('/partners/dashboard', '_blank', 'noopener');
            return;
        }

        if (action === 'withdrawals') {
            if (typeof window.switchTab === 'function') {
                window.switchTab('affiliateWithdrawals');
            }
            return;
        }

        if (action === 'approve' || action === 'reject') {
            const fn = action === 'approve' ? window.approveAffiliate : window.rejectAffiliate;
            if (typeof fn !== 'function') {
                throw new Error(`Existing ${action}Affiliate function was not found.`);
            }
            await fn(uid);
            await loadAffiliateControl();
            return;
        }

        if (action === 'suspend') {
            if (!confirm('Suspend this affiliate?')) return;
            await setAffiliateStatus(uid, 'suspended');
            notify('Affiliate suspended.', 'success');
            return;
        }

        if (action === 'activate') {
            if (!confirm('Activate this affiliate?')) return;
            await setAffiliateStatus(uid, 'active');
            notify('Affiliate activated.', 'success');
        }
    }

    async function handleMaterialAction(button) {
        const id = button.dataset.id;
        const action = button.dataset.materialAction;
        const material = state.materials.find(item => item.id === id);
        if (!material) return;

        try {
            await requireAdmin();

            if (action === 'toggle') {
                const active = material.active === false;
                await db.collection(MATERIALS_COLLECTION).doc(id).update({
                    active,
                    updatedAt: Date.now()
                });
                material.active = active;
                renderMaterials();
                notify(active ? 'Material published.' : 'Material hidden.', 'success');
                return;
            }

            if (action === 'delete') {
                if (!confirm(`Delete "${material.title || 'this material'}"?`)) return;

                await db.collection(MATERIALS_COLLECTION).doc(id).delete();
                state.materials = state.materials.filter(item => item.id !== id);
                renderMaterials();

                if (typeof window.logAdminAction === 'function') {
                    await window.logAdminAction(`Deleted affiliate material "${material.title || id}"`);
                }
                notify('Material deleted.', 'success');
            }
        } catch (error) {
            console.error(error);
            notify('Could not update material: ' + error.message, 'error');
        }
    }

    function attachHandlers() {
        document.getElementById('affiliateControlRefresh')
            ?.addEventListener('click', loadAffiliateControl);

        document.getElementById('acSaveRates')
            ?.addEventListener('click', saveCommissionRates);

        document.getElementById('acUploadMaterial')
            ?.addEventListener('click', publishMaterial);

        document.getElementById('acAffiliateSearch')
            ?.addEventListener('input', renderAffiliateList);

        document.getElementById('acAffiliateStatus')
            ?.addEventListener('change', renderAffiliateList);

        document.getElementById('acMaterialUrl')
            ?.addEventListener('input', () => {
                const url = document.getElementById('acMaterialUrl').value;
                const type = document.getElementById('acMaterialType')?.value || 'other';
                const preview = document.getElementById('acMaterialPreview');
                if (preview) preview.innerHTML = safePreviewHtml(url, type);
            });

        document.getElementById('acMaterialType')
            ?.addEventListener('change', () => {
                const url = document.getElementById('acMaterialUrl')?.value || '';
                const type = document.getElementById('acMaterialType').value;
                const preview = document.getElementById('acMaterialPreview');
                if (preview) preview.innerHTML = safePreviewHtml(url, type);
            });

        document.getElementById('acAffiliateList')
            ?.addEventListener('click', async event => {
                const button = event.target.closest('[data-affiliate-action]');
                if (!button) return;

                button.disabled = true;
                try {
                    await handleAffiliateAction(button);
                } catch (error) {
                    notify(error.message || 'Affiliate action failed.', 'error');
                } finally {
                    button.disabled = false;
                }
            });

        document.getElementById('acMaterialList')
            ?.addEventListener('click', async event => {
                const button = event.target.closest('[data-material-action]');
                if (!button) return;

                button.disabled = true;
                try {
                    await handleMaterialAction(button);
                } finally {
                    button.disabled = false;
                }
            });
    }

    // Hook into the existing admin tab navigation.
    const originalSwitchTab = window.switchTab;
    if (typeof originalSwitchTab === 'function') {
        window.switchTab = function (tabId) {
            const result = originalSwitchTab.apply(this, arguments);
            if (tabId === 'affiliateControl') loadAffiliateControl();
            return result;
        };
    }

    attachHandlers();
    console.log('Affiliate control (URL uploads) loaded.');
})();
