# Northstar CRM

A lightweight customer and sales pipeline manager. The browser app uses a built-in Node.js HTTP server and a local SQLite database; it has no third-party runtime dependencies.

## Run locally

Requires Node.js 22.5 or later.

```powershell
npm start
```

Open [http://localhost:3000](http://localhost:3000). Set the `PORT` environment variable to use a different port. The SQLite database is created at `data/crm.sqlite` on first run and seeded with sample records when empty.

## Included features

- Customer records with company/contact details, owner, notes, pipeline stage, and deal value
- Create, edit, delete, search, and stage-filter customer records
- Pipeline overview and dashboard metrics backed by SQLite queries
- CSV export of the currently displayed customer list
- Responsive layout for desktop and mobile

## API

- `GET /api/customers?q=search&stage=Lead` — list and filter records
- `POST /api/customers` — create a record
- `PUT /api/customers/:id` — update a record
- `DELETE /api/customers/:id` — delete a record
- `GET /api/dashboard` — dashboard totals and pipeline breakdown
