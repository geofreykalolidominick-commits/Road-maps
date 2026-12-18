// Sixseven Hub — Main Application Controller
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getDatabase,
  ref,
  set,
  get,
  onValue
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";
import {
  getAuth,
  onAuthStateChanged,
  signInAnonymously,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  linkWithCredential,
  EmailAuthProvider
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

import { FIREBASE_CONFIG } from "./config.js";
import { SubscriptionManager } from "./subscriptions.js";
import { applyPremiumTheme } from "./premium-theme.js";
import {
  createDataStore,
  getShuffledQuestion,
  getTopicTitle,
  getQuestionPoints,
  getSubjectLabel,
  getSubjectsForYear,
  hasQuestionsForSubject,
  getTopicsForSubject,
  getRevisionSubjectsForYear,
  getRevisionTopics,
  loadSubjectsManifest,
  loadAllSubjectQuestionFiles,
  loadRevisionManifestAndFiles
} from "./data.js";

const MIN_MULTI_PLAYERS = 2;
const MAX_MULTI_PLAYERS = 6;
const QUESTION_DURATION_SECONDS = 90;
const LOCAL_SESSION_KEY = "sixseven_active_session_v1";
const SUBSCRIBER_ONLY_MESSAGE = "Oops, this subject is reserved for Sixseven Subscribers only";
const EMPTY_YEAR_SUBSCRIBER_MESSAGE = "Oops! This part is reserved for Subscribers only🧐";

const store = createDataStore();

function createSessionToken() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function makePlayers(count, existingPlayers = []) {
  const clamped = Math.min(MAX_MULTI_PLAYERS, Math.max(1, count));
  return Array.from({ length: clamped }, (_, idx) => {
    const prev = existingPlayers[idx];
    return {
      index: idx + 1,
      name: prev && prev.name ? prev.name : `Player ${idx + 1}`,
      score: prev && typeof prev.score === "number" ? prev.score : 0
    };
  });
}

const state = {
  page: "setup",
  selectedYear: "MD5",
  selectedSubject: "surgery",
  pendingSubject: null,
  mode: "1p",
  players: makePlayers(MIN_MULTI_PLAYERS),
  hostSeat: 1,
  allowOthersToAdd: false,
  currentTurn: 1,
  roundPlays: 0,
  completedTurns: 0,
  maxTurns: 10,
  used: {},
  roomCode: "",
  gameOver: false,
  activeLock: null,
  lastAdvancedLockId: null,
  sessionId: createSessionToken()
};

const revState = {
  step: "year",
  year: "MD5",
  subjectId: null,
  topicIndex: null,
  questions: [],
  currentIndex: 0,
  answers: {},
  hintOpen: false,
  sessionId: createSessionToken()
};

let mySeat = 1;
let timerInterval = null;
let secondsLeft = QUESTION_DURATION_SECONDS;
let db = null;
let auth = null;
let subManager = null;
let unsubscribeRoom = null;
let suppressBroadcast = false;
const channel =
  typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("sixseven-game-room") : null;

const els = {
  openDrawerBtn: document.getElementById("openDrawerBtn"),
  closeDrawerBtn: document.getElementById("closeDrawerBtn"),
  drawerBackdrop: document.getElementById("drawerBackdrop"),
  navDrawer: document.getElementById("navDrawer"),
  menuStandardBtn: document.getElementById("menuStandardBtn"),
  menuPremiumBtn: document.getElementById("menuPremiumBtn"),
  menu1pBtn: document.getElementById("menu1pBtn"),
  menuMultiBtn: document.getElementById("menuMultiBtn"),
  menuRevisionBtn: document.getElementById("menuRevisionBtn"),
  menuEndNowBtn: document.getElementById("menuEndNowBtn"),
  menuResetBtn: document.getElementById("menuResetBtn"),
  menuQuitBtn: document.getElementById("menuQuitBtn"),
  headerSubtitle: document.getElementById("headerSubtitle"),
  activeTurnBadge: document.getElementById("activeTurnBadge"),
  backToHomeBtn: document.getElementById("backToHomeBtn"),
  setupPage: document.getElementById("setupPage"),
  boardPage: document.getElementById("boardPage"),
  revisionPage: document.getElementById("revisionPage"),
  mdYearButtons: document.getElementById("mdYearButtons"),
  yearSubjectsTitle: document.getElementById("yearSubjectsTitle"),
  yearSubjectsStatus: document.getElementById("yearSubjectsStatus"),
  subjectTilesGrid: document.getElementById("subjectTilesGrid"),
  subjectConfirmModal: document.getElementById("subjectConfirmModal"),
  subjectConfirmTitle: document.getElementById("subjectConfirmTitle"),
  subjectConfirmMessage: document.getElementById("subjectConfirmMessage"),
  startGameYesBtn: document.getElementById("startGameYesBtn"),
  cancelSubjectModalBtn: document.getElementById("cancelSubjectModalBtn"),
  boardRows: document.getElementById("boardRows"),
  boardBanner: document.getElementById("boardBanner"),
  boardBannerText: document.getElementById("boardBannerText"),
  boardBannerRule: document.getElementById("boardBannerRule"),
  rosterControls: document.getElementById("rosterControls"),
  rosterCountText: document.getElementById("rosterCountText"),
  addPlayerBtn: document.getElementById("addPlayerBtn"),
  removePlayerBtn: document.getElementById("removePlayerBtn"),
  permissionRow: document.getElementById("permissionRow"),
  allowAddToggleBtn: document.getElementById("allowAddToggleBtn"),
  addPermissionHint: document.getElementById("addPermissionHint"),
  turnLimitButtons: document.getElementById("turnLimitButtons"),
  turnProgressText: document.getElementById("turnProgressText"),
  roomCodeInput: document.getElementById("roomCodeInput"),
  generateRoomBtn: document.getElementById("generateRoomBtn"),
  joinRoomBtn: document.getElementById("joinRoomBtn"),
  roomStatusText: document.getElementById("roomStatusText"),
  seatBar: document.getElementById("seatBar"),
  mySeatChip: document.getElementById("mySeatChip"),
  hostBadgeChip: document.getElementById("hostBadgeChip"),
  seatSelect: document.getElementById("seatSelect"),
  scoresGrid: document.getElementById("scoresGrid"),
  questionModal: document.getElementById("questionModal"),
  qModalTitle: document.getElementById("qModalTitle"),
  qModalTurnInfo: document.getElementById("qModalTurnInfo"),
  qModalText: document.getElementById("qModalText"),
  mcqOptions: document.getElementById("mcqOptions"),
  qHintBox: document.getElementById("qHintBox"),
  qAnswerBox: document.getElementById("qAnswerBox"),
  timerBadge: document.getElementById("timerBadge"),
  hintBtn: document.getElementById("hintBtn"),
  submitMcqBtn: document.getElementById("submitMcqBtn"),
  closeQBtn: document.getElementById("closeQBtn"),
  winnerModal: document.getElementById("winnerModal"),
  winnerNameText: document.getElementById("winnerNameText"),
  winnerScoreSummary: document.getElementById("winnerScoreSummary"),
  finalBreakdownText: document.getElementById("finalBreakdownText"),
  playAgainBtn: document.getElementById("playAgainBtn"),
  closeWinnerBtn: document.getElementById("closeWinnerBtn"),
  revBreadcrumb: document.getElementById("revBreadcrumb"),
  revExitToHomeBtn: document.getElementById("revExitToHomeBtn"),
  revStepYear: document.getElementById("revStepYear"),
  revStepSubject: document.getElementById("revStepSubject"),
  revStepTopic: document.getElementById("revStepTopic"),
  revQuizStage: document.getElementById("revQuizStage"),
  revSubjectGrid: document.getElementById("revSubjectGrid"),
  revTopicList: document.getElementById("revTopicList"),
  revConfirmStartBtn: document.getElementById("revConfirmStartBtn"),
  revBackToYearBtn: document.getElementById("revBackToYearBtn"),
  revBackToSubjectBtn: document.getElementById("revBackToSubjectBtn"),
  revProgressFill: document.getElementById("revProgressFill"),
  revScrubberDot: document.getElementById("revScrubberDot"),
  revScrubberInput: document.getElementById("revScrubberInput"),
  revCounterText: document.getElementById("revCounterText"),
  revWrongPill: document.getElementById("revWrongPill"),
  revRightPill: document.getElementById("revRightPill"),
  revQuestionLabel: document.getElementById("revQuestionLabel"),
  revQuestionText: document.getElementById("revQuestionText"),
  revOptionsBox: document.getElementById("revOptionsBox"),
  revHintToggleBtn: document.getElementById("revHintToggleBtn"),
  revHintBox: document.getElementById("revHintBox"),
  revExplanationBox: document.getElementById("revExplanationBox"),
  revPrevBtn: document.getElementById("revPrevBtn"),
  revNextBtn: document.getElementById("revNextBtn")
};

// Initialize Firebase App, Auth, DB & Subscription Manager
try {
  const app = initializeApp(FIREBASE_CONFIG);
  db = getDatabase(app);
  auth = getAuth(app);

  subManager = new SubscriptionManager({
    auth,
    db,
    authFns: {
      onAuthStateChanged,
      signInAnonymously,
      signInWithEmailAndPassword,
      createUserWithEmailAndPassword,
      linkWithCredential,
      EmailAuthProvider
    },
    dbFns: { ref, get, set },
    onStateChange: (subState) => {
      applyPremiumTheme(subState, {
        standardBtn: els.menuStandardBtn,
        premiumBtn: els.menuPremiumBtn
      });
      renderRevisionView();
    }
  });
  subManager.init();
} catch (err) {
  console.warn("Firebase init fallback:", err);
}

function getBoardQuestionForLock(rawQuestion, lock) {
  if (!rawQuestion || !lock) return rawQuestion;
  const sessionToken = state.sessionId || "default-session";
  const syncKey = `${sessionToken}:${state.selectedSubject}:${lock.rIdx}:${lock.cIdx}:${rawQuestion.q}`;
  return getShuffledQuestion(rawQuestion, syncKey);
}

function getRevisionQuestionForDisplay(rawQuestion, questionIndex) {
  if (!rawQuestion) return rawQuestion;
  const revToken = revState.sessionId || "rev-session";
  const syncKey = `${revToken}:${revState.year}:${revState.subjectId}:${revState.topicIndex}:${questionIndex}:${rawQuestion.q}`;
  return getShuffledQuestion(rawQuestion, syncKey);
}

function setDrawerOpen(open) {
  els.navDrawer.classList.toggle("open", open);
  els.drawerBackdrop.classList.toggle("open", open);
}

function random4DigitCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function normalizeCode(val) {
  return String(val || "").replace(/\D/g, "").slice(0, 4);
}

function getActiveRoster() {
  if (state.mode === "1p") {
    return [state.players[0] || { index: 1, name: "Player 1", score: 0 }];
  }
  const count = Math.min(MAX_MULTI_PLAYERS, Math.max(MIN_MULTI_PLAYERS, state.players.length));
  return makePlayers(count, state.players);
}

function getPlayerByIndex(idx) {
  const roster = getActiveRoster();
  return roster.find((p) => p.index === idx) || roster[0];
}

function isHostOnThisDevice() {
  return state.mode === "multi" && mySeat === state.hostSeat;
}

function canAddPlayerOnThisDevice() {
  if (state.mode !== "multi") return false;
  const roster = getActiveRoster();
  if (roster.length >= MAX_MULTI_PLAYERS) return false;
  return isHostOnThisDevice() || Boolean(state.allowOthersToAdd);
}

function canEditPlayerUsername(playerIndex) {
  if (state.mode === "1p") return playerIndex === 1;
  return playerIndex === mySeat;
}

function persistLocalSession() {
  try {
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify({ mySeat, snapshot: getSnapshot() }));
  } catch (_) {}
}

