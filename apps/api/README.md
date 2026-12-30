# API

Django and Django REST framework. It answers JSON under `/v1`, and is the only part that talks to the database.

| Folder | What it holds |
|---|---|
| `credteller/settings/` | One file for each environment. A missing or weak setting stops the start |
| `credteller/core/` | What every endpoint uses: who the database sees (`db.py`), who may open it (`views.py`), errors, headers, logs |
| `credteller/<part>/` | One folder for each part of the product, from M1: `views.py` (HTTP), `commands.py` (what changes), `queries.py` (what is read), `models.py` (unmanaged) |
| `tests/` | `test_static_rules.py` reads the code itself; `test_db.py` proves what one lender can reach |

An endpoint says who may open it, what each method needs and how often, or the app doesn't start:

```python
class LoanView(ApiView):
    access = Access.LENDER
    limit = Limit("loans", per_address=600, per_user=120, per_lender=600)
    needs = by_method(get=see(Feature.LOANS), post=change(Feature.LOANS))
```

- **Who it is** (`core/sessions.py`) is read anew for each request, and is in `self.person`. The work holds on to the session, so nobody is signed out halfway. **What they may do** (`core/access.py`) is checked before the
  handler runs: a level for a feature, a right of staff, `Only.IN_CHARGE` for the owner or a main admin, or `Only.SIGNED_IN`. The database checks the lender
  and the branch.
- **A change comes from a page of our own app** (`core/origin.py`), or is refused before anything else happens.
- **Limits** (`core/limits.py`) count in a transaction of their own, before the work, so that a request that fails counts too. Phone companies
  put many people behind one address, so `per_address` is much higher than `per_user`. Endpoints with the same name share one limit.
- **Sending twice** (`core/idempotency.py`): `post`, `put`, `patch` and `delete` need an `Idempotency-Key`, and the same key gives the same
  answer. Nothing to do for it in the endpoint, but anything that leaves CredTeller (SMS, email, Pesapal) is put in the queue and never sent
  from the request. The answer is kept in plain text: an endpoint whose answer holds a secret or a full NIN says in `safe_twice` why
  sending it twice does no harm, and then nothing is kept. So does a public endpoint, because a visitor has no kept answers.
- **The visitor's address** (`core/visitor.py`) is believed only with the signature of one of our apps.

`pnpm api:dev`, `pnpm api:test`, `pnpm api:lint` and `pnpm db:test` run it and check it.
