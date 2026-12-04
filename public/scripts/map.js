const PRIMARY_STYLE = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";

// Plain OpenStreetMap raster tiles, used if the vector basemap style can't be fetched.
const FALLBACK_STYLE = {
    version: 8,
    sources: {
        osm: {
            type: "raster",
            tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
            tileSize: 256,
            maxzoom: 19,
            attribution: "&copy; OpenStreetMap contributors"
        }
    },
    layers: [{ id: "osm", type: "raster", source: "osm" }]
};

const map = new maplibregl.Map({
    container: "map",
    style: PRIMARY_STYLE,
    center: [-118.25, 34.05],
    zoom: 12
});
map.addControl(new maplibregl.NavigationControl());

let usingFallbackStyle = false;
map.on("error", (e) => {
    console.error("Map error:", e?.error || e);
    // If the basemap style itself never loaded, swap to the fallback so the map still renders.
    if (!usingFallbackStyle && !map.isStyleLoaded() && !map.loaded()) {
        usingFallbackStyle = true;
        console.warn("Basemap style failed to load, switching to OpenStreetMap tiles.");
        map.setStyle(FALLBACK_STYLE);
    }
});

async function loadSourcesList() {
    const res = await fetch("/api/sources");
    if (!res.ok) throw new Error(`Failed to load /api/sources (${res.status})`);
    const sources = await res.json();
    return sources?.sources || sources;
}
function escapeHTML(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));
}

function buildPopupHTML(props, sourceId, sourceColor) {
    const isStation = props.form_factor === "station";
    const form = props.form_factor ? String(props.form_factor).replace(/_/g, " ") : "vehicle";
    const propulsion = props.propulsion_type ? String(props.propulsion_type).replace(/_/g, " ") : "";
    const meta = propulsion ? `${form} · ${propulsion}` : form;

    const gaugeSection = props.gauge_pct != null
        ? `<div class="popup-range">
             <div class="range-bar">
               <div class="range-track"><div class="range-fill" style="width:${props.gauge_pct}%;background:${props.gauge_color || "#8CA0B3"}"></div></div>
               <span class="range-label">${escapeHTML(props.gauge_label ?? "?")}</span>
             </div>
           </div>`
        : `<div class="popup-range"><span class="range-label">${isStation ? "No availability data" : "Range unknown"}</span></div>`;

    const flags = isStation
        ? [props.disabled ? '<span class="flag flag-warn">Not renting</span>' : '<span class="flag flag-ok">Renting</span>'].join("")
        : [
            props.reserved ? '<span class="flag flag-warn">Reserved</span>' : "",
            props.disabled ? '<span class="flag flag-warn">Disabled</span>' : "",
            (!props.reserved && !props.disabled) ? '<span class="flag flag-ok">Available</span>' : ""
          ].join("");

    return `
    <div class="popup-card">
        <div class="popup-head">
            <span class="popup-swatch" style="background:${sourceColor || "#8CA0B3"}"></span>
            <span class="popup-source">${escapeHTML(props.source ?? sourceId)}</span>
        </div>
        <div class="popup-body">
            <div class="popup-id">${escapeHTML(props.bike_id ?? "Unknown ID")}</div>
            <div class="popup-meta">${escapeHTML(meta)}</div>
            ${gaugeSection}
            <div class="popup-flags">${flags}</div>
        </div>
    </div>`;
}

function addBikeSourceAndLayer(source) {
    const sourceId = source.id;               // "veo", "bird", etc.
    const mapSourceId = `bikes-${sourceId}`;  // MapLibre source name
    const layerId = `bikes-layer-${sourceId}`;

    if (!sourceId) return;

    if (map.getSource(mapSourceId) || map.getLayer(layerId)) return;

    map.addSource(mapSourceId, {
        type: "geojson",
        data: `/api/bikes/${sourceId}`
    });

    map.addLayer({
        id: layerId,
        type: "circle",
        source: mapSourceId,
        paint: {
            "circle-radius": 5,
            "circle-color": source.color,
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 2
        }
    });

    map.on("click", layerId, (e) => {
        const props = e.features?.[0]?.properties || {};
        new maplibregl.Popup()
            .setLngLat(e.lngLat)
            .setHTML(buildPopupHTML(props, sourceId, source.color))
            .addTo(map);
    });

    map.on("mouseenter", layerId, () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", layerId, () => (map.getCanvas().style.cursor = ""));
}

function renderLegend(list) {
    const grid = document.getElementById("legend-grid");
    if (!grid) return;
    grid.innerHTML = list.map(source => `
        <div class="legend-cell">
            <span class="legend-swatch" style="background:${source.color || "#8CA0B3"}"></span>
            <span class="legend-name">${source.name || source.id}</span>
            <span class="legend-status">GBFS</span>
        </div>
    `).join("");
}

map.on("load", async () => {
    let sources;
    try {
        sources = await loadSourcesList();
    } catch (err) {
        console.error(err);
        return;
    }
    console.log("Loaded sources:", sources);

    // ✅ Works for your object-shaped sources.json
    const list = Array.isArray(sources) ? sources : Object.values(sources);

    renderLegend(list);

    for (const source of list) {
        addBikeSourceAndLayer(source);
    }
});
