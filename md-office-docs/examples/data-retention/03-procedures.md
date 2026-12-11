# Procedures

## Automatic deletion

Each system owner runs a scheduled job. The job must be idempotent: running it twice deletes nothing more.

![Rows deleted per month by the applicant job](images/deletion-runs.png)

### Job checklist

- The job reads the period from configuration, never from a hard-coded value.
- It deletes in batches and stops cleanly if the database is under load.
- It writes one summary line per run to the deletion log.

### Example summary line

```text
2026-11-30T02:00:04Z retention job=ats-applicants deleted=1 284 batches=13 duration=41s status=ok
```

## Manual deletion requests

<!-- layout: steps -->

A person may ask us to delete their data before the period ends.

1. The request is logged in the privacy inbox within one working day.
2. The record owner confirms the identity of the requester.
3. The system owner deletes the data and replies with the date of deletion.

### Legal hold

When a legal hold is issued, the system owner pauses the job for the named records only. The hold is reviewed every three months by [NAME].

## Exceptions

An exception needs a written reason, an end date and approval from the record owner. Exceptions without an end date are not accepted.
