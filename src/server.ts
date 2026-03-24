import { randomUUID } from "node:crypto";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Request, Response } from "express";
import { createCryptoMonitorMcpServer } from "./mcp/register.js";
import { fetchMarketMonitorData } from "./services/coingecko.js";
import {
  SUPPORTED_SORTS,
  SUPPORTED_TIMEFRAMES,
  type MonitorQuery,
} from "./types.js";

type ActiveSession = {
  transport: StreamableHTTPServerTransport;
  server: McpServer;
};

const transports = new Map<string, ActiveSession>();

async function createSession(req: Request, res: Response) {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
    onsessioninitialized: (sessionId) => {
      if (!serverRef) {
        return;
      }
      transports.set(sessionId, { transport, server: serverRef });
    },
  });

  let serverRef: McpServer | null = createCryptoMonitorMcpServer();
  transport.onclose = async () => {
    const sessionId = transport.sessionId;
    if (sessionId) {
      transports.delete(sessionId);
    }
    if (serverRef) {
      await serverRef.close();
      serverRef = null;
    }
  };

  await serverRef.connect(transport);
  await transport.handleRequest(req, res, req.body);
}

function getSession(req: Request) {
  const sessionId = req.headers["mcp-session-id"];
  if (!sessionId || typeof sessionId !== "string") {
    return null;
  }
  return transports.get(sessionId) ?? null;
}

function badRequest(res: Response, message: string, status = 400) {
  res.status(status).json({
    jsonrpc: "2.0",
    error: {
      code: -32000,
      message,
    },
    id: null,
  });
}

export function createApp() {
  const app = createMcpExpressApp({ host: "0.0.0.0" });
  app.use((_req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, mcp-session-id, ngrok-skip-browser-warning",
    );
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
    next();
  });
  app.options("/mcp", (_req, res) => res.sendStatus(204));
  app.options("/public/market-monitor", (_req, res) => res.sendStatus(204));

  app.get("/health", (_req, res) => {
    res.json({ ok: true, activeSessions: transports.size });
  });

  app.get("/public/market-monitor", async (req, res) => {
    try {
      const quoteCurrency = String(req.query.quoteCurrency ?? "usd").toLowerCase();
      let limit = Number(req.query.limit ?? 15);
      if (!Number.isFinite(limit)) limit = 15;
      limit = Math.min(50, Math.max(5, Math.trunc(limit)));
      const timeframe = String(req.query.timeframe ?? "24h");
      const sortBy = String(req.query.sortBy ?? "market_cap");
      if (!SUPPORTED_TIMEFRAMES.includes(timeframe as (typeof SUPPORTED_TIMEFRAMES)[number])) {
        res.status(400).json({ error: "Invalid timeframe" });
        return;
      }
      if (!SUPPORTED_SORTS.includes(sortBy as (typeof SUPPORTED_SORTS)[number])) {
        res.status(400).json({ error: "Invalid sortBy" });
        return;
      }
      const query: MonitorQuery = {
        quoteCurrency,
        timeframe: timeframe as MonitorQuery["timeframe"],
        sortBy: sortBy as MonitorQuery["sortBy"],
        limit,
      };
      const data = await fetchMarketMonitorData(query);
      res.setHeader("Cache-Control", "public, max-age=15");
      res.json(data);
    } catch (error) {
      console.error("GET /public/market-monitor:", error);
      res.status(500).json({
        error: error instanceof Error ? error.message : "Server error",
      });
    }
  });

  app.post("/mcp", async (req, res) => {
    try {
      const session = getSession(req);
      if (session) {
        await session.transport.handleRequest(req, res, req.body);
        return;
      }

      if (!isInitializeRequest(req.body)) {
        badRequest(
          res,
          "No valid MCP session. Send an initialize request first.",
          400,
        );
        return;
      }

      await createSession(req, res);
    } catch (error) {
      console.error("Failed to handle MCP POST request:", error);
      if (!res.headersSent) {
        badRequest(res, "Internal server error", 500);
      }
    }
  });

  app.get("/mcp", async (req, res) => {
    try {
      const session = getSession(req);
      if (!session) {
        badRequest(res, "Invalid or missing mcp-session-id", 400);
        return;
      }
      await session.transport.handleRequest(req, res);
    } catch (error) {
      console.error("Failed to handle MCP GET request:", error);
      if (!res.headersSent) {
        badRequest(res, "Internal server error", 500);
      }
    }
  });

  app.delete("/mcp", async (req, res) => {
    try {
      const session = getSession(req);
      if (!session) {
        badRequest(res, "Invalid or missing mcp-session-id", 400);
        return;
      }
      await session.transport.handleRequest(req, res);
    } catch (error) {
      console.error("Failed to handle MCP DELETE request:", error);
      if (!res.headersSent) {
        badRequest(res, "Internal server error", 500);
      }
    }
  });

  return app;
}
