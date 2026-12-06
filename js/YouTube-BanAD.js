let body = $response.body;
const adKeys = ["adPlacements", "playerAds", "adSlots", "adBreakHeartbeatParams"];
const adRenderers = [
  "adSlotRenderer",
  "promotedVideoRenderer",
  "promotedSparklesWebRenderer",
  "promotedSparklesTextSearchRenderer",
  "displayAdRenderer",
  "searchPyvRenderer",
  "statementBannerRenderer"
];

function isAdItem(item) {
  if (!item || typeof item !== "object") return false;
  return Object.keys(item).some(k => adRenderers.includes(k));
}

function clean(node) {
  if (Array.isArray(node)) {
    for (let i = node.length - 1; i >= 0; i--) {
      const item = node[i];
      if (isAdItem(item)) {
        node.splice(i, 1);
        continue;
      }
      if (item && typeof item === "object" && item.richItemRenderer && isAdItem(item.richItemRenderer.content)) {
        node.splice(i, 1);
        continue;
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
  $done({});
}