function restoreLocalSession() {
  try {
    const raw = localStorage.getItem(LOCAL_SESSION_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.snapshot) return false;

    if (typeof parsed.mySeat === "number" && parsed.mySeat >= 1 && parsed.mySeat <= MAX_MULTI_PLAYERS) {
      mySeat = parsed.mySeat;
    }

    applyRemoteState(parsed.snapshot, { skipSync: true });
    if (state.mode === "multi" && state.roomCode && state.roomCode.length === 4) {
      subscribeToRoom(state.roomCode, false, { preserveLocalSeat: true });
    }
    return true;
  } catch (_) {
    return false;
  }
}

function renderLandingYearsAndSubjects() {
  els.mdYearButtons.querySelectorAll("button[data-md]").forEach((btn) => {
    btn.classList.toggle("selected-md", btn.dataset.md === state.selectedYear);
  });

  const yearSubjects = getSubjectsForYear(store, state.selectedYear);
  els.yearSubjectsTitle.textContent = `${state.selectedYear} Subjects`;
  els.subjectTilesGrid.innerHTML = "";

  if (yearSubjects.length === 0) {
    els.yearSubjectsStatus.textContent =
      state.selectedYear === "MD1" || state.selectedYear === "MD2"
        ? EMPTY_YEAR_SUBSCRIBER_MESSAGE
        : `No subjects added for ${state.selectedYear} yet. Select MD3, MD4, or MD5 to view available clinical subjects.`;
    return;
  }

  els.yearSubjectsStatus.textContent = `Tap a subject under ${state.selectedYear} to confirm starting the game.`;

  yearSubjects.forEach((subj) => {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = `subject-tile${state.selectedSubject === subj.id ? " selected-subject" : ""}`;
    tile.innerHTML = `<span class="subject-tile-name">${subj.label}</span>`;
    tile.addEventListener("click", () => {
      state.pendingSubject = subj.id;
      state.selectedSubject = subj.id;
      renderLandingYearsAndSubjects();
      els.subjectConfirmTitle.textContent = `Start ${subj.label}?`;
      els.subjectConfirmMessage.textContent = `You selected ${subj.label} (${state.selectedYear}). Start the game now?`;
      els.subjectConfirmModal.classList.add("open");
      syncOut();
    });
    els.subjectTilesGrid.appendChild(tile);
  });
}

