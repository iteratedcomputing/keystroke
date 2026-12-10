import test from "node:test";
import assert from "node:assert/strict";
import { feedUrl, htmlToMarkdown, parseFeed } from "../src/substack.js";

const feed = `<rss><channel><title>Nights &amp; Weekends</title>
<item><title><![CDATA[More Is Less]]></title>
<description><![CDATA[Growth without headcount]]></description>
<link>https://krmannix.substack.com/p/more-is-less</link>
<pubDate>Tue, 27 Oct 2026 20:16:04 GMT</pubDate>
<content:encoded><![CDATA[<p>From the <a href="https://apnews.com/x">AP</a>:</p><div class="subscription-widget-wrap-editor"><div class="preamble"><p class="cta-caption">Thanks for reading! Subscribe.</p></div><form><input type="email"></form></div><blockquote><p>Microsoft has offered buyouts.</p></blockquote><h3>Organizational pressures</h3><p>It&#8217;s <em>truly</em> <strong>bonkers</strong>.</p><ul><li>one</li><li>two</li></ul>]]></content:encoded>
</item></channel></rss>`;

test("the feed url comes from a host or a full url", () => {
  assert.equal(
    feedUrl("krmannix.substack.com"),
    "https://krmannix.substack.com/feed",
  );
  assert.equal(
    feedUrl("https://krmannix.substack.com/archive"),
    "https://krmannix.substack.com/feed",
  );
  assert.equal(feedUrl(""), null);
});

test("feed items become markdown posts without subscribe widgets", () => {
  const [post] = parseFeed(feed);
  assert.equal(post.title, "More Is Less");
  assert.equal(post.subtitle, "Growth without headcount");
  assert.equal(post.date, "2026-10-27");
  assert.equal(
    post.content,
    [
      "From the [AP](https://apnews.com/x):",
      "> Microsoft has offered buyouts.",
      "### Organizational pressures",
      "It’s *truly* **bonkers**.",
      "- one\n- two",
    ].join("\n\n"),
  );
});

test("nested blockquotes keep their prefixes", () => {
  assert.equal(
    htmlToMarkdown(
      "<blockquote><p>a</p><blockquote><p>b</p></blockquote></blockquote>",
    ),
    "> a\n>\n> > b",
  );
});
