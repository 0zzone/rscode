// Reviewed syntax in workbench and preferences sources. Scope by both declaration and value
// so a new UI message in a mixed function remains visible in the translation inventory.
const app = 'native/crates/app/src/';

export function shellInvariant(file: string, symbol: string, english: string): string | undefined {
	if (!file.startsWith(app)) return;
	const matches = (syntax: RegExp, reason: string) => syntax.test(english) ? reason : undefined;
	switch (file.slice(app.length) + '#' + symbol) {
		case 'semantic_tokens.rs#new':
			return matches(/^(string|number|operator|namespace|struct|class|interface|function|method|variable|property|event)$/, 'TokenClassificationRegistry token type');
		case 'syntax/tree_sitter.rs#standard_token_type':
		case 'theme.rs#GROUPS':
			return matches(/^(string|variable)$/, 'TextMate token scope');
		case 'codicons.rs#DERIVED':
			return matches(/^close$/, 'base icon name for a derived codicon');
		case 'filters/korean_tables.rs#MODERN_CONSONANTS':
		case 'filters/korean_tables.rs#MODERN_FINAL_CONSONANTS':
		case 'filters/korean_tables.rs#COMPATIBILITY_JAMO':
			return matches(/^[A-Z]$/, 'Hangul keyboard mapping');
		case 'settings_editor/validation.rs#validate':
		case 'settings_editor/validation.rs#numeric_errors':
		case 'settings_editor/validation.rs#validate_array':
		case 'policy.rs#definition_type':
			return matches(/^(string|number|integer|array|object|boolean|null)$/, 'JSON Schema type token');
		case 'settings_editor/validation.rs#js_string_to_number':
			return matches(/^0[xob]$/i, 'JavaScript numeric prefix');
		case 'settings_editor.rs#search_suggestions':
			return matches(/^(@lang:|@ext:|\{prefix\}\{id\} |\{tag\} )$/, 'Settings filter syntax');
		case 'settings_editor.rs#KNOWN_TERM_MAPPINGS':
			return matches(/^(power shell|PowerShell|JavaScript|TypeScript|OCaml|jet brains|re sharper|ReSharper)$/, 'product spelling for generated setting labels');
		case 'settings_import.rs#sources':
			return matches(/^(Library\/Application Support|\.config|APPDATA|AppData|Roaming)$/, 'application data location');
		case 'settings_import.rs#sources_in':
			return matches(/^(User|Code|Cursor|VSCodium|\.(vscode(-oss)?|cursor)(-shared)?)$/, 'import source product or directory name');
		case 'main.rs#configure_unc_access':
		case 'main.rs#apply_shell_env':
		case 'user_data_profile.rs#load':
			return matches(/^User$/, 'user data subdirectory');
		case 'profile_template.rs#export_template':
		case 'profile_template.rs#parse_template':
		case 'profile_template.rs#apply_template':
		case 'theme.rs#convert_settings':
			return matches(/^settings$/, 'serialized settings property');
		case 'theme.rs#set_customizations':
			return matches(/^default$/, 'theme color reset sentinel');
		case 'keybinding_editing.rs#update':
		case 'keybinding_editing.rs#entry':
		case 'keybindings.rs#contributed_keybinding_reject':
			return matches(/^key$/, 'keybinding JSON property');
		case 'keybindings.rs#from_keystroke':
		case 'keybindings.rs#single_modifier_dispatch':
		case 'keybindings.rs#user_settings_modifier_labels':
		case 'keybindings.rs#parse_chord':
		case 'keyboard_mapper.rs#single_modifier_dispatch':
		case 'keyboard_mapper.rs#dispatch':
		case 'keybindings_editor.rs#is_modifier_word':
			return matches(/^(meta|option|Meta|(Meta|Alt|Control|Shift)Right|(ctrl|meta|shift|alt)\+)$/, 'keybinding syntax or dispatch code');
		case 'system_wide_keybindings/linux.rs#xdg_trigger':
			return matches(/^(Prior|Next|XF86AudioStop|XF86AudioPlay|Down|CTRL|ALT|SHIFT|LOGO)$/, 'XDG global shortcut trigger');
		case 'host_sync.rs#tab_dto':
			return matches(/^(default|\{group\}~[\w{}~.-]+ )$/, 'extension host tab or editor identifier');
		case 'main_thread_github.rs#fetch_gist':
			return matches(/^(Accept|application\/vnd\.github\+json|X-GitHub-Api-Version|%\{byte:02X\})$/, 'GitHub request header or URL encoding');
		case 'workbench/readonly.rs#message':
			return matches(/^command:\{[01]\}$/, 'read-only action placeholder');
		case 'workbench/markdown_document.rs#is_unsafe_html':
			return matches(/^<(meta|base|iframe|frame|object|embed|script|form|link)$/, 'HTML element prefix');
		case 'power/linux.rs#dispatch_power_signal':
		case 'power/macos.rs#observe_power_events':
			return matches(/^(PrepareFor(Sleep|Shutdown)|\$on(Did(Suspend|Resume|LockScreen|UnlockScreen|ChangeThermalState|ChangeSpeedLimit)|WillShutdown))$/, 'system power event or extension host method');
		case 'main.rs#main':
		case 'cli.rs#main':
		case 'cli.rs#spawn_app':
		case 'shell_env.rs#do_resolve_unix_shell_env':
			return matches(/^(ELECTRON_RUN_AS_NODE|ELECTRON_NO_ATTACH_CONSOLE|VSCODE_(CLI|CWD|SRC|RESOLVING_ENVIRONMENT)|XDG_RUNTIME_DIR|--[a-zA-Z][\w-]*|-[nga]|\/usr\/bin\/open|\{key\}=\{value\})$/, 'launch argument or environment variable');
		case 'walkthroughs.rs#completion_events':
			return matches(/^(onCommand:\{\}|onLink:\{href\}|onContext:\{\}|stepSelected:\{\}|extensionInstalled:\{\})$/, 'walkthrough completion event');
		case 'workbench/views_welcome.rs#workbench_contents':
		case 'walkthroughs.rs#BUILT_INS':
			if (/^\[\{(open|recent|add)?\}\]\((command:[\w.:]+|https:\/\/[^\s)]+)\)$/.test(english)) return 'Markdown link around a translated label';
			if (symbol === 'workbench_contents' && (english === 'default' || english === '2_open')) return 'welcome view condition or group';
			break;
		case 'workbench/user_data_profile.rs#profile_menus':
			if (/^(2_configuration|1_manage(_profiles)?|0_profiles|workbench\.profiles\.actions\.profileEntry\.\{\})$/.test(english)) return 'profile menu group or command identifier';
			break;
		case 'menus.rs#TITLE_BAR_TOGGLES':
		case 'menus.rs#build_workbench_menus':
		case 'workbench/customize_layout.rs#SECTIONS':
		case 'workbench/outline_actions.rs#outline_menus':
		case 'walkthroughs.rs#START_ENTRIES':
			break;
		default:
			return;
	}
	// A doubled ampersand can also mark a mnemonic. Require a known context key.
	if (!/^[!() ]*(?:config\.|(?:isWeb|isMac|isCompactTitleBar|isWorkspaceTrusted|isAuxiliaryWindow|isDominatedByLongLines|editorIsOpen|editorPartModal|focusedSessionIsAttach|workspacePlatform|workspaceFolderCount|workbenchState|activeEditor|updateState|testing|multiDiffEditorFileListPosition|multiDiffEditorFileListViewMode|multiCursorModifier|notebookCellLineNumbers|diffEditorAutomaticRenderSideBySide|extensionStatus|extensionDisallowInstall|openFolderWorkspaceSupport|panelAlignment|quickInputAlignment|currentProfile|hasProfiles|outlineSortMode|view|scmHistoryItemCount|scm)\b|\{side_by_side\})/.test(english)) return;
	return matches(/^(?=.*(?:!|[=!]=|&&|\|\|))[!() ]*[a-z][\w.{}]*(?: *(?:[=!]=|&&|\|\|) *[!() ]*(?:[\w.{}]+|'[\w.{}-]*')\)*)*$/, 'menu or view context key expression');
}
