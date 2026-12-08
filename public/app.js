import { escapeHtml } from "./escape-html.js";
import { collectedGame } from "./collection.js";
import { questionsForSurvey } from "./survey-questions.js";
import { mountBlockPlay, featuresForBlock } from "./block-play.js";
import { relatedComments } from "./discussion.js";
import { createVoiceControls } from "./voice.js";
import { createSectionExplorer, defaultSectionNumber } from "./explorer.js";
import {
  briefReply,
  dialogueNarrative,
  endingNarrative,
  endingTransition,
  mitigationNarrative,
} from "./narrative.js";
import { beforeAfterStreet, createStreetReveal, dragReveal } from "./reveal.js";
import { renderMarkdown } from "./markdown.js";
import { portrait, street, streetDesigns } from "./art.js";
import {
  fresh,
  benefitQuestions,
  addAmendment,
  freeze,
  validPackage,
} from "./engine.js";
const content = await fetch("/content.json").then((r) => r.json());
const discussion = await fetch("/comment-index.json").then((r) => r.json());
const blocks = await fetch("/explorer/sections.json").then((r) => r.json());
let testPlay = false;
const testPlayPreference = "bha-admin-allow-skipping";
try {
  testPlay = localStorage.getItem(testPlayPreference) === "on";
} catch {
  // Game progress already falls back to memory if storage is unavailable.
}
const testPlayAPI = "/api/admin/test-play";
function hasTestPlaySession() {
  return fetch(testPlayAPI)
    .then((response) => response.ok)
    .catch(() => false);
}
const testPlayReady = testPlay && (await hasTestPlaySession());
if (testPlay && !testPlayReady) {
  window.addEventListener("storage", (event) => {
    if (event.key === testPlayPreference && event.newValue !== "on")
      location.reload();
  });
  window.addEventListener("focus", async () => {
    const ready = await hasTestPlaySession();
    if (ready) location.reload();
  });
}
const status = await fetch("/api/status")
  .then(async (r) => {
    const data = r.ok ? await r.json() : null;
    return { ai: typeof data?.ai === "boolean" ? data.ai : null };
  })
  .catch(() => ({ ai: null }));
const surveys = await fetch("/api/surveys").then((r) => {
  if (!r.ok) throw Error("Survey configuration unavailable");
  return r.json();
});
const storageKey = testPlay ? "bha-test-game-v1" : "bha-game-v1";
let game;
try {
  game = JSON.parse(localStorage.getItem(storageKey));
  if (!game || game.version !== 1) game = fresh();
} catch {
  game = fresh();
}
if (game.surveyVersion !== surveys.version) {
  game.surveyVersion = surveys.version;
  game.surveyAnswers = [];
  game.surveyPhase = null;
}
game.block ||= blocks.sections[defaultSectionNumber - 1];
let preview = game.final?.option || game.initial || "B",
  busy = false,
  selected = null,
  selectedPriorities = [],
  draftFinal = null,
  draft = "",
  pressureChoice = null,
  rating = null;
const $ = (s) => document.querySelector(s),
  app = $("#app");
const voiceControls = testPlay ? null : createVoiceControls({ app, toast });
const view = "perspective";
const reveal = createStreetReveal();
let explorerOpen = false;
let disposeBlockPlay = () => {};
let outcomeStreet = null;
let outcomeExplore = false,
  outcomeFocus = null;
const sectionExplorer = createSectionExplorer({
  initialSection: game.block?.number || defaultSectionNumber,
  onDone: (block) => {
    if (block && !game.frozen && !game.final) {
      if (game.block?.number !== block.number) {
        game.featureFocus = null;
        game.proposalDetailsOpen = false;
      }
      game.block = block;
      save();
    }
    explorerOpen = false;
    if (game.stage === "welcome" && !game.preSurveyDone) startSurvey("pre");
    else if (game.stage === "welcome") go("opening");
    else render();
  },
});
$("#explore-avenue").onclick = () => {
  if (busy) return;
  rememberDraft();
  explorerOpen = true;
  render();
};
function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(game));
  } catch {
    toast("Progress could not be saved on this device. Keep this tab open.");
  }
  $("#note-count").textContent = game.notes.length;
}
function toast(t) {
  $("#toast").textContent = t;
  $("#toast").style.display = "block";
  clearTimeout(window.toastTimer);
  window.toastTimer = setTimeout(
    () => ($("#toast").style.display = "none"),
    5000,
  );
}
function modal(html) {
  $("#modal-content").innerHTML = html;
  $("#modal").showModal();
}
$("#modal .close").onclick = () => $("#modal").close();
$("#modal").addEventListener("click", (e) => {
  if (e.target === $("#modal")) $("#modal").close();
});
function note(title, text) {
  game.notes.push({ title, text });
}
function go(stage) {
  game.stage = stage;
  draft = "";
  selected = null;
  save();
  render();
  $(".panel h2")?.focus({ preventScroll: true });
}
function footer() {
  return `<footer><span>BLUE HILL AVENUE · WHO GETS THE STREET?</span><span>Simulated people, events & futures </span></footer>`;
}
const button = (text, action, disabled = false, cls = "primary") =>
  `<button type="button" class="${cls}" data-action="${action}" ${disabled ? "disabled" : ""}>${text}</button>`;
const skipQuestion = (type) =>
  testPlayReady
    ? button("Skip question", `test-skip-${type}`, busy, "secondary")
    : "";
