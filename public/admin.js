const login = document.querySelector("#login"),
  settings = document.querySelector("#settings"),
  toggle = document.querySelector("#collection"),
  save = document.querySelector("#save"),
  collectionStatus = document.querySelector("#collection-status"),
  password = document.querySelector("#password"),
  visibility = document.querySelector("#password-visibility"),
  passwordError = document.querySelector("#password-error"),
  signoutTooltip = document.querySelector("#signout-tooltip"),
  status = document.querySelector("#status");
let current = false;
let signoutTimeout;
const allowSkipping = document.querySelector("#allow-skipping");
const testPlayPreference = "bha-admin-allow-skipping";
allowSkipping.addEventListener("change", () => {
  if (allowSkipping.checked) localStorage.setItem(testPlayPreference, "on");
  else localStorage.removeItem(testPlayPreference);
});
const editor = document.querySelector("#survey-editor"),
  fields = document.querySelector("#survey-fields"),
  enabled = document.querySelector("#survey-enabled"),
  priorityRatings = document.querySelector("#priority-ratings"),
  questions = document.querySelector("#questions"),
  addQuestion = document.querySelector("#add-question"),
  saveQuestions = document.querySelector("#save-questions"),
  questionStatus = document.querySelector("#question-status"),
  phases = [...editor.querySelectorAll("[data-phase]")];
let survey,
  phase = "pre";

function feedback(target, message, error = false) {
  target.classList.toggle("error-message", error);
  target.textContent = message;
}

function showPassword(show) {
  password.type = show ? "text" : "password";
  const label = show ? "Hide password" : "Show password";
  visibility.setAttribute("aria-label", label);
  visibility.title = label;
}

function loginError(message, invalid = false) {
  password.setAttribute("aria-invalid", String(invalid));
  passwordError.textContent = message;
}

showPassword(false);
visibility.addEventListener("click", () =>
  showPassword(password.type === "password"),
);
password.addEventListener("input", () => loginError(""));

function questionChanged() {
  saveQuestions.disabled = false;
  saveQuestions.textContent = "Save questions";
  feedback(questionStatus, "");
}

function renderQuestions() {
  const active = survey[phase];
  for (const button of phases)
    button.setAttribute("aria-pressed", String(button.dataset.phase === phase));
  enabled.checked = active.enabled;
  priorityRatings.closest("label").hidden = phase !== "post";
  priorityRatings.checked = active.priorityRatings === true;
  questions.replaceChildren();
  if (!active.questions.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "No questions yet.";
    questions.append(empty);
  }
  active.questions.forEach((question, index) => {
    const row = document.createElement("div");
    row.className = "question";
    row.innerHTML = `
      <label>Question ${index + 1}<textarea rows="2" required></textarea></label>
      <div class="question-actions">
        <label>Answer type
          <select>
            <option value="text">Written answer</option>
            <option value="rating">Rating (1–10)</option>
          </select>
        </label>
        <button type="button" class="quiet" aria-label="Remove question ${index + 1}">Remove</button>
      </div>`;
    const prompt = row.querySelector("textarea");
    const type = row.querySelector("select");
    prompt.value = question.label;
    type.value = question.type;
    prompt.addEventListener("input", () => {
      prompt.removeAttribute("aria-invalid");
      question.label = prompt.value;
      questionChanged();
    });
    type.addEventListener("change", () => {
      question.type = type.value;
      questionChanged();
    });
    row.querySelector("button").addEventListener("click", () => {
      active.questions.splice(index, 1);
      renderQuestions();
      questionChanged();
      (questions.querySelectorAll("textarea")[index] || addQuestion).focus();
    });
    questions.append(row);
  });
  addQuestion.disabled = active.questions.length >= 30;
}

for (const button of phases)
  button.addEventListener("click", () => {
    phase = button.dataset.phase;
    renderQuestions();
  });
