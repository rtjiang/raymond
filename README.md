# One-armed bandits

A slot machine website, just for fun. Play money only.

Open `index.html` in a browser. There is nothing to install or build.

| Machine | Modelled on | Coin | Jackpot | Long-run return |
| --- | --- | --- | --- | --- |
| Meatball Night | Three cartoon friends at a meatball dinner | $1 | $300 | about 91% |
| Liberty Bell | Charles Fey's machine, about 1899, with his pay card | 5¢ | 50¢ | about 60% |
| Fruit machine | Mechanical fruit machines of the 1930s | 25¢ | $50 | about 90% |
| Double Wild | 1980s dollar machines with weighted reels | $1 to $3 | Progressive, from $10,000 | about 97%, rising with the jackpot |

Pull the lever by dragging or clicking it, use the Pull button, or press Space.
The machines are defined in the `M` object in `index.html`: reel strips, weights and pay rules.
The odds shown on the page are worked out from that same data, so they follow any change.
