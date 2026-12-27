# Family fund

A small private donation site. Members sign in with a personal link, give up to Rp10.000 in any 24 hours with GoPay or QRIS, and say what it is for. Everyone sees the total and the list.

It is separate from the game on purpose: donating changes nothing there, and this site is only for people the owner adds.

- `src/limits.js`: the limit and the amounts.
- `src/worker.js`: sign-in, the limit, Midtrans. `src/page.js`: the page, in English and Indonesian.
- A donation counts only after Midtrans's status API confirms it. The notification and the return page are never trusted alone.
- Midtrans gets the amount and a random order number, not names or notes. The money goes to the bank account set in the Midtrans dashboard.

## Set up (test mode)

It runs on Cloudflare Workers with a D1 database.

```sh
npx wrangler login
npx wrangler d1 create family-fund            # put the printed id in wrangler.toml
npx wrangler d1 execute family-fund --remote --file schema.sql
npx wrangler deploy
npx wrangler secret put OWNER_KEY             # 32 or more random letters and digits
npx wrangler secret put MIDTRANS_SERVER_KEY   # the sandbox server key
```

1. In the Midtrans sandbox dashboard, set the payment notification URL to `https://<site>/midtrans`.
2. Open `https://<site>/j/<OWNER_KEY>` and press Start. It works once. Then add each person and send them their link.
   If the owner loses access: clear `key_hash` on the owner's row, set a new `OWNER_KEY`, and open the new link.
3. In the game's `index.html`, set `DONATE` to `https://<site>/` to show the Donate button.

## Going live

Switch both addresses in `wrangler.toml` to the ones without `sandbox`, replace `MIDTRANS_SERVER_KEY` with the production key, set the notification URL in the production dashboard, and deploy. Test donations are kept apart and never count toward the real total.

## Test

```sh
npx wrangler d1 execute family-fund --local --file schema.sql --persist-to /tmp/fund
node test/run.mjs /tmp/fund
```
