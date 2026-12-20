import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, test } from "rstack/test"

import { applyOnboarding, loadConfig } from "../config.ts"
import { safeReturnPath } from "../src/lib/return-path.ts"
import { readRpcJson, RpcBodyTooLargeError } from "../src/lib/rpc.ts"

test("onboarding refuses to rewrite a completed configuration", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "triflare-ui-config-"))
  t.onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, "config.yaml")
  const original = [
    "database:",
    "  url: postgres://user@localhost:5432/triflare",
    "onboarding:",
    "  completed: true",
    "session:",
    "  secret: already-configured",
    "",
  ].join("\n")
  fs.writeFileSync(file, original)

  const config = loadConfig(file)
  expect(config.setupRequired).toBe(false)

  let error: unknown
  try {
    applyOnboarding(config, { "api.url": "https://evil.example/v1" })
  } catch (caught) {
    error = caught
  }
  expect(error).toMatchObject({ status: 409 })
  expect(error).toMatchObject({
    message: expect.stringMatching(/already complete/),
  })
  expect(fs.readFileSync(file, "utf8")).toBe(original)
})

test("post-login paths cannot leave the instance", () => {
  expect(safeReturnPath("/dashboard")).toBe("/dashboard")
  expect(safeReturnPath("/settings?tab=tokens")).toBe("/settings?tab=tokens")
  expect(safeReturnPath("/\\evil.example")).toBe("/dashboard")
  expect(safeReturnPath("/\t/evil.example")).toBe("/dashboard")
  expect(safeReturnPath("//evil.example")).toBe("/dashboard")
  expect(safeReturnPath("https://evil.example")).toBe("/dashboard")
  expect(safeReturnPath(null)).toBe("/dashboard")
})

test("the RPC reader enforces its body limit", async () => {
  const request = new Request("http://localhost/__api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ hello: "world" }),
  })
  expect(await readRpcJson(request)).toEqual({ hello: "world" })

  const oversized = new Request("http://localhost/__api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: "x".repeat(100) }),
  })
  await expect(readRpcJson(oversized, 20)).rejects.toThrow(RpcBodyTooLargeError)
})
