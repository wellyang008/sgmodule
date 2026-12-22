// AI & 流媒体解锁检测（Surge generic 面板脚本）
//
// 判定原则：优先用服务方自己的信号，而不是"首页能打开"。
// - ChatGPT：chatgpt.com 的 Cloudflare trace 地区 + OpenAI 官方支持名单，
//   再用 compliance 接口与 iOS 客户端探针区分地区受限 / IP 风控。
// - Claude：claude.ai trace 地区 + Anthropic 官方支持名单；首页人机验证单独报风控。
// - Gemini：页面内嵌的三字地区码（Google 自己的定位）+ Google 官方支持名单。
// - Netflix：授权剧 + 自制剧双样本，区分完整解锁 / 仅自制剧 / IP 被封。
// - YouTube Premium：页面 GL 地区码 + "Premium is not available" 官方文案。
// 每个探针走各自域名在 Surge 里的实际分流；✅ 只表示地区与入口通过，不代表账号权限。

const UA_DESKTOP =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const UA_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari/604.1";

// 官方支持地区名单（ISO 3166 二字码），2026-12 核对：
// OpenAI: https://developers.openai.com/api/docs/supported-countries
// Anthropic: https://www.anthropic.com/supported-countries
// Gemini: https://support.google.com/gemini/answer/13575153
const OPENAI_ALLOW =
  "AL DZ AF AX AD AO AG AR AM AW AU AT AZ BS BH BD BB BE BZ BM BJ BT BO BA BW BR BN BG BF BI CV KH CM CA KY CF TD CL CO KM CG CD CR CI HR CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FO FJ FI FR GF PF TF GA GM GE DE GH GR GD GT GP GN GW GY HT VA HN HU IS IN ID IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MQ MR MU YT MX FM MD MC MN ME MA MZ MM NA NR NP NL NC NZ NI NE NG MK NO OM PK PW PS PA PG PY PE PH PL PT QA RE RO RW BL SH KN LC MF PM VC WS SM ST SA SN RS SC SL SG SK SI SB SO ZA KR SS ES LK SR SE CH SD SJ TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VN WF YE ZM ZW";
const ANTHROPIC_ALLOW =
  "AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA CF TD CL CO KM CG CD CR CI HR CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HU IS IN ID IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ NA NR NP NL NZ NI NE NG MK NO OM PK PW PS PA PG PY PE PH PL PT QA RO RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SO SB ZA KR SS ES LK SD SR SE CH TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VN ZM ZW";
const GEMINI_ALLOW =
  "AX AL DZ AS AD AO AI AQ AG AR AM AW AU AT AZ BH BD BB BE BZ BJ BM BT BO BA BW BR IO VG BN BG BF BI CV KH CM CA BQ KY CF TD CL CX CC CO KM CK CR CI HR CW CZ CD DK DJ DM DO EC EG SV GQ ER EE SZ ET FK FO FJ FI FR GF PF TF GA GE DE GH GI GR GL GD GP GU GT GG GN GW GY HT HM HN HK HU IS IN ID IQ IE IM IL IT JM JP JE JO KZ KE KI XK KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MQ MR MU YT MX FM MD MC MN ME MS MA MZ MM NA NR NP NL NC NZ NI NE NG NU NF MK MP NO OM PK PW PS PA PG PY PE PH PN PL PT PR QA CY CG RE RO RW BL SH KN LC MF PM VC WS SM ST SA SN RS SC SL SG SX SK SI SB SO ZA GS KR SS ES LK SD SR SJ SE CH TW TJ TZ TH BS GM TL TG TK TO TT TN TR TM TC TV VI UG UA AE GB US UM UY UZ VU VA VE VN WF EH YE ZM ZW";

