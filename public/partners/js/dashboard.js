// public/partners/js/dashboard.js

const firebaseConfig = {
    apiKey: 'AIzaSyBYgC9_4_Sv2Ikqw5I2gKUWYJ-lhAybNRE',
    authDomain: 'kmhiu-2693c.firebaseapp.com',
    projectId: 'kmhiu-2693c',
    storageBucket: 'kmhiu-2693c.firebasestorage.app',
    messagingSenderId: '642375941060',
    appId: '1:642375941060:web:214540d0a9c1e25bbcc291'
};

if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const appRoot = document.getElementById('app');

let state = { page: 'dashboard', data: null, user: null };

const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c =>
    ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c])
);
const money = v => '৳' + (Number(v) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
const date = v => v ? new Date(Number(v)).toLocaleString() : '—';

function toast(message) {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove('show'), 3000);
}

async function api(action, payload = {}) {
    const user = auth.currentUser;
    if (!user) throw new Error('Please sign in again.');
    const token = await user.getIdToken();
    const res = await fetch('/api/affiliate-portal', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + token
        },
        body: JSON.stringify({ action, ...payload })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) throw new Error(data.error || 'Request failed.');
    return data;
}

async function loadDashboard() {
    const data = await api('dashboard');
    state.data = data;
    document.getElementById('affiliateEmail').textContent = data.affiliate.email || auth.currentUser.email || '';
    renderPage();
}

function metric(label, value, hint = '') {
    return `<div class="metric"><div class="label">${esc(label)}</div>
        <div class="value">${esc(value)}</div><div class="hint">${esc(hint)}</div></div>`;
}

function pageHeader(title, subtitle = '') {
    return `<h1>${esc(title)}</h1><p class="subtitle">${esc(subtitle)}</p>`;
}

function dashboardPage() {
    const m = state.data.metrics;
    return `${pageHeader('Dashboard', 'Your affiliate performance at a glance.')}
        <div class="grid metrics">
            ${metric('Total earnings', money(m.totalEarnings))}
            ${metric('Available balance', money(m.availableBalance))}
            ${metric('Pending commission', money(m.pendingCommission))}
            ${metric('Total clicks', m.totalClicks)}
            ${metric('Unique visitors', m.uniqueVisitors)}
            ${metric('Registered players', m.registeredPlayers)}
            ${metric('First-time depositors', m.firstTimeDepositors)}
            ${metric('Active players', m.activePlayers, 'Active in the last 30 days')}
            ${metric('Conversion rate', Number(m.conversionRate).toFixed(2) + '%')}
            ${metric('Estimated NGR', money(m.ngr), 'Based on referred players’ wagered − won stats')}
        </div>
        <div class="grid two-col">
            <section class="card">
                <div class="row"><h2>Your primary referral link</h2><button class="secondary" id="showQr">QR code</button></div>
                <div class="link-box"><code id="mainLink"></code><button class="secondary" data-copy="mainLink">Copy</button></div>
                <div id="qrBox"></div>
            </section>
            <section class="card">
                <h2>Quick actions</h2>
                <div class="actions">
                    <button class="primary" data-goto="links">Create referral code</button>
                    <button class="secondary" data-goto="campaigns">Create campaign</button>
                    <button class="secondary" data-goto="withdrawals">Request withdrawal</button>
                </div>
                <p class="small">Referral signup attribution is applied when a player registers through your active code.</p>
            </section>
        </div>`;
}

