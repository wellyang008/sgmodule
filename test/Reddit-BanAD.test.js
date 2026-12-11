const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const code = fs.readFileSync(path.join(root, "js/Reddit-BanAD.js"), "utf8");
const moduleText = fs.readFileSync(path.join(root, "module/Reddit-BanAD.sgmodule"), "utf8");

function run(ctx) {
  global.$request = ctx.request || { url: "", headers: {} };
  global.$response = Object.prototype.hasOwnProperty.call(ctx, "response") ? ctx.response : undefined;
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
  assert.strictEqual(calls, 1);
  return result;
}

function clean(body, contentType, url) {
  const result = run({
    request: { url: url || "https://gql-fed.reddit.com/", headers: {} },
    response: { headers: { "content-type": contentType || "application/json" }, body: body }
  });
  return result;
}

function jsonClean(value, contentType) {
  const result = clean(JSON.stringify(value), contentType || "application/json; charset=utf-8");
  assert.ok(result.body, "expected a rewritten body");
  return JSON.parse(result.body);
}

const organicPost = {
  __typename: "SubredditPost",
  id: "t3_keep",
  title: "My advertisement for a cat",
  permalink: "/r/cats/comments/keep/cat/",
  isBrandAffiliate: false,
  content: { markdown: "this post says promoted in the body" },
  media: {
    streaming: { url: "https://v.redd.it/keep/DASH_720.mp4" },
    still: { url: "https://i.redd.it/keep.jpg" },
    preview: { url: "https://preview.redd.it/keep.jpg" },
    external: { url: "https://external-preview.redd.it/keep.jpg" }
  }
};

const galleryAd = {
  __typename: "FeedElementEdge",
  node: {
    __typename: "CellGroup",
    id: "ad-gallery",
    groupId: "t3_adgallery",
    adPayload: {
      __typename: "AdPayload",
      adLinkUrl: "https://apps.apple.com/app/id1410703839?rdt_cid=6238127119675759154",
      impressionId: "6238127119675693618",
      isBlankAd: false,
      isCreatedFromAdsUi: true,
      isSurveyAd: false,
      promoLayout: null,
      adEvents: [{ __typename: "AdEvent", type: "IMPRESSION", url: "https://alb.reddit.com/i.gif?za=gallery" }],
      campaign: { id: "2469937445146499502" }
    },
    cells: [
      { __typename: "AdMetadataCell", authorName: "u/traderepublic", id: "AdMetadataCell-t3_adgallery" },
      {
        __typename: "AdGalleryCell",
        id: "AdGalleryCell-t3_adgallery",
        pages: [{
          callToActionCell: { __typename: "CallToActionCell", callToAction: "Install" },
          page: { __typename: "GalleryCellPage", image: "https://styles.redditmedia.com/ad.jpg" }
        }]
      },
      { __typename: "TitleCell", title: "Trade Republic install" }
    ]
  }
};

const organicEdge = {
  __typename: "FeedElementEdge",
  node: {
    __typename: "CellGroup",
    id: "organic",
    groupId: "t3_keep",
    adPayload: null,
    payload: null,
    groupRecommendationContext: null,
    cells: [
      { __typename: "MetadataCell", authorName: "u/alice", isBrandAffiliate: false },
      { __typename: "TitleCell", title: "My advertisement for a cat" },
      { __typename: "ImageCell", source: "https://i.redd.it/keep.jpg" },
      { __typename: "VideoCell", url: "https://v.redd.it/keep/DASH_720.mp4" },
      { __typename: "CallToActionCell", callToAction: "See the comments" }
    ]
  }
};

const sortEdge = {
  __typename: "FeedElementEdge",
  node: {
    __typename: "CellGroup",
    groupId: "sortcell",
    adPayload: null,
    cells: [{ __typename: "SortCell", layoutOptions: ["CARD", "CLASSIC"] }]
  }
};

