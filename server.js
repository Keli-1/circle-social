// Circle — social network: posts with photos, likes, comments, follows, hashtags, bookmarks, notifications. Run: node server.js
const { createApp, openDb, USERS_SQL, mountAuth, seedUser, need, fail, page } = require('./lib/core');
const images = require('./images.json');

const db = openDb(__dirname, USERS_SQL + `
CREATE TABLE IF NOT EXISTS profiles (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, handle TEXT UNIQUE COLLATE NOCASE, cover TEXT, location TEXT, website TEXT);
CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, body TEXT, image TEXT,
  created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS posts_user ON posts(user_id, id);
CREATE TABLE IF NOT EXISTS likes (user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE, created_at TEXT DEFAULT (datetime('now')), PRIMARY KEY(user_id, post_id));
CREATE TABLE IF NOT EXISTS bookmarks (user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE, PRIMARY KEY(user_id, post_id));
CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS follows (follower_id INTEGER REFERENCES users(id) ON DELETE CASCADE, followee_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now')), PRIMARY KEY(follower_id, followee_id));
CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL, post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE, seen INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS hashtags (tag TEXT NOT NULL COLLATE NOCASE, post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE, PRIMARY KEY(tag, post_id));
`);
const app = createApp({ dir: __dirname, name: 'Circle', port: 3010, images });
mountAuth(app, db, { roles: ['user'] });

// every user gets a unique @handle
function ensureProfile(uid) {
  if (db.get('SELECT 1 FROM profiles WHERE user_id = ?', uid)) return;
  const base = (db.get('SELECT name FROM users WHERE id = ?', uid).name.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'user').slice(0, 14); let h = base, i = 1;
  while (db.get('SELECT 1 FROM profiles WHERE handle = ?', h)) h = base + ++i;
  db.run('INSERT INTO profiles (user_id, handle) VALUES (?,?)', uid, h);
}
const USER = `SELECT u.id, u.name, u.avatar, u.bio, u.created_at, p.handle, p.cover, p.location, p.website FROM users u LEFT JOIN profiles p ON p.user_id = u.id`;
const POST = (me) => `SELECT po.*, u.name, u.avatar, p.handle,
  (SELECT COUNT(*) FROM likes l WHERE l.post_id = po.id) likes, (SELECT COUNT(*) FROM comments c WHERE c.post_id = po.id) comments,
  EXISTS(SELECT 1 FROM likes l WHERE l.post_id = po.id AND l.user_id = ${Number(me) || 0}) liked,
  EXISTS(SELECT 1 FROM bookmarks b WHERE b.post_id = po.id AND b.user_id = ${Number(me) || 0}) saved
  FROM posts po JOIN users u ON u.id = po.user_id LEFT JOIN profiles p ON p.user_id = u.id`;
