const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.join(__dirname, "data");
const DB_PATH = path.join(DATA_DIR, "crm.sqlite");
const PUBLIC_DIR = path.join(__dirname, "public");
const MAX_BODY_BYTES = 64 * 1024;

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    company TEXT NOT NULL,
    contact TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    stage TEXT NOT NULL DEFAULT 'Lead'
      CHECK (stage IN ('Lead', 'Qualified', 'Negotiation', 'Customer')),
    value REAL NOT NULL DEFAULT 0 CHECK (value >= 0),
    owner TEXT NOT NULL DEFAULT 'You',
    last_contact TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_customers_company ON customers(company);
  CREATE INDEX IF NOT EXISTS idx_customers_stage ON customers(stage);
`);

const existingCount = db.prepare("SELECT COUNT(*) AS count FROM customers").get().count;
if (existingCount === 0) {
  const insert = db.prepare(`
    INSERT INTO customers (company, contact, email, phone, stage, value, owner, last_contact, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const examples = [
    ["Acme Studio", "Olivia Rhye", "olivia@acmestudio.com", "+1 (555) 019-2834", "Customer", 12400, "Alex Morgan", "2026-12-18", "Annual plan renewal in January."],
    ["Brightlane", "Phoenix Baker", "phoenix@brightlane.io", "+1 (555) 013-8872", "Negotiation", 8600, "Jamie Lee", "2026-12-17", "Reviewing the updated proposal."],
    ["Circooles", "Lana Steiner", "lana@circooles.com", "+1 (555) 017-2931", "Qualified", 5200, "Alex Morgan", "2026-12-15", "Interested in the team plan."],
    ["Command+R", "Demi Wilkinson", "demi@commandr.co", "+1 (555) 012-4001", "Lead", 3200, "Taylor Kim", "2026-12-12", "Intro call booked for next week."],
    ["Catalog", "Candice Wu", "candice@catalog.app", "+1 (555) 018-1934", "Customer", 15800, "Jamie Lee", "2026-12-10", "Expanding to a second department."],
    ["Layers", "Natali Craig", "natali@layers.design", "+1 (555) 014-5152", "Qualified", 4100, "Taylor Kim", "2026-12-08", "Asked for onboarding details."]
  ];
  for (const row of examples) insert.run(...row);
}

const columns = "id, company, contact, email, phone, stage, value, owner, last_contact AS lastContact, notes";
const stages = new Set(["Lead", "Qualified", "Negotiation", "Customer"]);

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Request body is too large"), { status: 413 }));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(Object.assign(new Error("Request body must be valid JSON"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function validateCustomer(input) {
  const customer = {
    company: typeof input.company === "string" ? input.company.trim() : "",
    contact: typeof input.contact === "string" ? input.contact.trim() : "",
    email: typeof input.email === "string" ? input.email.trim() : "",
    phone: typeof input.phone === "string" ? input.phone.trim() : "",
    stage: typeof input.stage === "string" ? input.stage : "",
    value: Number(input.value),
    owner: typeof input.owner === "string" ? input.owner.trim() : "",
    lastContact: typeof input.lastContact === "string" ? input.lastContact.trim() : "",
    notes: typeof input.notes === "string" ? input.notes.trim() : ""
  };
  const errors = {};
  if (!customer.company || customer.company.length > 120) errors.company = "Enter a company name (up to 120 characters).";
  if (!customer.contact || customer.contact.length > 120) errors.contact = "Enter a contact name (up to 120 characters).";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email) || customer.email.length > 254) errors.email = "Enter a valid email address.";
  if (customer.phone.length > 40) errors.phone = "Phone must be 40 characters or fewer.";
  if (!stages.has(customer.stage)) errors.stage = "Choose a valid pipeline stage.";
  if (!Number.isFinite(customer.value) || customer.value < 0 || customer.value > 1000000000) errors.value = "Enter a deal value between 0 and 1,000,000,000.";
  if (!customer.owner || customer.owner.length > 100) errors.owner = "Enter an owner (up to 100 characters).";
  if (customer.lastContact && !/^\d{4}-\d{2}-\d{2}$/.test(customer.lastContact)) errors.lastContact = "Use a valid date.";
  if (customer.notes.length > 2000) errors.notes = "Notes must be 2,000 characters or fewer.";
  return { customer, errors };
}