const recommendationEdge = {
  __typename: "FeedElementEdge",
  node: {
    __typename: "CellGroup",
    groupId: "t3_rec",
    adPayload: null,
    groupRecommendationContext: { reason: "Because you've shown interest in a similar community" },
    cells: [
      { __typename: "MetadataCell", authorName: "u/bob" },
      { __typename: "TitleCell", title: "Recommended, not an ad" },
      { __typename: "AdminCell", label: "moderator" }
    ]
  }
};

const blankAd = {
  __typename: "FeedElementEdge",
  node: {
    __typename: "CellGroup",
    groupId: "t3_blank",
    adPayload: { __typename: "AdPayload", isBlankAd: true, impressionId: "1", adEvents: [] },
    cells: []
  }
};

const metadataOnlyAd = {
  __typename: "FeedElementEdge",
  node: {
    __typename: "CellGroup",
    groupId: "t3_metaad",
    adPayload: null,
    cells: [
      { __typename: "AdMetadataCell", authorName: "u/brand" },
      { __typename: "TitleCell", title: "Metadata ad without payload" }
    ]
  }
};

const surveyAd = {
  __typename: "FeedElementEdge",
  node: {
    __typename: "CellGroup",
    groupId: "t3_survey",
    adPayload: { isSurveyAd: true, isBlankAd: false, impressionId: "9" },
    cells: [{ __typename: "TitleCell", title: "Which logo do you remember?" }]
  }
};

const feed = jsonClean({
  data: {
    homeV3: {
      elements: {
        dist: 6,
        pageInfo: { endCursor: "cursor-home" },
        edges: [sortEdge, organicEdge, galleryAd, recommendationEdge, blankAd, metadataOnlyAd, surveyAd]
      }
    }
  }
});

assert.deepStrictEqual(feed.data.homeV3.elements.edges.map((edge) => edge.node.groupId), ["sortcell", "t3_keep", "t3_rec"]);
assert.strictEqual(feed.data.homeV3.elements.dist, 6);
assert.strictEqual(feed.data.homeV3.elements.pageInfo.endCursor, "cursor-home");
assert.deepStrictEqual(feed.data.homeV3.elements.edges[0].node.cells[0].layoutOptions, ["CARD", "CLASSIC"]);
const keptFeedPost = feed.data.homeV3.elements.edges[1].node;
assert.strictEqual(keptFeedPost.cells[1].title, "My advertisement for a cat");
assert.strictEqual(keptFeedPost.cells[2].source, "https://i.redd.it/keep.jpg");
assert.strictEqual(keptFeedPost.cells[3].url, "https://v.redd.it/keep/DASH_720.mp4");
assert.strictEqual(keptFeedPost.cells[4].__typename, "CallToActionCell");
assert.strictEqual(keptFeedPost.adPayload, null);
assert.strictEqual(JSON.stringify(feed).includes("alb.reddit.com"), false);
assert.strictEqual(JSON.stringify(feed).includes("Trade Republic"), false);
assert.strictEqual(JSON.stringify(feed).includes("AdGalleryCell"), false);
assert.strictEqual(JSON.stringify(feed).includes("Which logo"), false);
assert.strictEqual(feed.data.homeV3.elements.edges[2].node.groupRecommendationContext.reason.includes("similar community"), true);
assert.strictEqual(feed.data.homeV3.elements.edges[2].node.cells[2].__typename, "AdminCell");

