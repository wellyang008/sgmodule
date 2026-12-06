let body = $response.body;
try {
  let obj = JSON.parse(body);
  const adKeys = ["adPlacements", "playerAds", "adSlots", "adBreakHeartbeatParams"];
  adKeys.forEach(k => delete obj[k]);
  if (obj.playerResponse) {
    adKeys.forEach(k => delete obj.playerResponse[k]);
  }
  $done({ body: JSON.stringify(obj) });
} catch (e) {
  $done({});
}