function input(
  label,
  action,
  placeholder = "Write in your own words…",
  extra = "",
) {
  return `<form data-submit="${action}">
      <label class="question-label" for="answer">${escapeHtml(label)}</label>
      <textarea id="answer" name="answer" placeholder="${escapeHtml(placeholder)}" maxlength="2000" required ${busy ? "disabled" : ""}>${escapeHtml(draft)}</textarea>${extra}
      <div class="button-row">
        <button class="primary" type="submit" ${busy ? "disabled" : ""}>${busy ? "Thinking…" : "Send response"} <span>↗</span></button>${skipQuestion(action)}
      </div>
    </form>`;
}
function stageNumber() {
  return (
    {
      welcome: 0,
      opening: 0,
      priorities: 0,
      people: 1,
      experts: 2,
      pressure: 3,
      pressureReason: 3,
      synthesis: 4,
      final: 5,
      benefits: 5,
      mitigation: 5,
      ending: 6,
      feedback: 6,
      complete: 6,
      interview: game.active?.type === "experts" ? 2 : 1,
    }[game.stage] ?? 0
  );
}
function stepper() {
  const labels = [
    "Your first take",
    "Meet the neighbors",
    "Ask an expert",
    "Under pressure",
    "Take a moment",
    "Your recommendation",
    "Five years later",
  ];
  const current = stageNumber();
  const steps = labels.map((label, index) => {
    const done = index < current;
    const status = index === current ? "current" : done ? "done" : "";
    const ariaCurrent = index === current ? 'aria-current="step"' : "";
    return `<span class="step ${status}" ${ariaCurrent}><b>${done ? "✓" : index + 1}</b>${label}</span>`;
  });
  return `<nav class="stepper" aria-label="Game progress">${steps.join("")}</nav>`;
}
function allocationStrip(option) {
  const design = streetDesigns[option],
    names = {
      Walk: "Walking and public space",
      Bike: "Biking",
      Curb: "Parking and loading",
      Traffic: "General traffic",
      Bus: "Dedicated bus space",
      "Traffic + bus": "Shared traffic and buses",
    },
    symbols = {
      Walk: "↔",
      Bike: "↟",
      Curb: "P",
      Traffic: "↑",
      Bus: "BUS",
      "Traffic + bus": "BUS + ↑",
    };
  return `<div class="allocation">
      <span class="eyebrow">How the same street space is shared</span>
      <div class="space-strip" aria-label="Illustrative street space allocation for Option ${option}">${design.lanes.map(([name, width]) => `<span class="space-block space-${name.split(" ")[0].toLowerCase()}" style="flex:${width}" title="${names[name]}" data-lane="${name}" tabindex="0" role="button" aria-label="${names[name]}: show explanation">${symbols[name]}</span>`).join("")}
      </div>
      <div class="allocation-note">${escapeHtml(design.tradeoff)}
      </div>
    </div>`;
}
function blockContext() {
  const block = game.frozen ? game.final?.block : game.block;
  if (!block)
    return `<p>Choose a block to ground your recommendation.</p>${button("Choose a block", "choose-block", busy, "secondary")}`;
  return `<section class="block-context">
      <span class="eyebrow">Your focus · Block ${block.number}</span>
      <h3>${escapeHtml(block.title)}</h3>
      <img src="${escapeHtml(block.plan?.clear || block.drawing)}" alt="Proposal plan for ${escapeHtml(block.title)}">
      <details>
        <summary>What the actual proposal changes here</summary>
        <ul>${block.topics.map((t) => `<li><strong>${escapeHtml(t.label)}:</strong> ${escapeHtml(t.text)}</li>`).join("")}
        </ul>
        <a href="${escapeHtml(block.slide)}" target="_blank" rel="noopener">Original slide image ↗</a>
      </details>${button(game.frozen || game.final ? "Inspect this block" : "Inspect or change block", "choose-block", busy, "secondary")}
      <p class="micro">The drawing shows the September 2026 proposal. The policy choices below are simulated approaches for this block.</p>
    </section>`;
}
// Each person is pinned at the first block feature whose notes list them.
function outcomePins() {
  const block = game.final?.block;
  if (!block?.plan) return [];
  const features = featuresForBlock(block);
  return (game.people || []).flatMap(({ name }) => {
    const feature = features.find((f) => f.people.includes(name));
    return feature
      ? [{ id: `person:${name}`, label: name, layer: feature.layer, feature }]
      : [];
  });
}
function outcomeFocusCard() {
  if (!outcomeFocus) return "";
  const [kind, value] = outcomeFocus.split(":");
  const close = `<button type="button" class="quiet" data-outcome-focus="" aria-label="Close">✕</button>`;
  if (kind === "amend") {
    const amendment = content.amendments.find((a) => a.id === Number(value));
    if (!amendment) return "";
    return `<div class="outcome-focus-card" aria-live="polite"><div class="outcome-focus-heading"><strong>${escapeHtml(amendment.name)}</strong>${close}</div><p>${escapeHtml(amendment.effect)}</p><p class="micro">Tradeoff: ${escapeHtml(amendment.tradeoff)}</p></div>`;
  }
  const pin = outcomePins().find((p) => p.id === outcomeFocus);
  const record = game.people.find((p) => p.name === value);
  if (!pin || !record) return "";
  const yours = (game.final.amendments || [])
    .filter((id) => pin.feature.amendments.includes(id))
    .map((id) => content.amendments.find((a) => a.id === id).name);
  return `<div class="outcome-focus-card" aria-live="polite"><div class="outcome-focus-heading"><strong>${escapeHtml(value)} · ${escapeHtml(pin.feature.label)}</strong>${close}</div><p class="micro">What ${escapeHtml(value)} told you</p><p>“${escapeHtml(briefReply(record.answer))}”</p><p class="micro">Your commitments here</p><p>${yours.length ? yours.map(escapeHtml).join(" · ") : "None of your commitments target this part of the block directly."}</p></div>`;
}
function outcomeLegend() {
  const { option, amendments = [] } = game.final;
  const drawn = {
    1: "Loading zone",
    2: "Short-term parking",
    5: option === "A" ? "Bus lanes at bottlenecks" : null,
    6: "Extra crosswalks",
    7: "Street lights",
  };
  const chip = (id, label) =>
    `<button type="button" class="outcome-chip" data-outcome-focus="${escapeHtml(id)}" aria-pressed="${outcomeFocus === id}">${escapeHtml(label)}</button>`;
  const added = amendments
    .filter((id) => drawn[id])
    .map((id) => chip(`amend:${id}`, drawn[id]));
  const people = outcomePins().map((pin) => chip(pin.id, pin.label));
  return `<dl class="outcome-legend">
      <div><dt>Before</dt><dd>This block today</dd></div>
      <div><dt>After</dt><dd>Your Option ${escapeHtml(option)} plan, built on the City’s September 2026 proposal</dd></div>
      ${added.length ? `<div><dt>Added</dt><dd>${added.join("")}</dd></div>` : ""}
      ${people.length ? `<div><dt>People</dt><dd>${people.join("")}</dd></div>` : ""}
    </dl>
    ${outcomeFocusCard()}
    <p class="micro">Select a feature or person to find it on the street. Added features are illustrative. Buildings follow Boston GIS footprints.</p>`;
}
function visual() {
  const block = game.frozen ? game.final?.block : game.block;
  if (game.frozen && ["ending", "feedback"].includes(game.stage)) {
    return `<aside class="visual outcome-visual" aria-label="Your street five years later">
        <span class="eyebrow">Your street · Five years later</span>
        <h3>${escapeHtml(block?.title || "Blue Hill Avenue")}</h3>
        <div class="street-card">${beforeAfterStreet(game.final, view, reveal.progress, { explorable: !!block?.plan, explore: outcomeExplore })}
        </div>
        ${
          block?.plan
            ? outcomeLegend()
            : `<p class="micro">Illustration of your final policy approach and commitments. Exact block geometry is shown in the proposal drawing.</p>`
        }${
          block
            ? `<details class="outcome-block-comparison">
        <summary>Explore this block’s proposal in detail</summary>
        <div id="block-play-root"></div>
      </details>`
            : ""
        }
      </aside>`;
  }
  if (block?.plan)
    return `<aside class="visual visual-block">
        <div id="block-play-root"></div>
        <div class="block-policy">
          <span class="eyebrow">${game.frozen ? "Your final policy approach" : "Simulated policy approach"}</span>
          <strong>${escapeHtml(content.options.find((o) => o.id === (draftFinal?.option || selected || game.final?.option || game.initial || preview))?.title)}</strong>
          <span>${(draftFinal?.amendments || game.final?.amendments || []).length} commitments selected</span>
        </div>${button(game.frozen || game.final ? "Inspect avenue" : "Change focus block", "choose-block", busy, "secondary")}
      </aside>`;

  const design = streetDesigns[preview];
  const amendments =
    game.final?.option === preview ? game.final.amendments : [];
  const scene = /* HTML */ ` <div class="scene">
    <span class="scene-label">MATTAPAN / DORCHESTER / ROXBURY</span>
    ${street(preview, amendments, view)}
  </div>`;
  const previewTabs = /* HTML */ ` <div
    class="option-tabs"
    aria-label="Preview street options"
  >
    ${["A", "B", "C"]
      .map(
        (option) => /* HTML */ `
          <button
            data-preview="${option}"
            class="${preview === option ? "active" : ""}"
            aria-pressed="${preview === option}"
          >
            ${option}
          </button>
        `,
      )
      .join("")}
  </div>`;
  const details = design.details
    .map((text) => /* HTML */ `<li>${escapeHtml(text)}</li>`)
    .join("");
  const connectionLabel =
    status.ai === null
      ? "Dialogue status unavailable"
      : status.ai
        ? "Claude dialogue connected"
        : "Offline preview · prerecorded character perspectives";

  return /* HTML */ ` <aside class="visual">
    ${blockContext()}
    <div class="visual-top">
      <span class="eyebrow">Street options</span>
    </div>
    <div class="street-card">
      ${scene}
      <div class="street-caption">
        <div>
          <strong>Option ${preview} · ${escapeHtml(design.title)}</strong><br />
          <span>${escapeHtml(design.focus)}</span>
        </div>
        ${previewTabs}
      </div>
      ${allocationStrip(preview)}
    </div>
    <ul class="street-differences">
      ${details}
    </ul>
    <p class="street-info-hint">
      ⓘ Click a street lane or colored strip for details.
    </p>
    <div
      class="lane-popover"
      id="lane-info"
      popover="auto"
      role="dialog"
      aria-labelledby="lane-info-title"
    >
      <div class="lane-popover-heading">
        <strong id="lane-info-title"></strong>
        <button
          type="button"
          class="lane-popover-close"
          aria-label="Close street information"
        >
          ×
        </button>
      </div>
      <p id="lane-info-text"></p>
    </div>
    <div class="legend">
      <span><i style="background:#b8755f"></i>Bus priority</span>
      <span><i style="background:#78a890"></i>Biking</span>
      <span><i style="background:#b4bec5"></i>Parking & loading</span>
      <span><i style="background:#737e7b"></i>Traffic</span>
      <span><i style="background:#dfd2b9"></i>Walking & public space</span>
    </div>
    <p class="micro">
      Illustrative space allocation, not measured widths or a proposed
      engineering plan. Previewing an option does not change your decision.
    </p>
    <span class="status ${status.ai ? "live" : ""}">${connectionLabel}</span>
  </aside>`;
}
function options(choice = selected) {
  return content.options
    .map(
      (o) =>
        `<button class="option-card ${choice === o.id ? "selected" : ""}" data-option="${o.id}" aria-pressed="${choice === o.id}"><span class="letter">${o.id}</span><span><h3>${escapeHtml(o.title)}</h3><p>${escapeHtml(o.body)}</p></span></button>`,
    )
    .join("");
}
function packageSummary() {
  return game.final
    ? `<div class="package"><span class="eyebrow">Your recommendation${game.final.block ? ` · Block ${game.final.block.number}: ${escapeHtml(game.final.block.title)}` : ""}</span><strong>${game.final.option} · ${escapeHtml(content.options.find((o) => o.id === game.final.option).title)}</strong>${game.final.amendments.length ? game.final.amendments.map((id) => escapeHtml(content.amendments.find((a) => a.id === id).name)).join(" + ") : "Without amendments"}</div>`
    : "";
}
function amendments() {
  const list = `<p class="micro">Choose zero, one, or two. All amendments are available with every base option. Shared street space limits what can be achieved together.</p>
    <div class="amendments">${content.amendments.map((a) => `<label class="amendment"><input type="checkbox" data-amendment="${a.id}" ${draftFinal.amendments.includes(a.id) ? "checked" : ""}><span><strong>${a.id}. ${escapeHtml(a.name)}</strong><small>${escapeHtml(a.tradeoff)}</small></span></label>`).join("")}
    </div>`;
  return game.block?.plan
    ? `<p class="micro">Select a feature on your block to choose related commitments.</p>
      <details open>
        <summary>Browse all 13 commitments</summary>${list}
      </details>`
    : list;
}
function collectionNotice() {
  if (testPlay) return "";
  return surveys.collectionEnabled
    ? '<p class="micro collection-notice">When you finish, your survey answers, game choices, written reflections, field notes, and text conversations with characters will be saved under a random session ID. Please avoid personal details.</p>'
    : "";
}
function welcome() {
  return `<section class="welcome">
      <div>
        <span class="eyebrow orange">A youth planning simulation</span>
        <h1>Blue Hill Avenue</h1>
        <p class="intro-copy">Who gets the street? Step into a youth planning fellow’s shoes and help shape the future of Blue Hill Avenue.</p>
        <p class="ai-disclaimer"><strong>AI disclaimer</strong> This game uses AI to generate dialogue and simulated outcomes. Characters are fictional, and AI responses may contain errors. This is an educational simulation, not an official city proposal or a prediction of real events.</p>${collectionNotice()}
        <div class="button-row">${button("Explore the avenue <span>↗</span>", "begin")}
        </div>
        <p class="promise">15–20 minutes</p>
      </div>
      <div class="scene">
        <span class="scene-label">BLUE HILL AVENUE · BOSTON, MA</span>${street("B")}
      </div>
    </section>
    <section class="welcome-bottom">
      <article>
        <span class="num">01</span>
        <div>
          <h3>Compare three options</h3>
          <p>Explore three approaches to the same limited street space.</p>
        </div>
      </article>
      <article>
        <span class="num">02</span>
        <div>
          <h3>Talk with neighbors</h3>
          <p>Ask your own questions. Hear what a redesign means for everyday life.</p>
        </div>
      </article>
      <article>
        <span class="num">03</span>
        <div>
          <h3>Review the outcome</h3>
          <p>Make a recommendation. Return five years later to see its consequences.</p>
        </div>
      </article>
    </section>${footer()}`;
}
function sourceDiscussion(person) {
  const matches = relatedComments(discussion, person, "", 5);
  return `<details class="source-discussion">
      <summary>What real people have said (${matches.length} comments)</summary>
      <p class="micro">Comments from Reddit and two public meetings.</p>
      <details class="comment-method"><summary>About these sources</summary><p class="micro">${escapeHtml(discussion.method)}</p></details>
      <label>Search all comments <input type="search" data-comment-search="${escapeHtml(person)}" placeholder="Try rent, bus, parking…"></label>
      <div data-comment-results>${commentCards(matches)}
      </div>
    </details>`;
}
function commentText(text) {
  if (text.length <= 280) return `<p>${escapeHtml(text)}</p>`;
  const excerpt = text.slice(0, 240).replace(/\s+\S*$/, "");
  return `<details class="comment-text"><summary><span class="comment-excerpt">${escapeHtml(excerpt)}… </span><span class="comment-more"></span></summary><p>${escapeHtml(text)}</p></details>`;
}
function commentCards(comments) {
  const date = (iso) =>
    iso
      ? new Date(`${iso}T12:00`).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        })
      : "";
  return comments.length
    ? comments
        .map((c) => {
          const meeting = c.kind === "meeting";
          const badge = meeting ? c.thread.split(" at ")[0] : "Reddit";
          const detail = meeting
            ? `${c.thread} · ${c.author} · paragraph ${c.row}`
            : `${c.author} on “${c.thread}” · row ${c.row}`;
          const topics = c.topics
            .slice(0, 4)
            .map((t) => `<span>${escapeHtml(t)}</span>`);
          if (c.topics.length > 4)
            topics.push(`<span>+${c.topics.length - 4} more</span>`);
          return `<article class="source-comment">
            <p class="comment-head"><span class="comment-badge${meeting ? " meeting" : ""}">${escapeHtml(badge)}</span> ${escapeHtml(date(c.date))}</p>
            ${commentText(c.text)}
            <p class="comment-topics" title="${escapeHtml(c.topics.join(", "))}">${topics.join("")}</p>
            <small>${escapeHtml(detail)}</small>
          </article>`;
        })
        .join("")
    : "<p>No matching comments.</p>";
}
function personStatistic(p) {
  const stat = p.statistic;
  if (!stat) return "";
  return `<aside class="person-statistic" aria-label="Related statistic">
      <span class="eyebrow">By the numbers</span>
      <p>${escapeHtml(stat.text)}</p>
      <a href="${escapeHtml(stat.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(stat.sourceLabel)} ↗</a>
    </aside>`;
}
function menu(type) {
  const isExpert = type === "experts",
    list = content[type],
    done = game[type];
  return `<span class="eyebrow">${isExpert ? "Specialized information" : "The people behind the plan"}</span>
    <h2 tabindex="-1">${isExpert ? "Consult experts" : "Choose people to interview"}</h2>
    <p>${isExpert ? "The people you met told you what this decision could mean for their lives. Now you can ask for specialized information. You may consult up to three experts. Experts will not tell you which option to choose." : `You have made your first choice. But a design that makes sense on a map may feel very different to someone who has to live with it. ${content.people.length} people want to talk with you. You only have time to meet three. Who do you want to hear from?`}</p>
    <p class="counter">${done.length} of 3 ${isExpert ? "optional consultations" : "interviews"} completed · Choose ${isExpert ? "an expert or move on" : "one person to meet next"}.</p>
    <div class="people-grid">${list
      .filter((p) => !done.some((d) => d.name === p.name))
      .map(
        (p) =>
          `<article class="person-card">
            <button class="person-choice" data-person="${escapeHtml(p.name)}" data-type="${type}">${portrait([...content.people, ...content.experts].findIndex((x) => x.name === p.name))}<h3>${escapeHtml(p.name)}</h3><span class="role">${escapeHtml(p.role)}</span><p>${escapeHtml(p.description)}</p><small>${escapeHtml((discussion.peopleTopics[p.name] || []).join(" · "))}</small></button>${personStatistic(p)}
          </article>`,
      )
      .join("")}
    </div>${isExpert ? `<div class="button-row">${button(done.length ? "Move on to public pressure →" : "No experts — move on →", "stop-experts", busy, "secondary")}</div>` : ""}`;
}
function dialogueBubbles(messages, name) {
  return messages
    .map(
      (m) =>
        `<div class="bubble ${m.role === "you" ? "you" : ""}"><small>${m.role === "you" ? "You" : escapeHtml(name)}</small><div class="${m.role === "you" ? "" : "markdown"}">${m.role === "you" ? escapeHtml(m.text) : renderMarkdown(dialogueNarrative(m.text))}</div></div>`,
    )
    .join("");
}
function interview() {
  const p = [...content.people, ...content.experts].find(
      (x) => x.name === game.active.name,
    ),
    index = [...content.people, ...content.experts].indexOf(p);
  const rec = game[game.active.type].find((x) => x.name === p.name);
  const next =
    game.active.type === "experts"
      ? "Choose another expert or move on"
      : game.people.length === 3
        ? "Move on to experts"
        : "Meet the next person";
  const backLabel =
    game.active.type === "experts"
      ? "Choose another expert"
      : "Choose another person";
  return `${!rec ? `<div class="button-row back-row"><button type="button" class="secondary" data-action="back-to-people" ${busy ? "disabled" : ""}><span aria-hidden="true">←</span>${escapeHtml(backLabel)}</button></div>` : ""}<div class="person-head">${portrait(index, true)}
      <div>
        <span class="eyebrow">A simulated conversation</span>
        <h2 tabindex="-1">${escapeHtml(p.name)}</h2>
        <span class="role">${escapeHtml(p.role)}</span>
      </div>
    </div>${personStatistic(p)}${sourceDiscussion(p.name)}<div class="dialogue">
      <div class="bubble quote">“${escapeHtml(p.intro)}”</div>${dialogueBubbles(game.conversation, p.name)}${busy ? '<div class="busy" role="status">Listening and composing a response…</div>' : ""}${!rec ? input(`What would you like to ask ${p.name}?`, "ask", `Ask ${p.name.split(" ")[0]} about what matters to you…`) : !rec.followup ? `<p class="micro">You may ask ${escapeHtml(p.name)} one brief follow-up, or ${game.active.type === "experts" ? "choose another expert or move on" : game.people.length === 3 ? "move on to experts" : "move on to your next person"}.</p>${input("One brief follow-up (optional)", "followup", "What would you like to clarify?")}<div class="button-row">${button(next + " →", "next-person", busy, "secondary")}</div>` : `<div class="button-row">${button(next + " →", "next-person", busy)}</div>`}
    </div>`;
}
function recommendationPanel() {
  const heading = `<span class="eyebrow">Your recommendation</span>
    <h2 tabindex="-1">Now, what should<br>Boston build?</h2>
    <p>Your original choice was ${game.initial} — ${escapeHtml(content.options.find((o) => o.id === game.initial).title)}.</p>`;
  if (!draftFinal) {
    return (
      heading +
      `${options()}<div class="button-row">${button("Keep my original choice", "keep", false, "secondary")}${button("Keep my choice, but amend it", "amend", false, "secondary")}
        </div>
        <div class="button-row">${button("Change my position →", "change", !selected || selected === game.initial)}
        </div>
        <p class="micro">To change your position, select a different option above. You can then add up to two amendments.</p>`
    );
  }
  return (
    heading +
    `<div class="package">
        <strong>Option ${draftFinal.option} · ${escapeHtml(content.options.find((o) => o.id === draftFinal.option).title)}</strong>${draftFinal.option === game.initial ? "Keeping your original base option" : "Changing your base option"}
      </div>
      <p class="micro">Select a base option below if you want to change it.</p>${options(draftFinal.option)}${amendments()}<p class="counter">${draftFinal.amendments.length} of 2 amendments selected</p>
      <div class="button-row">${button("Confirm recommendation →", "confirm-package")}${button("Back", "back-final", false, "secondary")}
      </div>`
  );
}

