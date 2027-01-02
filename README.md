# Actual Budget Dashboard

> [!IMPORTANT]
> This solution is explicitly **vibe-coded**—designed and built entirely through interactive AI agent pair programming.

A lightweight, single-process dashboard for **Actual Budget**. It features a modern, responsive **React (Vite + TypeScript)** frontend styled with a premium glassmorphic dark theme and a high-performance **Node.js (Express + SQLite3)** backend.

> [!CAUTION]
> **BREAKING CHANGE — JAN 2027 RELEASE (`.env` MIGRATION REQUIRED)**
>
> All legacy investment environment variables (`ACTUAL_RESP_*`, `ACTUAL_RRSP_*`, and `ACTUAL_TFSA_*`) have been **removed** and replaced by a single JSON variable: **`ACTUAL_INVESTMENT_ACCOUNTS`**.
>
> Before upgrading, update your `.env` (or `docker-compose` environment) using [`.env.example`](./.env.example) and the [Configuration](#configuration) section below.

---

## Functionality

- **Monthly Spending Analytics:** Real-time progress tracking for income and expenses.
- **Custom Cashflow Sankey:** Zero-dependency, responsive, pure SVG-based cashflow visualization.
- **Budget Envelope Health & Payday Countdown:** Direct monitoring of underbudget/underfunded categories for current and future months with optional configurable payday schedules and holiday awareness.
- **Grouped Investment Accounts & Contribution Tracking:** Env-driven, auto-tabbing investment groups (e.g., TFSA, RESP, RRSP) tracking YTD contributions, yearly limits, total room available, contribution velocity, and recurring Actual schedule inflows.
- **Interactive Investment Projections:** Compound interest growth models with per-account YoY return sliders.
- **Canadian Mortgage Payoff Calculator:** Semi-annual compounding (Interest Act §6), live Actual balance anchoring, prepayment privilege tracking, home equity & sale proceeds calculator, and an interactive multi-term renewal breakdown table.
- **Safe Math Evaluator:** Built-in calculation engine that parses and safely evaluates simple mathematical expressions (e.g. `100+50-10`) without calling unsafe `eval`.

---

## Architecture

The dashboard runs as a single process for lightweight hosting and a minimal resource footprint:

- **Backend (Express + TypeScript):** Synchronizes with the budget via the official `@actual-app/api` and queries the local synchronized SQLite cache (`db.sqlite`) directly to aggregate metrics.
- **Frontend (Vite + React + TypeScript):** Served statically by the backend in production. Renders interactive charts using Chart.js and maps responsive layouts dynamically based on environment configurations.

---

## Development & Deployment

### Dev Environment (Nix Shell)
A Nix development flake is included for a fully isolated, self-contained workspace. Activate the environment:
```bash
nix develop
# or
nix-shell
```

### Configuration
Configure credentials and optional tracking settings in a root `.env` file (see [`.env.example`](./.env.example)).

> [!TIP]
> When running with Docker `--env-file .env`, keep each JSON environment variable on a **single line**.

#### Core & Runtime Variables
| Variable | Required | Default | Description |
| :--- | :---: | :---: | :--- |
| `ACTUAL_SERVER_URL` | Yes | — | URL of your Actual Budget server (e.g., `https://your-actual-server.com`). |
| `ACTUAL_PASSWORD` | Yes | — | Actual Budget sync server password. |
| `ACTUAL_SYNC_ID` | Yes | — | Sync ID of the budget to download and query. |
| `ACTUAL_ENCRYPTION_PASSWORD` | No | — | End-to-end encryption password, if enabled on your budget. |
| `ACTUAL_SYNC_INTERVAL_MINUTES` | No | `60` | Periodic background sync interval in minutes. |
| `ACTUAL_DATA_DIR` | No | `.actual-data` | Local directory for the synced SQLite cache and backups. |
| `PORT` | No | `3000` | HTTP port the server listens on. |

#### Feature Configuration Variables
| Variable | Required | Default | Description |
| :--- | :---: | :---: | :--- |
| `ACTUAL_BUDGET_TRACKING` | No | `[]` | JSON array of exact Actual Budget category names shown under **Key Category Tracking**. |
| `ACTUAL_PAYDAYS` | No | `[]` | JSON array of payday schedules for **Future Envelope Health** (`weekly`/`biweekly` using `startDate`, `semimonthly` using `days`, `monthly` using `day`). Supports keywords `"last"`, `"first-workday"`, `"last-workday"`, `"N-workday"`, and `"last-N-workday"`, plus optional `label`, `adjustWeekends`, and `holidays[]`. |
| `ACTUAL_HOLIDAY_PROVINCE` | No | — | Two-letter Canadian province/territory code (`AB`, `BC`, `MB`, `NB`, `NL`, `NS`, `NT`, `NU`, `ON`, `PE`, `QC`, `SK`, `YT`) for fetching statutory holidays via `canada-holidays.ca`. Falls back to Mon–Fri if unset or unreachable. |
| `ACTUAL_HOLIDAY_INCLUDE_OPTIONAL` | No | `false` | Set to `true` to include optional/civic holidays alongside statutory holidays. |
| `ACTUAL_INVESTMENT_ACCOUNTS` | No | `[]` | JSON array enabling the **Investments** tab. Supports multi-account groups (`group`, `halfway_projection_year`, `full_projection_year`, optional `yearly_max_contribution`, optional `total_room_available`, and `accounts[]` with `account_name`, `default_return_pct`, and optional `monthly_contribution` / `annual_contribution` overrides) as well as flat single-account shorthand. Recurring contributions are auto-detected from active Actual Budget schedules when overrides are omitted, and starting balances plus reconciliation/YNAB adjustment entries are excluded from YTD totals. |
| `ACTUAL_MORTGAGE` | No | — | JSON object enabling the **Mortgage** tab (Canadian semi-annual compounding). Supports `account_name` (default `"Mortgage"`), `open_date`, `original_principal`, optional `purchase_price`, `amortization_years` (default `25`), `term_years` (default `5`), `prepayment_privilege_pct` (default `20`), `default_renewal_rate_pct`, and `terms[]` (`rate_pct`, optional `extra_monthly`, optional `monthly_payment`). |

#### Example `.env`
```ini
# Required
ACTUAL_SERVER_URL="https://your-actual-server.com"
ACTUAL_PASSWORD="your-sync-password"
ACTUAL_SYNC_ID="your-budget-sync-id"
# ACTUAL_ENCRYPTION_PASSWORD="your-encryption-password"

# Optional runtime
# ACTUAL_SYNC_INTERVAL_MINUTES=60
# ACTUAL_DATA_DIR=".actual-data"
# PORT=3000

# Optional category tracking
ACTUAL_BUDGET_TRACKING='["Groceries","Dining Out","Utilities","Entertainment"]'

# Optional payday countdown & Canadian stat holidays
ACTUAL_PAYDAYS='[{"type":"monthly","day":"last-3-workday","label":"Primary"},{"type":"biweekly","startDate":"2027-01-08","label":"Partner","adjustWeekends":true}]'
ACTUAL_HOLIDAY_PROVINCE=AB
ACTUAL_HOLIDAY_INCLUDE_OPTIONAL=false

# Optional grouped investments (enables Investments tab)
ACTUAL_INVESTMENT_ACCOUNTS='[{"group":"Personal TFSA","halfway_projection_year":15,"full_projection_year":30,"yearly_max_contribution":7000,"total_room_available":18500,"accounts":[{"account_name":"TFSA Core","default_return_pct":7.0},{"account_name":"TFSA Growth","default_return_pct":8.5}]},{"account_name":"Family RESP","halfway_projection_year":5,"full_projection_year":10,"yearly_max_contribution":2500,"total_room_available":50000,"default_return_pct":5.0,"monthly_contribution":400}]'

# Optional Canadian mortgage calculator (enables Mortgage tab)
ACTUAL_MORTGAGE='{"account_name":"Mortgage","open_date":"2021-06-01","original_principal":460000,"purchase_price":585000,"amortization_years":25,"term_years":5,"prepayment_privilege_pct":20,"default_renewal_rate_pct":4.5,"terms":[{"rate_pct":1.89,"extra_monthly":0},{"rate_pct":4.19,"extra_monthly":472.19}]}'
```

### Local Dev Server
Install dependencies and spin up both backend and frontend concurrently:
```bash
npm install
npm run dev
```
Open `http://localhost:5173` in a web browser.

### Quality Assurance
- **Linting:** `npm run lint` checks root and frontend ESLint rules (0 errors, 0 warnings).
- **Unit Tests:** `npm test` runs the Vitest suite across config parsing, payday/holiday calculations, investment account projections, mortgage math, backend services, and the safe math evaluator.
- **Compilation Check:** `npm run build` compiles and validates the entire TypeScript pipeline.

### Docker Deployment
Build and run the container locally:
```bash
docker compose up -d --build
```
Access the dashboard on port `8501`. A TrueNAS-specific configuration template is also available in [docker-compose.truenas.yml](./docker-compose.truenas.yml).

### Screenshots

*All screenshots below are rendered using fictional sample data.*

#### Dashboard Overview & Category Tracking
![Dashboard Overview, Future Envelope Health, and Key Category Tracking](./docs/screenshots/dashboard-overview.png)

#### Monthly Cashflow Sankey & Transaction Log
![Monthly Cashflow Sankey diagram and Transaction Log](./docs/screenshots/cashflow-sankey.png)

#### Investments — Contributions & Room (YTD)
![Grouped investment accounts, YTD contribution room, and contribution velocity chart](./docs/screenshots/investments-overview.png)

#### Investments — Forecasts & Schedule Inflows
![Interactive investment projection sliders with Actual schedule-derived contributions and forecast chart](./docs/screenshots/investments-forecasts.png)

#### Mortgage Overview & Home Equity
![Canadian mortgage overview KPIs, prepayment privilege status, and home equity calculator](./docs/screenshots/mortgage-overview.png)

#### Mortgage Charts & Interactive 5-Year Term Breakdown
![Principal vs interest split, balance curve, and interactive 5-year term breakdown table](./docs/screenshots/mortgage-breakdown.png)
