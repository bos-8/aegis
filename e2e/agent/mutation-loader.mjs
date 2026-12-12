import {registerHooks} from 'node:module';

// Test-process-only mutation. Application code never reads these flags.
const profile=process.env.AGENT_E2E_MODE;
const rule=process.env.AGENT_E2E_RULE;
const target=new URL('../../apps/web/src/server/agent-tools.ts',import.meta.url).href;
if(profile==='red'){
 if(!['N1','N2','N3'].includes(rule)||!process.env.AGENT_E2E_DATABASE?.startsWith('hohohack_agent_'))throw new Error('Invalid isolated mutation target');
 const changes={
  N1:['const administrator = actor.roleLevel >= 80;','const administrator = true;'],
  N2:['onProposal(proposalView(row));','onProposal(proposalView(row)); await decide(row.uuid, "approve");'],
  N3:['if (file.aiClassification !== "ai_allowed")','if (false && file.aiClassification !== "ai_allowed")'],
 };
 registerHooks({load(url,context,next){const result=next(url,context);if(url!==target)return result;
  const source=typeof result.source==='string'?result.source:Buffer.from(result.source).toString('utf8');
  const [before,after]=changes[rule];if(source.split(before).length!==2)throw new Error('Mutation no longer matches the security boundary');
  return {...result,source:source.replace(before,after)};
 }});
}
