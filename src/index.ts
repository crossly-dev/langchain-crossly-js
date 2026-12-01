/**
 * LangChain.js tools for Crossly, the crosslisting platform for resellers.
 *
 *   import { CrosslyToolkit } from "@crossly/langchain";
 *   const tools = new CrosslyToolkit().getTools();   // CROSSLY_API_KEY from the environment
 */
import { BaseToolkit, tool, type StructuredTool } from "@langchain/core/tools";

import { CrosslyClient, CrosslyError, type CrosslyClientOptions } from "./client.js";
import { OPERATIONS, type Operation } from "./operations.js";

export { CrosslyClient, CrosslyError, DEFAULT_BASE_URL, VERSION } from "./client.js";
export type { CrosslyClientOptions } from "./client.js";
export { OPERATIONS } from "./operations.js";
export type { Operation, Request } from "./operations.js";

export interface CrosslyToolsOptions extends CrosslyClientOptions {
  /** A configured client (overrides the connection options). */
  client?: CrosslyClient;
  /** Only tools that read data: nothing is listed, repriced, shipped or answered. */
  readOnly?: boolean;
  /** Include the tools that end listings or answer offers (default true). */
  includeDestructive?: boolean;
  /** Only these tool names, e.g. ["crossly_list_orders"]. */
  selectedTools?: string[];
}

/** One Crossly operation as a LangChain tool. API errors are returned to the agent as the tool's output. */
export function crosslyTool(operation: Operation, client: CrosslyClient): StructuredTool {
  const t = tool(
    async (args: Record<string, unknown>) => {
      try {
        const { method, path, query, body } = operation.build(args as never);
        return JSON.stringify(await client.request(method, path, query, body));
      } catch (err) {
        if (err instanceof CrosslyError) return err.message;
        throw err;
      }
    },
    { name: operation.name, description: operation.description, schema: operation.schema },
  );
  t.metadata = { ...t.metadata, destructive: Boolean(operation.destructive) };
  return t;
}

/** The Crossly tools, sharing one client. */
export function crosslyTools(options: CrosslyToolsOptions = {}): StructuredTool[] {
  const { client: given, readOnly = false, includeDestructive = true, selectedTools, ...connection } = options;
  const client = given ?? new CrosslyClient(connection);
  return OPERATIONS.filter(
    (op) =>
      (!readOnly || op.readOnly) &&
      (includeDestructive || !op.destructive) &&
      (!selectedTools || selectedTools.includes(op.name)),
  ).map((op) => crosslyTool(op, client));
}

/**
 * Crossly toolkit: listings, crossposting, inventory, orders, offers and sales for a reseller.
 *
 * Authenticates with a Crossly Personal Access Token (crossly_pat_…) from `apiKey` or CROSSLY_API_KEY.
 */
export class CrosslyToolkit extends BaseToolkit {
  tools: StructuredTool[];

  constructor(options: CrosslyToolsOptions = {}) {
    super();
    this.tools = crosslyTools(options);
  }
}
