# 🎩 Golden Thimble

A polished, casino-styled **Thimbles** (shell / cup-and-ball) game — built to match the
dark leather + gold/red/green neon look of the reference concept, with mechanics
modelled on **SportyBet / Evoplay "Thimbles."**

No build step, no dependencies. Open `index.html` and play.

---

## 🎮 How to play

1. Set your **stake** with the − / + dial or the quick-chips (5 · 10 · 25 · 50 · 100).
2. Choose a **risk mode**:
   | Mode | Balls hidden | Win chance | Payout |
   |------|-------------|-----------|--------|
   | **1 ball** (high risk) | 1 of 3 cups | 33.33 % | **2.88×** |
   | **2 balls** (safer) | 2 of 3 cups | 66.67 % | **1.44×** |
3. Press **BET**. The ball(s) are shown, the cups **shuffle**, then you **pick one cup**.
4. If your cup hides a ball, you win `stake × multiplier`.

Both modes run at a **96 % RTP** — exactly like the real game
(`0.3333 × 2.88 = 0.96` and `0.6667 × 1.44 = 0.96`).

### Extras
- **Autoplay** — pick 5 / 10 / 25 / 50 / ∞ rounds (stops on target reached or low balance).
- **Sound** toggle (WebAudio blips, no asset files).
- **Keyboard:** `Space` = bet, `1` = 1-ball mode, `2` = 2-ball mode.
- **Reset** (🗑) restores the 1,000-credit starting balance and reveals the previous
  server seed so past rounds can be verified.
- Balance, stake, mode and history persist in `localStorage`.

---

## 🔒 Provably fair

Each round's outcome is derived deterministically:

```
emptyCup = HMAC-SHA256(serverSeed, `${clientSeed}:${nonce}`)  mod 3
```

- The **hashed** server seed is shown before you play (open *⚖ Provably Fair*).
- The **plain** server seed is revealed on reset, so you can re-compute and verify
  every past round's `nonce`.

---

## 🗂 Files

| File | Purpose |
|------|---------|
| `index.html` | Markup / layout |
| `styles.css` | Casino theme, cups, chips, animations |
| `game.js`   | Game engine: RNG, shuffle, payouts, autoplay, persistence |

## ▶️ Run locally

Just open the file:

```bash
# macOS
open index.html
# Linux
xdg-open index.html
```

Or serve it (handy on mobile):

```bash
python3 -m http.server 8000   # then visit http://localhost:8000
```

---

*This is a play-money demo for entertainment. No real wagering.*
