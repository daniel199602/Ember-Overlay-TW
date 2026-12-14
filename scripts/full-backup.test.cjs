// 以兩套隔離儲存模擬 ACT 本機站及 Pages，不讀取任何實際音檔或設定。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync("src/services/FullBackup.js");
const api = import("data:text/javascript;base64," + source.toString("base64"));
global.window = {crypto:require("node:crypto").webcrypto};
global.FileReader = class {
 async readAsDataURL(file) {
  this.result = "data:audio/ogg;base64,"+Buffer.from(await file.arrayBuffer()).toString("base64");
  this.onload();
 }
};
const raw = fs.readFileSync("src/data/Settings.js","utf8");
const defaults = vm.runInNewContext(raw.slice(raw.indexOf("const default_settings"), raw.indexOf("class Settings"))+"\ndefault_settings;");
function db() {
 const map = new Map();
 return {map,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),keys:()=>[...map.keys()]};
}
function device(secret) {
 const cache=db(),library=db(),storage=db();
 const settings={settings:JSON.parse(JSON.stringify(defaults)),async loadSettings(){this.settings=JSON.parse(cache.getItem("settings_cache"));}};
 settings.settings.discord.url=secret;
 cache.setItem("settings_cache",JSON.stringify(settings.settings));
 storage.setItem("history","local-only");
 return {cache,library,storage,settings,keys:{bard:"bard",names:"names",effects:"fx",display:"display",cooldowns:"cd"},
  readCooldowns:()=>JSON.parse(storage.getItem("cd")||"{}"),readEffects:()=>JSON.parse(storage.getItem("fx")||'{"sounds":{}}').sounds};
}
function clip(id,volume) {
 return {id,name:"提醒.ogg",volume,file:new Blob([Uint8Array.of(0,255,volume,3)],{type:"audio/ogg"})};
}
function origin(){
 const a=device("source-secret");
 const latest=JSON.parse(a.cache.getItem("settings_cache"));
 latest.spells_mode.dots=["2586"];
 latest.spells_mode.spells=[123];
 latest.interface.zoom=130;
 latest.custom.css="/* 主題 */";
 a.cache.setItem("settings_cache",JSON.stringify(latest));
 a.library.setItem("one",clip("one",0));a.library.setItem("two",clip("two",97));
 a.storage.setItem("cd",JSON.stringify({default:"one",123:""}));
 a.storage.setItem("fx",JSON.stringify({sounds:{default:"two",2586:"one"}}));
 a.storage.setItem("bard",JSON.stringify({enabled:true,clip:"two",cut114:11}));
 a.storage.setItem("display",JSON.stringify({enabled:true,scale:95}));
 a.storage.setItem("names",JSON.stringify([{type:"skill",id:"123",en:"Skill",act:"測試"}]));
 return a;
}
test("兩個來源之間完整往返，保留音檔 ID、音量、個別選擇與目的端密鑰",async()=>{
 const {snapshot,pack,restore,unpack,previousKey}=await api;
 const a=origin(),b=device("dest-secret");
 b.library.setItem("old",clip("old",24));
 const text=await pack(await snapshot(a));
 assert.ok(!text.includes("source-secret")&&!text.includes("local-only"));
 const preview=await unpack(text);
 assert.equal(preview.clips.length,2);
 assert.deepEqual(b.library.keys(),["old"]);
 await restore(b,text);
 assert.equal(b.settings.settings.discord.url,"dest-secret");
 assert.equal(b.settings.settings.interface.zoom,130);
 assert.deepEqual(b.settings.settings.spells_mode.dots,["2586"]);
 assert.deepEqual(b.library.keys(),["one","two"]);
 assert.deepEqual(JSON.parse(b.storage.getItem("bard")),{enabled:true,clip:"two",cut114:11});
 assert.equal(b.library.getItem("one").volume,0);
 assert.deepEqual([...new Uint8Array(await b.library.getItem("two").file.arrayBuffer())],[0,255,97,3]);
 assert.equal(b.storage.getItem("history"),"local-only");
 const again=await snapshot(b);
 assert.deepEqual({...again,created:preview.created},preview);
 const old=b.cache.getItem(previousKey);
 assert.ok(!old.includes("dest-secret"));
 await restore(b,old);
 assert.deepEqual(b.library.keys(),["old"]);
 assert.equal(b.settings.settings.interface.zoom,100);
});
test("拒絕損壞、未知版本、重複 ID、遺漏配對與危險欄位",async()=>{
 const {snapshot,pack,unpack}=await api;
 const data=await snapshot(origin());
 const text=await pack(data);
 await assert.rejects(unpack(text.replace("提醒","竄改")),/校驗/);
 await assert.rejects(unpack("not json"));
 for(const patch of [{version:2},{clips:[]},{clips:[data.clips[0],data.clips[0]]},{display:JSON.parse('{"__proto__":{}}')},{settings:{}}]){
  await assert.rejects(pack({...data,...patch}));
 }
});
test("儲存空間不足及中途寫入失敗可復原，不破壞目的端",async()=>{
 const {snapshot,pack,restore}=await api;
 const text=await pack(await snapshot(origin()));
 for(const [area,failAt] of [["cache",1],["library",2],["storage",3],["cache",2]]){
  const b=device("dest-secret");
  b.library.setItem("old",clip("old",55));
  const original=b[area].setItem;
  let writes=0;
  b[area].setItem=(k,v)=>{if(++writes===failAt)throw Error("quota");return original(k,v);};
  await assert.rejects(restore(b,text));
  assert.deepEqual(b.library.keys(),["old"]);
  assert.equal(b.settings.settings.interface.zoom,100);
  assert.equal(b.settings.settings.discord.url,"dest-secret");
  assert.deepEqual(b.readCooldowns(),{});
 }
});
test("音效儲存事件不重播舊 Redux 指令，完成後只重載一次",()=>{
 const code=fs.readFileSync("src/services/TabSyncService.js","utf8").replace("export default new TabSyncService();","new TabSyncService();");
 let reloads=0;
 const sync=vm.runInNewContext(code,{window:{location:{reload(){reloads++;}}}});
 const handler=sync.createStorageListener({});
 handler({key:"ember.multitarget.sounds.v2"});
 assert.equal(reloads,0);
 handler({key:"ember.tw.restored",newValue:"123"});
 assert.equal(reloads,1);
});

