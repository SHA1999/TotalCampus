---
name: accounting-validation
description: Validate school fee balances, receipt handling and finance boundaries.
---

# Validate school fee balances, receipt handling and finance boundaries

1. Map the fee lifecycle, the source of truth and who may post or reverse a transaction. Store INR amounts as integer paise. Keep simulated receipts explicitly marked in the UI.
2. Test the invoice total against allocated receipts and adjustments. Verify duplicate and out-of-order events, wrong school, amount and currency. For future gateway integrations, use sandbox fixtures and verify server-side payment status.
3. Check reconciliation and reversal evidence. A recorded demo fee alone cannot establish general ledger accuracy. Document outstanding accounting decisions and involve the school's finance owner before live use.
