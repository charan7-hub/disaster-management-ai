import { useState } from 'react';
import {
  Activity,
  ArrowRight,
  CloudRain,
  Compass,
  Database,
  Layers,
  Lock,
  PackageCheck,
  ShieldAlert,
  Truck,
} from 'lucide-react';

interface LandingPageProps {
  onOpenAuth: (mode?: 'login' | 'register') => void;
}

const AGENTS = [
  {
    number: '01',
    title: 'Weather & Disaster Intelligence',
    detail:
      'Queries live Open-Meteo conditions and 24-hour hourly forecasts, classifies flood, cyclone, rainfall, and heat thresholds, and evaluates hazard radius exposure without inventing official alerts.',
    icon: CloudRain,
  },
  {
    number: '02',
    title: 'Demand & Needs Assessment',
    detail:
      'Applies deterministic per-capita formulas for food packets, potable water, blankets, medicines, and first-aid kits, paired with structured Gemini explanations of area priorities.',
    icon: Activity,
  },
  {
    number: '03',
    title: 'Inventory & Warehouse Coordination',
    detail:
      'Ranks operational depots by proximity and stock fulfillment, flags critical shortages below minimum thresholds, and reserves supplies inside atomic database transactions.',
    icon: PackageCheck,
  },
  {
    number: '04',
    title: 'Fleet & Route Optimisation',
    detail:
      'Evaluates available vehicle capacities and GPS coordinates, computes OSRM road routes and alternatives, and scores weather and hazard exposure while disclosing missing live traffic feeds.',
    icon: Compass,
  },
  {
    number: '05',
    title: 'Central Logistics Orchestrator',
    detail:
      'Coordinates all four specialist agents for incoming emergency requests, logs every execution step to the database, and proposes relief orders awaiting human coordinator approval.',
    icon: Layers,
  },
];

