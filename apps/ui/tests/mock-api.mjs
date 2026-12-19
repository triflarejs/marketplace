// A small registry stand-in for the Playwright journeys. The app server calls
// this process, so browser-side route interception can no longer mock the API.
import { createServer } from "node:http"
import { randomUUID } from "node:crypto"
import { gzipSync } from "node:zlib"

const PORT = Number(process.env.MOCK_API_PORT ?? 3200)
const ORIGIN = `http://127.0.0.1:${PORT}`
const UI_ORIGIN = process.env.MOCK_UI_ORIGIN ?? "http://127.0.0.1:3101"

// What each auth driver says about itself on GET /auth. Mutable through
// /__auth so a journey can start from a registry that leaves a driver out, the
// way removing it in the admin panel does.
const AUTH_DRIVERS = {
  password: {
    label: "Password",
    capabilities: { signIn: true, register: true, link: false, mfa: false },
    requirements: {},
  },
  oidc: {
    label: "OpenID Connect",
    capabilities: { signIn: true, register: true, link: true, mfa: false },
    requirements: {},
  },
  passkey: {
    label: "Passkey",
    capabilities: { signIn: true, register: true, link: true, mfa: true },
    requirements: {},
  },
  "device-code": {
    label: "Device code",
    capabilities: {
      signIn: true,
      register: false,
      link: false,
      mfa: false,
      browser: true,
    },
    requirements: {},
  },
  "magic-link": {
    label: "Email link",
    capabilities: { signIn: true, register: true, link: false, mfa: false },
    requirements: { mail: true },
  },
  "email-otp": {
    label: "Email code",
    capabilities: { signIn: true, register: true, link: false, mfa: false },
    requirements: { mail: true },
  },
  "magic-password": {
    label: "Generated password",
    capabilities: { signIn: true, register: true, link: false, mfa: false },
    requirements: { mail: true },
  },
}

function initialAuthDrivers() {
  return ["password", "oidc", "passkey", "device-code"]
}

let authDrivers = initialAuthDrivers()
let registration = "open"

// The announcement banner the root loader reads from GET /meta. Null is the
// ordinary state; a journey that wants one sets it and clears it again.
let banner = null

// The address the account's mail-backed sign-in methods hold, and the change a
// confirmation code is waiting on. Mutable so the security journey can walk the
// whole two-step change without a real mail provider.
const INITIAL_ACCOUNT_EMAIL = "kamixfox@example.test"
let accountEmail = INITIAL_ACCOUNT_EMAIL
let pendingEmailChange = null

// The shipped answer, plus the older keys kept for the clients that read them.
function authDescription() {
  const oidc = authDrivers.includes("oidc")
  const device = authDrivers.includes("device-code")
  const describe = {
    oidc: { issuer: `${ORIGIN}/idp`, required: false },
    "device-code": { verificationUrl: `${UI_ORIGIN}/device` },
  }
  return {
    methods: authDrivers.map((driver) => ({
      kind: "auth",
      driver,
      id: driver,
      ...AUTH_DRIVERS[driver],
      describe: describe[driver] ?? {},
    })),
    passwordAuth: authDrivers.includes("password"),
    registration,
    oidc: oidc ? { issuer: `${ORIGIN}/idp`, required: false } : null,
    device: device ? { verificationUrl: `${UI_ORIGIN}/device` } : null,
  }
}

const account = {
  namespace: "kamixfox",
  displayName: "Testing Account",
  kind: "user",
  role: "admin",
  verified: false,
  hasPublished: true,
  termsAcceptedVersion: 1,
  bio: "Testing hello world.",
  avatarUrl: null,
  bannerUrl: null,
  createdAt: "2026-10-25T19:28:20.502Z",
}

const otherAccount = {
  namespace: "otheruser",
  displayName: "Other Account",
  kind: "user",
  role: "normal",
  verified: false,
  hasPublished: false,
  bio: "Another publisher.",
  avatarUrl: null,
  bannerUrl: null,
  createdAt: "2026-10-20T10:00:00.000Z",
}

// Mutable so the admin journey can save a document and read it back.
const legal = {
  terms: {
    version: 1,
    body: "Mock document.",
    updatedAt: "2026-10-01T00:00:00.000Z",
  },
  privacy: {
    version: 1,
    body: "Mock document.",
    updatedAt: "2026-10-01T00:00:00.000Z",
  },
}

// A third account for the admin journeys to moderate. Nothing else signs in as
// it, so a role change or a deletion here cannot disturb another spec.
const promotableAccount = {
  namespace: "promoteme",
  displayName: "Promotable Account",
  kind: "user",
  role: "normal",
  verified: false,
  hasPublished: false,
  bio: "Moderated by the admin journeys.",
  avatarUrl: null,
  bannerUrl: null,
  createdAt: "2026-10-18T09:00:00.000Z",
}

// Mutable so the admin journeys can read usage, set a cap, and read it back. A
// null cap means the account follows the registry default.
function initialQuotas() {
  return new Map([
    ["kamixfox", { blobBytes: 5 * 1024 * 1024, maxBlobBytes: null }],
    ["otheruser", { blobBytes: 0, maxBlobBytes: null }],
    ["promoteme", { blobBytes: 5 * 1024 * 1024, maxBlobBytes: null }],
  ])
}

let quotas = initialQuotas()

// Mutable so the drivers journey can change a driver's settings and read them
// back. Options are stored the way the registry stores them: secret ones masked
// to `{ set: true }`, the rest as written.
function initialDriverCatalog() {
  return {
    drivers: {
      auth: {
        label: "Auth",
        instances: [
          {
            id: "password",
            driver: "password",
            label: "Password",
            capabilities: { password: true },
            requirements: {},
            options: {},
            state: "active",
          },
          {
            id: "oidc",
            driver: "oidc",
            label: "OpenID Connect",
            capabilities: { redirect: true },
            requirements: {},
            options: {
              issuer: "https://id.example.com",
              clientId: "triflare",
              clientSecret: { set: true },
            },
            state: "active",
          },
        ],
        available: [
          {
            driver: "password",
            label: "Password",
            capabilities: {},
            requirements: {},
            options: [],
          },
          {
            driver: "magic-link",
            label: "Magic link",
            capabilities: {},
            requirements: {},
            options: [],
          },
          {
            driver: "oidc",
            label: "OpenID Connect",
            capabilities: { redirect: true },
            requirements: {},
            options: [
              { key: "issuer", label: "Issuer", type: "url", required: true },
              {
                key: "clientId",
                label: "Client ID",
                type: "text",
                required: true,
              },
              {
                key: "clientSecret",
                label: "Client secret",
                type: "secret",
                required: true,
                secret: true,
              },
            ],
          },
        ],
      },
      mail: {
        label: "Mail",
        instances: [
          {
            id: "file",
            driver: "file",
            label: "File",
            capabilities: { deliver: false, file: true },
            requirements: {},
            options: { dir: null },
            state: "active",
          },
        ],
        available: [
          {
            driver: "file",
            label: "File",
            capabilities: { deliver: false, file: true },
            requirements: {},
            options: [
              { key: "dir", label: "Directory", type: "text", default: null },
            ],
          },
          {
            driver: "resend",
            label: "Resend",
            capabilities: { deliver: true },
            requirements: {},
            options: [
              {
                key: "apiKey",
                label: "API key",
                type: "secret",
                required: true,
                secret: true,
              },
              {
                key: "from",
                label: "From address",
                type: "text",
                required: true,
              },
            ],
          },
        ],
      },
    },
    revision: { auth: 1, mail: 1 },
  }
}

const driverCatalog = initialDriverCatalog()

// Mutable so the outbox journey can read an entry, retry it, and see the result
// the registry reports. Newest first, the way the endpoint lists them.
function initialOutboxEntries() {
  return [
    {
      id: "2",
      to: "reader@example.test",
      subject: "Sign in to the registry",
      purpose: "magic-link",
      driver: "file",
      status: "sent",
      attempts: 1,
      lastError: null,
      createdAt: "2026-10-26T10:00:00.000Z",
      updatedAt: "2026-10-26T10:00:02.000Z",
      sentAt: "2026-10-26T10:00:02.000Z",
      message: {
        to: "reader@example.test",
        subject: "Sign in to the registry",
        purpose: "magic-link",
        text: "Open this link to sign in: https://registry.example.test/magic?token=abc123",
        html: '<!doctype html><html><body style="font-family:sans-serif"><h1>Sign in</h1><p>Use the button below to sign in as reader@example.test.</p><p><a href="https://registry.example.test/magic?token=abc123">Sign in</a></p></body></html>',
      },
    },
    {
      id: "1",
      to: "author@example.test",
      subject: "Your extension was reviewed",
      purpose: "review",
      driver: null,
      status: "failed",
      attempts: 2,
      lastError: "The mail provider answered 502.",
      createdAt: "2026-10-25T08:00:00.000Z",
      updatedAt: "2026-10-25T08:05:00.000Z",
      sentAt: null,
      message: {
        to: "author@example.test",
        subject: "Your extension was reviewed",
        purpose: "review",
        text: "greeter@1.2.0 was approved and is live.",
      },
    },
  ]
}

let outboxEntries = initialOutboxEntries()

// The account list the admin journeys read and moderate. An entry edited or
// removed here replaces the list entry rather than the `account` and
// `otherAccount` objects that sign-in, profiles, and embeds hand out, so a
// rename or a deletion in one journey cannot change what another one sees.
function initialUsers() {
  return [account, otherAccount, promotableAccount]
}

