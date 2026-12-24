import {createRequire} from "node:module";import {mkdtemp,rm} from "node:fs/promises";import {tmpdir} from "node:os";import {resolve,join} from "node:path";import assert from "node:assert/strict";import {PLATFORMS,yesterdayShanghai} from "../../extension/simple-core.js";
const {chromium}=createRequire(import.meta.url)(process.env.BLACKLIGHT_PLAYWRIGHT||"playwright");const tmp=await mkdtemp(join(tmpdir(),"blacklight-simple-")),root=resolve("extension");
const ctx=await chromium.launchPersistentContext(tmp,{channel:"chromium",headless:true,args:["--no-sandbox","--disable-extensions-except="+root,"--load-extension="+root,"--disable-background-networking"]});
const gid="000000000000001",ids=["0000000000000001","0000000000000002"],day=yesterdayShanghai();
try{
 const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent("serviceworker",{timeout:15000});const extensionId=new URL(worker.url()).hostname;
 await ctx.route(/^https?:\/\//,async route=>{const u=new URL(route.request().url());const p=Object.values(PLATFORMS).find(x=>x.origin===u.origin&&x.path===u.pathname);
 if(p)return route.fulfill({contentType:"text/html;charset=utf-8",body:`<!doctype html><meta charset=utf-8><div class="account-info"><span class="name">模拟账号-${p.name}</span></div><input type=file id=video accept="video/mp4"><input placeholder="${p.name==="抖音"?"作品标题":p.name==="微信视频号"?"短标题":"请输入稿件标题"}"><div id="work-description-edit" class="input-editor ql-editor" contenteditable="true" data-slate-editor="true" style="min-height:20px"></div><button id="publish">${p.submit[0]}</button><script>document.querySelector('#publish').onclick=()=>document.body.dataset.clicked=String(1+Number(document.body.dataset.clicked||0));</script>`});
 if(u.hostname==="www.life-data.cn"&&u.pathname==="/product/my/chain/list")return route.fulfill({contentType:"text/html;charset=utf-8",body:`<meta charset=utf-8><div class="byted-radio-tag byted-radio-tag-checked">昨天</div><div>${day} 至 ${day}</div><table><thead><tr><th aria-colindex="1">商品</th><th aria-colindex="2">商品成交金额<button><span class="byted-TableQueryTrigger-Down_active"></span></button></th><th aria-colindex="3">商品成交券数<button></button></th></tr></thead><tbody>${ids.map((id,i)=>`<tr><td aria-colindex="1">测试券${i+1} ID: ${id}</td><td aria-colindex="2">${20-i*10}</td><td aria-colindex="3">${2-i}</td></tr>`).join("")}</tbody></table>`});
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
 const initial=ctx.pages().length;
 await panel.locator("#prepare").click();await panel.waitForFunction(()=>document.querySelector("#progress").textContent.includes("B站：素材和已填写字段准备完成"),null,{timeout:30000});
 for(const p of Object.values(pages))assert.equal(await p.locator("body").getAttribute("data-clicked"),null);
 await panel.locator("#publish").click();await panel.waitForFunction(()=>document.querySelector("#progress").textContent.includes("B站：已点击发布"),null,{timeout:30000});
 for(const p of Object.values(pages))assert.equal(await p.locator("body").getAttribute("data-clicked"),"1");
 await panel.locator("#publish").click();await panel.waitForFunction(()=>document.querySelector("#progress").textContent.includes("已有此视频任务"),null,{timeout:30000});
 for(const p of Object.values(pages))assert.equal(await p.locator("body").getAttribute("data-clicked"),"1");
 // Real browser fixture: if the platform disables the submit button,
 // keep the already uploaded draft and allow recheck without a second file upload.
 for(const b of (await panel.locator(".platform input[type=checkbox]").all()).slice(1))await b.uncheck();
 await pages.douyin.reload();await pages.douyin.locator("#publish").evaluate(e=>e.disabled=true);
 await panel.locator("#video").setInputFiles({name:"second.mp4",mimeType:"video/mp4",buffer:Buffer.from("second independent fixture video")});
 await panel.locator("#publish").click();await panel.waitForFunction(()=>document.querySelector("#progress").textContent.includes("平台发布按钮仍不可用"),null,{timeout:30000});
 assert.equal(await pages.douyin.locator("body").getAttribute("data-clicked"),null);
 assert.equal(await pages.douyin.locator("#video").evaluate(e=>e.files[0].name),"second.mp4");
 await pages.douyin.locator("#publish").evaluate(e=>e.disabled=false);
 await panel.locator("#publish").click();await panel.waitForFunction(()=>document.querySelector("#progress").textContent.includes("抖音：已点击发布"),null,{timeout:30000});
 assert.equal(await pages.douyin.locator("body").getAttribute("data-clicked"),"1");
 await panel.locator("#screenshots").uncheck();
 await panel.locator("#limit").fill("2");await panel.locator("#rank").click();await panel.waitForFunction(()=>document.querySelector("#results").textContent.includes("详情 完整"),null,{timeout:40000});
 assert((await panel.locator("#results").textContent()).includes(ids[1]));
 assert.equal(ctx.pages().length,initial);assert(laike.url().includes(ids[1]));
 console.log("PASS: simplified panel – video-only four-platform prepare/publish, duplicate lock, ranking and two product details on existing tabs.");
}catch(e){console.error(e);try{const p=ctx.pages().find(x=>x.url().includes("simple.html"));console.error("progress:",await p?.locator("#progress").textContent(),"results:",await p?.locator("#results").textContent())}catch{}process.exitCode=1}
finally{await ctx.close();await rm(tmp,{recursive:true,force:true})}
