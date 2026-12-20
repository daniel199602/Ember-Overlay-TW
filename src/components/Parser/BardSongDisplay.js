import React from "react";
import { connect } from "react-redux";
import bard, { bardKey, readBard } from "../../services/BardSongTracker";
import BardSongAlarm from "../../services/BardSongAlarm";
import playerLife from "../../services/PlayerLife";
import { combatSignal } from "../../services/SpellVisibility";
import library from "../../services/SoundStore";
import t from "../../services/ExtraSettingsText";
import LocalizationService from "../../services/LocalizationService";
import "./bard-song.css";

class BardSongDisplay extends React.Component {
	alarm = new BardSongAlarm();
	state = {};
	componentDidMount() {
		this.unsubscribeDeath = playerLife.onDeath(() => this.alarm.stop());
		window.addEventListener("storage", this.configure);
		window.addEventListener(bardKey, this.configure);
		this.configure();
	}

	componentDidUpdate(previous) {
		if (previous.job !== this.props.job || previous.player !== this.props.player) {
			this.configure();
		}
	}

	componentWillUnmount() {
		this.unsubscribeDeath();
		window.removeEventListener("storage", this.configure);
		window.removeEventListener(bardKey, this.configure);
		this.options = null;
		clearInterval(this.timer);
		this.alarm.stop();
	}

	configure = event => {
		if (event && event.key && event.key !== bardKey) {
			return;
		}

		clearInterval(this.timer);
		this.alarm.stop();
		this.clip     = null;
		this.zeroSong = 0;
		const options = readBard();
		this.options  = options;
		const visible = options.enabled && this.props.job === "BRD";
		this.setState({ visible, error : false });
		if (!visible) {
			return;
		}

		if (options.clip) {
			library.getItem(options.clip).catch(() => null).then(clip => {
				if (this.options === options) {
					this.clip = clip;
					this.setState({ error : !clip });
				}
			});
		}

		this.refresh();
		this.timer = setInterval(this.refresh, 100);
	};

	refresh = () => {
		const now               = Date.now();
		const { left, ...song } = bard.snapshot(this.options, combatSignal.current, now);
		let { id, warning }     = song;
		// 切歌點設為 0 秒時，保留一秒亮底。死亡、換區或提前中斷不觸發。
		if (id) {
			this.zeroSong = this.options["cut" + id] === 0 ? id : 0;
			this.zeroTime = now + (left * 1000);
		} else if (this.zeroSong && bard.end && now >= this.zeroTime - 100 && now < this.zeroTime + 1000 &&
			Math.abs(bard.end - this.zeroTime) < 250 && (!this.options.combatOnly || combatSignal.current === true)) {
			id      = this.zeroSong;
			warning = true;
		} else {
			this.zeroSong = 0;
		}

		if (id !== this.state.id) {
			this.alarm.stop();
		}

		this.alarm.update(warning && !playerLife.dead, this.clip, this.options.gap, () => this.setState({ error : true }));
		const seconds = Math.ceil(left);
		if (seconds !== this.state.seconds || id !== this.state.id || warning !== this.state.warning) {
			this.setState({ id, seconds, warning });
		}
	};

	render() {
		const { visible, id, seconds, warning, error } = this.state;
		if (!visible) {
			return null;
		}

		const switchNow = warning && id && seconds <= this.options["cut" + id];
		const phase     = switchNow ? " bard-switch" : (warning ? " bard-warning" : "");
		return <div className={"bard-song" + phase}>
			{id ? <React.Fragment>
				<img src={"img/icons/skills/" + id + ".jpg"} alt={LocalizationService.getoGCDSkillName(id)}/>
				<strong>{seconds}</strong>
			</React.Fragment> : t("無歌曲")}
			{error && <button type='button' onClick={this.configure}>{t("重試")}</button>}
		</div>;
	}
}

export default connect(state => ({ job : state.internal.character_job, player : state.internal.character_id }))(BardSongDisplay);
