/**
 * Read the spreadsheet and generate the WordPress embed console script
 * for videos that have already been uploaded to YouTube.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { google } from 'googleapis';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SPREADSHEET_ID = '1oBgxYYR8-l8yt7F3t9mthbBTK3xS4k2TXpnXVwHOchc';
const SHEET_NAME = 'glow_social_posts_for_pictory';
const TOKEN_PATH = path.join(__dirname, 'token.json');
const CREDENTIALS_PATH = path.join(__dirname, 'credentials.json');

async function main() {
    const content = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, 'utf8'));
    const { client_id, client_secret } = content.installed || content.web || {};
    const oAuth2Client = new google.auth.OAuth2(client_id, client_secret);
    const token = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8'));
    oAuth2Client.setCredentials(token);

    const sheets = google.sheets({ version: 'v4', auth: oAuth2Client });
    const res = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: SHEET_NAME,
    });

    const rows = res.data.values;
    const headers = rows[0];

    const statusIdx = headers.indexOf('Status');
    const titleIdx = headers.indexOf('YT Title');
    const postUrlIdx = headers.indexOf('Post URL');
    const ytIdIdx = headers.indexOf('YouTube ID');

    // Collect all uploaded videos with YouTube IDs
    const embeds = [];
    for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const status = (row[statusIdx] || '').trim().toLowerCase();
        const ytUrl = (row[ytIdIdx] || '').trim();
        const postUrl = (row[postUrlIdx] || '').trim();
        const title = (row[titleIdx] || '').trim();

        if (status === 'uploaded' && ytUrl && postUrl) {
            // Extract video ID from youtu.be/XXX or youtube.com/watch?v=XXX
            let videoId = '';
            if (ytUrl.includes('youtu.be/')) {
                videoId = ytUrl.split('youtu.be/')[1].split('?')[0];
            } else if (ytUrl.includes('v=')) {
                videoId = ytUrl.split('v=')[1].split('&')[0];
            } else {
                videoId = ytUrl; // Maybe it's just the ID
            }

            // Extract slug from post URL
            const urlObj = new URL(postUrl);
            let slug = urlObj.pathname.replace(/^\/|\/$/g, '');

            embeds.push({ slug, videoId, title, postUrl });
        }
    }

    console.log(`Found ${embeds.length} videos to embed in WordPress\n`);

    if (embeds.length === 0) {
        console.log('No videos found with both YouTube ID and Post URL.');
        process.exit(0);
    }

    // Generate the console script
    const jsCode = `(async function embedYouTubeVideos() {
    console.log("🎬 Starting YouTube Video Embed...");

    const nonce = typeof wpApiSettings !== 'undefined' ? wpApiSettings.nonce : null;
    if (!nonce) {
        console.error("❌ Error: Security token not found. Run this from wp-admin (any page like Posts → Add New).");
        return;
    }

    const embeds = ${JSON.stringify(embeds, null, 8)};

    let successCount = 0;
    let skippedCount = 0;

    for (let i = 0; i < embeds.length; i++) {
        const { slug, videoId, title } = embeds[i];
        console.log(\`⏳ (\${i+1}/\${embeds.length}) Embedding video in: "\${title}"...\`);

        try {
            // Find the post by slug
            const searchRes = await fetch(\`/wp-json/wp/v2/posts?slug=\${slug}&_fields=id,content\`, {
                headers: { 'X-WP-Nonce': nonce }
            });
            const posts = await searchRes.json();

            if (!posts.length) {
                console.warn(\`   ⚠ Post not found for slug: \${slug}\`);
                continue;
            }

            const post = posts[0];
            const existingContent = post.content.rendered || post.content.raw || '';

            // Check if video is already embedded
            if (existingContent.includes(videoId)) {
                console.log(\`   ✓ Already embedded, skipping\`);
                skippedCount++;
                continue;
            }

            // WordPress YouTube embed block
            const embedBlock = \`<!-- wp:embed {"url":"https://www.youtube.com/watch?v=\${videoId}","type":"video","providerNameSlug":"youtube","responsive":true,"className":"wp-embed-aspect-16-9 wp-has-aspect-ratio"} -->
<figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube wp-embed-aspect-16-9 wp-has-aspect-ratio"><div class="wp-block-embed__wrapper">
https://www.youtube.com/watch?v=\${videoId}
</div></figure>
<!-- /wp:embed -->\`;

            // Prepend the video at the top of the post
            const updatedContent = embedBlock + "\\n\\n" + existingContent;

            const updateRes = await fetch(\`/wp-json/wp/v2/posts/\${post.id}\`, {
                method: 'POST',
                headers: {
                    'X-WP-Nonce': nonce,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    content: updatedContent
                })
            });

            if (updateRes.ok) {
                console.log(\`   ✓ Video embedded!\`);
                successCount++;
            } else {
                const err = await updateRes.json();
                console.error(\`   ❌ Failed: \${JSON.stringify(err)}\`);
            }
        } catch(e) {
            console.error(\`   ❌ Error: \${e.message}\`);
        }

        // 1-second delay between updates
        await new Promise(r => setTimeout(r, 1000));
    }

    console.log(\`🎉 Done! Embedded \${successCount} videos, \${skippedCount} already had embeds.\`);
})();`;

    const outputPath = path.join(__dirname, 'embed-videos-console-script.js');
    fs.writeFileSync(outputPath, jsCode);
    console.log('✓ WordPress embed script generated!');
    console.log(`  File: ${outputPath}`);
    console.log('');
    console.log('To use it:');
    console.log('  1. Open glowsocial.com/wp-admin');
    console.log('  2. Go to any page (e.g. Posts → Add New)');
    console.log('  3. Open browser console: Cmd + Option + J');
    console.log('  4. Paste the contents of embed-videos-console-script.js');
    console.log('  5. Press Enter');
}

main().catch(console.error);
