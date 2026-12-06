let body = $response.body;
const adKeys = ["adPlacements", "playerAds", "adSlots", "adBreakHeartbeatParams", "adLayoutLoggingData"];
const adRenderers = [
  "adSlotRenderer",
  "adLayoutRenderer",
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
  "videoAdPlaybackRenderer"
];

function isAdItem(item) {
  if (!item || typeof item !== "object") return false;
  return Object.keys(item).some(k => adRenderers.includes(k) || /[Aa]d(Slot|Layout|Renderer)|[Pp]romoted/.test(k));
}

function clean(node) {
  if (Array.isArray(node)) {
    for (let i = node.length - 1; i >= 0; i--) {
      const item = node[i];
      if (isAdItem(item)) {
        console.log("removed: " + Object.keys(item).join(","));
        node.splice(i, 1);
        continue;
      }
      if (item && typeof item === "object") {
        for (const w of ["richItemRenderer", "itemSectionRenderer"]) {
          if (item[w] && isAdItem(item[w].content)) {
            console.log("removed wrapper: " + w);
            node.splice(i, 1);
            break;
          }
        }
        if (!node[i]) continue;
      }
      clean(item);
    }
  } else if (node && typeof node === "object") {
    adKeys.forEach(k => delete node[k]);
    for (const k in node) {
      clean(node[k]);
    }
  }
  return node;
}

try {
  let obj = JSON.parse(body);
  clean(obj);
  $done({ body: JSON.stringify(obj) });
} catch (e) {
  console.log("error: " + e);
  $done({});
}
