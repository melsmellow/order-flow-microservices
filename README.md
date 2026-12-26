# Orderflow

Orderflow is a small commerce system for exploring an asynchronous order saga across independently owned services. The browser starts an order and a user-triggered payment; SQS carries inventory commands and service outcomes between the services.

## System architecture

```mermaid
flowchart LR
  Browser[Orderflow web app]
  Auth[Auth service\n:3001]
  Inventory[Inventory service\n:3002]
  Orders[Order service\n:3003]
  Payments[Payment service\n:3004]
  AuthDB[(orderflow_auth)]
  InventoryDB[(orderflow_inventory)]
  OrdersDB[(orderflow_orders)]
  PaymentsDB[(orderflow_payments)]
  InventoryQueue[[orderflow-inventory-requests]]
  ResultsQueue[[orderflow-order-results]]
  InventoryDLQ[(orderflow-inventory-requests-dlq)]
  ResultsDLQ[(orderflow-order-results-dlq)]
  S3[(Amazon S3 product images)]

  Browser -->|register / login / JWT| Auth
  Auth --> AuthDB
  Browser -->|catalog, signed image links| Inventory
  Browser -->|create / inspect / retry| Orders
  Browser -->|user-triggered payment| Payments
  Inventory --> InventoryDB
  Inventory --> S3
  Orders --> OrdersDB
  Payments --> PaymentsDB
  Payments -. current read-only order validation .-> OrdersDB
  Orders -->|outbox publisher| InventoryQueue
  InventoryQueue --> Inventory
  Inventory -->|reservation outcome| ResultsQueue
  Payments -->|payment outcome| ResultsQueue
  ResultsQueue --> Orders
  InventoryQueue -. repeated failures .-> InventoryDLQ
  ResultsQueue -. repeated failures .-> ResultsDLQ
```

The four schemas are separate logical MySQL databases. Locally, they run in one MySQL 8.4 container; this is not four separate database servers.

The editable draw.io for the **current** local-plus-AWS system is [docs/architecture/orderflow-current-system.drawio](docs/architecture/orderflow-current-system.drawio). Separate AWS service diagrams and the proposed full deployment view are in [docs/architecture](docs/architecture/README.md); those use official AWS Architecture Icons and are labeled as target designs.

### Services

| Service | Port | Owns | Main responsibility |
| --- | ---: | --- | --- |
| Auth | 3001 | `orderflow_auth` | Registers users, verifies passwords, and issues JWT bearer tokens. |
| Inventory | 3002 | `orderflow_inventory` | Lists and manages stock, reserves order quantities, and releases expired reservations. Stores image object keys and creates presigned S3 download URLs. |
| Order | 3003 | `orderflow_orders` | Creates customer orders, tracks saga status, publishes inventory commands from an outbox, consumes inventory and payment results, and expires unpaid orders. |
| Payment | 3004 | `orderflow_payments` | Accepts a user-triggered payment attempt, persists an idempotent payment result, and publishes a payment result event. Payment is currently simulated. |

All customer-facing service routes require a bearer token issued by Auth. The Order service scopes order reads and mutations to the authenticated customer.

## Order saga

1. A customer submits an order to `POST /api/orders/create`. The Order service writes the order (`pending_inventory`), its items, and an `OrderCreated` event to `outbox_events` in one transaction.
2. The Order outbox publisher sends `OrderCreated` to `orderflow-inventory-requests`.
3. The Inventory service reserves stock and stores the reservation result in its database transaction. It publishes `InventoryReservationResult` to `orderflow-order-results`.
4. The Order service consumes that result. A successful reservation moves the order to `pending_payment` and records the reserved prices and total. A rejection moves it to `inventory_rejected`.
5. The customer selects **Pay** in the frontend. The Payment service validates the order and amount, stores the attempt under an `Idempotency-Key`, and publishes `PaymentResult` to `orderflow-order-results`.
6. The Order service consumes the payment result and updates its own order row to `confirmed` or `payment_failed`.
7. A customer can retry a failed payment. The Order service moves an owned `payment_failed` order back to `pending_payment`; the frontend then starts a new payment attempt with a fresh idempotency key.
8. An order left in `pending_payment` for 15 minutes is cancelled. The Order service atomically writes the cancellation and an `InventoryReleaseRequested` outbox event. Inventory restores the reserved quantities once and marks the reservation `released`.

SQS standard queues can deliver a message more than once. Consumers use database state and transactions to make reservation, release, and order-result handling safe to repeat. The Order outbox prevents a committed order or cancellation from losing its inventory command if the service stops before sending it.

### Current service boundary

The Payment service currently uses a separate read-only MySQL pool to check an order's ownership, status, and total in `orderflow_orders`. It does not update the Order database. This is a direct database dependency; a future boundary improvement would expose the payment-eligibility check through the Order service API.

## AWS and Docker

### Docker

