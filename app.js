const PAPER_LIMITS = { "1": 60 * 60, "2": 150 * 60 };
const PAPER_KEY = "econ-practice-paper";
const PRACTICE_TIMER_KEY = "econ-practice-topic-timer";
const BOOKMARK_KEY = "econ-practice-bookmarks";
const PAPER_THEME_KEY = "econ-practice-paper-theme";
const DSE_REF = /DSE(20\d{2})\/P([12])\/Q(\d+)/i;

const state = {
  catalog: null,
  mode: "mcq",
  subject: "Both",
  topic: "all",
  shuffle: false,
  pool: [],
  index: 0,
  reviewing: false,
  pending: null,
  attempts: loadAttempts(),
  wrongBank: loadWrongBank(),
  bookmarks: loadBookmarks(),
  paperTheme: loadPaperTheme(),
  paperIndex: new Map(),
  paperYears: [],
  paperSession: loadPaperSession(),
  paperTimerId: null,
  paperLastTick: null,
  practiceTimer: loadPracticeTimer(),
  practiceTimerId: null,
  practiceLastTick: null,
  streak: loadStreak(),
  reports: loadReports(),
  reportTarget: null,
};

const $ = (id) => document.getElementById(id);

function loadAttempts() {
  try {
    return JSON.parse(localStorage.getItem("econ-practice") || "{}");
  } catch {
    return {};
  }
}

function saveAttempts() {
  localStorage.setItem("econ-practice", JSON.stringify(state.attempts));
}

function loadWrongBank() {
  try {
    return JSON.parse(localStorage.getItem("econ-practice-wrong") || "{}");
  } catch {
    return {};
  }
}

function saveWrongBank() {
  localStorage.setItem("econ-practice-wrong", JSON.stringify(state.wrongBank));
}

function loadStreak() {
  try {
    return JSON.parse(localStorage.getItem("econ-practice-streak") || "{}");
  } catch {
    return {};
  }
}

function saveStreak() {
  localStorage.setItem("econ-practice-streak", JSON.stringify(state.streak));
}

function loadReports() {
  try {
    return JSON.parse(localStorage.getItem("econ-practice-reports") || "[]");
  } catch {
    return [];
  }
}

function saveReports() {
  localStorage.setItem("econ-practice-reports", JSON.stringify(state.reports));
}

