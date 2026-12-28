// Pure helpers: no Raycast APIs and no network, so they are easy to reason about and test.

export const API_BASE = "https://app.bulkpublish.com";
export const APP_URL = "https://app.bulkpublish.com";
export const WEBSITE_URL = "https://www.bulkpublish.com";
export const API_KEYS_URL = `${APP_URL}/developer`;

export type PostStatus = "draft" | "scheduled" | "publishing" | "published" | "processing" | "failed" | "partial";
export type DestinationStatus = "pending" | "publishing" | "published" | "failed" | "processing" | "unconfirmed";
export type ApprovalStatus = "none" | "pending" | "approved" | "rejected";

export interface Channel {
  id: number;
  platform: string;
  name: string;
  profileImage: string | null;
  tokenStatus: string | null;
  usable: boolean;
  /** Why the channel can't be posted to right now, in words for the user. */
  problem?: string;
  /** Something the user should know about, though the channel still works. */
  warning?: string;
  /** X only: the account has a paid X subscription, so it can post up to 25,000 characters. */
  longPosts?: boolean;
}

export interface Destination {
  id: number;
  channelId: number;
  platform: string;
  status: DestinationStatus | string;
  url: string | null;
  error: string | null;
}

export interface MediaFile {
  id: number;
  fileName: string;
  mimeType: string;
  previewUrl: string | null;
  originalUrl: string | null;
}

export interface Label {
  id: number;
  name: string;
  color: string;
}

export interface Post {
  id: number;
  content: string;
  status: PostStatus | string;
  approvalStatus: ApprovalStatus | string;
  scheduledAt: string | null;
  publishedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  timezone: string | null;
  destinations: Destination[];
  media: MediaFile[];
  labels: Label[];
  rejectionReason: string | null;
}

export type MediaKind = "image" | "video" | null;

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

// ── Parsing API responses ──

export function parseChannel(raw: unknown): Channel | null {
  if (!isRecord(raw)) return null;
  const id = Number(raw.id);
  if (!Number.isInteger(id) || typeof raw.platform !== "string") return null;
  const name = str(raw.accountName) ?? str(raw.name) ?? `#${id}`;
  let problem: string | undefined;
  if (raw.isActive === false) problem = "Turned off in BulkPublish";
  else if (raw.needsReconnect === true || raw.tokenStatus === "expired") problem = "Needs reconnecting";
  else if (raw.platformAvailable === false) problem = str(raw.platformMessage) ?? "Can't be posted to right now";
  let warning: string | undefined;
  if (!problem && raw.tokenStatus === "expiring_soon" && raw.autoRenews === false) warning = "Connection expires soon";
  const longPosts = raw.platform === "x" && xLongPostsAllowed(raw.metadata);
  return {
    id,
    platform: raw.platform,
    name,
    profileImage: str(raw.profileImage),
    tokenStatus: str(raw.tokenStatus),
    usable: !problem,
    problem,
    warning,
    ...(longPosts ? { longPosts } : {}),
  };
}

export function parsePost(raw: unknown): Post | null {
  if (!isRecord(raw)) return null;
  const id = Number(raw.id);
  if (!Number.isInteger(id)) return null;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isRecord) : []);
  return {
    id,
    content: typeof raw.content === "string" ? raw.content : "",
    status: str(raw.status) ?? "unknown",
    approvalStatus: str(raw.approvalStatus) ?? "none",
    scheduledAt: str(raw.scheduledAt),
    publishedAt: str(raw.publishedAt),
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
    timezone: str(raw.timezone),
    rejectionReason: str(raw.rejectionReason),
    destinations: list(raw.postPlatforms).map((d) => ({
      id: Number(d.id),
      channelId: Number(d.channelId),
      platform: String(d.platform ?? ""),
      status: String(d.status ?? ""),
      url: str(d.platformUrl),
      error: str(d.errorMessage),
    })),
    media: list(raw.mediaFiles).map((m) => ({
      id: Number(m.id),
      fileName: String(m.fileName ?? ""),
      mimeType: String(m.mimeType ?? ""),
      previewUrl: str(m.previewUrl) ?? str(m.thumbnailUrl),
      originalUrl: str(m.originalUrl),
    })),
    labels: list(raw.labels).map((l) => ({
      id: Number(l.id),
      name: String(l.name ?? ""),
      color: String(l.color ?? ""),
    })),
  };
}

// ── Text ──

export function firstLine(s: string, max = 80): string {
  const line =
    s
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean) ?? "";
  return truncate(line, max);
}

