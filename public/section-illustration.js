import { escapeHtml } from "./escape-html.js";
import { northArrow } from "./north-arrow.js";
// Lane counts and west-side cycling treatments interpreted from slides 1–20.
// Transitional/rush-hour lane arrangements are explained in the original notes.
const layouts = [
  [2, 2, "none"],
  [2, 2, "none"],
  [2, 2, "bike"],
  [2, 1, "bike"],
  [1, 1, "bike"],
  [2, 1, "bike"],
  [2, 2, "bike"],
  [1, 1, "bike"],
  [1, 1, "bike"],
  [1, 1, "bike"],
  [2, 2, "bike"],
  [2, 2, "bike"],
  [2, 2, "bike"],
  [2, 2, "shared"],
  [2, 2, "shared"],
  [2, 2, "park"],
  [3, 2, "shared"],
  [1, 2, "none"],
  [1, 1, "none"],
  [2, 2, "none"],
];
export function sectionIllustrationProfile(section) {
  const row = layouts[section.number - 1];
  if (!row) throw Error("Unknown section");
  const [northbound, southbound, cycling] = row;
  const parking = section.topics.find((t) => t.label === "Parking")?.text || "";
  return {
    northbound,
    southbound,
    cycling,
    westParking: true,
    eastParking: section.number !== 11,
    hasAdded: /increase|new parking spaces|spaces.*added|spaces.*created/i.test(
      parking,
    ),
    hasRemoved: /decrease|remov/i.test(parking),
    carriageway: section.number === 12,
    median: [8, 9, 12, 13, 19].includes(section.number),
    park: [10, 11, 13, 14, 15, 16, 17].includes(section.number),
    station: [1, 2, 3, 4, 5, 6, 7, 10, 12, 13, 15, 16, 18, 19].includes(
      section.number,
    ),
    parkingNote: parking,
    trafficNote: section.topics[0].text,
  };
}

const projectPoint = (x, y, z = 0) => [
  450 + x * 4.4 + (y + 72.5) * 2,
  345 + (y + 72.5) * 0.9 - x * 1.15 - z,
];
const polygon = (points, fill, extra = "") =>
  `<polygon points="${points.map((p) => projectPoint(...p).join(",")).join(" ")}" fill="${fill}" ${extra}/>`;
const line = (points, color, width = 1, extra = "") =>
  `<polyline points="${points.map((p) => projectPoint(...p).join(",")).join(" ")}" stroke="${color}" stroke-width="${width}" fill="none" ${extra}/>`;
const box = (x, y, w, d, h, color, roof = "#e9dfca") =>
  polygon(
    [
      [x, y],
      [x + w, y],
      [x + w, y + d],
      [x, y + d],
    ],
    "#344a39",
    'opacity=".12"',
  ) +
  polygon(
    [
      [x, y],
      [x, y + d],
      [x, y + d, h],
      [x, y, h],
    ],
    color,
  ) +
  polygon(
    [
      [x, y + d],
      [x + w, y + d],
      [x + w, y + d, h],
      [x, y + d, h],
    ],
    "#b9ab91",
  ) +
  polygon(
    [
      [x, y, h],
      [x + w, y, h],
      [x + w, y + d, h],
      [x, y + d, h],
    ],
    roof,
  );
const text = (x, y, value, size = 10, color = "#f5f2e4") => {
  const p = projectPoint(x, y, 0.5);
  return `<text transform="matrix(4.4 -1.15 2 .9 ${p.join(" ")})" fill="${color}" font-family="sans-serif" font-weight="700" text-anchor="middle" font-size="${size / 4}">${escapeHtml(value)}</text>`;
};
const tree = (x, y) => {
  const [px, py] = projectPoint(x, y);
  return `<ellipse cx="${px + 5}" cy="${py + 2}" rx="13" ry="5" fill="#526f49" opacity=".13"/>
    <path d="M${px} ${py}v-24" stroke="#8b7757" stroke-width="3"/>
    <circle cx="${px}" cy="${py - 32}" r="13" fill="#668c66"/>
    <circle cx="${px - 4}" cy="${py - 36}" r="9" fill="#8aa77c"/>`;
};
const car = (cx, y, color = "#dee2d8") =>
  box(cx - 2.2, y, 4.4, 14, 5, color, color) +
  polygon(
    [
      [cx - 1.8, y + 3, 5.1],
      [cx + 1.8, y + 3, 5.1],
      [cx + 1.8, y + 5, 5.1],
      [cx - 1.8, y + 5, 5.1],
    ],
    "#3f5b5d",
  ) +
  polygon(
    [
      [cx - 1.8, y + 10, 5.1],
      [cx + 1.8, y + 10, 5.1],
      [cx + 1.8, y + 12, 5.1],
      [cx - 1.8, y + 12, 5.1],
    ],
    "#3f5b5d",
  );
