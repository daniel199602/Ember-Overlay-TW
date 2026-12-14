// 在 Node 載入實際的設定元件，替換儲存與音訊裝置，避免測試碰觸真實音檔。
const assert = require("node:assert/strict");
const code = require("@babel/core").transformFileSync(require.resolve("../src/components/Settings/SoundLibrary.js"), {
  babelrc:false, configFile:false, presets:["@babel/preset-react"],
  plugins:["@babel/plugin-proposal-class-properties","@babel/plugin-transform-modules-commonjs"],
}).code;
const records = new Map();
const urls = new Set();
const store = {
  async iterate(callback){ for(const clip of records.values())callback(clip); },
  async setItem(id,clip){ records.set(id,clip); },
  async removeItem(id){ records.delete(id); },
};
const output = {};
const settings=new Map();
const listeners=new Set();
const alarm={};
const cooldown={};
const bard={};
const storage={setItem:(k,v)=>settings.set(k,v),getItem:k=>settings.get(k),removeItem:k=>settings.delete(k)};
require("node:vm").runInNewContext(require("@babel/core").transformFileSync(require.resolve("../src/services/MultiTargetAlarm.js"),{
  babelrc:false,configFile:false,plugins:["@babel/plugin-transform-modules-commonjs"],
}).code,{exports:alarm,window:{localStorage:storage}});
require("node:vm").runInNewContext(require("@babel/core").transformFileSync(require.resolve("../src/services/CooldownSound.js"),{
  babelrc:false,configFile:false,plugins:["@babel/plugin-proposal-class-properties","@babel/plugin-transform-modules-commonjs"],
}).code,{exports:cooldown,require:()=>store,window:{localStorage:storage}});
require("node:vm").runInNewContext(require("@babel/core").transformFileSync(require.resolve("../src/services/BardSongTracker.js"),{
  babelrc:false,configFile:false,plugins:["@babel/plugin-transform-modules-commonjs"],
}).code,{exports:bard,window:{localStorage:storage,dispatchEvent(){}},Event:class {}});
require("node:vm").runInNewContext(code,{
  exports: output,
  require:name=>name.endsWith("BardSongTracker")?bard:name.endsWith("ExtraSettingsText")?(text=>text):name.endsWith("CooldownSound")?cooldown:name.endsWith("SoundStore")?store:name.endsWith("MultiTargetAlarm")?alarm:name.endsWith("LocalizationService")?{getEffectName:String,getoGCDSkillName:String}:require(name),
  window:{
    addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn),
    localStorage:{setItem:(k,v)=>settings.set(k,v),getItem:k=>settings.get(k),removeItem:k=>settings.delete(k)},
    crypto:require("node:crypto").webcrypto},
  URL:{createObjectURL(){const id=Symbol();urls.add(id);return id;},revokeObjectURL(id){urls.delete(id);}},
  Audio:class {async play(){} pause(){this.stopped=true;}},
});
async function mount(){
  const view=new output.default({skills:["123"],useTTS:true,dots:["248"],debuffs:[2586]});
  view.setState=patch=>Object.assign(view.state,patch);
  await view.componentDidMount();
  return view;
}
(async()=>{
  let view=await mount();
  const add=async name=>{
    view.upload({files:[{name,size:128,type:"audio/wav"}]});
    await new Promise(resolve=>setImmediate(resolve));
  };
  await add("invalid.txt");assert.equal(records.size,0);
  await add("one.wav");await add("one.wav");assert.equal(records.size,2);
  const [first,second]=view.state.clips;
  await view.preview(first);assert.equal(view.audio.volume,0.5);
  const old=view.audio;await view.preview(second);
  assert.ok(old.stopped);assert.equal(urls.size,1);
  settings.set(alarm.alarmKey,second.id+"/50");
  settings.set(alarm.effectKey,"[2586]");
  view.syncChoice();
  assert.equal(view.state.effects[2586],second.id);
  // 測試共用設定、指定音檔、關閉，以及重新跟隨；保留舊版的明確配對。
  const field=id=>view.soundSelect(id,"effect",true).props.children[1];
  const choose=(id,value)=>field(id).props.onChange({target:{value}});
  const effective=()=>alarm.resolveEffectSounds(alarm.readEffectSounds(),["248","2586",1193]);
  assert.equal(field(248).props.value,"inherit");
  choose("default",first.id);
  assert.equal(effective()[248],first.id);
  assert.equal(effective()[2586],second.id);
  choose(248,"");
  choose("default",second.id);
  assert.equal(effective()[248],undefined);
  assert.equal(effective()[1193],second.id);
  choose(248,"inherit");assert.equal(effective()[248],second.id);
  choose("default",first.id);
  const select=view.soundSelect(248,"Dot",true).props.children[1];
  select.props.onChange({target:{value:first.id}});
  assert.equal(alarm.readEffectSounds()[248],first.id);
  view.render();
  view.changeCooldown(map=>{map.default=first.id;map[123]=second.id;});

  view.commitVolume(second,{value:"37"});
  await new Promise(resolve=>setImmediate(resolve));
  view.componentWillUnmount();assert.equal(urls.size,0);
  view=await mount();assert.equal(view.state.effects[2586],second.id);assert.equal(view.state.effects[248],first.id);assert.equal(view.state.clips[1].volume,37);
  await view.preview(view.state.clips[1]);assert.equal(view.audio.volume,0.37);
  assert.equal(view.state.cooldowns[123],second.id);await view.save(second,true);assert.equal(view.state.cooldowns[123],"");assert.equal(view.state.cooldowns.default,first.id);assert.equal(effective()[2586],undefined);assert.equal(effective()[1193],first.id);
  assert.equal(alarm.readEffectSounds()[248],first.id);
  view.soundSelect(248,"Dot",true).props.children[1].props.onChange({target:{value:""}});
  assert.equal(effective()[248],undefined);assert.equal(field(248).props.value,"");assert.equal(records.size,1);assert.equal(urls.size,0);
  store.setItem=async()=>{throw Error("quota");};
  await add("fail.wav");assert.ok(view.state.error);assert.equal(view.state.clips.length,1);
  view.componentWillUnmount();
  assert.equal(listeners.size,0);
  console.log("Sound library checks passed");
})().catch(error=>{console.error(error);process.exitCode=1;});
