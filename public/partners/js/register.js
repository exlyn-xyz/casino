// ============================================================
// public/partners/js/register.js — Partner registration/application
//
// A Firebase Auth account may have both:
//   users/{uid}     — player profile
//   affiliates/{uid} — affiliate profile/application
//
// Passwords must NEVER be written to Firestore.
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
const auth = firebase.auth();

const TURNSTILE_SITE_KEY = '0x4AAAAAAEGxx7pqOn165klQ';
let turnstileWidgetId = null;
let authStateReady = false;

// ============================================================
// UI HELPERS
// ============================================================
function showToast(msg, type = 'info') {
    const el = document.getElementById('toast');
    if (!el) {
        console.log(`[${type}] ${msg}`);
        return;
    }

    el.textContent = msg;
    el.className = 'toast show ' + type;
    clearTimeout(el._hide);
    el._hide = setTimeout(() => el.classList.remove('show'), 4000);
}

function setRegisterButtonLoading(loading) {
    const btn = document.getElementById('registerBtn');
    if (!btn) return;

    btn.disabled = loading;
    btn.innerHTML = loading
        ? '<i class="fa-solid fa-spinner fa-spin"></i> Submitting application…'
        : '<i class="fa-solid fa-handshake"></i> Submit application';
}

function togglePw(id, btn) {
    const input = document.getElementById(id);
    if (!input || !btn) return;

    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    btn.innerHTML = showing
        ? '<i class="fa-solid fa-eye"></i>'
        : '<i class="fa-solid fa-eye-slash"></i>';
}

// ============================================================
// TURNSTILE CAPTCHA
// ============================================================
function renderTurnstile() {
    const container = document.getElementById('turnstile-container');
    if (!container) return;

    if (typeof window.turnstile === 'undefined') {
        console.warn('Turnstile script has not loaded yet.');
        return;
    }

    if (turnstileWidgetId !== null) {
        try {
            window.turnstile.remove(turnstileWidgetId);
        } catch (e) {
            // Ignore stale widget cleanup errors.
        }
        turnstileWidgetId = null;
    }

    try {
        turnstileWidgetId = window.turnstile.render(container, {
            sitekey: TURNSTILE_SITE_KEY,
            callback: token => {
                window.turnstileToken = token;
            },
            'expired-callback': () => {
                window.turnstileToken = null;
            },
            'error-callback': () => {
                window.turnstileToken = null;
            }
        });
    } catch (e) {
        console.error('Could not render Turnstile:', e);
    }
}

async function verifyTurnstile(token) {
    if (!token) {
        showToast('Please complete the CAPTCHA.', 'error');
        return false;
    }

    try {
        const res = await fetch('/api/verify-captcha', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token })
        });

        if (!res.ok) {
            console.error('CAPTCHA verification HTTP status:', res.status);
            return false;
        }

        const data = await res.json();
        return data.success === true;
    } catch (e) {
        console.error('CAPTCHA verification failed:', e);
        return false;
    }
}

// ============================================================
// REFERRAL CODE
// ============================================================
function generatePartnerCode(name) {
    const base = (name || 'AFF')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 6) || 'AFF';

    // Random suffix avoids relying on a collection-wide query/read.
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    const suffix = Array.from(bytes)
        .map(b => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();

    return `${base}${suffix}`;
}

