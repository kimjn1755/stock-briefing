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
    detailEntry: null,
    activeBriefingSession: "evening",
    activeSnapshotSession: "evening",
    detailCache: new Map(),
    detailRequestId: 0,
    activeSlideKey: "overview",
    visibleSlides: [],
    resetSlideOnNextDetail: false,
    deckScrollRaf: 0,
  };

  const els = {};
  let offline = null;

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
      "scorecard-section", "scorecard-since", "score-tiles", "score-sources", "score-confidence",
      "score-legend", "score-legend-text",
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
      "detail-highlights",
      "detail-scenarios-wrap", "hero-scenarios-title", "hero-scenarios-sub", "hero-scenarios-tabs", "hero-scenarios-body",
      "detail-horizons-wrap", "detail-horizons-grid",
      "detail-factors-wrap", "detail-factors-title", "detail-factors-badge", "detail-factors-tabs", "detail-factors-body",
      "detail-issues-wrap", "detail-issues-grid", "detail-outlook-wrap", "outlook-direction", "outlook-confidence", "outlook-base-label", "outlook-summary", "outlook-scenarios-box", "outlook-factors-box", "outlook-factors-badge", "outlook-factors-body", "outlook-watch-box", "outlook-watch-list",
      "detail-hot-stocks-wrap", "hot-stocks-label", "hot-stocks-tabs", "hot-stocks-rows",
      "highlight-morning-card",
      "highlight-morning-badge",
      "highlight-morning-points",
      "highlight-evening-card",
      "highlight-evening-hit",
      "highlight-evening-points",
      "highlight-evening-empty",
      "briefing-tabs",
      "briefing-toggle-all",
      "briefing-panel",
      "briefing-panel-label",
      "briefing-panel-time",
      "briefing-panel-body",
      "no-texts-msg",
      "detail-cards-wrap",
      "detail-cards",
      "detail-snapshots-wrap",
      "snapshot-tabs",
      "snapshot-taken-at",
      "snapshot-bars", "snapshot-table-details",
      "snapshot-groups",
      "image-modal",
      "modal-close",
      "modal-img",
      "deck-category-nav",
      "deck-category-tabs",
      "card-deck-track",
      "deck-prev-btn",
      "deck-next-btn",
      "deck-prev-mobile",
      "deck-next-mobile",
      "deck-dots",
      "deck-counter",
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

  function getHashSelection() {
    const match = /^#(\d{4}-\d{2}-\d{2})(?:\/(news|morning|evening))?$/.exec(window.location.hash);
    return match ? { date: match[1], entry: match[2] || null } : null;
  }

  function setHashDate(date) {
    if (!DATE_RE.test(date)) return;
    const target = "#" + date;
    if (window.location.hash !== target) {
      window.location.hash = target;
    }
  }

  async function fetchJson(url) {
    if (offline) {
      const key = url.replace(/^\.\/data\//, "");
      if (Object.hasOwn(offline.data, key)) return offline.data[key];
      throw Object.assign(new Error("Offline data unavailable"), { status: 404 });
    }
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

  const dailyDirection = (value) => value === "횡보" ? "보합" : value;

  function dailyText(value) {
    const periodWord = /단기|중기|장기|중[·/]장기|기간별|(?:5|21|63)\s*(?:거래)?일/;
    let sectionPeriod = false;
    return String(value || "").split("\n").map((line) => {
      const heading = line.match(/^\s*(?:\[[^\]]+\]|#{1,6}\s+.*|(?:단기|중기|장기|기간별)\s*전망\s*[:：])/);
      if (heading) sectionPeriod = periodWord.test(heading[0]);
      let period = sectionPeriod;
      return line.replace(/횡보|중[·/]장기|단기|중기|장기|기간별|(?<!\d)(?:5|21|63)\s*(?:거래)?일|오늘|당일|내일|하루/g, (word) => {
        if (word === "횡보") return period ? word : dailyDirection(word);
        period = periodWord.test(word);
        return word;
      });
    }).join("\n");
  }

  function getSignClass(value) {
    if (value === null || value === undefined) return "val-flat";
    const num = Number(value);
    if (!Number.isFinite(num) || num === 0) return "val-flat";
    return num > 0 ? "val-up" : "val-down";
  }

  function applyDirectionBadge(el, dir, fallbackText) {
    el.className = "dir-badge " + getDirectionClass(dir);
    el.textContent = dailyDirection(dir) || fallbackText || "-";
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
    const accuracyGauge = document.getElementById("accuracy-gauge");
    if (accuracyGauge) {
      const ratio = total > 0 ? Math.max(0, Math.min(100, hits / total * 100)) : 0;
      accuracyGauge.style.background = `conic-gradient(var(--accent) ${ratio}%, var(--border) ${ratio}% 100%)`;
      accuracyGauge.textContent = total > 0 ? `${Math.round(ratio)}%` : "-";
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

  function tallyOf(t) {
    const total = t && Number.isFinite(Number(t.total)) ? Math.max(0, Number(t.total)) : 0;
    const hits = total && Number.isFinite(Number(t.hits)) ? Math.max(0, Math.min(total, Number(t.hits))) : 0;
    return { hits, total, pct: total ? (hits / total) * 100 : null };
  }

  function scoreTile(label, value, sub, badge) {
    const tile = document.createElement("div");
    tile.className = "score-tile";
    const l = document.createElement("div");
    l.className = "card-label";
    l.textContent = label;
    const v = document.createElement("div");
    v.className = "score-tile-value";
    v.textContent = value;
    tile.append(l, v);
    if (sub) {
      const s = document.createElement("div");
      s.className = "card-caption";
      s.textContent = sub;
      tile.appendChild(s);
    }
    if (badge) {
      const b = document.createElement("span");
      b.className = "hit-badge " + badge.cls;
      b.textContent = badge.text;
      tile.appendChild(b);
    }
    return tile;
  }

  function scoreRow(label, tally, baselinePct) {
    const t = tallyOf(tally);
    const li = document.createElement("li");
    li.className = "score-row";
    li.title = t.total ? `${label}: ${t.total}일 중 ${t.hits}일 적중` : `${label}: 아직 채점된 날이 없습니다`;

    const name = document.createElement("span");
    name.className = "score-name";
    name.textContent = label;

    const track = document.createElement("span");
    track.className = "score-track";
    if (t.total) {
      const fill = document.createElement("span");
      fill.className = "score-fill";
      fill.style.width = `${t.pct}%`;
      track.appendChild(fill);
    }
    if (baselinePct !== null) {
      const tick = document.createElement("span");
      tick.className = "score-tick";
      tick.style.left = `${baselinePct}%`;
      track.appendChild(tick);
    }

    const value = document.createElement("span");
    value.className = t.total ? "score-value" : "score-value is-empty";
    value.textContent = t.total ? `${Math.round(t.pct)}% · ${t.hits}/${t.total}` : "집계 전";

    li.append(name, track, value);
    return li;
  }

  function renderScorecard(indexData) {
    const sc = indexData && indexData.scorecard;
    const section = els["scorecard-section"];
    if (!sc || typeof sc !== "object") {
      section.hidden = true;
      return;
    }
    const briefing = tallyOf(sc.briefing);
    const up = tallyOf(sc.always_up);
    const baselinePct = up.total ? up.pct : null;

    els["scorecard-since"].textContent = briefing.total
      ? `${sc.since || "-"}부터 채점된 ${briefing.total}거래일 누적` +
        (briefing.total < 20 ? " · 표본이 적어 참고용 (20거래일 이상부터 비교 의미)" : "")
      : "아직 채점된 예측이 없습니다";

    const tiles = els["score-tiles"];
    tiles.replaceChildren();
    let badge = null;
    if (briefing.total && up.total) {
      const diff = Math.round(briefing.pct - up.pct);
      badge = diff > 0
        ? { cls: "hit-true", text: `기준선보다 +${diff}%p` }
        : diff < 0
          ? { cls: "hit-false", text: `기준선보다 ${diff}%p` }
          : { cls: "hit-pending", text: "기준선과 같음" };
    }
    tiles.appendChild(scoreTile("브리핑 적중률",
      briefing.total ? `${Math.round(briefing.pct)}%` : "-",
      briefing.total ? `${briefing.total}일 중 ${briefing.hits}일` : "집계 전", badge));
    tiles.appendChild(scoreTile("기준선: 매일 '상승' 찍기",
      up.total ? `${Math.round(up.pct)}%` : "-",
      up.total ? `${up.total}일 중 ${up.hits}일 상승` : "집계 전"));
    const brier = sc.brier && Number.isFinite(Number(sc.brier.avg)) ? Number(sc.brier.avg) : null;
    const uniform = sc.brier && Number.isFinite(Number(sc.brier.uniform)) ? Number(sc.brier.uniform) : 0.667;
    tiles.appendChild(scoreTile("확률 점수 (Brier)",
      brier === null ? "-" : brier.toFixed(3),
      `낮을수록 좋음 · 33/33/33 찍기 ${uniform.toFixed(3)}`,
      brier === null ? null : brier < uniform
        ? { cls: "hit-true", text: "찍기보다 나음" }
        : { cls: "hit-false", text: "찍기보다 못함" }));

    const engines = new Map((Array.isArray(sc.engines) ? sc.engines : []).map((e) => [e && e.key, e]));
    const sources = [
      ["최종 브리핑", sc.briefing],
      ["AI 3개 평균", engines.get("consensus")],
      ["Claude", engines.get("claude")],
      ["Codex", engines.get("codex")],
      ["Antigravity", engines.get("antigravity")],
      ["통계 모델 단독", sc.model],
      ["전날 밤 전망", sc.outlook],
    ];
    els["score-sources"].replaceChildren(...sources.map(([label, t]) => scoreRow(label, t, baselinePct)));

    const confs = Array.isArray(sc.by_confidence) ? sc.by_confidence : [];
    els["score-confidence"].replaceChildren(
      ...confs.map((c) => scoreRow(`확신도 ${c && c.label ? c.label : "-"}`, c, baselinePct))
    );

    els["score-legend"].hidden = baselinePct === null;
    els["score-legend-text"].textContent = baselinePct === null
      ? ""
      : `세로선 = 기준선(매일 '상승'으로 찍었을 때 ${Math.round(baselinePct)}%). 막대가 선을 넘어야 찍기보다 낫다는 뜻입니다.`;
    section.hidden = false;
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
      titleEl.textContent = `${day.date} | 코스피 ${formatPct(pct)} | 예상 ${dailyDirection(day.direction) || "-"} → 결과 ${dailyDirection(day.actual) || "대기"}`;
      group.appendChild(titleEl);

      const probs = normalizeScenarios(day.scenarios);
      const bestScenario = probs && probs.reduce((best, item) => item.prob > best.prob ? item : best, probs[0]);
      if (bestScenario) {
        const pY = 30;
        const dot = svgEl("circle", { cx, cy: pY, r: 3.5, fill: scenarioColor(bestScenario.direction) });
        const probText = svgEl("text", { x: cx + 6, y: pY + 3, "font-size": "8", fill: "var(--text-secondary)" });
        probText.textContent = `${bestScenario.prob}%`;
        group.appendChild(dot); group.appendChild(probText);
      }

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

      const activate = () => {
        state.resetSlideOnNextDetail = true;
        selectDate(day.date, true);
      };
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

  async function hydrateChartScenarios(days) {
    const recent = (Array.isArray(days) ? days : []).slice(0, 20);
    await Promise.all(recent.map(async (day) => {
      if (Array.isArray(day.scenarios) || !DATE_RE.test(day.date || "")) return;
      try {
        const record = await fetchJson(`${state.dataBase}/days/${encodeURIComponent(day.date)}.json`);
        const scenarios = record && record.forecast && record.forecast.scenarios;
        if (Array.isArray(scenarios)) day.scenarios = scenarios;
      } catch (_) { /* Older or unavailable detail files simply have no probability marker. */ }
    }));
    renderDaysList(days);
    renderChart(days);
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

      btn.appendChild(topRow);
      btn.addEventListener("click", () => selectDate(day.date, true));

      li.appendChild(btn);
      list.appendChild(li);
    }
  }

  function updateActiveSelections() {
    const buttons = els["days-list"].querySelectorAll(".day-btn");
    let activeBtn = null;
    buttons.forEach((btn) => {
      const isActive = btn.dataset.date === state.selectedDate;
      btn.classList.toggle("is-active", isActive);
      if (isActive) activeBtn = btn;
    });
    if (activeBtn && typeof activeBtn.scrollIntoView === "function") {
      activeBtn.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
    if (state.index && Array.isArray(state.index.days)) {
      renderChart(state.index.days);
    }
  }

  function showDetailState(mode, errorMsg) {
    els["detail-empty"].hidden = mode !== "empty";
    els["detail-loading"].hidden = mode !== "loading";
    els["detail-error"].hidden = mode !== "error";
    els["detail-body"].hidden = mode !== "ready";
    if (els["deck-category-nav"]) {
      els["deck-category-nav"].hidden = mode !== "ready" || state.visibleSlides.length <= 1;
    }
    if (mode === "error") {
      els["detail-error"].textContent = errorMsg || "상세 데이터를 불러오지 못했습니다.";
    }
  }

  function sanitizeCardSrc(rawPath) {
    if (!rawPath || typeof rawPath !== "string") return null;
    const clean = rawPath.trim().replace(/^\.\//, "");
    if (!SAFE_CARD_PATH_RE.test(clean) || clean.includes("..")) return null;
    return offline ? offline.images?.[clean] || null : "./" + clean;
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
      img.addEventListener("error", () => {
        btn.remove();
        if (grid.children.length === 0) {
          wrap.hidden = true;
          syncCardDeck();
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
      const hotStocksPresent = state.selectedRecord && state.selectedRecord.hot_stocks && typeof state.selectedRecord.hot_stocks === "object";
      if (hotStocksPresent && groupName === "관심종목") continue;
      if (!grouped.has(groupName)) {
        grouped.set(groupName, []);
      }
      grouped.get(groupName).push(ind);
    }

    const barsEl = els["snapshot-bars"];
    barsEl.replaceChildren();
    const hasHotStocks = state.selectedRecord && state.selectedRecord.hot_stocks && typeof state.selectedRecord.hot_stocks === "object";
    const validChanges = activeObj.data.indicators.filter((ind) => ind && !(hasHotStocks && ind.group === "관심종목") && ind.change_pct !== null && ind.change_pct !== undefined && Number.isFinite(Number(ind.change_pct)));
    const maxChange = Math.max(0, ...validChanges.map((ind) => Math.abs(Number(ind.change_pct))));
    for (const [groupName, indicators] of grouped.entries()) {
      const section = document.createElement("section"); section.className = "indicator-bar-group";
      const heading = document.createElement("h4"); heading.textContent = groupName; section.appendChild(heading);
      indicators.forEach((ind) => {
        if (!ind || ind.change_pct === null || ind.change_pct === undefined || !Number.isFinite(Number(ind.change_pct))) {
          const row = document.createElement("div"); row.className = "indicator-bar-row indicator-bar-value-only";
          const name = document.createElement("span"); name.className = "indicator-bar-name"; name.textContent = ind && ind.name || "-";
          const spacer = document.createElement("span"); spacer.className = "indicator-bar-no-track";
          const label = document.createElement("b"); label.textContent = ind && ind.value != null ? formatPrice(ind.value, ind.unit || "") : "-";
          row.append(name, spacer, label); section.appendChild(row); return;
        }
        const value = Number(ind.change_pct); const row = document.createElement("div"); row.className = `indicator-bar-row ${value > 0 ? "factor-up" : value < 0 ? "factor-down" : "factor-flat"}`;
        const name = document.createElement("span"); name.className = "indicator-bar-name"; name.textContent = ind.name || "-";
        const track = document.createElement("span"); track.className = "indicator-bar-track";
        const fill = document.createElement("i"); const width = maxChange ? Math.max(2, Math.abs(value) / maxChange * 50) : 0; fill.style.width = `${Math.min(50, width)}%`; fill.style.left = value > 0 ? "50%" : `${50 - Math.min(50, width)}%`; track.appendChild(fill);
        const label = document.createElement("b"); label.className = getSignClass(value); label.textContent = formatPct(value);
        row.append(name, track, label); section.appendChild(row);
      });
      barsEl.appendChild(section);
    }
    els["snapshot-table-details"].open = false;

    for (const [groupName, indicators] of grouped.entries()) {
      const groupBox = document.createElement("div");
      groupBox.className = "snapshot-group";

      const title = document.createElement("h4");
      title.className = "snapshot-group-title";
      title.textContent = groupName;
      groupBox.appendChild(title);

      const tableWrap = document.createElement("div");
      tableWrap.className = "table-wrap";
      tableWrap.setAttribute("data-deck-scroll-x", "");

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

  function formatHotStockPrice(stock) {
    if (stock.price === null || stock.price === undefined || !Number.isFinite(Number(stock.price))) return "-";
    const value = Number(stock.price);
    if (stock.market === "US") {
      return "$" + value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    return value.toLocaleString("ko-KR", { maximumFractionDigits: 0 }) + "원";
  }

  function isDomesticHotStock(stock) {
    if (!stock || typeof stock !== "object") return false;
    const code = String(stock.code || "").trim();
    return stock.market === "KR" && /^\d{6}$/.test(code);
  }

  function renderHotStocks(record) {
    const wrap = els["detail-hot-stocks-wrap"];
    const tabs = els["hot-stocks-tabs"];
    const rows = els["hot-stocks-rows"];
    const data = record && record.hot_stocks;
    const hasSession = (s) => data && typeof data === "object" && Array.isArray(data[s]) && data[s].some(isDomesticHotStock);
    const preferred = record && record.evening_text ? "evening" : "morning";
    const sessions = [];
    if (hasSession(preferred)) sessions.push(preferred);
    if (preferred === "evening" && hasSession("morning") && !sessions.includes("morning")) sessions.push("morning");
    tabs.replaceChildren();
    rows.replaceChildren();
    if (!sessions.length) {
      wrap.hidden = true;
      return;
    }

    const active = sessions[0];
    tabs.hidden = sessions.length < 2;
    for (const session of sessions) {
      const button = document.createElement("button");
      button.type = "button";
      button.role = "tab";
      button.className = "tab-btn" + (session === active ? " is-active" : "");
      button.setAttribute("aria-selected", String(session === active));
      button.textContent = session === "morning" ? "아침" : "저녁";
      button.addEventListener("click", () => {
        renderHotStockRows(record, session);
        tabs.querySelectorAll(".tab-btn").forEach((tab) => {
          const selected = tab.textContent === button.textContent;
          tab.classList.toggle("is-active", selected);
          tab.setAttribute("aria-selected", String(selected));
        });
      });
      tabs.appendChild(button);
    }
    els["hot-stocks-label"].textContent = active === "morning" ? "오늘 주목" : "오늘의 이슈";
    renderHotStockRows(record, active);
    wrap.hidden = false;
  }

  function renderHotStockRows(record, session) {
    const rows = els["hot-stocks-rows"];
    rows.replaceChildren();
    els["hot-stocks-label"].textContent = session === "morning" ? "오늘 주목" : "오늘의 이슈";
    const stocks = record.hot_stocks && Array.isArray(record.hot_stocks[session])
      ? record.hot_stocks[session].filter(isDomesticHotStock)
      : [];
    for (const stock of stocks) {
      const tr = document.createElement("tr");
      const nameCell = document.createElement("td");
      nameCell.className = "hot-stock-name-cell";
      const link = document.createElement("a");
      link.className = "hot-stock-name";
      const code = String(stock.code || "");
      link.href = stock.market === "US"
        ? `https://finance.yahoo.com/quote/${encodeURIComponent(code)}`
        : `https://finance.naver.com/item/main.naver?code=${encodeURIComponent(code)}`;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = stock.name || code || "-";
      const codeLabel = document.createElement("small");
      codeLabel.className = "hot-stock-code";
      codeLabel.textContent = code;
      nameCell.append(link, codeLabel);

      const changeCell = document.createElement("td");
      const change = stock.change_pct === null || stock.change_pct === undefined ? null : Number(stock.change_pct);
      changeCell.className = "hot-stock-change " + getSignClass(change);
      changeCell.textContent = change === null || !Number.isFinite(change) ? "-" : formatPct(change);
      const price = document.createElement("small");
      price.className = "hot-stock-price";
      price.textContent = formatHotStockPrice(stock);
      changeCell.appendChild(price);

      const reasonCell = document.createElement("td");
      reasonCell.className = "hot-stock-reason";
      const reason = String(stock.reason || "").trim();
      const marker = reason.match(/^([▲▼•])\s*/);
      if (marker) {
        const mark = document.createElement("span");
        mark.className = "direction-marker marker-" + (marker[1] === "▲" ? "up" : marker[1] === "▼" ? "down" : "flat");
        mark.textContent = marker[1];
        reasonCell.append(mark, document.createTextNode(reason.slice(marker[0].length)));
      } else {
        reasonCell.textContent = reason || "-";
      }
      tr.append(nameCell, changeCell, reasonCell);
      rows.appendChild(tr);
    }
  }

  function renderHighlights(record) {
    const wrap = els["detail-highlights"];
    const morningCard = els["highlight-morning-card"];
    const morningBadge = els["highlight-morning-badge"];
    const morningList = els["highlight-morning-points"];
    const eveningCard = els["highlight-evening-card"];
    const eveningHit = els["highlight-evening-hit"];
    const eveningList = els["highlight-evening-points"];
    const eveningEmpty = els["highlight-evening-empty"];

    morningList.replaceChildren();
    eveningList.replaceChildren();

    const forecast = record.forecast || null;
    const cardPoints =
      forecast && Array.isArray(forecast.card_points)
        ? forecast.card_points.map((x) => String(x || "").trim()).filter(Boolean)
        : [];
    const keyReasons =
      forecast && Array.isArray(forecast.key_reasons)
        ? forecast.key_reasons.map((x) => String(x || "").trim()).filter(Boolean)
        : [];
    const morningPoints = cardPoints.length > 0 ? cardPoints : keyReasons;

    if (morningPoints.length > 0) {
      for (const pt of morningPoints) {
        const li = document.createElement("li");
        li.className = "highlight-chip";
        setMarkedText(li, dailyText(pt));
        morningList.appendChild(li);
      }
      if (cardPoints.length === 0) {
        morningBadge.textContent = "핵심 근거";
        morningBadge.hidden = false;
      } else {
        morningBadge.hidden = true;
      }
      morningCard.hidden = false;
    } else {
      morningCard.hidden = true;
    }

    const reviewPoints =
      record.review && Array.isArray(record.review.points)
        ? record.review.points.map((x) => String(x || "").trim()).filter(Boolean)
        : [];
    const hasEveningContext =
      record.hit === true ||
      record.hit === false ||
      Boolean(record.actual) ||
      Boolean(record.evening_text) ||
      reviewPoints.length > 0;

    if (hasEveningContext) {
      eveningCard.classList.remove("is-miss", "is-na");
      if (record.hit === true) {
        eveningHit.className = "hit-badge hit-true";
        eveningHit.textContent = "✅ 적중";
      } else if (record.hit === false) {
        eveningHit.className = "hit-badge hit-false";
        eveningHit.textContent = "❌ 빗나감";
        eveningCard.classList.add("is-miss");
      } else {
        eveningHit.className = "hit-badge hit-pending";
        eveningHit.textContent = "➖ 평가 불가";
        eveningCard.classList.add("is-na");
      }

      if (reviewPoints.length > 0) {
        for (const pt of reviewPoints) {
          const li = document.createElement("li");
          li.className = "highlight-chip";
          setMarkedText(li, dailyText(pt));
          eveningList.appendChild(li);
        }
        eveningList.hidden = false;
        eveningEmpty.hidden = true;
      } else {
        eveningList.hidden = true;
        eveningEmpty.hidden = false;
      }
      eveningCard.hidden = false;
    } else {
      eveningCard.hidden = true;
    }

    wrap.hidden = morningCard.hidden && eveningCard.hidden;
  }

  function parsePipeCells(line) {
    if (!line || !line.includes("|")) return null;
    let s = line.trim();
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|")) s = s.slice(0, -1);
    const cells = s.split("|").map((c) => c.trim());
    if (cells.length < 2) return null;
    if (cells.every((c) => c === "")) return null;
    return cells;
  }

  function isMarkdownSepRow(cells) {
    return cells.every((c) => /^:?-{2,}:?$/.test(c));
  }

  function isNumericCellText(text) {
    const t = text.trim();
    if (!t) return false;
    if (/^[+-]\s*\d[\d,.]*(?:\s*(?:%|%p|pt|p|bp|원|달러|엔|위안|\$))?$/i.test(t)) return true;
    if (/^.+?\s*\([+-]\d[\d,.]*(?:%|%p|pt|p|bp)?\)$/.test(t)) return true;
    if (/^(?:[$₩€¥])?\d[\d,.]*(?:\s*(?:%|%p|pt|p|bp|원|달러|엔|위안|조|억|만|건|개))?$/i.test(t)) return true;
    return false;
  }

  function renderTableCellContent(td, rawText) {
    const text = String(rawText || "").trim();
    const marker = text.match(/^(▲|▼|•)\s*/);
    if (marker) {
      const mark = document.createElement("span"); mark.className = `direction-marker marker-${marker[1] === "▲" ? "up" : marker[1] === "▼" ? "down" : "flat"}`; mark.textContent = marker[1];
      td.append(mark, document.createTextNode(text.slice(marker[0].length)));
      if (isNumericCellText(text.slice(marker[0].length))) td.classList.add("cell-num");
      return;
    }
    const signedMatch = text.match(/^([+-])\s*(\d[\d,.]*(?:\s*(?:%|%p|pt|p|bp|원|달러|엔|위안|\$))?)$/i);
    if (signedMatch) {
      td.classList.add("cell-num", signedMatch[1] === "+" ? "val-up" : "val-down");
      td.textContent = text;
      return;
    }

    const parenMatch = text.match(/^(.+?)\s*\(([+-]\d[\d,.]*(?:%|%p|pt|p|bp)?)\)$/);
    if (parenMatch) {
      td.classList.add("cell-num");
      td.appendChild(document.createTextNode(`${parenMatch[1]} (`));
      const span = document.createElement("span");
      span.className = parenMatch[2].startsWith("+") ? "val-up" : "val-down";
      span.textContent = parenMatch[2];
      td.appendChild(span);
      td.appendChild(document.createTextNode(")"));
      return;
    }

    if (isNumericCellText(text)) {
      td.classList.add("cell-num");
    }
    td.textContent = text;
  }

  function setMarkedText(element, value) {
    const text = String(value || "").trimStart();
    const match = text.match(/^(▲|▼|•)\s*/);
    if (match) {
      element.replaceChildren();
      const marker = document.createElement("span"); marker.className = `direction-marker marker-${match[1] === "▲" ? "up" : match[1] === "▼" ? "down" : "flat"}`; marker.textContent = match[1];
      element.append(marker, document.createTextNode(text.slice(match[0].length)));
    } else {
      const emoji = text.match(/^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)\s*/u);
      if (emoji) { element.replaceChildren(); const marker = document.createElement("span"); marker.className = "direction-marker marker-flat"; marker.textContent = "•"; element.append(marker, document.createTextNode(text.slice(emoji[0].length))); }
      else element.textContent = text;
    }
  }

  function parseBriefingText(rawText) {
    const lines = String(rawText || "").replace(/\r\n?/g, "\n").split("\n");
    const introBlocks = [];
    const sections = [];
    const notices = [];

    let currentSection = null;
    let activeList = null;
    let activeParaLines = [];

    const getTargetBlocks = () => (currentSection ? currentSection.blocks : introBlocks);

    const flushPara = () => {
      if (activeParaLines.length > 0) {
        getTargetBlocks().push({ type: "para", lines: activeParaLines });
        activeParaLines = [];
      }
    };

    const flushList = () => {
      if (activeList) {
        getTargetBlocks().push(activeList);
        activeList = null;
      }
    };

    const flushAll = () => {
      flushPara();
      flushList();
    };

    let i = 0;
    while (i < lines.length) {
      const trimmed = lines[i].trim();

      if (trimmed === "") {
        flushAll();
        i += 1;
        continue;
      }

      // Footer notice line
      if (trimmed.startsWith("※")) {
        flushAll();
        notices.push(trimmed);
        i += 1;
        continue;
      }

      // Section header: [emoji title] or legacy [title]
      const secMatch = trimmed.match(/^\[([^\[\]]+)\]$/);
      if (secMatch) {
        flushAll();
        currentSection = { title: secMatch[1].trim(), blocks: [] };
        sections.push(currentSection);
        i += 1;
        continue;
      }

      // Legacy inline header: [오늘의 예상] ... / [오늘의 결과] ...
      const legacySecMatch = trimmed.match(/^\[(오늘의 예상|오늘의 결과)\]\s+(.+)$/);
      if (legacySecMatch) {
        flushAll();
        currentSection = { title: legacySecMatch[1].trim(), blocks: [] };
        sections.push(currentSection);
        activeParaLines.push(legacySecMatch[2].trim());
        i += 1;
        continue;
      }

      // Consecutive pipe-delimited rows => table (2+ consecutive lines with 2+ cells)
      const firstCells = parsePipeCells(trimmed);
      const nextCells = i + 1 < lines.length ? parsePipeCells(lines[i + 1].trim()) : null;
      if (firstCells && nextCells) {
        flushAll();
        const tableRows = [firstCells];
        let j = i + 1;
        while (j < lines.length) {
          const rowCells = parsePipeCells(lines[j].trim());
          if (!rowCells) break;
          tableRows.push(rowCells);
          j += 1;
        }
        const headers = tableRows[0];
        const bodyRows = tableRows
          .slice(1)
          .filter((r) => !isMarkdownSepRow(r))
          .map((r) => {
            const norm = r.slice(0, headers.length);
            while (norm.length < headers.length) norm.push("");
            return norm;
          });
        getTargetBlocks().push({ type: "table", headers, rows: bodyRows });
        i = j;
        continue;
      }

      // Numbered list item: "1. ..."
      const numMatch = trimmed.match(/^(\d+)\.\s+(.+)$/);
      if (numMatch) {
        flushPara();
        if (!activeList || activeList.type !== "num_list") {
          flushList();
          activeList = { type: "num_list", items: [] };
        }
        activeList.items.push({ num: numMatch[1], text: numMatch[2].trim() });
        i += 1;
        continue;
      }

      // Bullet list item: "- ..."
      const bulletMatch = trimmed.match(/^[-•]\s+(.+)$/);
      if (bulletMatch) {
        flushPara();
        if (!activeList || activeList.type !== "bullet_list") {
          flushList();
          activeList = { type: "bullet_list", items: [] };
        }
        activeList.items.push(bulletMatch[1].trim());
        i += 1;
        continue;
      }

      // Normal paragraph line
      flushList();
      activeParaLines.push(trimmed);
      i += 1;
    }

    flushAll();
    return { introBlocks, sections, notices };
  }

  function renderBlockElement(block) {
    if (block.type === "para") {
      const p = document.createElement("p");
      p.className = "briefing-para";
      block.lines.forEach((line, idx) => {
        if (idx > 0) p.appendChild(document.createElement("br"));
        const lineSpan = document.createElement("span"); setMarkedText(lineSpan, line); p.appendChild(lineSpan);
      });
      return p;
    }

    if (block.type === "num_list") {
      const ol = document.createElement("ol");
      ol.className = "briefing-num-list";
      for (const item of block.items) {
        const li = document.createElement("li");
        li.className = "briefing-num-item";

        const badge = document.createElement("span");
        badge.className = "briefing-num-badge";
        badge.textContent = item.num;

        const textSpan = document.createElement("span");
        textSpan.className = "briefing-item-text";
        setMarkedText(textSpan, item.text);

        li.appendChild(badge);
        li.appendChild(textSpan);
        ol.appendChild(li);
      }
      return ol;
    }

    if (block.type === "bullet_list") {
      const ul = document.createElement("ul");
      ul.className = "briefing-bullet-list";
      for (const text of block.items) {
        const li = document.createElement("li");
        setMarkedText(li, text);
        ul.appendChild(li);
      }
      return ul;
    }

    if (block.type === "table") {
      const wrap = document.createElement("div");
      wrap.className = "briefing-table-wrap";
      wrap.setAttribute("data-deck-scroll-x", "");

      const table = document.createElement("table");
      table.className = "briefing-table";
      if (block.headers.length === 2 && block.headers[0].trim() === "아침 근거" && block.headers[1].trim() === "결과") {
        table.classList.add("review-table");
      }

      const colIsNum = block.headers.map((_, colIdx) => {
        if (block.rows.length === 0) return false;
        const nonEmpty = block.rows.map((r) => r[colIdx]).filter((v) => v && v.trim() !== "");
        return nonEmpty.length > 0 && nonEmpty.every((v) => isNumericCellText(v));
      });

      const thead = document.createElement("thead");
      const headRow = document.createElement("tr");
      block.headers.forEach((h, colIdx) => {
        const th = document.createElement("th");
        th.scope = "col";
        if (colIsNum[colIdx]) th.className = "cell-num";
        th.textContent = h;
        headRow.appendChild(th);
      });
      thead.appendChild(headRow);
      table.appendChild(thead);

      const tbody = document.createElement("tbody");
      for (const row of block.rows) {
        const tr = document.createElement("tr");
        row.forEach((cell) => {
          const td = document.createElement("td");
          renderTableCellContent(td, cell);
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      wrap.appendChild(table);
      return wrap;
    }

    return null;
  }

  function updateToggleAllButton() {
    const btn = els["briefing-toggle-all"];
    const sections = Array.from(els["briefing-panel-body"].querySelectorAll("details.briefing-section"));
    if (sections.length < 2) {
      btn.hidden = true;
      return;
    }
    const anyOpen = sections.some((d) => d.open);
    btn.textContent = anyOpen ? "모두 접기" : "모두 펼치기";
    btn.hidden = false;
  }

  function renderBriefingBody(container, rawText, record, session) {
    container.replaceChildren();
    const parsed = parseBriefingText(dailyText(rawText));
    const hasOutlook = record && record.outlook && typeof record.outlook === "object";
    const hasHotStocks = record && record.hot_stocks && typeof record.hot_stocks === "object" &&
      (Array.isArray(record.hot_stocks.morning) || Array.isArray(record.hot_stocks.evening));
    if (hasHotStocks) parsed.sections = parsed.sections.filter((sec) => !/관심종목/.test(sec.title));
    const isOutlookText = (title) => /내일\s*(예상|관전)/.test(title || "");
    if (session === "evening" && hasOutlook) parsed.sections = parsed.sections.filter((sec) => {
      if (isOutlookText(sec.title)) return false;
      if ((record.forecast && record.forecast.scenarios && /시나리오별\s*확률/.test(sec.title)) || (record.outlook.scenarios && /시나리오별\s*확률/.test(sec.title))) return false;
      if (record.outlook.factors && /요인/.test(sec.title)) return false;
      if (record.review && Array.isArray(record.review.points) && record.review.points.length && /해명/.test(sec.title)) return false;
      return true;
    });
    if (session === "morning" && record && record.forecast && record.forecast.scenarios) parsed.sections = parsed.sections.filter((sec) => {
      if (/시나리오별\s*확률/.test(sec.title)) return false;
      if (record.forecast.factors && /요인/.test(sec.title)) return false;
      if ((record.forecast.card_points && record.forecast.card_points.length || record.forecast.key_reasons && record.forecast.key_reasons.length) && /근거|왜/.test(sec.title)) return false;
      return true;
    });

    if (parsed.introBlocks.length > 0) {
      const introDiv = document.createElement("div");
      introDiv.className = "briefing-intro";
      for (const block of parsed.introBlocks) {
        const node = renderBlockElement(block);
        if (node) introDiv.appendChild(node);
      }
      container.appendChild(introDiv);
    }

    if (parsed.sections.length > 0) {
      const secWrap = document.createElement("div");
      secWrap.className = "briefing-sections";

      for (const sec of parsed.sections) {
        const details = document.createElement("details");
        details.className = "briefing-section";
        details.open = true;
        details.addEventListener("toggle", updateToggleAllButton);

        const summary = document.createElement("summary");
        summary.className = "briefing-section-summary";

        const titleSpan = document.createElement("span");
        titleSpan.className = "briefing-section-title";
        titleSpan.textContent = sec.title;

        const chev = document.createElement("span");
        chev.className = "briefing-chevron";
        chev.setAttribute("aria-hidden", "true");

        summary.appendChild(titleSpan);
        summary.appendChild(chev);
        details.appendChild(summary);

        if (sec.blocks.length > 0) {
          const bodyDiv = document.createElement("div");
          bodyDiv.className = "briefing-section-body";
          for (const block of sec.blocks) {
            const node = renderBlockElement(block);
            if (node) bodyDiv.appendChild(node);
          }
          details.appendChild(bodyDiv);
        }

        secWrap.appendChild(details);
      }

      container.appendChild(secWrap);
    }

    for (const notice of parsed.notices) {
      const p = document.createElement("p");
      p.className = "briefing-notice";
      p.textContent = notice;
      container.appendChild(p);
    }

    updateToggleAllButton();
  }

  function renderBriefingTabs(record) {
    const tabsEl = els["briefing-tabs"];
    const panel = els["briefing-panel"];
    const noTextsMsg = els["no-texts-msg"];
    tabsEl.replaceChildren();

    const sessions = [];
    if (record.evening_text) {
      sessions.push({
        key: "evening",
        tabLabel: "🌙 저녁 결과",
        panelLabel: "🌙 저녁 결과 브리핑",
        time: record.evening_at,
        text: record.evening_text,
      });
    }
    if (record.morning_text) {
      sessions.push({
        key: "morning",
        tabLabel: "☀️ 아침 예상",
        panelLabel: "☀️ 아침 예상 브리핑",
        time: record.morning_at,
        text: record.morning_text,
      });
    }

    if (sessions.length === 0) {
      panel.hidden = true;
      els["briefing-toggle-all"].hidden = true;
      noTextsMsg.hidden = false;
      return;
    }

    noTextsMsg.hidden = true;
    const active = sessions.find((s) => s.key === state.activeBriefingSession) || sessions[0];
    state.activeBriefingSession = active.key;

    if (sessions.length > 1) {
      for (const item of sessions) {
        const tabBtn = document.createElement("button");
        tabBtn.type = "button";
        tabBtn.role = "tab";
        tabBtn.className = "tab-btn" + (item.key === active.key ? " is-active" : "");
        tabBtn.setAttribute("aria-selected", String(item.key === active.key));
        tabBtn.textContent = item.tabLabel;
        tabBtn.addEventListener("click", () => {
          state.activeBriefingSession = item.key;
          renderBriefingTabs(record);
          renderHorizons(record);
          syncCardDeck();
        });
        tabsEl.appendChild(tabBtn);
      }
      tabsEl.hidden = false;
    } else {
      tabsEl.hidden = true;
    }

    els["briefing-panel-label"].textContent = active.panelLabel;
    els["briefing-panel-time"].textContent = active.time ? formatTimestamp(active.time) : "";
    renderBriefingBody(els["briefing-panel-body"], active.text, record, active.key);
    panel.hidden = false;
  }

  function newsItems(record) {
    const today = offline?.today || new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    const data = record.morning_news;
    if (state.detailEntry === "evening" || record.date !== today || data?.date !== today) return [];
    const items = data.items;
    const text = (value) => typeof value === "string" && value.trim().length > 0;
    if (!Array.isArray(items) || items.length < 1 || items.length > 10) return [];
    return items.every((item) => {
      if (!item || !["domestic", "world"].includes(item.category) ||
          ![item.title, item.summary, item.why, item.publisher, item.url].every(text) ||
          !Array.isArray(item.points) || ![2, 3].includes(item.points.length) || !item.points.every(text)) return false;
      try {
        if (/[\s\\]/u.test(item.url)) return false;
        const url = new URL(item.url);
        return url.protocol === "https:" && !url.username && !url.password;
      } catch {
        return false;
      }
    }) ? items : [];
  }

  function newsElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  function newsSlide(key, label, category) {
    const slide = newsElement("article", "card-slide news-slide");
    slide.dataset.slideKey = key;
    slide.dataset.slideLabel = label;
    const chrome = newsElement("div", "card-slide-chrome");
    const counter = newsElement("span", "slide-page-badge");
    counter.dataset.slideCounter = "";
    chrome.append(newsElement("span", "slide-cat-pill", category), counter);
    const body = newsElement("div", "card-slide-body news-slide-body");
    slide.append(chrome, body);
    return { slide, body };
  }

  function renderNews(record) {
    const track = els["card-deck-track"];
    track.querySelectorAll(".news-slide").forEach((slide) => slide.remove());
    const items = newsItems(record);
    els["detail-body"].classList.toggle("has-news", items.length > 0);
    if (!items.length) return false;
    const cover = newsSlide("news-cover", "아침 뉴스", "MORNING · 아침 뉴스");
    cover.body.append(newsElement("p", "news-date", record.date.replaceAll("-", ".")),
      newsElement("h2", "news-title", "아침 뉴스"));
    const list = newsElement("ol", "news-list");
    cover.body.append(list);
    const pages = document.createDocumentFragment();
    pages.append(cover.slide);
    items.forEach((item, index) => {
      const key = `news-${index + 1}`;
      const category = item.category === "domestic" ? "국내" : "세계";
      const label = newsElement("span", `news-category news-category-${item.category}`, category);
      const row = newsElement("li");
      const button = newsElement("button", "news-headline");
      button.type = "button";
      button.append(label, newsElement("span", null, item.title));
      button.addEventListener("click", () => {
        const target = state.visibleSlides.findIndex((slide) => slide.dataset.slideKey === key);
        if (target >= 0) goToSlide(target, true);
      });
      row.append(button);
      list.append(row);

      const detail = newsSlide(key, `뉴스 ${index + 1}`, `아침 뉴스 · ${category}`);
      detail.body.append(newsElement("h2", "news-title", item.title),
        newsElement("p", "news-lead", item.summary), newsElement("h3", "news-subtitle", "핵심"));
      const points = newsElement("ul", "news-points");
      item.points.forEach((point) => points.append(newsElement("li", null, point)));
      const reason = newsElement("div", "news-reason");
      reason.append(newsElement("h3", "news-subtitle", "알아둘 이유"), newsElement("p", null, item.why));
      const link = newsElement("a", "news-source", `${item.publisher} 원문 ↗`);
      link.href = new URL(item.url).href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      detail.body.append(points, reason, link);
      pages.append(detail.slide);
    });
    track.prepend(pages);
    return true;
  }

  function renderDetail(record) {
    state.selectedRecord = record;
    const hasNews = renderNews(record);
    const stockAvailable = record.news_only !== true;

    if (!hasNews && !stockAvailable) {
      state.visibleSlides = [];
      els["detail-empty"].textContent = `${record.date || "선택한 날짜"}은 휴장일로 주식 브리핑이 없습니다.`;
      showDetailState("empty");
      return;
    }
    els["detail-empty"].textContent = "날짜를 선택하면 상세 브리핑이 표시됩니다.";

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

    // Top Highlights (morning card_points/key_reasons + evening hit/review.points)
    renderHighlights(record);

    renderScenarioHero(record);
    renderDetailFactors(record);
    renderIssues(record);
    renderHotStocks(record);
    renderOutlook(record);

    // Briefing texts (v2 parser + tabs + collapsible sections, strictly textContent/createElement)
    state.activeBriefingSession = state.detailEntry === "evening" || (!state.detailEntry && !hasNews && record.evening_text)
      ? "evening" : "morning";
    renderBriefingTabs(record);
    renderHorizons(record);

    // Card images
    renderCards(record.cards || null);

    // Default snapshot tab to evening if present, otherwise morning
    const snaps = record.snapshots || {};
    state.activeSnapshotSession =
      snaps.evening && Array.isArray(snaps.evening.indicators) && snaps.evening.indicators.length > 0
        ? "evening"
        : "morning";
    renderSnapshots(snaps);

    showDetailState("ready");
    const preferred = !stockAvailable && hasNews
      ? "news-cover"
      : state.resetSlideOnNextDetail || state.detailEntry === "morning" || state.detailEntry === "evening"
        ? "overview" : hasNews ? "news-cover" : "overview";
    state.resetSlideOnNextDetail = false;
    syncCardDeck(preferred);
  }

  function isSlideVisible(key) {
    if (key.startsWith("news-")) return true;
    if (state.selectedRecord?.news_only === true) return false;
    switch (key) {
      case "overview":
        return true;
      case "scenarios":
        return Boolean(els["detail-scenarios-wrap"] && !els["detail-scenarios-wrap"].hidden);
      case "horizons":
        return Boolean(els["detail-horizons-wrap"] && !els["detail-horizons-wrap"].hidden);
      case "factors":
        return Boolean(els["detail-factors-wrap"] && !els["detail-factors-wrap"].hidden);
      case "issues":
        return Boolean(els["detail-issues-wrap"] && !els["detail-issues-wrap"].hidden);
      case "hot-stocks":
        return Boolean(els["detail-hot-stocks-wrap"] && !els["detail-hot-stocks-wrap"].hidden);
      case "outlook":
        return Boolean(els["detail-outlook-wrap"] && !els["detail-outlook-wrap"].hidden);
      case "briefing":
        return Boolean(els["briefing-panel"] && !els["briefing-panel"].hidden);
      case "snapshots":
        return Boolean(els["detail-snapshots-wrap"] && !els["detail-snapshots-wrap"].hidden);
      case "cards":
        return Boolean(els["detail-cards-wrap"] && !els["detail-cards-wrap"].hidden);
      case "chart":
        return Boolean(els["chart-section"] && !els["chart-section"].hidden);
      case "scorecard":
        return Boolean(
          (els["summary-section"] && !els["summary-section"].hidden) ||
          (els["scorecard-section"] && !els["scorecard-section"].hidden)
        );
      default:
        return false;
    }
  }

  function getActiveSlideIndex() {
    const slides = state.visibleSlides;
    if (!slides.length) return 0;
    const idx = slides.findIndex((s) => s.dataset.slideKey === state.activeSlideKey);
    return idx >= 0 ? idx : 0;
  }

  function updateDeckChrome(index, scrollTab) {
    const slides = state.visibleSlides;
    if (!slides.length) return;
    const clamped = Math.max(0, Math.min(slides.length - 1, index));
    const currentSlide = slides[clamped];
    state.activeSlideKey = currentSlide.dataset.slideKey || "overview";

    const tabsEl = els["deck-category-tabs"];
    if (tabsEl) {
      let activeTab = null;
      tabsEl.querySelectorAll(".deck-cat-tab").forEach((tab, idx) => {
        const isActive = idx === clamped;
        tab.classList.toggle("is-active", isActive);
        tab.setAttribute("aria-selected", String(isActive));
        if (isActive) activeTab = tab;
      });
      if (scrollTab && activeTab && typeof activeTab.scrollIntoView === "function") {
        activeTab.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      }
    }

    const dotsEl = els["deck-dots"];
    if (dotsEl) {
      dotsEl.querySelectorAll(".deck-dot").forEach((dot, idx) => {
        const isActive = idx === clamped;
        dot.classList.toggle("is-active", isActive);
        dot.setAttribute("aria-selected", String(isActive));
      });
    }

    if (els["deck-counter"]) {
      els["deck-counter"].textContent = `${clamped + 1} / ${slides.length}`;
    }

    const atStart = clamped <= 0;
    const atEnd = clamped >= slides.length - 1;
    if (els["deck-prev-btn"]) els["deck-prev-btn"].disabled = atStart;
    if (els["deck-next-btn"]) els["deck-next-btn"].disabled = atEnd;
    if (els["deck-prev-mobile"]) els["deck-prev-mobile"].disabled = atStart;
    if (els["deck-next-mobile"]) els["deck-next-mobile"].disabled = atEnd;
  }

  function goToSlide(index, smooth) {
    const track = els["card-deck-track"];
    const slides = state.visibleSlides;
    if (!track || !slides.length) return;
    const clamped = Math.max(0, Math.min(slides.length - 1, index));
    const target = slides[clamped];
    if (target) {
      track.scrollTo({
        left: target.offsetLeft,
        behavior: smooth ? "smooth" : "auto",
      });
    }
    updateDeckChrome(clamped, true);
  }

  function syncCardDeck(preferredKey) {
    const track = els["card-deck-track"];
    if (!track) return;

    const allSlides = Array.from(track.querySelectorAll(".card-slide"));
    const visible = [];
    for (const slide of allSlides) {
      const show = isSlideVisible(slide.dataset.slideKey);
      slide.hidden = !show;
      if (show) visible.push(slide);
    }
    state.visibleSlides = visible;

    const total = visible.length;
    visible.forEach((slide, idx) => {
      const badge = slide.querySelector("[data-slide-counter]");
      if (badge) badge.textContent = `${idx + 1} / ${total}`;
    });

    const tabsEl = els["deck-category-tabs"];
    if (tabsEl) {
      tabsEl.replaceChildren();
      visible.forEach((slide, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.role = "tab";
        btn.className = "deck-cat-tab";
        btn.dataset.slideKey = slide.dataset.slideKey || "";
        const icon = slide.dataset.slideIcon ? slide.dataset.slideIcon + " " : "";
        btn.textContent = `${icon}${slide.dataset.slideLabel || ""}`;
        btn.addEventListener("click", () => goToSlide(idx, true));
        tabsEl.appendChild(btn);
      });
    }

    const dotsEl = els["deck-dots"];
    if (dotsEl) {
      dotsEl.replaceChildren();
      visible.forEach((slide, idx) => {
        const dot = document.createElement("button");
        dot.type = "button";
        dot.role = "tab";
        dot.className = "deck-dot";
        dot.setAttribute("aria-label", `${idx + 1}번 카드: ${slide.dataset.slideLabel || ""}`);
        dot.addEventListener("click", () => goToSlide(idx, true));
        dotsEl.appendChild(dot);
      });
    }

    if (els["deck-category-nav"]) {
      els["deck-category-nav"].hidden = els["detail-body"].hidden || total <= 1;
    }

    const wantKey = preferredKey || state.activeSlideKey;
    const targetIdx = visible.findIndex((s) => s.dataset.slideKey === wantKey);
    goToSlide(targetIdx >= 0 ? targetIdx : 0, false);
  }

  const DIRS = ["상승", "횡보", "하락"];
  function directionKey(direction) { return direction === "상승" ? "up" : direction === "하락" ? "down" : "flat"; }
  function scenarioColor(direction) { return direction === "상승" ? "var(--up)" : direction === "하락" ? "var(--down)" : "var(--flat)"; }
  function directionIcon(direction) { return direction === "상승" ? "📈" : direction === "하락" ? "📉" : "➖"; }
  function normalizeScenarios(input) {
    if (!Array.isArray(input) || !input.length) return null;
    const byDir = new Map(input.map((s) => [s.direction, s]));
    const rows = DIRS.map((direction) => byDir.get(direction)).filter(Boolean).map((s) => ({ ...s, prob: Math.max(0, Number(s.prob) || 0) }));
    if (!rows.length) return null;
    const total = rows.reduce((sum, s) => sum + s.prob, 0);
    if (total > 0 && total !== 100) rows.forEach((s) => { s.prob = Math.round(s.prob / total * 100); });
    if (rows.length > 1 && total > 0) rows[0].prob += 100 - rows.reduce((sum, s) => sum + s.prob, 0);
    return rows;
  }
  function formatPoints(value) {
    if (!Number.isFinite(Number(value))) return "-";
    const n = Number(value); return `${n > 0 ? "+" : ""}${n.toFixed(0)}pt`;
  }
  function createScenarioMarkup(container, scenarios, base, label) {
    container.replaceChildren();
    const rows = normalizeScenarios(scenarios); if (!rows) return false;
    const baseValue = Number(base);
    rows.forEach((s) => {
      if (Number.isFinite(baseValue)) {
        if (!Number.isFinite(Number(s.points))) s.points = baseValue * Number(s.change_pct || 0) / 100;
        if (!Number.isFinite(Number(s.target))) s.target = baseValue + Number(s.points);
      }
    });
    const best = rows.reduce((a, b) => b.prob > a.prob ? b : a, rows[0]);
    const headline = document.createElement("div"); headline.className = "scenario-best";
    headline.append(document.createTextNode(`최고 확률: ${dailyDirection(best.direction)} `));
    const bestProb = document.createElement("strong"); bestProb.textContent = `${best.prob}%`;
    headline.append(bestProb, document.createTextNode(` ${formatPoints(best.points)} (${formatPct(best.change_pct)})`));
    container.appendChild(headline);
    const bars = document.createElement("div"); bars.className = "scenario-bars";
    rows.forEach((s) => {
      const group = document.createElement("div"); group.className = "scenario-item";
      const row = document.createElement("div"); row.className = `scenario-row prob-${directionKey(s.direction)}${s === best ? " is-best" : ""}`;
      const name = document.createElement("span"); name.className = "scenario-name"; name.textContent = dailyDirection(s.direction);
      const move = document.createElement("span"); move.className = "scenario-move"; move.textContent = `${formatPoints(s.points)} (${formatPct(s.change_pct)})`;
      const track = document.createElement("span"); track.className = "scenario-track";
      const fill = document.createElement("span"); fill.className = "scenario-fill"; fill.style.width = `${s.prob}%`; track.appendChild(fill);
      const pct = document.createElement("span"); pct.className = "scenario-prob"; pct.textContent = `${s.prob}%`;
      row.append(name, move, track, pct); group.appendChild(row);
      if (s.condition) { const condition = document.createElement("div"); condition.className = "scenario-condition"; condition.textContent = dailyText(s.condition); group.appendChild(condition); }
      bars.appendChild(group);
    });
    container.appendChild(bars);
    if (label) container.setAttribute("aria-label", label);
    return true;
  }
  function renderScenarioHero(record) {
    const wrap = els["detail-scenarios-wrap"], forecast = record.forecast || {}, outlook = record.outlook || null;
    const options = [];
    if (forecast.scenarios) options.push({ key: "morning", label: "☀️ 오늘 예상", rows: forecast.scenarios, base: record.kospi_prev_close });
    if (!options.length) { wrap.hidden = true; return; }
    const tabs = els["hero-scenarios-tabs"]; tabs.replaceChildren();
    const active = options.find((x) => x.key === state.activeScenarioSession) || options[options.length - 1]; state.activeScenarioSession = active.key;
    els["hero-scenarios-title"].textContent = `확률 시나리오 · ${active.label}`;
    els["hero-scenarios-sub"].hidden = false; els["hero-scenarios-sub"].textContent = active.base != null ? `기준 종가 ${formatPrice(active.base, "pt")}` : "";
    if (options.length > 1) { options.forEach((o) => { const b = document.createElement("button"); b.type = "button"; b.className = `tab-btn${o.key === active.key ? " is-active" : ""}`; b.textContent = o.label; b.addEventListener("click", () => { state.activeScenarioSession = o.key; renderScenarioHero(record); }); tabs.appendChild(b); }); tabs.hidden = false; } else tabs.hidden = true;
    createScenarioMarkup(els["hero-scenarios-body"], active.rows, active.base, active.label); wrap.hidden = false;
  }
  function renderHorizons(record) {
    const wrap = els["detail-horizons-wrap"], grid = els["detail-horizons-grid"];
    grid.replaceChildren();
    const horizons = record.forecast && record.forecast.horizons;
    if (state.activeBriefingSession !== "morning" || !Array.isArray(horizons) || !horizons.length) { wrap.hidden = true; return; }
    horizons.forEach((h) => {
      if (!h || typeof h !== "object") return;
      const card = document.createElement("article"); card.className = "horizon-card";
      const period = document.createElement("div"); period.className = "horizon-period"; period.textContent = `${h.term || "기간"} · ${h.period || ""}`; card.appendChild(period);
      const directionBand = Number(h.baseline && h.baseline.direction_band_pct);
      const dailyVol = Number(h.baseline && h.baseline.volatility_20d_pct);
      const basis = document.createElement("div"); basis.className = "horizon-basis";
      const bandText = Number.isFinite(directionBand) ? directionBand.toFixed(1) : (({단기: 1, 중기: 2.5, 장기: 5}[h.term] || 0).toFixed(1));
      const volText = Number.isFinite(dailyVol) ? `${dailyVol.toFixed(2)}%` : "자료 없음";
      basis.textContent = `직전 종가 기준 · 횡보 ±${bandText}% · 20일 변동성 ${volText}, 범위 2σ`;
      card.appendChild(basis);
      const heading = document.createElement("div"); heading.className = "horizon-heading";
      const direction = document.createElement("strong"); direction.className = `horizon-direction ${getDirectionClass(h.direction)}`; direction.textContent = h.direction || "미정"; heading.appendChild(direction);
      if (h.confidence) { const confidence = document.createElement("span"); confidence.className = "conf-badge horizon-confidence"; confidence.textContent = h.confidence; heading.appendChild(confidence); }
      card.appendChild(heading);
      const change = document.createElement("div"); change.className = `horizon-change ${getSignClass(h.change_pct)}`; change.textContent = formatPct(h.change_pct); card.appendChild(change);
      const target = document.createElement("div"); target.className = "horizon-target"; target.textContent = `목표 ${formatPrice(h.target, "pt")}`; card.appendChild(target);
      const lowPct = Number(h.low_pct), highPct = Number(h.high_pct), changePct = Number(h.change_pct);
      const low = Number.isFinite(lowPct) ? lowPct : 0, high = Number.isFinite(highPct) ? highPct : 0;
      const extent = Math.max(1, Math.abs(low), Math.abs(high)), min = Math.min(-extent, low), max = Math.max(extent, high), span = max - min;
      const range = document.createElement("div"); range.className = "horizon-range"; range.setAttribute("aria-label", `예상 범위 ${formatPct(h.low_pct)}에서 ${formatPct(h.high_pct)}`);
      const zero = document.createElement("i"); zero.className = "horizon-zero"; zero.style.left = `${(0 - min) / span * 100}%`; range.appendChild(zero);
      const band = document.createElement("i"); band.className = "horizon-band"; band.style.left = `${(low - min) / span * 100}%`; band.style.width = `${Math.max(0, (high - low) / span * 100)}%`; band.style.setProperty("--horizon-color", scenarioColor(h.direction)); range.appendChild(band);
      if (Number.isFinite(changePct)) { const point = document.createElement("i"); point.className = "horizon-point"; point.style.left = `${Math.max(0, Math.min(100, (changePct - min) / span * 100))}%`; point.style.setProperty("--horizon-color", scenarioColor(h.direction)); range.appendChild(point); }
      card.appendChild(range);
      const bounds = document.createElement("div"); bounds.className = "horizon-bounds"; bounds.textContent = `${formatPrice(h.low, "pt")}~${formatPrice(h.high, "pt")}`; card.appendChild(bounds);
      const drivers = Array.isArray(h.drivers) ? h.drivers.slice(0, 2) : [];
      if (drivers.length) { const list = document.createElement("ul"); list.className = "horizon-drivers"; drivers.forEach((driver) => { const li = document.createElement("li"); setMarkedText(li, driver); list.appendChild(li); }); card.appendChild(list); }
      grid.appendChild(card);
    });
    wrap.hidden = grid.childElementCount === 0;
  }
  function renderTug(container, factors, badge) {
    container.replaceChildren(); const valid = Array.isArray(factors) ? factors.filter((f) => Number(f.impact) && Number.isFinite(Number(f.impact))) : [];
    if (!valid.length) { badge.hidden = true; return false; }
    const total = valid.reduce((a, f) => a + Number(f.impact), 0); badge.textContent = total > 0 ? `상승 우위 +${total}` : total < 0 ? `하락 우위 ${total}` : "균형"; badge.hidden = false;
    const max = Math.max(3, ...valid.map((f) => Math.abs(Number(f.impact))));
    const axis = document.createElement("div"); axis.className = "factor-axis"; for (const [t, c] of [["▼ 하락", "marker-down"], ["▲ 상승", "marker-up"]]) { const sp = document.createElement("span"); sp.className = c; sp.textContent = t; axis.appendChild(sp); } container.appendChild(axis);
    valid.forEach((f) => { const impact = Number(f.impact); const row = document.createElement("div"); row.className = `factor-row ${impact > 0 ? "factor-up" : "factor-down"}`; const label = document.createElement("span"); label.className = "factor-label"; setMarkedText(label, f.label || "요인"); const track = document.createElement("span"); track.className = "factor-track"; const bar = document.createElement("i"); const width = Math.min(50, Math.max(2, Math.abs(impact) / max * 50)); bar.style.width = `${width}%`; bar.style.left = impact > 0 ? "50%" : `${50 - width}%`; track.appendChild(bar); const score = document.createElement("b"); score.textContent = impact > 0 ? `+${impact}` : String(impact); row.append(label, track, score); container.appendChild(row); }); return true;
  }
  function renderDetailFactors(record) {
    const forecast = record.forecast || {}, outlook = record.outlook || null, wrap = els["detail-factors-wrap"], tabs = els["detail-factors-tabs"];
    const options = []; if (forecast.factors && forecast.factors.length && !(record.evening_text && outlook && outlook.factors && outlook.factors.length)) options.push({ key: "morning", label: "아침", factors: forecast.factors });
    if (!options.length) { wrap.hidden = true; return; }
    const active = options.find((x) => x.key === state.activeFactorSession) || options[options.length - 1]; state.activeFactorSession = active.key; els["detail-factors-title"].textContent = `⚖️ 요인 줄다리기 · ${active.label}`;
    tabs.replaceChildren(); if (options.length > 1) { options.forEach((o) => { const b = document.createElement("button"); b.type = "button"; b.className = `tab-btn${o.key === active.key ? " is-active" : ""}`; b.textContent = o.label; b.addEventListener("click", () => { state.activeFactorSession = o.key; renderDetailFactors(record); }); tabs.appendChild(b); }); tabs.hidden = false; } else tabs.hidden = true;
    renderTug(els["detail-factors-body"], active.factors, els["detail-factors-badge"]); wrap.hidden = false;
  }
  function renderIssues(record) {
    const issues = record.forecast && record.forecast.issues, wrap = els["detail-issues-wrap"], grid = els["detail-issues-grid"]; grid.replaceChildren();
    if (!issues || !["domestic", "global", "special"].some((k) => Array.isArray(issues[k]) && issues[k].length)) { wrap.hidden = true; return; }
    [["domestic", "🇰🇷 국내"], ["global", "🌍 해외"], ["special", "🚨 특별"]].forEach(([key, title]) => { const card = document.createElement("article"); card.className = `issue-card${key === "special" && issues.special && issues.special.length ? " issue-special" : ""}`; const h = document.createElement("h4"); h.textContent = title; card.appendChild(h); const list = document.createElement("ul"); const values = Array.isArray(issues[key]) ? issues[key] : []; if (!values.length && key === "special") { const li = document.createElement("li"); li.className = "issue-none"; setMarkedText(li, "🟢 특이 이슈 없음"); list.appendChild(li); } else values.forEach((v) => { const li = document.createElement("li"); setMarkedText(li, v); list.appendChild(li); }); card.appendChild(list); grid.appendChild(card); }); wrap.hidden = false;
  }
  function renderOutlook(record) {
    const o = record.outlook, wrap = els["detail-outlook-wrap"]; if (!o || typeof o !== "object") { wrap.hidden = true; return; }
    applyDirectionBadge(els["outlook-direction"], o.direction, "미정"); const conf = els["outlook-confidence"]; conf.hidden = !o.confidence; conf.textContent = o.confidence ? `확신도 ${o.confidence}` : "";
    const base = record.kospi_close; els["outlook-base-label"].hidden = base == null; els["outlook-base-label"].textContent = base == null ? "" : `기준 종가 ${formatPrice(base, "pt")}`;
    const summary = els["outlook-summary"]; summary.textContent = dailyText(o.summary); summary.hidden = !o.summary;
    const scenarios = els["outlook-scenarios-box"]; scenarios.replaceChildren(); scenarios.classList.remove("outlook-subblock"); scenarios.hidden = !createScenarioMarkup(scenarios, o.scenarios, base, "내일 예상 시나리오");
    const factorOk = renderTug(els["outlook-factors-body"], o.factors, els["outlook-factors-badge"]); els["outlook-factors-box"].hidden = !factorOk;
    const watchBox = els["outlook-watch-box"], watch = els["outlook-watch-list"]; watch.replaceChildren();
    const watchItems = [...(Array.isArray(o.watch) ? o.watch : [])];
    const parsedEvening = parseBriefingText(record.evening_text || "");
    parsedEvening.sections.filter((sec) => /내일\s*(예상|관전)/.test(sec.title)).forEach((sec) => sec.blocks.forEach((block) => {
      if (block.type === "para") watchItems.push(...block.lines);
      if (block.type === "num_list" || block.type === "bullet_list") watchItems.push(...block.items.map((item) => typeof item === "string" ? item : item.text));
    }));
    watchItems.slice(0, 4).forEach((v) => { const li = document.createElement("li"); setMarkedText(li, v); watch.appendChild(li); }); watchBox.hidden = watch.children.length === 0;
    wrap.hidden = !o.direction && !o.confidence && !o.summary && !o.scenarios && !factorOk && !o.watch;
  }

  async function loadDayDetail(date, scrollIntoView, entry = null) {
    if (!DATE_RE.test(date || "")) {
      showDetailState("empty");
      return;
    }

    state.selectedDate = date;
    state.detailEntry = entry;
    const reqId = ++state.detailRequestId;
    updateActiveSelections();

    if (scrollIntoView && window.innerWidth < 920) {
      els["detail-section"].scrollIntoView({ behavior: "smooth", block: "start" });
    }

    if (state.detailCache.has(date)) {
      renderDetail(state.detailCache.get(date));
      return;
    }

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
      renderScorecard(indexData);

      const selection = getHashSelection();
      if (days.length === 0 && !selection?.date) {
        els["chart-section"].hidden = true;
        els["content-grid"].hidden = true;
        showStatusBanner("아직 등록된 일일 브리핑 데이터가 없습니다.", false);
        return;
      }

      renderDaysList(days);
      renderChart(days);
      hydrateChartScenarios(days);
      els["content-grid"].hidden = false;

      const initialDate = selection?.date || days[0]?.date;
      if (initialDate) {
        await loadDayDetail(initialDate, Boolean(selection), selection?.entry);
      } else {
        showDetailState("empty");
      }
    } catch (err) {
      els["updated-at"].textContent = "불러오기 실패";
      els["summary-section"].hidden = true;
      els["scorecard-section"].hidden = true;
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
      const selection = getHashSelection();
      if (selection && (selection.date !== state.selectedDate || selection.entry !== state.detailEntry)) {
        loadDayDetail(selection.date, true, selection.entry);
      }
    });

    els["briefing-toggle-all"].addEventListener("click", () => {
      const sections = Array.from(els["briefing-panel-body"].querySelectorAll("details.briefing-section"));
      if (sections.length === 0) return;
      const anyOpen = sections.some((d) => d.open);
      const nextOpen = !anyOpen;
      for (const d of sections) {
        d.open = nextOpen;
      }
      updateToggleAllButton();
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
        return;
      }
      if (!els["image-modal"].hidden || els["detail-body"].hidden) return;
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowLeft") {
        goToSlide(getActiveSlideIndex() - 1, true);
      } else if (e.key === "ArrowRight") {
        goToSlide(getActiveSlideIndex() + 1, true);
      }
    });

    const goPrev = () => goToSlide(getActiveSlideIndex() - 1, true);
    const goNext = () => goToSlide(getActiveSlideIndex() + 1, true);
    if (els["deck-prev-btn"]) els["deck-prev-btn"].addEventListener("click", goPrev);
    if (els["deck-next-btn"]) els["deck-next-btn"].addEventListener("click", goNext);
    if (els["deck-prev-mobile"]) els["deck-prev-mobile"].addEventListener("click", goPrev);
    if (els["deck-next-mobile"]) els["deck-next-mobile"].addEventListener("click", goNext);

    const track = els["card-deck-track"];
    if (track) {
      track.addEventListener("scroll", () => {
        if (state.deckScrollRaf) return;
        state.deckScrollRaf = window.requestAnimationFrame(() => {
          state.deckScrollRaf = 0;
          const width = track.clientWidth;
          if (!width || !state.visibleSlides.length) return;
          const idx = Math.round(track.scrollLeft / width);
          if (idx !== getActiveSlideIndex()) {
            updateDeckChrome(idx, true);
          }
        });
      }, { passive: true });

      let deckTouch = null;
      track.addEventListener("touchstart", (e) => {
        deckTouch = null;
        if (e.touches.length !== 1 || e.target.closest("[data-deck-scroll-x]")) return;
        const touch = e.touches[0];
        deckTouch = { id: touch.identifier, x: touch.clientX, y: touch.clientY, index: getActiveSlideIndex() };
      }, { passive: true });

      track.addEventListener("touchcancel", () => { deckTouch = null; }, { passive: true });
      track.addEventListener("touchend", (e) => {
        const start = deckTouch;
        deckTouch = null;
        if (!start) return;
        const touch = Array.from(e.changedTouches).find((item) => item.identifier === start.id);
        if (!touch) return;
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          const width = track.clientWidth;
          const currentIdx = width ? Math.round(track.scrollLeft / width) : start.index;
          if (currentIdx === start.index) {
            goToSlide(start.index + (dx < 0 ? 1 : -1), true);
          }
        }
      }, { passive: true });
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const embedded = document.getElementById("offline-briefing");
    if (embedded) offline = JSON.parse(embedded.textContent);
    cacheElements();
    bindEvents();
    initDashboard();
  });
})();
