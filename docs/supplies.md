# Suppliers, stock and assets

Open **ERP → Purchasing**, **Stock** or **Assets**. Use fictional data only. The app records payments you made elsewhere. It does not send money.

## Set up

1. In **Stock**, add each item the school keeps, such as paper or lab glassware, with its unit and a low stock warning.
2. Use **Count** to enter what is already on the shelf and its cost.
3. In **Assets**, use **Add owned asset** for things the school already has, with any depreciation so far.
4. In **Purchasing → Suppliers**, add the suppliers.

Opening stock and owned assets are credited to the General fund (3000). If those values are already in the accounts from a journal entry, do not enter them twice.

## Enter what the school already owed

In **Purchasing → Suppliers**, choose **Add previous dues** for each bill that was unpaid when the school started here. Enter the amount still owed, the day of the balance and the day it was due. It is paid like any other bill. It is charged to the General fund (3000) and adds no stock, asset or expense, so enter those separately if the school still has them. To correct one, cancel the bill and add it again. If a journal entry already put the amount in the accounts, reverse that entry first.

## Several branches

In a school with several [branches](schools.md#fees-and-accounts), an order, a supplier bill, an owned asset, an issue and a count each ask for a branch, or **Shared**. A bill takes the branch of its order. An asset can move to another branch with **Edit**, which then pays the depreciation from the next posting. There is one store for the whole school, so quantities are not kept for each branch.

## Buy something

1. **New order** records what was asked for. It does not change the accounts. Skip it for small purchases.
2. When goods arrive, choose **Enter bill** on the order, or **New bill** without one. Enter only what arrived. An order can arrive in several bills but never in excess.
3. Open the bill to record payments. Part payments are allowed.
4. **Cancel** an order that has not started, or **Close** one when the rest will not come.

Each line is one of three types:

| Type    | What happens                                |
| ------- | ------------------------------------------- |
| Stock   | Adds to the item's quantity and value       |
| Asset   | Adds one register entry for each unit       |
| Expense | Goes straight to the chosen expense account |

Prices include GST. To correct a bill, reverse its payments and cancel it. This is refused once its stock has moved again or its assets were depreciated or disposed of. Undo those first.

## Keep stock

- **Issue** takes items out for a class or department and charges an expense account.
- **Count** sets the quantity to what is on the shelf. The difference goes to Stock adjustments.
- Stock is valued at moving average cost. Quantities are whole units.
- **History** shows each entry with its date, reason, voucher and who recorded it.
- Entries for an item must be in date order. **Undo** works on the latest entry only.

## Sell uniforms and books

Open **ERP → Uniforms and books**. What a student buys goes on a fee bill, so it is collected, paid online, reported and reversed like any other fee.

1. **New item** adds something for sale, such as a school shirt, with a price for each size. Each size is its own stock item. Enter opening stock with **Count** in Stock, and later deliveries as supplier bills.
2. **Sell to a student** bills the items to the student. Leave payment for later or record it at once. The items leave stock now, or later if they have not arrived.
3. A fee plan can include items too. In **Fee billing → New fee plan**, choose **Include a uniform or book** under a fee and set how many each student gets. The fee's amount is what you type. It is not worked out from the prices.
4. **To hand over** lists every bill with items not yet collected. Open the bill, choose **Hand over** and pick the size.

- With instalments, the items come once, with the first instalment that is billed. A plan billed whole brings them with every bill, so put a once-a-year uniform in its own plan.
- **Take back** returns an item to stock at the cost it left at. Then hand over another size, or cancel the bill. A bill cannot be cancelled while the student still has its items.
- An exchange does not change the bill, even if the other size has another price.
- Handing over does not wait for payment. The screen shows whether the bill is paid.
- A price change applies to new sales only. Sizes are edited here and not in Stock.

## Depreciate and dispose of assets

1. Use **Edit** to set a useful life in years and an end value. Without a life, an asset is not depreciated.
2. In **Assets → Depreciation**, choose a month that has ended, check the amounts and post them. Missed months are included.
3. **Dispose** records a sale or scrapping and any gain or loss. It does not add depreciation for months not yet posted, so post those first.

Depreciation is straight line by whole months and includes the month of purchase. The life and end value are fixed after the first posting. Only the latest posting can be reversed.

## Accounting entries

| Event                       | Debit                                              | Credit                              | Voucher |
| --------------------------- | -------------------------------------------------- | ----------------------------------- | ------- |
| Supplier bill               | 1300 Stock in hand, 1500 for assets, or an expense | 2000 for suppliers                  | SB      |
| Previous dues to a supplier | 3000 General fund                                  | 2000                                | SB      |
| Payment                     | 2000                                               | Cash or Bank                        | SP      |
| Issue                       | Expense account                                    | 1300                                | ST      |
| First count                 | 1300                                               | 3000 General fund                   | ST      |
| Sale to a student           | 1200 Fees receivable                               | 4060 Uniform and book sales         | FB      |
| Hand over                   | 5070 Cost of uniforms and books                    | 1300                                | ST      |
| Take back                   | 1300                                               | 5070                                | ST      |
| Later count                 | 1300 or 5060 Stock adjustments                     | 5060 or 1300                        | ST      |
| Owned asset                 | 1500                                               | 1590 Accumulated depreciation, 3000 | FA      |
| Depreciation                | 5040 Depreciation                                  | 1590                                | DP      |
| Sale or scrapping           | Cash or Bank, 1590, 5050 for a loss                | 1500, 5050 for a gain               | FA      |

Manual journals cannot use 1300, 1500, 1590 or 2000, so those accounts always match these records. Earlier journal entries on 1500 or 2000 stay in the ledger but have no matching asset or bill.

## Roles

Admin, ERP Admin and Accounts Manager can make changes. Accounts User can read. Other roles have no access, and the database enforces the same rule.

## Implementation

Migration `014_supplies.sql` adds the tables and accounts 1300, 1590, 5040, 5050 and 5060. It stops with a message if a school already uses one of those codes or names. It also makes 1500 and 2000 active accounts that cannot be turned off.

Postings use the same per-school lock, request IDs and permanent entries as the [finance guide](finance.md). Code is in `packages/domain/src/{purchasing,stock,assets}.ts`, `packages/contracts/src/supplies.ts`, `apps/api/src/supplies.controller.ts` and `apps/erp/src/features/{purchasing,stock,assets}`. Checks are in [supply-checks.mjs](../tests/supply-checks.mjs) and [supply-browser.mjs](../tests/supply-browser.mjs).

Migration `107_previous_dues.sql` marks bills from before with `supplier_bills.previous`. They come in through `POST /erp/supplier-bills/previous`.

Migration `056_school_shop.sql` adds `sale_products`, `fee_plan_goods` and `fee_bill_goods`, a size and price on stock items, the `Sale` and `Return` movements and accounts 4060 and 5070. A sale is a fee bill whose service is `Shop`. Code is in `packages/domain/src/shop.ts`, `packages/contracts/src/shop.ts`, `apps/api/src/shop.controller.ts` and `apps/erp/src/features/shop`. Checks are in [shop-checks.mjs](../tests/shop-checks.mjs) and use cases SUP-07 to SUP-10.

The orders list shows the latest 200 and an item's history the latest 100. There is no paging for these yet.

## Reference and differences

Compared with the record definitions for Supplier, Purchase Order, Purchase Receipt, Purchase Invoice, Stock Entry, Stock Reconciliation and Asset in [ERPNext 8c6e8065](https://github.com/frappe/erpnext/tree/8c6e80651d9d1a312ae61e6b6a18d40948a0b6ed). Their controllers and a running copy were not checked. No upstream code is used.

| Here                                                      | ERPNext                                       |
| --------------------------------------------------------- | --------------------------------------------- |
| One supplier bill receives the goods and records the debt | Separate purchase receipt and invoice         |
| One store for each school                                 | Warehouses and transfers                      |
| Moving average cost                                       | FIFO, LIFO or moving average                  |
| Straight line depreciation                                | Several methods, including written-down value |

## Not included

Order approval, quotations, warehouses, fractional quantities, GST input credit, supplier GSTIN, TDS, returns to a supplier after use, asset repairs and a storekeeper role.

## Decisions for the school's accountant

- Which GST rate fits each uniform and book. The rate is set on the item, see [GST](finance.md#gst).
- Useful lives, end values and the depreciation method. Tax rules may need a different method from the accounts.
- Whether cheap equipment should be an expense instead of an asset.
- Whether the General fund is the right place for opening stock and assets.
