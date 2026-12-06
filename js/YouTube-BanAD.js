(() => {
  const body = $response && $response.body;
  if (!body) {
    $done({});
    return;
  }

  const adFields = new Set([
    "adPlacements",
    "playerAds",
    "adSlots",
    "adBreakHeartbeatParams",
    "adLayoutLoggingData",
    "adSignalsInfo",
    "adServingData",
    "adPlaybackContext"
  ]);

  const adRenderers = new Set([
    "adSlotRenderer",
    "adSlotMetadata",
    "adLayoutRenderer",
    "adBreakRenderer",
    "adBreakServiceRenderer",
    "adPlacementRenderer",
    "adVideoRenderer",
    "inFeedAdLayoutRenderer",
    "promotedVideoRenderer",
    "compactPromotedVideoRenderer",
    "promotedSparklesWebRenderer",
    "promotedSparklesTextSearchRenderer",
    "displayAdRenderer",
    "carouselAdRenderer",
    "companionSlotRenderer",
    "searchPyvRenderer",
    "statementBannerRenderer",
    "topBannerImageTextIconButtonedLayoutViewModel",
    "videoAdPlaybackRenderer",
    "playerLegacyDesktopYpcTrailerRenderer"
  ]);

  const wrappers = new Set(["richItemRenderer", "itemSectionRenderer"]);

  function isAdNode(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    return Object.keys(value).some(key => adRenderers.has(key));
  }

  function clean(value) {
    if (Array.isArray(value)) {
      for (let i = value.length - 1; i >= 0; i--) {
        if (isAdNode(value[i])) {
          value.splice(i, 1);
        } else {
          clean(value[i]);
        }
      }
      return;
    }

    if (!value || typeof value !== "object") return;

    for (const key of Object.keys(value)) {
      if (adFields.has(key) || adRenderers.has(key)) {
        delete value[key];
        continue;
      }

      const child = value[key];
      if (wrappers.has(key) && child && typeof child === "object") {
        if (isAdNode(child.content)) {
          delete value[key];
          continue;
        }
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