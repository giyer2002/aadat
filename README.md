# Aadat

A habit tracker that runs in the browser and installs to the iPhone Home Screen.
Each habit is a row; columns show the last 5 days or the last 5 weeks.

## Files
- `index.html`, `app.css`, `app.js`: the app (no build step, no libraries)
- `manifest.webmanifest`, `icons/`: Home Screen name and icon
- `sw.js`: keeps the app working offline

## Put it online
Any static host with HTTPS works. Easiest: unzip, then drag the `aadat` folder onto
https://app.netlify.com/drop and open the link it gives you in Safari on the iPhone.

## Add to iPhone
Open the link in Safari, tap Share, then Add to Home Screen.

## Data
Everything is stored on the phone (localStorage). Use Settings > Save a backup regularly.
