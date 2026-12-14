// 用可控的時間模擬 260，確認換目標、ACT 結算與重複通知不會重設手動狀態。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
test("空白技能區不載入更新說明，新增技能後可正常渲染",()=>{
 const React=require("react");
 const {code}=require("@babel/core").transformFileSync("src/components/Parser/SpellGrid.js",{
  configFile:false,babelrc:false,presets:["@babel/preset-react"],plugins:["@babel/plugin-transform-modules-commonjs"]
 });
 const out={};
 new Function("exports","require",code)(out,name=>{
  if(name.endsWith("OverlayInfo"))assert.fail("不應載入更新說明");
  if(name.endsWith("EmberComponent"))return React.Component;
  if(name.endsWith("/Spell"))return ()=>React.createElement("span",null,"timer");
  return name.startsWith(".")?{}:require(name);
 });
 const settings={spells_per_row:3,designer:{skill:{},general:{}}};
 const render=spells=>require("react-dom/server").renderToStaticMarkup(React.createElement(out.default,{settings,spells}));
 assert.match(render({}),/<div[^>]*class="\s*spell-grid"[^>]*><\/div>/);
 assert.match(render({a:{subtype:"skill",cooldown:10}}),/timer/);
});
const source = fs.readFileSync("src/services/SpellVisibility.js","utf8").replaceAll("export ","");
function setup() {
 const timers=new Map(), changes=[];
 const {combatSignal,SpellVisibility}=new Function("setTimeout","clearTimeout",source+"\nreturn {combatSignal,SpellVisibility}")(
  (fn,delay)=>{timers.set(fn,delay);return fn},fn=>timers.delete(fn));
 const view=new SpellVisibility(value=>changes.push(value));
 return {view,changes,timers,combatSignal,
  send:(game,act="0",isImported=false)=>combatSignal.read({line:["260","time",act,game],isImported}),
  expire:()=>{for(const fn of timers.keys()){timers.delete(fn);fn()}}};
}

test("初始小圓點、遊戲進戰、延遲五秒與快速重新進戰",()=>{
 const {view,send,changes,timers,expire}=setup();
 view.configure(true,true,5,false);
 send("1");
 send("0","1");
 assert.deepEqual([...timers.values()],[5000]);
 send("true");
 assert.equal(timers.size,0);
 expire();
 assert.equal(changes.at(-1),false);
 send("false","1");
 expire();
 assert.equal(changes.at(-1),true);
});
test("重複、缺欄、匯入事件不覆蓋手動操作，卸載釋放訂閱與計時器",()=>{
 const {view,send,changes,timers,expire,combatSignal}=setup();
 send("1");
 view.configure(true,true,5,false);
 assert.equal(changes.at(-1),false);
 view.manual(true);
 send("1");send(undefined);send("0","1",true);
 assert.deepEqual(changes,[false,true]);
 send("0");
 view.manual(true);
 view.manual(false);
 send("0");expire();
 assert.equal(changes.at(-1),false);
 send("1");send("0");
 view.dispose();
 assert.equal(timers.size,0);
 assert.equal(combatSignal.listeners.size,0);
});
test("自動功能可分別關閉，支援零秒，編輯排版時保持展開",()=>{
 const {view,send,changes}=setup();
 view.configure(false,false,5,false);
 view.manual(true);send("1");
 assert.equal(changes.at(-1),true);
 view.configure(true,true,0,false);
 send("0");
 assert.equal(changes.at(-1),true);
 view.configure(true,true,0,true);
 send("1");send("0");
 assert.equal(changes.at(-1),false);
 view.configure(true,false,0,false);
 send("1");send("0");
 assert.equal(changes.at(-1),false);
});
