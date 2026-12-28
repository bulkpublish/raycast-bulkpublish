import assert from "node:assert/strict";
import { test } from "node:test";
import {
  apiErrorMessage,
  buildPostBody,
  type Channel,
  countsFor,
  firstLine,
  limitFor,
  parseChannel,
  parsePost,
  planTargets,
  platformLabel,
  platformLength,
  mediaProblemFor,
} from "../src/lib/core.ts";

const channel = (over: Partial<Record<string, unknown>> = {}) =>
  parseChannel({ id: 1, platform: "x", accountName: "Acme", isActive: true, tokenStatus: "valid", ...over }) as Channel;

test("parseChannel reads the fields the API returns", () => {
  const c = channel({ profileImage: "https://example.com/a.png" });
  assert.equal(c.name, "Acme");
  assert.equal(c.usable, true);
  assert.equal(c.profileImage, "https://example.com/a.png");
  assert.equal(parseChannel({ id: "x" }), null);
});

test("parseChannel explains why a channel can't be used", () => {
  assert.equal(channel({ needsReconnect: true }).problem, "Needs reconnecting");
  assert.equal(channel({ isActive: false }).problem, "Turned off in BulkPublish");
  assert.equal(channel({ platformAvailable: false, platformMessage: "Paused" }).problem, "Paused");
  assert.equal(channel({ tokenStatus: "expiring_soon", autoRenews: false }).warning, "Connection expires soon");
  assert.equal(channel({ tokenStatus: "expiring_soon", autoRenews: true }).warning, undefined);
});

test("parsePost maps destinations and media", () => {
  const p = parsePost({
    id: 7,
    content: "Hello",
    status: "partial",
    approvalStatus: "none",
    scheduledAt: null,
    publishedAt: "2026-11-01T10:00:00Z",
    postPlatforms: [
      { id: 1, channelId: 3, platform: "x", status: "published", platformUrl: "https://x.com/a/1" },
      { id: 2, channelId: 4, platform: "linkedin", status: "failed", errorMessage: "Token expired" },
    ],
    mediaFiles: [{ id: 9, fileName: "a.png", mimeType: "image/png", previewUrl: "https://cdn/a.webp" }],
    labels: [{ id: 2, name: "Launch", color: "#ff0000" }],
  });
  assert.ok(p);
  assert.equal(p.destinations[0].url, "https://x.com/a/1");
  assert.equal(p.destinations[1].error, "Token expired");
  assert.equal(p.media[0].previewUrl, "https://cdn/a.webp");
  assert.equal(p.labels[0].name, "Launch");
});

test("planTargets skips channels that need media", () => {
  const x = channel();
  const tiktok = channel({ id: 2, platform: "tiktok", accountName: "Clips" });
  const broken = channel({ id: 3, needsReconnect: true });
  const r = planTargets([x, tiktok, broken], [1, 2, 3], null);
  assert.deepEqual(
    r.targets.map((t) => t.id),
    [1],
  );
  assert.deepEqual(
    r.skipped.map((s) => s.reason),
    ["needs an image or a video", "needs reconnecting"],
  );
  assert.equal(planTargets([tiktok], [2], "video").targets.length, 1);
  assert.equal(planTargets([tiktok], [2], "image").targets.length, 1);
  assert.deepEqual(buildPostBody([tiktok], "Hi", [11], "image").postTypeOverrides, { tiktok: "photo_slideshow" });
  assert.deepEqual(buildPostBody([tiktok], "Hi", [11, 12], "image").postTypeOverrides, { tiktok: "photo_slideshow" });
});

test("buildPostBody schedules and sets post types for media", () => {
  const ig = channel({ id: 5, platform: "instagram" });
  const body = buildPostBody([ig], "Hi", [11], "video", { scheduledAt: "2026-12-01T09:00:00.000Z", timezone: "UTC" });
  assert.equal(body.status, "scheduled");
  assert.deepEqual(body.channels, [{ channelId: 5, platform: "instagram" }]);
  assert.deepEqual(body.mediaFiles, [11]);
  assert.deepEqual(body.postTypeOverrides, { instagram: "reel" });
  const draft = buildPostBody([ig], "Hi", [], null);
  assert.equal(draft.status, "draft");
  assert.equal("mediaFiles" in draft, false);
});

test("X counts links as 23 characters", () => {
  const text = "Read https://www.bulkpublish.com/blog/a-very-long-article-slug-that-goes-on";
  assert.equal(platformLength(text, "x"), 5 + 23);
  const [x] = countsFor("a".repeat(281), ["x"]);
  assert.equal(x.over, true);
});

test("a paid X subscription raises the X limit to 25,000, unless a standard X account is also chosen", () => {
  const premium = channel({ id: 1, metadata: { xSubscription: "premium_plus" } });
  const basic = channel({ id: 2, metadata: { xSubscription: "Basic" } });
  const standard = channel({ id: 3, metadata: { xSubscription: "None" } });
  const old = channel({ id: 4 });
  assert.equal(premium.longPosts, true);
  assert.equal(standard.longPosts, undefined);
  assert.equal(channel({ platform: "bluesky", metadata: { xSubscription: "Premium" } }).longPosts, undefined);
  const long = "a".repeat(1000);
  assert.deepEqual(
    countsFor(long, [premium, basic]).map((c) => [c.limit, c.over]),
    [[25000, false]],
  );
  assert.equal(countsFor(long, [premium, standard])[0].limit, 280);
  assert.equal(countsFor(long, [premium, old])[0].over, true);
});

