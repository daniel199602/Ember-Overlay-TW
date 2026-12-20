// 用合成 ACT Log 驗證資料邏輯；整合測試使用專案已有的 Babel，不需啟動 React 或 ACT。
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
(async () => {
  const src = fs.readFileSync(path.join(__dirname,'../src/services/MultiTargetTracker.js'),'utf8');
  const { MultiTargetTracker } = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  let now = 1000;
  const tracker = new MultiTargetTracker(() => now);
  const state = {internal:{mode:'spells',character_id:0x10000001,current_zone_id:1},settings:{spells_mode:{dots:['1871'],debuffs:['1872']}}};
  const A = '40000001', B = '40000002', S = '10000001';
  const log = (...line) => tracker.handleMessage('LogLine',{line},state);
  const gain = (id, effect='74F', source=S, duration='30') => log('26','time',effect,'Dia',duration,source,'Me',id,'Same name','00');
  const loss = (id, effect='74F') => log('30','time',effect,'Dia','0',S,'Me',id,'Same name','00');
  const rows = () => tracker.snapshot();
  const row = id => rows().find(r=>r.targetId===parseInt(id,16));
  let count = 0;
  const check = (label, fn) => {fn(); count++; console.log('PASS '+label);};
  check('disabled by default',()=>{gain(A);assert.equal(rows().length,0);});
  tracker.setEnabled(true);
  check('only selected personal effect',()=>{gain(A,'FFF');gain(A,'74F','10000002');gain('10000003');assert.equal(rows().length,0);});
  check('initial gain',()=>{gain(A);assert.equal(row(A).remaining,30);assert.equal(row(A).targetable,null);});
  check('two same-name targets independent',()=>{now+=10000;gain(B);assert.equal(rows().length,2);assert.equal(row(A).remaining,20);assert.equal(row(B).remaining,30);});
  check('refresh does not duplicate',()=>{gain(A);assert.equal(rows().length,2);assert.equal(row(A).remaining,30);});
  check('one effect removed without deleting row or other effect',()=>{loss(A);assert.equal(row(A).remaining,0);assert.equal(row(A).status,'unknown');assert.equal(row(B).remaining,30);});
  check('unknown removal does not create row',()=>{loss('40000003');assert.equal(rows().length,2);});
  check('targetability false pauses, true resumes',()=>{log('261','time','Change',A,'IsTargetable','False');assert.equal(row(A).status,'paused');log('261','time','Change',A,'IsTargetable','True');assert.equal(row(A).status,'expired');});
  check('absence of field does not reset targetability',()=>{log('261','time','Change',A,'PosX','20');assert.equal(row(A).targetable,true);});
  check('remaining time continues during pause',()=>{log('261','time','Change',B,'IsTargetable','0');now+=31000;assert.equal(row(B).remaining,0);assert.equal(row(B).status,'paused');log('261','time','Change',B,'IsTargetable','1');assert.equal(row(B).status,'expired');});
  check('04 marks absent but preserves row; Add resumes unknown',()=>{log('04','time',A);assert.equal(row(A).status,'unknown');log('261','time','Add',A,'Name','Boss');assert.equal(row(A).targetable,null);assert.equal(row(A).status,'unknown');});
  check('multiple effects per actor',()=>{gain(A,'750');assert.equal(rows().length,3);});
  check('death removes all effects on exact actor only',()=>{log('25','time',A,'Same name','10000002','Other');assert.equal(rows().length,1);assert.equal(row(B).targetId,parseInt(B,16));});
  check('manual remove, later loss ignored, gain recreates',()=>{tracker.remove(row(B).key);loss(B);assert.equal(rows().length,0);gain(B);assert.equal(rows().length,1);});
  check('natural expiry preserved',()=>{now+=31000;assert.equal(row(B).remaining,0);assert.equal(row(B).status,'expired');});
  check('game combat state not ACT state',()=>{log('260','time','1','0','0','1');assert.equal(tracker.inCombat,false);assert.equal(rows().length,1);});
  check('wipe and zone clear',()=>{log('33','time','00000000','40000005');assert.equal(rows().length,0);gain(A);tracker.handleMessage('ChangeZone',{zoneID:2},state);assert.equal(rows().length,0);});
  check('malformed or imported data ignored',()=>{gain(A,'74F',S,'NaN');tracker.handleMessage('LogLine',{isImported:true,line:['26','time','74F','Dia','30',S,'Me',A,'Boss']},state);assert.equal(rows().length,0);});
  // 名牌與戰鬥旗標僅供診斷，不能據此推定可選取或團滅。
  check('name toggle and unrelated director do not infer state',()=>{
    gain(A);log('34','time',S,'Me',A,'Boss','01');log('33','time','0','40000001');
    now+=26000;assert.equal(row(A).status,'unknown');
  });
  check('memory delta resumes warning only on explicit true',()=>{
    log('261','time','Change',A,'PosX','20','IsTargetable','True','hash');
    assert.equal(row(A).status,'warning');
    log('261','time','Change',A,'IsTargetable','invalid');assert.equal(row(A).status,'unknown');
    log('261','time','Remove',A);assert.equal(row(A).present,false);
  });
  check('zone log clears cache',()=>{log('01','time','0123');assert.equal(rows().length,0);assert.equal(tracker.actors.size,0);});
  check('disable clears and stops collecting',()=>{gain(A);tracker.setEnabled(false);gain(B);assert.equal(rows().length,0);});
  // 以真實 MessageProcessor 驗證旁路。只替換 Redux 邊界，避免載入整個遊戲環境。
  const code = require('@babel/core').transformFileSync(path.join(__dirname,'../src/processors/MessageProcessor.js'), {
    configFile:false, babelrc:false, plugins:['@babel/plugin-transform-modules-commonjs'],
  }).code;
  const sent = [], learned = [], visibility = [];
  const mocks = {
    "../services/SpellVisibility":{combatSignal:{read(data){if(data.line[0]==="260")visibility.push(data.line[3])}}},
    '../redux/store/index':{getState:()=>state,dispatch:event=>sent.push(event)},
    '../redux/actions/index':{parseLogLine:event=>event.line[0]},
    '../constants':{},
    '../services/MultiTargetTracker':tracker,
    '../services/PlayerLife':{read(){},reset(){}},
    '../services/BardSongTracker':{handle(){},reset(){}},
    '../services/EffectNameService':{collectLogLine:(event,id)=>learned.push([event.line[0],id])},
  };
  const output = {};
  require('node:vm').runInNewContext(code,{exports:output,require:name=>mocks[name],console});
  const receive = (...line)=>output.default.processMessage({type:'LogLine',line});
  check('processor preserves Redux filter and forwards death exactly once',()=>{
    tracker.setEnabled(true);
    receive('260','time','0','1');
    assert.deepEqual(visibility,['1']);
    receive('26','time','74F','Dia','30',S,'Me',A,'Boss');
    receive('261','time','Change',A,'IsTargetable','False');
    assert.equal(row(A).status,'paused');
    receive('25','time',A,'Boss',S,'Me');
    assert.equal(rows().length,0);
    assert.equal(tracker.logs[25],1);
    assert.deepEqual(sent,['26']);
    assert.deepEqual(learned,[['26',state.internal.character_id]]);
  });
  // 依實際羅波那的事件結構重建，測試資料不含原始玩家、伺服器或時間。
  const hit = (code, stamp, id) => {
    const line = [code,stamp,S,'Me','5F3A','Skill',id,'Boss','710003','63050000','A000A0E','A1A0000'];
    line[46] = '1';
    log(...line);
  };
  const mark = (id,stamp='t',seconds='30')=>log('26',stamp,'A1A','Mark',seconds,S,'Me',id,'Boss');
  state.settings.spells_mode.debuffs.push('2586');
  check('脫戰仍倒數，歸零滿五秒才收合，回戰不重響，重上恢復',()=>{
    tracker.clear();gain(A);log('260','time','1','0');
    now+=29000;tracker.foldExpired(true);assert.equal(row(A).remaining,1);
    now+=1000;tracker.foldExpired(true);
    now+=4999;tracker.foldExpired(true);assert.equal(row(A).remaining,0);
    now++;tracker.foldExpired(true);assert.equal(rows().length,0);
    assert.equal(tracker.effects.size,1);
    let queries=0;tracker.checkTargets({callHandler(){queries++;}});assert.equal(queries,0);
    log('260','time','1','1');tracker.foldExpired(true);assert.equal(rows().length,0);
    gain(A);assert.equal(row(A).remaining,30);
  });
  check('未知、轉場及短暫脫戰保留零秒列，關閉選項可展開',()=>{
    tracker.clear();gain(A);loss(A);tracker.foldExpired(true);
    now+=10000;tracker.foldExpired(true);assert.equal(rows().length,1);
    log('260','time','1','0');tracker.foldExpired(true);now+=4000;
    log('260','time','1','1');log('261','time','Change',A,'IsTargetable','False');
    now+=6000;tracker.foldExpired(true);assert.equal(row(A).status,'paused');
    log('260','time','1','0');tracker.foldExpired(true);now+=5000;tracker.foldExpired(true);
    assert.equal(rows().length,0);tracker.foldExpired(false);assert.equal(row(A).remaining,0);
    tracker.clear();
  });
  check('Ravana: one single hit, 17 synchronized gains, one refresh',()=>{
    tracker.clear();
    hit('21','t',A);
    for(let i=17;i>=1;i--)mark((0x40000000+i).toString(16));
    assert.equal(rows().length,1);
    assert.equal(tracker.filtered,16);
    mark(A,'later','45.32');
    assert.equal(row(A).remaining,45.32);
  });
  check('late hit restores prior independent timer',()=>{
    tracker.clear();mark(B,'first','12');mark(A);mark(B);hit('21','t',A);
    assert.equal(row(B).remaining,12);assert.equal(row(A).remaining,30);
  });
  check('area attack and unrelated effect remain independent',()=>{
    tracker.clear();hit('22','t',A);mark(A);mark(B);hit('21','time',A);gain(B);
    assert.equal(rows().length,3);
  });
  check('older loss cannot expire a refreshed mark',()=>{
    tracker.clear();mark(A,'2026-01-01T01:01:02Z');
    log('30','2026-01-01T01:01:01Z','A1A','Mark','0',S,'Me',A,'Boss');
    assert.equal(row(A).remaining,30);
  });
  let reply;
  const api={callHandler(message,callback){
    assert.deepEqual(JSON.parse(message),{call:'getCombatants',ids:[parseInt(A,16)]});
    reply=callback;
  }};
  const respond=value=>reply(JSON.stringify({combatants:[{ID:parseInt(A,16),IsTargetable:value}]}));
  check('API batches IDs and rate limits calls',()=>{
    gain(A);tracker.checkTargets(api);respond(true);assert.equal(row(A).status,'active');
    tracker.checkTargets({callHandler(){throw Error('duplicate')}});
    assert.equal(row(A).targetable,true);
  });
  check('name toggle invalidates old judgement, countdown runs until API confirms',()=>{
    log('34','t',A,'Boss',A,'Boss','00');assert.equal(row(A).status,'unknown');
    now+=501;tracker.checkTargets(api);respond(false);assert.equal(row(A).status,'paused');
    now+=26000;tracker.checkTargets(api);respond(true);assert.equal(row(A).status,'warning');
    now+=2100;tracker.checkTargets(api);respond(undefined);assert.equal(row(A).status,'unknown');
  });
  check('late API cannot reverse explicit memory event or zone reset',()=>{
    now+=2100;tracker.checkTargets(api);log('261','t','Change',A,'IsTargetable','False');respond(true);
    assert.equal(row(A).status,'paused');
    now+=2100;tracker.checkTargets(api);tracker.clear();gain(A);respond(true);assert.equal(row(A).status,'unknown');
  });
  check('diagnostics stay bounded',()=>{
    for(let i=0;i<110;i++)gain(A);
    assert.equal(tracker.history.length,100);
  });
  // 可選：串流重播指定 ACT 檔案，限本次實測區段。只輸出彙總結果。
  if(process.argv[2]){
    const lines=require('node:readline').createInterface({input:fs.createReadStream(process.argv[2]),crlfDelay:Infinity});
    tracker.clear();
    let group, batches=0, refreshes=0;
    const verify=()=>{
      if(!group)return;
      assert.equal(group.rows.length,1);
      assert.equal(group.rows[0].targetId,group.id);
      assert.equal(group.rows[0].remaining,group.duration);
      if(group.count===17)batches++;
      else refreshes++;
    };
    for await(const raw of lines){
      if(!/^\d+\|2026-12-13T20:4[2-8]:/.test(raw))continue;
      const line=raw.split('|');
      if(line[1].slice(11,19)<'20:42:24'||line[1].slice(11,19)>'20:48:23')continue;

      if(line[0]==='21'&&line[4]==='5F3A'){
        verify();
        state.internal.character_id=parseInt(line[2],16);
        group={stamp:line[1],id:parseInt(line[6],16),count:0};
      }
      now=Date.parse(line[1]);log(...line);
      if(group && group.stamp===line[1] && line[0]==='26' && line[2]==='A1A'){
        group.rows=rows();
        group.count++;group.duration=Number(line[4]);
      }
    }
    verify();
    assert.equal(batches,3);assert.equal(refreshes,12);
    console.log('Replay OK:',batches,'synchronized batches,',refreshes,'refreshes');
  }
  state.internal.character_id=parseInt(S,16);
  check('untracked name toggles do not consume diagnostic slots',()=>{
    tracker.clear();const last=tracker.history.at(-1);
    log('261','t','Add',B,'Name','Other');log('34','t',B,'Other',B,'Other','00');
    assert.equal(tracker.history.at(-1),last);
  });
  check('late callback cannot reactivate warnings after query deadline',()=>{
    gain(A);tracker.checkTargets(api);now+=4100;respond(true);
    assert.equal(row(A).status,'unknown');assert.equal(tracker.apiStatus,'查詢逾時');
  });
  check('FRU crystals: same-name targets, removal, return and wipe',()=>{
    tracker.clear();state.settings.spells_mode.dots.push('248');
    for(const id of [A,B,'40000003'])log('26','t','F8','Dot','15',S,'Me',id,id===A?'Ice':'Dark');
    assert.equal(rows().length,3);log('04','t',B);now+=16000;
    assert.equal(row(B).present,false);assert.equal(row(B).remaining,0);
    log('261','t','Add',B,'Name','Dark');assert.equal(row(B).present,true);
    log('25','t',A);assert.equal(rows().length,2);
    log('33','t','0','40000005');assert.equal(rows().length,0);
  });
  // 第三個參數為團練記錄。由 02 取得本人 ID，避免把玩家識別資料寫進測試。
  if(process.argv[3]){
    const lines=require('node:readline').createInterface({input:fs.createReadStream(process.argv[3]),crlfDelay:Infinity});
    let inside=false,wipes=0;
    const totals={F8:0,'4A9':0};
    state.settings.spells_mode.debuffs.push('1193');
    for await(const raw of lines){
      const line=raw.split('|');
      if(line[0]==='02')state.internal.character_id=parseInt(line[2],16);
      if(line[0]==='01')inside=line[2]==='4D6';
      if(!inside||!line[1].startsWith('2026-12-13T'))continue;
      now=Date.parse(line[1]);log(...line);
      if(line[0]==='33'&&line[3]==='40000005'){wipes++;assert.equal(rows().length,0);}
      if(line[0]==='26'&&Object.hasOwn(totals,line[2])&&parseInt(line[5],16)===state.internal.character_id&&line[7].startsWith('4')){
        totals[line[2]]++;
        assert.ok(rows().some(r=>r.targetId===parseInt(line[7],16)&&r.effectId===parseInt(line[2],16)&&r.remaining===Number(line[4])));
      }
    }
    assert.deepEqual(totals,{F8:155,'4A9':52});assert.equal(wipes,16);
    console.log('FRU replay OK',totals,wipes,'resets');
  }
  console.log(`${count} checks passed.`);
})().catch(e=>{console.error(e);process.exitCode=1;});