// Gemini 页面给的是三字码，映射常见出口地区与受限地区到二字码；未收录的直接显示三字码。
const ALPHA3_TO_2 = {
  USA: "US", GBR: "GB", DEU: "DE", FRA: "FR", NLD: "NL", CHE: "CH", AUT: "AT",
  BEL: "BE", ESP: "ES", ITA: "IT", PRT: "PT", IRL: "IE", SWE: "SE", NOR: "NO",
  DNK: "DK", FIN: "FI", POL: "PL", CZE: "CZ", SVK: "SK", HUN: "HU", ROU: "RO",
  BGR: "BG", HRV: "HR", SVN: "SI", EST: "EE", LVA: "LV", LTU: "LT", GRC: "GR",
  TUR: "TR", UKR: "UA", ISL: "IS", LUX: "LU", MLT: "MT", CYP: "CY",
  JPN: "JP", KOR: "KR", SGP: "SG", HKG: "HK", TWN: "TW", MAC: "MO", CHN: "CN",
  MYS: "MY", THA: "TH", VNM: "VN", IDN: "ID", PHL: "PH", IND: "IN", PAK: "PK",
  BGD: "BD", LKA: "LK", NPL: "NP", KHM: "KH", MMR: "MM", LAO: "LA", MNG: "MN",
  KAZ: "KZ", UZB: "UZ", ARE: "AE", SAU: "SA", QAT: "QA", KWT: "KW", ISR: "IL",
  EGY: "EG", ZAF: "ZA", NGA: "NG", KEN: "KE", MAR: "MA", DZA: "DZ", TUN: "TN",
  AUS: "AU", NZL: "NZ", CAN: "CA", MEX: "MX", BRA: "BR", ARG: "AR", CHL: "CL",
  COL: "CO", PER: "PE", VEN: "VE", RUS: "RU", BLR: "BY", IRN: "IR", IRQ: "IQ",
  PRK: "KP", SYR: "SY", CUB: "CU", AFG: "AF", YEM: "YE"
};

function request(url, options) {
  const opts = options || {};
  return new Promise((resolve) => {
    $httpClient.get(
      {
        url,
        headers: Object.assign(
          { "User-Agent": UA_DESKTOP, "Accept-Language": "en-US,en;q=0.9" },
          opts.headers || {}
        ),
        timeout: opts.timeout || 12,
        "auto-redirect": opts.redirect !== false,
        "auto-cookie": false
      },
      (err, resp, body) => {
        if (err || !resp) resolve({ error: true, status: 0, headers: {}, body: "", url });
        else
          resolve({
            error: false,
            status: Number(resp.status) || 0,
            headers: resp.headers || {},
            body: typeof body === "string" ? body : "",
            url: resp.url || url
          });
      }
    );
  });
}

function header(resp, name) {
  const key = Object.keys(resp.headers || {}).find(
    (k) => k.toLowerCase() === name.toLowerCase()
  );
  return key ? String(resp.headers[key] || "") : "";
}

function flag(code) {
  if (!/^[A-Z]{2}$/.test(code || "")) return code || "";
  return (
    String.fromCodePoint(127397 + code.charCodeAt(0), 127397 + code.charCodeAt(1)) +
    " " +
    code
  );
}

function line(icon, name, status, region) {
  return icon + " " + name + "：" + status + (region ? "（" + flag(region) + "）" : "");
}

async function traceLoc(host) {
  const r = await request("https://" + host + "/cdn-cgi/trace");
  if (r.error || r.status !== 200) return "";
  const m = r.body.match(/(?:^|\n)loc=([A-Z]{2})(?:\n|$)/);
  return m ? m[1] : "";
}

function isChallenge(r) {
  const b = (r.body || "").toLowerCase();
  return (
    header(r, "cf-mitigated").toLowerCase().includes("challenge") ||
    b.includes("cf-challenge") ||
    b.includes("just a moment")
  );
}

async function checkChatGPT() {
  const [loc, cookie, client] = await Promise.all([
    traceLoc("chatgpt.com"),
    request("https://api.openai.com/compliance/cookie_requirements", {
      headers: { Accept: "application/json" }
    }),
    request("https://ios.chat.openai.com/", {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6_0 like Mac OS X) AppleWebKit/537.36 (KHTML, like Gecko) Mobile/16G29 ChatGPT/3.0",
        Accept: "application/json",
        "X-Requested-With": "com.openai.chatgpt"
      }
    })
  ]);
  const cookieBody = (cookie.body || "").toLowerCase();
  const clientBody = (client.body || "").toLowerCase();
  if (
    (loc && !OPENAI_ALLOW.split(" ").includes(loc)) ||
    cookieBody.includes("unsupported_country") ||
    clientBody.includes("unsupported_country")
  ) {
    return line("❌", "ChatGPT", "地区受限", loc);
  }
  if (
    clientBody.includes("cf_details") ||
    clientBody.includes("disallowed isp") ||
    clientBody.includes("sorry, you have been blocked") ||
    /"type"\s*:\s*"(vpn|dc)"/.test(clientBody)
  ) {
    return line("⚠️", "ChatGPT", "风控拦截 · IP 被标记", loc);
  }
  if (cookieBody.includes("cookie_consent_required")) {
    return line("✅", "ChatGPT", "可用", loc);
  }
  if (loc) return line("✅", "ChatGPT", "地区可用", loc);
  if (cookie.error && client.error) return line("❔", "ChatGPT", "网络错误", "");
  return line("❔", "ChatGPT", "未确认", loc);
}

