# Changelog

## 0.1.0 (2026-11-30)

First release.

- `CrosslyToolkit` and `crosslyTools()` with 15 LangChain.js tools over the Crossly seller REST API: search, list
  and get listings, create a draft, update a price, crosspost, delist, list inventory, adjust quantity, list and
  get orders, mark shipped, list and answer offers, and the sales summary.
- `readOnly`, `includeDestructive` and `selectedTools` options; destructive tools carry `metadata.destructive`.
- Retries with `Retry-After` and idempotency keys on writes. Node 20+, Deno, Bun and edge runtimes with `fetch`.
