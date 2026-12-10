# RESQNET AI

**Every Supply. Every Route. Every Life Matters.**

RESQNET AI is an AI-powered Autonomous Emergency Response and Supply Chain Logistics platform built with React, TypeScript, Tailwind CSS, Node.js/Express, TiDB Cloud Starter (MySQL-compatible Prisma ORM), Google Gemini structured JSON agents, Open-Meteo live weather intelligence, OpenStreetMap + Leaflet, and OSRM route optimisation.

## Architecture Overview

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide React, Leaflet + React Leaflet (`© OpenStreetMap contributors`)
- **Backend**: Modular Express server (`server/app.ts`) supporting both local/container execution (`server.ts`) and Vercel serverless deployment (`api/index.ts`)
- **Database**: TiDB Cloud Starter via Prisma (`provider = "mysql"` in `prisma/schema.prisma`) with 14 relational tables, transactional inventory reservations, and automatic local atomic fallback store when `DATABASE_URL` is not yet configured
- **Five Specialised AI Agents**:
  1. **Weather & Disaster Intelligence Agent**: Fetches Open-Meteo current observations and 12h forecasts, separates observed vs forecast data, classifies risk (`LOW`, `MODERATE`, `HIGH`, `CRITICAL`), and generates structured risk assessments via Gemini.
  2. **Demand & Needs Assessment Agent**: Computes deterministic 48-hour supply requirements (Food Packets, Drinking Water, Blankets, Medicines, First-Aid Kits) and explains area prioritisation.
  3. **Inventory & Warehouse Agent**: Ranks operational warehouses by proximity and fulfillment, detects critical shortages, and reserves stock inside atomic transactions.
  4. **Fleet & Route Optimisation Agent**: Evaluates available vehicles, calls OSRM (`alternatives=true`), computes deterministic risk scores, and falls back transparently to Haversine estimates (`isEstimated: true`) when OSRM is unavailable while disclosing missing live traffic/road-closure telemetry.
  5. **Central Logistics Orchestrator**: Coordinates Agents 1–4 for incoming emergency requests, logs every execution step in `agent_executions`, and creates proposed relief orders in `AWAITING_APPROVAL` status—enforcing human coordinator approval before inventory reservation or vehicle dispatch.

## Environment Variables

Configure these variables in `.env` (for local development) or in your deployment platform's Secrets panel (see `.env.example`):

```env
GEMINI_API_KEY=
DATABASE_URL=
AUTH_SECRET=
AUTH_URL=http://localhost:3000
APP_URL=http://localhost:3000
OSM_TILE_URL=https://tile.openstreetmap.org/{z}/{x}/{y}.png
OSRM_BASE_URL=https://router.project-osrm.org
```

- `DATABASE_URL`: TiDB Cloud Starter MySQL connection string, e.g. `mysql://<user>:<password>@<host>:4000/<db>?sslaccept=strict`
- No API key is required for Open-Meteo or standard OpenStreetMap tiles.

## TiDB Database Setup & Migrations

1. Create a **TiDB Cloud Starter** cluster and obtain your MySQL-compatible `DATABASE_URL`.
2. Generate the Prisma client and apply migrations:
   ```bash
   npm run prisma:generate
   npm run prisma:migrate
   ```
3. Optional CLI seed for the `DEMO DATA` flood-response scenario:
   ```bash
   npm run prisma:seed
   ```
   *(You can also register your initial Administrator account directly in the web UI and check **Load Flood Response Demo Scenario**.)*

## Local Development & Testing

```bash
npm install
npm run lint
npm test
npm run build
```

## Vercel Deployment

1. Push this repository to GitHub and import it into Vercel.
2. Add `GEMINI_API_KEY`, `DATABASE_URL` (TiDB Cloud Starter), `AUTH_SECRET`, and `AUTH_URL` in **Vercel Project Settings → Environment Variables**.
3. `vercel.json` is preconfigured to run `npm run prisma:generate && npm run build` and route `/api/*` to the serverless handler at `api/index.ts`.
