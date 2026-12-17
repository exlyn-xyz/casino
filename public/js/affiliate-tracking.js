(function () {
    'use strict';

    const params = new URLSearchParams(window.location.search);
    const referralCode = (params.get('ref') || '').trim().toUpperCase();
    const campaignId = (params.get('campaign') || '').trim();

    if (referralCode) {
        sessionStorage.setItem('affiliateReferralCode', referralCode);
        if (campaignId) {
            sessionStorage.setItem('affiliateCampaignId', campaignId);
        }
    }

    const savedCode = (
        referralCode ||
        sessionStorage.getItem('affiliateReferralCode') ||
        ''
    ).trim().toUpperCase();

    if (!savedCode) return;

    let visitorId = localStorage.getItem('affiliateVisitorId');

    if (!visitorId) {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            visitorId = window.crypto.randomUUID();
        } else {
            visitorId = Date.now().toString(36) +
                Math.random().toString(36).slice(2);
        }
        localStorage.setItem('affiliateVisitorId', visitorId);
    }

    fetch('/api/affiliate-portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            action: 'trackClick',
            code: savedCode,
            campaignId: sessionStorage.getItem('affiliateCampaignId') || '',
            visitorId
        }),
        keepalive: true
    }).catch(error => {
        console.warn('Could not record affiliate link visit:', error);
    });
})();
