import "dotenv/config";
import Fastify from "fastify";
import cors from "@fastify/cors";
import { seedSuperAdminIfMissing } from "./db.js";
import { authRoutes } from "./routes/authRoutes.js";
import { adminRoutes } from "./routes/adminRoutes.js";
import { licenseRoutes } from "./routes/licenseRoutes.js";
import { syncRoutes } from "./routes/syncRoutes.js";

const app = Fastify({ logger: true });

const corsOrigin = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean)
  : true;

await app.register(cors, {
  origin: corsOrigin,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
});

app.addHook("onSend", async (_request, reply, payload) => {
  reply.header("X-Robots-Tag", "noindex, nofollow");
  return payload;
});

app.get("/robots.txt", async (_request, reply) => {
  reply.type("text/plain");
  return "User-agent: *\nDisallow: /\n";
});

app.get("/api/cloud/health", async () => ({
  status: "ok",
  service: "bitlyt-print-cloud",
  timestamp: new Date().toISOString(),
}));

await app.register(authRoutes);
await app.register(adminRoutes);
await app.register(licenseRoutes);
await app.register(syncRoutes);

const port = Number(process.env.CLOUD_PORT || process.env.PORT || 3000);
const host = process.env.CLOUD_HOST || "0.0.0.0";

try {
  await seedSuperAdminIfMissing();
  await app.listen({ port, host });
  console.log(`BitLyt Cloud API listening on http://${host}:${port}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
