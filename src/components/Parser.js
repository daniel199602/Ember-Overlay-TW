import SpellDot from "./Parser/SpellDot";
import React from "react";
import { connect } from "react-redux";

import "./../styles/components/parser/parser-theme.less";

import Container from "./Parser/Container";
import Placeholder from "./Parser/Placeholder";
import { updateToggle } from "../redux/actions";

class Parser extends React.Component {
	constructor(props) {
		super(props);

		this.state = {
			collapsed_modes : {
				stats  : false,
				spells : false,
			},
			always_visible : {
				spells : true,
			},
			minimized_last_activity : 0,
		};
	}

	UNSAFE_componentWillMount() {
		window.parser = true;

		this.setState({
			visible : true,
		});
	}

	componentDidMount() {
		this.hideTimer = setInterval(this.processAutoHide.bind(this), 2000);
	}

	componentWillUnmount() {
		clearInterval(this.hideTimer);
	}

	componentDidUpdate() {
		if (this.props.mode === "spells") {
			if (this.props.has_spells !== this.state.collapsed_modes.spells) {
				this.setState({
					collapsed_modes : {
						...this.state.collapsed_modes,
						spells : this.props.has_spells,
					},
				});
			}
		}
	}

	processAutoHide() {
		let visible = true;

		if (this.props.auto_hide === "disabled" || this.state.always_visible[this.props.mode]) {
			return;
		}

		if (this.props.auto_hide && this.props.auto_hide_delay > 0 && ((new Date().getTime() / 1000) - this.props.last_activity) > this.props.auto_hide_delay) {
			visible = false;
		}

		if (this.props.auto_hide === "hide") {
			if (this.state.visible !== visible) {
				this.setState({
					visible,
					last_activity : this.props.last_activity,
				});
			}
		} else if (this.props.auto_hide.startsWith("minimize_")) {
			const location = this.props.auto_hide.substring(9);

			if (this.props.last_activity !== this.state.minimized_last_activity) {
				if (visible) {
					this.props.autoHideRestore(location);
				} else {
					this.setState({ minimized_last_activity : this.props.last_activity });
					this.props.autoHideMinimize(location);
				}
			}
		}
	}

	render() {
		const is_spells        = (this.props.mode === "spells");
		const collapsed        = ((!is_spells && this.props.collapsed && this.props.viewing === "tables") || this.state.collapsed_modes[this.props.mode]);
		const collapse_down    = this.shouldCollapseDown(is_spells);
		let root_inner_classes = [];
		const opacity          = this.props.opacity / 100;
		const zoom             = this.props.zoom / 100;
		const font_size        = (14 * (this.props.text_scale / 100));
		const context_zoom     = 1 / zoom;
		const display          = (is_spells || this.state.visible) ? "block" : "none";
		const max_width        = (this.props.footer_dps) ? "325" : "0";
		const setting_style    = `
			html {
				font-size: ${font_size}px;
			}

			body {
				zoom: ${zoom};
				--ember-zoom: ${zoom};
				display: ${display};
			}

			.container-context-menu {
				zoom: ${context_zoom};
			}

			.container-context-menu .item-group {
				zoom: ${zoom};
			}

			#container {
				opacity: ${opacity};
			}

			.resizeHandle:not(.mode-spells) {
				background-image: url("img/handle.png");
			}

			@media screen and (max-width: ${max_width}px) {
				#container #inner #footer #role-links,
				#container #inner #footer #footer-actions {
					width: 100%;
					float: none;
					text-align: center;
				}
			}
		`;

		if (collapsed) {
			if (!is_spells || !this.props.using_ui_builder) {
				root_inner_classes.push("auto-height");
			}

			if (collapse_down) {
				root_inner_classes.push("down");
			}

			if (is_spells && this.props.invert_spells_horizontal) {
				root_inner_classes.push("right");
			}
		}

		root_inner_classes = root_inner_classes.join(" ");

		return (
			<React.Fragment key='parser-fragment'>
				<style type='text/css'>
					{setting_style}
					{this.props.css}
				</style>
				{is_spells ? <SpellDot autoOpen={this.props.autoOpen} autoClose={this.props.autoClose}
					delay={this.props.delay} size={this.props.dotSize} opacity={this.props.dotOpacity}
					hiddenBar={this.props.hiddenBar || this.props.using_ui_builder} keep={this.props.keepDot}
					editing={this.props.editing} language={this.props.language}/> : <React.Fragment>
					{Object.keys(this.props.toggles).map(location => <Placeholder key={location} location={location} theme={this.props.theme}/>)}
				</React.Fragment>}
				<div id='root-inner' key='root-inner' className={root_inner_classes}>
					<Container key='container-component'/>
				</div>
			</React.Fragment>
		);
	}

	shouldCollapseDown(is_spells) {
		return ((!is_spells && this.props.collapse_down) || (is_spells && this.props.invert_spells_vertical));
	}
}

const mapDispatchToProps = dispatch => ({
	autoHideMinimize(location) {
		dispatch(updateToggle({ location, enabled : true }));
	},
	autoHideRestore(location) {
		dispatch(updateToggle({ location, enabled : false }));
	},
});

const mapStateToProps = state => ({
	autoOpen                 : state.settings.interface.spell_auto_open,
	autoClose                : state.settings.interface.spell_auto_close,
	delay                    : state.settings.interface.spell_close_delay,
	dotSize                  : state.settings.interface.spell_dot_size,
	dotOpacity               : state.settings.interface.spell_dot_opacity,
	keepDot                  : state.settings.interface.spell_keep_dot,
	hiddenBar                : state.settings.interface.hide_top_bar,
	editing                  : state.internal.ui_builder && state.settings.spells_mode.ui.use,
	language                 : state.settings.interface.language,
	collapsed                : state.settings.intrinsic.collapsed,
	collapse_down            : state.settings.interface.collapse_down,
	viewing                  : state.internal.viewing,
	css                      : state.settings.custom.css || "",
	opacity                  : state.settings.interface.opacity,
	zoom                     : state.settings.interface.zoom,
	text_scale               : state.settings.interface.text_scale,
	theme                    : state.settings.interface.theme,
	auto_hide                : state.settings.interface.auto_hide,
	auto_hide_delay          : state.settings.interface.auto_hide_delay,
	last_activity            : (state.settings.interface.auto_hide) ? state.last_activity : 0,
	footer_dps               : state.settings.interface.footer_dps,
	mode                     : state.internal.mode,
	invert_spells_vertical   : state.settings.spells_mode.invert_vertical,
	invert_spells_horizontal : state.settings.spells_mode.invert_horizontal,
	has_spells               : (Object.keys(state.internal.spells.in_use).length > 0),
	using_ui_builder         : state.settings.spells_mode.ui.use,
	toggles                  : state.internal.toggles,
});

export default connect(mapStateToProps, mapDispatchToProps)(Parser);