const bus = (cx, y) => {
  let result = box(cx - 3.4, y, 6.8, 33, 13, "#eee8d2", "#f7f4e7");
  result += polygon(
    [
      [cx - 3.5, y + 1, 5],
      [cx - 3.5, y + 31, 5],
      [cx - 3.5, y + 31, 10],
      [cx - 3.5, y + 1, 10],
    ],
    "#486669",
  );
  for (let t = 3; t < 30; t += 4)
    result += line(
      [
        [cx - 3.55, y + t, 5],
        [cx - 3.55, y + t, 10],
      ],
      "#eee7d4",
      1.2,
    );
  result += polygon(
    [
      [cx - 3.3, y + 33, 5],
      [cx + 3.3, y + 33, 5],
      [cx + 3.3, y + 33, 10],
      [cx - 3.3, y + 33, 10],
    ],
    "#486669",
  );
  result += polygon(
    [
      [cx - 2, y + 9, 13.1],
      [cx + 2, y + 9, 13.1],
      [cx + 2, y + 19, 13.1],
      [cx - 2, y + 19, 13.1],
    ],
    "#c5ccbc",
  );
  return result;
};

function lanesForProfile(profile) {
  const definitions = [
    ["Walk", 9, "context"],
    ...(profile.cycling === "bike" || profile.cycling === "shared"
      ? [["Bike", 6, "green"]]
      : []),
    ["Curb", 7, "blue"],
    ...Array.from({ length: profile.southbound }, () => [
      "Traffic",
      7,
      "context",
    ]),
    ["Bus", 9, "bus"],
    ["Median", profile.median ? 5 : 2, "green"],
    ["Bus", 9, "bus"],
    ...Array.from({ length: profile.northbound }, () => [
      "Traffic",
      7,
      "context",
    ]),
    ...(profile.eastParking ? [["Curb", 7, "blue"]] : []),
    ["Walk", 9, "context"],
  ];
  const total = definitions.reduce((sum, [, width]) => sum + width, 0);
  const lanes = [];
  let edge = -48;
  for (const [label, width, feature] of definitions) {
    const w = (width / total) * 96;
    lanes.push({ label, start: edge, width: w, center: edge + w / 2, feature });
    edge += w;
  }
  return lanes;
}

