# MySQL 8 without TLS: the RSA key mysql2 won't fetch

MySQL 8's default login plugin, `caching_sha2_password`, checks a password in one of two ways. When
the server has the user's login cached in memory, a quick check over any connection is enough. When
it doesn't (after the server restarts or runs `FLUSH PRIVILEGES`, and always for a wrong password),
the client must send the password itself: in plain text over TLS, or, without TLS, encrypted with
the server's RSA public key, which the client asks the server for.

Since mysql2 3.26, the driver refuses to ask for that key over a connection without TLS: someone on
the network could send their own key and read the password. The connection fails with the code
`PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED` ("Server requested authentication using caching_sha2_password,
which needs the server's RSA public key…"). Ronne keeps that default (owner, 2026-12-07):
`classifyConnectionError` sorts it as `tls_required`, and setup explains the two ways out:

- `?ssl={}` at the end of `DATABASE_URL`: TLS that checks the server's certificate (mysql2 reads each
  query parameter as JSON; an empty object turns TLS on with `rejectUnauthorized` true).
- `?allowPublicKeyRetrieval=true`: the old behaviour, only for a network you trust.

Setup's questions (terminal and web) build a URL without parameters, so a parameter goes in through
`--database-url` or the `DATABASE_URL` setup offers to reuse from `.env`. MariaDB doesn't use
`caching_sha2_password` and isn't affected; nor is PostgreSQL.

## In tests

Most MySQL logins in CI and in `pnpm test:db:mysql` work without TLS only because the server already
has the login cached: the container's health check runs `mysqladmin` as the same user over TCP,
which uses TLS and fills the cache. The bundled `compose.yaml` MySQL works the same way: its health
check logs in as `ronne`. A test with a **wrong** password always needs the key, so:

- to check `auth_failed` on MySQL, add `allowPublicKeyRetrieval=true` to the test's URL
  (`checks.db.test.ts`, `steps.db.test.ts`);
- a URL built from setup's answers can't carry it, so on MySQL expect either explanation
  (`run-setup.db.test.ts`).

To see the cold-cache failure here, after `pnpm test:db:up`:

```sh
docker exec ronne-test-databases-mysql-1 mysql -uroot -pronne-test -e "FLUSH PRIVILEGES"
```

and connect without TLS before the next health check (every 2 seconds) logs in again.
