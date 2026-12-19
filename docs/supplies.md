# Suppliers, stock and assets

Open **ERP → Purchasing**, **Stock** or **Assets**. Use fictional data only. The app records payments you made elsewhere. It does not send money.

## Set up

1. In **Stock**, add each item the school keeps, such as paper or lab glassware, with its unit and a low stock warning.
2. Use **Count** to enter what is already on the shelf and its cost.
3. In **Assets**, use **Add owned asset** for things the school already has, with any depreciation so far.
4. In **Purchasing → Suppliers**, add the suppliers.

Opening stock and owned assets are credited to the General fund (3000). If those values are already in the accounts from a journal entry, do not enter them twice.

## Buy something

1. **New order** records what was asked for. It does not change the accounts. Skip it for small purchases.
2. When goods arrive, choose **Enter bill** on the order, or **New bill** without one. Enter only what arrived. An order can arrive in several bills but never in excess.
3. Open the bill to record payments. Part payments are allowed.
4. **Cancel** an order that has not started, or **Close** one when the rest will not come.

Each line is one of three types:

| Type | What happens |
| --- | --- |
| Stock | Adds to the item's quantity and value |
| Asset | Adds one register entry for each unit |
| Expense | Goes straight to the chosen expense account |

Prices include GST. To correct a bill, reverse its payments and cancel it. This is refused once its stock has moved again or its assets were depreciated or disposed of. Undo those first.

## Keep stock

- **Issue** takes items out for a class or department and charges an expense account.
- **Count** sets the quantity to what is on the shelf. The difference goes to Stock adjustments.
- Stock is valued at moving average cost. Quantities are whole units.
- Entries for an item must be in date order. **Undo** works on the latest entry only.

## Depreciate and dispose of assets

1. Use **Edit** to set a useful life in years and an end value. Without a life, an asset is not depreciated.
2. In **Assets → Depreciation**, choose a month that has ended, check the amounts and post them. Missed months are included.
3. **Dispose** records a sale or scrapping and any gain or loss. It does not add depreciation for months not yet posted, so post those first.

Depreciation is straight line by whole months and includes the month of purchase. The life and end value are fixed after the first posting. Only the latest posting can be reversed.

## Accounting entries

| Event | Debit | Credit | Voucher |
| --- | --- | --- | --- |
| Supplier bill | 1300 Stock in hand, 1500 for assets, or an expense | 2000 for suppliers | SB |
| Payment | 2000 | Cash or Bank | SP |
| Issue | Expense account | 1300 | ST |
| First count | 1300 | 3000 General fund | ST |
| Later count | 1300 or 5060 Stock adjustments | 5060 or 1300 | ST |
| Owned asset | 1500 | 1590 Accumulated depreciation, 3000 | FA |
| Depreciation | 5040 Depreciation | 1590 | DP |
| Sale or scrapping | Cash or Bank, 1590, 5050 for a loss | 1500, 5050 for a gain | FA |

Manual journals cannot use 1300, 1500, 1590 or 2000, so those accounts always match these records. Earlier journal entries on 1500 or 2000 stay in the ledger but have no matching asset or bill.

## Roles

Admin, ERP Admin and Accounts Manager can make changes. Accounts User can read. Other roles have no access, and the database enforces the same rule.

## Implementation

Migration `014_supplies.sql` adds the tables and accounts 1300, 1590, 5040, 5050 and 5060. It stops with a message if a school already uses one of those codes or names. It also makes 1500 and 2000 active accounts that cannot be turned off.

Postings use the same per-school lock, request IDs and permanent entries as the [finance guide](finance.md). Code is in `packages/domain/src/{purchasing,stock,assets}.ts`, `packages/contracts/src/supplies.ts`, `apps/api/src/supplies.controller.ts` and `apps/erp/src/features/{purchasing,stock,assets}`. Checks are in [supply-checks.mjs](../tests/supply-checks.mjs) and [supply-browser.mjs](../tests/supply-browser.mjs).

The orders list shows the latest 200 and an item's history the latest 100. There is no paging for these yet.

## Reference and differences

Compared with the record definitions for Supplier, Purchase Order, Purchase Receipt, Purchase Invoice, Stock Entry, Stock Reconciliation and Asset in [ERPNext 8c6e8065](https://github.com/frappe/erpnext/tree/8c6e80651d9d1a312ae61e6b6a18d40948a0b6ed). Their controllers and a running copy were not checked. No upstream code is used.

| Here | ERPNext |
| --- | --- |
| One supplier bill receives the goods and records the debt | Separate purchase receipt and invoice |
| One store for each school | Warehouses and transfers |
| Moving average cost | FIFO, LIFO or moving average |
| Straight line depreciation | Several methods, including written-down value |

## Not included

Order approval, quotations, warehouses, fractional quantities, GST input credit, supplier GSTIN, TDS, returns to a supplier after use, selling uniforms or books to students, asset repairs and a storekeeper role.

## Decisions for the school's accountant

- Useful lives, end values and the depreciation method. Tax rules may need a different method from the accounts.
- Whether cheap equipment should be an expense instead of an asset.
- Whether the General fund is the right place for opening stock and assets.
