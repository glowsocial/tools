import os
import re
import csv
import time
import json
from urllib.parse import urlparse, urljoin
from flask import Flask, request, Response, jsonify
from flask_cors import CORS
import requests
from bs4 import BeautifulSoup
from ddgs import DDGS

app = Flask(__name__)
CORS(app)

def get_social_links(html, base_url):
    social_links = {
        'instagram': None,
        'facebook': None,
        'linkedin': None,
        'tiktok': None
    }
    soup = BeautifulSoup(html, 'html.parser')
    for a_tag in soup.find_all('a', href=True):
        href = a_tag['href'].lower()
        if 'instagram.com' in href and not social_links['instagram']:
            social_links['instagram'] = a_tag['href']
        elif 'facebook.com' in href and not social_links['facebook']:
            social_links['facebook'] = a_tag['href']
        elif 'linkedin.com' in href and not social_links['linkedin']:
            social_links['linkedin'] = a_tag['href']
        elif 'tiktok.com' in href and not social_links['tiktok']:
            social_links['tiktok'] = a_tag['href']
    return social_links

def extract_emails(html):
    email_pattern = r'[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}'
    emails = re.findall(email_pattern, html)
    clean_emails = set()
    for email in emails:
        if email.endswith(('.png', '.jpg', '.jpeg', '.gif', '.webp', 'sentry.io')):
            continue
        clean_emails.add(email)
    return list(clean_emails)

def extract_company_name(title, url):
    domain = urlparse(url).netloc.replace('www.', '').split('.')[0].capitalize()
    
    parts = re.split(r'\s*[-\|\–:]\s*', title)
    generic = ['home', 'welcome', 'about us', 'contact', 'services', 'index']
    valid_parts = [p for p in parts if p.lower() not in generic and len(p) > 2]
    
    if valid_parts:
        company_name = valid_parts[0]
        company_name = re.sub(r'(?i)^(the best \d+ |top \d+ )', '', company_name)
        return company_name.strip()
    return domain

def scrape_local_business(url, title=""):
    headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    }
    try:
        if not url.startswith('http'):
            url = 'https://' + url
            
        response = requests.get(url, headers=headers, timeout=10)
        response.raise_for_status()
        
        socials = get_social_links(response.text, url)
        emails = extract_emails(response.text)
        
        if not emails:
            soup = BeautifulSoup(response.text, 'html.parser')
            contact_links = [a['href'] for a in soup.find_all('a', href=True) if 'contact' in a.text.lower() or 'contact' in a['href'].lower()]
            if contact_links:
                contact_url = urljoin(url, contact_links[0])
                try:
                    c_response = requests.get(contact_url, headers=headers, timeout=10)
                    emails.extend(extract_emails(c_response.text))
                except Exception:
                    pass
                
        emails = list(set(emails))
        
        return {
            'Company Name': extract_company_name(title, url),
            'Website URL': url,
            'Email Found': ', '.join(emails) if emails else "None",
            'Instagram': socials['instagram'] or "None",
            'Facebook': socials['facebook'] or "None",
            'LinkedIn': socials['linkedin'] or "None",
            'TikTok': socials['tiktok'] or "None",
            'Status': 'Success'
        }
        
    except Exception as e:
        return {
            'Company Name': extract_company_name(title, url),
            'Website URL': url,
            'Email Found': "Error",
            'Instagram': "Error",
            'Facebook': "Error",
            'LinkedIn': "Error",
            'TikTok': "Error",
            'Status': f"Failed: {str(e)}"
        }

def sse_message(type_, message, data=None):
    payload = {"type": type_, "message": message}
    if data:
        payload["data"] = data
    return f"data: {json.dumps(payload)}\n\n"

