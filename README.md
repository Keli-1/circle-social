# Circle — Social network

![Screenshot](docs/screenshot.webp)

Share photo posts, follow people, and talk in the comments.

**Live demo:** https://keli-circle-social.onrender.com *(free hosting: the first visit after a quiet spell can take up to a minute to wake up, and demo data resets then)*

## Features
- Feed from people you follow, explore with trending ranking
- Likes, comments, bookmarks, share links
- #hashtags, @mentions, trending tags, user search
- Profiles with cover photo, followers/following, notifications

## Demo accounts
Password for all: `password` (there are one-click buttons on the login page)

| Role | Email |
|------|-------|
| Kwame (demo) | demo@circle.test |
| Ama | ama@circle.test |

## Tech
- **Back end:** Node.js 22 with zero npm dependencies: a custom HTTP router, built-in `node:sqlite` database, scrypt password hashing, HMAC-signed tokens, role and ownership checks on every route
- **Front end:** vanilla JavaScript single-page app with hash routing and escaped HTML templates

## Run locally
```bash
node server.js          # http://localhost:3010
```
Requires Node.js 22.5+. The database (`data/app.db`) is created and filled with demo data on first start.

## Credits
Original code by [Ernest Kekeli Wemegah](https://keli-1.github.io), inspired by the features of social-media projects. Photos from [Unsplash](https://unsplash.com).
