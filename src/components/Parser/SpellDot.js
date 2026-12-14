import React from "react";
import { ContextMenuTrigger } from "react-contextmenu";
import { SpellVisibility, combatSignal } from "../../services/SpellVisibility";
import t from "../../services/ExtraSettingsText";
import "../../styles/components/parser/spell-dot.css";

// 圓點與技能內容為同層元素。收合只改變相鄰容器的 CSS，保留所有計時、音效和右鍵選單。
export default class SpellDot extends React.Component {
	constructor(props) {
		super(props);
		this.state = { minimized : props.autoClose && !props.editing && combatSignal.current !== true };
	}

	componentDidMount() {
		this.controller = new SpellVisibility(minimized => this.setState({ minimized }));
		this.configure();
	}

	componentDidUpdate(previous) {
		if (["autoOpen", "autoClose", "delay", "editing"].some(key => previous[key] !== this.props[key])) {
			this.configure();
		}
	}

	componentWillUnmount() {
		this.controller.dispose();
	}

	configure() {
		const { autoOpen, autoClose, delay, editing } = this.props;
		this.controller.configure(autoOpen, autoClose, delay, editing);
	}

	render() {
		const { minimized }                      = this.state;
		const { size, opacity, keep, hiddenBar } = this.props;
		const title                              = t(minimized ? "展開技能監控，右鍵開啟選單" : "收合技能監控，右鍵開啟選單");
		const style                              = { "--dot-size" : Math.min(16, Math.max(6, Number(size) || 9)) + "px", "--dot-opacity" : Math.min(100, Math.max(10, Number(opacity) || 60)) / 100 };
		return <div className='spell-dot' style={style} data-folded={minimized} data-hover-only={hiddenBar && !keep && !minimized}>
			<ContextMenuTrigger id='right-click-menu' holdToDisplay={-1}>
				<button type='button' aria-expanded={!minimized} title={title} aria-label={title}
					onClick={() => this.controller.manual(!minimized)}/>
			</ContextMenuTrigger>
		</div>;
	}
}
