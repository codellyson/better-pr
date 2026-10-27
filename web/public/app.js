const $ = (selector) => document.querySelector(selector);
const app = $('#app');
const state = { boot: null, requests: [], runs: [], errors: [], verifiedAt: null, loading: false, selected: null, preview: null, runPreview: null, query: '', providerFilter: 'all', repoQuery: '', repoProvider: 'github', repoOpenGroups: new Set(), repositories: {}, repoPages: {}, repoLoading: {}, repoErrors: {}, message: '' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[c]);
const short = sha => sha ? esc(sha.slice(0, 9)) : '—';
const time = t => t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—';
const ago = t => { if (!t) return '—'; const s = Math.max(0, Math.floor((Date.now() - new Date(t).getTime()) / 1000)); return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s/60)}m ago` : s < 86400 ? `${Math.floor(s/3600)}h ago` : `${Math.floor(s/86400)}d ago`; };
const href = url => /^https:\/\/(github\.com|gitlab\.com)\//.test(url || '') ? esc(url) : '#';

async function call(path, options = {}) {
  const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.method && options.method !== 'GET' ? { 'X-CSRF-Token': state.boot?.csrf || '' } : {}) };
  const res = await fetch(path, { credentials: 'same-origin', ...options, headers: { ...headers, ...options.headers } });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
const current = () => location.hash.slice(1) || 'workspace';
function message(text) { state.message = text; render(); }
function frame(content, active = current()) {
  const { member } = state.boot;
  return `<div class="shell"><aside class="sidebar"><a class="brand" href="#workspace" aria-label="Weaver workspace"><strong>Weaver</strong></a>
    <nav class="nav" aria-label="Main navigation"><button data-nav="workspace" class="${active === 'workspace' ? 'active' : ''}" ${active === 'workspace' ? 'aria-current="page"' : ''}>Workspace</button><button data-nav="history" class="${active === 'history' ? 'active' : ''}" ${active === 'history' ? 'aria-current="page"' : ''}>Run history</button><button data-nav="accounts" class="${active === 'accounts' ? 'active' : ''}" ${active === 'accounts' ? 'aria-current="page"' : ''}>Accounts</button></nav>
    <div class="sidebar-foot"><strong>${esc(member.name)}</strong>${esc(member.role)} · shared workspace</div></aside><main class="main">${state.message ? `<div class="notice" role="status">${esc(state.message)} <button class="btn small quiet" data-action="dismiss">Dismiss</button></div>` : ''}${content}</main></div>`;
}
function heading(kicker, title, subtitle, action = '') { return `${kicker ? `<div class="topline">${kicker}</div>` : ''}<div class="heading"><div><h1>${title}</h1><p>${subtitle}</p></div><div class="actions">${action}</div></div>`; }
function statusClass(run) { return ['failed','needs_confirmation'].includes(run.state) ? run.state : run.state.startsWith('waiting') ? 'pending' : ''; }
function runLabel(run) { return ({ waiting_source:'Waiting for checks', merging_target:'Merging to dev', waiting_target:'Verifying dev', creating_promotion:'Opening promotion', waiting_promotion:'Promotion checks', merging_prod:'Merging to prod', waiting_prod:'Verifying prod', needs_confirmation:'Review needed', stopped:'Stopped', failed:'Needs attention', done:run.outcome === 'live_prod' ? 'Live on prod' : 'Done on dev' })[run.state] || run.state; }

function repositoryPicker() {
  const connected = state.boot.identities.map(i => i.provider);
  const watched = new Set(state.boot.watches.map(w => `${w.provider}|${w.path}`));
  const provider = connected.includes(state.repoProvider) ? state.repoProvider : connected[0];
  const available = (state.repositories[provider]?.items || [])
    .filter(repo => !watched.has(`${repo.provider}|${repo.path}`))
    .filter(repo => repo.path.toLowerCase().includes(state.repoQuery.toLowerCase()))
    .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
  const groups = new Map();
  for (const repo of available) {
    const parent = repo.path.slice(0, repo.path.lastIndexOf('/'));
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent).push(repo);
  }
  const loading = state.repoLoading[provider];
  const hasMore = state.repositories[provider]?.hasMore;
  const groupRows = [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([parent, repos]) => {
    const key = `${provider}|${parent}`;
    const expanded = !!state.repoQuery || state.repoOpenGroups.has(key);
    const visible = expanded ? repos : repos.slice(0, 5);
    return `<section class="repo-group" aria-label="${esc(parent)} repositories"><div class="repo-parent"><h3 class="repo-parent-name">${esc(parent)}</h3><span class="repo-parent-count">${repos.length} ${repos.length === 1 ? 'repository' : 'repositories'} loaded</span></div><div class="repo-children">${visible.map(repo => `<div class="repo-item"><div class="repo-item-main"><strong>${esc(repo.path.slice(parent.length + 1))}</strong><span>${repo.private ? 'Private' : 'Public'} · Updated ${ago(repo.updatedAt)}</span></div>${state.boot.member.role === 'admin' ? `<button class="btn small" data-watch-repo="${esc(repo.provider)}|${esc(repo.path)}" aria-label="Add ${esc(repo.path)} to workspace">Add</button>` : ''}</div>`).join('')}</div>${repos.length > 5 && !state.repoQuery ? `<button type="button" class="repo-show-more" data-toggle-parent="${esc(key)}" aria-expanded="${expanded}">${expanded ? `Show fewer ${esc(parent)} repositories` : `Show all ${repos.length} ${esc(parent)} repositories`}</button>` : ''}</section>`;
  }).join('');
  return `<section class="repository-picker surface pad" aria-labelledby="add-repositories-title">
    <div class="picker-heading"><div><h2 id="add-repositories-title">Add repositories</h2><p class="subtle">Browse by owner or group, then choose the projects your team will see.</p></div></div>
    ${connected.length ? `<div class="repo-tabs" role="group" aria-label="Code host">${connected.map(p => `<button type="button" class="repo-tab ${p === provider ? 'active' : ''}" data-repo-provider="${p}" aria-pressed="${p === provider}"><span class="dot ${p}"></span>${p === 'github' ? 'GitHub' : 'GitLab'}</button>`).join('')}</div>
      <div class="repo-picker-toolbar"><label class="visually-hidden" for="repo-search">Search loaded ${provider === 'github' ? 'GitHub' : 'GitLab'} repositories</label><input id="repo-search" class="field repo-search" type="search" placeholder="Search loaded repositories" value="${esc(state.repoQuery)}"><span class="subtle">Connected as ${esc(state.boot.identities.find(i => i.provider === provider)?.login || '')}</span></div>` : '<div class="empty">Connect GitHub or GitLab below to browse repositories.</div>'}
    ${state.repoErrors[provider] ? `<div class="notice error">Could not load ${provider === 'github' ? 'GitHub' : 'GitLab'} repositories: ${esc(state.repoErrors[provider])} <button class="btn small" data-retry-repos="${provider}">Retry</button></div>` : ''}
    ${connected.length ? `<div class="repo-list">${groupRows || `<div class="repo-empty">${loading ? 'Loading repositories…' : state.repoQuery ? 'No matches in the repositories loaded so far.' : 'No repositories available from this account.'}</div>`}</div>
      <div class="repo-picker-footer">${hasMore ? `<button class="btn small quiet" data-more-repos="${provider}" ${loading ? 'disabled' : ''}>Load more from ${provider === 'github' ? 'GitHub' : 'GitLab'}</button>` : ''}</div>` : ''}
    ${state.boot.member.role === 'admin' ? `<details class="manual-add"><summary>Can't find a repository?</summary><p class="subtle">Load more above or enter its full owner/repository path.</p><form id="watch-form" class="inline-form"><select class="field" name="provider" aria-label="Provider" style="max-width:125px"><option value="github">GitHub</option><option value="gitlab">GitLab</option></select><input class="field" name="repo" placeholder="owner/repository" required><button class="btn">Add</button></form></details>` : '<p class="subtle">Ask an admin to add repositories to the shared workspace.</p>'}</section>`;
}

function watchedRepositories() {
  const groups = new Map();
  for (const watch of state.boot.watches) {
    const parent = watch.path.slice(0, watch.path.lastIndexOf('/'));
    const key = `${watch.provider}|${parent}`;
    if (!groups.has(key)) groups.set(key, { provider: watch.provider, parent, watches: [] });
    groups.get(key).watches.push(watch);
  }
  return `<div class="watched-list surface">${[...groups.values()].sort((a, b) => a.parent.localeCompare(b.parent)).map(group => `<section class="watched-group" aria-label="${esc(group.parent)} watched repositories"><div class="watched-parent"><span class="dot ${group.provider}"></span><strong>${esc(group.parent)}</strong><span>${group.provider === 'github' ? 'GitHub' : 'GitLab'} · ${group.watches.length} ${group.watches.length === 1 ? 'repository' : 'repositories'}</span></div><div class="watched-children">${group.watches.map(w => `<div class="repo-item"><div class="repo-item-main"><strong>${esc(w.path.slice(group.parent.length + 1))}</strong></div>${state.boot.member.role === 'admin' ? `<button class="btn small quiet" data-remove-watch="${esc(w.provider)}|${esc(w.path)}" aria-label="Remove ${esc(w.path)} from workspace">Remove</button>` : ''}</div>`).join('')}</div></section>`).join('')}</div>`;
}

async function loadRepositoryPage(provider, page = 1) {
  if (state.repoLoading[provider]) return;
  state.repoLoading[provider] = true; state.repoErrors[provider] = '';
  render();
  try {
    const result = await call(`/api/repositories?provider=${provider}&page=${page}`);
    const previous = page > 1 ? state.repositories[provider]?.items || [] : [];
    state.repositories[provider] = { items: [...previous, ...result.items], hasMore: result.hasMore };
    state.repoPages[provider] = page;
  } catch (error) { state.repoErrors[provider] = error.message; }
  finally { state.repoLoading[provider] = false; render(); }
}

function loadConnectedRepositories() {
  if (!state.boot?.signedIn) return;
  if (current() !== 'accounts') return;
  for (const identity of state.boot.identities) {
    if (!state.repositories[identity.provider] && !state.repoLoading[identity.provider] && !state.repoErrors[identity.provider])
      loadRepositoryPage(identity.provider);
  }
}

function renderWorkspace() {
  const active = state.runs.filter(r => !['done','failed','stopped','needs_confirmation'].includes(r.state));
  const attention = state.runs.filter(r => ['failed','needs_confirmation'].includes(r.state));
  const q = state.query.toLowerCase();
  const filtered = state.requests.filter(r => (state.providerFilter === 'all' || r.provider === state.providerFilter) && (!q || `${r.title} ${r.repo} ${r.author} ${r.number}`.toLowerCase().includes(q)));
  const disconnected = state.boot.watches.filter(w => !state.boot.identities.some(i => i.provider === w.provider));
  const activeRows = active.map(r => `<div class="row surface"><div><div class="row-title"><span class="dot ${r.provider}"></span><span class="truncate">${esc(r.title)}</span></div><div class="meta"><span>${esc(r.repo)} #${r.number}</span><span>Shipped by ${esc(r.startedByName)}</span><span>${ago(r.created_at)}</span></div></div><div class="actions"><span class="status ${statusClass(r)}">${runLabel(r)}</span><button class="btn small" data-run="${r.id}">View run</button></div></div>`).join('');
  const parents = new Map();
  for (const request of filtered) {
    const parent = request.repo.slice(0, request.repo.lastIndexOf('/'));
    const key = `${request.provider}|${parent}`;
    if (!parents.has(key)) parents.set(key, { provider: request.provider, parent, repos: new Map() });
    const group = parents.get(key);
    if (!group.repos.has(request.repo)) group.repos.set(request.repo, []);
    group.repos.get(request.repo).push(request);
  }
  const requestRows = [...parents.values()].map(group => `<section class="request-parent" aria-label="${esc(group.parent)} ${group.provider === 'github' ? 'GitHub' : 'GitLab'} requests"><div class="request-parent-head"><span class="dot ${group.provider}"></span><h3>${esc(group.parent)}</h3><span>${group.provider === 'github' ? 'GitHub' : 'GitLab'}</span></div>${[...group.repos].map(([repo, requests]) => `<div class="request-repo"><h4>${esc(repo.slice(group.parent.length + 1))}<span>${requests.length} open</span></h4>${requests.map(r => `<div class="row request-row"><div><div class="row-title"><span>#${r.number} ${esc(r.title)}</span></div><div class="meta"><span>${esc(r.source)} → ${esc(r.target)}</span><span>${esc(r.author)}</span><span>${ago(r.updatedAt)}</span></div></div><div class="actions">${r.draft ? '<span class="status">Draft</span>' : ''}<button class="btn small" data-request="${esc(r.provider)}|${esc(r.repo)}|${r.number}" aria-label="Review #${r.number} in ${esc(r.repo)}">Review</button></div></div>`).join('')}</div>`).join('')}</section>`).join('');
  if (!state.boot.watches.length && !state.runs.length) return frame(`${heading('','Workspace','Add a repository to see its open requests and ship from one place.')}
    <section class="workspace-empty" aria-labelledby="workspace-empty-title"><h2 id="workspace-empty-title">Choose what your team works on</h2><p>Connect a repository to bring its open requests into this workspace.</p><button class="btn primary" data-nav="accounts">Choose repositories</button></section>`);
  if (!state.requests.length && !active.length && !attention.length) return frame(`${heading('','Workspace',`${state.boot.watches.length} ${state.boot.watches.length === 1 ? 'repository' : 'repositories'} in this workspace · Verified ${state.verifiedAt ? ago(state.verifiedAt) : '—'}`)}
    ${state.errors.map(x => `<div class="notice error">${esc(x)} <a href="#accounts" class="link">Check account</a></div>`).join('')}
    ${disconnected.length ? `<div class="banner">${disconnected.length} watched ${disconnected.length === 1 ? 'repository needs' : 'repositories need'} a connected provider identity. <a class="link" href="#accounts">Connect in Accounts →</a></div>` : ''}
    <section class="workspace-empty" aria-labelledby="workspace-empty-title"><h2 id="workspace-empty-title">${state.errors.length ? 'Some requests could not be loaded' : 'No open requests right now'}</h2><p>${state.errors.length ? 'Check the account connection, then refresh the workspace.' : 'Weaver will show new requests from your watched repositories here.'}</p><div class="actions"><button class="btn primary" data-nav="accounts">Manage repositories</button><button class="btn quiet" data-action="refresh">Refresh requests</button></div></section>`);
  return frame(`${heading('','Workspace',`${state.requests.length} open ${state.requests.length === 1 ? 'request' : 'requests'} · ${active.length} moving · ${attention.length} need attention`,`<button class="btn" data-action="refresh">Refresh</button>`)}
    ${state.errors.map(x => `<div class="notice error">${esc(x)} <a href="#accounts" class="link">Check account</a></div>`).join('')}
    ${disconnected.length ? `<div class="banner">${disconnected.length} watched ${disconnected.length === 1 ? 'repository needs' : 'repositories need'} a connected provider identity. <a class="link" href="#accounts">Connect in Accounts →</a></div>` : ''}
    ${attention.length ? `<div class="section-head"><h2>Needs attention</h2></div><div class="list">${attention.map(r => `<div class="row surface"><div><div class="row-title"><span class="dot ${r.provider}"></span><span class="truncate">${esc(r.title)}</span></div><div class="meta">${esc(r.error || r.events.at(-1)?.message || 'Review this run')}</div></div><button class="btn small" data-run="${r.id}">Inspect</button></div>`).join('')}</div>` : ''}
    ${active.length ? `<div class="section-head"><h2>In motion</h2><span>Runs continue when you leave</span></div><div class="list">${activeRows}</div>` : ''}
    <div class="section-head"><h2>Open requests</h2><span>Verified ${state.verifiedAt ? ago(state.verifiedAt) : '—'}</span></div>
    ${state.requests.length ? `<div class="toolbar"><label class="visually-hidden" for="search">Search requests</label><input id="search" class="field" type="search" placeholder="Search title, repo, author…" value="${esc(state.query)}"><label class="visually-hidden" for="provider-filter">Filter host</label><select id="provider-filter" class="field"><option value="all">All hosts</option><option value="github" ${state.providerFilter === 'github' ? 'selected' : ''}>GitHub</option><option value="gitlab" ${state.providerFilter === 'gitlab' ? 'selected' : ''}>GitLab</option></select></div>` : ''}
    <div class="list" id="request-list">${requestRows || `<div class="empty"><strong>No matching requests</strong>Clear the search or choose another host.</div>`}</div>`);
}

