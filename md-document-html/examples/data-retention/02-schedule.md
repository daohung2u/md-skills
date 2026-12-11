# Retention schedule

Periods below run from the date the record was last used, unless the row says otherwise. Risk reflects what happens if the data leaks *after* it should have been deleted.

## Schedule

| # | Data | System | Risk | Rule | Period |
|---|---|---|---|---|---|
| R1 | Job applicants who were not hired | `ats.applications` | **High** | Delete CV and contact details; keep an anonymous count for reporting | 12 months |
| R2 | Customer support tickets | Helpdesk | **Medium** | Delete attachments first, then the thread | 24 months |
| R3 | Web analytics events | Analytics (EU region) | **Low** | Aggregate to daily totals, drop raw events | 14 months |
| R4 | Payroll records | Payroll supplier | **High** | Kept by the supplier; we hold only payslip PDFs | NOT FOUND |
| R5 | Access logs | `api-gateway` | **Medium** | Rotate daily, archive compressed, then delete | 180 days |
| R6 | Marketing contacts who unsubscribed | CRM | **Low** | Keep the email hash on a suppression list only | Indefinite |

## Gaps found during review

- **R4:** the supplier contract does not state a retention period. [LEGAL REVIEW NEEDED]
- **R1:** CVs attached to emails stay in personal mailboxes after the applicant record is deleted.
- **R5:** archived logs are written to a bucket without a lifecycle rule.
