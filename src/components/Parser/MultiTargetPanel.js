import React from "react";
import MultiTargetAlarm, { soundsKey, readEffectSounds, resolveEffectSounds } from "../../services/MultiTargetAlarm";
import library from "../../services/SoundStore";
import playerLife from "../../services/PlayerLife";
import MultiTargetTracker from "../../services/MultiTargetTracker";

import DebuffGrid from "./DebuffGrid";
import { displayKey, readDisplay, cooldownRows, TargetGroups } from "../../services/DebuffDisplay";

// 設定另存，關閉時直接交回原版技能格。戰鬥資料只由追蹤器管理。
// 外框只在啟用此區時移除，卸載後恢復原版主題，不量測或變更使用者倍率。
class SpellArea extends React.Component {
	root = React.createRef();

	componentDidMount() {
		this.container = this.root.current.closest("#container");
		this.container.setAttribute("data-db-enabled", "true");
	}

	componentWillUnmount() {
		this.container.removeAttribute("data-db-enabled");
	}

	render() {
		return <div ref={this.root}>{this.props.children}</div>;
	}
}

class MultiTargetPanel extends React.Component {
	state = { enabled : false, options : readDisplay(), groups : [] };
	alarm = new MultiTargetAlarm();

	// 設定視窗另開，使用同來源的 storage 事件更新音效，平常不輪詢資料庫。
	componentDidMount() {
		window.addEventListener("storage", this.onStorage);
		this.unsubscribeDeath = playerLife.onDeath(() => this.alarm.stop());
		this.applyOptions(this.state.options);
	}

	// 新增或移除追蹤項目時重新套用共用設定，不因倒數更新重播。
	componentDidUpdate(previous) {
		if (MultiTargetTracker.enabled && (String(previous.dots) !== String(this.props.dots) || String(previous.debuffs) !== String(this.props.debuffs))) {
			const selected = new Set([...(this.props.dots || []), ...(this.props.debuffs || [])].map(Number));
			for (const [key, row] of MultiTargetTracker.effects) {
				if (!selected.has(row.effectId)) {
					MultiTargetTracker.effects.delete(key);
				}
			}

			this.loadSound();
			this.refresh();
		}
	}

	onStorage = event => {
		if (event.key === displayKey || event.key === null) {
			this.applyOptions(readDisplay());
		}

		if (MultiTargetTracker.enabled && (event.key === soundsKey || event.key === null)) {
			this.loadSound();
		}
	};

	loadSound() {
		try {
			const ids = [...(this.props.dots || []), ...(this.props.debuffs || [])];
			this.alarm.load(library, resolveEffectSounds(readEffectSounds(), ids));
		} catch {
			this.alarm.reset();
			this.alarm.error = "無法讀取音效設定";
		}
	}

	// 僅啟用時更新畫面。所有列共用一個時鐘，目標查詢另有限速。

	applyOptions(options) {
		this.setState({ options });
		this.alarm.muted = options.muted;
		// 改變排版或配色不能清掉正在倒數的目標。
		if (options.enabled !== MultiTargetTracker.enabled) {
			MultiTargetTracker.setEnabled(options.enabled);
			if (options.enabled) {
				this.loadSound();
				this.timer = setInterval(() => this.refresh(), 250);
			}
		}

		this.refresh(options);
	}

	// 只在診斷紀錄變化時寫入此 Overlay 的本機儲存空間，與 Redux 設定分開。
	// 即使 ACT 禁用儲存，也不能影響計時和警告。
	saveHistory() {
		const events = MultiTargetTracker.history;
		const last   = events[events.length - 1];
		if (!last || this.saved === last) {
			return;
		}

		this.saved = last;
		try {
			const key    = "ember.multitarget.history.v2";
			const old    = JSON.parse(window.localStorage.getItem(key) || "[]");
			const recent = events.slice(events.indexOf(this.previous) + 1);
			window.localStorage.setItem(key, JSON.stringify(old.concat(recent).slice(-100)));
			this.previous     = last;
			this.savedLocally = true;
		} catch {
			this.savedLocally = false;
		}
	}

	componentWillUnmount() {
		window.removeEventListener("storage", this.onStorage);
		this.unsubscribeDeath();
		this.alarm.reset();
		clearInterval(this.timer);
		MultiTargetTracker.setEnabled(false);
		this.saveHistory();
	}

