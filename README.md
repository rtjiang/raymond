# One-armed bandits

A slot machine website, just for fun. Everything in it is free and pretend.

Open `index.html` in a browser. There is nothing to install or build.

| Machine | Modelled on | Token worth | Jackpot | Long-run return, before nudges |
| --- | --- | --- | --- | --- |
| Meatball Night | Three cartoon friends at a meatball dinner | $1 | $300 | about 91% |
| Liberty Bell | Charles Fey's machine, about 1899, with his pay card | 5¢ | 50¢ | about 60% |
| Fruit machine | Mechanical fruit machines of the 1930s | 25¢ | $50 | about 90% |
| Double Wild | 1980s dollar machines with weighted reels | $1, bet 1 to 3 | Progressive, from $10,000 | about 97%, rising with the jackpot |

Each pull costs a token. You get 10, and a free set lands 30 minutes after you spend the first.
To refill sooner, solve a random logic puzzle (`PUZZLES`).
Five right in a row (`STREAK`) earns 100 extra tokens (`PRIZE`).
Total winnings add up across all machines and climb through ranks (`RANKS`). **Demo jackpot** is a free show and never counts.

- **Nudges** (`NUDGE`): when a losing pull is one stop from a win, you often get to move one reel and find it.
- **Orders** (`ORDERS`): three goals at a time, paid in tokens.
- **Dinner rush** (`HEAT`, `FOOD`): pulls charge up a 20-second catching game with a best score for each friend.
- **Shop** (`SHOP`): spends the points earned in the dinner rush. It sells looks and a nudge charm, never tokens, so it can't get around the wait.

There are three pages in the one file: play (with the leaderboard), `#shop`, and `#machines` for the odds and history.

The page is in English and Indonesian. Text is written as `T('English','Indonesian')`, and fixed text is in `ID`.

The **leaderboard** uses the shared store of a Claude artifact (`scores/<player>`, one row each).
It needs the `db` and `user` capabilities, so in a plain copy of the file it shows only your own score.

Tokens and winnings are kept in the browser (`FULL` and `EVERY` in `index.html` set the amounts).

Pull the lever by dragging or clicking it, use the Pull button, or press Space.
The machines are defined in the `M` object in `index.html`: reel strips, weights and pay rules.
The odds shown on the page are worked out from that same data, so they follow any change.

`donate/` is a separate family donation site with its own README. The game only links to it, once `DONATE` is set.
