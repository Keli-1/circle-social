const { api, html, raw, esc, toast, modal, ago, formData, fileToDataUrl, authView, actions, shell, requireUser } = UI;
let me = null;
async function loadMe() { me = UI.user ? await api('/me').catch(() => null) : null; }

// Linkify #tags, @mentions and URLs in already-escaped text.
const rich = (s) => raw(esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>')
  .replace(/(^|\s)#(\w{2,30})/g, '$1<a href="#/explore?tag=$2">#$2</a>').replace(/(^|\s)@(\w{3,20})/g, '$1<a href="#/u/$2">@$2</a>'));
const postHtml = (p) => html`<article class="post" data-act="open" data-id="${p.id}"><a href="#/u/${p.handle}" aria-label="${p.name}">${UI.avatar(p, 44)}</a><div>
  <div class="meta"><a href="#/u/${p.handle}">${p.name}</a><span class="muted small">${ago(p.created_at)} · @${p.handle}</span><span class="dots3">···</span></div>
  ${p.body ? html`<div class="text">${rich(p.body)}</div>` : ''}${p.image ? html`<img class="photo" loading="lazy" src="${p.image}" alt="Photo by ${p.name}">` : ''}
  <div class="bar-actions"><button data-act="comment" data-id="${p.id}" aria-label="Comments">💬 ${p.comments}</button>
    <button class="${p.liked ? 'on' : ''}" data-act="like" data-id="${p.id}" aria-label="Like">${p.liked ? '❤️' : '🤍'} <span>${p.likes}</span></button>
    <button class="${p.saved ? 'on' : ''}" data-act="save" data-id="${p.id}" aria-label="Bookmark">${p.saved ? '🔖' : '📑'}</button>
    <button data-act="share" data-id="${p.id}" aria-label="Copy link">↗</button>${me && me.id === p.user_id ? html`<button data-act="delete" data-id="${p.id}" aria-label="Delete">🗑</button>` : ''}</div></div></article>`;

const needLogin = () => { toast('Log in to do that', 'err'); location.hash = '#/login'; throw new Error('Please log in'); };
const postActions = (el, reload) => actions(el, {
  open: (a, e) => { if (e.target.closest('a,button')) return; location.hash = '#/post/' + a.dataset.id; },
  comment: (b) => { location.hash = '#/post/' + b.dataset.id; },
  like: async (b) => { if (!me) needLogin(); const r = await api.post(`/posts/${b.dataset.id}/like`); b.classList.toggle('on', r.liked); b.innerHTML = `${r.liked ? '❤️' : '🤍'} <span>${r.likes}</span>`; },
  save: async (b) => { if (!me) needLogin(); const r = await api.post(`/posts/${b.dataset.id}/bookmark`); b.classList.toggle('on', r.saved); b.textContent = r.saved ? '🔖' : '📑'; toast(r.saved ? 'Saved to bookmarks' : 'Removed from bookmarks'); },
  share: async (b) => { const url = `${location.origin}/#/post/${b.dataset.id}`; try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { prompt('Copy this link', url); } },
  delete: async (b) => { if (!confirm('Delete this post?')) return; await api.del('/posts/' + b.dataset.id); toast('Post deleted'); reload ? reload() : (location.hash = '#/'); },
  follow: async (b) => { if (!me) needLogin(); const r = await api.post(`/users/${b.dataset.id}/follow`); b.textContent = r.following ? 'Following' : 'Follow'; b.classList.toggle('primary', !r.following); toast(r.following ? 'Followed' : 'Unfollowed'); },
  more: async (b) => { b.disabled = true; const res = await api(b.dataset.url + (b.dataset.url.includes('?') ? '&' : '?') + 'before=' + b.dataset.before); const list = Array.isArray(res) ? res : res.posts;
    b.parentElement.insertAdjacentHTML('beforebegin', list.map((p) => String(postHtml(p))).join('')); if (list.length < 15) b.parentElement.remove(); else { b.dataset.before = list.at(-1).id; b.disabled = false; } },
});
const feedList = (list, url, empty) => html`${list.length ? list.map(postHtml) : empty}${list.length === 15 ? html`<div style="padding:16px" class="center"><button class="btn" data-act="more" data-url="${url}" data-before="${list.at(-1).id}">Load more</button></div>` : ''}`;

function composer() {
  return html`<form class="composer" id="compose">${UI.avatar(me, 44)}<div><textarea name="body" placeholder="What's new, ${me.name.split(' ')[0]}?" maxlength="1000" aria-label="New post"></textarea>
    <img id="prev" class="preview-img" hidden alt="Selected photo"><div class="row between"><label class="btn sm ghost" style="cursor:pointer">🖼 Photo<input type="file" name="photo" accept="image/*" hidden></label>
    <span class="row"><span class="muted small" id="chars">0/1000</span><button class="btn primary sm">✎ Post it!</button></span></div></div></form>`;
}
function bindComposer(el, after) {
  const f = el.querySelector('#compose'); if (!f) return; let img = null;
  f.body.oninput = () => (f.querySelector('#chars').textContent = `${f.body.value.length}/1000`);
  f.photo.onchange = async () => { try { img = await fileToDataUrl(f.photo.files[0]); const p = f.querySelector('#prev'); p.src = img; p.hidden = !img; } catch (e) { toast(e.message, 'err'); } };
  f.onsubmit = async (e) => { e.preventDefault(); const btn = f.querySelector('button.primary'); btn.disabled = true;
    try { await api.post('/posts', { body: f.body.value, image: img }); toast('Posted'); after(); } catch (err) { toast(err.message, 'err'); btn.disabled = false; } };
}

const stories = (list) => { const seen = new Set(); const st = [];
  for (const p of list) { if (p.image && !seen.has(p.handle)) { seen.add(p.handle); st.push(p); } if (st.length >= 4) break; }
  return st.length ? html`<div class="stories">${me ? html`<a class="story add" href="#/" onclick="setTimeout(()=>document.querySelector('#compose input[type=file]')?.click(),200)"><img src="${me.cover || '/img/cv-lake.jpg'}" alt=""><span class="plus">+</span><b>Add Story</b></a>` : html`<a class="story add" href="#/register"><img src="/img/cv-lake.jpg" alt=""><span class="plus">+</span><b>Join Circle</b></a>`}
    ${st.map((p) => html`<a class="story" href="#/post/${p.id}"><img src="${p.image}" alt=""><span class="ring">${UI.avatar(p, 34)}</span><b>${p.name}</b></a>`)}</div>` : ''; };

async function home(_, __, el) {
  if (!UI.user) { location.hash = '#/explore'; return; }
  await loadMe(); const list = await api('/feed');
  el.innerHTML = String(html`${stories(list)}${composer()}${feedList(list, '/feed', html`<div class="empty"><h3>Your feed is quiet</h3><p>Follow people to see their posts here.</p><a class="btn primary" href="#/explore">Explore Circle</a></div>`)}`);
  bindComposer(el, () => home(_, __, el)); postActions(el, () => home(_, __, el)); side();
}
async function explore(_, q, el) {
  await loadMe(); const url = '/explore?' + new URLSearchParams(q); const [list, users] = await Promise.all([api(url), q.q ? api('/search/users?q=' + encodeURIComponent(q.q)) : []]);
  el.innerHTML = String(html`<div class="page-title"><form id="s"><input name="q" placeholder="Search Circle" value="${q.q || ''}" aria-label="Search"></form></div>
  ${!q.q && !q.tag ? stories(list) : ''}${q.tag ? html`<h2 class="mt">#${q.tag}</h2>` : ''}${users.length ? html`<div class="side-card mt"><h3>People</h3>${users.map((u) => html`<a class="who" href="#/u/${u.handle}" style="color:inherit">${UI.avatar(u, 40)}<div><b>${u.name}</b><div class="muted small">@${u.handle}</div></div></a>`)}</div>` : ''}
  ${!UI.user ? html`<div class="side-card mt row between"><span><b>Join Circle</b><br><span class="muted small">Share moments with your people.</span></span><a class="btn primary" href="#/register">Sign up</a></div>` : ''}
  <div class="mt">${feedList(list, url, html`<div class="empty">Nothing here yet.</div>`)}</div>`);
  el.querySelector('#s').onsubmit = (e) => { e.preventDefault(); location.hash = '#/explore?q=' + encodeURIComponent(e.target.q.value); };
  postActions(el, () => explore(_, q, el)); side();
}
async function post({ id }, _, el) {
  await loadMe(); const p = await api('/posts/' + id);
  el.innerHTML = String(html`<div class="page-title row"><a href="javascript:history.back()" class="btn sm ghost" aria-label="Back">←</a><h1>Post</h1></div>${postHtml(p)}
  ${me ? html`<form class="composer" id="cf">${UI.avatar(me, 44)}<div class="row"><input name="body" placeholder="Write a reply" required maxlength="500" class="grow" style="flex:1" aria-label="Reply"><button class="btn primary sm">Reply</button></div></form>` : ''}
  <div>${p.commentList.map((c) => html`<div class="comment"><a href="#/u/${c.handle}">${UI.avatar(c, 36)}</a><div><a href="#/u/${c.handle}" style="color:inherit"><b>${c.name}</b></a> <span class="muted small">@${c.handle} · ${ago(c.created_at)}</span><div>${rich(c.body)}</div></div>
    ${me && (me.id === c.user_id || me.id === p.user_id) ? html`<button class="btn sm ghost" data-act="delc" data-id="${c.id}" aria-label="Delete comment">×</button>` : html`<span></span>`}</div>`)}</div>`);
  el.querySelector('#cf')?.addEventListener('submit', async (e) => { e.preventDefault(); try { await api.post(`/posts/${id}/comments`, formData(e.target)); post({ id }, _, el); } catch (err) { toast(err.message, 'err'); } });
  postActions(el, () => (location.hash = '#/')); actions(el, { delc: async (b) => { await api.del('/comments/' + b.dataset.id); post({ id }, _, el); }, open: () => {} });
  side();
}
async function profile({ handle }, q, el) {
  await loadMe(); const url = `/users/${handle}${q.tab === 'media' ? '?media=1' : ''}`; const u = await api(url);
  const isMe = me && me.id === u.id;
  el.innerHTML = String(html`<div class="page-title"><h1>${u.name}</h1><span class="muted small">${u.postsCount} posts</span></div>
  <div class="cover">${u.cover ? html`<img src="${u.cover}" alt="">` : ''}</div>
  <div class="profile-head"><div class="row between" style="align-items:end">${UI.avatar(u, 112)}${isMe ? html`<button class="btn" data-act="edit">Edit profile</button>` : html`<button class="btn ${u.isFollowing ? '' : 'primary'}" data-act="follow" data-id="${u.id}">${u.isFollowing ? 'Following' : 'Follow'}</button>`}</div>
    <div><h2 style="margin:0">${u.name}</h2><span class="muted">@${u.handle}</span>${u.followsYou ? html` <span class="badge">Follows you</span>` : ''}</div>${u.bio ? html`<p style="margin:0">${rich(u.bio)}</p>` : ''}
    <div class="row muted small">${u.location ? html`<span>📍 ${u.location}</span>` : ''}${u.website ? html`<a href="${u.website}" target="_blank" rel="noopener">🔗 ${u.website.replace(/^https?:\/\//, '')}</a>` : ''}<span>📅 Joined ${new Date(u.created_at.replace(' ', 'T') + 'Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</span></div>
    <div class="row small"><a href="#" data-act="list" data-l="following" style="color:inherit"><b>${u.following}</b> Following</a><a href="#" data-act="list" data-l="followers" style="color:inherit"><b>${u.followers}</b> Followers</a></div></div>
  <div class="tabs mt" style="padding:0"><a class="${q.tab !== 'media' ? 'on' : ''}" href="#/u/${handle}">Posts</a><a class="${q.tab === 'media' ? 'on' : ''}" href="#/u/${handle}?tab=media">Media</a></div>
  ${q.tab === 'media' ? html`<div class="media-grid">${u.posts.map((p) => html`<a href="#/post/${p.id}"><img loading="lazy" src="${p.image}" alt=""></a>`)}</div>` : feedList(u.posts, `/users/${handle}`, html`<div class="empty">No posts yet.</div>`)}`);
  postActions(el, () => profile({ handle }, q, el));
  actions(el, {
    list: async (a) => { const people = await api(`/users/${handle}/${a.dataset.l}`); modal(String(html`<h2 style="text-transform:capitalize">${a.dataset.l}</h2>${people.length ? people.map((p) => html`<a class="who" href="#/u/${p.handle}" style="color:inherit" onclick="document.querySelector('.modal-bg').remove()">${UI.avatar(p, 40)}<div><b>${p.name}</b><div class="muted small">@${p.handle}</div></div></a>`) : html`<p class="muted">Nobody yet.</p>`}`)); },
    edit: () => modal(String(html`<form id="ef" class="stack"><h2>Edit profile</h2><label>Name<input name="name" value="${u.name}" required></label><label>Handle<input name="handle" value="${u.handle}" required pattern="[A-Za-z0-9_]{3,20}"></label>
      <label>Bio<textarea name="bio" maxlength="200">${u.bio || ''}</textarea></label><div class="row"><label class="grow">Location<input name="location" value="${u.location || ''}"></label><label class="grow">Website<input name="website" type="url" value="${u.website || ''}"></label></div>
      <div class="row"><label class="grow">Profile photo<input name="av" type="file" accept="image/*"></label><label class="grow">Cover photo<input name="cv" type="file" accept="image/*"></label></div><button class="btn primary">Save</button></form>`),
    { onMount: (m, close) => m.querySelector('#ef').onsubmit = async (e) => { e.preventDefault(); const f = e.target; const d = formData(f); delete d.av; delete d.cv;
      try { const a = f.av.files[0], c = f.cv.files[0]; if (a) d.avatar = await fileToDataUrl(a); if (c) d.cover = await fileToDataUrl(c); const r = await api.put('/me', d);
        const s = UI.S.session; s.user = { ...s.user, name: r.name, avatar: r.avatar }; UI.S.session = s; close(); toast('Profile updated'); location.hash = '#/u/' + r.handle; shell(); } catch (err) { toast(err.message, 'err'); } } }),
  });
  side();
}
async function notifications(_, __, el) {
  requireUser(); await loadMe(); const list = await api('/notifications'); badge();
  const text = { like: 'liked your post', comment: 'replied to your post', follow: 'followed you', mention: 'mentioned you' };
  const icon = { like: '❤️', comment: '💬', follow: '👤', mention: '@' };
  el.innerHTML = String(html`<div class="page-title"><h1>Notifications</h1></div>${list.length ? list.map((n) => html`<a class="notif ${n.seen ? '' : 'new'}" href="${n.post_id ? '#/post/' + n.post_id : '#/u/' + n.handle}" style="color:inherit"><span style="font-size:1.4rem">${icon[n.type]}</span>
    <div><div class="row" style="gap:8px">${UI.avatar(n, 32)}<span><b>${n.name}</b> ${text[n.type]} <span class="muted small">· ${ago(n.created_at)}</span></span></div>${n.post_body ? html`<p class="muted small" style="margin:6px 0 0">${n.post_body.slice(0, 140)}</p>` : ''}</div></a>`)
    : html`<div class="empty">No notifications yet.</div>`}`); side();
}
async function bookmarks(_, __, el) {
  requireUser(); await loadMe(); const list = await api('/bookmarks');
  el.innerHTML = String(html`<div class="page-title"><h1>Bookmarks</h1></div>${list.length ? list.map(postHtml) : html`<div class="empty">Save posts with 📑 to find them here.</div>`}`);
  postActions(el, () => bookmarks(_, __, el)); side();
}

async function side() {
  const right = document.getElementById('right');
  const [trends, sugg, people] = await Promise.all([api('/trends'), me ? api('/suggestions') : [], api('/search/users?q=')]);
  const contacts = people.filter((u) => !me || u.id !== me.id).slice(0, 8);
  right.innerHTML = String(html`${sugg.length ? html`<div class="rsec"><span>Suggestions</span><b class="nb">${sugg.length}</b></div>${sugg.slice(0, 2).map((u) => html`<div class="req side-card"><div class="row" style="flex-wrap:nowrap;gap:10px"><a href="#/u/${u.handle}">${UI.avatar(u, 38)}</a><span class="small"><a href="#/u/${u.handle}" style="color:inherit"><b>${u.name}</b></a> is active on Circle — follow to see their posts</span></div>
      <div class="req__btns"><button class="btn sm primary" data-act="follow" data-id="${u.id}">Follow</button><button class="btn sm ghost" onclick="this.closest('.req').remove()">Dismiss</button></div></div>`)}` : ''}
    <div class="rsec"><span>People</span><b class="nb grey">${contacts.length}</b></div>
    <div class="side-card contacts">${contacts.map((u) => html`<a href="#/u/${u.handle}">${UI.avatar(u, 34)}<b>${u.name}</b><span>···</span></a>`)}</div>
    <div class="rsec"><span>Trending</span></div>
    <div class="side-card">${trends.slice(0, 5).map((t) => html`<a href="#/explore?tag=${t.tag}" class="trend"><b>#${t.tag}</b><span class="muted small">${t.n} posts</span></a>`)}</div>
    <p class="muted small" style="padding:0 6px">© Circle · Photos from Unsplash</p>`);
  postActions(right);
  const mc = document.getElementById('mecard');
  mc.innerHTML = me ? String(html`<a class="mecard side-card" href="#/u/${me.handle}">${UI.avatar(me, 42)}<div><b>${me.name}</b><small>@${me.handle}</small></div></a>`)
    : String(html`<a class="mecard side-card" href="#/login"><span class="avatar ph" style="width:42px;height:42px;display:grid;place-items:center">?</span><div><b>Welcome</b><small>Log in to join in</small></div></a>`);
  const inv = document.getElementById('invite'); const tag = trends[0]?.tag;
  inv.innerHTML = String(html`<div class="rsec"><span>${me ? 'Discover' : 'Invitation'}</span><b class="nb red">1</b></div>
    <div class="invite side-card"><div class="invite__img"><img src="/img/cv-mountain.jpg" alt=""><b>${tag ? html`Explore #${tag}` : 'Share your moments'}</b></div>
    <div class="row between"><a class="btn sm primary" href="${tag ? '#/explore?tag=' + tag : '#/register'}">${me ? 'Explore now' : 'Accept invitation'}</a><span class="muted">✕</span></div></div>`);
}
async function badge() {
  const b = document.getElementById('ncount'); if (!UI.user) { b.hidden = true; return; }
  const r = await api('/notifications/count').catch(() => ({ n: 0 })); b.hidden = !r.n; b.textContent = r.n;
}
setInterval(badge, 20000);

UI.router({
  '/': home, '/explore': explore, '/post/:id': post, '/u/:handle': profile, '/notifications': notifications, '/bookmarks': bookmarks,
  '/me': async () => { requireUser(); await loadMe(); location.hash = '#/u/' + me.handle; },
  '/profile': async () => { requireUser(); await loadMe(); location.hash = '#/u/' + me.handle; },
  '/login': () => html`<div class="auth-wrap">${authView({ title: 'Log in to Circle', demo: [{ label: 'Kwame (demo)', email: 'demo@circle.test' }, { label: 'Ama', email: 'ama@circle.test' }], onDone: () => { location.hash = '#/'; badge(); } })}</div>`,
  '/register': () => html`<div class="auth-wrap">${authView({ mode: 'register', onDone: () => { location.hash = '#/explore'; toast('Welcome! Follow a few people to fill your feed.'); } })}</div>`,
}, { before: () => { shell(); badge(); } });
