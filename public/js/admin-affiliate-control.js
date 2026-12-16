// ============================================================
// public/js/admin-affiliate-control.js
// Affiliate admin controls and promotional-material uploads.
// Loaded after admin.js and admin-extensions.js.
// ============================================================

(function () {
    'use strict';

    const MATERIALS_COLLECTION = 'affiliateMaterials';
    const MATERIALS_STORAGE_PATH = 'affiliate-materials';
    const MAX_FILE_SIZE = 100 * 1024 * 1024;

    const state = {
        affiliates: [],
        materials: [],
        clicksByAffiliate: {},
        withdrawalCounts: { pending: 0 }
    };

    const h = typeof window.esc === 'function'
        ? window.esc
        : function (value) {
            return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
                return {
                    '&': '&amp;',
                    '<': '&lt;',
                    '>': '&gt;',
                    '"': '&quot;',
                    "'": '&#39;'
                }[c];
            });
        };

    function showMessage(message, type) {
        if (typeof window.showToast === 'function') {
            window.showToast(message, type || 'info');
        } else {
            window.alert(message);
        }
    }

    function money(value) {
        return '৳' + (Number(value) || 0).toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
    }

    function formatDate(value) {
        const number = Number(value);
        return number ? new Date(number).toLocaleString() : '—';
    }

    function currentUser() {
        return firebase.auth().currentUser;
    }

    async function verifyAdminSession() {
        const user = currentUser();
        if (!user) throw new Error('Please sign in as an admin.');

        const userDoc = await db.collection('users').doc(user.uid).get();
        if (!userDoc.exists || userDoc.data().role !== 'admin') {
            throw new Error('Admin access is required.');
        }

        return user;
    }

    function statusClass(status) {
        if (status === 'active') return 'good';
        if (status === 'pending') return 'pending';
        if (status === 'suspended' || status === 'rejected') return 'bad';
        return '';
    }

    async function loadControlData() {
        const affiliateList = document.getElementById('acAffiliateList');
        const materialList = document.getElementById('acMaterialList');

        if (affiliateList) affiliateList.innerHTML = '<div class="empty-state">Loading affiliates…</div>';
        if (materialList) materialList.innerHTML = '<div class="empty-state">Loading materials…</div>';

        try {
            await verifyAdminSession();

            const [affiliatesSnap, materialsSnap, clicksSnap, withdrawalsSnap, settingsSnap] =
                await Promise.all([
                    db.collection('affiliates').get(),
                    db.collection(MATERIALS_COLLECTION).get(),
                    db.collection('affiliateClicks').get(),
                    db.collection('affiliateWithdrawals').where('status', '==', 'pending').get(),
                    db.collection('settings').doc('global').get()
                ]);

            state.affiliates = affiliatesSnap.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            state.materials = materialsSnap.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            })).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

            state.clicksByAffiliate = {};
            clicksSnap.docs.forEach(doc => {
                const data = doc.data();
                const uid = data.affiliateUid;
                if (uid) {
                    state.clicksByAffiliate[uid] = (state.clicksByAffiliate[uid] || 0) + 1;
                }
            });

            state.withdrawalCounts.pending = withdrawalsSnap.size;

            const settings = settingsSnap.exists ? settingsSnap.data() : {};
            const firstInput = document.getElementById('acFirstDepositPct');
            const recurringInput = document.getElementById('acRecurringDepositPct');

            if (firstInput) {
                firstInput.value = settings.affiliateFirstDepositPercent ?? 50;
            }
            if (recurringInput) {
                recurringInput.value = settings.affiliateRecurringDepositPercent ?? 20;
            }

            renderStats();
            renderAffiliateList();
            renderMaterials();

            return true;
        } catch (error) {
            console.error('[affiliate admin] load failed:', error);
            if (affiliateList) {
                affiliateList.innerHTML =
                    `<div class="empty-state">Could not load affiliate data: ${h(error.message)}</div>`;
            }
            if (materialList) {
                materialList.innerHTML =
                    `<div class="empty-state">Could not load materials: ${h(error.message)}</div>`;
            }
            showMessage('Could not load affiliate control: ' + error.message, 'error');
            return false;
        }
    }

    function renderStats() {
        const el = document.getElementById('affiliateControlStats');
        if (!el) return;

        const pending = state.affiliates.filter(a => a.status === 'pending').length;
        const active = state.affiliates.filter(a => a.status === 'active').length;
        const totalClicks = Object.values(state.clicksByAffiliate)
            .reduce((sum, count) => sum + count, 0);
        const totalEarnings = state.affiliates
            .reduce((sum, a) => sum + (Number(a.totalEarnings) || 0), 0);

        el.innerHTML = `
            <div class="stat-card">
                <div class="number">${state.affiliates.length}</div>
                <div class="label">Total affiliates</div>
            </div>
            <div class="stat-card">
                <div class="number">${active}</div>
                <div class="label">Active affiliates</div>
            </div>
            <div class="stat-card">
                <div class="number">${pending}</div>
                <div class="label">Pending applications</div>
            </div>
            <div class="stat-card">
                <div class="number">${totalClicks}</div>
                <div class="label">Tracked clicks</div>
            </div>
            <div class="stat-card">
                <div class="number">${money(totalEarnings)}</div>
                <div class="label">Affiliate earnings</div>
            </div>
            <div class="stat-card">
                <div class="number">${state.withdrawalCounts.pending}</div>
                <div class="label">Pending affiliate withdrawals</div>
            </div>
        `;
    }

    function getFilteredAffiliates() {
        const query = (document.getElementById('acAffiliateSearch')?.value || '')
            .trim().toLowerCase();
        const status = document.getElementById('acAffiliateStatus')?.value || 'all';

        return state.affiliates
            .filter(a => status === 'all' || a.status === status)
            .filter(a => {
                if (!query) return true;
                return [
                    a.id,
                    a.uid,
                    a.name,
                    a.email,
                    a.referralCode
                ].some(value => String(value || '').toLowerCase().includes(query));
            })
            .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
    }

    function referralLink(affiliate) {
        const code = affiliate.referralCode || '';
        return `${location.origin}/register?ref=${encodeURIComponent(code)}`;
    }

    function referredPlayerCount(affiliateUid) {
        const users = Array.isArray(window.adminState?.users) ? window.adminState.users : [];
        return users.filter(user => user.referredBy === affiliateUid).length;
    }

    function renderAffiliateList() {
        const el = document.getElementById('acAffiliateList');
        if (!el) return;

        const affiliates = getFilteredAffiliates();
        if (!affiliates.length) {
            el.innerHTML = '<div class="empty-state">No affiliates match this filter.</div>';
            return;
        }

        el.innerHTML = affiliates.map(affiliate => {
            const uid = affiliate.id;
            const status = affiliate.status || 'unknown';
            const link = referralLink(affiliate);
            const totalEarnings = Number(affiliate.totalEarnings) || 0;
            const availableBalance = Number(affiliate.availableBalance) || 0;
            const clicks = state.clicksByAffiliate[uid] || 0;
            const players = referredPlayerCount(uid);

            const applicationActions = status === 'pending'
                ? `<button class="btn-sm success" data-affiliate-action="approve" data-uid="${h(uid)}">
                       Approve application
                   </button>
                   <button class="btn-sm danger" data-affiliate-action="reject" data-uid="${h(uid)}">
                       Reject
                   </button>`
                : '';

            const statusActions = status === 'active'
                ? `<button class="btn-sm danger" data-affiliate-action="suspend" data-uid="${h(uid)}">
                       Suspend
                   </button>`
                : status === 'suspended' || status === 'rejected'
                    ? `<button class="btn-sm success" data-affiliate-action="activate" data-uid="${h(uid)}">
                           Activate
                       </button>`
                    : '';

            return `
                <article class="affiliate-admin-card">
                    <div class="affiliate-admin-card-top">
                        <div>
                            <strong>${h(affiliate.name || 'Affiliate')}</strong>
                            <div class="affiliate-help">${h(affiliate.email || 'No email')}</div>
                        </div>
                        <span class="affiliate-status ${statusClass(status)}">${h(status)}</span>
                    </div>

                    <div class="affiliate-admin-metrics">
                        <span><b>UID</b> ${h(uid)}</span>
                        <span><b>Referral code</b> ${h(affiliate.referralCode || '—')}</span>
                        <span><b>Referred players</b> ${players}</span>
                        <span><b>Clicks</b> ${clicks}</span>
                        <span><b>Total earnings</b> ${money(totalEarnings)}</span>
                        <span><b>Available</b> ${money(availableBalance)}</span>
                        <span><b>Applied</b> ${formatDate(affiliate.createdAt)}</span>
                    </div>

                    <div class="affiliate-link-row">
                        <code>${h(link)}</code>
                        <button class="btn-sm" data-affiliate-action="copy" data-link="${h(link)}">
                            Copy referral link
                        </button>
                    </div>

                    <div class="affiliate-admin-actions">
                        ${applicationActions}
                        ${statusActions}
                        <button class="btn-sm" data-affiliate-action="portal">
                            Open affiliate portal
                        </button>
                        <button class="btn-sm" data-affiliate-action="withdrawals">
                            Review withdrawals
                        </button>
                    </div>
                </article>
            `;
        }).join('');
    }

    function renderMaterials() {
        const el = document.getElementById('acMaterialList');
        if (!el) return;

        if (!state.materials.length) {
            el.innerHTML = '<div class="empty-state">No promotional materials uploaded yet.</div>';
            return;
        }

        el.innerHTML = state.materials.map(material => {
            const active = material.active !== false;
            const type = material.type || 'other';
            const fileName = material.fileName || '';

            return `
                <article class="affiliate-material-row">
                    <div class="affiliate-material-info">
                        <strong>${h(material.title || fileName || 'Marketing material')}</strong>
                        <div class="affiliate-help">
                            ${h(type)} · ${h(fileName)} · Uploaded ${formatDate(material.createdAt)}
                        </div>
                        ${material.description
                            ? `<div class="affiliate-material-description">${h(material.description)}</div>`
                            : ''}
                        ${material.url
                            ? `<a href="${h(material.url)}" target="_blank" rel="noopener">Open file</a>`
                            : '<span class="affiliate-help">No file URL</span>'}
                    </div>
                    <div class="affiliate-admin-actions">
                        <span class="affiliate-status ${active ? 'good' : 'bad'}">
                            ${active ? 'published' : 'hidden'}
                        </span>
                        <button class="btn-sm" data-material-action="toggle" data-id="${h(material.id)}">
                            ${active ? 'Hide' : 'Publish'}
                        </button>
                        <button class="btn-sm danger" data-material-action="delete" data-id="${h(material.id)}">
                            Delete
                        </button>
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
            showMessage('Commission rates must be between 0 and 100.', 'error');
            return;
        }

        try {
            await verifyAdminSession();
            await db.collection('settings').doc('global').set({
                affiliateFirstDepositPercent: first,
                affiliateRecurringDepositPercent: recurring,
                updatedAt: Date.now()
            }, { merge: true });

            if (status) {
                status.textContent = 'Saved. These rates are used by the existing deposit approval code.';
                status.style.color = 'var(--green)';
            }

            if (typeof window.logAdminAction === 'function') {
                await window.logAdminAction(
                    `Updated affiliate commission rates: first ${first}%, recurring ${recurring}%`
                );
            }

            showMessage('Affiliate commission rates saved.', 'success');
        } catch (error) {
            console.error(error);
            if (status) {
                status.textContent = error.message;
                status.style.color = 'var(--red)';
            }
            showMessage('Could not save commission rates: ' + error.message, 'error');
        }
    }

    function safeFileName(name) {
        return String(name || 'upload')
            .normalize('NFKD')
            .replace(/[^a-zA-Z0-9._-]/g, '-')
            .replace(/-+/g, '-')
            .slice(-120);
    }

    async function uploadMaterial() {
        const titleInput = document.getElementById('acMaterialTitle');
        const typeInput = document.getElementById('acMaterialType');
        const descriptionInput = document.getElementById('acMaterialDescription');
        const fileInput = document.getElementById('acMaterialFile');
        const status = document.getElementById('acUploadStatus');

        const title = (titleInput?.value || '').trim();
        const type = typeInput?.value || 'other';
        const description = (descriptionInput?.value || '').trim();
        const file = fileInput?.files?.[0];

        if (!title) {
            showMessage('Enter a title for the material.', 'error');
            return;
        }
        if (!file) {
            showMessage('Choose a file to upload.', 'error');
            return;
        }
        if (file.size > MAX_FILE_SIZE) {
            showMessage('File exceeds the 100 MB upload limit.', 'error');
            return;
        }

        const allowedTypes = [
            'image/png',
            'image/jpeg',
            'image/gif',
            'image/webp',
            'image/svg+xml',
            'video/mp4',
            'video/webm',
            'application/pdf',
            'text/plain'
        ];

        if (file.type && !allowedTypes.includes(file.type)) {
            showMessage('This file type is not allowed.', 'error');
            return;
        }

        const user = currentUser();
        if (!user) {
            showMessage('Please sign in as an admin.', 'error');
            return;
        }

        const button = document.getElementById('acUploadMaterial');
        if (button) {
            button.disabled = true;
            button.textContent = 'Uploading…';
        }
        if (status) status.textContent = 'Uploading file…';

        const storagePath =
            `${MATERIALS_STORAGE_PATH}/${user.uid}/${Date.now()}-${safeFileName(file.name)}`;

        try {
            await verifyAdminSession();

            const storageRef = firebase.storage().ref(storagePath);
            await storageRef.put(file, {
                contentType: file.type || 'application/octet-stream',
                customMetadata: {
                    uploadedBy: user.uid,
                    materialType: type
                }
            });

            const url = await storageRef.getDownloadURL();
            const material = {
                title,
                type,
                description,
                fileName: file.name,
                contentType: file.type || '',
                size: file.size,
                url,
                storagePath,
                active: true,
                createdAt: Date.now(),
                updatedAt: Date.now(),
                createdBy: user.uid
            };

            const docRef = await db.collection(MATERIALS_COLLECTION).add(material);
            state.materials.unshift({ id: docRef.id, ...material });

            if (titleInput) titleInput.value = '';
            if (descriptionInput) descriptionInput.value = '';
            if (fileInput) fileInput.value = '';
            if (status) status.textContent = 'Upload complete and published.';

            renderMaterials();

            if (typeof window.logAdminAction === 'function') {
                await window.logAdminAction(`Published affiliate material "${title}"`);
            }

            showMessage('Promotional material uploaded and published.', 'success');
        } catch (error) {
            console.error('[affiliate material upload]', error);
            if (status) status.textContent = error.message || 'Upload failed.';
            showMessage('Upload failed: ' + (error.message || 'Unknown error'), 'error');
        } finally {
            if (button) {
                button.disabled = false;
                button.innerHTML = '<i class="fas fa-cloud-upload-alt"></i> Upload and publish';
            }
        }
    }

    async function updateAffiliateStatus(uid, status) {
        const allowed = ['active', 'suspended', 'rejected'];
        if (!allowed.includes(status)) throw new Error('Invalid affiliate status.');

        await verifyAdminSession();
        await db.collection('affiliates').doc(uid).update({
            status,
            updatedAt: Date.now()
        });

        if (typeof window.logAdminAction === 'function') {
            await window.logAdminAction(`Set affiliate ${uid} status to ${status}`);
        }

        await loadControlData();
    }

    async function handleAffiliateAction(button) {
        const action = button.dataset.affiliateAction;
        const uid = button.dataset.uid;

        if (action === 'copy') {
            const link = button.dataset.link || '';
            try {
                await navigator.clipboard.writeText(link);
                showMessage('Referral link copied.', 'success');
            } catch {
                window.prompt('Copy this referral link:', link);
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

        if (action === 'approve') {
            if (typeof window.approveAffiliate !== 'function') {
                showMessage('The existing approveAffiliate() function is unavailable.', 'error');
                return;
            }
            await window.approveAffiliate(uid);
            await loadControlData();
            return;
        }

        if (action === 'reject') {
            if (typeof window.rejectAffiliate !== 'function') {
                showMessage('The existing rejectAffiliate() function is unavailable.', 'error');
                return;
            }
            await window.rejectAffiliate(uid);
            await loadControlData();
            return;
        }

        if (action === 'suspend') {
            if (!window.confirm('Suspend this affiliate account?')) return;
            await updateAffiliateStatus(uid, 'suspended');
            showMessage('Affiliate suspended.', 'success');
            return;
        }

        if (action === 'activate') {
            if (!window.confirm('Activate this affiliate account?')) return;
            await updateAffiliateStatus(uid, 'active');
            showMessage('Affiliate activated.', 'success');
        }
    }

    async function handleMaterialAction(button) {
        const action = button.dataset.materialAction;
        const id = button.dataset.id;
        const material = state.materials.find(item => item.id === id);
        if (!material) return;

        try {
            await verifyAdminSession();

            if (action === 'toggle') {
                const active = material.active === false;
                await db.collection(MATERIALS_COLLECTION).doc(id).update({
                    active,
                    updatedAt: Date.now()
                });
                material.active = active;
                material.updatedAt = Date.now();
                renderMaterials();
                showMessage(active ? 'Material published.' : 'Material hidden.', 'success');
                return;
            }

            if (action === 'delete') {
                if (!window.confirm(`Delete "${material.title || material.fileName || 'this material'}"?`)) {
                    return;
                }

                await db.collection(MATERIALS_COLLECTION).doc(id).delete();

                if (material.storagePath) {
                    try {
                        await firebase.storage().ref(material.storagePath).delete();
                    } catch (storageError) {
                        // The Firestore record is deleted even if the file was
                        // already missing or its storage deletion fails.
                        console.warn('Storage file could not be removed:', storageError);
                    }
                }

                state.materials = state.materials.filter(item => item.id !== id);
                renderMaterials();

                if (typeof window.logAdminAction === 'function') {
                    await window.logAdminAction(`Deleted affiliate material "${material.title || id}"`);
                }

                showMessage('Material deleted.', 'success');
            }
        } catch (error) {
            console.error(error);
            showMessage('Could not update material: ' + error.message, 'error');
        }
    }

    function attachHandlers() {
        document.getElementById('affiliateControlRefresh')
            ?.addEventListener('click', loadControlData);

        document.getElementById('acSaveRates')
            ?.addEventListener('click', saveCommissionRates);

        document.getElementById('acUploadMaterial')
            ?.addEventListener('click', uploadMaterial);

        document.getElementById('acAffiliateSearch')
            ?.addEventListener('input', renderAffiliateList);

        document.getElementById('acAffiliateStatus')
            ?.addEventListener('change', renderAffiliateList);

        document.getElementById('acAffiliateList')
            ?.addEventListener('click', async event => {
                const button = event.target.closest('[data-affiliate-action]');
                if (!button) return;
                button.disabled = true;
                try {
                    await handleAffiliateAction(button);
                } catch (error) {
                    console.error(error);
                    showMessage(error.message || 'Affiliate action failed.', 'error');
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

    // Let the existing admin.js handle the normal tab switch, then load
    // this tab's data when Affiliate Control is opened.
    const originalSwitchTab = window.switchTab;
    if (typeof originalSwitchTab === 'function') {
        window.switchTab = function (tabId) {
            const result = originalSwitchTab.apply(this, arguments);
            if (tabId === 'affiliateControl') {
                loadControlData();
            }
            return result;
        };
    }

    attachHandlers();
    console.log('Affiliate admin control loaded.');
})();
