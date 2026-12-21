// SPDX-License-Identifier: Apache-2.0
// House Credits App (externalized for strict CSP: script-src 'self')

(function () {
  "use strict";

  const DEFAULT_PRESETS = [
    { id: "earn_1", type: "earn", emoji: "🛏️", title: "Cleaned Bedroom", delta: 5 },
    { id: "earn_2", type: "earn", emoji: "🍽️", title: "Dishes & Kitchen", delta: 10 },
    { id: "earn_3", type: "earn", emoji: "📚", title: "Homework Done", delta: 10 },
    { id: "earn_4", type: "earn", emoji: "🤝", title: "Kindness Bonus", delta: 15 },
    { id: "spend_1", type: "spend", emoji: "🎮", title: "30m Screen Time", delta: -10 },
    { id: "spend_2", type: "spend", emoji: "🍦", title: "Pick Dessert", delta: -15 },
    { id: "spend_3", type: "spend", emoji: "🌙", title: "Stay Up Late", delta: -25 },
    { id: "spend_4", type: "spend", emoji: "🏆", title: "Special Prize", delta: -50 }
  ];

  let isSandbox = false;
  let currentCardUid = null;
  let currentCardObj = null;
  let cardsCache = [];
  let presetsCache = [...DEFAULT_PRESETS];
  let customizePresetsMode = false;
  let customSign = 1;

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function playTone(freq, durationMs, type = "sine") {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + durationMs / 1000);
    } catch (_) {}
  }

  function playChime(positive = true) {
    if (positive) {
      playTone(523.25, 110, "triangle");
      setTimeout(() => playTone(659.25, 110, "triangle"), 90);
      setTimeout(() => playTone(783.99, 220, "triangle"), 180);
    } else {
      playTone(440, 120, "sine");
      setTimeout(() => playTone(329.63, 220, "sine"), 110);
    }
  }

  function showConfirmModal(message, confirmLabel = "Delete") {
    return new Promise((resolve) => {
      document.getElementById("credits-confirm-backdrop")?.remove();
      const backdrop = document.createElement("div");
      backdrop.id = "credits-confirm-backdrop";
      backdrop.className = "modal-backdrop";
      backdrop.style.cssText = "display:flex;z-index:90;";

      const dialog = document.createElement("div");
      dialog.className = "modal";
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");

      const hdr = document.createElement("h3");
      hdr.style.margin = "0";
      hdr.textContent = "Confirm Action";

      const msgEl = document.createElement("div");
      msgEl.style.cssText = "font-size:0.9rem;color:var(--text);line-height:1.45;";
      msgEl.textContent = String(message || "");

      const btnRow = document.createElement("div");
      btnRow.style.cssText = "display:flex;gap:8px;justify-content:flex-end;margin-top:8px;";

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-outline";
      cancelBtn.textContent = "Cancel";

      const okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = "btn btn-danger";
      okBtn.textContent = confirmLabel || "Confirm";

      btnRow.appendChild(cancelBtn);
      btnRow.appendChild(okBtn);
      dialog.appendChild(hdr);
      dialog.appendChild(msgEl);
      dialog.appendChild(btnRow);
      backdrop.appendChild(dialog);
      document.body.appendChild(backdrop);

      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        document.removeEventListener("keydown", onKeyDown, true);
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
        resolve(Boolean(val));
      };
      const onKeyDown = (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          finish(false);
        }
      };
      document.addEventListener("keydown", onKeyDown, true);
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) finish(false);
      });
      cancelBtn.addEventListener("click", () => finish(false));
      okBtn.addEventListener("click", () => finish(true));
      try { cancelBtn.focus(); } catch (_) {}
    });
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.style.display = "block";
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => { el.style.display = "none"; }, 2600);
  }

  async function callWorkflow(tag, payload) {
    const resp = await fetch(`/api/apps/household/credits/${tag}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await resp.json();
    if (!resp.ok || data.status !== "ok") {
      throw new Error(data.error || `Workflow ${tag} failed`);
    }
    return (data.result && data.result.result !== undefined) ? data.result.result : data.result;
  }

  function setCustomSign(sign) {
    customSign = sign >= 0 ? 1 : -1;
    document.getElementById("btnSignPos").classList.toggle("active", customSign === 1);
    document.getElementById("btnSignNeg").classList.toggle("active", customSign === -1);
  }

  async function setSandboxMode(sandboxFlag) {
    isSandbox = Boolean(sandboxFlag);
    document.body.classList.toggle("toy-mode", isSandbox);
    document.getElementById("btnLiveMode").classList.toggle("active", !isSandbox);
    document.getElementById("btnToyMode").classList.toggle("active", isSandbox);

    const banner = document.getElementById("modeBanner");
    const bannerText = document.getElementById("modeBannerText");
    const badge = document.getElementById("modeBadge");

    if (isSandbox) {
      banner.className = "mode-banner toy";
      bannerText.textContent = "🧸 Toy Mode Sandbox — Tap & Play Freely (EKV)";
      badge.textContent = "EKV Sandbox";
      playChime(true);
    } else {
      banner.className = "mode-banner live";
      bannerText.textContent = "🔒 Live Postgres Ledger — Real House Credits";
      badge.textContent = "PostgreSQL";
    }

    await Promise.all([refreshPresets(), refreshCardList()]);
    if (currentCardUid && cardsCache.some(c => c.card_uid === currentCardUid)) {
      await loadCardBalance(currentCardUid);
    } else if (cardsCache.length > 0) {
      await loadCardBalance(cardsCache[0].card_uid);
    } else {
      currentCardUid = null;
      renderHeroCard(null);
    }
  }

  async function refreshPresets() {
    try {
      const res = await callWorkflow("get_presets", { sandbox: isSandbox });
      if (res && Array.isArray(res.presets) && res.presets.length > 0) {
        presetsCache = res.presets;
      } else {
        presetsCache = [...DEFAULT_PRESETS];
      }
    } catch (_) {
      presetsCache = [...DEFAULT_PRESETS];
    }
    renderPresets();
  }

  function toggleCustomizePresets() {
    customizePresetsMode = !customizePresetsMode;
    const label = customizePresetsMode ? "✓ Done" : "⚙️ Customize";
    document.getElementById("btnToggleCustomizeEarn").textContent = label;
    document.getElementById("btnToggleCustomizeSpend").textContent = label;
    renderPresets();
  }

  function renderPresets() {
    const earnList = presetsCache.filter(p => p.type === "earn" || p.delta > 0);
    const spendList = presetsCache.filter(p => p.type === "spend" || p.delta < 0);

    const renderButton = (p) => {
      const deltaNum = Number(p.delta || 0);
      const isEarn = deltaNum >= 0;
      const signStr = isEarn ? `+${deltaNum}` : `${deltaNum}`;
      const cls = isEarn ? "earn" : "spend";
      const deltaCls = isEarn ? "pos" : "neg";
      const pType = (p.type === "spend" || deltaNum < 0) ? "spend" : "earn";
      const safeId = escapeHtml(p.id || "");
      const safeTitle = escapeHtml(p.title || "");
      const safeEmoji = escapeHtml(p.emoji || (isEarn ? "✨" : "🎁"));
      const reasonText = `${p.title || ""} ${p.emoji || ""}`.trim();

      const editControls = customizePresetsMode ? `
        <div class="preset-edit-badges">
          <button type="button" class="btn btn-sm btn-outline preset-edit-btn" data-preset-type="${escapeHtml(pType)}" data-preset-id="${safeId}">✏️ Edit</button>
          <button type="button" class="btn btn-sm btn-danger preset-del-btn" data-preset-id="${safeId}">🗑️</button>
        </div>
      ` : "";

      return `
        <div class="preset-btn ${cls}" data-preset-id="${safeId}" data-preset-type="${escapeHtml(pType)}" data-delta="${deltaNum}" data-reason="${escapeHtml(reasonText)}">
          <div class="preset-top">
            <span>${safeEmoji}</span>
            <span class="preset-delta ${deltaCls}">${escapeHtml(signStr)}</span>
          </div>
          <div class="preset-title">${safeTitle}</div>
          ${editControls}
        </div>
      `;
    };

    document.getElementById("earnPresetsGrid").innerHTML = earnList.map(renderButton).join("");
    document.getElementById("spendPresetsGrid").innerHTML = spendList.map(renderButton).join("");
  }

  function openPresetModal(defaultType = "earn", presetId = null) {
    const existing = presetId ? presetsCache.find(p => p.id === presetId) : null;
    document.getElementById("presetModalTitle").textContent = existing
      ? `✏️ Edit "${existing.title}"`
      : (defaultType === "earn" ? "✨ Add Earn Chore / Win Button" : "🎁 Add Reward Button");
    document.getElementById("presetId").value = existing ? existing.id : "";
    document.getElementById("presetType").value = existing ? (existing.delta >= 0 ? "earn" : "spend") : defaultType;
    document.getElementById("presetTitle").value = existing ? existing.title : "";
    document.getElementById("presetEmoji").value = existing ? (existing.emoji || "⭐") : (defaultType === "earn" ? "✨" : "🎁");
    document.getElementById("presetAmount").value = existing ? Math.abs(existing.delta) : 10;
    document.getElementById("presetModal").style.display = "flex";
  }

  function closePresetModal() {
    document.getElementById("presetModal").style.display = "none";
  }

  async function submitPresetModal() {
    const id = document.getElementById("presetId").value.trim() || `preset_${Date.now()}`;
    const type = document.getElementById("presetType").value;
    const title = document.getElementById("presetTitle").value.trim();
    const emoji = document.getElementById("presetEmoji").value.trim() || (type === "earn" ? "✨" : "🎁");
    const rawAmt = Math.abs(parseInt(document.getElementById("presetAmount").value, 10));

    if (!title || isNaN(rawAmt) || rawAmt === 0) {
      showToast("Enter a valid button title and positive point amount");
      return;
    }

    const delta = type === "earn" ? rawAmt : -rawAmt;
    const updatedItem = { id, type, emoji, title, delta };
    const idx = presetsCache.findIndex(p => p.id === id);
    const nextPresets = [...presetsCache];
    if (idx >= 0) {
      nextPresets[idx] = updatedItem;
    } else {
      nextPresets.push(updatedItem);
    }

    try {
      const res = await callWorkflow("save_presets", {
        presets: nextPresets,
        sandbox: isSandbox
      });
      presetsCache = (res && Array.isArray(res.presets)) ? res.presets : nextPresets;
      closePresetModal();
      renderPresets();
      showToast(`Saved "${title}" button!`);
    } catch (err) {
      showToast("Failed saving button: " + err.message);
    }
  }

  async function deletePreset(presetId) {
    const target = presetsCache.find(p => p.id === presetId);
    if (!target) return;
    if (!(await showConfirmModal(`Remove button "${target.title}"?`, "Remove"))) return;
    const nextPresets = presetsCache.filter(p => p.id !== presetId);
    try {
      const res = await callWorkflow("save_presets", {
        presets: nextPresets,
        sandbox: isSandbox
      });
      presetsCache = (res && Array.isArray(res.presets)) ? res.presets : nextPresets;
      renderPresets();
      showToast(`Removed "${target.title}"`);
    } catch (err) {
      showToast("Failed removing button: " + err.message);
    }
  }

  async function refreshCardList() {
    try {
      const res = await callWorkflow("list_cards", { sandbox: isSandbox });
      cardsCache = (res && Array.isArray(res.cards)) ? res.cards.filter(c => c && c.card_uid && c.holder_name) : [];
      renderCardsStrip();
      renderManageCardsList();
      if (!currentCardUid && cardsCache.length > 0) {
        await loadCardBalance(cardsCache[0].card_uid);
      } else if (cardsCache.length === 0) {
        currentCardUid = null;
        renderHeroCard(null);
      }
    } catch (err) {
      showToast("Error loading cards: " + err.message);
    }
  }

  function renderCardsStrip() {
    const strip = document.getElementById("cardsStrip");
    if (!cardsCache.length) {
      strip.innerHTML = `<div style="color:var(--muted);font-size:0.84rem;">No cards registered in ${isSandbox ? "Toy Mode" : "Live Ledger"} yet. Tap <b>+ New</b> or scan an NFC tag!</div>`;
      return;
    }
    strip.innerHTML = cardsCache.map(c => {
      const active = c.card_uid === currentCardUid ? "selected" : "";
      return `<button type="button" class="kid-pill ${active}" data-card-uid="${escapeHtml(c.card_uid)}">
        <span>${escapeHtml(c.avatar_emoji || "💳")}</span>
        <span>${escapeHtml(c.holder_name)}</span>
        <span style="opacity:0.8;">⭐ ${escapeHtml(String(c.balance ?? 0))}</span>
      </button>`;
    }).join("");
  }

  async function loadCardBalance(cardUid) {
    currentCardUid = cardUid;
    renderCardsStrip();
    try {
      const res = await callWorkflow("balance", {
        card_uid: cardUid,
        sandbox: isSandbox
      });
      if (!res || !res.found) {
        showToast(`New card scanned (${cardUid})! Provisioning...`);
        openProvisionModal(cardUid);
        return;
      }
      renderHeroCard(res.card);
    } catch (err) {
      showToast("Lookup failed: " + err.message);
    }
  }

  function renderHeroCard(card) {
    currentCardObj = card || null;
    const actionsEl = document.getElementById("heroActions");
    if (!card) {
      actionsEl.style.display = "none";
      document.getElementById("cardAvatar").textContent = "💳";
      document.getElementById("cardName").textContent = "Tap an NFC Card";
      document.getElementById("cardUid").textContent = "No card selected";
      document.getElementById("cardBalance").textContent = "--";
      document.getElementById("cardModeLabel").textContent = isSandbox ? "🧸 Toy Mode Sandbox" : "🔒 Live House Ledger";
      document.getElementById("historyList").innerHTML = `<div style="color:var(--muted);font-size:0.85rem;">Select or scan a card.</div>`;
      return;
    }
    actionsEl.style.display = "flex";
    document.getElementById("cardAvatar").textContent = card.avatar_emoji || "⭐";
    document.getElementById("cardName").textContent = card.holder_name || "Unnamed Card";
    document.getElementById("cardUid").textContent = `UID: ${card.card_uid}`;
    document.getElementById("cardBalance").textContent = card.balance;
    document.getElementById("cardModeLabel").textContent = isSandbox
      ? "🧸 TOY MODE BALANCE (EKV SANDBOX)"
      : "🔒 OFFICIAL HOUSE CREDITS (POSTGRES)";

    const history = Array.isArray(card.history) ? card.history : [];
    const hEl = document.getElementById("historyList");
    if (!history.length) {
      hEl.innerHTML = `<div style="color:var(--muted);font-size:0.85rem;">No transactions recorded yet.</div>`;
    } else {
      hEl.innerHTML = history.map(item => {
        const deltaNum = Number(item.delta || 0);
        const sign = deltaNum >= 0 ? `+${deltaNum}` : `${deltaNum}`;
        const cls = deltaNum >= 0 ? "pos" : "neg";
        const dt = item.timestamp ? new Date(item.timestamp * 1000).toLocaleString() : "";
        return `<div class="history-item">
          <div>
            <div class="history-reason">${escapeHtml(item.reason || "")}</div>
            <div class="history-time">${dt ? escapeHtml(dt) + " • " : ""}Bal: ⭐ ${escapeHtml(String(item.balance_after ?? ""))}</div>
          </div>
          <div class="preset-delta ${cls}">${escapeHtml(sign)}</div>
        </div>`;
      }).join("");
    }
  }

  async function runTransaction(delta, reason) {
    if (!currentCardUid) {
      showToast("Tap an NFC card or select a kid first!");
      return;
    }
    try {
      const res = await callWorkflow("transaction", {
        card_uid: currentCardUid,
        delta: Number(delta),
        reason: String(reason),
        sandbox: isSandbox
      });
      playChime(delta >= 0);
      renderHeroCard(res.card);
      await refreshCardList();
      const sign = delta >= 0 ? `+${delta}` : `${delta}`;
      showToast(`${sign} ⭐ (${reason})`);
    } catch (err) {
      showToast("Transaction failed: " + err.message);
    }
  }

  async function submitCustomTransaction() {
    const rawVal = parseInt(document.getElementById("customDelta").value, 10);
    const reasonVal = document.getElementById("customReason").value.trim();
    if (isNaN(rawVal) || rawVal === 0) {
      showToast("Enter a non-zero credit amount");
      return;
    }
    if (!reasonVal) {
      showToast("Enter a reason for this adjustment");
      return;
    }
    const finalDelta = rawVal < 0 ? rawVal : (rawVal * customSign);
    document.getElementById("customDelta").value = "";
    document.getElementById("customReason").value = "";
    await runTransaction(finalDelta, reasonVal);
  }

  function openProvisionModal(prefillUid = "", existingCard = null) {
    document.getElementById("provModalTitle").textContent = existingCard
      ? `✏️ Edit ${existingCard.holder_name}'s Card`
      : "🪪 Register New NFC Card";
    document.getElementById("provUid").value = existingCard
      ? existingCard.card_uid
      : (prefillUid || `card-${Math.random().toString(16).slice(2, 8)}`);
    document.getElementById("provName").value = existingCard ? existingCard.holder_name : "";
    document.getElementById("provEmoji").value = existingCard ? (existingCard.avatar_emoji || "🦖") : "🦖";
    document.getElementById("provBalance").value = existingCard ? existingCard.balance : 25;
    document.getElementById("provisionModal").style.display = "flex";
  }

  function editCurrentCard() {
    if (!currentCardObj) return;
    openProvisionModal(currentCardObj.card_uid, currentCardObj);
  }

  function closeProvisionModal() {
    document.getElementById("provisionModal").style.display = "none";
  }

  async function submitProvisionCard() {
    const card_uid = document.getElementById("provUid").value.trim().toLowerCase();
    const holder_name = document.getElementById("provName").value.trim();
    const avatar_emoji = document.getElementById("provEmoji").value.trim() || "⭐";
    const balance = parseInt(document.getElementById("provBalance").value, 10);

    if (!card_uid || !holder_name || isNaN(balance)) {
      showToast("Please fill in Card UID, Name, and Starting Balance");
      return;
    }
    try {
      const res = await callWorkflow("provision", {
        card_uid,
        holder_name,
        avatar_emoji,
        balance,
        sandbox: isSandbox
      });
      closeProvisionModal();
      currentCardUid = card_uid;
      playChime(true);
      showToast(`Saved ${holder_name}'s card!`);
      await refreshCardList();
      renderHeroCard(res.card);
    } catch (err) {
      showToast("Provision failed: " + err.message);
    }
  }

  function openManageCardsModal() {
    document.getElementById("manageModalSub").textContent = isSandbox
      ? "Showing cards in Toy Mode Sandbox (EKV)"
      : "Showing cards in Official Live Ledger (PostgreSQL)";
    renderManageCardsList();
    document.getElementById("manageCardsModal").style.display = "flex";
  }

  function closeManageCardsModal() {
    document.getElementById("manageCardsModal").style.display = "none";
  }

  function renderManageCardsList() {
    const listEl = document.getElementById("manageCardsList");
    if (!listEl) return;
    if (!cardsCache.length) {
      listEl.innerHTML = `<div style="color:var(--muted);font-size:0.86rem;padding:12px 0;">No cards registered in this mode yet.</div>`;
      return;
    }
    listEl.innerHTML = cardsCache.map(c => `
      <div class="manage-card-row">
        <div class="manage-select-card" data-card-uid="${escapeHtml(c.card_uid)}" style="display:flex;align-items:center;gap:10px;cursor:pointer;">
          <span style="font-size:1.7rem;">${escapeHtml(c.avatar_emoji || "💳")}</span>
          <div>
            <div style="font-weight:800;">${escapeHtml(c.holder_name)} <span style="color:#fcd34d;">⭐ ${escapeHtml(String(c.balance ?? 0))}</span></div>
            <div style="font-family:monospace;font-size:0.75rem;color:var(--muted);">UID: ${escapeHtml(c.card_uid)}</div>
          </div>
        </div>
        <div style="display:flex;gap:6px;">
          <button type="button" class="btn btn-outline manage-edit-card-btn" data-card-uid="${escapeHtml(c.card_uid)}">Edit</button>
          <button type="button" class="btn btn-danger manage-del-card-btn" data-card-uid="${escapeHtml(c.card_uid)}">🗑️</button>
        </div>
      </div>
    `).join("");
  }

  async function selectFromManage(uid) {
    closeManageCardsModal();
    await loadCardBalance(uid);
  }

  function editCardByUid(uid) {
    const found = cardsCache.find(c => c.card_uid === uid);
    if (!found) return;
    closeManageCardsModal();
    openProvisionModal(found.card_uid, found);
  }

  async function deleteCardPrompt(uid) {
    if (!uid) return;
    const found = cardsCache.find(c => c.card_uid === uid);
    const label = found ? `${found.holder_name} (${uid})` : uid;
    const modeName = isSandbox ? "Toy Mode Sandbox" : "LIVE Postgres Ledger";
    if (!(await showConfirmModal(`Delete card "${label}" from ${modeName}?`, "Delete"))) {
      return;
    }
    try {
      await callWorkflow("delete_card", {
        card_uid: uid,
        sandbox: isSandbox
      });
      showToast(`Deleted card ${label}`);
      if (currentCardUid === uid) {
        currentCardUid = null;
      }
      await refreshCardList();
    } catch (err) {
      showToast("Delete failed: " + err.message);
    }
  }

  async function startNfcScanner() {
    const dot = document.getElementById("nfcDot");
    const title = document.getElementById("nfcStatusTitle");
    const sub = document.getElementById("nfcStatusSub");

    if (!("NDEFReader" in window)) {
      const httpsPort = location.port === "18090" ? "18443" : "8443";
      const httpsUrl = `https://${location.hostname}:${httpsPort}/apps/credits/`;
      title.textContent = "Web NFC Unavailable";
      if (window.isSecureContext) {
        sub.textContent = "Requires Android Chrome with NFC enabled";
      } else {
        sub.textContent = "";
        sub.appendChild(document.createTextNode("Open "));
        const link = document.createElement("a");
        link.href = httpsUrl;
        link.style.cssText = "color:#38bdf8;text-decoration:underline;font-weight:600;";
        link.textContent = httpsUrl;
        sub.appendChild(link);
        sub.appendChild(document.createTextNode(" for NFC"));
      }
      showToast(`Use HTTPS port ${httpsPort} on Android Chrome for hardware NFC`);
      return;
    }

    try {
      const ndef = new NDEFReader();
      await ndef.scan();
      dot.classList.add("scanning");
      title.textContent = "NFC Active — Tap Card Now";
      sub.textContent = "Hold 3D-printed card against back of phone";
      showToast("📡 NFC Scanner Active! Tap any card.");

      ndef.onreading = async (event) => {
        const uid = (event.serialNumber || "").trim().toLowerCase();
        if (!uid) return;
        playTone(880, 90, "sine");
        document.getElementById("provUid").value = uid;
        showToast(`💳 Card tapped: ${uid}`);
        await loadCardBalance(uid);
      };
    } catch (err) {
      title.textContent = "NFC Permission Denied";
      sub.textContent = err.message;
      showToast("NFC Error: " + err.message);
    }
  }

  function wireEventHandlers() {
    document.getElementById("btnLiveMode")?.addEventListener("click", () => setSandboxMode(false));
    document.getElementById("btnToyMode")?.addEventListener("click", () => setSandboxMode(true));
    document.getElementById("btnStartNfc")?.addEventListener("click", startNfcScanner);
    document.getElementById("btnManageCards")?.addEventListener("click", openManageCardsModal);
    document.getElementById("btnNewCard")?.addEventListener("click", () => openProvisionModal());
    document.getElementById("btnEditCurrentCard")?.addEventListener("click", editCurrentCard);
    document.getElementById("btnDeleteCurrentCard")?.addEventListener("click", () => deleteCardPrompt(currentCardUid));
    document.getElementById("btnAddEarnPreset")?.addEventListener("click", () => openPresetModal("earn"));
    document.getElementById("btnAddSpendPreset")?.addEventListener("click", () => openPresetModal("spend"));
    document.getElementById("btnToggleCustomizeEarn")?.addEventListener("click", toggleCustomizePresets);
    document.getElementById("btnToggleCustomizeSpend")?.addEventListener("click", toggleCustomizePresets);
    document.getElementById("btnSignPos")?.addEventListener("click", () => setCustomSign(1));
    document.getElementById("btnSignNeg")?.addEventListener("click", () => setCustomSign(-1));
    document.getElementById("btnCustomApply")?.addEventListener("click", submitCustomTransaction);
    document.getElementById("btnCloseProvModal")?.addEventListener("click", closeProvisionModal);
    document.getElementById("btnSaveProvCard")?.addEventListener("click", submitProvisionCard);
    document.getElementById("btnClosePresetModal")?.addEventListener("click", closePresetModal);
    document.getElementById("btnSavePresetModal")?.addEventListener("click", submitPresetModal);
    document.getElementById("btnCloseManageCards")?.addEventListener("click", closeManageCardsModal);

    const handlePresetGridClick = (ev) => {
      const delBtn = ev.target.closest(".preset-del-btn");
      if (delBtn) {
        ev.stopPropagation();
        deletePreset(delBtn.dataset.presetId);
        return;
      }
      const editBtn = ev.target.closest(".preset-edit-btn");
      if (editBtn) {
        ev.stopPropagation();
        openPresetModal(editBtn.dataset.presetType || "earn", editBtn.dataset.presetId);
        return;
      }
      const btn = ev.target.closest(".preset-btn");
      if (!btn) return;
      if (customizePresetsMode) {
        openPresetModal(btn.dataset.presetType || "earn", btn.dataset.presetId);
      } else {
        runTransaction(Number(btn.dataset.delta || 0), btn.dataset.reason || "");
      }
    };
    document.getElementById("earnPresetsGrid")?.addEventListener("click", handlePresetGridClick);
    document.getElementById("spendPresetsGrid")?.addEventListener("click", handlePresetGridClick);

    document.getElementById("cardsStrip")?.addEventListener("click", (ev) => {
      const btn = ev.target.closest(".kid-pill");
      if (btn && btn.dataset.cardUid) {
        loadCardBalance(btn.dataset.cardUid);
      }
    });

    document.getElementById("manageCardsList")?.addEventListener("click", (ev) => {
      const delBtn = ev.target.closest(".manage-del-card-btn");
      if (delBtn && delBtn.dataset.cardUid) {
        deleteCardPrompt(delBtn.dataset.cardUid);
        return;
      }
      const editBtn = ev.target.closest(".manage-edit-card-btn");
      if (editBtn && editBtn.dataset.cardUid) {
        editCardByUid(editBtn.dataset.cardUid);
        return;
      }
      const sel = ev.target.closest(".manage-select-card");
      if (sel && sel.dataset.cardUid) {
        selectFromManage(sel.dataset.cardUid);
      }
    });
  }

  window.addEventListener("DOMContentLoaded", async () => {
    wireEventHandlers();
    await Promise.all([refreshPresets(), refreshCardList()]);
  });
})();
