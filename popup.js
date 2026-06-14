const EXPECTED_CONTENT_VERSION = "1.9.0";
const MESSAGE_LIST_USERS = "TPF_LIST_USERS_1_9_0";
const MESSAGE_RESULT_TOPIC = "TPF_RESULT_TOPIC_1_9_0";
const MESSAGE_SHOW_FILTER = "TPF_SHOW_FILTER_1_9_0";
const MESSAGE_RESULT_FILTERED_TOPIC = "TPF_RESULT_FILTERED_TOPIC_1_9_0";
const MESSAGE_CLEAR_FILTER = "TPF_CLEAR_FILTER_1_9_0";
const SELECTED_USERS_STORAGE_PREFIX = "tpf-topic-saver-selected-users:";

const statusNode = document.querySelector("#status");
const userListNode = document.querySelector("#user-list");

let currentTopicId = "";
let topicUsers = [];

document.querySelector("[data-action='show-filter']").addEventListener("click", () => {
  showFilter().catch(handleError);
});

document.querySelector("[data-action='result-topic']").addEventListener("click", () => {
  showTopicResult().catch(handleError);
});

document.querySelector("[data-action='result-filtered']").addEventListener("click", () => {
  showFilteredResult().catch(handleError);
});

document.querySelector("[data-action='clear-filter']").addEventListener("click", () => {
  clearFilter().catch(handleError);
});

document.querySelector("[data-action='refresh-users']").addEventListener("click", () => {
  scanUsers().catch(handleError);
});

document.querySelector("[data-action='select-all-users']").addEventListener("click", () => {
  setAllUsersSelected(true);
});

document.querySelector("[data-action='clear-users']").addEventListener("click", () => {
  setAllUsersSelected(false);
});

scanUsers().catch(handleError);

async function scanUsers() {
  setBusy(true);
  setStatus("Scanning users...");
  renderUserMessage("Scanning users...");

  const tab = await getCurrentTopicTab();
  const result = await sendTopicMessage(tab.id, {
    type: MESSAGE_LIST_USERS,
  });

  ensureSuccess(result, "Could not scan topic users.");

  currentTopicId = String(result.topicId || "");
  topicUsers = Array.isArray(result.users) ? result.users : [];
  renderUserList(topicUsers);

  setStatus(`Found ${topicUsers.length} users.`);
  setBusy(false);
}

async function showFilter() {
  const users = getSelectedUsers();

  setBusy(true);
  setStatus("Building exchange view...");

  const tab = await getCurrentTopicTab();
  const result = await sendTopicMessage(tab.id, {
    type: MESSAGE_SHOW_FILTER,
    users,
  });

  ensureSuccess(result, "Could not filter topic.");
  setStatus(`Showing ${result.postsCount} matching posts.`);
  setBusy(false);
}

async function showTopicResult() {
  setBusy(true);
  setStatus("Opening result...");

  const tab = await getCurrentTopicTab();
  const result = await sendTopicMessage(tab.id, {
    type: MESSAGE_RESULT_TOPIC,
  });

  ensureSuccess(result, "Could not open result.");
  setStatus(`Showing ${result.postsCount} posts.`);
  setBusy(false);
  setTimeout(() => window.close(), 150);
}

async function showFilteredResult() {
  const users = getSelectedUsers();

  setBusy(true);
  setStatus("Opening filtered result...");

  const tab = await getCurrentTopicTab();
  const result = await sendTopicMessage(tab.id, {
    type: MESSAGE_RESULT_FILTERED_TOPIC,
    users,
  });

  ensureSuccess(result, "Could not open filtered result.");
  setStatus(`Showing ${result.postsCount} filtered posts.`);
  setBusy(false);
  setTimeout(() => window.close(), 150);
}

async function clearFilter() {
  setBusy(true);
  setStatus("Clearing filter view...");

  const tab = await getCurrentTopicTab();
  const result = await sendTopicMessage(tab.id, {
    type: MESSAGE_CLEAR_FILTER,
  });

  ensureSuccess(result, "Could not clear filter view.");
  setStatus("Filter view cleared.");
  setBusy(false);
}

async function getCurrentTopicTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) {
    throw new Error("No active tab found.");
  }

  validateTopicTab(tab);
  return tab;
}

