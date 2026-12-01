import { getConfig } from "@rag/config";
import { createApp } from "./app";

const config = getConfig();
const app = await createApp({
  webUrl: config.WEB_URL,
  jwtSecret: config.JWT_SECRET,
  maxUploadSizeMb: config.MAX_UPLOAD_SIZE_MB,
});

await app.listen({ host: "0.0.0.0", port: config.API_PORT });
