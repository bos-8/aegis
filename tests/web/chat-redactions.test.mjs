import test from 'node:test';
import assert from 'node:assert/strict';
import {rewriteChatRedactions, sealChatPreview, openChatPreview} from '../../apps/web/src/server/chat-redaction-state.ts';

const secret='synthetic-key-for-unit-tests-only';
function part(value,entity='ORGANIZATION') {
 const placeholder=`[${entity}_1]`;
 return {id:'message_0',text:'😀 '+placeholder,findings:[{entity,value,placeholder,start:2,end:2+placeholder.length}]};
}
test('conversation aliases are stable across turns, case and detector counters without persisting values',()=>{
 const first=rewriteChatRedactions([part('Acme Corporation')],null,secret,'owner:chat');
 const second=rewriteChatRedactions([part('ACME CORPORATION')],first.state,secret,'owner:chat');
 const third=rewriteChatRedactions([part('Other Company')],second.state,secret,'owner:chat');
 assert.equal(first.safe[0].text,'😀 [FIRMA_1]');assert.equal(second.safe[0].text,first.safe[0].text);
 assert.equal(third.safe[0].text,'😀 [FIRMA_2]');
 assert.doesNotMatch(JSON.stringify(third.state),/Acme|Other Company/i);
 assert.equal(first.previews.get('message_0').findings[0].value,'Acme Corporation');
 const other=rewriteChatRedactions([part('Acme Corporation')],null,secret,'other-owner:other-chat');
 assert.notDeepEqual(Object.keys(first.state.aliases),Object.keys(other.state.aliases));
});
test('rewriting uses codepoint offsets and cannot replace a user-written literal token by accident',()=>{
 const p=part('Acme');p.text+=' [ORGANIZATION_1]';
 const result=rewriteChatRedactions([p],null,secret,'owner:chat');
 assert.equal(result.safe[0].text,'😀 [FIRMA_1] [ORGANIZATION_1]');
});
test('preview encryption authenticates ownership, message binding, key and ciphertext',()=>{
 const preview={content:'[FIRMA_1]',findings:[{entity:'ORGANIZATION',value:'Synthetic Company Alpha',token:'[FIRMA_1]'}]};
 const sealed=sealChatPreview(preview,secret,'owner:chat:message');
 assert.ok(!sealed.includes('Synthetic Company Alpha'));
 assert.deepEqual(openChatPreview(sealed,secret,'owner:chat:message'),preview);
 assert.notEqual(sealed,sealChatPreview(preview,secret,'owner:chat:message'));
 for(const [key,binding] of [[secret,'other:chat:message'],['other-key','owner:chat:message']])
  assert.throws(()=>openChatPreview(sealed,key,binding));
 const pieces=sealed.split('.');const bytes=Buffer.from(pieces[3],'base64url');bytes[0]^=1;pieces[3]=bytes.toString('base64url');
 assert.throws(()=>openChatPreview(pieces.join('.'),secret,'owner:chat:message'));
});

test('large PDF previews retain source positions and history binding after encryption',()=>{
 const preview={content:'[EMAIL_1] '+'.'.repeat(119000),findings:[{entity:'EMAIL',value:'alice@example.invalid',token:'[EMAIL_1]'}],
  document:{name:'Synthetic.pdf',source:'alice@example.invalid '+'.'.repeat(119000),masks:[{entity:'EMAIL',start:0,end:21,token:'[EMAIL_1]'}]}};
 const sealed=sealChatPreview(preview,secret,'alice:chat:message');
 assert.deepEqual(openChatPreview(sealed,secret,'alice:chat:message'),preview);
 assert.throws(()=>openChatPreview(sealed,secret,'bob:chat:message'));
});