// ============================================================
// APPLICATION SUBMISSION
// ============================================================
async function doRegister() {
    // Wait for Firebase's initial auth-state check before deciding
    // whether this is a signed-in player or a signed-out applicant.
    if (!authStateReady) {
        showToast('Please wait a moment and try again.', 'info');
        return;
    }

    const name = document.getElementById('authName')?.value.trim() || '';
    const email = document.getElementById('authEmail')?.value.trim() || '';
    const password = document.getElementById('authPassword')?.value || '';
    const confirmPassword = document.getElementById('authConfirm')?.value || '';
    const phone = document.getElementById('authPhone')?.value.trim() || '';
    const social = document.getElementById('authSocial')?.value.trim() || '';
    const promo = document.getElementById('authPromo')?.value.trim() || '';

    if (!name || !email) {
        showToast('Please enter your name and email.', 'error');
        return;
    }

    const signedInUser = auth.currentUser;

    // If already signed in, use that account. Never create or switch
    // accounts behind the user's back.
    if (signedInUser) {
        const signedInEmail = (signedInUser.email || '').trim().toLowerCase();
        if (!signedInEmail || signedInEmail !== email.toLowerCase()) {
            showToast(
                `You are signed in as ${signedInUser.email || 'another account'}. Apply using that account's email, or log out first.`,
                'error'
            );
            return;
        }
    } else {
        // Signed-out applicants need credentials so we can either create
        // a new Auth account or sign into their existing player account.
        if (!password || !confirmPassword) {
            showToast('Enter your account password and confirm it.', 'error');
            return;
        }
        if (password !== confirmPassword) {
            showToast('Passwords do not match.', 'error');
            return;
        }
        if (password.length < 6) {
            showToast('Password must be at least 6 characters.', 'error');
            return;
        }
    }

    const captchaOk = await verifyTurnstile(window.turnstileToken);
    if (!captchaOk) {
        showToast('CAPTCHA verification failed. Please try again.', 'error');
        return;
    }

    setRegisterButtonLoading(true);

    try {
        let user = auth.currentUser;

        if (!user) {
            // Create a new Firebase Auth account when the email is new.
            try {
                const credential = await auth.createUserWithEmailAndPassword(email, password);
                user = credential.user;
            } catch (createError) {
                if (createError.code !== 'auth/email-already-in-use') {
                    throw createError;
                }

                // The email already belongs to a player or affiliate.
                // Sign into that same Auth account and attach the affiliate
                // application to its existing UID.
                try {
                    const credential = await auth.signInWithEmailAndPassword(email, password);
                    user = credential.user;
                } catch (signInError) {
                    if (
                        signInError.code === 'auth/wrong-password' ||
                        signInError.code === 'auth/invalid-credential'
                    ) {
                        throw new Error(
                            'This email already has an account. Enter the password for that existing account to apply with the same email.'
                        );
                    }
                    throw signInError;
                }
            }
        }

        if (!user) {
            throw new Error('Could not identify your account. Please sign in and try again.');
        }

        const uid = user.uid;
        const affiliateRef = db.collection('affiliates').doc(uid);
        const existingSnapshot = await affiliateRef.get();
        const existingAffiliate = existingSnapshot.exists
            ? existingSnapshot.data()
            : null;

        if (
            existingAffiliate &&
            ['pending', 'active'].includes(existingAffiliate.status)
        ) {
            if (existingAffiliate.status === 'active') {
                showToast('This account is already an approved partner.', 'info');
                setTimeout(() => {
                    window.location.href = '/dashboard';
                }, 800);
            } else {
                showToast('Your partner application is already pending review.', 'info');
            }
            return;
        }

        const now = Date.now();
        const referralCode =
            existingAffiliate?.referralCode || generatePartnerCode(name);

        const affiliateData = {
            uid,
            name,
            email: user.email || email,
            phone,
            social,
            promotionPlan: promo,
            referralCode,
            status: 'pending',
            totalEarnings: existingAffiliate?.totalEarnings || 0,
            availableBalance: existingAffiliate?.availableBalance || 0,
            paidOut: existingAffiliate?.paidOut || 0,
            referredUsers: Array.isArray(existingAffiliate?.referredUsers)
                ? existingAffiliate.referredUsers
                : [],
            commissions: Array.isArray(existingAffiliate?.commissions)
                ? existingAffiliate.commissions
                : [],
            withdrawals: Array.isArray(existingAffiliate?.withdrawals)
                ? existingAffiliate.withdrawals
                : [],
            createdAt: existingAffiliate?.createdAt || now,
            updatedAt: now
        };

        // If reapplying after rejection, clear the old rejection reason.
        if (existingAffiliate?.status === 'rejected') {
            affiliateData.rejectionReason =
                firebase.firestore.FieldValue.delete();
        }

        // Same UID as the player's Firebase Auth account. This does not
        // replace or delete the player profile in users/{uid}.
        await affiliateRef.set(affiliateData, { merge: true });

        // Best-effort admin audit entry. No password is ever logged/stored.
        await db.collection('auditLog').add({
            message: `New partner application: ${name} (${user.email || email})`,
            by: user.email || email,
            timestamp: now
        }).catch(err => {
            console.warn('Could not write affiliate audit entry:', err);
        });

        showToast('Partner application submitted — pending admin review.', 'success');
        setTimeout(() => {
            window.location.href = '/dashboard';
        }, 800);
    } catch (err) {
        console.error('Partner application error:', err);

        let message = err.message || 'Application submission failed.';
        if (err.code === 'permission-denied') {
            message =
                'Permission denied while saving the application. Check your Firestore rules for affiliates/{uid}.';
        } else if (err.code === 'auth/too-many-requests') {
            message = 'Too many attempts. Please wait and try again.';
        } else if (err.code === 'auth/network-request-failed') {
            message = 'Network error. Check your connection and try again.';
        }

        showToast(message, 'error');
    } finally {
        setRegisterButtonLoading(false);
    }
}

// ============================================================
// AUTH STATE
// ============================================================
auth.onAuthStateChanged(async user => {
    authStateReady = true;

    if (!user) {
        renderTurnstile();
        return;
    }

    try {
        const affiliateDoc = await db.collection('affiliates').doc(user.uid).get();

        // Existing affiliates can use the same account to sign in.
        if (affiliateDoc.exists) {
            window.location.href = '/dashboard';
            return;
        }

        // Do NOT redirect a player away. A player may apply as an affiliate
        // using the same Firebase Auth account and UID.
        renderTurnstile();
    } catch (err) {
        console.error('Could not check affiliate profile:', err);
        // Keep the form available; submission will show any rules error.
        renderTurnstile();
    }
});

// Allow Enter to submit from the confirm-password field.
document.getElementById('authConfirm')?.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
        event.preventDefault();
        doRegister();
    }
});

console.log('🤝 Partner register page loaded');