// 只使用模擬剪貼簿，避免測試覆蓋使用者原本複製的資料。
test("一鍵複製完整文字，拒絕時相容複製，再失敗則全選並提示",async()=>{
 const {code}=require("@babel/core").transformFileSync("src/components/Settings/Backup.js",{
  babelrc:false,configFile:false,presets:["@babel/preset-react"],plugins:["@babel/plugin-transform-modules-commonjs","@babel/plugin-proposal-class-properties"]
 });
 const ctx={exports:{},require:name=>name.endsWith("ExtraSettingsText")?(text=>text):name==="react"?require("react"):{},navigator:{},document:{}};
 vm.runInNewContext(code+"\nexports.CopyBackup=CopyBackup;",ctx);
 const text=await (await api).pack(await (await api).snapshot(origin()));
 for(const scenario of ["native","fallback","absent","denied","throws"]){
  let copied="",selection="";
  const button=new ctx.exports.CopyBackup({text});
  button.setState=(patch,after)=>{Object.assign(button.state,patch);if(after)after();};
  button.field.current={focus(){},select(){selection=this.value;},blur(){}};
  ctx.navigator.clipboard=scenario==="absent"?undefined:{async writeText(value){
   if(scenario!=="native")throw Error("blocked");
   copied=value;
  }};
  ctx.document.execCommand=action=>{
   assert.equal(action,"copy");
   if(scenario==="throws")throw Error("blocked");
   if(scenario==="denied")return false;
   copied=selection;
   return true;
  };
  await button.copy();
  if(["denied","throws"].includes(scenario)){
   assert.equal(button.state.status,"manual");assert.equal(selection,text);assert.equal(copied,"");
  }else{
   assert.equal(button.state.status,"done");assert.equal(copied,text);
   assert.equal((await (await api).unpack(copied)).clips.length,2);
  }
 }
});
test("技能別名、其他語言、學習開關及舊版備份",async()=>{
 const {pack,snapshot,restore}=await api;
 const a=origin(), b=device("dest");
 const data=await snapshot(a);
 delete data.learnNames;
 await restore(b,await pack(data));
 assert.equal((await snapshot(b)).learnNames,true);
 data.learnNames=false;
 Object.assign(data.names[0],{aliases:["簡稱"],other:["別語言"]});
 await restore(b,await pack(data));
 assert.equal((await snapshot(b)).learnNames,false);
 assert.deepEqual((await snapshot(b)).names,data.names);
 data.names[0].aliases=[{}];
 await assert.rejects(pack(data));
});