let users = initialUsers()

// Collections are in-memory for the journeys that create or read one; every
// reset clears them.
let collections = []
let nextCollectionId = 1
let reviews = []
let nextReviewId = 1
let sourceReviews = new Map()
let follows = []
let analyticsEnabled = true

/** The profile fields a PATCH is allowed to change, and only those sent. */
function profileEdits(payload) {
  const fields = [
    "displayName",
    "role",
    "bio",
    "website",
    "github",
    "avatarUrl",
    "bannerUrl",
  ]
  const edits = {}
  for (const field of fields) {
    if (payload[field] !== undefined) {
      edits[field] = payload[field]
    }
  }
  return edits
}

// Mutable so the security journey can rename a passkey and read it back.
const passkeys = [
  {
    id: 1,
    label: "Laptop",
    createdAt: "2026-10-01T09:00:00.000Z",
    lastUsedAt: "2026-10-24T18:30:00.000Z",
  },
]

const versions = [
  {
    namespace: "kamixfox",
    id: "myextension",
    version: "0.2.0",
    status: "published",
    name: "Hello",
    license: "MIT",
    description: "A minimal hello world extension.",
    createdAt: "2026-10-26T09:00:00.000Z",
    publishedAt: "2026-10-26T09:01:00.000Z",
    changelog: "Adds a second block for greetings.",
    sourcePublic: true,
    downloads: 1,
    _links: {
      source: `${ORIGIN}/v1/@kamixfox/myextension/versions/0.2.0/source`,
      download: `${ORIGIN}/v1/@kamixfox/myextension/versions/0.2.0/download`,
    },
  },
  {
    namespace: "kamixfox",
    id: "myextension",
    version: "0.1.0",
    status: "published",
    name: "Hello",
    license: "MIT",
    description: "A minimal hello world extension.",
    createdAt: "2026-10-25T19:42:25.808Z",
    publishedAt: "2026-10-25T19:42:56.079Z",
    sourcePublic: true,
    downloads: 4,
    _links: {
      source: `${ORIGIN}/v1/@kamixfox/myextension/versions/0.1.0/source`,
      download: `${ORIGIN}/v1/@kamixfox/myextension/versions/0.1.0/download`,
    },
  },
]

const pendingVersion = {
  namespace: "kamixfox",
  id: "myextension",
  version: "0.3.0",
  status: "pending",
  ownerNamespace: "kamixfox",
  name: "Hello",
  license: "MIT",
  description: "A minimal hello world extension.",
  createdAt: "2026-10-26T10:00:00.000Z",
  downloads: 0,
  _links: {
    source: `${ORIGIN}/v1/@kamixfox/myextension/versions/0.3.0/source`,
  },
}

// A published extension with a newer release waiting for review: the state a
// publisher's dashboard has to account for, since the registry lists the
// address but says nothing about the queue behind it.
const secondSummary = {
  namespace: "kamixfox",
  id: "secondproject",
  name: "Second Project",
  version: "0.1.0",
  description: "A published extension with a release in review.",
  publishedAt: "2026-10-24T09:00:00.000Z",
  downloads: 2,
  color1: "#E8590C",
}

const secondPublished = {
  namespace: "kamixfox",
  id: "secondproject",
  version: "0.1.0",
  status: "published",
  name: "Second Project",
  license: "MIT",
  description: "A published extension with a release in review.",
  createdAt: "2026-10-24T08:00:00.000Z",
  publishedAt: "2026-10-24T09:00:00.000Z",
  downloads: 2,
  _links: {
    source: `${ORIGIN}/v1/@kamixfox/secondproject/versions/0.1.0/source`,
    download: `${ORIGIN}/v1/@kamixfox/secondproject/versions/0.1.0/download`,
  },
}

const secondPending = {
  namespace: "kamixfox",
  id: "secondproject",
  version: "0.2.0",
  status: "pending",
  ownerNamespace: "kamixfox",
  name: "Second Project",
  license: "MIT",
  description: "A published extension with a release in review.",
  createdAt: "2026-10-27T08:00:00.000Z",
  downloads: 0,
  _links: {
    source: `${ORIGIN}/v1/@kamixfox/secondproject/versions/0.2.0/source`,
  },
}

// An address whose first release is still in review. The registry answers it
// with a 404 and leaves it out of every listing, so these rows only exist for
// the account that owns it.
const rejectedVersion = {
  namespace: "kamixfox",
  id: "changes-requested",
  version: "0.1.0",
  status: "rejected",
  ownerNamespace: "kamixfox",
  name: "Changes Requested",
  license: "MIT",
  description: "Sent back by a moderator.",
  createdAt: "2026-10-27T07:00:00.000Z",
  rejectionReason: "Remove the network call before this can be published.",
  downloads: 0,
  _links: {
    source: `${ORIGIN}/v1/@kamixfox/changes-requested/versions/0.1.0/source`,
  },
}

const submittedVersion = {
  namespace: "kamixfox",
  id: "newproject",
  version: "0.1.0",
  status: "pending",
  ownerNamespace: "kamixfox",
  name: "New Project",
  license: "MIT",
  description: "Waiting for its first review.",
  createdAt: "2026-10-27T09:00:00.000Z",
  downloads: 0,
  _links: {
    source: `${ORIGIN}/v1/@kamixfox/newproject/versions/0.1.0/source`,
  },
}

const detail = {
  namespace: "kamixfox",
  id: "myextension",
  name: "Hello",
  version: "0.2.0",
  description: "A minimal hello world extension.",
  publishedAt: "2026-10-26T09:01:00.000Z",
  downloads: 5,
  author: "kamixfox",
  license: "MIT",
  color1: "#0070F3",
  isUnsandboxed: false,
  category: "utility",
  tags: ["hello", "demo"],
  targets: ["turbowarp", "penguinmod", "mistwarp"],
  rating: { average: null, count: 0 },
  versions,
}

const summary = {
  namespace: "kamixfox",
  id: "myextension",
  name: "Hello",
  version: "0.2.0",
  description: "A minimal hello world extension.",
  publishedAt: "2026-10-26T09:01:00.000Z",
  downloads: 5,
  color1: "#0070F3",
  category: "utility",
  tags: ["hello", "demo"],
  targets: ["turbowarp", "penguinmod", "mistwarp"],
  rating: { average: null, count: 0 },
}

const owners = {
  data: [
    {
      namespace: "kamixfox",
      display_name: "Testing Account",
      kind: "user",
      role: "admin",
      added_at: "2026-10-25T19:42:25.812Z",
    },
  ],
  _links: { next: null, prev: null },
}

function tarHeader(name, size) {
  const header = Buffer.alloc(512)
  header.write(name, 0, 100, "utf8")
  header.write("0000644\0", 100, 8)
  header.write("0000000\0", 108, 8)
  header.write("0000000\0", 116, 8)
  header.write(`${size.toString(8).padStart(11, "0")}\0`, 124, 12)
  header.write("00000000000\0", 136, 12)
  header.fill(" ", 148, 156)
  header[156] = 0x30
  header.write("ustar\0", 257, 6)
  header.write("00", 263, 2)
  const checksum = header.reduce((sum, byte) => sum + byte, 0)
  header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, 8)
  return header
}

function sourceArchive(files) {
  const parts = []
  for (const [path, text] of Object.entries(files)) {
    const content = Buffer.from(text)
    parts.push(tarHeader(path, content.length), content)
    parts.push(Buffer.alloc((512 - (content.length % 512)) % 512))
  }
  parts.push(Buffer.alloc(1024))
  return gzipSync(Buffer.concat(parts))
}

const archives = {
  "0.1.0": sourceArchive({
    "extend.yaml": "id: myextension\n",
    "src/index.ts": 'export const greeting = "hello"\n',
  }),
  "0.2.0": sourceArchive({
    "extend.yaml": "id: myextension\n",
    "src/index.ts": 'export const greeting = "hello world"\n',
    "src/extra.ts": "export const extra = true\n",
  }),
  "0.3.0": sourceArchive({
    "extend.yaml": "id: myextension\n",
    "src/index.ts": 'export const greeting = "hello reviewers"\n',
    "src/extra.ts": "export const extra = true\n",
  }),
}

const builds = {
  "0.1.0": 'var greeting="hello";',
  "0.2.0": 'var greeting="hello world";function add(a,b){return a+b}',
  "0.3.0": 'var greeting="hello reviewers";',
}

const flows = new Map()

// The sign-in links the email driver handed out, by address, for the journey
// that opens one the way a reader would. The real endpoints mail it; here the
// test asks the mock for it, which is the same information the inbox carries.
const magicLinks = new Map()

function json(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers })
  res.end(JSON.stringify(body))
}

// The revision of each account document, one counter per namespace. The API
// refuses an account edit that does not name the revision it is based on (428)
// or one that names a superseded revision (412), so the mock does too — an
// ETag is only ever compared with itself, which a counter is enough for.
const revisions = new Map()

function accountEtag(namespace) {
  return `"${namespace}-${revisions.get(namespace) ?? 1}"`
}

/** Answers with the account document and the revision that produced it. */
function accountJson(res, namespace, body) {
  json(res, 200, body, { etag: accountEtag(namespace) })
}

/**
 * The precondition an account edit needs. Returns true when it wrote the
 * refusal itself, so the handler can stop there.
 */
