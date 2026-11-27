# BunkerBot

A wonderfully useless (and slightly helpful) desktop robot companion living in your Obsidian sidebar.

![BunkerBot in action](assets/demo.gif)

| Standard mode | December mode |
| :---: | :---: |
| ![Standard mode](assets/normal.png) | ![December mode](assets/december.png) |

## Features

- **Alive & interactive:** Follows your cursor, blinks, fidgets, stretches, walks around, and reacts when you poke him (poke too many times and he gets grumpy).
- **Drag & drop physics:** Pick him up with your mouse or finger, watch him flail in mid-air, and drop him back down with gravity and bounce.
- **Vault reactions:** Celebrates with confetti when you check off tasks (`- [x]`), waves when you create new notes, and cheers you on when you hit a writing flow.
- **Built-in Pomodoro timer:** Optional focus & break timer with customizable durations right inside the widget.
- **Daily rhythm:** Adapts his base mood to the time of day—morning coffee, afternoon Wi-Fi panic, weekend beers, and late-night standby.
- **December mode:** Automatically puts on a full Santa suit (hat, beard, coat, and belt) with gentle falling snow in December (or toggle **Always On** in settings).
- **Optional retro sound effects:** Lightweight synthesized Web Audio beeps and fanfares (zero audio files, off by default).

## Installation

### Manual / Development
1. Clone this repository.
2. Place `robot.svg` inside `src/robot.svg`.
3. Run `npm install` and `npm run build`.
4. Copy `main.js`, `manifest.json`, and `styles.css` into `<your-vault>/.obsidian/plugins/bunker-bot/`.
5. Enable **BunkerBot** in Obsidian under **Settings → Community plugins**.

## License

MIT
