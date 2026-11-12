(function () {
    async function loadFooter() {
        try {
            const response = await fetch('https://cdn.esewa.com.np/merchant/devdocs/footer.html');
            if (!response.ok) throw new Error('Footer fetch failed');
            const footerHTML = await response.text();
            document.getElementById('footer-container').innerHTML = footerHTML;

            const yearSpan = document.getElementById('year');
            if (yearSpan) {
                yearSpan.textContent = new Date().getFullYear();
            }
        } catch (error) {
            console.error('Failed to load footer:', error);
            document.getElementById('footer-container').innerHTML =
                '<footer class="site-footer"><div class="footer-inner"><p style="text-align:center;padding:20px;">Footer currently unavailable</p></div></footer>';
        }
    }

    const THEME_KEY = 'esewa-docs-theme';
    document.getElementById('theme-toggle').addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        const next = current === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        try { localStorage.setItem(THEME_KEY, next); } catch (e) { }
    });

    const $sidebarMenu = document.getElementById('nav-menu');
    const $docContent = document.getElementById('doc-content');
    const $tocList = document.getElementById('toc-list');
    const $tocCol = document.querySelector('.toc-col');
    const $breadcrumb = document.getElementById('breadcrumb');
    const $sidebar = document.getElementById('sidebar');
    const $navSearch = document.getElementById('nav-search');
    const $searchResults = document.getElementById('search-results');
    const initialPage = document.body.dataset.initialPage || 'Overview';
    let navTree = null;
    let searchIndex = []; // [{ page, heading, anchor, text }]

    function buildSearchIndexEntry(page, markdown) {
        const lines = markdown.split('\n');
        let currentHeading = null;
        let currentAnchor = null;

        lines.forEach((line) => {
            const headingMatch = line.match(/^(#{1,3})\s+(.*)$/);
            if (headingMatch) {
                currentHeading = headingMatch[2].trim();
                currentAnchor = slug(currentHeading);
                return;
            }
            const plain = stripMarkdownLine(line);
            if (!plain) return;
            searchIndex.push({ page, heading: currentHeading, anchor: currentAnchor, text: plain });
        });
    }

    function stripMarkdownLine(text) {
        return text
            .replace(/[`*_>#]/g, '')
            .replace(/!?\[([^\]]*)\]\([^)]+\)/g, '$1')
            .trim();
    }

    // Fetch all pages once (small doc sets only â max ~10 pages) so search is instant, in-memory.
    async function buildIndexFromNav(tree) {
        const pages = (tree.content || []).map((d) => d.menu);
        await Promise.all(pages.map(async (page) => {
            try {
                // Reuse an already-loaded page (e.g. the initial page) instead of re-fetching it.
                let markdown = pageCache.get(page);
                if (markdown === undefined) {
                    // Low priority: this is a background prefetch for search, running
                    // after the nav, icons, and initial page have already loaded.
                    const res = await fetch(`/api/pages/${encodeURIComponent(page)}`, { priority: 'low' });
                    if (!res.ok) return;
                    markdown = await res.text();
                    pageCache.set(page, markdown); // so loadPage() never re-fetches this page
                }
                buildSearchIndexEntry(page, markdown);
            } catch (e) {
                console.error(`Failed to index ${page}`, e);
            }
        }));
    }

    // slug helper â matches old PHP: strtolower(str_replace(' ', '', $text))
    function slug(text) {
        return text.toLowerCase().replace(/ /g, '');
    }

    const renderer = new marked.Renderer();
    renderer.heading = function ({ tokens, depth }) {
        const text = this.parser.parseInline(tokens);
        const plain = text.replace(/<[^>]+>/g, '');
        const id = slug(plain);
        const anchor = depth <= 3 ? `<a class="heading-anchor" href="#${id}">#</a>` : '';
        return `<h${depth} id="${id}">${text}${anchor}</h${depth}>\n`;
    };
    marked.use({ renderer });

    const pageCache = new Map(); // page slug -> raw markdown, avoids re-fetching already-visited pages

    async function loadPage(page, { pushState = true, anchor = null } = {}) {
        try {
            let markdown = pageCache.get(page);
            if (markdown === undefined) {
                $docContent.innerHTML = 'Loadingâ¦'; // only shown on an actual network fetch
                const res = await fetch(`/api/pages/${encodeURIComponent(page)}`);
                if (!res.ok) throw new Error(`Failed to load ${page}`);
                markdown = await res.text();
                pageCache.set(page, markdown);
            }

            $docContent.innerHTML = marked.parse(markdown);

            wrapCodeBlocks();
            groupCodeTabs();
            wrapTables();
            $docContent.querySelectorAll('pre code').forEach((b) => hljs.highlightElement(b));

            buildToc();
            setActiveNav(page);
            setBreadcrumb(page);
            renderPagerNav(page);
            document.title = `${pageTitle(page)} â eSewa Developer Docs`;
            $sidebar.classList.remove('open');
            closeMobileSearch();

            if (pushState) history.pushState({ page }, '', `/pages/${page}`);

            if (anchor) {
                const el = document.getElementById(anchor);
                if (el) el.scrollIntoView();
            } else {
                window.scrollTo(0, 0);
            }
        } catch (e) {
            $docContent.innerHTML = `<p>Couldn't load this page. Try again in a moment.</p>`;
            console.error(e);
        }
    }

    // Flat, top-level-only page order (submenu items are anchors within a
    // page, not separate pages) â used for Prev/Next footer navigation.
    function pageOrder() {
        return (navTree?.content || []).map((d) => d.menu);
    }

    function renderPagerNav(page) {
        const order = pageOrder();
        const idx = order.indexOf(page);
        if (idx === -1) return;

        const prev = idx > 0 ? order[idx - 1] : null;
        const next = idx < order.length - 1 ? order[idx + 1] : null;
        if (!prev && !next) return;

        const nav = document.createElement('div');
        nav.className = 'pager-nav';
        nav.innerHTML = `
                ${prev ? `<a class="pager-link pager-prev" data-page="${prev}"><span class="pager-label">Previous</span><span class="pager-title">${escapeHtml(pageTitle(prev))}</span></a>` : '<span></span>'}
                ${next ? `<a class="pager-link pager-next" data-page="${next}"><span class="pager-label">Next</span><span class="pager-title">${escapeHtml(pageTitle(next))}</span></a>` : ''}
            `;
        nav.querySelectorAll('.pager-link').forEach((a) => {
            a.addEventListener('click', (e) => { e.preventDefault(); loadPage(a.dataset.page); });
        });
        $docContent.appendChild(nav);
    }

    // Detects the pattern our docs use for multi-language examples:
    // a paragraph that's ENTIRELY bold text, immediately followed by a
    // code block. Two or more of these back-to-back get converted into
    // a tab widget. A single one is left alone â not worth tabbing.
    function groupCodeTabs() {
        const children = Array.from($docContent.children);
        let i = 0;

        while (i < children.length) {
            const group = [];
            let j = i;

            while (j < children.length) {
                const labelEl = children[j];
                const codeEl = children[j + 1];

                const isLabel = labelEl.tagName === 'P' &&
                    labelEl.children.length === 1 &&
                    labelEl.children[0].tagName === 'STRONG' &&
                    labelEl.textContent.trim() === labelEl.children[0].textContent.trim();

                const isCode = codeEl && codeEl.classList && codeEl.classList.contains('code-block-wrap');

                if (isLabel && isCode) {
                    group.push({ label: labelEl, code: codeEl });
                    j += 2;
                } else {
                    break;
                }
            }

            if (group.length >= 2) {
                buildCodeTabWidget(group, children[i]);
                i = j;
            } else {
                i++;
            }
        }
    }

    function buildCodeTabWidget(group, insertBeforeEl) {
        const wrap = document.createElement('div');
        wrap.className = 'code-tabs';

        const tabBar = document.createElement('div');
        tabBar.className = 'code-tabs-bar';

        const panels = document.createElement('div');
        panels.className = 'code-tabs-panels';

        group.forEach((item, idx) => {
            const label = item.label.textContent.trim();

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'code-tab-btn' + (idx === 0 ? ' active' : '');
            btn.textContent = label;

            const panelWrap = document.createElement('div');
            panelWrap.className = 'code-tab-panel' + (idx === 0 ? ' active' : '');
            panelWrap.appendChild(item.code); // moves the existing wrap (with its <pre> and Copy button) as-is

            btn.addEventListener('click', () => {
                tabBar.querySelectorAll('.code-tab-btn').forEach((b) => b.classList.remove('active'));
                panels.querySelectorAll('.code-tab-panel').forEach((p) => p.classList.remove('active'));
                btn.classList.add('active');
                panelWrap.classList.add('active');
            });

            tabBar.appendChild(btn);
            panels.appendChild(panelWrap);
        });

        wrap.appendChild(tabBar);
        wrap.appendChild(panels);

        insertBeforeEl.parentNode.insertBefore(wrap, insertBeforeEl);
        group.forEach((item) => item.label.remove());
    }

    function wrapTables() {
        $docContent.querySelectorAll('table').forEach((table) => {
            if (table.parentElement.classList.contains('table-scroll')) return;
            const wrap = document.createElement('div');
            wrap.className = 'table-scroll';
            table.parentNode.insertBefore(wrap, table);
            wrap.appendChild(table);
        });
    }

    function wrapCodeBlocks() {
        $docContent.querySelectorAll('pre').forEach((pre) => {
            if (pre.parentElement.classList.contains('code-block-wrap')) return;
            const wrap = document.createElement('div');
            wrap.className = 'code-block-wrap';
            pre.parentNode.insertBefore(wrap, pre);
            wrap.appendChild(pre);

            const btn = document.createElement('button');
            btn.className = 'copy-btn';
            btn.type = 'button';
            btn.textContent = 'Copy';
            btn.addEventListener('click', () => {
                navigator.clipboard.writeText(pre.textContent).then(() => {
                    btn.textContent = 'Copied';
                    setTimeout(() => (btn.textContent = 'Copy'), 1400);
                });
            });
            wrap.appendChild(btn);
        });
    }

    function buildToc() {
    const headers = $docContent.querySelectorAll('h2[id]');

    if (!headers.length) {
        $tocList.innerHTML = '';
        $tocCol.style.display = 'none';   // <-- hide the whole column
        return;
    }

    $tocCol.style.display = '';           // <-- restore it when headers exist

    $tocList.innerHTML = Array.from(headers).map((h) => {
        const text = h.textContent.replace(/#$/, '').trim();
        return `<li class="${h.tagName === 'H3' ? 'toc-h3' : ''}"><a href="#${h.id}" data-target="${h.id}">${text}</a></li>`;
    }).join('');

    $tocList.querySelectorAll('a').forEach((a) => {
        a.addEventListener('click', (e) => {
            e.preventDefault();
            document.getElementById(a.dataset.target)?.scrollIntoView();
        });
    });

    setupScrollspy(headers);
}

    let scrollspyHandler = null;
    function setupScrollspy(headers) {
        if (scrollspyHandler) window.removeEventListener('scroll', scrollspyHandler);
        scrollspyHandler = () => {
            let current = null;
            headers.forEach((h) => {
                if (h.getBoundingClientRect().top - 90 <= 0) current = h.id;
            });
            $tocList.querySelectorAll('a').forEach((a) => {
                a.classList.toggle('active', a.dataset.target === current);
            });
        };
        window.addEventListener('scroll', scrollspyHandler);
        scrollspyHandler();
    }

    function setBreadcrumb(page) {
        $breadcrumb.textContent = `Docs / ${pageTitle(page)}`;
    }

    function setActiveNav(page) {
        $sidebarMenu.querySelectorAll('.menu-item').forEach((li) => {
            const isActive = li.dataset.page === page;
            li.classList.toggle('active', isActive);
            const link = li.querySelector(':scope > a');
            if (link) {
                if (isActive) link.setAttribute('aria-current', 'page');
                else link.removeAttribute('aria-current');
            }
        });
    }

    function renderNav(tree) {
        const html = tree.content.map((dat) => {
            const name2 = dat.menu.replace(/-/g, ' ');
            const hasSubmenu = Array.isArray(dat.submenu) && dat.submenu.length;
            const icon = dat.icon
                ? `<img src="${/^https?:\/\//.test(dat.icon) ? dat.icon : '/assets/icons/' + dat.icon}" alt="" fetchpriority="high" loading="eager">`
                : '';
            const highlight = dat.tag
                ? `<span class="nav-tag tag-${dat.tag.style || 'brand'}">${dat.tag.label}</span>`
                : (dat.highlight ? `<span class="nav-tag tag-brand">${dat.highlight}</span>` : '');
            const dropdownArrow = hasSubmenu ? `<span class="dropdown-toggle"></span>` : '';

            const link = hasSubmenu
                ? `<a class="js-page-link">${icon}${name2}${highlight}${dropdownArrow}</a>`
                : `<a href="/pages/${dat.menu}" class="js-page-link" data-page="${dat.menu}">${icon}${name2}${highlight}${dropdownArrow}</a>`;

            const submenuHtml = hasSubmenu ? `<ul class="sub-menu">${dat.submenu.map((sub) => {
                const subSlug = slug(sub.item.replace(/-/g, ' '));
                const childHtml = Array.isArray(sub.child) ? `<ul class="sub-menu">${sub.child.map((item) => {
                    const itemSlug = slug(item.item.replace(/-/g, ' '));
                    return `<li class="sub-menu-item"><a data-page="${dat.menu}" data-anchor="${itemSlug}" class="js-anchor-link">${item.item}</a></li>`;
                }).join('')}</ul>` : '';
                return `<li class="sub-menu-item"><a data-page="${dat.menu}" data-anchor="${subSlug}" class="js-anchor-link">${sub.item}</a>${childHtml}</li>`;
            }).join('')}</ul>` : '';

            return `<li class="menu-item" data-page="${dat.menu}" data-title="${escapeHtml(name2)}">${link}${submenuHtml}</li>`;
        }).join('');

        $sidebarMenu.innerHTML = html;
        wireNavEvents();
    }

    function wireNavEvents() {
        $sidebarMenu.querySelectorAll('.js-page-link[data-page]').forEach((a) => {
            a.addEventListener('click', (e) => { e.preventDefault(); loadPage(a.dataset.page); });
        });
        $sidebarMenu.querySelectorAll('.js-anchor-link').forEach((a) => {
            a.addEventListener('click', (e) => {
                e.preventDefault();
                const { page, anchor } = a.dataset;
                if (page === currentPage()) document.getElementById(anchor)?.scrollIntoView();
                else loadPage(page, { anchor });
            });
        });
        $sidebarMenu.querySelectorAll('.menu-item').forEach((li) => {
            li.addEventListener('click', function (e) {
                if (e.target.closest('.sub-menu')) return;
                // Only toggle submenu visibility â don't touch .active here,
                // setActiveNav() owns that class for page highlighting.
                const submenu = this.querySelector(':scope > .sub-menu');
                if (submenu) {
                    submenu.classList.toggle('open');
                }
            });
        });
    }

    function currentPage() {
        return $sidebarMenu.querySelector('.menu-item.active')?.dataset.page || initialPage;
    }

    function pageTitle(slug) {
        const li = $sidebarMenu.querySelector(`.menu-item[data-page="${slug}"]`);
        return li ? li.dataset.title : slug;
    }

    function escapeHtml(str) {
        return str.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function highlightTerm(text, term) {
        const escaped = escapeHtml(text);
        if (!term) return escaped;
        const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig');
        return escaped.replace(re, (m) => `<mark>${m}</mark>`);
    }

    function renderSearchResults(results, term) {
        if (!results.length) {
            $searchResults.innerHTML = `<div class="sr-empty">No matches for "${escapeHtml(term)}"</div>`;
            $searchResults.classList.add('open');
            return;
        }

        $searchResults.innerHTML = results.map((group) => {
            const hits = group.matches.map((m) => `
                    <a class="sr-hit" data-page="${group.page}" data-anchor="${m.anchor || ''}">
                        ${m.heading ? `<div class="sr-heading">${escapeHtml(m.heading)}</div>` : ''}
                        <div class="sr-snippet">${highlightTerm(m.snippet, term)}</div>
                    </a>
                `).join('');
            return `<div class="sr-group">
                    <div class="sr-page-title">${escapeHtml(pageTitle(group.page))}</div>
                    ${hits}
                </div>`;
        }).join('');

        $searchResults.querySelectorAll('.sr-hit').forEach((a) => {
            a.addEventListener('click', () => {
                const { page, anchor } = a.dataset;
                closeMobileSearch();
                if (page === currentPage()) {
                    if (anchor) document.getElementById(anchor)?.scrollIntoView();
                } else {
                    loadPage(page, { anchor: anchor || null });
                }
            });
        });

        $searchResults.classList.add('open');
    }

    const $topbarSearch = document.querySelector('.topbar-search');

    function closeSearch() {
        $searchResults.classList.remove('open');
    }

    function closeMobileSearch() {
        closeSearch();
        $topbarSearch.classList.remove('open');
    }

    document.getElementById('mobile-search-toggle').addEventListener('click', () => {
        const opening = !$topbarSearch.classList.contains('open');
        $topbarSearch.classList.toggle('open', opening);
        if (opening) {
            $navSearch.focus();
        } else {
            closeSearch();
        }
    });

    function runSearch(term) {
        const q = term.toLowerCase();
        const byPage = new Map();

        for (const entry of searchIndex) {
            if (!entry.text.toLowerCase().includes(q)) continue;

            if (!byPage.has(entry.page)) byPage.set(entry.page, []);
            const hits = byPage.get(entry.page);
            if (hits.length >= 3) continue;

            const pos = entry.text.toLowerCase().indexOf(q);
            const start = Math.max(0, pos - 40);
            const snippet = (start > 0 ? 'â¦' : '') + entry.text.slice(start, start + 140).trim() + 'â¦';

            hits.push({ heading: entry.heading, anchor: entry.anchor, snippet });
        }

        return Array.from(byPage.entries())
            .slice(0, 8)
            .map(([page, matches]) => ({ page, matches }));
    }

    $navSearch.addEventListener('input', () => {
        const q = $navSearch.value.trim();
        if (q.length < 2) {
            closeSearch();
            return;
        }
        renderSearchResults(runSearch(q), q);
    });

    $navSearch.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { closeMobileSearch(); $navSearch.blur(); }
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.topbar-search') && !e.target.closest('#mobile-search-toggle')) {
            closeMobileSearch();
        }
    });

    document.getElementById('menu-toggle').addEventListener('click', () => {
        $sidebar.classList.toggle('open');
    });

    window.addEventListener('popstate', (e) => {
        loadPage(e.state?.page || initialPage, { pushState: false });
    });

    fetch('/api/nav')
        .then((r) => r.json())
        .then(async (tree) => {
            navTree = tree;
            renderNav(tree); // icons render immediately â img tags start loading as soon as they hit the DOM
            await loadPage(initialPage, { pushState: false }); // initial page gets full network priority next
            buildIndexFromNav(tree); // only now does the background full-site fetch (for search) begin
            loadFooter(); //load footer from CDN
        })
        .catch((e) => {
            console.error('Failed to load nav', e);
            $sidebarMenu.innerHTML = '<li class="nav-empty-state">Navigation unavailable.</li>';
            loadPage(initialPage, { pushState: false });
            loadFooter();
        });
})();