function validateTopicTab(tab) {
  let url;

  try {
    url = new URL(tab.url || "");
  } catch {
    throw new Error("Open a The Philosophy Forum topic page first.");
  }

  if (
    url.hostname !== "www.thephilosophyforum.com" ||
    !url.pathname.startsWith("/t/")
  ) {
    throw new Error("Open a The Philosophy Forum topic page first.");
  }
}

async function sendTopicMessage(tabId, message) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, message);
    if (response && response.extensionVersion === EXPECTED_CONTENT_VERSION) {
      return response;
    }
  } catch {
    // Fall through to explicit injection below. This also handles open tabs
    // that still have an older content script from before the extension reload.
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content-script.js"],
  });

  return chrome.tabs.sendMessage(tabId, message);
}

function renderUserList(users) {
  userListNode.replaceChildren();

  if (users.length === 0) {
    renderUserMessage("No users found in this topic.");
    return;
  }

  const selectedUsers = loadSelectedUsers();

  for (const user of users) {
    const username = normalizeUsername(user.username);
    if (!username) {
      continue;
    }

    const label = document.createElement("label");
    label.className = "user-option";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = username;
    checkbox.checked = selectedUsers.has(username);
    checkbox.addEventListener("change", () => {
      saveSelectedUsers();
      setStatus(`${getSelectedUsers({ allowEmpty: true }).length} users selected.`);
    });

    const main = document.createElement("span");
    main.className = "user-main";

    const name = document.createElement("span");
    name.className = "user-name";
    name.textContent = `@${username}`;

    const display = document.createElement("span");
    display.className = "user-display";
    display.textContent = getDisplayText(user, username);

    main.append(name);
    if (display.textContent) {
      main.append(display);
    }

    const count = document.createElement("span");
    count.className = "user-count";
    count.textContent = `${Number(user.postCount) || 0}`;
    count.title = "Posts in this topic";

    label.append(checkbox, main, count);
    userListNode.append(label);
  }
}

function renderUserMessage(text) {
  const message = document.createElement("p");
  message.className = "user-empty";
  message.textContent = text;
  userListNode.replaceChildren(message);
}

function getDisplayText(user, username) {
  const displayName = String(user.displayName || "").trim();
  if (!displayName || normalizeUsername(displayName) === username) {
    return "";
  }

  return displayName;
}

function getSelectedUsers(options = {}) {
  const users = Array.from(
    userListNode.querySelectorAll("input[type='checkbox']:checked"),
    (input) => input.value
  );

  if (users.length === 0 && !options.allowEmpty) {
    throw new Error("Select at least one user.");
  }

  return users;
}

function setAllUsersSelected(isSelected) {
  for (const checkbox of userListNode.querySelectorAll("input[type='checkbox']")) {
    checkbox.checked = isSelected;
  }

  saveSelectedUsers();
  setStatus(`${getSelectedUsers({ allowEmpty: true }).length} users selected.`);
}

function loadSelectedUsers() {
  if (!currentTopicId) {
    return new Set();
  }

  try {
    const raw = localStorage.getItem(getSelectedUsersStorageKey());
    const users = JSON.parse(raw || "[]");
    return new Set(Array.isArray(users) ? users.map(normalizeUsername).filter(Boolean) : []);
  } catch {
    return new Set();
  }
}

function saveSelectedUsers() {
  if (!currentTopicId) {
    return;
  }

  localStorage.setItem(
    getSelectedUsersStorageKey(),
    JSON.stringify(getSelectedUsers({ allowEmpty: true }))
  );
}

function getSelectedUsersStorageKey() {
  return `${SELECTED_USERS_STORAGE_PREFIX}${currentTopicId}`;
}

function normalizeUsername(value) {
  return String(value || "")
    .trim()
    .replace(/^@+/, "")
    .toLowerCase();
}

function ensureSuccess(result, fallbackMessage) {
  if (!result || !result.ok) {
    throw new Error(result?.error || fallbackMessage);
  }
}

function handleError(error) {
  setBusy(false);
  setStatus(error && error.message ? error.message : String(error), true);
}

function setBusy(isBusy) {
  for (const control of document.querySelectorAll("button, input[type='checkbox']")) {
    control.disabled = isBusy;
  }
}

function setStatus(text, isError = false) {
  statusNode.textContent = text;
  statusNode.classList.toggle("error", isError);
}
