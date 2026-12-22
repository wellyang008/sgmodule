const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const code = fs.readFileSync(path.join(root, "js/ai_unlock.js"), "utf8");
const moduleText = fs.readFileSync(
  path.join(root, "module/ai-unlock.sgmodule"),
  "utf8"
);

// fixtures: [urlSubstring, {status, headers, body} | "error"]
async function run(fixtures) {
  let result;
  let calls = 0;
  global.$httpClient = {
    get(opts, cb) {
      let hit = fixtures.find(([needle]) => opts.url.includes(needle));
      if (!hit && opts.url.includes("/cdn-cgi/trace"))
        hit = ["", { status: 200, body: "loc=US\n" }];
      if (!hit && (opts.url.includes("meta.ai") || opts.url.includes("muse.ai")))
        hit = ["", { status: 200, body: "ok" }];
      setTimeout(() => {
        if (!hit || hit[1] === "error") cb(new Error("network"), null, "");
        else
          cb(
            null,
            { status: hit[1].status, headers: hit[1].headers || {}, url: opts.url },
            hit[1].body || ""
          );
      }, 0);
    }
  };
  global.$done = (value) => {
    calls += 1;
    result = value;
  };
  eval(code);
  await new Promise((r) => setTimeout(r, 50));
  delete global.$httpClient;
  delete global.$done;
  assert.strictEqual(calls, 1, "$done must be called exactly once");
  return result;
}

function trace(loc) {
  return { status: 200, body: "fl=1\nloc=" + loc + "\nwarp=off\n" };
}