function serveStatic(req, res, pathname) {
  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.resolve(PUBLIC_DIR, `.${requestedPath}`);
  if (!filePath.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(error.code === "ENOENT" ? 404 : 500);
      res.end(error.code === "ENOENT" ? "Not found" : "Unable to load file");
      return;
    }
    const type = filePath.endsWith(".css") ? "text/css; charset=utf-8"
      : filePath.endsWith(".js") ? "text/javascript; charset=utf-8"
        : filePath.endsWith(".svg") ? "image/svg+xml"
          : "text/html; charset=utf-8";
    res.writeHead(200, {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'"
    });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = url.pathname;
  try {
    if (pathname === "/api/customers" && req.method === "GET") {
      const search = (url.searchParams.get("q") || "").trim();
      const stage = url.searchParams.get("stage") || "";
      const where = [];
      const params = [];
      if (search) {
        where.push("(company LIKE ? COLLATE NOCASE OR contact LIKE ? COLLATE NOCASE OR email LIKE ? COLLATE NOCASE)");
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      }
      if (stage && stages.has(stage)) {
        where.push("stage = ?");
        params.push(stage);
      }
      const sql = `SELECT ${columns} FROM customers ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC`;
      return sendJson(res, 200, db.prepare(sql).all(...params));
    }

    if (pathname === "/api/dashboard" && req.method === "GET") {
      const totals = db.prepare(`
        SELECT COUNT(*) AS customers,
          COALESCE(SUM(value), 0) AS pipeline,
          COALESCE(SUM(CASE WHEN stage = 'Lead' THEN 1 ELSE 0 END), 0) AS leads,
          COALESCE(SUM(CASE WHEN stage = 'Customer' THEN 1 ELSE 0 END), 0) AS won
        FROM customers
      `).get();
      const stageBreakdown = db.prepare(`
        SELECT stage, COUNT(*) AS count, COALESCE(SUM(value), 0) AS value
        FROM customers GROUP BY stage
      `).all();
      return sendJson(res, 200, { ...totals, stages: stageBreakdown });
    }

    if (pathname === "/api/customers" && req.method === "POST") {
      const { customer, errors } = validateCustomer(await readBody(req));
      if (Object.keys(errors).length) return sendJson(res, 400, { errors });
      const result = db.prepare(`
        INSERT INTO customers (company, contact, email, phone, stage, value, owner, last_contact, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(customer.company, customer.contact, customer.email, customer.phone, customer.stage,
        customer.value, customer.owner, customer.lastContact, customer.notes);
      return sendJson(res, 201, db.prepare(`SELECT ${columns} FROM customers WHERE id = ?`).get(Number(result.lastInsertRowid)));
    }

    const customerMatch = pathname.match(/^\/api\/customers\/(\d+)$/);
    if (customerMatch && req.method === "PUT") {
      const { customer, errors } = validateCustomer(await readBody(req));
      if (Object.keys(errors).length) return sendJson(res, 400, { errors });
      const result = db.prepare(`
        UPDATE customers SET company = ?, contact = ?, email = ?, phone = ?, stage = ?,
          value = ?, owner = ?, last_contact = ?, notes = ? WHERE id = ?
      `).run(customer.company, customer.contact, customer.email, customer.phone, customer.stage,
        customer.value, customer.owner, customer.lastContact, customer.notes, Number(customerMatch[1]));
      if (!result.changes) return sendJson(res, 404, { error: "Customer not found." });
      return sendJson(res, 200, db.prepare(`SELECT ${columns} FROM customers WHERE id = ?`).get(Number(customerMatch[1])));
    }

    if (customerMatch && req.method === "DELETE") {
      const result = db.prepare("DELETE FROM customers WHERE id = ?").run(Number(customerMatch[1]));
      if (!result.changes) return sendJson(res, 404, { error: "Customer not found." });
      return sendJson(res, 200, { success: true });
    }

    if (pathname.startsWith("/api/")) return sendJson(res, 404, { error: "API endpoint not found." });
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" });
      return res.end("Method not allowed");
    }
    return serveStatic(req, res, pathname);
  } catch (error) {
    if (res.headersSent || res.destroyed) return;
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    return sendJson(res, status, { error: status >= 500 ? "An unexpected server error occurred." : error.message });
  }
});

server.listen(PORT, () => {
  console.log(`Northstar CRM is running at http://localhost:${PORT}`);
});

function close() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on("SIGINT", close);
process.on("SIGTERM", close);
