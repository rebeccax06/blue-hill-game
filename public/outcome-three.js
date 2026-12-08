import * as THREE from "three";
import { streetDesigns } from "./art.js";
import { northArrow } from "./north-arrow.js";

// Every street design divides the same 96-unit strip; draw it as a 30 m right-of-way.
const METERS_PER_UNIT = 30 / 96;
const LENGTH = 160;
// Positions along the corridor reuse art.js coordinates so both drawings agree.
const along = (y) => (y + 72.5) * 0.39;
const CROSSING = along(-79);
const surfaces = {
  Walk: "#dcd4bf",
  Bike: "#4d936d",
  Curb: "#7d8780",
  Traffic: "#6e7772",
  Bus: "#bc776d",
  "Traffic + bus": "#6e7772",
};
const surfaceTop = (lane) =>
  lane.label === "Walk" ? 0.18 : lane.label === "Bike" ? 0.07 : 0.05;

function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildStreet(option, amendments, before) {
  const design = streetDesigns[option] || streetDesigns.A;
  const transitFirst = !before && option === "B";
  const hasBusLanes = design.lanes.some(([label]) => label === "Bus");
  const random = seeded(11);
  // A separate sequence keeps the buildings identical before and after, whatever
  // the street contains.
  const buildingRandom = seeded(23);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#e8eddf");
  scene.add(new THREE.HemisphereLight("#ffffff", "#8e9c7c", 1.8));
  const sun = new THREE.DirectionalLight("#fff4d8", 2);
  sun.position.set(-40, 100, 50);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -95,
    right: 95,
    top: 95,
    bottom: -95,
    near: 1,
    far: 280,
  });
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  const materials = new Map(),
    textures = [];
  const material = (color, options = {}) => {
    const key = `${color}${JSON.stringify(options)}`;
    if (!materials.has(key))
      materials.set(
        key,
        new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...options }),
      );
    return materials.get(key);
  };
  const add = (geometry, color, [px, py, pz], parent = scene, options) => {
    const object = new THREE.Mesh(geometry, material(color, options));
    object.position.set(px, py, pz);
    object.castShadow = true;
    object.receiveShadow = true;
    parent.add(object);
    return object;
  };
  const box = (px, pz, lengthX, widthZ, height, color, base = 0, parent) =>
    add(
      new THREE.BoxGeometry(lengthX, height, widthZ),
      color,
      [px, base + height / 2, pz],
      parent,
    );
  const flat = (object) => {
    object.castShadow = false;
    return object;
  };

  let edge = -15;
  const lanes = design.lanes.map(([label, units]) => {
    const width = units * METERS_PER_UNIT;
    const lane = { label, width, start: edge, center: edge + width / 2 };
    lane.side = lane.center < 0 ? -1 : 1;
    edge += width;
    return lane;
  });
  const named = (label) => lanes.filter((lane) => lane.label === label);
  const laneAt = (z) =>
    lanes.find((lane) => z >= lane.start && z <= lane.start + lane.width) ||
    lanes[0];
  const roadEdge = (walk) =>
    walk.side < 0 ? walk.start + walk.width : walk.start;
  const buildingEdge = (walk) =>
    walk.side < 0 ? walk.start : walk.start + walk.width;

  const ground = flat(
    add(new THREE.PlaneGeometry(420, 420), "#cbd5bd", [0, -0.01, 0]),
  );
  ground.rotation.x = -Math.PI / 2;
  for (const lane of lanes)
    flat(
      box(
        0,
        lane.center,
        LENGTH,
        lane.width,
        surfaceTop(lane),
        surfaces[lane.label],
      ),
    );
  for (const walk of named("Walk"))
    flat(
      box(0, roadEdge(walk) - walk.side * 0.1, LENGTH, 0.2, 0.19, "#c9c2ad"),
    );
  for (const side of [-1, 1]) {
    flat(box(CROSSING, side * 45, 11, 60, 0.05, "#6e7772"));
    for (const offset of [-7, 7])
      flat(box(CROSSING + offset, side * 45, 3, 60, 0.18, "#dcd4bf"));
  }

  const paint = (px, pz, lengthX, widthZ, color = "#f1eddc") =>
    flat(
      box(px, pz, lengthX, widthZ, 0.02, color, surfaceTop(laneAt(pz)) + 0.002),
    );
  for (let i = 1; i < lanes.length; i++) {
    const a = lanes[i - 1],
      b = lanes[i],
      z = b.start;
    if (a.label === "Walk" || b.label === "Walk") continue;
    if (a.side !== b.side)
      for (const offset of [-0.16, 0.16])
        paint(0, z + offset, LENGTH, 0.12, "#e0c15a");
    else paint(0, z, LENGTH, 0.15);
  }
  for (const lane of lanes)
    if (lane.label.startsWith("Traffic") && lane.width > 6)
      for (let x = -LENGTH / 2; x < LENGTH / 2; x += 9)
        paint(x, lane.center, 3, 0.14);

  const decal = (draw, widthZ, lengthX, px, pz, direction) => {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = Math.round((256 * lengthX) / widthZ);
    draw(canvas.getContext("2d"), canvas.width, canvas.height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    textures.push(texture);
    const geometry = new THREE.PlaneGeometry(widthZ, lengthX);
    geometry.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      roughness: 0.9,
    });
    materials.set(texture.uuid, mat);
    const object = new THREE.Mesh(geometry, mat);
    // Road markings read upright for a driver travelling in the lane's direction.
    object.rotation.y = (-direction * Math.PI) / 2;
    object.position.set(px, surfaceTop(laneAt(pz)) + 0.03, pz);
    object.receiveShadow = true;
    scene.add(object);
  };
  const word =
    (text, color = "#f6f1df") =>
    (context, width, height) => {
      context.fillStyle = color;
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.font = `800 ${Math.round(width * 0.34)}px system-ui, sans-serif`;
      context.translate(width / 2, height / 2);
      context.scale(1, height / width);
      context.fillText(text, 0, 0);
    };
  const bicycle = (context, width, height) => {
    context.strokeStyle = "#eef4e8";
    context.lineWidth = width * 0.05;
    context.lineCap = "round";
    context.translate(width / 2, height / 2);
    context.scale(1, height / width);
    const r = width * 0.17;
    context.beginPath();
    context.arc(-width * 0.22, width * 0.05, r, 0, Math.PI * 2);
    context.moveTo(width * 0.22 + r, width * 0.05);
    context.arc(width * 0.22, width * 0.05, r, 0, Math.PI * 2);
    context.moveTo(-width * 0.22, width * 0.05);
    context.lineTo(-width * 0.02, -width * 0.18);
    context.lineTo(width * 0.22, width * 0.05);
    context.moveTo(-width * 0.02, -width * 0.18);
    context.lineTo(width * 0.04, width * 0.05);
    context.lineTo(-width * 0.22, width * 0.05);
    context.moveTo(-width * 0.06, -width * 0.26);
    context.lineTo(width * 0.06, -width * 0.26);
    context.stroke();
  };
  for (const lane of named("Bus"))
    for (const y of [-158, -13])
      decal(word("BUS"), 2.4, 3.6, along(y), lane.center, lane.side);
  for (const lane of named("Bike")) {
    for (const y of [-150, -42, 13])
      decal(
        bicycle,
        lane.width * 0.8,
        lane.width * 0.8,
        along(y),
        lane.center,
        lane.side,
      );
    // Raised separators make the protected bike space readable from above.
    if (transitFirst) {
      const z = lane.side < 0 ? lane.start + lane.width : lane.start;
      for (let x = -LENGTH / 2; x < LENGTH / 2; x += 4)
        box(x, z, 2.6, 0.25, 0.14, "#e9eee0", 0.05);
    }
  }

  const crosswalk = (x) => {
    const walks = named("Walk");
    const from = roadEdge(walks[0]) + 0.6,
      to = roadEdge(walks[1]) - 0.6;
    for (let z = from; z < to; z += 1.25) paint(x, z + 0.3, 3.4, 0.6);
    for (const lane of lanes)
      if (lane.label !== "Walk" && lane.label !== "Curb")
        paint(x - lane.side * 2.6, lane.center, 0.4, lane.width - 0.3);
  };
  if (!before) crosswalk(CROSSING);
  if (amendments.includes(6)) crosswalk(along(-1));

  const wheels = (parent, positions, radius, y, width) => {
    for (const [px, pz] of positions) {
      const wheel = add(
        new THREE.CylinderGeometry(radius, radius, width, 14),
        "#2f3b35",
        [px, y, pz],
        parent,
      );
      wheel.rotation.x = Math.PI / 2;
    }
  };
  const vehicleGroup = (px, pz, direction, base) => {
    const group = new THREE.Group();
    group.position.set(px, base, pz);
    group.rotation.y = direction > 0 ? 0 : Math.PI;
    scene.add(group);
    return group;
  };
  const transitBus = (px, pz, direction, base) => {
    const bus = vehicleGroup(px, pz, direction, base);
    const length = 12.2,
      width = 2.55;
    box(0, 0, length, width, 2.75, "#eeeede", 0.35, bus);
    box(0, 0, length + 0.02, width + 0.02, 0.32, "#d7ac4b", 0.85, bus);
    box(-0.4, 0, length - 2, width + 0.03, 1.05, "#3d5756", 1.65, bus);
    box(length / 2, 0, 0.06, width - 0.25, 1.45, "#304b4d", 1.4, bus);
    box(length / 2, 0, 0.07, width - 0.5, 0.25, "#293f38", 2.9, bus);
    box(-length / 2, 0, 0.06, width - 0.4, 0.9, "#304b4d", 1.9, bus);
    box(0, 0, length - 0.3, width - 0.2, 0.12, "#f4f2e5", 3.1, bus);
    box(-2, 0, 3.4, 1.5, 0.3, "#d9d8c9", 3.22, bus);
    for (const z of [-0.9, 0.9]) {
      box(length / 2 + 0.03, z, 0.04, 0.3, 0.18, "#fff0b6", 0.7, bus);
      box(-length / 2 - 0.03, z, 0.04, 0.3, 0.18, "#b9604b", 0.7, bus);
    }
    for (const x of [3.2, -1.6])
      box(x, width / 2 + 0.02, 1.2, 0.04, 2.3, "#425755", 0.4, bus);
    wheels(
      bus,
      [3.9, -3.6].flatMap((x) => [
        [x, -width / 2 + 0.05],
        [x, width / 2 - 0.05],
      ]),
      0.5,
      0.5,
      0.3,
    );
  };
  const car = (px, pz, direction, color, base) => {
    const body = vehicleGroup(px, pz, direction, base);
    box(0, 0, 4.4, 1.8, 0.7, color, 0.28, body);
    box(-0.25, 0, 2.3, 1.62, 0.62, "#526d70", 0.98, body);
    box(-0.25, 0, 2.1, 1.5, 0.08, color, 1.6, body);
    wheels(
      body,
      [1.35, -1.35].flatMap((x) => [
        [x, -0.82],
        [x, 0.82],
      ]),
      0.33,
      0.33,
      0.22,
    );
  };
  const van = (px, pz, direction, base) => {
    const body = vehicleGroup(px, pz, direction, base);
    box(-0.5, 0, 4.4, 2, 2.1, "#f0e7d3", 0.35, body);
    box(2.1, 0, 1.4, 1.95, 1.2, "#f0e7d3", 0.35, body);
    box(2.25, 0, 0.9, 1.9, 0.6, "#3f5b5d", 1.2, body);
    wheels(
      body,
      [1.8, -1.8].flatMap((x) => [
        [x, -0.92],
        [x, 0.92],
      ]),
      0.38,
      0.38,
      0.24,
    );
  };
  const person = (px, pz, facing, shirt, skin, base) => {
    const figure = new THREE.Group();
    figure.position.set(px, base, pz);
    figure.rotation.y = facing;
    scene.add(figure);
    const part = (geometry, color, position) =>
      add(geometry, color, position, figure);
    for (const side of [-1, 1]) {
      part(new THREE.CylinderGeometry(0.075, 0.085, 0.8, 7), "#40524b", [
        0,
        0.4,
        side * 0.11,
      ]);
      part(new THREE.CylinderGeometry(0.06, 0.07, 0.55, 7), shirt, [
        0,
        1.05,
        side * 0.28,
      ]);
    }
    part(new THREE.CylinderGeometry(0.2, 0.23, 0.6, 8), shirt, [0, 1.1, 0]);
    part(new THREE.SphereGeometry(0.15, 10, 8), skin, [0, 1.58, 0]);
    part(
      new THREE.SphereGeometry(0.155, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.48),
      "#3c3930",
      [0, 1.61, 0],
    );
  };
  const cyclist = (px, pz, direction, base) => {
    const bike = vehicleGroup(px, pz, direction, base);
    for (const x of [-0.52, 0.52]) {
      const wheel = add(
        new THREE.TorusGeometry(0.33, 0.04, 6, 18),
        "#2f3b35",
        [x, 0.37, 0],
        bike,
      );
      wheel.castShadow = true;
    }
    const frame = box(0, 0, 1.0, 0.06, 0.06, "#36554a", 0.62, bike);
    frame.rotation.z = 0.2;
    box(0.1, 0, 0.1, 0.1, 0.55, "#36554a", 0.4, bike);
    const torso = add(
      new THREE.CylinderGeometry(0.17, 0.2, 0.6, 8),
      "#c78153",
      [-0.05, 1.25, 0],
      bike,
    );
    torso.rotation.z = -0.45;
    add(
      new THREE.SphereGeometry(0.14, 10, 8),
      "#8a6047",
      [0.12, 1.65, 0],
      bike,
    );
    for (const z of [-0.12, 0.12])
      box(-0.05, z, 0.12, 0.1, 0.6, "#40524b", 0.6, bike);
  };
  const tree = (px, pz, base) => {
    flat(box(px, pz, 1.5, 1.5, 0.03, "#8b7a5e", base));
    const height = 2.6 + random() * 0.8;
    add(new THREE.CylinderGeometry(0.14, 0.2, height, 7), "#8a755a", [
      px,
      base + height / 2,
      pz,
    ]);
    const greens = ["#7e9a6d", "#6f8d60", "#8aa77c"];
    for (let i = 0; i < 3; i++) {
      const radius = 1.4 + random() * 0.8;
      add(new THREE.IcosahedronGeometry(radius, 1), greens[i], [
        px + (random() - 0.5) * 1.4,
        base + height + 0.9 + i * 0.5,
        pz + (random() - 0.5) * 1.4,
      ]);
    }
  };

  const walks = named("Walk"),
    curbs = named("Curb"),
    bikes = named("Bike");
  for (const walk of walks) {
    const count = before ? 2 : transitFirst ? 7 : 4;
    const step = before ? 140 : transitFirst ? 29 : 52;
    for (let j = 0; j < count; j++)
      tree(along(-160 + j * step), roadEdge(walk) - walk.side * 1.1, 0.18);
    [
      ["#bc7158", "#a76e4c"],
      ["#647d9a", "#79523c"],
      ["#c7a456", "#b78260"],
    ].forEach(([shirt, skin], j) =>
      person(
        along(-143 + j * 62),
        walk.center - walk.side * 0.4,
        j % 2 ? 0 : Math.PI,
        shirt,
        skin,
        0.18,
      ),
    );
    if (transitFirst)
      for (const y of [-111, -31, 18]) {
        const z = buildingEdge(walk) - walk.side * 0.9;
        box(along(y), z, 2, 0.55, 0.12, "#a88660", 0.62);
        for (const x of [-0.8, 0.8])
          box(along(y) + x, z, 0.12, 0.45, 0.44, "#5d6a60", 0.18);
        box(along(y) + 3, z, 1.4, 1.1, 0.55, "#91a680", 0.18);
        add(new THREE.IcosahedronGeometry(0.6, 1), "#6f8d60", [
          along(y) + 3,
          1.0,
          z,
        ]);
      }
    if (amendments.includes(7))
      for (const y of [-130, -60, 10]) {
        const x = along(y),
          z = roadEdge(walk) - walk.side * 0.45;
        add(new THREE.CylinderGeometry(0.08, 0.11, 6.5, 8), "#617066", [
          x,
          0.18 + 3.25,
          z,
        ]);
        box(x, z + walk.side * 0.8, 0.12, 1.6, 0.1, "#617066", 6.55);
        box(x, z + walk.side * 1.5, 0.5, 0.35, 0.16, "#f2c858", 6.45).material =
          material("#f2c858", { emissive: "#f2c858", emissiveIntensity: 0.6 });
      }
  }
  for (const lane of bikes)
    if (!before) cyclist(along(-108), lane.center, lane.side, 0.07);

  const stall = (lane, y, loading) => {
    const x = along(y + 11.5),
      length = 23 * 0.39 - 0.6;
    if (loading) {
      paint(x, lane.center, length, lane.width - 0.3, "#dcb771");
      decal(word("LOAD", "#67553a"), 2, 2.6, x, lane.center, lane.side);
      van(x, lane.center, lane.side, 0.05);
    } else {
      for (const end of [-length / 2, length / 2])
        paint(x + end, lane.center, 0.12, lane.width - 0.3);
      car(
        x,
        lane.center,
        lane.side,
        ["#e9e4d7", "#789799"][Math.round(y) & 1],
        0.05,
      );
    }
  };
  for (const lane of curbs) {
    const stops = transitFirst ? [-132] : [-151, -119, -52, 0];
    stops.forEach((y, i) => stall(lane, y, i === 0));
  }
  if (amendments.includes(1) && curbs[0]) stall(curbs[0], -22, true);

  for (const [i, lane] of named(
    hasBusLanes ? "Bus" : "Traffic + bus",
  ).entries())
    transitBus(
      along(-135 + i * 105 + 17),
      hasBusLanes ? lane.center : lane.center + lane.side * (lane.width / 4),
      lane.side,
      surfaceTop(lane),
    );
  for (const [i, lane] of named(
    hasBusLanes ? "Traffic" : "Traffic + bus",
  ).entries())
    for (const y of [-163, -54])
      car(
        along(y + i * 10 + 7),
        hasBusLanes ? lane.center : lane.center - lane.side * (lane.width / 4),
        lane.side,
        i ? "#91a7a4" : "#cf9d80",
        surfaceTop(lane),
      );

  const windows = [];
  const facades = {
    home: ["#c9bda7", "#c1c1ac", "#bdafa0", "#cbbca5"],
    shop: ["#b79780", "#b4ac98", "#b7b8a5"],
  };
  const addBuildings = (random) => {
    for (const side of [-1, 1]) {
      for (let x = -LENGTH / 2 - 10; x < LENGTH / 2 + 10;) {
        const width = 9 + random() * 7;
        if (Math.abs(x + width / 2 - CROSSING) < width / 2 + 7) {
          x = CROSSING + 7.5;
          continue;
        }
        const shop = random() < 0.6;
        // Near-side buildings stay low so they don't hide the sidewalk from the camera.
        const floors =
          side > 0
            ? 1 + Math.floor(random() * 2)
            : 2 + Math.floor(random() * 3);
        const height = 4.2 + (floors - 1) * 3.2;
        const depth = 13 + random() * 4;
        const front = side * (15.3 + random() * 0.4);
        const cx = x + width / 2,
          cz = front + (side * depth) / 2;
        const colors = shop ? facades.shop : facades.home;
        box(
          cx,
          cz,
          width - 0.4,
          depth,
          height,
          colors[Math.floor(random() * colors.length)],
        );
        box(
          cx,
          cz,
          width - 0.2,
          depth + 0.2,
          0.5,
          shop ? "#bdb9a9" : "#aaa99b",
          height,
        );
        if (random() < 0.5)
          box(cx - 1.5, cz + side * 2, 2.4, 1.8, 1.1, "#c7c3b3", height + 0.5);
        const face = front - side * 0.04;
        if (shop) {
          box(cx, face, width - 1.6, 0.1, 2.7, "#3f5b5d", 0.4);
          box(cx, face, width - 1.4, 0.12, 0.6, "#e7dcc0", 3.2);
          const awning = box(
            cx,
            front - side * 0.65,
            width - 1.8,
            1.3,
            0.12,
            ["#c58d68", "#e2c88d", "#617e70"][Math.floor(random() * 3)],
            3.0,
          );
          awning.rotation.x = side * 0.25;
        } else {
          box(cx - width / 4, face, 1.1, 0.1, 2.2, "#5c4b3c", 0.18);
          for (const offset of [0.5, 2.6])
            windows.push([cx - width / 4 + offset, 1.8, face, 0]);
        }
        for (let level = 1; level < floors; level++)
          for (let wx = -width / 2 + 1.5; wx < width / 2 - 1; wx += 2.4)
            windows.push([cx + wx, 4.2 + (level - 1) * 3.2 + 1.5, face, 0]);
        x += width + random() * 0.4;
      }
    }
  };
  addBuildings(buildingRandom);
  if (windows.length) {
    const panes = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.15, 1.45, 0.12),
      material("#607c78", { roughness: 0.35 }),
      windows.length,
    );
    const dummy = new THREE.Object3D();
    windows.forEach(([px, py, pz, angle], i) => {
      dummy.position.set(px, py, pz);
      dummy.rotation.y = angle;
      dummy.updateMatrix();
      panes.setMatrixAt(i, dummy.matrix);
    });
    panes.receiveShadow = true;
    scene.add(panes);
  }
  return {
    scene,
    dispose() {
      scene.traverse((object) => object.geometry?.dispose());
      materials.forEach((mat) => mat.dispose());
      textures.forEach((texture) => texture.dispose());
    },
  };
}

