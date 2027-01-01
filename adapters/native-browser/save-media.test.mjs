import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectPlayers,saveReviewedVideo} from './save-media.mjs';
const vid='1234567890123456789';
const review={videoId:vid,duration:15,width:960,height:720,savePermitted:true,sourceEvidence:'mock visible title',audioReview:'nonmusical_original',audioEvidence:'mock sound only'};
function fixture({available=true,rows,returnValue='/fake/file',url=`https://www.douyin.com/video/${vid}`,fresh}={}){
  const good={duration:15,videoWidth:960,videoHeight:720,readyState:4,paused:true,getBoundingClientRect:()=>({width:960,height:720})};
  const items=rows??[good];let calls=0;
  function download(opt){calls++;assert.equal(opt.timeout,45000);return Promise.resolve(returnValue);}
  const loc={evaluateAll:async f=>f(items),nth:i=>({evaluate:async f=>f(fresh??items[i]),...(available?{downloadMedia:download}:{})}),...(available?{downloadMedia:download}:{})};
  return {tab:{url:async()=>url,playwright:{locator:()=>loc}},calls:()=>calls,good};
}
test('native path string requires later QC',async()=>{const x=fixture();const r=await saveReviewedVideo(x.tab,review);assert.equal(r.status,'saved_pending_qc');assert.equal(r.path,'/fake/file');assert.equal(x.calls(),1);});
test('legacy result path function',async()=>{const x=fixture({returnValue:{path:async()=>'/fake/second'}});assert.equal((await saveReviewedVideo(x.tab,review)).path,'/fake/second');});
test('no native capability',async()=>{const x=fixture({available:false});assert.equal((await inspectPlayers(x.tab)).nativeAvailable,false);await assert.rejects(saveReviewedVideo(x.tab,review),/NATIVE_DOWNLOAD_UNAVAILABLE/);assert.equal(x.calls(),0);});
test('wrong identity stops',async()=>{const x=fixture({url:'https://www.douyin.com/video/9999999999999999999'});await assert.rejects(saveReviewedVideo(x.tab,review),/SOURCE_PAGE_MISMATCH/);assert.equal(x.calls(),0);});
test('unknown soundtrack does not block save',async()=>{const x=fixture();const out=await saveReviewedVideo(x.tab,{...review,audioReview:'unknown',audioEvidence:''});assert.equal(out.status,'saved_pending_qc');assert.equal(x.calls(),1);});
test('ambiguous players do not guess first',async()=>{const f=fixture();const x=fixture({rows:[f.good,f.good]});await assert.rejects(saveReviewedVideo(x.tab,review),/PLAYER_NOT_UNIQUE_OR_READY/);assert.equal(x.calls(),0);});
test('player changed before save',async()=>{const f=fixture();const x=fixture({fresh:{...f.good,videoWidth:640}});await assert.rejects(saveReviewedVideo(x.tab,review),/PLAYER_CHANGED/);assert.equal(x.calls(),0);});
test('missing local result fails',async()=>{const x=fixture({returnValue:null});await assert.rejects(saveReviewedVideo(x.tab,review),/NO_LOCAL_FILE_PATH/);});
