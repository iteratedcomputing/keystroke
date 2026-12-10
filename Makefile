.PHONY: format test build dev demo app install-app

format:
	npx prettier --write .

test:
	node --test "test/*.test.js"

build:
	npx esbuild client/codemirror.js --bundle --format=esm --minify --log-level=warning --outfile=public/vendor/codemirror.js

dev: build
	node src/server.js $(ARGS)

demo: build
	KEYSTROKE_HOOK=hooks/wordcount.sh node src/server.js

app: build
	mac/build.sh

install-app: app
	rm -rf ~/Applications/Keystroke.app
	mkdir -p ~/Applications
	mv build/Keystroke.app ~/Applications/
	rm -rf build
	@echo "installed ~/Applications/Keystroke.app"
