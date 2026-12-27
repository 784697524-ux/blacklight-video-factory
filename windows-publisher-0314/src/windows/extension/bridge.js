// The native host returns only job metadata, bounded media blocks and durable ACKs.
export async function execute(packet,windowId,call,runLocal,queryLocal,display) {
  const {job,run}=packet;
  const state={id:job.id,action:job.action,title:job.title,platforms:job.platforms,
    receipts:{...job.receipts},results:{...job.results},phase:'running'};
  const rpc=(op,extra={})=>call({op,id:job.id,run,...extra});
  const io={
    windowId,
    check:()=>rpc('check'),
    chunk:(slot,offset)=>rpc('chunk',{slot,offset}),
    async receipt(data) {
      const platform=data.platform;
      await rpc('receipt',{platform,data});
      state.receipts[platform]={...state.receipts[platform],...data,time:Math.floor(Date.now()/1000)};
      display(state);
    },
    async result(platform,data) {
      await rpc('result',{platform,data});
      state.results[platform]=data;
      display(state);
    }
  };
  display(state);
  let error='';
  try {
    await io.check();
    if(job.action!=='query') {
      if(!['upload','publish'].includes(job.action))throw Error('无法识别的本机任务');
      await runLocal(job,io);
    }
    const platforms=job.platforms.filter(p=>['submitted','unknown','intent'].includes(state.receipts[p]?.state) ||
      (job.action==='query' && ['bilibili','wechat'].includes(p) && state.receipts[p]?.state==='blocked'));
    if(job.action!=='upload'&&platforms.length) {
      state.phase='querying';
      display(state);
      await queryLocal({...job,action:'query',confirm_publish:false,platforms,
        receipts:state.receipts,results:state.results},{windowId,check:io.check,result:io.result});
    }
  }catch(e){error=String(e?.message||e||'本机任务中断').slice(0,350);}
  await rpc('done',{error});
  state.phase=error?'interrupted':'finished';
  state.note=error;
  display(state);
  return state;
}
