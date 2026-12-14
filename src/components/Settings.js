import t from "../services/ExtraSettingsText";
import React from "react";
import { connect } from "react-redux";
import { HashRouter as Router, Route, Redirect, NavLink } from "react-router-dom";
import { Grid, Menu } from "semantic-ui-react";

import LocalizationService from "../services/LocalizationService";
import SettingsSchema from "../constants/SettingsSchema";
import TwitchAPIService from "../services/TwitchAPIService";

import Screen from "./Settings/Screen";
import Export from "./Settings/Export";
import Backup from "./Settings/Backup";
import About from "./Settings/About";
import Streamers from "./Settings/Streamers";
import Donate from "./Settings/Donate";
import DebuffSettings from "./Settings/DebuffSettings";
import BardSettings from "./Settings/BardSettings";
import SoundLibrary from "./Settings/SoundLibrary";
import ChineseNames from "./Settings/ChineseNames";

import "./../styles/components/settings/settings-theme.less";

class Settings extends React.Component {
	UNSAFE_componentWillMount() {
		TwitchAPIService.getLiveStreamers()
			.then(data => {
				this.setState({
					stream_type : data.type,
					streamers   : data.streamers,
				});
			})
			.catch(() => {});
	}

	render() {
		const base_url           = this.props.match.url;
		const nav_links          = [];
		const routes             = [];
		const streamers          = (this.state && this.state.streamers) ? this.state.streamers : {};
		const stream_type        = (this.state && this.state.stream_type) ? this.state.stream_type : "offline";
		const streamer_count     = (streamers) ? Object.keys(streamers).length : 0;
		const streamer_base_text = (streamer_count && stream_type === "live")
			? LocalizationService.getMisc((streamer_count > 1) ? "streamers_live" : "streamer_live")
			: LocalizationService.getMisc("streamers");
		const streamer_text      = streamer_base_text.replace("{{number}}", streamer_count);

		for (
			const section of
			SettingsSchema.all_before.sections.concat(
				SettingsSchema[this.props.mode].sections.concat(
					SettingsSchema.all_after.sections),
			)
		) {
			const section_path = section.path;
			const path         = `${base_url}/${section_path}`;
			const title        = LocalizationService.getSettingsSectionText(section_path);

			if (section_path === "custom-css") {
				nav_links.push(
					this.props.mode === "spells" && <NavLink key='debuff-display' to={base_url + "/debuff-display"} className='item'>{t("Debuff 監控")}</NavLink>,
					<NavLink key='bard-songs' to={base_url + "/bard-songs"} className='item'>{t("吟遊詩人歌曲監控")}</NavLink>,
					<NavLink key='sound-library' to={base_url + "/sound-library"} className='item'>{t("自訂音效庫")}</NavLink>,
					<NavLink key='chinese-names' to={base_url + "/chinese-names"} className='item'>{t("技能名稱管理")}</NavLink>,
					<NavLink key='backup' to={base_url + "/backup"} className='item'>{t("完整備份與還原")}</NavLink>,
				);
			}

			nav_links.push(
				<NavLink to={path} className='item' key={section_path}>{title}</NavLink>,
			);

			routes.push(
				<Route path={path} key={path} render={() => <Screen sections={section.sections} path={section_path} mode={this.props.mode}/>}/>,
			);
		}

		return (
			<React.Fragment>
				<Router>
					<Grid celled id='settings-container'>
						<Grid.Row>
							<Grid.Column width={3} id='settings-sidebar'>
								<Menu vertical id='settings-menu'>
									{nav_links}
									<NavLink to={base_url + "/export"} className='item'>{LocalizationService.getSettingsSectionText("export")}</NavLink>
									<NavLink to={base_url + "/about"} className='item'>{LocalizationService.getSettingsSectionText("about")}</NavLink>
									<NavLink to={base_url + "/streamers"} className='streamers item'>{streamer_text}</NavLink>
									<NavLink to={base_url + "/donate"} className='item'>Donate</NavLink>
								</Menu>
							</Grid.Column>
							<Grid.Column width={13} id='settings-screen'>
								<Route exact path={base_url} render={() => (
									<Redirect to={base_url + "/about"}/>
								)}/>
								{routes}
								<Route path={base_url + "/export"} component={Export}/>
								<Route path={base_url + "/backup"} component={Backup}/>
								<Route path={base_url + "/about"} component={About}/>
								<Route path={base_url + "/streamers"} render={() => <Streamers streamers={streamers} type={stream_type}/>}/>
								<Route path={base_url + "/donate"} component={Donate}/>
								<Route path={base_url + "/debuff-display"} render={() => <DebuffSettings layout={this.props.layout} builder={this.props.builder}/>}/>
								<Route path={base_url + "/bard-songs"} component={BardSettings}/>
								<Route path={base_url + "/sound-library"} render={() => <SoundLibrary skills={this.props.skills} useTTS={this.props.useTTS} dots={this.props.dots} debuffs={this.props.debuffs}/>}/>
								<Route path={base_url + "/chinese-names"} component={ChineseNames}/>
							</Grid.Column>
						</Grid.Row>
					</Grid>
				</Router>
			</React.Fragment>
		);
	}
}

const mapStateToProps = state => ({
	language : state.settings.interface.language,
	layout   : state.settings.spells_mode.layout,
	builder  : state.settings.spells_mode.ui.use,
	skills   : state.settings.spells_mode.spells,
	useTTS   : state.settings.spells_mode.use_tts,
	dots     : state.settings.spells_mode.dots,
	debuffs  : state.settings.spells_mode.debuffs,
	mode     : state.internal.mode,
});

export default connect(mapStateToProps)(Settings);
