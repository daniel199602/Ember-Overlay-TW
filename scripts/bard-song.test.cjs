const test = require("node:test");
const assert = require("node:assert/strict");
const read = name => import("data:text/javascript;base64," + require("node:fs").readFileSync(require.resolve("../src/services/" + name + ".js")).toString("base64"));
const player = 0x10000001;
function send(b, time, type, fields, actor = player, isImported = false) {
	b.handle({line:[String(type),new Date(time).toISOString(),actor.toString(16),...fields],isImported},player);
}

test("歌曲施放、刷新、隊友及舊歌移除不干擾切歌",async()=>{
	const {BardSongTracker, defaults} = await read("BardSongTracker");
	const b = new BardSongTracker();
	send(b,0,21,["","DE7"]);
	send(b,3000,26,["8A8","","4.96"]);
	send(b,4000,21,["","72"],player+1);
	send(b,5000,21,["","74"],player,true);
	assert.deepEqual(b.snapshot(defaults,true,39999),{id:3559,left:5.001,warning:false});
	assert.equal(b.snapshot(defaults,true,40000).warning,true);
	assert.equal(b.snapshot(defaults,false,40000).warning,false);
	send(b,41000,21,["","72"]);
	send(b,41000,30,["8A8"]);
	send(b,39000,31,["17700017","0","4F03"]);
	assert.deepEqual(b.snapshot(defaults,true,41000),{id:114,left:45,warning:false});
	assert.equal(b.snapshot(defaults,true,72000).warning,true);
	assert.equal(b.snapshot(defaults,true,86000).id,0);
	assert.equal(b.snapshot({...defaults,missing:true},true,86000).warning,true);
});

test("量譜可中途同步、校時、歸零，死亡清除",async()=>{
	const {BardSongTracker, defaults} = await read("BardSongTracker");
	const b = new BardSongTracker();
	for(const [flags,id] of [["4F03",3559],["5500",114],["7A00",116]]) {
		send(b,0,31,["AFC80017","0",flags]);
		assert.equal(b.snapshot(defaults,true,0).id,id);
	}
	send(b,3000,31,["A3EF0017","0","4F03"]);
	assert.equal(b.snapshot(defaults,true,3000).left,41.967);
	send(b,3010,31,["17","0","4C03"]);
	assert.equal(b.snapshot(defaults,true,3010).id,0);
	send(b,4000,21,["","74"]);
	send(b,4100,25,[]);
	assert.equal(b.snapshot(defaults,true,4100).id,0);
});

test("同一警告不疊音，停止會取消間隔播放並釋放音檔",async()=>{
	const {default:Alarm} = await read("BardSongAlarm");
	let played=0, paused=0;
	global.Audio=class {play(){played++;} pause(){paused++;}};
	const alarm=new Alarm();
	const clip={file:new Blob(["sound"]),volume:37};
	const update=active=>alarm.update(active,clip,0.01,()=>assert.fail());
	update(true);update(true);
	assert.equal(alarm.audio.volume,0.37);
	assert.equal(played,1);
	alarm.audio.onended();
	update(false);
	await new Promise(resolve=>setTimeout(resolve,25));
	assert.equal(played,1);
	assert.equal(paused,1);
	assert.equal(alarm.audio,null);
});
test("實際歌曲元件同步發光、停音及轉職隱藏",async()=>{
	const React=require("react");
	const render=require("react-dom/server").renderToStaticMarkup;
	const tracker=await read("BardSongTracker");
	const alarm=await read("BardSongAlarm");
	const life=(await read("PlayerLife")).default;
	const {code}=require("@babel/core").transformFileSync(require.resolve("../src/components/Parser/BardSongDisplay.js"),{
		configFile:false,babelrc:false,presets:["@babel/preset-react"],
		plugins:["@babel/plugin-transform-modules-commonjs","@babel/plugin-proposal-class-properties"]
	});
	const mocks={
		react:React,"react-redux":{connect:()=>component=>component},
		BardSongTracker:{__esModule:true,...tracker,readBard:()=>({...tracker.defaults,enabled:true,clip:"song"})},
		BardSongAlarm:{__esModule:true,...alarm},
		PlayerLife:life,SpellVisibility:{combatSignal:{current:true}},
		SoundStore:{getItem:async()=>({file:new Blob(["clip"]),volume:50})},
		ExtraSettingsText:text=>text,LocalizationService:{getoGCDSkillName:String}
	};
	const out={};
	new Function("exports","require","window","setInterval","clearInterval",code)(out,
		key=>mocks[key.split("/").pop()]||{},{addEventListener(){},removeEventListener(){}},()=>1,()=>{});
	const view=new out.default({job:"BRD",player});
	view.setState=next=>Object.assign(view.state,next);
	let playing=false;
	global.Audio=class {play(){playing=true;} pause(){playing=false;}};
	const b=tracker.default;
	b.reset();
	send(b,Date.now()-41000,21,["","DE7"]);
	view.componentDidMount();
	await new Promise(resolve=>setImmediate(resolve));
	view.refresh();
	assert.match(render(view.render()),/bard-warning/);
	assert.equal(playing,true);
	life.read({line:["25",new Date().toISOString(),player.toString(16)]},player);
	assert.equal(playing,false);
	view.refresh();
	assert.equal(playing,false);
	assert.match(render(view.render()),/bard-warning/);
	life.read({line:["38",new Date().toISOString(),player.toString(16),"","0","12000"]},player);
	view.refresh();
	assert.equal(playing,true);
	const audio=view.alarm.audio;
	b.end=Date.now()+2000;
	view.refresh();
	assert.match(render(view.render()),/bard-switch/);
	assert.doesNotMatch(render(view.render()),/bard-warning/);
	assert.equal(view.alarm.audio,audio);
	view.options.cut3559=0;
	b.end=Date.now()+500;
	view.refresh();
	view.zeroTime=b.end=Date.now();
	view.refresh();
	assert.match(render(view.render()),/bard-switch/);
	send(b,Date.now(),21,["","72"]);
	view.refresh();
	assert.doesNotMatch(render(view.render()),/bard-warning/);
	assert.doesNotMatch(render(view.render()),/bard-switch/);
	assert.match(render(view.render()),/114.jpg/);
	assert.equal(playing,false);
	const previous=view.props;
	view.props={job:"WAR",player};
	view.componentDidUpdate(previous);
	assert.equal(view.render(),null);
	view.componentWillUnmount();
});