	refresh(options = this.state.options) {
		// 事件處理若發生例外也會停用追蹤，下一次更新立即停止計時。
		if (!MultiTargetTracker.enabled) {
			clearInterval(this.timer);
			this.alarm.reset();
			this.alarm.effects.clear();
			this.alarm.muted = false;
		}

		MultiTargetTracker.foldExpired(options.foldExpired);
		MultiTargetTracker.checkTargets(window.OverlayPluginApi);
		const rows = MultiTargetTracker.snapshot();
		this.alarm.update(playerLife.dead ? [] : rows, MultiTargetTracker.inCombat);
		// 僅記錄狀態切換，不記錄私人音檔名稱或內容。
		const sound = this.alarm.error || (this.alarm.audio ? "開始提醒" : "停止提醒");
		if (sound !== this.lastSound) {
			if (this.lastSound || this.alarm.error) {
				MultiTargetTracker.record(sound, 0, this.alarm.effects.size);
			}

			this.lastSound = sound;
		}

		this.saveHistory();

		// 團滅或換地圖會建立新 Map，此時同名編號也從頭開始。
		if (this.epoch !== MultiTargetTracker.effects) {
			this.epoch    = MultiTargetTracker.effects;
			this.grouping = new TargetGroups();
		}

		this.setState({ groups : this.grouping.update(rows), enabled : MultiTargetTracker.enabled });
	}

	render() {
		const { enabled, groups, options } = this.state;
		const { children, invert }         = this.props;
		if (!enabled) {
			return children;
		}

		// 收合只影響畫面，轉場期間仍以原始到期時間倒數。
		const visible = options.hideAbsent ? groups.map(group => ({ ...group, rows : group.rows.filter(row => row.present !== false || row.remaining > 0) })).filter(group => group.rows.length) : groups;
		const grid    = React.cloneElement(children, { spells : cooldownRows(children.props.spells), hasDebuffs : visible.length > 0 });
		const layout  = options.layout === "inherit" ? this.props.layout : options.layout;
		const alarm   = this.alarm;
		const counts  = MultiTargetTracker.counts;
		const section = <React.Fragment>
			{visible.length > 0 && <DebuffGrid groups={visible} options={options} layout={layout} onRemove={id => {
				MultiTargetTracker.forgetActor(id);
				this.refresh();
			}}/>}
			{(alarm.error || alarm.warning || options.debug) && <div className='db-tools'>
				{alarm.error && <div>{alarm.error} <button type='button' onClick={() => {
					if (alarm.clip) {
						alarm.error = "";
						this.refresh();
					} else {
						this.loadSound();
					}
				}}>重試</button></div>}
				{alarm.warning}
				{options.debug && <div>
					<button type='button' onClick={() => {
						MultiTargetTracker.clear();
						this.refresh();
					}}>清空追蹤</button>
					{groups.map(group => <div key={group.id}>{group.label} · {group.id.toString(16).toUpperCase()}</div>)}
					<div>可選取性查詢：{MultiTargetTracker.apiStatus}</div>
					<div>已排除 {MultiTargetTracker.filtered} 筆非命中目標的同步狀態</div>
					<div>本機診斷：{this.savedLocally === undefined ? "等待事件" : this.savedLocally ? "已保留最近 100 筆以內" : "儲存不可用"}</div>
					<details>
						<summary>最近紀錄（時間、事件、目標 ID、數值）</summary>
						{(this.diagnostics || MultiTargetTracker.history).slice().reverse().map(([time, reason, id, value], index) => (
							<div key={index}>{new Date(time).toLocaleTimeString()} {reason} {id} {String(value)}</div>
						))}
					</details>
					<div>收到事件（清空後重計） {Object.entries(MultiTargetTracker.logs).map(([code, total]) => code + "×" + total).join(" / ")}</div>
					<div>符合追蹤 26: {counts.gain} / 30: {counts.lose} / 25: {counts.death}</div>
					<div>怪物資料更新 {counts.memory} 次，其中 {counts.targetable} 次提供可選取欄位</div>
					<div>戰鬥：{MultiTargetTracker.inCombat === null ? "未知" : MultiTargetTracker.inCombat ? "是" : "否"}</div>
				</div>}
			</div>}
		</React.Fragment>;
		return <SpellArea>{invert && section}{grid}{!invert && section}</SpellArea>;
	}
}
export default MultiTargetPanel;