export function LandingPage({ onOpenAuth }: LandingPageProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a href="#top" className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            RESQNET AI
          </a>

          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex">
            <a href="#capabilities" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#agents" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Multi-Agent Engine
            </a>
            <a href="#workflow" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Order Workflow
            </a>
            <a href="#architecture" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Architecture
            </a>
          </nav>

          <button
            type="button"
            onClick={() => onOpenAuth('login')}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Open Command Center
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </header>

      <main id="top">
        {/* Hero Split */}
        <section className="border-b border-slate-200 bg-white">
          <div className="mx-auto grid max-w-7xl items-stretch gap-10 px-6 py-16 lg:grid-cols-12 lg:py-20">
            <div className="flex flex-col justify-center space-y-6 lg:col-span-6">
              <p className="text-xs font-semibold tracking-wider text-sky-700 uppercase">
                Autonomous Emergency Logistics Platform
              </p>
              <h1 className="font-display max-w-xl text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl text-balance">
                Every Supply. Every Route. Every Life Matters.
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-slate-600">
                RESQNET AI coordinates real-time Open-Meteo weather telemetry, TiDB transactional warehouse stock,
                OpenStreetMap situational awareness, OSRM road routing, and five specialised Gemini agents under strict
                human-in-the-loop dispatch approval.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-5 py-3 text-sm font-semibold text-white hover:bg-sky-800 transition-colors whitespace-nowrap shrink-0"
                >
                  Launch Flood Demo &amp; Sign Up
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  Coordinator Sign In
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-4 text-xs text-slate-500">
                <span>TiDB Cloud + Prisma MySQL</span>
                <span aria-hidden="true">·</span>
                <span>OpenStreetMap &amp; OSRM</span>
                <span aria-hidden="true">·</span>
                <span>Open-Meteo Weather</span>
                <span aria-hidden="true">·</span>
                <span>Human-Approved Dispatch</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[320px] overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                {!heroImgFailed ? (
                  <img
                    src="/src/assets/images/hero_relief_hub_1796891731019.jpg"
                    alt="Emergency relief logistics coordination hub and supply fleet"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full min-h-[320px] flex-col items-center justify-center bg-slate-100 p-8 text-center">
                    <ShieldAlert className="mb-3 h-10 w-10 text-sky-700" />
                    <p className="font-display text-lg font-semibold text-slate-900">
                      RESQNET AI Command &amp; Logistics Hub
                    </p>
                    <p className="mt-1 max-w-sm text-sm text-slate-600">
                      Real-time disaster monitoring, warehouse stock reservation, and OSRM route optimization.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Core Operational Pillars */}
        <section id="capabilities" className="mx-auto max-w-7xl px-6 py-16">
          <div className="max-w-2xl space-y-2">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Operational Capabilities Built for Crisis Logistics
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">
              Every module is backed by server-side validation, database transactions, and transparent external telemetry.
            </p>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: ShieldAlert,
                accent: 'text-red-600',
                title: 'Disaster & Area Tracking',
                desc: 'Register flood, cyclone, rainfall, or heat emergencies with hazard radii and prioritised village populations.',
              },
              {
                icon: PackageCheck,
                accent: 'text-sky-700',
                title: 'Zero-Oversell Inventory',
                desc: 'Atomic database transactions guarantee stock quantities never turn negative during concurrent reservations.',
              },
              {
                icon: Truck,
                accent: 'text-amber-700',
                title: 'Fleet & GPS Telemetry',
                desc: 'Track capacity, driver status, browser geolocation updates with consent, and labeled demo vehicle simulation.',
              },
              {
                icon: Lock,
                accent: 'text-slate-900',
                title: 'Role-Based Safeguards',
                desc: 'Server-verified roles across Administrators, Coordinators, Warehouse Managers, Fleet Managers, and Field Operators.',
              },
            ].map((cap) => {
              const Icon = cap.icon;
              return (
                <div
                  key={cap.title}
                  className="rounded-xl border border-slate-200 bg-white p-6"
                >
                  <Icon className={`h-5 w-5 ${cap.accent}`} />
                  <h3 className="mt-4 font-display text-base font-semibold text-slate-900">{cap.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{cap.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Five Specialised AI Agents */}
        <section id="agents" className="border-y border-slate-200 bg-white py-16">
          <div className="mx-auto max-w-7xl px-6">
            <div className="max-w-2xl space-y-2">
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                Five Specialised AI Agents
              </h2>
              <p className="text-sm leading-relaxed text-slate-600">
                Deterministic engineering math paired with structured Gemini reasoning—every execution step, latency, and
                error is persisted in the database.
              </p>
            </div>

            <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {AGENTS.map((agent) => {
                const Icon = agent.icon;
                return (
                  <div
                    key={agent.number}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-6"
                  >
                    <div>
                      <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                        <span className="font-mono">{agent.number}</span>
                        <Icon className="h-4 w-4 text-sky-700" />
                      </div>
                      <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                        {agent.number}. {agent.title}
                      </h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-600">{agent.detail}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Relief Order State Workflow */}
        <section id="workflow" className="mx-auto max-w-7xl px-6 py-16">
          <div className="max-w-2xl space-y-2">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Controlled Relief Order Workflow
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">
              No supply is reserved and no vehicle is dispatched without explicit human coordinator approval.
            </p>
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[
              { step: '1. Request & Analysis', body: 'Field request enters queue; Agents 1–4 assess weather, demand, stock, and OSRM routes.' },
              { step: '2. Proposed Order', body: 'Orchestrator produces a proposed relief order in Awaiting Approval status.' },
              { step: '3. Human Approval', body: 'Disaster Coordinator reviews shortages and route risk, then approves or cancels.' },
              { step: '4. Stock & Vehicle', body: 'Database transaction reserves stock safely and assigns an available vehicle.' },
              { step: '5. Transit & Delivery', body: 'Fleet tracks transit progress on OpenStreetMap until delivery completion.' },
            ].map((item) => (
              <div key={item.step} className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="font-display text-sm font-semibold text-slate-900">{item.step}</p>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">{item.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Architecture Stack */}
        <section id="architecture" className="border-t border-slate-200 bg-white py-14">
          <div className="mx-auto max-w-7xl px-6">
            <div className="grid gap-6 md:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6">
                <Database className="h-5 w-5 text-sky-700" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                  TiDB Cloud Starter + Prisma
                </h3>
                <p className="mt-1.5 text-sm text-slate-600">
                  14 relational tables using MySQL-compatible Prisma schemas, foreign keys, indexes, and transactional
                  inventory locks.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6">
                <Compass className="h-5 w-5 text-sky-700" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                  OpenStreetMap &amp; OSRM
                </h3>
                <p className="mt-1.5 text-sm text-slate-600">
                  Interactive Leaflet layers with configurable tile endpoints, OSRM alternative paths, and explicit
                  Haversine fallback flags when routing is unreachable.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6">
                <CloudRain className="h-5 w-5 text-sky-700" />
                <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
                  Open-Meteo Live Weather
                </h3>
                <p className="mt-1.5 text-sm text-slate-600">
                  Zero-key real meteorological observations and hourly forecasts with configurable severity thresholds and
                  stale-data timestamps.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-slate-50 py-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 text-xs text-slate-500">
          <span>RESQNET AI · Autonomous Emergency Response &amp; Supply Chain Logistics</span>
          <span>Map data &copy; OpenStreetMap contributors · Weather via Open-Meteo</span>
        </div>
      </footer>
    </div>
  );
}