const legacyAndComments = jsonClean([
  {
    data: {
      home: {
        elements: {
          edges: [
            { node: { __typename: "AdPost", id: "t3_legacy", title: "Legacy promoted", callToAction: "Learn More", impressionId: "55", isCreatedFromAdsUi: true } },
            organicPost,
            {
              node: {
                __typename: "AdPost",
                id: "t3_wrap",
                title: "Sponsored community",
                promotedCommunityPost: { __typename: "SubredditPost", id: "t3_inner", title: "Looks like a normal post" }
              }
            }
          ]
        }
      }
    }
  },
  {
    data: {
      popularV3: {
        elements: {
          edges: [organicEdge, galleryAd]
        }
      },
      allV3: {
        elements: {
          edges: [{ node: { __typename: "SubredditPost", id: "t3_all", title: "From r/all", permalink: "/r/all/comments/all/" } }]
        }
      }
    }
  },
  {
    data: {
      postInfoById: {
        __typename: "SubredditPost",
        id: "t3_thread",
        title: "Real thread",
        commentCount: 2,
        media: { url: "https://v.redd.it/thread.mp4" },
        commentForest: {
          trees: [
            { depth: 0, parentId: null, node: { __typename: "Comment", id: "t1_a", content: { markdown: "first, and this comment mentions promoted and sponsored" } } },
            { depth: 0, parentId: null, node: { __typename: "AdPost", id: "t3_commentad", title: "Ad between comments", callToAction: "Shop", impressionId: "77", isCreatedFromAdsUi: true } },
            { depth: 1, parentId: "t1_a", node: { __typename: "Comment", id: "t1_b", content: { markdown: "reply stays" } } }
          ]
        },
        pdpCommentsAds: {
          adPosts: [
            { id: "opaque-slot", whatever: true },
            { __typename: "AdPost", title: "Above the comments", callToAction: "Install", impressionId: "88" }
          ]
        },
        commentsPageAds: [{ __typename: "AdPost", id: "t3_pagead", title: "Comments page ad", isCreatedFromAdsUi: true }]
      }
    }
  }
]);

assert.deepStrictEqual(legacyAndComments[0].data.home.elements.edges.map((edge) => edge.node ? edge.node.id : edge.id), ["t3_keep"]);
assert.strictEqual(legacyAndComments[0].data.home.elements.edges[0].title, "My advertisement for a cat");
assert.strictEqual(legacyAndComments[0].data.home.elements.edges[0].media.streaming.url, "https://v.redd.it/keep/DASH_720.mp4");
assert.strictEqual(legacyAndComments[0].data.home.elements.edges[0].media.preview.url, "https://preview.redd.it/keep.jpg");
assert.strictEqual(legacyAndComments[0].data.home.elements.edges[0].media.external.url, "https://external-preview.redd.it/keep.jpg");
assert.strictEqual(JSON.stringify(legacyAndComments[0]).includes("Looks like a normal post"), false);
assert.strictEqual(legacyAndComments[1].data.popularV3.elements.edges.length, 1);
assert.strictEqual(legacyAndComments[1].data.popularV3.elements.edges[0].node.groupId, "t3_keep");
assert.strictEqual(legacyAndComments[1].data.allV3.elements.edges[0].node.title, "From r/all");
const thread = legacyAndComments[2].data.postInfoById;
assert.strictEqual(thread.title, "Real thread");
assert.strictEqual(thread.media.url, "https://v.redd.it/thread.mp4");
assert.deepStrictEqual(thread.commentForest.trees.map((row) => row.node.id), ["t1_a", "t1_b"]);
assert.strictEqual(thread.commentForest.trees[0].node.content.markdown.includes("promoted and sponsored"), true);
assert.deepStrictEqual(thread.pdpCommentsAds.adPosts, []);
assert.deepStrictEqual(thread.commentsPageAds, []);
assert.strictEqual(JSON.stringify(thread).includes("Above the comments"), false);
assert.strictEqual(JSON.stringify(thread).includes("opaque-slot"), false);