function panel() {
  switch (game.stage) {
    case "opening":
      return `<span class="eyebrow">Your role · Youth planning fellow</span>
        <h2 tabindex="-1">Who gets the street?</h2>
        <div class="source-opening">${content.opening
          .split("\n")
          .slice(1, 5)
          .map((t) => `<p>${escapeHtml(t)}</p>`)
          .join("")}
        </div>
        <p>If you had to decide right now, what should Boston build: A, B, or C?</p>${options()}<div class="button-row">${button("Make my first choice →", "initial", !selected)}
        </div>`;
    case "priorities":
      return `<h2 tabindex="-1">What matters most<br>in your decision?</h2>
        <p>Choose two. These are your starting priorities; your perspective may evolve as you listen.</p>
        <div class="chip-grid">${content.priorities.map((p, i) => `<button class="chip ${selectedPriorities.includes(i) ? "selected" : ""}" data-priority="${i}" aria-pressed="${selectedPriorities.includes(i)}">${escapeHtml(p)}</button>`).join("")}
        </div>
        <p class="counter">${selectedPriorities.length} of 2 selected</p>
        <div class="button-row">${button("Meet the neighbors →", "priorities", selectedPriorities.length !== 2)}
        </div>`;
    case "people":
      return menu("people");
    case "experts":
      return menu("experts");
    case "interview":
      return interview();
    case "pressure": {
      const event = content.events[game.initial];
      return `<span class="eyebrow orange">Public pressure · A simulated event</span>
        <h2 tabindex="-1">Respond to public pressure</h2>
        <div class="event">${escapeHtml(event.story)}
        </div>
        <p>What do you do? This response is provisional; you will choose your final recommendation later.</p>${event.choices.map((c, i) => `<button class="option-card ${pressureChoice === i ? "selected" : ""}" data-pressure="${i}" aria-pressed="${pressureChoice === i}"><span class="letter">${i + 1}</span><span><p>${escapeHtml(c)}</p></span></button>`).join("")}${input("Choose a response above, or write your own. What is your reason?", "pressure", "Explain your response, or write a different reaction…", pressureChoice !== null ? '<p class="micro">Your selected response is recorded with your explanation.</p>' : "")}`;
    }
    case "pressureReason":
      return `<span class="eyebrow orange">Your response under pressure</span>
        <h2 tabindex="-1">What’s behind your response?</h2>
        <div class="bubble you">${escapeHtml(game.pressure.response)}
        </div>${input("Why did you choose that response?", "pressure-reason", "A brief explanation, “unsure,” or “pass” is fine.")}`;
    case "synthesis":
      return `<h2 tabindex="-1">What have you heard?</h2>${game.synthesis ? `<div class="text-block markdown">${renderMarkdown(game.synthesis)}</div>${input("What do you think now? After everything you’ve heard, what feels most important to you now? Did anything reinforce, complicate, or change how you think about your original choice?", "reflection")}` : retryPanel("synthesis", "Bring together the perspectives you actually heard.")}`;
    case "final":
      return recommendationPanel();
    case "benefits":
      return `<span class="eyebrow">Consider the consequences · ${game.benefits.length + 1} of 3</span>
        <h2 tabindex="-1">Who benefits?<br>Who carries the costs?</h2>${packageSummary()}${input(benefitQuestions[game.benefits.length], "benefit", "Your thoughts, “unsure,” or “pass”…")}<div class="button-row">${button("Revise recommendation", "revise", busy, "secondary")}
        </div>`;
    case "mitigation":
      return `<span class="eyebrow">Before the city moves forward</span><h2 tabindex="-1">Make your commitments clear.</h2>${packageSummary()}${
        game.mitigationReview
          ? `<div class="text-block markdown">${renderMarkdown(mitigationNarrative(game.mitigationReview))}
        </div>
        <p>Do you want to include any changes from your reflections? Review and confirm your whole package; nothing is added automatically.</p>
        <div class="button-row">${button("Revise recommendation", "revise", busy, "secondary")}${button("Keep this package · see five years later →", "implement", busy)}
        </div>`
          : retryPanel(
              "mitigation",
              "Review possible changes raised in your reflections before implementing.",
            )
      }`;
    case "ending":
      return `<span class="eyebrow orange">Five years later</span><h2 tabindex="-1">Your street, five years later</h2>${packageSummary()}<p class="quote">${endingTransition}</p>${game.ending ? `<div class="text-block markdown">${renderMarkdown(endingNarrative(game.ending))}</div>${button("Continue →", "post-survey", busy)}` : retryPanel("ending", "Returning to the avenue…")}`;
    case "preSurvey":
    case "feedback":
      return surveyPanel();
    default:
      return "";
  }
}
function retryPanel(kind, label) {
  return `<p>${escapeHtml(label)}</p>${busy ? '<div class="busy" role="status">Composing a response…</div>' : button("Continue →", `generate-${kind}`)}`;
}
function taskWorkspace() {
  const focused = [
    "priorities",
    "experts",
    "interview",
    "pressure",
    "pressureReason",
    "benefits",
    "mitigation",
  ].includes(game.stage);
  const task = `<section class="panel" aria-label="Current game step">${panel()}</section>`;
  return focused
    ? `<div class="task-workspace" data-task-stage="${game.stage}">${task}<details class="task-map"><summary>View your block & proposal</summary>${visual()}</details></div>`
    : `<div class="workspace" data-task-stage="${game.stage}">${visual()}${task}</div>`;
}
function render() {
  disposeBlockPlay();
  disposeBlockPlay = () => {};
  voiceControls?.sync();
  sectionExplorer.unmount();
  if (explorerOpen) {
    app.innerHTML = '<div id="section-explorer-root"></div>';
    sectionExplorer.mount($("#section-explorer-root"));
  } else if (game.stage === "welcome") {
    app.innerHTML = welcome();
  } else if (game.stage === "complete") {
    app.innerHTML = `${stepper()}<section class="complete">
        <h1>Thanks for playing<br>the game!</h1>
        <p>Your choices and field notes are saved on this device.</p>${packageSummary()}
        <div class="button-row" style="justify-content:center">${button("Read my field notes", "notes", false, "secondary")}${button("Play again ↗", "restart")}
        </div>
      </section>${footer()}`;
  } else app.innerHTML = `${stepper()}${taskWorkspace()}${footer()}`;
  if (testPlay)
    app.insertAdjacentHTML(
      "afterbegin",
      testPlayReady
        ? `<p class="micro collection-notice">Admin test play · Excluded from study collection</p>`
        : `<div class="micro collection-notice">
            <p>Test play needs an active admin session. <a href="/admin">Sign in to Admin</a> to continue testing.</p>${button("Switch to regular play", "exit-test-play", false, "secondary")}
          </div>`,
    );
  voiceControls?.mount();
  bind();
  const blockRoot = $("#block-play-root");
  if (blockRoot)
    disposeBlockPlay = mountBlockPlay(blockRoot, {
      block: game.frozen ? game.final.block : game.block,
      content,
      state: game,
      selectedAmendments:
        draftFinal?.amendments || game.final?.amendments || [],
      focus: game.featureFocus,
      onDetailsChange(open) {
        if (game.proposalDetailsOpen !== open) {
          game.proposalDetailsOpen = open;
          save();
        }
      },
      onFocus(id) {
        if (game.featureFocus !== id) {
          game.featureFocus = id;
          save();
        }
      },
      onAsk(name, feature) {
        if (busy) return;
        if (game.stage === "people") {
          game.active = { name, type: "people" };
          game.conversation = [];
          game.stage = "interview";
        }
        draft = feature.question;
        save();
        render();
        $("#answer")?.focus();
        $("#answer")?.scrollIntoView({ block: "center", behavior: "smooth" });
      },
      onAmend(id) {
        if (busy || game.frozen || game.stage !== "final") return;
        rememberDraft();
        draftFinal ||= {
          option: selected || game.final?.option || game.initial,
          amendments: [...(game.final?.amendments || [])],
        };
        try {
          draftFinal.amendments = addAmendment(draftFinal.amendments, id);
        } catch (error) {
          toast(error.message);
        }
        render();
      },
    });
  reveal.sync();
  mountOutcomeStreet();
  $("#note-count").textContent = game.notes.length;
}
function mountOutcomeStreet() {
  const root = $("#street-reveal");
  if (!root) return outcomeStreet?.releaseOutcomeThree();
  const final = game.final;
  import("./outcome-three.js")
    .then((module) => {
      outcomeStreet = module;
      if (root.isConnected)
        module.attachOutcomeThree(root, final, {
          pins: outcomePins().map(({ id, label, layer }) => ({
            id,
            label,
            layer,
          })),
          explore: outcomeExplore,
          focus: outcomeFocus,
          onPin(id) {
            outcomeFocus = id;
            render();
          },
        });
    })
    .catch(() => {});
}
function bindLaneInfo(el) {
  el.setAttribute("aria-haspopup", "dialog");
  el.setAttribute("aria-controls", "lane-info");
  const show = (event) => {
    const info = {
      Bus: "Dedicated bus space separates buses from general traffic. Intersections and bottlenecks still affect reliability.",
      Bike: "Bike space supports cycling. Its extent competes with other uses of this limited street.",
      Traffic:
        "General traffic carries drivers, workers, and families. Allocating more space here leaves less for other improvements.",
      "Traffic + bus":
        "Buses share general traffic space and remain affected by congestion.",
      Walk: "Sidewalks and crossings support walking, access to transit, and neighborhood life.",
      Curb: "The curb serves parking, deliveries, loading, and pickup. These uses compete for the same street edge.",
    };
    const target = $("#lane-info");
    if (target) {
      const name = el.dataset.lane;
      const comparison =
        name === "Curb"
          ? " C keeps more of this space than B."
          : name === "Bike" || name === "Walk"
            ? " B gives more room to this use than C."
            : name === "Bus"
              ? " Both B and C include center-running bus priority; retaining more access in C limits the improvements possible."
              : "";
      const labels = {
        Bus: "Bus priority",
        Bike: "Biking",
        Traffic: "General traffic",
        "Traffic + bus": "Shared traffic and buses",
        Walk: "Walking & public space",
        Curb: "Parking & loading",
      };
      target.querySelector("#lane-info-title").textContent =
        labels[name] || name;
      const option = ["ending", "feedback"].includes(game.stage)
        ? game.final.option
        : preview;
      target.querySelector("#lane-info-text").textContent =
        (info[name] || "") + (option === "A" ? "" : comparison);
      target.showPopover();
      const bounds = el.getBoundingClientRect();
      const width = target.getBoundingClientRect().width;
      const height = target.getBoundingClientRect().height;
      const x = event?.clientX || bounds.left + bounds.width / 2;
      const y = event?.clientY || bounds.top + bounds.height / 2;
      target.style.left = `${Math.max(12, Math.min(x - width / 2, window.innerWidth - width - 12))}px`;
      target.style.top = `${Math.max(12, Math.min(y + 16, window.innerHeight - height - 12))}px`;
      target.querySelector("button").onclick = () => {
        target.hidePopover();
        el.focus({ preventScroll: true });
      };
    }
  };
  el.onclick = show;
  el.onkeydown = (e) => {
    if (["Enter", " "].includes(e.key)) {
      e.preventDefault();
      show();
    }
  };
}

