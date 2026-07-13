import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, get as httpGet, request as httpRequest } from "node:http";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const clientRoot = resolve(root, "dist", "client");
const cli = resolve(root, "node_modules", "vinext", "dist", "cli.js");
const publicPort = Number(process.env.PORT || 3000);
const internalPort = Number(process.env.VINEXT_INTERNAL_PORT || 3002);

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const app = spawn(
  process.execPath,
  [cli, "start", "-p", String(internalPort), "--hostname", "127.0.0.1"],
  { cwd: root, stdio: "inherit", windowsHide: true },
);

function waitForApp(attempts = 60) {
  return new Promise((resolveReady, reject) => {
    const tryOnce = (remaining) => {
      const request = httpGet(`http://127.0.0.1:${internalPort}/`, (response) => {
        response.resume();
        if (response.statusCode && response.statusCode < 500) resolveReady();
        else if (remaining > 0) setTimeout(() => tryOnce(remaining - 1), 250);
        else reject(new Error("アプリの起動確認に失敗しました。"));
      });
      request.on("error", () => {
        if (remaining > 0) setTimeout(() => tryOnce(remaining - 1), 250);
        else reject(new Error("アプリの起動確認に失敗しました。"));
      });
      request.setTimeout(1000, () => request.destroy());
    };
    tryOnce(attempts);
  });
}

async function serveBuiltAsset(pathname, response) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }

  const relativePath = decoded.replace(/^\/+/, "");
  if (!relativePath) return false;

  const filePath = resolve(clientRoot, relativePath);
  if (filePath !== clientRoot && !filePath.startsWith(`${clientRoot}${sep}`)) return false;

  try {
    const details = await stat(filePath);
    if (!details.isFile()) return false;
    response.writeHead(200, {
      "Content-Type": mimeTypes[extname(filePath).toLowerCase()] || "application/octet-stream",
      "Content-Length": details.size,
      "Cache-Control": decoded.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    });
    createReadStream(filePath).pipe(response);
    return true;
  } catch {
    return false;
  }
}

await waitForApp();

const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
  if (await serveBuiltAsset(url.pathname, response)) return;

  const upstream = httpRequest(
    {
      hostname: "127.0.0.1",
      port: internalPort,
      method: request.method,
      path: request.url,
      headers: { ...request.headers, host: `127.0.0.1:${internalPort}` },
    },
    (upstreamResponse) => {
      response.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
      upstreamResponse.pipe(response);
    },
  );

  upstream.on("error", () => {
    if (!response.headersSent) response.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("電工クエストを再起動しています。数秒後に更新してください。");
  });
  request.pipe(upstream);
});

server.listen(publicPort, "0.0.0.0", () => {
  console.log(`電工クエスト: http://localhost:${publicPort}`);
});

function shutdown() {
  server.close(() => process.exit(0));
  app.kill();
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
app.on("exit", (code) => {
  if (code && code !== 0) {
    console.error(`アプリ本体が終了しました (${code})`);
    server.close(() => process.exit(code));
  }
});
