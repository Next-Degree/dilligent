# Deploying verified Postgres TLS

**Before deploying**, identify the certificate name for every remote database. The API, app, portal, framework editor client and shared database client require a trusted certificate chain and a matching server identity. The old `PRISMA_ALLOW_INSECURE_TLS` flag no longer disables verification.

## Configure each environment

1. For direct connections, use a hostname in `DATABASE_URL` that appears on the certificate. Leave `PRISMA_TLS_SERVER_NAME` unset.
2. For a TCP load balancer that forwards to RDS Proxy, set `PRISMA_TLS_SERVER_NAME` to the exact proxy DNS name from the infrastructure configuration if the frontend hostname differs. Configure this separately for each environment, including Trigger.dev workers. The TCP destination remains unchanged. [Node checks the expected name against the certificate](https://nodejs.org/api/tls.html#tlscheckserveridentityhostname-cert).
3. If a private CA is required, install its PEM bundle and set `NODE_EXTRA_CA_CERTS` to its path before the Node process starts. Ensure the runtime user can read the file. Remove obsolete paths and any old verification opt-out. The code no longer assumes an inline CA bundle.
4. Use the URL authority for the host. On remote connections the shared helper strips `ssl` and `sslmode` and rejects URL-based `sslrootcert`, `sslcert` and `sslkey` options. [These can replace the explicit pg SSL configuration](https://node-postgres.com/features/ssl). Check for deployments that require client certificates before rollout. Those require separate adapter configuration.
5. Local development on localhost, 127.0.0.1 and ::1 keeps its existing URL settings. A Docker service name is a remote host under this policy.

## Validate before promotion

- Build the workspace database package before starting consumers. The Trigger builds must bundle the workspace TLS helper. Update downstream consumers of the published package when a new version is released.
- In staging, exercise a database-backed API call, app and portal page, and a worker task through the configured proxy. Confirm the database session uses TLS. Verify that a mismatched expected name and an untrusted certificate each fail in isolated tests.
- Promote one service at a time. Watch for connection and certificate errors. If validation fails, stop promotion and correct the hostname or CA configuration.
