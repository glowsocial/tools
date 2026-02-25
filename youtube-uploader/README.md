# YouTube Bulk Uploader

Automated pipeline: **Google Sheet → Download MP4s → Upload to YouTube → Embed in WordPress**

## Setup (one-time)

1. Go to [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
2. Select the "YouTube uploads" project
3. Make sure **YouTube Data API v3** and **Google Sheets API** are enabled
4. Create an **OAuth 2.0 Client ID** (Desktop app type)
5. Download the JSON and save it as `credentials.json` in this folder
6. Run `npm install`

## Usage

### Upload videos to YouTube
```bash
npm run upload
```

This will:
- Read the spreadsheet for rows with Status = "Complete"
- Download each MP4 from Pictory
- Upload to YouTube (as unlisted)
- Set thumbnails from the `./thumbnails/` folder
- Strip hashtags from descriptions
- Update the spreadsheet with YouTube URLs
- Generate a WordPress embed script

### Generate WordPress embed script only
```bash
node generate-embed-script.js
```

Use this if videos are already uploaded but you need the WordPress embed script.
Then paste `embed-videos-console-script.js` into wp-admin browser console.

### Auth only (test your credentials)
```bash
npm run auth
```

## Spreadsheet columns

| Column | Purpose |
|--------|---------|
| Post ID | WordPress post ID |
| Post Title | Original blog post title |
| Post URL | Blog post URL (used for WordPress embed) |
| Status | "Complete" → ready to upload, "Uploaded" → done |
| YT Title | YouTube video title |
| YT Description | YouTube description (hashtags auto-stripped) |
| Video URL | MP4 download link from Pictory |
| YouTube ID | YouTube URL (auto-filled after upload) |

## Thumbnails

Drop PNG thumbnails into `./thumbnails/` named by their YouTube title:
```
thumbnails/
  Best Social Media Posting Schedule for Small Biz.png
  How Long Does Social Media Marketing Take.png
  ...
```

Generate them at: https://glowsocial.github.io/tools/thumbnail-generator/