function isMyTurnToPick() {
  if (state.gameOver || state.page !== "board") return false;
  if (!hasQuestionsForSubject(store, state.selectedSubject)) return false;
  if (state.activeLock) return false;
  if (state.mode === "1p") return true;
  return Number(state.currentTurn) === Number(mySeat);
}

function isActivePlayerOnThisDevice() {
  if (state.mode === "1p") return true;
  const activePlayer = state.activeLock ? state.activeLock.player : state.currentTurn;
  return Number(activePlayer) === Number(mySeat);
}

function renderScoresGrid() {
  const roster = getActiveRoster();
  const activeIdx = state.activeLock ? state.activeLock.player : state.currentTurn;
  els.scoresGrid.innerHTML = "";

  roster.forEach((p, idx) => {
    const card = document.createElement("div");
    const isCurrent = state.mode === "1p" ? idx === 0 : p.index === activeIdx;
    const extraClass = state.mode === "multi" ? (p.index === 2 ? " p2-card" : " multi-card") : "";
    card.className = `score-card${extraClass}${isCurrent ? " active-turn" : ""}`;

    const editable = canEditPlayerUsername(p.index);
    const ownerTag = document.createElement("div");
    ownerTag.className = "owner-tag";
    if (state.mode === "1p") ownerTag.textContent = "Your Username";
    else if (editable) ownerTag.textContent = p.index === state.hostSeat ? "Your Username (Host)" : "Your Username (Editable)";
    else ownerTag.textContent = p.index === state.hostSeat ? "Host Username (Locked)" : "Locked (Only owner can edit)";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "name-input";
    input.value = p.name;
    input.readOnly = !editable;
    input.maxLength = 28;
    input.setAttribute("aria-label", `${p.name} Name`);
    input.addEventListener("change", () => {
      if (!canEditPlayerUsername(p.index)) return;
      state.players[idx] = { ...state.players[idx], name: input.value.trim() || `Player ${p.index}` };
      updateUI();
      syncOut();
    });

    const val = document.createElement("div");
    val.className = "score-value";
    val.textContent = `${p.score} pts`;

    card.appendChild(ownerTag);
    card.appendChild(input);
    card.appendChild(val);
    els.scoresGrid.appendChild(card);
  });
}

function renderBoard() {
  els.boardRows.innerHTML = "";

  if (!hasQuestionsForSubject(store, state.selectedSubject)) {
    const notice = document.createElement("div");
    notice.className = "status-line";
    notice.style.padding = "20px 14px";
    notice.style.textAlign = "center";
    notice.style.fontSize = "1rem";
    notice.textContent = SUBSCRIBER_ONLY_MESSAGE;
    els.boardRows.appendChild(notice);
    return;
  }

  const topics = getTopicsForSubject(store, state.selectedSubject);
  const canPick = isMyTurnToPick();

  topics.forEach((topic, rIdx) => {
    const row = document.createElement("div");
    row.className = "topic-row";

    const label = document.createElement("div");
    label.className = "topic-label";
    label.textContent = getTopicTitle(topic, rIdx);
    row.appendChild(label);

    (topic.questions || []).slice(0, 5).forEach((item, cIdx) => {
      const pts = getQuestionPoints(item, cIdx);
      const key = `${state.selectedSubject}_${rIdx}-${cIdx}`;
      const isUsed = Boolean(state.used[key]);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `q-btn${isUsed ? " used" : ""}`;
      btn.disabled = isUsed || !canPick;
      btn.innerHTML = `<span>${pts} Marks</span><span class="pts">${isUsed ? "Used" : canPick ? "Select" : "Locked"}</span>`;
      btn.addEventListener("click", () => openQuestion(rIdx, cIdx));
      row.appendChild(btn);
    });

    els.boardRows.appendChild(row);
  });
}

