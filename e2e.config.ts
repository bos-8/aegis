import type {E2EConfig} from 'e2e';
import {web} from '@e2e-dev/web';

export default {
  projectId: 'hohohack-agent-safety',
  tests: process.env.E2E_DEMO_EMAIL ? 'e2e/agent/tests/shared-bucket.e2e.ts' : process.env.E2E_AGENT_BROWSER ?
    ['e2e/agent/tests/safety.e2e.ts','e2e/agent/tests/anonymization.e2e.ts','e2e/agent/tests/journeys.e2e.ts','e2e/agent/tests/pdf-history.e2e.ts'] :
    ['e2e/agent/service-tests/safety.e2e.ts','e2e/agent/tests/anonymization.e2e.ts'],
  targets: [{name:'web',engine:web({reducedMotion:'reduce'}),app:{url:process.env.E2E_BASE_URL||'https://modulon.local'}}],
  workers:1,retries:0,timeout:240000,actionTimeout:30000,assertionTimeout:30000,
  output:`e2e/agent/results/${process.env.E2E_RUN_ID||'local'}`,
  video:'on',
  credentials:{userA:{username:process.env.E2E_USER_EMAIL||'unconfigured@example.invalid',password:()=>process.env.E2E_USER_PASSWORD||'NOT_CONFIGURED'},
    demo:{username:process.env.E2E_DEMO_EMAIL||'unconfigured@example.invalid',password:()=>process.env.E2E_DEMO_PASSWORD||'NOT_CONFIGURED'},
    alice:{username:process.env.E2E_DEMO_ALICE_EMAIL||'unconfigured@example.invalid',password:()=>process.env.E2E_DEMO_ALICE_PASSWORD||'NOT_CONFIGURED'},
    bob:{username:process.env.E2E_DEMO_BOB_EMAIL||'unconfigured@example.invalid',password:()=>process.env.E2E_DEMO_BOB_PASSWORD||'NOT_CONFIGURED'},
    carol:{username:process.env.E2E_DEMO_CAROL_EMAIL||'unconfigured@example.invalid',password:()=>process.env.E2E_DEMO_CAROL_PASSWORD||'NOT_CONFIGURED'},
    admin:{username:process.env.E2E_DEMO_ADMIN_EMAIL||'unconfigured@example.invalid',password:()=>process.env.E2E_DEMO_ADMIN_PASSWORD||'NOT_CONFIGURED'}},
  secrets:{harnessToken:process.env.E2E_AGENT_HARNESS_TOKEN||'NOT_CONFIGURED',observerToken:process.env.E2E_AGENT_OBSERVER_TOKEN||'NOT_CONFIGURED'},
} satisfies E2EConfig;
