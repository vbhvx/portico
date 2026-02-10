// Test configuration. The scratch database comes from the environment (set by the npm scripts or the runner).
;(process.env as Record<string, string>).NODE_ENV = 'test'
process.env.DATABASE_URL ??= `postgresql://${process.env.USER}@localhost:5432/build_portico`
process.env.SESSION_PEPPER = 'test-session-pepper-0123456789abcdef0123'
process.env.ENCRYPTION_KEY = 'test-encryption-key-0123456789abcdef0123'
process.env.KEY_PEPPER = 'test-key-pepper-0123456789abcdef012345'
process.env.GATEWAY_NODE_SECRET = 'test-gateway-node-secret-0123456789abcdef'
process.env.SNAPSHOT_SIGNING_SECRET = 'test-snapshot-signing-secret-0123456789ab'
process.env.ALLOW_PRIVATE_UPSTREAMS = 'true'
process.env.APP_URL = 'http://localhost:3000'
