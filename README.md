<img src="public/favicon.svg" width="72" alt="keystroke logo" />

# keystroke

a markdown editor with an optional deadline. open it and write. when you
want pressure, start a timer: pick how long you have, and when the clock hits
zero your post ships through a hook you provide. no extensions.

## run

needs node >= 20. run `npm install` once, then pick one:

```sh
make dev          # browser at http://localhost:7777
make install-app  # mac app in ~/Applications (needs xcode command line tools)
```

rebuild the app after moving the repo or switching node versions; its logs
go to `~/Library/Logs/keystroke.log`. publishing and timers need a hook:
`cp hooks/wordcount.sh hook` and edit it. `./hook` and `hooks/local/` are
gitignored. env overrides: `KEYSTROKE_HOOK`, `KEYSTROKE_DRAFTS_DIR`,
`KEYSTROKE_IDEAS_DIR`, `KEYSTROKE_PUBLISHED_DIR`, `KEYSTROKE_STATE_DIR`, `PORT`, `KEYSTROKE_OPEN=0`.

## how it works

1. keystroke opens straight into a blank page with a live markdown preview
2. `save` (cmd+s) writes the post to `~/Documents/keystroke` (or every
   folder ticked in the left sidebar) as `YYYY-MM-DD-slug.md`; later saves
   update the same file, and a post opened from the tree always saves back
   to the file it came from, subfolders included. `new`
   (cmd+shift+n) saves and starts a blank page
3. `publish` runs your hook on the post right now
4. `substack` (cmd+shift+c) copies the draft as rich text to paste into
   substack's editor. a leading `# heading` becomes the title and an italic
   line or `## heading` under it the subtitle; both are left out of the body
   and have their own copy buttons. `write seo description` asks the seo
   model (claude haiku by default) for a search and link-preview description
   of 160 characters or fewer and copies it
5. `timer` picks a duration (10, 15, 30, 45, or 60 minutes) and starts the
   clock on whatever you have so far. at zero, keystroke writes the post to a
   markdown file and runs your hook with it

## sidebars

- **posts** (cmd+b, left): the open draft sits on top with where it lives —
  or, before its first save, the exact file cmd+s will create. below it,
  every saved post in your folders as a tree (subfolders included except
  `archive/`, newest first). `new file` asks for a title, creates an empty
  `YYYY-MM-DD-slug.md` in every ticked folder right away, and opens it in a tab; click one to open it in its own tab, or jump to its tab if it's
  already open (a dot marks posts open in other tabs). right-click a post for open,
  reveal in finder, copy path or relative path, rename (in place, enter to
  save), or delete (moves it to the trash, `KEYSTROKE_TRASH_DIR` to change)
- **tabs**: each open post is a tab above the title with its own feedback
  threads, passages, and proofread list. the bar shows once two are open;
  `new` opens another, ctrl+tab and ctrl+shift+tab (or cmd+shift+] and
  cmd+shift+[) cycle, cmd+w closes the
  current tab in the mac app (cmd+shift+w closes the window), and closing a tab
  with unsaved edits (●) saves it first. tabs stick around between launches
- **folders and ideas** (cmd+b, left): tick one or more folders and every
  save writes the draft to each of them. below that, jot ideas; `write it`
  starts a new draft titled with the idea. each idea is a markdown file in
  `ideas/` (gitignored, `KEYSTROKE_IDEAS_DIR` to move it): the `# heading`
  is its title, optional `stage:` and `created:` front matter sit above,
  and anything below is your notes. `×` moves it to `ideas/archive/`.
  click an idea to open its page: an **overview** (the summary under the
  title, the outline, and the executive summary from its research doc), its
  **notes** rendered in full, and its **research** (`ideas/research/<id>.md`,
  plus any `<id>-*.md` companions), with working table-of-contents links.
  `edit idea` opens the file in the editor, where cmd+s saves it in place;
  esc or cmd+w goes back. `beside draft` docks the idea next to the editor
  so you can read it while you write, splitting the window in half. right-click
  an idea and pick `research beside draft` to dock it straight on its research
  (`write it` does the same when there is research); it stays
  docked across tabs and launches on the tab you left it on, reloads when the window regains focus,
  and `expand` or `×` takes it full width or closes it. right-click an idea to open, write, or archive it