function updateTimerLabel() {
  const mins = String(Math.floor(Math.max(0, secondsLeft) / 60)).padStart(2, "0");
  const secs = String(Math.max(0, secondsLeft) % 60).padStart(2, "0");
  els.timerBadge.textContent = `${mins}:${secs}`;
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function startSyncedTimer(openedAt) {
  stopTimer();
  const baseTime = openedAt || Date.now();
  const tick = () => {
    const elapsedSec = Math.floor((Date.now() - baseTime) / 1000);
    secondsLeft = Math.max(0, QUESTION_DURATION_SECONDS - elapsedSec);
    updateTimerLabel();
    if (secondsLeft <= 0) {
      stopTimer();
      if (state.activeLock && !state.activeLock.answerSubmitted) handleTurnTimeout();
      else if (state.activeLock) syncQuestionModalFromState();
    }
  };
  tick();
  timerInterval = setInterval(tick, 1000);
}

function forceAdvanceStuckTurn() {
  stopTimer();
  els.questionModal.classList.remove("open");

  const currentLock = state.activeLock;
  if (currentLock) {
    const lid = currentLock.lockId || `${currentLock.openedAt}_${currentLock.player}_${currentLock.rIdx}_${currentLock.cIdx}`;
    state.activeLock = null;

    if (state.lastAdvancedLockId !== lid) {
      state.lastAdvancedLockId = lid;
      if (state.mode === "multi") {
        const count = getActiveRoster().length;
        state.roundPlays = (Number(state.roundPlays) || 0) + 1;
        if (state.roundPlays >= count) {
          state.completedTurns += 1;
          state.roundPlays = 0;
        }
        state.currentTurn = (Number(state.currentTurn) % count) + 1;
      } else {
        state.completedTurns += 1;
      }
    }
  }

  checkTurnLimitAndWinner();
  updateUI();
  syncOut();
}

function syncQuestionModalFromState() {
  if (
    state.page !== "board" ||
    !state.activeLock ||
    typeof state.activeLock.rIdx !== "number" ||
    typeof state.activeLock.cIdx !== "number"
  ) {
    stopTimer();
    els.questionModal.classList.remove("open");
    return;
  }

  const topics = getTopicsForSubject(store, state.selectedSubject);
  const { rIdx, cIdx, player, hintShown, selectedOption, answerSubmitted, chosenOption, openedAt } = state.activeLock;
  const topic = topics[rIdx];
  const rawItem = topic?.questions?.[cIdx];
  if (!topic || !rawItem) return;

  const item = getBoardQuestionForLock(rawItem, state.activeLock);
  const pts = getQuestionPoints(item, cIdx);
  const canControl = isActivePlayerOnThisDevice();
  const turnPlayerName = getPlayerByIndex(player)?.name || `Player ${player}`;
  const elapsedSec = Math.floor((Date.now() - (openedAt || Date.now())) / 1000);
  const countdownFinished = elapsedSec >= QUESTION_DURATION_SECONDS;
  const resolvedState = Boolean(answerSubmitted) || countdownFinished;

  els.qModalTitle.textContent = `${getTopicTitle(topic, rIdx)} • ${pts} Marks`;
  els.qModalTurnInfo.textContent =
    countdownFinished && !answerSubmitted
      ? `Time's up! Any player can click "Continue to Next Turn" to proceed.`
      : canControl
      ? `${turnPlayerName}'s Turn — Select an option and submit within 1:30.`
      : `Viewing ${turnPlayerName}'s selected question live on this device.`;
  els.qModalText.textContent = item.q;

  els.mcqOptions.innerHTML = "";
  (item.options || []).forEach((optText, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mcq-option-btn";
    btn.textContent = optText;

    if (!resolvedState) {
      btn.disabled = !canControl;
      if (selectedOption === idx) btn.classList.add("selected");
      btn.addEventListener("click", () => {
        if (!canControl || !state.activeLock || state.activeLock.answerSubmitted || countdownFinished) return;
        state.activeLock.selectedOption = idx;
        syncQuestionModalFromState();
        syncOut();
      });
    } else {
      btn.disabled = true;
      if (idx === item.correct) btn.classList.add("correct-choice");
      else if (idx === chosenOption && chosenOption !== item.correct) btn.classList.add("wrong-choice");
    }

    els.mcqOptions.appendChild(btn);
  });

  els.qHintBox.textContent = `Clinical Hint: ${item.hint}`;
  els.qHintBox.classList.toggle("visible", Boolean(hintShown));
  els.hintBtn.disabled = !canControl || Boolean(hintShown) || resolvedState;

  if (resolvedState) {
    const isCorrect = answerSubmitted && chosenOption === item.correct;
    const prefix =
      !answerSubmitted || chosenOption === null || chosenOption === undefined
        ? "Time expired! "
        : isCorrect
        ? `Correct (+${pts} pts)! `
        : "Incorrect (0 pts). ";
    els.qAnswerBox.textContent = `${prefix}Correct Answer: ${item.options[item.correct]} — ${item.explanation}`;
    els.qAnswerBox.classList.add("visible");
    els.submitMcqBtn.style.display = "none";
    els.closeQBtn.style.display = "inline-block";
    els.closeQBtn.disabled = false;
    els.closeQBtn.textContent = "Continue to Next Turn";
  } else {
    els.qAnswerBox.textContent = "";
    els.qAnswerBox.classList.remove("visible");
    els.submitMcqBtn.style.display = canControl ? "inline-block" : "none";
    els.submitMcqBtn.disabled = !canControl || typeof selectedOption !== "number";
    els.closeQBtn.style.display = canControl ? "inline-block" : "none";
    els.closeQBtn.disabled = false;
    els.closeQBtn.textContent = "End Turn / Close (0 pts)";
  }

  els.questionModal.classList.add("open");
  startSyncedTimer(openedAt);
}

function updateUI() {
  const isMulti = state.mode === "multi";
  const isSetupPage = state.page === "setup";
  const isBoardPage = state.page === "board";
  const isRevisionPage = state.page === "revision";
  const subjLabel = getSubjectLabel(store, state.selectedSubject);
  const roster = getActiveRoster();
  const playerCount = roster.length;

  els.setupPage.classList.toggle("hidden", !isSetupPage);
  els.boardPage.classList.toggle("hidden", !isBoardPage);
  els.revisionPage.classList.toggle("hidden", !isRevisionPage);
  els.backToHomeBtn.classList.toggle("hidden", isSetupPage);

  els.menuRevisionBtn.classList.toggle("active-mode", isRevisionPage);

  if (isBoardPage) {
    els.headerSubtitle.textContent = `${state.selectedYear} • ${subjLabel} • Marks Board`;
    els.boardPage.prepend(els.scoresGrid);
  } else if (isRevisionPage) {
    els.headerSubtitle.textContent = `Deep Revision Mode • ${revState.year}`;
  } else {
    els.headerSubtitle.textContent = "Select MD1–MD5 to choose a subject";
    els.setupPage.appendChild(els.scoresGrid);
  }

  if (isMulti && (state.currentTurn < 1 || state.currentTurn > playerCount)) state.currentTurn = 1;
  if (isMulti && (mySeat < 1 || mySeat > playerCount)) mySeat = 1;

  els.menu1pBtn.classList.toggle("active-mode", !isMulti);
  els.menuMultiBtn.classList.toggle("active-mode", isMulti);
  els.rosterControls.classList.toggle("visible", isMulti);
  els.rosterCountText.textContent = `Players in game: ${playerCount} / ${MAX_MULTI_PLAYERS} (Min ${MIN_MULTI_PLAYERS} to start)`;
  els.addPlayerBtn.disabled = !canAddPlayerOnThisDevice();
  els.removePlayerBtn.disabled = !isMulti || !isHostOnThisDevice() || playerCount <= MIN_MULTI_PLAYERS;

  els.permissionRow.classList.toggle("visible", isMulti);
  els.allowAddToggleBtn.disabled = !isHostOnThisDevice();
  els.allowAddToggleBtn.classList.toggle("active-mode", Boolean(state.allowOthersToAdd));
  els.allowAddToggleBtn.textContent = `Allow Others to Add: ${state.allowOthersToAdd ? "ON" : "OFF"}`;
  els.addPermissionHint.textContent = isHostOnThisDevice()
    ? state.allowOthersToAdd
      ? "Other players can add players right now"
      : "Only you (Host) can add players"
    : state.allowOthersToAdd
    ? "Host allowed others to add players"
    : "Only Host can add players";

  const currentName = (isMulti ? getPlayerByIndex(state.currentTurn) : roster[0])?.name || "Player 1";
  const mySeatName = getPlayerByIndex(mySeat)?.name || `Player ${mySeat}`;
  const hostName = getPlayerByIndex(state.hostSeat)?.name || `Player ${state.hostSeat}`;

  els.activeTurnBadge.textContent = isMulti ? `Turn: ${currentName}` : `Solo: ${roster[0].name}`;
  els.activeTurnBadge.className = !isMulti
    ? "turn-pill p1"
    : state.currentTurn === 1
    ? "turn-pill p1"
    : state.currentTurn === 2
    ? "turn-pill p2"
    : "turn-pill multi";

  els.turnLimitButtons.querySelectorAll("button").forEach((btn) => {
    btn.classList.toggle("active-mode", Number(btn.dataset.turns) === state.maxTurns);
  });

  const limitLabel = state.maxTurns === 0 ? "All" : `${state.maxTurns}`;
  els.turnProgressText.textContent = isMulti
    ? `Completed turns: ${state.completedTurns} / ${limitLabel} • Round plays: ${state.roundPlays} / ${playerCount}`
    : `Completed turns: ${state.completedTurns} / ${limitLabel}`;

  if (isMulti) {
    els.seatBar.classList.add("visible");
    els.mySeatChip.textContent = `This Device: ${mySeatName} (Seat ${mySeat})`;
    els.hostBadgeChip.textContent = isHostOnThisDevice() ? "You Are Host" : `Host: ${hostName} (Seat ${state.hostSeat})`;
    els.seatSelect.innerHTML = "";
    roster.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = String(p.index);
      opt.textContent = `Seat ${p.index} — ${p.name}`;
      if (p.index === mySeat) opt.selected = true;
      els.seatSelect.appendChild(opt);
    });
  } else {
    els.seatBar.classList.remove("visible");
  }

  if (state.roomCode) {
    els.roomCodeInput.value = state.roomCode;
    els.roomStatusText.textContent = `Room ${state.roomCode} active (${playerCount}/${MAX_MULTI_PLAYERS} players) • Host: ${hostName}.`;
  } else if (isMulti) {
    els.roomStatusText.textContent = "Generating 4-digit room code...";
  } else {
    els.roomStatusText.textContent =
      "Select Multiple Player to auto-generate a 4-digit room code and sync devices (2–6 players).";
  }

  if (!hasQuestionsForSubject(store, state.selectedSubject)) {
    els.boardBanner.className = "board-banner waiting";
    els.boardBannerText.textContent = SUBSCRIBER_ONLY_MESSAGE;
    els.boardBannerRule.textContent = "";
  } else if (state.gameOver) {
    els.boardBanner.className = "board-banner";
    els.boardBannerText.textContent = `${subjLabel} match finished! Review the board or open menu to reset.`;
    els.boardBannerRule.textContent = "Game Over";
  } else if (state.activeLock) {
    const lockerName = getPlayerByIndex(state.activeLock.player)?.name || `Player ${state.activeLock.player}`;
    els.boardBanner.className = "board-banner waiting";
    els.boardBannerText.textContent = `${lockerName} selected a ${subjLabel} question — displayed across connected devices.`;
    els.boardBannerRule.textContent = "Question Open";
  } else if (isMulti && Number(state.currentTurn) !== Number(mySeat)) {
    els.boardBanner.className = "board-banner waiting";
    els.boardBannerText.textContent = `Waiting for ${currentName}'s turn in ${subjLabel}. Your tiles unlock automatically once ${currentName} finishes.`;
    els.boardBannerRule.textContent = "Opponent's Turn";
  } else {
    els.boardBanner.className = "board-banner your-turn";
    els.boardBannerText.textContent = `${currentName}'s turn (${subjLabel}) — tap a question tile to open it on all devices.`;
    els.boardBannerRule.textContent = "Your Turn";
  }

  renderLandingYearsAndSubjects();
  renderScoresGrid();
  renderBoard();
  renderRevisionView();
  syncQuestionModalFromState();
  persistLocalSession();
}

