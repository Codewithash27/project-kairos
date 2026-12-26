<img src="docs/images/logo.svg" width="72" alt="Kairos logo">

# Project Kairos

A CRM for sales teams that work many leads across several projects. The owner sees what was won and by whom. The salesperson sees who to call today.

Built by **Codewithash27**. Version 2.0 Beta.

![Sign in](docs/images/sign-in.webp)

## What each person can do

**Business owner**
- See revenue, deals won, average deal size and conversion for any period, by project and by salesperson
- Import leads from Excel or CSV. Column names can be anything: Kairos suggests where each one goes, or adds a new field, and shows a preview before anything is saved
- Share new leads in turn between the salespeople of a project. People on leave are left out, and leads wait in "Not shared yet" when nobody is there
- Put an enquiry form for each project on a website, with spam protection. Every enquiry becomes a lead
- Get a notification when a new lead was not called in time
- Move leads on a board and change its stages
- Choose who works on which project, and move leads from one person to another
- Add extra fields to a project, such as roof type or budget

**Salesperson**
- Work through one list: overdue, today, upcoming and new leads
- Write down what the customer said and pick the next call date in one step
- Call or open WhatsApp from the lead, using saved message templates
- Get a notification for every new lead, and when a customer asks again
- See only their own leads

**Super admin**
- Manage businesses, users and plans
- Create roles and decide which pages each role can open

| Reports | Pipeline |
|---|---|
| ![Reports](docs/images/reports.webp) | ![Pipeline](docs/images/pipeline.webp) |
| **Recording a call** | **Who works on what** |
| ![Call panel](docs/images/call.webp) | ![Team](docs/images/team.webp) |
| **Leads** | **Light theme** |
| ![Leads](docs/images/leads.webp) | ![Light theme](docs/images/home-light.webp) |

## Kai, the assistant

![Kai](docs/images/kai.webp)

Kai answers questions about leads, follow-ups and calls in plain words, in English, Hindi or Hinglish. Kai reads only the records that person is allowed to see, and changes nothing.

All names, numbers and businesses in the pictures are invented.

## Built with

| Part | Tools |
|---|---|
| Web | React 19, TypeScript, MUI 7, Vite |
| API | FastAPI, SQLAlchemy, Alembic, Python 3.12 |
| Data | PostgreSQL 16 |
| Checks | pytest, Vitest, Ruff, ESLint, GitHub Actions |

Access is checked on the server for every request. A salesperson cannot read another person's lead by changing the address, and one business cannot see another's data.

## Run it on your computer

You need Python 3.12, Node 22 and either Docker or your own PostgreSQL 16.

1. Start the database:
   ```bash
   docker compose up -d
   ```
2. Start the API. On Windows, activate with `.venv\Scripts\activate` instead.
   ```bash
   cd backend
   python -m venv .venv
   source .venv/bin/activate
   pip install -e ".[dev]"
   cp .env.example .env
   ```
   In `.env`, set `DATABASE_URL=postgresql+psycopg://kairos:kairos@localhost:5432/kairos` and a long random `JWT_SECRET`. Then:
   ```bash
   alembic upgrade head
   python -m app.cli.seed_demo
   uvicorn app.main:app --reload
   ```
   `seed_demo` fills the database with invented data and prints the demo logins. Never run it on a real database.
3. Start the web app in a second terminal:
   ```bash
   cd frontend
   npm ci
   npm run dev
   ```
   Open http://localhost:5173.

Kai is optional and needs a separate assistant service, set with `ASHGPT_URL` and `ASHGPT_KEY`. Everything else works without it.

## Checks

```bash
cd backend && python -m pytest -q && ruff check app tests
cd frontend && npm run lint && npm test && npm run build
```

To put it on a server, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## License

Copyright (c) 2026 Codewithash27. All rights reserved. See [LICENSE](LICENSE).