async function checkClaude() {
  const [loc, home] = await Promise.all([
    traceLoc("claude.ai"),
    request("https://claude.ai/", { headers: { "User-Agent": UA_IOS } })
  ]);
  if (loc && !ANTHROPIC_ALLOW.split(" ").includes(loc)) {
    return line("❌", "Claude", "地区受限", loc);
  }
  if (!home.error && /not available in your (country|region)|unsupported[_ ]country/i.test(home.body)) {
    return line("❌", "Claude", "地区受限", loc);
  }
  if (!home.error && isChallenge(home)) {
    return line("⚠️", "Claude", "地区可用 · 人机验证", loc);
  }
  if (!home.error && home.status === 200) return line("✅", "Claude", "可用", loc);
  if (loc) return line("✅", "Claude", "地区可用", loc);
  if (home.error) return line("❔", "Claude", "网络错误", "");
  return line("❔", "Claude", "未确认", loc);
}

async function checkGemini() {
  const home = await request("https://gemini.google.com/");
  if (home.error) {
    // 首页被中间件掐断时，用 generate_204 区分"完全不通"和"通但拿不到地区信号"
    const ping = await request("https://gemini.google.com/generate_204");
    if (!ping.error && ping.status === 204) return line("❔", "Gemini", "未确认", "");
    return line("❔", "Gemini", "网络错误", "");
  }
  const m = home.body.match(/,2,1,200,"([A-Z]{3})"/);
  if (m) {
    const alpha2 = ALPHA3_TO_2[m[1]] || "";
    if (alpha2 && !GEMINI_ALLOW.split(" ").includes(alpha2)) {
      return line("❌", "Gemini", "地区受限", alpha2);
    }
    return line("✅", "Gemini", "可用", alpha2 || m[1]);
  }
  if (/not available in your country|isn't available in your country/i.test(home.body)) {
    return line("❌", "Gemini", "地区受限", "");
  }
  if (home.status === 200) return line("❔", "Gemini", "未确认", "");
  return line("❔", "Gemini", "不可用（HTTP " + home.status + "）", "");
}

// Grok / Copilot / Perplexity / Poe：自有域名 Cloudflare trace 地区 + 已知受限名单
async function traceCheck(name, host, deny) {
  const loc = await traceLoc(host);
  if (!loc) return line("❔", name, "网络错误", "");
  if (deny.split(" ").includes(loc)) return line("❌", name, "地区受限", loc);
  return line("✅", name, "地区可用", loc);
}
const checkGrok = () => traceCheck("Grok", "grok.com", "CN CU IR KP SY");
const checkCopilot = () =>
  traceCheck("Copilot", "copilot.microsoft.com", "CN RU BY CU IR KP SY");
const checkPerplexity = () =>
  traceCheck("Perplexity", "www.perplexity.ai", "CU IR KP SY");
const checkPoe = () => traceCheck("Poe", "poe.com", "CN CU IR KP SY");

// Meta AI / Muse：无公开地区接口，落地页各地区都能打开，只能测可达性，
// 不冒充地区可用；账号能否注册/登录需实际打开确认。
async function reachCheck(name, base) {
  // 首页常对脚本请求返回 403/400（机器人拦截），robots.txt 一般不拦；
  // 依次兜底，任一 2xx/3xx 算可达，全失败时把状态码报出来便于定位。
  const attempts = [
    { url: base + "robots.txt", ua: UA_DESKTOP },
    { url: base, ua: UA_DESKTOP },
    { url: base, ua: UA_IOS }
  ];
  let lastStatus = 0;
  for (const a of attempts) {
    const r = await request(a.url, {
      headers: { "User-Agent": a.ua },
      timeout: 8
    });
    if (r.error) continue;
    lastStatus = r.status;
    if (/not available in your (country|region)|isn't available in your/i.test(r.body)) {
      return line("❌", name, "地区受限", "");
    }
    if (r.status >= 200 && r.status < 400) return line("✅", name, "可达", "");
  }
  if (!lastStatus) return line("❔", name, "网络错误", "");
  return line("❔", name, "未确认（HTTP " + lastStatus + "）", "");
}
const checkMetaAI = () => reachCheck("Meta AI", "https://www.meta.ai/");
const checkMuse = () => reachCheck("Muse", "https://muse.ai/");

