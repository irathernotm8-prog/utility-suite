// Droid — what Claude, Codex (GPT) and the in-app models can do with the virtual phones. One list, shared by the
// MCP server (Claude app, Claude Code, Codex) and the in-app AI tab, so every AI has the same powers.
'use strict';

const S = (props, required = []) => ({ type: 'object', properties: props, required });
const str = (d) => ({ type: 'string', description: d });
const num = (d) => ({ type: 'number', description: d });
const bool = (d) => ({ type: 'boolean', description: d });
const device = str('Device name or id (optional: defaults to the running device the user is looking at, or the only one running)');
const look = bool('Return a screenshot afterwards (default true)');
const target = {
  x: num('Device pixels from the left (see screenshot / ui_elements)'), y: num('Device pixels from the top'),
  text: str('Instead of x/y: tap the on-screen element whose text matches (exact first, then contains, case-insensitive)'),
  id: str('Instead of x/y: the element’s resource id (e.g. com.app:id/play or just play)'),
  desc: str('Instead of x/y: the element’s content description (accessibility label)'),
  index: num('If several elements match, which one (0 = first, default 0)'),
};
const RO = { readOnlyHint: true };
const DESTRUCTIVE = { destructiveHint: true };

const INSTRUCTIONS = `Droid runs real Android phones and tablets (Google's Android Emulator) on the user's computer. With these tools you can start a device, look at its screen, tap, swipe and type like a person, install and open apps, and look inside apps and games: their APK files, downloaded game data (OBB), saved data, logs and the Android shell. Read droid_guide once before a longer task.`;

const GUIDE = `# Droid guide

## Devices
- list_devices shows every saved device: state, Android version and flavour, screen size, and whether you can get root.
- start_device boots one (and waits until Android is ready; the first start of a new device can take a few minutes, and may download Android first). The user sees it in its own window while you work.
- Most tools take an optional "device". Without it they use the device the user is looking at, or the only one running.
- create_device makes a new one if nothing fits (for example, one with root for looking at private app data).

## Seeing and acting
- screenshot returns the screen as a picture. Coordinates for tap / long_press / swipe are DEVICE pixels; the screenshot tells you the factor (image px × factor = device px).
- ui_elements lists what's on screen (text, ids, accessibility labels, clickable, centre point in device pixels). Prefer tap with text / id / desc over guessing coordinates. Games and video draw everything themselves, so ui_elements is empty there: use screenshots.
- tap, long_press, swipe, type_text, press_key all return a screenshot afterwards unless look:false. press_key "back" / "home" / "recents" for navigation.
- wait gives a slow screen (a game loading, a download) time, then shows it.
- Be patient after starting apps: games can take 10–60 s on first launch.

## Apps
- list_apps (installed by the user), open_app, app_info (version, APK paths, data folders and sizes, permissions, engine guess), uninstall_app.
- install_app takes a file on the computer (.apk, .apkm, .xapk, .apks), an https link to one, or an F-Droid package id. search_apps searches F-Droid.
- Play Store apps: on a "Google Play" device use open_play_store, then tap through the store (the user may need to sign in once; ask them rather than typing passwords). Never enter the user's passwords or payment details.

## Looking inside apps and games (game files)
- inspect_app copies an app's APKs to the computer, lists what's inside (folders, biggest files, native libraries by processor), guesses the engine (Unity, Unreal, Godot, Cocos, GameMaker, Flutter, React Native, Xamarin…), and lists its downloaded data: /sdcard/Android/obb/<package> (big game data), /sdcard/Android/data/<package> (downloaded assets, caches), and /data/data/<package> (private saves and settings, root only).
- list_files, read_file, copy_from_device and copy_to_device work on any path. Files copied off land in ~/Downloads/Droid/<device>/ on the computer, in a new folder each time (never overwriting).
- Root: "Google APIs" and "Pure Android" devices allow root, so /data/data/... is readable. "Google Play" devices don't (Android blocks it); there only shared storage, OBB and APKs are readable, plus run-as for debuggable apps. If the task needs private data, say so and suggest a Google APIs device.
- shell runs any Android shell command (pm, am, dumpsys, getprop, ls, cat, find…), as root when root:true and the device allows it. logcat reads the system log, optionally for one app.

## Being a good guest
- Tell the user what you're doing in plain words. Don't uninstall apps, wipe data or delete files unless they asked.
- When you find what they wanted (for example the game's files), say where it is on the device and where you copied it on the computer.`;

