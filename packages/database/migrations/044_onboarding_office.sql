-- Onboarding without connectors and with money taken at the school office.

-- Whether a won deal sends the form link by itself, or waits for staff to copy or send it.
ALTER TABLE campus.onboarding_settings ADD COLUMN auto_invite boolean NOT NULL DEFAULT true;
-- Staff check every case before the family is asked to pay, unless the school turns this off.
ALTER TABLE campus.onboarding_settings ALTER COLUMN always_review SET DEFAULT true;
GRANT INSERT(auto_invite),UPDATE(auto_invite) ON campus.onboarding_settings TO campus_api;

-- When staff last copied the link to send it themselves.
ALTER TABLE campus.onboardings ADD COLUMN link_shared timestamptz;
-- A fee received at the office (cash, UPI, cheque or bank transfer), held as an advance like an online payment.
ALTER TABLE campus.onboardings ADD COLUMN receipt_id uuid,
 ADD CONSTRAINT office_receipt FOREIGN KEY(school_id,receipt_id) REFERENCES campus.fee_receipts,
 ADD CONSTRAINT one_office_receipt UNIQUE(school_id,receipt_id);
GRANT UPDATE(link_shared,receipt_id) ON campus.onboardings TO campus_api;