const listingRaw = [
  {
    kind: "Listing",
    data: {
      after: "t3_keep",
      children: [{
        kind: "t3",
        data: {
          name: "t3_thread",
          title: "The post itself mentions advertisement",
          author: "alice",
          stickied: false,
          promoted: false,
          selftext: "hello",
          secure_media: { reddit_video: { fallback_url: "https://v.redd.it/thread/DASH_720.mp4" } },
          preview: { images: [{ source: { url: "https://preview.redd.it/thread.jpg" } }] }
        }
      }]
    }
  },
  {
    kind: "Listing",
    data: {
      children: [
        { kind: "t1", data: { name: "t1_c", author: "bob", body: "sponsored? no this is a comment", body_html: "&lt;shreddit-ad-post&gt;not a tag&lt;/shreddit-ad-post&gt;" } },
        { kind: "t3", data: { name: "t3_promoted", title: "Buy shoes", author: "nike", promoted: true, call_to_action: "Shop Now", impression_id: "999", url: "https://nike.example/shoes" } },
        { kind: "t3", data: { name: "t3_blank", title: "", promoted: true, is_blank: true } },
        { kind: "t3", data: { name: "t3_adsui", title: "From ads ui", author: "brand", is_created_from_ads_ui: true, adserver_imp_pixel: "https://alb.reddit.com/i.gif?id=1" } },
        { kind: "t3", data: { name: "t3_track", title: "Tracked", author: "brand2", third_party_trackers: ["https://example.test/pixel"] } },
        { kind: "t3", data: { name: "t3_stick", title: "Stickied announcement", author: "mod", stickied: true, promoted: false, selftext: "rules" } },
        { kind: "t1", data: { name: "t1_d", author: "carol", body: "second comment stays" } }
      ]
    }
  }
];
const listing = jsonClean(listingRaw);
assert.strictEqual(listing[0].data.children[0].data.secure_media.reddit_video.fallback_url, "https://v.redd.it/thread/DASH_720.mp4");
assert.strictEqual(listing[0].data.children[0].data.preview.images[0].source.url, "https://preview.redd.it/thread.jpg");
assert.deepStrictEqual(listing[1].data.children.map((child) => child.data.name), ["t1_c", "t3_stick", "t1_d"]);
assert.strictEqual(listing[1].data.children[0].data.body_html.includes("shreddit-ad-post"), true);
assert.strictEqual(listing[1].data.children[1].data.selftext, "rules");
assert.strictEqual(listing[0].data.after, "t3_keep");

const directRaw = JSON.stringify({
  data: {
    postInfoById: {
      __typename: "AdPost",
      id: "t3_direct",
      title: "Opened from a shared link",
      callToAction: "Learn More",
      impressionId: "42",
      isCreatedFromAdsUi: true,
      permalink: "/user/brand/comments/direct/"
    }
  }
});
assert.deepStrictEqual(clean(directRaw), {});

const unchanged = '{"data":{"postInfoById":{"__typename":"SubredditPost","id":"t3_same","title":"Same  spacing"}}}';
assert.deepStrictEqual(clean(unchanged), {});
assert.deepStrictEqual(clean("{not json"), {});
assert.deepStrictEqual(clean(""), {});
assert.deepStrictEqual(run({ request: { url: "https://gql.reddit.com/" }, response: undefined }), {});

const xssi = ")]}'\n" + JSON.stringify({
  data: {
    search: {
      edges: [
        { node: organicPost },
        { node: { __typename: "AdPost", id: "t3_searchad", title: "Search ad", callToAction: "Sign Up", impressionId: "101", isCreatedFromAdsUi: true } }
      ]
    }
  }
});
const xssiResult = clean(xssi);
assert.ok(xssiResult.body.indexOf(")]}'\n") === 0);
const xssiJson = JSON.parse(xssiResult.body.slice(xssiResult.body.indexOf("{")));
assert.deepStrictEqual(xssiJson.data.search.edges.map((edge) => edge.id || edge.node.id), ["t3_keep"]);

const bigIntRaw = '{"data":{"edges":[{"node":{"__typename":"AdPost","id":"t3_ad","title":"ad","callToAction":"Shop","impressionId":"6238127119675693618","isCreatedFromAdsUi":true}},{"node":{"__typename":"SubredditPost","id":"t3_keep","title":"keep","campaignId":"2469937445146499502","fullId":2469937445146499502,"permalink":"/r/cats/comments/keep/","body":"code 12345678901234567890 stays text","media":"https://v.redd.it/a.mp4"}}]}}';
const bigIntResult = clean(bigIntRaw);
assert.ok(bigIntResult.body.includes('"campaignId":"2469937445146499502"'));
assert.ok(bigIntResult.body.includes('"fullId":2469937445146499502'));
assert.ok(!bigIntResult.body.includes('"fullId":"2469937445146499502"'));
assert.ok(bigIntResult.body.includes("code 12345678901234567890 stays text"));
assert.ok(bigIntResult.body.includes("https://v.redd.it/a.mp4"));
assert.ok(!bigIntResult.body.includes("t3_ad"));
assert.strictEqual(JSON.parse(bigIntResult.body.replace("2469937445146499502", "1").replace("2469937445146499502", "1")).data.edges.length, 1);