function refuseStaleWrite(req, res, namespace) {
  const provided = String(req.headers["if-match"] ?? "").trim()
  if (!provided) {
    json(res, 428, {
      type: "/problems/precondition-required",
      title: "Precondition Required",
      detail:
        "Send If-Match with the ETag of the document this change is based on.",
      status: 428,
    })
    return true
  }
  if (provided !== accountEtag(namespace)) {
    json(res, 412, {
      type: "/problems/precondition-failed",
      title: "Precondition Failed",
      detail:
        "The document changed since it was read. Read it again and reapply the change.",
      status: 412,
    })
    return true
  }
  return false
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = ""
    req.on("data", (chunk) => {
      body += chunk
    })
    req.on("end", () => resolve(body))
  })
}

function cookieValue(req, name) {
  const header = req.headers.cookie ?? ""
  for (const part of header.split(";")) {
    const [key, value] = part.trim().split("=")
    if (key === name) {
      return decodeURIComponent(value ?? "")
    }
  }
  return null
}

function beginFlow(req, res, link, returnToOverride) {
  const url = new URL(req.url, ORIGIN)
  const returnTo =
    returnToOverride ||
    url.searchParams.get("returnTo") ||
    `${UI_ORIGIN}/dashboard`
  const state = randomUUID()
  flows.set(state, { returnTo, link })
  res.setHeader(
    "set-cookie",
    `mock_oidc_flow=${state}; Path=/v1/auth; HttpOnly; SameSite=Lax`
  )

  const authorizationUrl = `${ORIGIN}/idp/authorize?state=${state}`
  if ((req.headers.accept ?? "").includes("application/json")) {
    return json(res, 200, { authorizationUrl })
  }
  res.writeHead(302, { location: authorizationUrl })
  res.end()
}

function reviewSummary() {
  const visible = reviews.filter((entry) => !entry.hidden)
  const count = visible.length
  const sum = visible.reduce((total, entry) => total + entry.rating, 0)
  return {
    average: count > 0 ? Math.round((sum / count) * 100) / 100 : null,
    count,
  }
}

function reviewJson(entry) {
  return {
    id: String(entry.id),
    extension: { namespace: "kamixfox", id: "myextension" },
    author: {
      namespace: entry.author,
      displayName: entry.author,
      verified: entry.author === "kamixfox",
      avatarUrl: null,
    },
    rating: entry.rating,
    body: entry.body,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    mine: entry.author === account.namespace,
    hidden: entry.hidden,
  }
}

function followerCount(kind, namespace, id) {
  return follows.filter(
    (entry) =>
      entry.kind === kind &&
      entry.namespace === namespace &&
      (kind === "user" || entry.id === id)
  ).length
}

function followState(req, kind, namespace, id) {
  const followers = followerCount(kind, namespace, id)
  if (!req.headers.authorization) return { followers }
  const following = follows.some(
    (entry) =>
      entry.by === account.namespace &&
      entry.kind === kind &&
      entry.namespace === namespace &&
      (kind === "user" || entry.id === id)
  )
  return { followers, viewer: { following } }
}

function updateFollow(req, res, kind, namespace, id) {
  if (!req.headers.authorization) {
    return json(res, 401, { title: "Unauthorized", status: 401 })
  }
  const matches = (entry) =>
    entry.by === account.namespace &&
    entry.kind === kind &&
    entry.namespace === namespace &&
    (kind === "user" || entry.id === id)
  if (req.method === "POST") {
    if (!follows.some(matches)) {
      follows.push({ by: account.namespace, kind, namespace, id })
    }
    return json(res, 200, {
      following: true,
      followers: followerCount(kind, namespace, id),
    })
  }
  if (req.method === "DELETE") {
    follows = follows.filter((entry) => !matches(entry))
    return json(res, 200, {
      following: false,
      followers: followerCount(kind, namespace, id),
    })
  }
}

const mockSourceFiles = [
  { path: "extend.yaml", size: 120, sha256: "a".repeat(64), binary: false },
  { path: "src/index.js", size: 180, sha256: "b".repeat(64), binary: false },
]

function analyticsSeries(days) {
  const rows = []
  const end = new Date("2026-10-26T00:00:00.000Z")
  for (let index = days - 1; index >= 0; index -= 1) {
    const day = new Date(end)
    day.setUTCDate(day.getUTCDate() - index)
    const step = days - 1 - index
    const views = (step * 3 + 2) % 7
    const impressions = (step * 5 + 3) % 11
    const downloads = step % 5 === 0 ? 1 : 0
    rows.push({
      day: day.toISOString().slice(0, 10),
      views,
      distinctViews: Math.min(views, 3),
      impressions,
      distinctImpressions: Math.min(impressions, 5),
      downloads,
    })
  }
  return rows
}

function analyticsTotals(rows) {
  return rows.reduce(
    (total, row) => ({
      views: total.views + row.views,
      impressions: total.impressions + row.impressions,
      downloads: total.downloads + row.downloads,
    }),
    { views: 0, impressions: 0, downloads: 0 }
  )
}

function analyticsRange(days) {
  const from = new Date("2026-10-26T00:00:00.000Z")
  from.setUTCDate(from.getUTCDate() - (days - 1))
  return { days, from: from.toISOString(), to: "2026-10-26T00:00:00.000Z" }
}