function createViews(final) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 600);
  camera.position.set(-60, 150, 70);
  camera.lookAt(0, 0, 0);
  const views = [
    buildStreet("A", [], true),
    buildStreet(final.option, final.amendments || [], false),
  ].map((street) => {
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.domElement.className = "outcome-three";
    renderer.domElement.setAttribute("aria-hidden", "true");
    return { ...street, renderer };
  });
  const compass = document.createElement("div");
  compass.className = "north-indicator";
  compass.innerHTML = northArrow();
  const render = (width, height) => {
    const halfWidth = Math.max(46, (58 * width) / height / 1.55);
    camera.left = -halfWidth;
    camera.right = halfWidth;
    camera.top = (halfWidth * height) / width;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    for (const view of views) {
      view.renderer.setSize(width, height, false);
      view.renderer.render(view.scene, camera);
    }
    const origin = new THREE.Vector3().project(camera);
    const north = new THREE.Vector3(10, 0, 0).project(camera);
    const angle =
      (Math.atan2((north.x - origin.x) * width, (north.y - origin.y) * height) *
        180) /
      Math.PI;
    compass
      .querySelector("g")
      .setAttribute("transform", `translate(75 34) rotate(${angle})`);
  };
  return {
    elements: views.map((view) => view.renderer.domElement),
    compass,
    render,
    dispose() {
      for (const view of views) {
        view.dispose();
        view.renderer.dispose();
        view.renderer.forceContextLoss();
        view.renderer.domElement.remove();
      }
      compass.remove();
    },
  };
}

