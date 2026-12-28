(() => {
  "use strict";

  const HELP_MINT = "2is7HzXNGndkc2zRVC4GbUJRqtnUGPiVCSSdv1BJjzgG";
  const DEX_URL = "https://api.dexscreener.com/latest/dex/tokens/" + HELP_MINT;
  const RPC_URL = "https://solana-rpc.publicnode.com";
  const GIFT_PRESETS = [10, 25, 50, 100, 250, 500, 1000];
  const COMPARE_IDS = ["NGA", "KEN", "IND", "PHL", "IDN", "BRA", "TUR", "USA"];

  const COUNTRIES = Array.isArray(window.WORLD_COUNTRIES) ? window.WORLD_COUNTRIES : [];
  const BY_ID = new Map(COUNTRIES.map((c) => [c.id, c]));
  const GDP_SORTED = COUNTRIES.filter((c) => c.gdp).slice().sort((a, b) => a.gdp - b.gdp);

  const state = {
    selectedId: BY_ID.has("TUR") ? "TUR" : (COUNTRIES[0] ? COUNTRIES[0].id : "USA"),
    regionFilter: "ALL",
    gift: 100,
    ageNow: 0,
    targetAge: 18,
    rate: 0.10,
    rateLabel: "S&P 500 Historical Nominal (~10%/yr)",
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

  // Antimeridian-safe path builder (never draws horizontal streaks across ±180 deg)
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
    if (m === null || m === undefined) return "N/A";
    if (m >= 10) return m.toFixed(1) + " mo";
    return m.toFixed(2) + " mo";
  }

  function timeAgo(unixSec) {
    if (!unixSec) return "—";
    const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSec);
    if (diff < 60) return diff + "s ago";
    if (diff < 3600) return Math.floor(diff / 60) + "m ago";
    if (diff < 86400) return Math.floor(diff / 3600) + "h ago";
    return Math.floor(diff / 86400) + "d ago";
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

  const pathById = new Map();
  let beaconGroup = null;

  function buildWorldMap() {
    const ns = "http://www.w3.org/2000/svg";
    mapSvg.innerHTML = "";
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
    for (const c of COUNTRIES) {
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", polygonsToPath(c.polygons));
      path.setAttribute("data-id", c.id);
      path.setAttribute("class", c.gdp ? "country-path" : "country-path no-gdp");
      if (c.gdp) {
        path.addEventListener("click", () => selectCountry(c.id));
        path.addEventListener("mousemove", (ev) => showTooltip(ev, c));
        path.addEventListener("mouseleave", hideTooltip);
      }
      countryGroup.appendChild(path);
      pathById.set(c.id, path);
    }
    mapSvg.appendChild(countryGroup);

    beaconGroup = document.createElementNS(ns, "g");
    beaconGroup.innerHTML = '<circle class="beacon-ring" r="9"></circle><circle class="beacon-dot" r="3.6"></circle>';
    mapSvg.appendChild(beaconGroup);
  }

  function showTooltip(ev, country) {
    const yrs = yearsHorizon();
    const proj = compoundValue(state.gift, state.rate, yrs);
    const mo = monthsOfGdp(proj, country.gdp);
    mapTooltip.innerHTML =
      '<div class="tt-name">' + country.name + "</div>" +
      '<div class="tt-row"><span>GDP/cap (' + country.gdpYear + ")</span><span>" + fmtUsd(country.gdp) + "</span></div>" +
      '<div class="tt-row"><span>Age ' + state.targetAge + " value</span><strong>" + fmtUsd(proj) + "</strong></div>" +
      '<div class="tt-row"><span>Local weight</span><strong class="em">' + fmtMonths(mo) + " of GDP/cap</strong></div>";
    mapTooltip.hidden = false;
    const rect = mapStage.getBoundingClientRect();
    let left = ev.clientX - rect.left + 14;
    let top = ev.clientY - rect.top - 12;
    if (left + 210 > rect.width) left = ev.clientX - rect.left - 210;
    if (top + 96 > rect.height) top = rect.height - 102;
    if (top < 8) top = 8;
    mapTooltip.style.left = left + "px";
    mapTooltip.style.top = top + "px";
  }

  function hideTooltip() { mapTooltip.hidden = true; }

  function buildQuickPills() {
    const quick = COUNTRIES.filter((c) => c.quick);
    const order = ["TUR", "KEN", "NGA", "IND", "BRA", "PHL", "IDN", "MEX", "USA"];
    quick.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    quickPills.innerHTML = "";
    for (const c of quick) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pill-btn";
      btn.dataset.id = c.id;
      btn.textContent = c.name;
      btn.addEventListener("click", () => selectCountry(c.id));
      quickPills.appendChild(btn);
    }
  }

  function renderFeaturedStrip() {
    const yrs = yearsHorizon();
    const proj = compoundValue(state.gift, state.rate, yrs);
    const list = COUNTRIES
      .filter((c) => c.featured && c.gdp && (state.regionFilter === "ALL" || c.region === state.regionFilter))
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

  countrySearch.addEventListener("input", () => {
    const q = countrySearch.value.trim().toLowerCase();
    if (!q) { searchResults.hidden = true; searchResults.innerHTML = ""; return; }
    const matches = COUNTRIES.filter((c) => c.gdp && (c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q))).slice(0, 8);
    if (!matches.length) { searchResults.hidden = true; return; }
    searchResults.innerHTML = "";
    for (const c of matches) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "search-item";
      btn.innerHTML = "<span>" + c.name + "</span><small>" + fmtUsd(c.gdp) + " (" + c.gdpYear + ")</small>";
      btn.addEventListener("click", () => {
        selectCountry(c.id);
        countrySearch.value = "";
        searchResults.hidden = true;
      });
      searchResults.appendChild(btn);
    }
    searchResults.hidden = false;
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".search-wrap")) searchResults.hidden = true;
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
    renderAll();
  }

  function renderMap() {
    const yrs = yearsHorizon();
    const proj = compoundValue(state.gift, state.rate, yrs);
    for (const c of COUNTRIES) {
      const path = pathById.get(c.id);
      if (!path) continue;
      if (c.gdp) path.style.fill = choroplethColor(monthsOfGdp(proj, c.gdp));
      path.classList.toggle("selected", c.id === state.selectedId);
    }
    const sel = BY_ID.get(state.selectedId);
    if (sel && beaconGroup) {
      const pt = projectNE1(sel.centroid[0], sel.centroid[1]);
      beaconGroup.setAttribute("transform", "translate(" + pt[0].toFixed(1) + ", " + pt[1].toFixed(1) + ")");
      const mo = monthsOfGdp(proj, sel.gdp);
      const rankIdx = GDP_SORTED.findIndex((x) => x.id === sel.id);
      atlasRankEl.textContent = rankIdx >= 0 ? ("IMPACT RANK #" + (rankIdx + 1) + " OF " + GDP_SORTED.length) : "SELECTED COUNTRY";
      atlasCountryEl.textContent = sel.name;
      atlasMetaEl.textContent = fmtMonths(mo) + " of local GDP/cap (" + sel.gdpYear + ")";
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

    countryRegionEl.textContent = (c.region ? c.region + " · " : "") + c.id;
    countryNameEl.textContent = c.name;
    gdpYearLabelEl.textContent = "World Bank GDP/cap (" + (c.gdpYear || "latest") + ")";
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
    impactMonthsEl.textContent = fmtMonths(mo);
    impactDetailEl.textContent = "of local per-capita GDP (" + c.gdpYear + ")";

    const pctAnnual = c.gdp ? ((proj / c.gdp) * 100).toFixed(1) : "—";
    impactStoryEl.innerHTML =
      "A <strong>" + fmtUsd(state.gift) + "</strong> gift today for a child in <strong>" + c.name + "</strong> " +
      "compounds to <strong>" + fmtUsd(proj) + "</strong> by age " + state.targetAge + " at " + (state.rate * 100).toFixed(0) + "%/yr — " +
      "equal to <strong>" + fmtMonths(mo) + "</strong> (" + pctAnnual + "%) of " + c.name + "'s annual per-capita GDP.";

    renderGrowthChart(yrs, proj);
  }

  function renderGrowthChart(yrs, finalVal) {
    const W = 460, H = 152, padL = 48, padR = 16, padT = 14, padB = 24;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const currentYear = new Date().getFullYear();
    const pts = [];
    for (let i = 0; i <= yrs; i++) {
      pts.push({ i: i, age: state.ageNow + i, calYear: currentYear + i, val: compoundValue(state.gift, state.rate, i) });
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
      '<g id="chartHoverGroup" style="display:none"><line id="hoverVLine" y1="' + padT + '" y2="' + (padT + plotH) + '" stroke="rgba(236,203,137,0.45)" stroke-dasharray="3 3" /><circle id="hoverDot" r="4.5" fill="#34c78a" stroke="#0b1016" stroke-width="1.5" /></g>',
      '<rect id="chartHitRect" x="' + padL + '" y="' + padT + '" width="' + plotW + '" height="' + plotH + '" fill="transparent" style="cursor:crosshair" />'
    ].join("");

    const hit = growthChartSvg.querySelector("#chartHitRect");
    const hg = growthChartSvg.querySelector("#chartHoverGroup");
    const vl = growthChartSvg.querySelector("#hoverVLine");
    const hd = growthChartSvg.querySelector("#hoverDot");
    chartHoverReadout.textContent = "Age " + state.targetAge + ": " + fmtUsd(finalVal);

    hit.addEventListener("mousemove", (ev) => {
      const rect = hit.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width));
      const idx = Math.round(ratio * yrs);
      const p = pts[idx];
      const cx = xOf(idx).toFixed(1);
      const cy = yOf(p.val).toFixed(1);
      vl.setAttribute("x1", cx); vl.setAttribute("x2", cx);
      hd.setAttribute("cx", cx); hd.setAttribute("cy", cy);
      hg.style.display = "block";
      chartHoverReadout.textContent = "Age " + p.age + " (" + p.calYear + "): " + fmtUsd(p.val);
    });
    hit.addEventListener("mouseleave", () => {
      hg.style.display = "none";
      chartHoverReadout.textContent = "Age " + state.targetAge + ": " + fmtUsd(finalVal);
    });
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
    const rows = ids
      .map((id) => BY_ID.get(id))
      .filter((c) => c && c.gdp)
      .map((c) => ({ c: c, mo: monthsOfGdp(proj, c.gdp) }))
      .sort((a, b) => b.mo - a.mo);
    const maxMo = Math.max.apply(null, rows.map((r) => r.mo).concat([0.1]));
    compareGridEl.innerHTML = "";
    for (const row of rows) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cmp-card" + (row.c.id === state.selectedId ? " active" : "");
      const pct = Math.max(4, Math.min(100, (row.mo / maxMo) * 100));
      btn.innerHTML =
        '<div class="cmp-top"><span class="cmp-name">' + row.c.name + '</span><span class="cmp-months">' + fmtMonths(row.mo) + "</span></div>" +
        '<div class="cmp-bar-bg"><div class="cmp-bar-fill" style="width:' + pct.toFixed(1) + '%"></div></div>' +
        '<div class="cmp-sub">GDP/cap: ' + fmtUsd(row.c.gdp) + " (" + row.c.gdpYear + ")</div>";
      btn.addEventListener("click", () => selectCountry(row.c.id));
      compareGridEl.appendChild(btn);
    }
  }

  async function fetchLiveHelp() {
    const stampEl = document.getElementById("liveUpdated");
    stampEl.textContent = "Syncing live…";
    const results = await Promise.allSettled([
      fetch(DEX_URL).then((r) => r.json()),
      fetch(RPC_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [HELP_MINT, { encoding: "jsonParsed" }] })
      }).then((r) => r.json()),
      fetch(RPC_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "getSignaturesForAddress", params: [HELP_MINT, { limit: 7 }] })
      }).then((r) => r.json())
    ]);

    const dexResult = results[0], acctResult = results[1], sigsResult = results[2];
    if (dexResult.status === "fulfilled" && dexResult.value && Array.isArray(dexResult.value.pairs) && dexResult.value.pairs.length) {
      const pairs = dexResult.value.pairs.slice().sort((a, b) => ((b.liquidity && b.liquidity.usd) || 0) - ((a.liquidity && a.liquidity.usd) || 0));
      const top = pairs[0];
      state.live.priceUsd = Number(top.priceUsd);
      state.live.marketCap = top.marketCap != null ? top.marketCap : (top.fdv != null ? top.fdv : null);
      state.live.fdv = top.fdv != null ? top.fdv : null;
      state.live.liquidity = top.liquidity ? top.liquidity.usd : null;
      state.live.vol24h = top.volume ? top.volume.h24 : null;
      state.live.change24h = top.priceChange ? top.priceChange.h24 : null;
      state.live.buys24h = top.txns && top.txns.h24 ? top.txns.h24.buys : null;
      state.live.sells24h = top.txns && top.txns.h24 ? top.txns.h24.sells : null;
      state.live.dexId = top.dexId || "Solana DEX";
      state.live.pairUrl = top.url || null;
      state.live.pools = pairs.slice(0, 5);
    }

    if (acctResult.status === "fulfilled" && acctResult.value && acctResult.value.result && acctResult.value.result.value && acctResult.value.result.value.data && acctResult.value.result.value.data.parsed) {
      const info = acctResult.value.result.value.data.parsed.info;
      const dec = Number(info.decimals != null ? info.decimals : 6);
      state.live.decimals = dec;
      state.live.supply = Number(info.supply) / Math.pow(10, dec);
      state.live.mintAuthority = info.mintAuthority;
      state.live.freezeAuthority = info.freezeAuthority;
    }

    if (sigsResult.status === "fulfilled" && sigsResult.value && Array.isArray(sigsResult.value.result)) {
      state.live.txs = sigsResult.value.result;
    }

    renderLivePanel();
    const now = new Date();
    stampEl.textContent = "Live · " + now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  function renderLivePanel() {
    const L = state.live;
    document.getElementById("helpPrice").textContent = fmtPrice(L.priceUsd);
    const chgEl = document.getElementById("helpChange24h");
    if (L.change24h !== null) {
      const sign = L.change24h >= 0 ? "+" : "";
      chgEl.textContent = "24h: " + sign + L.change24h.toFixed(2) + "%";
      chgEl.className = "stat-s " + (L.change24h >= 0 ? "up" : "down");
    }
    document.getElementById("helpMcap").textContent = fmtCompactUsd(L.marketCap);
    document.getElementById("helpFdv").textContent = "FDV: " + fmtCompactUsd(L.fdv);
    document.getElementById("helpVol24h").textContent = fmtCompactUsd(L.vol24h);
    if (L.buys24h !== null && L.sells24h !== null) {
      document.getElementById("helpTxns24h").textContent = L.buys24h.toLocaleString() + " buys · " + L.sells24h.toLocaleString() + " sells";
      const tot = Math.max(1, L.buys24h + L.sells24h);
      document.getElementById("pressureBuys").style.width = ((L.buys24h / tot) * 100).toFixed(1) + "%";
    }
    document.getElementById("helpLiq").textContent = fmtCompactUsd(L.liquidity);
    document.getElementById("helpDexLabel").textContent = L.dexId ? ("Top pool: " + L.dexId) : "Primary pool";
    if (L.pairUrl) document.getElementById("dexLink").href = L.pairUrl;

    if (L.supply !== null) {
      document.getElementById("helpSupply").textContent = (L.supply / 1e6).toFixed(2) + "M";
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

  // --- v2 High-Craft 1200x675 Canvas Share Card (with Real Natural Earth World Map Silhouette!) ---
  function renderShareCardCanvas() {
    const canvas = document.getElementById("shareCanvas");
    const ctx = canvas.getContext("2d");
    const W = 1200, H = 675;
    const c = BY_ID.get(state.selectedId);
    const yrs = yearsHorizon();
    const proj = compoundValue(state.gift, state.rate, yrs);
    const mo = monthsOfGdp(proj, c.gdp);

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#0a1017");
    bg.addColorStop(0.55, "#101924");
    bg.addColorStop(1, "#0a0f15");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const rad = ctx.createRadialGradient(910, 175, 25, 910, 175, 420);
    rad.addColorStop(0, "rgba(216, 177, 106, 0.16)");
    rad.addColorStop(1, "rgba(216, 177, 106, 0)");
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, W, H);

    // Outer frame
    ctx.strokeStyle = "rgba(216, 177, 106, 0.34)";
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, W - 48, H - 48);

    // Draw mini Natural Earth world map on top-right (x: 640..1148, y: 46..290)
    const mapX = 635, mapY = 42, mapW = 515, mapH = 246;
    ctx.save();
    ctx.translate(mapX, mapY);
    for (const country of COUNTRIES) {
      const isSel = country.id === c.id;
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
    // Gold beacon on selected country
    const bPt = projectNE1(c.centroid[0], c.centroid[1], mapW, mapH);
    ctx.strokeStyle = "#fff4d6";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(bPt[0], bPt[1], 10, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "#fff8e7";
    ctx.beginPath(); ctx.arc(bPt[0], bPt[1], 3.8, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // Top-left eyebrow + title
    ctx.fillStyle = "#34c78a";
    ctx.beginPath(); ctx.arc(64, 72, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#d8b16a";
    ctx.font = "700 16px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.fillText("HELP SOMEBODY  ·  FIRST PORTFOLIO WORLD MAP", 82, 78);

    ctx.fillStyle = "#f3efe6";
    ctx.font = "600 54px Georgia, serif";
    ctx.fillText(c.name, 60, 152);

    ctx.fillStyle = "#a4b0bc";
    ctx.font = "400 20px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.fillText("A " + fmtUsd(state.gift) + " first stock portfolio (age " + state.ageNow + ") → age " + state.targetAge, 60, 190);

    ctx.fillStyle = "#748292";
    ctx.font = "400 15px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.fillText("World Bank GDP/cap (" + c.gdpYear + "): " + fmtUsd(c.gdp) + "  ·  " + (c.region || c.id), 60, 222);

    // Three metric boxes
    const boxes = [
      { label: "PROJECTED AT AGE " + state.targetAge, val: fmtUsd(proj), sub: (proj / state.gift).toFixed(1) + "× initial gift · +" + fmtUsd(proj - state.gift), color: "#eccb89", border: "rgba(216, 177, 106, 0.42)" },
      { label: "LOCAL ECONOMIC WEIGHT", val: fmtMonths(mo), sub: "of " + c.name + " annual per-capita GDP", color: "#6ce5b0", border: "rgba(52, 199, 138, 0.42)" },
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
      ctx.fillText(b.label, bx + 20, by + 30);
      ctx.fillStyle = b.color;
      ctx.font = "600 42px Georgia, serif";
      ctx.fillText(b.val, bx + 20, by + 84);
      ctx.fillStyle = "#a4b0bc";
      ctx.font = "400 14px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
      ctx.fillText(b.sub, bx + 20, by + 112);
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
    ctx.fillText("COMPOUNDING CURVE · " + state.rateLabel.toUpperCase(), 82, panelY + 26);

    const cx0 = 82, cy0 = panelY + 112, cw = 540, ch = 68;
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.beginPath(); ctx.moveTo(cx0, cy0); ctx.lineTo(cx0 + cw, cy0); ctx.stroke();

    // Area fill under curve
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

    // Start and end dots + labels
    const endY = cy0 - (proj / (proj * 1.08)) * ch;
    ctx.fillStyle = "#eccb89";
    ctx.beginPath(); ctx.arc(cx0 + cw, endY, 5, 0, Math.PI * 2); ctx.fill();
    ctx.font = "600 13px -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif";
    ctx.fillText(fmtUsd(state.gift) + " (Age " + state.ageNow + ")", cx0, panelY + 128);
    ctx.textAlign = "right";
    ctx.fillText(fmtUsd(proj) + " (Age " + state.targetAge + ")", cx0 + cw, panelY + 128);
    ctx.textAlign = "left";

    // Right side campaign callout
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

    // Footer bar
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
    const yrs = yearsHorizon();
    const proj = compoundValue(state.gift, state.rate, yrs);
    const mo = monthsOfGdp(proj, c.gdp);
    const text =
      "A " + fmtUsd(state.gift) + " first stock portfolio gifted to a child in " + c.name + " compounds to ~" + fmtUsd(proj) + " by age " + state.targetAge +
      " (at historical " + (state.rate * 100).toFixed(0) + "%/yr benchmark) — worth " + fmtMonths(mo) + " of local per-capita GDP.\n\n" +
      "Built an interactive world map + live $HELP tracker around @iqramband's campaign: https://jellyjelly.com/helpsomebody\n" +
      "Explore any country: https://beautyofhelin.github.io/help-world-map/";
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast("X caption copied to clipboard!"));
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
      });
    }
  });

  function renderAll() {
    renderMap();
    renderFeaturedStrip();
    renderExplorer();
    renderComparison();
  }

  buildWorldMap();
  buildQuickPills();
  buildGiftPresets();
  renderAll();
  fetchLiveHelp();
})();