function linksPage() {
    const codes = state.data.codes || [];

    const rows = codes.map(codeData => {
        const url = referralUrl(codeData.code);
        const clicks = Number(codeData.clicks) || 0;
        const uniqueVisitors = Number(codeData.uniqueVisitors) || 0;
        const signups = Number(codeData.signups) || 0;
        const conversion = Number(codeData.conversionRate) || 0;

        return `
            <tr>
                <td>
                    <strong>${esc(codeData.code)}</strong>
                    ${codeData.isPrimary
                        ? '<span class="badge good">Primary</span>'
                        : ''}
                </td>
                <td>${esc(codeData.label || 'Custom link')}</td>
                <td>${clicks.toLocaleString()}</td>
                <td>${uniqueVisitors.toLocaleString()}</td>
                <td>${signups.toLocaleString()}</td>
                <td>${conversion.toFixed(2)}%</td>
                <td>
                    <button class="secondary" data-copy-url="${esc(url)}">
                        Copy link
                    </button>
                </td>
            </tr>
        `;
    }).join('');

    const primary = state.data.affiliate.referralCode;

    return `${pageHeader(
        'My Referral Links',
        'Create campaign links and see how many people visit and register.'
    )}
        <div class="grid two-col">
            <section class="card">
                <h2>Create a custom code</h2>
                <p class="small">Use 4–16 letters, numbers, underscores, or hyphens.</p>

                <label for="newCode">Code</label>
                <input id="newCode" maxlength="16" placeholder="EXAMPLE25">

                <label for="newCodeLabel">Label</label>
                <input id="newCodeLabel" maxlength="60" placeholder="Summer campaign">

                <div class="actions">
                    <button class="primary" id="createCodeBtn">Create code</button>
                </div>
            </section>

            <section class="card">
                <h2>Referral link builder</h2>

                <label for="linkCode">Choose a referral code</label>
                <select id="linkCode">
                    ${codes.map(codeData => `
                        <option value="${esc(codeData.code)}">
                            ${esc(codeData.code)}${codeData.isPrimary ? ' — Primary' : ''}
                        </option>
                    `).join('')}
                </select>

                <div class="link-box">
                    <code id="builtLink"></code>
                    <button class="secondary" data-copy="builtLink">Copy</button>
                </div>
            </section>
        </div>

        <section class="card" style="margin-top:14px">
            <div class="row">
                <div>
                    <h2>Your referral performance</h2>
                    <p class="small">Metrics update when visits and referred player registrations are recorded.</p>
                </div>
                <button class="secondary" id="refreshLinks">Refresh</button>
            </div>

            <div class="table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th>Code</th>
                            <th>Label</th>
                            <th>Clicks</th>
                            <th>Unique visitors</th>
                            <th>Signups</th>
                            <th>Conversion</th>
                            <th>Link</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows || '<tr><td colspan="7">No referral links are available yet.</td></tr>'}
                    </tbody>
                </table>
            </div>

            <p class="small">
                Primary link: ${esc(primary || 'Not assigned yet')}
            </p>
        </section>`;
}

function campaignsPage() {
    const codes = state.data.codes || [];
    const allCodes = [state.data.affiliate.referralCode, ...codes.map(c => c.code)]
        .filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i);
    const campaigns = state.data.campaigns || [];

    return `${pageHeader('Campaigns', 'Organize links by promotion, channel, or audience.')}
        <section class="card"><h2>Create a campaign</h2>
            <div class="grid two-col">
                <div><label>Campaign name</label><input id="campaignName" maxlength="80" placeholder="Facebook winter promo"></div>
                <div><label>Referral code</label><select id="campaignCode">${allCodes.map(c=>`<option>${esc(c)}</option>`).join('')}</select></div>
            </div>
            <label>Destination path (optional)</label><input id="campaignDestination" value="/register">
            <div class="actions"><button class="primary" id="createCampaignBtn">Create campaign</button></div>
        </section>
        <section class="card" style="margin-top:14px"><h2>Your campaigns</h2>
            ${campaigns.length ? campaigns.map(c => `<div class="material"><div><strong>${esc(c.name)}</strong>
                <div class="small">Code: ${esc(c.code)} · ${date(c.createdAt)}</div>
                <div class="small">${esc(campaignUrl(c))}</div></div>
                <button class="secondary" data-copy-url="${esc(campaignUrl(c))}">Copy link</button></div>`).join('')
                : '<div class="empty">No campaigns created yet.</div>'}
        </section>`;
}

function analyticsPage() {
    const m = state.data.metrics;
    return `${pageHeader('Analytics', 'Click, visitor, registration, and player performance.')}
        <div class="grid metrics">
            ${metric('Clicks', m.totalClicks)}
            ${metric('Unique visitors', m.uniqueVisitors)}
            ${metric('Registered players', m.registeredPlayers)}
            ${metric('Conversion rate', Number(m.conversionRate).toFixed(2) + '%')}
            ${metric('First-time depositors', m.firstTimeDepositors)}
            ${metric('Active players', m.activePlayers)}
            ${metric('Estimated NGR', money(m.ngr))}
        </div>
        <section class="card"><h2>Metric notes</h2>
            <p class="small">Unique visitors are deduplicated using a hashed browser identifier. Active players are referred players with activity recorded within 30 days. NGR is an estimate from user wagered/won totals; use verified bet and payout ledgers for financial reporting.</p>
        </section>`;
}

