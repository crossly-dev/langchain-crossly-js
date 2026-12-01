/**
 * The Crossly seller operations the tools expose: name, description, zod argument schema and the REST call each
 * one makes. The same set (names, arguments, calls) as the Python packages langchain-crossly and crewai-crossly.
 */
import { z } from "zod";

import { CrosslyError, type Method, type Query } from "./client.js";

export interface Request {
  method: Method;
  path: string;
  query?: Query;
  body?: unknown;
}

export interface Operation<S extends z.ZodObject = z.ZodObject> {
  name: string;
  description: string;
  schema: S;
  build: (args: z.infer<S>) => Request;
  destructive?: boolean;
  readOnly?: boolean;
}

const id = (value: string) => encodeURIComponent(value);
const csv = (values?: string[]) => (values && values.length > 0 ? values.join(",") : undefined);
const cents = (dollars?: number) => (dollars === undefined ? undefined : Math.round(dollars * 100));
const compact = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));

function invalid(message: string): never {
  throw new CrosslyError(`Invalid arguments: ${message}`);
}

const page = {
  page: z.number().int().min(1).optional().describe("Page number, starting at 1 (default 1)."),
  limit: z.number().int().min(1).max(100).optional().describe("Rows per page, 1-100 (default 25)."),
};
const condition = z.enum(["new", "like_new", "good", "fair", "poor"]);

function op<S extends z.ZodObject>(o: Operation<S>): Operation {
  return o as unknown as Operation;
}

