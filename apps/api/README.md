# API

Django and Django REST framework. It answers JSON under `/v1`, and is the only part that talks to the database.

| Folder | What it holds |
|---|---|
| `credteller/settings/` | One file for each environment. A missing or weak setting stops the start |
| `credteller/core/` | What every endpoint uses: who the database sees (`db.py`), who may open it (`views.py`), errors, headers, logs |
| `credteller/<part>/` | One folder for each part of the product, from M1: `views.py` (HTTP), `commands.py` (what changes), `queries.py` (what is read), `models.py` (unmanaged) |
| `tests/` | `test_static_rules.py` reads the code itself; `test_db.py` proves what one lender can reach |

An endpoint says who may open it, or the app doesn't start:

```python
class LoanView(ApiView):
    access = Access.LENDER
```

`pnpm api:dev`, `pnpm api:test`, `pnpm api:lint` and `pnpm db:test` run it and check it.
