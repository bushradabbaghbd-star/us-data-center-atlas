(() => {
  "use strict";

  const DATAWRAPPER_URL = "https://datawrapper.dwcdn.net/YYHBR/1/";
  const FLOURISH_URL = "";
  const COLORS = {
    Ban: "#7a0019",
    Moratorium: "#d95f0e",
    "Zoning & siting": "#2b6f92",
    "Other local action": "#7c6aa6",
    "Expired moratorium": "#efc59f",
  };
  const POLICY_PRIORITY = ["Ban", "Moratorium", "Zoning & siting", "Other local action"];
  const appState = {};

  const escapeHtml = (value) => String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

  const formatNumber = (value, maximumFractionDigits = 0) => new Intl.NumberFormat("en-US", { maximumFractionDigits }).format(value);
  const formatDate = (value) => {
    if (!value) return "Not reported";
    const date = new Date(`${value.slice(0, 10)}T00:00:00`);
    return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric" }).format(date);
  };
  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  function initializeTheme() {
    const stored = localStorage.getItem("atlas-theme");
    const preferred = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    document.documentElement.dataset.theme = stored || preferred;
    const button = document.querySelector("#theme-button");
    const updateLabel = () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      button.textContent = `${next[0].toUpperCase()}${next.slice(1)} mode`;
      button.setAttribute("aria-label", `Switch to ${next} mode`);
    };
    updateLabel();
    button.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      localStorage.setItem("atlas-theme", next);
      updateLabel();
      if (appState.lineRows) renderLineChart(appState.lineRows);
      if (appState.treemapRows) renderTreemap(appState.treemapRows);
    });
  }

  function showRoute() {
    const route = ["operating", "restrictions", "methodology"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "operating";
    document.querySelectorAll("[data-page]").forEach((page) => { page.hidden = page.dataset.page !== route; });
    document.querySelectorAll("[data-route]").forEach((link) => {
      if (link.dataset.route === route) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    document.title = `${document.querySelector(`[data-page="${route}"] h1`).textContent} | U.S. Data Center Atlas`;
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function populateMeta(meta) {
    document.querySelectorAll("[data-meta]").forEach((element) => {
      const value = meta[element.dataset.meta];
      element.textContent = value ? formatDate(value) : "Not available";
    });
  }

  function populateOperatingSummary(facilities, summaries) {
    const totalMw = d3.sum(summaries, (row) => +row.reported_mw);
    document.querySelector("#operating-count").textContent = formatNumber(facilities.length);
    document.querySelector("#operating-states").textContent = formatNumber(new Set(facilities.map((row) => row.state)).size);
    document.querySelector("#operating-mw").textContent = formatNumber(totalMw, 1);
    const select = document.querySelector("#facility-state");
    [...new Set(facilities.map((row) => row.state))].sort().forEach((state) => select.add(new Option(state, state)));

    const body = document.querySelector("#operating-state-table tbody");
    body.innerHTML = summaries
      .slice()
      .sort((a, b) => d3.descending(+a.facilities, +b.facilities) || d3.ascending(a.state, b.state))
      .map((row) => `<tr><td>${escapeHtml(row.state)}</td><td>${formatNumber(row.facilities)}</td><td>${formatNumber(row.hyperscale_or_mega)}</td><td>${formatNumber(row.with_reported_mw)}</td><td>${formatNumber(row.reported_mw, 1)}</td><td>${escapeHtml(row.top_operator)}</td></tr>`)
      .join("");
  }

  function facilityRadius(row) {
    return ({ Small: 3, Medium: 4.5, Hyperscale: 6.2, "Mega campus": 8.2, Unclassified: 3.5 })[row.size_group] || 3.5;
  }

  function showFacilityDetail(row) {
    const detail = document.querySelector("#facility-detail");
    const sourceItems = row.source_links.length
      ? row.source_links.map((url, index) => `<li><a href="${escapeHtml(url)}" target="_blank" rel="noopener">Source ${index + 1}</a></li>`).join("")
      : "<li>No source link in the export</li>";
    const advocacy = row.community_links.length
      ? `<h4>Community links</h4><ul class="source-list">${row.community_links.map((url, index) => `<li><a href="${escapeHtml(url)}" target="_blank" rel="noopener">Community link ${index + 1}</a></li>`).join("")}</ul>`
      : "";
    detail.innerHTML = `
      <div class="panel-kicker">Facility details</div>
      <h3>${escapeHtml(row.facility_name)}</h3>
      <p>${escapeHtml([row.city, row.county, row.state].filter(Boolean).join(", "))}</p>
      <dl class="detail-list">
        <div><dt>Operator</dt><dd>${escapeHtml(row.operator || "Not reported")}</dd></div>
        <div><dt>Size class</dt><dd>${escapeHtml(row.size_class || "Not reported")}</dd></div>
        <div><dt>Reported MW</dt><dd>${escapeHtml(row.mw_reported || "Not reported")}</dd></div>
        <div><dt>Location confidence</dt><dd>${escapeHtml(row.location_confidence)}</dd></div>
        <div><dt>Purpose</dt><dd>${escapeHtml(row.purpose || "Not reported")}</dd></div>
        <div><dt>Pushback</dt><dd>${escapeHtml(row.community_pushback)}</dd></div>
      </dl>
      ${row.advocacy_information ? `<p><strong>Advocacy information:</strong> ${escapeHtml(row.advocacy_information)}</p>` : ""}
      ${advocacy}
      <h4>Facility sources</h4><ul class="source-list">${sourceItems}</ul>`;
  }

  function renderFacilityMap(topology, facilities) {
    const svg = d3.select("#facility-map");
    svg.selectAll("*").remove();
    const tooltip = document.querySelector("#facility-tooltip");
    const projection = d3.geoAlbersUsa().scale(1300).translate([487.5, 305]);
    const path = d3.geoPath(projection);
    const counties = topojson.feature(topology, topology.objects.counties).features;
    const stateMesh = topojson.mesh(topology, topology.objects.states, (a, b) => a !== b);
    const root = svg.append("g");
    root.selectAll("path.county").data(counties).join("path").attr("class", "county").attr("d", path);
    root.append("path").datum(stateMesh).attr("class", "state-border").attr("d", path);

    const projected = facilities.map((row) => ({ row, point: projection([row.longitude, row.latitude]) })).filter((item) => item.point);
    const circles = root.append("g").selectAll("circle.facility").data(projected, (item) => item.row.id).join("circle")
      .attr("class", "facility")
      .attr("cx", (item) => item.point[0])
      .attr("cy", (item) => item.point[1])
      .attr("r", (item) => facilityRadius(item.row))
      .attr("fill", (item) => item.row.community_pushback.toLowerCase() === "yes" ? "#f07425" : "#2b6f92")
      .attr("fill-opacity", .82)
      .attr("stroke", (item) => item.row.community_pushback.toLowerCase() === "yes" ? "#7a0019" : "#ffffff")
      .attr("stroke-width", 1.1)
      .attr("stroke-dasharray", (item) => item.row.location_confidence.toLowerCase() === "high" ? null : "3,2")
      .attr("tabindex", 0)
      .attr("role", "button")
      .attr("aria-label", (item) => `${item.row.facility_name}, ${item.row.state}`)
      .on("mouseenter focus", (event, item) => {
        tooltip.hidden = false;
        tooltip.innerHTML = `<strong>${escapeHtml(item.row.facility_name)}</strong><br>${escapeHtml(item.row.city)}, ${escapeHtml(item.row.state)}<br>${escapeHtml(item.row.size_class || "Size not reported")}`;
        const box = document.querySelector("#facility-map").getBoundingClientRect();
        const x = event.clientX ? event.clientX - box.left : item.point[0] * box.width / 975;
        const y = event.clientY ? event.clientY - box.top : item.point[1] * box.height / 610;
        tooltip.style.left = `${Math.min(x + 12, box.width - 260)}px`;
        tooltip.style.top = `${Math.max(8, y - 28)}px`;
      })
      .on("mouseleave blur", () => { tooltip.hidden = true; })
      .on("click keydown", (event, item) => {
        if (event.type === "keydown" && !["Enter", " "].includes(event.key)) return;
        event.preventDefault();
        circles.classed("selected", (candidate) => candidate.row.id === item.row.id);
        showFacilityDetail(item.row);
      });

    const zoom = d3.zoom().scaleExtent([1, 10]).on("zoom", (event) => root.attr("transform", event.transform));
    svg.call(zoom);
    document.querySelector("#facility-zoom-in").addEventListener("click", () => svg.transition().call(zoom.scaleBy, 1.6));
    document.querySelector("#facility-zoom-out").addEventListener("click", () => svg.transition().call(zoom.scaleBy, .625));
    document.querySelector("#facility-zoom-reset").addEventListener("click", () => svg.transition().call(zoom.transform, d3.zoomIdentity));

    const search = document.querySelector("#facility-search");
    const state = document.querySelector("#facility-state");
    const results = document.querySelector("#facility-results");
    const matches = () => {
      const term = search.value.trim().toLowerCase();
      const stateValue = state.value;
      return projected.filter(({ row }) => {
        const haystack = [row.facility_name, row.city, row.county, row.state, row.operator].join(" ").toLowerCase();
        return (!term || haystack.includes(term)) && (!stateValue || row.state === stateValue);
      });
    };
    const applyFilters = () => {
      const active = matches();
      const activeIds = new Set(active.map((item) => item.row.id));
      const filtering = Boolean(search.value.trim() || state.value);
      circles.classed("dimmed", (item) => filtering && !activeIds.has(item.row.id));
      if (!filtering) {
        results.hidden = true;
        results.innerHTML = "";
        return;
      }
      results.hidden = false;
      results.innerHTML = `<h3>${formatNumber(active.length)} matching ${active.length === 1 ? "facility" : "facilities"}</h3><ul>${active.slice(0, 60).map((item) => `<li><button type="button" data-facility-id="${escapeHtml(item.row.id)}">${escapeHtml(item.row.facility_name)} — ${escapeHtml(item.row.state)}</button></li>`).join("")}</ul>${active.length > 60 ? `<p>Showing the first 60 results.</p>` : ""}`;
      results.querySelectorAll("[data-facility-id]").forEach((button) => button.addEventListener("click", () => {
        const item = projected.find((candidate) => candidate.row.id === button.dataset.facilityId);
        if (item) {
          circles.classed("selected", (candidate) => candidate.row.id === item.row.id);
          showFacilityDetail(item.row);
        }
      }));
    };
    search.addEventListener("input", applyFilters);
    search.addEventListener("keydown", (event) => { if (event.key === "Enter") applyFilters(); });
    state.addEventListener("change", applyFilters);
    document.querySelector("#facility-clear").addEventListener("click", () => { search.value = ""; state.value = ""; applyFilters(); });
  }

  function populatePolicySummary(policies, summaries) {
    document.querySelector("#policy-count").textContent = formatNumber(policies.length);
    document.querySelector("#policy-counties").textContent = formatNumber(new Set(policies.flatMap((row) => row.county_fips)).size);
    document.querySelector("#policy-states").textContent = formatNumber(new Set(policies.map((row) => row.state)).size);
    document.querySelector("#policy-state-table tbody").innerHTML = summaries
      .slice()
      .sort((a, b) => d3.descending(+a.policies, +b.policies) || d3.ascending(a.state, b.state))
      .map((row) => `<tr><td>${escapeHtml(row.state)}</td><td>${formatNumber(row.policies)}</td><td>${formatNumber(row.moratoria)}</td><td>${formatNumber(row.bans)}</td><td>${formatNumber(row.zoning_and_siting)}</td><td>${formatNumber(row.other_local_actions)}</td><td>${escapeHtml(row.mix)}</td></tr>`)
      .join("");
  }

  function showPolicyDetails(fips, countyName, policies) {
    const detail = document.querySelector("#policy-detail");
    const rows = policies.filter((row) => row.county_fips.includes(fips));
    detail.innerHTML = `
      <div class="panel-kicker">County details</div>
      <h3>${escapeHtml(countyName)}</h3>
      <p>${formatNumber(rows.length)} ${rows.length === 1 ? "local action" : "local actions"} visible with the current filters.</p>
      ${rows.map((row) => `<article class="policy-record"><p><strong>${escapeHtml(row.name)}</strong></p><dl class="detail-list"><div><dt>Place</dt><dd>${escapeHtml(row.locality)}</dd></div><div><dt>Type</dt><dd>${escapeHtml(row.policy_type)}</dd></div><div><dt>Passed</dt><dd>${formatDate(row.action_date)}</dd></div><div><dt>Status</dt><dd>${escapeHtml(row.expired ? "Expired moratorium" : row.status)}</dd></div></dl><p>${escapeHtml(row.key_mechanism)}</p>${row.source_url ? `<p><a href="${escapeHtml(row.source_url)}" target="_blank" rel="noopener">Open source</a></p>` : "<p>Source link unavailable in export.</p>"}</article>`).join("")}`;
  }

  function renderPolicyMap(topology, allPolicies) {
    const svg = d3.select("#policy-map");
    svg.selectAll("*").remove();
    const tooltip = document.querySelector("#policy-tooltip");
    const counties = topojson.feature(topology, topology.objects.counties).features;
    const stateMesh = topojson.mesh(topology, topology.objects.states, (a, b) => a !== b);
    const projection = d3.geoAlbersUsa().scale(1300).translate([487.5, 305]);
    const path = d3.geoPath(projection);
    const root = svg.append("g");
    let filteredPolicies = allPolicies;
    const datedMonths = [...new Set(allPolicies.filter((row) => row.action_date).map((row) => row.action_date.slice(0, 7)))].sort();
    const timelineRange = document.querySelector("#timeline-range");
    const timelineLabel = document.querySelector("#timeline-label");
    const timelinePlay = document.querySelector("#timeline-play");
    let playTimer = null;

    timelineRange.max = String(Math.max(0, datedMonths.length - 1));
    timelineRange.value = timelineRange.max;
    document.querySelector("#timeline-start").textContent = datedMonths.length ? formatDate(`${datedMonths[0]}-01`).replace(/ 1,/, "") : "—";
    document.querySelector("#timeline-end").textContent = datedMonths.length ? formatDate(`${datedMonths.at(-1)}-01`).replace(/ 1,/, "") : "—";

    const countyPaths = root.selectAll("path.policy-county").data(counties, (feature) => String(feature.id).padStart(5, "0")).join("path")
      .attr("class", "policy-county")
      .attr("d", path)
      .attr("tabindex", 0)
      .attr("role", "button");
    root.append("path").datum(stateMesh).attr("class", "state-border").attr("d", path);

    function countySummary(fips) {
      const rows = filteredPolicies.filter((row) => row.county_fips.includes(fips));
      const strongest = POLICY_PRIORITY.find((type) => rows.some((row) => row.policy_type === type));
      const expiredOnly = strongest === "Moratorium" && rows.filter((row) => row.policy_type === "Moratorium").every((row) => row.expired);
      return { rows, strongest, expiredOnly };
    }

    function update() {
      const activeTypes = new Set([...document.querySelectorAll('input[name="policy-type"]:checked')].map((input) => input.value));
      const hideExpired = document.querySelector("#hide-expired").checked;
      const selectedIndex = +timelineRange.value;
      const selectedMonth = datedMonths[selectedIndex];
      const atLatest = selectedIndex === datedMonths.length - 1;
      timelineLabel.textContent = selectedMonth ? formatDate(`${selectedMonth}-01`).replace(/ 1,/, "") : "the latest month";
      timelineRange.setAttribute("aria-valuetext", timelineLabel.textContent);
      filteredPolicies = allPolicies.filter((row) => {
        const visibleByDate = row.action_date ? row.action_date.slice(0, 7) <= selectedMonth : atLatest;
        return visibleByDate && activeTypes.has(row.policy_type) && !(hideExpired && row.policy_type === "Moratorium" && row.expired);
      });
      countyPaths
        .attr("fill", (feature) => {
          const fips = String(feature.id).padStart(5, "0");
          const summary = countySummary(fips);
          if (!summary.strongest) return cssVar("--surface");
          return summary.expiredOnly ? COLORS["Expired moratorium"] : COLORS[summary.strongest];
        })
        .attr("aria-label", (feature) => {
          const fips = String(feature.id).padStart(5, "0");
          const summary = countySummary(fips);
          return `${feature.properties.name} County, ${summary.rows.length} visible local actions`;
        });
      const countySet = new Set(filteredPolicies.flatMap((row) => row.county_fips));
      document.querySelector("#policy-count").textContent = formatNumber(filteredPolicies.length);
      document.querySelector("#policy-counties").textContent = formatNumber(countySet.size);
      document.querySelector("#policy-states").textContent = formatNumber(new Set(filteredPolicies.map((row) => row.state)).size);
    }

    countyPaths
      .on("mouseenter focus", (event, feature) => {
        const fips = String(feature.id).padStart(5, "0");
        const summary = countySummary(fips);
        if (!summary.rows.length) return;
        tooltip.hidden = false;
        tooltip.innerHTML = `<strong>${escapeHtml(feature.properties.name)} County</strong><br>${formatNumber(summary.rows.length)} visible ${summary.rows.length === 1 ? "action" : "actions"}`;
        const box = document.querySelector("#policy-map").getBoundingClientRect();
        const x = event.clientX ? event.clientX - box.left : 20;
        const y = event.clientY ? event.clientY - box.top : 20;
        tooltip.style.left = `${Math.min(x + 12, box.width - 260)}px`;
        tooltip.style.top = `${Math.max(8, y - 28)}px`;
      })
      .on("mouseleave blur", () => { tooltip.hidden = true; })
      .on("click keydown", function(event, feature) {
        if (event.type === "keydown" && !["Enter", " "].includes(event.key)) return;
        const fips = String(feature.id).padStart(5, "0");
        if (!countySummary(fips).rows.length) return;
        event.preventDefault();
        countyPaths.classed("selected", (candidate) => String(candidate.id).padStart(5, "0") === fips);
        showPolicyDetails(fips, `${feature.properties.name} County`, filteredPolicies);
      });

    document.querySelectorAll('input[name="policy-type"], #hide-expired').forEach((input) => input.addEventListener("change", update));
    timelineRange.addEventListener("input", update);
    timelinePlay.addEventListener("click", () => {
      if (playTimer) {
        clearInterval(playTimer);
        playTimer = null;
        timelinePlay.textContent = "Play timeline";
        timelinePlay.setAttribute("aria-pressed", "false");
        return;
      }
      if (+timelineRange.value >= +timelineRange.max) timelineRange.value = "0";
      timelinePlay.textContent = "Pause timeline";
      timelinePlay.setAttribute("aria-pressed", "true");
      update();
      playTimer = setInterval(() => {
        if (+timelineRange.value >= +timelineRange.max) {
          clearInterval(playTimer);
          playTimer = null;
          timelinePlay.textContent = "Play timeline";
          timelinePlay.setAttribute("aria-pressed", "false");
          return;
        }
        timelineRange.value = String(+timelineRange.value + 1);
        update();
      }, 650);
    });
    document.querySelector("#policy-reset").addEventListener("click", () => {
      document.querySelectorAll('input[name="policy-type"]').forEach((input) => { input.checked = true; });
      document.querySelector("#hide-expired").checked = false;
      timelineRange.value = timelineRange.max;
      update();
    });
    document.querySelectorAll("[data-policy-legend]").forEach((button) => button.addEventListener("click", () => {
      const type = button.dataset.policyLegend;
      const checkboxes = [...document.querySelectorAll('input[name="policy-type"]')];
      checkboxes.forEach((checkbox) => { checkbox.checked = checkbox.value === type; });
      update();
    }));
    update();
  }

  function renderLineChart(rows) {
    const container = d3.select("#line-chart");
    container.selectAll("*").remove();
    if (DATAWRAPPER_URL) {
      container.append("iframe").attr("title", "Local actions passed per year").attr("src", DATAWRAPPER_URL).attr("loading", "lazy");
      document.querySelector("#datawrapper-link").href = DATAWRAPPER_URL;
      document.querySelector("#datawrapper-link").textContent = "Open live chart";
      return;
    }
    const width = 760, height = 420, margin = { top: 34, right: 120, bottom: 52, left: 52 };
    const svg = container.append("svg").attr("viewBox", `0 0 ${width} ${height}`).attr("role", "img").attr("aria-label", "Line chart of local actions passed per year by type");
    const series = ["Total", "Moratorium", "Zoning & siting", "Ban", "Other local action"];
    const color = d3.scaleOrdinal().domain(series).range([cssVar("--ink"), COLORS.Moratorium, COLORS["Zoning & siting"], COLORS.Ban, COLORS["Other local action"]]);
    const x = d3.scalePoint().domain(rows.map((row) => +row.Year)).range([margin.left, width - margin.right]);
    const y = d3.scaleLinear().domain([0, d3.max(rows, (row) => d3.max(series, (key) => +row[key]))]).nice().range([height - margin.bottom, margin.top]);
    svg.append("g").attr("transform", `translate(0,${height - margin.bottom})`).call(d3.axisBottom(x).tickFormat(d3.format("d"))).call((g) => g.selectAll("text").attr("fill", cssVar("--muted"))).call((g) => g.select(".domain").attr("stroke", cssVar("--line-strong")));
    svg.append("g").attr("transform", `translate(${margin.left},0)`).call(d3.axisLeft(y).ticks(5)).call((g) => g.selectAll("text").attr("fill", cssVar("--muted"))).call((g) => g.select(".domain").remove()).call((g) => g.selectAll(".tick line").attr("x2", width - margin.left - margin.right).attr("stroke", cssVar("--line")));
    const line = d3.line().x((row) => x(+row.Year)).y((row) => y(+row.value));
    series.forEach((key, seriesIndex) => {
      const values = rows.map((row) => ({ Year: +row.Year, value: +row[key] }));
      svg.append("path").datum(values).attr("fill", "none").attr("stroke", color(key)).attr("stroke-width", key === "Total" ? 3.5 : 2.2).attr("d", line);
      svg.selectAll(`circle.line-series-${seriesIndex}`).data(values).join("circle").attr("class", `line-series-${seriesIndex}`).attr("cx", (row) => x(row.Year)).attr("cy", (row) => y(row.value)).attr("r", 3.4).attr("fill", color(key)).append("title").text((row) => `${key}, ${row.Year}: ${row.value}`);
      const last = values.at(-1);
      svg.append("text").attr("x", x(last.Year) + 8).attr("y", y(last.value) + 4).attr("fill", color(key)).attr("font-size", 12).attr("font-weight", 700).text(key);
    });
  }

  function renderTreemap(rows) {
    const container = d3.select("#treemap-chart");
    container.selectAll("*").remove();
    if (FLOURISH_URL) {
      container.append("iframe").attr("title", "Local actions by state and type").attr("src", FLOURISH_URL).attr("loading", "lazy");
      document.querySelector("#flourish-link").href = FLOURISH_URL;
      document.querySelector("#flourish-link").textContent = "Open live chart";
      return;
    }
    const width = 760, height = 430;
    const nested = d3.groups(rows, (row) => row.State).map(([state, values]) => ({ name: state, children: values.map((row) => ({ name: row.Type, value: +row.Count })) }));
    const root = d3.hierarchy({ name: "United States", children: nested }).sum((row) => row.value || 0).sort((a, b) => b.value - a.value);
    d3.treemap().size([width, height]).paddingOuter(2).paddingTop(18).paddingInner(2).round(true)(root);
    const svg = container.append("svg").attr("viewBox", `0 0 ${width} ${height}`).attr("role", "img").attr("aria-label", "Treemap of local actions by state and policy type");
    const states = svg.selectAll("g.state").data(root.children).join("g").attr("class", "state").attr("transform", (node) => `translate(${node.x0},${node.y0})`);
    states.append("rect").attr("width", (node) => node.x1 - node.x0).attr("height", (node) => node.y1 - node.y0).attr("fill", "none").attr("stroke", cssVar("--line-strong"));
    states.append("text").attr("x", 5).attr("y", 13).attr("font-size", 10).attr("font-weight", 800).attr("fill", cssVar("--ink")).text((node) => `${node.data.name} ${node.value}`);
    states.selectAll("rect.leaf").data((node) => node.children).join("rect").attr("class", "leaf")
      .attr("x", (node) => node.x0 - node.parent.x0).attr("y", (node) => node.y0 - node.parent.y0)
      .attr("width", (node) => Math.max(0, node.x1 - node.x0)).attr("height", (node) => Math.max(0, node.y1 - node.y0))
      .attr("fill", (node) => COLORS[node.data.name]).attr("fill-opacity", .86)
      .append("title").text((node) => `${node.parent.data.name}, ${node.data.name}: ${node.value}`);
    states.selectAll("text.leaf-label").data((node) => node.children.filter((child) => child.x1 - child.x0 > 54 && child.y1 - child.y0 > 30)).join("text")
      .attr("class", "leaf-label").attr("x", (node) => node.x0 - node.parent.x0 + 4).attr("y", (node) => node.y0 - node.parent.y0 + 13)
      .attr("font-size", 9).attr("font-weight", 700).attr("fill", "#ffffff").text((node) => `${node.data.name} ${node.value}`);
  }

  function renderValidationCards(report) {
    const items = [
      [report.fractracker.operating_records_mapped, "operating facilities mapped"],
      [report.policy_database.selected_passed_or_enacted_local_records, "passed or enacted local actions"],
      [report.fractracker.exact_duplicate_rows + report.policy_database.exact_duplicate_rows, "exact duplicate rows"],
      [report.policy_database.documented_location_corrections, "documented location corrections"],
      [report.fractracker.operating_missing_mw, "operating records missing MW"],
      [report.policy_database.selected_missing_action_date, "selected policy missing an action date"],
      [report.policy_database.selected_missing_source_url, "selected policies missing source links"],
      [report.policy_database.county_unmatched_after_corrections, "unmatched policy locations after corrections"],
    ];
    document.querySelector("#validation-cards").innerHTML = items.map(([value, label]) => `<div class="validation-card"><strong>${formatNumber(value)}</strong><span>${escapeHtml(label)}</span></div>`).join("");
  }

  async function initialize() {
    initializeTheme();
    window.addEventListener("hashchange", showRoute);
    showRoute();
    try {
      const [topology, facilities, operatingSummary, policies, policySummary, lineRows, treemapRows, report, meta] = await Promise.all([
        d3.json("assets/counties-10m.json"),
        d3.json("data/operating_facilities.json"),
        d3.csv("data/operating_state_summary.csv", d3.autoType),
        d3.json("data/local_policies.json"),
        d3.csv("data/policy_state_summary.csv", d3.autoType),
        d3.csv("data/datawrapper_local_actions_by_year.csv", d3.autoType),
        d3.csv("data/flourish_local_actions_treemap.csv", d3.autoType),
        d3.json("data/validation_report.json"),
        d3.json("data/data_meta.json"),
      ]);
      Object.assign(appState, { lineRows, treemapRows });
      populateMeta(meta);
      populateOperatingSummary(facilities, operatingSummary);
      renderFacilityMap(topology, facilities);
      populatePolicySummary(policies, policySummary);
      renderPolicyMap(topology, policies);
      renderLineChart(lineRows);
      renderTreemap(treemapRows);
      renderValidationCards(report);
    } catch (error) {
      console.error(error);
      document.querySelector("main").insertAdjacentHTML("afterbegin", `<div class="result-panel" role="alert"><strong>The atlas data could not load.</strong> ${escapeHtml(error.message)}</div>`);
    }
  }

  initialize();
})();
