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
    "adPlaybackContext",
    "adBadge",
    "adBadgeRenderer"
  ]);

  const adRenderers = new Set([
    "adSlotRenderer",
    "adSlotMetadata",
    "adSlotAndLayoutRenderer",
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
    "actionCompanionAdRenderer",
    "searchPyvRenderer",
    "statementBannerRenderer",
    "bannerPromoRenderer",
    "videoMastheadAdV3Renderer",
    "primetimePromoRenderer",
    "topBannerImageTextIconButtonedLayoutViewModel",
    "videoAdPlaybackRenderer",
    "playerLegacyDesktopYpcTrailerRenderer"
  ]);

  function hasAdMarker(value) {
    if (!value || typeof value !== "object") return false;

    if (Array.isArray(value)) {
      return value.some(hasAdMarker);
    }

    for (const key of Object.keys(value)) {
      if (adFields.has(key) || adRenderers.has(key)) return true;
      if (hasAdMarker(value[key])) return true;
    }

    return false;
  }

  function clean(value) {
    if (Array.isArray(value)) {
      for (let i = value.length - 1; i >= 0; i--) {
        const item = value[i];

        // Remove the complete feed card when an ad renderer is nested
        // inside richItemRenderer, rather than leaving an empty card shell.
        if (
          item &&
          typeof item === "object" &&
          item.richItemRenderer &&
          hasAdMarker(item.richItemRenderer)
        ) {
          value.splice(i, 1);
          continue;
        }

        if (hasAdMarker(item) && Object.keys(item || {}).some(key => adRenderers.has(key))) {
          value.splice(i, 1);
          continue;
        }

        clean(item);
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

      // richItemRenderer is a single feed card. Remove only that card;
      // do not remove the surrounding itemSectionRenderer or feed section.
      if (
        key === "richItemRenderer" &&
        child &&
        typeof child === "object" &&
        hasAdMarker(child)
      ) {
        delete value[key];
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