function checkTurnLimitAndWinner() {
  const topics = getTopicsForSubject(store, state.selectedSubject);
  const totalQuestions = topics.reduce((sum, t) => sum + (t.questions?.length || 0), 0);
  const usedForSubject = Object.keys(state.used).filter((k) => k.startsWith(`${state.selectedSubject}_`)).length;
  if ((state.maxTurns > 0 && state.completedTurns >= state.maxTurns) || (totalQuestions > 0 && usedForSubject >= totalQuestions)) {
    state.gameOver = true;
    showWinnerModal();
  }
}

function showWinnerModal() {
  stopTimer();
  els.questionModal.classList.remove("open");
  const roster = getActiveRoster();

  if (state.mode === "1p") {
    const solo = roster[0];
    els.winnerNameText.textContent = solo.name;
    els.winnerScoreSummary.textContent = `Final Score: ${solo.score} pts (${state.completedTurns} turns completed)`;
    els.finalBreakdownText.textContent = `Subject: ${getSubjectLabel(store, state.selectedSubject)}. Tap Play Again for a fresh match.`;
  } else {
    const sorted = [...roster].sort((a, b) => b.score - a.score);
    const topScore = sorted[0].score;
    const leaders = sorted.filter((p) => p.score === topScore);
    if (leaders.length > 1) {
      els.winnerNameText.textContent = "It's a Tie!";
      els.winnerScoreSummary.textContent = `${leaders.map((p) => p.name).join(" & ")} tied at ${topScore} pts`;
    } else {
      els.winnerNameText.textContent = leaders[0].name;
      els.winnerScoreSummary.textContent = `Winning Score: ${leaders[0].score} pts`;
    }
    els.finalBreakdownText.textContent = `Standings (${state.completedTurns} full turns): ${sorted
      .map((p) => `${p.name}: ${p.score} pts`)
      .join(" • ")}`;
  }

  els.winnerModal.classList.add("open");
}

function openQuestion(rIdx, cIdx) {
  if (!isMyTurnToPick()) return;
  const key = `${state.selectedSubject}_${rIdx}-${cIdx}`;
  if (state.used[key]) return;

  const openedAt = Date.now();
  state.used[key] = true;
  state.activeLock = {
    lockId: `${openedAt}_${state.currentTurn}_${rIdx}_${cIdx}`,
    player: state.currentTurn,
    rIdx,
    cIdx,
    key,
    openedAt,
    hintShown: false,
    selectedOption: null,
    answerSubmitted: false,
    chosenOption: null
  };

  updateUI();
  syncOut();
}

function submitSelectedMcq() {
  if (!state.activeLock || !isActivePlayerOnThisDevice() || state.activeLock.answerSubmitted) return;
  const chosen = state.activeLock.selectedOption;
  if (typeof chosen !== "number") return;

  const rawItem = getTopicsForSubject(store, state.selectedSubject)[state.activeLock.rIdx]?.questions?.[state.activeLock.cIdx];
  if (!rawItem) return;

  const item = getBoardQuestionForLock(rawItem, state.activeLock);
  const pts = getQuestionPoints(item, state.activeLock.cIdx);
  stopTimer();
  state.activeLock.answerSubmitted = true;
  state.activeLock.chosenOption = chosen;

  if (chosen === item.correct) {
    const target = state.players.find((p) => p.index === (state.activeLock.player || state.currentTurn));
    if (target) target.score = (Number(target.score) || 0) + pts;
  }

  updateUI();
  syncOut();
}

function handleTurnTimeout() {
  if (!state.activeLock || state.activeLock.answerSubmitted) return;
  stopTimer();
  state.activeLock.answerSubmitted = true;
  state.activeLock.chosenOption = null;
  updateUI();
  if (isActivePlayerOnThisDevice()) syncOut();
}

function completeTurnAndCloseModal() {
  const elapsedSec = state.activeLock?.openedAt ? Math.floor((Date.now() - state.activeLock.openedAt) / 1000) : 0;
  const canAdvance = isActivePlayerOnThisDevice() || Boolean(state.activeLock?.answerSubmitted) || elapsedSec >= QUESTION_DURATION_SECONDS;
  if (!canAdvance && state.activeLock) return;
  forceAdvanceStuckTurn();
}

