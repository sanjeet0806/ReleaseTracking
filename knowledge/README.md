# QA knowledge base: EZPAWN [Shopify] and Max Pawn [Maxpawn]

The memory of this QA project. Read before testing; update after every session.

| File | What it holds |
|---|---|
| [business.md](business.md) | How each store sells: buying modes, stores, layaway, accounts, catalog size, audience |
| [technical.md](technical.md) | Themes, apps, data model (tags vs spec table), public data sources, flakiness causes |
| [decisions.md](decisions.md) | Rules and decisions from the QA owner (scope, allowed actions, naming, out-of-scope items) |
| [insights.md](insights.md) | Patterns behind the findings and where to hunt for critical issues next |
| [growth-ideas.md](growth-ideas.md) | Evidence-based suggestions that could increase sales |

Related: findings in `dashboard/findings.csv` (with Jira links in `dashboard/jira.csv`), evidence in `findings/evidence/<ID>/`, test plan and commands in the repo README.

## How to keep it current
- New fact about the business: add it to business.md (mark *(inferred)* until the owner confirms).
- New decision from the QA owner: add a dated row at the top of decisions.md.
- New pattern across findings: add it to insights.md.
- New idea: add it to growth-ideas.md with the evidence behind it.
