// 使用實際設定元件和語言檔。隔離 ACT、儲存與音效，切換語言時不重新載入模組。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const React = require("react");
const render = require("react-dom/server").renderToStaticMarkup;
const messages = require("../src/constants/ExtraSettingsLocales.json");
const schema = fs.readFileSync("src/constants/SettingsSchema.js","utf8").split("const theme_options")[0];
const languages = Array.from(schema.matchAll(/value\s*:\s*"([a-z]+)"/g),m=>m[1]);
let language = "cn";
const mocks = {
 "ExtraSettingsLocales.json":messages,
 LocalizationService:{getLanguage:()=>language,getoGCDSkillName:String},
 DebuffDisplay:{readDisplay:()=>({layout:"normal",gap:6,scale:100,size:40,power:50,warn:"#ffff00",urgent:"#ff0000",expired:"#ffffff"})},
 DebuffGrid:()=>null,
 EffectNameService:{catalog:()=>new Map(),getEntries:()=>[],enabled:true}
};
function load(path) {
 const out={};
 const {code}=require("@babel/core").transformFileSync("src/"+path+".js",{
  configFile:false,babelrc:false,presets:["@babel/preset-react"],
  plugins:["@babel/plugin-transform-modules-commonjs","@babel/plugin-proposal-class-properties"]
 });
 new Function("exports","require","window",code)(out,key=>{
  if(["react","semantic-ui-react"].includes(key))return require(key);
  return mocks[key.split("/").pop()] || {};
 },{location:{origin:"https://example.test"}});
 return out;
}
const i18n=load("services/ExtraSettingsText");
mocks.ExtraSettingsText=i18n;
mocks.BardSongTracker=load("services/BardSongTracker");
const t=i18n.default;
const pages=["DebuffSettings","SoundLibrary","ChineseNames","Backup","BardSettings"].map(page=>load("components/Settings/"+page).default);
test("原版全部介面語言均有譯文，未知語言回退英文",()=>{
 assert.equal(languages.length,10);
 for(const [key,row] of Object.entries(messages)){
  for(const lang of languages){
   if(lang!=="cn")assert.ok(row[lang]?.trim(),key+lang);
   assert.equal(t(key,lang),lang==="cn"?key:row[lang]);
  }
 }
 assert.equal(t("技能名稱管理","zz"),"Skill names");
 assert.equal(t("自訂名稱.ogg","fr"),"自訂名稱.ogg");
});
test("五頁隨介面切換，備份預覽與音檔名稱不互相影響",()=>{
 const views=pages.map(Page=>new Page({}));
 const titles=["Debuff 監控","自訂音效庫","技能名稱管理","完整備份與還原","吟遊詩人歌曲監控"];
 views[4].state.bard={...views[4].state.bard,enabled:true};
 views[1].state.clips=[{id:"one",name:"自訂音效庫.ogg",file:{size:1024},volume:50}];
 views[3].state.result={text:"test",importing:true,data:{created:0,settings:{spells_mode:{spells:[],dots:[],debuffs:[]}},clips:[],names:[]}};
 for(language of [...languages,"cn"]){
  views.forEach((view,i)=>{
   const html=render(view.render()).replaceAll("&amp;","&");
   assert.ok(html.includes(t(titles[i])),language+titles[i]);
   if(i===1)assert.ok(html.includes("自訂音效庫.ogg") && !html.includes(t(titles[4])));
   if(i===4)assert.ok(html.includes("bard-warning") && html.includes("bard-switch") && html.includes(t("切歌時剩餘")));
   if(i===3)assert.ok(html.includes(t("確認還原")));
   if(language==="en")assert.doesNotMatch(html.replaceAll("自訂音效庫.ogg",""),/[一-龥]/);
  });
 }
});