function playersPage() {
    return `${pageHeader('Referred Players', 'Player-level personal information is not exposed in the affiliate portal.')}
        <section class="card"><h2>Privacy-protected player reporting</h2>
            <p>Your dashboard shows aggregate registered players, first-time depositors, and active players. The current data model does not provide an affiliate-safe player list or player-level consent controls, so individual player identities are intentionally not displayed.</p>
            <p class="small">Registered players: ${state.data.metrics.registeredPlayers} · FTDs: ${state.data.metrics.firstTimeDepositors}</p>
        </section>`;
}

function reportsPage() {
    return `${pageHeader('Reports', 'Download a summary of your current performance.')}
        <section class="card"><h2>Performance summary</h2>
            <p class="small">Export includes aggregate totals, not personally identifiable player information.</p>
            <button class="primary" id="downloadReport">Download CSV</button>
        </section>`;
}

function earningsPage() {
    const rows = (state.data.commissions || []).map(c => `<tr>
        <td>${date(c.timestamp)}</td><td>${money(c.depositAmount)}</td>
        <td>${money(c.commission)}</td><td>${esc(c.type || 'commission')}</td>
        <td><span class="badge ${c.status === 'pending' ? 'Pending' : 'good'}">${esc(c.status || 'Credited')}</span></td>
    </tr>`).join('');

    return `${pageHeader('Earnings & Commission History', 'Review recorded affiliate commissions.')}
        <div class="grid metrics">
            ${metric('Total earnings', money(state.data.metrics.totalEarnings))}
            ${metric('Available balance', money(state.data.metrics.availableBalance))}
            ${metric('Pending commission', money(state.data.metrics.pendingCommission))}
        </div>
        <section class="card"><div class="table-wrap"><table><thead><tr><th>Date</th><th>Deposit</th><th>Commission</th><th>Type</th><th>Status</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="5">No commission records yet.</td></tr>'}</tbody></table></div></section>`;
}

function withdrawalsPage() {
    return `${pageHeader('Withdrawals', 'Request a payout to your saved payment method.')}
        <section class="card">
            <p>Available balance: <strong>${money(state.data.metrics.availableBalance)}</strong></p>
            <label>Amount (minimum 100 ৳)</label><input type="number" id="withdrawAmount" min="100" step="1">
            <p class="small">Payment details are taken from your Payment Methods settings.</p>
            <button class="primary" id="withdrawBtn">Request withdrawal</button>
        </section>
        <section class="card" style="margin-top:14px"><h2>Withdrawal requests</h2>
            <p class="small">The request history is shown in the notifications/financial records once loaded by your existing withdrawal-history endpoint.</p>
            <button class="secondary" id="reloadData">Refresh portal data</button>
        </section>`;
}

function paymentsPage() {
    const p = state.data.affiliate.paymentDetails || {};
    return `${pageHeader('Payment Methods', 'Save the payout details used for affiliate withdrawals.')}
        <section class="card">
            <label>Payment method</label><input id="payMethod" value="${esc(p.method || '')}" placeholder="Bank, bKash, Nagad, etc.">
            <label>Account name</label><input id="payName" value="${esc(p.accountName || '')}">
            <label>Account number / wallet</label><input id="payNumber" value="${esc(p.accountNumber || '')}">
            <label>Additional payout instructions</label><textarea id="payNotes">${esc(p.notes || '')}</textarea>
            <button class="primary" id="savePayments">Save payment details</button>
        </section>`;
}

function notificationsPage() {
    const list = state.data.notifications || [];
    return `${pageHeader('Notifications', 'Affiliate account and platform updates.')}
        <section class="card">${list.length ? list.map(n => `<div class="material">
            <div><strong>${esc(n.message || n.title || 'Notification')}</strong>
            <div class="small">${date(n.timestamp)} · ${esc(n.type || 'system')}</div></div>
            <span class="badge">${n.read ? 'Read' : 'New'}</span></div>`).join('')
            : '<div class="empty">No notifications.</div>'}</section>`;
}

