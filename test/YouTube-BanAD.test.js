const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const code = fs.readFileSync(path.join(root, "js/YouTube-BanAD.js"), "utf8");
const moduleText = fs.readFileSync(path.join(root, "module/YouTube-BanAD.sgmodule"), "utf8");

function run(ctx) {
  global.$request = ctx.request || { url: "", headers: {} };
  global.$response = Object.prototype.hasOwnProperty.call(ctx, "response") ? ctx.response : undefined;
  global.$script = ctx.script || { binaryBodyMode: true };
  let result;
  let calls = 0;
  global.$done = (value) => {
    calls += 1;
    result = value === undefined ? {} : value;
  };
  eval(code);
  delete global.$request;
  delete global.$response;
  delete global.$done;
  delete global.$script;
  assert.strictEqual(calls, 1);
  return result;
}

function writeVarint(value) {
  const out = [];
  let v = value;
  while (v >= 128) {
    out.push((v % 128) + 128);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return Uint8Array.from(out);
}

function concat(chunks) {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let pos = 0;
  chunks.forEach((chunk) => {
    out.set(chunk, pos);
    pos += chunk.length;
  });
  return out;
}

function field(no, wire, data) {
  const tag = writeVarint(no * 8 + wire);
  if (wire === 2) return concat([tag, writeVarint(data.length), data]);
  return concat([tag, data]);
}

function str(value) {
  return new TextEncoder().encode(value);
}

function text(bytes) {
  return new TextDecoder().decode(bytes);
}

function includes(bytes, value) {
  return text(bytes).includes(value);
}

const normal = concat([
  field(1, 2, str("Normal video")),
  field(2, 2, str("dQw4w9WgXcQ")),
  field(3, 2, str("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"))
]);
const second = concat([
  field(1, 2, str("Second normal")),
  field(2, 2, str("abcdefghijk"))
]);
const sponsored = concat([
  field(1, 2, str("Sponsored offer")),
  field(8, 2, field(2, 2, str("https://www.youtube.com/pagead/adview?ai=CX")))
]);
const injected = concat([
  field(1, 2, str("inline_injection_entrypoint_layout.eml")),
  field(2, 2, str("Injected promo"))
]);
const section = concat([
  field(2, 2, str("Home shelf")),
  field(1, 2, normal),
  field(1, 2, sponsored),
  field(1, 2, injected),
  field(1, 2, second)
]);
const browse = concat([
  field(1, 2, str("response-context")),
  field(9, 2, field(49399797, 2, section))
]);

const feed = run({
  request: { url: "https://youtubei.googleapis.com/youtubei/v1/browse?prettyPrint=false", headers: {} },
  response: { headers: { "content-type": "application/x-protobuf" }, body: browse }
});
assert.ok(feed.body, "browse response should be rewritten");
assert.ok(includes(feed.body, "Normal video"));
assert.ok(includes(feed.body, "Second normal"));
assert.ok(includes(feed.body, "dQw4w9WgXcQ"));
assert.ok(includes(feed.body, "Home shelf"));
assert.ok(includes(feed.body, "response-context"));
assert.ok(!includes(feed.body, "Sponsored offer"), "sponsored title must leave with the card");
assert.ok(!includes(feed.body, "pagead"));
assert.ok(!includes(feed.body, "inline_injection_entrypoint_layout.eml"));
assert.ok(!includes(feed.body, "Injected promo"));
assert.ok(indexOfBytes(feed.body, normal) !== -1, "normal video bytes should be preserved");
assert.ok(indexOfBytes(feed.body, second) !== -1, "second video bytes should be preserved");

const sameFieldAd = concat([
  field(1, 2, str("Sponsored title")),
  field(1, 2, str("https://www.youtube.com/pagead/adview"))
]);
const sameFieldList = field(9, 2, concat([field(1, 2, normal), field(1, 2, sameFieldAd)]));
const sameFieldResult = run({
  request: { url: "https://youtubei.googleapis.com/youtubei/v1/search", headers: {} },
  response: { headers: { "content-type": "application/x-protobuf" }, body: sameFieldList }
});
assert.ok(includes(sameFieldResult.body, "Normal video"));
assert.ok(!includes(sameFieldResult.body, "Sponsored title"));
assert.ok(!includes(sameFieldResult.body, "pagead"));

// The sponsored card is the only value of its field number. The page context
// and a videoLockup under a different field must stay.
const pageContext = field(1, 2, field(1, 0, writeVarint(7)));
const onlyAd = concat([
  field(1, 2, str("Only sponsored card")),
  field(8, 2, field(2, 2, str("https://www.youtube.com/pagead/adview?ai=only")))
]);
const lockup = concat([
  field(1, 2, str("videoLockup")),
  field(2, 2, str("Keep watching"))
]);
const onlyChildPage = concat([
  pageContext,
  field(9, 2, concat([
    field(3, 2, lockup),
    field(1, 2, onlyAd)
  ]))
]);
const onlyChild = run({
  request: { url: "https://youtubei.googleapis.com/youtubei/v1/browse", headers: {} },
  response: { headers: { "content-type": "application/x-protobuf" }, body: onlyChildPage }
});
assert.ok(onlyChild.body, "page with a lone sponsored card should still be rewritten");
assert.ok(includes(onlyChild.body, "videoLockup"));
assert.ok(includes(onlyChild.body, "Keep watching"));
assert.ok(!includes(onlyChild.body, "Only sponsored card"));
assert.ok(!includes(onlyChild.body, "pagead"));
assert.ok(indexOfBytes(onlyChild.body, lockup) !== -1);

const wrappedOnly = concat([
  pageContext,
  field(4, 2, lockup),
  field(9, 2, field(1, 2, onlyAd))
]);
const wrappedResult = run({
  request: { url: "https://youtubei.googleapis.com/youtubei/v1/browse", headers: {} },
  response: { headers: { "content-type": "application/x-protobuf" }, body: wrappedOnly }
});
assert.ok(includes(wrappedResult.body, "Keep watching"));
assert.ok(!includes(wrappedResult.body, "Only sponsored card"));
assert.ok(!includes(wrappedResult.body, "pagead"));

const homeSponsored = concat([
  field(1, 2, str("Home sponsored video")),
  field(454362329, 2, field(1, 2, str("sponsored-video-body")))
]);
const homePage = concat([
  pageContext,
  field(9, 2, concat([
    field(1, 2, lockup),
    field(1, 2, homeSponsored)
  ]))
]);
const homeResult = run({
  request: { url: "https://youtubei.googleapis.com/youtubei/v1/browse?prettyPrint=false", headers: {} },
  response: { headers: { "content-type": "application/x-protobuf" }, body: homePage }
});
assert.ok(includes(homeResult.body, "Keep watching"));
assert.ok(includes(homeResult.body, "videoLockup"));
assert.ok(!includes(homeResult.body, "Home sponsored video"));
assert.ok(!includes(homeResult.body, "sponsored-video-body"));

const displayCard = concat([
  field(1, 2, str("Watch page display ad")),
  field(491441836, 2, field(1, 2, str("video_display_full_buttoned_layout.eml")))
]);
const portraitCard = concat([
  field(1, 2, str("Portrait display ad")),
  field(4, 2, str("full_width_portrait_image_layout.eml-js"))
]);
const watchNext = concat([
  pageContext,
  field(8, 2, concat([
    field(1, 2, lockup),
    field(2, 2, displayCard),
    field(2, 2, portraitCard)
  ]))
]);
const watchResult = run({
  request: { url: "https://youtubei.googleapis.com/youtubei/v1/next", headers: {} },
  response: { headers: { "content-type": "application/x-protobuf" }, body: watchNext }
});
assert.ok(includes(watchResult.body, "Keep watching"));
assert.ok(includes(watchResult.body, "videoLockup"));
assert.ok(!includes(watchResult.body, "Watch page display ad"));
assert.ok(!includes(watchResult.body, "video_display_full_buttoned_layout"));
assert.ok(!includes(watchResult.body, "Portrait display ad"));
assert.ok(!includes(watchResult.body, "full_width_portrait_image_layout"));

const squarePage = concat([
  pageContext,
  field(9, 2, concat([
    field(1, 2, lockup),
    field(6, 2, concat([
      field(1, 2, str("Square display ad")),
      field(2, 2, str("full_width_square_image_layout.eml-fe"))
    ])),
    field(6, 2, concat([
      field(1, 2, str("Button group ad")),
      field(2, 2, str("video_display_button_group_layout.eml"))
    ]))
  ]))
]);
const squareResult = run({
  request: { url: "https://youtubei.googleapis.com/youtubei/v1/next?key=1", headers: {} },
  response: { headers: { "content-type": "application/x-protobuf" }, body: squarePage }
});
assert.ok(includes(squareResult.body, "videoLockup"));
assert.ok(!includes(squareResult.body, "Square display ad"));
assert.ok(!includes(squareResult.body, "Button group ad"));
assert.ok(!includes(squareResult.body, "full_width_square_image_layout"));
assert.ok(!includes(squareResult.body, "video_display_button_group_layout"));

const watchPlayer = concat([
  field(2, 2, str("OK")),
  field(4, 2, str("https://rr---sn.googlevideo.com/videoplayback?id=watch")),
  field(7, 2, str("ADPLACEMENT")),
  field(9, 2, concat([
    field(3, 2, field(1, 2, str("https://s.youtube.com/api/stats/watchtime?docid=watch"))),
    field(18, 2, field(1, 2, str("https://www.youtube.com/pagead/viewthroughconversion/watch")))
  ]))
]);
const belowPlayer = concat([
  field(1, 2, str("Sponsored below player")),
  field(491441836, 2, field(1, 2, str("video_display_full_buttoned_layout.eml")))
]);
const pageadCard = concat([
  field(1, 2, str("Pagead below player")),
  field(3, 2, str("https://www.youtube.com/pagead/adview?below=1"))
]);
const injectionCard = concat([
  field(1, 2, str("inline_injection_entrypoint_layout.eml")),
  field(2, 2, str("Injection below player"))
]);
const getWatch = field(1, 2, concat([
  field(2, 2, watchPlayer),
  field(3, 2, concat([
    field(1, 2, lockup),
    field(1, 2, belowPlayer),
    field(1, 2, pageadCard),
    field(1, 2, injectionCard)
  ]))
]));
const getWatchResult = run({
  request: { url: "https://youtubei.googleapis.com/youtubei/v1/get_watch?prettyPrint=false", headers: {} },
  response: { headers: { "content-type": "application/x-protobuf" }, body: getWatch }
});
assert.ok(getWatchResult.body, "get_watch should be rewritten");
const getWatchText = text(getWatchResult.body);
assert.ok(getWatchText.includes("videoplayback?id=watch"), "player stream stays");
assert.ok(getWatchText.includes("watchtime?docid=watch"), "watchtime stats stay");
assert.ok(getWatchText.includes("OK"));
assert.ok(getWatchText.includes("Keep watching"));
assert.ok(getWatchText.includes("videoLockup"));
assert.ok(!getWatchText.includes("ADPLACEMENT"));
assert.ok(!getWatchText.includes("pagead"));
assert.ok(!getWatchText.includes("Sponsored below player"));
assert.ok(!getWatchText.includes("video_display_full_buttoned_layout"));
assert.ok(!getWatchText.includes("Pagead below player"));
assert.ok(!getWatchText.includes("inline_injection_entrypoint_layout"));
assert.ok(!getWatchText.includes("Injection below player"));
assert.ok(indexOfBytes(getWatchResult.body, lockup) !== -1);

const onlyBelow = field(1, 2, concat([
  field(2, 2, watchPlayer),
  field(3, 2, belowPlayer)
]));
const onlyBelowResult = run({
  request: { url: "https://youtubei.googleapis.com/youtubei/v1/get_watch", headers: {} },
  response: { headers: { "content-type": "application/x-protobuf" }, body: onlyBelow }
});
const onlyBelowText = text(onlyBelowResult.body);
assert.ok(onlyBelowText.includes("videoplayback?id=watch"));
assert.ok(!onlyBelowText.includes("Sponsored below player"));
assert.ok(!onlyBelowText.includes("video_display_full_buttoned_layout"));
assert.ok(!onlyBelowText.includes("ADPLACEMENT"));

const jsonWatch = {
  responseContext: { token: "page" },
  contents: {
    results: [
      { videoLockup: { videoId: "keep", title: "Keep watching" } }
    ],
    adSlot: [
      { sponsoredDisplay: { title: "Under player", layout: "video_display_full_buttoned_layout.eml" } }
    ]
  },
  home: [
    { videoLockup: { videoId: "home-keep", title: "Home video" } },
    { sponsoredVideo: { title: "Home sponsored", layout: "video_display_button_group_layout" } }
  ]
};
const jsonWatchResult = run({
  request: { url: "https://youtubei.googleapis.com/youtubei/v1/next", headers: {} },
  response: { headers: { "content-type": "application/json" }, body: new TextEncoder().encode(JSON.stringify(jsonWatch)) }
});
const jsonWatchClean = JSON.parse(text(jsonWatchResult.body));
assert.deepStrictEqual(jsonWatchClean.contents.results.map((item) => item.videoLockup.videoId), ["keep"]);
assert.strictEqual(jsonWatchClean.contents.adSlot, undefined);
assert.deepStrictEqual(jsonWatchClean.home.map((item) => item.videoLockup && item.videoLockup.videoId), ["home-keep"]);
assert.strictEqual(jsonWatchClean.responseContext.token, "page");

const nextFeed = run({
  request: { url: "https://youtubei.googleapis.com/youtubei/v1/next", headers: {} },
  response: { headers: { "content-type": "application/x-protobuf" }, body: browse }
});
assert.ok(nextFeed.body && !includes(nextFeed.body, "Sponsored offer") && includes(nextFeed.body, "Normal video"));

const playback = concat([
  field(3, 2, field(1, 2, str("https://s.youtube.com/api/stats/watchtime?docid=abc"))),
  field(18, 2, field(1, 2, str("https://www.youtube.com/pagead/viewthroughconversion/9")))
]);
const player = concat([
  field(2, 2, str("OK")),
  field(4, 2, str("https://rr---sn.googlevideo.com/videoplayback?id=99&itag=22")),
  field(7, 2, str("ADPLACEMENT")),
  field(9, 2, playback),
  field(10, 0, writeVarint(1)),
  field(68, 2, str("ADSLOT"))
]);
const playerResult = run({
  request: { url: "https://youtubei.googleapis.com/youtubei/v1/player", headers: {} },
  response: { headers: { "content-type": "application/x-protobuf" }, body: player }
});
const playerText = text(playerResult.body);
assert.ok(playerText.includes("videoplayback?id=99"));
assert.ok(playerText.includes("watchtime"));
assert.ok(playerText.includes("OK"));
assert.ok(!playerText.includes("ADPLACEMENT"));
assert.ok(!playerText.includes("ADSLOT"));
assert.ok(!playerText.includes("pagead"));

const plainPlayer = concat([
  field(2, 2, str("OK")),
  field(4, 2, str("https://rr---sn.googlevideo.com/videoplayback?id=1"))
]);
assert.deepStrictEqual(run({
  request: { url: "https://youtubei.googleapis.com/youtubei/v1/player", headers: {} },
  response: { headers: { "content-type": "application/x-protobuf" }, body: plainPlayer }
}), {});

const onesie = run({
  response: undefined,
  request: {
    url: "https://rr3---sn-abc.googlevideo.com/initplayback?source=youtube&oeis=1&ack=1&id=abc",
    headers: {}
  }
});
assert.strictEqual(onesie.response.status, 200);
assert.strictEqual(onesie.response.body, "");
assert.strictEqual(onesie.response.headers["Content-Type"], "text/plain");

const adInit = run({
  response: undefined,
  request: {
    url: "https://rr3---sn-abc.googlevideo.com/initplayback?id=2&oad=1&source=youtube",
    headers: {}
  }
});
assert.strictEqual(adInit.response.status, 200);
assert.strictEqual(adInit.response.body, "");

assert.deepStrictEqual(run({
  response: undefined,
  request: {
    url: "https://rr3---sn-abc.googlevideo.com/initplayback?source=youtube&id=media",
    headers: {}
  }
}), {});
assert.deepStrictEqual(run({
  response: undefined,
  request: {
    url: "https://rr3---sn-abc.googlevideo.com/videoplayback?id=99&ack=1",
    headers: {}
  }
}), {});

const jsonFeed = {
  contents: [
    { richItemRenderer: { content: { videoRenderer: { videoId: "keep", title: { simpleText: "Normal" } } } } },
    {
      richItemRenderer: {
        content: {
          videoRenderer: {
            videoId: "drop",
            title: { simpleText: "Sponsored offer" },
            navigationEndpoint: { urlEndpoint: { url: "https://www.youtube.com/pagead/adview?ai=1" } }
          }
        }
      }
    },
    { elementRenderer: { layout: "inline_injection_entrypoint_layout.eml", title: "Injected promo" } }
  ]
};
const jsonResult = run({
  request: { url: "https://www.youtube.com/youtubei/v1/browse", headers: {} },
  response: { headers: { "content-type": "application/json" }, body: new TextEncoder().encode(JSON.stringify(jsonFeed)) }
});
const jsonClean = JSON.parse(text(jsonResult.body));
assert.deepStrictEqual(jsonClean.contents.map((item) => {
  return item.richItemRenderer && item.richItemRenderer.content.videoRenderer.videoId;
}), ["keep"]);

const scriptUrls = [...moduleText.matchAll(/script-path=([^\s,]+)/g)].map((match) => match[1]);
assert.ok(scriptUrls.length >= 2);
scriptUrls.forEach((url) => {
  assert.ok(url.startsWith("https://raw.githubusercontent.com/wellyang008/sgmodule/"));
  assert.ok(url.includes("/js/YouTube-BanAD.js"));
  assert.ok(!/maasea|choler|\/main\/js\//i.test(url));
});
assert.ok(moduleText.includes("script-update-interval=3600"));
assert.ok(moduleText.includes("-redirector*.googlevideo.com"));
assert.ok(moduleText.includes("*.googlevideo.com"));
assert.ok(/DOMAIN-SUFFIX,googlevideo\.com/.test(moduleText));
assert.ok(!/REJECT-DROP/.test(moduleText));

const initPattern = new RegExp(moduleText.match(/YouTube-Init = type=http-request,pattern=([^,]+)/)[1]);
const responsePattern = new RegExp(moduleText.match(/YouTube-Response = type=http-response,pattern=([^,]+)/)[1]);
assert.ok(initPattern.test("https://rr3---sn-abc.googlevideo.com/initplayback?source=youtube&ack=1&id=abc"));
assert.ok(initPattern.test("https://rr3---sn-abc.googlevideo.com/initplayback?id=2&oad=1"));
assert.ok(!initPattern.test("https://rr3---sn-abc.googlevideo.com/initplayback?source=youtube&id=media"));
assert.ok(!initPattern.test("https://rr3---sn-abc.googlevideo.com/videoplayback?id=99&ack=1"));
assert.ok(responsePattern.test("https://youtubei.googleapis.com/youtubei/v1/browse?prettyPrint=false"));
assert.ok(responsePattern.test("https://youtubei.googleapis.com/youtubei/v1/player"));
assert.ok(!responsePattern.test("https://rr3---sn-abc.googlevideo.com/videoplayback?id=1"));

function indexOfBytes(hay, needle) {
  const last = hay.length - needle.length;
  for (let i = 0; i <= last; i++) {
    let matched = true;
    for (let j = 0; j < needle.length; j++) {
      if (hay[i + j] !== needle[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return i;
  }
  return -1;
}

console.log("ok", {
  browseBytes: browse.length,
  cleanedBytes: feed.body.length,
  keptNormal: indexOfBytes(feed.body, normal) !== -1
});
