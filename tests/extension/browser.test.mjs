import {createRequire} from "node:module";import {mkdtemp,rm} from "node:fs/promises";import {tmpdir} from "node:os";import {resolve,join} from "node:path";import assert from "node:assert/strict";import {PLATFORMS,requiredGuards} from "../../extension/core.js";
const require=createRequire(import.meta.url);const {chromium}=require(process.env.BLACKLIGHT_PLAYWRIGHT||"playwright");
const root=resolve("extension"),tmp=await mkdtemp(join(tmpdir(),"blacklight-browser-"));
const uploadTask={title:"离线测试",description:"模拟描述",tags:["试验","团购"],aiGenerated:true,category:"知识",promotion:{mode:"product",id:"0000000000000001",name:"虚构券"}};
const ctx=await chromium.launchPersistentContext(tmp,{...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{channel:"chromium"}),headless:true,args:["--no-sandbox","--disable-extensions-except="+root,"--load-extension="+root,"--disable-background-networking","--disable-sync"]});
let blocked=0;
try{
 const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent("serviceworker",{timeout:15000});const extensionId=new URL(worker.url()).hostname;
 await ctx.route(/^https?:\/\//,async route=>{
  const u=new URL(route.request().url());const p=Object.values(PLATFORMS).find(x=>x.origin===u.origin&&x.path===u.pathname);
  if(!p){blocked++;return route.abort()}
  const title = p.name==="抖音"?'placeholder="作品标题"':p.name==="微信视频号"?'placeholder="短标题"':'placeholder="请输入稿件标题"';
  await route.fulfill({contentType:"text/html;charset=utf-8",body:`<!doctype html><meta charset=utf-8><div id="account">测试账号-${p.name}</div><input id="v" type=file accept="video/mp4"><input id="cv" type=file accept="image/png"><input id="ch" type=file accept="image/png"><input id="title" ${title}><div id="work-description-edit" contenteditable=true class="input-editor ql-editor" data-slate-editor=true style="min-height:20px"></div><textarea id="tags"></textarea><input id="category"><input id="ai" type=checkbox><button id="chooseProduct">0000000000000001</button><button id="chooseLocation">虚构商场</button><div id="selectedProduct"></div><div id="selectedName"></div><div id="promotion"></div><div id="ready">已上传</div><button id="publish">${p.submit[0]}</button><script>let n=0;document.querySelector('#publish').onclick=()=>{n++; document.body.dataset.clicked=n};document.querySelector('#chooseProduct').onclick=()=>{document.querySelector('#selectedProduct').textContent='0000000000000001';document.querySelector('#selectedName').textContent='虚构券';document.querySelector('#promotion').textContent='团购'};document.querySelector('#chooseLocation').onclick=()=>{document.querySelector('#selectedName').textContent='虚构商场';document.querySelector('#promotion').textContent='位置'};</script>`})
 });
 const platformPages={};for(const [k,p] of Object.entries(PLATFORMS)){const page=await ctx.newPage();await page.goto(p.origin+p.path);platformPages[k]=page}
 const duplicate=await ctx.newPage();await duplicate.goto(PLATFORMS.douyin.origin+PLATFORMS.douyin.path);await duplicate.locator("#account").evaluate(el=>el.textContent="另一个测试账号");
 const panel=await ctx.newPage();await panel.goto("chrome-extension://"+extensionId+"/panel.html");await panel.locator(".target").first().waitFor();
 const dySelect=panel.locator(".target select").first();assert.equal(await dySelect.inputValue(),"","两个抖音编辑页时不得默认选账号");const exactTabId=await panel.evaluate(async()=>{const tabs=await chrome.tabs.query({url:"https://creator.douyin.com/creator-micro/content/upload"});const matches=[];for(const t of tabs){const [r]=await chrome.scripting.executeScript({target:{tabId:t.id},func:()=>document.querySelector("#account")?.textContent});if(r.result==="测试账号-抖音")matches.push(t.id)}if(matches.length!==1)throw Error("模拟账号不唯一");return matches[0]});await dySelect.selectOption(String(exactTabId));
 await panel.evaluate(async ({platforms,task})=>{
  for(const [k,p] of Object.entries(platforms)){const steps=[{action:"file",selector:"#v",file:"video"},{action:"file",selector:"#cv",file:"coverV"},{action:"file",selector:"#ch",file:"coverH"},{action:"fill",selector:"#title",key:"title"},{action:"fill",selector:"#work-description-edit",key:"description"},{action:"fill",selector:"#tags",key:"tags"},{action:"check",selector:"#ai"},{action:"fill",selector:"#category",key:"category"}];
   if(k==="douyin")steps.push({action:"selectExact",selector:"#chooseProduct",key:"productId"});
   const guards={video:{selector:"#v",kind:"fileName",key:"videoName"},coverV:{selector:"#cv",kind:"fileName",key:"coverVName"},coverH:{selector:"#ch",kind:"fileName",key:"coverHName"},title:{selector:"#title",kind:"equals",key:"title"},description:{selector:"#work-description-edit",kind:"contains",key:"description"},tags:{selector:"#tags",kind:"allTags",key:"tagsArray"},ai:{selector:"#ai",kind:"checked"},category:{selector:"#category",kind:"equals",key:"category"},productId:{selector:"#selectedProduct",kind:"equals",key:"productId"},productName:{selector:"#selectedName",kind:"equals",key:"productName"},promotionMode:{selector:"#promotion",kind:"equals",key:"promotionMode"},ready:{selector:"#ready",kind:"present"}};
   await chrome.storage.local.set({["profile:"+k]:{platform:k,account:{selector:"#account",expected:"测试账号-"+p.name},steps,guards,submit:{selector:"#publish",text:p.submit[0]}}});
  }
 },{platforms:PLATFORMS,task:uploadTask});
 for(const [id,ext,type] of [["video","mp4","video/mp4"],["coverV","png","image/png"],["coverH","png","image/png"]])await panel.locator("#"+id).setInputFiles({name:id+"."+ext,mimeType:type,buffer:Buffer.from("offline test file")});
 await panel.locator("#title").fill(uploadTask.title);await panel.locator("#description").fill(uploadTask.description);await panel.locator("#tags").fill(uploadTask.tags.join("\n"));await panel.locator("#ai").selectOption("true");await panel.locator("#category").fill(uploadTask.category);await panel.locator("#mode").selectOption("product");await panel.locator("#productId").fill(uploadTask.promotion.id);await panel.locator("#promoName").fill(uploadTask.promotion.name);
 for(const b of await panel.locator(".target input").all())await b.check();await panel.locator("#confirm").check();
 const initial=ctx.pages().length;
 await panel.locator("#inspect").click();await panel.waitForFunction(()=>document.querySelector("#log").textContent.includes("B站：账号匹配"),null,{timeout:30000});
 await panel.locator("#prepare").click();await panel.waitForFunction(()=>{const v=document.querySelector("#log").textContent;return v.includes("B站 已准备")||v.includes("停止：")},null,{timeout:60000});assert((await panel.locator("#log").textContent()).includes("B站 已准备"),"真实 Fixture 准备未完成");
 for(const [k,p] of Object.entries(platformPages))assert.equal(await p.locator("body").getAttribute("data-clicked"),null,k+" prepared must never submit");
 await panel.locator("#submit").click();await panel.waitForFunction(()=>{const v=document.querySelector("#log").textContent;return v.includes("B站 已点击一次")||v.includes("停止：")},null,{timeout:30000});assert((await panel.locator("#log").textContent()).includes("B站 已点击一次"),"真实 Fixture 提交未完成");
 for(const k of Object.keys(PLATFORMS))assert.equal(await platformPages[k].locator("body").getAttribute("data-clicked"),"1");
 await panel.locator("#submit").click();await panel.waitForFunction(()=>document.querySelector("#log").textContent.includes("已尝试提交"),null,{timeout:30000});
 for(const k of Object.keys(PLATFORMS))assert.equal(await platformPages[k].locator("body").getAttribute("data-clicked"),"1");
 assert.equal(ctx.pages().length,initial);assert.equal(await duplicate.locator("body").getAttribute("data-clicked"),null,"另一个抖音账号不得投稿");
 console.log("PASS: 原 Chrome 会话四平台离线模拟，上传三种文件、准确团购商品 ID、回读、每端只提交一次、未创建新业务标签。");
}catch(e){console.error(e);try{const p=ctx.pages().find(x=>x.url().includes("panel.html"));console.error(await p?.locator("#log").textContent())}catch{}process.exitCode=1}
finally{await ctx.close();await rm(tmp,{recursive:true,force:true})}
