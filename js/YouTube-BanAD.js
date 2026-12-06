(() => {
  const body = $response && $response.body;
  if (!body) return $done({});

  const adKeys = new Set([
    "adPlacements", "playerAds", "adSlots", "adSlotRenderer",
    "adSlotMetadata", "adSlotAndLayoutRenderer", "adLayoutRenderer",
    "adBreakRenderer", "adBreakServiceRenderer", "adPlacementRenderer",
    "adVideoRenderer", "inFeedAdLayoutRenderer", "promotedVideoRenderer",
    "compactPromotedVideoRenderer", "promotedSparklesWebRenderer",
    "promotedSparklesTextSearchRenderer", "displayAdRenderer",
    "carouselAdRenderer", "companionSlotRenderer",
    "actionCompanionAdRenderer", "searchPyvRenderer",
    "statementBannerRenderer", "bannerPromoRenderer",
    "videoMastheadAdV3Renderer", "primetimePromoRenderer",
    "videoAdPlaybackRenderer", "adBadgeRenderer",
    "adBreakHeartbeatParams", "adLayoutLoggingData",
    "adSignalsInfo", "adServingData", "adPlaybackContext"
  ]);

  const cardKeys = new Set([
    "richItemRenderer", "videoRenderer", "gridVideoRenderer",
    "compactVideoRenderer", "compactPromotedVideoRenderer",
    "lockupViewModel", "shortsLockupViewModel"
  ]);

  const adLabels = new Set([
    "sponsored", "sponsored ad", "ad", "advertisement",
    "广告", "赞助商广告", "赞助内容", "赞助"
  ]);

  function textValue(v) {
    if (typeof v === "string") return v.trim().toLowerCase();
    if (!v || typeof v !== "object") return "";
    if (typeof v.simpleText === "string") return v.simpleText.trim().toLowerCase();
    if (Array.isArray(v.runs)) return v.runs.map(x => x && x.text || "").join("").trim().toLowerCase();
    return "";
  }

  function hasAdSignal(node, depth) {
    if (!node || typeof node !== "object" || depth > 18) return false;
    if (Array.isArray(node)) return node.some(x => hasAdSignal(x, depth + 1));

    for (const key of Object.keys(node)) {
      if (adKeys.has(key)) return true;

      // YouTube may label a normal-looking video card as Sponsored.
      if (
        key === "label" || key === "badge" ||
        key === "accessibilityData" || key === "sponsoredBadge"
      ) {
        const value = node[key];
        const direct = textValue(value);
        if (adLabels.has(direct)) return true;
        if (value && typeof value === "object" && hasAdSignal(value, depth + 1)) return true;
      }

      if (hasAdSignal(node[key], depth + 1)) return true;
    }
    return false;
  }

  function hasCardRenderer(node, depth) {
    if (!node || typeof node !== "object" || depth > 18) return false;
    if (Array.isArray(node)) return node.some(x => hasCardRenderer(x, depth + 1));
    for (const key of Object.keys(node)) {
      if (cardKeys.has(key)) return true;
      if (hasCardRenderer(node[key], depth + 1)) return true;
    }
    return false;
  }

  function isAdCard(node) {
    return hasCardRenderer(node, 0) && hasAdSignal(node, 0);
  }

  function clean(node) {
    if (!node || typeof node !== "object") return;

    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) {
        if (isAdCard(node[i])) {
          node.splice(i, 1);
        } else {
          clean(node[i]);
        }
      }
      return;
    }

    for (const key of Object.keys(node)) {
      if (adKeys.has(key)) {
        delete node[key];
        continue;
      }

      const child = node[key];
      if (key === "richItemRenderer" && isAdCard({ richItemRenderer: child })) {
        delete node[key];
        continue;
      }
      clean(child);
    }
  }

  try {
    const data = JSON.parse(body);
    clean(data);
    $done({ body: JSON.stringify(data) });
  } catch (error) {
    console.log("[YouTube-BanAD] JSON parse failed: " + error);
    $done({});
  }
})();
