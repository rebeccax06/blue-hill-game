const xmlEntities = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeLabel(value) {
  return String(value).replace(
    /[&<>"']/g,
    (character) => xmlEntities[character],
  );
}

// Sections run south to north. Each boundary sits one step higher on the schematic.
function boundaryPoint(index) {
  return {
    x: 82 + index * 0.8 + Math.sin(index * 0.38) * 17,
    y: 610 - index * 27,
  };
}

function renderSection(section, index, isSelected) {
  const start = boundaryPoint(index);
  const end = boundaryPoint(index + 1);
  const path = `M${start.x},${start.y}L${end.x},${end.y}`;
  const centerX = (start.x + end.x) / 2;
  const centerY = (start.y + end.y) / 2;
  const title = escapeLabel(section.title);

  return `<g data-map-section="${index}"
      tabindex="0"
      role="button"
      aria-label="Section ${section.number}: ${title}"
      aria-pressed="${isSelected}"
      class="map-section${isSelected ? " is-selected" : ""}">
    <title>${title}</title>
    <path d="${path}" class="map-section-hit"/>
    <path d="${path}" class="map-section-line"/>
    <circle cx="${centerX}" cy="${centerY}" r="9" class="map-section-dot"/>
    <text x="${centerX}" y="${centerY + 3}" text-anchor="middle" class="map-section-number">${section.number}</text>
  </g>`;
}

function renderBoundary(name, index) {
  const { x, y } = boundaryPoint(index);
  return `<path d="M${x - 18},${y}H${x + 25}" stroke="#b6c0ad" stroke-width="1"/>
    <text x="${x + 31}" y="${y + 3}" class="map-street-label">${escapeLabel(name)}</text>`;
}

export function corridorMap(sections, selectedIndex) {
  const sectionMarkers = sections.map((section, index) =>
    renderSection(section, index, index === selectedIndex),
  );

  // The source slides name each section "start to end". Adjacent sections share a boundary.
  const streetPairs = sections.map((section) => section.title.split(/ to /i));
  const boundaryNames = streetPairs.map(([startStreet]) => startStreet);
  const [, lastStreet] = streetPairs.at(-1);
  boundaryNames.push(lastStreet);

  return `<svg class="corridor-map-svg" viewBox="0 0 320 665" role="group"
      aria-label="Select a Blue Hill Avenue section. Schematic corridor map, north at top.">
    <rect width="320" height="665" rx="12" fill="#e9eddf"/>

    <path d="M15 165 Q55 138 62 225 L57 302 Q20 333 14 280Z" fill="#d4dfc4"/>
    <text x="15" y="231" class="map-park-label">FRANKLIN</text>
    <text x="15" y="243" class="map-park-label">PARK</text>

    <path d="M125 347 Q164 330 158 382 L132 409Z" fill="#d4dfc4"/>
    <text x="168" y="369" class="map-park-label">HARAMBEE</text>
    <text x="168" y="381" class="map-park-label">PARK</text>
    <text x="272" y="39" class="map-north">N ↑</text>

    ${sectionMarkers.join("\n    ")}
    ${boundaryNames.map(renderBoundary).join("\n    ")}

    <text x="18" y="24" class="map-end-label">GROVE HALL</text>
    <text x="18" y="646" class="map-end-label">MATTAPAN SQUARE</text>
  </svg>`;
}