function renderRevisionView() {
  if (state.page !== "revision") return;

  els.revStepYear.classList.toggle("hidden", revState.step !== "year");
  els.revStepSubject.classList.toggle("hidden", revState.step !== "subject");
  els.revStepTopic.classList.toggle("hidden", revState.step !== "topic");
  els.revQuizStage.classList.toggle("hidden", revState.step !== "quiz");

  if (revState.step === "year") {
    els.revBreadcrumb.textContent = "Step 1: Choose Year (MD1–MD5)";
    els.revStepYear.querySelectorAll("button[data-rev-md]").forEach((btn) => {
      btn.classList.toggle("selected-md", btn.dataset.revMd === revState.year);
    });
  } else if (revState.step === "subject") {
    els.revBreadcrumb.textContent = `${revState.year} → Choose Subject`;
    const subs = getRevisionSubjectsForYear(store, revState.year);
    els.revSubjectGrid.innerHTML = "";
    if (subs.length === 0) {
      els.revSubjectGrid.innerHTML = `<div class="status-line">${
        revState.year === "MD1" || revState.year === "MD2"
          ? EMPTY_YEAR_SUBSCRIBER_MESSAGE
          : `No subjects configured for ${revState.year} yet.`
      }</div>`;
      return;
    }

    subs.forEach((s) => {
      const locked = Boolean(subManager && subManager.isRevisionSubjectLocked(s.id));
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "subject-tile";
      btn.innerHTML = `<span class="subject-tile-name">${s.label}${locked ? " 🔒" : ""}</span>`;
      btn.addEventListener("click", () => {
        if (locked && subManager) {
          subManager.requestPremiumAccess(() => {
            revState.subjectId = s.id;
            revState.topicIndex = null;
            revState.step = "topic";
            renderRevisionView();
          });
          return;
        }
        revState.subjectId = s.id;
        revState.topicIndex = null;
        revState.step = "topic";
        renderRevisionView();
      });
      els.revSubjectGrid.appendChild(btn);
    });
  } else if (revState.step === "topic") {
    els.revBreadcrumb.textContent = `${revState.year} → ${getSubjectLabel(store, revState.subjectId)} → Choose Topic`;
    const topics = getRevisionTopics(store, revState.year, revState.subjectId);
    els.revTopicList.innerHTML = "";
    els.revConfirmStartBtn.disabled = revState.topicIndex === null;

    topics.forEach((t, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `rev-topic-item${revState.topicIndex === idx ? " active-topic" : ""}`;
      btn.innerHTML = `<span>${getTopicTitle(t, idx)}</span>`;
      btn.addEventListener("click", () => {
        revState.topicIndex = idx;
        renderRevisionView();
      });
      els.revTopicList.appendChild(btn);
    });
  } else if (revState.step === "quiz") {
    const topics = getRevisionTopics(store, revState.year, revState.subjectId);
    const topicObj = topics[revState.topicIndex] || topics[0];
    const qs = revState.questions || [];
    const total = Math.max(1, qs.length);
    const idx = Math.min(Math.max(0, revState.currentIndex), qs.length - 1);
    const item = getRevisionQuestionForDisplay(qs[idx], idx);

    let rightCount = 0;
    let wrongCount = 0;
    Object.entries(revState.answers).forEach(([qIdxStr, chosenIdx]) => {
      const qObj = getRevisionQuestionForDisplay(qs[Number(qIdxStr)], Number(qIdxStr));
      if (qObj && typeof chosenIdx === "number") {
        if (chosenIdx === qObj.correct) rightCount += 1;
        else wrongCount += 1;
      }
    });

    const pct = qs.length > 1 ? Math.round((idx / (qs.length - 1)) * 100) : 100;
    els.revBreadcrumb.textContent = `${revState.year} • ${topicObj ? getTopicTitle(topicObj, revState.topicIndex || 0) : "Quiz"}`;
    els.revProgressFill.style.width = `${pct}%`;
    els.revScrubberDot.style.left = `${pct}%`;
    els.revScrubberInput.min = "1";
    els.revScrubberInput.max = String(total);
    els.revScrubberInput.value = String(idx + 1);
    els.revCounterText.textContent = `${idx + 1} / ${qs.length}`;
    els.revWrongPill.textContent = `✕ ${wrongCount}`;
    els.revRightPill.textContent = `✓ ${rightCount}`;

    if (!item) return;
    els.revQuestionLabel.textContent = `Question ${idx + 1}`;
    els.revQuestionText.textContent = item.q;

    const chosenAns = revState.answers[idx];
    const hasAnswered = typeof chosenAns === "number";

    els.revOptionsBox.innerHTML = "";
    (item.options || []).forEach((optText, oIdx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "rev-opt-btn";
      btn.textContent = optText;
      if (hasAnswered) {
        if (oIdx === item.correct) btn.classList.add("correct");
        else if (oIdx === chosenAns && chosenAns !== item.correct) btn.classList.add("wrong");
      }
      btn.addEventListener("click", () => {
        if (typeof revState.answers[idx] === "number") return;
        revState.answers[idx] = oIdx;
        renderRevisionView();
      });
      els.revOptionsBox.appendChild(btn);
    });

    els.revHintBox.textContent = `Hint: ${item.hint || "Think through the core clinical mechanism."}`;
    els.revHintBox.classList.toggle("visible", Boolean(revState.hintOpen));
    if (hasAnswered) {
      els.revExplanationBox.textContent = `${chosenAns === item.correct ? "Correct!" : "Incorrect."} ${item.explanation || ""}`;
      els.revExplanationBox.classList.add("visible");
    } else {
      els.revExplanationBox.textContent = "";
      els.revExplanationBox.classList.remove("visible");
    }

    els.revPrevBtn.disabled = idx <= 0;
    els.revNextBtn.textContent = idx >= qs.length - 1 ? "Topics" : "Next";
  }
}

