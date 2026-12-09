import "dotenv/config";
import Fastify from "fastify";
import cors from "@fastify/cors";
import fastifyStatic from "@fastify/static";
import path from "path";
import { fileURLToPath } from "url";
import { getPool, seedSuperAdminIfMissing } from "./db.js";
import { authRoutes } from "./routes/authRoutes.js";
import { adminRoutes } from "./routes/adminRoutes.js";
import { licenseRoutes } from "./routes/licenseRoutes.js";
import { syncRoutes } from "./routes/syncRoutes.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = Fastify({ logger: true });

const corsOrigin = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean)
  : true;

await app.register(cors, {
  origin: corsOrigin,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
});

const frontendPath = path.join(__dirname, "../../frontend/out");
try {
  await app.register(fastifyStatic, {
    root: frontendPath,
    prefix: "/",
    decorateReply: false,
  });
  console.log(`Frontend static files serving from: ${frontendPath}`);
} catch (err) {
  console.warn(`Failed to register static files from ${frontendPath}, continuing without frontend:`, err);
}

app.setNotFoundHandler(async (request, reply) => {
  if (request.url.startsWith("/api")) {
    reply.code(404).send({ error: "API endpoint not found" });
  } else {
    return reply.sendFile("index.html");
  }
});

app.addHook("onSend", async (_request, reply, payload) => {
  reply.header("X-Robots-Tag", "noindex, nofollow");
  return payload;
});

app.get("/robots.txt", async (_request, reply) => {
  reply.type("text/plain");
  return "User-agent: *\nDisallow: /\n";
});

app.get("/api/cloud/health", async () => {
  let dbStatus = "ok";
  let dbError = "";
  try {
    await getPool().query("SELECT 1");
  } catch (err) {
    dbStatus = "error";
    dbError = (err as Error).message;
  }
  return {
    status: "ok",
    service: "bitlyt-print-cloud",
    db: dbStatus,
    dbError: dbError || undefined,
    timestamp: new Date().toISOString(),
  };
});

await app.register(authRoutes);
await app.register(adminRoutes);
await app.register(licenseRoutes);
await app.register(syncRoutes);

const port = Number(process.env.CLOUD_PORT || process.env.PORT || 3000);
const host = process.env.CLOUD_HOST || "0.0.0.0";

try {
  try {
    await seedSuperAdminIfMissing();
  } catch (seedErr) {
    app.log.warn({ seedErr }, "Seed Super Admin failed (check DB_USER/DB_NAME/schema) - continuing without DB seeding");
  }
  await app.listen({ port, host });
  console.log(`BitLyt Cloud API listening on http://${host}:${port}`);
  console.log(`Frontend served from: http://${host}:${port}/`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