function bind() {
  $("#street-reveal-range")?.addEventListener("input", (e) =>
    reveal.set(e.target.value),
  );
  const revealScene = $(".reveal-scene");
  if (revealScene && !$(".street-reveal.is-exploring"))
    dragReveal(revealScene, reveal);
  const exploreOutcome = (on) => {
    outcomeExplore = on;
    if (on) reveal.set(100);
    else outcomeFocus = null;
  };
  app.querySelectorAll("[data-outcome-explore]").forEach(
    (el) =>
      (el.onclick = () => {
        exploreOutcome(el.dataset.outcomeExplore === "on");
        render();
      }),
  );
  app.querySelectorAll("[data-outcome-focus]").forEach(
    (el) =>
      (el.onclick = () => {
        const id = el.dataset.outcomeFocus;
        outcomeFocus = id && id !== outcomeFocus ? id : null;
        if (outcomeFocus) exploreOutcome(true);
        render();
      }),
  );
  app.querySelectorAll("[data-outcome-camera]").forEach(
    (el) =>
      (el.onclick = () => {
        outcomeFocus = null;
        render();
        outcomeStreet?.presetOutcomeThree(el.dataset.outcomeCamera);
      }),
  );
  app
    .querySelectorAll("[data-action]")
    .forEach((el) => (el.onclick = () => action(el.dataset.action)));
  app.querySelectorAll("[data-preview]").forEach(
    (el) =>
      (el.onclick = () => {
        rememberDraft();
        preview = el.dataset.preview;
        render();
      }),
  );
  app.querySelectorAll("[data-lane]").forEach(bindLaneInfo);
  app.querySelectorAll("[data-option]").forEach(
    (el) =>
      (el.onclick = () => {
        selected = el.dataset.option;
        preview = selected;
        if (draftFinal) draftFinal.option = selected;
        render();
      }),
  );
  app.querySelectorAll("[data-priority]").forEach(
    (el) =>
      (el.onclick = () => {
        const id = Number(el.dataset.priority);
        if (selectedPriorities.includes(id))
          selectedPriorities = selectedPriorities.filter((x) => x !== id);
        else if (selectedPriorities.length < 2) selectedPriorities.push(id);
        else
          return toast(
            "Choose exactly two priorities. Deselect one to choose another.",
          );
        render();
      }),
  );
  app.querySelectorAll("[data-person]").forEach(
    (el) =>
      (el.onclick = () => {
        game.active = { name: el.dataset.person, type: el.dataset.type };
        game.featureFocus =
          featuresForBlock(game.block).find((f) =>
            f.people.includes(game.active.name),
          )?.id || game.featureFocus;
        game.conversation = [];
        go("interview");
      }),
  );
  app.querySelectorAll("[data-pressure]").forEach(
    (el) =>
      (el.onclick = () => {
        rememberDraft();
        pressureChoice = Number(el.dataset.pressure);
        render();
      }),
  );
  app.querySelectorAll("[data-amendment]").forEach(
    (el) =>
      (el.onchange = () => {
        try {
          draftFinal.amendments = addAmendment(
            draftFinal.amendments,
            Number(el.dataset.amendment),
          );
        } catch (e) {
          toast(e.message);
        }
        render();
      }),
  );
  app.querySelectorAll("[data-rating]").forEach(
    (el) =>
      (el.onclick = () => {
        rating = Number(el.dataset.rating);
        render();
      }),
  );
  app.querySelectorAll("form[data-submit]").forEach(
    (form) =>
      (form.onsubmit = (e) => {
        e.preventDefault();
        if (busy) return;
        const value = new FormData(form).get("answer");
        submit(form.dataset.submit, String(value || "").trim()).catch((e) =>
          toast(e.message),
        );
      }),
  );
  app.querySelectorAll("[data-comment-search]").forEach((el) => {
    el.oninput = () => {
      const query = el.value.trim().toLowerCase();
      const matches = query
        ? discussion.comments
            .filter((c) =>
              `${c.text} ${c.topics.join(" ")} ${c.author} ${c.thread}`
                .toLowerCase()
                .includes(query),
            )
            .slice(0, 30)
        : relatedComments(discussion, el.dataset.commentSearch);
      el.closest("details").querySelector("[data-comment-results]").innerHTML =
        commentCards(matches);
    };
  });
  $("#answer")?.addEventListener("input", (e) => {
    draft = e.target.value;
  });
}
function rememberDraft() {
  if ($("#answer")) draft = $("#answer").value;
}
async function api(kind, extra = {}) {
  if (testPlay && !testPlayReady)
    throw Error("Sign in to Admin to continue testing.");
  busy = true;
  render();
  try {
    const res = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, state: game, ...extra }),
    });
    const data = await res.json();
    if (!res.ok) throw Error(data.error || "Unable to complete this response.");
    return data.text;
  } finally {
    busy = false;
  }
}
async function generate(kind) {
  try {
    const t = await api(kind);
    if (kind === "synthesis") {
      game.synthesis = t;
      note("", t);
    }
    if (kind === "mitigation") game.mitigationReview = t;
    if (kind === "ending") {
      game.ending = endingNarrative(t);
      note("Five years later", game.ending);
    }
    save();
    render();
  } catch (e) {
    render();
    toast(e.message);
  }
}
async function action(actionName) {
  if (actionName === "exit-test-play") {
    localStorage.removeItem(testPlayPreference);
    location.reload();
    return;
  }
  if (actionName === "replay-street") {
    reveal.play();
    return;
  }
  if (busy) return;
  if (testPlayReady && actionName.startsWith("test-skip-")) {
    const type = actionName.slice("test-skip-".length);
    if (type === "rating") return answerSurvey(5);
    if (type === "pressure") pressureChoice ??= 0;
    return submit(type, "[Skipped in admin test play]", true);
  }
  if (actionName === "choose-block") {
    rememberDraft();
    explorerOpen = true;
    return render();
  }
  if (actionName === "post-survey")
    return startSurvey(game.stage === "preSurvey" ? "pre" : "post");
  if (actionName === "begin") {
    if (!game.preSurveyDone) return startSurvey("pre");
    explorerOpen = true;
    return render();
  }
  if (actionName === "initial" && selected) {
    note(
      "Your focus block",
      `Block ${game.block.number}: ${game.block.title} — ${game.block.topics.map((t) => `${t.label}: ${t.text}`).join(" ")}`,
    );
    game.initial = selected;
    note(
      "Your first choice",
      `${selected} — ${content.options.find((o) => o.id === selected).title}`,
    );
    return go("priorities");
  }
  if (actionName === "priorities" && selectedPriorities.length === 2) {
    game.priorities = [...selectedPriorities];
    note(
      "Your starting priorities",
      game.priorities.map((i) => content.priorities[i]).join(" · "),
    );
    return go("people");
  }
  if (actionName === "back-to-people") {
    if (
      !game.active ||
      game[game.active.type].some((x) => x.name === game.active.name)
    )
      return;
    const type = game.active.type;
    game.active = null;
    game.conversation = [];
    return go(type);
  }
  if (actionName === "next-person") {
    const type = game.active.type,
      record = game[type].find((x) => x.name === game.active.name);
    if (!record) return;
    record.resolved = true;
    game.active = null;
    if (type === "people")
      return go(game.people.length === 3 ? "experts" : "people");
    return go(game.experts.length === 3 ? "pressure" : "experts");
  }
  if (actionName === "stop-experts") return go("pressure");
  if (actionName === "keep") {
    game.final = {
      option: game.initial,
      amendments: [],
      block: game.block,
      confirmed: true,
    };
    return finishPackage();
  }
  if (actionName === "amend") {
    draftFinal = { option: game.initial, amendments: [] };
    render();
    return;
  }
  if (actionName === "change" && selected && selected !== game.initial) {
    draftFinal = { option: selected, amendments: [] };
    render();
    return;
  }
  if (actionName === "confirm-package" && validPackage(draftFinal)) {
    game.final = {
      ...structuredClone(draftFinal),
      block: game.block,
      confirmed: true,
    };
    draftFinal = null;
    return finishPackage();
  }
  if (actionName === "back-final") {
    draftFinal = null;
    render();
    return;
  }
  if (actionName === "revise") {
    game.returnStage = game.stage;
    draftFinal = {
      option: game.final.option,
      amendments: [...game.final.amendments],
    };
    game.mitigationResolved = false;
    game.mitigationReview = null;
    go("final");
    return;
  }
  if (actionName === "implement") {
    try {
      game.mitigationResolved = true;
      freeze(game);
      preview = game.final.option;
      reveal.set(0);
      note(
        "Frozen recommendation",
        `${game.final.option} — ${game.final.amendments.map((i) => content.amendments.find((a) => a.id === i).name).join("; ") || "Without amendments"}`,
      );
      go("ending");
      reveal.play();
      await generate("ending");
    } catch (e) {
      toast(e.message);
    }
    return;
  }
  if (actionName.startsWith("generate-")) return generate(actionName.slice(9));
  if (actionName === "notes") return openNotes();
  if (actionName === "restart") return restart();
}
function finishPackage() {
  note(
    "Recommendation",
    `${game.final.option} — ${game.final.amendments.map((i) => content.amendments.find((a) => a.id === i).name).join("; ") || "Without amendments"}`,
  );
  const returnStage = game.returnStage;
  game.returnStage = null;
  game.mitigationReview = null;
  if (returnStage === "mitigation") {
    go("mitigation");
    generate("mitigation");
  } else go("benefits");
}
async function submit(type, text, skipped = false) {
  if (type === "survey" || type === "rating")
    return answerSurvey(type === "rating" ? rating : text);
  if (!text) return;
  if (type === "ask" || type === "followup") {
    const followup = type === "followup",
      record = game[game.active.type].find((x) => x.name === game.active.name);
    if (followup && (!record || record.followup)) return;
    const question = text,
      person = game.active.name;
    draft = text;
    try {
      const answer = skipped
        ? "Interview question skipped."
        : await api("dialogue", {
            person,
            question,
            followup,
            history: game.conversation,
          });
      game.conversation.push(
        { role: "you", text: question },
        { role: "speaker", text: answer },
      );
      if (!followup)
        game[game.active.type].push({
          name: person,
          question,
          answer,
          resolved: false,
          followup: null,
        });
      else {
        record.followup = { question, answer };
        record.resolved = false;
      }
      note(
        `${person}${followup ? " · Follow-up" : ""}`,
        `You: ${question}\n\n${person}: ${answer}`,
      );
      draft = "";
      save();
      render();
    } catch (e) {
      render();
      toast(e.message);
    }
    return;
  }
  if (type === "pressure") {
    const choice =
      pressureChoice !== null
        ? content.events[game.initial].choices[pressureChoice]
        : null;
    game.pressure = { response: choice || text, reason: choice ? text : null };
    if (
      !choice &&
      /\b(because|since|so that|as I|I think|I worry)\b/i.test(text)
    )
      game.pressure.reason = text;
    note("Public pressure · Response", game.pressure.response);
    if (!game.pressure.reason) return go("pressureReason");
    note("Public pressure · Reason", game.pressure.reason);
    go("synthesis");
    return generate("synthesis");
  }
  if (type === "pressure-reason") {
    game.pressure.reason = text;
    note("Public pressure · Reason", text);
    go("synthesis");
    return generate("synthesis");
  }
  if (type === "reflection") {
    game.reflection = text;
    note("Your reflection", text);
    selected = null;
    return go("final");
  }
  if (type === "benefit") {
    note(benefitQuestions[game.benefits.length], text);
    game.benefits.push(text);
    if (game.benefits.length < 3) return go("benefits");
    go("mitigation");
    return generate("mitigation");
  }
}
function activeSurveyQuestions(phase) {
  return questionsForSurvey(
    surveys,
    phase,
    {
      people: (game.people || []).map(({ name }) => name),
      experts: (game.experts || []).map(({ name }) => name),
      priorities: game.priorities || [],
    },
    content.priorities,
  );
}
function conversationReminder(name) {
  const record = [...game.people, ...game.experts].find((p) => p.name === name);
  if (!record) return "";
  const follow = record.followup
    ? `<p><strong>Follow-up:</strong> ${escapeHtml(briefReply(record.followup.question))} — ${escapeHtml(briefReply(record.followup.answer))}</p>`
    : "";
  return `<div class="convo-summary"><p class="micro">Your conversation</p><p><strong>You:</strong> ${escapeHtml(briefReply(record.question))}</p><p><strong>${escapeHtml(name)}:</strong> ${escapeHtml(briefReply(record.answer))}</p>${follow}</div>`;
}
function surveyPanel() {
  const phase = game.stage === "preSurvey" ? "pre" : "post";
  game.surveyPhase = phase;
  game.surveyAnswers ||= [];
  const questions = activeSurveyQuestions(phase);
  const q = questions[game.surveyAnswers.length];
  if (!q)
    return `<h2>Ready to continue</h2>${button("Save and continue →", "post-survey", busy)}`;
  const priority = q.priorities?.length
    ? `<p><strong>Your priorities:</strong> ${q.priorities.map((item) => escapeHtml(item)).join(" · ")}</p><p class="micro">1 = Not at all · 10 = Very well</p>`
    : q.priority
      ? `<p><strong>Your priority:</strong> ${escapeHtml(q.priority)}</p><p class="micro">1 = Not at all · 10 = Very well</p>`
      : "";
  const summary =
    phase === "post" &&
    q.person &&
    !questions
      .slice(0, game.surveyAnswers.length)
      .some((item) => item.person === q.person)
      ? conversationReminder(q.person)
      : "";
  return `<span class="eyebrow">${phase === "pre" ? "Before you play" : "How was the experience?"} · ${game.surveyAnswers.length + 1} of ${questions.length}</span><h2>${escapeHtml(q.label)}</h2>${priority}${summary}${q.type === "rating" ? `<form data-submit="rating"><div class="rating">${Array.from({ length: 10 }, (_, i) => `<button type="button" data-rating="${i + 1}" class="${rating === i + 1 ? "selected" : ""}">${i + 1}</button>`).join("")}</div><button class="primary" ${rating && !busy ? "" : "disabled"}>Continue →</button>${skipQuestion("rating")}</form>` : input(q.label, "survey", "Your answer…")}${collectionNotice()}`;
}
async function startSurvey(phase) {
  game.sessionId ||= crypto.randomUUID();
  if (game.surveyPhase !== phase) {
    game.surveyPhase = phase;
    game.surveyAnswers = [];
  }
  const questions = activeSurveyQuestions(phase);
  if (!surveys[phase].enabled) game.surveyAnswers = [];
  go(phase === "pre" ? "preSurvey" : "feedback");
  if (game.surveyAnswers.length >= questions.length) await finishSurvey(phase);
}
async function answerSurvey(value) {
  if (busy || value === null || value === undefined || value === "") return;
  const phase = game.surveyPhase;
  const questions = activeSurveyQuestions(phase);
  const q = questions[game.surveyAnswers.length];
  if (!q) return finishSurvey(phase);
  game.surveyAnswers.push({ id: q.id, value });
  rating = null;
  save();
  if (game.surveyAnswers.length === questions.length) await finishSurvey(phase);
  else render();
}
async function finishSurvey(phase) {
  busy = true;
  try {
    // With no pre-game answers there is nothing to save. A disabled pre
    // survey must not make database availability a prerequisite for playing.
    // Post-game collection still saves the full record even with no questions.
    if (!testPlay && (phase === "post" || game.surveyAnswers.length > 0)) {
      const settingsResponse = await fetch("/api/surveys");
      if (!settingsResponse.ok)
        throw Error("Could not check response collection. Please retry.");
      const settings = await settingsResponse.json();
      if (settings.collectionAvailable === false)
        throw Error(
          "Could not check response collection. Your answers remain on this device; please retry.",
        );
      if (settings.collectionEnabled) {
        const response = await fetch("/api/surveys", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: game.sessionId,
            phase,
            version: surveys.version,
            answers: game.surveyAnswers,
            game: collectedGame(game, content),
          }),
        });
        if (!response.ok) {
          if (response.status === 413)
            throw Error(
              "This game record is too large to submit. Download your field notes to keep a copy.",
            );
          const failure = await response.json().catch(() => null);
          throw Error(
            failure?.error || "Could not save your responses. Please retry.",
          );
        }
      }
    }
    if (phase === "pre") {
      game.preSurveyDone = true;
      game.stage = "welcome";
      explorerOpen = true;
      save();
    } else {
      game.feedback = game.surveyAnswers.map((a) => a.value);
      go("complete");
    }
  } catch (error) {
    toast(error.message);
  } finally {
    busy = false;
    render();
  }
}
function openNotes() {
  modal(
    `<span class="eyebrow">Your notebook</span>
      <h2>Field notes</h2>
      <p class="micro">Saved on this device. Your words and the perspectives you heard.</p>${game.notes.length ? game.notes.map((n) => `<article class="note"><h3>${escapeHtml(n.title)}</h3><div class="markdown">${renderMarkdown(n.title === "Five years later" ? endingNarrative(n.text) : n.text)}</div></article>`).join("") : "<p>Your notes will appear here as you play.</p>"}<div class="button-row">${button("Download notes", "export", false, "secondary")}
      </div>`,
  );
  $('#modal [data-action="export"]').onclick = () => {
    const blob = new Blob(
      [game.notes.map((n) => `${n.title}\n${n.text}`).join("\n\n————\n\n")],
      { type: "text/plain" },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "blue-hill-field-notes.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}
$("#journal").onclick = openNotes;
$("#settings").onclick = () => {
  const dialogueStatus =
    status.ai === null
      ? "The game could not check the server’s dialogue status. Reload to check again."
      : status.ai
        ? "Claude dialogue is connected. Questions and game context are sent to Claude to generate responses."
        : "The server is running in offline preview mode. Configure CLAUDE_API_KEY on the server and restart it to enable live dialogue.";
  modal(
    `<span class="eyebrow">Game settings</span>
      <h2>Game settings</h2>
      <p>Your progress saves automatically in this browser. You can close the tab and come back to the current question.</p>
      <p>${dialogueStatus}</p>
      <p class="micro">All characters and outcomes are simulated. No answers are submitted to Boston or the MBTA.</p>
      <div class="button-row">${testPlay ? button("Switch to regular play", "exit-test-play") : ""}${button("Start a new game", "reset", false, "secondary")}
      </div>`,
  );
  if (testPlay)
    $('#modal [data-action="exit-test-play"]').onclick = () =>
      action("exit-test-play");
  $('#modal [data-action="reset"]').onclick = restart;
};
function restart() {
  modal(
    `<h2>Start a fresh visit?</h2>
      <p>This removes the current game and field notes from this browser. Download your notes first if you want to keep them.</p>
      <div class="button-row">${button("Start new game", "confirm-reset")}${button("Keep playing", "cancel-reset", false, "secondary")}
      </div>`,
  );
  $('#modal [data-action="cancel-reset"]').onclick = () => $("#modal").close();
  $('#modal [data-action="confirm-reset"]').onclick = () => {
    reveal.set(100);
    game = fresh();
    selected = null;
    selectedPriorities = [];
    draftFinal = null;
    pressureChoice = null;
    rating = null;
    draft = "";
    $("#modal").close();
    save();
    render();
  };
}
render();
