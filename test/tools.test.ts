import { describe, expect, it } from "vitest";

import { CrosslyClient, CrosslyToolkit, crosslyTools, OPERATIONS } from "../src/index.js";

const KEY = "crossly_pat_test";

interface Call {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: unknown;
}

function mockFetch(responses: Array<Response | (() => Response)>) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: URL | string, init?: RequestInit) => {
    calls.push({
      method: init?.method ?? "GET",
      url: new URL(String(input)),
      headers: init?.headers as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const next = responses.shift();
    if (!next) throw new Error("unexpected request");
    return typeof next === "function" ? next() : next;
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

async function run(name: string, args: Record<string, unknown>, reply: Response = json({ ok: 1 })) {
  const { calls, fetchImpl } = mockFetch([reply]);
  const tools = crosslyTools({ apiKey: KEY, fetch: fetchImpl });
  const t = tools.find((x) => x.name === name)!;
  const out = (await t.invoke(args)) as string;
  return { out, call: calls[0] };
}

describe("tools", () => {
  it("has 15 uniquely named tools matching the Python packages", () => {
    const names = OPERATIONS.map((o) => o.name);
    expect(names).toHaveLength(15);
    expect(new Set(names).size).toBe(15);
    for (const op of OPERATIONS) {
      if (op.destructive) expect(op.description.startsWith("DESTRUCTIVE")).toBe(true);
    }
  });

  it("lists listings with filters and auth", async () => {
    const { out, call } = await run("crossly_list_listings", { status: "active", platform: "ebay", sort_by: "days_listed" });
    expect(JSON.parse(out)).toEqual({ ok: 1 });
    expect(call.method).toBe("GET");
    expect(call.url.pathname).toBe("/api/v1/listings");
    expect(Object.fromEntries(call.url.searchParams)).toEqual({
      page: "1",
      limit: "25",
      status: "active",
      platform: "ebay",
      sortBy: "days_listed",
    });
    expect(call.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(call.headers["Idempotency-Key"]).toBeUndefined();
  });

  it("searches", async () => {
    const { call } = await run("crossly_search", { query: "nike", types: ["listings", "orders"] });
    expect(call.url.searchParams.get("types")).toBe("listings,orders");
  });

  it("creates a draft inventory item", async () => {
    const { call } = await run("crossly_create_draft_listing", { title: "Sweater", cost: 12.5 });
    expect(call.method).toBe("POST");
    expect(call.url.pathname).toBe("/api/v1/inventory");
    expect(call.headers["Idempotency-Key"]).toBeTruthy();
    expect(call.body).toEqual({ defaultTitle: "Sweater", quantity: 1, costBasisCents: 1250 });
  });

  it("updates a price", async () => {
    const { call } = await run("crossly_update_listing_price", { listing_id: "L1", price: 39.99 });
    expect(call.method).toBe("PATCH");
    expect(call.body).toEqual({ changes: { price: 39.99 } });
  });

  it("crossposts a listing or an inventory item", async () => {
    let r = await run("crossly_crosspost_listing", { listing_id: "L1", platforms: ["poshmark"] });
    expect(r.call.url.pathname).toBe("/api/v1/listings/bulk-crosspost");
    expect(r.call.body).toEqual({ listingIds: ["L1"], platforms: ["poshmark"], skipListed: true });
    r = await run("crossly_crosspost_listing", {
      inventory_item_id: "I1",
      platforms: ["ebay"],
      price: 60,
      description: "Like new.",
    });
    expect(r.call.body).toEqual({
      inventoryItemId: "I1",
      platforms: ["ebay"],
      data: { price: 60, description: "Like new." },
    });
  });

  it("explains invalid argument combinations without calling the API", async () => {
    const tools = crosslyTools({ apiKey: KEY, fetch: mockFetch([]).fetchImpl });
    const t = tools.find((x) => x.name === "crossly_crosspost_listing")!;
    expect(await t.invoke({ platforms: ["ebay"] })).toBe(
      "Invalid arguments: Pass exactly one of listing_id or inventory_item_id.",
    );
  });

  it("delists on named platforms", async () => {
    const { call } = await run("crossly_delist_listing", { listing_id: "a/b", platforms: ["mercari", "depop"] }, new Response(null, { status: 204 }));
    expect(call.method).toBe("DELETE");
    expect(call.url.pathname).toBe("/api/v1/listings/a%2Fb");
    expect(call.url.searchParams.get("platforms")).toBe("mercari,depop");
  });

  it("adjusts quantity", async () => {
    const { call } = await run("crossly_adjust_inventory_quantity", { inventory_item_id: "I1", reason: "damaged", delta: -1 });
    expect(call.body).toEqual({ reason: "damaged", syncMarketplaces: true, delta: -1 });
  });

  it("handles orders", async () => {
    let r = await run("crossly_list_orders", { order_number: "123" });
    expect(r.call.url.searchParams.get("orderNumber")).toBe("123");
    r = await run("crossly_get_order", { order_id: "O1" });
    expect(r.call.url.pathname).toBe("/api/v1/orders/O1");
    r = await run("crossly_mark_order_shipped", { order_id: "O1", tracking_number: "9400", carrier: "USPS" });
    expect(r.call.url.pathname).toBe("/api/v1/orders/O1/tracking");
    expect(r.call.body).toEqual({ trackingNumber: "9400", carrier: "USPS" });
    r = await run("crossly_mark_order_shipped", { order_id: "O1" });
    expect(r.call.body).toEqual({ orderIds: ["O1"] });
  });

  it("handles offers", async () => {
    let r = await run("crossly_list_offers", {});
    expect(r.call.url.pathname).toBe("/api/v1/offers");
    r = await run("crossly_list_offers", { source: "marketplaces" });
    expect(r.call.url.searchParams.get("filter")).toBe("needs_reply");
    r = await run("crossly_respond_to_offer", { offer_id: "F1", action: "counter", counter_price: 45.5 });
    expect(r.call.body).toEqual({ action: "counter", counterCents: 4550 });
    r = await run("crossly_respond_to_offer", { conversation_id: "C1", action: "accept" });
    expect(r.call.url.pathname).toBe("/api/v1/inbox/C1/offer");
  });

  it("reads the sales summary", async () => {
    const { call } = await run("crossly_get_sales_summary", { days: 7 });
    expect(Object.fromEntries(call.url.searchParams)).toEqual({ days: "7" });
  });

  it("returns API errors to the agent", async () => {
    const { out } = await run(
      "crossly_get_order",
      { order_id: "x" },
      json({ error: { code: "not_found", message: "Order not found" }, correlationId: "c1" }, 404),
    );
    expect(out).toBe("Crossly API error 404 not_found: Order not found [correlationId c1]");
  });

  it("explains a missing key", async () => {
    const prev = process.env.CROSSLY_API_KEY;
    delete process.env.CROSSLY_API_KEY;
    try {
      const noKey = crosslyTools({ fetch: mockFetch([]).fetchImpl }).find((x) => x.name === "crossly_search")!;
      expect(await noKey.invoke({ query: "x" })).toMatch(/^No Crossly API key.*CROSSLY_API_KEY/);
    } finally {
      if (prev !== undefined) process.env.CROSSLY_API_KEY = prev;
    }
  });

  it("retries 429 with the same idempotency key, not 5xx on writes", async () => {
    const { calls, fetchImpl } = mockFetch([
      json({ error: { code: "rate_limited" } }, 429, { "retry-after": "0" }),
      json({ id: "I1" }, 201),
    ]);
    const t = crosslyTools({ apiKey: KEY, fetch: fetchImpl }).find((x) => x.name === "crossly_create_draft_listing")!;
    expect(JSON.parse((await t.invoke({ title: "x" })) as string)).toEqual({ id: "I1" });
    expect(calls).toHaveLength(2);
    expect(calls[0].headers["Idempotency-Key"]).toBe(calls[1].headers["Idempotency-Key"]);

    const second = mockFetch([json({}, 503)]);
    const w = crosslyTools({ apiKey: KEY, fetch: second.fetchImpl }).find((x) => x.name === "crossly_create_draft_listing")!;
    expect(await w.invoke({ title: "x" })).toMatch(/^Crossly API error 503/);
    expect(second.calls).toHaveLength(1);
  });

  it("retries 5xx on reads", async () => {
    const { calls, fetchImpl } = mockFetch([json({}, 502, { "retry-after": "0" }), json({ offers: [] })]);
    const t = crosslyTools({ apiKey: KEY, fetch: fetchImpl }).find((x) => x.name === "crossly_list_offers")!;
    expect(JSON.parse((await t.invoke({})) as string)).toEqual({ offers: [] });
    expect(calls).toHaveLength(2);
  });

  it("filters the toolkit", () => {
    expect(new CrosslyToolkit({ apiKey: KEY }).getTools()).toHaveLength(15);
    const readOnly = new CrosslyToolkit({ apiKey: KEY, readOnly: true }).getTools().map((t) => t.name);
    expect(readOnly).toContain("crossly_list_orders");
    expect(readOnly).not.toContain("crossly_update_listing_price");
    const safe = crosslyTools({ apiKey: KEY, includeDestructive: false }).map((t) => t.name);
    expect(safe).not.toContain("crossly_delist_listing");
    expect(safe).not.toContain("crossly_respond_to_offer");
    expect(crosslyTools({ apiKey: KEY, selectedTools: ["crossly_get_order"] }).map((t) => t.name)).toEqual([
      "crossly_get_order",
    ]);
    const delist = crosslyTools({ apiKey: KEY }).find((t) => t.name === "crossly_delist_listing")!;
    expect(delist.metadata?.destructive).toBe(true);
  });

  it("uses CROSSLY_BASE_URL", async () => {
    process.env.CROSSLY_BASE_URL = "http://localhost:4010/api";
    try {
      const { calls, fetchImpl } = mockFetch([json({})]);
      await crosslyTools({ apiKey: KEY, fetch: fetchImpl })[0].invoke({ query: "x" });
      expect(calls[0].url.origin).toBe("http://localhost:4010");
    } finally {
      delete process.env.CROSSLY_BASE_URL;
    }
  });

  it("never exposes the key", () => {
    const client = new CrosslyClient({ apiKey: KEY });
    expect(JSON.stringify(client)).not.toContain(KEY);
    expect(client.hasApiKey).toBe(true);
  });

});