const TOOLS = [
  { name: 'droid_guide', title: 'Droid guide', description: 'How to drive Droid well: devices, seeing the screen, tapping, apps, and looking inside apps and games. Read once before a longer task.', inputSchema: S({}), annotations: RO },
  { name: 'list_devices', title: 'Devices', description: 'Every saved virtual device with its state (running, starting, off), Android version and flavour (Google Play / Google APIs / Pure Android), screen, memory, whether root is possible, and which one the user is looking at.', inputSchema: S({}), annotations: RO },
  { name: 'create_device', title: 'New device', description: 'Make a new virtual device. Android version like "15" or "16" (default: newest well-tested), flavour "play" (Play Store, no root), "google" (Google services, root) or "pure" (plain Android, root). The Android download happens on first start.', inputSchema: S({ name: str('Name shown in Droid'), android: str('Android version, e.g. "14", "15", "16"'), flavour: str('play | google | pure (default play)'), style: str('pixel | galaxy | tablet | island | custom (default pixel)'), ram_gb: num('Memory in GB (default 4)'), storage_gb: num('Storage in GB (default 64)') }, ['name']) },
  { name: 'start_device', title: 'Start a device', description: 'Turn a device on and wait until Android is ready (up to ~10 minutes the first time, including any download). Opens its window so the user can watch. Returns a screenshot.', inputSchema: S({ device, cold_boot: bool('Start fresh instead of resuming the saved state'), wait: bool('Wait until Android is ready (default true)') }) },
  { name: 'stop_device', title: 'Turn a device off', description: 'Turn a device off (its state is saved for next time).', inputSchema: S({ device }) },
  { name: 'screenshot', title: 'Look at the screen', description: 'The device screen as a picture, plus the app in front and how image pixels map to device pixels.', inputSchema: S({ device, max_size: num('Longest side of the picture in px (default 1024, max 2048)') }), annotations: RO },
  { name: 'ui_elements', title: 'What’s on screen', description: 'The on-screen elements (text, resource id, accessibility label, class, clickable/scrollable, centre point and bounds in device pixels). Empty for games and video, which draw their own pixels.', inputSchema: S({ device, all: bool('Include elements without text or label (default false)') }), annotations: RO },
  { name: 'tap', title: 'Tap', description: 'Tap a point (device pixels) or an element found by text / id / desc. Returns a screenshot.', inputSchema: S({ device, ...target, look }) },
  { name: 'long_press', title: 'Long press', description: 'Press and hold a point or element (default 800 ms).', inputSchema: S({ device, ...target, ms: num('How long to hold (default 800)'), look }) },
  { name: 'swipe', title: 'Swipe / scroll', description: 'Swipe from one point to another (device pixels), or give direction up/down/left/right to scroll the screen (up = finger moves up = content scrolls down).', inputSchema: S({ device, direction: str('up | down | left | right (instead of points)'), x1: num('Start x'), y1: num('Start y'), x2: num('End x'), y2: num('End y'), ms: num('Duration (default 350)'), look }) },
  { name: 'type_text', title: 'Type', description: 'Type text into the focused field (tap the field first). enter:true presses Enter afterwards.', inputSchema: S({ device, text: str('Text to type'), enter: bool('Press Enter afterwards'), look }, ['text']) },
  { name: 'press_key', title: 'Press a key', description: 'Press a button: back, home, recents, enter, delete, tab, escape, power, volume_up, volume_down, menu, search, or arrow keys up/down/left/right.', inputSchema: S({ device, key: str('Key name'), look }, ['key']) },
  { name: 'wait', title: 'Wait', description: 'Wait a few seconds (max 60) for something slow, then return a screenshot.', inputSchema: S({ device, seconds: num('Seconds to wait (default 3)'), look }) },
  { name: 'list_apps', title: 'Installed apps', description: 'Apps on the device (package and version code), for apps the user installed (all:true includes the system ones).', inputSchema: S({ device, all: bool('Include system apps') }), annotations: RO },
  { name: 'open_app', title: 'Open an app', description: 'Launch an app by package name (or by part of its name).', inputSchema: S({ device, package: str('Package, e.g. com.supercell.clashroyale'), look }, ['package']) },
  { name: 'app_info', title: 'App details', description: 'Version, install date, APK files (base and splits) with sizes, data folders (OBB, external data, private data) with sizes, requested permissions, the main activity and an engine guess.', inputSchema: S({ device, package: str('Package name') }, ['package']), annotations: RO },
  { name: 'install_app', title: 'Install an app', description: 'Install from a file on the computer (.apk, .apkm, .xapk, .apks), an https link to one, or an F-Droid package id. Bundles and their game data (OBB) are handled.', inputSchema: S({ device, source: str('Path on the computer, https link, or F-Droid package id') }, ['source']) },
  { name: 'search_apps', title: 'Search F-Droid', description: 'Search F-Droid’s free apps (open source, signed). Use install_app with the package id.', inputSchema: S({ query: str('What to look for') }, ['query']), annotations: RO },
  { name: 'open_play_store', title: 'Open the Play Store', description: 'Open the Play Store on a Google Play device at an app’s page or a search. The user may have to sign in once.', inputSchema: S({ device, package: str('Package to open'), query: str('Or a search'), look }) },
  { name: 'open_url', title: 'Open a link', description: 'Open a web address on the device (its browser, or the app that handles it).', inputSchema: S({ device, url: str('https:// address'), look }, ['url']) },
  { name: 'uninstall_app', title: 'Uninstall', description: 'Remove an app from the device. Only when the user asked.', inputSchema: S({ device, package: str('Package name') }, ['package']), annotations: DESTRUCTIVE },
  { name: 'inspect_app', title: 'Look inside an app or game', description: 'For finding an app’s or game’s files: copies its APKs to the computer, summarises what’s inside (top folders, biggest files, native libraries, asset formats), guesses the engine, and lists its OBB, external data and (with root) private data folders with sizes. copy_data:true also copies the OBB and external data to the computer.', inputSchema: S({ device, package: str('Package name'), copy_data: bool('Also copy OBB + external data to the computer (can be big)'), max_entries: num('How many of the biggest files to list (default 40)') }, ['package']) },
  { name: 'list_files', title: 'List files', description: 'List a folder on the device with sizes and dates (depth up to 3). /data/... needs root.', inputSchema: S({ device, path: str('Folder, e.g. /sdcard/Android/obb'), depth: num('Levels to go down (default 1, max 3)') }, ['path']), annotations: RO },
  { name: 'read_file', title: 'Read a file', description: 'Read a file on the device: text is returned as text (up to max_bytes), anything else as a short hex/strings preview with its size and type.', inputSchema: S({ device, path: str('File path'), max_bytes: num('Default 65536, max 1000000') }, ['path']), annotations: RO },
  { name: 'copy_from_device', title: 'Copy to the computer', description: 'Copy files or folders from the device to the computer (into ~/Downloads/Droid/<device>/<time>/ unless to is given). Returns where they landed.', inputSchema: S({ device, paths: { type: 'array', items: { type: 'string' }, description: 'Device paths' }, to: str('Folder on the computer (optional)') }, ['paths']) },
  { name: 'copy_to_device', title: 'Copy to the device', description: 'Copy a file or folder from the computer onto the device (default /sdcard/Download/).', inputSchema: S({ device, local_path: str('Path on the computer'), to: str('Device folder (default /sdcard/Download/)') }, ['local_path']) },
  { name: 'shell', title: 'Android shell', description: 'Run an Android shell command (sh) on the device and get its output (cut at 30k characters). root:true runs it as root where the device allows it.', inputSchema: S({ device, command: str('Shell command'), root: bool('Run as root'), timeout: num('Seconds (default 60, max 600)') }, ['command']) },
  { name: 'logcat', title: 'System log', description: 'Recent lines from the Android log, optionally only for one app, or only warnings and errors. clear:true empties it first (then reproduce and call again).', inputSchema: S({ device, package: str('Only this app'), lines: num('How many (default 200, max 2000)'), level: str('V, D, I, W or E (minimum level)'), clear: bool('Clear the log instead') }), annotations: RO },
  { name: 'set_location', title: 'Set GPS', description: 'Move the device to a place: lat/lng, or a city name from Droid’s list.', inputSchema: S({ device, lat: num('Latitude'), lng: num('Longitude'), city: str('City name') }) },
];

module.exports = { TOOLS, INSTRUCTIONS, GUIDE };