const headerList = run({
  request: { url: "https://oauth.reddit.com/r/popular?raw_json=1", headers: {} },
  response: {
    headers: [{ name: "Content-Type", value: "application/json" }],
    body: JSON.stringify({
      kind: "Listing",
      data: {
        children: [
          { kind: "t3", data: { name: "t3_ok", title: "Popular post", promoted: false, author: "dave" } },
          { kind: "t3", data: { name: "t3_mobile", title: "Mobile ad", promoted: true, mobile_ad_url: "https://alb.reddit.com/click", author: "brand" } }
        ]
      }
    })
  }
});
assert.deepStrictEqual(JSON.parse(headerList.body).data.children.map((child) => child.data.name), ["t3_ok"]);

const html = [
  "<!doctype html><html><head><title>Reddit</title></head><body>",
  "<script>var marker = \"<shreddit-ad-post>not real</shreddit-ad-post>\";</script>",
  "<shreddit-feed>",
  "<shreddit-post post-title=\"a>b\" permalink=\"/r/cats/comments/keep/\"><a slot=\"title\">My advertisement for a cat</a><img src=\"https://i.redd.it/cat.jpg\"></shreddit-post>",
  "<shreddit-post post-title=\"Promoted shoes\">still organic</shreddit-post>",
  "<shreddit-post promoted=\"false\">explicit false</shreddit-post>",
  "<shreddit-ad-post post-title=\"c>d\" promoted><a>Buy shoes</a><img src=\"https://styles.redditmedia.com/ad.jpg\"></shreddit-ad-post>",
  "<shreddit-post is-promoted>attribute ad</shreddit-post>",
  "</shreddit-feed>",
  "<shreddit-comment author=\"amy\">hello</shreddit-comment>",
  "<shreddit-comment-tree-ad promoted>buy this</shreddit-comment-tree-ad>",
  "<shreddit-comments-page-ad><div><p>sidebar comment ad</p></div></shreddit-comments-page-ad>",
  "<shreddit-comment author=\"bea\">world</shreddit-comment>",
  "<aside><shreddit-sidebar-ad>rail</shreddit-sidebar-ad><div class=\"community\">community rules</div></aside>",
  "<shreddit-async-loader bundlename=\"sidebar_ad\"></shreddit-async-loader>",
  "<shreddit-async-loader bundlename=\"ad_social_context_card\"></shreddit-async-loader>",
  "<shreddit-async-loader bundlename='comments_page_ad'></shreddit-async-loader>",
  "<shreddit-async-loader bundlename=\"feed_announcement\">town hall</shreddit-async-loader>",
  "<faceplate-tracker source=\"post\" noun=\"ad_post\">tracked ad</faceplate-tracker>",
  "<faceplate-tracker source=\"post\" noun=\"post\"><a href=\"/r/x\">tracked post</a></faceplate-tracker>",
  "<article data-faceplate-tracking-context='{\"noun\":\"ad\",\"promoted\":true}'>context ad</article>",
  "<article data-faceplate-tracking-context='{\"noun\":\"post\",\"promoted\":false}'>context post</article>",
  "<div class=\"sitetable\">",
  "<div class=\"thing id-t3_ad link promotedlink\" data-promoted=\"true\"><div class=\"entry\"><a>Old ad</a></div><script>var x = \"</div>\";</script></div>",
  "<div class=\"thing id-t3_ok link\"><div class=\"entry\"><a href=\"https://v.redd.it/old\">Old video</a></div></div>",
  "</div>",
  "<div class=\"side\"><div class=\"ad-container\"><p>box</p></div><div class=\"sponsorshipbox\">sponsor</div><iframe src=\"https://googleads.g.doubleclick.net/pagead/ads?client=ca\"></iframe><div id=\"ad_1\">slot</div><div class=\"md\">sidebar text</div></div>",
  "<shreddit-ad-post>unclosed",
  "<shreddit-post>after unclosed</shreddit-post>",
  "<!-- <shreddit-ad-post>comment</shreddit-ad-post> -->",
  "<script type=\"application/json\" id=\"feed\">",
  JSON.stringify({ data: { homeV3: { elements: { edges: [organicEdge, galleryAd] } } } }),
  "</script>",
  "</body></html>"
].join("");
const htmlResult = clean(html, "text/html; charset=utf-8", "https://www.reddit.com/r/popular/");
assert.ok(htmlResult.body);
const page = htmlResult.body;
assert.ok(page.includes("My advertisement for a cat"));
assert.ok(page.includes("https://i.redd.it/cat.jpg"));
assert.ok(page.includes("post-title=\"a>b\""));
assert.ok(page.includes("still organic"));
assert.ok(page.includes("explicit false"));
assert.ok(page.includes("var marker = \"<shreddit-ad-post>not real</shreddit-ad-post>\""));
assert.ok(page.includes("<shreddit-comment author=\"amy\">hello</shreddit-comment>"));
assert.ok(page.includes("<shreddit-comment author=\"bea\">world</shreddit-comment>"));
assert.ok(page.includes("community rules"));
assert.ok(page.includes("town hall"));
assert.ok(page.includes("tracked post"));
assert.ok(page.includes("context post"));
assert.ok(page.includes("https://v.redd.it/old"));
assert.ok(page.includes("sidebar text"));
assert.ok(page.includes("after unclosed"));
assert.ok(page.includes("<!-- <shreddit-ad-post>comment</shreddit-ad-post> -->"));
assert.ok(!page.includes("Buy shoes"));
assert.ok(!page.includes(">attribute ad<"));
assert.ok(!page.includes("buy this"));
assert.ok(!page.includes("sidebar comment ad"));
assert.ok(!page.includes(">rail<"));
assert.ok(!page.includes("bundlename=\"sidebar_ad\""));
assert.ok(!page.includes("ad_social_context_card"));
assert.ok(!page.includes("comments_page_ad"));
assert.ok(!page.includes("tracked ad"));
assert.ok(!page.includes("context ad"));
assert.ok(!page.includes("Old ad"));
assert.ok(!page.includes("promotedlink"));
assert.ok(!page.includes("ad-container"));
assert.ok(!page.includes("sponsorshipbox"));
assert.ok(!page.includes("doubleclick"));
assert.ok(!page.includes("id=\"ad_1\""));
assert.ok(!page.includes("Trade Republic"));
assert.ok(page.includes("t3_keep"));
const embedded = JSON.parse(page.slice(page.indexOf("{\"data\":{\"homeV3\""), page.indexOf("</script>", page.indexOf("application/json"))));
assert.strictEqual(embedded.data.homeV3.elements.edges.length, 1);
assert.strictEqual(embedded.data.homeV3.elements.edges[0].node.groupId, "t3_keep");

