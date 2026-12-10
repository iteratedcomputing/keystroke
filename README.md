<img src="public/favicon.svg" width="72" alt="keystroke logo" />

# keystroke

a markdown editor with an optional deadline. open it and write. when you
want pressure, start a timer: pick how long you have, and when the clock hits
zero your post ships through a hook you provide. no extensions.

## how it works

1. keystroke opens straight into a blank page with a live markdown preview
2. `save` (cmd+s) writes the post to `~/Documents/keystroke` (or every
   folder ticked in the left sidebar) as `YYYY-MM-DD-slug.md`; later saves
   update the same file. `new`
   (cmd+shift+n) saves and starts a blank page
3. `publish` runs your hook on the post right now
4. `timer` picks a duration (10, 15, 30, 45, or 60 minutes) and starts the
   clock on whatever you have so far. at zero, keystroke writes the post to a
   markdown file and runs your hook with it

## sidebars

- **folders and ideas** (cmd+b, left): tick one or more folders and every
  save writes the draft to each of them. below that, jot ideas; `write it`
  starts a new draft titled with the idea. each idea is a markdown file in
  `ideas/` (gitignored, `KEYSTROKE_IDEAS_DIR` to move it): the `# heading`
  is its title, optional `stage:` and `created:` front matter sit above,
  and anything below is your notes. `×` moves it to `ideas/archive/`
- **feedback** (cmd+l, right): chat with any [openrouter](https://openrouter.ai)
  model about the whole draft. each tab is a model, so `send to all` runs the
  same prompt against several side by side. the default prompt asks for
  structured feedback on clarity, structure, and turns of phrase
- **passages**: select text and press cmd+shift+k to ask about just that passage.
  it gets its own thread under `passages`, stays highlighted in the editor as
  you keep writing, and shows the latest reply when you hover it

feedback needs an api key. copy `.env.example` to `.env` and set
`OPENROUTER_API_KEY`, then restart. threads live with the current draft in
the browser; folders and your model tabs are kept in
`~/Library/Application Support/keystroke` (`KEYSTROKE_STATE_DIR` to move it).

the hook is only needed to publish or start a timer. a timer with nowhere to
ship to is just a draft, so keystroke shows setup instructions instead.

## editing

- cmd+p (or the `preview` button) toggles a rendered markdown preview beside
  the editor that updates as you type
- select text and type a bracket, parenthesis, or quote to wrap the
  selection in the pair instead of replacing it
- cmd+k inserts a markdown link. with text selected it becomes the link text
  and the `url` placeholder is selected for you to type over; a selected url
  becomes the link target instead
- cmd+f finds text in the draft. every match is highlighted; enter or cmd+g
  jumps to the next, shift+enter or cmd+shift+g to the previous, and esc
  closes the bar with the match selected

## examples

![editor](docs/screenshots/write.png)

![split preview](docs/screenshots/preview.png)

![shipped](docs/screenshots/done.png)

## install

requires node >= 20.

```sh
git clone https://github.com/iteratedcomputing/keystroke.git
cd keystroke
npm install
```

## run

just trying it out? start with the bundled word-count hook, which counts
your words and publishes nothing:

```sh
make demo
```

for real use, create a hook (any executable works). start from the
word-count example and overwrite it with your own publishing logic:

```sh
cp hooks/wordcount.sh hook
chmod +x hook
```

then start the app:

```sh
make dev
```

it opens http://localhost:7777 in your browser automatically. set
`KEYSTROKE_OPEN=0` to skip that.

your hook stays yours: `./hook` and `hooks/local/` are gitignored, so
personal hooks never end up in the repo. set `KEYSTROKE_HOOK` to use hooks
anywhere else, `KEYSTROKE_DRAFTS_DIR` to save somewhere other than
`~/Documents/keystroke`, and `PORT` to change the port.

## mac app

keystroke also runs as a desktop app with its own window and dock icon. it
starts the same server in the background (on port 7778) and quits it when you
quit the app. requires the xcode command line tools.

```sh
make app          # builds build/Keystroke.app
make install-app  # builds and copies it to ~/Applications
```

the app remembers this checkout's path and your node, so `./hook` and
`hooks/local/` work the same as with `make dev`. rebuild after moving the
repo or switching node versions. menu shortcuts: cmd+n new, cmd+s save,
cmd+o show the drafts folder, cmd+p toggle preview, cmd+b folders and
ideas, cmd+l feedback, cmd+f find, cmd+k insert a link, cmd+shift+k ask about the selection. `choose folder…` in
the left sidebar opens a native folder picker. server output goes to
`~/Library/Logs/keystroke.log`.

## the hook

your hook receives the finished post as a markdown file path in `$1`, plus
`KEYSTROKE_TITLE`, `KEYSTROKE_SLUG`, and `KEYSTROKE_DURATION_MINUTES` in the
environment. exit 0 means published; anything else surfaces the failure in
the ui with your draft path so nothing is lost.

chain hooks by separating paths with colons. they run in order, and each
must exit 0 before the next starts:

```sh
export KEYSTROKE_HOOK=./hooks/front-matter.sh:./hooks/publish.sh
```

pass per-run values to your hooks with `--x-` flags instead of exporting env
vars. `--x-blog-tags=tech` becomes `KEYSTROKE_BLOG_TAGS=tech` in the hook
environment (uppercased, dashes to underscores). a bare flag like
`--x-blog-dry-run` is set to `1`:

```sh
node src/server.js --x-blog-tags=tech
make dev ARGS="--x-blog-tags=tech"
```

`make` treats `--`-prefixed words as its own options, so pass them through
the `ARGS` variable rather than `make dev --x-...`.

see [docs/hooks.md](docs/hooks.md) for the full contract and a
publish-to-blog example.

## development

```sh
make format   # prettier
make test     # node --test
make build    # no-op, nothing to compile
make dev      # run the server
make demo     # run the server with the bundled word-count hook
make app      # build the mac app
```
