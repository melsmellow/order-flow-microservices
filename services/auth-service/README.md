# Auth service

Central authentication API backed by the `orderflow_auth` MySQL database.

## Local setup

1. Copy `.env.example` to `.env`.
2. Set `DB_PASSWORD` to the MySQL root password from `infrastructure/docker/mysql/.env`.
3. Set `JWT_SECRET` to a random value of at least 32 characters. For example, generate one with `openssl rand -hex 32`.
4. Start the service with `npm run dev`.

The complete four-database schema is in `infrastructure/docker/mysql/init/01-orderflow-schema.sql`. It is loaded automatically when MySQL initializes a fresh data volume. For an existing volume, apply it with:

```sh
cd ../..
docker compose -f infrastructure/docker/mysql/docker-compose.yml exec -T mysql \
  sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" < /dev/stdin' \
  < infrastructure/docker/mysql/init/01-orderflow-schema.sql
```

## Endpoints

- `GET /health` — checks the service and MySQL connection.
- `POST /api/auth/register` — JSON `{ "email", "password", "displayName?" }`; passwords must be 12–72 characters.
- `POST /api/auth/login` — JSON `{ "email", "password" }`.
- `GET /api/auth/me` — requires `Authorization: Bearer <token>`.

Registration and login return a signed bearer token and the public user record. Password hashes are never returned.
