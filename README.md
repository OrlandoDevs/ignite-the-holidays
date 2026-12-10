# ODevs Presents - Ignite the Holidays - Ignite Decks

The slide runner for Ignite the Holidays. It plays the whole night from one page: every talk in order, 20 slides each, advancing every 15 seconds on their own.

Each talk opens on a title slide (talk name and speaker) that **waits** until the presenter presses → , so the next speaker can get to the stage. Then the slides run by themselves. A small `7 / 20` counter with a countdown bar in the corner shows speakers where they are.

## Quick start

```bash
nvm use          # Node 26 (see .nvmrc)
npm install
npm start        # builds the newest show in shows/ and serves it at http://localhost:9000
```

Open the page in Chrome, press **F** for full screen, and you're ready.

## Running the night

| Key | What it does |
| --- | --- |
| → or Space | Start the talk on its title slide. Its slides then advance on their own. |
| A | Pause or resume the auto-advance (the counter shows **Paused**) |
| G | Jump to a talk: type its deck name (e.g. `rust`) and press Enter |
| O or Esc | Overview of every slide |
| F | Full screen |
| B or . | Black out the screen |

Other key presses and clicks during a talk don't stop the timer, so a bumped keyboard won't derail anyone.

You can also open a talk directly: `http://localhost:9000/#/rust`. `npm start` prints the link for every talk in the lineup. If the browser is reloaded, it comes back to the same slide.

## Adding a speaker's slides

Speakers send a PDF (best), a PowerPoint/Keynote file, or a folder of images. One command converts the slides and adds the talk to this year's lineup:

```bash
npm run convert -- rust ~/Downloads/learning-rust.pdf --title "Learning Rust" --speaker "Anders Ackerman"
```

- The first argument is the deck name: lowercase letters, numbers and dashes. It becomes the folder `resources/images/rust/` and the talk's link (`#/rust`).
- Slides are saved as `01.png`, `02.png`, … at 1920px wide. Running it again replaces them, so updated slides are easy.
- New talks are added before Ignite Karaoke. Re-running with `--title` or `--speaker` updates the existing entry.
- It warns if the deck doesn't have 20 slides or isn't 16:9.

What you need installed:

- **PDF:** `pdftoppm`, from poppler (`sudo apt install poppler-utils`, `brew install poppler`).
- **PowerPoint or Keynote:** LibreOffice as well (`sudo apt install libreoffice-impress`, `brew install --cask libreoffice`). Without it, the command explains what to do. The simplest fix is to export the deck to PDF first.
- **Folder of images:** nothing. Files are copied in natural order (`slide2` before `slide10`), and spaces in names are fine.

Preview just one deck while you work: `npm start -- --only rust`.

## The show file

Each year has a lineup in `shows/<year>.json`. `npm start` uses the newest one; pass a year to use another (`npm start -- 2025`).

```json
{
  "year": 2026,
  "theme": "dark",
  "secondsPerSlide": 15,
  "sponsors": [{ "name": "BlueWave" }, { "name": "Acme", "logo": "resources/images/acme.svg" }],
  "lineup": [
    { "deck": "welcome-2026", "kind": "info", "intro": "welcome" },
    { "deck": "rust", "title": "Learning Rust", "speaker": "Anders Ackerman" },
    { "deck": "break", "kind": "info" },
    { "deck": "improv-orig", "kind": "karaoke", "title": "Ignite Karaoke" }
  ]
}
```

Reorder the talks by moving lines around. Each lineup entry can have:

| Field | Meaning |
| --- | --- |
| `deck` | Folder name in `resources/images/` (required) |
| `title`, `subtitle`, `speaker` | Shown on the generated title slide |
| `kind` | `talk` (default, expects 20 slides), `info` (welcome/break, any number of slides, or none), or `karaoke` (20 random images, reshuffled on every build) |
| `intro` | `false` for no title slide, or the name of a markdown file in `slides/` to use instead of a generated one |
| `hold` | `false` to let the title slide move on by itself after 5 seconds |
| `seconds` | Seconds per slide for this entry |
| `slides` | Use only this many slides |
| `pool` | Karaoke only: how many random slides to take from each folder, e.g. `{ "improv-orig": 3, "improv-ai": 1 }`. Entries that share a folder never repeat a slide. |
| `smallTitle` | `true` to use a smaller title, so a short title and its subtitle both fit |

Without a `title`, the title slide comes from `slides/<deck>.md` if it exists, which is how the 2025 decks work. `{{year}}` and `{{sponsors}}` in those files are filled in from the show file. That's how `welcome.md` and `break.md` stay current each year.

A talk whose slides haven't arrived yet still builds: it gets a "Slides coming soon" placeholder, so the show never breaks.

### Checking the lineup

```bash
npm run check
```

```text
#  Deck          Kind     Title                          Slides    Status
-  ------------  -------  -----------------------------  --------  ------------------------------
1  welcome-2026  info     Ignite the Holidays            0         ok
2  rust          talk     Learning Rust, Anders Acker…   20        ok
3  nes           talk     Just In Time, Matthew Shapiro  0         !  no slides yet (add them with: …)
4  improv-orig   karaoke  Ignite Karaoke, Ignite Improv  20 of 24  ok
```

## Ignite Karaoke

Ignite Karaoke follows the [Ignite](http://www.ignitetalks.io/) format (20 slides, 15 seconds each), with a twist: the presenter has never seen the slides. Drop images into a folder such as `resources/images/improv-2026/` and add it with `"kind": "karaoke"`. Each build picks 20 at random in a new order.

To give several volunteers a turn, split it into rounds: one karaoke entry per round, each with its own title slide (which waits for → while the next volunteer gets on stage) and a `pool`. In 2026 there are five rounds of four slides, each with three photos from `improv-orig` and one AI joke slide from `improv-ai`.

> **PLEASE PLEASE**: don't peek in the `improv-` folders. It would be cheating!

## Other commands

| Command | What it does |
| --- | --- |
| `npm run build` | Build `index.html` without starting a server |
| `npm run dist` | Build a self-contained copy in `dist/` (for another laptop or a USB stick) |
| `npm start -- --seconds 3` | Rehearse the whole night quickly with 3-second slides |
| `npm test` | Formatting, lint and tests (including a headless-browser run of a show) |

The tests use Playwright's Chromium. If it isn't downloaded yet, run `npx playwright install chromium` once.

## Thank you

Thanks to everyone who has taken part in Ignite the Holidays.

A 2025 shout-out goes to Felipe Hernandez for modernizing this platform. It is now original enough to call its own, having moved off the generation tools it used to rely on.

## Credits

> "If I have seen further it is by standing on the shoulders of Giants." -- Isaac Newton

- [reveal.js: the HTML presentation framework](https://revealjs.com)
- [Unsplash: freely usable images](https://unsplash.com)