const partial = clean("<shreddit-feed><shreddit-post>page 2</shreddit-post><shreddit-ad-post>page 2 ad</shreddit-ad-post></shreddit-feed>", "text/html", "https://www.reddit.com/svc/shreddit/feeds/home-feed?after=1");
assert.strictEqual(partial.body, "<shreddit-feed><shreddit-post>page 2</shreddit-post></shreddit-feed>");

assert.deepStrictEqual(clean("<shreddit-post>only organic</shreddit-post>", "text/html"), {});
assert.deepStrictEqual(clean("function boot(){ return \"<shreddit-ad-post>\"; }", "application/javascript"), {});
assert.deepStrictEqual(clean("<shreddit-ad-post>nope</shreddit-ad-post>", "text/css"), {});

const scriptUrls = [...moduleText.matchAll(/script-path=([^\s,]+)/g)].map((match) => match[1]);
assert.strictEqual(scriptUrls.length, 1);
scriptUrls.forEach((url) => {
  assert.strictEqual(url, "https://raw.githubusercontent.com/wellyang008/sgmodule/cursor/reddit-ban-ad-9ef3/js/Reddit-BanAD.js?v=1");
  assert.ok(!/maasea|choler|\/main\/js\/|blob/i.test(url));
});
assert.ok(moduleText.includes("#!author = wellyang008"));
assert.ok(moduleText.includes("#!homepage = https://github.com/wellyang008/sgmodule"));
assert.ok(moduleText.includes("#!category = 广告拦截"));
assert.ok(moduleText.includes("HTTPS 解密"));
["gql.reddit.com", "gql-fed.reddit.com", "www.reddit.com", "old.reddit.com", "new.reddit.com", "m.reddit.com", "sh.reddit.com", "oauth.reddit.com", "gateway.reddit.com", "reddit.com"].forEach((host) => {
  assert.ok(moduleText.includes(host), host);
});
assert.ok(moduleText.includes("script-update-interval=3600"));
assert.ok(!/DOMAIN[^,\n]*,(i|v|preview)\.redd\.it/.test(moduleText));
assert.ok(!/DOMAIN-SUFFIX,redd\.it/.test(moduleText));
assert.ok(!/DOMAIN[^,\n]*out\.reddit\.com/.test(moduleText));
assert.ok(/DOMAIN,alb\.reddit\.com,REJECT/.test(moduleText));
assert.ok(/DOMAIN,events\.redditmedia\.com,REJECT/.test(moduleText));
assert.ok(!/DOMAIN(?:-SUFFIX)?,redditstatic\.com,REJECT/.test(moduleText));
assert.ok(!/DOMAIN(?:-SUFFIX)?,redditmedia\.com,REJECT/.test(moduleText));