(async () => {
  // module wiring
  assert.ok(moduleText.includes("js/ai_unlock.js?v="), "cache-busting version");
  assert.ok(moduleText.includes("update-interval=3600"), "panel auto refresh");

  // 1) US egress: everything unlocked, regions shown
  let r = await run([
    ["chatgpt.com/cdn-cgi/trace", trace("US")],
    ["claude.ai/cdn-cgi/trace", trace("US")],
    ["cookie_requirements", { status: 200, body: '{"cookie_consent_required":false}' }],
    ["ios.chat.openai.com", { status: 200, body: "{}" }],
    ["claude.ai/", { status: 200, body: "<title>Claude</title>" }],
    ["gemini.google.com", { status: 200, body: 'x,2,1,200,"USA",y' }],
    ["netflix.com/title/70143836", { status: 200, headers: { "x-originating-url": "http://www.netflix.com/title/70143836" }, body: "70143836 Breaking Bad" }],
    ["netflix.com/title/80057281", { status: 200, body: "80057281 Stranger Things" }],
    ["youtube.com/premium", { status: 200, body: '"INNERTUBE_CONTEXT_GL":"US" YouTube Premium ad-free' }]
  ]);
  assert.ok(r.content.includes("✅ ChatGPT：可用（🇺🇸 US）"), r.content);
  assert.ok(r.content.includes("✅ Claude：可用（🇺🇸 US）"), r.content);
  assert.ok(r.content.includes("✅ Gemini：可用（🇺🇸 US）"), r.content);
  assert.ok(r.content.includes("✅ Netflix：完整解锁（🇺🇸 US）"), r.content);
  assert.ok(r.content.includes("✅ YouTube Premium：可用（🇺🇸 US）"), r.content);
  assert.ok(r.content.includes("✅ Grok：地区可用（🇺🇸 US）"), r.content);
  assert.ok(r.content.includes("✅ Copilot：地区可用（🇺🇸 US）"), r.content);
  assert.ok(r.content.includes("✅ Meta AI：可达"), r.content);
  assert.ok(r.content.includes("✅ Muse：可达"), r.content);

  // 2) HK egress: Claude/ChatGPT restricted, Gemini allowed, Netflix originals only
  r = await run([
    ["chatgpt.com/cdn-cgi/trace", trace("HK")],
    ["claude.ai/cdn-cgi/trace", trace("HK")],
    ["cookie_requirements", { status: 200, body: '{"error":"unsupported_country"}' }],
    ["ios.chat.openai.com", { status: 403, body: "unsupported_country" }],
    ["claude.ai/", { status: 200, body: "<title>Claude</title>" }],
    ["gemini.google.com", { status: 200, body: 'x,2,1,200,"HKG",y' }],
    ["netflix.com/title/70143836", { status: 404, body: "" }],
    ["netflix.com/title/80057281", { status: 200, headers: { "x-originating-url": "http://www.netflix.com/hk/title/80057281" }, body: "80057281" }],
    ["youtube.com/premium", { status: 200, body: '"INNERTUBE_CONTEXT_GL":"HK" Premium is not available in your country' }]
  ]);
  assert.ok(r.content.includes("❌ ChatGPT：地区受限（🇭🇰 HK）"), r.content);
  assert.ok(r.content.includes("❌ Claude：地区受限（🇭🇰 HK）"), r.content);
  assert.ok(r.content.includes("✅ Gemini：可用（🇭🇰 HK）"), r.content);
  assert.ok(r.content.includes("🟡 Netflix：仅自制剧（🇭🇰 HK）"), r.content);
  assert.ok(r.content.includes("❌ YouTube Premium：地区受限（🇭🇰 HK）"), r.content);

  // 3) Risk control is not reported as region restriction or success
  r = await run([
    ["chatgpt.com/cdn-cgi/trace", trace("US")],
    ["claude.ai/cdn-cgi/trace", trace("JP")],
    ["cookie_requirements", { status: 200, body: '{"cookie_consent_required":true}' }],
    ["ios.chat.openai.com", { status: 403, body: '{"cf_details":"Request is not allowed.","type":"dc"}' }],
    ["claude.ai/", { status: 403, headers: { "cf-mitigated": "challenge" }, body: "Just a moment..." }],
    ["gemini.google.com", { status: 200, body: 'x,2,1,200,"CHN",y' }],
    ["netflix.com/title/70143836", { status: 403, body: "" }],
    ["netflix.com/title/80057281", { status: 403, body: "" }],
    ["youtube.com/premium", { status: 200, body: '"gl":"CN" www.google.cn' }]
  ]);
  assert.ok(r.content.includes("⚠️ ChatGPT：风控拦截 · IP 被标记（🇺🇸 US）"), r.content);
  assert.ok(r.content.includes("⚠️ Claude：地区可用 · 人机验证（🇯🇵 JP）"), r.content);
  assert.ok(r.content.includes("❌ Gemini：地区受限（🇨🇳 CN）"), r.content);
  assert.ok(r.content.includes("⚠️ Netflix：IP 被封禁"), r.content);
  assert.ok(r.content.includes("❌ YouTube Premium：地区受限（🇨🇳 CN）"), r.content);

  // 4) Total network failure: unknowns, no false success
  r = await run([["", "error"]]);
  assert.ok(!/^✅/m.test(r.content), r.content);
  assert.strictEqual((r.content.match(/❔/g) || []).length, 11, r.content);

  // 5) Explicit client rejection still warns
  r = await run([
    ["chatgpt.com/cdn-cgi/trace", trace("US")],
    ["claude.ai/cdn-cgi/trace", trace("US")],
    ["cookie_requirements", { status: 200, body: '{"cookie_consent_required":false}' }],
    ["ios.chat.openai.com", { status: 403, body: "disallowed isp" }],
    ["claude.ai/", { status: 200, body: "Claude" }],
    ["gemini.google.com", { status: 200, body: 'x,2,1,200,"USA",y' }],
    ["netflix.com/title/70143836", { status: 200, body: "70143836" }],
    ["netflix.com/title/80057281", { status: 200, body: "80057281" }],
    ["youtube.com/premium", { status: 200, body: '"gl":"US" YouTube Premium' }]
  ]);
  assert.ok(r.content.includes("⚠️ ChatGPT：风控拦截 · IP 被标记（🇺🇸 US）"), r.content);

  // 6) Meta AI homepage bot-blocked (403) but robots.txt reachable
  r = await run([
    ["meta.ai/robots.txt", { status: 200, body: "User-agent: *" }],
    ["meta.ai", { status: 403, body: "blocked" }],
    ["muse.ai/robots.txt", { status: 403, body: "" }],
    ["muse.ai", { status: 403, body: "" }]
  ]);
  assert.ok(r.content.includes("✅ Meta AI：可达"), r.content);
  assert.ok(r.content.includes("❔ Muse：未确认（HTTP 403）"), r.content);

  console.log("ai_unlock tests passed");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
