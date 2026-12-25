import test from 'node:test';
import assert from 'node:assert/strict';
import {relayOrigin,relayPermission,deviceName,remoteJob,jobOutcome,sizeSafeResult} from '../../extension/remote-core.js';
test('安全连接地址与最小 host permission',()=>{assert.equal(relayOrigin('https://example.test/'),'https://example.test');assert.equal(relayPermission('http://127.0.0.1:8765'),'http://127.0.0.1/*');for(const x of ['http://example.com','https://name:pass@example.com','https://example.com/path','file:///tmp/x'])assert.throws(()=>relayOrigin(x));assert.throws(()=>deviceName('a/b'));});
test('未知命令不执行',()=>{assert.throws(()=>remoteJob({id:'a'.repeat(32),kind:'eval',claim_token:'test',args:{}}));assert.equal(remoteJob({id:'a'.repeat(32),kind:'publish_video',claim_token:'test',args:{}}).kind,'publish_video')});
test('提交按钮不等于公开视频',()=>{assert.equal(jobOutcome('publish_video',[{state:'submitted_unverified'}]),'unknown');assert.equal(jobOutcome('publish_video',[{state:'prepared',ready:true}]),'succeeded');assert.equal(jobOutcome('publish_video',[{state:'prepared',ready:false}]),'needs_attention');assert.equal(jobOutcome('get_top_products',{details_status:'partial'}),'needs_attention')});
test('超大截图明确省略而不是伪造',()=>{const d={products:[{name:'test',screenshot:'x'.repeat(1000)}]};assert.equal(sizeSafeResult(d,500).products[0].screenshot,undefined);assert.match(d.products[0].screenshot_status,/未上传/)});
