import { app } from "./app.js";
import { connectRedis } from "./lib/redis.js";

const PORT = Number(process.env["PORT"] ?? 3000);

function startServer() {
  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  void connectRedis()
    .then((enabled) => {
      if (!enabled) {
        console.log("Redis: disabled (REDIS_URL is not set)");
      }
    })
    .catch((error: unknown) => {
      console.error("Redis unavailable at startup:", error);
    });
}

startServer();