function handle(req, res) {
  const url = new URL(req.url, ORIGIN)
  const path = url.pathname.replace(/^\/v1/, "")

  // Test-only: a journey that moderates accounts starts from the state above
  // rather than from whatever an earlier run left behind.
  if (path === "/__reset" && req.method === "POST") {
    users = initialUsers()
    collections = []
    nextCollectionId = 1
    reviews = []
    nextReviewId = 1
    sourceReviews = new Map()
    follows = []
    analyticsEnabled = true
    for (const entry of [account, otherAccount, promotableAccount]) {
      entry.verified = false
    }
    quotas = initialQuotas()
    outboxEntries = initialOutboxEntries()
    authDrivers = initialAuthDrivers()
    registration = "open"
    accountEmail = INITIAL_ACCOUNT_EMAIL
    pendingEmailChange = null
    // The announcement is not reset here: a noise-free reset is what other
    // specs call mid-run, and it must not take down a banner a journey is
    // looking at. Clearing one is the /__banner post with no message.
    magicLinks.clear()
    return json(res, 200, { reset: true })
  }

  // Test-only: replace the advertised method set, as removing a driver in the
  // admin panel would. Unknown names are dropped rather than advertised.
  if (path === "/__auth" && req.method === "POST") {
    return readBody(req).then((body) => {
      const payload = JSON.parse(body || "{}")
      if (Array.isArray(payload.drivers)) {
        authDrivers = payload.drivers.filter((driver) => AUTH_DRIVERS[driver])
      }
      if (
        payload.registration === "open" ||
        payload.registration === "closed"
      ) {
        registration = payload.registration
      }
      return json(res, 200, authDescription())
    })
  }

  if (url.pathname === "/idp/authorize") {
    const state = url.searchParams.get("state") ?? ""
    res.writeHead(302, {
      location: `${ORIGIN}/v1/auth/oidc/callback?state=${encodeURIComponent(state)}&code=test-code`,
    })
    return res.end()
  }

  if (path === "/auth/oidc/callback") {
    const state = url.searchParams.get("state") ?? ""
    const flow = flows.get(state)
    if (!flow || cookieValue(req, "mock_oidc_flow") !== state) {
      res.writeHead(400, { "content-type": "text/plain" })
      return res.end("Missing or invalid identity provider flow")
    }
    flows.delete(state)
    const target = new URL(flow.returnTo)
    if (flow.link) {
      target.searchParams.set("oidc_linked", "1")
    } else {
      target.searchParams.set("oidc_code", "oidc-exchange-code")
    }
    res.writeHead(302, { location: target.toString() })
    return res.end()
  }

  if (path === "/auth" && req.method === "GET") {
    return json(res, 200, authDescription())
  }

  if (path === "/auth/oidc/authorize" && req.method === "GET") {
    return beginFlow(req, res, false)
  }

  if (path === "/auth/oidc/link" && req.method === "POST") {
    if (!req.headers.authorization) {
      return json(res, 401, { detail: "Missing session token" })
    }
    return readBody(req).then((body) => {
      let returnTo
      try {
        returnTo = JSON.parse(body).returnTo
      } catch {
        returnTo = undefined
      }
      return beginFlow(req, res, true, returnTo)
    })
  }

  if (path === "/auth/oidc/exchange" && req.method === "POST") {
    return json(res, 200, { token: "oidc-token", user: account })
  }

  if (path === "/auth/oidc/identities" && req.method === "GET") {
    return json(res, 200, { data: [] })
  }

  if (path === "/auth/email" && req.method === "GET") {
    if (!req.headers.authorization) {
      return json(res, 401, { detail: "Missing session token" })
    }
    return json(res, 200, { email: accountEmail, changeable: true })
  }

  if (path === "/auth/email/change" && req.method === "POST") {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      const email = String(payload.email ?? "")
        .trim()
        .toLowerCase()
      if (!email.includes("@")) {
        return json(res, 422, {
          title: "Validation Error",
          errors: [
            { field: "email", message: "A valid email address is required." },
          ],
        })
      }
      if (email === accountEmail) {
        return json(res, 422, {
          title: "Validation Error",
          errors: [
            {
              field: "email",
              message: "That is already the address on this account.",
            },
          ],
        })
      }
      pendingEmailChange = { email, code: "123456" }
      return json(res, 202, { sent: true })
    })
  }

  if (path === "/auth/email/confirm" && req.method === "POST") {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      if (
        !pendingEmailChange ||
        String(payload.code ?? "") !== pendingEmailChange.code
      ) {
        // A wrong code is a validation problem, not a missing session: the
        // account is still signed in.
        return json(res, 422, {
          title: "Unprocessable Entity",
          detail: "That code is invalid or has expired.",
        })
      }
      accountEmail = pendingEmailChange.email
      pendingEmailChange = null
      return json(res, 200, { email: accountEmail })
    })
  }

  // Test-only: the address a journey starts from, so a rerun does not depend on
  // what an earlier one left behind.
  if (path === "/__email" && req.method === "POST") {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      accountEmail = String(payload.email ?? INITIAL_ACCOUNT_EMAIL)
      pendingEmailChange = null
      return json(res, 200, { email: accountEmail })
    })
  }

  // Test-only: what the sign-in link sent to an address carried, so a journey
  // can open it the way the recipient would.
  if (path === "/__magic-link" && req.method === "GET") {
    const email = String(url.searchParams.get("email") ?? "").toLowerCase()
    return json(
      res,
      200,
      magicLinks.get(email) ?? { code: null, returnTo: null }
    )
  }

  // The email, passkey, and generated-password drivers. Their endpoints answer
  // whether or not the page advertises them, so a journey can decide what the
  // page offers in the browser without changing state another spec reads.
  if (path === "/auth/magic-link" && req.method === "POST") {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      magicLinks.set(String(payload.email ?? "").toLowerCase(), {
        email: payload.email,
        returnTo: payload.returnTo ?? null,
        code: "magic-link-code",
      })
      return json(res, 202, { sent: true })
    })
  }

  if (path === "/auth/magic-link/exchange" && req.method === "POST") {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      if (payload.code !== "magic-link-code") {
        return json(res, 401, {
          detail: "That code is invalid or has expired.",
        })
      }
      return json(res, 201, {
        token: `test-token-${account.namespace}`,
        user: account,
      })
    })
  }

  if (path === "/auth/email-otp" && req.method === "POST") {
    return json(res, 202, { sent: true })
  }

  if (path === "/auth/email-otp/verify" && req.method === "POST") {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      if (String(payload.code ?? "") !== "123456") {
        return json(res, 401, {
          detail: "That code is invalid or has expired.",
        })
      }
      return json(res, 201, {
        token: `test-token-${account.namespace}`,
        user: account,
      })
    })
  }

  if (path === "/auth/passkey/options" && req.method === "POST") {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      if (!payload.namespace) {
        return json(res, 422, {
          title: "Unprocessable Entity",
          errors: [{ field: "namespace", message: "A namespace is required." }],
        })
      }
      return json(res, 200, {
        flowToken: "passkey-flow",
        options: {
          challenge: "dGVzdC1jaGFsbGVuZ2U",
          rpId: "127.0.0.1",
          allowCredentials: [],
          timeout: 60_000,
          userVerification: "required",
        },
      })
    })
  }

  if (path === "/auth/passkey/verify" && req.method === "POST") {
    return json(res, 201, {
      token: `test-token-${account.namespace}`,
      user: account,
    })
  }

  if (path === "/auth/magic-password/register" && req.method === "POST") {
    return json(res, 201, {
      token: `test-token-${account.namespace}`,
      user: account,
      password: "generated-password-for-test",
      passwordShownOnce: true,
    })
  }

  // One token per account, so a browser can hold several signed-in accounts
  // and every later request says which one it is running as.
  if (path === "/sessions" && req.method === "POST") {
    return readBody(req).then((body) => {
      let namespace
      try {
        namespace = JSON.parse(body).namespace
      } catch {
        namespace = undefined
      }
      const user = namespace === "otheruser" ? otherAccount : account
      return json(res, 200, { token: `test-token-${user.namespace}`, user })
    })
  }

  if (path === "/sessions/current" && req.method === "DELETE") {
    res.writeHead(204)
    return res.end()
  }

  if (path === "/sessions" && req.method === "GET") {
    return json(res, 200, { data: [], _links: { next: null, prev: null } })
  }

  if (path === "/me") {
    const token = String(req.headers.authorization ?? "").replace(
      /^Bearer\s+/,
      ""
    )
    if (!token) {
      return json(res, 401, { detail: "Missing session token" })
    }
    const self = token.endsWith("-otheruser") ? otherAccount : account
    return accountJson(res, self.namespace, self)
  }

  if (path === "/me/analytics" && req.method === "GET") {
    const token = String(req.headers.authorization ?? "").replace(
      /^Bearer\s+/,
      ""
    )
    if (!token) {
      return json(res, 401, { title: "Unauthorized", status: 401 })
    }
    const self = token.endsWith("-otheruser") ? otherAccount : account
    const days = Number(url.searchParams.get("days")) || 30
    const rows = analyticsSeries(days)
    return json(res, 200, {
      namespace: self.namespace,
      range: analyticsRange(days),
      totals: analyticsTotals(rows),
    })
  }

  if (path === "/reports" && req.method === "GET") {
    return json(res, 200, {
      data: [],
      _links: { self: "/v1/reports", next: null, prev: null },
    })
  }

  if (path === "/admin/reports" && req.method === "GET") {
    return json(res, 200, {
      data: [],
      _links: { self: "/v1/admin/reports", next: null, prev: null },
    })
  }

  if (path === "/admin/audit" && req.method === "GET") {
    return json(res, 200, {
      data: [],
      _links: { self: "/v1/admin/audit", next: null, prev: null },
    })
  }

  // Test-only: move an account's revision on, the way another editor's save
  // would, without going through the page that is being tested.
  const bumpMatch = /^\/__revision\/([^/]+)$/.exec(path)
  if (bumpMatch && req.method === "POST") {
    const namespace = bumpMatch[1]
    revisions.set(namespace, (revisions.get(namespace) ?? 1) + 1)
    return json(res, 200, { namespace, etag: accountEtag(namespace) })
  }

  function collectionSummary(collection) {
    return {
      namespace: collection.namespace,
      slug: collection.slug,
      title: collection.title,
      description: collection.description,
      visibility: collection.visibility,
      featured: collection.featured,
      featuredAt: collection.featuredAt,
      itemCount: collection.items.length,
      createdAt: collection.createdAt,
      updatedAt: collection.updatedAt,
    }
  }

  function collectionDetail(collection, viewerNamespace) {
    return {
      ...collectionSummary(collection),
      canEdit: viewerNamespace === collection.namespace,
      items: collection.items.map((item, index) => {
        const found = [summary, secondSummary].find(
          (entry) => entry.namespace === item.namespace && entry.id === item.id
        )
        return {
          position: index,
          note: item.note ?? "",
          extension: found
            ? { ...found }
            : {
                namespace: item.namespace,
                id: item.id,
                name: item.id,
                version: "1.0.0",
                description: "An extension in this collection.",
                publishedAt: "2026-10-01T00:00:00.000Z",
                downloads: 0,
                color1: "#0070F3",
              },
        }
      }),
    }
  }

  function pageOf(rows) {
    return {
      data: rows,
      _links: { self: "/v1/collections", next: null, prev: null },
    }
  }

  const collectionItemMatch =
    /^\/collections\/([^/]+)\/([^/]+)\/items\/([^/]+)\/([^/]+)$/.exec(path)
  if (collectionItemMatch) {
    const [, ns, slug, extNs, extId] = collectionItemMatch
    const collection = collections.find(
      (entry) => entry.namespace === ns && entry.slug === slug
    )
    if (!collection) {
      return json(res, 404, { title: "Not Found", status: 404 })
    }
    if (req.method === "DELETE") {
      collection.items = collection.items.filter(
        (item) => !(item.namespace === extNs && item.id === extId)
      )
      collection.updatedAt = new Date().toISOString()
      res.writeHead(204)
      return res.end()
    }
  }

  const collectionItemsMatch = /^\/collections\/([^/]+)\/([^/]+)\/items$/.exec(
    path
  )
  if (collectionItemsMatch) {
    const [, ns, slug] = collectionItemsMatch
    const collection = collections.find(
      (entry) => entry.namespace === ns && entry.slug === slug
    )
    if (!collection) {
      return json(res, 404, { title: "Not Found", status: 404 })
    }
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      if (req.method === "POST") {
        const raw = String(payload.extension ?? "").replace(/^@/, "")
        const [extNs, extId] = raw.split("/")
        if (
          extNs &&
          extId &&
          !collection.items.some(
            (item) => item.namespace === extNs && item.id === extId
          )
        ) {
          collection.items.push({
            namespace: extNs,
            id: extId,
            note: payload.note ?? "",
          })
        }
      } else if (req.method === "PUT" && Array.isArray(payload.items)) {
        const next = []
        for (const ref of payload.items) {
          const raw = String(ref).replace(/^@/, "")
          const [extNs, extId] = raw.split("/")
          const existing = collection.items.find(
            (item) => item.namespace === extNs && item.id === extId
          )
          if (existing) next.push(existing)
        }
        collection.items = next
      }
      collection.updatedAt = new Date().toISOString()
      return json(res, 200, collectionDetail(collection, account.namespace))
    })
  }

  const collectionMatch = /^\/collections\/([^/]+)\/([^/]+)$/.exec(path)
  if (collectionMatch) {
    const [, ns, slug] = collectionMatch
    const index = collections.findIndex(
      (entry) => entry.namespace === ns && entry.slug === slug
    )
    if (index === -1) {
      return json(res, 404, { title: "Not Found", status: 404 })
    }
    const collection = collections[index]
    if (req.method === "DELETE") {
      collections.splice(index, 1)
      res.writeHead(204)
      return res.end()
    }
    if (req.method === "PATCH") {
      return readBody(req).then((body) => {
        const payload = body ? JSON.parse(body) : {}
        if (typeof payload.title === "string") collection.title = payload.title
        if (typeof payload.description === "string")
          collection.description = payload.description
        if (typeof payload.visibility === "string")
          collection.visibility = payload.visibility
        collection.updatedAt = new Date().toISOString()
        return json(res, 200, collectionDetail(collection, account.namespace))
      })
    }
    return json(res, 200, collectionDetail(collection, account.namespace))
  }

  if (
    (path === "/collections" || path === "/me/collections/saved/items") &&
    req.method === "POST"
  ) {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      if (path === "/me/collections/saved/items") {
        let saved = collections.find(
          (entry) =>
            entry.namespace === account.namespace && entry.slug === "saved"
        )
        if (!saved) {
          const now = new Date().toISOString()
          saved = {
            id: nextCollectionId++,
            namespace: account.namespace,
            slug: "saved",
            title: "Saved",
            description: "Extensions you saved for later.",
            visibility: "private",
            featured: false,
            featuredAt: null,
            createdAt: now,
            updatedAt: now,
            items: [],
          }
          collections.push(saved)
        }
        for (const ref of Array.isArray(payload.extensions)
          ? payload.extensions
          : []) {
          const raw = String(ref).replace(/^@/, "")
          const [extNs, extId] = raw.split("/")
          if (!extNs || !extId) continue
          if (
            ![summary, secondSummary].some(
              (entry) => entry.namespace === extNs && entry.id === extId
            )
          )
            continue
          if (
            !saved.items.some(
              (item) => item.namespace === extNs && item.id === extId
            )
          ) {
            saved.items.push({ namespace: extNs, id: extId, note: "" })
          }
        }
        saved.updatedAt = new Date().toISOString()
        return json(res, 200, collectionDetail(saved, account.namespace))
      }
      const title =
        typeof payload.title === "string" ? payload.title.trim() : ""
      if (!title) {
        return json(res, 422, { title: "Validation Error", status: 422 })
      }
      const namespace =
        typeof payload.namespace === "string"
          ? payload.namespace
          : account.namespace
      const slug =
        typeof payload.slug === "string" && payload.slug
          ? payload.slug
          : title
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-+|-+$/g, "") || "collection"
      if (
        collections.some(
          (entry) => entry.namespace === namespace && entry.slug === slug
        )
      ) {
        return json(res, 409, { title: "Conflict", status: 409 })
      }
      const now = new Date().toISOString()
      const collection = {
        id: nextCollectionId++,
        namespace,
        slug,
        title,
        description:
          typeof payload.description === "string" ? payload.description : "",
        visibility: payload.visibility ?? "public",
        featured: false,
        featuredAt: null,
        createdAt: now,
        updatedAt: now,
        items: [],
      }
      collections.push(collection)
      return json(res, 201, collectionDetail(collection, account.namespace))
    })
  }

  if (path === "/collections" && req.method === "GET") {
    const mine = url.searchParams.get("mine") === "true"
    const featured = url.searchParams.get("featured") === "true"
    const owner = url.searchParams.get("owner")
    let rows = collections.filter((entry) =>
      mine
        ? entry.namespace === account.namespace
        : entry.visibility === "public"
    )
    if (featured) rows = rows.filter((entry) => entry.featured)
    if (owner) rows = rows.filter((entry) => entry.namespace === owner)
    return json(res, 200, pageOf(rows.map(collectionSummary)))
  }

  const ownerCollectionsMatch = /^\/(?:users|orgs)\/([^/]+)\/collections$/.exec(
    path
  )
  if (ownerCollectionsMatch && req.method === "GET") {
    const namespace = ownerCollectionsMatch[1]
    const rows = collections.filter(
      (entry) => entry.namespace === namespace && entry.visibility === "public"
    )
    return json(res, 200, pageOf(rows.map(collectionSummary)))
  }

  const adminCollectionMatch =
    /^\/admin\/collections\/([^/]+)\/([^/]+)\/feature$/.exec(path)
  if (adminCollectionMatch && req.method === "POST") {
    const [, ns, slug] = adminCollectionMatch
    const collection = collections.find(
      (entry) => entry.namespace === ns && entry.slug === slug
    )
    if (!collection) {
      return json(res, 404, { title: "Not Found", status: 404 })
    }
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      collection.featured = payload.featured === true
      collection.featuredAt = collection.featured
        ? new Date().toISOString()
        : null
      return json(res, 200, collectionDetail(collection, account.namespace))
    })
  }

  if (path === "/admin/collections" && req.method === "GET") {
    return json(res, 200, { data: collections.map(collectionSummary) })
  }

  const advisoryMatch =
    /^\/admin\/extensions\/([^/]+)\/([^/]+)\/advisory$/.exec(path)
  if (advisoryMatch && req.method === "POST") {
    return json(res, 200, {
      namespace: advisoryMatch[1],
      id: advisoryMatch[2],
      version: null,
      notified: 0,
    })
  }

  const verifyMatch = /^\/admin\/users\/([^/]+)\/verify$/.exec(path)
  if (verifyMatch) {
    const namespace = verifyMatch[1]
    const target = users.find((entry) => entry.namespace === namespace)
    if (!target) {
      return json(res, 404, { title: "Not Found", status: 404 })
    }
    if (req.method === "POST") {
      target.verified = true
      for (const entry of [account, otherAccount, promotableAccount]) {
        if (entry.namespace === namespace) entry.verified = true
      }
      return json(res, 200, {
        namespace,
        verified: true,
        verifiedAt: new Date().toISOString(),
      })
    }
    if (req.method === "DELETE") {
      target.verified = false
      for (const entry of [account, otherAccount, promotableAccount]) {
        if (entry.namespace === namespace) entry.verified = false
      }
      return json(res, 200, { namespace, verified: false })
    }
  }

  if (path === "/admin/reviews" && req.method === "GET") {
    const hiddenFilter = url.searchParams.get("hidden")
    let rows = reviews
    if (hiddenFilter === "true") rows = rows.filter((entry) => entry.hidden)
    else if (hiddenFilter === "false")
      rows = rows.filter((entry) => !entry.hidden)
    return json(res, 200, {
      data: rows.map(reviewJson),
      _links: { self: "/v1/admin/reviews", next: null, prev: null },
    })
  }

  const adminReviewMatch = /^\/admin\/reviews\/([^/]+)$/.exec(path)
  if (adminReviewMatch && req.method === "PATCH") {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      const entry = reviews.find(
        (row) => String(row.id) === adminReviewMatch[1]
      )
      if (!entry) return json(res, 404, { title: "Not Found", status: 404 })
      entry.hidden = payload.hidden === true
      return json(res, 200, reviewJson(entry))
    })
  }

  if (path === "/admin/source-reviews" && req.method === "GET") {
    const status = url.searchParams.get("status") ?? "pending"
    const data = []
    if (status === "pending") {
      data.push({
        digest: "c".repeat(64),
        status: "pending",
        note: "",
        reviewedBy: null,
        reviewedAt: null,
        namespace: "kamixfox",
        extensionId: "myextension",
        version: "0.2.0",
        size: 2048,
      })
    }
    for (const [digest, entry] of sourceReviews.entries()) {
      if (entry.status !== status) continue
      data.push({ digest, ...entry })
    }
    return json(res, 200, { data })
  }

  const sourceReviewMatch = /^\/admin\/source-reviews\/([0-9a-f]{64})$/.exec(
    path
  )
  if (sourceReviewMatch && req.method === "POST") {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      const entry = {
        status: payload.status === "flagged" ? "flagged" : "reviewed",
        note: payload.note ?? "",
        reviewedBy: account.namespace,
        reviewedAt: new Date().toISOString(),
        namespace: "kamixfox",
        extensionId: "myextension",
        version: "0.2.0",
      }
      sourceReviews.set(sourceReviewMatch[1], entry)
      return json(res, 200, { digest: sourceReviewMatch[1], ...entry })
    })
  }

  if (path === "/meta") {
    return json(res, 200, {
      name: "Triflare Marketplace",
      tagline: "Extensions for TurboWarp",
      categories: [
        "blocks",
        "ui",
        "input",
        "audio",
        "graphics",
        "data",
        "network",
        "utility",
        "game",
        "other",
      ],
      targets: ["turbowarp", "penguinmod", "mistwarp"],
      tags: [{ tag: "hello", count: 1 }],
      banner,
    })
  }

  // Test-only: the announcement the root loader reads with GET /meta.
  if (path === "/__banner" && req.method === "POST") {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      banner = payload.message
        ? { message: String(payload.message), link: payload.link ?? null }
        : null
      return json(res, 200, { banner })
    })
  }

  // The browser half of a passkey ceremony is stubbed in the journey; these
  // endpoints hand out a challenge and accept whatever assertion comes back.
  if (path === "/auth/mfa/passkeys/options" && req.method === "POST") {
    return json(res, 200, {
      options: {
        challenge: "cmVnaXN0ZXItY2hhbGxlbmdl",
        rp: { id: "127.0.0.1", name: "Triflare Marketplace" },
        user: {
          id: "dXNlci0x",
          name: "kamixfox",
          displayName: "Testing Account",
        },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        timeout: 60_000,
        attestation: "none",
        excludeCredentials: [],
        authenticatorSelection: {
          residentKey: "preferred",
          userVerification: "required",
        },
      },
    })
  }

  if (path === "/auth/mfa/passkeys" && req.method === "POST") {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      return json(res, 201, {
        passkey: {
          id: "7",
          label: payload.label ?? "This device",
          createdAt: new Date().toISOString(),
          lastUsedAt: null,
        },
        backupCodes: ["AAAA-BBBB-CCCC", "DDDD-EEEE-FFFF"],
      })
    })
  }

  if (path === "/stats") {
    return json(res, 200, {
      published: 1,
      authors: 1,
      downloads: 5,
      pending: 1,
    })
  }

  if (path === "/extensions/trending") {
    return json(res, 200, {
      data: [summary],
      _links: { next: null, prev: null },
    })
  }

  if (path === "/extensions" || path === "/search") {
    return json(res, 200, {
      data: [summary, secondSummary],
      _links: { next: null, prev: null },
    })
  }

  if (path === "/me/follows" && req.method === "GET") {
    if (!req.headers.authorization) {
      return json(res, 401, { title: "Unauthorized", status: 401 })
    }
    const data = follows
      .filter((entry) => entry.by === account.namespace)
      .map((entry, index) => {
        if (entry.kind === "extension") {
          const base =
            entry.namespace === "kamixfox" && entry.id === "myextension"
              ? summary
              : entry.namespace === "kamixfox" && entry.id === "secondproject"
                ? secondSummary
                : null
          return {
            id: String(index + 1),
            kind: "extension",
            createdAt: new Date().toISOString(),
            target: {
              namespace: entry.namespace,
              id: entry.id,
              name: base?.name ?? entry.id,
              version: base?.version ?? null,
              description: base?.description ?? "",
            },
          }
        }
        const profile =
          entry.namespace === account.namespace
            ? account
            : entry.namespace === otherAccount.namespace
              ? otherAccount
              : (users.find((row) => row.namespace === entry.namespace) ??
                otherAccount)
        return {
          id: String(index + 1),
          kind: "user",
          createdAt: new Date().toISOString(),
          target: {
            namespace: profile.namespace,
            displayName: profile.displayName,
            kind: profile.kind ?? "user",
            verified: Boolean(profile.verified),
            avatarUrl: profile.avatarUrl ?? null,
          },
        }
      })
    return json(res, 200, { data, _links: { next: null, prev: null } })
  }

  if (path === "/notifications") {
    return json(res, 200, {
      data: [],
      unreadCount: 0,
      _links: { next: null, prev: null },
    })
  }

  if (path === "/auth/device/lookup") {
    return json(res, 200, {
      clientName: "Triflare Extend CLI",
      expiresAt: "2026-10-25T20:10:00.000Z",
      approved: false,
      denied: false,
    })
  }

  if (path === "/auth/device/approve") {
    return json(res, 200, { approved: true, clientName: "Triflare Extend CLI" })
  }

  if (path === "/auth/device/deny") {
    return json(res, 200, { denied: true })
  }

  if (path === "/auth/mfa") {
    return json(res, 200, {
      enabled: passkeys.length > 0,
      passkeys,
      backupCodesRemaining: passkeys.length > 0 ? 8 : 0,
    })
  }

  const passkeyMatch = /^\/auth\/mfa\/passkeys\/(\d+)$/.exec(path)
  if (passkeyMatch && req.method === "PATCH") {
    const target = passkeys.find(
      (passkey) => String(passkey.id) === passkeyMatch[1]
    )
    if (!target) {
      return json(res, 404, { title: "Not Found", status: 404 })
    }
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      target.label = payload.label ?? target.label
      return json(res, 200, target)
    })
  }

  if (path === "/feed.atom") {
    res.writeHead(200, { "content-type": "application/atom+xml" })
    return res.end(
      '<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Triflare Marketplace</title></feed>'
    )
  }

  // The dashboard reads its own queue by account, because a first release has
  // no published address to list it under.
  if (path === "/users/kamixfox/versions" && req.method === "GET") {
    const status = url.searchParams.get("status") ?? "pending"
    const data =
      status === "pending"
        ? [submittedVersion, secondPending]
        : status === "rejected"
          ? [rejectedVersion]
          : []
    return json(res, 200, { data })
  }

  // Switching accounts re-reads the dashboard queue for the account in use.
  if (path === "/users/otheruser/versions" && req.method === "GET") {
    return json(res, 200, { data: [] })
  }

  if (path === "/users" && req.method === "GET") {
    return json(res, 200, {
      data: users,
      _links: { next: null, prev: null },
    })
  }

  if (path === "/users" && req.method === "POST") {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      const namespace = String(payload.namespace ?? "")
      if (users.some((entry) => entry.namespace === namespace)) {
        return json(res, 409, {
          title: "Conflict",
          detail: `@${namespace} already exists.`,
        })
      }
      const created = {
        namespace,
        displayName: payload.displayName ?? namespace,
        kind: "user",
        role: "normal",
        hasPublished: false,
        bio: null,
        avatarUrl: null,
        bannerUrl: null,
        createdAt: new Date().toISOString(),
      }
      // Newest first, the way the registry lists accounts.
      users = [created, ...users]
      return json(res, 201, { token: `test-token-${namespace}`, user: created })
    })
  }

  if (path === "/orgs" && req.method === "GET") {
    return json(res, 200, { data: [], _links: { next: null, prev: null } })
  }

  if (path === "/terms" || path === "/privacy") {
    return json(res, 200, legal[path.slice(1)])
  }

  if (path === "/admin/moderation" && req.method === "GET") {
    return json(res, 200, { held: [], suspended: [] })
  }

  if (/^\/admin\/extensions\/[^/]+\/[^/]+\/hold$/.test(path)) {
    if (req.method === "POST") {
      return readBody(req).then((body) => {
        const payload = body ? JSON.parse(body) : {}
        return json(res, 200, {
          namespace: "kamixfox",
          id: "myextension",
          held: true,
          reason: payload.reason ?? "",
          heldAt: new Date().toISOString(),
          heldBy: "kamixfox",
          until: null,
        })
      })
    }
    return json(res, 200, {
      namespace: "kamixfox",
      id: "myextension",
      held: false,
    })
  }

  if (/^\/admin\/users\/[^/]+\/suspend$/.test(path)) {
    const namespace = decodeURIComponent(path.split("/")[3])
    return json(res, 200, {
      namespace,
      suspended: req.method === "POST",
    })
  }

  if (path === "/admin/terms" || path === "/admin/privacy") {
    if (req.method === "PATCH") {
      return readBody(req).then((body) => {
        const payload = body ? JSON.parse(body) : {}
        const kind = path.endsWith("terms") ? "terms" : "privacy"
        legal[kind] = {
          version: legal[kind].version + 1,
          body: payload.body ?? legal[kind].body,
          updatedAt: new Date().toISOString(),
        }
        // Saving a document from the admin journey must not lock the shared
        // test account out of publishing for every later spec.
        account.termsAcceptedVersion = legal.terms.version
        return json(res, 200, legal[kind])
      })
    }
  }

  if (path === "/admin/config" && req.method === "GET") {
    return json(res, 200, {
      editable: true,
      reason: null,
      configPath: "/srv/config.yaml",
      settings: [
        {
          key: "banner.message",
          label: "Announcement banner",
          help: "Scrolled across the top of every page. Leave empty to hide it.",
          type: "longtext",
          min: null,
          max: 280,
          restartRequired: false,
          value: banner?.message ?? null,
        },
        {
          key: "banner.link",
          label: "Banner link",
          help: "Optional page the banner points to.",
          type: "url",
          min: null,
          max: null,
          restartRequired: false,
          value: banner?.link ?? null,
        },
        {
          key: "publicBaseUrl",
          label: "Public base URL",
          help: "Used to build download and source links.",
          type: "url",
          min: null,
          max: null,
          restartRequired: false,
          value: ORIGIN,
        },
        {
          key: "limits.maxBlobBytes",
          label: "Maximum release size",
          help: null,
          type: "bytes",
          min: 1024,
          max: 536870912,
          restartRequired: false,
          value: 32 * 1024 * 1024,
        },
        {
          key: "limits.maxAccountBlobBytes",
          label: "Maximum stored bytes per account",
          help: null,
          type: "bytes",
          min: 1024,
          max: 2147483648,
          restartRequired: false,
          value: 64 * 1024 * 1024,
        },
        {
          key: "compiler.minify",
          label: "Minify compiled extensions",
          help: null,
          type: "boolean",
          min: null,
          max: null,
          restartRequired: false,
          value: true,
        },
      ],
    })
  }

  // The admin settings save. Only the announcement is modelled here, since
  // that is the setting a browser journey changes and then reads back from
  // GET /meta; the rest are refused like the real allowlist refuses unknown
  // keys.
  if (path === "/admin/config" && req.method === "PUT") {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      const settings = payload.settings ?? {}
      const changes = {}
      const errors = []

      let message = banner?.message ?? null
      let link = banner?.link ?? null

      if ("banner.message" in settings) {
        const text = String(settings["banner.message"] ?? "")
          .replace(/\s+/g, " ")
          .trim()
        if (text.length > 280) {
          errors.push({
            field: "banner.message",
            message: "Must be at most 280 characters.",
          })
        } else {
          message = text || null
          // A link with nothing to open is dropped, as the real config does.
          if (!message) link = null
          changes["banner.message"] = message
        }
      }

      if ("banner.link" in settings) {
        const text = String(settings["banner.link"] ?? "").trim()
        if (text && !/^https?:\/\//i.test(text)) {
          errors.push({
            field: "banner.link",
            message: "Must be an http or https URL.",
          })
        } else {
          link = message ? text || null : null
          changes["banner.link"] = link
        }
      }

      const unknown = Object.keys(settings).filter(
        (key) => key !== "banner.message" && key !== "banner.link"
      )
      if (unknown.length) {
        errors.push(
          ...unknown.map((key) => ({
            field: key,
            message: "This setting cannot be changed from the admin interface.",
          }))
        )
      }

      if (errors.length) {
        return json(res, 422, { errors })
      }

      banner = message ? { message, link } : null

      return json(res, 200, {
        changes,
        restartRequired: [],
      })
    })
  }

  if (path === "/admin/system" && req.method === "GET") {
    return json(res, 200, {
      supervised: true,
      startedAt: "2026-10-20T09:00:00.000Z",
      configPath: "/srv/config.yaml",
      driversRevision: driverCatalog.revision,
      lastReload: null,
    })
  }

  if (path === "/admin/system/reload" && req.method === "POST") {
    return json(res, 200, {
      reloaded: true,
      driversRevision: driverCatalog.revision,
    })
  }

  if (path === "/admin/system/restart" && req.method === "POST") {
    return json(res, 202, { restarting: true })
  }

  if (path === "/admin/mail/outbox" && req.method === "GET") {
    const status = url.searchParams.get("status")
    const rows = outboxEntries.filter(
      (entry) => !status || entry.status === status
    )
    return json(res, 200, {
      data: rows.map(({ message, ...entry }) => entry),
      _links: { self: path, next: null, prev: null },
    })
  }

  const outboxRetryMatch = /^\/admin\/mail\/outbox\/([^/]+)\/retry$/.exec(path)
  if (outboxRetryMatch && req.method === "POST") {
    const entry = outboxEntries.find(
      (candidate) => candidate.id === outboxRetryMatch[1]
    )
    if (!entry) {
      return json(res, 404, { title: "Not Found", status: 404 })
    }
    if (entry.status === "sent") {
      return json(res, 409, {
        title: "Already Sent",
        status: 409,
        detail:
          "This message was delivered; sending it again would duplicate it.",
      })
    }
    const now = new Date().toISOString()
    entry.status = "sent"
    entry.driver = "file"
    entry.attempts += 1
    entry.lastError = null
    entry.sentAt = now
    entry.updatedAt = now
    return json(res, 200, {
      ...entry,
      result: { file: "/srv/data/mail/mock.eml" },
    })
  }

  const outboxMatch = /^\/admin\/mail\/outbox\/([^/]+)$/.exec(path)
  if (outboxMatch && req.method === "GET") {
    const entry = outboxEntries.find(
      (candidate) => candidate.id === outboxMatch[1]
    )
    return entry
      ? json(res, 200, entry)
      : json(res, 404, { title: "Not Found", status: 404 })
  }

  if (path === "/admin/drivers" && req.method === "GET") {
    return json(res, 200, structuredClone(driverCatalog))
  }

  const driverKindMatch = /^\/admin\/drivers\/([^/]+)$/.exec(path)
  if (driverKindMatch) {
    const kindId = driverKindMatch[1]
    const entry = driverCatalog.drivers[kindId]
    if (!entry) {
      return json(res, 404, { title: "Not Found", status: 404 })
    }
    if (req.method === "PUT") {
      return readBody(req).then((body) => {
        const payload = body ? JSON.parse(body) : {}
        const incoming = Array.isArray(payload.instances)
          ? payload.instances
          : []
        entry.instances = incoming.map((instance, index) => {
          const candidate = entry.available.find(
            (driver) => driver.driver === instance.driver
          )
          const options = {}
          for (const option of candidate?.options ?? []) {
            const value = instance.options?.[option.key]
            if (value === undefined) continue
            options[option.key] = option.secret ? { set: true } : value
          }
          return {
            id:
              instance.id ??
              (index === 0
                ? instance.driver
                : `${instance.driver}-${index + 1}`),
            driver: instance.driver,
            label: candidate?.label ?? instance.driver,
            capabilities: candidate?.capabilities ?? {},
            requirements: candidate?.requirements ?? {},
            options,
            state: "active",
          }
        })
        driverCatalog.revision[kindId] =
          (driverCatalog.revision[kindId] ?? 0) + 1
        return json(res, 200, {
          kind: kindId,
          applied: "live",
          revision: driverCatalog.revision[kindId],
          instances: entry.instances,
        })
      })
    }
  }

  const quotaMatch = /^\/admin\/users\/([^/]+)\/quota$/.exec(path)
  if (quotaMatch) {
    const namespace = quotaMatch[1]
    const current = quotas.get(namespace) ?? {
      blobBytes: 0,
      maxBlobBytes: null,
    }

    if (req.method === "PATCH") {
      return readBody(req).then((body) => {
        const payload = body ? JSON.parse(body) : {}
        const next = {
          blobBytes: current.blobBytes,
          maxBlobBytes: payload.maxBlobBytes ?? null,
        }
        quotas.set(namespace, next)
        return json(res, 200, { namespace, ...next })
      })
    }

    return json(res, 200, { namespace, ...current })
  }

  const userFollowMatch = /^\/users\/([^/]+)\/(follow|followers)$/.exec(path)
  if (userFollowMatch) {
    const [, namespace, action] = userFollowMatch
    if (action === "followers" && req.method === "GET") {
      return json(res, 200, {
        followers: followerCount("user", namespace),
      })
    }
    if (
      action === "follow" &&
      (req.method === "POST" || req.method === "DELETE")
    ) {
      return updateFollow(req, res, "user", namespace)
    }
  }

  const userMatch = /^\/users\/([^/]+)$/.exec(path)
  if (userMatch) {
    const namespace = userMatch[1]
    const index = users.findIndex((entry) => entry.namespace === namespace)

    // Deleting an account that is already gone is not an error: the registry
    // ends up without it either way.
    if (req.method === "DELETE") {
      users = users.filter((entry) => entry.namespace !== namespace)
      res.writeHead(204)
      return res.end()
    }

    if (req.method === "PATCH") {
      if (index === -1) {
        return json(res, 404, { title: "Not Found", status: 404 })
      }
      if (refuseStaleWrite(req, res, namespace)) return
      return readBody(req).then((body) => {
        const payload = body ? JSON.parse(body) : {}
        if (typeof payload.namespace === "string") {
          const nextNamespace = payload.namespace
          if (
            nextNamespace === namespace ||
            users.some((entry) => entry.namespace === nextNamespace)
          ) {
            return json(res, 409, {
              title: "Conflict",
              status: 409,
              detail: "That namespace is already taken.",
            })
          }
          const previous = users[index]
          const renamed = {
            ...previous,
            namespace: nextNamespace,
            displayName: nextNamespace,
            bio: "",
            website: null,
            github: null,
            avatarUrl: null,
            bannerUrl: null,
            hasPublished: false,
          }
          users = users.map((entry, at) => (at === index ? renamed : entry))
          revisions.set(nextNamespace, 1)
          if (previous.namespace === account.namespace) {
            Object.assign(account, renamed)
          }
          if (previous.namespace === otherAccount.namespace) {
            Object.assign(otherAccount, renamed)
          }
          return accountJson(res, nextNamespace, renamed)
        }
        const next = { ...users[index], ...profileEdits(payload) }
        users = users.map((entry, at) => (at === index ? next : entry))
        revisions.set(namespace, (revisions.get(namespace) ?? 1) + 1)
        return accountJson(res, namespace, next)
      })
    }

    const profile = (base) => ({
      ...base,
      ...followState(req, "user", base.namespace),
    })
    if (namespace === "kamixfox") {
      return accountJson(res, namespace, profile(account))
    }
    if (namespace === "otheruser") {
      return accountJson(res, namespace, profile(otherAccount))
    }
    if (index !== -1) {
      return accountJson(res, namespace, profile(users[index]))
    }
    return accountJson(res, namespace, profile(otherAccount))
  }

  if (/^\/users\/[^/]+\/webhooks$/.test(path)) {
    return json(res, 200, { data: [], _links: { next: null, prev: null } })
  }

  if (path === "/tokens" && req.method === "GET") {
    return json(res, 200, { data: [], _links: { next: null, prev: null } })
  }

  if (path === "/tokens" && req.method === "POST") {
    return readBody(req).then((body) => {
      const payload = body ? JSON.parse(body) : {}
      return json(res, 201, {
        id: randomUUID(),
        name: payload.name ?? "Token",
        scopes: payload.scopes ?? ["publish"],
        token: "triflare_test_secret_value",
        createdAt: new Date().toISOString(),
        expiresAt: null,
        lastUsedAt: null,
      })
    })
  }

  const extensionMatch = /^\/@([^/]+)\/([^/]+)$/.exec(path)
  if (extensionMatch) {
    const [, namespace, id] = extensionMatch
    if (namespace === "kamixfox" && id === "unsandboxed") {
      return json(res, 200, {
        ...detail,
        id: "unsandboxed",
        name: "Unsandboxed",
        isUnsandboxed: true,
        ...followState(req, "extension", namespace, id),
      })
    }
    if (namespace === "kamixfox" && id === "myextension") {
      return json(res, 200, {
        ...detail,
        ...followState(req, "extension", namespace, id),
      })
    }
  }

  const extensionSub = /^\/@([^/]+)\/([^/]+)\/([^/]+)(.*)$/.exec(path)
  if (extensionSub) {
    const [, namespace, id, section, rest] = extensionSub
    if (namespace === "kamixfox") {
      if (section === "analytics") {
        if (req.method === "PUT") {
          return readBody(req).then((body) => {
            const payload = body ? JSON.parse(body) : {}
            analyticsEnabled = payload.enabled !== false
            return json(res, 200, { namespace, id, enabled: analyticsEnabled })
          })
        }
        if (req.method === "GET") {
          const days = Number(url.searchParams.get("days")) || 30
          const rows = analyticsSeries(days)
          return json(res, 200, {
            namespace,
            id,
            enabled: analyticsEnabled,
            range: analyticsRange(days),
            totals: analyticsTotals(rows),
            daily: rows,
            surfaces: [
              { surface: "explore", impressions: 9, distinctImpressions: 4 },
              { surface: "search", impressions: 6, distinctImpressions: 3 },
            ],
            versions: [
              {
                version: "0.2.0",
                views: 18,
                distinctViews: 9,
                impressions: 11,
                downloads: 4,
              },
            ],
          })
        }
      }
      if (
        section === "follow" &&
        (req.method === "POST" || req.method === "DELETE")
      ) {
        return updateFollow(req, res, "extension", namespace, id)
      }
      if (section === "followers" && req.method === "GET") {
        return json(res, 200, {
          followers: followerCount("extension", namespace, id),
        })
      }
      if (section === "reviews") {
        if (rest === "/mine") {
          if (!req.headers.authorization) {
            return json(res, 401, { title: "Unauthorized", status: 401 })
          }
          const mine = reviews.find(
            (entry) => entry.author === account.namespace
          )
          if (req.method === "DELETE") {
            reviews = reviews.filter(
              (entry) => entry.author !== account.namespace
            )
            res.writeHead(204)
            return res.end()
          }
          return readBody(req).then((body) => {
            const payload = body ? JSON.parse(body) : {}
            if (!mine)
              return json(res, 404, { title: "Not Found", status: 404 })
            if (
              Number.isInteger(payload.rating) &&
              payload.rating >= 1 &&
              payload.rating <= 5
            ) {
              mine.rating = payload.rating
            }
            if (typeof payload.body === "string") mine.body = payload.body
            mine.updatedAt = new Date().toISOString()
            return json(res, 200, reviewJson(mine))
          })
        }
        if (req.method === "POST") {
          if (!req.headers.authorization) {
            return json(res, 401, { title: "Unauthorized", status: 401 })
          }
          return readBody(req).then((body) => {
            const payload = body ? JSON.parse(body) : {}
            const rating = payload.rating
            if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
              return json(res, 422, { title: "Validation Error", status: 422 })
            }
            let entry = reviews.find((row) => row.author === account.namespace)
            let created = false
            if (!entry) {
              entry = {
                id: nextReviewId++,
                author: account.namespace,
                rating,
                body: typeof payload.body === "string" ? payload.body : "",
                hidden: false,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              }
              reviews.push(entry)
              created = true
            } else {
              entry.rating = rating
              if (typeof payload.body === "string") entry.body = payload.body
              entry.updatedAt = new Date().toISOString()
            }
            return json(res, created ? 201 : 200, reviewJson(entry))
          })
        }
        const visible = reviews.filter((entry) => !entry.hidden)
        const mine = reviews.find((entry) => entry.author === account.namespace)
        return json(res, 200, {
          extension: { namespace, id },
          summary: reviewSummary(),
          viewerReview:
            req.headers.authorization && mine ? reviewJson(mine) : null,
          data: visible.map(reviewJson),
          _links: { self: path, next: null, prev: null },
        })
      }
      if (section === "tags") {
        return json(res, 200, {})
      }
      if (section === "owners") {
        if (rest === "/pending") {
          return json(res, 200, { data: [] })
        }
        return json(res, 200, owners)
      }
      if (section === "versions") {
        if (req.method === "POST") {
          // The registry takes the gzipped project itself and refuses anything
          // else, so a publish that arrived wrapped or empty has to fail here
          // the way it fails there.
          const contentType = String(req.headers["content-type"] ?? "")
          if (!contentType.includes("gzip")) {
            return json(res, 415, {
              title: "Unsupported Media Type",
              detail: "Publish a gzip tarball (application/gzip).",
            })
          }
          if (id === "already-pending") {
            return readBody(req).then(() =>
              json(res, 403, {
                detail: "The owner already has a version awaiting review.",
              })
            )
          }
          return readBody(req).then((body) => {
            if (!body.length) {
              return json(res, 415, {
                title: "Unsupported Media Type",
                detail: "The tarball body was empty.",
              })
            }
            return json(res, 201, {
              namespace,
              id,
              version: "0.4.0",
              status: "pending",
              ownerNamespace: namespace,
              name: detail.name,
              license: detail.license,
              description: detail.description,
              createdAt: new Date().toISOString(),
              downloads: 0,
              _links: {
                source: `${ORIGIN}/v1/@${namespace}/${id}/versions/0.4.0/source`,
              },
            })
          })
        }

        const diffMatch = /^\/([^/]+)\/diff\/([^/]+)$/.exec(rest)
        if (diffMatch && req.method === "GET") {
          const [, from, to] = diffMatch
          return json(res, 200, {
            from,
            to,
            tooLarge: false,
            files: [
              {
                path: "src/index.js",
                status: "modified",
                additions: 1,
                deletions: 1,
                hunks: [
                  {
                    header: "@@ -1,1 +1,1 @@",
                    lines: [
                      { type: "del", text: "// old", oldLine: 1 },
                      { type: "add", text: "// new", newLine: 1 },
                    ],
                  },
                ],
              },
            ],
          })
        }
        if (/^\/[^/]+\/source\/files$/.test(rest) && req.method === "GET") {
          return json(res, 200, {
            digest: "c".repeat(64),
            publicSource: true,
            review: null,
            files: mockSourceFiles.map(
              ({ path: filePath, size, sha256, binary }) => ({
                path: filePath,
                size,
                sha256,
                binary,
              })
            ),
          })
        }
        if (/^\/[^/]+\/source\/file$/.test(rest) && req.method === "GET") {
          const requested = url.searchParams.get("path")
          const filePath =
            requested === "src/index.js" ? "src/index.js" : "extend.yaml"
          return json(res, 200, {
            digest: "c".repeat(64),
            review: null,
            path: filePath,
            size: 120,
            sha256: "a".repeat(64),
            binary: false,
            text:
              filePath === "src/index.js"
                ? "// source\nexport const blocks = {}\n"
                : "name: mock\n",
            truncated: false,
          })
        }
        const match = /^\/([^/]+)\/(source|download)$/.exec(rest)
        if (match) {
          const [, version, kind] = match
          if (kind === "source" && archives[version]) {
            res.writeHead(200, { "content-type": "application/gzip" })
            return res.end(archives[version])
          }
          if (kind === "download" && builds[version]) {
            res.writeHead(200, { "content-type": "application/javascript" })
            return res.end(builds[version])
          }
        }
        const status = url.searchParams.get("status")
        // Reading by status is how an owner looks at their own queue, so the
        // registry asks for a credential for it and refuses an address the
        // caller does not hold.
        if (
          status &&
          (!req.headers.authorization || namespace !== "kamixfox")
        ) {
          return json(res, 403, {
            detail: "Only an owner or an admin can filter by status.",
          })
        }
        if (id === "newproject") {
          return json(res, 200, {
            data: status === "pending" ? [submittedVersion] : [],
            _links: { next: null, prev: null },
          })
        }
        if (id === "changes-requested") {
          return json(res, 200, {
            data: status === "rejected" ? [rejectedVersion] : [],
            _links: { next: null, prev: null },
          })
        }
        if (id === "secondproject") {
          return json(res, 200, {
            data: status
              ? status === "pending"
                ? [secondPending]
                : []
              : [secondPublished],
            _links: { next: null, prev: null },
          })
        }
        if (status === "pending" || status === "rejected") {
          // The manage page lists the releases only an owner can see, so they
          // stay out of the published table.
          return json(res, 200, {
            data: [],
            _links: { next: null, prev: null },
          })
        }
        return json(res, 200, {
          data: versions,
          _links: { next: null, prev: null },
        })
      }
      if (section === "transfers") {
        return json(res, 200, { data: [], _links: { next: null, prev: null } })
      }
      if (section === "webhooks") {
        return json(res, 200, { data: [], _links: { next: null, prev: null } })
      }
    }
  }

  if (path === "/versions") {
    return json(res, 200, {
      data: [pendingVersion],
      _links: { next: null, prev: null },
    })
  }

  if (path.startsWith("/badge/")) {
    res.writeHead(200, { "content-type": "image/svg+xml" })
    return res.end(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>'
    )
  }

  return json(res, 404, { title: "Not Found", status: 404 })
}

createServer((req, res) => {
  Promise.resolve(handle(req, res)).catch((error) => {
    console.error(error)
    json(res, 500, { title: "Mock API failure", detail: String(error) })
  })
}).listen(PORT, "127.0.0.1", () => {
  console.log(`mock registry on ${ORIGIN}`)
})
