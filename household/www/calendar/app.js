// SPDX-License-Identifier: Apache-2.0
// Family Whiteboard Calendar App (externalized for strict CSP: script-src 'self')

(function () {
  "use strict";

  const AVAILABLE_COLORS = [
    { value: "blue", name: "Blue" },
    { value: "pink", name: "Pink" },
    { value: "purple", name: "Purple" },
    { value: "green", name: "Green" },
    { value: "amber", name: "Amber / Orange" },
    { value: "cyan", name: "Cyan / Teal" },
    { value: "red", name: "Red" },
    { value: "slate", name: "Slate / White" }
  ];
  const ALLOWED_COLORS = new Set(AVAILABLE_COLORS.map(c => c.value));

  const MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  let currentYear = 2026;
  let currentMonth = 9; // October 2026
  let activeMarker = "blue";
  let activeFilterColor = null;
  let eventsCache = [];
  let markersConfig = [];
  let stampsConfig = [];
  let liveCardsCache = [];
  let chorePresetsCache = [];
  let rewardPresetsCache = [];
  let editStampsMode = false;
  let draggedEventId = null;
  let dropHandledInsideDay = false;
  let modalCreditSign = 1;

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeColor(color, fallback = "blue") {
    const clean = String(color || "").trim().toLowerCase();
    return ALLOWED_COLORS.has(clean) ? clean : fallback;
  }

  function playChime(positive = true) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const notes = positive ? [523.25, 659.25, 783.99] : [440, 329.63];
      notes.forEach((freq, idx) => {
        setTimeout(() => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "triangle";
          osc.frequency.value = freq;
          gain.gain.setValueAtTime(0.14, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.16);
        }, idx * 85);
      });
    } catch (_) {}
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.style.display = "block";
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => { el.style.display = "none"; }, 2600);
  }

  function getYearMonthStr(y, m) {
    return `${y}-${String(m + 1).padStart(2, "0")}`;
  }

  function formatDateStr(y, m, d) {
    return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }

  function setModalCreditSign(sign) {
    modalCreditSign = sign < 0 ? -1 : 1;
    document.getElementById("btnModalEarn").classList.toggle("active", modalCreditSign === 1);
    document.getElementById("btnModalSpend").classList.toggle("active", modalCreditSign === -1);
  }

  async function callWorkflow(category, tag, payload) {
    const resp = await fetch(`/api/apps/household/${category}/${tag}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await resp.json();
    if (!resp.ok || data.status !== "ok") {
      throw new Error(data.error || `Workflow ${category}.${tag} failed`);
    }
    return (data.result && data.result.result !== undefined) ? data.result.result : data.result;
  }

  async function callCalendarWorkflow(tag, payload) {
    return callWorkflow("calendar", tag, payload);
  }

  async function loadCreditsData() {
    try {
      const [cardsRes, presetsRes] = await Promise.all([
        callWorkflow("credits", "list_cards", { sandbox: false }),
        callWorkflow("credits", "get_presets", { sandbox: false })
      ]);
      liveCardsCache = (cardsRes && Array.isArray(cardsRes.cards))
        ? cardsRes.cards.filter(c => c && c.card_uid && c.holder_name)
        : [];
      const allPresets = (presetsRes && Array.isArray(presetsRes.presets)) ? presetsRes.presets : [];
      chorePresetsCache = allPresets.filter(p => p.type === "earn" || p.delta > 0);
      rewardPresetsCache = allPresets.filter(p => p.type === "spend" || p.delta < 0);
    } catch (_) {
      liveCardsCache = [];
      chorePresetsCache = [];
      rewardPresetsCache = [];
    }
    renderHeaderCredits();
    populateCardSelect();
    renderToolbar();
  }

  function renderHeaderCredits() {
    const strip = document.getElementById("liveCreditsStrip");
    if (!strip) return;
    strip.innerHTML = liveCardsCache.map(c => `
      <a href="/apps/credits/" class="credit-pill" title="Click to open House Credits">
        <span>${escapeHtml(c.avatar_emoji || "💳")}</span>
        <span>${escapeHtml(c.holder_name)}</span>
        <span style="color:#fcd34d;">⭐ ${escapeHtml(String(c.balance ?? 0))}</span>
      </a>
    `).join("");
  }

  function populateCardSelect() {
    const sel = document.getElementById("evtAssignedCard");
    if (!sel) return;
    let html = `<option value="">-- No Card / General --</option>`;
    html += liveCardsCache.map(c => `<option value="${escapeHtml(c.card_uid)}">${escapeHtml(c.avatar_emoji || "💳")} ${escapeHtml(c.holder_name)} (⭐ ${escapeHtml(String(c.balance ?? 0))})</option>`).join("");
    sel.innerHTML = html;
  }

  function resolveCardUidForMarkerColor(color) {
    const marker = markersConfig.find(m => m.color === color);
    if (!marker) return liveCardsCache.length === 1 ? liveCardsCache[0].card_uid : "";
    if (marker.card_uid) return marker.card_uid;
    const mLabel = (marker.label || "").toLowerCase();
    const matched = liveCardsCache.find(c =>
      c.holder_name.toLowerCase() === mLabel ||
      mLabel.includes(c.holder_name.toLowerCase()) ||
      c.holder_name.toLowerCase().includes(mLabel)
    );
    return matched ? matched.card_uid : "";
  }

  async function loadBoardConfig() {
    try {
      const res = await callCalendarWorkflow("get_config", {});
      markersConfig = Array.isArray(res.markers) ? res.markers : [];
      stampsConfig = Array.isArray(res.stamps) ? res.stamps : [];
    } catch (_) {
      markersConfig = [
        { id: "blue", label: "Member 1", emoji: "🔵", color: "blue" },
        { id: "pink", label: "Member 2", emoji: "🌸", color: "pink" },
        { id: "purple", label: "Spouse", emoji: "🟣", color: "purple" },
        { id: "green", label: "Me", emoji: "🟢", color: "green" },
        { id: "slate", label: "School / Family", emoji: "⚫", color: "slate" },
        { id: "amber", label: "Appointments", emoji: "🟠", color: "amber" }
      ];
      stampsConfig = [];
    }
    if (markersConfig.length && !markersConfig.some(m => m.color === activeMarker)) {
      activeMarker = safeColor(markersConfig[0].color);
    }
    renderToolbar();
    populateColorSelects();
  }

  function populateColorSelects() {
    const opts = markersConfig.map(m => `<option value="${safeColor(m.color)}">${escapeHtml(m.emoji || "●")} ${escapeHtml(m.label || "")}</option>`).join("");
    document.getElementById("evtColor").innerHTML = opts;
    document.getElementById("stampColor").innerHTML = opts;
  }

  function renderToolbar() {
    const mTray = document.getElementById("markerTray");
    const allActive = activeFilterColor === null ? "active-filter" : "";
    let mHtml = `<button type="button" class="marker-pill all-btn ${allActive}" data-marker-all="1">✨ All</button>`;
    mHtml += markersConfig.map(m => {
      const col = safeColor(m.color);
      const isFilter = activeFilterColor === col ? "active-filter" : "";
      const isPen = activeMarker === col ? "active-pen" : "";
      return `<button type="button" class="marker-pill color-${col} ${isFilter} ${isPen}"
                      title="Filter by ${escapeHtml(m.label)} & write with ${escapeHtml(m.label)}'s marker"
                      data-marker-color="${col}">
                <span>${escapeHtml(m.emoji || "●")}</span>
                <span>${escapeHtml(m.label)}</span>
              </button>`;
    }).join("");
    mHtml += `<button type="button" id="btnOpenMarkersModal" class="btn btn-sm">⚙️ Markers</button>`;
    mTray.innerHTML = mHtml;

    const sTray = document.getElementById("stampsTray");
    let sHtml = `<span style="font-size:0.74rem;color:var(--muted);font-weight:800;">Event Stamps:</span>`;
    if (!stampsConfig.length) {
      sHtml += `<span style="font-size:0.75rem;color:var(--muted);">None</span>`;
    } else {
      sHtml += stampsConfig.map(s => {
        const timeBadge = s.time_str ? `<span style="opacity:0.8;font-size:0.7rem;">${escapeHtml(s.time_str)}</span>` : "";
        const delBtn = editStampsMode
          ? `<button type="button" class="stamp-del-btn" data-stamp-id="${escapeHtml(s.id)}">✕</button>`
          : "";
        return `<div class="stamp-chip color-${safeColor(s.color, "blue")}"
                     draggable="true"
                     data-stamp-id="${escapeHtml(s.id)}">
                  <span>${escapeHtml(s.emoji || "")} ${escapeHtml(s.title)}</span>
                  ${timeBadge}
                  ${delBtn}
                </div>`;
      }).join("");
    }
    sHtml += `
      <button type="button" id="btnAddStamp" class="btn btn-sm">+ Stamp</button>
      <button type="button" id="btnToggleEditStamps" class="btn btn-sm">${editStampsMode ? "✓ Done" : "⚙️"}</button>
    `;
    sTray.innerHTML = sHtml;

    const activeMarkerObj = markersConfig.find(m => m.color === activeMarker);
    const activePenLabel = activeMarkerObj ? `${activeMarkerObj.emoji || ""} ${activeMarkerObj.label}` : activeMarker;

    const cTray = document.getElementById("choreStampsTray");
    let cHtml = `<span style="font-size:0.74rem;color:#6ee7b7;font-weight:800;">✨ Chores (${escapeHtml(activePenLabel)}):</span>`;
    if (!chorePresetsCache.length) {
      cHtml += `<span style="font-size:0.75rem;color:var(--muted);">None</span>`;
    } else {
      cHtml += chorePresetsCache.map(p => `
        <div class="stamp-chip chore-stamp"
             draggable="true"
             data-preset-id="${escapeHtml(p.id)}"
             data-preset-kind="earn">
          <span>${escapeHtml(p.emoji || "✨")} ${escapeHtml(p.title)}</span>
          <span class="credit-badge">+${Math.abs(Number(p.delta || 0))}⭐</span>
        </div>
      `).join("");
    }
    cTray.innerHTML = cHtml;

    const rTray = document.getElementById("rewardStampsTray");
    let rHtml = `<span style="font-size:0.74rem;color:#fda4af;font-weight:800;">🎁 Rewards (${escapeHtml(activePenLabel)}):</span>`;
    if (!rewardPresetsCache.length) {
      rHtml += `<span style="font-size:0.75rem;color:var(--muted);">None</span>`;
    } else {
      rHtml += rewardPresetsCache.map(p => `
        <div class="stamp-chip reward-stamp"
             draggable="true"
             data-preset-id="${escapeHtml(p.id)}"
             data-preset-kind="spend">
          <span>${escapeHtml(p.emoji || "🎁")} ${escapeHtml(p.title)}</span>
          <span class="credit-badge neg">-${Math.abs(Number(p.delta || 0))}⭐</span>
        </div>
      `).join("");
    }
    rTray.innerHTML = rHtml;
  }

  function setMarkerFilter(color) {
    if (color === null) {
      activeFilterColor = null;
    } else {
      const clean = safeColor(color);
      activeMarker = clean;
      activeFilterColor = (activeFilterColor === clean) ? null : clean;
    }
    renderToolbar();
    renderCalendarGrid();
  }

  function toggleEditStamps() {
    editStampsMode = !editStampsMode;
    renderToolbar();
  }

  async function loadMonthEvents() {
    const ym = getYearMonthStr(currentYear, currentMonth);
    document.getElementById("monthTitle").textContent = `${MONTH_NAMES[currentMonth]} ${currentYear}`;
    try {
      const res = await callCalendarWorkflow("list_events", { year_month: ym });
      eventsCache = (res && Array.isArray(res.events)) ? res.events.filter(e => e && e.event_id && e.title) : [];
    } catch (_) {
      eventsCache = [];
    }
    renderCalendarGrid();
  }

  function changeMonth(delta) {
    currentMonth += delta;
    if (currentMonth < 0) { currentMonth = 11; currentYear--; }
    else if (currentMonth > 11) { currentMonth = 0; currentYear++; }
    loadMonthEvents();
  }

  function jumpToToday() {
    const now = new Date();
    currentYear = now.getFullYear();
    currentMonth = now.getMonth();
    loadMonthEvents();
  }

  function parseSmartQuickInput(rawText) {
    let text = rawText.trim();
    let credit_delta = 0;
    const creditRegex = /(?:^|\s)([+-]\d+)\s*⭐?(?=\s|$)/;
    const cMatch = text.match(creditRegex);
    if (cMatch) {
      credit_delta = parseInt(cMatch[1], 10) || 0;
      text = text.replace(cMatch[0], " ").trim();
    }

    const timeRegex = /\b(\d{1,2}(?::\d{2})?\s*(?:am|pm|a|p))\b/i;
    const match = text.match(timeRegex);
    if (match) {
      const time_str = match[1];
      const title = text.replace(match[0], "").replace(/\s{2,}/g, " ").trim() || text;
      return { title, time_str, credit_delta };
    }
    return { title: text, time_str: "", credit_delta };
  }

  function renderCalendarGrid() {
    const grid = document.getElementById("calendarGrid");
    const firstDayOfMonth = new Date(currentYear, currentMonth, 1).getDay();
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const todayStr = formatDateStr(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());

    let html = "";
    for (let i = 0; i < firstDayOfMonth; i++) {
      html += `<div class="day-cell other-month"></div>`;
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = formatDateStr(currentYear, currentMonth, d);
      const isToday = dateStr === todayStr;
      const isPast = dateStr < todayStr;

      const dayEvents = eventsCache.filter(e => {
        if (activeFilterColor && (e.color || "blue") !== activeFilterColor) return false;
        const s = e.start_date || "";
        const end = e.end_date || s;
        return dateStr >= s && dateStr <= end;
      });

      const chipsHtml = dayEvents.map(e => {
        const isMulti = e.end_date && e.end_date !== e.start_date;
        const colorCls = `color-${safeColor(e.color, "blue")}`;
        const spanCls = isMulti ? "span-banner" : "";
        const isDone = Boolean(e.completed);
        const doneCls = isDone ? "completed-chore" : "";
        const cDelta = parseInt(e.credit_delta || 0, 10);
        const isCompletable = cDelta !== 0 || isDone;
        const isReward = cDelta < 0;
        const timeHtml = e.time_str ? `<span class="evt-time">${escapeHtml(e.time_str)}</span>` : "";
        const prefix = (isMulti && dateStr > e.start_date) ? "↳ " : "";
        const safeEvtId = escapeHtml(e.event_id);

        const checkBtnHtml = isCompletable ? `
          <button type="button" class="chore-check ${isDone ? "checked" : ""} ${isReward ? "reward-check" : ""}"
                  title="${isDone ? "Click to undo" : (isReward ? "Click to confirm & deduct stars" : "Click to mark complete & award stars")}"
                  data-event-id="${safeEvtId}">
            ${isDone ? "✓" : ""}
          </button>
        ` : "";

        let badgeHtml = "";
        if (cDelta > 0) {
          badgeHtml = `<span class="credit-badge">+${cDelta}⭐</span>`;
        } else if (cDelta < 0) {
          badgeHtml = `<span class="credit-badge neg">${cDelta}⭐</span>`;
        }

        return `
          <div class="evt-chip ${colorCls} ${spanCls} ${doneCls}"
               draggable="true"
               data-event-id="${safeEvtId}"
               data-date="${escapeHtml(dateStr)}">
            <div style="display:flex;align-items:center;gap:5px;min-width:0;">
              ${checkBtnHtml}
              <span class="evt-title-text">${prefix}${timeHtml}${escapeHtml(e.title)}</span>
            </div>
            ${badgeHtml}
          </div>
        `;
      }).join("");

      html += `
        <div class="day-cell ${isToday ? "today" : ""} ${isPast ? "past-day" : ""}"
             data-date="${escapeHtml(dateStr)}">
          <div class="day-top">
            <span class="day-num">${d}</span>
            <button type="button" class="quick-add-btn" title="Full Event / Chore / Reward Options" data-date="${escapeHtml(dateStr)}">+</button>
          </div>
          <div class="events-stack" id="stack-${escapeHtml(dateStr)}">
            ${chipsHtml}
          </div>
        </div>
      `;
    }
    grid.innerHTML = html;
  }

  async function toggleChoreComplete(eventId) {
    try {
      const res = await callCalendarWorkflow("toggle_complete", { event_id: eventId });
      const evt = res.event || {};
      const cDelta = parseInt(evt.credit_delta || 0, 10);
      const appliedDelta = evt.completed ? cDelta : -cDelta;
      playChime(appliedDelta >= 0);
      if (res.credit_tx && res.credit_tx.card) {
        const c = res.credit_tx.card;
        const sign = appliedDelta >= 0 ? `+${appliedDelta}` : `${appliedDelta}`;
        showToast(`${sign}⭐ for ${c.holder_name} (New Bal: ⭐ ${c.balance})`);
      } else {
        showToast(evt.completed ? `✅ Checked "${evt.title}"!` : `↩️ Unchecked "${evt.title}"`);
      }
      await Promise.all([loadMonthEvents(), loadCreditsData()]);
    } catch (err) {
      showToast("Toggle failed: " + err.message);
    }
  }

  function startInlineWrite(dateStr, cellEl) {
    if (cellEl.querySelector(".inline-input")) return;
    const stack = cellEl.querySelector(".events-stack");
    const input = document.createElement("input");
    input.type = "text";
    input.className = "inline-input";
    const penObj = markersConfig.find(m => m.color === activeMarker);
    input.placeholder = `Write (${penObj ? penObj.label : activeMarker}): "Chore +10" or "Ice Cream -15"...`;
    input.addEventListener("click", (e) => e.stopPropagation());

    let saved = false;
    const commit = async () => {
      if (saved) return;
      saved = true;
      const val = input.value.trim();
      input.remove();
      if (!val) return;
      const { title, time_str, credit_delta } = parseSmartQuickInput(val);
      const event_id = `evt_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
      const assigned_card_uid = credit_delta !== 0 ? resolveCardUidForMarkerColor(activeMarker) : "";
      await callCalendarWorkflow("save_event", {
        event_id,
        title,
        time_str,
        start_date: dateStr,
        end_date: dateStr,
        color: activeMarker,
        credit_delta,
        assigned_card_uid,
        completed: false
      });
      await loadMonthEvents();
    };

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); commit(); }
      else if (e.key === "Escape") { saved = true; input.remove(); }
    });
    input.addEventListener("blur", () => commit());
    stack.appendChild(input);
    input.focus();
  }

  function onEventDragStart(ev, eventId) {
    draggedEventId = eventId;
    dropHandledInsideDay = false;
    document.body.classList.add("dragging-event");
    ev.dataTransfer.setData("text/plain", JSON.stringify({ mode: "move", event_id: eventId }));
  }

  async function onEventDragEnd() {
    document.body.classList.remove("dragging-event");
    if (draggedEventId && !dropHandledInsideDay) {
      const idToDelete = draggedEventId;
      draggedEventId = null;
      await callCalendarWorkflow("delete_event", { event_id: idToDelete });
      await loadMonthEvents();
    }
    draggedEventId = null;
  }

  async function onEraseDrop(ev) {
    ev.preventDefault();
    dropHandledInsideDay = true;
    document.body.classList.remove("dragging-event");
    if (draggedEventId) {
      const idToDelete = draggedEventId;
      draggedEventId = null;
      await callCalendarWorkflow("delete_event", { event_id: idToDelete });
      await loadMonthEvents();
    }
  }

  function onStampDragStart(ev, stampId) {
    const st = stampsConfig.find(s => s.id === stampId);
    if (!st) return;
    ev.dataTransfer.setData("text/plain", JSON.stringify({
      mode: "stamp",
      title: `${st.emoji ? st.emoji + " " : ""}${st.title}`.trim(),
      time_str: st.time_str || "",
      color: safeColor(st.color, activeMarker),
      credit_delta: 0
    }));
  }

  function onCreditPresetDragStart(ev, presetId, kind) {
    const list = kind === "spend" ? rewardPresetsCache : chorePresetsCache;
    const p = list.find(x => x.id === presetId);
    if (!p) return;
    const absVal = Math.abs(parseInt(p.delta, 10) || 5);
    const signedDelta = kind === "spend" ? -absVal : absVal;
    ev.dataTransfer.setData("text/plain", JSON.stringify({
      mode: "credit_stamp",
      title: `${p.emoji ? p.emoji + " " : ""}${p.title}`.trim(),
      credit_delta: signedDelta,
      color: activeMarker
    }));
  }

  async function onDayDrop(ev, targetDateStr, cellEl) {
    ev.preventDefault();
    ev.stopPropagation();
    dropHandledInsideDay = true;
    document.body.classList.remove("dragging-event");
    if (cellEl) cellEl.classList.remove("drag-over");

    let payload;
    try {
      payload = JSON.parse(ev.dataTransfer.getData("text/plain"));
    } catch (_) {
      return;
    }

    if (payload.mode === "move") {
      const existing = eventsCache.find(x => x.event_id === payload.event_id);
      draggedEventId = null;
      if (!existing || existing.start_date === targetDateStr) return;

      const startMs = new Date(existing.start_date + "T00:00:00").getTime();
      const endMs = new Date((existing.end_date || existing.start_date) + "T00:00:00").getTime();
      const diffDays = Math.round((endMs - startMs) / 86400000);

      const targetStartObj = new Date(targetDateStr + "T00:00:00");
      targetStartObj.setDate(targetStartObj.getDate() + diffDays);
      const newEndDate = formatDateStr(targetStartObj.getFullYear(), targetStartObj.getMonth(), targetStartObj.getDate());

      await callCalendarWorkflow("move_event", {
        event_id: existing.event_id,
        new_start_date: targetDateStr,
        new_end_date: newEndDate
      });
      await loadMonthEvents();
    } else if (payload.mode === "stamp" || payload.mode === "credit_stamp") {
      const event_id = `evt_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
      const color = safeColor(payload.color, activeMarker);
      const credit_delta = parseInt(payload.credit_delta || 0, 10);
      const assigned_card_uid = credit_delta !== 0 ? resolveCardUidForMarkerColor(color) : "";

      await callCalendarWorkflow("save_event", {
        event_id,
        title: payload.title,
        time_str: payload.time_str || "",
        start_date: targetDateStr,
        end_date: targetDateStr,
        color,
        credit_delta,
        assigned_card_uid,
        completed: false
      });
      await loadMonthEvents();
    }
  }

  function onModalMarkerChange() {
    const color = document.getElementById("evtColor").value;
    const cardSel = document.getElementById("evtAssignedCard");
    const matchedUid = resolveCardUidForMarkerColor(color);
    if (matchedUid && cardSel) {
      cardSel.value = matchedUid;
    }
  }

  function openEventModal(dateStr = "", eventId = null) {
    const existing = eventId ? eventsCache.find(e => e.event_id === eventId) : null;
    const defaultDate = dateStr || formatDateStr(currentYear, currentMonth, 1);
    const chosenColor = safeColor(existing ? existing.color : activeMarker, activeMarker);
    const existingDelta = existing ? (parseInt(existing.credit_delta || 0, 10)) : 0;

    document.getElementById("modalHeader").textContent = existing ? "✏️ Edit Whiteboard Item" : "➕ Add Event / Chore / Reward";
    document.getElementById("evtId").value = existing ? existing.event_id : "";
    document.getElementById("evtTitle").value = existing ? existing.title : "";
    document.getElementById("evtTime").value = existing ? (existing.time_str || "") : "";
    document.getElementById("evtColor").value = chosenColor;
    document.getElementById("evtStart").value = existing ? existing.start_date : defaultDate;
    document.getElementById("evtEnd").value = existing ? (existing.end_date || existing.start_date) : defaultDate;

    setModalCreditSign(existingDelta < 0 ? -1 : 1);
    document.getElementById("evtCreditAmount").value = Math.abs(existingDelta);

    document.getElementById("evtAssignedCard").value = existing
      ? (existing.assigned_card_uid || resolveCardUidForMarkerColor(chosenColor))
      : resolveCardUidForMarkerColor(chosenColor);
    document.getElementById("evtCompleted").checked = existing ? Boolean(existing.completed) : false;
    document.getElementById("btnDeleteEvt").style.display = existing ? "inline-flex" : "none";

    document.getElementById("eventModal").style.display = "flex";
  }

  function closeEventModal() {
    document.getElementById("eventModal").style.display = "none";
  }

  async function submitEventModal() {
    const event_id = document.getElementById("evtId").value.trim() || `evt_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
    const title = document.getElementById("evtTitle").value.trim();
    const time_str = document.getElementById("evtTime").value.trim();
    const color = safeColor(document.getElementById("evtColor").value);
    const start_date = document.getElementById("evtStart").value;
    const end_date = document.getElementById("evtEnd").value || start_date;
    const rawAmt = Math.abs(parseInt(document.getElementById("evtCreditAmount").value, 10) || 0);
    const credit_delta = rawAmt * modalCreditSign;
    const assigned_card_uid = credit_delta !== 0 ? document.getElementById("evtAssignedCard").value.trim() : "";
    const completed = document.getElementById("evtCompleted").checked;

    if (!title || !start_date) return;

    await callCalendarWorkflow("save_event", {
      event_id,
      title,
      time_str,
      color,
      start_date,
      end_date: end_date >= start_date ? end_date : start_date,
      credit_delta,
      assigned_card_uid,
      completed
    });
    closeEventModal();
    await loadMonthEvents();
  }

  async function confirmDeleteEvent() {
    const event_id = document.getElementById("evtId").value.trim();
    if (!event_id) return;
    await callCalendarWorkflow("delete_event", { event_id });
    closeEventModal();
    await loadMonthEvents();
  }

  function openMarkersModal() {
    const list = document.getElementById("markersEditorList");
    list.innerHTML = "";
    markersConfig.forEach(m => appendMarkerRowDOM(m));
    document.getElementById("markersModal").style.display = "flex";
  }

  function closeMarkersModal() {
    document.getElementById("markersModal").style.display = "none";
  }

  function appendMarkerRowDOM(m = { emoji: "🟢", label: "", color: "green" }) {
    const list = document.getElementById("markersEditorList");
    const row = document.createElement("div");
    row.className = "cfg-row";
    const selectedCol = safeColor(m.color, "green");

    const emojiInput = document.createElement("input");
    emojiInput.className = "input m-emoji";
    emojiInput.style.width = "54px";
    emojiInput.style.textAlign = "center";
    emojiInput.value = m.emoji || "●";

    const labelInput = document.createElement("input");
    labelInput.className = "input m-label";
    labelInput.style.flex = "1";
    labelInput.placeholder = "Name (e.g. Member 1, Member 2)";
    labelInput.value = m.label || "";

    const colorSelect = document.createElement("select");
    colorSelect.className = "input m-color";
    colorSelect.style.width = "135px";
    for (const c of AVAILABLE_COLORS) {
      const opt = document.createElement("option");
      opt.value = c.value;
      opt.textContent = c.name;
      if (c.value === selectedCol) opt.selected = true;
      colorSelect.appendChild(opt);
    }

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-sm btn-danger marker-del-btn";
    delBtn.textContent = "🗑️";

    row.append(emojiInput, labelInput, colorSelect, delBtn);
    list.appendChild(row);
  }

  function addMarkerRow() {
    appendMarkerRowDOM({ emoji: "🟣", label: "", color: "purple" });
  }

  async function saveMarkersFromModal() {
    const rows = Array.from(document.querySelectorAll("#markersEditorList .cfg-row"));
    const nextMarkers = rows.map((r, i) => ({
      id: `m_${i}_${Date.now()}`,
      emoji: r.querySelector(".m-emoji").value.trim() || "●",
      label: r.querySelector(".m-label").value.trim(),
      color: safeColor(r.querySelector(".m-color").value)
    })).filter(m => m.label);

    if (!nextMarkers.length) return;
    await callCalendarWorkflow("save_config", {
      markers: nextMarkers,
      stamps: stampsConfig
    });
    markersConfig = nextMarkers;
    closeMarkersModal();
    populateColorSelects();
    renderToolbar();
    renderCalendarGrid();
  }

  function openStampModal(stampId = null) {
    const existing = stampId ? stampsConfig.find(s => s.id === stampId) : null;
    document.getElementById("stampModalHeader").textContent = existing ? "✏️ Edit Stamp" : "🏷️ Add Reusable Stamp";
    document.getElementById("stampId").value = existing ? existing.id : "";
    document.getElementById("stampEmoji").value = existing ? (existing.emoji || "") : "⚽";
    document.getElementById("stampTitle").value = existing ? existing.title : "";
    document.getElementById("stampTime").value = existing ? (existing.time_str || "") : "";
    document.getElementById("stampColor").value = safeColor(existing ? existing.color : activeMarker, activeMarker);
    document.getElementById("stampModal").style.display = "flex";
  }

  function closeStampModal() {
    document.getElementById("stampModal").style.display = "none";
  }

  async function saveStampModal() {
    const id = document.getElementById("stampId").value.trim() || `st_${Date.now()}`;
    const emoji = document.getElementById("stampEmoji").value.trim();
    const title = document.getElementById("stampTitle").value.trim();
    const time_str = document.getElementById("stampTime").value.trim();
    const color = safeColor(document.getElementById("stampColor").value);
    if (!title) return;

    const updated = { id, emoji, title, time_str, color };
    const idx = stampsConfig.findIndex(s => s.id === id);
    const nextStamps = [...stampsConfig];
    if (idx >= 0) nextStamps[idx] = updated;
    else nextStamps.push(updated);

    await callCalendarWorkflow("save_config", {
      markers: markersConfig,
      stamps: nextStamps
    });
    stampsConfig = nextStamps;
    closeStampModal();
    renderToolbar();
  }

  async function deleteStamp(stampId) {
    const nextStamps = stampsConfig.filter(s => s.id !== stampId);
    await callCalendarWorkflow("save_config", {
      markers: markersConfig,
      stamps: nextStamps
    });
    stampsConfig = nextStamps;
    renderToolbar();
  }

  function wireEventHandlers() {
    document.getElementById("btnPrevMonth")?.addEventListener("click", () => changeMonth(-1));
    document.getElementById("btnNextMonth")?.addEventListener("click", () => changeMonth(1));
    document.getElementById("btnToday")?.addEventListener("click", jumpToToday);
    document.getElementById("btnOpenAddModal")?.addEventListener("click", () => openEventModal());
    document.getElementById("evtColor")?.addEventListener("change", onModalMarkerChange);
    document.getElementById("btnModalEarn")?.addEventListener("click", () => setModalCreditSign(1));
    document.getElementById("btnModalSpend")?.addEventListener("click", () => setModalCreditSign(-1));
    document.getElementById("btnDeleteEvt")?.addEventListener("click", confirmDeleteEvent);
    document.getElementById("btnCancelEvt")?.addEventListener("click", closeEventModal);
    document.getElementById("btnSaveEvt")?.addEventListener("click", submitEventModal);
    document.getElementById("btnAddMarkerRow")?.addEventListener("click", addMarkerRow);
    document.getElementById("btnCancelMarkers")?.addEventListener("click", closeMarkersModal);
    document.getElementById("btnSaveMarkers")?.addEventListener("click", saveMarkersFromModal);
    document.getElementById("btnCancelStamp")?.addEventListener("click", closeStampModal);
    document.getElementById("btnSaveStamp")?.addEventListener("click", saveStampModal);

    const eraseDropzone = document.getElementById("eraseDropzone");
    eraseDropzone?.addEventListener("dragover", (ev) => ev.preventDefault());
    eraseDropzone?.addEventListener("drop", onEraseDrop);

    document.addEventListener("dragover", (ev) => {
      if (draggedEventId && !ev.target.closest(".day-cell")) {
        ev.preventDefault();
      }
    });
    document.addEventListener("drop", async (ev) => {
      if (draggedEventId && !ev.target.closest(".day-cell")) {
        ev.preventDefault();
        dropHandledInsideDay = true;
        document.body.classList.remove("dragging-event");
        const idToDelete = draggedEventId;
        draggedEventId = null;
        await callCalendarWorkflow("delete_event", { event_id: idToDelete });
        await loadMonthEvents();
      }
    });

    document.getElementById("markerTray")?.addEventListener("click", (ev) => {
      if (ev.target.closest("#btnOpenMarkersModal")) {
        openMarkersModal();
        return;
      }
      const pill = ev.target.closest(".marker-pill");
      if (!pill) return;
      if (pill.dataset.markerAll) {
        setMarkerFilter(null);
      } else if (pill.dataset.markerColor) {
        setMarkerFilter(pill.dataset.markerColor);
      }
    });

    const stampsTray = document.getElementById("stampsTray");
    stampsTray?.addEventListener("click", (ev) => {
      const delBtn = ev.target.closest(".stamp-del-btn");
      if (delBtn && delBtn.dataset.stampId) {
        ev.stopPropagation();
        deleteStamp(delBtn.dataset.stampId);
        return;
      }
      if (ev.target.closest("#btnAddStamp")) {
        openStampModal();
        return;
      }
      if (ev.target.closest("#btnToggleEditStamps")) {
        toggleEditStamps();
        return;
      }
      const chip = ev.target.closest(".stamp-chip[data-stamp-id]");
      if (chip && editStampsMode) {
        openStampModal(chip.dataset.stampId);
      }
    });
    stampsTray?.addEventListener("dragstart", (ev) => {
      const chip = ev.target.closest(".stamp-chip[data-stamp-id]");
      if (chip) onStampDragStart(ev, chip.dataset.stampId);
    });

    const handleCreditTrayDragStart = (ev) => {
      const chip = ev.target.closest(".stamp-chip[data-preset-id]");
      if (chip) {
        onCreditPresetDragStart(ev, chip.dataset.presetId, chip.dataset.presetKind || "earn");
      }
    };
    document.getElementById("choreStampsTray")?.addEventListener("dragstart", handleCreditTrayDragStart);
    document.getElementById("rewardStampsTray")?.addEventListener("dragstart", handleCreditTrayDragStart);

    const grid = document.getElementById("calendarGrid");
    grid?.addEventListener("click", (ev) => {
      const checkBtn = ev.target.closest(".chore-check");
      if (checkBtn && checkBtn.dataset.eventId) {
        ev.stopPropagation();
        toggleChoreComplete(checkBtn.dataset.eventId);
        return;
      }
      const quickAdd = ev.target.closest(".quick-add-btn");
      if (quickAdd && quickAdd.dataset.date) {
        ev.stopPropagation();
        openEventModal(quickAdd.dataset.date);
        return;
      }
      const evtChip = ev.target.closest(".evt-chip");
      if (evtChip && evtChip.dataset.eventId) {
        ev.stopPropagation();
        openEventModal(evtChip.dataset.date || "", evtChip.dataset.eventId);
        return;
      }
      const cell = ev.target.closest(".day-cell:not(.other-month)");
      if (cell && cell.dataset.date) {
        startInlineWrite(cell.dataset.date, cell);
      }
    });
    grid?.addEventListener("dragstart", (ev) => {
      const chip = ev.target.closest(".evt-chip");
      if (chip && chip.dataset.eventId) {
        onEventDragStart(ev, chip.dataset.eventId);
      }
    });
    grid?.addEventListener("dragend", (ev) => {
      if (ev.target.closest(".evt-chip")) {
        onEventDragEnd();
      }
    });
    grid?.addEventListener("dragover", (ev) => {
      const cell = ev.target.closest(".day-cell:not(.other-month)");
      if (cell) {
        ev.preventDefault();
        cell.classList.add("drag-over");
      }
    });
    grid?.addEventListener("dragleave", (ev) => {
      const cell = ev.target.closest(".day-cell:not(.other-month)");
      if (cell && !cell.contains(ev.relatedTarget)) {
        cell.classList.remove("drag-over");
      }
    });
    grid?.addEventListener("drop", (ev) => {
      const cell = ev.target.closest(".day-cell:not(.other-month)");
      if (cell && cell.dataset.date) {
        onDayDrop(ev, cell.dataset.date, cell);
      }
    });

    document.getElementById("markersEditorList")?.addEventListener("click", (ev) => {
      const delBtn = ev.target.closest(".marker-del-btn");
      if (delBtn) {
        delBtn.closest(".cfg-row")?.remove();
      }
    });
  }

  window.addEventListener("DOMContentLoaded", async () => {
    wireEventHandlers();
    await loadBoardConfig();
    await Promise.all([loadCreditsData(), loadMonthEvents()]);
  });
})();