@app.route('/scrape', methods=['GET'])
def scrape_endpoint():
    niche = request.args.get('niche')
    city = request.args.get('city')
    max_results = int(request.args.get('max_results', 50))
    instantly_api_key = request.args.get('instantly_api_key')
    instantly_campaign_id = request.args.get('instantly_campaign_id')
    
    if not niche or not city:
        return jsonify({"error": "Niche and city must be provided"}), 400

    query = f"{niche} in {city}"

    def generate():
        yield sse_message("status", f"🔎 Deep Searching DuckDuckGo (Pages 1-10) for: '{query}'...")
        urls = []
        try:
            ddgs = DDGS(verify=False)
            # Remove "local " prefix which causes DDG to fall back to news articles
            augmented_query = query
            raw_results = list(ddgs.text(augmented_query, max_results=max_results + 30))
            
            for r in raw_results:
                link = r.get('href')
                title = r.get('title', '')
                if not link:
                    continue
                ignore_domains = [
                    'duckduckgo.com', 'groupon.com', 'expertise.com', 'yelp.com', 
                    'angi.com', 'thumbtack.com', 'houzz.com', 'bbb.org', 
                    'facebook.com', 'instagram.com', 'yellowpages.com', 
                    'threebestrated.com', 'zillow.com', 'realtor.com', 'redfin.com', 
                    'homes.com', 'realty.com', 'trulia.com', 'century21.com', 
                    'remax.com', 'coldwellbanker.com', 'compass.com', 'mapquest.com', 
                    'porch.com', 'homelight.com', 'upnest.com', 'chamberofcommerce.com',
                    'realtorson.com', 'properstar.com', 'property.com', 'exp.com',
                    'fastexpert.com', 'realestateagent.com', 'usnews.com', 'homeguide.com',
                    'upcity.com', 'clutch.co', 'topratedlocal.com', 'birdseye.com', 'youtube.com',
                    'wikipedia.org', 'realtor', 'patch.com', 'tapinto.net', 'nj.com',
                    'newbrunswicktoday.com', 'tripadvisor'
                ]
                if not any(domain in link.lower() for domain in ignore_domains):
                    urls.append({'url': link, 'title': title})
            
            # Deduplicate the collected URLs based on url
            seen = set()
            unique_urls = []
            for item in urls:
                if item['url'] not in seen:
                    seen.add(item['url'])
                    unique_urls.append(item)
            urls = unique_urls[:max_results]
        except Exception as e:
            yield sse_message("error", f"Search error: {str(e)}")
            yield sse_message("complete", "Process stopped")
            return
            
        yield sse_message("status", f"✅ Found {len(urls)} localized target business URLs combined.")
        
        if not urls:
            yield sse_message("error", "No URLs found.")
            yield sse_message("complete", "Done.")
            return

        yield sse_message("status", f"🚀 Starting scraper engine for {len(urls)} sites...")
        
        results = []
        for i, item in enumerate(urls):
            url = item['url']
            title = item['title']
            yield sse_message("progress", f"🔍 Scraping ({i+1}/{len(urls)}): {url}...")
            data = scrape_local_business(url, title)
            results.append(data)
            yield sse_message("data_row", f"Finished {url}", data)
            time.sleep(1) # Be a good netizen
            
        # Export and Instantly Integration
        yield sse_message("status", f"✅ Finished scraping! Extracted {len(results)} rows.")
        
        valid_leads = [
            r for r in results 
            if r['Email Found'] and r['Email Found'] not in ["None", "Error"]
        ]
        
        if instantly_api_key and instantly_campaign_id:
            if valid_leads:
                yield sse_message("status", f"🔄 Pushing {len(valid_leads)} valid leads to Instantly Campaign...")
                
                instantly_leads = []
                for lead in valid_leads:
                    # Some sites have multiple emails comma-separated
                    emails = [e.strip() for e in lead['Email Found'].split(',')]
                    for email in emails:
                        if email:
                            instantly_leads.append({
                                "email": email,
                                "company_name": lead['Company Name'],
                                "website": lead['Website URL'],
                                "custom_variables": {
                                    "Instagram": lead['Instagram'],
                                    "Facebook": lead['Facebook'],
                                    "LinkedIn": lead['LinkedIn'],
                                    "TikTok": lead['TikTok'],
                                    "Niche": niche,
                                    "City": city
                                }
                            })
                            
                url = "https://api.instantly.ai/api/v1/lead/add"
                payload = {
                    "api_key": instantly_api_key,
                    "campaign_id": instantly_campaign_id,
                    "skip_if_in_workspace": False,
                    "leads": instantly_leads
                }
                
                try:
                    post_res = requests.post(url, json=payload, timeout=20)
                    if post_res.status_code == 200:
                        data = post_res.json()
                        yield sse_message("status", f"✅ Successfully pushed to Instantly! ({data.get('leads_uploaded', 0)} uploaded, {data.get('already_in_campaign', 0)} duplicates skipped).")
                    else:
                        yield sse_message("error", f"❌ Instantly API returned error: {post_res.text}")
                except Exception as e:
                    yield sse_message("error", f"❌ Failed to reach Instantly API: {str(e)}")
            else:
                yield sse_message("status", "⚠️ No emails found during scraping. Skipping Instantly push.")
        else:
            yield sse_message("status", "⚠️ Missing Instantly API credentials. Skipping direct campaign upload.")
        
        yield sse_message("complete", "Done", results)

    return Response(generate(), mimetype='text/event-stream')

if __name__ == '__main__':
    print("🚀 Starting Glow Social Local Niche Scraper API on port 5050...")
    app.run(port=5050, debug=True)
