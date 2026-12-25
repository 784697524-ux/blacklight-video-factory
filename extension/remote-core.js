export function relayOrigin(value) {
  const u=new URL(String(value).trim());
  const local=['127.0.0.1','localhost'].includes(u.hostname);
  if((u.protocol!=='https:'&&!(local&&u.protocol==='http:'))||u.username||u.password||u.search||u.hash||u.pathname!=='/')throw Error('仅接受 HTTPS 服务器根地址；HTTP 仅用于本机开发测试');
  return u.origin;
}
export function relayPermission(origin){const u=new URL(relayOrigin(origin));return u.protocol+"//"+u.hostname+"/*"}
export function deviceName(value){const s=String(value).trim();if(!/^[A-Za-z0-9_-]{1,64}$/.test(s))throw Error('设备名只允许英文、数字、下划线和短横线');return s}
export function remoteJob(job){
 if(!job||!/^[a-f0-9]{32}$/.test(job.id)||!['get_top_products','publish_video'].includes(job.kind)||typeof job.claim_token!=='string'||!job.args||typeof job.args!=='object')throw Error('收到未知任务，禁止执行');
 return job;
}
export function jobOutcome(kind,data){
 if(kind==='get_top_products')return data?.details_status==='partial'?'needs_attention':'succeeded';
 if(!Array.isArray(data)||!data.length)return 'failed';
 if(data.some(p=>p.state==='submitted_unverified'||p.state==='unknown'))return 'unknown';
 return data.every(p=>p.state==='prepared'&&p.ready!==false)?'succeeded':'needs_attention';
}
export function sizeSafeResult(data,max=12*1024*1024){
 const amount=()=>new TextEncoder().encode(JSON.stringify(data)).byteLength;
 if(amount()<=max)return data;
 if(data?.products){for(const p of data.products)if(p.screenshot){delete p.screenshot;p.screenshot_status='超过回传大小，截图未上传；请在本地导出'}}
 if(amount()>max)throw Error('结果超过传输上限，请缩小排名范围后按需查询');
 return data;
}
export async function relayRequest(origin,token,path,body){
 if(!/^\/api\/worker\/(claim|jobs\/[a-f0-9]{32}\/finish)$/.test(path))throw Error('未知任务接口');
 const r=await fetch(origin+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
 const x=await r.json().catch(()=>({error:'服务器未返回 JSON'}));
 if(!r.ok)throw Error('服务器 '+r.status+'：'+String(x.error||'请求被拒绝').slice(0,200));
 return x;
}
