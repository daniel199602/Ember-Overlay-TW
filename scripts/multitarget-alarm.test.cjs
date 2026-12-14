// 模擬 ACT 事件與瀏覽器音訊介面，使用真實追蹤器計算警告時機，不播放使用者音檔。
const assert = require("node:assert/strict");
const read = name => import("data:text/javascript;base64,"+require("node:fs").readFileSync(require.resolve("../src/services/"+name+".js")).toString("base64"));
(async()=>{
  const {default:Alarm}=await read("MultiTargetAlarm");
  const {MultiTargetTracker}=await read("MultiTargetTracker");
  let now=0,plays=0,reject=false;
  const urls=new Set();
  global.URL.createObjectURL=()=>{const id=Symbol();urls.add(id);return id;};
  global.URL.revokeObjectURL=id=>assert.ok(urls.delete(id));
  global.Audio=class {
    play(){plays++;return reject?Promise.reject(Error("permission")):Promise.resolve();}
    pause(){this.paused=true;}
  };
  const tracker=new MultiTargetTracker(()=>now);
  const alarm=new Alarm();
  const store={getItem:async id=>({id,volume:37,file:{}})};
  await alarm.load(store,{248:"a"});
  const a="40000001",b="40000002";
  const state={internal:{character_id:0x10000001},settings:{spells_mode:{dots:[248],debuffs:[1193]}}};
  const log=(type,...args)=>tracker.handleLog([type,"time",...args],state);
  const gain=(id,effect="F8")=>log("26",effect,"Test","15","10000001","Me",id,"Boss");
  const target=(id,value)=>log("261","Change",id,"IsTargetable",value);
  const tick=()=>alarm.update(tracker.snapshot(),tracker.inCombat);
  tracker.setEnabled(true);gain(a);gain(b);target(a,"True");target(b,"True");
  now=9000;tick();assert.equal(plays,0);now=10000;
  tick();const first=alarm.audio;
  assert.equal(first.volume,0.37);assert.equal(first.loop,true);
  now=16000;tick();gain(a);tick();assert.equal(alarm.audio,first);assert.equal(plays,1);
  target(b,"False");tick();assert.ok(first.paused);assert.equal(urls.size,0);
  target(b,"True");tick();assert.equal(plays,2);
  log("04",b);tick();assert.equal(urls.size,0);
  gain(a,"4A9");now=32000;gain(a);tick();assert.equal(urls.size,0);
  await alarm.load(store,{248:"a",1193:"a"});tick();assert.equal(plays,3);
  alarm.muted=true;tick();assert.equal(urls.size,0);
  alarm.muted=false;tick();log("260","1","0");tick();assert.equal(urls.size,0);
  log("260","1","1");tick();assert.ok(alarm.audio);
  tracker.remove(tracker.snapshot().find(r=>r.effectId===1193).key);tick();assert.equal(urls.size,0);
  now+=11000;tick();assert.ok(alarm.audio);
  log("25",a);tick();assert.equal(urls.size,0);
  gain(a);now+=16000;tick();assert.equal(urls.size,0);
  target(a,"True");tick();assert.ok(alarm.audio);
  log("33","0","40000005");tick();assert.equal(urls.size,0);
  // 舊的讀取完成後不能取代新音檔，播放遭拒時不能持續重試。
  let complete;
  const old=alarm.load({getItem:()=>new Promise(resolve=>{complete=resolve;})},{248:"old"});
  await alarm.load(store,{248:"new"});complete({id:"old"});await old;
  assert.equal(alarm.effects.get(248).id,"new");
  gain(a);target(a,"True");now+=16000;reject=true;tick();await Promise.resolve();
  assert.ok(alarm.error);const attempts=plays;tick();assert.equal(plays,attempts);
  assert.equal(urls.size,0);reject=false;await alarm.load(store,{248:"retry"});tick();
  assert.ok(alarm.audio);alarm.reset();assert.equal(urls.size,0);
  // 同檔多目標合併，異檔依序播放，補上其中一項後維持另一項。
  const warn=effectId=>({effectId,targetable:true,status:"warning"});
  await alarm.load(store,{248:"same",1193:"same"});
  alarm.update([warn(248),warn(1193)],true);
  assert.ok(alarm.audio.loop);assert.equal(urls.size,1);
  await alarm.load(store,{248:"one",1193:"two"});
  const both=[warn(248),warn(1193)];
  alarm.update(both,true);assert.equal(alarm.clip.id,"one");assert.equal(alarm.audio.loop,false);
  alarm.audio.onended();alarm.update(both,true);assert.equal(alarm.clip.id,"two");
  alarm.update([warn(1193)],true);assert.ok(alarm.audio.loop);assert.equal(urls.size,1);
  alarm.reset();assert.equal(urls.size,0);
  // 木人實測：API 固定回傳 false，角色仍持續造成單體傷害。
  tracker.clear();await alarm.load(store,{248:"dummy"});gain(a);now+=16000;
  const api={callHandler:(message,done)=>done({combatants:JSON.parse(message).ids.map(ID=>({ID,IsTargetable:false}))})};
  const strike=(source="10000001")=>{
    const line=["21","t",source,"Me","07","Attack",a,"Test","714003","1B090000"];
    line[46]="1";tracker.handleLog(line,state);
  };
  tracker.checkTargets(api);strike("10000002");tick();assert.ok(!alarm.audio);
  strike();tick();assert.ok(alarm.audio);
  now+=3000;tracker.checkTargets(api);tick();assert.ok(alarm.audio);
  // 換打 B 超過五秒，A 仍有連續查詢證據，不能因停手就暫停。
  gain(b);now+=2001;tracker.checkTargets(api);tick();assert.ok(alarm.audio);
  for(let i=0;i<5;i++){now+=2000;tracker.checkTargets(api);tick();assert.ok(alarm.audio);}
  assert.equal(tracker.snapshot().find(r=>r.targetId===parseInt(b,16)).status,"paused");
  now+=4600;tick();assert.ok(!alarm.audio);
  tracker.checkTargets(api);
  strike();tick();assert.ok(alarm.audio);log("34",a,"Test",a,"Test","00");tick();assert.ok(!alarm.audio);
  target(a,"False");strike();now+=2200;tracker.checkTargets(api);tick();assert.ok(!alarm.audio);
  target(a,"True");now+=2200;tracker.checkTargets(api);tick();assert.ok(alarm.audio);
  gain(a,"4A9");gain(b);tracker.forgetActor(parseInt(a,16));tick();
  assert.deepEqual(tracker.snapshot().map(r=>r.targetId),[parseInt(b,16)]);
  gain(a);assert.equal(tracker.snapshot().length,2);assert.ok(alarm.effects.has(248));
  // 選用本機 ACT 檔案重播，以實測 API 診斷值補入戰鬥記錄沒有的部分。
  if(process.argv[2]){
    tracker.clear();await alarm.load(store,{2586:"dummy"});state.settings.spells_mode.debuffs=[2586];
    const lines=require("node:readline").createInterface({input:require("node:fs").createReadStream(process.argv[2]),crlfDelay:Infinity});
    const alerts=new Set();let starts=0;
    for await(const raw of lines){
      if(raw.startsWith("02|"))state.internal.character_id=parseInt(raw.split("|")[2],16);
      if(!/^\d+\|2026-12-14T01:3[3-6]:/.test(raw))continue;
      const line=raw.split("|");
      now=Date.parse(line[1]);
      tracker.handleLog(line,state);
      tracker.checkTargets(api);
      const prior=alarm.audio;
      tick();
      if(!prior&&alarm.audio)starts++;
      if(alarm.audio)for(const r of tracker.snapshot())if(r.recentHit&&r.remaining<=5)alerts.add(r.remaining===0?"expired":"warning");
    }
    assert.ok(alerts.has("warning")&&alerts.has("expired")&&starts>0);
    console.log("Dummy replay with simulated API false:",starts,"alert starts, warning and expiry verified");
    alarm.reset();
  }
  // 回放換目標的實際 21 / 26 時序，查詢回覆不在 ACT 日誌內，固定模擬 false。
  if(process.argv[3]){
    tracker.clear();
    state.settings.spells_mode.debuffs=[2586];
    const lines=require("node:readline").createInterface({input:require("node:fs").createReadStream(process.argv[3]),crlfDelay:Infinity});
    const ids=new Set();
    for await(const raw of lines){
      const line=raw.split("|");
      if(!line[1] || !line[1].startsWith("2026-12-14T03:30:"))continue;
      if(line[0]==="26" && line[2]==="A1A")state.internal.character_id=parseInt(line[5],16);
      if(line[0]==="21" && line[4]==="5F3A")state.internal.character_id=parseInt(line[2],16);
      now=Date.parse(line[1]);
      tracker.handleLog(line,state);
      tracker.checkTargets(api);
      const active=tracker.snapshot().filter(r=>r.recentHit && r.remaining>0);
      if(active.length>=2)for(const r of active)ids.add(r.targetId);
    }
    console.log("Switch replay: concurrent confirmed targets across batches",ids.size);
    assert.ok(ids.size>=2);
  }
  console.log("Merged audio, expiry, transitions, combat, removal and error checks passed");
})().catch(error=>{console.error(error);process.exitCode=1;});
