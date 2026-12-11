// Reddit 去广告。Surge http-response 用本文件。
// 2026 年的 iOS / Mac App 把信息流放在 gql-fed.reddit.com 的 SDUI 里：
// 推广帖是带 adPayload 的 CellGroup，或带 AdMetadataCell / AdGalleryCell 的单元；
// 评论区广告在 pdpCommentsAds.adPosts 和 commentsPageAds。
// 网页（www / old / new / m）把推广帖渲染成 shreddit-ad-post、评论树广告和 .promotedlink。
// 只从数组里摘掉广告单元，不改写单条帖子正文，避免打开普通帖子时被掏空。
(() => {
  const AD_TAGS = {
    "shreddit-ad-post": 1,
    "shreddit-sidebar-ad": 1,
    "shreddit-comments-page-ad": 1,
    "shreddit-comment-tree-ad": 1,
    "shreddit-comment-tree-ads": 1,
    "shreddit-dynamic-ad-link": 1,
    "ad-post": 1
  };

  const SKIP_PROMO_TAGS = {
    html: 1,
    body: 1,
    head: 1,
    "shreddit-app": 1,
    nav: 1,
    header: 1,
    footer: 1
  };

  const VOID_TAGS = {
    area: 1, base: 1, br: 1, col: 1, embed: 1, hr: 1, img: 1, input: 1,
    link: 1, meta: 1, param: 1, source: 1, track: 1, wbr: 1
  };

  const KEEP_TYPE = {
    SubredditPost: 1,
    ProfilePost: 1,
    Comment: 1,
    DeletedComment: 1,
    DeletedSubredditPost: 1,
    DeletedProfilePost: 1,
    MoreComments: 1,
    CommentMore: 1,
    Subreddit: 1,
    Redditor: 1
  };

  const IFRAME_AD = /doubleclick|googlesyndication|googleads|adservice\.google|amazon-adsystem|moatads|doubleverify|adnxs\.com/i;
  const BIGINT_MARK = "__SG_BIGINT__";

  function finish(value) {
    $done(value || {});
  }

  function headerValue(headers, name) {
    if (!headers) return "";
    const want = name.toLowerCase();
    if (Array.isArray(headers)) {
      for (let i = 0; i < headers.length; i++) {
        const item = headers[i];
        if (!item) continue;
        const field = String(item.field || item.name || "").toLowerCase();
        if (field === want) return String(item.value || "");
      }
      return "";
    }
    const keys = Object.keys(headers);
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].toLowerCase() === want) return String(headers[keys[i]] || "");
    }
    return "";
  }

  function asText(body) {
    if (typeof body === "string") return body;
    if (!body) return "";
    try {
      if (typeof TextDecoder !== "undefined") {
        if (typeof Uint8Array !== "undefined" && body instanceof Uint8Array) return new TextDecoder("utf-8").decode(body);
        if (typeof ArrayBuffer !== "undefined" && body instanceof ArrayBuffer) return new TextDecoder("utf-8").decode(new Uint8Array(body));
      }
    } catch (error) {}
    return "";
  }

  function isSkippableType(type) {
    return /protobuf|grpc|octet-stream|javascript|ecmascript|\bcss\b|image\/|font\/|video\/|audio\/|wasm/.test(type);
  }

  function skipSpace(text, i) {
    while (i < text.length) {
      const c = text.charCodeAt(i);
      if (c !== 32 && c !== 9 && c !== 10 && c !== 13) break;
      i++;
    }
    return i;
  }

  function locateJson(text) {
    let i = 0;
    if (text.charCodeAt(0) === 0xfeff) i = 1;
    i = skipSpace(text, i);
    if (text.slice(i, i + 4) === ")]}'") {
      i += 4;
      i = skipSpace(text, i);
    }
    if (text.charAt(i) !== "{" && text.charAt(i) !== "[") return null;
    return i;
  }

  function looksLikeHtml(text) {
    let i = 0;
    if (text.charCodeAt(0) === 0xfeff) i = 1;
    i = skipSpace(text, i);
    return text.charAt(i) === "<";
  }

  function isPlainObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function adCellName(name) {
    return typeof name === "string" && name.length > 2 && name.charAt(0) === "A" && name.charAt(1) === "d" && name.charAt(2) >= "A" && name.charAt(2) <= "Z";
  }

  function hasAdCell(cells) {
    if (!Array.isArray(cells)) return false;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (!isPlainObject(cell)) continue;
      if (cell.isAdPost === true) return true;
      if (adCellName(cell.__typename)) return true;
    }
    return false;
  }

  function looksLikePost(node) {
    if (!isPlainObject(node)) return false;
    if (node.kind === "t3") return true;
    const id = node.name || node.id || node.postId || node.post_id || "";
    if (typeof id === "string" && id.indexOf("t3_") === 0) return true;
    if (typeof node.title === "string" || typeof node.postTitle === "string" || typeof node.permalink === "string") return true;
    return false;
  }

  function isPromotedData(data) {
    if (!isPlainObject(data)) return false;
    if (data.promoted === true || data.is_promoted === true || data.isPromoted === true) return true;
    if (data.is_created_from_ads_ui === true || data.isCreatedFromAdsUi === true) return true;
    if (data.is_blank === true) return true;
    if (typeof data.adserver_imp_pixel === "string" && data.adserver_imp_pixel) return true;
    if (typeof data.mobile_ad_url === "string" && data.mobile_ad_url) return true;
    if (data.__typename === "AdPost" || data.isAdPost === true) return true;
    if (Array.isArray(data.third_party_trackers) && data.third_party_trackers.length) return true;
    if (Array.isArray(data.third_party_impression_urls) && data.third_party_impression_urls.length) return true;
    if (typeof data.impression_id === "string" && data.impression_id && (data.call_to_action || data.outbound_link)) return true;
    return false;
  }

  function hasAdImpression(node) {
    if (typeof node.impressionId !== "string" || !node.impressionId) return false;
    return !!(node.callToAction || node.adEvents || node.isBlank === true || node.promoLayout || node.encryptedTrackingPayload || node.isCreatedFromAdsUi === true);
  }

  function isAdObject(node) {
    if (!isPlainObject(node)) return false;
    const typeName = node.__typename;
    if (typeName === "AdPost" || node.isAdPost === true) return true;
    if (KEEP_TYPE[typeName]) return false;
    if (isPlainObject(node.adPayload)) return true;
    if (hasAdCell(node.cells) || hasAdCell(node.crosspostCells)) return true;
    if (isPromotedData(node) && looksLikePost(node)) return true;
    if (hasAdImpression(node) && looksLikePost(node)) return true;
    return false;
  }

  function isAdItem(item) {
    if (!isPlainObject(item)) return false;
    if (item.kind === "t3" && isPromotedData(item.data)) return true;
    if (isAdObject(item)) return true;
    if (isAdObject(item.node)) return true;
    return false;
  }

  function cleanJson(node, state, depth) {
    if (!node || typeof node !== "object" || depth > 60) return;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) {
        if (isAdItem(node[i])) {
          node.splice(i, 1);
          state.changed = true;
          continue;
        }
        cleanJson(node[i], state, depth + 1);
      }
      return;
    }
    const keys = Object.keys(node);
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k];
      const value = node[key];
      if (key === "commentsPageAds" || key === "pdpCommentsAds") {
        if (Array.isArray(value)) {
          if (value.length) {
            node[key] = [];
            state.changed = true;
          }
        } else if (isPlainObject(value) && Array.isArray(value.adPosts) && value.adPosts.length) {
          value.adPosts = [];
          state.changed = true;
        }
        continue;
      }
      if (value && typeof value === "object") cleanJson(value, state, depth + 1);
    }
  }

  function protectBigInts(text) {
    let out = "";
    let i = 0;
    let inStr = false;
    let changed = false;
    while (i < text.length) {
      const c = text.charAt(i);
      if (inStr) {
        out += c;
        if (c === "\\") {
          if (i + 1 < text.length) out += text.charAt(i + 1);
          i += 2;
          continue;
        }
        if (c === '"') inStr = false;
        i++;
        continue;
      }
      if (c === '"') {
        inStr = true;
        out += c;
        i++;
        continue;
      }
      if (c === "-" || (c >= "0" && c <= "9")) {
        let p = out.length - 1;
        while (p >= 0) {
          const prev = out.charAt(p);
          if (prev !== " " && prev !== "\n" && prev !== "\r" && prev !== "\t") break;
          p--;
        }
        const prev = p >= 0 ? out.charAt(p) : "";
        if (prev === ":" || prev === "[" || prev === ",") {
          let j = i;
          if (text.charAt(j) === "-") j++;
          const digitsAt = j;
          while (j < text.length) {
            const digit = text.charAt(j);
            if (digit < "0" || digit > "9") break;
            j++;
          }
          if (j - digitsAt >= 16) {
            let k = j;
            while (k < text.length) {
              const space = text.charAt(k);
              if (space !== " " && space !== "\n" && space !== "\r" && space !== "\t") break;
              k++;
            }
            const end = k < text.length ? text.charAt(k) : "";
            if (end === "," || end === "}" || end === "]" || end === "") {
              out += '"' + BIGINT_MARK + text.slice(i, j) + '"';
              i = j;
              changed = true;
              continue;
            }
          }
        }
      }
      out += c;
      i++;
    }
    return changed ? out : text;
  }

  function restoreMarked(text) {
    return text.replace(new RegExp('"' + BIGINT_MARK + '(-?\\d+)"', "g"), "$1");
  }

  function rewriteJson(text) {
    const start = locateJson(text);
    if (start == null) return null;
    try {
      const value = JSON.parse(protectBigInts(text.slice(start)));
      const state = { changed: false };
      cleanJson(value, state, 0);
      if (!state.changed) return null;
      return text.slice(0, start) + restoreMarked(JSON.stringify(value));
    } catch (error) {
      return null;
    }
  }

  function readTag(html, i) {
    if (html.charAt(i) !== "<") return null;
    if (html.slice(i, i + 4) === "<!--") {
      const end = html.indexOf("-->", i + 4);
      return { kind: "other", end: end < 0 ? html.length : end + 3 };
    }
    if (html.charAt(i + 1) === "!" || html.charAt(i + 1) === "?") {
      const end = html.indexOf(">", i + 2);
      return { kind: "other", end: end < 0 ? html.length : end + 1 };
    }
    if (html.charAt(i + 1) === "/") {
      const match = /^<\/([A-Za-z][A-Za-z0-9:-]*)\s*>/.exec(html.slice(i));
      if (!match) return null;
      return { kind: "close", name: match[1].toLowerCase(), end: i + match[0].length };
    }
    const match = /^<([A-Za-z][A-Za-z0-9:-]*)/.exec(html.slice(i));
    if (!match) return null;
    const name = match[1].toLowerCase();
    let j = i + match[0].length;
    let quote = "";
    while (j < html.length) {
      const c = html.charAt(j);
      if (quote) {
        if (c === quote) quote = "";
        j++;
        continue;
      }
      if (c === '"' || c === "'") {
        quote = c;
        j++;
        continue;
      }
      if (c === ">") {
        let k = j - 1;
        while (k > i && html.charAt(k) === " ") k--;
        return {
          kind: "open",
          name: name,
          attrs: html.slice(i + match[0].length, j),
          selfClosing: html.charAt(k) === "/",
          end: j + 1
        };
      }
      j++;
    }
    return null;
  }

  function endOfRawText(html, tag) {
    const closer = "</" + tag.name;
    const lower = html.toLowerCase();
    let from = tag.end;
    while (from < html.length) {
      const at = lower.indexOf(closer, from);
      if (at < 0) return { innerEnd: html.length, end: html.length };
      const gt = html.indexOf(">", at + closer.length);
      if (gt < 0) return { innerEnd: html.length, end: html.length };
      if (/^\s*$/.test(html.slice(at + closer.length, gt))) return { innerEnd: at, end: gt + 1 };
      from = at + closer.length;
    }
    return { innerEnd: html.length, end: html.length };
  }

  function elementEnd(html, tag) {
    if (tag.selfClosing || VOID_TAGS[tag.name]) return tag.end;
    let depth = 1;
    let i = tag.end;
    while (i < html.length) {
      const lt = html.indexOf("<", i);
      if (lt < 0) return null;
      const next = readTag(html, lt);
      if (!next) {
        i = lt + 1;
        continue;
      }
      if (next.kind === "open" && (next.name === "script" || next.name === "style")) {
        i = endOfRawText(html, next).end;
        continue;
      }
      if (next.kind === "open" && next.name === tag.name && !next.selfClosing && !VOID_TAGS[next.name]) depth++;
      else if (next.kind === "close" && next.name === tag.name) {
        depth--;
        if (depth === 0) return next.end;
      }
      i = next.end;
    }
    return null;
  }

  function classValue(attrs) {
    const match = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrs);
    if (!match) return "";
    return match[1] || match[2] || match[3] || "";
  }

  function classToken(attrs, token) {
    const value = classValue(attrs);
    if (!value) return false;
    return (" " + value.replace(/\s+/g, " ") + " ").indexOf(" " + token + " ") !== -1;
  }

  function bundlenameIsAd(attrs) {
    const match = /\bbundlename\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    if (!match) return false;
    return /(^|_)(ad|ads)($|_)/i.test(match[1] || match[2] || "");
  }

  function markedPromoted(attrs) {
    if (/\bdata-promoted\s*=\s*(?:"true"|'true')/i.test(attrs)) return true;
    if (/\bis-promoted\s*=\s*(?:"false"|'false')/i.test(attrs)) {
      /* 显式 false 不是广告 */
    } else if (/\bis-promoted(?:\s*=\s*(?:"true"|'true'))?(?=[\s>/]|$)/i.test(attrs)) return true;
    if (/\bis-sponsored\s*=\s*(?:"false"|'false')/i.test(attrs)) {
      /* 显式 false 不是广告 */
    } else if (/\bis-sponsored(?:\s*=\s*(?:"true"|'true'))?(?=[\s>/]|$)/i.test(attrs)) return true;
    if (/\bpromoted\s*=\s*(?:"false"|'false')/i.test(attrs)) {
      /* 显式 false 不是广告 */
    } else if (/(?:^|\s)promoted(?:\s*=\s*(?:"true"|'true'))?(?=[\s>/]|$)/i.test(attrs)) return true;
    if (/\bsponsored\s*=\s*(?:"false"|'false')/i.test(attrs)) {
      /* 显式 false 不是广告 */
    } else if (/(?:^|\s)sponsored(?:\s*=\s*(?:"true"|'true'))?(?=[\s>/]|$)/i.test(attrs)) return true;
    if (/data-faceplate-tracking-context\s*=/i.test(attrs) && /"promoted"\s*:\s*true/.test(attrs)) return true;
    if (/\bdata-before-content\s*=\s*(?:"advertisement"|'advertisement')/i.test(attrs)) return true;
    if (/\bdata-testid\s*=\s*(?:"ad-post"|'ad-post'|"promoted-post"|'promoted-post')/i.test(attrs)) return true;
    return false;
  }

  function isAdOpenTag(name, attrs) {
    if (AD_TAGS[name]) return true;
    if (name === "shreddit-async-loader") return bundlenameIsAd(attrs);
    if (name === "faceplate-tracker") return /\bnoun\s*=\s*(?:"ad(?:_post)?"|'ad(?:_post)?')/i.test(attrs);
    if (name === "iframe") return IFRAME_AD.test(attrs);
    if (SKIP_PROMO_TAGS[name]) return false;
    if (classToken(attrs, "promotedlink") || classToken(attrs, "ad-container") || classToken(attrs, "sponsorshipbox")) return true;
    if (/\bid\s*=\s*(?:"ad_1"|'ad_1')/i.test(attrs)) return true;
    if (markedPromoted(attrs)) return true;
    return false;
  }

  function isJsonScript(attrs) {
    return /\btype\s*=\s*(?:"application\/json"|'application\/json')/i.test(attrs);
  }

  function stripHtml(html) {
    let out = "";
    let i = 0;
    let changed = false;
    while (i < html.length) {
      const lt = html.indexOf("<", i);
      if (lt < 0) {
        out += html.slice(i);
        break;
      }
      out += html.slice(i, lt);
      const tag = readTag(html, lt);
      if (!tag) {
        out += "<";
        i = lt + 1;
        continue;
      }
      if (tag.kind !== "open") {
        out += html.slice(lt, tag.end);
        i = tag.end;
        continue;
      }
      if (tag.name === "script" || tag.name === "style") {
        const raw = endOfRawText(html, tag);
        if (tag.name === "script" && isJsonScript(tag.attrs)) {
          const cleaned = rewriteJson(html.slice(tag.end, raw.innerEnd));
          if (cleaned != null) {
            changed = true;
            out += html.slice(lt, tag.end) + cleaned + html.slice(raw.innerEnd, raw.end);
            i = raw.end;
            continue;
          }
        }
        out += html.slice(lt, raw.end);
        i = raw.end;
        continue;
      }
      if (isAdOpenTag(tag.name, tag.attrs)) {
        const end = elementEnd(html, tag);
        if (end == null) {
          out += html.slice(lt, tag.end);
          i = tag.end;
          continue;
        }
        changed = true;
        i = end;
        continue;
      }
      out += html.slice(lt, tag.end);
      i = tag.end;
    }
    return changed ? out : null;
  }

  function rewriteBody(body, contentType) {
    const text = asText(body);
    if (!text) return null;
    const type = String(contentType || "").toLowerCase();
    if (isSkippableType(type)) return null;
    const html = type.indexOf("html") !== -1 || type.indexOf("xml") !== -1 || (type.indexOf("json") === -1 && looksLikeHtml(text));
    if (!html && (type.indexOf("json") !== -1 || locateJson(text) != null)) return rewriteJson(text);
    if (html) return stripHtml(text);
    return null;
  }

  function handleResponse(request, response) {
    if (!response || response.body == null || response.body === "") return {};
    const next = rewriteBody(response.body, headerValue(response.headers, "content-type"));
    if (next == null) return {};
    return { body: next };
  }

  try {
    if (typeof $response === "undefined" || $response == null) finish({});
    else finish(handleResponse($request, $response));
  } catch (error) {
    console.log("[Reddit-BanAD] " + error);
    finish({});
  }
})();