async function checkNetflix() {
  // 70143836 = 授权剧（Breaking Bad），80057281 = 自制剧（Stranger Things）
  const [licensed, original] = await Promise.all([
    request("https://www.netflix.com/title/70143836"),
    request("https://www.netflix.com/title/80057281")
  ]);
  if (licensed.error && original.error) return line("❔", "Netflix", "网络错误", "");
  if (licensed.status === 403 || original.status === 403) {
    return line("⚠️", "Netflix", "IP 被封禁", "");
  }
  const regionOf = (r) => {
    const m = (header(r, "x-originating-url") + " " + (r.url || "")).match(
      /\/([a-z]{2})\/title\//
    );
    if (m) return m[1].toUpperCase();
    return r.status === 200 ? "US" : "";
  };
  const licensedOK = licensed.status === 200 && licensed.body.includes("70143836");
  const originalOK = original.status === 200 && original.body.includes("80057281");
  if (licensedOK) return line("✅", "Netflix", "完整解锁", regionOf(licensed));
  if (licensed.status === 404 && originalOK) {
    return line("🟡", "Netflix", "仅自制剧", regionOf(original));
  }
  if (licensed.status === 404 && original.status === 404) {
    return line("❌", "Netflix", "不可用", "");
  }
  if (originalOK) return line("🟡", "Netflix", "部分解锁", regionOf(original));
  return line("❔", "Netflix", "未确认", "");
}

async function checkYouTubePremium() {
  const page = await request("https://www.youtube.com/premium?hl=en");
  if (page.error) return line("❔", "YouTube Premium", "网络错误", "");
  const body = page.body || "";
  const glPatterns = [
    /"INNERTUBE_CONTEXT_GL"\s*:\s*"([A-Z]{2})"/,
    /"countryCode"\s*:\s*"([A-Z]{2})"/,
    /"GL"\s*:\s*"([A-Z]{2})"/,
    /"gl"\s*:\s*"([A-Z]{2})"/
  ];
  let gl = "";
  for (const re of glPatterns) {
    const m = body.match(re);
    if (m) {
      gl = m[1];
      break;
    }
  }
  if (body.includes("www.google.cn")) {
    return line("❌", "YouTube Premium", "地区受限", "CN");
  }
  if (/premium is not available in your (country|region)/i.test(body)) {
    return line("❌", "YouTube Premium", "地区受限", gl);
  }
  const positive =
    /youtube premium/i.test(body) ||
    /ad-free/i.test(body) ||
    body.includes('"browseId":"SPunlimited"');
  if (page.status === 200 && positive) {
    return line("✅", "YouTube Premium", "可用", gl);
  }
  return line("❔", "YouTube Premium", "未确认", gl);
}

(async () => {
  const lines = await Promise.all([
    checkChatGPT(),
    checkClaude(),
    checkGemini(),
    checkGrok(),
    checkCopilot(),
    checkPerplexity(),
    checkPoe(),
    checkMetaAI(),
    checkMuse(),
    checkNetflix(),
    checkYouTubePremium()
  ]);
  const d = new Date();
  const time =
    ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  const hasIssue = lines.some((l) => l.startsWith("❌") || l.startsWith("⚠️"));
  const hasUnknown = lines.some((l) => l.startsWith("❔") || l.startsWith("🟡"));
  $done({
    title: "AI & 流媒体解锁检测",
    content:
      lines.join("\n") +
      "\n\n检测时间 " +
      time +
      " · 按各服务域名实际分流，✅ 表示地区与入口通过，不代表账号权限",
    icon: hasIssue
      ? "exclamationmark.triangle"
      : hasUnknown
        ? "questionmark.circle"
        : "checkmark.seal",
    "icon-color": hasIssue ? "#FF9500" : hasUnknown ? "#8E8E93" : "#34C759"
  });
})().catch((e) => {
  $done({
    title: "AI & 流媒体解锁检测",
    content: "检测异常：" + String(e),
    icon: "exclamationmark.triangle",
    "icon-color": "#FF3B30"
  });
});