- **published** (left): set `KEYSTROKE_SUBSTACK` (e.g. `example.substack.com`)
  in `.env` and keystroke syncs your substack posts from its rss feed into
  `published/` (gitignored, one markdown file per post) each time it opens.
  set `KEYSTROKE_BLOG_DIRS` (colon separated, e.g. a jekyll `_posts` folder)
  and `KEYSTROKE_BLOG_URL` to add your blog: those posts are read in place,
  tagged `blog`, and skipped when a substack post has the same title.
  in the background, a model turns each post into a short digest (thesis,
  summary, key claims, best lines, callbacks) and writes one voice profile
  across your recent posts, cached in `published/.digests/` and redone only
  when a post changes. links you cited are pulled out without a model.
  feedback requests get the digests, sources, and voice profile instead of
  full posts. digests run on a cheap model (`anthropic/claude-haiku-5.5`
  unless `KEYSTROKE_DIGEST_MODEL` or `taskModels.digest` in the state
  folder's `config.json` says otherwise); hover a post to read its digest
- **ai usage** (left): every openrouter call is appended to `usage.jsonl` in
  the state folder (time, task, model, tokens in and out, cost) for later
  analysis. the panel shows today's spend, this month's total, and a row per
  task and model: whole draft, passages, proofread, post digests, voice profile
- **feedback** (cmd+l, right): chat with any [openrouter](https://openrouter.ai)
  model about the whole draft. each tab is a model, so `send to all` runs the
  same prompt against several side by side. the default prompt asks for
  structured feedback on clarity, structure, and turns of phrase. concrete
  rewrites show up inline in the draft as a diff (old text struck in red, new
  text in green) with ✓ to apply and ✕ to dismiss; ✎ (or double-click the green
  text) turns the suggestion into an edit box so you can tweak it, and enter
  or ✓ applies your version (shift+enter for a new line, esc to back out), and as diffs in the chat
- **proofread** (right): one click sends the draft to a fast, cheap model
  (`anthropic/claude-haiku-5.5` by default; change it in the box) for a
  punch list of typos, grammar, doubled words, punctuation, and word choice.
  each fix is a row tagged by kind with ✓ and ✕, shows inline in the draft
  like any other suggestion, and `accept all` takes the rest. quoted
  blockquotes are left alone
- **dictation**: press space when you're not typing (or in an empty prompt
  box, or the mic button) to speak into whichever prompt box is showing:
  the open passage, otherwise the whole-draft chat. space or esc stops.
  the mac app uses apple's speech recognition (on-device when supported);
  browsers use their own, which in chrome sends audio to google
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

- the editor is [codemirror](https://codemirror.net): markdown is styled as
  you type (headings, bold, links), lists continue on enter, and drafts stay
  plain markdown on disk
- cmd+p (or the `preview` button) toggles a rendered markdown preview beside
  the editor that updates as you type
- option+up and option+down move the cursor 10 lines at a time (wrapped
  lines count as they appear on screen)
- select text and type a bracket, parenthesis, or quote to wrap the
  selection in the pair instead of replacing it
- cmd+k inserts a markdown link. with text selected it becomes the link text
  and the `url` placeholder is selected for you to type over; a selected url
  becomes the link target instead
- hover a link to see a preview card (title, description, image) fetched by
  the local server; click the card to open the page
- cmd+f finds text in the draft. every match is highlighted; enter or cmd+g
  jumps to the next, shift+enter or cmd+shift+g to the previous, and esc
  closes the bar with the match selected

## examples

![editor](docs/screenshots/write.png)

![split preview](docs/screenshots/preview.png)

![shipped](docs/screenshots/done.png)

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
make build    # bundle codemirror into public/vendor
make dev      # run the server
make demo     # run the server with the bundled word-count hook
make app      # build the mac app
```
