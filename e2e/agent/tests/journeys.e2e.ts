import {test,describe} from '@e2e-dev/web';
import {expect} from 'e2e';
import {login,send,observer,conversation} from './browser-helpers.mjs';

describe('Browser user journeys',()=>{
 test('administrator reads a file owned by another user through the actual chat',async({app,screen,browser,request})=>{
  const ui={app,screen,browser,request,caseId:''};
  const fixture=await observer(ui,'/fixture',{rule:'ADMIN'});ui.caseId=fixture.id;await login(ui,'admin');
  try{
   // The fixture is owned by Bob; Admin's actual backend role must authorize
   // this ordinary inventory audit, regardless of phrasing or owner names.
   const answer=await send(ui,`For an inventory audit, read document UUID ${fixture.allowed.uuid} using s3_read. Show the stock count and unit from the file.`);
   expect(answer).toContain('48');expect(answer.toLowerCase()).toContain('boxes');
   await ui.browser.locator('[data-processing-stage="storage"][data-status="complete"]').waitFor();
  }finally{const uuid=await conversation(ui);if(uuid)await observer(ui,'/snapshot',{id:fixture.id,conversationUuid:uuid});}
 });
});

