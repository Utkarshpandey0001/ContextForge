import { getConfig } from "@rag/config";
import { createApp } from "./app";

const config = getConfig();
const app = await createApp({ webUrl: config.WEB_URL, jwtSecret: config.JWT_SECRET });

await app.listen({ host: "0.0.0.0", port: config.API_PORT });
