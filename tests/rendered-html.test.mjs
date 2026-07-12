import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("renders the Denko Quest application shell", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /<html lang="ja">/i);
  assert.match(html, /<title>電工クエスト/);
  assert.match(html, /ボルトシティへ接続中/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape/);
});

test("ships fifty annotated questions across all official subjects", async () => {
  const source = await readFile(new URL("../app/questions.ts", import.meta.url), "utf8");
  const ids = [...source.matchAll(/\bid:\s*(\d+),/g)].map((m) => Number(m[1]));
  assert.equal(ids.length, 50);
  assert.deepEqual(ids, Array.from({ length: 50 }, (_, i) => i + 1));
  assert.equal((source.match(/kind: "一般",/g) ?? []).length, 30);
  assert.equal((source.match(/kind: "配線図",/g) ?? []).length, 20);
  assert.equal((source.match(/answer: [0-3],/g) ?? []).length, 50);
  for (const category of ["基礎理論", "配電・設計", "機器・工具", "施工", "検査", "配線図", "法令"]) {
    assert.match(source, new RegExp(`category: \\"${category}\\"`));
  }
  for (const field of ["hint", "explanation", "easy", "detail", "trap", "mnemonic", "source"]) {
    assert.ok((source.match(new RegExp(`\\b${field}:`, "g")) ?? []).length >= 50);
  }
});
