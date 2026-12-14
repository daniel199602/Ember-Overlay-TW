// 使用真實技能資料，儲存與 ACT 事件皆隔離，避免接觸使用者設定。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const React = require("react");
const render = require("react-dom/server").renderToStaticMarkup;
const data = {Effects:require("../src/data/game/effects.json"),oGCDSkills:require("../src/data/game/ogcd-skills.json")};
const code = fs.readFileSync("src/services/EffectNameService.js","utf8").replace(/^import .*;/,"").replace("export default","return");
function setup(rows=[]) {
 const db = new Map([["ember-effect-name-candidates",JSON.stringify(rows)]]);
 let sync, writes=0;
 const storage = {getItem:k=>db.get(k),setItem(k,v){writes++;db.set(k,v)}};
 const service = new Function("SkillData","localStorage","window",code)(data,storage,{addEventListener(k,fn){sync=fn}});
 return {service,db,sync,writes:()=>writes,emit:line=>service.collectLogLine({line},16)};
}
test("僅收集本人，技能及效果同 ID 獨立，重複命中不寫入",()=>{
 const {service:s,emit,writes}=setup();
 emit(["21","","11","","3","隊友"]);
 emit(["26","","3","隊友","","11"]);
 emit(["21","","10","","3!","錯誤"]);
 assert.equal(writes(),0);
 let count=0;
 const off=s.subscribe(()=>count++);
 emit(["21","","10","","3","疾跑"]);
 emit(["22","","10","","3","疾跑"]);
 off();
 emit(["30","","3","測試狀態","","10"]);
 assert.equal(count,1);
 assert.equal(writes(),2);
 assert.deepEqual(s.getEntries().map(e=>e.key),["skill:3","effect:3"]);
});
test("已內建中文的 Debuff、多語、同名 ID、別名及無編號標籤",()=>{
 const {service:s,emit}=setup();
 const log=name=>emit(["26","","A1A",name,"","10"]);
 log("死亡烙印");
 s.setAliases("effect:2586","死烙、烙印,死烙");
 log("デスデザイン");
 const [opt]=s.options("debuff",[]);
 assert.equal(opt.value,"2586");
 for(const text of ["death's design","死亡烙印","死烙","デスデザイン","2586"]) assert.ok(opt["data-terms"].includes(text));
 assert.equal(s.options("dot",[]).length,0);
 assert.ok(!opt.text.includes("2586"));
});
test("未施放可直接新增別名，搜尋不會寫入整個資料庫",()=>{
 const {service:s,emit,writes}=setup();
 assert.equal(s.catalog().get("skill:3").en,"Sprint");
 assert.equal(writes(),0);
 s.setAliases("skill:3","衝刺");
 assert.equal(s.getEntries().length,1);
 assert.equal(s.options("skill",[{value:"3",text:"Sprint"}])[0].text,"衝刺 · Sprint");
 emit(["21","","10","","3","疾跑"]);
 assert.deepEqual(s.getEntries()[0].aliases,["衝刺"]);
});
test("舊紀錄可搜尋，跨視窗開關及刪除同步",()=>{
 const {service:s,emit,db,sync}=setup([{type:"skill",id:"3",en:"Sprint",act:"衝刺"}]);
 assert.ok(s.options("skill",[{value:"3",text:"Sprint"}])[0]["data-terms"].includes("衝刺"));
 db.set(s.toggleKey,"false");
 db.set(s.storageKey,"[]");
 sync({key:s.toggleKey});
 emit(["22","","10","","3","疾跑"]);
 assert.equal(s.getEntries().length,0);
 s.save(s.entries,true);
 emit(["22","","10","","3","疾跑"]);
 assert.equal(s.getEntries().length,1);
});

// 使用專案實際 React 元件與下拉選單，確認名稱更新不改動監控 ID。
test("管理頁呈現分類與別名，已開啟的個人及隊伍選單立即更新",()=>{
 const {service:s,emit}=setup();
 function component(file) {
  const source = require("@babel/core").transformFileSync("src/components/Settings/"+file+".js",{
   configFile:false,babelrc:false,presets:["@babel/preset-react"],plugins:["@babel/plugin-transform-modules-commonjs"]
  }).code;
  const out={};
  new Function("exports","require",source)(out,key=>{
   if(!key.startsWith("."))return key.startsWith("react-simple")||key.startsWith("sortable")?{}:require(key);
   if(key.endsWith("ExtraSettingsText"))return text=>text;
   if(key.endsWith("EffectNameService"))return s;
   return {getSettingText:()=>"",getSettingsSubsectionText:()=>"測試"};
  });
  return out.default;
 }
 const Page=component("ChineseNames"), Section=component("Screen/Section");
 const settings=["debuffs","party_debuffs"].map(k=>({key_path:"spells_mode."+k,type:"select",value:()=>[],options:()=>[]}));
 const section=new Section();
 section.props={data:{settings}};
 let updates=0;
 section.forceUpdate=()=>updates++;
 global.document={querySelectorAll:()=>[]};
 try {section.componentDidMount()} finally {delete global.document}
 emit(["26","","A1A","死亡烙印","","10"]);
 s.setAliases("effect:2586","死烙");
 assert.equal(updates,2);
 const html=render(React.createElement(Page));
 for(const word of ["死亡烙印","死烙","Debuff","RPR"]) assert.ok(html.includes(word));
 for(const field of section.render().props.children[2].props.children){
  const {search,options}=field.props.children[1].props;
  assert.equal(search(options,"死烙")[0].value,"2586");
  assert.equal(search(options,"Death's Design")[0].value,"2586");
 }
 section.componentWillUnmount();
 assert.equal(s.listeners.size,0);
});
