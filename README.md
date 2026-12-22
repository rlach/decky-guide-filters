# Guide Filters

Steam's guide filters in game mode are very handy. Unfortunatelly this view forces filter of visible guides to language you selected for display of your Steam UI. Most of the guides are written in English, so by default all of non-English users or multilangual users will see nothing in this view.

This Steam client [issue](https://github.com/ValveSoftware/steam-for-linux/issues/8818) was reported in 2022 and remains unresolved as of December 2026.

This plugin:
* Allows you to change default filtering language in decky quick access menu
* Adds button to change filters in each game's guide view with all available filters.
* Has Polish and English localization.

## Screenshots

![Change filters button in the Steam Guides view](screenshots/screenshot0-main.jpg)

![Guide language, sorting and popularity period](screenshots/screenshot1-filters-top.jpg)

![Guide category checkboxes and filter controls](screenshots/screenshot2-filters-bottom.jpg)

## AI Use

Vibe coded AI slop. 

## Installation

Requires Decky Loader 4.0.0+

Install the release ZIP through Decky Settings → Developer → Install Plugin from ZIP File. Enable developer mode in Decky's advanced settings if needed.

There is no plan to release on decky store.

## How it works

Open a game's Guides list and select **Change filters** under **Popular Guides** with A or touch. Choose a language and apply. Tick any combination of category checkboxes with A or touch. Guides must match every selected tag. Clear categories to remove this restriction. Sort by popularity over a chosen period, all-time rating or most recent publication. Category, sorting and period settings are saved per game. **Default** follows the Decky side panel setting, initially English. **Steam language** preserves Steam's original request. **All languages** removes the language tag. Favorites and the guide reader are unchanged.

Preferences use Steam UI local storage. Clearing Steam browser data can remove them.

## Development

Use Node 22+, Yarn and Python 3. Run `yarn test` and `yarn build`. Set `STEAM_UI` to an installed steamui directory for the optional client compatibility test. The test runs the installed guide query function against a simulated service transport. The plugin uses React and UI components supplied by Decky 4. No Python backend or runtime dependencies are required.

The integration targets Steam UI changelist 11359101. Steam's private query keys, navigation state, React props and service request shape can change. If the list class changes, the plugin also looks for an active popular guides query and its matching React section.
