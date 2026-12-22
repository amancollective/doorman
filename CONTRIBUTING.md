# Contributing to Doorman

Thanks for helping. Doorman is for small brands that run Facebook and Instagram ads and can't watch the comments all day. It acts on their Page in their name, so changes that keep it careful (hide, never delete) and honest about what it can do are the easiest to accept.

## Before you start

- **Bugs:** open an issue with the "Something's broken" form. Say what you did, what you expected and what you saw.
- **Ideas:** open an issue with the "Idea" form before writing code, so we can agree on the shape first.
- **Small fixes** (typos, docs, a clear bug) can go straight to a pull request.

## Working on the code

You need [Node.js](https://nodejs.org) 22 or newer. There's nothing to install from npm: Doorman uses only what comes with Node.

```bash
npm run dev     # the dashboard at http://localhost:8080
npm test        # sorting comments, hiding, replies and the Meta calls
npm run build   # after changing src/, copy it into the demo
```

How it fits together:

| Path | What it does |
| --- | --- |
| `server.mjs` | The HTTP routes for the dashboard, and the check every five minutes. |
| `src/rules.js` | Sorting a comment into scam, spam, abuse, question or fine, and picking a saved reply. |
| `src/meta.js` | The calls to Meta's Graph API: finding posts and ads, reading comments, hiding and replying. |
| `src/core.js` | Checking for new comments, acting on your rules, the inbox and the dashboard's routes. |
| `src/sim.js` | A made-up clothing brand and a stand-in for the Graph API, for the demo and the tests. |
| `site/app/` | The dashboard. Also the demo. |
| `test/` | Tests using Node's built-in test runner. |

## Guidelines

- **Hide, never delete.** Anything Doorman hides can be shown again with one press.
- **Nothing posted on its own.** Replies are suggested, and you press Post reply.
- **Plain rules.** Word lists people can read and change, not a black box.
- **No dependencies.** Doorman uses only Node.
- **Plain language.** Messages and docs are read by people who aren't developers. Say what to do, not what went wrong inside.
- Add or update tests with your change, and run `npm test` before opening a pull request.

## Pull requests

Keep each one to a single change, describe what someone would see before and after, and add a screenshot for anything visual.

By contributing, you agree that your contribution is licensed under the [GNU Affero General Public Licence, version 3](LICENSE).

## Be kind

Assume good intent, keep feedback about the work, and help newcomers. Harassment of any kind isn't welcome here.