test("firstLine skips blank lines and truncates", () => {
  assert.equal(firstLine("\n\n  Hello world  \nmore"), "Hello world");
  assert.equal(firstLine("word ".repeat(40), 20).endsWith("…"), true);
});

test("apiErrorMessage gives an actionable sentence", () => {
  assert.match(apiErrorMessage(401, null), /API key/);
  assert.match(apiErrorMessage(403, { error: { code: "APPROVAL_REQUIRED", message: "x" } }), /approval/);
  assert.equal(apiErrorMessage(400, { error: { message: "Bad date", code: "VALIDATION" } }), "Bad date");
  assert.match(apiErrorMessage(503, null), /trouble/);
});

test("planTargets skips channels that can't take the attachments", () => {
  const ch = (id: number, platform: string) => channel({ id, platform, accountName: platform });
  const all = ["x", "instagram", "threads", "gmb", "snapchat", "linkedin", "pinterest", "facebook"].map((p, i) =>
    ch(i + 1, p),
  );
  const ids = all.map((c) => c.id);
  const reasons = (media: "image" | "video" | null, count: number) =>
    Object.fromEntries(planTargets(all, ids, media, count).skipped.map((s) => [s.channel.platform, s.reason]));

  assert.deepEqual(reasons("image", 1), {});
  assert.deepEqual(reasons("image", 2), { gmb: "takes one image per post", snapchat: "takes one image per post" });
  assert.deepEqual(reasons("image", 6), {
    gmb: "takes one image per post",
    snapchat: "takes one image per post",
    pinterest: "takes up to 5 images per post",
  });
  assert.equal(reasons("image", 11).instagram, undefined);
  assert.equal(reasons("image", 21).instagram, "takes up to 20 images per post");
  assert.equal(reasons("image", 21).x, "takes up to 20 images per post");
  assert.deepEqual(reasons("video", 1), { gmb: "can't take a video" });
});

test("a Dribbble shot needs an image", () => {
  assert.equal(mediaProblemFor("dribbble", "image", 1), null);
  assert.equal(mediaProblemFor("dribbble", null, 0), "needs an image");
  assert.notEqual(mediaProblemFor("dribbble", "video", 1), null);
});

test("an article destination takes images but not a video", () => {
  for (const platform of ["shopify", "webflow"]) {
    assert.equal(mediaProblemFor(platform, "image", 3), null);
    assert.equal(mediaProblemFor(platform, null, 0), null);
    assert.equal(mediaProblemFor(platform, "video", 1), "can't take a video");
  }
});

test("only WordPress takes a video among the blogs, and Lemmy is not skipped for extra images", () => {
  assert.equal(mediaProblemFor("wordpress", "video", 1), null);
  for (const platform of ["wpcom", "ghost", "devto", "blogger", "lemmy", "website"]) {
    assert.equal(mediaProblemFor(platform, null, 0), null);
    assert.equal(mediaProblemFor(platform, "image", 3), null);
    assert.equal(mediaProblemFor(platform, "video", 1), "can't take a video");
  }
  assert.equal(platformLabel("wpcom"), "WordPress.com");
  assert.equal(limitFor("devto", []), 100000);
  assert.equal(limitFor("lemmy", []), 10000);
  assert.equal(limitFor("website", []), 100000);
});

test("buildPostBody asks for the post type the attachments need", () => {
  const ch = (id: number, platform: string) => channel({ id, platform });
  const targets = ["instagram", "threads", "pinterest", "linkedin", "x"].map((p, i) => ch(i + 1, p));
  assert.deepEqual(buildPostBody(targets, "", [1], "image", undefined).postTypeOverrides, { threads: "image" });
  assert.deepEqual(buildPostBody(targets, "", [1, 2, 3], "image", undefined).postTypeOverrides, {
    instagram: "carousel",
    threads: "carousel",
    pinterest: "carousel",
    linkedin: "multi_image",
  });
  assert.deepEqual(buildPostBody(targets, "", [1], "video", undefined).postTypeOverrides, {
    instagram: "reel",
    threads: "video",
    pinterest: "video_pin",
  });
  assert.equal("postTypeOverrides" in buildPostBody(targets, "Hi", [], null), false);
});

test("Telegram: Markdown marks and link addresses never make a caption too long", () => {
  assert.ok(platformLength("[site](https://example.com/" + "a".repeat(4200) + ")", "telegram") <= 4096);
  assert.equal(platformLength("a".repeat(4097), "telegram"), 4097);
});

test("an address without https://, a mention tag and a code block count as BulkPublish counts them", () => {
  assert.equal(platformLength("a".repeat(250) + " www.example.com/" + "b".repeat(60), "x"), 274);
  assert.ok(platformLength("a".repeat(270) + " @[Acme](facebook:page:1234567890)", "x") <= 280);
  assert.ok(platformLength("w".repeat(4085) + "\n```javascript\nab\n```", "telegram") <= 4096);
});