// With a chosen block, both sides use that block's source-aligned model: today's
// street on the left and the player's plan applied to that block on the right.
function createBlockViews(block, final, pins) {
  const plan = { option: final.option, amendments: final.amendments || [] };
  let disposed = false;
  const applied = { explore: false, focus: null };
  const elements = ["existing", "proposal"].map(() => {
    const element = document.createElement("div");
    element.className = "outcome-three";
    return element;
  });
  const viewers = elements.map((element, i) =>
    import("./street-three.js")
      .then((module) =>
        module.mountStreetThree(element, block, () => {}, {
          variant: i ? "proposal" : "existing",
          interactive: false,
          plan: i ? plan : null,
          pins,
          onPin: (id) => current?.handlers?.onPin?.(id),
        }),
      )
      .then((viewer) => {
        if (disposed) viewer.dispose();
        else viewer.setZoom(1.45);
        return viewer;
      })
      .catch(() => {
        element.dataset.failed = "true";
        element.parentElement?.classList.remove("has-three");
        element.remove();
        return null;
      }),
  );
  const after = viewers[1];
  return {
    elements,
    // Only changes are applied, so re-rendering the page keeps the player's camera.
    update({ explore = false, focus = null }) {
      after.then((viewer) => {
        if (!viewer || disposed) return;
        if (explore !== applied.explore) {
          applied.explore = explore;
          viewer.setInteractive(explore);
          if (!explore) {
            viewer.focus(null);
            viewer.preset("overview");
            viewer.setZoom(1.45);
            applied.focus = null;
          }
        }
        if (focus !== applied.focus) {
          applied.focus = focus;
          viewer.focus(focus);
        }
      });
    },
    preset(name) {
      after.then((viewer) => viewer?.preset(name));
    },
    dispose() {
      disposed = true;
      elements.forEach((element) => element.remove());
      viewers.forEach((viewer) => viewer.then((v) => v?.dispose()));
    },
  };
}

