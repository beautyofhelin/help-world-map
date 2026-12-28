(() => {
  "use strict";

  const HELP_MINT = "2is7HzXNGndkc2zRVC4GbUJRqtnUGPiVCSSdv1BJjzgG";
  const DEX_URL = "https://api.dexscreener.com/latest/dex/tokens/" + HELP_MINT;
  const RPC_URL = "https://solana-rpc.publicnode.com";
  const GIFT_PRESETS = [10, 25, 50, 100, 250, 500, 1000];
  const QUICK_ORDER = ["WLD", "IND", "BRA", "NGA", "IDN", "PHL", "MEX", "USA"];
  const COMPARE_IDS = ["KEN", "NGA", "IND", "PHL", "IDN", "BRA", "MEX", "USA"];

  const COUNTRIES = Array.isArray(window.WORLD_COUNTRIES) ? window.WORLD_COUNTRIES : [];
  const GDP_COUNTRIES = COUNTRIES.filter((c) => c.gdp && c.gdp > 0);
  const BY_ID = new Map(GDP_COUNTRIES.map((c) => [c.id, c]));
  // Official World Bank World aggregate (WLD) — the neutral global starting view.
  const GLOBAL_RAW = window.WORLD_GLOBAL || null;
  const GLOBAL = GLOBAL_RAW && Number(GLOBAL_RAW.gdpPerCapita || GLOBAL_RAW.gdp) > 0 ? {
    id: "WLD",
    name: "Global Average",
    region: "World · 168 Countries",
    gdp: Number(GLOBAL_RAW.gdpPerCapita || GLOBAL_RAW.gdp),
    gdpYear: String(GLOBAL_RAW.year || GLOBAL_RAW.gdpYear || "latest"),
    isGlobal: true
  } : null;
  if (GLOBAL) BY_ID.set("WLD", GLOBAL);
  function isGlobal(c) { return Boolean(c && c.id === "WLD"); }
  function regionLabel(c) {
    if (isGlobal(c)) return "WORLD · 168 COUNTRIES";
    return (c.region ? c.region + " · " : "") + c.id;
  }
  const GDP_SORTED = GDP_COUNTRIES.slice().sort((a, b) => a.gdp - b.gdp);
  const ALPHA_SORTED = GDP_COUNTRIES.slice().sort((a, b) => a.name.localeCompare(b.name));

  const state = {
    selectedId: BY_ID.has("WLD") ? "WLD" : (BY_ID.has("USA") ? "USA" : (GDP_COUNTRIES[0] ? GDP_COUNTRIES[0].id : "USA")),
    compareId: BY_ID.has("USA") ? "USA" : (GDP_COUNTRIES[1] ? GDP_COUNTRIES[1].id : "USA"),
    regionFilter: "ALL",
    gift: 100,
    ageNow: 0,
    targetAge: 18,
    rate: 0.10,
    rateLabel: "S&P 500 Historical Nominal (~10%/yr)",
    searchIndex: -1,
    searchMatches: [],
    live: {
      priceUsd: null, marketCap: null, fdv: null, liquidity: null, vol24h: null,
      change24h: null, buys24h: null, sells24h: null, dexId: null, pairUrl: null,
      supply: null, decimals: 6, mintAuthority: null, freezeAuthority: null,
      pools: [], txs: []
    }
  };

  function projectNE1(lonDeg, latDeg, w, h) {
    const W = w || 960, H = h || 448;
    const lon = (lonDeg * Math.PI) / 180;
    const lat = (latDeg * Math.PI) / 180;
    const l2 = lat * lat;
    const l4 = l2 * l2;
    const x = lon * (0.8707 - 0.131979 * l2 - 0.013791 * l4 + 0.003971 * l4 * l2 - 0.001529 * l4 * l4);
    const y = lat * (1.007226 + 0.015085 * l2 - 0.044475 * l4 + 0.028874 * l4 * l2 - 0.005916 * l4 * l4);
    const sx = W / 5.42;
    const sy = H / 2.46;
    return [W * 0.5 + x * sx, H * 0.58 - y * sy];
  }

  // Antimeridian-safe path builder (never draws horizontal streaks across +/-180 deg)
  function ringToPath(ring) {
    if (!ring || ring.length < 2) return "";
    let d = "";
    let prevLon = null;
    for (let i = 0; i < ring.length; i++) {
      const lon = ring[i][0];
      const lat = ring[i][1];
      const pt = projectNE1(lon, lat);
      const jump = prevLon !== null && Math.abs(lon - prevLon) > 170;
      d += (i === 0 || jump ? "M" : "L") + pt[0].toFixed(1) + "," + pt[1].toFixed(1);
      prevLon = lon;
    }
    return d + "Z";
  }

  function polygonsToPath(polygons) {
    let d = "";
    for (const poly of polygons) {
      for (const ring of poly) d += ringToPath(ring);
    }
    return d;
  }

  function yearsHorizon() { return Math.max(1, state.targetAge - state.ageNow); }
  function compoundValue(principal, rate, years) { return principal * Math.pow(1 + rate, years); }
  function monthsOfGdp(projectedUsd, annualGdpPerCap) {
    if (!annualGdpPerCap || annualGdpPerCap <= 0) return null;
    return projectedUsd / (annualGdpPerCap / 12);
  }

  function choroplethColor(months) {
    if (months === null) return "#18232f";
    if (months < 0.5) return "#233446";
    if (months < 1.5) return "#235054";
    if (months < 3.0) return "#257367";
    if (months < 6.0) return "#34a078";
    return "#c59b50";
  }

  function fmtUsd(val, decimals) {
    const d = decimals || 0;
    if (val === null || val === undefined || Number.isNaN(val)) return "—";
    return "$" + Number(val).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function fmtCompactUsd(val) {
    if (val === null || val === undefined || Number.isNaN(val)) return "—";
    const n = Number(val);
    if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
    if (n >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
    if (n >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
    return "$" + n.toFixed(2);
  }

  function fmtPrice(val) {
    if (val === null || val === undefined || Number.isNaN(val)) return "—";
    const n = Number(val);
    if (n < 0.01) return "$" + n.toFixed(6);
    if (n < 1) return "$" + n.toFixed(4);
    return "$" + n.toFixed(2);
  }

  function fmtMonths(m) {
    if (m === null || m === undefined || Number.isNaN(m)) return "N/A";
    if (m >= 10) return m.toFixed(1) + " mo";
    return m.toFixed(2) + " mo";
  }

  function fmtMultiplier(m) {
    if (m === null || m === undefined || Number.isNaN(m)) return "1.0×";
    if (m >= 100) return m.toFixed(0) + "×";
    if (m >= 10) return m.toFixed(1) + "×";
    return m.toFixed(2) + "×";
  }

  function timeAgo(unixSec) {
    if (!unixSec) return "—";
    const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSec);
    if (diff < 60) return diff + "s ago";
    if (diff < 3600) return Math.floor(diff / 60) + "m ago";
    if (diff < 86400) return Math.floor(diff / 3600) + "h ago";
    return Math.floor(diff / 86400) + "d ago";
  }

  function normalizeSearch(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/\brep\.?\b/g, "republic")
      .replace(/\bherz\.?\b/g, "herzegovina")
      .replace(/\bis\.?\b/g, "islands")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  const mapSvg = document.getElementById("worldMapSvg");
  const mapStage = document.getElementById("mapStage");
  const mapTooltip = document.getElementById("mapTooltip");
  const atlasRankEl = document.getElementById("atlasRank");
  const atlasCountryEl = document.getElementById("atlasCountry");
  const atlasMetaEl = document.getElementById("atlasMeta");
  const quickPills = document.getElementById("quickPills");
  const regionTabs = document.getElementById("regionTabs");
  const featuredStrip = document.getElementById("featuredStrip");
  const countrySearch = document.getElementById("countrySearch");
  const searchResults = document.getElementById("searchResults");
  const countryRegionEl = document.getElementById("countryRegion");
  const countryNameEl = document.getElementById("countryName");
  const gdpYearLabelEl = document.getElementById("gdpYearLabel");
  const countryGdpValEl = document.getElementById("countryGdpVal");
  const giftPresetsEl = document.getElementById("giftPresets");
  const giftSlider = document.getElementById("giftSlider");
  const giftReadout = document.getElementById("giftReadout");
  const ageSlider = document.getElementById("ageSlider");
  const ageReadout = document.getElementById("ageReadout");
  const horizonReadout = document.getElementById("horizonReadout");
  const targetAgeGroup = document.getElementById("targetAgeGroup");
  const benchmarkGroup = document.getElementById("benchmarkGroup");
  const projLabelEl = document.getElementById("projLabel");
  const projValueEl = document.getElementById("projValue");
  const projMultipleEl = document.getElementById("projMultiple");
  const impactMonthsEl = document.getElementById("impactMonths");
  const impactDetailEl = document.getElementById("impactDetail");
  const impactStoryEl = document.getElementById("impactStory");
  const growthChartSvg = document.getElementById("growthChartSvg");
  const chartHoverReadout = document.getElementById("chartHoverReadout");
  const compareTitleEl = document.getElementById("compareTitle");
  const compareGridEl = document.getElementById("compareGrid");
  const copyToastEl = document.getElementById("copyToast");

  // Side-by-side compare elements
  const h2hTitleEl = document.getElementById("h2hTitle");
  const compareSelectEl = document.getElementById("compareSelect");
  const swapCompareBtn = document.getElementById("swapCompareBtn");
  const h2hNameA = document.getElementById("h2hNameA");
  const h2hRegionA = document.getElementById("h2hRegionA");
  const h2hMonthsA = document.getElementById("h2hMonthsA");
  const h2hGiftA = document.getElementById("h2hGiftA");
  const h2hProjLabelA = document.getElementById("h2hProjLabelA");
  const h2hProjA = document.getElementById("h2hProjA");
  const h2hGdpLabelA = document.getElementById("h2hGdpLabelA");
  const h2hGdpA = document.getElementById("h2hGdpA");
  const h2hBarA = document.getElementById("h2hBarA");
  const h2hNameB = document.getElementById("h2hNameB");
  const h2hRegionB = document.getElementById("h2hRegionB");
  const h2hMonthsB = document.getElementById("h2hMonthsB");
  const h2hGiftB = document.getElementById("h2hGiftB");
  const h2hProjLabelB = document.getElementById("h2hProjLabelB");
  const h2hProjB = document.getElementById("h2hProjB");
  const h2hGdpLabelB = document.getElementById("h2hGdpLabelB");
  const h2hGdpB = document.getElementById("h2hGdpB");
  const h2hBarB = document.getElementById("h2hBarB");
  const h2hMultiplierEl = document.getElementById("h2hMultiplier");
  const h2hMultiplierCopyEl = document.getElementById("h2hMultiplierCopy");

  const mapEntries = [];
  let beaconGroup = null;
  let compareBeaconGroup = null;

  function buildWorldMap() {
    const ns = "http://www.w3.org/2000/svg";
    mapSvg.innerHTML = "";
    mapEntries.length = 0;

    const outlinePts = [];
    for (let lat = -58; lat <= 84; lat += 4) outlinePts.push([-180, lat]);
    for (let lon = -180; lon <= 180; lon += 10) outlinePts.push([lon, 84]);
    for (let lat = 84; lat >= -58; lat -= 4) outlinePts.push([180, lat]);
    for (let lon = 180; lon >= -180; lon -= 10) outlinePts.push([lon, -58]);
    let od = "";
    for (let i = 0; i < outlinePts.length; i++) {
      const pt = projectNE1(outlinePts[i][0], outlinePts[i][1]);
      od += (i === 0 ? "M" : "L") + pt[0].toFixed(1) + "," + pt[1].toFixed(1);
    }
    const sphere = document.createElementNS(ns, "path");
    sphere.setAttribute("class", "sphere-outline");
    sphere.setAttribute("d", od + "Z");
    mapSvg.appendChild(sphere);

    const gratGroup = document.createElementNS(ns, "g");
    for (let lat = -30; lat <= 60; lat += 30) {
      let d = "";
      for (let lon = -180; lon <= 180; lon += 6) {
        const pt = projectNE1(lon, lat);
        d += (lon === -180 ? "M" : "L") + pt[0].toFixed(1) + "," + pt[1].toFixed(1);
      }
      const p = document.createElementNS(ns, "path");
      p.setAttribute("class", "graticule");
      p.setAttribute("d", d);
      gratGroup.appendChild(p);
    }
    for (let lon = -150; lon <= 150; lon += 30) {
      let d = "";
      for (let lat = -56; lat <= 82; lat += 4) {
        const pt = projectNE1(lon, lat);
        d += (lat === -56 ? "M" : "L") + pt[0].toFixed(1) + "," + pt[1].toFixed(1);
      }
      const p = document.createElementNS(ns, "path");
      p.setAttribute("class", "graticule");
      p.setAttribute("d", d);
      gratGroup.appendChild(p);
    }
    mapSvg.appendChild(gratGroup);

    const countryGroup = document.createElementNS(ns, "g");
    for (let i = 0; i < COUNTRIES.length; i++) {
      const c = COUNTRIES[i];
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", polygonsToPath(c.polygons));
      path.setAttribute("data-id", c.id);
      path.setAttribute("data-name", c.name);
      path.setAttribute("class", c.gdp ? "country-path" : "country-path no-gdp");
      if (c.gdp) {
        path.addEventListener("click", () => selectCountry(c.id));
        path.addEventListener("mousemove", (ev) => showTooltip(ev, c));
        path.addEventListener("mouseleave", hideTooltip);
      } else {
        path.addEventListener("click", (ev) => {
          showTooltip(ev, c);
          showToast("No World Bank GDP/cap figure available for " + c.name + ".");
        });
        path.addEventListener("mousemove", (ev) => showTooltip(ev, c));
        path.addEventListener("mouseleave", hideTooltip);
      }
      countryGroup.appendChild(path);
      mapEntries.push({ country: c, path: path });
    }
    mapSvg.appendChild(countryGroup);

    compareBeaconGroup = document.createElementNS(ns, "g");
    compareBeaconGroup.setAttribute("id", "compareBeaconGroup");
    compareBeaconGroup.innerHTML = '<circle class="compare-ring" r="7.5"></circle><circle class="compare-dot" r="2.8"></circle>';
    mapSvg.appendChild(compareBeaconGroup);

    beaconGroup = document.createElementNS(ns, "g");
    beaconGroup.setAttribute("id", "selectedBeaconGroup");
    beaconGroup.innerHTML = '<circle class="beacon-pulse" r="9"></circle><circle class="beacon-ring" r="8.5"></circle><circle class="beacon-dot" r="3.6"></circle>';
    mapSvg.appendChild(beaconGroup);
  }

  function positionTooltip(ev) {
    const rect = mapStage.getBoundingClientRect();
    let left = ev.clientX - rect.left + 14;
    let top = ev.clientY - rect.top - 12;
    const tipW = mapTooltip.offsetWidth || 215;
    const tipH = mapTooltip.offsetHeight || 96;
    if (left + tipW + 8 > rect.width) left = ev.clientX - rect.left - tipW - 14;
    if (left < 8) left = 8;
    if (top + tipH + 8 > rect.height) top = rect.height - tipH - 8;
    if (top < 8) top = 8;
    mapTooltip.style.left = left + "px";
    mapTooltip.style.top = top + "px";
  }

  function showTooltip(ev, country) {
    if (!country.gdp) {
      mapTooltip.innerHTML =
        '<div class="tt-name">' + country.name + "</div>" +
        '<div class="tt-muted">No World Bank GDP/cap figure available</div>';
      mapTooltip.hidden = false;
      positionTooltip(ev);
      return;
    }
    const yrs = yearsHorizon();
    const proj = compoundValue(state.gift, state.rate, yrs);
    const mo = monthsOfGdp(proj, country.gdp);
    mapTooltip.innerHTML =
      '<div class="tt-name">' + country.name + "</div>" +
      '<div class="tt-row"><span>GDP/cap (' + country.gdpYear + ")</span><span>" + fmtUsd(country.gdp) + "</span></div>" +
      '<div class="tt-row"><span>Age ' + state.targetAge + " value</span><strong>" + fmtUsd(proj) + "</strong></div>" +
      '<div class="tt-row"><span>Local weight</span><strong class="em">' + fmtMonths(mo) + " of GDP/cap</strong></div>";
    mapTooltip.hidden = false;
    positionTooltip(ev);
  }

  function hideTooltip() { mapTooltip.hidden = true; }

  function buildQuickPills() {
    quickPills.innerHTML = "";
    for (const id of QUICK_ORDER) {
      const c = BY_ID.get(id);
      if (!c) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pill-btn";
      btn.dataset.id = c.id;
      btn.textContent = isGlobal(c) ? "Global" : c.name;
      btn.addEventListener("click", () => selectCountry(c.id));
      quickPills.appendChild(btn);
    }
  }

  function buildCompareSelect() {
    compareSelectEl.innerHTML = "";
    const compareOptions = GLOBAL ? [GLOBAL].concat(ALPHA_SORTED) : ALPHA_SORTED;
    for (const c of compareOptions) {
      const opt = document.createElement("option");
      opt.value = c.id;
      opt.textContent = c.name + " (" + fmtUsd(c.gdp) + ")";
      if (c.id === state.compareId) opt.selected = true;
      compareSelectEl.appendChild(opt);
    }
  }

  compareSelectEl.addEventListener("change", () => {
    if (BY_ID.has(compareSelectEl.value)) {
      state.compareId = compareSelectEl.value;
      renderMap();
      renderHeadToHead();
    }
  });

  swapCompareBtn.addEventListener("click", () => {
    const prevSel = state.selectedId;
    state.selectedId = state.compareId;
    state.compareId = prevSel;
    compareSelectEl.value = state.compareId;
    renderAll();
  });

  function renderFeaturedStrip() {
    const yrs = yearsHorizon();
    const proj = compoundValue(state.gift, state.rate, yrs);
    const list = GDP_COUNTRIES
      .filter((c) => c.featured && (state.regionFilter === "ALL" || c.region === state.regionFilter))
      .sort((a, b) => a.gdp - b.gdp);
    featuredStrip.innerHTML = "";
    for (const c of list) {
      const mo = monthsOfGdp(proj, c.gdp);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fchip" + (c.id === state.selectedId ? " active" : "");
      btn.innerHTML = "<span>" + c.name + "</span><em>" + fmtMonths(mo) + "</em>";
      btn.addEventListener("click", () => selectCountry(c.id));
      featuredStrip.appendChild(btn);
    }
  }

  regionTabs.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-region]");
    if (!btn) return;
    state.regionFilter = btn.dataset.region;
    for (const b of regionTabs.querySelectorAll("button")) b.classList.toggle("active", b === btn);
    renderFeaturedStrip();
  });

  function buildGiftPresets() {
    giftPresetsEl.innerHTML = "";
    for (const amt of GIFT_PRESETS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "preset-btn";
      btn.dataset.amt = String(amt);
      btn.textContent = "$" + amt.toLocaleString("en-US");
      btn.addEventListener("click", () => {
        state.gift = amt;
        giftSlider.value = String(amt);
        renderAll();
      });
      giftPresetsEl.appendChild(btn);
    }
  }

  function closeSearchDropdown() {
    searchResults.hidden = true;
    countrySearch.setAttribute("aria-expanded", "false");
    state.searchIndex = -1;
    state.searchMatches = [];
  }

  function updateSearchHighlight() {
    const items = searchResults.querySelectorAll(".search-item");
    items.forEach((el, idx) => {
      const isAct = idx === state.searchIndex;
      el.classList.toggle("active", isAct);
      el.setAttribute("aria-selected", isAct ? "true" : "false");
      if (isAct) el.scrollIntoView({ block: "nearest" });
    });
  }

  function renderSearchDropdown() {
    const raw = countrySearch.value.trim();
    const q = normalizeSearch(raw);
    if (!q) {
      searchResults.innerHTML = "";
      closeSearchDropdown();
      return;
    }
    const yrs = yearsHorizon();
    const proj = compoundValue(state.gift, state.rate, yrs);
    const searchPool = GLOBAL && normalizeSearch("global average world " + GLOBAL.region).includes(q) ? [GLOBAL].concat(ALPHA_SORTED) : ALPHA_SORTED;
    const matches = searchPool.filter((c) => {
      const hay = normalizeSearch(c.name + " " + c.id + " " + (c.region || "") + (isGlobal(c) ? " global world" : ""));
      return hay.includes(q);
    }).slice(0, 10);

    state.searchMatches = matches;
    state.searchIndex = matches.length ? 0 : -1;
    searchResults.innerHTML = "";

    if (!matches.length) {
      searchResults.innerHTML = '<div class="search-empty">No matching country in World Bank dataset</div>';
      searchResults.hidden = false;
      countrySearch.setAttribute("aria-expanded", "true");
      return;
    }

    matches.forEach((c, idx) => {
      const mo = monthsOfGdp(proj, c.gdp);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "search-item" + (idx === 0 ? " active" : "");
      btn.setAttribute("role", "option");
      btn.setAttribute("aria-selected", idx === 0 ? "true" : "false");
      btn.innerHTML =
        '<span class="search-item-main"><span class="search-item-name">' + c.name + "</span>" +
        '<span class="search-item-region">' + (c.region || c.id) + "</span></span>" +
        '<span class="search-item-meta"><span class="search-item-impact">' + fmtMonths(mo) + "</span>" +
        "<small>" + fmtUsd(c.gdp) + " (" + c.gdpYear + ")</small></span>";
      btn.addEventListener("mouseenter", () => {
        state.searchIndex = idx;
        updateSearchHighlight();
      });
      btn.addEventListener("click", () => {
        selectCountry(c.id);
        countrySearch.value = "";
        closeSearchDropdown();
      });
      searchResults.appendChild(btn);
    });
    searchResults.hidden = false;
    countrySearch.setAttribute("aria-expanded", "true");
  }

  countrySearch.addEventListener("input", renderSearchDropdown);
  countrySearch.addEventListener("focus", () => {
    if (countrySearch.value.trim()) renderSearchDropdown();
  });
  countrySearch.addEventListener("keydown", (e) => {
    if (searchResults.hidden || !state.searchMatches.length) {
      if (e.key === "Escape") { countrySearch.value = ""; closeSearchDropdown(); }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      state.searchIndex = (state.searchIndex + 1) % state.searchMatches.length;
      updateSearchHighlight();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      state.searchIndex = (state.searchIndex - 1 + state.searchMatches.length) % state.searchMatches.length;
      updateSearchHighlight();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = state.searchMatches[Math.max(0, state.searchIndex)];
      if (pick) {
        selectCountry(pick.id);
        countrySearch.value = "";
        closeSearchDropdown();
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeSearchDropdown();
    }
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".search-wrap")) closeSearchDropdown();
  });

  giftSlider.addEventListener("input", () => { state.gift = Number(giftSlider.value); renderAll(); });
  ageSlider.addEventListener("input", () => { state.ageNow = Number(ageSlider.value); renderAll(); });

  targetAgeGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-target]");
    if (!btn) return;
    state.targetAge = Number(btn.dataset.target);
    for (const b of targetAgeGroup.querySelectorAll("button")) b.classList.toggle("active", b === btn);
    renderAll();
  });

  benchmarkGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-rate]");
    if (!btn) return;
    state.rate = Number(btn.dataset.rate);
    const labelMap = {
      0.1: "S&P 500 Historical Nominal (~10%/yr)",
      0.07: "Inflation-Adjusted Real (~7%/yr)",
      0.05: "Conservative Benchmark (~5%/yr)"
    };
    state.rateLabel = labelMap[state.rate] || "Historical Benchmark";
    for (const b of benchmarkGroup.querySelectorAll("button")) b.classList.toggle("active", b === btn);
    renderAll();
  });

  function selectCountry(id) {
    if (!BY_ID.has(id)) return;
    state.selectedId = id;
    // Returning to the Global view restores the default Global Average vs. United States pairing
    // when the comparison side was itself Global (e.g. after a swap).
    if (id === "WLD" && state.compareId === "WLD" && BY_ID.has("USA")) state.compareId = "USA";
    renderAll();
  }

  function renderMap() {
    const yrs = yearsHorizon();
    const proj = compoundValue(state.gift, state.rate, yrs);
    for (const entry of mapEntries) {
      const c = entry.country;
      const path = entry.path;
      if (c.gdp) path.style.fill = choroplethColor(monthsOfGdp(proj, c.gdp));
      path.classList.toggle("selected", Boolean(c.gdp && c.id === state.selectedId));
      path.classList.toggle("compared", Boolean(c.gdp && c.id === state.compareId && c.id !== state.selectedId && state.selectedId !== "WLD"));
    }

    const sel = BY_ID.get(state.selectedId);
    if (sel && beaconGroup) {
      const mo = monthsOfGdp(proj, sel.gdp);
      if (isGlobal(sel) || !Array.isArray(sel.centroid)) {
        // Global view: clean full-world choropleth, no single country pinned.
        beaconGroup.style.display = "none";
        atlasRankEl.textContent = "GLOBAL OVERVIEW · " + GDP_SORTED.length + " COUNTRIES";
        atlasCountryEl.textContent = "Global Average";
        atlasMetaEl.textContent = fmtMonths(mo) + " of world GDP/cap (" + sel.gdpYear + ")";
      } else {
        const pt = projectNE1(sel.centroid[0], sel.centroid[1]);
        beaconGroup.setAttribute("transform", "translate(" + pt[0].toFixed(1) + ", " + pt[1].toFixed(1) + ")");
        beaconGroup.style.display = "block";
        const rankIdx = GDP_SORTED.findIndex((x) => x.id === sel.id);
        atlasRankEl.textContent = rankIdx >= 0 ? ("IMPACT RANK #" + (rankIdx + 1) + " OF " + GDP_SORTED.length) : "SELECTED COUNTRY";
        atlasCountryEl.textContent = sel.name;
        atlasMetaEl.textContent = fmtMonths(mo) + " of local GDP/cap (" + sel.gdpYear + ")";
      }
    }

    const cmp = BY_ID.get(state.compareId);
    if (cmp && compareBeaconGroup) {
      if (cmp.id === state.selectedId || isGlobal(cmp) || state.selectedId === "WLD" || !Array.isArray(cmp.centroid)) {
        compareBeaconGroup.style.display = "none";
      } else {
        const cpt = projectNE1(cmp.centroid[0], cmp.centroid[1]);
        compareBeaconGroup.setAttribute("transform", "translate(" + cpt[0].toFixed(1) + ", " + cpt[1].toFixed(1) + ")");
        compareBeaconGroup.style.display = "block";
      }
    }

    for (const btn of quickPills.querySelectorAll(".pill-btn")) {
      btn.classList.toggle("active", btn.dataset.id === state.selectedId);
    }
  }

  function renderExplorer() {
    const c = BY_ID.get(state.selectedId);
    if (!c) return;
    const yrs = yearsHorizon();
    const proj = compoundValue(state.gift, state.rate, yrs);
    const mult = proj / state.gift;
    const gain = proj - state.gift;
    const mo = monthsOfGdp(proj, c.gdp);

    countryRegionEl.textContent = regionLabel(c);
    countryNameEl.textContent = c.name;
    gdpYearLabelEl.textContent = (isGlobal(c) ? "World Bank World GDP/cap (" : "World Bank GDP/cap (") + (c.gdpYear || "latest") + ")";
    countryGdpValEl.textContent = fmtUsd(c.gdp);
    giftReadout.textContent = fmtUsd(state.gift);
    ageReadout.textContent = state.ageNow + (state.ageNow === 1 ? " yr" : " yrs");
    horizonReadout.textContent = yrs + (yrs === 1 ? " yr" : " yrs") + " horizon";

    for (const b of giftPresetsEl.querySelectorAll(".preset-btn")) {
      b.classList.toggle("active", Number(b.dataset.amt) === state.gift);
    }

    projLabelEl.textContent = "Projected at Age " + state.targetAge;
    projValueEl.textContent = fmtUsd(proj);
    projMultipleEl.textContent = mult.toFixed(1) + "× initial gift · +" + fmtUsd(gain) + " growth";
    const impactLabelEl = document.getElementById("impactLabel");
    if (impactLabelEl) impactLabelEl.textContent = isGlobal(c) ? "Global Economic Weight" : "Local Economic Weight";
    impactMonthsEl.textContent = fmtMonths(mo);
    impactDetailEl.textContent = (isGlobal(c) ? "of global per-capita GDP (" : "of local per-capita GDP (") + c.gdpYear + ")";

    const pctAnnual = c.gdp ? ((proj / c.gdp) * 100).toFixed(1) : "—";
    if (isGlobal(c)) {
      impactStoryEl.innerHTML =
        "A <strong>" + fmtUsd(state.gift) + "</strong> gift today compounds to <strong>" + fmtUsd(proj) + "</strong> by age " + state.targetAge +
        " at " + (state.rate * 100).toFixed(0) + "%/yr — equal to <strong>" + fmtMonths(mo) + "</strong> (" + pctAnnual + "%) of global per-capita GDP.";
    } else {
      impactStoryEl.innerHTML =
        "A <strong>" + fmtUsd(state.gift) + "</strong> gift today for a child in <strong>" + c.name + "</strong> " +
        "compounds to <strong>" + fmtUsd(proj) + "</strong> by age " + state.targetAge + " at " + (state.rate * 100).toFixed(0) + "%/yr — " +
        "equal to <strong>" + fmtMonths(mo) + "</strong> (" + pctAnnual + "%) of " + possessive(c.name) + " annual per-capita GDP.";
    }

    renderGrowthChart(yrs, proj, c);
  }

  function renderGrowthChart(yrs, finalVal, country) {
    const W = 460, H = 152, padL = 48, padR = 16, padT = 14, padB = 24;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const currentYear = new Date().getFullYear();
    const pts = [];
    for (let i = 0; i <= yrs; i++) {
      const val = compoundValue(state.gift, state.rate, i);
      pts.push({
        i: i,
        age: state.ageNow + i,
        calYear: currentYear + i,
        val: val,
        mo: monthsOfGdp(val, country.gdp)
      });
    }
    const maxY = Math.max(finalVal * 1.1, state.gift * 1.4);
    const xOf = (i) => padL + (i / yrs) * plotW;
    const yOf = (v) => padT + plotH - (v / maxY) * plotH;
    let lineD = "";
    for (let i = 0; i < pts.length; i++) {
      lineD += (i === 0 ? "M" : "L") + xOf(i).toFixed(1) + "," + yOf(pts[i].val).toFixed(1);
    }
    const areaD = lineD + " L" + xOf(yrs).toFixed(1) + "," + (padT + plotH).toFixed(1) + " L" + xOf(0).toFixed(1) + "," + (padT + plotH).toFixed(1) + " Z";
    const principalY = yOf(state.gift).toFixed(1);

    growthChartSvg.innerHTML = [
      '<defs><linearGradient id="curveFill" x1="0" y1="0" x2="0" y2="1">',
      '<stop offset="0%" stop-color="#d8b16a" stop-opacity="0.34" />',
      '<stop offset="100%" stop-color="#34c78a" stop-opacity="0.02" />',
      '</linearGradient></defs>',
      '<line x1="' + padL + '" y1="' + padT + '" x2="' + (W - padR) + '" y2="' + padT + '" stroke="rgba(255,255,255,0.06)" />',
      '<line x1="' + padL + '" y1="' + (padT + plotH / 2).toFixed(1) + '" x2="' + (W - padR) + '" y2="' + (padT + plotH / 2).toFixed(1) + '" stroke="rgba(255,255,255,0.06)" />',
      '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (W - padR) + '" y2="' + (padT + plotH) + '" stroke="rgba(255,255,255,0.14)" />',
      '<line x1="' + padL + '" y1="' + principalY + '" x2="' + (W - padR) + '" y2="' + principalY + '" stroke="rgba(52,199,138,0.45)" stroke-dasharray="4 4" />',
      '<path d="' + areaD + '" fill="url(#curveFill)" />',
      '<path d="' + lineD + '" fill="none" stroke="#e4be73" stroke-width="2.4" stroke-linejoin="round" />',
      '<circle cx="' + xOf(yrs).toFixed(1) + '" cy="' + yOf(finalVal).toFixed(1) + '" r="4.2" fill="#eccb89" stroke="#0b1016" stroke-width="1.5" />',
      '<text x="' + (padL - 6) + '" y="' + (padT + 4) + '" text-anchor="end" fill="#707d8c" font-size="10">' + fmtUsd(maxY) + "</text>",
      '<text x="' + (padL - 6) + '" y="' + (padT + plotH / 2 + 4).toFixed(1) + '" text-anchor="end" fill="#707d8c" font-size="10">' + fmtUsd(maxY / 2) + "</text>",
      '<text x="' + (padL - 6) + '" y="' + (padT + plotH + 3) + '" text-anchor="end" fill="#707d8c" font-size="10">$0</text>',
      '<text x="' + padL + '" y="' + (H - 6) + '" text-anchor="start" fill="#9aa5b1" font-size="10.2">Age ' + state.ageNow + " (" + currentYear + ")</text>",
      '<text x="' + (W - padR) + '" y="' + (H - 6) + '" text-anchor="end" fill="#eccb89" font-size="10.2">Age ' + state.targetAge + " (" + (currentYear + yrs) + ")</text>",
      '<g id="chartHoverGroup" style="display:none"><line id="hoverVLine" y1="' + padT + '" y2="' + (padT + plotH) + '" stroke="rgba(236,203,137,0.55)" stroke-dasharray="3 3" /><circle id="hoverDot" r="4.8" fill="#34c78a" stroke="#0b1016" stroke-width="1.5" /></g>',
      '<rect id="chartHitRect" x="' + padL + '" y="' + padT + '" width="' + plotW + '" height="' + plotH + '" fill="transparent" style="cursor:crosshair;touch-action:none" />'
    ].join("");

    const hit = growthChartSvg.querySelector("#chartHitRect");
    const hg = growthChartSvg.querySelector("#chartHoverGroup");
    const vl = growthChartSvg.querySelector("#hoverVLine");
    const hd = growthChartSvg.querySelector("#hoverDot");
    const defaultLabel = "Age " + state.targetAge + " (" + (currentYear + yrs) + "): " + fmtUsd(finalVal) + " · " + fmtMonths(monthsOfGdp(finalVal, country.gdp));
    chartHoverReadout.textContent = defaultLabel;

    function scrubAtClientX(clientX) {
      const rect = hit.getBoundingClientRect();
      if (!rect.width) return;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const idx = Math.round(ratio * yrs);
      const p = pts[idx];
      const cx = xOf(idx).toFixed(1);
      const cy = yOf(p.val).toFixed(1);
      vl.setAttribute("x1", cx); vl.setAttribute("x2", cx);
      hd.setAttribute("cx", cx); hd.setAttribute("cy", cy);
      hg.style.display = "block";
      chartHoverReadout.textContent = "Age " + p.age + " (" + p.calYear + "): " + fmtUsd(p.val) + " · " + fmtMonths(p.mo);
    }

    function resetScrub() {
      hg.style.display = "none";
      chartHoverReadout.textContent = defaultLabel;
    }

    hit.addEventListener("mousemove", (ev) => scrubAtClientX(ev.clientX));
    hit.addEventListener("mouseleave", resetScrub);
    hit.addEventListener("touchstart", (ev) => {
      if (ev.touches && ev.touches[0]) scrubAtClientX(ev.touches[0].clientX);
    }, { passive: true });
    hit.addEventListener("touchmove", (ev) => {
      if (ev.touches && ev.touches[0]) scrubAtClientX(ev.touches[0].clientX);
    }, { passive: true });
    hit.addEventListener("touchend", resetScrub);
  }

  function renderHeadToHead() {
    const a = BY_ID.get(state.selectedId);
    const b = BY_ID.get(state.compareId);
    if (!a || !b) return;
    const yrs = yearsHorizon();
    const proj = compoundValue(state.gift, state.rate, yrs);
    const moA = monthsOfGdp(proj, a.gdp);
    const moB = monthsOfGdp(proj, b.gdp);
    const maxMo = Math.max(moA || 0.01, moB || 0.01, 0.01);

    h2hTitleEl.textContent = "Same " + fmtUsd(state.gift) + " Gift: " + a.name + " vs. " + b.name;
    compareSelectEl.value = b.id;

    h2hNameA.textContent = a.name;
    h2hRegionA.textContent = regionLabel(a);
    h2hMonthsA.textContent = fmtMonths(moA);
    h2hGiftA.textContent = fmtUsd(state.gift);
    h2hProjLabelA.textContent = "Projected (Age " + state.targetAge + ")";
    h2hProjA.textContent = fmtUsd(proj);
    h2hGdpLabelA.textContent = "GDP/cap (" + a.gdpYear + ")";
    h2hGdpA.textContent = fmtUsd(a.gdp);
    h2hBarA.style.width = Math.max(4, Math.round((moA / maxMo) * 100)) + "%";

    h2hNameB.textContent = b.name;
    h2hRegionB.textContent = regionLabel(b);
    h2hMonthsB.textContent = fmtMonths(moB);
    h2hGiftB.textContent = fmtUsd(state.gift);
    h2hProjLabelB.textContent = "Projected (Age " + state.targetAge + ")";
    h2hProjB.textContent = fmtUsd(proj);
    h2hGdpLabelB.textContent = "GDP/cap (" + b.gdpYear + ")";
    h2hGdpB.textContent = fmtUsd(b.gdp);
    h2hBarB.style.width = Math.max(4, Math.round((moB / maxMo) * 100)) + "%";

    if (a.id === b.id || !moA || !moB) {
      h2hMultiplierEl.textContent = "1.0×";
      h2hMultiplierCopyEl.innerHTML = isGlobal(a) ? "Global Average is selected on both sides — pick a country to compare." : "Same country selected on both sides — pick another country to compare.";
    } else if (moA >= moB) {
      const ratio = moA / moB;
      h2hMultiplierEl.textContent = fmtMultiplier(ratio);
      h2hMultiplierCopyEl.innerHTML =
        "<strong>" + fmtMultiplier(ratio) + " stronger</strong> local economic weight in <strong>" + a.name + "</strong> than in <strong>" + b.name + "</strong>";
    } else {
      const ratio = moB / moA;
      h2hMultiplierEl.textContent = fmtMultiplier(ratio);
      h2hMultiplierCopyEl.innerHTML =
        "<strong>" + fmtMultiplier(ratio) + " stronger</strong> local economic weight in <strong>" + b.name + "</strong> than in <strong>" + a.name + "</strong>";
    }
  }

  function renderComparison() {
    const yrs = yearsHorizon();
    const proj = compoundValue(state.gift, state.rate, yrs);
    compareTitleEl.textContent = "Same " + fmtUsd(state.gift) + " Gift Across the World (Projected " + fmtUsd(proj) + " at Age " + state.targetAge + ")";
    const ids = COMPARE_IDS.slice();
    const selCountry = BY_ID.get(state.selectedId);
    if (!ids.includes(state.selectedId) && selCountry && selCountry.gdp) {
      ids[ids.length - 1] = state.selectedId;
    }
    const items = ids.map((id) => BY_ID.get(id)).filter((c) => c && c.gdp);
    const maxMo = Math.max(...items.map((c) => monthsOfGdp(proj, c.gdp) || 0.1), 0.1);

    compareGridEl.innerHTML = "";
    for (const c of items) {
      const mo = monthsOfGdp(proj, c.gdp);
      const pct = Math.min(100, Math.max(4, (mo / maxMo) * 100));
      const card = document.createElement("button");
      card.type = "button";
      card.className = "cmp-card" + (c.id === state.selectedId ? " active" : "");
      card.innerHTML =
        '<div class="cmp-top"><span class="cmp-name">' + c.name + '</span><span class="cmp-months">' + fmtMonths(mo) + "</span></div>" +
        '<div class="cmp-bar-bg"><div class="cmp-bar-fill" style="width:' + pct.toFixed(1) + '%"></div></div>' +
        '<div class="cmp-sub">GDP/cap ' + fmtUsd(c.gdp) + " (" + c.gdpYear + ")</div>";
      card.addEventListener("click", () => selectCountry(c.id));
      compareGridEl.appendChild(card);
    }
  }

  async function rpcCall(method, params) {
    const res = await fetch(RPC_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params })
    });
    if (!res.ok) throw new Error("RPC " + res.status);
    const json = await res.json();
    if (json.error) throw new Error(json.error.message || "RPC error");
    return json.result;
  }


  // ===== Live $HELP Price & Volume Chart (GeckoTerminal OHLCV) =====
  const GT_BASE = "https://api.geckoterminal.com/api/v2/networks/solana/pools/";
  const CHART_TFS = {
    "5m": { path: "minute?aggregate=5&limit=72", step: 300, label: "6h", name: "5m" },
    "15m": { path: "minute?aggregate=15&limit=96", step: 900, label: "24h", name: "15m" },
    "1H": { path: "hour?aggregate=1&limit=96", step: 3600, label: "4d", name: "1H" }
  };
  const chart = {
    tf: "15m",
    mode: "candles",
    pool: null,
    poolLabel: "",
    poolUrl: null,
    cache: {},
    candles: [],
    hover: -1,
    reqId: 0,
    status: "loading",
    geom: null,
    logScale: false
  };

  const chartCanvas = document.getElementById("helpPriceChart");
  const chartStage = document.getElementById("priceChartStage");
  const chartOverlay = document.getElementById("chartOverlay");
  const chartFallback = document.getElementById("chartFallback");

  function possessive(name) {
    const n = String(name || "");
    return /s$/i.test(n) ? n + "'" : n + "'s";
  }

  function fmtChartPrice(v) {
    if (v === null || v === undefined || !isFinite(v)) return "—";
    const n = Number(v);
    if (n >= 1) return "$" + n.toFixed(3);
    if (n >= 0.01) return "$" + n.toFixed(5);
    if (n >= 0.0001) return "$" + n.toFixed(6);
    return "$" + n.toFixed(8);
  }

  function fmtChartTime(ts, withDate) {
    const d = new Date(ts * 1000);
    const opts = withDate
      ? { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }
      : { hour: "2-digit", minute: "2-digit", hour12: false };
    return d.toLocaleString("en-US", opts);
  }

  function pickChartPool(pools) {
    const helpPools = pools.filter((p) => p && p.pairAddress && p.baseToken && p.baseToken.address === HELP_MINT);
    const list = helpPools.length ? helpPools : pools.filter((p) => p && p.pairAddress);
    return list[0] || null;
  }

  async function fetchOhlcv(pool, tf) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null;
    try {
      const res = await fetch(GT_BASE + encodeURIComponent(pool) + "/ohlcv/" + CHART_TFS[tf].path + "&currency=usd&token=base", {
        headers: { Accept: "application/json" },
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!res.ok) return null;
      const json = await res.json();
      const list = json && json.data && json.data.attributes && json.data.attributes.ohlcv_list;
      if (!Array.isArray(list)) return null;
      const candles = list
        .filter((c) => Array.isArray(c) && c.length >= 6 && c.slice(0, 5).every((x) => isFinite(Number(x))) && Number(c[3]) > 0)
        .map((c) => ({ t: Number(c[0]), o: Number(c[1]), h: Number(c[2]), l: Number(c[3]), c: Number(c[4]), v: Math.max(0, Number(c[5]) || 0) }))
        .sort((a, b) => a.t - b.t);
      return candles.length >= 2 ? candles : null;
    } catch (_e) {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function setChartStatus(status) {
    chart.status = status;
    chartOverlay.hidden = status !== "loading";
    chartFallback.hidden = status !== "error";
    if (status === "error") {
      const link = document.getElementById("chartFallbackLink");
      link.href = chart.poolUrl || state.live.pairUrl || ("https://dexscreener.com/solana/" + HELP_MINT);
    }
  }

  async function loadChart(force) {
    if (!chart.pool) {
      setChartStatus("error");
      return;
    }
    const tf = chart.tf;
    const key = chart.pool + "|" + tf;
    const cached = chart.cache[key];
    const myId = ++chart.reqId;
    if (!force && cached && Date.now() - cached.at < 45000) {
      chart.candles = cached.candles;
      chart.hover = -1;
      setChartStatus("ready");
      computeLogScale();
      updateChartHeader();
      drawChart();
      return;
    }
    if (!chart.candles.length || force === "switch" || !cached) {
      if (!chart.candles.length) setChartStatus("loading");
    }
    const candles = await fetchOhlcv(chart.pool, tf);
    if (myId !== chart.reqId) return;
    if (candles) {
      chart.cache[key] = { candles: candles, at: Date.now() };
      chart.candles = candles;
      chart.hover = -1;
      setChartStatus("ready");
      document.getElementById("chartUpdated").textContent = "Updated " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    } else if (cached) {
      chart.candles = cached.candles;
      setChartStatus("ready");
    } else if (chart.candles.length && chart.tf === tf) {
      setChartStatus("ready");
    } else {
      chart.candles = [];
      setChartStatus("error");
    }
    computeLogScale();
    updateChartHeader();
    drawChart();
  }

  function computeLogScale() {
    const cs = chart.candles;
    if (cs.length < 2) { chart.logScale = false; return; }
    let hi = Math.max.apply(null, cs.map((c) => c.h));
    let lo = Math.min.apply(null, cs.map((c) => c.l));
    const lp = state.live.priceUsd;
    if (lp && isFinite(lp) && lp > 0) { hi = Math.max(hi, lp); lo = Math.min(lo, lp); }
    chart.logScale = lo > 0 && hi / lo > 6;
  }

  function chartWindowLabel() {
    const cs = chart.candles;
    if (cs.length < 2) return CHART_TFS[chart.tf].label;
    const spanH = (cs[cs.length - 1].t - cs[0].t + CHART_TFS[chart.tf].step) / 3600;
    if (spanH < 47) return Math.round(spanH) + "h";
    return (spanH / 24).toFixed(spanH / 24 >= 3.95 ? 0 : 1).replace(/\.0$/, "") + "d";
  }

  function updateChartHeader() {
    const cs = chart.candles;
    document.getElementById("chartPairTitle").innerHTML = chart.poolLabel || "HELP/SOL";
    const chEl = document.getElementById("chartChange");
    const rangeEl = document.getElementById("chartRange");
    if (!cs.length) {
      chEl.textContent = "—";
      chEl.className = "chart-change";
      rangeEl.textContent = "High — · Low —";
      updateReadout();
      return;
    }
    const first = cs[0].o;
    const last = cs[cs.length - 1].c;
    const chg = first > 0 ? ((last - first) / first) * 100 : 0;
    chEl.textContent = (chg >= 0 ? "▲ +" : "▼ ") + chg.toFixed(2) + "% · " + chartWindowLabel() + " · " + CHART_TFS[chart.tf].name + " candles";
    chEl.className = "chart-change " + (chg >= 0 ? "up" : "down");
    const hi = Math.max.apply(null, cs.map((c) => c.h));
    const lo = Math.min.apply(null, cs.map((c) => c.l));
    const vol = cs.reduce((s, c) => s + c.v, 0);
    rangeEl.textContent = "High " + fmtChartPrice(hi) + " · Low " + fmtChartPrice(lo) + " · Vol " + fmtCompactUsd(vol) + (chart.logScale ? " · log scale" : "");
    updateReadout();
  }

  function updateReadout() {
    const cs = chart.candles;
    const timeEl = document.getElementById("roTime");
    if (!cs.length) {
      timeEl.textContent = "No candle data";
      ["roOpen", "roHigh", "roLow", "roClose", "roVol"].forEach((id) => { document.getElementById(id).textContent = "—"; });
      document.getElementById("roChg").textContent = "";
      return;
    }
    const hovering = chart.hover >= 0 && chart.hover < cs.length;
    const i = hovering ? chart.hover : cs.length - 1;
    const c = cs[i];
    const step = CHART_TFS[chart.tf].step;
    timeEl.textContent = (hovering ? "" : "Latest · ") + fmtChartTime(c.t, true) + "–" + fmtChartTime(c.t + step, false);
    document.getElementById("roOpen").textContent = fmtChartPrice(c.o);
    document.getElementById("roHigh").textContent = fmtChartPrice(c.h);
    document.getElementById("roLow").textContent = fmtChartPrice(c.l);
    document.getElementById("roClose").textContent = fmtChartPrice(c.c);
    document.getElementById("roVol").textContent = fmtCompactUsd(c.v);
    const chg = c.o > 0 ? ((c.c - c.o) / c.o) * 100 : 0;
    const chgEl = document.getElementById("roChg");
    chgEl.textContent = (chg >= 0 ? "+" : "") + chg.toFixed(2) + "%";
    chgEl.className = "ro-item ro-chg " + (chg >= 0 ? "up" : "down");
  }

  function niceLinearTicks(lo, hi, count) {
    const span = hi - lo;
    if (!(span > 0)) return [lo];
    const raw = span / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
    const ticks = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) ticks.push(v);
    return ticks;
  }

  function logTicks(lo, hi) {
    const ticks = [];
    const startExp = Math.floor(Math.log10(lo));
    const endExp = Math.ceil(Math.log10(hi));
    for (let e = startExp; e <= endExp; e++) {
      [1, 2, 5].forEach((m) => {
        const v = m * Math.pow(10, e);
        if (v >= lo && v <= hi) ticks.push(v);
      });
    }
    return ticks;
  }

  function drawChart() {
    if (!chartCanvas) return;
    const rect = chartStage.getBoundingClientRect();
    const W = Math.max(200, Math.floor(rect.width));
    const H = Math.max(160, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (chartCanvas.width !== Math.round(W * dpr) || chartCanvas.height !== Math.round(H * dpr)) {
      chartCanvas.width = Math.round(W * dpr);
      chartCanvas.height = Math.round(H * dpr);
    }
    const ctx = chartCanvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const cs = chart.candles;
    if (!cs.length || chart.status !== "ready") { chart.geom = null; return; }

    const narrow = W < 520;
    const axisFont = narrow ? 9.5 : 10.5;
    ctx.font = "500 " + axisFont + "px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif";
    const labelW = ctx.measureText("$0.000000").width;
    const padL = narrow ? 6 : 10;
    const padR = Math.ceil(labelW + (narrow ? 12 : 18));
    const padT = 12;
    const padB = 24;
    const plotL = padL;
    const plotR = W - padR;
    const plotW = plotR - plotL;
    const volH = Math.round((H - padT - padB) * 0.2);
    const gap = 14;
    const priceT = padT;
    const priceB = H - padB - volH - gap;
    const priceH = priceB - priceT;
    const volT = priceB + gap;
    const volB = H - padB;

    let hi = Math.max.apply(null, cs.map((c) => c.h));
    let lo = Math.min.apply(null, cs.map((c) => c.l));
    const livePrice = state.live.priceUsd && isFinite(state.live.priceUsd) && state.live.priceUsd > 0 ? state.live.priceUsd : cs[cs.length - 1].c;
    hi = Math.max(hi, livePrice);
    lo = Math.min(lo, livePrice);
    chart.logScale = lo > 0 && hi / lo > 6;
    let yOf;
    let ticks;
    if (chart.logScale) {
      const lLo = Math.log(lo) - (Math.log(hi) - Math.log(lo)) * 0.06;
      const lHi = Math.log(hi) + (Math.log(hi) - Math.log(lo)) * 0.06;
      yOf = (p) => priceB - ((Math.log(Math.max(p, 1e-12)) - lLo) / (lHi - lLo)) * priceH;
      ticks = logTicks(Math.exp(lLo), Math.exp(lHi));
    } else {
      const pad = (hi - lo) * 0.08 || hi * 0.05;
      const pLo = Math.max(0, lo - pad);
      const pHi = hi + pad;
      yOf = (p) => priceB - ((p - pLo) / (pHi - pLo)) * priceH;
      ticks = niceLinearTicks(pLo, pHi, narrow ? 4 : 5);
    }

    const n = cs.length;
    const slot = plotW / n;
    const xOf = (i) => plotL + slot * (i + 0.5);
    chart.geom = { plotL: plotL, plotR: plotR, slot: slot, n: n, xOf: xOf, yOf: yOf };

    // Price grid + right axis labels
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ticks.forEach((t) => {
      const y = Math.round(yOf(t)) + 0.5;
      if (y < priceT - 1 || y > priceB + 1) return;
      ctx.strokeStyle = "rgba(235, 226, 208, 0.06)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotL, y);
      ctx.lineTo(plotR, y);
      ctx.stroke();
      ctx.fillStyle = "#748292";
      ctx.fillText(fmtChartPrice(t), plotR + 7, y);
    });

    // Time axis
    const spanSec = cs[n - 1].t - cs[0].t;
    const multiDay = spanSec > 30 * 3600;
    const tickCount = Math.max(2, Math.min(narrow ? 3 : 6, Math.floor(plotW / (narrow ? 90 : 110))));
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    let lastLabelRight = -Infinity;
    for (let k = 0; k <= tickCount; k++) {
      const i = Math.round((k / tickCount) * (n - 1));
      const x = xOf(i);
      ctx.strokeStyle = "rgba(235, 226, 208, 0.045)";
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, priceT);
      ctx.lineTo(Math.round(x) + 0.5, volB);
      ctx.stroke();
      const d = new Date(cs[i].t * 1000);
      const label = multiDay
        ? d.toLocaleString("en-US", { month: "short", day: "numeric" }) + " " + d.toLocaleString("en-US", { hour: "2-digit", hour12: false }) + "h"
        : d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
      const w = ctx.measureText(label).width;
      let lx = x;
      if (lx - w / 2 < 2) lx = w / 2 + 2;
      if (lx + w / 2 > W - 2) lx = W - 2 - w / 2;
      if (lx - w / 2 < lastLabelRight + 8) continue;
      ctx.fillStyle = "#748292";
      ctx.fillText(label, lx, volB + 7);
      lastLabelRight = lx + w / 2;
    }

    // Volume bars
    const maxVol = Math.max.apply(null, cs.map((c) => c.v)) || 1;
    const bodyW = Math.max(1.2, Math.min(slot * 0.66, 14));
    ctx.fillStyle = "#5d6b7a";
    ctx.font = "600 9.5px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText("VOL · PEAK " + fmtCompactUsd(maxVol), plotR - 2, priceB + gap / 2 + 1);
    for (let i = 0; i < n; i++) {
      const c = cs[i];
      const h = Math.max(c.v > 0 ? 1 : 0, (c.v / maxVol) * (volH - 12));
      const up = c.c >= c.o;
      const active = chart.hover === i;
      ctx.fillStyle = up ? (active ? "rgba(52, 199, 138, 0.95)" : "rgba(52, 199, 138, 0.48)") : (active ? "rgba(226, 109, 109, 0.95)" : "rgba(226, 109, 109, 0.46)");
      const x = xOf(i);
      ctx.fillRect(x - bodyW / 2, volB - h, bodyW, h);
    }
    ctx.strokeStyle = "rgba(235, 226, 208, 0.08)";
    ctx.beginPath();
    ctx.moveTo(plotL, volB + 0.5);
    ctx.lineTo(plotR, volB + 0.5);
    ctx.stroke();

    if (chart.mode === "line") {
      const grad = ctx.createLinearGradient(0, priceT, 0, priceB);
      grad.addColorStop(0, "rgba(216, 177, 106, 0.32)");
      grad.addColorStop(1, "rgba(216, 177, 106, 0.0)");
      ctx.beginPath();
      ctx.moveTo(xOf(0), priceB);
      for (let i = 0; i < n; i++) ctx.lineTo(xOf(i), yOf(cs[i].c));
      ctx.lineTo(xOf(n - 1), priceB);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.save();
      ctx.shadowColor = "rgba(216, 177, 106, 0.45)";
      ctx.shadowBlur = 8;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = xOf(i), y = yOf(cs[i].c);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = "#eccb89";
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.restore();
      const lx = xOf(n - 1), ly = yOf(cs[n - 1].c);
      ctx.beginPath();
      ctx.arc(lx, ly, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = "#fff1cf";
      ctx.fill();
    } else {
      for (let i = 0; i < n; i++) {
        const c = cs[i];
        const x = Math.round(xOf(i)) + 0.5;
        const up = c.c >= c.o;
        const col = up ? "#34c78a" : "#e26d6d";
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, yOf(c.h));
        ctx.lineTo(x, yOf(c.l));
        ctx.stroke();
        const yo = yOf(c.o), yc = yOf(c.c);
        const top = Math.min(yo, yc);
        const bh = Math.max(1, Math.abs(yc - yo));
        ctx.fillStyle = col;
        if (chart.hover === i) {
          ctx.save();
          ctx.shadowColor = col;
          ctx.shadowBlur = 10;
        }
        ctx.fillRect(xOf(i) - bodyW / 2, top, bodyW, bh);
        if (chart.hover === i) ctx.restore();
      }
    }

    // Live price dashed reference line + pill
    const py = Math.round(yOf(livePrice)) + 0.5;
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = "rgba(236, 203, 137, 0.75)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotL, py);
    ctx.lineTo(plotR, py);
    ctx.stroke();
    ctx.restore();
    const pillText = fmtChartPrice(livePrice);
    ctx.font = "700 " + axisFont + "px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif";
    const pillW = ctx.measureText(pillText).width + 10;
    const pillH = 17;
    const pillX = plotR + 3;
    const pillY = Math.max(priceT, Math.min(priceB - pillH, py - pillH / 2));
    ctx.fillStyle = "#d8b16a";
    roundRect(ctx, pillX, pillY, Math.min(pillW, W - pillX - 1), pillH, 4);
    ctx.fill();
    ctx.fillStyle = "#1a1408";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(pillText, pillX + 5, pillY + pillH / 2 + 0.5);

    // Crosshair
    if (chart.hover >= 0 && chart.hover < n) {
      const c = cs[chart.hover];
      const x = Math.round(xOf(chart.hover)) + 0.5;
      const y = Math.round(yOf(c.c)) + 0.5;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = "rgba(243, 239, 230, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, priceT);
      ctx.lineTo(x, volB);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(plotL, y);
      ctx.lineTo(plotR, y);
      ctx.stroke();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fillStyle = c.c >= c.o ? "#34c78a" : "#e26d6d";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#f3efe6";
      ctx.stroke();

      // Hover price tag on axis
      const tag = fmtChartPrice(c.c);
      ctx.font = "600 " + axisFont + "px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif";
      const tw = ctx.measureText(tag).width + 10;
      let ty = Math.max(priceT, Math.min(priceB - pillH, y - pillH / 2));
      if (Math.abs((ty + pillH / 2) - (pillY + pillH / 2)) < pillH + 1) {
        ty = y < py ? pillY - pillH - 2 : pillY + pillH + 2;
        ty = Math.max(priceT, Math.min(priceB - pillH, ty));
      }
      ctx.fillStyle = "#1c2736";
      roundRect(ctx, plotR + 3, ty, Math.min(tw, W - plotR - 4), pillH, 4);
      ctx.fill();
      ctx.strokeStyle = "rgba(235, 226, 208, 0.35)";
      ctx.stroke();
      ctx.fillStyle = "#f3efe6";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(tag, plotR + 8, ty + pillH / 2 + 0.5);

      // Hover time tag on time axis
      const tl = fmtChartTime(c.t, multiDay);
      ctx.font = "600 " + axisFont + "px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif";
      const tlw = ctx.measureText(tl).width + 12;
      let tx = x - tlw / 2;
      tx = Math.max(2, Math.min(W - tlw - 2, tx));
      ctx.fillStyle = "#d8b16a";
      roundRect(ctx, tx, volB + 4, tlw, 16, 4);
      ctx.fill();
      ctx.fillStyle = "#1a1408";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tl, tx + tlw / 2, volB + 12.5);
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function hoverAtClientX(clientX) {
    if (!chart.geom || chart.status !== "ready") return;
    const rect = chartCanvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const g = chart.geom;
    let i = Math.floor((x - g.plotL) / g.slot);
    i = Math.max(0, Math.min(g.n - 1, i));
    if (i !== chart.hover) {
      chart.hover = i;
      updateReadout();
      drawChart();
    }
  }

  function clearHover() {
    if (chart.hover !== -1) {
      chart.hover = -1;
      updateReadout();
      drawChart();
    }
  }

  if (chartCanvas) {
    chartCanvas.addEventListener("pointermove", (ev) => {
      if (ev.pointerType === "touch" && !chart.touching) return;
      hoverAtClientX(ev.clientX);
    });
    chartCanvas.addEventListener("pointerdown", (ev) => {
      if (ev.pointerType === "touch") chart.touching = true;
      hoverAtClientX(ev.clientX);
    });
    chartCanvas.addEventListener("pointerup", (ev) => {
      if (ev.pointerType === "touch") chart.touching = false;
    });
    chartCanvas.addEventListener("pointercancel", () => { chart.touching = false; });
    chartCanvas.addEventListener("pointerleave", (ev) => {
      if (ev.pointerType !== "touch") clearHover();
    });
    chartCanvas.addEventListener("keydown", (ev) => {
      if (!chart.candles.length) return;
      const n = chart.candles.length;
      if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
        ev.preventDefault();
        const cur = chart.hover < 0 ? n - 1 : chart.hover;
        chart.hover = Math.max(0, Math.min(n - 1, cur + (ev.key === "ArrowLeft" ? -1 : 1)));
        updateReadout();
        drawChart();
      } else if (ev.key === "Escape") {
        clearHover();
      }
    });
    chartCanvas.addEventListener("blur", clearHover);

    document.querySelectorAll(".chart-seg-btn[data-tf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tf = btn.getAttribute("data-tf");
        if (!CHART_TFS[tf] || tf === chart.tf) return;
        chart.tf = tf;
        document.querySelectorAll(".chart-seg-btn[data-tf]").forEach((b) => {
          const on = b === btn;
          b.classList.toggle("active", on);
          b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        chart.candles = [];
        chart.hover = -1;
        setChartStatus("loading");
        loadChart("switch");
      });
    });
    document.querySelectorAll(".chart-seg-btn[data-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        chart.mode = btn.getAttribute("data-mode") === "line" ? "line" : "candles";
        document.querySelectorAll(".chart-seg-btn[data-mode]").forEach((b) => {
          const on = b === btn;
          b.classList.toggle("active", on);
          b.setAttribute("aria-pressed", on ? "true" : "false");
        });
        drawChart();
      });
    });
    if (typeof ResizeObserver !== "undefined") {
      new ResizeObserver(() => drawChart()).observe(chartStage);
    } else {
      window.addEventListener("resize", drawChart);
    }
  }

  function syncChartPool(force) {
    const pool = pickChartPool(state.live.pools || []);
    if (!pool) {
      if (!chart.pool) setChartStatus("error");
      else loadChart(force);
      return;
    }
    const changed = chart.pool !== pool.pairAddress;
    chart.pool = pool.pairAddress;
    chart.poolUrl = pool.url || null;
    const baseSym = (pool.baseToken && pool.baseToken.symbol) || "HELP";
    const quoteSym = (pool.quoteToken && pool.quoteToken.symbol) || "SOL";
    chart.poolLabel = baseSym + "/" + quoteSym + ' <span class="chart-dex">· ' + String(pool.dexId || "DEX").toLowerCase() + "</span>";
    if (changed) chart.cache = {};
    loadChart(force || changed);
  }

  async function fetchLiveHelp() {
    const liveUpdatedEl = document.getElementById("liveUpdated");
    const liveDot = document.getElementById("liveDot");
    liveUpdatedEl.textContent = "Syncing live…";
    try {
      const [dexRes, acctRes, sigsRes] = await Promise.all([
        fetch(DEX_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        rpcCall("getAccountInfo", [HELP_MINT, { encoding: "jsonParsed" }]).catch(() => null),
        rpcCall("getSignaturesForAddress", [HELP_MINT, { limit: 50 }]).catch(() => null)
      ]);

      if (dexRes && Array.isArray(dexRes.pairs) && dexRes.pairs.length) {
        const sorted = dexRes.pairs.slice().sort((a, b) => ((b.liquidity && b.liquidity.usd) || 0) - ((a.liquidity && a.liquidity.usd) || 0));
        const top = sorted[0];
        state.live.priceUsd = Number(top.priceUsd);
        state.live.marketCap = top.marketCap || top.fdv || null;
        state.live.fdv = top.fdv || null;
        state.live.liquidity = sorted.reduce((sum, p) => sum + ((p.liquidity && p.liquidity.usd) || 0), 0);
        state.live.vol24h = sorted.reduce((sum, p) => sum + ((p.volume && p.volume.h24) || 0), 0);
        state.live.change24h = top.priceChange && top.priceChange.h24 !== undefined ? Number(top.priceChange.h24) : null;
        state.live.buys24h = sorted.reduce((sum, p) => sum + ((p.txns && p.txns.h24 && p.txns.h24.buys) || 0), 0);
        state.live.sells24h = sorted.reduce((sum, p) => sum + ((p.txns && p.txns.h24 && p.txns.h24.sells) || 0), 0);
        state.live.dexId = top.dexId || "Solana DEX";
        state.live.pairUrl = top.url || ("https://dexscreener.com/solana/" + HELP_MINT);
        state.live.pools = sorted.slice(0, 5);
      }

      if (acctRes && acctRes.value && acctRes.value.data && acctRes.value.data.parsed && acctRes.value.data.parsed.info) {
        const info = acctRes.value.data.parsed.info;
        state.live.decimals = info.decimals || 6;
        state.live.supply = Number(info.supply) / Math.pow(10, state.live.decimals);
        state.live.mintAuthority = info.mintAuthority;
        state.live.freezeAuthority = info.freezeAuthority;
      }

      if (Array.isArray(sigsRes)) {
        // Prefer successful transactions; failed MEV/bot spam otherwise fills the table with red badges.
        const okTxs = sigsRes.filter((tx) => tx && tx.err === null);
        const failedTxs = sigsRes.filter((tx) => tx && tx.err !== null);
        state.live.txs = (okTxs.length >= 7 ? okTxs : okTxs.concat(failedTxs)).slice(0, 7);
      }

      renderLiveHelp();
      syncChartPool(true);
      const nowStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      liveUpdatedEl.textContent = "Live · " + nowStr;
      liveDot.style.background = "#34c78a";
    } catch (_err) {
      syncChartPool(false);
      liveUpdatedEl.textContent = "Live feed delayed · retry";
      liveDot.style.background = "#d8b16a";
    }
  }

  function renderLiveHelp() {
    const L = state.live;
    document.getElementById("helpPrice").textContent = fmtPrice(L.priceUsd);
    const chEl = document.getElementById("helpChange24h");
    if (L.change24h !== null) {
      chEl.textContent = (L.change24h >= 0 ? "+" : "") + L.change24h.toFixed(2) + "% (24h)";
      chEl.className = "stat-s " + (L.change24h >= 0 ? "up" : "down");
    }
    document.getElementById("helpMcap").textContent = fmtCompactUsd(L.marketCap);
    document.getElementById("helpFdv").textContent = "FDV " + fmtCompactUsd(L.fdv);
    document.getElementById("helpVol24h").textContent = fmtCompactUsd(L.vol24h);

    const totalTx = (L.buys24h || 0) + (L.sells24h || 0);
    document.getElementById("helpTxns24h").textContent = totalTx
      ? (L.buys24h.toLocaleString("en-US") + " buys · " + L.sells24h.toLocaleString("en-US") + " sells")
      : "24h swaps";
    if (totalTx > 0) {
      document.getElementById("pressureBuys").style.width = Math.round((L.buys24h / totalTx) * 100) + "%";
    }

    document.getElementById("helpLiq").textContent = fmtCompactUsd(L.liquidity);
    document.getElementById("helpDexLabel").textContent = (L.pools.length || 1) + " active pools · " + (L.dexId || "DEX");

    if (L.supply !== null) {
      document.getElementById("helpSupply").textContent = (L.supply / 1e6).toFixed(2) + "M HELP";
      const ma = L.mintAuthority ? "Active" : "Revoked";
      const fa = L.freezeAuthority ? "Active" : "Revoked";
      document.getElementById("helpAuthorities").textContent = "Mint: " + ma + " · Freeze: " + fa;
    }

    const poolsBody = document.getElementById("poolsBody");
    if (L.pools.length) {
      poolsBody.innerHTML = L.pools.map((p) => {
        const baseSym = (p.baseToken && p.baseToken.symbol) || "HELP";
        const quoteSym = (p.quoteToken && p.quoteToken.symbol) || "SOL";
        return "<tr><td><strong>" + (p.dexId || "DEX") + "</strong> · " + baseSym + "/" + quoteSym + "</td>" +
          '<td class="num">' + fmtCompactUsd(p.liquidity && p.liquidity.usd) + "</td>" +
          '<td class="num">' + fmtCompactUsd(p.volume && p.volume.h24) + "</td>" +
          '<td class="num"><a href="' + p.url + '" target="_blank" rel="noopener noreferrer">Open ↗</a></td></tr>';
      }).join("");
    } else {
      poolsBody.innerHTML = '<tr><td colspan="4" class="muted-cell">No active DEX pools returned</td></tr>';
    }

    const txsBody = document.getElementById("txsBody");
    if (L.txs.length) {
      txsBody.innerHTML = L.txs.map((tx) => {
        const sig = tx.signature || "";
        const shortSig = sig.slice(0, 6) + "…" + sig.slice(-6);
        const ok = !tx.err;
        return '<tr><td><a href="https://solscan.io/tx/' + sig + '" target="_blank" rel="noopener noreferrer"><code>' + shortSig + "</code></a></td>" +
          '<td class="num col-slot">' + (tx.slot ? Number(tx.slot).toLocaleString("en-US") : "—") + "</td>" +
          '<td><span class="' + (ok ? "badge-ok" : "badge-err") + '">' + (ok ? "Finalized" : "Failed") + "</span></td>" +
          '<td class="num">' + timeAgo(tx.blockTime) + "</td></tr>";
      }).join("");
    } else {
      txsBody.innerHTML = '<tr><td colspan="4" class="muted-cell">No recent transactions returned</td></tr>';
    }
  }

  function fitFont(ctx, text, weight, maxPx, minPx, family, maxWidth) {
    let size = maxPx;
    while (size > minPx) {
      ctx.font = weight + " " + size + "px " + family;
      if (ctx.measureText(text).width <= maxWidth) return size;
      size -= 2;
    }
    ctx.font = weight + " " + minPx + "px " + family;
    return minPx;
  }

  function renderShareCardCanvas() {
    const canvas = document.getElementById("shareCanvas");
    const ctx = canvas.getContext("2d");
    const W = 1200, H = 675;
    const c = BY_ID.get(state.selectedId) || GDP_COUNTRIES[0];
    const yrs = yearsHorizon();
    const proj = compoundValue(state.gift, state.rate, yrs);
    const mo = monthsOfGdp(proj, c.gdp);

    // Background gradient
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#0b1118");
    bg.addColorStop(0.55, "#101a26");
    bg.addColorStop(1, "#090f15");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle warm radial glow
    const glow = ctx.createRadialGradient(260, 120, 20, 260, 120, 420);
    glow.addColorStop(0, "rgba(216, 177, 106, 0.14)");
    glow.addColorStop(1, "rgba(216, 177, 106, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Outer editorial frame
    ctx.strokeStyle = "rgba(216, 177, 106, 0.28)";
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, W - 48, H - 48);

    // Draw mini Natural Earth world map on top-right (x: 635..1150, y: 42..288)
    const mapX = 635, mapY = 42, mapW = 515, mapH = 246;
    ctx.save();
    ctx.translate(mapX, mapY);
    for (const country of COUNTRIES) {
      const isSel = Boolean(country.gdp && country.id === c.id);
      const cMo = country.gdp ? monthsOfGdp(proj, country.gdp) : null;
      ctx.fillStyle = isSel ? "#e7c278" : (cMo !== null ? choroplethColor(cMo) : "#17222d");
      ctx.strokeStyle = isSel ? "#fff8e7" : "rgba(10, 16, 23, 0.85)";
      ctx.lineWidth = isSel ? 1.5 : 0.45;
      ctx.beginPath();
      for (const poly of country.polygons) {
        for (const ring of poly) {
          let prevLon = null;
          for (let i = 0; i < ring.length; i++) {
            const lon = ring[i][0], lat = ring[i][1];
            const pt = projectNE1(lon, lat, mapW, mapH);
            const jump = prevLon !== null && Math.abs(lon - prevLon) > 170;
            if (i === 0 || jump) ctx.moveTo(pt[0], pt[1]); else ctx.lineTo(pt[0], pt[1]);
            prevLon = lon;
          }
          ctx.closePath();
        }
      }
      ctx.fill();
      ctx.stroke();
    }
    if (!isGlobal(c) && Array.isArray(c.centroid)) {
      const bPt = projectNE1(c.centroid[0], c.centroid[1], mapW, mapH);
      ctx.strokeStyle = "rgba(255, 244, 214, 0.45)";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(bPt[0], bPt[1], 14, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "#fff4d6";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(bPt[0], bPt[1], 8.5, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "#fff8e7";
      ctx.beginPath(); ctx.arc(bPt[0], bPt[1], 3.8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    // Top-left eyebrow + dynamically fitted country title (never collides with map at x=635)
    ctx.fillStyle = "#34c78a";
    ctx.beginPath(); ctx.arc(64, 72, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#d8b16a";
    ctx.font = "700 15.5px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.fillText("HELP SOMEBODY  ·  FIRST PORTFOLIO WORLD MAP", 82, 78, 535);

    ctx.fillStyle = "#f3efe6";
    fitFont(ctx, c.name, "600", 54, 28, "Georgia, serif", 545);
    ctx.fillText(c.name, 60, 152, 548);

    ctx.fillStyle = "#a4b0bc";
    ctx.font = "400 19.5px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.fillText("A " + fmtUsd(state.gift) + " first stock portfolio (age " + state.ageNow + ") → age " + state.targetAge, 60, 190, 548);

    ctx.fillStyle = "#748292";
    ctx.font = "400 15px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.fillText((isGlobal(c) ? "World Bank World GDP/cap (" : "World Bank GDP/cap (") + c.gdpYear + "): " + fmtUsd(c.gdp) + "  ·  " + (c.region || c.id), 60, 222, 548);

    // Three metric boxes
    const boxes = [
      { label: "PROJECTED AT AGE " + state.targetAge, val: fmtUsd(proj), sub: (proj / state.gift).toFixed(1) + "× initial gift · +" + fmtUsd(proj - state.gift), color: "#eccb89", border: "rgba(216, 177, 106, 0.42)" },
      { label: isGlobal(c) ? "GLOBAL ECONOMIC WEIGHT" : "LOCAL ECONOMIC WEIGHT", val: fmtMonths(mo), sub: isGlobal(c) ? "of world annual per-capita GDP" : "of " + c.name + " annual per-capita GDP", color: "#6ce5b0", border: "rgba(52, 199, 138, 0.42)" },
      { label: "LIVE $HELP MARKET CAP", val: fmtCompactUsd(state.live.marketCap), sub: "Price " + fmtPrice(state.live.priceUsd) + " · 24h Vol " + fmtCompactUsd(state.live.vol24h), color: "#f3efe6", border: "rgba(235, 226, 208, 0.18)" }
    ];

    boxes.forEach((b, idx) => {
      const bx = 60 + idx * 366, by = 296, bw = 348, bh = 132;
      ctx.fillStyle = "rgba(14, 22, 31, 0.94)";
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = b.border;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.fillStyle = "#8c99a8";
      ctx.font = "700 12.5px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
      ctx.fillText(b.label, bx + 20, by + 30, bw - 40);
      ctx.fillStyle = b.color;
      fitFont(ctx, b.val, "600", 42, 28, "Georgia, serif", bw - 40);
      ctx.fillText(b.val, bx + 20, by + 84, bw - 40);
      ctx.fillStyle = "#a4b0bc";
      ctx.font = "400 13.8px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
      ctx.fillText(b.sub, bx + 20, by + 112, bw - 40);
    });

    // Bottom compounding curve + campaign callout
    const panelY = 448, panelH = 136;
    ctx.fillStyle = "rgba(14, 22, 31, 0.94)";
    ctx.fillRect(60, panelY, 1080, panelH);
    ctx.strokeStyle = "rgba(235, 226, 208, 0.14)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(60, panelY, 1080, panelH);

    ctx.fillStyle = "#a4b0bc";
    ctx.font = "600 13px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.fillText("COMPOUNDING CURVE · " + state.rateLabel.toUpperCase(), 82, panelY + 26, 540);

    const cx0 = 82, cy0 = panelY + 112, cw = 540, ch = 68;
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.beginPath(); ctx.moveTo(cx0, cy0); ctx.lineTo(cx0 + cw, cy0); ctx.stroke();

    const cGrad = ctx.createLinearGradient(0, cy0 - ch, 0, cy0);
    cGrad.addColorStop(0, "rgba(216, 177, 106, 0.34)");
    cGrad.addColorStop(1, "rgba(52, 199, 138, 0.02)");
    ctx.fillStyle = cGrad;
    ctx.beginPath();
    ctx.moveTo(cx0, cy0);
    for (let i = 0; i <= yrs; i++) {
      const v = compoundValue(state.gift, state.rate, i);
      ctx.lineTo(cx0 + (i / yrs) * cw, cy0 - (v / (proj * 1.08)) * ch);
    }
    ctx.lineTo(cx0 + cw, cy0);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "#e7c278";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i <= yrs; i++) {
      const v = compoundValue(state.gift, state.rate, i);
      const px = cx0 + (i / yrs) * cw;
      const py = cy0 - (v / (proj * 1.08)) * ch;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    const endY = cy0 - (proj / (proj * 1.08)) * ch;
    ctx.fillStyle = "#eccb89";
    ctx.beginPath(); ctx.arc(cx0 + cw, endY, 5, 0, Math.PI * 2); ctx.fill();
    ctx.font = "600 13px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.fillText(fmtUsd(state.gift) + " (Age " + state.ageNow + ")", cx0, panelY + 128);
    ctx.textAlign = "right";
    ctx.fillText(fmtUsd(proj) + " (Age " + state.targetAge + ")", cx0 + cw, panelY + 128);
    ctx.textAlign = "left";

    ctx.strokeStyle = "rgba(235, 226, 208, 0.12)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(656, panelY + 18); ctx.lineTo(656, panelY + panelH - 18); ctx.stroke();

    ctx.fillStyle = "#d8b16a";
    ctx.font = "700 13px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.fillText("DIRECT GIFTS FOR KIDS", 684, panelY + 32);

    ctx.fillStyle = "#f3efe6";
    ctx.font = "600 26px Georgia, serif";
    ctx.fillText("jellyjelly.com/helpsomebody", 684, panelY + 74);

    ctx.fillStyle = "#9aa5b1";
    ctx.font = "400 15px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.fillText("Campaign by @iqramband · $HELP Solana Token-2022", 684, panelY + 106);

    ctx.fillStyle = "#748292";
    ctx.font = "400 14px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.fillText("Historical market benchmark for illustration, not guaranteed returns · World Bank NY.GDP.PCAP.CD", 60, 622);

    ctx.fillStyle = "#eccb89";
    ctx.font = "600 16px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText("beautyofhelin.github.io/help-world-map", 1140, 622);
    ctx.textAlign = "left";
    return canvas;
  }

  function downloadShareCard() {
    const canvas = renderShareCardCanvas();
    const c = BY_ID.get(state.selectedId);
    const slug = ((c && c.name) || "world").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const link = document.createElement("a");
    link.download = "help-first-portfolio-" + slug + ".png";
    link.href = canvas.toDataURL("image/png");
    link.click();
    showToast("Downloaded 1200×675 X card PNG!");
  }

  function copyXCaption() {
    const c = BY_ID.get(state.selectedId);
    if (!c) return;
    const yrs = yearsHorizon();
    const proj = compoundValue(state.gift, state.rate, yrs);
    const mo = monthsOfGdp(proj, c.gdp);
    const text =
      "A " + fmtUsd(state.gift) + " first stock portfolio gifted to a child" + (isGlobal(c) ? "" : " in " + c.name) + " compounds to ~" + fmtUsd(proj) + " by age " + state.targetAge +
      " (at historical " + (state.rate * 100).toFixed(0) + "%/yr benchmark) — worth " + fmtMonths(mo) + (isGlobal(c) ? " of global per-capita GDP." : " of local per-capita GDP.") + "\n\n" +
      "Built an interactive world map + live $HELP tracker around @iqramband's campaign: https://jellyjelly.com/helpsomebody\n" +
      "Explore any country: https://beautyofhelin.github.io/help-world-map/";
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast("X caption copied to clipboard!")).catch(() => showToast("Caption ready."));
    } else {
      showToast("Caption ready.");
    }
  }

  function showToast(msg) {
    copyToastEl.textContent = msg;
    setTimeout(() => { if (copyToastEl.textContent === msg) copyToastEl.textContent = ""; }, 3200);
  }

  window.__renderShareCardDataUrl = () => renderShareCardCanvas().toDataURL("image/png");

  document.getElementById("downloadCardBtn").addEventListener("click", downloadShareCard);
  document.getElementById("topShareBtn").addEventListener("click", downloadShareCard);
  document.getElementById("copyCaptionBtn").addEventListener("click", copyXCaption);
  document.getElementById("refreshLiveBtn").addEventListener("click", fetchLiveHelp);
  document.getElementById("copyMintBtn").addEventListener("click", () => {
    const lbl = document.getElementById("copyMintLabel");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(HELP_MINT).then(() => {
        lbl.textContent = "Copied!";
        setTimeout(() => { lbl.textContent = "Copy"; }, 2000);
      }).catch(() => {});
    }
  });

  function renderAll() {
    renderMap();
    renderFeaturedStrip();
    renderExplorer();
    renderHeadToHead();
    renderComparison();
  }

  buildWorldMap();
  buildQuickPills();
  buildCompareSelect();
  buildGiftPresets();
  renderAll();
  fetchLiveHelp();
})();
