<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/doorman-logo-on-dark.svg">
    <img src="assets/brand/doorman-logo.svg" alt="Doorman" width="280">
  </picture>
</p>

<p align="center"><b>Your ads get the comments. Doorman keeps out the scams.</b><br>Doorman watches the comments under your Facebook and Instagram posts and ads, hides scams, spam and abuse as they arrive, and puts real questions in one inbox with a suggested reply. It hides and never deletes, and posts nothing until you press Post reply. You host it.</p>

<p align="center">
  <a href="https://amancollective.github.io/doorman/app/"><b>Try the demo</b></a> ·
  <a href="#install-it">Install it</a> ·
  <a href="#connect-your-page">Connect your Page</a> ·
  <a href="#rules">Rules</a>
</p>

![Doorman's inbox for a clothing brand: questions about sizing and an exchange, each with a suggested reply and a Post reply button, figures above (5 questions waiting, 6 hidden this week, 3 scams, 2 spam and 1 abusive comment), and a list of hidden comments with Show again links.](docs/example.png)

## What it does

Fake support accounts, "DM me to earn $500 a day" and crypto links turn up under ads within minutes, and a comment section full of them makes a brand look abandoned. Doorman checks your comments every five minutes:

1. **Scams, spam and abuse are hidden.** Each comment is checked against word lists you can read and change: prize and "DM me" scams, follower sellers, crypto pitches, links to other sites, and insults. Look-alike spellings such as `f0llow` are caught too. A hidden comment stays on Facebook or Instagram, hidden from everyone else, and the person who wrote it isn't told.
2. **Questions go to one inbox.** Questions about orders, sizing, shipping, returns and stock are lined up with a saved reply that fits. Edit it if you like, then press **Post reply**. Nothing is posted on its own.
3. **You can undo anything.** Every hidden comment can be shown again with one press, and the log says what was hidden, from whom and why. Set any kind to **Show it to me first** instead of hiding, and those wait under **Flagged for you**.

**What it watches.** Posts on your Facebook Page and Instagram account from the last 30 days (you choose 3 to 90), your Page's ad posts, and, if you add your ad account, the Instagram posts behind your running ads. Replies under Instagram comments are checked too.

**What it doesn't do.** It doesn't delete comments, block or ban people, read direct messages, or cover TikTok or YouTube. It sorts comments with word lists, not AI, so expect to add the words your own spammers use, and to see the odd question it missed or a comment it caught by mistake. Your own accounts and website, listed under **Rules**, are never hidden.

**Tested how.** Sorting, hiding, restoring, replying and the dashboard are tested in [test/](test/) against a stand-in for Meta's Graph API that answers the way Meta's documentation describes. **It hasn't been run against a real Facebook Page or Instagram account yet.** Try it on one post first, and please [open an issue](https://github.com/amancollective/doorman/issues) with what you find.

[Try the demo](https://amancollective.github.io/doorman/app/). It runs the real code in your browser, with a made-up clothing brand. Post replies, show hidden comments again, change the rules and press **New comments arrive** to see new ones sorted. Nothing real is read or changed.

## Install it

You need [Node.js](https://nodejs.org) 22 or newer. Doorman has no other dependencies.

**To try it on your own computer:**

```bash
git clone https://github.com/amancollective/doorman.git
cd doorman
npm start
```

Open [http://localhost:8080](http://localhost:8080). Without a password, the dashboard only answers on that computer.

**On Render:** fork this repository, then in [Render](https://render.com) choose **New**, then **Blueprint**, and pick your fork. Your rules and the comments Doorman has seen are kept on a disk, which needs one of Render's paid plans. Sign in with the `DOORMAN_PASSWORD` that Render made for you, under **Environment**.

**With Docker:**

```bash
docker build -t doorman .
docker run -d -p 8080:8080 -v doorman-data:/data \
  -e DOORMAN_PASSWORD='choose-a-long-password' \
  doorman
```

Doorman only calls out to Meta, so it doesn't need a public address. Put the dashboard on `https` behind your usual proxy if you open it from other devices (set `DOORMAN_TRUST_PROXY=1` if the proxy is on another machine).

## Connect your Page

Doorman uses Meta's Graph API with an app of your own, so your comments go straight from Meta to your server.

1. In [Meta for Developers](https://developers.facebook.com/apps), make an app of the **Business** type.
2. Your Instagram account must be a business or creator account, linked to your Facebook Page.
3. In Meta Business Settings, make a **system user**, give it your Page (and your ad account, for Instagram ads), and make a token for your app with these permissions:
   - `pages_show_list`, `pages_read_engagement`, `pages_read_user_content` and `pages_manage_engagement`, to read, hide and reply on the Page
   - `instagram_basic` and `instagram_manage_comments`, for Instagram
   - `ads_read`, if you want Instagram ads watched
4. Use that token to get your **Page access token** (`GET /me/accounts`), and paste it with your Page ID under **Connections**.

Until Meta has reviewed your app for these permissions, it may only see comments from people with a role on the app, and names may show as "Someone". Meta's review asks what the app does and for a screen recording; the demo shows the screens. Doorman checks the token when you connect and says plainly if a permission is missing.

## Rules

| Kind | Starts as | Examples it catches |
| --- | --- | --- |
| **Scam** | Hide it | "you won", "claim your", "DM me", "earn $", "per day", crypto, bitcoin and forex pitches, fake "verify your account" warnings |
| **Spam** | Hide it | "free followers", "follow for follow", "link in bio", "check my page", and any link to another site |
| **Abuse** | Hide it | insults and slurs from the list, which you should extend |
| **Question** | Inbox | anything asking about an order, size, shipping, returns or stock |

Each kind can be set to **Hide it**, **Show it to me first** or **Leave it**. Saved replies are under **Saved replies**: each has keywords, and the reply with the most matching keywords is suggested.

## Settings

| Setting | What it does |
| --- | --- |
| `DOORMAN_PASSWORD` | Your dashboard password. Needed on any server. Without it, the dashboard only answers on the computer Doorman runs on. |
| `DOORMAN_SECRET` | Optional. Encrypts the Meta token and signs sign-ins. Set a long random value; without it Doorman makes one and keeps it in the data folder. |
| `DOORMAN_DATA_DIR` | Where everything is kept. Default `./data`. |
| `DOORMAN_TRUST_PROXY` | Set to `1` behind a proxy such as Render's. |
| `PORT`, `HOST` | Where to listen. Default `127.0.0.1:8080`; use `HOST=0.0.0.0` on a server. |

**What's kept.** In the data folder, `doorman.json` holds your rules, replies, the Meta token (encrypted) and the comments Doorman has seen, with names. That's information about other people, so keep the folder private.

## Making changes

```bash
npm test        # sorting comments, hiding, replies and the Meta calls
npm run build   # copy src/ into the demo after you change it
```

See [CONTRIBUTING.md](CONTRIBUTING.md). The word lists and saved replies Doorman starts with are in [src/rules.js](src/rules.js).

## Want help?

Doorman is made by **Aman Dudeja**. If you'd like it set up for your brand, with rules and replies that fit your customers, get in touch at **[amandudeja.com](https://amandudeja.com)**.

## Licence

Doorman is released under the [GNU Affero General Public Licence, version 3](LICENSE). If you offer a changed version to others as a service, you must share your changes under the same licence.

The fonts are under the SIL Open Font Licence (see [site/fonts](site/fonts/README.md)). The demo's brand, people and comments are made up. Facebook, Instagram and Meta are trademarks of Meta Platforms; Doorman isn't made by Meta or connected with it. The Doorman name and logo identify this project; see [docs/brand.md](docs/brand.md) for how to use them.

## Contributing

Bug reports, ideas and fixes are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).