function affiliateMaterialEmbed(material) {
    let url;

    try {
        url = new URL(String(material.url || ''));
        if (url.protocol !== 'https:') return '';
    } catch (_) {
        return '';
    }

    const safeUrl = esc(url.href);
    const type = String(material.type || '').toLowerCase();

    // Images and GIFs
    if (
        ['banner', 'image', 'gif'].includes(type) ||
        /\.(png|jpe?g|gif|webp|svg)(\?.*)?$/i.test(url.href)
    ) {
        return `
            <img class="affiliate-portal-media"
                 src="${safeUrl}"
                 alt="${esc(material.title || 'Affiliate material')}"
                 loading="lazy">
        `;
    }

    // Direct video links
    if (
        type === 'video' ||
        /\.(mp4|webm|ogg)(\?.*)?$/i.test(url.href)
    ) {
        return `
            <video class="affiliate-portal-media"
                   src="${safeUrl}"
                   controls
                   playsinline
                   preload="metadata"></video>
        `;
    }

    // YouTube and Vimeo links
    let embedUrl = '';

    if (url.hostname === 'youtu.be') {
        const id = url.pathname.split('/').filter(Boolean)[0];
        if (id) {
            embedUrl = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}`;
        }
    } else if (url.hostname.endsWith('youtube.com')) {
        const id = url.searchParams.get('v');
        if (id) {
            embedUrl = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}`;
        }
    } else if (url.hostname.endsWith('vimeo.com')) {
        const id = url.pathname.split('/').filter(Boolean).pop();
        if (id && /^\d+$/.test(id)) {
            embedUrl = `https://player.vimeo.com/video/${id}`;
        }
    }

    if (embedUrl) {
        return `
            <iframe class="affiliate-portal-video"
                    src="${esc(embedUrl)}"
                    title="${esc(material.title || 'Affiliate video')}"
                    loading="lazy"
                    referrerpolicy="strict-origin-when-cross-origin"
                    allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
                    allowfullscreen></iframe>
        `;
    }

    // Other HTTPS materials appear as a link
    return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">Open material</a>`;
}

function materialsPage() {
    const materials = state.data.materials || [];

    return `${pageHeader(
        'Marketing Materials',
        'Approved promotional tools and creative assets.'
    )}
    <section class="card">
        ${
            materials.length
                ? materials.map(material => `
                    <article class="affiliate-portal-material">
                        <h3>${esc(material.title || 'Promotional material')}</h3>
                        ${
                            material.description
                                ? `<p>${esc(material.description)}</p>`
                                : ''
                        }
                        ${affiliateMaterialEmbed(material)}
                    </article>
                `).join('')
                : '<div class="empty">No approved materials have been published yet.</div>'
        }
    </section>`;
}

function supportPage() {
    return `${pageHeader('Support', 'Contact the affiliate support team.')}
        <div class="grid two-col">
            <section class="card"><h2>Submit a support ticket</h2>
                <label>Subject</label><input id="ticketSubject" maxlength="120">
                <label>Message</label><textarea id="ticketMessage" maxlength="4000"></textarea>
                <button class="primary" id="submitTicket">Submit ticket</button>
            </section>
            <section class="card"><h2>Help &amp; policies</h2>
                <p>For urgent account or payout questions, submit a ticket with relevant details. Do not include passwords or verification codes.</p>
                <p><a href="/partners/terms" target="_blank">Affiliate terms and agreement</a></p>
                <p class="small">Live chat, a knowledge base, and FAQ content require support tooling/content to be configured separately.</p>
            </section>
        </div>`;
}

function settingsPage() {
    const prefs = state.data.affiliate.notificationPreferences || {};
    return `${pageHeader('Account Settings', 'Manage portal preferences and account security.')}
        <div class="grid two-col">
            <section class="card"><h2>Notification preferences</h2>
                <label><input type="checkbox" id="prefCommissions" ${prefs.commissions !== false ? 'checked' : ''}> Commission updates</label>
                <label><input type="checkbox" id="prefWithdrawals" ${prefs.withdrawals !== false ? 'checked' : ''}> Withdrawal updates</label>
                <label><input type="checkbox" id="prefAnnouncements" ${prefs.announcements !== false ? 'checked' : ''}> Announcements</label>
                <button class="primary" id="savePreferences">Save preferences</button>
            </section>
            <section class="card"><h2>Account security</h2>
                <p>Signed in as <strong>${esc(auth.currentUser.email || '')}</strong></p>
                <button class="secondary" id="passwordReset">Email password reset link</button>
                <p class="small">Two-factor authentication and login-history tracking are not enabled by this portal. Configure them in Firebase Authentication before presenting them as available security features.</p>
            </section>
        </div>`;
}

