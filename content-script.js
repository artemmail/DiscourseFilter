(() => {
  const INSTALL_VERSION = "1.9.0";

  if (globalThis.__TPF_TOPIC_SAVER_VERSION__ === INSTALL_VERSION) {
    return;
  }

  globalThis.__TPF_TOPIC_SAVER_VERSION__ = INSTALL_VERSION;
  globalThis.__TPF_TOPIC_SAVER_INSTALLED__ = true;

  const MESSAGE_LIST_USERS = "TPF_LIST_USERS_1_9_0";
  const MESSAGE_EXPORT_TOPIC = "TPF_EXPORT_TOPIC_1_9_0";
  const MESSAGE_RESULT_TOPIC = "TPF_RESULT_TOPIC_1_9_0";
  const MESSAGE_SHOW_FILTER = "TPF_SHOW_FILTER_1_9_0";
  const MESSAGE_EXPORT_FILTERED_TOPIC = "TPF_EXPORT_FILTERED_TOPIC_1_9_0";
  const MESSAGE_RESULT_FILTERED_TOPIC = "TPF_RESULT_FILTERED_TOPIC_1_9_0";
  const MESSAGE_CLEAR_FILTER = "TPF_CLEAR_FILTER_1_9_0";
  const CHUNK_SIZE = 50;
  const SLEEP_MS = 250;
  const PANEL_ID = "tpf-topic-saver-panel";
  const RESULT_MODAL_ID = "tpf-topic-saver-result-modal";
  const STYLE_ID = "tpf-topic-saver-style-1-9-0";

  let cachedTopicId = null;
  let cachedTopic = null;
  let cachedPosts = null;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !isKnownMessage(message.type)) {
      return false;
    }

    handleMessage(message)
      .then((result) => sendResponse({ ok: true, extensionVersion: INSTALL_VERSION, ...result }))
      .catch((error) => {
        sendResponse({
          ok: false,
          error: error && error.message ? error.message : String(error),
        });
      });

    return true;
  });

  function isKnownMessage(type) {
    return [
      MESSAGE_LIST_USERS,
      MESSAGE_EXPORT_TOPIC,
      MESSAGE_RESULT_TOPIC,
      MESSAGE_SHOW_FILTER,
      MESSAGE_EXPORT_FILTERED_TOPIC,
      MESSAGE_RESULT_FILTERED_TOPIC,
      MESSAGE_CLEAR_FILTER,
    ].includes(type);
  }

  async function handleMessage(message) {
    if (message.type === MESSAGE_LIST_USERS) {
      return listTopicUsers();
    }

    if (message.type === MESSAGE_CLEAR_FILTER) {
      return clearFilterView();
    }

    if (message.type === MESSAGE_SHOW_FILTER) {
      return showFilteredExchange(message.users);
    }

    if (message.type === MESSAGE_RESULT_FILTERED_TOPIC) {
      return showTopicResult(message.users);
    }

    if (message.type === MESSAGE_EXPORT_FILTERED_TOPIC) {
      return exportTopic(message.format, message.users);
    }

    if (message.type === MESSAGE_RESULT_TOPIC) {
      return showTopicResult();
    }

    return exportTopic(message.format);
  }

  async function exportTopic(format, usersText = "") {
    const normalizedFormat = format === "json" ? "json" : "markdown";
    const context = await buildExportContext(usersText);

    if (normalizedFormat === "json") {
      return {
        filename: `${context.baseName}.json`,
        mimeType: "application/json;charset=utf-8",
        content: JSON.stringify(
          buildJsonExport(context.topic, context.exportPosts, context.filter),
          null,
          2
        ),
        postsCount: context.exportPosts.length,
        title: context.topic.title || "",
      };
    }

    return {
      filename: `${context.baseName}.md`,
      mimeType: "text/markdown;charset=utf-8",
      content: buildMarkdown(
        context.topic,
        context.exportPosts,
        context.topicId,
        context.filter
      ),
      postsCount: context.exportPosts.length,
      title: context.topic.title || "",
    };
  }

  async function showTopicResult(usersText = "") {
    const context = await buildExportContext(usersText);
    const markdown = buildMarkdown(
      context.topic,
      context.exportPosts,
      context.topicId,
      context.filter
    );
    const json = JSON.stringify(
      buildJsonExport(context.topic, context.exportPosts, context.filter),
      null,
      2
    );

    renderResultModal({
      title: context.topic.title || "Result",
      markdownFilename: `${context.baseName}.md`,
      jsonFilename: `${context.baseName}.json`,
      markdown,
      json,
      postsCount: context.exportPosts.length,
      filter: context.filter,
    });

    return {
      title: context.topic.title || "",
      postsCount: context.exportPosts.length,
    };
  }

  async function buildExportContext(usersText = "") {
    const { topicId, topic, posts } = await loadCurrentTopic();
    const filter = hasSelectedUsers(usersText) ? buildFilter(posts, usersText) : null;
    const exportPosts = filter ? filter.posts : posts;
    const suffix = filter ? `-exchange-${filter.selectedUsers.join("-")}` : "";
    const baseName = safeFileName(
      `thephilosophyforum-${topicId}-${topic.slug || topic.title || "topic"}${suffix}`
    );

    return {
      topicId,
      topic,
      posts,
      filter,
      exportPosts,
      baseName,
    };
  }

  async function listTopicUsers() {
    const { topicId, topic, posts } = await loadCurrentTopic();

    return {
      topicId,
      title: topic.title || "",
      users: buildTopicUsers(topic, posts),
    };
  }

  async function showFilteredExchange(usersText) {
    const { topicId, topic, posts } = await loadCurrentTopic();
    const filter = buildFilter(posts, usersText);

    renderFilterPanel(topic, topicId, posts.length, filter);

    return {
      title: topic.title || "",
      postsCount: filter.posts.length,
      users: filter.selectedUsers,
    };
  }

  function clearFilterView() {
    const panel = document.getElementById(PANEL_ID);
    if (panel) {
      panel.remove();
    }

    return { cleared: true };
  }

  async function loadCurrentTopic() {
    const topicId = getTopicId();

    if (cachedTopicId === topicId && cachedTopic && cachedPosts) {
      return { topicId, topic: cachedTopic, posts: cachedPosts };
    }

    const topic = await getJson(`${location.origin}/t/${topicId}.json`);
    const posts = await getAllPosts(topic);

    cachedTopicId = topicId;
    cachedTopic = topic;
    cachedPosts = posts;

    return { topicId, topic, posts };
  }

  function getTopicId() {
    const match = location.pathname.match(/\/t\/(?:[^/]+\/)?(\d+)(?:\/|$)/);
    if (!match) {
      throw new Error("Open a The Philosophy Forum topic page first.");
    }

    return match[1];
  }

  async function getAllPosts(topic) {
    const initialPosts = Array.isArray(topic.post_stream?.posts)
      ? topic.post_stream.posts
      : [];
    const postIds = Array.isArray(topic.post_stream?.stream)
      ? topic.post_stream.stream
      : initialPosts.map((post) => post.id);
    const postsById = new Map();

    for (const post of initialPosts) {
      postsById.set(post.id, post);
    }

    const missingIds = postIds.filter((id) => !postsById.has(id));

    for (let i = 0; i < missingIds.length; i += CHUNK_SIZE) {
      const chunk = missingIds.slice(i, i + CHUNK_SIZE);

      try {
        const data = await getPostsBatch(topic.id, chunk);
        const posts = data.post_stream?.posts || data.posts || [];

        for (const post of posts) {
          postsById.set(post.id, post);
        }
      } catch (error) {
        console.warn("Batch post loading failed. Falling back to individual requests.", error);

        for (const id of chunk) {
          if (!postsById.has(id)) {
            const post = await getJson(`${location.origin}/posts/${id}.json`);
            postsById.set(post.id, post);
            await sleep(150);
          }
        }
      }

      await sleep(SLEEP_MS);
    }

    return postIds
      .map((id) => postsById.get(id))
      .filter(Boolean)
      .sort((a, b) => a.post_number - b.post_number);
  }

  async function getPostsBatch(topicId, postIds) {
    const params = new URLSearchParams();

    for (const id of postIds) {
      params.append("post_ids[]", id);
    }

    return getJson(`${location.origin}/t/${topicId}/posts.json?${params}`);
  }

  async function getJson(url) {
    const response = await fetch(url, {
      credentials: "include",
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}: ${url}`);
    }

    return response.json();
  }

  function buildFilter(posts, usersText) {
    const inputUsers = parseUserInput(usersText);
    if (inputUsers.length === 0) {
      throw new Error("Enter at least one username for the exchange filter.");
    }

    const selectedUsers = resolveUserAliases(inputUsers, posts);
    const selectedSet = new Set(selectedUsers);
    const postByNumber = new Map(posts.map((post) => [post.post_number, post]));
    const analyses = posts.map((post) => analyzePost(post, postByNumber, selectedSet));
    const matchingAnalyses = analyses.filter((analysis) =>
      isSelectedExchangePost(analysis, selectedSet)
    );
    const analysisByPostId = new Map(
      matchingAnalyses.map((analysis) => [analysis.post.id, analysis])
    );

    return {
      inputUsers,
      selectedUsers,
      selectedSet,
      posts: matchingAnalyses.map((analysis) => analysis.post),
      analyses: matchingAnalyses,
      analysisByPostId,
    };
  }

  function isSelectedExchangePost(analysis, selectedSet) {
    if (!analysis.authorIsSelected) {
      return false;
    }

    if (selectedSet.size <= 1) {
      return true;
    }

    return analysis.matches.some((match) => match.type !== "author");
  }

  function hasSelectedUsers(usersText) {
    return parseUserInput(usersText).length > 0;
  }

  function parseUserInput(usersText) {
    if (Array.isArray(usersText)) {
      return usersText
        .map((user) => normalizeUsername(user))
        .filter(Boolean)
        .filter((user, index, users) => users.indexOf(user) === index);
    }

    return String(usersText || "")
      .split(/[\s,;]+/)
      .map((user) => normalizeUsername(user))
      .filter(Boolean)
      .filter((user, index, users) => users.indexOf(user) === index);
  }

  function buildTopicUsers(topic, posts) {
    const users = new Map();
    const counts = new Map();

    for (const post of posts) {
      const username = normalizeUsername(post.username);
      if (!username) {
        continue;
      }

      counts.set(username, (counts.get(username) || 0) + 1);
      upsertTopicUser(users, {
        username: post.username,
        displayName: post.display_username,
        name: post.name,
      });

      if (post.reply_to_user?.username) {
        upsertTopicUser(users, {
          username: post.reply_to_user.username,
          displayName: post.reply_to_user.name,
          name: post.reply_to_user.name,
        });
      }
    }

    for (const participant of topic.details?.participants || []) {
      upsertTopicUser(users, {
        username: participant.username,
        displayName: participant.name,
        name: participant.name,
        participantPostCount: participant.post_count,
      });
    }

    for (const user of users.values()) {
      user.postCount = counts.get(user.username) || user.participantPostCount || 0;
      delete user.participantPostCount;
    }

    return Array.from(users.values()).sort((a, b) => {
      if (b.postCount !== a.postCount) {
        return b.postCount - a.postCount;
      }

      return a.username.localeCompare(b.username);
    });
  }

  function upsertTopicUser(users, user) {
    const username = normalizeUsername(user.username);
    if (!username) {
      return;
    }

    const existing = users.get(username) || { username };
    const displayName = cleanDisplayName(user.displayName) || cleanDisplayName(user.name);

    users.set(username, {
      ...existing,
      username,
      displayName: existing.displayName || displayName || user.username || username,
      participantPostCount: Math.max(
        existing.participantPostCount || 0,
        Number(user.participantPostCount) || 0
      ),
    });
  }

  function cleanDisplayName(value) {
    const text = String(value || "").trim();
    return text || "";
  }

  function resolveUserAliases(inputUsers, posts) {
    const aliases = new Map();

    for (const post of posts) {
      const username = normalizeUsername(post.username);
      if (!username) {
        continue;
      }

      aliases.set(username, username);

      for (const alias of [post.display_username, post.name]) {
        const normalizedAlias = normalizeUsername(alias);
        if (normalizedAlias && !aliases.has(normalizedAlias)) {
          aliases.set(normalizedAlias, username);
        }
      }
    }

    return inputUsers
      .map((user) => aliases.get(user) || user)
      .filter((user, index, users) => users.indexOf(user) === index);
  }

  function analyzePost(post, postByNumber, selectedSet) {
    const author = normalizeUsername(post.username);
    const displayAuthor = post.username || post.display_username || "unknown";
    const matches = [];
    const quotedUsers = [];
    const mentionedUsers = [];
    const references = getCookedReferences(post.cooked);
    const replyToUsername = getReplyToUsername(post, postByNumber);
    const authorIsSelected = Boolean(author && selectedSet.has(author));

    if (authorIsSelected) {
      addMatch(matches, "author", displayAuthor);
    }

    if (replyToUsername && selectedSet.has(normalizeUsername(replyToUsername))) {
      addMatch(matches, "reply", replyToUsername);
    }

    for (const username of references.quotedUsers) {
      quotedUsers.push(username);
      if (selectedSet.has(normalizeUsername(username))) {
        addMatch(matches, "quote", username);
      }
    }

    for (const username of references.mentionedUsers) {
      mentionedUsers.push(username);
      if (selectedSet.has(normalizeUsername(username))) {
        addMatch(matches, "mention", username);
      }
    }

    return {
      post,
      author: displayAuthor,
      authorIsSelected,
      replyToUsername,
      quotedUsers: uniqueStrings(quotedUsers),
      mentionedUsers: uniqueStrings(mentionedUsers),
      matches,
    };
  }

  function getReplyToUsername(post, postByNumber) {
    if (post.reply_to_user?.username) {
      return post.reply_to_user.username;
    }

    if (post.reply_to_post_number) {
      return postByNumber.get(post.reply_to_post_number)?.username || "";
    }

    return "";
  }

  function getCookedReferences(html) {
    const doc = new DOMParser().parseFromString(html || "", "text/html");
    const quotedUsers = [];
    const mentionedUsers = [];

    doc.querySelectorAll("[data-username]").forEach((node) => {
      const username = node.getAttribute("data-username");
      if (username) {
        quotedUsers.push(username);
      }
    });

    doc.querySelectorAll("a.mention, a[href*='/u/'], a[href*=\"/u/\"]").forEach((link) => {
      const hrefUser = extractUsernameFromUserUrl(link.getAttribute("href"));
      const textUser = normalizeUsername(link.textContent);
      const username = hrefUser || textUser;

      if (username) {
        mentionedUsers.push(username);
      }
    });

    const text = doc.body.textContent || "";
    const mentionPattern = /(^|[\s([{])@([a-zA-Z0-9_.-]+)/g;
    let match;

    while ((match = mentionPattern.exec(text))) {
      mentionedUsers.push(match[2]);
    }

    return {
      quotedUsers: uniqueStrings(quotedUsers),
      mentionedUsers: uniqueStrings(mentionedUsers),
    };
  }

  function extractUsernameFromUserUrl(url) {
    if (!url) {
      return "";
    }

    try {
      const parsed = new URL(url, location.origin);
      const match = parsed.pathname.match(/\/u\/([^/?#]+)/);
      return match ? normalizeUsername(decodeURIComponent(match[1])) : "";
    } catch {
      const match = url.match(/\/u\/([^/?#]+)/);
      return match ? normalizeUsername(decodeURIComponent(match[1])) : "";
    }
  }

  function addMatch(matches, type, username) {
    const normalized = normalizeUsername(username);
    const key = `${type}:${normalized}`;

    if (!normalized || matches.some((match) => match.key === key)) {
      return;
    }

    matches.push({ key, type, username });
  }

  function buildJsonExport(topic, posts, filter) {
    if (!filter) {
      return { topic, posts };
    }

    return {
      topic,
      filter: {
        input_users: filter.inputUsers,
        resolved_users: filter.selectedUsers,
        criteria: [
          "author must be selected",
          "post must reply to, quote, or mention another selected user",
        ],
        matching_posts: filter.analyses.map((analysis) => ({
          post_id: analysis.post.id,
          post_number: analysis.post.post_number,
          author: analysis.author,
          reply_to_username: analysis.replyToUsername || null,
          quoted_users: analysis.quotedUsers,
          mentioned_users: analysis.mentionedUsers,
          matches: analysis.matches.map(describeMatch),
        })),
      },
      posts,
    };
  }

  function buildMarkdown(topic, posts, topicId, filter) {
    const lines = [
      `# ${topic.title || ""}`,
      "",
      `URL: ${location.href}`,
      `Topic ID: ${topicId}`,
      `Created: ${topic.created_at || ""}`,
      `Posts: ${posts.length}`,
    ];

    if (filter) {
      lines.push(`Filter users: ${filter.selectedUsers.map((user) => `@${user}`).join(", ")}`);
      lines.push("Filter criteria: selected authors replying to, quoting, or mentioning selected users");
    }

    lines.push("");

    for (const post of posts) {
      const author = post.display_username || post.username || "unknown";
      const postUrl = absolutizeUrl(
        post.post_url || `/t/${topic.slug || "topic"}/${topicId}/${post.post_number}`
      );
      const analysis = filter ? filter.analysisByPostId.get(post.id) : null;

      lines.push("---");
      lines.push("");
      lines.push(`## #${post.post_number} ${author}`);
      lines.push("");
      lines.push(`Date: ${post.created_at || ""}`);
      lines.push(`URL: ${postUrl}`);

      if (post.reply_to_post_number) {
        lines.push(`Reply to: #${post.reply_to_post_number}`);
      }

      if (analysis) {
        lines.push(`Matches: ${analysis.matches.map(describeMatch).join(", ")}`);
      }

      lines.push("");
      lines.push(htmlToMarkdown(post.cooked));
      lines.push("");
    }

    return lines.join("\n");
  }

  function renderFilterPanel(topic, topicId, totalPostsCount, filter) {
    clearFilterView();
    ensurePanelStyles();

    const panel = document.createElement("section");
    panel.id = PANEL_ID;

    const header = document.createElement("header");
    header.className = "tpf-saver-header";

    const titleWrap = document.createElement("div");
    const title = document.createElement("h2");
    title.textContent = "Filtered Exchange";

    const subtitle = document.createElement("p");
    subtitle.textContent = `${filter.posts.length} of ${totalPostsCount} posts match ${filter.selectedUsers
      .map((user) => `@${user}`)
      .join(", ")}`;

    titleWrap.append(title, subtitle);

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.textContent = "Close";
    closeButton.addEventListener("click", () => panel.remove());

    header.append(titleWrap, closeButton);

    const topicLink = document.createElement("a");
    topicLink.className = "tpf-saver-topic-link";
    topicLink.href = `${location.origin}/t/${topic.slug || "topic"}/${topicId}`;
    topicLink.textContent = topic.title || "Topic";
    topicLink.target = "_blank";
    topicLink.rel = "noopener";

    const list = document.createElement("div");
    list.className = "tpf-saver-list";

    if (filter.posts.length === 0) {
      const empty = document.createElement("p");
      empty.className = "tpf-saver-empty";
      empty.textContent = "No posts matched the selected users.";
      list.append(empty);
    } else {
      for (const post of filter.posts) {
        list.append(renderPostCard(post, filter.analysisByPostId.get(post.id)));
      }
    }

    panel.append(header, topicLink, list);
    document.body.prepend(panel);
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderPostCard(post, analysis) {
    const article = document.createElement("article");
    article.className = "tpf-saver-post";

    const meta = document.createElement("div");
    meta.className = "tpf-saver-post-meta";

    const title = document.createElement("a");
    title.href = absolutizeUrl(post.post_url);
    title.target = "_blank";
    title.rel = "noopener";
    title.textContent = `#${post.post_number} ${post.display_username || post.username || "unknown"}`;

    const date = document.createElement("span");
    date.textContent = formatDate(post.created_at);

    meta.append(title, date);

    const matches = document.createElement("p");
    matches.className = "tpf-saver-matches";
    matches.textContent = analysis
      ? analysis.matches.map(describeMatch).join(", ")
      : "";

    const content = document.createElement("div");
    content.className = "tpf-saver-post-content";
    content.innerHTML = post.cooked || "";

    article.append(meta, matches, content);
    return article;
  }

  function renderResultModal({
    title,
    markdownFilename,
    jsonFilename,
    markdown,
    json,
    postsCount,
    filter,
  }) {
    document.getElementById(RESULT_MODAL_ID)?.remove();
    ensurePanelStyles();

    const overlay = document.createElement("div");
    overlay.id = RESULT_MODAL_ID;
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");

    const dialog = document.createElement("div");
    dialog.className = "tpf-result-dialog";

    const header = document.createElement("header");
    header.className = "tpf-result-header";

    const titleWrap = document.createElement("div");
    const heading = document.createElement("h2");
    heading.textContent = "Result";

    const subtitle = document.createElement("p");
    subtitle.textContent = `${title} - ${postsCount} posts${filter ? " - filtered exchange" : ""}`;

    titleWrap.append(heading, subtitle);

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.textContent = "Close";

    header.append(titleWrap, closeButton);

    const body = document.createElement("div");
    body.className = "tpf-result-body";
    body.append(renderMarkdownDocument(markdown));

    const source = document.createElement("details");
    source.className = "tpf-result-source";

    const sourceSummary = document.createElement("summary");
    sourceSummary.textContent = "Markdown source";

    const sourceCode = document.createElement("pre");
    sourceCode.textContent = markdown;

    source.append(sourceSummary, sourceCode);

    const footer = document.createElement("footer");
    footer.className = "tpf-result-footer";

    const fileName = document.createElement("span");
    fileName.textContent = markdownFilename;

    const actions = document.createElement("div");
    actions.className = "tpf-result-actions";

    const copyMarkdownButton = document.createElement("button");
    copyMarkdownButton.type = "button";
    copyMarkdownButton.textContent = "Copy Markdown";
    copyMarkdownButton.addEventListener("click", () => {
      copyTextToClipboard(markdown, copyMarkdownButton);
    });

    const saveMarkdownButton = document.createElement("button");
    saveMarkdownButton.type = "button";
    saveMarkdownButton.textContent = "Save Markdown";
    saveMarkdownButton.addEventListener("click", () => {
      downloadTextFileFromPage(
        markdown,
        markdownFilename,
        "text/markdown;charset=utf-8"
      );
    });

    const savePdfButton = document.createElement("button");
    savePdfButton.type = "button";
    savePdfButton.textContent = "Save PDF";
    savePdfButton.addEventListener("click", () => {
      saveMarkdownAsPdf({
        title,
        markdown,
        filename: markdownFilename.replace(/\.md$/i, ".pdf"),
        button: savePdfButton,
      });
    });

    const copyJsonButton = document.createElement("button");
    copyJsonButton.type = "button";
    copyJsonButton.textContent = "Copy JSON";
    copyJsonButton.addEventListener("click", () => {
      copyTextToClipboard(json, copyJsonButton);
    });

    const saveJsonButton = document.createElement("button");
    saveJsonButton.type = "button";
    saveJsonButton.textContent = "Save JSON";
    saveJsonButton.addEventListener("click", () => {
      downloadTextFileFromPage(json, jsonFilename, "application/json;charset=utf-8");
    });

    actions.append(
      copyMarkdownButton,
      saveMarkdownButton,
      savePdfButton,
      copyJsonButton,
      saveJsonButton
    );
    footer.append(fileName, actions);
    dialog.append(header, body, source, footer);
    overlay.append(dialog);

    const close = () => {
      overlay.remove();
      document.removeEventListener("keydown", onKeyDown);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        close();
      }
    };

    closeButton.addEventListener("click", close);
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) {
        close();
      }
    });
    document.addEventListener("keydown", onKeyDown);

    document.body.append(overlay);
    closeButton.focus();
  }

  function renderMarkdownDocument(markdown) {
    const container = document.createElement("div");
    container.className = "tpf-markdown-preview";
    const lines = markdown.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");

    appendMarkdownBlocks(container, lines);
    return container;
  }

  function appendMarkdownBlocks(parent, lines) {
    let index = 0;

    while (index < lines.length) {
      const line = lines[index];

      if (!line.trim()) {
        index += 1;
        continue;
      }

      const fenceMatch = line.match(/^(`{3,}|~{3,})/);
      if (fenceMatch) {
        const fence = fenceMatch[1];
        const codeLines = [];
        index += 1;

        while (index < lines.length && !lines[index].startsWith(fence)) {
          codeLines.push(lines[index]);
          index += 1;
        }

        if (index < lines.length) {
          index += 1;
        }

        appendCodeBlock(parent, codeLines.join("\n"));
        continue;
      }

      const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
      if (headingMatch) {
        const heading = document.createElement(`h${headingMatch[1].length}`);
        appendInlineMarkdown(heading, headingMatch[2]);
        parent.append(heading);
        index += 1;
        continue;
      }

      if (/^\s*---+\s*$/.test(line)) {
        parent.append(document.createElement("hr"));
        index += 1;
        continue;
      }

      if (/^\s*>/.test(line)) {
        const quoteLines = [];

        while (index < lines.length && /^\s*>/.test(lines[index])) {
          quoteLines.push(lines[index].replace(/^\s?>\s?/, ""));
          index += 1;
        }

        const blockquote = document.createElement("blockquote");
        appendMarkdownBlocks(blockquote, quoteLines);
        parent.append(blockquote);
        continue;
      }

      if (isMarkdownTableStart(lines, index)) {
        const tableLines = [];

        while (index < lines.length && /^\s*\|/.test(lines[index])) {
          tableLines.push(lines[index]);
          index += 1;
        }

        parent.append(renderPreviewTable(tableLines));
        continue;
      }

      const listMatch = line.match(/^\s*(?:[-*]\s+|\d+\.\s+)/);
      if (listMatch) {
        const isOrdered = /^\s*\d+\.\s+/.test(line);
        const list = document.createElement(isOrdered ? "ol" : "ul");

        while (
          index < lines.length &&
          (isOrdered
            ? /^\s*\d+\.\s+/.test(lines[index])
            : /^\s*[-*]\s+/.test(lines[index]))
        ) {
          const item = document.createElement("li");
          appendInlineMarkdown(item, lines[index].replace(/^\s*(?:[-*]|\d+\.)\s+/, ""));
          list.append(item);
          index += 1;
        }

        parent.append(list);
        continue;
      }

      const paragraphLines = [];

      while (
        index < lines.length &&
        lines[index].trim() &&
        !isSpecialMarkdownBlock(lines, index)
      ) {
        paragraphLines.push(lines[index]);
        index += 1;
      }

      const paragraph = document.createElement("p");
      appendInlineMarkdown(paragraph, paragraphLines.join(" "));
      parent.append(paragraph);
    }
  }

  function appendInlineMarkdown(parent, markdown) {
    const tokenPattern =
      /(!?)\[([^\]]*)\]\(([^)]+)\)|(`+)([\s\S]*?)\4|\*\*([^*]+)\*\*|\*([^*\n]+)\*/g;
    let lastIndex = 0;
    let match;

    while ((match = tokenPattern.exec(markdown))) {
      appendText(parent, markdown.slice(lastIndex, match.index));

      if (match[3] !== undefined) {
        appendLinkOrImage(parent, Boolean(match[1]), match[2], match[3]);
      } else if (match[5] !== undefined) {
        const code = document.createElement("code");
        code.textContent = match[5];
        parent.append(code);
      } else if (match[6] !== undefined) {
        const strong = document.createElement("strong");
        appendInlineMarkdown(strong, match[6]);
        parent.append(strong);
      } else if (match[7] !== undefined) {
        const emphasis = document.createElement("em");
        appendInlineMarkdown(emphasis, match[7]);
        parent.append(emphasis);
      }

      lastIndex = tokenPattern.lastIndex;
    }

    appendText(parent, markdown.slice(lastIndex));
  }

  function appendText(parent, text) {
    if (text) {
      parent.append(document.createTextNode(text));
    }
  }

  function appendLinkOrImage(parent, isImage, label, rawUrl) {
    const url = getSafePreviewUrl(rawUrl);
    if (!url) {
      appendText(parent, isImage ? label : `[${label}](${rawUrl})`);
      return;
    }

    if (isImage) {
      const image = document.createElement("img");
      image.alt = label;
      image.src = url;
      parent.append(image);
      return;
    }

    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    appendInlineMarkdown(link, label || url);
    parent.append(link);
  }

  function appendCodeBlock(parent, codeText) {
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.textContent = codeText;
    pre.append(code);
    parent.append(pre);
  }

  function renderPreviewTable(lines) {
    const table = document.createElement("table");
    const rows = lines
      .filter((line, index) => index !== 1 || !isMarkdownTableSeparator(line))
      .map(splitMarkdownTableRow);

    rows.forEach((row, rowIndex) => {
      const tr = document.createElement("tr");

      row.forEach((cell) => {
        const cellNode = document.createElement(rowIndex === 0 ? "th" : "td");
        appendInlineMarkdown(cellNode, cell);
        tr.append(cellNode);
      });

      table.append(tr);
    });

    return table;
  }

  function splitMarkdownTableRow(line) {
    return line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split(/(?<!\\)\|/)
      .map((cell) => cell.replace(/\\\|/g, "|").trim());
  }

  function isSpecialMarkdownBlock(lines, index) {
    const line = lines[index];

    return (
      /^(`{3,}|~{3,})/.test(line) ||
      /^(#{1,6})\s+/.test(line) ||
      /^\s*---+\s*$/.test(line) ||
      /^\s*>/.test(line) ||
      /^\s*(?:[-*]\s+|\d+\.\s+)/.test(line) ||
      isMarkdownTableStart(lines, index)
    );
  }

  function isMarkdownTableStart(lines, index) {
    return (
      index + 1 < lines.length &&
      /^\s*\|/.test(lines[index]) &&
      isMarkdownTableSeparator(lines[index + 1])
    );
  }

  function isMarkdownTableSeparator(line) {
    return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
  }

  function getSafePreviewUrl(rawUrl) {
    try {
      const parsed = new URL(rawUrl, location.origin);
      if (["http:", "https:", "mailto:"].includes(parsed.protocol)) {
        return parsed.href;
      }
    } catch {
      return "";
    }

    return "";
  }

  function downloadTextFileFromPage(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;
    link.style.display = "none";

    document.body.append(link);
    link.click();

    setTimeout(() => {
      URL.revokeObjectURL(url);
      link.remove();
    }, 1000);
  }

  async function saveMarkdownAsPdf({ title, markdown, filename, button }) {
    const originalText = button.textContent;

    try {
      button.disabled = true;
      button.textContent = "Generating PDF";

      await document.fonts?.ready;

      const pages = renderMarkdownToPdfCanvases(markdown, title);
      const images = pages.map((canvas) => ({
        width: canvas.width,
        height: canvas.height,
        bytes: dataUrlToBytes(canvas.toDataURL("image/jpeg", 0.92)),
      }));
      const pdfBytes = buildImagePdf(images);

      downloadBlobFromPage(
        new Blob([pdfBytes], { type: "application/pdf" }),
        filename || "topic-result.pdf"
      );

      button.textContent = "Saved PDF";
    } catch (error) {
      console.warn("Could not generate PDF.", error);
      button.textContent = "PDF failed";
    } finally {
      setTimeout(() => {
        button.disabled = false;
        button.textContent = originalText;
      }, 1400);
    }
  }

  function renderMarkdownToPdfCanvases(markdown, title) {
    const page = {
      width: 794,
      height: 1123,
      margin: 56,
      scale: 2,
    };
    const pages = [];
    let canvas;
    let context;
    let y;

    const createPage = () => {
      canvas = document.createElement("canvas");
      canvas.width = page.width * page.scale;
      canvas.height = page.height * page.scale;
      context = canvas.getContext("2d");
      context.scale(page.scale, page.scale);
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, page.width, page.height);
      context.textBaseline = "top";
      context.lineCap = "round";
      pages.push(canvas);
      y = page.margin;
    };

    const ensureSpace = (height) => {
      if (y + height <= page.height - page.margin) {
        return;
      }

      createPage();
    };

    const drawTextLines = ({
      lines,
      x,
      width,
      font,
      color = "#1f2328",
      lineHeight,
      before = 0,
      after = 0,
      background = "",
      borderColor = "",
      padding = 0,
    }) => {
      if (before) {
        ensureSpace(before);
        y += before;
      }

      const contentX = x + padding + (borderColor ? 10 : 0);
      const contentWidth = width - padding * 2 - (borderColor ? 10 : 0);
      const wrapped = lines.flatMap((line) => wrapCanvasText(line, contentWidth, font, context));
      const blockHeight = Math.max(lineHeight, wrapped.length * lineHeight) + padding * 2;
      let lineIndex = 0;

      while (lineIndex < wrapped.length) {
        const availableLines = Math.max(
          1,
          Math.floor((page.height - page.margin - y - padding * 2) / lineHeight)
        );
        const pageLines = wrapped.slice(lineIndex, lineIndex + availableLines);
        const pageBlockHeight = pageLines.length * lineHeight + padding * 2;

        ensureSpace(pageBlockHeight);

        if (background) {
          context.fillStyle = background;
          context.fillRect(x, y, width, pageBlockHeight);
        }

        if (borderColor) {
          context.strokeStyle = borderColor;
          context.lineWidth = 4;
          context.beginPath();
          context.moveTo(x + 3, y + 2);
          context.lineTo(x + 3, y + pageBlockHeight - 2);
          context.stroke();
        }

        context.font = font;
        context.fillStyle = color;

        pageLines.forEach((line, offset) => {
          context.fillText(line, contentX, y + padding + offset * lineHeight);
        });

        y += pageBlockHeight;
        lineIndex += pageLines.length;

        if (lineIndex < wrapped.length) {
          createPage();
        }
      }

      if (wrapped.length === 0) {
        ensureSpace(blockHeight);
        y += blockHeight;
      }

      if (after) {
        ensureSpace(after);
        y += after;
      }
    };

    createPage();

    if (title) {
      drawTextLines({
        lines: [stripMarkdownInline(title)],
        x: page.margin,
        width: page.width - page.margin * 2,
        font: "700 20px system-ui, -apple-system, Segoe UI, sans-serif",
        lineHeight: 28,
        after: 8,
      });
    }

    const lines = markdown.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    let index = 0;

    while (index < lines.length) {
      const line = lines[index];

      if (!line.trim()) {
        y += 7;
        index += 1;
        continue;
      }

      const fenceMatch = line.match(/^(`{3,}|~{3,})/);
      if (fenceMatch) {
        const fence = fenceMatch[1];
        const codeLines = [];
        index += 1;

        while (index < lines.length && !lines[index].startsWith(fence)) {
          codeLines.push(lines[index]);
          index += 1;
        }

        if (index < lines.length) {
          index += 1;
        }

        drawTextLines({
          lines: codeLines.length ? codeLines : [""],
          x: page.margin,
          width: page.width - page.margin * 2,
          font: "12px Consolas, Liberation Mono, monospace",
          color: "#1f2328",
          lineHeight: 17,
          before: 5,
          after: 7,
          background: "#f6f8fa",
          padding: 8,
        });
        continue;
      }

      const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const fontSize = level === 1 ? 24 : level === 2 ? 18 : 15;

        drawTextLines({
          lines: [stripMarkdownInline(headingMatch[2])],
          x: page.margin,
          width: page.width - page.margin * 2,
          font: `700 ${fontSize}px system-ui, -apple-system, Segoe UI, sans-serif`,
          lineHeight: Math.round(fontSize * 1.35),
          before: level === 1 ? 12 : 8,
          after: 5,
        });
        index += 1;
        continue;
      }

      if (/^\s*---+\s*$/.test(line)) {
        ensureSpace(18);
        y += 8;
        context.strokeStyle = "#d8dee4";
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(page.margin, y);
        context.lineTo(page.width - page.margin, y);
        context.stroke();
        y += 10;
        index += 1;
        continue;
      }

      if (/^\s*>/.test(line)) {
        const quoteLines = [];

        while (index < lines.length && /^\s*>/.test(lines[index])) {
          const quoteLine = lines[index].replace(/^\s?>\s?/, "");
          if (quoteLine.trim()) {
            quoteLines.push(stripMarkdownInline(quoteLine));
          }
          index += 1;
        }

        drawTextLines({
          lines: quoteLines.length ? quoteLines : [""],
          x: page.margin,
          width: page.width - page.margin * 2,
          font: "13px system-ui, -apple-system, Segoe UI, sans-serif",
          color: "#57606a",
          lineHeight: 19,
          before: 5,
          after: 7,
          background: "#f6f8fa",
          borderColor: "#d0d7de",
          padding: 8,
        });
        continue;
      }

      if (isMarkdownTableStart(lines, index)) {
        const tableLines = [];

        while (index < lines.length && /^\s*\|/.test(lines[index])) {
          if (!isMarkdownTableSeparator(lines[index])) {
            tableLines.push(stripMarkdownInline(lines[index]));
          }
          index += 1;
        }

        drawTextLines({
          lines: tableLines,
          x: page.margin,
          width: page.width - page.margin * 2,
          font: "12px system-ui, -apple-system, Segoe UI, sans-serif",
          lineHeight: 18,
          before: 5,
          after: 7,
          background: "#ffffff",
          padding: 4,
        });
        continue;
      }

      const listMatch = line.match(/^\s*(?:[-*]\s+|\d+\.\s+)/);
      if (listMatch) {
        while (index < lines.length && /^\s*(?:[-*]\s+|\d+\.\s+)/.test(lines[index])) {
          const item = stripMarkdownInline(lines[index].replace(/^\s*(?:[-*]|\d+\.)\s+/, ""));

          drawTextLines({
            lines: [`- ${item}`],
            x: page.margin + 12,
            width: page.width - page.margin * 2 - 12,
            font: "13px system-ui, -apple-system, Segoe UI, sans-serif",
            lineHeight: 19,
            after: 2,
          });
          index += 1;
        }
        y += 5;
        continue;
      }

      const paragraphLines = [];

      while (
        index < lines.length &&
        lines[index].trim() &&
        !isSpecialMarkdownBlock(lines, index)
      ) {
        paragraphLines.push(stripMarkdownInline(lines[index]));
        index += 1;
      }

      drawTextLines({
        lines: [paragraphLines.join(" ")],
        x: page.margin,
        width: page.width - page.margin * 2,
        font: "13px system-ui, -apple-system, Segoe UI, sans-serif",
        lineHeight: 19,
        after: 7,
      });
    }

    return pages;
  }

  function wrapCanvasText(text, maxWidth, font, context) {
    const normalized = String(text || "").replace(/\t/g, "  ");
    const sourceWords = normalized.split(/(\s+)/).filter((word) => word.length > 0);
    const lines = [];
    let line = "";

    context.font = font;

    for (const word of sourceWords) {
      const candidate = line + word;

      if (!line || context.measureText(candidate).width <= maxWidth) {
        line = candidate;
        continue;
      }

      if (context.measureText(word).width > maxWidth) {
        if (line.trim()) {
          lines.push(line.trimEnd());
        }

        const chunks = splitLongCanvasWord(word, maxWidth, context);
        lines.push(...chunks.slice(0, -1));
        line = chunks[chunks.length - 1] || "";
        continue;
      }

      lines.push(line.trimEnd());
      line = word.trimStart();
    }

    if (line.trim() || lines.length === 0) {
      lines.push(line.trimEnd());
    }

    return lines;
  }

  function splitLongCanvasWord(word, maxWidth, context) {
    const chunks = [];
    let chunk = "";

    for (const char of word) {
      const candidate = chunk + char;

      if (!chunk || context.measureText(candidate).width <= maxWidth) {
        chunk = candidate;
      } else {
        chunks.push(chunk);
        chunk = char;
      }
    }

    if (chunk) {
      chunks.push(chunk);
    }

    return chunks;
  }

  function stripMarkdownInline(markdown) {
    return String(markdown || "")
      .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, "$1")
      .replace(/\[([^\]]*)\]\(([^)]+)\)/g, "$1 ($2)")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*\n]+)\*/g, "$1")
      .replace(/\\([\\[\]|])/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
  }

  function buildImagePdf(images) {
    const encoder = new TextEncoder();
    const pdfWidth = 595.28;
    const pdfHeight = 841.89;
    const objects = [];

    const addObject = (parts) => {
      const id = objects.length + 1;
      objects.push({ id, parts });
      return id;
    };

    addObject([""]);
    const pagesId = addObject([""]);
    const pageIds = [];

    images.forEach((image, index) => {
      const imageId = addObject([
        `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.bytes.length} >>\nstream\n`,
        image.bytes,
        "\nendstream",
      ]);
      const content = `q\n${pdfWidth} 0 0 ${pdfHeight} 0 0 cm\n/Im${index + 1} Do\nQ`;
      const contentId = addObject([
        `<< /Length ${encoder.encode(content).length} >>\nstream\n${content}\nendstream`,
      ]);
      const pageId = addObject([
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pdfWidth} ${pdfHeight}] /Resources << /XObject << /Im${index + 1} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
      ]);

      pageIds.push(pageId);
    });

    objects[0].parts = ["<< /Type /Catalog /Pages 2 0 R >>"];
    objects[1].parts = [
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`,
    ];

    const parts = [];
    const offsets = [0];
    let length = 0;

    const append = (part) => {
      const bytes = typeof part === "string" ? encoder.encode(part) : part;
      parts.push(bytes);
      length += bytes.length;
    };

    append("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

    for (const object of objects) {
      offsets[object.id] = length;
      append(`${object.id} 0 obj\n`);

      for (const part of object.parts) {
        append(part);
      }

      append("\nendobj\n");
    }

    const xrefOffset = length;
    append(`xref\n0 ${objects.length + 1}\n`);
    append("0000000000 65535 f \n");

    for (let id = 1; id <= objects.length; id += 1) {
      append(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
    }

    append(
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
    );

    const output = new Uint8Array(length);
    let offset = 0;

    for (const part of parts) {
      output.set(part, offset);
      offset += part.length;
    }

    return output;
  }

  function dataUrlToBytes(dataUrl) {
    const base64 = dataUrl.split(",")[1] || "";
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);

    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }

    return bytes;
  }

  function downloadBlobFromPage(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = filename;
    link.style.display = "none";

    document.body.append(link);
    link.click();

    setTimeout(() => {
      URL.revokeObjectURL(url);
      link.remove();
    }, 1000);
  }

  async function copyTextToClipboard(text, button) {
    const originalText = button.textContent;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        copyTextToClipboardFallback(text);
      }

      button.textContent = "Copied";
    } catch (error) {
      try {
        copyTextToClipboardFallback(text);
        button.textContent = "Copied";
      } catch {
        button.textContent = "Copy failed";
        console.warn("Could not copy text to clipboard.", error);
      }
    }

    setTimeout(() => {
      button.textContent = originalText;
    }, 1400);
  }

  function copyTextToClipboardFallback(text) {
    const textarea = document.createElement("textarea");

    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.top = "0";

    document.body.append(textarea);
    textarea.select();

    const copied = document.execCommand("copy");
    textarea.remove();

    if (!copied) {
      throw new Error("document.execCommand('copy') returned false.");
    }
  }

  function ensurePanelStyles() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #${PANEL_ID} {
        position: relative;
        z-index: 2147483647;
        box-sizing: border-box;
        max-width: 980px;
        margin: 16px auto;
        padding: 16px;
        border: 1px solid rgba(0, 0, 0, 0.16);
        border-radius: 8px;
        background: #fff;
        color: #1f2328;
        box-shadow: 0 10px 32px rgba(0, 0, 0, 0.14);
        font: 14px/1.45 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }

      #${PANEL_ID} * {
        box-sizing: border-box;
      }

      #${PANEL_ID} .tpf-saver-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
        margin-bottom: 10px;
      }

      #${PANEL_ID} h2 {
        margin: 0 0 4px;
        font-size: 20px;
        line-height: 1.2;
      }

      #${PANEL_ID} p {
        margin: 0;
      }

      #${PANEL_ID} .tpf-saver-header p {
        color: #57606a;
      }

      #${PANEL_ID} button {
        min-height: 32px;
        padding: 0 12px;
        border: 1px solid #d0d7de;
        border-radius: 6px;
        background: #f6f8fa;
        color: #1f2328;
        cursor: pointer;
        font: inherit;
      }

      #${PANEL_ID} .tpf-saver-topic-link {
        display: inline-block;
        margin: 0 0 14px;
        color: #0969da;
        text-decoration: none;
      }

      #${PANEL_ID} .tpf-saver-topic-link:hover {
        text-decoration: underline;
      }

      #${PANEL_ID} .tpf-saver-list {
        display: grid;
        gap: 12px;
      }

      #${PANEL_ID} .tpf-saver-post {
        padding: 12px;
        border: 1px solid #d8dee4;
        border-radius: 8px;
        background: #fff;
      }

      #${PANEL_ID} .tpf-saver-post-meta {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 6px;
        color: #57606a;
        font-size: 13px;
      }

      #${PANEL_ID} .tpf-saver-post-meta a {
        color: #0969da;
        font-weight: 600;
        text-decoration: none;
      }

      #${PANEL_ID} .tpf-saver-post-meta a:hover {
        text-decoration: underline;
      }

      #${PANEL_ID} .tpf-saver-matches {
        margin-bottom: 10px;
        color: #57606a;
        font-size: 12px;
      }

      #${PANEL_ID} .tpf-saver-post-content {
        overflow-wrap: anywhere;
      }

      #${PANEL_ID} .tpf-saver-post-content p {
        margin: 0 0 10px;
      }

      #${PANEL_ID} .tpf-saver-post-content p:last-child {
        margin-bottom: 0;
      }

      #${PANEL_ID} .tpf-saver-post-content blockquote,
      #${PANEL_ID} .tpf-saver-post-content aside.quote {
        margin: 8px 0 10px;
        padding: 8px 10px;
        border-left: 3px solid #d0d7de;
        background: #f6f8fa;
        color: #57606a;
      }

      #${PANEL_ID} .tpf-saver-post-content img.avatar {
        width: 20px;
        height: 20px;
        border-radius: 50%;
        vertical-align: middle;
      }

      #${PANEL_ID} .tpf-saver-empty {
        padding: 16px;
        border: 1px dashed #d0d7de;
        border-radius: 8px;
        color: #57606a;
      }

      #${RESULT_MODAL_ID} {
        position: fixed;
        inset: 0;
        z-index: 2147483647;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 24px;
        background: rgba(15, 23, 42, 0.58);
        color: #1f2328;
        font: 14px/1.5 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }

      #${RESULT_MODAL_ID} * {
        box-sizing: border-box;
      }

      #${RESULT_MODAL_ID} .tpf-result-dialog {
        display: grid;
        grid-template-rows: auto minmax(0, 1fr) auto auto;
        width: min(1040px, 100%);
        max-height: min(88vh, 920px);
        border: 1px solid rgba(0, 0, 0, 0.14);
        border-radius: 8px;
        background: #fff;
        box-shadow: 0 24px 80px rgba(0, 0, 0, 0.34);
        overflow: hidden;
      }

      #${RESULT_MODAL_ID} .tpf-result-header,
      #${RESULT_MODAL_ID} .tpf-result-footer {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 14px;
        border-bottom: 1px solid #d8dee4;
        background: #f6f8fa;
      }

      #${RESULT_MODAL_ID} .tpf-result-footer {
        align-items: center;
        border-top: 1px solid #d8dee4;
        border-bottom: 0;
        color: #57606a;
        font-size: 12px;
      }

      #${RESULT_MODAL_ID} .tpf-result-footer > span {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      #${RESULT_MODAL_ID} .tpf-result-actions {
        display: flex;
        flex: 0 0 auto;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 8px;
      }

      #${RESULT_MODAL_ID} .tpf-result-header h2 {
        margin: 0 0 3px;
        font-size: 18px;
        line-height: 1.2;
      }

      #${RESULT_MODAL_ID} .tpf-result-header p {
        margin: 0;
        color: #57606a;
      }

      #${RESULT_MODAL_ID} button {
        min-height: 32px;
        padding: 0 12px;
        border: 1px solid #d0d7de;
        border-radius: 6px;
        background: #fff;
        color: #1f2328;
        cursor: pointer;
        font: inherit;
      }

      #${RESULT_MODAL_ID} button:hover {
        background: #f6f8fa;
      }

      #${RESULT_MODAL_ID} .tpf-result-body {
        overflow: auto;
        padding: 18px 22px;
      }

      #${RESULT_MODAL_ID} .tpf-result-source {
        max-height: 220px;
        overflow: auto;
        border-top: 1px solid #d8dee4;
        background: #0d1117;
        color: #e6edf3;
      }

      #${RESULT_MODAL_ID} .tpf-result-source summary {
        cursor: pointer;
        padding: 10px 14px;
        background: #161b22;
        color: #e6edf3;
        font-weight: 600;
      }

      #${RESULT_MODAL_ID} .tpf-result-source pre {
        margin: 0;
        padding: 14px;
        overflow: auto;
        white-space: pre-wrap;
        font: 12px/1.45 ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview {
        max-width: 820px;
        margin: 0 auto;
        color: #1f2328;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview h1,
      #${RESULT_MODAL_ID} .tpf-markdown-preview h2,
      #${RESULT_MODAL_ID} .tpf-markdown-preview h3,
      #${RESULT_MODAL_ID} .tpf-markdown-preview h4,
      #${RESULT_MODAL_ID} .tpf-markdown-preview h5,
      #${RESULT_MODAL_ID} .tpf-markdown-preview h6 {
        margin: 18px 0 10px;
        line-height: 1.25;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview h1 {
        font-size: 28px;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview h2 {
        font-size: 20px;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview p {
        margin: 0 0 12px;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview a {
        color: #0969da;
        text-decoration: none;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview a:hover {
        text-decoration: underline;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview blockquote {
        margin: 12px 0;
        padding: 9px 12px;
        border-left: 4px solid #d0d7de;
        border-radius: 0 6px 6px 0;
        background: #f6f8fa;
        color: #57606a;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview blockquote > :last-child {
        margin-bottom: 0;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview code {
        padding: 0.12em 0.35em;
        border-radius: 4px;
        background: #f6f8fa;
        font: 0.92em ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview pre {
        margin: 12px 0;
        padding: 12px;
        overflow: auto;
        border-radius: 6px;
        background: #0d1117;
        color: #e6edf3;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview pre code {
        padding: 0;
        background: transparent;
        color: inherit;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview ul,
      #${RESULT_MODAL_ID} .tpf-markdown-preview ol {
        margin: 0 0 12px 22px;
        padding: 0;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview li {
        margin: 4px 0;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview hr {
        margin: 18px 0;
        border: 0;
        border-top: 1px solid #d8dee4;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview table {
        width: 100%;
        margin: 12px 0;
        border-collapse: collapse;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview th,
      #${RESULT_MODAL_ID} .tpf-markdown-preview td {
        padding: 6px 8px;
        border: 1px solid #d8dee4;
        vertical-align: top;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview th {
        background: #f6f8fa;
        font-weight: 600;
      }

      #${RESULT_MODAL_ID} .tpf-markdown-preview img {
        max-width: 100%;
        height: auto;
      }
    `;

    document.head.append(style);
  }

  function htmlToMarkdown(html) {
    const doc = new DOMParser().parseFromString(html || "", "text/html");

    doc.querySelectorAll("script, style, .quote-controls").forEach((node) => node.remove());

    return normalizeMarkdown(renderMarkdownChildren(doc.body, { orderedDepth: [] }))
      .trim();
  }

  function renderMarkdownChildren(node, context) {
    return Array.from(node.childNodes)
      .map((child) => renderMarkdownNode(child, context))
      .join("");
  }

  function renderMarkdownNode(node, context) {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.nodeValue.replace(/\s+/g, " ");
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      return "";
    }

    const tagName = node.tagName.toLowerCase();

    if (tagName === "aside" && node.classList.contains("quote")) {
      return renderDiscourseQuote(node, context);
    }

    if (tagName === "blockquote") {
      return quoteMarkdown(renderMarkdownChildren(node, context));
    }

    if (tagName === "p") {
      return `${renderInlineChildren(node, context).trim()}\n\n`;
    }

    if (tagName === "br") {
      return "\n";
    }

    if (tagName === "hr") {
      return "\n---\n\n";
    }

    if (/^h[1-6]$/.test(tagName)) {
      const level = Number(tagName.slice(1));
      return `${"#".repeat(level)} ${renderInlineChildren(node, context).trim()}\n\n`;
    }

    if (tagName === "pre") {
      return renderCodeBlock(node);
    }

    if (tagName === "code") {
      return renderInlineCode(node.textContent || "");
    }

    if (tagName === "strong" || tagName === "b") {
      const text = renderInlineChildren(node, context).trim();
      return text ? `**${text}**` : "";
    }

    if (tagName === "em" || tagName === "i") {
      const text = renderInlineChildren(node, context).trim();
      return text ? `*${text}*` : "";
    }

    if (tagName === "a") {
      return renderMarkdownLink(node, context);
    }

    if (tagName === "img") {
      return renderMarkdownImage(node);
    }

    if (tagName === "ul" || tagName === "ol") {
      return renderMarkdownList(node, tagName === "ol", context);
    }

    if (tagName === "li") {
      return `${renderMarkdownChildren(node, context).trim()}\n`;
    }

    if (tagName === "table") {
      return renderMarkdownTable(node, context);
    }

    if (["thead", "tbody", "tr", "th", "td"].includes(tagName)) {
      return renderMarkdownChildren(node, context);
    }

    if (isBlockElement(tagName)) {
      return `${renderMarkdownChildren(node, context).trim()}\n\n`;
    }

    return renderMarkdownChildren(node, context);
  }

  function renderInlineChildren(node, context) {
    return normalizeInlineMarkdown(renderMarkdownChildren(node, context));
  }

  function renderDiscourseQuote(node, context) {
    const username = node.getAttribute("data-username") || getQuoteTitle(node);
    const postNumber = node.getAttribute("data-post");
    const blockquote = node.querySelector("blockquote");
    const quoteBody = blockquote
      ? renderMarkdownChildren(blockquote, context)
      : renderMarkdownChildren(node, context);
    const heading = username
      ? `**@${normalizeUsername(username)} quoted${postNumber ? ` #${postNumber}` : ""}:**\n\n`
      : "";

    return quoteMarkdown(`${heading}${quoteBody}`);
  }

  function getQuoteTitle(node) {
    const title = node.querySelector(".title");
    if (!title) {
      return "";
    }

    return title.textContent.replace(/:$/, "").trim();
  }

  function renderCodeBlock(node) {
    const code = node.querySelector("code")?.textContent || node.textContent || "";
    const fence = code.includes("```") ? "````" : "```";

    return `\n${fence}\n${code.replace(/\n+$/, "")}\n${fence}\n\n`;
  }

  function renderInlineCode(text) {
    const value = text.replace(/\s+/g, " ").trim();
    if (!value) {
      return "";
    }

    const fence = value.includes("`") ? "``" : "`";
    return `${fence}${value}${fence}`;
  }

  function renderMarkdownLink(node, context) {
    const text = renderInlineChildren(node, context).trim() || node.textContent.trim();
    const href = absolutizeUrl(node.getAttribute("href"));

    if (!href) {
      return text;
    }

    if (node.classList.contains("mention") && text.startsWith("@")) {
      return text;
    }

    if (!text || text === href) {
      return href;
    }

    return `[${escapeMarkdownLinkText(text)}](${href})`;
  }

  function renderMarkdownImage(node) {
    const src = absolutizeUrl(node.getAttribute("src"));
    const alt = node.getAttribute("alt") || "";

    if (!src) {
      return alt;
    }

    return `![${escapeMarkdownLinkText(alt)}](${src})`;
  }

  function renderMarkdownList(node, isOrdered, context) {
    const items = Array.from(node.children).filter((child) => child.tagName.toLowerCase() === "li");

    if (items.length === 0) {
      return "";
    }

    const lines = items.map((item, index) => {
      const marker = isOrdered ? `${index + 1}. ` : "- ";
      const body = renderMarkdownChildren(item, context).trim();
      const indentedBody = body.replace(/\n/g, "\n  ");

      return `${marker}${indentedBody}`;
    });

    return `\n${lines.join("\n")}\n\n`;
  }

  function renderMarkdownTable(node, context) {
    const rows = Array.from(node.querySelectorAll("tr")).map((row) =>
      Array.from(row.children).map((cell) => renderInlineChildren(cell, context).trim())
    );

    if (rows.length === 0) {
      return "";
    }

    const header = rows[0];
    const separator = header.map(() => "---");
    const body = rows.slice(1);
    const tableRows = [header, separator, ...body]
      .map((row) => `| ${row.map((cell) => cell.replace(/\|/g, "\\|")).join(" | ")} |`)
      .join("\n");

    return `\n${tableRows}\n\n`;
  }

  function quoteMarkdown(markdown) {
    const text = normalizeMarkdown(markdown).trim();
    if (!text) {
      return "";
    }

    return `${text
      .split("\n")
      .map((line) => (line ? `> ${line}` : ">"))
      .join("\n")}\n\n`;
  }

  function normalizeMarkdown(markdown) {
    return markdown
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/\n{3,}/g, "\n\n");
  }

  function normalizeInlineMarkdown(markdown) {
    return markdown
      .replace(/\u00a0/g, " ")
      .replace(/[ \t\r\n]+/g, " ")
      .replace(/\s+([,.;:!?])/g, "$1")
      .trim();
  }

  function escapeMarkdownLinkText(text) {
    return text.replace(/([\\\[\]])/g, "\\$1");
  }

  function isBlockElement(tagName) {
    return [
      "article",
      "aside",
      "div",
      "details",
      "figure",
      "figcaption",
      "footer",
      "header",
      "main",
      "nav",
      "section",
    ].includes(tagName);
  }

  function describeMatch(match) {
    const username = `@${normalizeUsername(match.username) || match.username}`;

    if (match.type === "author") {
      return `authored by ${username}`;
    }

    if (match.type === "reply") {
      return `replied to ${username}`;
    }

    if (match.type === "quote") {
      return `quoted ${username}`;
    }

    if (match.type === "mention") {
      return `mentioned ${username}`;
    }

    return username;
  }

  function normalizeUsername(value) {
    return String(value || "")
      .trim()
      .replace(/^@+/, "")
      .toLowerCase();
  }

  function uniqueStrings(values) {
    const seen = new Set();
    const result = [];

    for (const value of values) {
      const normalized = normalizeUsername(value);
      if (!normalized || seen.has(normalized)) {
        continue;
      }

      seen.add(normalized);
      result.push(value);
    }

    return result;
  }

  function absolutizeUrl(url) {
    if (!url) {
      return "";
    }

    try {
      return new URL(url, location.origin).href;
    } catch {
      return url;
    }
  }

  function safeFileName(name) {
    return name
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 160);
  }

  function formatDate(value) {
    if (!value) {
      return "";
    }

    try {
      return new Date(value).toLocaleString();
    } catch {
      return value;
    }
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
})();