let current = null;
const observer =
  typeof ResizeObserver === "undefined"
    ? null
    : new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        if (width && height) current?.views?.render?.(width, height);
      });

// The app re-renders with innerHTML, so the WebGL views outlive the markup and
// are re-attached to each new copy of the before/after slider.
export function attachOutcomeThree(
  revealRoot,
  final,
  { pins = [], explore = false, focus = null, onPin } = {},
) {
  const block = final.block?.plan ? final.block : null;
  const key = `${block ? `block:${block.number}:` : ""}${final.option}:${[...(final.amendments || [])].sort().join(",")}:${pins.map((pin) => pin.id).join(",")}`;
  if (current?.key !== key) {
    releaseOutcomeThree();
    try {
      current = {
        key,
        views: block
          ? createBlockViews(block, final, pins)
          : createViews(final),
      };
    } catch {
      current = { key, views: null };
    }
  }
  current.handlers = { onPin };
  current.views?.update?.({ explore, focus });
  const sceneRoot = revealRoot.querySelector(".reveal-scene");
  if (!current.views || !sceneRoot) return false;
  [".reveal-before", ".reveal-after"].forEach((selector, i) => {
    const element = current.views.elements[i];
    if (element.dataset.failed) return;
    const layer = sceneRoot.querySelector(selector);
    layer.querySelector("svg")?.after(element);
    layer.classList.add("has-three");
  });
  observer?.disconnect();
  if (current.views.render) {
    sceneRoot.append(current.views.compass);
    observer?.observe(sceneRoot);
    const { width, height } = sceneRoot.getBoundingClientRect();
    if (width && height) current.views.render(width, height);
  }
  return true;
}

export function presetOutcomeThree(name) {
  current?.views?.preset?.(name);
}

export function releaseOutcomeThree() {
  observer?.disconnect();
  current?.views?.dispose();
  current = null;
}
