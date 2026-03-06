/**
 * YouTube Bulk Uploader
 * 
 * Reads video data from a Google Sheet, downloads MP4s, and uploads to YouTube
 * with titles, descriptions (hashtags stripped), and optional thumbnails.
 * 
 * SETUP:
 * 1. Go to https://console.cloud.google.com/apis/credentials
 * 2. Select your "YouTube uploads" project
 * 3. Enable "YouTube Data API v3" and "Google Sheets API"
 * 4. Create OAuth 2.0 Client ID (Desktop app type)
 * 5. Download the JSON and save it as credentials.json in this folder
 * 6. Run: npm install
 * 7. Run: npm run upload
 * 
 * First run will open Chrome for you to log in. After that, it just works.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import http from 'http';
import { google } from 'googleapis';
import open from 'open';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ── Config ───────────────────────────────────────────────────────────
const SPREADSHEET_ID = '1oBgxYYR8-l8yt7F3t9mthbBTK3xS4k2TXpnXVwHOchc';
const SHEET_NAME = 'glow_social_posts_for_pictory';
const CREDENTIALS_PATH = path.join(__dirname, 'credentials.json');
const TOKEN_PATH = path.join(__dirname, 'token.json');
const DOWNLOADS_DIR = path.join(__dirname, 'downloads');
const THUMBNAILS_DIR = path.join(__dirname, 'thumbnails');
const STATE_PATH = path.join(__dirname, 'upload-state.json');

// ── Rate Limiting ────────────────────────────────────────────────────
// YouTube flagged us for bulk uploads. These limits keep us safe.
const MAX_UPLOADS_PER_RUN = 5;          // Stop after this many in one run
const MAX_UPLOADS_PER_DAY = 8;          // Hard daily cap across all runs
const DELAY_BETWEEN_UPLOADS_MS = 10 * 60 * 1000; // 10 minutes between uploads

// Column names in the spreadsheet
const COL_STATUS = 'Status';
const COL_TITLE = 'YT Title';
const COL_DESCRIPTION = 'YT Description';
const COL_VIDEO_URL = 'Video URL';
const COL_POST_URL = 'Post URL';
const COL_YOUTUBE_ID = 'YouTube ID'; // We'll write the YouTube video ID back

// What status to look for and what to set after upload
const STATUS_READY = 'Complete';
const STATUS_DONE = 'Uploaded';

const SCOPES = [
    'https://www.googleapis.com/auth/youtube.upload',
    'https://www.googleapis.com/auth/youtube',
    'https://www.googleapis.com/auth/spreadsheets',
];

// ── Auth ──────────────────────────────────────────────────────────────

async function authorize() {
    if (!fs.existsSync(CREDENTIALS_PATH)) {
        console.error('\n❌ credentials.json not found!');
        console.error('\nTo set this up:');
        console.error('1. Go to https://console.cloud.google.com/apis/credentials');
        console.error('2. Select your "YouTube uploads" project');
        console.error('3. Click "Create Credentials" → "OAuth 2.0 Client ID"');
        console.error('4. Application type: "Desktop app"');
        console.error('5. Download the JSON file');
        console.error('6. Save it as: credentials.json in this folder');
        console.error(`   (${CREDENTIALS_PATH})`);
        process.exit(1);
    }

    const content = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, 'utf8'));
    const { client_id, client_secret } = content.installed || content.web || {};

    if (!client_id || !client_secret) {
        console.error('❌ Invalid credentials.json format. Make sure you downloaded the OAuth 2.0 Client ID JSON.');
        process.exit(1);
    }

    const REDIRECT_URI = 'http://localhost:3847/oauth2callback';
    const oAuth2Client = new google.auth.OAuth2(client_id, client_secret, REDIRECT_URI);

    // Check for existing token
    if (fs.existsSync(TOKEN_PATH)) {
        const token = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8'));
        oAuth2Client.setCredentials(token);

        // Check if token is expired and refresh if needed
        if (token.expiry_date && token.expiry_date < Date.now()) {
            console.log('🔄 Refreshing expired token...');
            try {
                const { credentials } = await oAuth2Client.refreshAccessToken();
                oAuth2Client.setCredentials(credentials);
                fs.writeFileSync(TOKEN_PATH, JSON.stringify(credentials, null, 2));
                console.log('✓ Token refreshed');
            } catch (err) {
                console.log('Token refresh failed, re-authenticating...');
                fs.unlinkSync(TOKEN_PATH);
                return await getNewToken(oAuth2Client);
            }
        }
        return oAuth2Client;
    }

    return await getNewToken(oAuth2Client);
}

async function getNewToken(oAuth2Client) {
    const authUrl = oAuth2Client.generateAuthUrl({
        access_type: 'offline',
        scope: SCOPES,
        prompt: 'consent',
    });

    return new Promise((resolve, reject) => {
        // Start a local server to receive the OAuth callback
        const server = http.createServer(async (req, res) => {
            if (req.url.startsWith('/oauth2callback')) {
                const url = new URL(req.url, 'http://localhost:3847');
                const code = url.searchParams.get('code');

                if (code) {
                    res.writeHead(200, { 'Content-Type': 'text/html' });
                    res.end('<html><body style="font-family:Inter,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;background:#faf8f7;color:#192734;"><div style="text-align:center"><h1>Authorized!</h1><p>You can close this tab and go back to your terminal.</p></div></body></html>');

                    try {
                        const { tokens } = await oAuth2Client.getToken(code);
                        oAuth2Client.setCredentials(tokens);
                        fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2));
                        console.log('\n✓ Authorization successful! Token saved.\n');
                        server.close();
                        resolve(oAuth2Client);
                    } catch (err) {
                        server.close();
                        reject(err);
                    }
                }
            }
        });

        server.listen(3847, () => {
            console.log('\n🔐 Opening Chrome for authorization...');
            console.log('   Log in with your Google account and click "Allow"\n');
            open(authUrl);
        });
    });
}

// ── Rate Limit Tracking ──────────────────────────────────────────────

function loadUploadState() {
    if (!fs.existsSync(STATE_PATH)) return { date: '', count: 0 };
    try {
        return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    } catch {
        return { date: '', count: 0 };
    }
}

function saveUploadState(state) {
    fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}

function getTodayString() {
    return new Date().toISOString().split('T')[0]; // e.g. "2026-02-25"
}

function getDailyUploadsRemaining() {
    const state = loadUploadState();
    const today = getTodayString();
    if (state.date !== today) return MAX_UPLOADS_PER_DAY; // New day, reset
    return Math.max(0, MAX_UPLOADS_PER_DAY - state.count);
}

function recordUpload() {
    const state = loadUploadState();
    const today = getTodayString();
    if (state.date !== today) {
        saveUploadState({ date: today, count: 1 });
    } else {
        state.count++;
        saveUploadState(state);
    }
}

function formatDelay(ms) {
    const mins = Math.floor(ms / 60000);
    const secs = Math.floor((ms % 60000) / 1000);
    return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

// ── Helpers ───────────────────────────────────────────────────────────

function stripHashtags(text) {
    if (!text) return '';
    // Remove #hashtag patterns and clean up extra whitespace
    return text
        .replace(/#\w+/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

async function downloadFile(url, destPath) {
    // Use dynamic import for the https/http module based on URL
    const { default: https } = await import(url.startsWith('https') ? 'https' : 'http');

    return new Promise((resolve, reject) => {
        const follow = (url) => {
            const mod = url.startsWith('https') ? require('https') : require('http');
        };

        const file = fs.createWriteStream(destPath);
        const request = https.get(url, (response) => {
            // Handle redirects
            if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
                file.close();
                fs.unlinkSync(destPath);
                return downloadFile(response.headers.location, destPath).then(resolve).catch(reject);
            }

            if (response.statusCode !== 200) {
                file.close();
                fs.unlinkSync(destPath);
                reject(new Error(`Download failed with status ${response.statusCode}`));
                return;
            }

            const totalBytes = parseInt(response.headers['content-length'], 10);
            let downloadedBytes = 0;

            response.on('data', (chunk) => {
                downloadedBytes += chunk.length;
                if (totalBytes) {
                    const pct = Math.round((downloadedBytes / totalBytes) * 100);
                    process.stdout.write(`\r   Downloading: ${pct}% (${Math.round(downloadedBytes / 1024 / 1024)}MB)`);
                }
            });

            response.pipe(file);
            file.on('finish', () => {
                file.close();
                process.stdout.write('\n');
                resolve();
            });
        });

        request.on('error', (err) => {
            file.close();
            if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
            reject(err);
        });
    });
}

function safeFilename(title) {
    return title
        .replace(/[/\\:*?"<>|]/g, '-')
        .replace(/\s+/g, ' ')
        .trim()
        .substring(0, 100);
}

// ── Main ─────────────────────────────────────────────────────────────

async function main() {
    const authOnly = process.argv.includes('--auth-only');

    console.log('═══════════════════════════════════════════════');
    console.log('  YouTube Bulk Uploader — Glow Social');
    console.log('═══════════════════════════════════════════════\n');

    // Step 1: Authenticate
    console.log('Step 1: Authenticating...');
    const auth = await authorize();
    console.log('✓ Authenticated\n');

    if (authOnly) {
        console.log('Auth-only mode — done!');
        process.exit(0);
    }

    const sheets = google.sheets({ version: 'v4', auth });
    const youtube = google.youtube({ version: 'v3', auth });

    // Step 2: Read the spreadsheet
    console.log('Step 2: Reading spreadsheet...');
    const sheetRes = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: `${SHEET_NAME}`,
    });

    const rows = sheetRes.data.values;
    if (!rows || rows.length < 2) {
        console.error('❌ Spreadsheet is empty or has no data rows');
        process.exit(1);
    }

    const headers = rows[0];
    const statusIdx = headers.indexOf(COL_STATUS);
    const titleIdx = headers.indexOf(COL_TITLE);
    const descIdx = headers.indexOf(COL_DESCRIPTION);
    const videoUrlIdx = headers.indexOf(COL_VIDEO_URL);
    const postUrlIdx = headers.indexOf(COL_POST_URL);
    let ytIdIdx = headers.indexOf(COL_YOUTUBE_ID);

    // Validate required columns exist
    const missing = [];
    if (statusIdx === -1) missing.push(COL_STATUS);
    if (titleIdx === -1) missing.push(COL_TITLE);
    if (descIdx === -1) missing.push(COL_DESCRIPTION);
    if (videoUrlIdx === -1) missing.push(COL_VIDEO_URL);

    if (missing.length > 0) {
        console.error(`❌ Missing columns in spreadsheet: ${missing.join(', ')}`);
        console.error(`   Found columns: ${headers.join(', ')}`);
        console.error(`\n   Make sure the column headers match exactly.`);
        process.exit(1);
    }

    // Find rows ready for upload
    const readyRows = [];
    for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const status = (row[statusIdx] || '').trim().toLowerCase();
        if (status === STATUS_READY.toLowerCase()) {
            readyRows.push({
                rowIndex: i, // 0-indexed in the array, but row i+1 in the sheet
                title: (row[titleIdx] || '').trim(),
                description: (row[descIdx] || '').trim(),
                videoUrl: (row[videoUrlIdx] || '').trim(),
                postUrl: postUrlIdx !== -1 ? (row[postUrlIdx] || '').trim() : '',
            });
        }
    }

    if (readyRows.length === 0) {
        console.log('✓ No videos with status "Complete" found. Nothing to upload!');
        process.exit(0);
    }

    console.log(`✓ Found ${readyRows.length} videos ready to upload\n`);

    // ── Rate limit check ─────────────────────────────────────────────
    const dailyRemaining = getDailyUploadsRemaining();
    const maxThisRun = Math.min(readyRows.length, MAX_UPLOADS_PER_RUN, dailyRemaining);

    if (dailyRemaining === 0) {
        console.log('⛔ Daily upload limit reached (' + MAX_UPLOADS_PER_DAY + ' videos/day).');
        console.log('   This protects your channel from being flagged by YouTube.');
        console.log('   Run again tomorrow!\n');
        process.exit(0);
    }

    if (maxThisRun < readyRows.length) {
        console.log(`⚠ Rate limiter active: uploading ${maxThisRun} of ${readyRows.length} videos this run`);
        console.log(`   (${dailyRemaining} daily uploads remaining, max ${MAX_UPLOADS_PER_RUN} per run)`);
        console.log(`   Run the script again later for the rest.\n`);
    }

    // Create downloads directory
    if (!fs.existsSync(DOWNLOADS_DIR)) fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });

    // Step 3: Process each video
    let uploaded = 0;
    let failed = 0;
    const wpEmbeds = []; // Track for WordPress embed script

    for (let i = 0; i < maxThisRun; i++) {
        const { rowIndex, title, description, videoUrl } = readyRows[i];
        const num = i + 1;

        console.log(`─── Video ${num}/${maxThisRun} ───────────────────────────`);
        console.log(`   Title: ${title}`);

        if (!videoUrl || videoUrl.startsWith('FAILED')) {
            console.log('   ⚠ No valid video URL, skipping\n');
            failed++;
            continue;
        }

        try {
            // Download the MP4
            const filename = safeFilename(title) + '.mp4';
            const filePath = path.join(DOWNLOADS_DIR, filename);

            if (fs.existsSync(filePath)) {
                console.log('   ✓ Already downloaded');
            } else {
                console.log(`   Downloading from Pictory...`);
                await downloadFile(videoUrl, filePath);
                console.log('   ✓ Downloaded');
            }

            // Check file size
            const stats = fs.statSync(filePath);
            if (stats.size < 1000) {
                console.log(`   ⚠ File too small (${stats.size} bytes), skipping\n`);
                failed++;
                continue;
            }

            // Clean description
            const cleanDesc = stripHashtags(description);

            // Upload to YouTube
            console.log('   Uploading to YouTube...');
            const uploadRes = await youtube.videos.insert({
                part: ['snippet', 'status'],
                requestBody: {
                    snippet: {
                        title: title,
                        description: cleanDesc,
                        categoryId: '22', // "People & Blogs" — change if needed
                    },
                    status: {
                        privacyStatus: 'unlisted', // Start as unlisted, you can publish later
                        selfDeclaredMadeForKids: false,
                    },
                },
                media: {
                    body: fs.createReadStream(filePath),
                },
            });

            const videoId = uploadRes.data.id;
            const youtubeUrl = `https://youtu.be/${videoId}`;
            console.log(`   ✓ Uploaded! ${youtubeUrl}`);

            // Set thumbnail if available
            const thumbPath = path.join(THUMBNAILS_DIR, safeFilename(title) + '.png');
            if (fs.existsSync(thumbPath)) {
                try {
                    console.log('   Setting thumbnail...');
                    await youtube.thumbnails.set({
                        videoId: videoId,
                        media: {
                            mimeType: 'image/png',
                            body: fs.createReadStream(thumbPath),
                        },
                    });
                    console.log('   ✓ Thumbnail set');
                } catch (thumbErr) {
                    console.log(`   ⚠ Thumbnail failed: ${thumbErr.message}`);
                    console.log('   (You may need a verified YouTube channel for custom thumbnails)');
                }
            }

            // Update the spreadsheet — set status to "Uploaded" and save YouTube URL
            const sheetRowNum = rowIndex + 1; // 1-indexed for Sheets API

            // Update Status column
            await sheets.spreadsheets.values.update({
                spreadsheetId: SPREADSHEET_ID,
                range: `${SHEET_NAME}!${colLetter(statusIdx)}${sheetRowNum}`,
                valueInputOption: 'RAW',
                requestBody: { values: [[STATUS_DONE]] },
            });

            // Write YouTube ID to the YouTube ID column (create if needed)
            if (ytIdIdx === -1) {
                // Add the column header
                ytIdIdx = headers.length;
                await sheets.spreadsheets.values.update({
                    spreadsheetId: SPREADSHEET_ID,
                    range: `${SHEET_NAME}!${colLetter(ytIdIdx)}1`,
                    valueInputOption: 'RAW',
                    requestBody: { values: [[COL_YOUTUBE_ID]] },
                });
                headers.push(COL_YOUTUBE_ID);
            }

            await sheets.spreadsheets.values.update({
                spreadsheetId: SPREADSHEET_ID,
                range: `${SHEET_NAME}!${colLetter(ytIdIdx)}${sheetRowNum}`,
                valueInputOption: 'RAW',
                requestBody: { values: [[youtubeUrl]] },
            });

            console.log('   ✓ Spreadsheet updated\n');
            uploaded++;
            recordUpload();

            // Track for WordPress embed script
            if (readyRows[i].postUrl) {
                wpEmbeds.push({
                    postUrl: readyRows[i].postUrl,
                    videoId: videoId,
                    title: title,
                });
            }

            // Wait between uploads to avoid YouTube spam detection
            if (i < maxThisRun - 1) {
                const remaining = maxThisRun - num;
                console.log(`   ⏳ Waiting ${formatDelay(DELAY_BETWEEN_UPLOADS_MS)} before next upload (${remaining} remaining)...`);
                console.log(`      (This delay keeps your channel safe from YouTube spam flags)\n`);
                await new Promise(r => setTimeout(r, DELAY_BETWEEN_UPLOADS_MS));
            }

        } catch (err) {
            console.error(`   ❌ Failed: ${err.message}`);
            if (err.errors) {
                err.errors.forEach(e => console.error(`      ${e.reason}: ${e.message}`));
            }
            console.log('');
            failed++;
        }
    }

    // Summary
    console.log('═══════════════════════════════════════════════');
    console.log(`  Done! ${uploaded} uploaded, ${failed} failed`);
    const state = loadUploadState();
    const dayRemaining = MAX_UPLOADS_PER_DAY - (state.date === getTodayString() ? state.count : 0);
    console.log(`  Daily uploads remaining: ${dayRemaining}/${MAX_UPLOADS_PER_DAY}`);
    console.log('═══════════════════════════════════════════════\n');

    if (uploaded > 0) {
        console.log('Videos are uploaded as UNLISTED.');
        console.log('Go to YouTube Studio to review and publish them:');
        console.log('https://studio.youtube.com/channel/UC/videos\n');
    }

    // Generate WordPress embed console script
    if (wpEmbeds.length > 0) {
        generateWpEmbedScript(wpEmbeds);
    }

    // Clean up downloads
    if (uploaded > 0) {
        console.log('💡 Downloaded videos are saved in ./downloads/');
        console.log('   Delete them when you\'re done to free up space.\n');
    }
}

// Convert 0-indexed column number to letter (0=A, 1=B, 26=AA, etc.)
function colLetter(index) {
    let letter = '';
    while (index >= 0) {
        letter = String.fromCharCode((index % 26) + 65) + letter;
        index = Math.floor(index / 26) - 1;
    }
    return letter;
}

// Generate a WordPress console script to embed YouTube videos in blog posts
function generateWpEmbedScript(embeds) {
    // Extract slugs from post URLs
    const embedData = embeds.map(e => {
        // Get slug from URL like https://glowsocial.com/some-post-slug/
        const urlObj = new URL(e.postUrl);
        const slug = urlObj.pathname.replace(/^\/|\/$|^\/blog\/|^\/blog/g, '').replace(/\/$/, '');
        return {
            slug,
            videoId: e.videoId,
            title: e.title,
            postUrl: e.postUrl,
        };
    });

    const jsCode = `(async function embedYouTubeVideos() {
    console.log("🎬 Starting YouTube Video Embed...");

    const nonce = typeof wpApiSettings !== 'undefined' ? wpApiSettings.nonce : null;
    if (!nonce) {
        console.error("❌ Error: Security token not found. Run this from wp-admin (any page like Posts → Add New).");
        return;
    }

    const embeds = ${JSON.stringify(embedData, null, 8)};

    let successCount = 0;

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
                // Try without /blog/ prefix in slug
                const parts = slug.split('/');
                const lastSlug = parts[parts.length - 1] || parts[parts.length - 2];
                const retryRes = await fetch(\`/wp-json/wp/v2/posts?slug=\${lastSlug}&_fields=id,content\`, {
                    headers: { 'X-WP-Nonce': nonce }
                });
                const retryPosts = await retryRes.json();
                if (!retryPosts.length) {
                    console.warn(\`   ⚠ Post not found for slug: \${slug}\`);
                    continue;
                }
                posts.push(...retryPosts);
            }

            const post = posts[0];
            const existingContent = post.content.rendered || post.content.raw || '';

            // Check if video is already embedded
            if (existingContent.includes(videoId)) {
                console.log(\`   ✓ Already embedded, skipping\`);
                successCount++;
                continue;
            }

            // WordPress YouTube embed block
            const embedBlock = \`<!-- wp:embed {"url":"https://www.youtube.com/watch?v=\${videoId}","type":"video","providerNameSlug":"youtube","responsive":true,"className":"wp-embed-aspect-16-9 wp-has-aspect-ratio"} -->\n<figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube wp-embed-aspect-16-9 wp-has-aspect-ratio"><div class="wp-block-embed__wrapper">\nhttps://www.youtube.com/watch?v=\${videoId}\n</div></figure>\n<!-- /wp:embed -->\`;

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

    console.log(\`🎉 Done! Embedded \${successCount}/\${embeds.length} videos.\`);
})();`;

    const outputPath = path.join(__dirname, 'embed-videos-console-script.js');
    fs.writeFileSync(outputPath, jsCode);
    console.log('📝 WordPress embed script generated!');
    console.log(`   File: ${outputPath}`);
    console.log('   → Open wp-admin, go to any page, open browser console (Cmd+Option+J)');
    console.log('   → Paste the contents of that file and press Enter');
    console.log('   → It will embed each YouTube video at the top of its blog post\n');
}

main().catch(err => {
    console.error('\n❌ Fatal error:', err.message);
    if (err.code === 403) {
        console.error('\nThis might mean:');
        console.error('- YouTube Data API v3 is not enabled in your Google Cloud project');
        console.error('- Go to: https://console.cloud.google.com/apis/library/youtube.googleapis.com');
        console.error('- Click "Enable"');
    }
    process.exit(1);
});
