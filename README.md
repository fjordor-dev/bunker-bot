# BunkerBot

A playful desktop robot companion living in your Obsidian sidebar—complete with drag-and-drop physics, smart vault reactions, a built-in Pomodoro timer, seasonal outfits, and a growing pixel plant.

![BunkerBot in action](assets/demo.gif)

| Standard mode | December mode |
| :---: | :---: |
| ![Standard mode](assets/normal.png) | ![December mode](assets/december.png) |


## Features

### Interactive & Alive
- **Cursor tracking & idle life:** Follows your mouse, blinks, fidgets, stretches, walks around, and reacts when poked.
- **Drag & drop physics:** Pick him up, watch him flail in mid-air, and drop him back down with gravity and bounce.
- **Daily rhythm:** Adapts his base mood to the time of day—morning coffee, afternoon Wi-Fi panic, weekend beers, and late-night standby.
- **Built-in Pomodoro timer:** Focus and break timer with customizable durations right inside the widget.
- **Optional retro sound effects:** Lightweight synthesized Web Audio beeps and fanfares (zero audio files, off by default).

### Visuals & Environment
- **Living day/night background:** Dynamic sky gradient with sun, moon, and twinkling stars that follow the time of day.
- **Obsidian accent color:** BunkerBot's glowing eyes automatically match your current Obsidian theme accent color.
- **Seasons & holiday outfits:** Automatically switches between **December** (full Santa suit, beard, and falling snow), **Halloween** (witch hat), **Summer** (sunglasses), and **New Year** (party hat)—or pick your favorite manually in settings.
- **Growing pixel plant:** A tiny pixel plant in the corner that grows stage by stage as you complete tasks and Pomodoro sessions.

### Smart Vault Reactions
- **Task celebrations:** Celebrates with confetti when you check off tasks (`- [x]`) and reacts when you uncheck them.
- **Typing speed & writer's block:** Puts on a sweatband with antenna sparks during fast typing bursts, and quietly taps the glass if you pause mid-note.
- **Dramatic file deletion:** Pulls out a broom and sweeps up the digital crumbs when a note is deleted.
- **Tag reactions:** Visual props when you type common tags in your notes:
  - `#idea`, `#idé`, `#brainstorm` — glowing lightbulb
  - `#bug`, `#fix`, `#error` — magnifying glass
  - `#todo`, `#task`, `#wip` — notepad & focused look
  - `#urgent`, `#important`, `#deadline` — blinking red antenna alert
  - `#book`, `#read`, `#study`, `#research` — reading glasses
  - `#coffee`, `#break`, `#fika` — fresh cup of coffee

### Energy & Coffee Meters
- **Battery & coffee bars:** Slowly drain over time and recharge when you complete tasks, finish Pomodoro sessions, write `#coffee`, or click the **`+☕`** refill button.

## Installation

### From Obsidian Community Plugins (Recommended)
1. Open **Settings → Community plugins** in Obsidian.
2. Click **Browse** and search for **BunkerBot**.
3. Click **Install**, then **Enable**.

### Manual Installation (from GitHub Releases)
1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/fjordor-dev/bunker-bot/releases/latest).
2. Create a folder named `bunker-bot` inside `<your-vault>/.obsidian/plugins/`.
3. Move the three downloaded files into that folder.
4. Reload Obsidian and enable **BunkerBot** under **Settings → Community plugins**.

### Build from Source (Development)
1. Clone this repository.
2. Run `npm install` and `npm run build`.
3. Copy `main.js`, `manifest.json`, and `styles.css` into `<your-vault>/.obsidian/plugins/bunker-bot/`.

## Usage
Click the **robot icon** in the left ribbon to open BunkerBot in the right sidebar. Customize appearance, seasons, Pomodoro durations, sound effects, and custom speech lines under **Settings → BunkerBot**.

## License
MIT