`infrastructure/docker/mysql/docker-compose.yml` runs **MySQL 8.4 only**. It exposes port `3306`, persists data in the `mysql_data` named volume, and loads SQL files from `infrastructure/docker/mysql/init` when a fresh data volume is initialized. The Node services and frontend currently run on the host; there are no application Dockerfiles or LocalStack configuration yet.

Create `infrastructure/docker/mysql/.env` with:

```dotenv
MYSQL_ROOT_PASSWORD=replace-with-a-local-password
```

Then start the database:

```sh
docker compose -f infrastructure/docker/mysql/docker-compose.yml up -d
```

Initialization SQL is not rerun against an existing volume. Apply a new schema file manually to an existing database, or recreate a disposable local volume if you intentionally want a full reset. Do not remove a volume that contains data you need.

### AWS services

- **Amazon SQS:** Terraform in `infrastructure/aws/sqs` creates the standard inventory-request and order-result queues, plus one DLQ for each. The main queues use 20-second long polling, a 120-second visibility timeout, and a redrive count of five. DLQs retain messages for 14 days.
- **Amazon S3:** Inventory uploads product images to the configured bucket and stores the S3 object key in MySQL. The API creates presigned download URLs that expire after five minutes. The bucket is configured through `AWS_S3_BUCKET`; it is not created by the SQS Terraform module.
- **Credentials and permissions:** AWS SDK clients use the normal AWS credential provider chain. Give Inventory access to receive/delete inventory requests, send order results, and upload/read/delete objects in its image bucket. Give Order access to send inventory requests and receive/delete order results. Give Payment access to send order results. The Terraform module creates queues, not IAM roles or policies.

Provision the SQS queues with Terraform:

```sh
terraform -chdir=infrastructure/aws/sqs init
terraform -chdir=infrastructure/aws/sqs apply
terraform -chdir=infrastructure/aws/sqs output
```

Set each service's queue URLs and `AWS_REGION` to the Terraform outputs and the region where the queues exist. Configure an S3 bucket and the inventory service's AWS permissions separately.

## Run locally

Use Node.js 20 or later, Docker, and AWS credentials for the configured SQS queues and S3 bucket. Start MySQL and provision SQS first. Create an ignored `.env` file in each service directory with the shared database credentials and JWT secret.

The service environment settings are:

| Service | Required or relevant variables |
| --- | --- |
| Auth | `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME=orderflow_auth`, `JWT_SECRET` |
| Inventory | Shared DB variables, `DB_NAME=orderflow_inventory`, `JWT_SECRET`, `AWS_REGION`, `AWS_S3_BUCKET`, `INVENTORY_REQUESTS_QUEUE_URL`, `ORDER_RESULTS_QUEUE_URL` |
| Order | Shared DB variables, `DB_NAME=orderflow_orders`, `JWT_SECRET`, `AWS_REGION`, `INVENTORY_REQUESTS_QUEUE_URL`, `ORDER_RESULTS_QUEUE_URL` |
| Payment | Shared DB variables, `DB_NAME=orderflow_payments`, `ORDER_DB_NAME=orderflow_orders`, `JWT_SECRET`, `AWS_REGION`, `ORDER_RESULTS_QUEUE_URL` |

Use the same `JWT_SECRET` in all four services. It must be at least 32 characters. `DB_HOST` is usually `127.0.0.1` for the local Docker-published MySQL port.

Install and start each API in its own terminal:

```sh
npm install --prefix services/auth-service
npm run dev --prefix services/auth-service
```

```sh
npm install --prefix services/inventory-service
npm run dev --prefix services/inventory-service
```

```sh
npm install --prefix services/order-service
npm run dev --prefix services/order-service
```

```sh
npm install --prefix services/payment-service
npm run dev --prefix services/payment-service
```

Configure the frontend by copying `frontend/.env.example` to `frontend/.env`. Its defaults point to the local service ports above. Start it with:

```sh
npm install --prefix frontend
npm run dev --prefix frontend
```

The Vite development server prints the browser URL after startup. Each API exposes `GET /health` for a basic service/database check.

## API overview

All routes below except health and Auth register/login require `Authorization: Bearer <token>`.

| Service | Routes |
| --- | --- |
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me` |
| Inventory | `GET /api/inventory/list`, `GET /api/inventory/image-url/:sku`, `GET /api/inventory/lookup/:sku`, `POST /api/inventory/create`, `PUT /api/inventory/update/:sku` |
| Order | `POST /api/orders/create`, `GET /api/orders`, `GET /api/orders/:orderId`, `POST /api/orders/:orderId/retry-payment` |
| Payment | `POST /api/payments/pay/:orderId` |

Order creation and payment requests require an `Idempotency-Key` header. Payment requests also include the order total as JSON, for example `{ "amount": 23.00 }`; the Payment service checks this against the stored order total.

## Build

```sh
npm run build --prefix services/auth-service
npm run build --prefix services/inventory-service
npm run build --prefix services/order-service
npm run build --prefix services/payment-service
npm run build --prefix frontend
```
