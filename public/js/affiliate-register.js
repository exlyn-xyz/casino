// ============================================================
//  public/js/affiliate-register.js
//  Affiliate application form
// ============================================================

const firebaseConfig = {
    apiKey: 'AIzaSyBYgC9_4_Sv2Ikqw5I2gKUWYJ-lhAybNRE',
    authDomain: 'kmhiu-2693c.firebaseapp.com',
    projectId: 'kmhiu-2693c',
    storageBucket: 'kmhiu-2693c.firebasestorage.app',
    messagingSenderId: '642375941060',
    appId: '1:642375941060:web:214540d0a9c1e25bbcc291'
};
if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();

let currentUser = null;
let currentUserProfile = null;

function showToast(msg, type = 'info') {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast show ' + type;
    clearTimeout(el._hide);
    el._hide = setTimeout(() => el.classList.remove('show'), 3500);
}

function showView(id) {
    ['loadingState', 'redirectNotice', 'emailVerifyRequired', 'registerForm'].forEach(v => {
        const el = document.getElementById(v);
        if (el) el.style.display = (v === id) ? 'block' : 'none';
    });
}

// ===== AUTH =====
firebase.auth().onAuthStateChanged(async user => {
    currentUser = user;
    if (!user) {
        location.href = '/';
        return;
    }

    const userDoc = await db.collection('users').doc(user.uid).get();
    currentUserProfile = userDoc.exists ? userDoc.data() : null;

    // Check existing affiliate status
    const affSnap = await db.collection('affiliates').doc(user.uid).get();
    if (affSnap.exists) {
        const status = affSnap.data().status;
        if (status === 'active' || status === 'pending') {
            showView('redirectNotice');
            setTimeout(() => location.href = '/affiliate-dashboard.html', 1500);
            return;
        }
        if (status === 'rejected') {
            // Show message — they can't reapply without admin intervention
            showView('emailVerifyRequired');
            document.getElementById('emailVerifyRequired').innerHTML = `
                <div style="font-size:48px;margin-bottom:12px;">❌</div>
                <h2 style="font-size:18px;font-weight:800;color:#fff;margin:0 0 8px;">Previous application was rejected</h2>
                <p style="color:var(--text-muted);font-size:13px;margin:0 0 16px;line-height:1.6;">
                    Your application was not approved. Please contact support at support@bdwin777.site if you'd like to discuss reapplication.
                </p>
                <button class="aff-cta-btn" onclick="location.href='/'"><i class="fa-solid fa-arrow-left"></i> Back to home</button>
            `;
            return;
        }
    }

    if (!currentUserProfile?.emailVerified) {
        showView('emailVerifyRequired');
        return;
    }

    // Prefill form
    document.getElementById('regName').value = currentUserProfile.name || '';
    document.getElementById('regEmail').value = currentUserProfile.email || currentUser.email || '';
    document.getElementById('regMethod').value = 'Bkash';
    document.getElementById('regNumber').value = '';

    showView('registerForm');
});

// ===== SUBMIT =====
async function submitApplication() {
    const name = document.getElementById('regName').value.trim();
    const method = document.getElementById('regMethod').value;
    const number = document.getElementById('regNumber').value.trim();
    const message = document.getElementById('regMessage').value.trim();
    const agreed = document.getElementById('regTerms').checked;

    if (!name || name.length < 2) {
        showToast('Enter your full name', 'error');
        return;
    }
    if (!/^\d{11}$/.test(number)) {
        showToast('Enter an 11-digit payment number', 'error');
        return;
    }
    if (!agreed) {
        showToast('Please accept the affiliate terms', 'error');
        return;
    }

    const btn = document.getElementById('regSubmitBtn');
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Submitting…';

    try {
        const idToken = await firebase.auth().currentUser.getIdToken();
        const res = await fetch('/api/affiliate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken },
            body: JSON.stringify({
                action: 'register',
                name,
                paymentMethod: method,
                paymentNumber: number,
                message
            })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Application failed');

        showToast('Application submitted! Redirecting…', 'success');
        setTimeout(() => location.href = '/affiliate-dashboard.html', 1200);
    } catch (e) {
        showToast(e.message || 'Application failed', 'error');
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Submit application';
    }
}

console.log('📝 Affiliate register loaded');
