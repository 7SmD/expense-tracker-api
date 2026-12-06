import { app } from "./app.js";
import { connectRedis } from "./lib/redis.js";

const PORT = Number(process.env["PORT"] ?? 3000);

async function startServer() {
  await connectRedis();
  console.log("Redis: ready");
  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((error: unknown) => {
  console.error("Failed to start server:", error);
  process.exitCode = 1;
});
