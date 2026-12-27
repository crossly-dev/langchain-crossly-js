<p align="center">
  <a href="https://crossly.net"><img src="https://crossly.net/logo.png" alt="Crossly" height="64"></a>
</p>
<h1 align="center">@crossly/langchain</h1>
<p align="center">LangChain.js tools for Crossly: let an agent search, crosspost and delist listings, manage inventory, ship orders and answer offers.</p>
<p align="center">
  <a href="https://crossly.net"><img src="https://raw.githubusercontent.com/crossly-dev/.github/main/badges/official-integration.svg" alt="Official Crossly integration" height="28"></a><br>
  <a href="https://www.npmjs.com/package/@crossly/langchain"><img src="https://img.shields.io/npm/v/@crossly/langchain" alt="npm"></a>
  <a href="https://www.npmjs.com/package/@crossly/langchain"><img src="https://img.shields.io/npm/dm/@crossly/langchain" alt="npm downloads"></a>
  <a href="https://github.com/crossly-dev/langchain-crossly-js/actions/workflows/ci.yml"><img src="https://github.com/crossly-dev/langchain-crossly-js/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/crossly-dev/langchain-crossly-js/blob/main/LICENSE"><img src="https://img.shields.io/github/license/crossly-dev/langchain-crossly-js" alt="License"></a>
</p>
<p align="center">
  <a href="https://crossly.net/docs">Docs</a> ·
  <a href="https://crossly.net/docs/api-ai">Guide</a> ·
  <a href="https://crossly.net/register">Free account</a> ·
  <a href="https://github.com/crossly-dev">All Crossly repos</a>
</p>

## Quick start

### Install

```bash
npm install @crossly/langchain @langchain/core
```

Node 20 or newer (or any runtime with `fetch`). `@langchain/core` 1.x is a peer dependency.

### Credentials

The tools authenticate with a Crossly **Personal Access Token** (it starts with `crossly_pat_`). Create one in
Crossly under **Settings → API & developers → Personal Access Tokens** ([create a free account](https://crossly.net/register)), then set it as
`CROSSLY_API_KEY`:

```bash
export CROSSLY_API_KEY="crossly_pat_..."
```

or pass it in code: `new CrosslyToolkit({ apiKey: "crossly_pat_..." })`. `CROSSLY_BASE_URL` (default
`https://crossly.net/api`) points the tools at another server, such as the
[Crossly mock API](https://github.com/crossly-dev/crossly-mock).

### Use it in an agent

```ts
import { createAgent } from "langchain";
import { CrosslyToolkit } from "@crossly/langchain";

const agent = createAgent({
  model: "anthropic:claude-sonnet-4-5",
  tools: new CrosslyToolkit({ includeDestructive: false }).getTools(),
  systemPrompt: "You help a reseller run their Crossly store. Prices are in dollars.",
});

const result = await agent.invoke({
  messages: [{ role: "user", content: "Which of my eBay listings have been up longest? Drop the oldest one by 10%." }],
});
console.log(result.messages.at(-1)?.content);
```

Install `langchain` and the model's provider package (here `@langchain/anthropic`).

## Overview

LangChain.js tools for [Crossly](https://crossly.net), the crosslisting platform for resellers. With them an agent
can work a seller's Crossly account: find and price listings, crosspost them to eBay, Poshmark, Mercari, Depop,
Etsy and other marketplaces, delist, keep stock counts right, ship orders, answer offers and read the sales
numbers. The same tools, with the same names and arguments, as the Python package
[`langchain-crossly`](https://github.com/crossly-dev/langchain-crossly).

## Toolkit

```ts
import { CrosslyToolkit } from "@crossly/langchain";

const tools = new CrosslyToolkit().getTools();
console.log(tools.map((t) => t.name));
```

| Tool | What it does |
| --- | --- |
| `crossly_search` | Search inventory, listings, orders, sales, customers and offers at once (SKU, order number, URL, title…) |
| `crossly_list_listings` | List listings across marketplaces, filtered by status, marketplace or SKU |
| `crossly_get_listing` | One listing with every marketplace copy, its status, URL and any publish error |
| `crossly_create_draft_listing` | Save an item to inventory as an unlisted draft |
| `crossly_update_listing_price` | Change a price on every marketplace, or only the ones named |
| `crossly_crosspost_listing` | Publish a listing or a draft item to one or more marketplaces |
| `crossly_delist_listing` | **Destructive.** End a listing everywhere, or on the marketplaces named |
| `crossly_list_inventory` | List inventory items with quantities and where each is listed |
| `crossly_adjust_inventory_quantity` | Change available stock by a delta or to a count, with a reason |
| `crossly_list_orders` | List orders with prices, fees, buyer and shipping status |
| `crossly_get_order` | One order with line items, address and tracking |
| `crossly_mark_order_shipped` | Mark an order shipped and upload tracking to the marketplace |
| `crossly_list_offers` | Offers on Crossly Shop listings, or marketplace conversations waiting on a reply |
| `crossly_respond_to_offer` | **Destructive.** Accept, decline or counter an offer |
| `crossly_get_sales_summary` | Sales, units, revenue, fees, net sales and net profit for the last N days |

Every tool returns the API's JSON response as a string. Errors (a missing token, an unknown id, a marketplace
that is not connected) come back as the tool's output, so the agent can fix its arguments or tell the user.

### Choosing tools

```ts
import { crosslyTools } from "@crossly/langchain";

crosslyTools({ readOnly: true });                 // only tools that read data
crosslyTools({ includeDestructive: false });      // everything except delist and respond-to-offer
crosslyTools({ selectedTools: ["crossly_list_orders", "crossly_mark_order_shipped"] });
```

Destructive tools carry `metadata.destructive === true`, so you can put them behind a human approval step.

## More ways to use it

### Prefer MCP?

Crossly also runs a hosted MCP server with the full API at `https://crossly.net/mcp`
([crossly-mcp](https://github.com/crossly-dev/crossly-mcp)). Use it with `@langchain/mcp-adapters` when you want
every endpoint rather than this focused tool set.

## Development

```bash
npm install
npm test          # mocked fetch
npm run typecheck
```

## Releases

Pushing a `v*` tag tests, builds and publishes to npm with provenance, and attaches the tarball, with a signed
build attestation, to the GitHub Release:

```bash
gh attestation verify crossly-langchain-0.1.0.tgz --repo crossly-dev/langchain-crossly-js
```

## Links

- Crossly API quickstart: https://crossly.net/docs/api-quickstart
- TypeScript SDK: https://github.com/crossly-dev/crossly-sdk
- Python tools: https://github.com/crossly-dev/langchain-crossly
- Issues: https://github.com/crossly-dev/langchain-crossly-js/issues

MIT licensed.

---

<p align="center">
  <a href="https://crossly.net"><img src="https://raw.githubusercontent.com/crossly-dev/.github/main/badges/crossly.svg" alt="Crossly"></a>
</p>
<p align="center">
  <b>Crossly</b>: list once, sell everywhere.<br>
  <a href="https://crossly.net">Website</a> · <a href="https://crossly.net/docs">API docs</a> · <a href="https://github.com/crossly-dev/crossly-sdk">SDK</a> · <a href="https://github.com/crossly-dev/crossly-cli">CLI</a> · <a href="https://github.com/crossly-dev/crossly-mcp">MCP</a> · <a href="https://github.com/crossly-dev">All repos</a>
</p>
