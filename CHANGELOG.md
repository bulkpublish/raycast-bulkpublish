# BulkPublish Changelog

## [Long X Posts and Larger Carousels] - {PR_MERGE_DATE}

- X accounts with a paid X subscription (Basic, Premium or Premium+) count to 25,000 characters instead of 280. With several X accounts chosen, the smallest limit applies
- X posts take up to 20 images, and Instagram carousels up to 20 images
- TikTok takes 1 to 35 images as a photo post. TikTok accounts used to be skipped unless a video was attached
- Facebook and Tumblr captions are counted against their limits before sending
- Telegram captions are not called too long because of their Markdown marks or link addresses
- An address written without https:// counts as 23 characters on X
- Shopify Blog and Webflow CMS accounts, which are opening in stages: the post is published as an article, with images but no video
- Dribbble accounts, which are opening in stages: a shot needs an image and can't be a video
- WordPress, WordPress.com, Ghost, DEV and Blogger accounts, which are opening in stages: the post is published as an article, with images, and video on WordPress only
- Lemmy accounts, which are opening in stages: the post goes to a community with its first image, and no video
- Website accounts: the post is shown in a block on your own site, such as Google Sites, Weebly or Jimdo Creator, with images but no video

## [Initial Version] - {PR_MERGE_DATE}

- Create Post: publish now, add to queue, schedule or save as a draft, with images or a video and per-network character counts
- Search Posts: search and filter posts by status, open published posts, retry failed destinations, publish drafts, unschedule and delete
- View Queue: scheduled posts grouped by day, with your next free queue slot
- List Channels: connected accounts and their health, with quick links to post or reconnect