function loadBookmarks() {
  try {
    return JSON.parse(localStorage.getItem(BOOKMARK_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveBookmarks() {
  localStorage.setItem(BOOKMARK_KEY, JSON.stringify(state.bookmarks));
}

function loadPaperTheme() {
  try {
    const value = localStorage.getItem(PAPER_THEME_KEY);
    if (value === "light" || value === "dark" || value === "system") return value;
    return "system";
  } catch {
    return "system";
  }
}

function savePaperTheme() {
  localStorage.setItem(PAPER_THEME_KEY, state.paperTheme);
}

function systemPrefersDark() {
  return Boolean(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
}

function resolvedPaperTheme() {
  if (state.paperTheme === "system") return systemPrefersDark() ? "dark" : "light";
  return state.paperTheme;
}

function applyPaperTheme() {
  const dark = resolvedPaperTheme() === "dark";
  document.body.classList.toggle("paper-dark", dark);
  document.body.classList.toggle("paper-light", !dark);
  const button = $("paper-theme");
  if (button) {
    button.textContent = state.paperTheme === "system" ? "Auto" : dark ? "Dark" : "Light";
    button.title = state.paperTheme === "system"
      ? "Following device theme · tap to choose Light"
      : state.paperTheme === "light"
        ? "Light theme · tap for Dark"
        : "Dark theme · tap for Auto (device)";
  }
  const theme = getComputedStyle(document.body).getPropertyValue("--theme").trim() || (dark ? "#1c1e22" : "#f7f1ea");
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme);
}

function togglePaperTheme() {
  state.paperTheme = state.paperTheme === "system"
    ? "light"
    : state.paperTheme === "light"
      ? "dark"
      : "system";
  savePaperTheme();
  applyPaperTheme();
}

function watchSystemTheme() {
  if (!window.matchMedia) return;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => {
    if (state.paperTheme === "system") applyPaperTheme();
  };
  if (media.addEventListener) media.addEventListener("change", onChange);
  else if (media.addListener) media.addListener(onChange);
}

function bookmarkedQuestions() {
  if (!state.catalog) return [];
  return state.catalog.questions.filter((question) => state.bookmarks[question.id]);
}

function isBookmarked(question) {
  return Boolean(question && state.bookmarks[question.id]);
}

function toggleBookmark(question) {
  if (!question) return;
  if (state.bookmarks[question.id]) delete state.bookmarks[question.id];
  else state.bookmarks[question.id] = { at: new Date().toISOString() };
  saveBookmarks();
  renderScore();
  const button = $("bookmark-toggle");
  if (button) {
    button.classList.toggle("on", isBookmarked(question));
    button.textContent = isBookmarked(question) ? "Saved" : "Save";
  }
}

function questionPreview(question) {
  return (String(question.text || "").split("\n").find((line) => line.trim()) || question.source || question.id || "").slice(0, 180);
}

function showSaved() {
  const saved = bookmarkedQuestions();
  $("saved-hint").textContent = saved.length
    ? `${saved.length} saved on this device`
    : "Tap Save on a question to bookmark it.";
  $("saved-practice").disabled = !saved.length;
  $("saved-list").innerHTML = saved.map((question) => {
    const first = questionPreview(question);
    return `<button type="button" class="wrong-item" data-id="${escapeText(question.id)}"><small>${escapeText(question.subject)} · ${escapeText(question.topic)} · ${escapeText(question.kind.toUpperCase())}</small>${escapeText(first)}</button>`;
  }).join("");
  $("saved-list").querySelectorAll(".wrong-item").forEach((button) => {
    button.onclick = () => practiceBookmarks(button.dataset.id);
  });
  $("saved-dialog").showModal();
}

function practiceBookmarks(startId) {
  const saved = bookmarkedQuestions();
  if (!saved.length) return;
  const ids = saved.map((question) => question.id);
  state.reviewing = false;
  state.mode = saved.find((question) => question.id === startId)?.kind || saved[0].kind;
  setModeButtons();
  showPracticeControls(true);
  buildPool(ids);
  if (state.shuffle) shuffle(state.pool);
  if (startId) {
    const at = state.pool.findIndex((question) => question.id === startId);
    if (at >= 0) state.index = at;
  }
  $("saved-dialog").close();
  render();
}

function exportWrongs() {
  const wrong = wrongQuestions();
  if (!wrong.length) return;
  const lines = [
    "id,kind,subject,topic,source,yours,solution,preview",
    ...wrong.map((question) => {
      const saved = { ...state.wrongBank[question.id], ...attempt(question) };
      const yours = question.kind === "mcq" ? (saved.chosen || "") : (saved.draft || "").replaceAll("\n", " ");
      const solution = question.kind === "mcq" ? (question.answer || "") : "";
      const cells = [
        question.id,
        question.kind,
        question.subject,
        question.topic,
        question.source || "",
        yours,
        solution,
        questionPreview(question),
      ].map((value) => `"${String(value).replaceAll('"', '""')}"`);
      return cells.join(",");
    }),
  ];
  const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `econ-wrong-${localDateKey()}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function typingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function dialogOpen() {
  return Boolean(document.querySelector("dialog[open]"));
}

function handleShortcut(event) {
  if (typingTarget(event.target) || dialogOpen()) return;
  const key = event.key;
  if (key === "ArrowLeft") {
    event.preventDefault();
    $("prev").click();
    return;
  }
  if (key === "ArrowRight") {
    event.preventDefault();
    $("next").click();
    return;
  }
  if (key === "Enter") {
    event.preventDefault();
    if (!$("action").disabled) $("action").click();
    return;
  }
  const letter = key.toUpperCase();
  if (!["A", "B", "C", "D"].includes(letter)) return;
  const option = document.querySelector(`#stage [data-letter="${letter}"]`);
  if (!option) return;
  event.preventDefault();
  option.click();
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function shiftDateKey(key, days) {
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  return localDateKey(date);
}

function refreshStreakState() {
  const today = localDateKey();
  const streak = state.streak || {};
  streak.days = streak.days || {};
  const last = streak.lastQualified || "";
  if (last && last !== today && last !== shiftDateKey(today, -1)) {
    streak.count = 0;
  }
  state.streak = streak;
  saveStreak();
}

function noteAnsweredQuestion(questionId) {
  refreshStreakState();
  const today = localDateKey();
  const streak = state.streak;
  streak.days[today] = streak.days[today] || {};
  if (streak.days[today][questionId]) {
    renderStreak();
    return;
  }
  streak.days[today][questionId] = true;
  const answeredToday = Object.keys(streak.days[today]).length;
  if (answeredToday >= 10 && streak.lastQualified !== today) {
    const yesterday = shiftDateKey(today, -1);
    streak.count = streak.lastQualified === yesterday ? (streak.count || 0) + 1 : 1;
    streak.lastQualified = today;
  }
  saveStreak();
  renderStreak();
}

function renderStreak() {
  refreshStreakState();
  const today = localDateKey();
  const answeredToday = Object.keys(state.streak.days?.[today] || {}).length;
  const count = state.streak.count || 0;
  const label = $("streak");
  if (!label) return;
  label.textContent = `Streak ${count} · ${Math.min(answeredToday, 10)}/10 today`;
  label.classList.toggle("hot", answeredToday >= 10 || count > 0);
}

function loadPaperSession() {
  try {
    return JSON.parse(localStorage.getItem(PAPER_KEY) || "null");
  } catch {
    return null;
  }
}

function savePaperSession() {
  if (!state.paperSession) {
    localStorage.removeItem(PAPER_KEY);
    return;
  }
  localStorage.setItem(PAPER_KEY, JSON.stringify(state.paperSession));
}

function rememberWrong(question) {
  const saved = attempt(question);
  if (question.kind === "mcq") {
    if (saved.chosen && saved.chosen !== question.answer) {
      state.wrongBank[question.id] = { chosen: saved.chosen };
    } else if (saved.chosen === question.answer) {
      delete state.wrongBank[question.id];
    }
  } else if (saved.verdict === "wrong") {
    state.wrongBank[question.id] = { verdict: "wrong", draft: saved.draft || "" };
  } else if (saved.verdict === "right") {
    delete state.wrongBank[question.id];
  }
  saveWrongBank();
}

function migrateWrongBank() {
  let changed = false;
  for (const question of state.catalog.questions) {
    if (state.wrongBank[question.id]) continue;
    const saved = attempt(question);
    if (question.kind === "mcq" && saved.chosen && saved.chosen !== question.answer) {
      state.wrongBank[question.id] = { chosen: saved.chosen };
      changed = true;
    } else if (saved.verdict === "wrong") {
      state.wrongBank[question.id] = { verdict: "wrong", draft: saved.draft || "" };
      changed = true;
    }
  }
  if (changed) saveWrongBank();
}

function attempt(question) {
  if (inPaperMode() && state.paperSession) {
    return state.paperSession.answers[question.id] || {};
  }
  return state.attempts[question.id] || {};
}

function patch(question, fields) {
  if (inPaperMode() && state.paperSession) {
    state.paperSession.answers[question.id] = {
      ...(state.paperSession.answers[question.id] || {}),
      ...fields,
    };
    savePaperSession();
    return;
  }
  state.attempts[question.id] = { ...attempt(question), ...fields };
  saveAttempts();
}

function clearAttempt(question) {
  delete state.attempts[question.id];
  saveAttempts();
}

function inPaperMode() {
  return state.mode === "paper";
}

function paperActive() {
  return Boolean(state.paperSession && !state.paperSession.finished);
}

function paperReviewing() {
  return Boolean(state.paperSession && state.paperSession.finished);
}

function parseDseRef(question) {
  const blob = `${question.source || ""} ${question.text || ""}`;
  const match = blob.match(DSE_REF);
  if (!match) return null;
  return { year: match[1], paper: match[2], number: Number(match[3]) };
}

function normalizePaperText(question) {
  return String(question.text || "").replace(/\s+/g, " ").trim().slice(0, 400);
}

function partRank(question) {
  const text = String(question.text || "");
  const match = text.match(/^\s*\(([a-z])\)/i);
  if (match) return match[1].toLowerCase().charCodeAt(0) - 97;
  return 0;
}

function paperQuestionScore(question) {
  return (question.solution ? 4 : 0)
    + (question.pageImage ? 3 : 0)
    + ((question.diagrams && question.diagrams.length) ? 2 : 0)
    + (question.pdf ? 1 : 0)
    + Math.min(String(question.text || "").length, 500) / 500;
}

function buildPaperIndex() {
  // Paper 1: one entry per question number (1-45, no skips in the index keys we have).
  // Paper 2: keep distinct parts (different text) under the same Q number.
  const p1 = new Map(); // key -> Map(number -> entry)
  const p2 = new Map(); // key -> Map(normText -> entry)
  for (const question of state.catalog.questions) {
    const ref = parseDseRef(question);
    if (!ref) continue;
    const key = `${ref.year}-${ref.paper}`;
    const entry = { question, number: ref.number, part: partRank(question) };
    if (ref.paper === "1") {
      if (!p1.has(key)) p1.set(key, new Map());
      const byNumber = p1.get(key);
      const existing = byNumber.get(ref.number);
      if (!existing || paperQuestionScore(question) > paperQuestionScore(existing.question)) {
        byNumber.set(ref.number, entry);
      }
    } else {
      if (!p2.has(key)) p2.set(key, new Map());
      const byText = p2.get(key);
      const norm = normalizePaperText(question);
      const existing = byText.get(norm);
      if (!existing || paperQuestionScore(question) > paperQuestionScore(existing.question)) {
        byText.set(norm, entry);
      }
    }
  }
  state.paperIndex = new Map();
  const years = new Set();
  for (const [key, byNumber] of p1) {
    years.add(key.split("-")[0]);
    const list = [...byNumber.values()]
      .sort((a, b) => a.number - b.number)
      .map((entry) => entry.question);
    state.paperIndex.set(key, list);
  }
  for (const [key, byText] of p2) {
    years.add(key.split("-")[0]);
    const list = [...byText.values()]
      .sort((a, b) => a.number - b.number || a.part - b.part)
      .map((entry) => entry.question);
    state.paperIndex.set(key, list);
  }
  state.paperYears = [...years].sort();
}

function paperPool(year, paper) {
  return state.paperIndex.get(`${year}-${paper}`) || [];
}

function questions() {
  return state.catalog.questions.filter((question) => question.kind === state.mode);
}

function groups() {
  return state.catalog.syllabus[state.mode === "lq" ? "lq" : "mcq"];
}

function rankOf(topic) {
  const order = groups().flatMap((group) => group[2]);
  const index = order.indexOf(topic);
  return index === -1 ? 10000 : index;
}

function fillTopics() {
  if (inPaperMode()) return;
  const select = $("topic");
  const available = new Set(
    questions()
      .filter((question) => state.subject === "Both" || question.subject === state.subject)
      .map((question) => question.topic)
  );
  const previous = state.topic;
  select.replaceChildren();
  select.add(new Option("All topics", "all"));
  for (const [code, title, topics] of groups()) {
    const present = topics.filter((topic) => available.has(topic));
    if (!present.length) continue;
    const group = document.createElement("optgroup");
    group.label = `${code} · ${title}`;
    group.append(new Option(`All of ${code} · ${title}`, `group:${code}`));
    for (const topic of present) group.append(new Option(topic, `topic:${topic}`));
    select.append(group);
  }
  const values = [...select.options].map((option) => option.value);
  state.topic = values.includes(previous) ? previous : "all";
  select.value = state.topic;
}

function selectedTopics() {
  if (state.topic === "all") return null;
  if (state.topic.startsWith("group:")) {
    const code = state.topic.slice(6);
    const group = groups().find((item) => item[0] === code);
    return new Set(group ? group[2] : []);
  }
  if (state.topic.startsWith("topic:")) return new Set([state.topic.slice(6)]);
  return new Set([state.topic]);
}

function isGroup() {
  return state.topic.startsWith("group:");
}

function buildPool(ids) {
  let pool;
  if (ids) {
    const wanted = new Set(ids);
    pool = state.catalog.questions.filter((question) => wanted.has(question.id));
  } else {
    const allowed = selectedTopics();
    pool = questions().filter((question) => {
      if (state.subject !== "Both" && question.subject !== state.subject) return false;
      if (allowed && !allowed.has(question.topic)) return false;
      return true;
    });
    pool.sort((a, b) => rankOf(a.topic) - rankOf(b.topic));
  }
  if (!ids && (state.shuffle || isGroup())) shuffle(pool);
  state.pool = pool;
  state.index = 0;
  state.pending = null;
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
}

function current() {
  if (!state.pool.length) return null;
  state.index = Math.max(0, Math.min(state.index, state.pool.length - 1));
  return state.pool[state.index];
}

function questionById(id) {
  if (!id || !state.catalog) return null;
  return state.catalog.questions.find((question) => question.id === id) || null;
}

function wrongQuestions() {
  return Object.keys(state.wrongBank)
    .map((id) => questionById(id))
    .filter(Boolean);
}

function formatTime(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

function loadPracticeTimer() {
  try {
    const raw = JSON.parse(localStorage.getItem(PRACTICE_TIMER_KEY) || "null");
    if (!raw || typeof raw.remainingSeconds !== "number") return null;
    return {
      totalSeconds: Math.max(60, Math.floor(raw.totalSeconds || raw.remainingSeconds)),
      remainingSeconds: Math.max(0, Math.floor(raw.remainingSeconds)),
      running: false,
      done: Boolean(raw.done && raw.remainingSeconds <= 0),
    };
  } catch {
    return null;
  }
}

function savePracticeTimer() {
  if (!state.practiceTimer) {
    localStorage.removeItem(PRACTICE_TIMER_KEY);
    return;
  }
  localStorage.setItem(PRACTICE_TIMER_KEY, JSON.stringify({
    totalSeconds: state.practiceTimer.totalSeconds,
    remainingSeconds: state.practiceTimer.remainingSeconds,
    done: state.practiceTimer.done,
  }));
}

function stopPracticeTimerTick() {
  if (state.practiceTimerId) {
    clearInterval(state.practiceTimerId);
    state.practiceTimerId = null;
  }
  state.practiceLastTick = null;
}

function practiceTimerTone(seconds) {
  if (seconds <= 0) return "done";
  if (seconds <= 60) return "danger";
  if (seconds <= 5 * 60) return "warn";
  return "active";
}

function updatePracticeTimerChrome() {
  const chip = $("practice-timer");
  const live = $("timer-live");
  const toggle = $("timer-toggle");
  const mins = $("timer-mins");
  if (!chip || !live || !toggle) return;

  const timer = state.practiceTimer;
  chip.className = "timer-chip";
  live.className = "timer-live";

  if (!timer) {
    chip.textContent = "Timer";
    live.textContent = "Off";
    toggle.textContent = "Start";
    toggle.disabled = !(Number(mins?.value) > 0);
    document.querySelectorAll(".timer-presets button").forEach((button) => {
      button.classList.toggle("on", Number(button.dataset.mins) === Number(mins?.value));
    });
    return;
  }

  const label = formatTime(timer.remainingSeconds);
  const tone = practiceTimerTone(timer.remainingSeconds);
  chip.classList.add(tone);
  live.classList.add(timer.running ? "running" : tone);
  if (timer.done || timer.remainingSeconds <= 0) {
    chip.textContent = "Done";
    live.textContent = "Time's up";
    toggle.textContent = "Restart";
  } else if (timer.running) {
    chip.textContent = label;
    live.textContent = `${label} · running`;
    toggle.textContent = "Pause";
  } else {
    chip.textContent = label;
    live.textContent = `${label} · paused`;
    toggle.textContent = "Resume";
  }
  mins.value = String(Math.max(1, Math.round(timer.totalSeconds / 60)));
  document.querySelectorAll(".timer-presets button").forEach((button) => {
    button.classList.toggle("on", Number(button.dataset.mins) === Number(mins.value));
  });
}

function syncPracticeTimerElapsed() {
  const timer = state.practiceTimer;
  if (!timer || !timer.running || state.practiceLastTick == null) return false;
  const now = Date.now();
  const elapsed = Math.floor((now - state.practiceLastTick) / 1000);
  if (elapsed <= 0) return false;
  state.practiceLastTick += elapsed * 1000;
  timer.remainingSeconds = Math.max(0, timer.remainingSeconds - elapsed);
  if (timer.remainingSeconds <= 0) {
    timer.remainingSeconds = 0;
    timer.running = false;
    timer.done = true;
    stopPracticeTimerTick();
    return true;
  }
  return false;
}

function tickPracticeTimer() {
  const timer = state.practiceTimer;
  if (!timer || !timer.running || inPaperMode()) {
    stopPracticeTimerTick();
    return;
  }
  if (document.hidden) {
    syncPracticeTimerElapsed();
    timer.running = false;
    stopPracticeTimerTick();
    savePracticeTimer();
    updatePracticeTimerChrome();
    return;
  }
  const finished = syncPracticeTimerElapsed();
  savePracticeTimer();
  updatePracticeTimerChrome();
  if (finished && !$("timer-dialog").open) $("timer-dialog").showModal();
}

function startPracticeTimerTick() {
  stopPracticeTimerTick();
  if (!state.practiceTimer || !state.practiceTimer.running || inPaperMode() || document.hidden) return;
  state.practiceLastTick = Date.now();
  state.practiceTimerId = setInterval(tickPracticeTimer, 1000);
}

function pausePracticeTimer(keepRemaining = true) {
  const timer = state.practiceTimer;
  if (!timer) return;
  if (timer.running && keepRemaining) syncPracticeTimerElapsed();
  timer.running = false;
  stopPracticeTimerTick();
  savePracticeTimer();
  updatePracticeTimerChrome();
}

function setPracticeDurationMinutes(minutes) {
  const mins = Math.max(1, Math.min(180, Math.floor(Number(minutes) || 0)));
  if (!mins) return;
  state.practiceTimer = {
    totalSeconds: mins * 60,
    remainingSeconds: mins * 60,
    running: false,
    done: false,
  };
  stopPracticeTimerTick();
  savePracticeTimer();
  updatePracticeTimerChrome();
}

function clearPracticeTimer() {
  stopPracticeTimerTick();
  state.practiceTimer = null;
  savePracticeTimer();
  updatePracticeTimerChrome();
}

function togglePracticeTimer() {
  if (inPaperMode()) return;
  let timer = state.practiceTimer;
  if (!timer || timer.done || timer.remainingSeconds <= 0) {
    setPracticeDurationMinutes($("timer-mins").value);
    timer = state.practiceTimer;
  }
  if (!timer) return;
  if (timer.running) {
    pausePracticeTimer(true);
    return;
  }
  timer.running = true;
  timer.done = false;
  savePracticeTimer();
  startPracticeTimerTick();
  updatePracticeTimerChrome();
}

function openPracticeTimerDialog() {
  updatePracticeTimerChrome();
  $("timer-dialog").showModal();
}

function syncPaperAnswersToPractice() {
  const session = state.paperSession;
  if (!session) return;
  for (const question of state.pool) {
    const saved = session.answers[question.id];
    if (!saved) continue;
    if (question.kind === "mcq" && saved.chosen) {
      state.attempts[question.id] = { ...(state.attempts[question.id] || {}), chosen: saved.chosen };
      rememberWrong(question);
    } else if (question.kind === "lq") {
      state.attempts[question.id] = {
        ...(state.attempts[question.id] || {}),
        draft: saved.draft || "",
        revealed: true,
        verdict: saved.verdict,
      };
      if (saved.verdict) rememberWrong(question);
    }
  }
  saveAttempts();
}

function paper1ExpectedCount(year) {
  // Official HKDSE: 40 MCQs in 2012–2013, 45 from 2014 onwards.
  const y = Number(year);
  if (y >= 2014) return 45;
  if (y >= 2012) return 40;
  return 45;
}

function isPaperYearComplete(year) {
  const p1 = paperPool(year, "1");
  const expected = paper1ExpectedCount(year);
  if (p1.length < expected) return false;
  // No skipped numbers within 1..expected
  const nums = new Set(p1.map((q) => parseDseRef(q)?.number).filter(Boolean));
  for (let n = 1; n <= expected; n += 1) {
    if (!nums.has(n)) return false;
  }
  return true;
}

function fillPaperYears() {
  const select = $("paper-year");
  const previous = state.paperSession?.year || select.value;
  select.replaceChildren();
  let latestComplete = "";
  for (const year of state.paperYears) {
    const p1 = paperPool(year, "1").length;
    const p2 = paperPool(year, "2").length;
    if (!p1 && !p2) continue;
    // Hide incomplete years from the picker (still resumable if a session is open).
    if (!isPaperYearComplete(year) && !(state.paperSession && state.paperSession.year === year)) {
      continue;
    }
    select.add(new Option(year, year));
    if (isPaperYearComplete(year)) latestComplete = year;
  }
  const preferred = previous || latestComplete || (select.options.length ? select.options[select.options.length - 1].value : "");
  if ([...select.options].some((option) => option.value === preferred)) select.value = preferred;
  else if (select.options.length) select.selectedIndex = select.options.length - 1;
  refreshPaperOptions();
}

function refreshPaperOptions() {
  const year = $("paper-year").value;
  const which = $("paper-which");
  const current = state.paperSession?.paper || which.value || "1";
  which.replaceChildren();
  const p1 = paperPool(year, "1").length;
  const p2 = paperPool(year, "2").length;
  if (p1) {
    which.add(new Option(`Paper 1 · MCQ · 1 hour (${p1} Q)`, "1"));
  }
  if (p2) {
    which.add(new Option(`Paper 2 · Long · 2h 30m (${p2} Q)`, "2"));
  }
  if ([...which.options].some((option) => option.value === current)) which.value = current;
  else if (which.options.length) which.selectedIndex = 0;
  updatePaperChrome();
}

function paperTimerPaused() {
  return Boolean(state.paperSession && state.paperSession.timerPaused);
}

function updatePaperChrome() {
  const session = state.paperSession;
  const active = paperActive();
  const review = paperReviewing();
  const paused = paperTimerPaused();
  const yearSelect = $("paper-year");
  const paperSelect = $("paper-which");
  const start = $("paper-start");
  const pause = $("paper-pause");
  const resume = $("paper-resume");
  const finish = $("paper-finish");
  const anew = $("paper-new");
  const status = $("paper-status");
  const timer = $("paper-timer");

  yearSelect.disabled = active || review;
  paperSelect.disabled = active || review;
  start.hidden = active || review;
  pause.hidden = !active || paused;
  resume.hidden = !active || !paused;
  finish.hidden = !active;
  anew.hidden = !review;

  if (!session) {
    const year = yearSelect.value;
    const paper = paperSelect.value;
    const count = paperPool(year, paper).length;
    const expected = paper === "1" ? paper1ExpectedCount(year) : null;
    const limit = PAPER_LIMITS[paper] || PAPER_LIMITS["1"];
    const gapNote = expected && count && count < expected
      ? ` · ${expected - count} question number(s) still missing`
      : "";
    timer.textContent = formatTime(limit);
    timer.className = "paper-timer";
    status.textContent = count
      ? `Ready · ${count} questions${gapNote} · official time ${formatTime(limit)}. Answers stay hidden until you finish.`
      : "No questions for this paper in the dataset.";
    start.disabled = !count;
    return;
  }

  timer.textContent = formatTime(session.remainingSeconds);
  timer.className = "paper-timer";
  if (paused) timer.classList.add("paused");
  else if (session.remainingSeconds <= 5 * 60) timer.classList.add("danger");
  else if (session.remainingSeconds <= 15 * 60) timer.classList.add("warn");

  if (active) {
    status.textContent = paused
      ? `Paused · DSE ${session.year} Paper ${session.paper} · ${formatTime(session.remainingSeconds)} left saved. Topic practice OK; other years stay locked.`
      : `In progress · DSE ${session.year} Paper ${session.paper} · other years locked. Stop timer to save remaining time.`;
  } else {
    status.textContent = `Finished · DSE ${session.year} Paper ${session.paper}. Review below, then start a new paper.`;
  }
}

function loadPaperPoolFromSession() {
  const session = state.paperSession;
  if (!session) {
    state.pool = [];
    state.index = 0;
    return;
  }
  state.pool = paperPool(session.year, session.paper);
  state.index = Math.max(0, Math.min(session.index || 0, Math.max(state.pool.length - 1, 0)));
  state.pending = null;
}

function startPaper() {
  if (paperActive()) return;
  if (state.paperSession && !state.paperSession.finished) {
    // Continue the saved paper; never reset remaining time.
    loadPaperPoolFromSession();
    if (!state.paperSession.timerPaused) startPaperTimer();
    updatePaperChrome();
    render();
    return;
  }
  const year = $("paper-year").value;
  const paper = $("paper-which").value;
  const pool = paperPool(year, paper);
  if (!pool.length) return;
  state.paperSession = {
    year,
    paper,
    index: 0,
    remainingSeconds: PAPER_LIMITS[paper],
    answers: {},
    finished: false,
    timerPaused: false,
  };
  savePaperSession();
  loadPaperPoolFromSession();
  startPaperTimer();
  updatePaperChrome();
  render();
}

function pausePaperTimerManual() {
  if (!paperActive()) return;
  tickPaperTimer();
  stopPaperTimer();
  state.paperSession.timerPaused = true;
  state.paperSession.index = state.index;
  savePaperSession();
  updatePaperChrome();
}

function resumePaperTimerManual() {
  if (!paperActive()) return;
  state.paperSession.timerPaused = false;
  savePaperSession();
  startPaperTimer();
  updatePaperChrome();
}

function finishPaper() {
  if (!state.paperSession || state.paperSession.finished) return;
  stopPaperTimer();
  state.paperSession.finished = true;
  state.paperSession.remainingSeconds = Math.max(0, state.paperSession.remainingSeconds);
  state.paperSession.index = state.index;
  savePaperSession();
  syncPaperAnswersToPractice();
  updatePaperChrome();
  render();
}

function clearPaperSession() {
  stopPaperTimer();
  state.paperSession = null;
  savePaperSession();
  state.pool = [];
  state.index = 0;
  state.pending = null;
  updatePaperChrome();
  render();
}

function stopPaperTimer() {
  if (state.paperTimerId) {
    clearInterval(state.paperTimerId);
    state.paperTimerId = null;
  }
  state.paperLastTick = null;
}

function tickPaperTimer() {
  if (!paperActive() || paperTimerPaused()) {
    stopPaperTimer();
    return;
  }
  const now = Date.now();
  if (state.paperLastTick == null) state.paperLastTick = now;
  const elapsed = Math.floor((now - state.paperLastTick) / 1000);
  if (elapsed <= 0) return;
  state.paperLastTick += elapsed * 1000;
  state.paperSession.remainingSeconds = Math.max(0, state.paperSession.remainingSeconds - elapsed);
  state.paperSession.index = state.index;
  savePaperSession();
  updatePaperChrome();
  if (state.paperSession.remainingSeconds <= 0) finishPaper();
}

function startPaperTimer() {
  stopPaperTimer();
  if (!paperActive() || document.hidden || paperTimerPaused()) return;
  state.paperLastTick = Date.now();
  state.paperTimerId = setInterval(tickPaperTimer, 1000);
}

function pausePaperTimerForHide() {
  if (!paperActive()) return;
  tickPaperTimer();
  stopPaperTimer();
  // Quitting the app records remaining time and keeps it paused until Resume.
  state.paperSession.timerPaused = true;
  state.paperSession.index = state.index;
  savePaperSession();
  updatePaperChrome();
}

function resumePaperTimerForShow() {
  if (!paperActive()) return;
  // Do not auto-restart after reopen; remaining time is kept until Resume.
  updatePaperChrome();
}

function renderScore() {
  const wrong = wrongQuestions();
  const saved = bookmarkedQuestions();
  if ($("wrong")) $("wrong").textContent = `Wrong ${wrong.length}`;
  if ($("saved")) $("saved").textContent = `Saved ${saved.length}`;
  if (inPaperMode()) {
    if (!state.paperSession) {
      $("score").textContent = "BY YEAR · PAST PAPER";
      return;
    }
    const answered = state.pool.filter((question) => {
      const saved = attempt(question);
      return question.kind === "mcq" ? Boolean(saved.chosen) : Boolean((saved.draft || "").trim());
    }).length;
    if (paperReviewing()) {
      const correct = state.pool.filter((question) => {
        const saved = attempt(question);
        if (question.kind === "mcq") return saved.chosen === question.answer;
        return saved.verdict === "right";
      }).length;
      $("score").textContent = `${correct} correct · ${answered} answered`;
    } else {
      $("score").textContent = `${answered} ANSWERED · ${state.pool.length} TOTAL`;
    }
    return;
  }
  if (state.mode === "mcq") {
    const answered = state.pool.filter((question) => attempt(question).chosen);
    const correct = answered.filter((question) => attempt(question).chosen === question.answer).length;
    $("score").textContent = `${correct} correct · ${answered.length} answered`;
  } else {
    const right = state.pool.filter((question) => attempt(question).verdict === "right").length;
    const marked = state.pool.filter((question) => attempt(question).verdict === "wrong").length;
    $("score").textContent = `${right} right · ${marked} wrong`;
  }
}

function escapeText(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function setModeButtons() {
  document.querySelectorAll(".mode").forEach((button) => {
    button.classList.toggle("on", button.dataset.mode === state.mode);
  });
}

function showPracticeControls(show) {
  $("practice-controls").hidden = !show;
  const paper = $("paper-controls");
  if (paper) paper.hidden = show;
}

function render() {
  renderScore();
  const question = current();
  const stage = $("stage");
  const exam = inPaperMode() && paperActive();
  const review = inPaperMode() && paperReviewing();

  if (inPaperMode()) {
    updatePaperChrome();
    if (!state.paperSession) {
      $("progress").textContent = "CHOOSE A YEAR AND PAPER, THEN START";
      stage.innerHTML = `<article class="paper">Pick a year and Paper 1 or Paper 2. Questions stay in exam order (no shuffle). Solutions appear only after you finish or the timer reaches zero. An unfinished paper is saved on this device and resumes when you reopen the site; the timer does not run while the site is closed.</article>`;
      $("action").textContent = "Start paper";
      $("action").disabled = !$("paper-year").value || !$("paper-which").value || !paperPool($("paper-year").value, $("paper-which").value).length;
      return;
    }
  } else if (question && question.kind !== state.mode) {
    state.mode = question.kind;
    setModeButtons();
  }

  if (!question) {
    $("progress").textContent = inPaperMode() ? "NO QUESTIONS FOR THIS PAPER" : "NO QUESTIONS IN THIS TOPIC";
    stage.innerHTML = `<article class="paper">${inPaperMode() ? "Try another year or paper." : "Choose another subject or topic."}</article>`;
    $("action").disabled = true;
    return;
  }

  const tag = question.kind === "lq" ? "LONG" : "MCQ";
  const prefix = state.reviewing ? "REDO · " : inPaperMode() ? (review ? "REVIEW · " : "PAPER · ") : "";
  const ref = parseDseRef(question);
  const refLabel = ref ? `DSE${ref.year}/P${ref.paper}/Q${ref.number}` : question.source || "";
  $("progress").textContent =
    `${prefix}${tag}  ${String(state.index + 1).padStart(2, "0")} / ${String(state.pool.length).padStart(2, "0")}  ·  ${refLabel || `${question.subject.toUpperCase()} · ${question.topic.toUpperCase()}`}`;

  const saved = attempt(question);
  const marks = question.marks ? ` · ${question.marks.toUpperCase()}` : "";
  const meta = question.kind === "mcq"
    ? (inPaperMode() ? escapeText(refLabel || "SELECT ONE") : "SELECT ONE")
    : `${escapeText(question.source || refLabel)}${escapeText(marks)}`;
  let html = `<p class="meta">${meta}</p>`;
  if (question.pageImage) {
    html += `<div class="figures page" data-figure="page"><img src="${escapeText(question.pageImage)}" alt="Question from the original paper"></div>`;
  } else {
    html += `<article class="paper">${escapeText(question.text)}</article>`;
  }
  if (!question.pageImage && question.diagrams && question.diagrams.length) {
    const pictures = question.diagrams
      .map((src) => `<img src="${escapeText(src)}" alt="Diagram">`)
      .join("");
    const pdfLink = question.kind === "lq" || !question.pdf
      ? ""
      : ` · <a href="${escapeText(question.pdf)}" target="_blank" rel="noopener">Open the original PDF</a>`;
    const caption = question.kind === "lq" ? "" : `<p>Diagram from the original PDF${pdfLink}</p>`;
    html += `<div class="figures" data-figure="crop">${pictures}${caption}</div>`;
  }
  const reveal = !exam && (review || !inPaperMode());
  const showDiagram = !question.pageImage && (question.hasDiagram || (reveal && (saved.revealed || saved.chosen) && question.answerHasDiagram && !question.hasDiagram));
  if (question.kind !== "lq" && showDiagram && question.pdf && !(question.diagrams && question.diagrams.length)) {
    const note = question.hasDiagram
      ? "This question includes a diagram or picture."
      : "The marking scheme includes a diagram.";
    html += `<aside class="diagram">${note}<br>Search the original PDF for ${escapeText(question.source || refLabel)}.<br><a href="${escapeText(question.pdf)}" target="_blank" rel="noopener">Open original PDF</a></aside>`;
  }
  html += `<div class="report-row"><button type="button" class="bookmark-btn${isBookmarked(question) ? " on" : ""}" id="bookmark-toggle">${isBookmarked(question) ? "Saved" : "Save"}</button><button type="button" class="report-btn" id="report-error">Report error</button></div>`;

  if (question.kind === "mcq") {
    const locked = Boolean(saved.chosen) && reveal;
    const pending = saved.chosen || state.pending;
    for (const letter of ["A", "B", "C", "D"]) {
      if (question.options[letter] == null) continue;
      if (!question.options[letter] && !question.pageImage) continue;
      let cls = "option";
      if (reveal && saved.chosen && letter === question.answer) cls += " right";
      else if (reveal && saved.chosen && letter === saved.chosen && saved.chosen !== question.answer) cls += " miss";
      else if (!reveal && letter === pending) cls += " picked";
      else if (reveal && !saved.chosen && letter === pending) cls += " picked";
      html += `<button type="button" class="${cls}" data-letter="${letter}"><b>${letter}</b><span>${escapeText(question.options[letter])}</span></button>`;
    }
    if (reveal && saved.chosen) {
      const yours = `${saved.chosen}. ${question.options[saved.chosen] || ""}`;
      const solution = `${question.answer}. ${question.options[question.answer] || ""}`;
      const ok = saved.chosen === question.answer;
      html += `<section class="result ${ok ? "ok" : "bad"}"><h3>${ok ? "Correct" : "Not quite"}</h3>${
        ok ? "" : `<p>Your answer: ${escapeText(yours)}</p>`
      }<p>Solution: ${escapeText(solution)}</p>${
        question.solution ? `<p>${escapeText(question.solution)}</p>` : ""
      }</section>`;
    } else if (exam && saved.chosen) {
      html += `<section class="result"><h3>Answer saved</h3><p>Solutions stay hidden until the paper is finished.</p></section>`;
    }
    const action = $("action");
    if (exam) {
      action.textContent = state.index < state.pool.length - 1 ? "Next question" : "Finish paper";
      action.disabled = false;
    } else if (review) {
      action.textContent = saved.chosen ? "Reviewed" : "No answer";
      action.disabled = true;
    } else {
      action.textContent = locked ? "Answered" : "Check answer";
      action.disabled = locked;
    }
  } else {
    const draftDisabled = !exam && (review || saved.revealed);
    html += `<p class="caption">YOUR ANSWER</p><textarea id="draft" ${draftDisabled ? "disabled" : ""}>${escapeText(saved.draft || "")}</textarea>`;
    if (reveal && (review || saved.revealed)) {
      const tone = saved.verdict === "right" ? "ok" : saved.verdict === "wrong" ? "bad" : "";
      const title = saved.verdict === "right" ? "Marked right" : saved.verdict === "wrong" ? "Marked wrong" : "Marking scheme";
      html += `<section class="scheme ${tone}"><h3>${title}</h3><div class="paper">${escapeText(question.solution || "No marking scheme in the spreadsheet.")}</div></section>`;
      html += `<div class="verdict"><button type="button" class="ok" id="mark-right">I got it right</button><button type="button" class="bad" id="mark-wrong">I got it wrong</button></div>`;
    } else if (exam) {
      html += `<section class="result"><h3>Draft saved as you type</h3><p>The marking scheme appears after you finish the paper.</p></section>`;
    }
    const action = $("action");
    if (exam) {
      action.textContent = state.index < state.pool.length - 1 ? "Next question" : "Finish paper";
      action.disabled = false;
    } else if (review) {
      action.textContent = "Solution shown";
      action.disabled = true;
    } else {
      action.textContent = saved.revealed ? "Solution shown" : "Show solution";
      action.disabled = Boolean(saved.revealed);
    }
  }

  stage.innerHTML = html;
  stage.querySelectorAll("img").forEach((image) => {
    image.onerror = () => {
      const box = image.closest(".figures");
      if (!box) return;
      box.classList.add("broken");
      box.innerHTML = `Image failed to load. Tap Report error, or open the original PDF if available.`;
    };
  });
  const bookmarkButton = $("bookmark-toggle");
  if (bookmarkButton) {
    bookmarkButton.onclick = () => toggleBookmark(question);
  }
  const reportButton = $("report-error");
  if (reportButton) {
    reportButton.onclick = () => openReport(question);
  }
  stage.querySelectorAll("[data-letter]").forEach((button) => {
    button.onclick = () => {
      if (exam) {
        patch(question, { chosen: button.dataset.letter });
        state.pending = null;
        state.paperSession.index = state.index;
        savePaperSession();
        noteAnsweredQuestion(question.id);
        render();
        return;
      }
      if (review || attempt(question).chosen) return;
      state.pending = button.dataset.letter;
      render();
    };
  });
  const draft = $("draft");
  if (draft) {
    draft.oninput = () => {
      patch(question, { draft: draft.value });
      if (state.paperSession) {
        state.paperSession.index = state.index;
        savePaperSession();
      }
      if (draft.value.trim()) noteAnsweredQuestion(question.id);
    };
  }
  const right = $("mark-right");
  const wrong = $("mark-wrong");
  if (right) {
    right.onclick = () => {
      patch(question, { verdict: "right", revealed: true });
      if (inPaperMode()) {
        state.attempts[question.id] = { ...(state.attempts[question.id] || {}), ...attempt(question) };
        saveAttempts();
      }
      rememberWrong(question);
      noteAnsweredQuestion(question.id);
      render();
    };
  }
  if (wrong) {
    wrong.onclick = () => {
      patch(question, { verdict: "wrong", revealed: true });
      if (inPaperMode()) {
        state.attempts[question.id] = { ...(state.attempts[question.id] || {}), ...attempt(question) };
        saveAttempts();
      }
      rememberWrong(question);
      noteAnsweredQuestion(question.id);
      render();
    };
  }
  const shown = document.querySelector(".verdict") || document.querySelector(".result");
  if (shown && !exam) shown.scrollIntoView({ block: "end" });
  else window.scrollTo(0, 0);
}

function reload(keepReview) {
  if (!keepReview) state.reviewing = false;
  buildPool();
  render();
}

function showWrong() {
  const wrong = wrongQuestions();
  $("wrong-hint").textContent = wrong.length
    ? `${wrong.length} saved on this device`
    : "No wrong questions saved yet.";
  $("redo").disabled = !wrong.length;
  if ($("wrong-export")) $("wrong-export").disabled = !wrong.length;
  $("wrong-list").innerHTML = wrong.map((question) => {
    const saved = { ...state.wrongBank[question.id], ...attempt(question) };
    const first = (question.text.split("\n").find((line) => line.trim()) || question.source || "").slice(0, 180);
    const detail = question.kind === "mcq"
      ? `Yours ${saved.chosen}. Solution ${question.answer}.`
      : `Your answer: ${(saved.draft || "").replaceAll("\n", " ").slice(0, 160)}`;
    return `<button type="button" class="wrong-item" data-id="${escapeText(question.id)}"><small>${escapeText(question.subject)} · ${escapeText(question.topic)}</small>${escapeText(first)}<br><em>${escapeText(detail)}</em></button>`;
  }).join("");
  $("wrong-list").querySelectorAll(".wrong-item").forEach((button) => {
    button.onclick = () => redo(button.dataset.id);
  });
  $("wrong-dialog").showModal();
}

function redo(startId) {
  const wrong = wrongQuestions();
  if (!wrong.length) return;
  const ids = wrong.map((question) => question.id);
  wrong.forEach((question) => {
    const saved = attempt(question);
    if (question.kind === "mcq" && saved.chosen) {
      state.wrongBank[question.id] = { chosen: saved.chosen };
    } else if (question.kind !== "mcq") {
      state.wrongBank[question.id] = {
        verdict: "wrong",
        draft: saved.draft || state.wrongBank[question.id]?.draft || "",
      };
    }
    clearAttempt(question);
  });
  saveWrongBank();
  state.reviewing = true;
  state.mode = wrong[0].kind;
  setModeButtons();
  showPracticeControls(true);
  buildPool(ids);
  if (state.shuffle || isGroup()) shuffle(state.pool);
  if (startId) {
    const at = state.pool.findIndex((question) => question.id === startId);
    if (at >= 0) state.index = at;
  }
  $("wrong-dialog").close();
  render();
}

function primary() {
  if (inPaperMode()) {
    if (!state.paperSession) {
      startPaper();
      return;
    }
    if (paperActive()) {
      if (state.index < state.pool.length - 1) {
        state.index += 1;
        state.pending = null;
        state.paperSession.index = state.index;
        savePaperSession();
        render();
      } else {
        finishPaper();
      }
      return;
    }
    return;
  }
  const question = current();
  if (!question) return;
  const saved = attempt(question);
  if (question.kind === "mcq") {
    if (saved.chosen) return;
    if (!state.pending) {
      $("progress").textContent += " · CHOOSE AN OPTION FIRST";
      return;
    }
    patch(question, { chosen: state.pending });
    state.pending = null;
    rememberWrong(question);
    noteAnsweredQuestion(question.id);
    render();
    return;
  }
  if (saved.revealed) return;
  const draft = ($("draft") && $("draft").value) || saved.draft || "";
  if (!draft.trim()) {
    $("progress").textContent += " · WRITE YOUR ANSWER FIRST";
    return;
  }
  patch(question, { draft, revealed: true });
  noteAnsweredQuestion(question.id);
  render();
}

function openReport(question) {
  state.reportTarget = question;
  $("report-target").textContent = question.id;
  $("report-kind").value = "diagram-missing";
  $("report-note").value = "";
  $("report-dialog").showModal();
}

function sendReport() {
  const question = state.reportTarget;
  if (!question) return;
  state.reports.push({
    id: question.id,
    kind: $("report-kind").value,
    note: $("report-note").value.trim(),
    at: new Date().toISOString(),
    pageImage: question.pageImage || "",
    topic: question.topic,
  });
  saveReports();
  $("report-dialog").close();
  $("progress").textContent += " · ERROR REPORTED";
}

let installPrompt = null;

function deviceKind() {
  const agent = navigator.userAgent || "";
  const ios = /iphone|ipad|ipod/i.test(agent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios) return "ios";
  if (/android/i.test(agent)) return "android";
  if (/mac/i.test(agent)) return "mac";
  return "windows";
}

function alreadyInstalled() {
  return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

function downloadShortcut() {
  const url = new URL("./", location.href).href;
  const mac = deviceKind() === "mac";
  const body = mac
    ? `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>URL</key><string>${url}</string></dict></plist>`
    : `[InternetShortcut]\r\nURL=${url}\r\n`;
  const blob = new Blob([body], { type: "application/octet-stream" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = mac ? "Economics practice.webloc" : "Economics practice.url";
  link.click();
  URL.revokeObjectURL(link.href);
}

function installCopy() {
  const kind = deviceKind();
  if (alreadyInstalled()) {
    return {
      hint: "This icon is already on your device.",
      steps: ["Open it from your home screen or desktop."],
      action: "",
    };
  }
  if (kind === "ios") {
    return {
      hint: "Add it to your iPhone or iPad home screen.",
      steps: [
        "Tap the Share button in Safari.",
        "Scroll down and tap Add to Home Screen.",
        "Tap Add. The Economics practice icon appears on your home screen.",
      ],
      action: "",
    };
  }
  if (kind === "android") {
    return {
      hint: "Add it to your phone’s home screen.",
      steps: installPrompt
        ? ["Tap Add icon below and confirm."]
        : [
          "Tap the browser menu (three dots).",
          "Tap Add to Home screen or Install app.",
          "Confirm. The icon appears on your home screen.",
        ],
      action: installPrompt ? "Add icon" : "",
    };
  }
  return {
    hint: kind === "mac"
      ? "Add an icon on this Mac."
      : "Add an icon on this computer.",
    steps: installPrompt
      ? ["Tap Add icon below. Chrome or Edge will put it on your desktop or Start menu."]
      : [
        "Tap Download icon. Your browser saves a shortcut.",
        "Open Downloads and drag Economics practice onto the desktop.",
      ],
    action: installPrompt ? "Add icon" : "Download icon",
  };
}

function showInstall() {
  const copy = installCopy();
  $("install-hint").textContent = copy.hint;
  $("install-steps").innerHTML = copy.steps.map((step) => `<li>${escapeText(step)}</li>`).join("");
  const go = $("install-go");
  go.hidden = !copy.action;
  go.textContent = copy.action || "Add icon";
  $("install-dialog").showModal();
}

async function runInstall() {
  if (installPrompt) {
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    $("install-dialog").close();
    return;
  }
  if (deviceKind() === "ios" || (deviceKind() === "android" && !installPrompt)) return;
  downloadShortcut();
  $("install-dialog").close();
}

function setupInstall() {
  if (alreadyInstalled()) $("install").hidden = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    $("install").hidden = true;
  });
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  $("install").onclick = showInstall;
  $("install-close").onclick = () => $("install-dialog").close();
  $("install-go").onclick = () => { runInstall(); };
}

function enterPaperMode() {
  pausePracticeTimer(true);
  state.mode = "paper";
  state.reviewing = false;
  state.pending = null;
  setModeButtons();
  showPracticeControls(false);
  stopPaperTimer();
  if (state.paperSession) {
    $("paper-year").value = state.paperSession.year;
    refreshPaperOptions();
    $("paper-which").value = state.paperSession.paper;
    loadPaperPoolFromSession();
    if (paperActive() && !paperTimerPaused()) startPaperTimer();
  } else {
    fillPaperYears();
    state.pool = [];
    state.index = 0;
  }
  updatePaperChrome();
  render();
}

function enterPracticeMode(mode) {
  if (mode === "paper") {
    enterPaperMode();
    return;
  }
  // Topic practice is allowed during an unfinished paper; pause and keep remaining time.
  if (paperActive()) {
    tickPaperTimer();
    stopPaperTimer();
    state.paperSession.timerPaused = true;
    state.paperSession.index = state.index;
    savePaperSession();
  } else {
    stopPaperTimer();
  }
  state.mode = mode;
  state.reviewing = false;
  state.pending = null;
  setModeButtons();
  showPracticeControls(true);
  updatePracticeTimerChrome();
  fillTopics();
  reload();
}

function bind() {
  document.querySelectorAll(".mode").forEach((button) => {
    button.onclick = () => {
      if (button.dataset.mode === "paper") enterPaperMode();
      else enterPracticeMode(button.dataset.mode);
    };
  });
  $("subject").onchange = () => {
    state.subject = $("subject").value;
    state.reviewing = false;
    fillTopics();
    reload();
  };
  $("topic").onchange = () => {
    state.topic = $("topic").value;
    state.reviewing = false;
    reload();
  };
  $("shuffle").onchange = () => {
    state.shuffle = $("shuffle").checked;
    reload();
  };
  // By-year PAPER UI is held offline until published; only bind if markup exists.
  if ($("mode-paper") && $("paper-year")) {
    $("paper-year").onchange = () => {
      if (paperActive() || paperReviewing()) {
        $("paper-year").value = state.paperSession.year;
        updatePaperChrome();
        return;
      }
      refreshPaperOptions();
    };
    $("paper-which").onchange = () => {
      if (paperActive() || paperReviewing()) {
        $("paper-which").value = state.paperSession.paper;
        updatePaperChrome();
        return;
      }
      updatePaperChrome();
    };
    $("paper-start").onclick = startPaper;
    $("paper-pause").onclick = pausePaperTimerManual;
    $("paper-resume").onclick = resumePaperTimerManual;
    $("paper-finish").onclick = finishPaper;
    $("paper-new").onclick = clearPaperSession;
  }
  $("practice-timer").onclick = openPracticeTimerDialog;
  $("timer-close").onclick = () => $("timer-dialog").close();
  $("timer-clear").onclick = () => clearPracticeTimer();
  $("timer-toggle").onclick = () => togglePracticeTimer();
  $("timer-mins").onchange = () => {
    const mins = Number($("timer-mins").value);
    if (!(mins > 0)) return;
    if (!state.practiceTimer || !state.practiceTimer.running) setPracticeDurationMinutes(mins);
    updatePracticeTimerChrome();
  };
  document.querySelectorAll(".timer-presets button").forEach((button) => {
    button.onclick = () => {
      setPracticeDurationMinutes(button.dataset.mins);
      if (state.practiceTimer) {
        state.practiceTimer.running = true;
        state.practiceTimer.done = false;
        savePracticeTimer();
        startPracticeTimerTick();
        updatePracticeTimerChrome();
      }
    };
  });
  $("prev").onclick = () => {
    if (state.index > 0) {
      state.index -= 1;
      state.pending = null;
      if (state.paperSession) {
        state.paperSession.index = state.index;
        savePaperSession();
      }
      render();
    }
  };
  $("next").onclick = () => {
    if (state.index < state.pool.length - 1) {
      state.index += 1;
      state.pending = null;
      if (state.paperSession) {
        state.paperSession.index = state.index;
        savePaperSession();
      }
      render();
    }
  };
  $("action").onclick = primary;
  $("wrong").onclick = showWrong;
  $("wrong-close").onclick = () => $("wrong-dialog").close();
  $("wrong-export").onclick = exportWrongs;
  $("redo").onclick = () => redo();
  $("saved").onclick = showSaved;
  $("saved-close").onclick = () => $("saved-dialog").close();
  $("saved-practice").onclick = () => practiceBookmarks();
  $("paper-theme").onclick = togglePaperTheme;
  watchSystemTheme();
  $("report-close").onclick = () => $("report-dialog").close();
  $("report-send").onclick = sendReport;
  document.addEventListener("keydown", handleShortcut);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      pausePaperTimerForHide();
      pausePracticeTimer(true);
    } else {
      resumePaperTimerForShow();
      updatePracticeTimerChrome();
    }
  });
  window.addEventListener("pagehide", () => {
    pausePaperTimerForHide();
    pausePracticeTimer(true);
  });
}

async function main() {
  const response = await fetch("data.json");
  state.catalog = await response.json();
  migrateWrongBank();
  if ($("mode-paper") && $("paper-controls")) {
    buildPaperIndex();
    fillPaperYears();
  }
  setupInstall();
  bind();
  applyPaperTheme();
  renderStreak();
  fillTopics();
  updatePracticeTimerChrome();
  reload();
}

main();
