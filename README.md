# Expense Tracker API

Backend for tracking expenses. Work in progress.

## Getting started

**Prerequisites:** Node 22 and Docker Desktop.

1. Start Postgres:
   ```bash
   docker run --name expense-db \
     -e POSTGRES_PASSWORD=devpassword \
     -e POSTGRES_DB=expense_api \
     -p 5432:5432 \
     -v expense-pgdata:/var/lib/postgresql/data \
     -d postgres:17
   ```
   *If the container name or port is taken, see `docker ps -a`.*
2. Start Redis:
   ```bash
   docker run --name expense-redis \
     -p 6379:6379 \
     -d redis:7
   ```
   *If the container name or port is taken, see `docker ps -a`.*
3. Configure the environment: `cp .env.example .env`
4. In `.env`, confirm `REDIS_URL="redis://localhost:6379"` and replace the
   `JWT_SECRET` placeholder with a long random value. Generate one with:
   ```bash
   openssl rand -base64 48
   ```
5. Install dependencies: `npm install`
6. Create the tables: `npx prisma migrate deploy`
7. Generate the Prisma client: `npx prisma generate`
8. Start the API: `npm run dev`
9. Check it: `curl localhost:3000/health`

Next time, just run `docker start expense-db expense-redis` and `npm run dev`.

### Environment variables

| Variable | Purpose | Development value |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string. | `postgresql://postgres:devpassword@localhost:5432/expense_api` |
| `JWT_SECRET` | Secret used to sign login tokens. Replace the example with a long random value. | — |
| `FRONTEND_ORIGIN` | Allowed frontend origin for CORS. | `http://localhost:3001` |
| `TRUST_PROXY_HOPS` | Trusted proxy hops for Express client IP detection; set to `1` behind Render. | `0` (local default) |
| `REDIS_URL` | Redis connection string. | `redis://localhost:6379` |
| `MAX_ATTEMPTS` | Login attempts allowed per IP in a 15-minute window. Defaults to `10`. | `10` |

Set `TRUST_PROXY_HOPS=1` in Render so rate limits use the client IP forwarded by
its single proxy hop. Leave it at `0` for local runs without a reverse proxy.

## Run everything with Docker Compose

1. Copy `.env.example` to `.env` and set `DB_PASSWORD` and `JWT_SECRET` to
   throwaway values for local use.
2. Build and start the services:
   ```bash
   docker compose up --build
   ```
3. The API is available at `http://localhost:3000`.
4. Stop the services with `docker compose down`. To also remove the database
   volume and permanently delete its data, run `docker compose down -v`.

## Running tests

The tests require a separate `expense_api_test` database and the `.env.test`
file. Do not point the test environment at the development `expense_api`
database.

The test environment uses Redis database 1 (`redis://localhost:6379/1`) and
sets `MAX_ATTEMPTS=3` to keep rate-limit tests fast.

1. Create the test database:
   ```bash
   docker exec -it expense-db psql -U postgres -c "CREATE DATABASE expense_api_test;"
   ```
2. Copy the test environment file: `cp .env.test.example .env.test`
3. Apply migrations to the test database:
   ```bash
   DATABASE_URL="postgresql://postgres:devpassword@localhost:5432/expense_api_test" npx prisma migrate deploy
   ```
4. Run the tests: `npm test`

If an existing Postgres container or data volume must remain untouched, use an
isolated container and a different host port:

```bash
docker run --name expense-db-test \
  -e POSTGRES_PASSWORD=devpassword \
  -e POSTGRES_DB=expense_api \
  -p 5433:5432 \
  -v expense-pgdata-test:/var/lib/postgresql/data \
  -d postgres:17
docker exec expense-db-test psql -U postgres -c "CREATE DATABASE expense_api_test;"
```

In this setup, set `DATABASE_URL` in `.env` to
`postgresql://postgres:devpassword@localhost:5433/expense_api` and in
`.env.test` to
`postgresql://postgres:devpassword@localhost:5433/expense_api_test`.
Use the same `:5433` test URL for the migration command above.

## Endpoints

