// YouTube 去广告。Surge http-request 与 http-response 共用本文件。
// JSON 与 Protobuf 都会删广告字段。首页和观看页（含 /youtubei/v1/get_watch
// 里播放器下方的推荐）的赞助卡片整条删除，正常视频（含 videoLockup）和播放器响应保留。
// 带 ack 的 initplayback 是加密 Onesie，里面的播放器响应无法在本地解密；
// 直接回空 200，让 App 改走 /youtubei/v1/player，再由本脚本去掉贴片字段。
(() => {
  const AD_KEYS = new Set([
    "adPlacements", "playerAds", "adSlots", "adSlotRenderer",
    "adSlotMetadata", "adSlotAndLayoutRenderer", "adLayoutRenderer",
    "adBreakRenderer", "adBreakServiceRenderer", "adPlacementRenderer",
    "adPlacementConfig", "adSignalsConfig", "adVideoRenderer",
    "inFeedAdLayoutRenderer", "promotedVideoRenderer",
    "compactPromotedVideoRenderer", "promotedSparklesWebRenderer",
    "promotedSparklesTextSearchRenderer", "displayAdRenderer",
    "carouselAdRenderer", "companionSlotRenderer",
    "actionCompanionAdRenderer", "searchPyvRenderer",
    "statementBannerRenderer", "bannerPromoRenderer",
    "videoMastheadAdV3Renderer", "primetimePromoRenderer",
    "videoAdPlaybackRenderer", "adBadgeRenderer",
    "adBreakHeartbeatParams", "adLayoutLoggingData",
    "adSignalsInfo", "adServingData", "adPlaybackContext",
    "adParams", "forceAdParameters", "playerAdParams",
    "pageadViewthroughconversion", "mealbarPromoRenderer",
    "adHoverTextButtonRenderer"
  ]);

  const CARD_KEYS = new Set([
    "richItemRenderer", "videoRenderer", "gridVideoRenderer",
    "compactVideoRenderer", "compactPromotedVideoRenderer",
    "lockupViewModel", "shortsLockupViewModel"
  ]);

  const AD_LABELS = new Set([
    "sponsored", "sponsored ad", "ad", "advertisement",
    "广告", "赞助商广告", "赞助内容", "赞助"
  ]);

  const AD_URL = /pagead|doubleclick\.net|googlesyndication\.com|googleadservices\.com|googleads\.g\.doubleclick|adservice\.google\.|\/api\/stats\/ads\b|\/api\/stats\/atr\b|pltype=adhost|\/pcs\/activeview/i;
  const MEDIA_URL = /googlevideo\.com\/(?:videoplayback|initplayback)/i;
  const FEED_MARKER_TEXT = [
    "pagead",
    "inline_injection_entrypoint_layout",
    "video_display_button_group_layout",
    "full_width_portrait_image_layout",
    "full_width_square_image_layout",
    "video_display_full_buttoned_layout"
  ];
  // sponsoredVideo, sponsoredDisplay. Wire type 2 (length-delimited).
  const AD_FIELD_NUMBERS = { 454362329: true, 491441836: true };
  let feedMarkers = null;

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

  function textToBytes(text) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text);
    const out = [];
    for (let i = 0; i < text.length; i++) {
      let code = text.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
        const next = text.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
          i++;
        }
      }
      if (code < 0x80) out.push(code);
      else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
    return new Uint8Array(out);
  }

  function bytesToText(bytes) {
    if (typeof TextDecoder !== "undefined") return new TextDecoder("utf-8").decode(bytes);
    let out = "";
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b < 0x80) out += String.fromCharCode(b);
      else if (b < 0xe0 && i + 1 < bytes.length) {
        out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[++i] & 0x3f));
      } else if (b < 0xf0 && i + 2 < bytes.length) {
        out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[++i] & 0x3f) << 6) | (bytes[++i] & 0x3f));
      } else if (i + 3 < bytes.length) {
        let code = ((b & 0x07) << 18) | ((bytes[++i] & 0x3f) << 12) | ((bytes[++i] & 0x3f) << 6) | (bytes[++i] & 0x3f);
        code -= 0x10000;
        out += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
      }
    }
    return out;
  }

  function toBytes(body) {
    if (body instanceof Uint8Array) return body;
    if (typeof ArrayBuffer !== "undefined" && body instanceof ArrayBuffer) return new Uint8Array(body);
    if (typeof body === "string") return textToBytes(body);
    return null;
  }

  function sameBytes(a, b) {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function concatBytes(chunks) {
    let length = 0;
    for (let i = 0; i < chunks.length; i++) length += chunks[i].length;
    const out = new Uint8Array(length);
    let pos = 0;
    for (let i = 0; i < chunks.length; i++) {
      out.set(chunks[i], pos);
      pos += chunks[i].length;
    }
    return out;
  }

  function readVarint(bytes, pos) {
    let value = 0;
    let shift = 0;
    while (pos < bytes.length && shift <= 49) {
      const byte = bytes[pos++];
      value += (byte & 0x7f) * Math.pow(2, shift);
      if ((byte & 0x80) === 0) return { value: value, pos: pos };
      shift += 7;
    }
    throw new Error("bad varint");
  }

  function writeVarint(value) {
    let v = Math.floor(value);
    if (v < 0 || v > 9007199254740991) throw new Error("bad varint value");
    const out = [];
    while (v >= 128) {
      out.push((v % 128) + 128);
      v = Math.floor(v / 128);
    }
    out.push(v);
    return new Uint8Array(out);
  }

  function varintValue(bytes) {
    return readVarint(bytes, 0).value;
  }

  function parseMessage(bytes) {
    const fields = [];
    let pos = 0;
    while (pos < bytes.length) {
      const tag = readVarint(bytes, pos);
      pos = tag.pos;
      const fieldNo = Math.floor(tag.value / 8);
      const wire = tag.value % 8;
      if (fieldNo <= 0) throw new Error("bad field");
      let data;
      if (wire === 0) {
        const start = pos;
        pos = readVarint(bytes, pos).pos;
        data = bytes.slice(start, pos);
      } else if (wire === 1) {
        if (pos + 8 > bytes.length) throw new Error("truncated 64");
        data = bytes.slice(pos, pos + 8);
        pos += 8;
      } else if (wire === 2) {
        const len = readVarint(bytes, pos);
        pos = len.pos;
        if (len.value < 0 || pos + len.value > bytes.length) throw new Error("truncated bytes");
        data = bytes.slice(pos, pos + len.value);
        pos += len.value;
      } else if (wire === 5) {
        if (pos + 4 > bytes.length) throw new Error("truncated 32");
        data = bytes.slice(pos, pos + 4);
        pos += 4;
      } else {
        throw new Error("unsupported wire " + wire);
      }
      fields.push({ fieldNo: fieldNo, wire: wire, data: data });
    }
    return fields;
  }

  function encodeMessage(fields) {
    const chunks = [];
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      chunks.push(writeVarint(field.fieldNo * 8 + field.wire));
      if (field.wire === 2) chunks.push(writeVarint(field.data.length));
      chunks.push(field.data);
    }
    return concatBytes(chunks);
  }

  function looksLikeText(bytes) {
    if (!bytes || bytes.length === 0) return true;
    let printable = 0;
    for (let i = 0; i < bytes.length; i++) {
      const c = bytes[i];
      if (c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127) || c >= 128) printable++;
      else return false;
    }
    return printable === bytes.length;
  }

  function isAdUrlBytes(bytes) {
    if (!bytes || bytes.length < 12 || bytes.length > 4096) return false;
    if (!looksLikeText(bytes)) return false;
    const text = bytesToText(bytes).replace(/^\s+|\s+$/g, "");
    if (!/^https?:\/\//i.test(text)) return false;
    if (MEDIA_URL.test(text)) return /[?&]oad(=|&|$)/i.test(text);
    return AD_URL.test(text);
  }

  function jsonPrefixLength(bytes) {
    let i = 0;
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;
    i = skipSpace(bytes, i);
    if (
      i + 4 <= bytes.length &&
      bytes[i] === 0x29 && bytes[i + 1] === 0x5d &&
      bytes[i + 2] === 0x7d && bytes[i + 3] === 0x27
    ) {
      i += 4;
      i = skipSpace(bytes, i);
    }
    if (i >= bytes.length || i > 8) return -1;
    if (bytes[i] !== 0x7b && bytes[i] !== 0x5b) return -1;
    return i;
  }

  function skipSpace(bytes, i) {
    while (i < bytes.length) {
      const c = bytes[i];
      if (c !== 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) break;
      i++;
    }
    return i;
  }

  function textValue(value) {
    if (typeof value === "string") return value.replace(/^\s+|\s+$/g, "").toLowerCase();
    if (!value || typeof value !== "object") return "";
    if (typeof value.simpleText === "string") return value.simpleText.replace(/^\s+|\s+$/g, "").toLowerCase();
    if (Array.isArray(value.runs)) {
      let text = "";
      for (let i = 0; i < value.runs.length; i++) text += (value.runs[i] && value.runs[i].text) || "";
      return text.replace(/^\s+|\s+$/g, "").toLowerCase();
    }
    return "";
  }

  function hasAdSignal(node, depth) {
    if (!node || typeof node !== "object" || depth > 40) return false;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) if (hasAdSignal(node[i], depth + 1)) return true;
      return false;
    }
    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (AD_KEYS.has(key)) return true;
      if (key === "label" || key === "badge" || key === "accessibilityData" || key === "sponsoredBadge") {
        const value = node[key];
        if (AD_LABELS.has(textValue(value))) return true;
        if (value && typeof value === "object" && hasAdSignal(value, depth + 1)) return true;
      } else if (hasAdSignal(node[key], depth + 1)) {
        return true;
      }
    }
    return false;
  }

  function hasCardRenderer(node, depth) {
    if (!node || typeof node !== "object" || depth > 40) return false;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) if (hasCardRenderer(node[i], depth + 1)) return true;
      return false;
    }
    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i++) {
      if (CARD_KEYS.has(keys[i])) return true;
      if (hasCardRenderer(node[keys[i]], depth + 1)) return true;
    }
    return false;
  }

  function isAdCard(node) {
    return !!node && typeof node === "object" && hasCardRenderer(node, 0) && hasAdSignal(node, 0);
  }

  function isAdShell(node) {
    if (!node || typeof node !== "object" || Array.isArray(node)) return false;
    const keys = Object.keys(node);
    if (!keys.length) return false;
    let ads = 0;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (AD_KEYS.has(key)) ads++;
      else if (key !== "trackingParams" && key !== "clickTrackingParams") return false;
    }
    return ads > 0;
  }

  function isAdEntry(node, depth) {
    if (!node || typeof node !== "object" || depth > 5) return false;
    if (Array.isArray(node)) return false;
    if (node.isAd === true) return true;
    if (node.adClientParams && node.adClientParams.isAd === true) return true;
    if (node.reelWatchEndpoint && isAdEntry(node.reelWatchEndpoint, depth + 1)) return true;
    if (node.command && isAdEntry(node.command, depth + 1)) return true;
    return false;
  }

  function cleanJson(node) {
    if (!node || typeof node !== "object") return false;
    if (Array.isArray(node)) {
      let changed = false;
      for (let i = node.length - 1; i >= 0; i--) {
        const item = node[i];
        if (isAdCard(item) || isAdShell(item) || isAdEntry(item, 0) || isJsonFeedAd(item)) {
          node.splice(i, 1);
          changed = true;
          continue;
        }
        if (cleanJson(item)) changed = true;
      }
      return changed;
    }
    let changed = false;
    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (AD_KEYS.has(key) || key === "sponsoredVideo" || key === "sponsoredDisplay" || isJsonFeedAd(node[key])) {
        delete node[key];
        changed = true;
        continue;
      }
      if (cleanJson(node[key])) changed = true;
    }
    return changed;
  }

  function jsonHasCleanVideo(node, depth) {
    if (!node || typeof node !== "object" || depth > 8) return false;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        if (jsonHasCleanVideo(node[i], depth + 1)) return true;
      }
      return false;
    }
    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if ((key === "videoLockup" || key === "videoRenderer" || key === "lockupViewModel" || key === "compactVideoRenderer") && !jsonContainsFeedMarker(node[key], 0)) {
        return true;
      }
      if (jsonHasCleanVideo(node[key], depth + 1)) return true;
    }
    return false;
  }

  function isJsonFeedAd(node) {
    if (!jsonContainsFeedMarker(node, 0) || jsonHasMixedFeedList(node, 0)) return false;
    if (jsonHasCleanVideo(node, 0)) return false;
    return true;
  }

  function textHasFeedMarker(value) {
    for (let i = 0; i < FEED_MARKER_TEXT.length; i++) {
      if (value.indexOf(FEED_MARKER_TEXT[i]) !== -1) return true;
    }
    return false;
  }

  function jsonContainsFeedMarker(node, depth) {
    if (node == null || depth > 12) return false;
    if (typeof node === "string") return textHasFeedMarker(node);
    if (typeof node !== "object") return false;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        if (jsonContainsFeedMarker(node[i], depth + 1)) return true;
      }
      return false;
    }
    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] === "sponsoredVideo" || keys[i] === "sponsoredDisplay") return true;
      if (jsonContainsFeedMarker(node[keys[i]], depth + 1)) return true;
    }
    return false;
  }

  function jsonHasMixedFeedList(node, depth) {
    if (!node || typeof node !== "object" || depth > 12) return false;
    if (Array.isArray(node)) {
      let marked = false;
      let clean = false;
      for (let i = 0; i < node.length; i++) {
        if (jsonContainsFeedMarker(node[i], 0)) marked = true;
        else clean = true;
      }
      if (marked && clean) return true;
      for (let i = 0; i < node.length; i++) {
        if (jsonHasMixedFeedList(node[i], depth + 1)) return true;
      }
      return false;
    }
    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i++) {
      if (jsonHasMixedFeedList(node[keys[i]], depth + 1)) return true;
    }
    return false;
  }

  function trackingUrlIsAd(bytes) {
    if (isAdUrlBytes(bytes)) return true;
    try {
      const fields = parseMessage(bytes);
      for (let i = 0; i < fields.length; i++) {
        if (fields[i].fieldNo === 1 && fields[i].wire === 2 && isAdUrlBytes(fields[i].data)) return true;
      }
    } catch (error) {
      return false;
    }
    return false;
  }

  function stripPlayback(bytes) {
    const fields = parseMessage(bytes);
    let changed = false;
    const out = [];
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      // 18 = pageadViewthroughconversion. 其它统计地址留给播放器。
      if (field.fieldNo === 18 || (field.wire === 2 && trackingUrlIsAd(field.data))) {
        changed = true;
        continue;
      }
      out.push(field);
    }
    return changed ? encodeMessage(out) : bytes;
  }

  function stripPlayer(bytes) {
    const fields = parseMessage(bytes);
    let changed = false;
    const out = [];
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      // 7 = adPlacements，68 = adSlots。2/9/10 以及未列出的流媒体字段保留。
      if ((field.fieldNo === 7 || field.fieldNo === 68) && field.wire === 2) {
        changed = true;
        continue;
      }
      if (field.fieldNo === 9 && field.wire === 2) {
        try {
          const next = stripPlayback(field.data);
          if (!sameBytes(next, field.data)) {
            changed = true;
            out.push({ fieldNo: 9, wire: 2, data: next });
            continue;
          }
        } catch (error) {}
      }
      out.push(field);
    }
    return changed ? encodeMessage(out) : bytes;
  }

  function contentHasPlayer(bytes) {
    try {
      const fields = parseMessage(bytes);
      for (let i = 0; i < fields.length; i++) {
        if (fields[i].fieldNo === 2 && fields[i].wire === 2) return true;
      }
    } catch (error) {}
    return false;
  }

  // 非播放器字段里的赞助卡整段删掉。stripFeed 返回 null 表示这一段本身就是广告。
  function stripFeedValue(bytes) {
    if (!bytes || !containsFeedMarker(bytes)) return bytes;
    return stripFeed(bytes);
  }

  function stripWatchContent(bytes) {
    const fields = parseMessage(bytes);
    let changed = false;
    const out = [];
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      // field 2 是播放器。里面的 pagead 只属于贴片统计，不能按信息流卡片整段删掉。
      if (field.fieldNo === 2 && field.wire === 2) {
        try {
          const next = stripPlayer(field.data);
          if (!sameBytes(next, field.data)) {
            changed = true;
            out.push({ fieldNo: 2, wire: 2, data: next });
            continue;
          }
        } catch (error) {}
        out.push(field);
        continue;
      }
      if (field.wire === 2 && containsFeedMarker(field.data)) {
        const next = stripFeedValue(field.data);
        if (!next) {
          changed = true;
          continue;
        }
        if (!sameBytes(next, field.data)) {
          changed = true;
          out.push({ fieldNo: field.fieldNo, wire: 2, data: next });
          continue;
        }
      }
      out.push(field);
    }
    return changed ? encodeMessage(out) : bytes;
  }

  function stripWatch(bytes) {
    const fields = parseMessage(bytes);
    let changed = false;
    const out = [];
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      // 没有播放器的 contents 整段按信息流处理，避免推荐区赞助卡被留在 get_watch 里。
      if (field.wire === 2 && containsFeedMarker(field.data) && !contentHasPlayer(field.data)) {
        const next = stripFeedValue(field.data);
        if (!next) {
          changed = true;
          continue;
        }
        if (!sameBytes(next, field.data)) {
          changed = true;
          out.push({ fieldNo: field.fieldNo, wire: 2, data: next });
          continue;
        }
      }
      // get_watch: field 1 contents -> field 2 player，其余字段是观看页下方的推荐。
      if (field.fieldNo === 1 && field.wire === 2) {
        try {
          const next = stripWatchContent(field.data);
          if (!sameBytes(next, field.data)) {
            changed = true;
            out.push({ fieldNo: 1, wire: 2, data: next });
            continue;
          }
        } catch (error) {}
      }
      out.push(field);
    }
    return changed ? encodeMessage(out) : bytes;
  }

  function adParamsTrue(bytes) {
    if (!bytes || bytes.length === 0 || bytes.length > 64) return false;
    try {
      const fields = parseMessage(bytes);
      for (let i = 0; i < fields.length; i++) {
        if (fields[i].fieldNo === 1 && fields[i].wire === 0 && varintValue(fields[i].data) === 1) return true;
      }
    } catch (error) {
      return false;
    }
    return false;
  }

  function walkForAd(bytes, depth) {
    if (depth > 5) return false;
    let fields;
    try {
      fields = parseMessage(bytes);
    } catch (error) {
      return false;
    }
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      if (field.wire !== 2) continue;
      if (field.fieldNo === 16 && adParamsTrue(field.data)) return true;
      if ((field.fieldNo === 1 || field.fieldNo === 139608561) && walkForAd(field.data, depth + 1)) return true;
    }
    return false;
  }

  function stripShorts(bytes) {
    const fields = parseMessage(bytes);
    let changed = false;
    const out = [];
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      if (field.fieldNo === 2 && field.wire === 2 && walkForAd(field.data, 0)) {
        changed = true;
        continue;
      }
      out.push(field);
    }
    return changed ? encodeMessage(out) : bytes;
  }

  function indexOfBytes(hay, needle) {
    if (!hay || !needle || hay.length < needle.length) return -1;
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

  function feedMarkerList() {
    if (feedMarkers) return feedMarkers;
    const list = [];
    for (let i = 0; i < FEED_MARKER_TEXT.length; i++) list.push(textToBytes(FEED_MARKER_TEXT[i]));
    const ids = [454362329, 491441836];
    for (let i = 0; i < ids.length; i++) list.push(writeVarint(ids[i] * 8 + 2));
    feedMarkers = list;
    return list;
  }

  function containsFeedMarker(bytes) {
    if (!bytes || !bytes.length) return false;
    const markers = feedMarkerList();
    for (let i = 0; i < markers.length; i++) {
      if (indexOfBytes(bytes, markers[i]) !== -1) return true;
    }
    return false;
  }

  function fieldIsAd(field) {
    if (AD_FIELD_NUMBERS[field.fieldNo]) return true;
    return field.wire === 2 && containsFeedMarker(field.data);
  }

  function isStructural(bytes) {
    return !!bytes && bytes.length > 0 && !looksLikeText(bytes) && !containsFeedMarker(bytes);
  }

  // 赞助卡片整段删除。该层只有一张赞助卡、没有正常视频做邻居时也要删掉，
  // 但外层的页面、视频列表和 videoLockup 要留下来。
  // 返回 null 表示这一整段就是广告，由上层丢掉。
  function stripFeed(bytes) {
    if (!bytes || !bytes.length || !containsFeedMarker(bytes)) return bytes;
    let fields;
    try {
      fields = parseMessage(bytes);
    } catch (error) {
      return null;
    }

    const groups = new Map();
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      if (field.wire !== 2 && !AD_FIELD_NUMBERS[field.fieldNo]) continue;
      let group = groups.get(field.fieldNo);
      if (!group) {
        group = [];
        groups.set(field.fieldNo, group);
      }
      group.push(field);
    }

    const drop = new Set();
    const replace = new Map();
    groups.forEach(function (group) {
      const marked = [];
      const clean = [];
      for (let i = 0; i < group.length; i++) {
        if (fieldIsAd(group[i])) marked.push(group[i]);
        else clean.push(group[i]);
      }
      if (!marked.length) return;
      let cleanMessage = false;
      for (let i = 0; i < clean.length; i++) {
        if (clean[i].wire === 2 && isStructural(clean[i].data)) {
          cleanMessage = true;
          break;
        }
      }
      // 纯文本邻居是卡片自己的标题，不能只抠掉 pagead 留下标题。
      if (clean.length && !cleanMessage) return;
      for (let i = 0; i < marked.length; i++) {
        const field = marked[i];
        if (AD_FIELD_NUMBERS[field.fieldNo]) {
          drop.add(field);
          continue;
        }
        const inner = stripFeed(field.data);
        if (!inner || sameBytes(inner, field.data)) drop.add(field);
        else replace.set(field, inner);
      }
    });

    let structural = false;
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      if (drop.has(field)) continue;
      const data = replace.has(field) ? replace.get(field) : field.data;
      if (field.wire === 2 && isStructural(data)) {
        structural = true;
        break;
      }
    }
    // 没有正常的嵌套消息可留，这一段就是赞助卡（标题加广告字段）。
    if (!structural) return null;
    if (drop.size === 0 && replace.size === 0) return null;

    const out = [];
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      if (drop.has(field)) continue;
      if (replace.has(field)) out.push({ fieldNo: field.fieldNo, wire: 2, data: replace.get(field) });
      else out.push(field);
    }
    return out.length ? encodeMessage(out) : null;
  }

  function applyFeed(bytes) {
    const next = stripFeed(bytes);
    if (!next) return bytes;
    return next;
  }

  function stripAdUrls(bytes, depth) {
    if (depth > 16 || !bytes || bytes.length === 0 || looksLikeText(bytes)) return bytes;
    let fields;
    try {
      fields = parseMessage(bytes);
    } catch (error) {
      return bytes;
    }
    let changed = false;
    const out = [];
    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      if (field.wire === 2 && isAdUrlBytes(field.data)) {
        changed = true;
        continue;
      }
      if (field.wire === 2 && field.data.length > 0 && !looksLikeText(field.data)) {
        const child = stripAdUrls(field.data, depth + 1);
        if (!sameBytes(child, field.data)) {
          changed = true;
          out.push({ fieldNo: field.fieldNo, wire: 2, data: child });
          continue;
        }
      }
      out.push(field);
    }
    return changed ? encodeMessage(out) : bytes;
  }

  function splitGrpc(bytes) {
    if (!bytes || bytes.length < 5 || bytes[0] !== 0) return null;
    const len = bytes[1] * 16777216 + bytes[2] * 65536 + bytes[3] * 256 + bytes[4];
    if (len !== bytes.length - 5) return null;
    return { prefix: bytes.slice(0, 5), payload: bytes.slice(5) };
  }

  function protoKind(url) {
    if (/\/youtubei\/v1\/player(?:\?|$)/.test(url)) return "player";
    if (/\/youtubei\/v1\/get_watch(?:\?|$)/.test(url)) return "watch";
    if (/\/youtubei\/v1\/reel\/reel_(?:watch_sequence|item_watch)(?:\?|$)/.test(url)) return "shorts";
    if (/\/youtubei\/v1\/(?:browse|next|search)(?:\?|$)/.test(url)) return "feed";
    return "generic";
  }

  function stripKind(kind, bytes) {
    if (kind === "player") return stripPlayer(bytes);
    if (kind === "watch") return stripWatch(bytes);
    if (kind === "shorts") return stripShorts(bytes);
    if (kind === "feed") return applyFeed(bytes);
    return stripAdUrls(bytes, 0);
  }

  function transformProtobuf(bytes, url) {
    const kind = protoKind(url);
    try {
      const next = stripKind(kind, bytes);
      if (!sameBytes(next, bytes)) return next;
    } catch (error) {}
    const grpc = splitGrpc(bytes);
    if (!grpc) return bytes;
    try {
      const inner = stripKind(kind, grpc.payload);
      if (sameBytes(inner, grpc.payload)) return bytes;
      const length = writeFixed32(inner.length);
      return concatBytes([new Uint8Array([0]), length, inner]);
    } catch (error) {
      return bytes;
    }
  }

  function writeFixed32(value) {
    return new Uint8Array([
      (value >>> 24) & 0xff,
      (value >>> 16) & 0xff,
      (value >>> 8) & 0xff,
      value & 0xff
    ]);
  }

  function rewriteBytes(bytes, url, contentType) {
    const proto = /protobuf|grpc|octet-stream/i.test(contentType);
    const json = /json/i.test(contentType);
    if (!proto) {
      const start = jsonPrefixLength(bytes);
      if (start >= 0) {
        try {
          const value = JSON.parse(bytesToText(bytes.slice(start)));
          if (!cleanJson(value)) return null;
          return concatBytes([bytes.slice(0, start), textToBytes(JSON.stringify(value))]);
        } catch (error) {
          if (json) return null;
        }
      } else if (json) {
        return null;
      }
    }
    const next = transformProtobuf(bytes, url);
    if (!next || sameBytes(next, bytes)) return null;
    return next;
  }

  function emptyText() {
    return {
      response: {
        status: 200,
        headers: { "Content-Type": "text/plain" },
        body: ""
      }
    };
  }

  function handleRequest() {
    const url = ($request && $request.url) || "";
    // Onesie（ack）把播放器响应加密放在 initplayback 里，本地去不掉贴片。
    // 空 200 会让 App 立刻改请求 /youtubei/v1/player，而不是一直等到超时。
    // oad 是广告片自己的 initplayback。普通 videoplayback 和没有这两个参数的 initplayback 原样放行。
    if (/^https?:\/\/[^/]*googlevideo\.com\/initplayback\?/.test(url) && /[?&]ack=|[?&]oad=/.test(url)) {
      return emptyText();
    }
    // 不改播放请求正文。请求体可能带完整性校验，改写会导致正片加载失败。
    if (!/\/youtubei\/v1\/player\/ad_break(?:\?|$)/.test(url)) return {};
    const type = headerValue($request && $request.headers, "content-type");
    const accept = headerValue($request && $request.headers, "accept");
    if (/json/i.test(type) || /json/i.test(accept)) {
      return {
        response: {
          status: 200,
          headers: { "Content-Type": "application/json; charset=utf-8" },
          body: "{}"
        }
      };
    }
    return {
      response: {
        status: 200,
        headers: { "Content-Type": "application/x-protobuf" },
        body: ""
      }
    };
  }

  function handleResponse() {
    const body = $response && $response.body;
    if (body == null || body === "") return {};
    const bytes = toBytes(body);
    if (!bytes || bytes.length === 0) return {};
    const url = ($request && $request.url) || "";
    const contentType = headerValue($response.headers, "content-type");
    const next = rewriteBytes(bytes, url, contentType);
    if (!next) return {};
    if ($script && $script.binaryBodyMode) return { body: next };
    return { body: bytesToText(next) };
  }

  try {
    if (typeof $response === "undefined" || $response == null) finish(handleRequest());
    else finish(handleResponse());
  } catch (error) {
    console.log("[YouTube-BanAD] " + error);
    finish({});
  }
})();