const renderers = {
    dashboard: dashboardPage, links: linksPage, campaigns: campaignsPage,
    materials: materialsPage, analytics: analyticsPage, players: playersPage,
    reports: reportsPage, earnings: earningsPage, withdrawals: withdrawalsPage,
    payments: paymentsPage, notifications: notificationsPage,
    support: supportPage, settings: settingsPage
};

function renderPage() {
    if (!state.data) return;
    const titles = {
        dashboard:'Dashboard', links:'My Referral Links', campaigns:'Campaigns',
        materials:'Marketing Materials', analytics:'Analytics', players:'Referred Players',
        reports:'Reports', earnings:'Earnings & Commission History',
        withdrawals:'Withdrawals', payments:'Payment Methods',
        notifications:'Notifications', support:'Support', settings:'Settings'
    };
    document.getElementById('pageTitle').textContent = titles[state.page] || 'Dashboard';
    appRoot.innerHTML = (renderers[state.page] || dashboardPage)();
    wirePage();
}

function referralUrl(code) {
    return `https://bdwin777.site/register?ref=${encodeURIComponent(code || '')}`;
}
function campaignUrl(c) {
    const destination = String(c.destination || '/register');
    const path = destination.startsWith('/') ? destination : '/register';
    return `${location.origin}${path}${path.includes('?') ? '&' : '?'}ref=${encodeURIComponent(c.code)}&campaign=${encodeURIComponent(c.id || '')}`;
}
function copyText(value) {
    navigator.clipboard?.writeText(value).then(() => toast('Copied link.'));
}
function downloadCsv() {
    const m = state.data.metrics;
    const rows = [
        ['Metric', 'Value'],
        ['Total earnings', m.totalEarnings],
        ['Available balance', m.availableBalance],
        ['Pending commission', m.pendingCommission],
        ['Total clicks', m.totalClicks],
        ['Unique visitors', m.uniqueVisitors],
        ['Registered players', m.registeredPlayers],
        ['First-time depositors', m.firstTimeDepositors],
        ['Active players', m.activePlayers],
        ['Conversion rate (%)', Number(m.conversionRate).toFixed(2)],
        ['Estimated NGR', m.ngr]
    ];
    const csv = rows.map(r => r.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'affiliate-report.csv';
    a.click();
    URL.revokeObjectURL(a.href);
}

function wirePage() {
    const primaryCode = state.data.affiliate.referralCode;
    const mainLink = document.getElementById('mainLink');
    if (mainLink) mainLink.textContent = referralUrl(primaryCode);

    const linkCode = document.getElementById('linkCode');
    const builtLink = document.getElementById('builtLink');
    if (linkCode && builtLink) {
        builtLink.textContent = referralUrl(linkCode.value);
        linkCode.onchange = () => builtLink.textContent = referralUrl(linkCode.value);
        document.getElementById('refreshLinks')
    ?.addEventListener('click', loadDashboard);
    }

    document.querySelectorAll('[data-copy]').forEach(btn => btn.onclick = () => {
        const target = document.getElementById(btn.dataset.copy);
        if (target) copyText(target.textContent);
    });
    document.querySelectorAll('[data-copy-url]').forEach(btn => btn.onclick = () => copyText(btn.dataset.copyUrl));

    document.getElementById('showQr')?.addEventListener('click', () => {
        const box = document.getElementById('qrBox');
        box.innerHTML = '<div class="qr" id="qrCanvas"></div>';
        new QRCode(document.getElementById('qrCanvas'), {
            text: referralUrl(primaryCode), width: 160, height: 160
        });
    });

    document.getElementById('createCodeBtn')?.addEventListener('click', async () => {
        try {
            await api('createCode', {
                code: document.getElementById('newCode').value,
                label: document.getElementById('newCodeLabel').value
            });
            toast('Referral code created.');
            await loadDashboard();
        } catch (e) { toast(e.message); }
    });

    document.getElementById('createCampaignBtn')?.addEventListener('click', async () => {
        try {
            await api('createCampaign', {
                name: document.getElementById('campaignName').value,
                code: document.getElementById('campaignCode').value,
                destination: document.getElementById('campaignDestination').value
            });
            toast('Campaign created.');
            await loadDashboard();
        } catch (e) { toast(e.message); }
    });

    document.getElementById('withdrawBtn')?.addEventListener('click', async () => {
        try {
            await api('withdraw', { amount: document.getElementById('withdrawAmount').value });
            toast('Withdrawal request submitted.');
            await loadDashboard();
        } catch (e) { toast(e.message); }
    });

    document.getElementById('savePayments')?.addEventListener('click', saveSettings);
    document.getElementById('savePreferences')?.addEventListener('click', saveSettings);

    document.getElementById('submitTicket')?.addEventListener('click', async () => {
        try {
            await api('createTicket', {
                subject: document.getElementById('ticketSubject').value,
                message: document.getElementById('ticketMessage').value
            });
            toast('Support ticket submitted.');
            document.getElementById('ticketSubject').value = '';
            document.getElementById('ticketMessage').value = '';
        } catch (e) { toast(e.message); }
    });

    document.getElementById('downloadReport')?.addEventListener('click', downloadCsv);
    document.getElementById('reloadData')?.addEventListener('click', loadDashboard);

    document.getElementById('passwordReset')?.addEventListener('click', async () => {
        try {
            await auth.sendPasswordResetEmail(auth.currentUser.email);
            toast('Password reset email sent.');
        } catch (e) { toast(e.message); }
    });
}

// Start the portal after Firebase determines the signed-in user.
auth.onAuthStateChanged(async user => {
    if (!user) {
        location.href = '/partners/login';
        return;
    }

    state.user = user;

    try {
        await loadDashboard();
    } catch (error) {
        console.error('Affiliate portal failed to load:', error);

        appRoot.innerHTML = `
            <section class="card">
                <h2>Could not load affiliate portal</h2>
                <p>${esc(error.message || 'Please try again.')}</p>
                <button class="secondary" onclick="location.reload()">
                    Try again
                </button>
            </section>
        `;
    }
});

// Sidebar navigation.
document.querySelectorAll('.nav-item[data-page]').forEach(button => {
    button.addEventListener('click', () => {
        document.querySelectorAll('.nav-item[data-page]')
            .forEach(item => item.classList.remove('active'));

        button.classList.add('active');
        state.page = button.dataset.page;
        document.getElementById('sidebar')?.classList.remove('open');
        renderPage();
    });
});

// Buttons that navigate to a portal section.
document.addEventListener('click', event => {
    const gotoButton = event.target.closest('[data-goto]');
    if (!gotoButton) return;

    document.querySelector(
        `.nav-item[data-page="${gotoButton.dataset.goto}"]`
    )?.click();
});

// Mobile menu.
document.getElementById('menuButton')?.addEventListener('click', () => {
    document.getElementById('sidebar')?.classList.toggle('open');
});

// Sign out.
document.getElementById('signOutBtn')?.addEventListener('click', async () => {
    try {
        await auth.signOut();
        location.href = '/partners/login';
    } catch (error) {
        toast(error.message || 'Could not sign out.');
    }
});


async function saveSettings() {
    try {
        const payload = {};

        // Only send payment details when the payment form is on the page.
        if (document.getElementById('payMethod')) {
            payload.paymentDetails = {
                method: document.getElementById('payMethod').value || '',
                accountName: document.getElementById('payName').value || '',
                accountNumber: document.getElementById('payNumber').value || '',
                notes: document.getElementById('payNotes').value || ''
            };
        }

        // Only send notification preferences when that form is on the page.
        if (document.getElementById('prefCommissions')) {
            payload.notificationPreferences = {
                commissions: document.getElementById('prefCommissions').checked,
                withdrawals: document.getElementById('prefWithdrawals').checked,
                announcements: document.getElementById('prefAnnouncements').checked
            };
        }

        await api('saveSettings', payload);
        toast('Settings saved.');
        await loadDashboard();
    } catch (error) {
        toast(error.message);
    }
}