export function truncate(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  if ([...t].length <= max) return t;
  const cut = [...t].slice(0, max - 1).join("");
  const space = cut.lastIndexOf(" ");
  return (space >= max * 0.5 ? cut.slice(0, space) : cut).trimEnd() + "…";
}

/** Caption limits checked before sending, so one network can't reject the whole post. */
export const CHAR_LIMITS: Record<string, number> = {
  x: 280,
  bluesky: 300,
  threads: 500,
  mastodon: 500,
  pinterest: 500,
  snapchat: 160,
  gmb: 1500,
  discord: 2000,
  instagram: 2200,
  tiktok: 2200,
  linkedin: 3000,
  telegram: 4096,
  youtube: 5000,
  tumblr: 32768,
  facebook: 63206,
  shopify: 100000,
  webflow: 100000,
  dribbble: 5000,
  wordpress: 100000,
  wpcom: 100000,
  ghost: 100000,
  devto: 100000,
  blogger: 100000,
  lemmy: 10000,
  website: 100000,
};

/**
 * X allows 25,000 characters to an account with a paid X subscription (Basic,
 * Premium or Premium+) and 280 to every other one. The channel list reports it
 * as `metadata.xSubscription`, as X gave it when the account was last
 * connected; an account connected before that has none and counts as 280
 * until it is reconnected.
 */
export const X_STANDARD_CHAR_LIMIT = 280;
export const X_LONG_POST_CHAR_LIMIT = 25000;
export const X_LONG_POST_TIERS = new Set(["Basic", "Premium", "PremiumPlus"]);
export const X_LONG_POST_HINT =
  "X accounts with a paid X subscription can post up to 25,000 characters: if this account has one, reconnect it on the Channels page in BulkPublish.";

/**
 * A tier reduced to lowercase letters, so `Premium`, `premium`, `PremiumPlus`,
 * `Premium+` and `premium_plus` compare equal. X gives these values only as
 * examples, not as a fixed list. `+` reads as "plus".
 */
export function normalizeXTier(tier: string): string {
  return tier
    .toLowerCase()
    .replace(/\+/g, "plus")
    .replace(/[^a-z]/g, "");
}
const X_LONG_POST_TIER_KEYS: ReadonlySet<string> = new Set([...X_LONG_POST_TIERS].map(normalizeXTier));

/** Can an X channel with this `metadata` post more than 280 characters? */
export function xLongPostsAllowed(metadata: unknown): boolean {
  if (!isRecord(metadata)) return false;
  const tier = metadata.xSubscription;
  return typeof tier === "string" && X_LONG_POST_TIER_KEYS.has(normalizeXTier(tier));
}

/** A chosen channel as the counters see it. A bare network name knows no subscription. */
export type CountTarget = string | Pick<Channel, "platform" | "longPosts">;

/**
 * The caption limit for one network across the chosen channels. X takes the
 * smallest of its channels: one standard account among them keeps the whole
 * post at 280.
 */
export function limitFor(platform: string, chosen: CountTarget[]): number | undefined {
  if (platform === "x") {
    const xs = chosen.filter((c) => (typeof c === "string" ? c : c.platform) === "x");
    return xs.length && xs.every((c) => typeof c !== "string" && c.longPosts === true)
      ? X_LONG_POST_CHAR_LIMIT
      : X_STANDARD_CHAR_LIMIT;
  }
  return CHAR_LIMITS[platform];
}

