import {createRequire} from "node:module";import {mkdtemp,rm,cp,readFile,writeFile} from "node:fs/promises";import {tmpdir} from "node:os";import {resolve,join} from "node:path";import assert from "node:assert/strict";import {spawn} from "node:child_process";import net from "node:net";import {PLATFORMS,yesterdayShanghai} from "../../extension/simple-core.js";
const {chromium}=createRequire(import.meta.url)(process.env.BLACKLIGHT_PLAYWRIGHT||"playwright");const tmp=await mkdtemp(join(tmpdir(),"blacklight-simple-")),root=join(tmp,"extension");
await cp(resolve("extension"),root,{recursive:true});
const manifest=JSON.parse(await readFile(join(root,"manifest.json"),"utf8"));
manifest.host_permissions.push("http://127.0.0.1/*");await writeFile(join(root,"manifest.json"),JSON.stringify(manifest));
const port=await new Promise((ok,fail)=>{const s=net.createServer();s.on("error",fail);s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>ok(p))})});
const ORIGIN="http://127.0.0.1:"+port,op="fixture-operator-"+"a".repeat(40),wk="fixture-worker-"+"b".repeat(40),device="fixture-browser";
const proc=spawn("python3",["relay/server.py","--port",String(port),"--db",join(tmp,"test.sqlite")],{env:{...process.env,BLACKLIGHT_OPERATOR_TOKEN:op,BLACKLIGHT_WORKER_TOKEN:wk},stdio:["ignore","pipe","pipe"]});
await new Promise((ok,fail)=>{proc.stdout.once("data",ok);proc.once("exit",c=>fail(Error("relay exited "+c)));setTimeout(()=>fail(Error("relay startup timeout")),10000).unref()});
let rpcId=0;async function call(name,args){const r=await fetch(ORIGIN+"/mcp",{method:"POST",headers:{"Authorization":"Bearer "+op,"Content-Type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:++rpcId,method:"tools/call",params:{name,arguments:args}})});const b=await r.json();if(b.result?.isError)throw Error(JSON.stringify(b));return b.result.structuredContent}
async function waitJob(id){const end=Date.now()+45000;while(Date.now()<end){const j=await call("get_task_status",{job_id:id});if(!["queued","running"].includes(j.state))return j;await new Promise(r=>setTimeout(r,250))}throw Error("job timed out "+id)}

const ctx=await chromium.launchPersistentContext(tmp,{channel:"chromium",headless:true,args:["--no-sandbox","--disable-extensions-except="+root,"--load-extension="+root,"--disable-background-networking"]});
const gid="000000000000001",ids=["0000000000000001","0000000000000002","0000000000000003"],day=yesterdayShanghai();
try{
 const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent("serviceworker",{timeout:15000});const extensionId=new URL(worker.url()).hostname;
 await ctx.route(/^https?:\/\//,async route=>{const u=new URL(route.request().url());if(u.origin===ORIGIN)return route.continue();const p=Object.values(PLATFORMS).find(x=>x.origin===u.origin&&x.path===u.pathname);
 if(p)return route.fulfill({contentType:"text/html;charset=utf-8",body:`<!doctype html><meta charset=utf-8><div class="account-info"><span class="name">模拟账号-${p.name}</span></div><input type=file id=video accept="video/mp4"><input placeholder="${p.name==="抖音"?"作品标题":p.name==="微信视频号"?"短标题":"请输入稿件标题"}"><div id="work-description-edit" class="input-editor ql-editor" contenteditable="true" data-slate-editor="true" style="min-height:20px"></div><button id="publish">${p.submit[0]}</button><script>document.querySelector('#publish').onclick=()=>document.body.dataset.clicked=String(1+Number(document.body.dataset.clicked||0));</script>`});
 if(u.hostname==="www.life-data.cn"&&u.pathname==="/product/my/chain/list")return route.fulfill({contentType:"text/html;charset=utf-8",body:`<meta charset=utf-8><div class="byted-radio-tag byted-radio-tag-checked">昨天</div><div>${day} 至 ${day}</div><table><thead><tr><th aria-colindex="1">商品</th><th aria-colindex="2">商品成交金额<button><span class="byted-TableQueryTrigger-Down_active"></span></button></th><th aria-colindex="3">商品成交券数<button></button></th></tr></thead><tbody>${ids.map((id,i)=>`<tr><td aria-colindex="1">测试券${i+1} ID: ${id}</td><td aria-colindex="2">${30-i*10}</td><td aria-colindex="3">${3-i}</td></tr>`).join("")}</tbody></table>`});
 if(u.hostname==="life.douyin.com"&&u.pathname==="/p/goods-list")return route.fulfill({contentType:"text/html;charset=utf-8",body:"<meta charset=utf-8>已有来客页面"});
 if(u.hostname==="life.douyin.com"&&u.pathname==="/p/tobias/goods/detail"&&ids.includes(u.searchParams.get("product_id")))return route.fulfill({contentType:"text/html;charset=utf-8",body:`<meta charset=utf-8><main class="life-core-layout-content"><div><label>商品名称</label><p>测试券${ids.indexOf(u.searchParams.get("product_id"))+1}</p></div><div><label>售价</label><p>20元</p></div><div><label>商品售卖日期</label><p>测试日期</p></div><div><label>商品头图</label><img src="https://life.douyin.com/mock.png" width="20" height="20"></div><div data-id="actualAmount" poilist="123"></div><div data-id="poiList">已选择1家适用门店<table><tbody><tr><td>测试门店</td></tr></tbody></table></div></main>`});
 if(u.hostname==="life.douyin.com"&&u.pathname==="/mock.png")return route.fulfill({contentType:"image/png",body:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvl8AAAAASUVORK5CYII=","base64")});
 return route.abort()});
 const pages={};for(const [k,p] of Object.entries(PLATFORMS)){pages[k]=await ctx.newPage();await pages[k].goto(p.origin+p.path)}
 const ranking=await ctx.newPage();await ranking.goto("https://www.life-data.cn/product/my/chain/list?groupid="+gid);
 const laike=await ctx.newPage();await laike.goto("https://life.douyin.com/p/goods-list?groupid="+gid);
 const panel=await ctx.newPage();await panel.goto("chrome-extension://"+extensionId+"/simple.html");
 await panel.locator(".platform").nth(3).waitFor();await panel.waitForFunction(()=>document.querySelector("#accountNote").textContent.includes("复用现有标签"));
 await panel.locator("#video").setInputFiles({name:"test.mp4",mimeType:"video/mp4",buffer:Buffer.from("fixture video bytes")});
 for(const b of await panel.locator(".platform input[type=checkbox]").all())await b.check();
 await panel.locator("#remoteSection summary").click();
 await panel.locator("#stageVideo").click();await panel.waitForFunction(()=>document.querySelector("#assetStatus").textContent.includes("asset_id:"));
 const asset=(await panel.locator("#assetStatus").textContent()).match(/[a-f0-9]{64}/)[0];
 await panel.locator("#relayUrl").fill(ORIGIN);await panel.locator("#deviceId").fill(device);await panel.locator("#workerToken").fill(wk);await panel.locator("#connectRelay").click();
 await panel.waitForFunction(()=>document.querySelector("#relayStatus").textContent.includes("等待任务"),null,{timeout:20000});
 let dev;for(let i=0;i<40;i++){dev=(await call("get_devices",{})).devices.find(x=>x.device_id===device);if(dev?.asset_id===asset)break;await new Promise(r=>setTimeout(r,250))}
 assert.equal(dev.asset_id,asset);assert.equal(Object.keys(dev.accounts).length,4);
 const initial=ctx.pages().length;
 const rank=await call("get_top_products",{device_id:device,request_id:"fixture-top3",limit:3,details:true,screenshots:false});
 const r=await waitJob(rank.job_id);assert.equal(r.state,"succeeded",JSON.stringify(r));assert.equal(r.result.data.products.length,3);assert.equal(r.result.data.details_status,"complete");assert.equal(r.result.data.products[2].product_id,ids[2]);console.log("rank dispatch ms:",r.dispatch_ms,"run ms:",r.run_ms);
 const args={device_id:device,request_id:"fixture-publish",asset_id:asset,platforms:Object.keys(PLATFORMS),accounts:dev.accounts,mode:"prepare"};
 const prep=await call("publish_video",args);const pr=await waitJob(prep.job_id);assert.equal(pr.state,"succeeded",JSON.stringify(pr));for(const p of Object.values(pages))assert.equal(await p.locator("body").getAttribute("data-clicked"),null);
 const denied=await call("publish_video",{...args,request_id:"fixture-denied",mode:"publish"});assert.equal((await waitJob(denied.job_id)).state,"needs_attention");
 for(const p of Object.values(pages))assert.equal(await p.locator("body").getAttribute("data-clicked"),null);
 await panel.locator("#allowRemotePublish").check();
 const pub=await call("publish_video",{...args,request_id:"fixture-authorized",mode:"publish"});const u=await waitJob(pub.job_id);assert.equal(u.state,"unknown");assert(u.result.data.every(x=>x.state==="submitted_unverified"&&x.public_url===null));
 for(const p of Object.values(pages))assert.equal(await p.locator("body").getAttribute("data-clicked"),"1");
 const repeat=await call("publish_video",{...args,request_id:"fixture-authorized",mode:"publish"});assert.equal(repeat.job_id,pub.job_id);
 const dup=await call("publish_video",{...args,request_id:"fixture-duplicate",mode:"publish"});assert.equal((await waitJob(dup.job_id)).state,"needs_attention");
 for(const p of Object.values(pages))assert.equal(await p.locator("body").getAttribute("data-clicked"),"1");
 assert.equal(ctx.pages().length,initial);console.log("PASS: remote MCP -> local Chrome Top3 and four-platform prepare, explicit submit gate, unknown result, duplicate guard, existing sessions");

}catch(e){console.error(e);try{const p=ctx.pages().find(x=>x.url().includes("simple.html"));console.error("progress:",await p?.locator("#progress").textContent(),"results:",await p?.locator("#results").textContent())}catch{}process.exitCode=1}
finally{await ctx.close();proc.kill();await new Promise(r=>proc.once("exit",r));await rm(tmp,{recursive:true,force:true})}
