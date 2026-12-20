const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const read=name=>import("data:text/javascript;base64,"+fs.readFileSync("src/services/"+name+".js").toString("base64"));
const player=0x10000001;
const line=(type,time,...args)=>({line:[String(type),new Date(time).toISOString(),"10000001","Me",...args]});

test("本人死亡與復活只依有效且未過期的 HP 和死亡事件判斷",async()=>{
 const life=(await read("PlayerLife")).default;
 life.reset();
 let stops=0;
 const unsubscribe=life.onDeath(()=>stops++);
 life.read(line(25,100),player+1);
 life.read({...line(25,100),isImported:true},player);
 life.read(line(37,101,"00",""),player);
 assert.equal(life.dead,false);
 life.read(line(37,102,"01","0"),player);
 life.read(line(25,103),player);
 life.read(line(38,101,"00","500"),player);
 life.read(line(26,104,"Raise"),player);
 life.read(line(39,105,"500"),player+1);
 assert.equal(life.dead,true);
 assert.equal(stops,1);
 life.read(line(39,106,"500"),player);
 assert.equal(life.dead,false);
 life.read(line(25,107),player);
 assert.equal(stops,2);
 unsubscribe();
 life.read(line(37,108,"0","500"),player);
 assert.equal(life.dead,false);
 life.read(line(38,109,"0","0"),player);
 assert.equal(stops,2);
 life.reset();
 assert.equal(life.dead,false);
});

test("多目標面板死亡立即停音，計時與列保留，復活按當下警告及靜音設定恢復",async()=>{
 const life=(await read("PlayerLife")).default;
 const Alarm=(await read("MultiTargetAlarm")).default;
 const row={effectId:1,targetable:true,status:"warning"};
 const tracker={enabled:true,effects:new Map(),inCombat:true,foldExpired(){},checkTargets(){},snapshot:()=>[row],record(){},setEnabled(){},history:[]};
 const mocks={react:require("react"),PlayerLife:life,MultiTargetAlarm:Alarm,MultiTargetTracker:tracker,
  DebuffDisplay:{readDisplay:()=>({enabled:true}),TargetGroups:class {update(rows){return rows;}}}};
 const {code}=require("@babel/core").transformFileSync("src/components/Parser/MultiTargetPanel.js",{
  configFile:false,babelrc:false,presets:["@babel/preset-react"],plugins:["@babel/plugin-transform-modules-commonjs","@babel/plugin-proposal-class-properties"]
 });
 const out={};
 new Function("exports","require","window",code)(out,key=>mocks[key.split("/").pop()]||{},{addEventListener(){},removeEventListener(){}});
 const view=new out.default({});
 view.setState=changes=>Object.assign(view.state,changes);
 let playing=false;
 global.Audio=class {play(){playing=true;} pause(){playing=false;}};
 await view.alarm.load({getItem:async()=>({volume:50,file:new Blob(["clip"])})},{1:"clip"});
 view.componentDidMount();
 assert.equal(playing,true);
 life.read(line(25,200),player);
 assert.equal(playing,false);
 row.status="expired";
 view.refresh();
 assert.equal(view.state.groups[0],row);
 assert.equal(playing,false);
 life.read(line(38,201,"0","700"),player);
 view.refresh();
 assert.equal(playing,true);
 life.read(line(25,202),player);
 row.status="normal";
 life.read(line(39,203,"700"),player);
 view.refresh();
 assert.equal(playing,false);
 view.alarm.muted=true;
 row.status="warning";
 view.refresh();
 assert.equal(playing,false);
 view.componentWillUnmount();
});
