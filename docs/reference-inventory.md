# Frappe source inventory

Static metadata from local checkouts. Revisions identify each checkout’s HEAD. Run with clean working trees for reproducibility. Counts include configuration and child records. Static links exclude dynamic references. These definitions guide discovery and do not map directly to SQL tables.

| Repository | Revision | DocTypes | Child types | Static links |
|---|---|---:|---:|---:|
| frappe | [e3c5247f](https://github.com/frappe/frappe/tree/e3c5247fffaa20697c84d6acbda7e3d493c01d21) | 333 | 121 | 510 |
| crm | [77a694a4](https://github.com/frappe/crm/tree/77a694a4e0c6820781923654da9b48237ec53b96) | 55 | 17 | 96 |
| education | [322c01dc](https://github.com/frappe/education/tree/322c01dc0937d3f848b7226d4ea929afd1b84c68) | 74 | 29 | 234 |
| lms | [85fd526c](https://github.com/frappe/lms/tree/85fd526caa8283a18e4a7cf3a2115dba1a88d243) | 72 | 28 | 145 |
| erpnext | [d2275897](https://github.com/frappe/erpnext/tree/d22758970c61af330a666f1e2720eb8ed78750c4) | 535 | 254 | 2528 |
| payments | [b51f7a98](https://github.com/frappe/payments/tree/b51f7a9887e1182d114598f0b8ab3ff06150ca0e) | 10 | 0 | 1 |
| hrms | [89e50d1d](https://github.com/frappe/hrms/tree/89e50d1d9ab6c6e9cc843f38d47b910baf6e88ba) | 161 | 55 | 640 |

## Static dependencies

Counts are field definitions, including repeated targets. Unresolved or ambiguous targets need manual review. Runtime calls and generated fields require separate checks.

- **frappe** references only internal types.
- **crm** references frappe (41).
- **education** references erpnext (24), frappe (16).
- **lms** references frappe (52).
- **erpnext** references frappe (426), payments (1).
- **payments** references frappe (1).
- **hrms** references erpnext (277), frappe (69), review (3).

## Review queue

1,240 definitions scanned across 7 repositories. 141 dynamic links require runtime context. 0 controllers had syntax errors for this Python version. 3 static references lack a unique match in these checkouts.

- hrms / Salary Slip Loan / loan → Loan
- hrms / Salary Slip Loan / loan_repayment_entry → Loan Repayment
- hrms / Salary Slip Loan / loan_product → Loan Product

## First workflows

Each link points to the original definition. The scanner lists selected lifecycle hooks and whitelisted handler names from the corresponding controller.

### [CRM Deal](https://github.com/frappe/crm/blob/77a694a4e0c6820781923654da9b48237ec53b96/crm/fcrm/doctype/crm_deal/crm_deal.json)

Required fields — status.

Controller — add_contact, after_insert, before_insert, before_save, create_deal, remove_contact, set_primary_contact, validate.

### [CRM Lead](https://github.com/frappe/crm/blob/77a694a4e0c6820781923654da9b48237ec53b96/crm/fcrm/doctype/crm_lead/crm_lead.json)

Required fields — first_name, status.

Controller — after_insert, before_insert, before_save, convert_to_deal, validate.

### [Fee Schedule](https://github.com/frappe/education/blob/322c01dc0937d3f848b7226d4ea929afd1b84c68/education/education/doctype/fee_schedule/fee_schedule.json)

Required fields — fee_structure, due_date, academic_year, student_groups, posting_date.

Controller — create_fees, get_fee_structure, get_total_students, validate.

### [Guardian](https://github.com/frappe/education/blob/322c01dc0937d3f848b7226d4ea929afd1b84c68/education/education/doctype/guardian/guardian.json)

Required fields — guardian_name.

Controller — invite_guardian, validate.

### [Program Enrollment](https://github.com/frappe/education/blob/322c01dc0937d3f848b7226d4ea929afd1b84c68/education/education/doctype/program_enrollment/program_enrollment.json)

Required fields — student, program, academic_year, enrollment_date.

Controller — get_courses, get_program_courses, get_students, on_cancel, on_submit, validate.

### [Student](https://github.com/frappe/education/blob/322c01dc0937d3f848b7226d4ea929afd1b84c68/education/education/doctype/student/student.json)

Required fields — first_name, student_email_id.

Controller — on_update, validate.

### [Student Applicant](https://github.com/frappe/education/blob/322c01dc0937d3f848b7226d4ea929afd1b84c68/education/education/doctype/student_applicant/student_applicant.json)

Required fields — first_name, program, academic_year.

Controller — validate.

### [Student Group](https://github.com/frappe/education/blob/322c01dc0937d3f848b7226d4ea929afd1b84c68/education/education/doctype/student_group/student_group.json)

Required fields — academic_year, group_based_on, student_group_name.

Controller — fetch_students, get_students, validate.

### [LMS Batch Enrollment](https://github.com/frappe/lms/blob/85fd526caa8283a18e4a7cf3a2115dba1a88d243/lms/lms/doctype/lms_batch_enrollment/lms_batch_enrollment.json)

Required fields — member, batch.

Controller — after_insert, send_confirmation_email, validate.

### [LMS Course](https://github.com/frappe/lms/blob/85fd526caa8283a18e4a7cf3a2115dba1a88d243/lms/lms/doctype/lms_course/lms_course.json)

Required fields — title, description, short_introduction, instructors.

Controller — on_update, validate.

### [LMS Enrollment](https://github.com/frappe/lms/blob/85fd526caa8283a18e4a7cf3a2115dba1a88d243/lms/lms/doctype/lms_enrollment/lms_enrollment.json)

Required fields — member, course.

Controller — after_insert, before_insert, on_update, validate.

### [Payment Entry](https://github.com/frappe/erpnext/blob/d22758970c61af330a666f1e2720eb8ed78750c4/erpnext/accounts/doctype/payment_entry/payment_entry.json)

Required fields — naming_series, payment_type, posting_date, company, paid_from, paid_from_account_currency, paid_to, paid_to_account_currency, paid_amount, source_exchange_rate, base_paid_amount, received_amount, target_exchange_rate, base_received_amount.

Controller — allocate_amount_to_references, before_save, get_account_details, get_company_defaults, get_linked_bank_transactions, get_outstanding_reference_documents, get_party_details, get_payment_entry, get_reference_details, make_payment_order, on_cancel, on_submit, set_matched_payment_requests, validate.

### [Sales Invoice](https://github.com/frappe/erpnext/blob/d22758970c61af330a666f1e2720eb8ed78750c4/erpnext/accounts/doctype/sales_invoice/sales_invoice.json)

Required fields — naming_series, customer, company, posting_date, currency, conversion_rate, selling_price_list, price_list_currency, plc_conversion_rate, items, base_net_total, base_grand_total, grand_total, debit_to.

Controller — add_timesheet_data, before_save, create_dunning, create_invoice_discounting, get_bank_cash_account, get_loyalty_programs, get_received_items, is_auto_fetch_timesheet_enabled, is_subcontracted, make_delivery_note, make_inter_company_purchase_invoice, make_maintenance_schedule, make_sales_return, on_cancel, on_submit, reset_mode_of_payments, set_account_for_mode_of_payment, set_loyalty_program, set_missing_values, validate.
