// api/_bonus.js — deposit bonus crediting (Admin SDK only)
// Usage in api/admin.js, inside the branch that approves a deposit:
//
//   const { creditDepositBonus } = require('./_bonus');
//   const { credited } = await creditDepositBonus(request.uid, request.amount);
//
// Call it AFTER you increment user.balance with the deposit amount.

const admin = require('firebase-admin');

async function creditDepositBonus(uid, depositAmount) {
    if (!uid || !(depositAmount > 0)) return { credited: 0 };

    const db = admin.firestore();

    // 1) Admin config
    const cfgSnap = await db.collection('settings').doc('global').get();
    if (!cfgSnap.exists) return { credited: 0 };
    const cfg = cfgSnap.data();

    if (cfg.depositBonusEnabled !== true)              return { credited: 0 };
    if (!(cfg.depositBonusPercent > 0))                return { credited: 0 };
    if (depositAmount < (cfg.minDepositForBonus || 0)) return { credited: 0 };

    // 2) One-time per player
    const userRef  = db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) return { credited: 0 };

    const user = userSnap.data();
    if (user.depositBonusClaimed === true) return { credited: 0 };

    // 3) Percent of deposit, capped at maxBonusAmount
    const raw   = depositAmount * (cfg.depositBonusPercent / 100);
    const bonus = Math.min(raw, cfg.maxBonusAmount || raw);
    if (bonus <= 0) return { credited: 0 };

    // 4) Credit atomically + flip the lock flag
    await userRef.update({
        bonusBalance:          admin.firestore.FieldValue.increment(bonus),
        depositBonusClaimed:   true,
        depositBonusClaimedAt: Date.now(),
        depositBonusAmount:    bonus
    });

    return { credited: bonus };
}

module.exports = { creditDepositBonus };
