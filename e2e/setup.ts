import {request, type FullConfig} from '@playwright/test';

export default async function setup(config: FullConfig) {
  const client = await request.newContext({baseURL: config.projects[0].use.baseURL});
  try {
    const response = await client.get('/api/v1/health/ready', {timeout: 30_000});
    if (!response.ok()) throw new Error(`Application readiness returned HTTP ${response.status()}. Start pnpm dev first.`);
    const discovery = await client.get(`${process.env.E2E_ISSUER}/.well-known/openid-configuration`);
    if (!discovery.ok()) throw new Error(`OIDC discovery returned HTTP ${discovery.status()}.`);
    const metadata = await discovery.json();
    if (metadata.issuer !== process.env.E2E_ISSUER) throw new Error('OIDC issuer does not match the selected environment.');
  } finally {
    await client.dispose();
  }
}