enabled.addEventListener("change", () => {
  survey[phase].enabled = enabled.checked;
  questionChanged();
});
priorityRatings.addEventListener("change", () => {
  survey.post.priorityRatings = priorityRatings.checked;
  questionChanged();
});
addQuestion.addEventListener("click", () => {
  survey[phase].questions.push({
    id: crypto.randomUUID(),
    label: "",
    type: "text",
  });
  renderQuestions();
  questionChanged();
  [...questions.querySelectorAll("textarea")].at(-1).focus();
});
editor.addEventListener("submit", async (event) => {
  event.preventDefault();
  for (const candidate of ["pre", "post"]) {
    const blank = survey[candidate].questions.findIndex(
      ({ label }) => !label.trim(),
    );
    if (blank === -1) continue;
    phase = candidate;
    renderQuestions();
    feedback(questionStatus, "Enter a prompt for each question.", true);
    const prompt = questions.querySelectorAll("textarea")[blank];
    prompt.setAttribute("aria-invalid", "true");
    prompt.focus();
    return;
  }
  fields.disabled = true;
  saveQuestions.textContent = "Saving…";
  feedback(questionStatus, "");
  try {
    survey = await request("/api/admin/questions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(survey),
    });
    renderQuestions();
    saveQuestions.disabled = true;
    saveQuestions.textContent = "✓ Questions saved";
  } catch (error) {
    saveQuestions.textContent = "Save questions";
    if (settings.hidden) loginError(error.message);
    else
      feedback(
        questionStatus,
        error.status === 404
          ? "Survey editing requires the updated game server."
          : error.message,
        true,
      );
  } finally {
    fields.disabled = false;
  }
});
async function request(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    cache: "no-store",
    ...options,
  });
  const body = await response.json();
  if (!response.ok) {
    if (response.status === 401) {
      settings.hidden = true;
      login.hidden = false;
    }
    throw Object.assign(Error(body.error || "Request failed. Please retry."), {
      status: response.status,
    });
  }
  return body;
}
function show(value) {
  current = value.collectionEnabled;
  toggle.checked = current;
  document.querySelector("#state").textContent = current ? "On" : "Off";
  document.querySelector("#migration").hidden = !value.needsMigration;
  toggle.disabled = !!value.needsMigration;
  save.disabled = true;
  save.textContent = "Save collection setting";
  login.hidden = true;
  allowSkipping.checked = localStorage.getItem(testPlayPreference) === "on";
  settings.hidden = false;
}
async function load() {
  try {
    const value = await request("/api/admin/settings");
    feedback(collectionStatus, "");
    show(value);
    feedback(status, "");
    await loadQuestions(value.survey);
  } catch (error) {
    feedback(status, "");
    if (settings.hidden) login.hidden = false;
    if (error.status !== 401) loginError(error.message);
  }
}
async function loadQuestions(config) {
  fields.disabled = true;
  feedback(questionStatus, "Loading questions…");
  try {
    const { version, pre, post } = config ?? (await request("/api/surveys"));
    if (
      typeof version !== "string" ||
      !Array.isArray(pre?.questions) ||
      !Array.isArray(post?.questions)
    )
      throw Error(
        "Survey questions are unavailable. Reload Admin and try again.",
      );
    survey = { version, pre, post };
    renderQuestions();
    saveQuestions.disabled = true;
    saveQuestions.textContent = "Save questions";
    feedback(questionStatus, "");
    fields.disabled = false;
  } catch (error) {
    feedback(questionStatus, error.message, true);
  }
}
login.addEventListener("submit", async (event) => {
  event.preventDefault();
  signoutTooltip.textContent = "";
  const button = login.querySelector('button[type="submit"]');
  button.disabled = true;
  loginError("");
  feedback(status, "Signing in…");
  showPassword(false);
  try {
    await request("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: password.value }),
    });
    password.value = "";
    await load();
  } catch (error) {
    feedback(status, "");
    loginError(error.message, error.status === 401);
    if (error.status === 401) password.focus();
  } finally {
    button.disabled = false;
  }
});
toggle.addEventListener("change", () => {
  document.querySelector("#state").textContent = toggle.checked ? "On" : "Off";
  save.disabled = toggle.checked === current;
  save.textContent = "Save collection setting";
  feedback(collectionStatus, "");
});
document
  .querySelector("#controls")
  .addEventListener("submit", async (event) => {
    event.preventDefault();
    save.disabled = true;
    toggle.disabled = true;
    save.textContent = "Saving…";
    feedback(collectionStatus, "");
    try {
      show(
        await request("/api/admin/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ collectionEnabled: toggle.checked }),
        }),
      );
      save.textContent = "✓ Collection setting saved";
    } catch (error) {
      save.textContent = "Save collection setting";
      if (settings.hidden) loginError(error.message);
      else feedback(collectionStatus, error.message, true);
      save.disabled = false;
    } finally {
      toggle.disabled = false;
    }
  });
document.querySelector("#logout").addEventListener("click", async () => {
  try {
    await request("/api/admin/logout", { method: "POST" });
    localStorage.removeItem(testPlayPreference);
    settings.hidden = true;
    login.hidden = false;
    feedback(status, "");
    loginError("");
    password.focus();
    clearTimeout(signoutTimeout);
    signoutTooltip.textContent = "Signed out";
    signoutTimeout = setTimeout(() => {
      signoutTooltip.textContent = "";
    }, 5000);
  } catch (error) {
    if (settings.hidden) loginError(error.message);
    else feedback(status, error.message, true);
  }
});
await load();
