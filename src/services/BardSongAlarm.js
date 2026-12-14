// 同一段警告只建立一次音訊。間隔從音檔播放結束起算。
export default class BardSongAlarm {
	stop() {
		clearTimeout(this.timer);
		if (this.audio) {
			this.audio.onended = null;
			this.audio.onerror = null;
			this.audio.pause();
			URL.revokeObjectURL(this.url);
			this.audio = null;
		}

		this.active = false;
	}

	update(warning, clip, gap, onError) {
		if (!warning || !clip) {
			if (this.active) {
				this.stop();
			}

			return;
		}

		if (this.active) {
			return;
		}

		this.active = true;
		const fail  = () => {
			this.stop();
			this.active = true;
			onError();
		};

		try {
			const audio  = new Audio();
			this.audio   = audio;
			this.url     = URL.createObjectURL(clip.file);
			audio.volume = clip.volume / 100;
			audio.loop   = !gap;
			const reject = () => {
				if (this.audio === audio) {
					fail();
				}
			};

			const play = async () => {
				try {
					await audio.play();
				} catch {
					reject();
				}
			};

			audio.onerror = reject;
			audio.onended = () => {
				this.timer = setTimeout(play, gap * 1000);
			};

			audio.src = this.url;
			play();
		} catch {
			fail();
		}
	}
}
