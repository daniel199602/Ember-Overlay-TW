const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const source = fs.readFileSync("src/services/DebuffDisplay.js");
const display = import("data:text/javascript;base64," + source.toString("base64"));

test("預設停用且不改動原版技能資料", async () => {
 const {readDisplay,cooldownRows} = await display;
 assert.equal(readDisplay().enabled,false);
 assert.equal(readDisplay().scale,100);
 const spells = Object.freeze({a:{subtype:"dot"},b:{subtype:"debuff"},c:{subtype:"skill"},d:{subtype:"buff"},e:{subtype:"dot",party:true}});
 assert.deepEqual(Object.keys(cooldownRows(spells)),["c","d","e"]);
 assert.equal(Object.keys(spells).length,5);
});

test("同名編號在移除及刷新後穩定，清空後重設",async () => {
 const {TargetGroups} = await display;
 const groups = new TargetGroups();
 const row = targetId => ({targetId,targetName:"木人"});
 const first = groups.update([row(4),row(5),row(4)]);
 assert.equal(first[0].rows.length,2);
 assert.equal(groups.update([row(5)])[0].label,"木人 ②");
 assert.deepEqual(groups.update([row(6),row(5)]).map(x=>x.label),["木人 ②","木人 ③"]);
 groups.update([]);
 assert.equal(groups.update([row(6)])[0].label,"木人");
});

test("警示邊界及轉場、未知、離場靜默",async () => {
 const {warningLevel} = await display;
 assert.deepEqual([5.1,5,3.1,3,0].map(remaining=>warningLevel({remaining})),["normal","warn","warn","urgent","expired"]);
 for (const row of [{status:"unknown"},{status:"paused"},{present:false}]) {
  assert.equal(warningLevel({...row,remaining:0}),"idle");
 }
});

// 用專案已安裝的 Babel 載入正式元件，伺服器渲染時只略過樣式匯入。
test("三種排版、單目標名稱、暫停和取消追蹤按鈕", async () => {
 const React = require("react");
 const {renderToStaticMarkup} = require("react-dom/server");
 const model = await display;
 const {code} = require("@babel/core").transformFileSync("src/components/Parser/DebuffGrid.js",{
  babelrc:false,configFile:false,presets:["@babel/preset-react"],plugins:["@babel/plugin-transform-modules-commonjs","@babel/plugin-proposal-class-properties"]
 });
 const exports = {};
 require("node:vm").runInNewContext(code,{exports,require:name=>name.endsWith("ExtraSettingsText")?(text=>text):name==="react"?React:name.endsWith(".css")?{}:model});
 const row = {key:"1",targetName:"木人",effectName:"死亡烙印",effectId:2586,duration:60,remaining:3};
 const render = layout => renderToStaticMarkup(React.createElement(exports.default,{
  groups:[{id:1,label:"木人",rows:[row]}],layout,options:model.defaults,onRemove:()=>{}
 }));
 for (const layout of ["normal","compact","icon"]) {
  const html = render(layout);
  assert.match(html,/db-urgent/);
  assert.match(html,/取消追蹤 木人/);
  assert.doesNotMatch(html,/db-name/);
  assert.equal(html.includes("db-strip"),layout!=="icon");
  assert.equal(html.includes("db-effect"),layout==="normal");
 }
 row.status = "paused";
 assert.match(render("icon"),/暫停/);
 assert.match(render("icon"),/db-idle/);
});

// 啟用時僅標示容器，不寫入尺寸或縮放。卸載時移除標示讓原版主題恢復。
test("移除外框不修改倍率，卸載後恢復主題", () => {
 const {code} = require("@babel/core").transformFileSync("src/components/Parser/MultiTargetPanel.js",{
  babelrc:false,configFile:false,presets:["@babel/preset-react"],plugins:["@babel/plugin-transform-modules-commonjs","@babel/plugin-proposal-class-properties"]
 });
 const context={exports:{},require:name=>name.endsWith("ExtraSettingsText")?(text=>text):name==="react"?require("react"):{}};
 require("node:vm").runInNewContext(code+"\nexports.Area = SpellArea;",context);
 const area=new context.exports.Area({});
 const attrs=new Map();
 const container={setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)};
 area.root.current={closest:s=>s==="#container"?container:null};
 area.componentDidMount();
 assert.equal(attrs.get("data-db-enabled"),"true");
 area.componentWillUnmount();
 assert.equal(attrs.size,0);
 const css=fs.readFileSync("src/styles/components/parser/debuff-grid.css","utf8");
 assert.ok(css.includes("box-shadow: none") && !css.includes("--db-fit"));
});
