#!/bin/bash
cd "$(dirname "$0")"
cd ../..
source marketing/automation/.venv/bin/activate
echo "Starting Glow Social Niche Scraper API..."
echo "Please keep this window open while using the tool in your browser."
echo "If you have closed the dashboard, just head to your /tools folder and open index.html!"
echo "--------------------------------------------------------"
python3 tools/local-niche-scraper/api.py