const responsePattern = new RegExp(moduleText.match(/Reddit-Response = type=http-response,pattern=([^,]+)/)[1]);
[
  "https://gql-fed.reddit.com/",
  "https://gql.reddit.com/",
  "https://oauth.reddit.com/r/popular/hot?raw_json=1",
  "https://gateway.reddit.com/desktopapi/v1/subreddits/popular",
  "https://www.reddit.com/r/popular/",
  "https://www.reddit.com/svc/shreddit/feeds/home-feed?after=1",
  "https://old.reddit.com/r/all/",
  "https://new.reddit.com/",
  "https://m.reddit.com/",
  "https://sh.reddit.com/",
  "https://reddit.com/r/popular/"
].forEach((url) => assert.ok(responsePattern.test(url), url));
[
  "https://i.redd.it/cat.jpg",
  "https://v.redd.it/abc/DASH_720.mp4",
  "https://preview.redd.it/x.jpg",
  "https://external-preview.redd.it/y.jpg",
  "https://www.redditstatic.com/shreddit/en-US/content.js",
  "https://styles.redditmedia.com/t5/styles/icon.png",
  "https://alb.reddit.com/i.gif?za=1",
  "https://notreddit.com/",
  "https://evilreddit.com/r/popular/"
].forEach((url) => assert.ok(!responsePattern.test(url), url));

const pixelPattern = new RegExp(moduleText.match(/\^https\?:\\\/\\\/www\\\.redditstatic\\\.com\\\/ads\\\//)[0]);
assert.ok(pixelPattern.test("https://www.redditstatic.com/ads/pixel.js"));
assert.ok(!pixelPattern.test("https://www.redditstatic.com/shreddit/en-US/content.js"));

console.log("ok", {
  feedKept: feed.data.homeV3.elements.edges.map((edge) => edge.node.groupId),
  commentsKept: thread.commentForest.trees.map((row) => row.node.id),
  htmlBytes: page.length
});
