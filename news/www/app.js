(function () {
  "use strict";

  const CATEGORY_LABELS = {
    world: "World",
    us_policy: "US Policy",
    economy: "Economy",
    technology: "Technology",
    science: "Science",
    health: "Health",
    environment: "Environment",
    society: "Society",
  };

  const state = {
    mode: "list",
    queryText: "",
    scope: "stories",
    category: "",
    minImportance: "",
    sortBy: "observed_at",
    limit: 30,
    offset: 0,
    stories: [],
    allowedCategories: Object.keys(CATEGORY_LABELS),
    categoryCounts: {},
    totalCount: 0,
    articleCount: 0,
  };

  const els = {
    statusPill: document.getElementById("status-pill"),
    themeToggleBtn: document.getElementById("theme-toggle"),
    refreshBtn: document.getElementById("refresh-btn"),
    statStories: document.getElementById("stat-stories"),
    statArticles: document.getElementById("stat-articles"),
    statMode: document.getElementById("stat-mode"),
    statUpdated: document.getElementById("stat-updated"),
    searchForm: document.getElementById("search-form"),
    searchInput: document.getElementById("search-input"),
    searchScope: document.getElementById("search-scope"),
    clearSearchBtn: document.getElementById("clear-search-btn"),
    categoryChips: document.getElementById("category-chips"),
    minImportanceSelect: document.getElementById("min-importance-select"),
    sortSelect: document.getElementById("sort-select"),
    errorBanner: document.getElementById("error-banner"),
    feedContainer: document.getElementById("feed-container"),
    paginationBar: document.getElementById("pagination-bar"),
    pagePrevBtn: document.getElementById("page-prev-btn"),
    pageInfo: document.getElementById("page-info"),
    pageNextBtn: document.getElementById("page-next-btn"),
    emptyState: document.getElementById("empty-state"),
    emptyMessage: document.getElementById("empty-message"),
    drawerBackdrop: document.getElementById("drawer-backdrop"),
    detailDrawer: document.getElementById("detail-drawer"),
    drawerCloseBtn: document.getElementById("drawer-close-btn"),
    drawerCatBadge: document.getElementById("drawer-cat-badge"),
    drawerSourceBadge: document.getElementById("drawer-source-badge"),
    drawerImpBadge: document.getElementById("drawer-imp-badge"),
    drawerHypeBadge: document.getElementById("drawer-hype-badge"),
    drawerDate: document.getElementById("drawer-date"),
    drawerTitle: document.getElementById("drawer-title"),
    drawerFactualSummary: document.getElementById("drawer-factual-summary"),
    drawerKeyFacts: document.getElementById("drawer-key-facts"),
    drawerConfirmed: document.getElementById("drawer-confirmed"),
    drawerUncertainSection: document.getElementById("drawer-uncertain-section"),
    drawerUncertain: document.getElementById("drawer-uncertain"),
    drawerFramingSection: document.getElementById("drawer-framing-section"),
    drawerFramingNote: document.getElementById("drawer-framing-note"),
    drawerSourcesDetails: document.getElementById("drawer-sources-details"),
    drawerSourcesSummary: document.getElementById("drawer-sources-summary"),
    drawerSourcesList: document.getElementById("drawer-sources-list"),
    drawerPolicySection: document.getElementById("drawer-policy-section"),
    drawerPolicyList: document.getElementById("drawer-policy-list"),
    drawerSimilarSection: document.getElementById("drawer-similar-section"),
    drawerSimilarList: document.getElementById("drawer-similar-list"),
  };

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs && typeof attrs === "object") {
      Object.entries(attrs).forEach(([k, v]) => {
        if (v === undefined || v === null) return;
        if (k === "className") node.className = String(v);
        else if (k === "href") node.setAttribute("href", String(v));
        else if (k === "target") node.setAttribute("target", String(v));
        else if (k === "rel") node.setAttribute("rel", String(v));
        else if (k === "type" && tag === "button") node.type = String(v);
        else node.setAttribute(k, String(v));
      });
    }
    if (Array.isArray(children)) {
      children.forEach((c) => {
        if (c === null || c === undefined) return;
        node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
      });
    } else if (typeof children === "string") {
      node.textContent = children;
    }
    return node;
  }

  function clearNode(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function safeUrl(raw) {
    if (!raw || typeof raw !== "string") return "";
    try {
      const u = new URL(raw);
      if (u.protocol === "https:" || u.protocol === "http:") return u.toString();
    } catch (_e) {
      return "";
    }
    return "";
  }

  function unwrapResponse(resp) {
    if (!resp || typeof resp !== "object") return resp;
    if (resp.result !== undefined && resp.result !== null) return resp.result;
    if (resp.data !== undefined && resp.data !== null) return resp.data;
    return resp;
  }

  async function callPublicWorkflow(classPath, payload) {
    const resp = await fetch("/api/public/" + encodeURIComponent(classPath), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
    let json = null;
    try {
      json = await resp.json();
    } catch (_e) {
      throw new Error("HTTP " + resp.status + " (invalid JSON)");
    }
    if (!resp.ok || (json && json.status === "error")) {
      throw new Error((json && json.error) || "HTTP " + resp.status);
    }
    return unwrapResponse(json);
  }

  function setStatus(text, isOk) {
    els.statusPill.textContent = text;
    els.statusPill.className = isOk ? "status-pill ok" : "status-pill";
  }

  function showError(msg) {
    if (!msg) {
      els.errorBanner.textContent = "";
      els.errorBanner.classList.add("hidden");
      return;
    }
    els.errorBanner.textContent = msg;
    els.errorBanner.classList.remove("hidden");
  }

  function formatCat(slug) {
    const s = String(slug || "").toLowerCase();
    return CATEGORY_LABELS[s] || (s ? s.replace(/_/g, " ") : "General");
  }

  function formatShortDate(raw) {
    if (!raw) return "";
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return String(raw);
    return d.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  }

  function syncUrlKey(externalKey) {
    if (typeof window === "undefined" || !window.history || !window.history.replaceState) return;
    const url = new URL(window.location.href);
    if (externalKey) url.searchParams.set("key", externalKey);
    else url.searchParams.delete("key");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
  }

  function renderCategoryChips() {
    clearNode(els.categoryChips);
    const makeChip = (slug, label, count) => {
      const active = state.category === slug;
      const text = count !== null && count !== undefined ? label + " (" + count + ")" : label;
      const btn = el("button", { type: "button", className: active ? "chip active" : "chip" }, text);
      btn.addEventListener("click", () => {
        state.category = slug;
        state.offset = 0;
        if (state.mode === "search" && state.queryText) runSearch(state.queryText);
        else loadList();
      });
      return btn;
    };

    const totalAll = Object.values(state.categoryCounts || {}).reduce((a, b) => a + Number(b || 0), 0);
    els.categoryChips.appendChild(makeChip("", "All Topics", totalAll));
    (state.allowedCategories || []).forEach((cat) => {
      const cnt = Number((state.categoryCounts && state.categoryCounts[cat]) || 0);
      els.categoryChips.appendChild(makeChip(cat, formatCat(cat), cnt));
    });
  }

  function renderStoriesFeed(items, isArticleSearch) {
    clearNode(els.feedContainer);
    if (!items || items.length === 0) {
      els.emptyState.classList.remove("hidden");
      els.emptyMessage.textContent = state.mode === "search"
        ? "No matching news records found for \"" + state.queryText + "\"."
        : "No story briefs available yet for the current filters.";
      return;
    }
    els.emptyState.classList.add("hidden");

    items.forEach((item) => {
      const d = item.data && typeof item.data === "object" ? item.data : item;
      const isArticle = item.class_path === "news.article" || isArticleSearch || (!d.neutral_headline && d.title);

      if (isArticle) {
        const card = el("article", { className: "story-card" });
        const metaRow = el("div", { className: "story-meta" });
        const pills = el("div", { className: "pill-group" });
        pills.appendChild(el("span", { className: "pill pill-cat" }, String(d.source_name || "Article")));
        if (d.category_hint) pills.appendChild(el("span", { className: "pill" }, formatCat(d.category_hint)));
        if (item.similarity !== undefined) {
          pills.appendChild(el("span", { className: "pill pill-calm" }, Math.round(item.similarity * 100) + "% match"));
        }
        metaRow.appendChild(pills);
        metaRow.appendChild(el("span", { className: "story-date" }, formatShortDate(d.published_at || item.observed_at)));
        card.appendChild(metaRow);
        card.appendChild(el("h2", { className: "story-headline" }, String(d.title || item.external_key || "")));
        if (d.summary) card.appendChild(el("p", { className: "story-summary" }, String(d.summary)));
        const safeHref = safeUrl(d.url);
        if (safeHref) {
          card.addEventListener("click", () => {
            window.open(safeHref, "_blank", "noopener,noreferrer");
          });
        }
        els.feedContainer.appendChild(card);
        return;
      }

      const storyKey = item.external_key || "";
      const srcCount = Number(d.source_count || item.source_count || 1);
      const imp = Number(d.importance_score !== undefined ? d.importance_score : (item.importance_score || 0));
      const hype = Number(d.sensationalism_index !== undefined ? d.sensationalism_index : (item.sensationalism_index || 0));
      const cat = d.category || item.category || "";

      const card = el("article", { className: "story-card", tabindex: "0", role: "button" });
      const metaRow = el("div", { className: "story-meta" });
      const pills = el("div", { className: "pill-group" });
      pills.appendChild(el("span", { className: "pill pill-cat" }, formatCat(cat)));
      pills.appendChild(el("span", { className: "pill" }, srcCount === 1 ? "1 source" : srcCount + " sources"));
      pills.appendChild(el("span", { className: "pill" }, "Importance " + imp + "/100"));
      pills.appendChild(el("span", { className: "pill pill-calm" }, "Hype stripped " + hype + "/100"));
      if (item.similarity !== undefined) {
        pills.appendChild(el("span", { className: "pill pill-calm" }, Math.round(item.similarity * 100) + "% match"));
      }
      metaRow.appendChild(pills);
      metaRow.appendChild(el("span", { className: "story-date" }, formatShortDate(item.observed_at)));

      card.appendChild(metaRow);
      card.appendChild(el("h2", { className: "story-headline" }, String(d.neutral_headline || item.neutral_headline || storyKey)));
      card.appendChild(el("p", { className: "story-summary" }, String(d.factual_summary || item.factual_summary || "")));

      card.addEventListener("click", () => {
        if (storyKey) openDetail(storyKey);
      });
      card.addEventListener("keydown", (e) => {
        if ((e.key === "Enter" || e.key === " ") && storyKey) {
          e.preventDefault();
          openDetail(storyKey);
        }
      });
      els.feedContainer.appendChild(card);
    });
  }

  function renderPagination() {
    if (!els.paginationBar || !els.pagePrevBtn || !els.pageNextBtn || !els.pageInfo) return;
    if (state.mode !== "list" || state.totalCount <= 0) {
      els.paginationBar.classList.add("hidden");
      return;
    }
    const startIdx = state.offset + 1;
    const endIdx = Math.min(state.totalCount, state.offset + state.stories.length);
    const curPage = Math.floor(state.offset / state.limit) + 1;
    const totalPages = Math.max(1, Math.ceil(state.totalCount / state.limit));
    els.pageInfo.textContent = "Showing " + startIdx + "–" + endIdx + " of " + state.totalCount + " (Page " + curPage + " of " + totalPages + ")";
    els.pagePrevBtn.disabled = state.offset <= 0;
    els.pageNextBtn.disabled = (state.offset + state.stories.length) >= state.totalCount;
    els.paginationBar.classList.remove("hidden");
  }

  async function loadList() {
    state.mode = "list";
    els.statMode.textContent = "Chronological Feed";
    els.clearSearchBtn.classList.add("hidden");
    showError("");
    setStatus("Refreshing…", false);
    try {
      const payload = { limit: state.limit, offset: state.offset, sort_by: state.sortBy };
      if (state.category) payload.category = state.category;
      if (state.minImportance !== "") payload.min_importance = Number(state.minImportance);

      const res = await callPublicWorkflow("news.dashboard.list", payload);
      state.stories = Array.isArray(res.stories) ? res.stories : [];
      state.totalCount = Number(res.total_count !== undefined ? res.total_count : (state.stories.length || 0));
      state.articleCount = Number(res.article_count || 0);
      state.categoryCounts = res.category_counts || {};
      if (Array.isArray(res.allowed_categories) && res.allowed_categories.length > 0) {
        state.allowedCategories = res.allowed_categories;
      }

      els.statStories.textContent = String(res.unfiltered_story_count !== undefined ? res.unfiltered_story_count : state.totalCount);
      els.statArticles.textContent = String(state.articleCount);
      els.statUpdated.textContent = formatShortDate(new Date().toISOString());
      renderCategoryChips();
      renderStoriesFeed(state.stories, false);
      renderPagination();
      setStatus("Feed Ready", true);
    } catch (err) {
      if (els.paginationBar) els.paginationBar.classList.add("hidden");
      showError("Failed loading news feed: " + (err.message || String(err)));
      setStatus("Connection Issue", false);
    }
  }

  async function runSearch(queryText) {
    state.mode = "search";
    state.queryText = queryText;
    if (els.paginationBar) els.paginationBar.classList.add("hidden");
    els.statMode.textContent = "Semantic Search";
    els.clearSearchBtn.classList.remove("hidden");
    showError("");
    setStatus("Searching…", false);
    try {
      const payload = { query_text: queryText, limit: 25, scope: state.scope };
      if (state.category && state.scope === "stories") payload.category = state.category;
      const res = await callPublicWorkflow("news.dashboard.search", payload);
      const rows = Array.isArray(res.results) ? res.results : [];
      renderCategoryChips();
      renderStoriesFeed(rows, state.scope === "articles");
      setStatus(rows.length + " semantic match(es)", true);
    } catch (err) {
      showError("Search failed: " + (err.message || String(err)));
      setStatus("Search Error", false);
    }
  }

  function closeDrawer() {
    els.detailDrawer.classList.add("hidden");
    els.drawerBackdrop.classList.add("hidden");
    els.drawerBackdrop.setAttribute("aria-hidden", "true");
    syncUrlKey("");
  }

  function renderBullets(listEl, items) {
    clearNode(listEl);
    (Array.isArray(items) ? items : []).forEach((txt) => {
      listEl.appendChild(el("li", {}, String(txt || "")));
    });
  }

  async function openDetail(externalKey) {
    if (!externalKey) return;
    syncUrlKey(externalKey);
    els.drawerBackdrop.classList.remove("hidden");
    els.drawerBackdrop.setAttribute("aria-hidden", "false");
    els.detailDrawer.classList.remove("hidden");
    els.drawerTitle.textContent = "Loading brief…";
    els.drawerFactualSummary.textContent = "";
    clearNode(els.drawerKeyFacts);
    clearNode(els.drawerConfirmed);
    clearNode(els.drawerUncertain);
    clearNode(els.drawerSourcesList);
    clearNode(els.drawerPolicyList);
    clearNode(els.drawerSimilarList);
    els.drawerUncertainSection.classList.add("hidden");
    els.drawerFramingSection.classList.add("hidden");
    els.drawerPolicySection.classList.add("hidden");
    els.drawerSimilarSection.classList.add("hidden");
    els.drawerSourcesDetails.removeAttribute("open");

    try {
      const res = await callPublicWorkflow("news.dashboard.detail", { external_key: externalKey });
      if (!res || !res.found || !res.story) {
        els.drawerTitle.textContent = "Brief Not Found";
        els.drawerFactualSummary.textContent = "No news brief matched key \"" + externalKey + "\".";
        return;
      }

      const story = res.story;
      const d = story.data || {};
      const srcCount = Number(d.source_count || 1);
      els.drawerCatBadge.textContent = formatCat(d.category);
      els.drawerSourceBadge.textContent = srcCount === 1 ? "1 source" : srcCount + " sources";
      els.drawerImpBadge.textContent = "Importance " + String(d.importance_score ?? 0) + "/100";
      els.drawerHypeBadge.textContent = "Hype stripped " + String(d.sensationalism_index ?? 0) + "/100";
      els.drawerDate.textContent = formatShortDate(story.observed_at);

      els.drawerTitle.textContent = String(d.neutral_headline || externalKey);
      els.drawerFactualSummary.textContent = String(d.factual_summary || "");

      renderBullets(els.drawerKeyFacts, d.key_facts);
      renderBullets(els.drawerConfirmed, d.what_is_confirmed);

      const uncertain = Array.isArray(d.what_is_uncertain) ? d.what_is_uncertain.filter(Boolean) : [];
      if (uncertain.length > 0) {
        renderBullets(els.drawerUncertain, uncertain);
        els.drawerUncertainSection.classList.remove("hidden");
      }

      const stripNote = String(d.sensationalism_stripped || "").trim();
      if (stripNote) {
        els.drawerFramingNote.textContent = stripNote;
        els.drawerFramingSection.classList.remove("hidden");
      }

      const rawSources = Array.isArray(d.sources) && d.sources.length > 0
        ? d.sources
        : (Array.isArray(res.covered_articles) ? res.covered_articles.map((a) => ({
            source_name: a.data?.source_name || "",
            raw_headline: a.data?.title || "",
            url: a.data?.url || "",
            published_at: a.data?.published_at || a.observed_at || "",
          })) : []);

      els.drawerSourcesSummary.textContent = "Raw Headlines & Original Source Links (" + rawSources.length + " — click to expand)";
      rawSources.forEach((src) => {
        const row = el("div", { className: "raw-source-row" });
        const metaTxt = [src.source_name || "Publisher", formatShortDate(src.published_at)].filter(Boolean).join(" · ");
        row.appendChild(el("div", { className: "raw-source-meta" }, metaTxt));
        const href = safeUrl(src.url);
        if (href) {
          row.appendChild(
            el("a", { className: "raw-source-link", href, target: "_blank", rel: "noopener noreferrer" }, String(src.raw_headline || href))
          );
        } else {
          row.appendChild(el("span", {}, String(src.raw_headline || "")));
        }
        els.drawerSourcesList.appendChild(row);
      });

      const policies = Array.isArray(res.related_policies) ? res.related_policies : [];
      if (policies.length > 0) {
        els.drawerPolicySection.classList.remove("hidden");
        policies.forEach((p) => {
          const href = safeUrl(p.dashboard_url);
          const simPill = el("span", { className: "pill pill-calm" }, Math.round(Number(p.similarity || 0) * 100) + "% match");
          const label = el("span", {}, String(p.title || p.external_key || ""));
          if (href) {
            els.drawerPolicyList.appendChild(
              el("a", { className: "linked-card", href, target: "_blank", rel: "noopener noreferrer" }, [label, simPill])
            );
          } else {
            els.drawerPolicyList.appendChild(el("div", { className: "linked-card" }, [label, simPill]));
          }
        });
      }

      const sims = Array.isArray(res.similar_stories) ? res.similar_stories : [];
      if (sims.length > 0) {
        els.drawerSimilarSection.classList.remove("hidden");
        sims.forEach((sim) => {
          const sd = sim.data || {};
          const btn = el("button", { type: "button", className: "linked-card" }, [
            el("span", {}, String(sd.neutral_headline || sim.external_key || "")),
            el("span", { className: "pill pill-calm" }, Math.round(Number(sim.similarity || 0) * 100) + "%"),
          ]);
          btn.addEventListener("click", () => openDetail(sim.external_key));
          els.drawerSimilarList.appendChild(btn);
        });
      }
    } catch (err) {
      els.drawerTitle.textContent = "Error loading brief";
      els.drawerFactualSummary.textContent = err.message || String(err);
    }
  }

  els.refreshBtn.addEventListener("click", () => {
    if (state.mode === "search" && state.queryText) runSearch(state.queryText);
    else loadList();
  });

  els.searchForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = els.searchInput.value.trim();
    if (!q) {
      loadList();
      return;
    }
    state.scope = els.searchScope.value;
    runSearch(q);
  });

  els.searchScope.addEventListener("change", () => {
    state.scope = els.searchScope.value;
    if (state.mode === "search" && state.queryText) runSearch(state.queryText);
  });

  els.clearSearchBtn.addEventListener("click", () => {
    els.searchInput.value = "";
    state.queryText = "";
    state.offset = 0;
    loadList();
  });

  els.minImportanceSelect.addEventListener("change", () => {
    state.minImportance = els.minImportanceSelect.value;
    state.offset = 0;
    loadList();
  });

  els.sortSelect.addEventListener("change", () => {
    state.sortBy = els.sortSelect.value;
    state.offset = 0;
    loadList();
  });

  if (els.pagePrevBtn) {
    els.pagePrevBtn.addEventListener("click", () => {
      if (state.offset <= 0) return;
      state.offset = Math.max(0, state.offset - state.limit);
      loadList();
      if (typeof window.scrollTo === "function") window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  if (els.pageNextBtn) {
    els.pageNextBtn.addEventListener("click", () => {
      if (state.offset + state.stories.length >= state.totalCount) return;
      state.offset += state.limit;
      loadList();
      if (typeof window.scrollTo === "function") window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  els.drawerCloseBtn.addEventListener("click", closeDrawer);
  els.drawerBackdrop.addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDrawer();
  });

  function getSystemTheme() {
    if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  }

  function applyTheme(theme, persist) {
    const resolved = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = resolved;
    if (els.themeToggleBtn) {
      const isDark = resolved === "dark";
      els.themeToggleBtn.textContent = isDark ? "☀️ Light" : "🌙 Dark";
      els.themeToggleBtn.setAttribute("aria-pressed", String(isDark));
    }
    if (persist) {
      try {
        window.localStorage.setItem("flock_news_theme", resolved);
      } catch (_err) {
        /* ignore restricted storage */
      }
    }
  }

  function initTheme() {
    let stored = "";
    try {
      stored = window.localStorage.getItem("flock_news_theme") || "";
    } catch (_err) {
      stored = "";
    }
    if (stored === "dark" || stored === "light") {
      applyTheme(stored, false);
    } else {
      applyTheme(getSystemTheme(), false);
    }
    if (els.themeToggleBtn) {
      els.themeToggleBtn.addEventListener("click", () => {
        const current = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
        applyTheme(current === "dark" ? "light" : "dark", true);
      });
    }
    if (window.matchMedia) {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const onMediaChange = (e) => {
        let userSet = "";
        try {
          userSet = window.localStorage.getItem("flock_news_theme") || "";
        } catch (_err) {
          userSet = "";
        }
        if (userSet !== "dark" && userSet !== "light") {
          applyTheme(e.matches ? "dark" : "light", false);
        }
      };
      if (typeof mq.addEventListener === "function") {
        mq.addEventListener("change", onMediaChange);
      }
    }
  }

  initTheme();

  const initialKey = (new URLSearchParams(window.location.search).get("key") || "").trim();
  loadList().then(() => {
    if (initialKey) openDetail(initialKey);
  });
})();
