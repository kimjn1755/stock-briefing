(function () {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const SAFE_DATA_PATH_RE = /^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/;
  const SAFE_CARD_PATH_RE = /^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*\.(?:png|jpg|jpeg|webp)$/i;

  const state = {
    dataBase: "./data",
    isCustomData: false,
    index: null,
    selectedDate: null,
    selectedRecord: null,
    activeSnapshotSession: "evening",
    detailCache: new Map(),
    detailRequestId: 0,
  };

  const els = {};

  function cacheElements() {
    const ids = [
      "updated-at",
      "preview-badge",
      "status-banner",
      "summary-section",
      "accuracy-pct",
      "accuracy-ratio",
      "accuracy-caption",
      "latest-date",
      "latest-forecast",
      "latest-confidence",
      "latest-actual",
      "latest-hit",
      "latest-indices",
      "chart-section",
      "chart-container",
      "content-grid",
      "days-count",
      "days-list",
      "detail-section",
      "detail-empty",
      "detail-loading",
      "detail-error",
      "detail-body",
      "detail-date",
      "detail-hit",
      "detail-market-line",
      "detail-forecast",
      "detail-confidence",
      "detail-actual",
      "detail-cards-wrap",
      "detail-cards",
      "detail-reasons-wrap",
      "detail-reasons",
      "morning-text-card",
      "morning-at",
      "morning-text",
      "evening-text-card",
      "evening-at",
      "evening-text",
      "no-texts-msg",
      "detail-snapshots-wrap",
      "snapshot-tabs",
      "snapshot-taken-at",
      "snapshot-groups",
      "image-modal",
      "modal-close",
      "modal-img",
    ];
    for (const id of ids) {
      els[id] = document.getElementById(id);
    }
  }

  function resolveDataBase() {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("data");
    if (!raw) {
      return { base: "./data", custom: false };
    }
    const trimmed = raw.trim().replace(/^\.\//, "").replace(/\/+$/, "");
    if (
      !trimmed ||
      trimmed.startsWith("/") ||
      trimmed.includes("..") ||
      trimmed.includes(":") ||
      !SAFE_DATA_PATH_RE.test(trimmed)
    ) {
      return { base: "./data", custom: false };
    }
    return { base: "./" + trimmed, custom: trimmed !== "data" };
  }

  function getHashDate() {
    const hash = window.location.hash.replace(/^#/, "").trim();
    return DATE_RE.test(hash) ? hash : null;
  }

  function setHashDate(date) {
    if (!DATE_RE.test(date)) return;
    const target = "#" + date;
    if (window.location.hash !== target) {
      window.location.hash = target;
    }
  }

  async function fetchJson(url) {
    const response = await fetch(url, { cache: "no-cache" });
    if (!response.ok) {
      const err = new Error("HTTP " + response.status);
      err.status = response.status;
      throw err;
    }
    return response.json();
  }

  function formatTimestamp(iso) {
    if (!iso || typeof iso !== "string") return "-";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
  }

  function formatPct(value) {
    if (value === null || value === undefined) return "-";
    const num = Number(value);
    if (!Number.isFinite(num)) return "-";
    const sign = num > 0 ? "+" : "";
    return `${sign}${num.toFixed(2)}%`;
  }

  function formatPrice(value, unit) {
    if (value === null || value === undefined) return "-";
    const num = Number(value);
    if (!Number.isFinite(num)) return "-";
    const formatted = num.toLocaleString("ko-KR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    if (unit === "$") {
      return "$" + formatted;
    }
    return formatted + (unit || "");
  }

  function getDirectionClass(dir) {
    if (dir === "상승") return "dir-up";
    if (dir === "하락") return "dir-down";
    if (dir === "횡보") return "dir-flat";
    return "dir-neutral";
  }

  function getSignClass(value) {
    if (value === null || value === undefined) return "val-flat";
    const num = Number(value);
    if (!Number.isFinite(num) || num === 0) return "val-flat";
    return num > 0 ? "val-up" : "val-down";
  }

  function applyDirectionBadge(el, dir, fallbackText) {
    el.className = "dir-badge " + getDirectionClass(dir);
    el.textContent = dir || fallbackText || "-";
  }

  function applyHitBadge(el, hit) {
    if (hit === true) {
      el.className = "hit-badge hit-true";
      el.textContent = "적중";
    } else if (hit === false) {
      el.className = "hit-badge hit-false";
      el.textContent = "빗나감";
    } else {
      el.className = "hit-badge hit-pending";
      el.textContent = "대기";
    }
  }

  function showStatusBanner(message, isError, onRetry) {
    const banner = els["status-banner"];
    banner.replaceChildren();
    banner.className = isError ? "status-banner is-error" : "status-banner";

    const msgP = document.createElement("p");
    msgP.style.margin = "0";
    msgP.textContent = message;
    banner.appendChild(msgP);

    if (onRetry) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "retry-btn";
      btn.textContent = "다시 불러오기";
      btn.addEventListener("click", onRetry);
      banner.appendChild(btn);
    }

    banner.hidden = false;
  }

  function hideStatusBanner() {
    els["status-banner"].hidden = true;
    els["status-banner"].replaceChildren();
  }

  function renderSummary(indexData) {
    const acc = indexData && indexData.accuracy ? indexData.accuracy : {};
    const hits = Number.isFinite(Number(acc.hits)) ? Number(acc.hits) : 0;
    const total = Number.isFinite(Number(acc.total)) ? Number(acc.total) : 0;
    const lastN = Number.isFinite(Number(acc.last_n)) ? Number(acc.last_n) : 20;

    if (total > 0) {
      const pct = ((hits / total) * 100).toFixed(1).replace(/\.0$/, "");
      els["accuracy-pct"].textContent = `${pct}%`;
      els["accuracy-ratio"].textContent = `(${hits}/${total})`;
    } else {
      els["accuracy-pct"].textContent = "-";
      els["accuracy-ratio"].textContent = "(0/0)";
    }
    els["accuracy-caption"].textContent = `최근 ${lastN}일 내 판정 완료 기준`;

    const days = Array.isArray(indexData && indexData.days) ? indexData.days : [];
    const latest = days[0] || null;
    if (latest) {
      els["latest-date"].textContent = latest.date || "-";
      applyDirectionBadge(els["latest-forecast"], latest.direction, "미정");
      if (latest.confidence) {
        els["latest-confidence"].textContent = `확신도 ${latest.confidence}`;
        els["latest-confidence"].hidden = false;
      } else {
        els["latest-confidence"].hidden = true;
      }
      applyDirectionBadge(els["latest-actual"], latest.actual, "대기");
      applyHitBadge(els["latest-hit"], latest.hit);

      const closePart =
        latest.kospi_close !== null && latest.kospi_close !== undefined
          ? ` (${formatPrice(latest.kospi_close, "pt")})`
          : "";
      els["latest-indices"].textContent = `코스피 ${formatPct(latest.kospi_change_pct)}${closePart} · 코스닥 ${formatPct(latest.kosdaq_change_pct)}`;
    } else {
      els["latest-date"].textContent = "-";
      applyDirectionBadge(els["latest-forecast"], null, "-");
      els["latest-confidence"].hidden = true;
      applyDirectionBadge(els["latest-actual"], null, "-");
      applyHitBadge(els["latest-hit"], null);
      els["latest-indices"].textContent = "최근 데이터 없음";
    }

    els["summary-section"].hidden = false;
  }

  function svgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, String(v));
      }
    }
    return el;
  }

  function renderChart(days) {
    const container = els["chart-container"];
    container.replaceChildren();

    const recent = (Array.isArray(days) ? days : []).slice(0, 20).reverse();
    if (recent.length === 0) {
      els["chart-section"].hidden = true;
      return;
    }

    const numericValues = recent
      .map((d) => (d.kospi_change_pct === null || d.kospi_change_pct === undefined ? null : Number(d.kospi_change_pct)))
      .filter((v) => v !== null && Number.isFinite(v));

    if (numericValues.length === 0) {
      const msg = document.createElement("p");
      msg.className = "muted-note";
      msg.textContent = "표시할 코스피 등락률 데이터가 아직 없습니다.";
      container.appendChild(msg);
      els["chart-section"].hidden = false;
      return;
    }

    const maxAbs = Math.max(1.0, ...numericValues.map((v) => Math.abs(v)));
    const yBound = Math.ceil(maxAbs * 1.15 * 10) / 10;

    const colWidth = recent.length <= 7 ? 52 : recent.length <= 12 ? 44 : 38;
    const padLeft = 44;
    const padRight = 14;
    const width = Math.max(300, padLeft + padRight + recent.length * colWidth);
    const height = 216;
    const hitRowY = 18;
    const plotTop = 42;
    const plotBottom = 178;
    const plotHeight = plotBottom - plotTop;
    const zeroY = plotTop + plotHeight / 2;

    container.style.minWidth = recent.length <= 7 ? "100%" : `${Math.min(width, 640)}px`;

    const svg = svgEl("svg", {
      viewBox: `0 0 ${width} ${height}`,
      class: "chart-svg",
      role: "img",
      "aria-label": "최근 코스피 등락률 및 예측 적중 추이 차트",
    });

    const yForValue = (val) => zeroY - (val / yBound) * (plotHeight / 2);

    // Hit header label
    const hitLabel = svgEl("text", {
      x: 4,
      y: hitRowY + 4,
      "font-size": "11",
      fill: "var(--text-muted)",
    });
    hitLabel.textContent = "적중";
    svg.appendChild(hitLabel);

    // Grid lines: +yBound, 0, -yBound
    const gridLevels = [
      { val: yBound, label: `+${yBound.toFixed(1)}%`, dashed: true },
      { val: 0, label: "0.0%", dashed: false },
      { val: -yBound, label: `-${yBound.toFixed(1)}%`, dashed: true },
    ];
    for (const g of gridLevels) {
      const y = yForValue(g.val);
      const lineAttrs = {
        x1: padLeft,
        y1: y,
        x2: width - padRight,
        y2: y,
        stroke: g.dashed ? "var(--border)" : "var(--border-strong)",
        "stroke-width": g.dashed ? "1" : "1.25",
      };
      if (g.dashed) {
        lineAttrs["stroke-dasharray"] = "3 3";
      }
      svg.appendChild(svgEl("line", lineAttrs));

      const lbl = svgEl("text", {
        x: padLeft - 6,
        y: y + 3.5,
        "text-anchor": "end",
        "font-size": "10",
        fill: "var(--text-muted)",
      });
      lbl.textContent = g.label;
      svg.appendChild(lbl);
    }

    // Trend polyline segments (split on null)
    let segmentPoints = [];
    const flushPolyline = () => {
      if (segmentPoints.length >= 2) {
        svg.appendChild(
          svgEl("polyline", {
            points: segmentPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "),
            fill: "none",
            stroke: "var(--text-muted)",
            "stroke-width": "1.75",
            "stroke-opacity": "0.55",
            "stroke-linejoin": "round",
            "stroke-linecap": "round",
          })
        );
      }
      segmentPoints = [];
    };

    const barWidth = Math.min(24, Math.max(12, colWidth * 0.45));

    recent.forEach((day, idx) => {
      const cx = padLeft + idx * colWidth + colWidth / 2;
      const pct =
        day.kospi_change_pct === null || day.kospi_change_pct === undefined
          ? null
          : Number(day.kospi_change_pct);
      const hasVal = pct !== null && Number.isFinite(pct);

      if (hasVal) {
        segmentPoints.push({ x: cx, y: yForValue(pct) });
      } else {
        flushPolyline();
      }
    });
    flushPolyline();

    // Columns, bars, dots, hit markers, X labels
    recent.forEach((day, idx) => {
      const cx = padLeft + idx * colWidth + colWidth / 2;
      const colLeft = padLeft + idx * colWidth;
      const isSelected = day.date === state.selectedDate;
      const pct =
        day.kospi_change_pct === null || day.kospi_change_pct === undefined
          ? null
          : Number(day.kospi_change_pct);
      const hasVal = pct !== null && Number.isFinite(pct);

      const group = svgEl("g", {
        class: "chart-bar-group",
        tabindex: "0",
        role: "button",
        "aria-label": `${day.date} 코스피 ${formatPct(pct)} ${
          day.hit === true ? "적중" : day.hit === false ? "빗나감" : "판정 대기"
        }`,
      });

      const titleEl = svgEl("title");
      titleEl.textContent = `${day.date} | 코스피 ${formatPct(pct)} | 예상 ${day.direction || "-"} → 결과 ${day.actual || "대기"}`;
      group.appendChild(titleEl);

      // Selected / clickable background area
      group.appendChild(
        svgEl("rect", {
          class: "chart-hit-area",
          x: colLeft + 2,
          y: 4,
          width: colWidth - 4,
          height: height - 8,
          rx: 6,
          fill: isSelected ? "var(--accent-soft)" : "transparent",
          stroke: isSelected ? "var(--accent)" : "transparent",
          "stroke-width": isSelected ? "1" : "0",
        })
      );

      // Hit status marker at top lane
      if (day.hit === true) {
        group.appendChild(
          svgEl("circle", {
            cx,
            cy: hitRowY,
            r: 5.5,
            fill: "var(--hit)",
          })
        );
      } else if (day.hit === false) {
        group.appendChild(
          svgEl("circle", {
            cx,
            cy: hitRowY,
            r: 5.5,
            fill: "var(--surface)",
            stroke: "var(--miss)",
            "stroke-width": "2",
          })
        );
        group.appendChild(
          svgEl("path", {
            d: `M ${cx - 2.3} ${hitRowY - 2.3} L ${cx + 2.3} ${hitRowY + 2.3} M ${cx + 2.3} ${hitRowY - 2.3} L ${cx - 2.3} ${hitRowY + 2.3}`,
            stroke: "var(--miss)",
            "stroke-width": "1.5",
            "stroke-linecap": "round",
          })
        );
      } else {
        group.appendChild(
          svgEl("circle", {
            cx,
            cy: hitRowY,
            r: 5,
            fill: "var(--surface)",
            stroke: "var(--pending)",
            "stroke-width": "1.75",
          })
        );
      }

      // Bar & value point
      if (hasVal) {
        const yVal = yForValue(pct);
        const barColor =
          day.actual === "상승" || (!day.actual && pct > 0)
            ? "var(--up)"
            : day.actual === "하락" || (!day.actual && pct < 0)
            ? "var(--down)"
            : "var(--flat)";

        const barTop = Math.min(zeroY, yVal);
        const barH = Math.max(2, Math.abs(yVal - zeroY));
        group.appendChild(
          svgEl("rect", {
            x: cx - barWidth / 2,
            y: barTop,
            width: barWidth,
            height: barH,
            rx: 3,
            fill: barColor,
            "fill-opacity": isSelected ? "0.95" : "0.75",
          })
        );

        group.appendChild(
          svgEl("circle", {
            cx,
            cy: yVal,
            r: isSelected ? 4.2 : 3.2,
            fill: barColor,
            stroke: "var(--surface)",
            "stroke-width": "1.5",
          })
        );

        if (recent.length <= 12 || isSelected) {
          const valLabel = svgEl("text", {
            x: cx,
            y: pct >= 0 ? barTop - 5 : barTop + barH + 11,
            "text-anchor": "middle",
            "font-size": "10",
            "font-weight": isSelected ? "700" : "600",
            fill: barColor,
          });
          valLabel.textContent = `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
          group.appendChild(valLabel);
        }
      }

      // X-axis date label MM/DD
      const shortDate = DATE_RE.test(day.date || "") ? day.date.slice(5).replace("-", "/") : String(day.date || "");
      const xLabel = svgEl("text", {
        x: cx,
        y: height - 10,
        "text-anchor": "middle",
        "font-size": "10.5",
        "font-weight": isSelected ? "700" : "500",
        fill: isSelected ? "var(--text)" : "var(--text-muted)",
      });
      xLabel.textContent = shortDate;
      group.appendChild(xLabel);

      const activate = () => selectDate(day.date, true);
      group.addEventListener("click", activate);
      group.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          activate();
        }
      });

      svg.appendChild(group);
    });

    container.appendChild(svg);
    els["chart-section"].hidden = false;
  }

  function renderDaysList(days) {
    const list = els["days-list"];
    list.replaceChildren();
    els["days-count"].textContent = `${days.length}일`;

    for (const day of days) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "day-btn" + (day.date === state.selectedDate ? " is-active" : "");
      btn.dataset.date = day.date;

      const topRow = document.createElement("div");
      topRow.className = "day-row-top";

      const dateSpan = document.createElement("span");
      dateSpan.className = "day-date";
      dateSpan.textContent = day.date || "-";

      const hitSpan = document.createElement("span");
      applyHitBadge(hitSpan, day.hit);

      topRow.appendChild(dateSpan);
      topRow.appendChild(hitSpan);

      const bottomRow = document.createElement("div");
      bottomRow.className = "day-row-bottom";

      const flow = document.createElement("div");
      flow.className = "day-flow";
      const fBadge = document.createElement("span");
      applyDirectionBadge(fBadge, day.direction, "미정");
      const arrow = document.createElement("span");
      arrow.className = "arrow-sep";
      arrow.textContent = "→";
      const aBadge = document.createElement("span");
      applyDirectionBadge(aBadge, day.actual, "대기");
      flow.appendChild(fBadge);
      flow.appendChild(arrow);
      flow.appendChild(aBadge);

      const indices = document.createElement("div");
      indices.className = "day-indices";

      const kospiSpan = document.createElement("span");
      kospiSpan.className = getSignClass(day.kospi_change_pct);
      kospiSpan.textContent = `코스피 ${formatPct(day.kospi_change_pct)}`;

      const kosdaqSpan = document.createElement("span");
      kosdaqSpan.className = getSignClass(day.kosdaq_change_pct);
      kosdaqSpan.textContent = `코스닥 ${formatPct(day.kosdaq_change_pct)}`;

      indices.appendChild(kospiSpan);
      indices.appendChild(kosdaqSpan);

      bottomRow.appendChild(flow);
      bottomRow.appendChild(indices);

      btn.appendChild(topRow);
      btn.appendChild(bottomRow);
      btn.addEventListener("click", () => selectDate(day.date, true));

      li.appendChild(btn);
      list.appendChild(li);
    }
  }

  function updateActiveSelections() {
    const buttons = els["days-list"].querySelectorAll(".day-btn");
    buttons.forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.date === state.selectedDate);
    });
    if (state.index && Array.isArray(state.index.days)) {
      renderChart(state.index.days);
    }
  }

  function showDetailState(mode, errorMsg) {
    els["detail-empty"].hidden = mode !== "empty";
    els["detail-loading"].hidden = mode !== "loading";
    els["detail-error"].hidden = mode !== "error";
    els["detail-body"].hidden = mode !== "ready";
    if (mode === "error") {
      els["detail-error"].textContent = errorMsg || "상세 데이터를 불러오지 못했습니다.";
    }
  }

  function sanitizeCardSrc(rawPath) {
    if (!rawPath || typeof rawPath !== "string") return null;
    const clean = rawPath.trim().replace(/^\.\//, "");
    if (!SAFE_CARD_PATH_RE.test(clean) || clean.includes("..")) return null;
    return "./" + clean;
  }

  function openImageModal(src, alt) {
    els["modal-img"].src = src;
    els["modal-img"].alt = alt;
    els["image-modal"].hidden = false;
  }

  function closeImageModal() {
    els["image-modal"].hidden = true;
    els["modal-img"].removeAttribute("src");
  }

  function renderCards(cards) {
    const wrap = els["detail-cards-wrap"];
    const grid = els["detail-cards"];
    grid.replaceChildren();

    const items = [];
    if (cards && cards.morning) {
      const src = sanitizeCardSrc(cards.morning);
      if (src) items.push({ label: "아침 예상 카드", src });
    }
    if (cards && cards.evening) {
      const src = sanitizeCardSrc(cards.evening);
      if (src) items.push({ label: "저녁 결과 카드", src });
    }

    if (items.length === 0) {
      wrap.hidden = true;
      return;
    }

    for (const item of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "card-thumb-btn";

      const img = document.createElement("img");
      img.className = "card-thumb-img";
      img.src = item.src;
      img.alt = item.label;
      img.loading = "lazy";
      img.addEventListener("error", () => {
        btn.remove();
        if (grid.children.length === 0) {
          wrap.hidden = true;
        }
      });

      const cap = document.createElement("span");
      cap.className = "card-thumb-caption";
      cap.textContent = item.label;

      btn.appendChild(img);
      btn.appendChild(cap);
      btn.addEventListener("click", () => openImageModal(item.src, item.label));
      grid.appendChild(btn);
    }

    wrap.hidden = grid.children.length === 0;
  }

  function renderSnapshots(snapshots) {
    const wrap = els["detail-snapshots-wrap"];
    const tabsEl = els["snapshot-tabs"];
    const groupsEl = els["snapshot-groups"];
    tabsEl.replaceChildren();
    groupsEl.replaceChildren();

    const available = [];
    if (snapshots && snapshots.evening && Array.isArray(snapshots.evening.indicators) && snapshots.evening.indicators.length > 0) {
      available.push({ key: "evening", label: "저녁 스냅샷", data: snapshots.evening });
    }
    if (snapshots && snapshots.morning && Array.isArray(snapshots.morning.indicators) && snapshots.morning.indicators.length > 0) {
      available.push({ key: "morning", label: "아침 스냅샷", data: snapshots.morning });
    }

    if (available.length === 0) {
      wrap.hidden = true;
      return;
    }

    const activeObj =
      available.find((a) => a.key === state.activeSnapshotSession) || available[0];
    state.activeSnapshotSession = activeObj.key;

    for (const item of available) {
      const tabBtn = document.createElement("button");
      tabBtn.type = "button";
      tabBtn.role = "tab";
      tabBtn.className = "tab-btn" + (item.key === activeObj.key ? " is-active" : "");
      tabBtn.setAttribute("aria-selected", String(item.key === activeObj.key));
      tabBtn.textContent = item.label;
      tabBtn.addEventListener("click", () => {
        state.activeSnapshotSession = item.key;
        renderSnapshots(snapshots);
      });
      tabsEl.appendChild(tabBtn);
    }

    els["snapshot-taken-at"].textContent = activeObj.data.taken_at
      ? `수집 시각: ${formatTimestamp(activeObj.data.taken_at)}`
      : "";

    const grouped = new Map();
    for (const ind of activeObj.data.indicators) {
      const groupName = ind && ind.group ? String(ind.group) : "기타";
      if (!grouped.has(groupName)) {
        grouped.set(groupName, []);
      }
      grouped.get(groupName).push(ind);
    }

    for (const [groupName, indicators] of grouped.entries()) {
      const groupBox = document.createElement("div");
      groupBox.className = "snapshot-group";

      const title = document.createElement("h4");
      title.className = "snapshot-group-title";
      title.textContent = groupName;
      groupBox.appendChild(title);

      const tableWrap = document.createElement("div");
      tableWrap.className = "table-wrap";

      const table = document.createElement("table");
      table.className = "indicator-table";

      const thead = document.createElement("thead");
      const headRow = document.createElement("tr");
      const headers = [
        { text: "지표", cls: "" },
        { text: "수치", cls: "col-num" },
        { text: "등락률", cls: "col-num" },
      ];
      for (const h of headers) {
        const th = document.createElement("th");
        th.scope = "col";
        if (h.cls) th.className = h.cls;
        th.textContent = h.text;
        headRow.appendChild(th);
      }
      thead.appendChild(headRow);
      table.appendChild(thead);

      const tbody = document.createElement("tbody");
      for (const ind of indicators) {
        const tr = document.createElement("tr");

        const tdName = document.createElement("td");
        tdName.textContent = ind && ind.name ? String(ind.name) : "-";
        if (ind && ind.as_of) {
          const asOfSpan = document.createElement("span");
          asOfSpan.className = "indicator-asof";
          asOfSpan.textContent = String(ind.as_of);
          tdName.appendChild(asOfSpan);
        }

        const tdVal = document.createElement("td");
        tdVal.className = "col-num";
        tdVal.textContent = formatPrice(ind ? ind.value : null, ind ? ind.unit : "");

        const tdChg = document.createElement("td");
        tdChg.className = "col-num " + getSignClass(ind ? ind.change_pct : null);
        tdChg.textContent = formatPct(ind ? ind.change_pct : null);

        tr.appendChild(tdName);
        tr.appendChild(tdVal);
        tr.appendChild(tdChg);
        tbody.appendChild(tr);
      }

      table.appendChild(tbody);
      tableWrap.appendChild(table);
      groupBox.appendChild(tableWrap);
      groupsEl.appendChild(groupBox);
    }

    wrap.hidden = false;
  }

  function renderDetail(record) {
    state.selectedRecord = record;

    els["detail-date"].textContent = record.date || "-";
    applyHitBadge(els["detail-hit"], record.hit);

    const kospiParts = [`코스피 ${formatPct(record.kospi_change_pct)}`];
    if (record.kospi_close !== null && record.kospi_close !== undefined) {
      kospiParts.push(`종가 ${formatPrice(record.kospi_close, "pt")}`);
    }
    if (record.kospi_prev_close !== null && record.kospi_prev_close !== undefined) {
      kospiParts.push(`전일 ${formatPrice(record.kospi_prev_close, "pt")}`);
    }
    const kosdaqPart = `코스닥 ${formatPct(record.kosdaq_change_pct)}`;
    els["detail-market-line"].textContent = `${kospiParts.join(" · ")}  |  ${kosdaqPart}`;

    const forecast = record.forecast || null;
    applyDirectionBadge(els["detail-forecast"], forecast ? forecast.direction : null, "미정");
    if (forecast && forecast.confidence) {
      els["detail-confidence"].textContent = `확신도 ${forecast.confidence}`;
      els["detail-confidence"].hidden = false;
    } else {
      els["detail-confidence"].hidden = true;
    }
    applyDirectionBadge(els["detail-actual"], record.actual, "대기");

    renderCards(record.cards || null);

    // key_reasons
    const reasons = forecast && Array.isArray(forecast.key_reasons) ? forecast.key_reasons : [];
    els["detail-reasons"].replaceChildren();
    if (reasons.length > 0) {
      for (const r of reasons) {
        const li = document.createElement("li");
        li.textContent = String(r);
        els["detail-reasons"].appendChild(li);
      }
      els["detail-reasons-wrap"].hidden = false;
    } else {
      els["detail-reasons-wrap"].hidden = true;
    }

    // Briefing texts (strictly textContent, never innerHTML)
    let hasText = false;
    if (record.morning_text) {
      els["morning-text"].textContent = String(record.morning_text);
      els["morning-at"].textContent = record.morning_at ? formatTimestamp(record.morning_at) : "";
      els["morning-text-card"].hidden = false;
      hasText = true;
    } else {
      els["morning-text"].textContent = "";
      els["morning-text-card"].hidden = true;
    }

    if (record.evening_text) {
      els["evening-text"].textContent = String(record.evening_text);
      els["evening-at"].textContent = record.evening_at ? formatTimestamp(record.evening_at) : "";
      els["evening-text-card"].hidden = false;
      hasText = true;
    } else {
      els["evening-text"].textContent = "";
      els["evening-text-card"].hidden = true;
    }
    els["no-texts-msg"].hidden = hasText;

    // Default snapshot tab to evening if present, otherwise morning
    const snaps = record.snapshots || {};
    state.activeSnapshotSession =
      snaps.evening && Array.isArray(snaps.evening.indicators) && snaps.evening.indicators.length > 0
        ? "evening"
        : "morning";
    renderSnapshots(snaps);

    showDetailState("ready");
  }

  async function loadDayDetail(date, scrollIntoView) {
    if (!DATE_RE.test(date || "")) {
      showDetailState("empty");
      return;
    }

    state.selectedDate = date;
    updateActiveSelections();

    if (scrollIntoView && window.innerWidth < 920) {
      els["detail-section"].scrollIntoView({ behavior: "smooth", block: "start" });
    }

    if (state.detailCache.has(date)) {
      renderDetail(state.detailCache.get(date));
      return;
    }

    const reqId = ++state.detailRequestId;
    showDetailState("loading");

    try {
      const url = `${state.dataBase}/days/${encodeURIComponent(date)}.json`;
      const record = await fetchJson(url);
      if (reqId !== state.detailRequestId) return;
      state.detailCache.set(date, record);
      renderDetail(record);
    } catch (err) {
      if (reqId !== state.detailRequestId) return;
      const msg =
        err && err.status === 404
          ? `${date} 날짜의 브리핑 데이터를 찾을 수 없습니다.`
          : `${date} 상세 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.`;
      showDetailState("error", msg);
    }
  }

  function selectDate(date, shouldScroll) {
    if (!DATE_RE.test(date || "")) return;
    setHashDate(date);
    loadDayDetail(date, shouldScroll);
  }

  async function initDashboard() {
    const resolved = resolveDataBase();
    state.dataBase = resolved.base;
    state.isCustomData = resolved.custom;
    els["preview-badge"].hidden = !state.isCustomData;

    hideStatusBanner();
    els["updated-at"].textContent = "데이터 불러오는 중...";

    try {
      const indexData = await fetchJson(`${state.dataBase}/index.json`);
      state.index = indexData;
      const days = Array.isArray(indexData && indexData.days) ? indexData.days : [];

      els["updated-at"].textContent = indexData && indexData.updated_at
        ? `최종 업데이트 ${formatTimestamp(indexData.updated_at)}`
        : "업데이트 정보 없음";

      renderSummary(indexData);

      if (days.length === 0) {
        els["chart-section"].hidden = true;
        els["content-grid"].hidden = true;
        showStatusBanner("아직 등록된 일일 브리핑 데이터가 없습니다.", false);
        return;
      }

      renderDaysList(days);
      renderChart(days);
      els["content-grid"].hidden = false;

      const hashDate = getHashDate();
      const initialDate = hashDate || days[0].date;
      if (initialDate) {
        await loadDayDetail(initialDate, Boolean(hashDate));
      } else {
        showDetailState("empty");
      }
    } catch (err) {
      els["updated-at"].textContent = "불러오기 실패";
      els["summary-section"].hidden = true;
      els["chart-section"].hidden = true;
      els["content-grid"].hidden = true;
      showStatusBanner(
        "브리핑 데이터를 불러오는 데 실패했습니다. 네트워크 상태를 확인하거나 잠시 후 다시 시도해 주세요.",
        true,
        initDashboard
      );
    }
  }

  function bindEvents() {
    window.addEventListener("hashchange", () => {
      const hashDate = getHashDate();
      if (hashDate && hashDate !== state.selectedDate) {
        loadDayDetail(hashDate, true);
      }
    });

    els["modal-close"].addEventListener("click", closeImageModal);
    els["image-modal"].addEventListener("click", (e) => {
      if (e.target === els["image-modal"]) {
        closeImageModal();
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !els["image-modal"].hidden) {
        closeImageModal();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    cacheElements();
    bindEvents();
    initDashboard();
  });
})();