function applyRemoteState(incoming, options = {}) {
  if (!incoming || typeof incoming !== "object") return;
  suppressBroadcast = true;
  if (["board", "setup", "revision"].includes(incoming.page)) state.page = incoming.page;
  if (["MD1", "MD2", "MD3", "MD4", "MD5"].includes(incoming.selectedYear)) state.selectedYear = incoming.selectedYear;
  if (incoming.selectedSubject && store.subjects.some((s) => s.id === incoming.selectedSubject)) {
    state.selectedSubject = incoming.selectedSubject;
  }
  state.mode = incoming.mode === "multi" ? "multi" : "1p";
  if (typeof incoming.hostSeat === "number" && incoming.hostSeat >= 1 && incoming.hostSeat <= MAX_MULTI_PLAYERS) {
    state.hostSeat = incoming.hostSeat;
  }
  state.allowOthersToAdd = Boolean(incoming.allowOthersToAdd);
  if (Array.isArray(incoming.players) && incoming.players.length > 0) {
    const incomingCount = state.mode === "multi" ? Math.min(MAX_MULTI_PLAYERS, Math.max(MIN_MULTI_PLAYERS, incoming.players.length)) : 1;
    state.players = makePlayers(incomingCount, incoming.players);
  }
  if (typeof incoming.sessionId === "string" && incoming.sessionId.length > 0) state.sessionId = incoming.sessionId;
  state.currentTurn = Number(incoming.currentTurn) || 1;
  state.roundPlays = Number(incoming.roundPlays) || 0;
  state.completedTurns = Number(incoming.completedTurns) || 0;
  state.maxTurns = incoming.maxTurns === 0 ? 0 : Number(incoming.maxTurns) || 10;
  state.used = incoming.used && typeof incoming.used === "object" ? incoming.used : {};
  state.gameOver = Boolean(incoming.gameOver);
  state.lastAdvancedLockId = incoming.lastAdvancedLockId || state.lastAdvancedLockId;
  state.activeLock = incoming.activeLock && typeof incoming.activeLock === "object" ? { ...incoming.activeLock } : null;

  updateUI();
  if (state.gameOver) showWinnerModal();
  suppressBroadcast = false;
  if (!options.skipSync) persistLocalSession();
}

function getSnapshot() {
  return {
    page: state.page,
    selectedYear: state.selectedYear,
    selectedSubject: state.selectedSubject,
    mode: state.mode,
    players: getActiveRoster().map((p) => ({ ...p })),
    hostSeat: state.hostSeat,
    allowOthersToAdd: Boolean(state.allowOthersToAdd),
    currentTurn: state.currentTurn,
    roundPlays: state.roundPlays,
    completedTurns: state.completedTurns,
    maxTurns: state.maxTurns,
    used: { ...state.used },
    roomCode: state.roomCode,
    gameOver: state.gameOver,
    lastAdvancedLockId: state.lastAdvancedLockId,
    activeLock: state.activeLock ? { ...state.activeLock } : null,
    sessionId: state.sessionId,
    updatedAt: Date.now()
  };
}

function syncOut() {
  persistLocalSession();
  if (suppressBroadcast) return;
  const snap = getSnapshot();
  const keyCode = state.roomCode || "solo";
  try {
    localStorage.setItem(`sixseven_room_${keyCode}`, JSON.stringify(snap));
  } catch (_) {}
  if (channel) channel.postMessage({ roomCode: keyCode, payload: snap });
  if (db && state.roomCode) {
    set(ref(db, `rooms/${state.roomCode}`), snap).catch((err) => console.warn("Firebase write error:", err));
  }
}

function subscribeToRoom(code, isJoiningExisting = false, opts = {}) {
  const clean = normalizeCode(code);
  if (clean.length !== 4) return;
  state.roomCode = clean;
  els.roomCodeInput.value = clean;

  if (typeof unsubscribeRoom === "function") {
    unsubscribeRoom();
    unsubscribeRoom = null;
  }

  let remoteFound = false;
  try {
    const cached = localStorage.getItem(`sixseven_room_${clean}`);
    if (cached) {
      remoteFound = true;
      applyRemoteState(JSON.parse(cached), { skipSync: true });
    }
  } catch (_) {}

  if (!opts.preserveLocalSeat && isJoiningExisting) {
    if (!remoteFound && getActiveRoster().length < MIN_MULTI_PLAYERS) {
      state.players = makePlayers(MIN_MULTI_PLAYERS, state.players);
    }
    mySeat = Number(state.hostSeat) === 1 ? 2 : 1;
    if (mySeat > getActiveRoster().length) mySeat = getActiveRoster().length;
  }

  if (db) {
    unsubscribeRoom = onValue(ref(db, `rooms/${clean}`), (snapshot) => {
      const val = snapshot.val();
      if (val) applyRemoteState(val);
      else syncOut();
    });
  } else {
    syncOut();
  }
  updateUI();
}

function resetGame(keepRoom = true) {
  stopTimer();
  els.questionModal.classList.remove("open");
  els.winnerModal.classList.remove("open");
  state.completedTurns = 0;
  state.roundPlays = 0;
  state.currentTurn = 1;
  state.lastAdvancedLockId = null;
  state.players = state.players.map((p) => ({ ...p, score: 0 }));
  state.used = {};
  state.gameOver = false;
  state.activeLock = null;
  state.sessionId = createSessionToken();
  if (!keepRoom) state.roomCode = "";
  updateUI();
  syncOut();
}

// Drawer & Split Standard / Premium Events
els.openDrawerBtn.addEventListener("click", () => setDrawerOpen(true));
els.closeDrawerBtn.addEventListener("click", () => setDrawerOpen(false));
els.drawerBackdrop.addEventListener("click", () => setDrawerOpen(false));

els.menuStandardBtn.addEventListener("click", () => {
  if (subManager) subManager.switchToStandard();
  stopTimer();
  els.questionModal.classList.remove("open");
  state.page = "setup";
  setDrawerOpen(false);
  updateUI();
  syncOut();
});

els.menuPremiumBtn.addEventListener("click", () => {
  setDrawerOpen(false);
  if (subManager) {
    subManager.requestPremiumAccess(() => {
      updateUI();
    });
  }
});

els.menu1pBtn.addEventListener("click", () => {
  state.mode = "1p";
  state.currentTurn = 1;
  state.roundPlays = 0;
  state.sessionId = createSessionToken();
  mySeat = 1;
  setDrawerOpen(false);
  updateUI();
  syncOut();
});

els.menuMultiBtn.addEventListener("click", () => {
  state.mode = "multi";
  if (state.players.length < MIN_MULTI_PLAYERS || state.players.length > MAX_MULTI_PLAYERS) {
    state.players = makePlayers(MIN_MULTI_PLAYERS, state.players);
  }
  state.hostSeat = 1;
  state.allowOthersToAdd = false;
  state.currentTurn = 1;
  state.roundPlays = 0;
  state.sessionId = createSessionToken();
  mySeat = 1;
  if (!state.roomCode || state.roomCode.length !== 4) state.roomCode = random4DigitCode();
  subscribeToRoom(state.roomCode, false);
  syncOut();
  setDrawerOpen(false);
});

els.menuRevisionBtn.addEventListener("click", () => {
  stopTimer();
  els.questionModal.classList.remove("open");
  state.page = "revision";
  revState.step = "year";
  revState.year = state.selectedYear || "MD5";
  setDrawerOpen(false);
  updateUI();
  syncOut();
});

els.menuEndNowBtn.addEventListener("click", () => {
  setDrawerOpen(false);
  state.gameOver = true;
  state.activeLock = null;
  updateUI();
  syncOut();
  showWinnerModal();
});

els.menuResetBtn.addEventListener("click", () => {
  setDrawerOpen(false);
  resetGame(true);
});

els.menuQuitBtn.addEventListener("click", () => {
  setDrawerOpen(false);
  resetGame(true);
  state.page = "setup";
  updateUI();
  syncOut();
});