export const OPERATIONS: Operation[] = [
  op({
    name: "crossly_search",
    description:
      "Search the seller's whole Crossly business at once: inventory, listings, orders, sales, customers and " +
      "offers. Exact identifiers (SKU, barcode, order or tracking number, marketplace listing URL) rank first, " +
      "then fuzzy title, brand and buyer matches. Use it to find the id of something before acting on it.",
    schema: z.object({
      query: z
        .string()
        .max(300)
        .describe(
          "What to look for: a title, brand, SKU, barcode, order number, tracking number, buyer email, " +
            "marketplace listing id or a pasted listing URL. Operators such as sku:, order:, buyer:, tracking: " +
            "and status: are allowed.",
        ),
      types: z
        .array(z.enum(["inventory", "listings", "orders", "sales", "customers", "offers"]))
        .optional()
        .describe("Only these result groups. Omit to search all of them."),
      limit: z.number().int().min(1).max(50).optional().describe("Hits per group, 1-50 (default 5)."),
    }),
    build: (a) => ({ method: "GET", path: "/v1/search", query: { q: a.query, types: csv(a.types), limit: a.limit ?? 5 } }),
    readOnly: true,
  }),
  op({
    name: "crossly_list_listings",
    description:
      "List the seller's listings across every connected marketplace (eBay, Poshmark, Mercari, Depop, Etsy, " +
      "Shopify and more), with per-marketplace status and price. Filter by status, marketplace or SKU; paginated.",
    schema: z.object({
      ...page,
      status: z
        .enum(["draft", "active", "sold", "paused", "archived"])
        .optional()
        .describe('Lifecycle filter. Most questions want "active" (live on a marketplace).'),
      platform: z
        .string()
        .optional()
        .describe('Only listings on this marketplace, e.g. "ebay", "poshmark", "mercari", "depop", "etsy".'),
      sku: z.string().optional().describe("Exact SKU match."),
      sort_by: z
        .enum(["created_at", "updated_at", "price", "days_listed", "views", "likes"])
        .optional()
        .describe('Sort field (default created_at). "days_listed" with desc = stalest first.'),
      sort_order: z.enum(["asc", "desc"]).optional().describe("Sort direction (default desc)."),
    }),
    build: (a) => ({
      method: "GET",
      path: "/v1/listings",
      query: {
        page: a.page ?? 1,
        limit: a.limit ?? 25,
        status: a.status,
        platform: a.platform,
        sku: a.sku,
        sortBy: a.sort_by,
        sortOrder: a.sort_order,
      },
    }),
    readOnly: true,
  }),
  op({
    name: "crossly_get_listing",
    description:
      "Get one listing by id with every marketplace copy: its status, price, public URL and any publish error.",
    schema: z.object({ listing_id: z.string().describe("The Crossly listing id (a UUID from crossly_list_listings).") }),
    build: (a) => ({ method: "GET", path: `/v1/listings/${id(a.listing_id)}` }),
    readOnly: true,
  }),
  op({
    name: "crossly_create_draft_listing",
    description:
      "Save a new item to Crossly inventory as an unlisted draft. Nothing is published to any marketplace. " +
      "Price and description are set when you publish it with crossly_crosspost_listing (pass the returned " +
      "inventory item id as inventory_item_id).",
    schema: z.object({
      title: z.string().max(140).describe("Item title, used as the default on every marketplace."),
      brand: z.string().optional().describe('Brand or maker, e.g. "Patagonia".'),
      size: z.string().optional().describe('Size as the tag reads, e.g. "M" or "10.5".'),
      condition: condition.optional().describe("Item condition."),
      colors: z.array(z.string()).optional().describe('Colors, e.g. ["black", "white"].'),
      images: z.array(z.string()).optional().describe("Public image URLs, cover photo first."),
      sku: z.string().optional().describe("Your SKU for the item."),
      quantity: z.number().int().min(0).optional().describe("Units on hand (default 1)."),
      cost: z.number().min(0).optional().describe("What one unit cost you, in dollars."),
      notes: z.string().optional().describe("Private notes (never shown to buyers)."),
    }),
    build: (a) => ({
      method: "POST",
      path: "/v1/inventory",
      body: compact({
        defaultTitle: a.title,
        brand: a.brand,
        size: a.size,
        condition: a.condition,
        color: a.colors,
        images: a.images,
        sku: a.sku,
        quantity: a.quantity ?? 1,
        costBasisCents: cents(a.cost),
        notes: a.notes,
      }),
    }),
  }),
  op({
    name: "crossly_update_listing_price",
    description:
      "Change a listing's price on every marketplace it is live on, or only on the ones you name. This updates " +
      "live listings that buyers can see.",
    schema: z.object({
      listing_id: z.string().describe("The Crossly listing id."),
      price: z.number().positive().describe("The new price in the listing's currency, e.g. 24.99 (not cents)."),
      platforms: z
        .array(z.string())
        .optional()
        .describe('Only reprice on these marketplaces, e.g. ["ebay"]. Omit for every one.'),
    }),
    build: (a) => ({
      method: "PATCH",
      path: `/v1/listings/${id(a.listing_id)}`,
      body: compact({ changes: { price: a.price }, platforms: a.platforms?.length ? a.platforms : undefined }),
    }),
  }),
  op({
    name: "crossly_crosspost_listing",
    description:
      "Publish an item to one or more marketplaces: an existing listing (listing_id) to more marketplaces, or a " +
      "draft inventory item (inventory_item_id, with price and description). This creates public listings; each " +
      "marketplace is published by a background job, so check crossly_get_listing for the result.",
    schema: z.object({
      platforms: z
        .array(z.string())
        .min(1)
        .max(15)
        .describe('Marketplaces to publish to, e.g. ["ebay", "poshmark", "mercari"]. Each must be connected.'),
      listing_id: z.string().optional().describe("An existing Crossly listing to publish to more marketplaces."),
      inventory_item_id: z
        .string()
        .optional()
        .describe("A draft item (from crossly_create_draft_listing or crossly_list_inventory) to list."),
      price: z.number().positive().optional().describe("Asking price in dollars. Required with inventory_item_id."),
      description: z.string().optional().describe("Listing description. Required with inventory_item_id."),
      title: z.string().optional().describe("Listing title; defaults to the item's title."),
    }),
    build: (a) => {
      if (Boolean(a.listing_id) === Boolean(a.inventory_item_id)) {
        invalid("Pass exactly one of listing_id or inventory_item_id.");
      }
      if (a.listing_id) {
        return {
          method: "POST",
          path: "/v1/listings/bulk-crosspost",
          body: { listingIds: [a.listing_id], platforms: a.platforms, skipListed: true },
        };
      }
      if (a.price === undefined || !a.description) {
        invalid("price and description are required when listing an inventory item.");
      }
      return {
        method: "POST",
        path: "/v1/listings",
        body: {
          inventoryItemId: a.inventory_item_id,
          platforms: a.platforms,
          data: compact({ price: a.price, description: a.description, title: a.title }),
        },
      };
    },
  }),
  op({
    name: "crossly_delist_listing",
    description:
      "DESTRUCTIVE: end a listing on every marketplace it is live on, or only on the marketplaces you name. " +
      "Buyers can no longer purchase it there, and relisting may create a new marketplace listing. Confirm with " +
      "the user before calling.",
    schema: z.object({
      listing_id: z.string().describe("The Crossly listing id."),
      platforms: z
        .array(z.string())
        .optional()
        .describe('Only end it on these marketplaces, e.g. ["mercari"]. Omit to end it everywhere.'),
    }),
    build: (a) => ({ method: "DELETE", path: `/v1/listings/${id(a.listing_id)}`, query: { platforms: csv(a.platforms) } }),
    destructive: true,
  }),
  op({
    name: "crossly_list_inventory",
    description:
      "List inventory items (the physical stock behind listings) with quantities, SKUs and where each is listed. " +
      "Search by text or exact SKU; paginated.",
    schema: z.object({
      ...page,
      search: z.string().optional().describe("Free-text search over title, brand and SKU."),
      status: z.string().optional().describe('Status filter, e.g. "active" or "sold".'),
      sku: z.string().optional().describe("Exact SKU match."),
    }),
    build: (a) => ({
      method: "GET",
      path: "/v1/inventory",
      query: { page: a.page ?? 1, limit: a.limit ?? 25, search: a.search, status: a.status, sku: a.sku },
    }),
    readOnly: true,
  }),
  op({
    name: "crossly_adjust_inventory_quantity",
    description:
      "Change an inventory item's available quantity by a delta or to an exact count, with a reason for the stock " +
      "ledger. By default the new count is pushed to its live marketplace listings.",
    schema: z.object({
      inventory_item_id: z.string().describe("The inventory item id."),
      reason: z
        .enum(["received", "found", "returned", "recount", "lost", "damaged", "written_off", "transfer", "correction"])
        .describe("Why the stock changed."),
      delta: z.number().int().optional().describe("Signed change to available units, e.g. -1 or 3."),
      set_to: z.number().int().min(0).optional().describe("The available count to end at."),
      note: z.string().optional().describe("Optional note for the stock ledger."),
      sync_marketplaces: z
        .boolean()
        .optional()
        .describe("Push the new count to live marketplace listings (default true)."),
    }),
    build: (a) => {
      if ((a.delta === undefined) === (a.set_to === undefined)) invalid("Pass exactly one of delta or set_to.");
      return {
        method: "POST",
        path: `/v1/inventory/${id(a.inventory_item_id)}/adjust`,
        body: compact({
          reason: a.reason,
          syncMarketplaces: a.sync_marketplaces ?? true,
          delta: a.delta,
          setTo: a.set_to,
          note: a.note || undefined,
        }),
      };
    },
  }),
  op({
    name: "crossly_list_orders",
    description:
      "List orders from every marketplace with sale price, fees, buyer, line items and shipping status. Filter by " +
      "status, marketplace, order number or update time; paginated.",
    schema: z.object({
      ...page,
      status: z
        .string()
        .optional()
        .describe('Order status, e.g. "pending", "paid", "shipped", "delivered", "cancelled".'),
      platform: z.string().optional().describe('Only orders from this marketplace, e.g. "ebay".'),
      order_number: z.string().optional().describe("Find one order by the number the buyer quotes."),
      updated_since: z.string().optional().describe("ISO 8601 time: only orders created or changed since then."),
    }),
    build: (a) => ({
      method: "GET",
      path: "/v1/orders",
      query: {
        page: a.page ?? 1,
        limit: a.limit ?? 25,
        status: a.status,
        platform: a.platform,
        orderNumber: a.order_number,
        updatedSince: a.updated_since,
      },
    }),
    readOnly: true,
  }),
  op({
    name: "crossly_get_order",
    description: "Get one order by id: line items, sale price, fees, buyer, ship-to address and tracking.",
    schema: z.object({ order_id: z.string().describe("The Crossly order id (a UUID from crossly_list_orders).") }),
    build: (a) => ({ method: "GET", path: `/v1/orders/${id(a.order_id)}` }),
    readOnly: true,
  }),
  op({
    name: "crossly_mark_order_shipped",
    description:
      "Mark an order shipped and tell the marketplace. Pass tracking_number and carrier to upload tracking " +
      "(recommended); without them the order is only marked shipped.",
    schema: z.object({
      order_id: z.string().describe("The Crossly order id."),
      tracking_number: z.string().optional().describe("Tracking number for the parcel."),
      carrier: z.string().optional().describe('Carrier, e.g. "USPS", "UPS", "FedEx".'),
    }),
    build: (a) => {
      if (Boolean(a.tracking_number) !== Boolean(a.carrier)) {
        invalid("Pass tracking_number and carrier together, or neither.");
      }
      return a.tracking_number
        ? {
            method: "POST",
            path: `/v1/orders/${id(a.order_id)}/tracking`,
            body: { trackingNumber: a.tracking_number, carrier: a.carrier },
          }
        : { method: "POST", path: "/v1/orders/bulk-mark-shipped", body: { orderIds: [a.order_id] } };
    },
  }),
  op({
    name: "crossly_list_offers",
    description:
      "List buyer offers waiting for the seller: offers on Crossly Shop listings (source=crossly) or buyer " +
      "conversations on the marketplaces that need a reply, including pending offers (source=marketplaces).",
    schema: z.object({
      source: z
        .enum(["crossly", "marketplaces"])
        .optional()
        .describe(
          '"crossly" (default): offers on your Crossly Shop listings (respond with offer_id). "marketplaces": buyer ' +
            "conversations on eBay, Poshmark, Mercari, Depop and others that need a reply, including pending offers " +
            "(respond with conversation_id).",
        ),
      status: z
        .enum(["pending", "accepted", "declined", "countered", "expired", "withdrawn"])
        .optional()
        .describe('Crossly offers only: status filter (default "pending").'),
      limit: z.number().int().min(1).max(100).optional().describe("Maximum rows (default 25)."),
    }),
    build: (a) =>
      a.source === "marketplaces"
        ? { method: "GET", path: "/v1/inbox", query: { filter: "needs_reply", limit: a.limit ?? 25 } }
        : { method: "GET", path: "/v1/offers", query: { status: a.status ?? "pending", limit: a.limit ?? 25 } },
    readOnly: true,
  }),
  op({
    name: "crossly_respond_to_offer",
    description:
      "DESTRUCTIVE: accept, decline or counter a buyer offer. Accepting can create a binding sale at that price " +
      "and a decline cannot be undone. Use offer_id for a Crossly Shop offer or conversation_id for a marketplace " +
      "conversation. Confirm with the user before calling.",
    schema: z.object({
      action: z.enum(["accept", "decline", "counter"]).describe("What to do with the offer."),
      offer_id: z.string().optional().describe("A Crossly Shop offer id (source=crossly)."),
      conversation_id: z
        .string()
        .optional()
        .describe("A marketplace conversation id carrying the offer (source=marketplaces)."),
      counter_price: z
        .number()
        .positive()
        .optional()
        .describe("Your counter price in dollars. Required when action is counter."),
    }),
    build: (a) => {
      if (Boolean(a.offer_id) === Boolean(a.conversation_id)) invalid("Pass exactly one of offer_id or conversation_id.");
      if (a.action === "counter" && a.counter_price === undefined) invalid("counter_price is required to counter.");
      const counter = a.action === "counter";
      return a.offer_id
        ? {
            method: "POST",
            path: `/v1/offers/${id(a.offer_id)}/respond`,
            body: compact({ action: a.action, counterCents: counter ? cents(a.counter_price) : undefined }),
          }
        : {
            method: "POST",
            path: `/v1/inbox/${id(a.conversation_id as string)}/offer`,
            body: compact({ action: a.action, counterAmount: counter ? a.counter_price : undefined }),
          };
    },
    destructive: true,
  }),
  op({
    name: "crossly_get_sales_summary",
    description:
      "Headline sales numbers for the last N days across every marketplace: number of sales, units sold, revenue, " +
      "marketplace fees, net sales and net profit (the *Cents fields are integer cents).",
    schema: z.object({
      days: z.number().int().min(1).max(365).optional().describe("Calendar days back, today included, 1-365 (default 30)."),
      timezone: z
        .string()
        .optional()
        .describe('IANA time zone for day boundaries, e.g. "America/New_York". Default UTC.'),
    }),
    build: (a) => ({ method: "GET", path: "/v1/analytics/summary", query: { days: a.days ?? 30, tz: a.timezone } }),
    readOnly: true,
  }),
];