| Method | URL | What it does | Success | Errors |
| --- | --- | --- | --- | --- |
| POST | `/auth/register` | Register a user. | 201 | 400 (invalid body), 409 (email already registered) |
| POST | `/auth/login` | Log in and receive a token. | 200 (`{ token }`) | 400 (invalid body), 401 (invalid credentials) |
| POST | `/expenses` | Create an expense. | 201 | 400 (invalid body or `categoryId` does not exist) |
| GET | `/expenses` | List expenses. | 200 | 400 (invalid query params) |
| GET | `/expenses/:id` | Get one expense. | 200 | 400 (invalid id), 404 (not found) |
| PUT | `/expenses/:id` | Replace an expense. | 200 | 400 (invalid id, invalid body, or `categoryId` does not exist), 404 (not found) |
| DELETE | `/expenses/:id` | Delete an expense. | 204 | 400 (invalid id), 404 (not found) |
| POST | `/categories` | Create a category. | 201 | 400 (invalid body), 409 (category name already exists) |
| GET | `/categories` | List categories. | 200 | None |
| GET | `/categories/:id` | Get one category. | 200 | 400 (invalid id), 404 (not found) |
| PUT | `/categories/:id` | Replace a category. | 200 | 400 (invalid id or invalid body), 404 (not found), 409 (category name already exists) |
| DELETE | `/categories/:id` | Delete a category. | 204 | 400 (invalid id), 404 (not found), 409 (expenses are still attached) |

### Authentication

Every route except `/health` and `/auth/*` requires an `Authorization: Bearer <token>` header. Login tokens expire after 15 minutes. A missing or invalid token returns **401 Unauthorized**.

### Rate limiting

`POST /auth/login` allows 10 attempts per IP in a 15-minute window by default;
excess attempts receive **429 Too Many Requests** with a `Retry-After` header.
`MAX_ATTEMPTS` configures the limit. If Redis becomes unavailable while the API
is running, the limiter logs the error and fails open, so logins proceed without
rate-limit protection. The API waits for Redis to connect during startup.

### Caching

`GET /categories` is cached in Redis for 60 seconds. Successful category
creation, replacement, or deletion clears the cached list after the database
write succeeds. If cache access fails, reads fall back to the database; a
failed invalidation can leave stale data until the cache entry expires.

Expenses belong to the user who created them, and each user can only see and manage their own expenses. Categories are shared between users for now. Requesting another user's expense returns **404 Not Found**, the same response as for an expense that does not exist.

Invalid request bodies, query params, ids, and expense category references return **400 Bad Request**.
Deleting a category that still has expenses is blocked with **409 Conflict** so those expenses
aren't left without a category.
Category names are trimmed before storing and comparing; names are compared case-insensitively,
so `Food`, `food`, and ` Food ` count as the same name.

### Expense list query params

- `month=YYYY-MM` filters expenses to a calendar month, such as `month=2026-10`; an invalid month returns 400.
- `categoryId=3` filters expenses to the specified category ID; an invalid ID returns 400.
- `page=1` selects the page; must be a positive integer. Defaults to `1`.
- `limit=20` sets the number of expenses per page; must be a positive integer, up to `100`. Defaults to `20`.

The `GET /expenses` response is paginated:

```json
{
  "items": [],
  "page": 1,
  "limit": 20,
  "total": 0
}
```

`items` contains the expenses for the requested page, and `total` is the number of matching expenses across all pages.

### Data shapes and required fields

- **Expense:** `id` (number, generated by the API), `amount` (positive integer number of paise; ₹50.00 is `5000` and ₹0.50 is `50`), `description` (string), `date` (valid calendar date in `YYYY-MM-DD` format), `categoryId` (number).
  - **Required on POST:** `amount`, `description`, `date`, and `categoryId`. The API generates `id`.
  - `amount` must be an integer greater than 0. The API sends and receives amounts in paise, never rupees.
  - Convert to rupees only at the frontend: divide paise by 100 for display and convert user-entered rupees to paise (for example, `Math.round(rupees * 100)`).
- **Category:** `id` (number, generated by the API), `name` (string).
  - **Required on POST:** `name`. The API generates `id`.