const URL_RE = /https?:\/\/\S+/g;
const MENTION_TAG = /@\[([^\]\n]+)\]\((?:urn:li:(?:organization|person):[A-Za-z0-9_-]+|facebook:page:\d{1,30})\)/g;
// An address X links without https://: BulkPublish's own pattern, without its list of domain endings.
const BARE_LINK = /(^|[^a-z0-9@$#\-_./])((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}(?![a-z0-9@+-])(?::\d{1,5})?(?:\/[^\s<>"{}|\\^`[\]]*)?(?:\?[^\s<>"{}|\\^`[\]]*)?)/gi;

/**
 * Length as the network counts it: X and Mastodon count every link as 23 characters
 * (X also one written without https://), and a mention tag counts as its name.
 * Telegram counts the text a reader sees, so once a caption is over the limit its
 * formatting marks and link addresses are left out. Where this cannot be exact it
 * counts short, and BulkPublish makes the exact check.
 */
export function platformLength(text: string, platform: string): number {
  text = text.replace(MENTION_TAG, "@$1");
  const n = [...text].length;
  if (platform === "telegram" && n > CHAR_LIMITS.telegram) {
    return [
      ...text
        .replace(/```[^\n`]*\n?/g, "")
        .replace(/\]\((?:[^()\s]|\([^()\s]*\))*\)/g, "]")
        .replace(/[*_~|`[\]\\]/g, ""),
    ].length;
  }
  if (platform !== "x" && platform !== "mastodon") return n;
  let len = n;
  for (const m of text.match(URL_RE) ?? []) len += 23 - [...m].length;
  if (platform === "x") {
    text.replace(URL_RE, " ").replace(BARE_LINK, (match, _before, link: string) => {
      len -= Math.max(0, [...link.replace(/[.,;:!?)]+$/, "")].length - 23);
      return match;
    });
  }
  return len;
}

export interface Count {
  platform: string;
  length: number;
  limit: number;
  over: boolean;
}

/** One counter per network that has a limit, among the chosen channels, smallest limit first. */
export function countsFor(text: string, chosen: CountTarget[]): Count[] {
  const platforms = chosen.map((c) => (typeof c === "string" ? c : c.platform));
  return [...new Set(platforms)]
    .flatMap((p) => {
      const limit = limitFor(p, chosen);
      return limit === undefined ? [] : [{ platform: p, limit }];
    })
    .sort((a, b) => a.limit - b.limit)
    .map(({ platform, limit }) => {
      const length = platformLength(text, platform);
      return { platform, length, limit, over: length > limit };
    });
}

// ── Networks ──

const PLATFORM_NAMES: Record<string, string> = {
  x: "X",
  gmb: "Google Business",
  linkedin: "LinkedIn",
  tiktok: "TikTok",
  youtube: "YouTube",
  shopify: "Shopify Blog",
  webflow: "Webflow CMS",
  dribbble: "Dribbble",
  wordpress: "WordPress",
  wpcom: "WordPress.com",
  devto: "DEV",
};

export function platformLabel(p: string): string {
  return PLATFORM_NAMES[p] ?? p.charAt(0).toUpperCase() + p.slice(1);
}

/**
 * What each network takes in one post, matching what BulkPublish accepts for its post types.
 * BulkPublish refuses the whole post when one channel can't take the attachments, so channels
 * that can't are skipped before sending. Networks not listed take text alone and any attachment.
 */
interface MediaRule {
  /** The post needs one of these: text alone can't be posted. */
  needs?: ("image" | "video")[];
  /** Most images in one post (0 = none). */
  maxImages: number;
  /** Takes a single video. */
  video: boolean;
  /** Post type to request when the network's default one doesn't take the attachment. */
  types?: { image?: string; images?: string; video?: string };
}

const MEDIA_RULES: Record<string, MediaRule> = {
  x: { maxImages: 20, video: true },
  instagram: {
    needs: ["image", "video"],
    maxImages: 20,
    video: true,
    types: { images: "carousel", video: "reel" },
  },
  facebook: { maxImages: 10, video: true },
  tiktok: {
    needs: ["image", "video"],
    maxImages: 35,
    video: true,
    types: { image: "photo_slideshow", images: "photo_slideshow" },
  },
  youtube: { needs: ["video"], maxImages: 0, video: true },
  threads: { maxImages: 20, video: true, types: { image: "image", images: "carousel", video: "video" } },
  bluesky: { maxImages: 4, video: true },
  pinterest: {
    needs: ["image", "video"],
    maxImages: 5,
    video: true,
    types: { images: "carousel", video: "video_pin" },
  },
  gmb: { maxImages: 1, video: false },
  linkedin: { maxImages: 20, video: true, types: { images: "multi_image" } },
  mastodon: { maxImages: 4, video: true },
  discord: { maxImages: 10, video: true },
  telegram: { maxImages: 10, video: true },
  tumblr: { maxImages: 30, video: true },
  snapchat: { needs: ["image", "video"], maxImages: 1, video: true },
  shopify: { maxImages: 20, video: false },
  webflow: { maxImages: 20, video: false },
  dribbble: { needs: ["image"], maxImages: 20, video: false },
  wordpress: { maxImages: 20, video: true },
  wpcom: { maxImages: 20, video: false },
  ghost: { maxImages: 20, video: false },
  devto: { maxImages: 20, video: false },
  blogger: { maxImages: 20, video: false },
  // Uses the first image and ignores the rest, so extra images are no reason to skip it.
  lemmy: { maxImages: 20, video: false },
  website: { maxImages: 20, video: false },
};

export function mediaNeedFor(platform: string): string | null {
  const need = MEDIA_RULES[platform]?.needs;
  if (!need) return null;
  return need.length > 1 ? "needs an image or a video" : `needs ${need[0] === "image" ? "an image" : "a video"}`;
}

/** Why a network can't take this post's attachments, or null when it can. */
export function mediaProblemFor(platform: string, media: MediaKind, count: number): string | null {
  const rule = MEDIA_RULES[platform];
  if (!rule) return null;
  if (rule.needs && !(media && count > 0 && rule.needs.includes(media))) return mediaNeedFor(platform);
  if (media === "video" && !rule.video) return "can't take a video";
  if (media === "image" && count > rule.maxImages)
    return rule.maxImages === 1 ? "takes one image per post" : `takes up to ${rule.maxImages} images per post`;
  return null;
}

/** The post type to request for these attachments, when the network's default type won't take them. */
export function postTypeFor(platform: string, media: MediaKind, count: number): string | undefined {
  const types = MEDIA_RULES[platform]?.types;
  if (!types || !media || count < 1) return undefined;
  if (media === "video") return types.video;
  return count > 1 ? types.images : types.image;
}

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
};

export function mimeFromName(name: string): string | null {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return MIME[ext] ?? null;
}

export function mediaKindOf(mimeType: string | null | undefined): MediaKind {
  if (!mimeType) return null;
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  return null;
}

export interface Skipped {
  channel: Channel;
  reason: string;
}

/** Decide which chosen channels can take this post, and why the rest can't. */
export function planTargets(channels: Channel[], ids: number[], media: MediaKind, count = media ? 1 : 0) {
  const byId = new Map(channels.map((c) => [c.id, c]));
  const targets: Channel[] = [];
  const skipped: Skipped[] = [];
  for (const id of ids) {
    const c = byId.get(id);
    if (!c) continue;
    if (!c.usable) {
      skipped.push({ channel: c, reason: (c.problem ?? "can't be used").toLowerCase() });
      continue;
    }
    const problem = mediaProblemFor(c.platform, media, count);
    if (problem) {
      skipped.push({ channel: c, reason: problem });
      continue;
    }
    targets.push(c);
  }
  return { targets, skipped };
}

export interface PostBody {
  content: string;
  status: "draft" | "scheduled";
  channels: { channelId: number; platform: string }[];
  scheduledAt?: string;
  timezone?: string;
  mediaFiles?: number[];
  postTypeOverrides?: Record<string, string>;
}

/** Body for POST /api/posts. */
export function buildPostBody(
  targets: Channel[],
  content: string,
  mediaIds: number[],
  media: MediaKind,
  schedule?: { scheduledAt: string; timezone: string },
): PostBody {
  const postTypeOverrides: Record<string, string> = {};
  for (const t of targets) {
    const type = postTypeFor(t.platform, media, mediaIds.length);
    if (type) postTypeOverrides[t.platform] = type;
  }
  return {
    content,
    status: schedule ? "scheduled" : "draft",
    channels: targets.map((t) => ({ channelId: t.id, platform: t.platform })),
    ...(schedule ?? {}),
    ...(mediaIds.length ? { mediaFiles: mediaIds } : {}),
    ...(Object.keys(postTypeOverrides).length ? { postTypeOverrides } : {}),
  };
}

// ── Errors ──

/** Turn an API error body into one sentence the user can act on. */
export function apiErrorMessage(status: number, body: unknown): string {
  let msg = "";
  let code = "";
  if (isRecord(body)) {
    if (typeof body.error === "string") msg = body.error;
    else if (isRecord(body.error)) {
      if (typeof body.error.message === "string") msg = body.error.message;
      if (typeof body.error.hint === "string") msg += ` ${body.error.hint}`;
      if (typeof body.error.code === "string") code = body.error.code;
    } else if (typeof body.message === "string") msg = body.message;
  }
  if (status === 401) return "BulkPublish didn't accept your API key. Check it in the extension preferences.";
  if (code === "APPROVAL_REQUIRED")
    return "Your role needs a teammate's approval to publish. Schedule the post and ask for approval in BulkPublish.";
  if (status === 403 && !msg) return "Your API key isn't allowed to do that.";
  if ((status === 402 || status === 429) && !msg) return "You've reached a limit on your BulkPublish plan.";
  if (status >= 500) return "BulkPublish is having trouble right now. Try again in a few minutes.";
  return msg.trim() || `BulkPublish returned an error (${status}).`;
}

// ── Links ──

export const postEditUrl = (id: number) => `${APP_URL}/compose?edit=${id}`;
export const repostUrl = (id: number) => `${APP_URL}/compose?repost=${id}`;