const notify = (user, actor, type, post = null) => { if (user !== actor) db.run('INSERT INTO notifications (user_id, actor_id, type, post_id) VALUES (?,?,?,?)', user, actor, type, post); };
const tagPost = (id, body) => { for (const t of new Set((String(body).match(/#(\w{2,30})/g) || []).map((x) => x.slice(1).toLowerCase()))) db.run('INSERT OR IGNORE INTO hashtags VALUES (?,?)', t, id); };
const cursor = (q) => (Number(q.before) > 0 ? ` AND po.id < ${Number(q.before)}` : '');

app.get('/me', app.auth(), (req) => { ensureProfile(req.user.id); return db.get(`${USER} WHERE u.id = ?`, req.user.id); });
app.put('/me', app.auth(), (req) => {
  const b = req.body; ensureProfile(req.user.id);
  if (b.handle) { const h = String(b.handle).replace(/^@/, ''); if (!/^[a-zA-Z0-9_]{3,20}$/.test(h)) fail(400, 'Handle: 3–20 letters, numbers or _');
    if (db.get('SELECT 1 FROM profiles WHERE handle = ? AND user_id != ?', h, req.user.id)) fail(409, 'That handle is taken'); db.run('UPDATE profiles SET handle = ? WHERE user_id = ?', h, req.user.id); }
  db.run('UPDATE users SET name = COALESCE(?, name), bio = COALESCE(?, bio), avatar = COALESCE(?, avatar) WHERE id = ?', b.name || null, b.bio ?? null, b.avatar ? app.saveUpload(b.avatar) : null, req.user.id);
  db.run('UPDATE profiles SET cover = COALESCE(?, cover), location = COALESCE(?, location), website = COALESCE(?, website) WHERE user_id = ?', b.cover ? app.saveUpload(b.cover) : null, b.location ?? null, b.website ?? null, req.user.id);
  return db.get(`${USER} WHERE u.id = ?`, req.user.id);
});

// ----- feeds -----
app.get('/feed', app.auth(), (req) => db.all(`${POST(req.user.id)} WHERE (po.user_id = ? OR po.user_id IN (SELECT followee_id FROM follows WHERE follower_id = ?))${cursor(req.query)} ORDER BY po.id DESC LIMIT 15`, req.user.id, req.user.id));
app.get('/explore', (req) => {
  const q = req.query; const me = req.user?.id;
  if (q.tag) return db.all(`${POST(me)} WHERE po.id IN (SELECT post_id FROM hashtags WHERE tag = ?)${cursor(q)} ORDER BY po.id DESC LIMIT 15`, q.tag);
  if (q.q) return db.all(`${POST(me)} WHERE po.body LIKE ?${cursor(q)} ORDER BY po.id DESC LIMIT 15`, `%${q.q}%`);
  // trending: engagement in the last 7 days, newest first as a tiebreaker
  return db.all(`${POST(me)} WHERE 1=1${cursor(q)} ORDER BY (likes + comments * 2) * 1.0 / (1 + (julianday('now') - julianday(po.created_at))) DESC, po.id DESC LIMIT 15`);
});
app.get('/trends', () => db.all("SELECT tag, COUNT(*) n FROM hashtags h JOIN posts p ON p.id = h.post_id WHERE p.created_at >= datetime('now','-30 days') GROUP BY tag ORDER BY n DESC LIMIT 8"));
app.get('/suggestions', app.auth(), (req) => db.all(`${USER} WHERE u.id != ? AND u.id NOT IN (SELECT followee_id FROM follows WHERE follower_id = ?)
  ORDER BY (SELECT COUNT(*) FROM follows f WHERE f.followee_id = u.id) DESC LIMIT 5`, req.user.id, req.user.id));
app.get('/search/users', (req) => db.all(`${USER} WHERE u.name LIKE ? OR p.handle LIKE ? LIMIT 10`, `%${req.query.q || ''}%`, `%${req.query.q || ''}%`));
app.get('/bookmarks', app.auth(), (req) => db.all(`${POST(req.user.id)} JOIN bookmarks b ON b.post_id = po.id AND b.user_id = ? ORDER BY po.id DESC LIMIT 50`, req.user.id));

// ----- posts -----
app.post('/posts', app.auth(), (req) => {
  const body = String(req.body.body || '').trim().slice(0, 1000); if (!body && !req.body.image) fail(400, 'Write something or add a photo');
  ensureProfile(req.user.id);
  const id = db.tx(() => { const r = db.run('INSERT INTO posts (user_id, body, image) VALUES (?,?,?)', req.user.id, body, req.body.image ? app.saveUpload(req.body.image) : null); tagPost(r.lastInsertRowid, body);
    for (const h of new Set((body.match(/@(\w{3,20})/g) || []).map((x) => x.slice(1)))) { const u = db.get('SELECT user_id FROM profiles WHERE handle = ?', h); if (u) notify(u.user_id, req.user.id, 'mention', r.lastInsertRowid); }
    return r.lastInsertRowid; });
  return app.created(db.get(`${POST(req.user.id)} WHERE po.id = ?`, id));
});
app.get('/posts/:id', (req) => {
  const p = db.get(`${POST(req.user?.id)} WHERE po.id = ?`, req.params.id) || fail(404, 'Post not found');
  p.commentList = db.all('SELECT c.*, u.name, u.avatar, pr.handle FROM comments c JOIN users u ON u.id = c.user_id LEFT JOIN profiles pr ON pr.user_id = u.id WHERE post_id = ? ORDER BY c.id', p.id);
  return p;
});
app.del('/posts/:id', app.auth(), (req) => { const r = db.run('DELETE FROM posts WHERE id = ? AND user_id = ?', req.params.id, req.user.id); if (!r.changes) fail(404, 'Post not found'); return { ok: true }; });
app.post('/posts/:id/like', app.auth(), (req) => {
  const p = db.get('SELECT * FROM posts WHERE id = ?', req.params.id) || fail(404, 'Post not found');
  const has = db.get('SELECT 1 FROM likes WHERE user_id = ? AND post_id = ?', req.user.id, p.id);
  if (has) db.run('DELETE FROM likes WHERE user_id = ? AND post_id = ?', req.user.id, p.id); else { db.run('INSERT INTO likes (user_id, post_id) VALUES (?,?)', req.user.id, p.id); notify(p.user_id, req.user.id, 'like', p.id); }
  return { liked: !has, likes: db.get('SELECT COUNT(*) n FROM likes WHERE post_id = ?', p.id).n };
});
app.post('/posts/:id/bookmark', app.auth(), (req) => {
  const has = db.get('SELECT 1 FROM bookmarks WHERE user_id = ? AND post_id = ?', req.user.id, req.params.id);
  has ? db.run('DELETE FROM bookmarks WHERE user_id = ? AND post_id = ?', req.user.id, req.params.id) : db.run('INSERT INTO bookmarks VALUES (?,?)', req.user.id, req.params.id);
  return { saved: !has };
});
app.post('/posts/:id/comments', app.auth(), (req) => {
  const p = db.get('SELECT * FROM posts WHERE id = ?', req.params.id) || fail(404, 'Post not found'); const body = String(req.body.body || '').trim().slice(0, 500); if (!body) fail(400, 'Comment is empty');
  db.run('INSERT INTO comments (post_id, user_id, body) VALUES (?,?,?)', p.id, req.user.id, body); notify(p.user_id, req.user.id, 'comment', p.id);
  return app.created({ ok: true });
});
app.del('/comments/:id', app.auth(), (req) => {
  const c = db.get('SELECT c.*, p.user_id post_owner FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ?', req.params.id) || fail(404, 'Comment not found');
  if (c.user_id !== req.user.id && c.post_owner !== req.user.id) fail(403, 'Not your comment'); db.run('DELETE FROM comments WHERE id = ?', c.id); return { ok: true };
});

// ----- people -----
app.get('/users/:handle', (req) => {
  const u = db.get(`${USER} WHERE p.handle = ?`, req.params.handle) || fail(404, 'User not found');
  u.followers = db.get('SELECT COUNT(*) n FROM follows WHERE followee_id = ?', u.id).n; u.following = db.get('SELECT COUNT(*) n FROM follows WHERE follower_id = ?', u.id).n;
  u.postsCount = db.get('SELECT COUNT(*) n FROM posts WHERE user_id = ?', u.id).n;
  u.isFollowing = !!(req.user && db.get('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?', req.user.id, u.id));
  u.followsYou = !!(req.user && db.get('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?', u.id, req.user.id));
  u.posts = db.all(`${POST(req.user?.id)} WHERE po.user_id = ?${req.query.media ? ' AND po.image IS NOT NULL' : ''}${cursor(req.query)} ORDER BY po.id DESC LIMIT 15`, u.id);
  return u;
});
app.get('/users/:handle/:list', (req) => {
  const u = db.get('SELECT user_id id FROM profiles WHERE handle = ?', req.params.handle) || fail(404, 'User not found');
  if (req.params.list === 'followers') return db.all(`${USER} JOIN follows f ON f.follower_id = u.id WHERE f.followee_id = ? ORDER BY f.created_at DESC`, u.id);
  if (req.params.list === 'following') return db.all(`${USER} JOIN follows f ON f.followee_id = u.id WHERE f.follower_id = ? ORDER BY f.created_at DESC`, u.id);
  fail(404, 'Not found');
});
app.post('/users/:id/follow', app.auth(), (req) => {
  const id = Number(req.params.id); if (id === req.user.id) fail(400, "You can't follow yourself");
  db.get('SELECT id FROM users WHERE id = ?', id) || fail(404, 'User not found');
  const has = db.get('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?', req.user.id, id);
  if (has) db.run('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?', req.user.id, id); else { db.run('INSERT INTO follows (follower_id, followee_id) VALUES (?,?)', req.user.id, id); notify(id, req.user.id, 'follow'); }
  return { following: !has };
});

// ----- notifications -----
app.get('/notifications', app.auth(), (req) => {
  const list = db.all(`SELECT n.*, u.name, u.avatar, p.handle, po.body post_body FROM notifications n JOIN users u ON u.id = n.actor_id LEFT JOIN profiles p ON p.user_id = u.id
    LEFT JOIN posts po ON po.id = n.post_id WHERE n.user_id = ? ORDER BY n.id DESC LIMIT 50`, req.user.id);
  db.run('UPDATE notifications SET seen = 1 WHERE user_id = ?', req.user.id); return list;
});
app.get('/notifications/count', app.auth(), (req) => db.get('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND seen = 0', req.user.id));

// ----- seed -----
if (db.fresh) db.tx(() => {
  const people = [['Ama Serwaa', 'ama@circle.test', 'amaserwaa', 'Photographer chasing light across Ghana 📷', 'av-ama', 'cv-lake', 'Kumasi'],
    ['Kwame Mensah', 'demo@circle.test', 'kwame', 'Building things for the web. Coffee, code, football.', 'av-kwame', 'cv-mountain', 'Accra'],
    ['Efua Asante', 'efua@circle.test', 'efuacodes', 'Security engineer · CTF player · tea over coffee', 'av-efua', 'cv-forest', 'Ho'],
    ['Yaw Darko', 'yaw@circle.test', 'yawtravels', 'Hiker. Weekend explorer. Always outside.', 'av-yaw', 'cv-valley', 'Takoradi'],
    ['Akua Boateng', 'akua@circle.test', 'akuadesigns', 'Product designer. Figma all day.', 'av-akua', 'cv-sunset', 'Accra']];
  const ids = people.map(([n, e, h, bio, av, cv, loc]) => { const id = seedUser(db, n, e, 'password', 'user', { avatar: `/img/${av}.jpg`, bio }); db.run('INSERT INTO profiles (user_id, handle, cover, location) VALUES (?,?,?,?)', id, h, `/img/${cv}.jpg`, loc); return id; });
  const P = [[0, 'Golden hour at the lake this morning. Worth the 5am alarm. #photography #sunrise', 'p-boats', 50], [3, 'Made it to the summit before the fog rolled in ⛰️ #hiking #weekend', 'p-summit', 46],
    [2, 'Just finished setting up Wazuh in my home lab. Alerts are flowing! #cybersecurity #homelab', null, 40], [4, 'Design tip: spacing is a feature. Give your layouts room to breathe. #design #figma', null, 33],
    [0, 'Forest light. #photography', 'p-forest', 30], [1, 'Shipped a new side project this weekend — a budgeting app with envelope categories. Feedback welcome! #buildinpublic', null, 26],
    [3, 'Purple flowers, wooden pier, no notifications. #travel', 'p-pier', 20], [2, 'Reminder: turn on two-factor authentication everywhere. Today. #cybersecurity', null, 15],
    [0, 'Sunbeams through the canopy. Nature does the lighting for free. #photography #nature', 'p-sunbeam', 10], [4, 'Lakeside reset ☀️ #weekend', 'p-tree-lake', 6], [1, 'Morning hike crew, who is in for Saturday? @yawtravels #hiking', null, 3]];
  const posts = P.map(([u, body, img, hoursAgo]) => { const id = db.run("INSERT INTO posts (user_id, body, image, created_at) VALUES (?,?,?,datetime('now', ?))", ids[u], body, img ? `/img/${img}.jpg` : null, `-${hoursAgo} hours`).lastInsertRowid; tagPost(id, body); return id; });
  for (const [a, b] of [[1, 0], [1, 2], [1, 3], [0, 1], [2, 1], [3, 1], [4, 0], [4, 1], [0, 3], [2, 4], [3, 0]]) db.run('INSERT INTO follows (follower_id, followee_id) VALUES (?,?)', ids[a], ids[b]);
  for (let i = 0; i < posts.length; i++) for (let k = 0; k < ids.length; k++) if ((i + k) % 3 !== 0) db.run('INSERT OR IGNORE INTO likes (user_id, post_id) VALUES (?,?)', ids[k], posts[i]);
  for (const [pi, ui, body] of [[0, 1, 'Stunning colours 😍'], [0, 3, 'Where is this?'], [2, 1, 'Nice! Which rules are you running?'], [5, 2, 'Love it — send me the link'], [10, 3, "I'm in! 🙌"]]) db.run('INSERT INTO comments (post_id, user_id, body) VALUES (?,?,?)', posts[pi], ids[ui], body);
  for (const [a, t, p] of [[0, 'follow', null], [2, 'comment', posts[5]], [3, 'comment', posts[10]], [4, 'like', posts[5]]]) db.run('INSERT INTO notifications (user_id, actor_id, type, post_id) VALUES (?,?,?,?)', ids[1], ids[a], t, p);
});

app.listen();