export function sectionIllustration(section, highlight = "all") {
  const profile = sectionIllustrationProfile(section);
  const lanes = lanesForProfile(profile);
  const group = (feature, art) => {
    const visible =
      highlight === "all" ||
      highlight === feature ||
      (highlight === "yellow" && feature === "platforms");
    return `<g data-illustrated-feature="${feature}" opacity="${visible ? 1 : 0.16}">${art}</g>`;
  };
  const lanesNamed = (label) => lanes.filter((lane) => lane.label === label);
  const colors = {
    Walk: "#dfd2b9",
    Bike: "#78a890",
    Curb: "#b4bec5",
    Traffic: "#737e7b",
    Bus: "#b8755f",
    Median: profile.median ? "#a2b48f" : "#ded9c6",
  };
  const objects = [];
  const place = (x, y, feature, art) =>
    objects.push({ depth: projectPoint(x, y)[1], art: group(feature, art) });
  let ground = polygon(
    [
      [-84, -180],
      [84, -180],
      [84, 35],
      [-84, 35],
    ],
    "#d9e0ce",
  );
  for (const side of [-1, 1])
    for (let i = 0; i < 4; i++) {
      const x = side < 0 ? -78 : 57,
        y = -174 + i * 51;
      if (profile.park && side < 0) {
        ground += polygon(
          [
            [x, y],
            [x + 23, y],
            [x + 23, y + 43],
            [x, y + 43],
          ],
          "#c1d0af",
        );
        place(x + 10, y + 20, "green", tree(x + 10, y + 20));
        continue;
      }
      let building = box(x, y, 21, 38, 30 + (i % 2) * 10, "#cab99e");
      for (let j = 0; j < 3; j++)
        building += polygon(
          [
            [x + 3 + j * 6, y + 38, 11],
            [x + 5 + j * 6, y + 38, 11],
            [x + 5 + j * 6, y + 38, 19],
            [x + 3 + j * 6, y + 38, 19],
          ],
          "#7b8d82",
        );
      ground += building;
    }
  let parts = group("context", ground);
  for (const lane of lanes) {
    let surface = polygon(
      [
        [lane.start, -180],
        [lane.start + lane.width, -180],
        [lane.start + lane.width, 35],
        [lane.start, 35],
      ],
      colors[lane.label],
    );
    surface += line(
      [
        [lane.start, -180],
        [lane.start, 35],
      ],
      "#f4f0e4",
      0.7,
    );
    if (lane.label === "Traffic")
      for (let y = -168; y < 30; y += 27)
        surface += line(
          [
            [lane.center, y],
            [lane.center, y + 11],
          ],
          "#e4e1d2",
          1.2,
        );
    if (lane.label === "Bus")
      for (const y of [-160, 12]) surface += text(lane.center, y, "BUS", 12);
    if (lane.label === "Bike")
      for (const y of [-145, -35, 15])
        surface += text(
          lane.center,
          y,
          profile.cycling === "shared" ? "↔" : "↟",
          14,
        );
    parts += group(lane.feature, surface);
    if (lane.label === "Traffic") {
      const y = -130 + (lanes.indexOf(lane) % 3) * 43;
      place(lane.center, y, "context", car(lane.center, y, "#b7c7c1"));
    }
  }
  let crossing = "";
  for (let x = -47; x < 47; x += 7)
    crossing += polygon(
      [
        [x, -83],
        [x + 4, -83],
        [x + 4, -75],
        [x, -75],
      ],
      "#f3efdf",
    );
  parts += group("yellow", crossing);
  for (const [side, lane] of lanesNamed("Curb").entries())
    for (const [i, y] of [-155, -118, -50, 0].entries()) {
      const added = profile.hasAdded && i === 3,
        feature = added ? "green" : "blue";
      parts += group(
        feature,
        polygon(
          [
            [lane.start + 0.4, y],
            [lane.start + lane.width - 0.4, y],
            [lane.start + lane.width - 0.4, y + 22],
            [lane.start + 0.4, y + 22],
          ],
          added ? "#8bac8a" : "#c2cdd1",
        ) +
          line(
            [
              [lane.start + 0.4, y],
              [lane.start + lane.width - 0.4, y],
              [lane.start + lane.width - 0.4, y + 22],
              [lane.start + 0.4, y + 22],
              [lane.start + 0.4, y],
            ],
            "#f5f0df",
            1,
          ),
      );
      place(
        lane.center,
        y + 12,
        feature,
        car(lane.center, y + 4, side % 2 ? "#789799" : "#e9e4d7"),
      );
    }
  for (const [i, lane] of lanesNamed("Walk").entries())
    for (let j = 0; j < 4; j++) {
      const y = -158 + j * 52;
      place(lane.center, y, "green", tree(lane.center, y));
      const [px, py] = projectPoint(lane.center + (i ? -2 : 2), y + 14);
      place(
        lane.center,
        y + 14,
        "context",
        `<path d="m${px - 1} ${py} 1-6m2 6-1-6" stroke="#394e48" stroke-width="1.5"/>
          <path d="M${px} ${py - 6}v-5" stroke="#bc7158" stroke-width="3"/>
          <circle cx="${px}" cy="${py - 14}" r="2.3" fill="#a66e4e"/>`,
      );
    }
  for (const [i, lane] of lanesNamed("Bus").entries())
    place(lane.center, -143 + i * 105, "bus", bus(lane.center, -143 + i * 105));
  if (profile.median)
    for (const y of [-150, -15])
      place(
        lanesNamed("Median")[0].center,
        y,
        "green",
        tree(lanesNamed("Median")[0].center, y),
      );
  if (profile.station) {
    const lane = lanesNamed("Median")[0];
    parts += group(
      "platforms",
      polygon(
        [
          [lane.start - 0.5, -65],
          [lane.start + lane.width + 0.5, -65],
          [lane.start + lane.width + 0.5, -20],
          [lane.start - 0.5, -20],
        ],
        "#e3cc80",
      ),
    );
    place(
      lane.center,
      -40,
      "platforms",
      box(lane.center - 0.3, -59, 0.6, 1.2, 17, "#789084") +
        box(lane.center - 0.3, -33, 0.6, 1.2, 17, "#789084") +
        polygon(
          [
            [lane.start - 1, -61, 17],
            [lane.start + lane.width + 1, -61, 17],
            [lane.start + lane.width + 1, -30, 17],
            [lane.start - 1, -30, 17],
          ],
          "#c4d0ba",
        ),
    );
  }
  if (profile.carriageway) {
    const curb = lanesNamed("Curb").at(-1);
    parts += group(
      "green",
      line(
        [
          [curb.start - 1, -143],
          [curb.start - 1, -100],
          [curb.start - 1, -30],
        ],
        "#e9d27e",
        2,
      ),
    );
  }
  parts += objects
    .sort((a, b) => a.depth - b.depth)
    .map((o) => o.art)
    .join("");
  const callout = (label, detail, lane, y, x, top, feature) => {
    const [px, py] = projectPoint(lane.center, y);
    return group(
      feature,
      `<path d="M${x + 12} ${top + 43}V${py - 12}L${px} ${py}" fill="none" stroke="#526e60" stroke-width="1.1"/>
        <circle cx="${px}" cy="${py}" r="3.5" fill="#f7f5ed" stroke="#526e60"/>
        <rect x="${x}" y="${top}" width="250" height="43" rx="6" fill="#f8f7ef" stroke="#d3ddcd"/>
        <text x="${x + 12}" y="${top + 17}" font-family="sans-serif" font-weight="700" font-size="12" fill="#294b3e">${escapeHtml(label)}</text>
        <text x="${x + 12}" y="${top + 32}" font-family="sans-serif" font-size="10" fill="#65786a">${escapeHtml(detail)}</text>`,
    );
  };
  parts += callout(
    "Center-running buses",
    "Dedicated bus space",
    lanesNamed("Bus")[0],
    -48,
    28,
    65,
    "bus",
  );
  const cyclingLabels = {
    bike: "West-side bike path",
    shared: "Shared walking & biking path",
    park: "Bike connections through the park",
    none: "No bike lane in this section",
  };
  parts += callout(
    cyclingLabels[profile.cycling],
    profile.carriageway
      ? "Happy Supermarket access lane"
      : profile.median
        ? "Tree-planted median retained"
        : "See the plan for local access details",
    lanesNamed("Bike")[0] || lanesNamed("Walk")[0],
    -10,
    620,
    65,
    "green",
  );
  if (highlight === "red")
    parts += `<rect x="220" y="475" width="460" height="46" rx="8" fill="#fff6f0" stroke="#d76254"/>
      <text x="450" y="494" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="12" fill="#a34d40">${profile.hasRemoved ? "Parking losses are described on this slide." : "No parking removal is described on this slide."}</text>
      <text x="450" y="510" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#785f50">Use the source drawing for the affected locations.</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 580" role="img" aria-label="${escapeHtml(section.title)} — schematic perspective based on project slide ${section.page}">
      <defs>
        <pattern id="section-dots" width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="#85947c" opacity=".12"/>
        </pattern>
      </defs>
      <rect width="900" height="580" fill="#e8eddf"/>
      <rect width="900" height="580" fill="url(#section-dots)"/>${parts}
      <svg x="738" y="12" width="150" height="100">${northArrow(-66)}
      </svg>
      <text x="28" y="30" font-family="sans-serif" font-size="11" letter-spacing="1.4" fill="#294b3e">PROJECT SLIDE ${section.page} · ILLUSTRATED PERSPECTIVE</text>
      <text x="28" y="555" font-family="sans-serif" font-size="10" fill="#65786a">SCHEMATIC · WIDTHS, BUILDINGS &amp; FEATURE LOCATIONS ARE ILLUSTRATIVE</text>
    </svg>`;
}