function renderRequest() {
  const item = state.selected;
  if (!item) return frame(heading('Request / review','Loading request…','Checking the current provider state.'));
  const checkState = item.checks?.state || 'missing';
  const canShip = !item.draft && item.mergeable === true && checkState === 'passed' && item.target === 'dev';
  const files = (item.files || []).map(f => `<details class="file"><summary>${esc(f.status)} · ${esc(f.path)} ${f.additions != null ? `<span class="subtle">+${f.additions} −${f.deletions}</span>` : ''}</summary>${f.patch ? `<pre>${esc(f.patch)}</pre>` : '<p class="subtle">Patch unavailable from provider.</p>'}</details>`).join('');
  const commits = (item.commits || []).map(c => `<div class="file"><code>${short(c.sha)}</code> ${esc(c.title)}</div>`).join('');
  const review = Array.isArray(item.reviews) ? item.reviews.map(r => `${esc(r.author)}: ${esc(r.state)}`).join(', ') || 'No reviews yet' : item.reviews?.approved ? 'Approved' : `${item.reviews?.approvalsLeft ?? '?'} approvals remaining`;
  return frame(`${heading(`${esc(item.provider)} / ${esc(item.repo)} / #${item.number}`,esc(item.title),`${esc(item.source)} → ${esc(item.target)} · opened by ${esc(item.author)}`,`<button class="btn quiet" data-nav="workspace">← Workspace</button><a class="btn" href="${href(item.url)}" target="_blank" rel="noopener noreferrer">Open in ${esc(item.provider)}</a>`)}
    <div class="detail-grid"><section class="surface pad"><h2>Review</h2><dl class="facts"><dt>Head</dt><dd><code>${short(item.headSHA)}</code></dd><dt>Merge</dt><dd>${esc(item.mergeStatus || (item.mergeable ? 'Mergeable' : 'Checking…'))}</dd><dt>Checks</dt><dd><span class="status ${checkState === 'failed' ? 'failed' : checkState === 'pending' ? 'pending' : ''}">${esc(checkState)}</span> ${(item.checks?.entries || []).map(x => esc(x.name)).join(', ')}</dd><dt>Reviews</dt><dd>${review}</dd><dt>Verified</dt><dd>${time(item.verifiedAt)}</dd></dl>
      ${item.description ? `<h3>Description</h3><p class="subtle">${esc(item.description).replace(/\n/g,'<br>')}</p>` : ''}
      <h3>${(item.files || []).length} changed files</h3>${files || '<p class="subtle">No file details returned.</p>'}
      <h3>${(item.commits || []).length} commits</h3>${commits || '<p class="subtle">No commits returned.</p>'}</section>
      <aside class="surface pad"><h2>Ship this request</h2><p class="subtle">Weaver waits for checks, merges with your connected ${esc(item.provider)} identity, and records every step.</p>
        ${item.draft ? '<div class="notice">This is a draft. Mark it ready on the provider first.</div>' : ''}
        ${item.mergeable === false ? '<div class="notice error">The provider says this request cannot merge yet.</div>' : ''}
        ${checkState !== 'passed' ? `<div class="notice">Checks are ${esc(checkState)}. Refresh after they pass.</div>` : ''}
        ${item.target !== 'dev' ? '<div class="notice">This release ships requests targeting dev.</div>' : ''}
        <div class="stack"><button class="btn primary" data-action="ship-dev" ${canShip ? '' : 'disabled'}>Ship to dev</button><button class="btn" data-action="preview-prod" ${canShip ? '' : 'disabled'}>Dev, then production</button></div>
        ${state.preview ? `<div class="notice" role="region" aria-label="Production preview"><strong>Production preview</strong><p>Dev: <code>${short(state.preview.devSHA)}</code><br>Production: <code>${short(state.preview.prodSHA)}</code></p><p>${state.preview.aheadBy} commits on dev would reach production, including unrelated work.</p><ul class="preview-list">${state.preview.ridingCommits.map(c => `<li><code>${short(c.sha)}</code> ${esc(c.title)}</li>`).join('')}</ul><button class="btn primary" data-action="ship-prod">Confirm and ship to production</button></div>` : ''}
      </aside></div>`, 'request');
}

function renderRun() {
  const run = state.selected;
  if (!run) return frame(heading('Run / detail','Loading run…','Reading the durable event log.'));
  const stages = run.destination === 'prod' ? ['MR / PR','Dev','Dev checks','Promotion','Production','Prod checks'] : ['MR / PR','Dev','Dev checks'];
  const order = { waiting_source:0,merging_target:1,waiting_target:2,creating_promotion:3,waiting_promotion:3,merging_prod:4,waiting_prod:5,done:stages.length };
  const index = order[run.state] ?? Math.max(0, Math.min(stages.length - 1, run.events.length - 1));
  const route = stages.map((s,i) => `<div class="station ${i < index ? 'done' : i === index ? 'current' : ''}">${s}</div>`).join('');
  return frame(`${heading(`${esc(run.provider)} / ${esc(run.repo)} / #${run.number}`,esc(run.title),`Started by ${esc(run.startedByName)} · ${ago(run.created_at)}`,`<button class="btn quiet" data-nav="workspace">← Workspace</button><button class="btn" data-action="refresh">↻ Refresh</button>`)}
    <section class="surface pad route-card"><div class="eyebrow">Current position</div><h2>${runLabel(run)}</h2><div class="timeline" aria-label="Run progress">${route}</div></section>
    <div class="detail-grid"><section class="surface pad">
      ${run.error ? `<div class="notice error" role="alert">${esc(run.error)}</div>` : ''}<p class="subtle">${esc(run.events.at(-1)?.message || '')}</p>
      ${run.state === 'needs_confirmation' && !run.merged_sha ? `<button class="btn" data-request="${esc(run.provider)}|${esc(run.repo)}|${run.number}">Review request again</button>` : ''}
      ${run.state === 'failed' && run.merged_sha && (run.destination === 'dev' || run.promotion_sha) ? `<button class="btn" data-action="recheck-run">Recheck provider result</button>` : ''}
      ${['needs_confirmation','failed'].includes(run.state) && run.destination === 'prod' && run.merged_sha && !run.promotion_sha && !run.stop_requested ? `<button class="btn" data-action="review-run-prod">Review current production route</button>${state.runPreview ? `<div class="notice"><strong>Confirm current heads</strong><p>Dev <code>${short(state.runPreview.devSHA)}</code> → production <code>${short(state.runPreview.prodSHA)}</code></p><p>${state.runPreview.aheadBy} commits would move to production.</p><ul class="preview-list">${state.runPreview.ridingCommits.map(c => `<li><code>${short(c.sha)}</code> ${esc(c.title)}</li>`).join('')}</ul><button class="btn primary" data-action="confirm-run-prod">Confirm and continue</button></div>` : ''}` : ''}
      <div class="section-head"><h2>Event log</h2><span>Persistent across browser sessions</span></div>${run.events.map(e => `<div class="event"><time>${time(e.at)}</time><div>${esc(e.message)}</div></div>`).join('')}
      </section><aside class="surface pad"><h2>Run facts</h2><dl class="facts"><dt>Destination</dt><dd>${run.destination === 'prod' ? 'Dev, then production' : 'Dev'}</dd><dt>Source</dt><dd>${esc(run.source)} → ${esc(run.target)}</dd><dt>Head</dt><dd><code>${short(run.head_sha)}</code></dd><dt>Started</dt><dd>${new Date(run.created_at).toLocaleString()}</dd><dt>Outcome</dt><dd>${esc(run.outcome || 'In progress')}</dd></dl>
      ${!['done','failed','stopped','needs_confirmation'].includes(run.state) ? `<button class="btn danger" data-action="stop-run" style="margin-top:22px">Stop future steps</button><p class="subtle">A merge already accepted by the provider cannot be undone here.</p>` : ''}
      <p><a class="link" href="${href(run.request_url)}" target="_blank" rel="noopener noreferrer">Open provider request ↗</a></p></aside></div>`, 'run');
}

function renderHistory() {
  return frame(`${heading('Workspace / history','Run history','Every attempt keeps its outcome and event log.',`<button class="btn" data-action="refresh">↻ Refresh</button>`)}<div class="list">${state.runs.map(r => `<div class="row surface"><div><div class="row-title"><span class="dot ${r.provider}"></span><span class="truncate">${esc(r.title)}</span></div><div class="meta">${esc(r.repo)} #${r.number} · ${esc(r.startedByName)} · ${ago(r.created_at)}</div></div><div class="actions"><span class="status ${statusClass(r)}">${runLabel(r)}</span><button class="btn small" data-run="${r.id}">Details</button></div></div>`).join('') || '<div class="empty"><strong>No runs yet</strong>Completed and stopped runs will appear here.</div>'}</div>`, 'history');
}

function renderAccounts() {
  const identities = state.boot.identities;
  return frame(`${heading('Workspace / settings','Repositories & accounts','Choose the repositories your team can review and ship from Weaver.',`<button class="btn quiet" data-action="signout">Sign out</button>`)}
    <section class="workspace-repos"><div class="section-head"><h2>In this workspace <span class="repo-count">${state.boot.watches.length}</span></h2><span>Shared with invited teammates</span></div>
      ${state.boot.watches.length ? watchedRepositories() : '<div class="workspace-repos-empty">No repositories added yet. Choose one below to see its open requests.</div>'}</section>
    ${repositoryPicker()}
    <div class="settings-grid"><section class="surface pad"><h2>Connected accounts</h2><p class="subtle">Weaver lists repositories available to these accounts. Shipping uses each teammate’s own account.</p>${state.boot.providers.map(p => { const id = identities.find(i => i.provider === p); return `<div class="account-row"><div><div class="row-title"><span class="dot ${p}"></span>${p === 'github' ? 'GitHub' : 'GitLab'}</div><div class="meta">${id ? `Connected as ${esc(id.login)}${id.expires_at && id.expires_at < Date.now() ? ' · reauthorization needed' : ''}` : 'Not connected'}</div></div><button class="btn small" data-connect="${p}">${id ? 'Change account' : 'Connect'}</button></div>`; }).join('') || '<p class="notice">No provider is configured on this server yet.</p>'}</section>
      <section class="surface pad"><h2>Team access</h2><p class="subtle">Invite teammates to this workspace. They connect their own GitHub or GitLab account to ship.</p>${state.boot.member.role === 'admin' ? `<button class="btn" data-action="invite">Create invitation</button><div id="invite-result"></div>` : '<p class="subtle">Ask an admin for an invitation to add a teammate.</p>'}</section></div>`, 'accounts');
}

function renderLogin() {
  const boot = state.boot;
  const setup = boot.providers.length === 0;
  return `<div class="auth-shell"><header class="auth-topbar"><div class="auth-wordmark">Weaver</div><div class="auth-topnote">Shared workspace</div></header>
    <main class="auth-main">${setup ? `
      <div class="auth-heading"><h1>Workspace unavailable</h1><p>Sign-in is not ready yet. Please try again later or contact your workspace admin.</p></div>` : `
      <div class="auth-heading"><div class="auth-kicker">Invite-only workspace</div><h1>${boot.firstMember ? 'Create your workspace' : 'Sign in to Weaver'}</h1><p>${boot.firstMember ? 'Connect your provider account to become the first admin.' : 'Use your connected provider account. New teammates need an invitation.'}</p></div>
      <section class="auth-form" aria-label="Sign in"><label for="invite">${boot.firstMember ? 'Bootstrap code' : 'Invitation code'}${boot.firstMember ? '' : ' <span class="optional">· new members only</span>'}</label><input id="invite" class="field" autocomplete="off" placeholder="${boot.firstMember ? 'Enter your bootstrap code' : 'Leave blank if you already belong'}"><div class="auth-provider-actions">${boot.providers.map(p => `<button class="btn primary" data-connect="${p}">Continue with ${p === 'github' ? 'GitHub' : 'GitLab'}</button>`).join('')}</div><p class="auth-footnote">Weaver uses your own provider permissions when you ship.</p></section>`}
      ${state.message ? `<div class="notice error" role="alert">${esc(state.message)}</div>` : ''}
    </main></div>`;
}

function render() {
  if (!state.boot) { app.innerHTML = '<div class="login"><p>Loading Weaver…</p></div>'; return; }
  if (!state.boot.signedIn) { app.innerHTML = renderLogin(); return; }
  const route = current();
  app.innerHTML = route === 'history' ? renderHistory() : route === 'accounts' ? renderAccounts() : route.startsWith('request/') ? renderRequest() : route.startsWith('run/') ? renderRun() : renderWorkspace();
}

async function refresh() {
  if (state.loading) return;
  state.loading = true;
  try {
    state.boot = await call('/api/bootstrap');
    if (state.boot.signedIn) {
      const [requests, runs] = await Promise.all([call('/api/requests'), call('/api/runs')]);
      state.requests = requests.items; state.errors = requests.errors; state.verifiedAt = requests.verifiedAt; state.runs = runs.runs;
      const route = current();
      if (route.startsWith('run/')) state.selected = await call(`/api/runs/${encodeURIComponent(route.slice(4))}`);
      else if (route.startsWith('request/')) await loadRequest(route.slice(8));
    }
    render();
    loadConnectedRepositories();
  } catch (error) { message(error.message); }
  finally { state.loading = false; }
}
async function loadRequest(key) {
  const [provider, repo, number] = key.split('|');
  state.selected = await call(`/api/request?provider=${encodeURIComponent(provider)}&repo=${encodeURIComponent(repo)}&number=${encodeURIComponent(number)}`);
}
async function navigate(route) { location.hash = route; state.selected = null; state.preview = null; state.runPreview = null; render(); await refresh(); }
async function perform(action) {
  try {
    if (action === 'dismiss') { state.message = ''; return render(); }
    if (action === 'refresh') return refresh();
    if (action === 'signout') { await call('/api/signout', { method: 'POST' }); location.hash = ''; state.boot = null; return refresh(); }
    if (action === 'invite') { const value = await call('/api/invites', { method: 'POST' }); $('#invite-result').innerHTML = `<div class="notice">Share this code privately. It expires in seven days.<br><code>${esc(value.code)}</code></div>`; return; }
    if (action === 'ship-dev' || action === 'ship-prod') {
      const i = state.selected, prod = action === 'ship-prod';
      const payload = { provider: i.provider, repo: i.repo, number: i.number, destination: prod ? 'prod' : 'dev' };
      if (prod) Object.assign(payload, { confirmProduction: true, devSHA: state.preview.devSHA, prodSHA: state.preview.prodSHA });
      const run = await call('/api/runs', { method: 'POST', body: JSON.stringify(payload) });
      return navigate(`run/${run.id}`);
    }
    if (action === 'preview-prod') {
      const i = state.selected;
      state.preview = await call(`/api/preview?provider=${encodeURIComponent(i.provider)}&repo=${encodeURIComponent(i.repo)}&number=${i.number}`);
      return render();
    }
    if (action === 'review-run-prod') { state.runPreview = await call(`/api/runs/${state.selected.id}/preview`); return render(); }
    if (action === 'confirm-run-prod') {
      const payload = { confirmProduction: true, devSHA: state.runPreview.devSHA, prodSHA: state.runPreview.prodSHA };
      await call(`/api/runs/${state.selected.id}/confirm`, { method: 'POST', body: JSON.stringify(payload) });
      state.runPreview = null; return refresh();
    }
    if (action === 'recheck-run') { await call(`/api/runs/${state.selected.id}/recheck`, { method: 'POST' }); return refresh(); }
    if (action === 'stop-run') { await call(`/api/runs/${state.selected.id}/stop`, { method: 'POST' }); return refresh(); }
  } catch (error) { message(error.message); }
}

app.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  button.disabled = true;
  try {
    if (button.dataset.nav) return navigate(button.dataset.nav);
    if (button.dataset.run) return navigate(`run/${button.dataset.run}`);
    if (button.dataset.request) return navigate(`request/${button.dataset.request}`);
    if (button.dataset.action) return perform(button.dataset.action);
    if (button.dataset.connect) {
      const invite = $('#invite')?.value.trim() || '';
      if (state.boot.firstMember && !invite) {
        message('Enter your bootstrap code to create the workspace.');
        $('#invite')?.focus();
        return;
      }
      const result = await call('/auth/start', { method: 'POST', body: JSON.stringify({ provider: button.dataset.connect, invite }) });
      location.assign(result.url);
      return;
    }
    if (button.dataset.removeWatch) {
      const [provider, repo] = button.dataset.removeWatch.split('|');
      await call('/api/watches', { method: 'DELETE', body: JSON.stringify({ provider, repo }) });
      return refresh();
    }
    if (button.dataset.watchRepo) {
      const [provider, repo] = button.dataset.watchRepo.split('|');
      await call('/api/watches', { method: 'POST', body: JSON.stringify({ provider, repo }) });
      return refresh();
    }
    if (button.dataset.moreRepos) return loadRepositoryPage(button.dataset.moreRepos, (state.repoPages[button.dataset.moreRepos] || 0) + 1);
    if (button.dataset.retryRepos) return loadRepositoryPage(button.dataset.retryRepos);
    if (button.dataset.repoProvider) { state.repoProvider = button.dataset.repoProvider; state.repoQuery = ''; return render(); }
    if (button.dataset.toggleParent) {
      const key = button.dataset.toggleParent;
      if (state.repoOpenGroups.has(key)) state.repoOpenGroups.delete(key);
      else state.repoOpenGroups.add(key);
      return render();
    }
  } catch (error) { message(error.message); }
  finally { button.disabled = false; }
});
app.addEventListener('submit', async event => {
  if (event.target.id !== 'watch-form') return;
  event.preventDefault();
  const values = new FormData(event.target);
  try { await call('/api/watches', { method: 'POST', body: JSON.stringify({ provider: values.get('provider'), repo: values.get('repo') }) }); await refresh(); }
  catch (error) { message(error.message); }
});
app.addEventListener('input', event => {
  if (event.target.id === 'search') { state.query = event.target.value; const cursor = event.target.selectionStart; render(); $('#search')?.focus(); $('#search')?.setSelectionRange(cursor,cursor); }
  if (event.target.id === 'provider-filter') { state.providerFilter = event.target.value; render(); }
  if (event.target.id === 'repo-search') { state.repoQuery = event.target.value; const cursor = event.target.selectionStart; render(); $('#repo-search')?.focus(); $('#repo-search')?.setSelectionRange(cursor,cursor); }
});
window.addEventListener('hashchange', () => refresh());
refresh();
setInterval(() => { if (state.boot?.signedIn && !document.hidden && current() !== 'accounts') refresh(); }, 20_000);