els.backToHomeBtn.addEventListener("click", () => {
  stopTimer();
  els.questionModal.classList.remove("open");
  state.page = "setup";
  updateUI();
  syncOut();
});

els.mdYearButtons.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-md]");
  if (!btn) return;
  state.selectedYear = btn.dataset.md;
  renderLandingYearsAndSubjects();
  persistLocalSession();
});

els.startGameYesBtn.addEventListener("click", () => {
  if (state.pendingSubject) state.selectedSubject = state.pendingSubject;
  state.page = "board";
  state.gameOver = false;
  state.completedTurns = 0;
  state.roundPlays = 0;
  state.currentTurn = 1;
  state.lastAdvancedLockId = null;
  state.activeLock = null;
  state.sessionId = createSessionToken();
  els.subjectConfirmModal.classList.remove("open");
  updateUI();
  syncOut();
});

els.cancelSubjectModalBtn.addEventListener("click", () => els.subjectConfirmModal.classList.remove("open"));

els.allowAddToggleBtn.addEventListener("click", () => {
  if (!isHostOnThisDevice()) return;
  state.allowOthersToAdd = !state.allowOthersToAdd;
  updateUI();
  syncOut();
});

els.addPlayerBtn.addEventListener("click", () => {
  if (!canAddPlayerOnThisDevice()) return;
  const roster = getActiveRoster();
  if (roster.length >= MAX_MULTI_PLAYERS) return;
  state.players = makePlayers(roster.length + 1, roster);
  state.roundPlays = 0;
  updateUI();
  syncOut();
});

els.removePlayerBtn.addEventListener("click", () => {
  if (state.mode !== "multi" || !isHostOnThisDevice()) return;
  const roster = getActiveRoster();
  if (roster.length <= MIN_MULTI_PLAYERS) return;
  state.players = makePlayers(roster.length - 1, roster);
  state.roundPlays = 0;
  if (state.currentTurn > state.players.length) state.currentTurn = 1;
  if (mySeat > state.players.length) mySeat = 1;
  updateUI();
  syncOut();
});

els.turnLimitButtons.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-turns]");
  if (!btn) return;
  state.maxTurns = Number(btn.dataset.turns);
  checkTurnLimitAndWinner();
  updateUI();
  syncOut();
});

els.generateRoomBtn.addEventListener("click", () => {
  state.mode = "multi";
  if (state.players.length < MIN_MULTI_PLAYERS) state.players = makePlayers(MIN_MULTI_PLAYERS, state.players);
  state.hostSeat = 1;
  state.allowOthersToAdd = false;
  mySeat = 1;
  state.currentTurn = 1;
  state.roundPlays = 0;
  state.sessionId = createSessionToken();
  state.roomCode = random4DigitCode();
  subscribeToRoom(state.roomCode, false);
  syncOut();
});

els.joinRoomBtn.addEventListener("click", () => {
  const clean = normalizeCode(els.roomCodeInput.value);
  if (clean.length !== 4) {
    els.roomStatusText.textContent = "Enter a valid 4-digit room code (example: 4829).";
    return;
  }
  state.mode = "multi";
  if (state.players.length < MIN_MULTI_PLAYERS) state.players = makePlayers(MIN_MULTI_PLAYERS, state.players);
  subscribeToRoom(clean, true);
});

els.seatSelect.addEventListener("change", () => {
  const chosenSeat = Number(els.seatSelect.value);
  if (chosenSeat >= 1 && chosenSeat <= getActiveRoster().length) {
    mySeat = chosenSeat;
    updateUI();
  }
});

els.roomCodeInput.addEventListener("input", () => {
  els.roomCodeInput.value = normalizeCode(els.roomCodeInput.value);
});

els.hintBtn.addEventListener("click", () => {
  if (!state.activeLock || !isActivePlayerOnThisDevice()) return;
  state.activeLock.hintShown = true;
  updateUI();
  syncOut();
});

els.submitMcqBtn.addEventListener("click", submitSelectedMcq);
els.closeQBtn.addEventListener("click", completeTurnAndCloseModal);
els.playAgainBtn.addEventListener("click", () => resetGame(true));
els.closeWinnerBtn.addEventListener("click", () => els.winnerModal.classList.remove("open"));

els.revExitToHomeBtn.addEventListener("click", () => {
  state.page = "setup";
  updateUI();
  syncOut();
});

els.revStepYear.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-rev-md]");
  if (!btn) return;
  revState.year = btn.dataset.revMd;
  revState.subjectId = null;
  revState.topicIndex = null;
  revState.step = "subject";
  renderRevisionView();
});

els.revBackToYearBtn.addEventListener("click", () => {
  revState.step = "year";
  renderRevisionView();
});

els.revBackToSubjectBtn.addEventListener("click", () => {
  revState.step = "subject";
  renderRevisionView();
});

els.revConfirmStartBtn.addEventListener("click", () => {
  if (revState.topicIndex === null) return;
  const topicObj = getRevisionTopics(store, revState.year, revState.subjectId)[revState.topicIndex];
  revState.questions = Array.isArray(topicObj?.questions) ? topicObj.questions : [];
  revState.currentIndex = 0;
  revState.answers = {};
  revState.hintOpen = false;
  revState.sessionId = createSessionToken();
  revState.step = "quiz";
  renderRevisionView();
});

els.revScrubberInput.addEventListener("input", () => {
  if (revState.step !== "quiz" || !revState.questions.length) return;
  const clampedIdx = Math.min(Math.max(0, Number(els.revScrubberInput.value) - 1), revState.questions.length - 1);
  if (clampedIdx !== revState.currentIndex) {
    revState.currentIndex = clampedIdx;
    revState.hintOpen = false;
    renderRevisionView();
  }
});

els.revHintToggleBtn.addEventListener("click", () => {
  revState.hintOpen = !revState.hintOpen;
  renderRevisionView();
});

els.revPrevBtn.addEventListener("click", () => {
  if (revState.currentIndex > 0) {
    revState.currentIndex -= 1;
    revState.hintOpen = false;
    renderRevisionView();
  }
});

els.revNextBtn.addEventListener("click", () => {
  if (revState.currentIndex < revState.questions.length - 1) {
    revState.currentIndex += 1;
    revState.hintOpen = false;
    renderRevisionView();
  } else {
    revState.step = "topic";
    renderRevisionView();
  }
});

if (channel) {
  channel.addEventListener("message", (event) => {
    const msg = event.data;
    if (msg && msg.roomCode === (state.roomCode || "solo") && msg.payload) {
      applyRemoteState(msg.payload);
    }
  });
}

async function initGame() {
  restoreLocalSession();
  await loadSubjectsManifest(store, state.selectedSubject, (fallbackId) => {
    state.selectedSubject = fallbackId;
  });
  await loadAllSubjectQuestionFiles(store);
  await loadRevisionManifestAndFiles(store);
  updateUI();
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("Service worker registration failed:", err);
    });
  });
}

initGame();
