// 使用正式的冷卻與播報邏輯，替換外部語音、IndexedDB 與音訊裝置。
const assert = require("node:assert/strict");
const babel = require("@babel/core");
const vm = require("node:vm");
const spoken = [], sounds = [], urls = new Set();
let choices = {}, blocked = false, delayed;
const store = {
  async getItem(id) {
    if (id==="missing") return null;
    if (id==="pending") return new Promise(resolve=>{delayed=resolve;});
    return {file:id,volume:37};
  }
};
const mocks = {
  SoundStore:store,
  TTSService:{saySpell(key){spoken.push(key);}},
  store:{getState:()=>({internal:{character_level:100}})}
};
function load(name) {
  const output = {};
  const result = babel.transformFileSync(require.resolve("../src/services/"+name+".js"),{
    babelrc:false,configFile:false,parserOpts:{plugins:["optionalChaining"]},plugins:["@babel/plugin-proposal-class-properties","@babel/plugin-transform-modules-commonjs"]
  });
  vm.runInNewContext(result.code,{
    exports:output,require:key=>mocks[key.split("/").pop()]||{},
    window:{localStorage:{getItem:()=>JSON.stringify(choices)}},
    URL:{createObjectURL:file=>{urls.add(file);return file;},revokeObjectURL:url=>urls.delete(url)},
    Audio:class {
      play(){
        if(blocked){this.onerror();return Promise.reject(Error("denied"));}
        sounds.push(this);return Promise.resolve();
      }
      pause(){this.paused=true;}
    }
  });
  return output.default;
}
const wait=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
  mocks.CooldownSound=load("CooldownSound");
  const service=load("SpellService");
  service.setSettings(true,true,"warning",5);
  let serial=0;
  function add(id,subtype="skill",party=false) {
    const key="k"+(++serial);
    service.spells[key]={type:subtype==="skill"?"skill":"effect",subtype,id,party,remaining:3,cooldown:3,time:new Date(Date.now()+3000),debuff:subtype==="debuff",dot:subtype==="dot"};
    return key;
  }
  // 同一冷卻在門檻與歸零時只應提醒一次。未選音效時保留原版 TTS。
  const normal=add(100);
  service.updateCooldowns();assert.deepEqual(spoken,[normal]);
  choices={default:"clip",102:"other",103:"",104:"missing"};
  const key=add(101);
  service.updateCooldowns();service.spells[key].time=new Date(Date.now()-1);service.updateCooldowns();
  await wait();assert.equal(sounds.length,1);assert.equal(sounds[0].loop,false);
  assert.equal(sounds[0].volume,0.37);assert.equal(sounds[0].src,"clip");
  sounds[0].onended();assert.equal(urls.size,0);
  add(102);const tts=add(103),missing=add(104),party=add(105,"skill",true);
  service.updateCooldowns();await wait();
  assert.equal(sounds[1].src,"other");assert.deepEqual(spoken,[normal,tts,party,missing]);
  // 同一 ID 的技能與狀態分開。提前警告、移除與觸發事件均不能讓個人 DoT／Debuff 出聲。
  const dot=add(102,"dot"),debuff=add(103,"debuff");
  service.updateCooldowns();service.processProcTTS(dot);service.processProcTTS(debuff);
  const lostDot=add(110,"dot"),lostDebuff=add(111,"debuff");
  service.processSpells({},{[lostDot]:true,[lostDebuff]:true},{});
  await wait();assert.equal(sounds.length,2);assert.equal(spoken.length,4);
  blocked=true;const failed=add(106);service.updateCooldowns();await wait();
  assert.deepEqual(spoken,[normal,tts,party,missing,failed]);
  blocked=false;choices.default="pending";add(107);service.updateCooldowns();
  service.stop();delayed({file:"late",volume:40});await wait();
  assert.equal(urls.size,0);assert.ok(sounds[1].paused);assert.equal(sounds.length,2);
  service.setSettings(false,true,"zero",5);choices.default="clip";
  const disabled=add(108);service.spells[disabled].time=new Date(Date.now()-1);service.updateCooldowns();
  await wait();assert.equal(sounds.length,2);assert.equal(spoken.length,5);
  service.setSettings(true,true,"zero",5);const zero=add(109);
  service.updateCooldowns();await wait();assert.equal(sounds.length,2);
  service.spells[zero].time=new Date(Date.now()-1);service.updateCooldowns();await wait();
  assert.equal(sounds.length,3);service.stop();assert.equal(urls.size,0);
  console.log("Cooldown: threshold, zero, deduplication, overrides, DoT/Debuff exclusion, fallback and disposal passed");
})().catch(error=>{console.error(error);process.exitCode=1;});
